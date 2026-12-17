// src/lib.rs —— #[napi] 入口 + catch_unwind 包装
//
// 所有 #[napi] 入口必须 catch_unwind，panic 转 JS 异常，不拖垮宿主。
// Rust 侧不持有权威状态——只持有可重建派生缓存。

mod archive_rank;
mod cache_registry;
mod capacity;
mod clip;
mod compactor;
mod config;
mod planner;
mod tokenizer;

use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::Mutex;

use cache_registry::CacheRegistry;
use capacity::CapacityEngine;
use compactor::Compactor;
use config::EngineConfig;
use planner::Planner;
use tokenizer::Tokenizer;

/// catch_unwind 结果解包：处理 `Result<Result<T, E>, Box<dyn Any>>` 双重包装。
/// 外层 panic → Error，内层错误 → 用 from_err 转换。
fn unwrap_catch<T, E: std::fmt::Display>(
    result: std::result::Result<std::result::Result<T, E>, Box<dyn std::any::Any + Send>>,
    label: &str,
) -> Result<T> {
    match result {
        Ok(Ok(val)) => Ok(val),
        Ok(Err(inner_err)) => Err(Error::from_reason(format!(
            "{} failed: {}",
            label, inner_err
        ))),
        Err(panic_err) => {
            let msg = if let Some(s) = panic_err.downcast_ref::<String>() {
                s.clone()
            } else if let Some(s) = panic_err.downcast_ref::<&str>() {
                s.to_string()
            } else {
                "Unknown panic".to_string()
            };
            Err(Error::from_reason(format!("{} panicked: {}", label, msg)))
        }
    }
}

/// ContextClipLedger Rust 引擎实例。
/// 线程安全（Mutex 保护内部可变状态），由 TS 侧单例持有。
#[napi]
pub struct ClipLedger {
    inner: Mutex<ClipLedgerInner>,
}

struct ClipLedgerInner {
    config: EngineConfig,
    tokenizer: Tokenizer,
    capacity: CapacityEngine,
    planner: Planner,
    compactor: Compactor,
    cache_registry: CacheRegistry,
}

#[napi]
impl ClipLedger {
    /// 创建引擎实例。config_json 为 TS 侧预解析后的配置 JSON 字符串。
    #[napi(constructor)]
    pub fn new(config_json: String) -> Result<Self> {
        let result = catch_unwind(AssertUnwindSafe(|| -> Result<Self> {
            let config: EngineConfig = serde_json::from_str(&config_json)
                .map_err(|e| Error::from_reason(format!("Failed to parse config JSON: {}", e)))?;
            let tokenizer = Tokenizer::new(&config);
            let capacity = CapacityEngine::new(&config);
            let planner = Planner::new(&config);
            let compactor = Compactor::new(&config);
            let cache_registry = CacheRegistry::new(&config);

            Ok(Self {
                inner: Mutex::new(ClipLedgerInner {
                    config,
                    tokenizer,
                    capacity,
                    planner,
                    compactor,
                    cache_registry,
                }),
            })
        }));
        match result {
            Ok(ok) => ok,
            Err(panic_err) => {
                let msg = if let Some(s) = panic_err.downcast_ref::<String>() {
                    s.clone()
                } else if let Some(s) = panic_err.downcast_ref::<&str>() {
                    s.to_string()
                } else {
                    "Unknown panic".to_string()
                };
                Err(Error::from_reason(format!(
                    "Engine constructor panicked: {}",
                    msg
                )))
            }
        }
    }

