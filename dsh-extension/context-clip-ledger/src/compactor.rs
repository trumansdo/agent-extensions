// src/compactor.rs —— 抽取式兜底压缩器（路径 B）

use serde::{Deserialize, Serialize};
use crate::config::EngineConfig;
#[allow(unused_imports)]
use crate::text_utils::truncate_user_message;

/// 压缩器——路径 B 抽取式兜底，不依赖模型，永远可用。
pub struct Compactor {
    config: EngineConfig,
}

impl Compactor {
    pub fn new(config: &EngineConfig) -> Self {
        Self {
            config: config.clone(),
        }
    }

    /// 抽取式兜底压缩：从消息列表中提取关键信息，压缩到 max_tokens 以内。
    ///
    /// 五阶段规则抽取式：
    ///   1. 保留最近 N 轮完整消息（保护区）
    ///   2. 对保护区之前的消息，保留 system prompt 原文
    ///   3. 对 user 消息：保留首句 + 关键提问
    ///   4. 对 assistant 消息：保留结论 + 代码块签名（不含实现）
    ///   5. 对 tool 消息：保留工具名 + 结果摘要（≤200 chars）
    pub fn extractive_compress(
        &self,
        messages_json: &str,
        max_tokens: u32,
    ) -> Result<String, String> {
        let messages: Vec<serde_json::Value> = serde_json::from_str(messages_json)
            .map_err(|e| format!("Failed to parse messages_json: {}", e))?;

        let result = compress_messages(&messages, max_tokens, &self.config);

        serde_json::to_string(&result)
            .map_err(|e| format!("Failed to serialize ExtractiveResult: {}", e))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractiveResult {
    pub compressed_messages: Vec<serde_json::Value>,
    pub original_tokens: u64,
    pub compressed_tokens: u64,
    pub savings_pct: f64,
    pub method: String,
}

fn compress_messages(
    messages: &[serde_json::Value],
    max_tokens: u32,
    config: &EngineConfig,
) -> ExtractiveResult {
    let total = messages.len();
    let rounds = config.protected_recent_rounds as usize;

    // 保护区按"轮"切：一轮 = 一条 user + 其后的消息（工具调用可能有多条）。
    // 注意：绝不能用"最后 N 条消息"，否则工具密集的当前轮会被当成旧消息处理掉。
    let mut protected_start = total;
    let mut seen_user = 0usize;
    for i in (0..total).rev() {
        if messages[i].get("role").and_then(|v| v.as_str()) == Some("user") {
            seen_user += 1;
            if seen_user == rounds {
                protected_start = i;
                break;
            }
        }
    }

    let role_of = |m: &serde_json::Value| {
        m.get("role").and_then(|v| v.as_str()).unwrap_or("").to_string()
    };

    let mut head: Vec<serde_json::Value> = Vec::new();
    let mut folded = 0usize;
    let mut user_n = 0usize;
    let mut assistant_n = 0usize;
    let mut tool_n = 0usize;
    for m in &messages[..protected_start] {
        match role_of(m).as_str() {
            // system 永远原样保留
            "system" => head.push(m.clone()),
            "user" => { user_n += 1; folded += 1; }
            "assistant" => { assistant_n += 1; folded += 1; }
            "tool" => { tool_n += 1; folded += 1; }
            _ => { folded += 1; }
        }
    }

    // 会话轮数不足配置的保护轮数 → 全部都在保护窗口内，一条都不折
    if rounds == 0 || seen_user < rounds {
        protected_start = 0;
        let est = estimate_total_tokens(messages);
        return ExtractiveResult {
            compressed_messages: messages.to_vec(),
            original_tokens: est,
            compressed_tokens: est,
            savings_pct: 0.0,
            method: "none (all protected)".to_string(),
        };
    }

    let protected_messages = &messages[protected_start..];

    if folded == 0 {
        let est = estimate_total_tokens(messages);
        return ExtractiveResult {
            compressed_messages: messages.to_vec(),
            original_tokens: est,
            compressed_tokens: est,
            savings_pct: 0.0,
            method: "none (all protected)".to_string(),
        };
    }

    // 折叠成一页剪报：只写**事实**（覆盖范围、条数构成、去哪取回），
    // 不臆造语义、不复制原文、更不截断原文。
    let page = serde_json::json!({
        "role": "assistant",
        "content": format!(
            "<ctx_fold range=\"1-{}\" count=\"{}\">\n这一页替掉了最早的 {} 条原文（user {}、assistant {}、tool {}）。\n原文没有被删改，已归档；需要细节时用 ctx_recall 取回。\n</ctx_fold>",
            protected_start, folded, folded, user_n, assistant_n, tool_n
        )
    });

    let mut compressed: Vec<serde_json::Value> = head;
    compressed.push(page);
    compressed.extend(protected_messages.iter().cloned());

    let original_tokens = estimate_total_tokens(messages);
    let compressed_tokens = estimate_total_tokens(&compressed);

    // 折叠一页还装不下 → 不做任何丢弃，原样返回并标记，由调用方走 reject/emergency。
    if compressed_tokens >= max_tokens as u64 && compressed_tokens >= original_tokens {
        return ExtractiveResult {
            compressed_messages: messages.to_vec(),
            original_tokens,
            compressed_tokens: original_tokens,
            savings_pct: 0.0,
            method: "capacity_exceeded".to_string(),
        };
    }

    ExtractiveResult {
        compressed_messages: compressed,
        original_tokens,
        compressed_tokens,
        savings_pct: if original_tokens > 0 {
            (1.0 - compressed_tokens as f64 / original_tokens as f64) * 100.0
        } else {
            0.0
        },
        method: "fold_page".to_string(),
    }
}



fn truncate_assistant_message(content: &str, max_chars: usize) -> String {
    // 保留代码块签名（```language）但不保留实现
    let mut result = String::new();
    let mut in_code_block = false;
    let mut truncated = false;

    for line in content.lines() {
        if result.len() > max_chars {
            truncated = true;
            break;
        }
        if line.starts_with("```") {
            if in_code_block {
                in_code_block = false;
                result.push_str("```\n// [实现已省略]\n");
            } else {
                in_code_block = true;
                result.push_str(line);
                result.push('\n');
            }
        } else if !in_code_block {
            result.push_str(line);
            result.push('\n');
        }
    }

    if truncated {
        format!("{}…[已截断]", &result[..max_chars.min(result.len())])
    } else {
        result
    }
}

fn truncate_tool_message(content: &str, max_chars: usize) -> String {
    if content.len() <= max_chars {
        return content.to_string();
    }
    let suffix = "…[已截断]";
    let available = max_chars.saturating_sub(suffix.len());
    format!("{}{}", &content[..available.min(content.len())], suffix)
}

fn estimate_msg_tokens(msg: &serde_json::Value) -> u64 {
    let content = msg.get("content").and_then(|v| v.as_str()).unwrap_or("");
    (content.len() as f64 * 0.3).ceil() as u64
}

fn estimate_total_tokens(messages: &[serde_json::Value]) -> u64 {
    messages.iter().map(estimate_msg_tokens).sum()
}

// ============================================================================
// #[cfg(test)]
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::EngineConfig;

    fn make_config() -> EngineConfig {
        EngineConfig::default()
    }

    #[test]
    fn test_truncate_user_message_short() {
        let result = truncate_user_message("你好", 300);
        assert_eq!(result, "你好");
    }

    #[test]
    fn test_truncate_user_message_long() {
        let long = "a".repeat(500);
        let result = truncate_user_message(&long, 300);
        assert!(result.len() <= 303); // 300 + "…"
        assert!(result.contains('…'));
    }

    #[test]
    fn test_truncate_assistant_message_code_block() {
        let msg = "Here is code:\n```rust\nfn main() {\n    println!(\"hello\");\n}\n```\nDone.";
        let result = truncate_assistant_message(msg, 500);
        assert!(result.contains("```"));
        assert!(result.contains("[实现已省略]"));
    }

    #[test]
    fn test_truncate_tool_message() {
        let long = "x".repeat(500);
        let result = truncate_tool_message(&long, 200);
        assert!(result.len() <= 203);
        assert!(result.contains('…'));
    }

    #[test]
    fn test_extractive_compress_all_protected() {
        let config = make_config();
        let msgs = vec![
            serde_json::json!({"role": "user", "content": "hello"}),
            serde_json::json!({"role": "assistant", "content": "hi"}),
        ];
        // protected_recent_rounds=3，2条消息全在保护区内
        let result = compress_messages(&msgs, 1000, &config);
        assert_eq!(result.method, "none (all protected)");
        assert_eq!(result.savings_pct, 0.0);
    }

    #[test]
    fn test_extractive_compress_with_old_messages() {
        let mut config = make_config();
        config.protected_recent_rounds = 1;

        let msgs = vec![
            serde_json::json!({"role": "system", "content": "You are helpful."}),
            serde_json::json!({"role": "user", "content": "A very long question that goes on and on "}),
            serde_json::json!({"role": "assistant", "content": "A very long answer with details "}),
            serde_json::json!({"role": "user", "content": "protected message"}),
        ];

        let out = compress_messages(&msgs, 500, &config);
        assert_eq!(out.method, "fold_page", "旧段应折成一页剪报，而不是逐条截断");

        // 1) 折叠页存在，且指回档案馆
        let page = out.compressed_messages.iter().find(|m|
            m["content"].as_str().unwrap_or("").contains("<ctx_fold"));
        assert!(page.is_some(), "必须有折叠页");
        assert!(page.unwrap()["content"].as_str().unwrap().contains("ctx_recall"));

        // 2) 永不修改原内容：除折叠页外，每条输出都必须在输入里逐字节存在
        for m in &out.compressed_messages {
            let is_page = m["content"].as_str().unwrap_or("").contains("<ctx_fold");
            if is_page { continue; }
            assert!(msgs.contains(m), "输出里出现了被修改过的消息：{:?}", m);
        }

        // 3) 保护区（最后一轮）原样保留
        let last = out.compressed_messages.last().unwrap();
        assert_eq!(last["content"], "protected message");
    }



}
