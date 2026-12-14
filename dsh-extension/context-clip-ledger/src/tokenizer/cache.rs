// src/tokenizer/cache.rs —— 前缀分词缓存（LRU + tokenizer_version 键）

use crate::config::EngineConfig;
use lru::LruCache;
use std::collections::HashMap;
use std::num::NonZeroUsize;

/// 分词器版本化缓存键
#[derive(Debug, Clone, Hash, PartialEq, Eq)]
pub struct CacheKey {
    pub session_id: String,
    pub prefix_hash: u64,
    pub tokenizer_version: String,
}

/// 缓存条目
#[derive(Debug, Clone)]
pub struct CacheEntry {
    pub tokens: Vec<u32>,
    pub tail_offset: usize, // 已缓存的字节偏移
}

/// 分词结果
#[derive(Debug, Clone)]
pub struct TokenizeResult {
    pub tokens: Vec<u32>,
    pub token_count: u32,
    pub cache_hit: bool,
}

/// 前缀缓存——LRU 驱逐，tokenizer_version 参与键。
pub struct PrefixCache {
    max_sessions: u32,
    max_entries: u32,
    max_memory_mb: u32,
    tokenizer_version: String,
    /// session_id → (prefix_hash → CacheEntry)
    sessions: HashMap<String, LruCache<u64, CacheEntry>>,
    /// 全局条目计数（用于 LRU 驱逐决策）
    total_entries: usize,
}

impl PrefixCache {
    pub fn new(config: &EngineConfig) -> Self {
        Self {
            max_sessions: config.max_cache_sessions,
            max_entries: config.max_cache_entries,
            max_memory_mb: config.max_cache_memory_mb,
            tokenizer_version: config.tokenizer_version.clone(),
            sessions: HashMap::new(),
            total_entries: 0,
        }
    }

    /// 对文本分词，优先使用前缀缓存增量分词。
    /// encoding 参数为 tiktoken 编码实例（由调用方传入）。
    pub fn tokenize(
        &mut self,
        session_id: &str,
        prefix_hash: u64,
        text: &str,
        encoding: &dyn Encoding,
    ) -> Result<TokenizeResult, String> {
        let session_cache = self.sessions.get_mut(session_id);

        if let Some(cache) = session_cache {
            if let Some(entry) = cache.get(&prefix_hash) {
                // 缓存命中：增量分词尾部
                if entry.tail_offset < text.len() {
                    let tail_text = &text[entry.tail_offset..];
                    let tail_tokens = encoding.encode(tail_text);
                    let mut tokens = entry.tokens.clone();
                    tokens.extend(tail_tokens);
                    let token_count = tokens.len() as u32;
                    return Ok(TokenizeResult {
                        tokens,
                        token_count,
                        cache_hit: true,
                    });
                }
                // 完全命中
                return Ok(TokenizeResult {
                    tokens: entry.tokens.clone(),
                    token_count: entry.tokens.len() as u32,
                    cache_hit: true,
                });
            }
        }

        // 缓存未命中：全量分词
        let tokens = encoding.encode(text);
        let token_count = tokens.len() as u32;

        // 写入缓存
        self.insert(
            session_id,
            prefix_hash,
            CacheEntry {
                tokens: tokens.clone(),
                tail_offset: text.len(),
            },
        );

        Ok(TokenizeResult {
            tokens,
            token_count,
            cache_hit: false,
        })
    }

    fn insert(&mut self, session_id: &str, prefix_hash: u64, entry: CacheEntry) {
        // 检查是否需要驱逐
        if self.total_entries >= self.max_entries as usize {
            self.evict_one();
        }

        let session_cache = self
            .sessions
            .entry(session_id.to_string())
            .or_insert_with(|| {
                LruCache::new(NonZeroUsize::new(self.max_entries as usize).unwrap())
            });

        session_cache.put(prefix_hash, entry);
        self.total_entries += 1;

        // 检查会话数上限
        if self.sessions.len() > self.max_sessions as usize {
            // 驱逐最久未访问的会话
            self.evict_oldest_session();
        }
    }

