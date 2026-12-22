// src/compactor.rs —— 抽取式兜底压缩器（路径 B）

use crate::config::EngineConfig;
use serde::{Deserialize, Serialize};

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

    /// 抽取式接续摘要（unmarked-summary / 强制收桌路径）。
    ///
    /// 从选区对话里抽取关键请求、决定、工具结果与待办，使用真实分词器按
    /// `max_tokens` 预算筛选；原文始终留在会话日志中，可调阅，绝不在原文上裁剪。
    pub fn extractive_summarize(
        &self,
        tokenizer: &crate::tokenizer::Tokenizer,
        model_id: &str,
        messages_json: &str,
        max_tokens: u32,
    ) -> Result<String, String> {
        let messages: Vec<serde_json::Value> = serde_json::from_str(messages_json)
            .map_err(|e| format!("Failed to parse messages_json: {}", e))?;
        let result = summarize_messages(tokenizer, model_id, &messages, max_tokens)?;
        serde_json::to_string(&result)
            .map_err(|e| format!("Failed to serialize ExtractiveSummaryResult: {}", e))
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

fn message_tool_args(message: &serde_json::Value) -> Option<String> {
    match message.get("toolArgs") {
        Some(serde_json::Value::String(text)) if !text.trim().is_empty() => Some(text.clone()),
        Some(value) if !value.is_null() => Some(value.to_string()),
        _ => None,
    }
}

fn first_meaningful_line(content: &str, max_chars: usize) -> Option<String> {
    for raw in content.lines().take(200) {
        let line = raw.split_whitespace().collect::<Vec<_>>().join(" ");
        if line.is_empty()
            || line.starts_with('<')
            || line.starts_with('(')
            || line.starts_with('-')
        {
            continue;
        }
        return Some(crate::clip::preview_inline(&line, max_chars));
    }
    None
}

fn fold_work_notes(messages: &[serde_json::Value], protected_start: usize, max_tokens: u32) -> Vec<String> {
    let budget_chars = (max_tokens as usize).saturating_mul(4).clamp(160, 1600);
    let mut notes: Vec<String> = Vec::new();
    let mut used = 0usize;
    for message in &messages[..protected_start] {
        let role = message.get("role").and_then(|value| value.as_str()).unwrap_or("");
        let text = message_text(message);
        if text.trim().is_empty() {
            continue;
        }
        let note = match role {
            "tool" => {
                let tool_name = message
                    .get("toolName")
                    .and_then(|value| value.as_str())
                    .filter(|value| !value.is_empty())
                    .unwrap_or("工具");
                let args = message_tool_args(message);
                let summary = crate::clip::summarize_tool_work(tool_name, args.as_deref(), &text)
                    .or_else(|| first_meaningful_line(&text, 140));
                summary.map(|value| format!("[{}] {}", tool_name, value))
            }
            "user" => first_meaningful_line(&text, 140).map(|value| format!("用户：{}", value)),
            "assistant" => first_meaningful_line(&text, 140).map(|value| format!("助手：{}", value)),
            "developer" => first_meaningful_line(&text, 140).map(|value| format!("开发者：{}", value)),
            _ => None,
        };
        let Some(note) = note else { continue; };
        if notes.iter().any(|existing| existing == &note) {
            continue;
        }
        if notes.len() >= 10 || (!notes.is_empty() && used + note.chars().count() > budget_chars) {
            break;
        }
        used += note.chars().count();
        notes.push(note);
    }
    notes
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
        m.get("role")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string()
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
            "user" => {
                user_n += 1;
                folded += 1;
            }
            "assistant" => {
                assistant_n += 1;
                folded += 1;
            }
            "tool" => {
                tool_n += 1;
                folded += 1;
            }
            _ => {
                folded += 1;
            }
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

    // 折叠成一页剪报：保留覆盖统计、工作/文件感知摘要与档案馆调阅入口，
    // 不保留大段正文，也不把整页退化成一句纯指针。
    let notes = fold_work_notes(messages, protected_start, max_tokens);
    let mut page_content = format!(
        "<ctx_fold range=\"1-{}\" count=\"{}\">\n这一页替掉了最早的 {} 条原文（user {}、assistant {}、tool {}）。",
        protected_start, folded, folded, user_n, assistant_n, tool_n
    );
    if !notes.is_empty() {
        page_content.push_str("\n〔工作与文件感知摘要〕");
        for note in &notes {
            page_content.push_str("\n- ");
            page_content.push_str(note);
        }
    }
    page_content.push_str("\n原文没有被删改，已归档；需要细节时用 ctx_recall 取回。\n</ctx_fold>");
    let page = serde_json::json!({
        "role": "assistant",
        "content": page_content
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractiveSummaryResult {
    pub summary: String,
    pub original_tokens: u64,
    pub summary_tokens: u64,
    pub method: String,
}

const SECTION_REQUESTS: usize = 0;
const SECTION_PROGRESS: usize = 1;
const SECTION_TOOLS: usize = 2;
const SECTION_TODO: usize = 3;

#[derive(Debug, Clone)]
struct FactCandidate {
    section: usize,
    score: u32,
    text: String,
}

fn message_text(message: &serde_json::Value) -> String {
    match message.get("content") {
        Some(serde_json::Value::String(text)) => text.clone(),
        Some(serde_json::Value::Array(blocks)) => blocks
            .iter()
            .filter_map(|block| block.get("text").and_then(|t| t.as_str()))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

fn clean_fragment(raw: &str, max_chars: usize) -> String {
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.chars().count() <= max_chars {
        return trimmed.to_string();
    }
    let mut out: String = trimmed.chars().take(max_chars.saturating_sub(1)).collect();
    out.push('…');
    out
}

fn contains_any(text: &str, needles: &[&str]) -> bool {
    let lower = text.to_lowercase();
    needles.iter().any(|needle| {
        if needle.is_ascii() {
            lower.contains(&needle.to_lowercase())
        } else {
            text.contains(needle)
        }
    })
}

fn collect_lines(text: &str, limit: usize, max_chars: usize) -> Vec<String> {
    let mut out = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("```") {
            continue;
        }
        let cleaned = clean_fragment(trimmed, max_chars);
        if cleaned.is_empty() {
            continue;
        }
        out.push(cleaned);
        if out.len() >= limit {
            break;
        }
    }
    out
}

fn summarize_messages(
    tokenizer: &crate::tokenizer::Tokenizer,
    model_id: &str,
    messages: &[serde_json::Value],
    max_tokens: u32,
) -> Result<ExtractiveSummaryResult, String> {
    let fragment_chars = ((max_tokens as usize) / 3).clamp(48, 260);
    let mut original_tokens: u64 = 0;
    let mut user_count = 0usize;
    let mut assistant_count = 0usize;
    let mut tool_count = 0usize;
    let mut candidates: Vec<FactCandidate> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut last_user_index: isize = -1;

    for (index, message) in messages.iter().enumerate() {
        if message.get("role").and_then(|v| v.as_str()) == Some("user") {
            last_user_index = index as isize;
        }
    }

    for (index, message) in messages.iter().enumerate() {
        let role = message.get("role").and_then(|v| v.as_str()).unwrap_or("");
        let text = message_text(message);
        if text.trim().is_empty() {
            continue;
        }
        original_tokens += tokenizer.count_tokens(model_id, &text)? as u64 + 4;

        if role == "system" || role == "developer" {
            continue;
        }

        let recency = ((index as u32) + 1).saturating_mul(3);
        let is_last_user = last_user_index >= 0 && index as isize == last_user_index;

        match role {
            "user" => {
                user_count += 1;
                let lines = collect_lines(&text, 8, fragment_chars);
                for line in lines {
                    let mut score = 200u32 + recency;
                    if is_last_user {
                        score += 120;
                    }
                    if contains_any(
                        &line,
                        &[
                            "必须",
                            "要求",
                            "不要",
                            "约束",
                            "注意",
                            "记住",
                            "目标",
                            "决定",
                            "must",
                            "require",
                            "do not",
                            "never",
                            "constraint",
                            "goal",
                        ],
                    ) {
                        score += 40;
                    }
                    if contains_any(
                        &line,
                        &[
                            "未完成",
                            "待办",
                            "下一步",
                            "待验证",
                            "todo",
                            "remaining",
                            "next step",
                        ],
                    ) {
                        push_candidate(&mut candidates, &mut seen, SECTION_TODO, score + 80, &line);
                    }
                    push_candidate(&mut candidates, &mut seen, SECTION_REQUESTS, score, &line);
                }
            }
            "assistant" => {
                assistant_count += 1;
                let lines = collect_lines(&text, 12, fragment_chars.min(240));
                let mut picked = 0usize;
                for line in lines {
                    let decision = contains_any(
                        &line,
                        &[
                            "完成",
                            "修复",
                            "决定",
                            "采用",
                            "结论",
                            "实现",
                            "改为",
                            "因此",
                            "所以",
                            "验证",
                            "通过",
                            "发现",
                            "问题",
                            "原因",
                            "方案",
                            "fixed",
                            "done",
                            "decided",
                            "implemented",
                            "verified",
                            "root cause",
                            "plan",
                        ],
                    );
                    if picked == 0 || decision {
                        let mut score = 120u32 + recency;
                        if decision {
                            score += 50;
                        }
                        if contains_any(
                            &line,
                            &[
                                "未完成",
                                "待办",
                                "下一步",
                                "待验证",
                                "todo",
                                "remaining",
                                "next step",
                            ],
                        ) {
                            push_candidate(
                                &mut candidates,
                                &mut seen,
                                SECTION_TODO,
                                score + 80,
                                &line,
                            );
                        }
                        push_candidate(&mut candidates, &mut seen, SECTION_PROGRESS, score, &line);
                        picked += 1;
                    }
                    if picked >= 6 {
                        break;
                    }
                }
            }
            "tool" => {
                tool_count += 1;
                let tool_name = message
                    .get("toolName")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("工具");
                let tool_args = message_tool_args(message);
                if let Some(summary) = crate::clip::summarize_tool_work(tool_name, tool_args.as_deref(), &text) {
                    let rendered = format!("[{}] {}", tool_name, summary);
                    push_candidate(
                        &mut candidates,
                        &mut seen,
                        SECTION_TOOLS,
                        260u32 + recency,
                        &rendered,
                    );
                } else {
                    let lines = collect_lines(&text, 2, fragment_chars.min(180));
                    for line in lines {
                        let rendered = format!("[{}] {}", tool_name, line);
                        push_candidate(
                            &mut candidates,
                            &mut seen,
                            SECTION_TOOLS,
                            80u32 + recency,
                            &rendered,
                        );
                    }
                }
            }
            _ => {}
        }
    }

    let counted = user_count + assistant_count + tool_count;
    let stats = format!(
        "覆盖 {} 条旧内容（user {}、assistant {}、tool {}）。",
        counted, user_count, assistant_count, tool_count
    );

    candidates.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| a.section.cmp(&b.section))
            .then_with(|| a.text.len().cmp(&b.text.len()))
    });

    let mut selected: Vec<FactCandidate> = Vec::new();
    for candidate in candidates {
        selected.push(candidate);
        let rendered = render_selected(&selected, &stats);
        if tokenizer.count_tokens(model_id, &rendered)? > max_tokens {
            selected.pop();
        }
    }

    let mut summary = render_selected(&selected, &stats);
    let mut summary_tokens = tokenizer.count_tokens(model_id, &summary)?;
    if summary_tokens > max_tokens {
        // 预算小到连统计行都放不下时的最后兜底：只留下最必要的计数，不截断任何原文。
        summary = format!("剪走 {} 条旧内容。", counted);
        summary_tokens = tokenizer.count_tokens(model_id, &summary)?;
    }
    if summary_tokens > max_tokens {
        summary = format!("旧内容 {} 条。", counted);
        summary_tokens = tokenizer.count_tokens(model_id, &summary)?;
    }
    if summary_tokens > max_tokens {
        summary = "剪报".to_string();
        summary_tokens = tokenizer.count_tokens(model_id, &summary)?;
    }
    if summary_tokens > max_tokens {
        summary.clear();
        summary_tokens = 0;
    }

    Ok(ExtractiveSummaryResult {
        summary,
        original_tokens,
        summary_tokens: summary_tokens as u64,
        method: "extractive_v1".to_string(),
    })
}

fn push_candidate(
    candidates: &mut Vec<FactCandidate>,
    seen: &mut std::collections::HashSet<String>,
    section: usize,
    score: u32,
    text: &str,
) {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return;
    }
    let key = trimmed.to_lowercase();
    if !seen.insert(key) {
        return;
    }
    candidates.push(FactCandidate {
        section,
        score,
        text: trimmed.to_string(),
    });
}

fn render_selected(selected: &[FactCandidate], stats: &str) -> String {
    let mut out = String::new();
    out.push_str(stats);
    let headings = [
        (SECTION_REQUESTS, "关键请求与约束："),
        (SECTION_PROGRESS, "已做的决定与进展："),
        (SECTION_TOOLS, "工具结果："),
        (SECTION_TODO, "未完成与待办："),
    ];
    for (section, heading) in headings {
        let lines: Vec<&FactCandidate> = selected.iter().filter(|c| c.section == section).collect();
        if lines.is_empty() {
            continue;
        }
        out.push_str("\n\n");
        out.push_str(heading);
        out.push('\n');
        for item in lines {
            out.push_str("- ");
            out.push_str(&item.text);
            out.push('\n');
        }
    }
    out.trim_end().to_string()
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
        assert_eq!(
            out.method, "fold_page",
            "旧段应折成一页剪报，而不是逐条截断"
        );

        // 1) 折叠页存在，且指回档案馆
        let page = out
            .compressed_messages
            .iter()
            .find(|m| m["content"].as_str().unwrap_or("").contains("<ctx_fold"));
        assert!(page.is_some(), "必须有折叠页");
        assert!(
            page.unwrap()["content"]
                .as_str()
                .unwrap()
                .contains("ctx_recall")
        );

        // 2) 永不修改原内容：除折叠页外，每条输出都必须在输入里逐字节存在
        for m in &out.compressed_messages {
            let is_page = m["content"].as_str().unwrap_or("").contains("<ctx_fold");
            if is_page {
                continue;
            }
            assert!(msgs.contains(m), "输出里出现了被修改过的消息：{:?}", m);
        }

        // 3) 保护区（最后一轮）原样保留
        let last = out.compressed_messages.last().unwrap();
        assert_eq!(last["content"], "protected message");
    }

    #[test]
    fn test_extractive_summarize_extracts_key_facts() {
        let config = EngineConfig::default();
        let tokenizer = crate::tokenizer::Tokenizer::new(&config);
        let messages = vec![
            serde_json::json!({"role": "system", "content": "system secret should be skipped"}),
            serde_json::json!({"role": "user", "content": "必须保持原文，不许截断。\n请把模块改成可重放投影。"}),
            serde_json::json!({"role": "assistant", "content": "我决定采用分页方案，并修复了重复 seq 问题。\n接下来补充验证。"}),
            serde_json::json!({"role": "tool", "toolName": "npm_test", "content": "all tests passed"}),
            serde_json::json!({"role": "assistant", "content": "下一步：还需要验证真机 headless 流程。"}),
        ];
        let result = summarize_messages(&tokenizer, "deepseek-chat", &messages, 200).unwrap();
        assert_eq!(result.method, "extractive_v1");
        assert!(!result.summary.contains("system secret"));
        assert!(result.summary.contains("必须保持原文"));
        assert!(result.summary.contains("npm_test"));
        assert!(result.summary_tokens <= 200);
    }

    #[test]
    fn test_extractive_summarize_stays_within_tight_budget() {
        let config = EngineConfig::default();
        let tokenizer = crate::tokenizer::Tokenizer::new(&config);
        let messages = vec![
            serde_json::json!({"role": "user", "content": "长内容 ".repeat(200)}),
            serde_json::json!({"role": "assistant", "content": "决定 ".repeat(200)}),
        ];
        let result = summarize_messages(&tokenizer, "deepseek-chat", &messages, 64).unwrap();
        assert!(result.summary_tokens <= 64);
        assert!(result.original_tokens > result.summary_tokens);
    }

    #[test]
    fn test_extractive_compress_page_keeps_work_summary() {
        let mut config = make_config();
        config.protected_recent_rounds = 1;
        let msgs = vec![
            serde_json::json!({"role": "system", "content": "sys prompt"}),
            serde_json::json!({
                "role": "tool", "toolName": "grep",
                "toolArgs": r#"{"pattern":"build_clip","path":"src"}"#,
                "content": "Found 2 matches\n\nsrc/clip.rs\nLine 10: fn build_clip() {}\nLine 20: fn build_clip_two() {}\n"
            }),
            serde_json::json!({"role": "user", "content": "protected message"}),
        ];
        let out = compress_messages(&msgs, 500, &config);
        assert_eq!(out.method, "fold_page");
        let page = out
            .compressed_messages
            .iter()
            .find(|m| m["content"].as_str().unwrap_or("").contains("<ctx_fold"))
            .expect("fold page");
        let content = page["content"].as_str().unwrap();
        assert!(content.contains("〔工作与文件感知摘要〕"), "{}", content);
        assert!(
            content.contains("[grep] 查询 \"build_clip\"（src）：命中 2 处：src/clip.rs:10、src/clip.rs:20"),
            "{}",
            content
        );
    }

    #[test]
    fn test_extractive_summarize_uses_work_aware_tool_summary() {
        let config = EngineConfig::default();
        let tokenizer = crate::tokenizer::Tokenizer::new(&config);
        let messages = vec![
            serde_json::json!({"role": "user", "content": "必须保持文件感知。"}),
            serde_json::json!({
                "role": "tool", "toolName": "grep",
                "toolArgs": r#"{"pattern":"build_clip","path":"src"}"#,
                "content": "Found 2 matches\n\nsrc/clip.rs\nLine 10: fn build_clip() {}\nLine 20: fn build_clip_two() {}\n"
            }),
            serde_json::json!({
                "role": "tool", "toolName": "read",
                "content": "<path>src/clip.rs</path>\n<type>file</type>\n<content>\n1: fn a() {}\n2: let secret = \"SECRET_FILE_BODY\";\n\n(Showing lines 1-2 of 10. Use offset=3 to continue.)\n</content>"
            }),
        ];
        let result = summarize_messages(&tokenizer, "deepseek-chat", &messages, 500).unwrap();
        assert!(
            result.summary.contains("[grep] 查询 \"build_clip\"（src）：命中 2 处：src/clip.rs:10、src/clip.rs:20"),
            "{}",
            result.summary
        );
        assert!(
            result.summary.contains("[read] 读取文件 src/clip.rs（第 1–2 行，共 10 行）"),
            "{}",
            result.summary
        );
        assert!(!result.summary.contains("SECRET_FILE_BODY"), "{}", result.summary);
    }
}