    /// 档案馆 Tantivy + cang-jie BM25 排序：输入查询与文档，输出稳定命中的 JSON。
    #[napi]
    pub fn rank_archive(&self, input_json: String) -> Result<String> {
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| archive_rank::rank_archive(&input_json))),
            "rank_archive",
        )
    }

    /// 确定性剪报生成（零模型）：输入消息区间与预算，输出稳定剪报页正文 JSON。
    #[napi]
    pub fn generate_clip(&self, input_json: String) -> Result<String> {
        let inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                clip::generate_clip(&inner.tokenizer, &input_json)
            })),
            "generate_clip",
        )
    }

    /// 容量联合计算：分词 + 窗口解析 + 密度校准 + 幻影计算。
    /// 一次调用完成所有计算，保证所有消费者读同一个结果。
    #[napi]
    pub fn capacity_compute(
        &self,
        session_id: String,
        model_id: String,
        messages_json: String,
        tools_schema_json: Option<String>,
        config_overrides_json: Option<String>,
    ) -> Result<String> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        // 借用拆分：capacity 只读、tokenizer 可变（前缀缓存要写），
        // 直接写 inner.capacity.compute(&mut inner.tokenizer, ..) 会同时借 inner 两次。
        let inner = &mut *inner;
        let capacity = &inner.capacity;
        let tokenizer = &mut inner.tokenizer;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                capacity.compute(
                    tokenizer,
                    &session_id,
                    &model_id,
                    &messages_json,
                    tools_schema_json.as_deref(),
                    config_overrides_json.as_deref(),
                )
            })),
            "capacity_compute",
        )
    }

    /// 直接对文本计数（摘要/单条消息），统一走 Rust tiktoken。
    #[napi]
    pub fn count_tokens(&self, model_id: String, text: String) -> Result<u32> {
        let inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                inner.tokenizer.count_tokens(&model_id, &text)
            })),
            "count_tokens",
        )
    }

    /// 闸门判定：根据容量计算结果 + 检查点状态，决定下一步动作。
    #[napi]
    pub fn gate_check(
        &self,
        capacity_result_json: String,
        checkpoints_json: String,
    ) -> Result<String> {
        let inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                inner
                    .planner
                    .gate_check(&capacity_result_json, &checkpoints_json)
            })),
            "gate_check",
        )
    }

    /// 压缩候选评估：评估哪些消息区间适合压缩。
    #[napi]
    pub fn evaluate_candidates(
        &self,
        session_id: String,
        messages_json: String,
        checkpoints_json: String,
    ) -> Result<String> {
        let inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                inner
                    .planner
                    .evaluate_candidates(&session_id, &messages_json, &checkpoints_json)
            })),
            "evaluate_candidates",
        )
    }

    /// 抽取式兜底压缩（路径 B）：不依赖模型，永远可用。
    #[napi]
    pub fn extractive_compress(&self, messages_json: String, max_tokens: u32) -> Result<String> {
        let inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                inner
                    .compactor
                    .extractive_compress(&messages_json, max_tokens)
            })),
            "extractive_compress",
        )
    }

    /// 抽取式接续摘要（model-free，unmarked-summary 路径）。
    #[napi]
    pub fn extractive_summarize(
        &self,
        model_id: String,
        messages_json: String,
        max_tokens: u32,
    ) -> Result<String> {
        let inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                inner.compactor.extractive_summarize(
                    &inner.tokenizer,
                    &model_id,
                    &messages_json,
                    max_tokens,
                )
            })),
            "extractive_summarize",
        )
    }
    /// 更新密度样本：TS 侧推送 usage 数据，Rust 侧用 CUSUM 检测系统性偏差。
    #[napi]
    pub fn update_density(
        &self,
        session_id: String,
        estimated_input: u32,
        actual_prompt_tokens: u32,
        content_type: String,
    ) -> Result<()> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                inner.capacity.update_density(
                    &session_id,
                    estimated_input,
                    actual_prompt_tokens,
                    &content_type,
                )
            })),
            "update_density",
        )
    }

    /// 使指定会话的派生缓存失效。
    #[napi]
    pub fn invalidate(&self, session_id: String, reason: String) -> Result<()> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                inner.cache_registry.invalidate(&session_id, &reason)
            })),
            "invalidate",
        )
    }

    /// 预热指定会话的派生缓存（从 TS 侧持久化数据重建）。
    #[napi]
    pub fn warmup(&self, session_id: String, messages_json: String) -> Result<()> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        unwrap_catch(
            catch_unwind(AssertUnwindSafe(|| {
                inner.tokenizer.warmup(&session_id, &messages_json)
            })),
            "warmup",
        )
    }
}

