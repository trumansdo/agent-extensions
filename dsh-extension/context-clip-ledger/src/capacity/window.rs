// src/capacity/window.rs —— 五层窗口解析链（L0–L4）

use serde::{Deserialize, Serialize};

/// 窗口解析结果——每字段带 source 标注来源。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowConfig {
    pub effective_window: u64,
    pub model_max_output: u64,
    pub reasoning_reserve: u64,
    pub source: String, // 最终生效的配置层
}

/// 五层配置覆盖链：
///   L0: 全局默认（200K）
///   L1: 模型族（如 deepseek → 1M）
///   L2: 模型 ID（如 deepseek-v3 → 1M）
///   L3: 会话级覆盖（sessions.config_json）
///   L4: 运行时修正（provider 返回的实际窗口）
///
/// 优先级：L4 > L3 > L2 > L1 > L0
pub fn resolve_window(
    model_id: &str,
    config_overrides: Option<&serde_json::Value>,
) -> WindowConfig {
    // L0: 全局默认
    let mut window = 200_000u64;
    let mut max_output = 32_000u64;
    let mut reasoning_reserve = 8_000u64;
    let mut source = "L0:global_default";

    // L1: 模型族
    if model_id.starts_with("deepseek") {
        window = 1_000_000;
        max_output = 32_000;
        reasoning_reserve = 8_000;
        source = "L1:model_family(deepseek)";
    } else if model_id.starts_with("claude") {
        window = 200_000;
        max_output = 8_192;
        reasoning_reserve = 4_000;
        source = "L1:model_family(claude)";
    }

    // L2: 模型 ID 精确匹配
    match model_id {
        "deepseek-v3" | "deepseek-v3-0324" => {
            window = 1_000_000;
            source = "L2:model_id(deepseek-v3)";
        }
        "deepseek-r1" => {
            window = 1_000_000;
            reasoning_reserve = 16_000;
            source = "L2:model_id(deepseek-r1)";
        }
        _ => {}
    }

    // L3: 会话级覆盖
    if let Some(overrides) = config_overrides {
        if let Some(w) = overrides.get("effectiveWindow").and_then(|v| v.as_u64()) {
            window = w;
            source = "L3:session_override";
        }
        if let Some(m) = overrides.get("modelMaxOutput").and_then(|v| v.as_u64()) {
            max_output = m;
        }
        if let Some(r) = overrides.get("reasoningReserve").and_then(|v| v.as_u64()) {
            reasoning_reserve = r;
        }
    }

    WindowConfig {
        effective_window: window,
        model_max_output: max_output,
        reasoning_reserve,
        source: source.to_string(),
    }
}
