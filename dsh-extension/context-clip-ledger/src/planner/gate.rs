// src/planner/gate.rs —— 闸门判定逻辑

use crate::config::EngineConfig;
use serde::{Deserialize, Serialize};

/// 闸门判定结果
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GateResult {
    pub action: String, // none | nudge_compact | nudge_clip | nudge_rebase | force_soft | emergency_clear | reject
    pub reason: String,
    pub urgency: String, // "low" | "medium" | "high" | "critical"
    pub suggested_range: Option<RangeHint>,
    pub nudge_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RangeHint {
    pub start_seq: u32,
    pub end_seq: u32,
    pub estimated_savings: u64,
}

/// 闸门判定入口。
pub fn gate_check(
    config: &EngineConfig,
    capacity_result_json: &str,
    checkpoints_json: &str,
) -> Result<String, String> {
    let cap: super::super::capacity::compute::CapacityResult =
        serde_json::from_str(capacity_result_json)
            .map_err(|e| format!("Failed to parse capacity_result: {}", e))?;

    let checkpoints: Vec<CheckpointInfo> = serde_json::from_str(checkpoints_json)
        .map_err(|e| format!("Failed to parse checkpoints: {}", e))?;

    let result = evaluate(config, &cap, &checkpoints);

    serde_json::to_string(&result).map_err(|e| format!("Failed to serialize GateResult: {}", e))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckpointInfo {
    pub ref_id: String,
    pub covered_start: u32,
    pub covered_end: u32,
    pub tokens: u64,
    pub status: String, // "active" | "archived"
}

fn evaluate(
    config: &EngineConfig,
    cap: &super::super::capacity::compute::CapacityResult,
    checkpoints: &[CheckpointInfo],
) -> GateResult {
    let window = cap.effective_window;
    let total = if cap.total_tokens > 0 {
        cap.total_tokens
    } else {
        cap.estimated_input
    };
    let floor = if cap.floor_tokens > 0 {
        cap.floor_tokens
    } else {
        cap.sys_tokens + cap.checkpoint_tokens + cap.tail_tokens
    };
    let compact_at = if cap.compact_at > 0 {
        cap.compact_at
    } else {
        config.compact_threshold
    };
    let clip_floor = if cap.clip_floor > 0 {
        cap.clip_floor
    } else {
        config.clip_threshold
    };
    let ceiling = if cap.ceiling > 0 {
        cap.ceiling
    } else {
        config.rebase_threshold
    };

    // 0) 硬不变量优先：发送视图必须装得下
    if total + cap.max_tokens + cap.reasoning_reserve > window {
        if !cap.force_attempted {
            return GateResult {
                action: "force_soft".to_string(),
                reason: format!(
                    "total {} + max_tokens {} + reserve {} > window {}，执行 force_soft（保留保护区）",
                    total, cap.max_tokens, cap.reasoning_reserve, window
                ),
                urgency: "critical".to_string(),
                suggested_range: None,
                nudge_message: None,
            };
        }
        if !cap.emergency_attempted {
            return GateResult {
                action: "emergency_clear".to_string(),
                reason: "force_soft 后仍装不下，执行 emergency_clear".to_string(),
                urgency: "critical".to_string(),
                suggested_range: None,
                nudge_message: None,
            };
        }
        return GateResult {
            action: "reject".to_string(),
            reason: "force_soft + emergency_clear 后仍装不下，拒绝发送".to_string(),
            urgency: "critical".to_string(),
            suggested_range: None,
            nudge_message: None,
        };
    }

    // 1) rebase：不可压缩底座触顶（Floor，不是 Total）
    if floor >= ceiling {
        return GateResult {
            action: "nudge_rebase".to_string(),
            reason: format!("Floor {} >= ceiling {}，不可压缩底座触顶", floor, ceiling),
            urgency: "high".to_string(),
            suggested_range: None,
            // 面向模型一律用剪报语言（概念见系统提示「ContextClipLedger」一节）
            nudge_message: Some(
                "⚠️ 册子太厚了（不只是桌上那几期）。按系统提示「ContextClipLedger」一节的 \
ctx_rebase 规矩，把下方区间整本重编为一册 R{N}：旧页作废，重编后再接着剪。"
                    .to_string(),
            ),
        };
    }

    // 2) compact：每 epoch 一次，优先于 clip
    if total > compact_at && cap.compacted_at_epoch < cap.rebase_epoch {
        return GateResult {
            action: "nudge_compact".to_string(),
            reason: format!(
                "Total {} > compactAt {} 且本 epoch 未 compact",
                total, compact_at
            ),
            urgency: "medium".to_string(),
            suggested_range: suggest_range(checkpoints, config.compact_target_tokens),
            nudge_message: Some(
                "桌上的报纸积压了。按系统提示「ContextClipLedger」一节的 ctx_compact 规矩， \
把下方区间一次剪完装订（seg{N}）：一格都别落下，最老的一段也要剪。"
                    .to_string(),
            ),
        };
    }

    // 3) clip：底座未触顶，按增长门反复减速
    if total >= clip_floor
        && floor < ceiling
        && total.saturating_sub(cap.last_clip_total) >= cap.min_growth
    {
        return GateResult {
            action: "nudge_clip".to_string(),
            reason: format!(
                "Total {} >= clipFloor {}，Floor {} < ceiling {}，增长 {} >= {}",
                total,
                clip_floor,
                floor,
                ceiling,
                total.saturating_sub(cap.last_clip_total),
                cap.min_growth
            ),
            urgency: "medium".to_string(),
            suggested_range: None,
            nudge_message: Some(
                "按系统提示「ContextClipLedger」一节的 ctx_clip 规矩，为下面的每格写剪报文字： \
编号由插件给，一格不能少、不能改名。"
                    .to_string(),
            ),
        };
    }

    // 4) 正常
    GateResult {
        action: "none".to_string(),
        reason: format!("Total {}，正常", total),
        urgency: "low".to_string(),
        suggested_range: None,
        nudge_message: None,
    }
}

/// 建议压缩区间：找到最旧的 active 检查点覆盖范围。
fn suggest_range(checkpoints: &[CheckpointInfo], target_tokens: u64) -> Option<RangeHint> {
    let active: Vec<_> = checkpoints
        .iter()
        .filter(|c| c.status == "active")
        .collect();

    if active.is_empty() {
        return None;
    }

    // 找最旧的 active 检查点
    let oldest = active.iter().min_by_key(|c| c.covered_start)?;

    Some(RangeHint {
        start_seq: oldest.covered_start,
        end_seq: oldest.covered_end,
        estimated_savings: oldest.tokens.saturating_sub(target_tokens),
    })
}

// ============================================================================
// #[cfg(test)]
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::EngineConfig;

    fn make_config() -> EngineConfig {
        let mut config = EngineConfig::default();
        // 缩放到 200K 窗口（默认是 1M 窗口）
        config.clip_threshold = 120_000; // 60% of 200K
        config.rebase_threshold = 156_000; // 78% of 200K
        config.compact_threshold = 80_000; // 40% of 200K
        config.force_threshold = 170_000; // 85% of 200K
        config.reject_threshold = 190_000; // 95% of 200K
        config
    }

    #[test]
    fn test_gate_normal() {
        let config = make_config();
        let cap = r#"{"sessionId":"test","modelId":"deepseek-chat","round":1,"effectiveWindow":200000,"estimatedInput":50000,"utilizationPct":25.0,"remainingBudget":150000,"modelMaxOutput":8192,"reasoningReserve":0,"windowSource":"model","tokenizedInput":50000,"prefixCacheHit":false,"densityCoefficients":{"zh":1.9,"en":4.0,"code":3.0,"mixed":2.8},"estimateErrorPct":0.0,"phantomTokens":2000,"stallDetected":false,"stallRounds":0}"#;
        let cps = r#"[]"#;
        let result = gate_check(&config, cap, cps).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&result).unwrap();
        assert_eq!(parsed["action"], "none");
        assert_eq!(parsed["urgency"], "low");
    }

    #[test]
    fn test_gate_nudge_compact() {
        let config = make_config();
        let cap = r#"{"effectiveWindow":200000,"estimatedInput":130000,"totalTokens":130000,"compactAt":120000,"compactedAtEpoch":0,"rebaseEpoch":1}"#;
        let cps = r#"[]"#;
        let result = gate_check(&config, cap, cps).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&result).unwrap();
        assert_eq!(parsed["action"], "nudge_compact");
        assert!(
            parsed["nudgeMessage"]
                .as_str()
                .unwrap()
                .contains("ctx_compact")
        );
    }

    #[test]
    fn test_gate_nudge_clip() {
        let config = make_config();
        let cap = r#"{"effectiveWindow":200000,"estimatedInput":130000,"totalTokens":130000,"compactAt":120000,"compactedAtEpoch":1,"rebaseEpoch":1,"clipFloor":120000,"ceiling":156000,"floorTokens":100000,"lastClipTotal":0,"minGrowth":0}"#;
        let cps = r#"[]"#;
        let result = gate_check(&config, cap, cps).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&result).unwrap();
        assert_eq!(parsed["action"], "nudge_clip");
        assert!(
            parsed["nudgeMessage"]
                .as_str()
                .unwrap()
                .contains("ctx_clip")
        );
    }

    #[test]
    fn test_gate_nudge_rebase() {
        let config = make_config();
        let cap = r#"{"effectiveWindow":200000,"estimatedInput":160000,"totalTokens":160000,"floorTokens":160000,"ceiling":156000}"#;
        let cps = r#"[]"#;
        let result = gate_check(&config, cap, cps).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&result).unwrap();
        assert_eq!(parsed["action"], "nudge_rebase");
        assert!(
            parsed["nudgeMessage"]
                .as_str()
                .unwrap()
                .contains("ctx_rebase")
        );
    }

    #[test]
    fn test_gate_force_soft() {
        let config = make_config();
        let cap = r#"{"effectiveWindow":200000,"estimatedInput":199500,"totalTokens":199500,"maxTokens":2000,"reasoningReserve":1000,"forceAttempted":false}"#;
        let cps = r#"[]"#;
        let result = gate_check(&config, cap, cps).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&result).unwrap();
        assert_eq!(parsed["action"], "force_soft");
        assert_eq!(parsed["urgency"], "critical");
    }

    #[test]
    fn test_gate_emergency_clear() {
        let config = make_config();
        let cap = r#"{"effectiveWindow":200000,"estimatedInput":199500,"totalTokens":199500,"maxTokens":2000,"reasoningReserve":1000,"forceAttempted":true,"emergencyAttempted":false}"#;
        let cps = r#"[]"#;
        let result = gate_check(&config, cap, cps).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&result).unwrap();
        assert_eq!(parsed["action"], "emergency_clear");
    }

    #[test]
    fn test_gate_reject() {
        let config = make_config();
        let cap = r#"{"effectiveWindow":200000,"estimatedInput":199500,"totalTokens":199500,"maxTokens":2000,"reasoningReserve":1000,"forceAttempted":true,"emergencyAttempted":true}"#;
        let cps = r#"[]"#;
        let result = gate_check(&config, cap, cps).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&result).unwrap();
        assert_eq!(parsed["action"], "reject");
    }

    #[test]
    fn test_suggest_range_with_active_checkpoints() {
        let cps = vec![CheckpointInfo {
            ref_id: "c1".to_string(),
            covered_start: 2,
            covered_end: 100,
            tokens: 80000,
            status: "active".to_string(),
        }];
        let hint = suggest_range(&cps, 50000);
        assert!(hint.is_some());
        let hint = hint.unwrap();
        assert_eq!(hint.start_seq, 2);
        assert_eq!(hint.end_seq, 100);
        assert_eq!(hint.estimated_savings, 30000);
    }

    #[test]
    fn test_suggest_range_empty() {
        let cps: Vec<CheckpointInfo> = vec![];
        let hint = suggest_range(&cps, 50000);
        assert!(hint.is_none());
    }
}