// ============================================================================
// #[cfg(test)] —— Rust 单元测试
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    fn default_config_json() -> String {
        serde_json::to_string(&EngineConfig::default()).unwrap()
    }

    /// 200K 窗口的配置（用于 gate 测试）
    fn config_json_200k() -> String {
        let mut cfg = EngineConfig::default();
        cfg.clip_threshold = 120_000;
        cfg.rebase_threshold = 156_000;
        cfg.compact_threshold = 80_000;
        cfg.force_threshold = 170_000;
        cfg.reject_threshold = 190_000;
        serde_json::to_string(&cfg).unwrap()
    }

    #[test]
    fn test_engine_config_default() {
        let config = EngineConfig::default();
        // 验证阈值链：compact < clip < rebase < force < reject
        assert!(config.compact_threshold < config.clip_threshold);
        assert!(config.clip_threshold < config.rebase_threshold);
        assert!(config.rebase_threshold < config.force_threshold);
        assert!(config.force_threshold < config.reject_threshold);
        // 验证迟滞合理
        assert!(config.compact_hyst > 0);
        assert!(config.clip_hyst > config.compact_hyst);
        // 验证保护区
        assert!(config.protected_recent_rounds > 0);
        assert!(config.visible_output_floor > 0);
    }

    #[test]
    fn test_clip_ledger_new() {
        let config_json = default_config_json();
        let ledger = ClipLedger::new(config_json);
        assert!(ledger.is_ok());
    }

    #[test]
    fn test_capacity_compute_empty_messages() {
        let config_json = default_config_json();
        let ledger = ClipLedger::new(config_json).unwrap();
        let result = ledger.capacity_compute(
            "test-session".to_string(),
            "deepseek-chat".to_string(),
            "[]".to_string(),
            None,
            None,
        );
        assert!(result.is_ok());
        let parsed: serde_json::Value = serde_json::from_str(&result.unwrap()).unwrap();
        assert!(parsed["effectiveWindow"].as_u64().unwrap() > 0);
        assert_eq!(parsed["estimatedInput"].as_u64().unwrap(), 0);
    }

    #[test]
    fn test_gate_check_normal() {
        let config_json = config_json_200k();
        let ledger = ClipLedger::new(config_json).unwrap();
        let cap = r#"{"sessionId":"test","modelId":"deepseek-chat","round":1,"effectiveWindow":200000,"estimatedInput":50000,"utilizationPct":25.0,"remainingBudget":150000,"modelMaxOutput":8192,"reasoningReserve":0,"windowSource":"model","tokenizedInput":50000,"prefixCacheHit":false,"densityCoefficients":{"zh":1.9,"en":4.0,"code":3.0,"mixed":2.8},"estimateErrorPct":0.0,"phantomTokens":2000,"stallDetected":false,"stallRounds":0}"#;
        let cps = r#"[]"#;
        let result = ledger.gate_check(cap.to_string(), cps.to_string());
        assert!(result.is_ok());
        let parsed: serde_json::Value = serde_json::from_str(&result.unwrap()).unwrap();
        assert_eq!(parsed["action"].as_str().unwrap(), "none");
    }

    #[test]
    fn test_gate_check_nudge() {
        let config_json = config_json_200k();
        let ledger = ClipLedger::new(config_json).unwrap();
        let cap = r#"{"sessionId":"test","modelId":"deepseek-chat","round":1,"effectiveWindow":200000,"estimatedInput":130000,"utilizationPct":65.0,"remainingBudget":70000,"modelMaxOutput":8192,"reasoningReserve":0,"windowSource":"model","tokenizedInput":130000,"prefixCacheHit":false,"densityCoefficients":{"zh":1.9,"en":4.0,"code":3.0,"mixed":2.8},"estimateErrorPct":0.0,"phantomTokens":2000,"stallDetected":false,"stallRounds":0}"#;
        let cps = r#"[]"#;
        let result = ledger.gate_check(cap.to_string(), cps.to_string());
        assert!(result.is_ok());
        let parsed: serde_json::Value = serde_json::from_str(&result.unwrap()).unwrap();
        assert!(parsed["action"].as_str().unwrap().contains("nudge"));
    }

    #[test]
    fn test_gate_check_force() {
        let config_json = config_json_200k();
        let ledger = ClipLedger::new(config_json).unwrap();
        let cap = r#"{"sessionId":"test","modelId":"deepseek-chat","round":1,"effectiveWindow":200000,"estimatedInput":199500,"totalTokens":199500,"maxTokens":2000,"reasoningReserve":1000,"forceAttempted":false}"#;
        let cps = r#"[]"#;
        let result = ledger.gate_check(cap.to_string(), cps.to_string());
        assert!(result.is_ok());
        let parsed: serde_json::Value = serde_json::from_str(&result.unwrap()).unwrap();
        assert_eq!(parsed["action"].as_str().unwrap(), "force_soft");
    }

    #[test]
    fn test_extractive_compress() {
        let config_json = default_config_json();
        let ledger = ClipLedger::new(config_json).unwrap();
        let msgs = r#"[{"role":"system","content":"You are a helpful assistant."},{"role":"user","content":"msg1 xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"},{"role":"assistant","content":"resp1 yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy"},{"role":"user","content":"msg2"},{"role":"assistant","content":"resp2"},{"role":"user","content":"msg3"},{"role":"assistant","content":"resp3"},{"role":"user","content":"msg4 long message that has more tokens to compress"},{"role":"assistant","content":"resp4 also a longer response with more content to make it worth compressing"}]"#;
        let result = ledger.extractive_compress(msgs.to_string(), 10_000);
        assert!(result.is_ok());
        let parsed: serde_json::Value = serde_json::from_str(&result.unwrap()).unwrap();
        assert!(parsed["compressedTokens"].as_u64().unwrap() > 0);
        // 4 轮旧对话在默认 3 轮保护下必须折成一页，且 token 真下降
        let method = parsed["method"].as_str().unwrap();
        assert_eq!(method, "fold_page", "4 轮旧对话应折页，实际: {}", method);
        assert!(
            parsed["originalTokens"].as_u64().unwrap()
                > parsed["compressedTokens"].as_u64().unwrap(),
            "折叠后 token 必须严格下降"
        );
        let input: Vec<serde_json::Value> = serde_json::from_str(msgs).unwrap();
        for m in parsed["compressedMessages"].as_array().unwrap() {
            let is_page = m["content"]
                .as_str()
                .map(|c| c.contains("<ctx_fold"))
                .unwrap_or(false);
            if is_page {
                continue;
            }
            assert!(input.contains(m), "输出里出现了被修改过的消息：{:?}", m);
        }
    }

    #[test]
    fn test_invalidate() {
        let config_json = default_config_json();
        let ledger = ClipLedger::new(config_json).unwrap();
        let result = ledger.invalidate("test-session".to_string(), "Manual".to_string());
        assert!(result.is_ok());
    }
}