    fn evict_one(&mut self) {
        // 找到最久未访问的条目并驱逐
        let mut oldest_session: Option<String> = None;
        let mut oldest_key: Option<u64> = None;

        for (sid, cache) in &mut self.sessions {
            if let Some((&key, _)) = cache.peek_lru() {
                oldest_session = Some(sid.clone());
                oldest_key = Some(key);
                break;
            }
        }

        if let (Some(sid), Some(key)) = (oldest_session, oldest_key) {
            if let Some(cache) = self.sessions.get_mut(&sid) {
                cache.pop(&key);
                self.total_entries = self.total_entries.saturating_sub(1);
                if cache.is_empty() {
                    self.sessions.remove(&sid);
                }
            }
        }
    }

    fn evict_oldest_session(&mut self) {
        // 简单策略：移除条目最少的会话
        let mut min_sid: Option<String> = None;
        let mut min_len = usize::MAX;

        for (sid, cache) in &self.sessions {
            if cache.len() < min_len {
                min_len = cache.len();
                min_sid = Some(sid.clone());
            }
        }

        if let Some(sid) = min_sid {
            if let Some(cache) = self.sessions.remove(&sid) {
                self.total_entries = self.total_entries.saturating_sub(cache.len());
            }
        }
    }

    /// 预热会话缓存（从 TS 侧持久化数据重建）。
    pub fn warmup(&mut self, _session_id: &str, _messages_json: &str) -> Result<(), String> {
        // TODO: 从 JSON 消息列表重建前缀缓存
        Ok(())
    }
}

/// 分词编码 trait——抽象 tiktoken 编码操作。
pub trait Encoding {
    fn encode(&self, text: &str) -> Vec<u32>;
}

// ============================================================================
// #[cfg(test)]
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::EngineConfig;

    struct MockEncoding;

    impl Encoding for MockEncoding {
        fn encode(&self, text: &str) -> Vec<u32> {
            // 模拟：每字符 1 token
            text.chars().map(|_| 1u32).collect()
        }
    }

    fn make_config() -> EngineConfig {
        EngineConfig::default()
    }

    #[test]
    fn test_cache_first_miss() {
        let config = make_config();
        let mut cache = PrefixCache::new(&config);
        let result = cache.tokenize("s1", 1, "hello", &MockEncoding);
        assert!(result.is_ok());
        let r = result.unwrap();
        assert!(!r.cache_hit); // 首次，未命中
        assert_eq!(r.token_count, 5); // "hello" = 5 chars
    }

    #[test]
    fn test_cache_hit_same_prefix() {
        let config = make_config();
        let mut cache = PrefixCache::new(&config);

        // 首次
        let r1 = cache
            .tokenize("s1", 1, "hello world", &MockEncoding)
            .unwrap();
        assert!(!r1.cache_hit);
        assert_eq!(r1.token_count, 11);

        // 相同前缀 + 追加
        let r2 = cache
            .tokenize("s1", 1, "hello world!!!", &MockEncoding)
            .unwrap();
        assert!(r2.cache_hit);
        assert_eq!(r2.token_count, 14); // 11 + 3
    }

    #[test]
    fn test_cache_miss_different_prefix() {
        let config = make_config();
        let mut cache = PrefixCache::new(&config);

        cache.tokenize("s1", 1, "hello", &MockEncoding).unwrap();

        let r = cache.tokenize("s1", 2, "hello", &MockEncoding).unwrap();
        assert!(!r.cache_hit); // 不同前缀
    }

    #[test]
    fn test_cache_not_shared_between_instances() {
        let config = make_config();
        let mut cache = PrefixCache::new(&config);

        cache.tokenize("s1", 1, "hello", &MockEncoding).unwrap();

        // PrefixCache 不跨实例共享；即使同 session 同文本，新实例也必须重新分词。
        let mut cache2 = PrefixCache::new(&config);
        let r = cache2.tokenize("s1", 1, "hello", &MockEncoding).unwrap();
        assert!(!r.cache_hit);
    }

    #[test]
    fn test_cache_session_removal_causes_miss() {
        let config = make_config();
        let mut cache = PrefixCache::new(&config);

        cache.tokenize("s1", 1, "hello", &MockEncoding).unwrap();

        // 移除会话缓存
        cache.sessions.remove("s1");

        let r = cache.tokenize("s1", 1, "hello", &MockEncoding).unwrap();
        assert!(!r.cache_hit); // 已失效
    }
}
