// src/tokenizer.rs —— 分词器模块入口

pub mod cache;
pub mod encoding;

use crate::config::EngineConfig;

/// 分词器——封装 tiktoken 编码获取 + 前缀缓存。
pub struct Tokenizer {
    config: EngineConfig,
    cache: cache::PrefixCache,
}

impl Tokenizer {
    pub fn new(config: &EngineConfig) -> Self {
        Self {
            config: config.clone(),
            cache: cache::PrefixCache::new(config),
        }
    }

    /// 对文本分词，优先使用前缀缓存增量分词。
    pub fn tokenize(
        &mut self,
        session_id: &str,
        prefix_hash: u64,
        text: &str,
        model_id: &str,
    ) -> Result<cache::TokenizeResult, String> {
        let encoding = encoding::get_encoding(model_id)?;
        self.cache
            .tokenize(session_id, prefix_hash, text, &*encoding)
    }

    /// 直接对文本计数（不写前缀缓存；用于摘要/预算等短文本）。
    pub fn count_tokens(&self, model_id: &str, text: &str) -> Result<u32, String> {
        let encoding = encoding::get_encoding(model_id)?;
        Ok(encoding.encode(text).len() as u32)
    }

    /// 预热会话缓存。
    pub fn warmup(&mut self, session_id: &str, messages_json: &str) -> Result<(), String> {
        self.cache.warmup(session_id, messages_json)
    }
}
