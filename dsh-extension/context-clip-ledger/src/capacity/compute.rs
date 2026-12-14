// src/capacity/compute.rs —— 联合计算：分词 + 窗口解析 + 密度校准 + 幻影计算

use super::density::DensityCalibrator;
use super::window;
use crate::config::EngineConfig;
use crate::tokenizer::Tokenizer;
use serde::{Deserialize, Serialize};

/// 容量计算结果——所有消费者读同一个结构。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CapacityResult {
    pub session_id: String,
    pub model_id: String,
    pub round: u32,

    // 窗口
    pub effective_window: u64,
    pub model_max_output: u64,
    pub reasoning_reserve: u64,
    pub window_source: String,

    // 分词
    pub estimated_input: u64,
    pub tokenized_input: u64,
    pub prefix_cache_hit: bool,

    // 密度
    pub density_coefficients: DensitySnapshot,
    pub estimate_error_pct: f64, // 带符号：负=低估，正=高估

    // 幻影
    pub phantom_tokens: u64, // tools schema + system prompt 等固定开销

    // 输出预算
    pub max_tokens: u64,
    pub visible_output_floor: u64,

    // 剩余
    pub remaining_budget: u64, // effective_window - estimated_input - phantom_tokens
    pub utilization_pct: f64,  // (estimated_input + phantom_tokens) / effective_window × 100

    // 状态
    pub needs_compaction: bool,
    pub needs_force: bool,
    pub gate_action: String, // "none" | "nudge" | "force_compact" | "force_rebase"

    // 三操作模型的新字段（TS 侧填充；Rust compute 默认 0）
    pub total_tokens: u64,
    pub sys_tokens: u64,
    pub checkpoint_tokens: u64,
    pub tail_tokens: u64,
    pub floor_tokens: u64,
    pub base_mark: u64,
    pub compact_at: u64,
    pub clip_floor: u64,
    pub ceiling: u64,
    pub min_growth: u64,
    pub last_clip_total: u64,
    pub rebase_epoch: i64,
    pub compacted_at_epoch: i64,
    pub force_attempted: bool,
    pub emergency_attempted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DensitySnapshot {
    pub zh: f64,
    pub en: f64,
    pub code: f64,
    pub mixed: f64,
}

/// 每条消息的结构开销（role、分隔符、JSON 包装）近似值。
const PER_MESSAGE_OVERHEAD: u64 = 4;

/// 把消息数组压成"真正会被模型读到"的规范文本：
/// role 与 content 拼接，保留顺序，去掉 JSON 键名/引号/转义这些不计费噪音。
fn canonical_text(messages: &[serde_json::Value]) -> String {
    let mut out = String::new();
    for m in messages {
        let role = m.get("role").and_then(|r| r.as_str()).unwrap_or("");
        out.push_str(role);
        out.push('\n');
        match m.get("content") {
            Some(serde_json::Value::String(s)) => out.push_str(s),
            Some(serde_json::Value::Array(blocks)) => {
                for b in blocks {
                    if let Some(t) = b.get("text").and_then(|t| t.as_str()) {
                        out.push_str(t);
                    }
                }
            }
            _ => {}
        }
        out.push('\n');
    }
    out
}

