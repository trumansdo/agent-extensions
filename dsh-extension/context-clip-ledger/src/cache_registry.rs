// src/cache_registry.rs —— 派生缓存统一失效入口

use crate::config::EngineConfig;
use std::collections::HashMap;

/// 缓存失效原因
#[derive(Debug, Clone)]
pub enum InvalidationReason {
    PrefixMismatch,
    TokenizerUpgrade,
    SessionReset,
    Manual,
}

/// 缓存注册表——统一管理所有派生缓存的失效。
pub struct CacheRegistry {
    config: EngineConfig,
    /// session_id → 失效计数
    invalidation_counts: HashMap<String, u32>,
    /// 总失效次数
    total_invalidations: u64,
}

impl CacheRegistry {
    pub fn new(config: &EngineConfig) -> Self {
        Self {
            config: config.clone(),
            invalidation_counts: HashMap::new(),
            total_invalidations: 0,
        }
    }

    /// 使指定会话的所有派生缓存失效。
    pub fn invalidate(&mut self, session_id: &str, reason: &str) -> Result<(), String> {
        let count = self
            .invalidation_counts
            .entry(session_id.to_string())
            .or_insert(0);
        *count += 1;
        self.total_invalidations += 1;

        // 日志记录（生产环境使用 tracing）
        eprintln!(
            "[ClipLedger::CacheRegistry] invalidate session={} reason={} count={} total={}",
            session_id, reason, count, self.total_invalidations
        );

        Ok(())
    }

    /// 获取会话的失效计数。
    pub fn get_invalidation_count(&self, session_id: &str) -> u32 {
        self.invalidation_counts
            .get(session_id)
            .copied()
            .unwrap_or(0)
    }

    /// 获取总失效次数。
    pub fn get_total_invalidations(&self) -> u64 {
        self.total_invalidations
    }
}
