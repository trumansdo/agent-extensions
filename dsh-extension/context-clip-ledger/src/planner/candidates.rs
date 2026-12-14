// src/planner/candidates.rs —— 压缩候选评估

use serde::{Deserialize, Serialize};
use crate::config::EngineConfig;

/// 候选评估结果
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CandidateResult {
    pub candidates: Vec<CompressCandidate>,
    pub total_savings: u64,
    pub recommendation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompressCandidate {
    pub start_seq: u32,
    pub end_seq: u32,
    pub estimated_tokens: u64,
    pub compressible_tokens: u64,
    pub content_type: String,
    pub has_tool_calls: bool,
    pub priority: u32, // 1=最高
}

/// 候选评估入口。
pub fn evaluate_candidates(
    config: &EngineConfig,
    _session_id: &str,
    messages_json: &str,
    checkpoints_json: &str,
) -> Result<String, String> {
    let messages: Vec<serde_json::Value> = serde_json::from_str(messages_json)
        .map_err(|e| format!("Failed to parse messages_json: {}", e))?;

    let checkpoints: Vec<CheckpointInfo> = serde_json::from_str(checkpoints_json)
        .map_err(|e| format!("Failed to parse checkpoints: {}", e))?;

    let result = evaluate(config, &messages, &checkpoints);

    serde_json::to_string(&result)
        .map_err(|e| format!("Failed to serialize CandidateResult: {}", e))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckpointInfo {
    pub ref_id: String,
    pub covered_start: u32,
    pub covered_end: u32,
    pub tokens: u64,
    pub status: String,
}

fn evaluate(
    config: &EngineConfig,
    messages: &[serde_json::Value],
    checkpoints: &[CheckpointInfo],
) -> CandidateResult {
    let mut candidates = Vec::new();

    // 找到所有未被检查点覆盖的消息区间
    let covered_ranges: Vec<(u32, u32)> = checkpoints
        .iter()
        .filter(|c| c.status == "active")
        .map(|c| (c.covered_start, c.covered_end))
        .collect();

    // 简化实现：按固定窗口大小评估候选区间
    let window_size = config.cp_granularity;
    let total_messages = messages.len() as u32;

    let mut start = 0u32;
    while start < total_messages {
        let end = (start + window_size as u32).min(total_messages);

        // 检查是否已被覆盖
        let is_covered = covered_ranges
            .iter()
            .any(|(cs, ce)| *cs <= start && end <= *ce);

        if !is_covered {
            let est_tokens = estimate_range_tokens(&messages[start as usize..end as usize]);
            let has_tool_calls = range_has_tool_calls(&messages[start as usize..end as usize]);

            candidates.push(CompressCandidate {
                start_seq: start,
                end_seq: end,
                estimated_tokens: est_tokens,
                compressible_tokens: (est_tokens as f64 * 0.6).ceil() as u64, // 估算 60% 可压缩
                content_type: "mixed".to_string(),
                has_tool_calls,
                priority: if has_tool_calls { 2 } else { 1 },
            });
        }

        start += window_size as u32;
    }

    // 按优先级排序
    candidates.sort_by_key(|c| c.priority);

    let total_savings: u64 = candidates.iter().map(|c| c.compressible_tokens).sum();

    let recommendation = if total_savings > config.compact_target_tokens {
        format!(
            "建议压缩 {} 个区间，预计回收 {}K tokens",
            candidates.len(),
            total_savings / 1000
        )
    } else {
        "当前无需压缩".to_string()
    };

    CandidateResult {
        candidates,
        total_savings,
        recommendation,
    }
}

fn estimate_range_tokens(messages: &[serde_json::Value]) -> u64 {
    messages
        .iter()
        .map(|m| {
            let content = m.get("content").and_then(|v| v.as_str()).unwrap_or("");
            // 粗略估算：每字符约 0.3 token
            (content.len() as f64 * 0.3).ceil() as u64
        })
        .sum()
}

fn range_has_tool_calls(messages: &[serde_json::Value]) -> bool {
    messages.iter().any(|m| {
        m.get("role").and_then(|v| v.as_str()) == Some("tool")
            || m.get("tool_calls").is_some()
    })
}