/// 联合计算入口。
pub fn compute(
    config: &EngineConfig,
    tokenizer: &mut Tokenizer,
    density: &DensityCalibrator,
    session_id: &str,
    model_id: &str,
    messages_json: &str,
    tools_schema_json: Option<&str>,
    config_overrides_json: Option<&str>,
) -> Result<String, String> {
    // 1. 解析消息 JSON
    let messages: Vec<serde_json::Value> = serde_json::from_str(messages_json)
        .map_err(|e| format!("Failed to parse messages_json: {}", e))?;

    // 2. 窗口解析
    let overrides: Option<serde_json::Value> = config_overrides_json
        .map(|s| serde_json::from_str(s).ok())
        .flatten();
    let window_config = window::resolve_window(model_id, overrides.as_ref());

    // 3. 幻影计算（tools schema + system prompt 固定开销）
    let phantom_tokens = compute_phantom(config, tools_schema_json);

    // 4. 密度估算（chars / 系数）：保留为"估算值"，用于误差校准
    let density_coef = density.get_coefficients();
    let estimated_input = estimate_input_tokens(&messages, density_coef);

    // 4b. 真实分词（tiktoken + 前缀缓存）。
    //     这是"分词"与"估算"的唯一汇合点：tokenized_input 是真实 token 数，
    //     estimated_input 只作为密度估算保留（estimate_error_pct 用来校准系数）。
    //     之前这里直接 tokenized_input = estimated_input（TODO 未做），
    //     等于整个 tiktoken 子系统只被 new + warmup，从未真正参与容量计算。
    let canonical = canonical_text(&messages);
    let prefix_hash = xxhash_rust::xxh3::xxh3_64(canonical.as_bytes());
    let (tokenized_input, prefix_cache_hit) =
        match tokenizer.tokenize(session_id, prefix_hash, &canonical, model_id) {
            Ok(r) => (
                // 每条消息还有 role/分隔等结构开销，按固定 4 token/条近似
                r.token_count as u64 + (messages.len() as u64) * PER_MESSAGE_OVERHEAD,
                r.cache_hit,
            ),
            // 分词失败不能挡住主流程：退回密度估算（保守值由 budget_input 保证）
            Err(_) => (estimated_input, false),
        };

    // 预算取两者较大值：宁可保守（I4 硬不变量），也不赌估算偏低。
    let budget_input = tokenized_input.max(estimated_input);

    // 5. 输出预算计算
    let visible_output_floor = config.visible_output_floor;
    let max_tokens = compute_max_tokens(
        window_config.effective_window,
        budget_input,
        phantom_tokens,
        window_config.model_max_output,
        window_config.reasoning_reserve,
        visible_output_floor,
    );

    // 6. 剩余预算
    let remaining_budget = window_config
        .effective_window
        .saturating_sub(budget_input)
        .saturating_sub(phantom_tokens);

    let utilization_pct =
        (budget_input + phantom_tokens) as f64 / window_config.effective_window as f64 * 100.0;

    // 7. 闸门判定
    let (needs_compaction, needs_force, gate_action) =
        determine_gate(config, utilization_pct, remaining_budget, max_tokens);

    let result = CapacityResult {
        session_id: session_id.to_string(),
        model_id: model_id.to_string(),
        round: 0, // 由 TS 侧填充
        effective_window: window_config.effective_window,
        model_max_output: window_config.model_max_output,
        reasoning_reserve: window_config.reasoning_reserve,
        window_source: window_config.source,
        estimated_input,
        tokenized_input,
        prefix_cache_hit,
        density_coefficients: DensitySnapshot {
            zh: density_coef.zh,
            en: density_coef.en,
            code: density_coef.code,
            mixed: density_coef.mixed,
        },
        estimate_error_pct: if tokenized_input > 0 {
            (estimated_input as f64 - tokenized_input as f64) / tokenized_input as f64 * 100.0
        } else {
            0.0
        }, // 带符号：负=密度估算偏低
        phantom_tokens,
        max_tokens,
        visible_output_floor,
        remaining_budget,
        utilization_pct,
        needs_compaction,
        needs_force,
        gate_action,
        ..Default::default()
    };

    serde_json::to_string(&result).map_err(|e| format!("Failed to serialize CapacityResult: {}", e))
}

/// 幻影计算：tools schema + system prompt 固定开销。
fn compute_phantom(config: &EngineConfig, tools_schema_json: Option<&str>) -> u64 {
    let mut phantom = config.phantom_system_prompt;

    if let Some(schema) = tools_schema_json {
        // 粗略估算：每字符约 0.25 token（英文）
        phantom += (schema.len() as f64 * 0.25).ceil() as u64;
    }

    phantom
}

/// 估算输入 token 数（基于密度系数）。
fn estimate_input_tokens(
    messages: &[serde_json::Value],
    coefficients: &super::density::DensityCoefficients,
) -> u64 {
    let mut total = 0u64;

    for msg in messages {
        let content = msg.get("content").and_then(|v| v.as_str()).unwrap_or("");
        let role = msg.get("role").and_then(|v| v.as_str()).unwrap_or("user");

        // 按角色判断内容类型
        let content_type = match role {
            "system" => "mixed",
            "assistant" => {
                // 简单启发式：含代码块 → code
                if content.contains("```") {
                    "code"
                } else {
                    "mixed"
                }
            }
            _ => "mixed",
        };

        let coef = match content_type {
            "zh" => coefficients.zh,
            "en" => coefficients.en,
            "code" => coefficients.code,
            _ => coefficients.mixed,
        };

        let chars = content.chars().count() as f64;
        total += (chars / coef).ceil() as u64;
    }

    total
}

/// 输出预算计算。
fn compute_max_tokens(
    effective_window: u64,
    estimated_input: u64,
    phantom_tokens: u64,
    model_max_output: u64,
    reasoning_reserve: u64,
    visible_output_floor: u64,
) -> u64 {
    let available = effective_window
        .saturating_sub(estimated_input)
        .saturating_sub(phantom_tokens)
        .saturating_sub(reasoning_reserve);

    let clamped = available.min(model_max_output);

    // 不能低于可见输出下限
    clamped.max(visible_output_floor)
}

/// 闸门判定。
fn determine_gate(
    config: &EngineConfig,
    utilization_pct: f64,
    remaining_budget: u64,
    max_tokens: u64,
) -> (bool, bool, String) {
    // 路径 B 强制压缩：剩余预算不足以容纳最小输出
    if remaining_budget < config.visible_output_floor {
        return (true, true, "force_compact".to_string());
    }

    // 重整阈值：利用率超过重整阈值（百分比换算）
    let rebase_pct = config.rebase_threshold as f64 / config.reject_threshold as f64 * 100.0;
    if utilization_pct > rebase_pct {
        return (true, false, "nudge_rebase".to_string());
    }

    // 路径 A nudge：利用率超过 clip 阈值（百分比换算）
    let clip_pct = config.clip_threshold as f64 / config.reject_threshold as f64 * 100.0;
    if utilization_pct > clip_pct {
        return (true, false, "nudge".to_string());
    }

    (false, false, "none".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capacity::density::DensityCalibrator;
    use crate::config::EngineConfig;

    fn run(session: &str, msgs: &str, tools: Option<&str>) -> (serde_json::Value, String) {
        let config = EngineConfig::default();
        let mut tokenizer = Tokenizer::new(&config);
        let density = DensityCalibrator::new(&config);
        let raw = compute(
            &config,
            &mut tokenizer,
            &density,
            session,
            "deepseek-chat",
            msgs,
            tools,
            None,
        )
        .expect("compute 不应失败");
        (serde_json::from_str(&raw).expect("结果应为合法 JSON"), raw)
    }

    fn msgs(content: &str) -> String {
        serde_json::json!([{ "role": "user", "content": content }]).to_string()
    }

    #[test]
    fn 空输入时估算与分词都为零() {
        let (cap, _) = run("s-empty", "[]", None);
        assert_eq!(cap["estimatedInput"], 0);
        assert_eq!(cap["tokenizedInput"], 0);
    }

    #[test]
    fn 中文不被密度估算低估() {
        let text = "这是一段用于验证分词精度的中文文本，包含标点与数字 12345。".repeat(20);
        let (cap, _) = run("s-zh", &msgs(&text), None);
        let estimated = cap["estimatedInput"].as_u64().unwrap();
        let tokenized = cap["tokenizedInput"].as_u64().unwrap();
        assert!(tokenized > 0);
        assert!(
            tokenized > estimated,
            "中文真实 token({}) 应高于密度估算({})",
            tokenized,
            estimated
        );
        assert!(
            cap["estimateErrorPct"].as_f64().unwrap() < 0.0,
            "误差应为负（估算偏低）"
        );
    }

    #[test]
    fn 输出预算不超过模型上限且不低于可见下限() {
        let (cap, _) = run("s-budget", &msgs("hello world"), None);
        let max_tokens = cap["maxTokens"].as_u64().unwrap();
        let model_max = cap["modelMaxOutput"].as_u64().unwrap();
        let floor = cap["visibleOutputFloor"].as_u64().unwrap();
        assert!(model_max > 0, "窗口解析必须给出模型输出上限");
        assert!(max_tokens <= model_max);
        assert!(max_tokens >= floor.min(model_max));
    }

    #[test]
    fn 剩余预算等于窗口减输入减幻影() {
        let (cap, _) = run("s-remain", &msgs("hello"), None);
        let window = cap["effectiveWindow"].as_u64().unwrap();
        let input = cap["tokenizedInput"]
            .as_u64()
            .unwrap()
            .max(cap["estimatedInput"].as_u64().unwrap());
        let phantom = cap["phantomTokens"].as_u64().unwrap();
        let remaining = cap["remainingBudget"].as_u64().unwrap();
        assert_eq!(
            remaining,
            window.saturating_sub(input).saturating_sub(phantom)
        );
    }

    #[test]
    fn 同一会话同一内容命中前缀缓存() {
        // 必须复用同一个 Tokenizer（缓存挂在它上面），不能每次 new
        let config = EngineConfig::default();
        let mut tokenizer = Tokenizer::new(&config);
        let density = DensityCalibrator::new(&config);
        let text = "prefix cache probe ".repeat(40);
        let body = msgs(&text);
        let one: serde_json::Value = serde_json::from_str(
            &compute(
                &config,
                &mut tokenizer,
                &density,
                "s-cache",
                "deepseek-chat",
                &body,
                None,
                None,
            )
            .unwrap(),
        )
        .unwrap();
        let two: serde_json::Value = serde_json::from_str(
            &compute(
                &config,
                &mut tokenizer,
                &density,
                "s-cache",
                "deepseek-chat",
                &body,
                None,
                None,
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(two["tokenizedInput"], one["tokenizedInput"]);
        assert_eq!(two["prefixCacheHit"], true, "第二次必须命中原生前缀缓存");
    }

    #[test]
    fn 带ToolsSchema时幻影Token更大() {
        let tools = r#"{"type":"object","properties":{"a":{"type":"string"}}}"#;
        let (without, _) = run("s-tools-a", &msgs("hi"), None);
        let (with, _) = run("s-tools-b", &msgs("hi"), Some(tools));
        let base = without["phantomTokens"].as_u64().unwrap();
        let with_tools = with["phantomTokens"].as_u64().unwrap();
        assert!(with_tools > base, "带 tools schema 的幻影 token 应更大");
    }
}
