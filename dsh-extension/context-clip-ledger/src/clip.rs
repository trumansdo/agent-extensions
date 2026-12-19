// src/clip.rs —— Rust 确定性剪报生成器
//
// 输入一段 source messages（来自被剪区间）与预算，输出固定排序、逐字节稳定的
// 剪报页正文：原文片段 + 指针 + 省略/调阅指引；不调用模型、不使用时间或随机数。
//
// 使用的确定性栈：
//   - tiktoken：计价与预算；
//   - chunk + text-splitter：语义切块与句子/长度切分；
//   - jieba-rs + opencc-jieba-rs：中文分词/关键词与繁简归一（仅用于打分/去重，展示保持原文）；
//   - tree-sitter + 语法：提取代码签名/导入；
//   - regex：约束/路径/错误/版本等任务线索；
//   - strsim + txtfp：近重复折叠；
//   - petgraph：剩余散文的 TextRank 兜底加权。

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use jieba_rs::{Jieba, KeywordExtract, TfIdf};
use opencc_jieba_rs::OpenCC;
use petgraph::graph::Graph;
use regex::Regex;
use serde::{Deserialize, Serialize};
use strsim::normalized_levenshtein;
use text_splitter::TextSplitter;
use tree_sitter::Parser as TsParser;
use txtfp::classical::simhash::{hamming, SimHash64, SimHashFingerprinter};
use txtfp::classical::Fingerprinter;
use txtfp::{Canonicalizer, WordTokenizer};

use crate::tokenizer::Tokenizer;

pub const CLIP_GENERATOR_VERSION: &str = "clip-rules-v4-rust";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipInput {
    #[serde(default)]
    pub kind: String,
    #[serde(rename = "ref")]
    pub page_ref: String,
    pub range_start_seq: u64,
    pub range_end_seq: u64,
    pub original_tokens: u64,
    pub target_tokens: u64,
    pub model_id: String,
    pub messages: Vec<ClipMessage>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ClipMessage {
    pub seq: u64,
    pub role: String,
    #[serde(default)]
    pub tool_name: Option<String>,
    pub content: String,
    #[serde(default)]
    pub tokens: Option<u64>,
    #[serde(default)]
    pub checkpoint_ref: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClipOutput {
    text: String,
    tokens: u32,
    kept_fragments: usize,
    pointer_lines: usize,
    generator_version: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Section {
    Keep,
    Pointer,
}

#[derive(Clone, Debug)]
struct Candidate {
    section: Section,
    seq: u64,
    order: usize,
    score: i32,
    line: String,
    text: String,
    is_code: bool,
    is_page_pointer: bool,
    is_redundant: bool,
}

static JIEBA: OnceLock<Jieba> = OnceLock::new();
static TFIDF: OnceLock<TfIdf> = OnceLock::new();
static OPENCC: OnceLock<OpenCC> = OnceLock::new();
static CONSTRAINT_RE: OnceLock<Regex> = OnceLock::new();
static PATH_RE: OnceLock<Regex> = OnceLock::new();
static NUMBER_RE: OnceLock<Regex> = OnceLock::new();
static OLD_FRAGMENT_PREFIX_RE: OnceLock<Regex> = OnceLock::new();
static VERSION_RE: OnceLock<Regex> = OnceLock::new();

fn jieba() -> &'static Jieba {
    JIEBA.get_or_init(Jieba::new)
}

fn tfidf() -> &'static TfIdf {
    TFIDF.get_or_init(TfIdf::default)
}

fn opencc() -> &'static OpenCC {
    OPENCC.get_or_init(OpenCC::new)
}

fn constraint_re() -> &'static Regex {
    CONSTRAINT_RE.get_or_init(|| {
        Regex::new(r"(?i)(必须|不要|禁止|要求|约束|决定|采用|修复|问题|原因|结论|下一步|未完成|待办|错误|失败|阻塞|权限|注意|目标|接口|不能|must|never|do not|constraint|decided|require|fix(?:ed)?|error|failed|blocked|next step|todo|goal)").expect("constraint regex")
    })
}

fn path_re() -> &'static Regex {
    PATH_RE.get_or_init(|| {
        Regex::new(r#"(?i)(?:[A-Za-z]:[\\/][^\s"']+|(?:^|[\s(`"'])(?:\.{0,2}/)?[\w.-]+/[\w./-]+|[\w-]+\.[A-Za-z0-9]{1,8}:\d+)"#).expect("path regex")
    })
}

fn number_re() -> &'static Regex {
    NUMBER_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:\bv?\d+(?:\.\d+){1,3}\b|\b\d+(?:ms|s|kb|mb|gb|%|px)?\b|\b[A-Z][A-Z0-9_]{2,}\b)").expect("number regex")
    })
}

fn old_fragment_prefix_re() -> &'static Regex {
    OLD_FRAGMENT_PREFIX_RE
        .get_or_init(|| Regex::new(r"^-\s*m\d+[^：:]*[：:]\s*").expect("fragment prefix regex"))
}
fn version_re() -> &'static Regex {
    VERSION_RE.get_or_init(|| Regex::new(r"\b\d+\.\d+(?:\.\d+)?\b").expect("version regex"))
}

fn clean_line(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn role_label(role: &str) -> &'static str {
    match role {
        "user" => "用户",
        "assistant" => "助手",
        "tool" => "工具结果",
        "clip" => "旧剪报",
        "system" => "系统",
        "developer" => "开发者",
        _ => "原文",
    }
}

fn is_framing_line(line: &str) -> bool {
    line.starts_with("[剪报 ")
        || line.starts_with("本页替掉")
        || line == "<剪报页>"
        || line == "</剪报页>"
        || line.starts_with("<ctx ref=")
        || line.starts_with("〔")
        || line.starts_with("被折走的内容没有丢")
        || line.starts_with("调阅：")
}

fn strip_checkpoint_frame(content: &str) -> &str {
    if let Some(open) = content.find("<剪报页>") {
        if let Some(close_rel) = content[open..].find("</剪报页>") {
            let start = open + "<剪报页>".len();
            let end = open + close_rel;
            if end > start {
                return &content[start..end];
            }
        }
    }
    content
}

fn has_cjk(text: &str) -> bool {
    text.chars().any(|c| {
        matches!(c as u32, 0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xF900..=0xFAFF | 0x20000..=0x2FA1F)
    })
}

fn normalize_cjk(text: &str) -> String {
    if has_cjk(text) {
        opencc().t2s(text, false)
    } else {
        text.to_string()
    }
}

fn cap_chars(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

fn top_keywords(text: &str) -> Vec<String> {
    let normalized = normalize_cjk(text);
    let j = jieba();
    tfidf()
        .extract_keywords(j, &normalized, 5, Vec::new())
        .into_iter()
        .map(|k| k.keyword.to_lowercase())
        .filter(|k| !k.is_empty())
        .collect()
}

fn jieba_boost(text: &str, keywords: &[String]) -> i32 {
    if !has_cjk(text) {
        return 0;
    }
    let normalized = normalize_cjk(text).to_lowercase();
    let hits = keywords
        .iter()
        .filter(|k| !k.is_empty() && normalized.contains(k.as_str()))
        .count();
    let mut bonus = (hits as i32 * 15).min(30);
    if hits == 0 {
        let words = jieba().cut(&normalized, false);
        let meaningful = words
            .iter()
            .filter(|token| token.word.chars().count() >= 2)
            .count();
        if meaningful >= 3 {
            bonus += 5;
        }
    }
    bonus
}

fn score_fragment(
    text: &str,
    role: &str,
    message_index: usize,
    is_code: bool,
    keywords: &[String],
) -> i32 {
    let mut score = match role {
        "user" => 280,
        "assistant" => 200,
        "clip" => 160,
        "system" | "developer" => 120,
        "tool" => 150,
        _ => 100,
    };
    let constraint_hits = constraint_re().find_iter(text).count();
    let path_hits = path_re().find_iter(text).count();
    let number_hits = number_re().find_iter(text).count();
    let has_signal = constraint_hits + path_hits + number_hits > 0;
    if constraint_hits > 0 {
        score += 160 + ((constraint_hits as i32 - 1) * 30).min(90);
    }
    if path_hits > 0 {
        score += 90 + ((path_hits as i32 - 1) * 20).min(60);
    }
    if number_hits > 0 {
        score += 50 + ((number_hits as i32 - 1) * 15).min(45);
    }
    if !has_signal && !is_code && (role == "user" || role == "assistant") {
        score -= 60;
    }
    if is_code {
        score += 200;
        let lower = text.to_ascii_lowercase();
        if lower.contains("struct ")
            || lower.contains("enum ")
            || lower.contains("trait ")
            || lower.contains("interface ")
            || lower.contains("class ")
            || lower.contains("type ")
        {
            score += 45;
        } else if lower.contains("fn ") || lower.contains("function ") || lower.contains("def ") {
            score += 20;
        } else if lower.starts_with("use ") || lower.contains("import ") {
            score += 10;
        }
    }
    score += jieba_boost(text, keywords);
    score += (message_index as i32 * 2).min(40);
    score
}

/// 保护标识符/路径/版本里的内嵌点号（src/core.ts、1.2.3），避免句子切分器
/// 在点号处把原文片段截成两半。占位符为单字节且不属于切分符，切片后再还原。
fn protect_inline_periods(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    for (index, ch) in chars.iter().enumerate() {
        if *ch == '.' {
            let previous = index.checked_sub(1).and_then(|i| chars.get(i)).copied();
            let next = chars.get(index + 1).copied();
            if previous.is_some_and(|c| c.is_ascii_alphanumeric())
                && next.is_some_and(|c| c.is_ascii_alphanumeric())
            {
                out.push('\u{001F}');
                continue;
            }
        }
        out.push(*ch);
    }
    out
}
/// 语义切块（chunk）加句子/长度切分（text-splitter），输出逐字子串。
/// 规范化片段空白：每行内部折叠连续空格/制表符，但保留行间换行并去掉空行。
/// 这样编号列表、待办列表、约束分行不会在剪报页里被压成一整行。
fn clean_fragment(raw: &str) -> String {
    let text = raw.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<String> = Vec::new();
    for line in text.lines() {
        let cleaned = clean_line(line);
        if !cleaned.is_empty() {
            lines.push(cleaned);
        }
    }
    lines.join("\n")
}

fn split_fragments(content: &str, max_chars: usize) -> Vec<String> {
    let text = content.replace("\r\n", "\n").replace('\r', "\n");
    let mut buffer = String::new();
    for raw in text.lines() {
        let line = clean_line(raw);
        if line.is_empty() || line.starts_with("```") || is_framing_line(&line) {
            continue;
        }
        if !buffer.is_empty() {
            buffer.push('\n');
        }
        buffer.push_str(&line);
    }
    if buffer.is_empty() {
        return Vec::new();
    }

    let protected = protect_inline_periods(&buffer);
    let chunk_target = (max_chars * 4).max(512);
    let raw_chunks: Vec<Vec<u8>> = chunk::chunk(protected.as_bytes())
        .size(chunk_target)
        .map(|slice| slice.to_vec())
        .collect();
    // chunk 按字节窗口切分，可能落在多字节 UTF-8 字符中间；此时退回整段交给
    // text-splitter（按字符边界切分），保证输出永远是原文逐字子串。
    let chunked: Vec<Vec<u8>> = if raw_chunks
        .iter()
        .all(|chunk| std::str::from_utf8(chunk).is_ok())
    {
        raw_chunks
    } else {
        vec![protected.as_bytes().to_vec()]
    };

    let splitter = TextSplitter::new(max_chars);
    let mut out = Vec::new();
    for bytes in chunked {
        let text = String::from_utf8_lossy(&bytes);
        for piece in splitter.chunks(text.as_ref()) {
            let restored = piece.replace('\u{001F}', ".");
            let cleaned = clean_fragment(&restored);
            if !cleaned.is_empty() && cleaned.chars().count() <= max_chars * 2 {
                out.push(cleaned);
            }
        }
    }
    out
}

fn prose_without_code_fences(content: &str) -> String {
    let mut out = String::new();
    let mut in_block = false;
    for line in content.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") {
            in_block = !in_block;
            continue;
        }
        if in_block {
            continue;
        }
        if !out.is_empty() {
            out.push('\n');
        }
        out.push_str(line);
    }
    out
}
fn extract_fenced_blocks(content: &str) -> Vec<(String, String)> {
    let mut blocks = Vec::new();
    let mut in_block = false;
    let mut lang = String::new();
    let mut code = String::new();
    for line in content.lines() {
        let trimmed = line.trim_start();
        if let Some(rest) = trimmed.strip_prefix("```") {
            if in_block {
                blocks.push((lang.clone(), code.clone()));
                in_block = false;
                lang.clear();
                code.clear();
            } else {
                in_block = true;
                lang = rest.trim().to_ascii_lowercase();
            }
            continue;
        }
        if in_block {
            code.push_str(line);
            code.push('\n');
        }
    }
    blocks
}

fn detect_code_language(content: &str) -> Option<&'static str> {
    let trimmed = content.trim_start();
    if (trimmed.starts_with('{') || trimmed.starts_with('['))
        && serde_json::from_str::<serde_json::Value>(content).is_ok()
    {
        return Some("json");
    }
    let has_rust = (content.contains("fn ") || content.contains("pub fn"))
        && (content.contains("struct ") || content.contains("impl ") || content.contains("use "));
    if has_rust {
        return Some("rust");
    }
    if (content.contains("interface ")
        || content.contains("function ")
        || content.contains("import "))
        && (content.contains('{') || content.contains(';'))
    {
        return Some("typescript");
    }
    if content.contains("def ") || content.contains("import ") {
        return Some("python");
    }
    None
}

fn symbol_kinds(lang: &str) -> &'static [&'static str] {
    match lang {
        "rust" | "rs" => &[
            "function_item",
            "struct_item",
            "enum_item",
            "trait_item",
            "impl_item",
            "mod_item",
            "const_item",
            "static_item",
            "type_item",
            "macro_definition",
            "use_declaration",
        ],
        "ts" | "typescript" | "tsx" => &[
            "function_declaration",
            "class_declaration",
            "interface_declaration",
            "type_alias_declaration",
            "enum_declaration",
            "import_statement",
            "method_definition",
            "abstract_class_declaration",
        ],
        "js" | "javascript" | "jsx" => &[
            "function_declaration",
            "class_declaration",
            "import_statement",
            "method_definition",
        ],
        "python" | "py" => &[
            "function_definition",
            "class_definition",
            "import_statement",
            "import_from_statement",
        ],
        "json" => &["pair"],
        _ => &[],
    }
}

fn walk_code_symbols(
    node: tree_sitter::Node,
    code: &str,
    kinds: &[&str],
    depth: usize,
    out: &mut Vec<String>,
    seen: &mut HashSet<String>,
) {
    if depth > 3 || out.len() >= 12 {
        return;
    }
    if kinds.contains(&node.kind()) {
        if let Ok(text) = node.utf8_text(code.as_bytes()) {
            if let Some(line) = text.lines().next() {
                let trimmed = line.trim();
                if !trimmed.is_empty() && trimmed.chars().count() <= 220 {
                    let value = trimmed.to_string();
                    if seen.insert(value.clone()) {
                        out.push(value);
                    }
                }
            }
        }
    }
    let mut cursor = node.walk();
    let children: Vec<_> = node
        .children(&mut cursor)
        .filter(|child| child.is_named())
        .collect();
    for child in children {
        walk_code_symbols(child, code, kinds, depth + 1, out, seen);
    }
}

fn parse_code_signatures(lang: &str, code: &str) -> Vec<String> {
    let language: tree_sitter::Language = match lang {
        "rust" | "rs" => tree_sitter_rust::LANGUAGE.into(),
        "ts" | "typescript" => tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
        "tsx" => tree_sitter_typescript::LANGUAGE_TSX.into(),
        "js" | "javascript" | "jsx" => tree_sitter_javascript::LANGUAGE.into(),
        "python" | "py" => tree_sitter_python::LANGUAGE.into(),
        "json" => tree_sitter_json::LANGUAGE.into(),
        _ => return Vec::new(),
    };
    let mut parser = TsParser::new();
    if parser.set_language(&language).is_err() {
        return Vec::new();
    }
    let Some(tree) = parser.parse(code, None) else {
        return Vec::new();
    };
    let kinds = symbol_kinds(lang);
    if kinds.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    walk_code_symbols(tree.root_node(), code, kinds, 0, &mut out, &mut seen);
    out
}

fn code_signatures(content: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let blocks = extract_fenced_blocks(content);
    if !blocks.is_empty() {
        for (lang, code) in blocks {
            let lang = match lang.as_str() {
                "rust" | "rs" => "rust",
                "ts" | "typescript" => "typescript",
                "tsx" => "tsx",
                "js" | "javascript" | "jsx" => "javascript",
                "python" | "py" => "python",
                "json" => "json",
                _ => continue,
            };
            for sig in parse_code_signatures(lang, &code) {
                if seen.insert(sig.clone()) {
                    out.push(sig);
                }
            }
        }
        if !out.is_empty() {
            return out;
        }
    }
    if content.chars().count() <= 60_000 {
        if let Some(lang) = detect_code_language(content) {
            for sig in parse_code_signatures(lang, content) {
                if seen.insert(sig.clone()) {
                    out.push(sig);
                }
            }
        }
    }
    out
}
fn push_candidate(
    raw: &mut Vec<Candidate>,
    order: &mut usize,
    section: Section,
    seq: u64,
    score: i32,
    line: String,
    text: String,
    is_code: bool,
) {
    raw.push(Candidate {
        section,
        seq,
        order: *order,
        score,
        line,
        text,
        is_code,
        is_page_pointer: false,
        is_redundant: false,
    });
    *order += 1;
}

fn push_clip_block(
    raw: &mut Vec<Candidate>,
    order: &mut usize,
    seq: u64,
    message_index: usize,
    rendered: String,
    text: String,
) {
    if text.trim().is_empty() {
        return;
    }
    let score = score_fragment(&text, "clip", message_index, false, &[]);
    push_candidate(raw, order, Section::Keep, seq, score, rendered, text, false);
}
fn tool_error_lines(content: &str) -> Vec<String> {
    let mut out = Vec::new();
    for raw in content.lines().take(120) {
        let line = clean_line(raw);
        if line.is_empty() || !constraint_re().is_match(&line) {
            continue;
        }
        let capped = cap_chars(&line, 280);
        out.push(capped);
        if out.len() >= 2 {
            break;
        }
    }
    out
}

fn extract_candidates(input: &ClipInput, messages: &[ClipMessage]) -> Vec<Candidate> {
    let mut raw = Vec::new();
    let mut order = 0usize;

    for (index, message) in messages.iter().enumerate() {
        let seq = message.seq;
        let role = message.role.as_str();
        let token_note = message
            .tokens
            .filter(|tokens| *tokens > 0)
            .map(|tokens| format!("，约 {} token", tokens))
            .unwrap_or_default();

        if role == "tool" {
            let label = match &message.tool_name {
                Some(name) if !name.trim().is_empty() => format!("工具结果 · {}", name.trim()),
                _ => "工具结果".to_string(),
            };
            let pointer_line = format!(
                "- m{}（{}{}）：原文收进档案馆，需要时调阅。",
                seq, label, token_note
            );
            push_candidate(
                &mut raw,
                &mut order,
                Section::Pointer,
                seq,
                360 + (index as i32).min(20),
                pointer_line.clone(),
                pointer_line,
                false,
            );
            for line in tool_error_lines(&message.content) {
                let rendered = format!("- m{}（{}）：{}", seq, label, line);
                let score = score_fragment(&line, "tool", index, false, &[]);
                push_candidate(
                    &mut raw,
                    &mut order,
                    Section::Keep,
                    seq,
                    score.max(380),
                    rendered,
                    line,
                    false,
                );
            }
            continue;
        }

        if role == "clip" {
            let old_ref = message
                .checkpoint_ref
                .clone()
                .filter(|value| !value.trim().is_empty())
                .unwrap_or_else(|| format!("m{}", seq));
            let pointer_line = format!("- {}（旧剪报页）：原样收进档案馆，需要时调阅。", old_ref);
            push_candidate(
                &mut raw,
                &mut order,
                Section::Pointer,
                seq,
                350,
                pointer_line.clone(),
                pointer_line,
                false,
            );

            let body = strip_checkpoint_frame(&message.content);
            let mut pending_render: Option<String> = None;
            let mut pending_text = String::new();
            for raw_line in body.lines() {
                let trimmed = clean_line(raw_line);
                if trimmed.is_empty() || is_framing_line(&trimmed) {
                    continue;
                }
                if trimmed.starts_with("- m") {
                    if let Some(rendered) = pending_render.take() {
                        push_clip_block(
                            &mut raw,
                            &mut order,
                            seq,
                            index,
                            rendered,
                            std::mem::take(&mut pending_text),
                        );
                    }
                    if trimmed.contains("原文收进档案馆") || trimmed.contains("需要时调阅")
                    {
                        continue;
                    }
                    let cleaned = old_fragment_prefix_re()
                        .replace(&trimmed, "")
                        .trim()
                        .to_string();
                    if cleaned.is_empty() {
                        continue;
                    }
                    pending_render = Some(trimmed);
                    pending_text = cleaned;
                    continue;
                }
                if let Some(rendered) = pending_render.as_mut() {
                    // 旧剪报页的多行片段：续行接回同一块，避免再次剪报时丢失换行与正文。
                    if !pending_text.is_empty() {
                        pending_text.push('\n');
                        rendered.push('\n');
                    }
                    pending_text.push_str(&trimmed);
                    rendered.push_str(&trimmed);
                } else if (constraint_re().is_match(&trimmed)
                    || path_re().is_match(&trimmed)
                    || number_re().is_match(&trimmed))
                    && trimmed.chars().count() <= 360
                {
                    let cleaned = cap_chars(&trimmed, 280);
                    let rendered = format!("- {}（旧剪报）：{}", old_ref, cleaned);
                    push_clip_block(&mut raw, &mut order, seq, index, rendered, cleaned);
                }
            }
            if let Some(rendered) = pending_render.take() {
                push_clip_block(&mut raw, &mut order, seq, index, rendered, pending_text);
            }
            continue;
        }

        let keywords = top_keywords(&message.content);
        let signatures = code_signatures(&message.content);
        for signature in &signatures {
            let rendered = format!("- m{}（代码）：{}", seq, signature);
            let score = score_fragment(signature, role, index, true, &keywords);
            push_candidate(
                &mut raw,
                &mut order,
                Section::Keep,
                seq,
                score,
                rendered,
                signature.clone(),
                true,
            );
        }

        let prose = prose_without_code_fences(&message.content);
        let fragments = split_fragments(&prose, 280);
        for fragment in &fragments {
            let rendered = format!("- m{}（{}）：{}", seq, role_label(role), fragment);
            let score = score_fragment(fragment, role, index, false, &keywords);
            push_candidate(
                &mut raw,
                &mut order,
                Section::Keep,
                seq,
                score,
                rendered,
                fragment.clone(),
                false,
            );
        }

        if fragments.is_empty() && signatures.is_empty() && !message.content.trim().is_empty() {
            let pointer_line = format!(
                "- m{}（{}）：原文收进档案馆，需要时调阅。",
                seq,
                role_label(role)
            );
            push_candidate(
                &mut raw,
                &mut order,
                Section::Pointer,
                seq,
                260,
                pointer_line.clone(),
                pointer_line,
                false,
            );
        }
    }

    let first_seq = messages
        .first()
        .map(|m| m.seq)
        .unwrap_or(input.range_start_seq);
    let last_seq = messages
        .last()
        .map(|m| m.seq)
        .unwrap_or(input.range_end_seq);
    let page_pointer = format!(
        "- m{}–m{}（本页旧报）：整段都收进档案馆，调阅编号 \"{}\"。",
        first_seq, last_seq, input.page_ref
    );
    push_candidate(
        &mut raw,
        &mut order,
        Section::Pointer,
        first_seq,
        340,
        page_pointer.clone(),
        page_pointer,
        false,
    );

    if let Some(last) = raw.last_mut() {
        last.is_page_pointer = true;
    }
    raw
}
fn section_rank(section: Section) -> u8 {
    match section {
        Section::Keep => 0,
        Section::Pointer => 1,
    }
}

fn priority(left: &Candidate, right: &Candidate) -> std::cmp::Ordering {
    right
        .score
        .cmp(&left.score)
        .then(left.seq.cmp(&right.seq))
        .then(left.order.cmp(&right.order))
        .then(section_rank(left.section).cmp(&section_rank(right.section)))
}

fn normalized_key(text: &str) -> String {
    normalize_cjk(text)
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn dedup_candidates(raw: Vec<Candidate>) -> Vec<Candidate> {
    let mut pointers = Vec::new();
    let mut keeps = Vec::new();
    for candidate in raw {
        if candidate.section == Section::Pointer {
            pointers.push(candidate);
        } else {
            keeps.push(candidate);
        }
    }
    keeps.sort_by(priority);

    let fp = SimHashFingerprinter::new(Canonicalizer::default(), WordTokenizer);
    let mut exact: HashSet<String> = HashSet::new();
    let mut selected: Vec<Candidate> = Vec::new();
    let mut sigs: Vec<(SimHash64, usize)> = Vec::new();

    for candidate in keeps {
        let key = normalized_key(&candidate.text);
        if key.is_empty() || exact.contains(&key) {
            continue;
        }
        let char_len = candidate.text.chars().count();
        let mut duplicate = false;

        if char_len >= 8 {
            let a = cap_chars(&key, 160);
            for previous in selected.iter().rev().take(40) {
                if previous.section != Section::Keep {
                    continue;
                }
                let b = cap_chars(&normalized_key(&previous.text), 160);
                if normalized_levenshtein(&a, &b) >= 0.90 {
                    duplicate = true;
                    break;
                }
            }
        }

        if !duplicate && char_len >= 16 {
            if let Ok(sig) = fp.fingerprint(&normalize_cjk(&candidate.text)) {
                for (previous_sig, previous_len) in sigs.iter().rev().take(60) {
                    if (*previous_len as i64 - char_len as i64).abs() <= 12
                        && hamming(sig, *previous_sig) <= 4
                    {
                        duplicate = true;
                        break;
                    }
                }
                if !duplicate {
                    sigs.push((sig, char_len));
                }
            }
        }

        if duplicate {
            continue;
        }
        exact.insert(key);
        selected.push(candidate);
    }

    let mut seen_pointers: HashSet<String> = HashSet::new();
    for pointer in pointers {
        if seen_pointers.insert(pointer.line.to_lowercase()) {
            selected.push(pointer);
        }
    }
    selected
}

fn strong_entities(text: &str) -> HashSet<String> {
    let mut out = HashSet::new();
    let normalize = |value: &str| -> String {
        value
            .trim()
            .trim_matches(|c: char| {
                c.is_whitespace()
                    || matches!(
                        c,
                        '"' | '\''
                            | '('
                            | ')'
                            | '['
                            | ']'
                            | '{'
                            | '}'
                            | ','
                            | ';'
                            | '。'
                            | '；'
                            | '：'
                            | ':'
                    )
            })
            .to_ascii_lowercase()
    };
    for found in path_re().find_iter(text) {
        let value = normalize(found.as_str());
        if value.len() >= 3 {
            out.insert(value);
        }
    }
    for found in version_re().find_iter(text) {
        let value = normalize(found.as_str());
        if !value.is_empty() {
            out.insert(value);
        }
    }
    out
}
fn apply_cross_message_redundancy_penalty(candidates: &mut [Candidate]) {
    let mut order: Vec<usize> = candidates
        .iter()
        .enumerate()
        .filter(|(_, candidate)| candidate.section == Section::Keep)
        .map(|(index, _)| index)
        .collect();
    // 按消息原始顺序判定首次出现：先出现的约束才是权威，后面的重复确认降权/折叠。
    order.sort_by_key(|&index| candidates[index].order);
    let mut entity_owner: HashMap<String, u64> = HashMap::new();
    for index in order {
        let entities = strong_entities(&candidates[index].text);
        if !candidates[index].is_code
            && candidates[index].line.contains("（用户）")
            && candidates[index].text.chars().count() < 400
            && !entities.is_empty()
            && entities.iter().all(|entity| {
                entity_owner
                    .get(entity)
                    .is_some_and(|owner| *owner != candidates[index].seq)
            })
        {
            candidates[index].is_redundant = true;
            candidates[index].score /= 3;
        }
        for entity in entities {
            entity_owner.entry(entity).or_insert(candidates[index].seq);
        }
    }
}
fn similarity_tokens(text: &str) -> HashSet<String> {
    let normalized = normalize_cjk(text).to_lowercase();
    let mut out = HashSet::new();
    for token in jieba().cut(&normalized, false) {
        let trimmed = token.word.trim();
        if trimmed.is_empty() {
            continue;
        }
        let char_len = trimmed.chars().count();
        let ascii_word = trimmed.chars().all(|c| c.is_ascii_alphanumeric());
        if char_len >= 2 || ascii_word {
            out.insert(trimmed.to_string());
        }
    }
    if out.is_empty() {
        for word in normalized.split_whitespace() {
            if word.chars().count() >= 2 {
                out.insert(word.to_string());
            }
        }
    }
    out
}

fn apply_textrank(candidates: &mut [Candidate]) {
    let idxs: Vec<usize> = candidates
        .iter()
        .enumerate()
        .filter(|(_, candidate)| candidate.section == Section::Keep)
        .map(|(index, _)| index)
        .take(80)
        .collect();
    if idxs.len() < 2 {
        return;
    }

    let token_sets: Vec<HashSet<String>> = idxs
        .iter()
        .map(|&index| similarity_tokens(&candidates[index].text))
        .collect();

    let mut graph: Graph<usize, f32> = Graph::new();
    let nodes: Vec<_> = (0..idxs.len()).map(|i| graph.add_node(i)).collect();
    let mut edges = 0usize;
    for i in 0..idxs.len() {
        for j in (i + 1)..idxs.len() {
            let left = &token_sets[i];
            let right = &token_sets[j];
            if left.is_empty() || right.is_empty() {
                continue;
            }
            let intersection = left.intersection(right).count();
            if intersection == 0 {
                continue;
            }
            let union = left.len() + right.len() - intersection;
            let similarity = intersection as f32 / union.max(1) as f32;
            if similarity >= 0.12 {
                graph.add_edge(nodes[i], nodes[j], similarity);
                graph.add_edge(nodes[j], nodes[i], similarity);
                edges += 1;
            }
        }
    }
    if edges == 0 {
        return;
    }

    let ranks: Vec<f32> = petgraph::algo::page_rank(&graph, 0.85_f32, 20);
    for (position, &candidate_index) in idxs.iter().enumerate() {
        let bonus = (ranks.get(position).copied().unwrap_or(0.0) * 200.0).round() as i32;
        candidates[candidate_index].score += bonus;
    }
}

fn render_page(header: &str, guide: &str, selected: &[Candidate]) -> String {
    let mut keeps: Vec<&Candidate> = selected
        .iter()
        .filter(|candidate| candidate.section == Section::Keep)
        .collect();
    let mut pointers: Vec<&Candidate> = selected
        .iter()
        .filter(|candidate| candidate.section == Section::Pointer)
        .collect();
    keeps.sort_by_key(|candidate| candidate.order);
    pointers.sort_by_key(|candidate| candidate.order);

    let mut lines = vec![header.to_string()];
    if !keeps.is_empty() {
        lines.push("〔留着的话〕".to_string());
        lines.extend(keeps.into_iter().map(|candidate| candidate.line.clone()));
    }
    if !pointers.is_empty() {
        lines.push("〔只留指针〕".to_string());
        lines.extend(pointers.into_iter().map(|candidate| candidate.line.clone()));
    }
    lines.push(guide.to_string());
    lines.join("\n")
}

fn count_tokens(tokenizer: &Tokenizer, model_id: &str, text: &str) -> Result<u32, String> {
    tokenizer.count_tokens(model_id, text)
}

const MAX_CODE_PER_SEQ: usize = 4;
const MAX_PROSE_PER_SEQ: usize = 3;

fn fits_type_cap(
    candidate: &Candidate,
    code_per_seq: &HashMap<u64, usize>,
    prose_per_seq: &HashMap<u64, usize>,
) -> bool {
    match candidate.section {
        Section::Keep if candidate.is_code => {
            code_per_seq.get(&candidate.seq).copied().unwrap_or(0) < MAX_CODE_PER_SEQ
        }
        Section::Keep => {
            prose_per_seq.get(&candidate.seq).copied().unwrap_or(0) < MAX_PROSE_PER_SEQ
        }
        Section::Pointer => true,
    }
}

fn add_type_count(
    candidate: &Candidate,
    code_per_seq: &mut HashMap<u64, usize>,
    prose_per_seq: &mut HashMap<u64, usize>,
) {
    if candidate.section != Section::Keep {
        return;
    }
    if candidate.is_code {
        *code_per_seq.entry(candidate.seq).or_insert(0) += 1;
    } else {
        *prose_per_seq.entry(candidate.seq).or_insert(0) += 1;
    }
}
pub fn generate_clip(tokenizer: &Tokenizer, input_json: &str) -> Result<String, String> {
    let input: ClipInput = serde_json::from_str(input_json)
        .map_err(|error| format!("clip_input_invalid: {}", error))?;
    let _ = &input.kind;

    let messages: Vec<ClipMessage> = input
        .messages
        .iter()
        .filter(|message| !message.content.trim().is_empty())
        .cloned()
        .collect();
    if messages.is_empty() {
        return Ok("null".to_string());
    }

    let raw = extract_candidates(&input, &messages);
    let mut candidates = dedup_candidates(raw);
    apply_textrank(&mut candidates);
    apply_cross_message_redundancy_penalty(&mut candidates);
    candidates.sort_by(priority);

    let target = input.target_tokens.max(24) as usize;
    let header = format!(
        "本页替掉 m{}–m{} 的旧报纸（共 {} 期，约 {} token）。",
        input.range_start_seq,
        input.range_end_seq,
        messages.len(),
        input.original_tokens
    );
    let guide_full = format!(
        "被折走的内容没有丢：用 ctx_recall 调阅本页（refs 填 \"{}\"），或按 m 编号（如 m{}）取回；也可用 ctx_index 搜关键词。",
        input.page_ref, input.range_start_seq
    );
    let guide_short = format!("调阅：ctx_recall refs=[\"{}\"]。", input.page_ref);

    let header_tokens = count_tokens(tokenizer, &input.model_id, &header)? as usize;
    let full_guide_tokens = count_tokens(tokenizer, &input.model_id, &guide_full)? as usize;
    let guide = if header_tokens + full_guide_tokens <= (target / 2).max(48) {
        guide_full
    } else {
        guide_short
    };
    let guide_tokens = count_tokens(tokenizer, &input.model_id, &guide)? as usize;
    let base_cost = header_tokens + guide_tokens + 1;
    let keep_header_cost = count_tokens(tokenizer, &input.model_id, "〔留着的话〕")? as usize + 1;
    let pointer_header_cost =
        count_tokens(tokenizer, &input.model_id, "〔只留指针〕")? as usize + 1;

    let mut selected_pointers: Vec<Candidate> = Vec::new();
    let mut selected_keeps: Vec<Candidate> = Vec::new();
    let total_budget = target.saturating_sub(base_cost);

    // 1) 预留指针预算：先保证页面级调阅指针，再在额度内保留工具/旧页指针。
    let pointer_reserve = (total_budget / 5).clamp(24, 160).min(total_budget);
    let mut pointer_spent = 0usize;
    if let Some(page) = candidates
        .iter()
        .find(|candidate| candidate.section == Section::Pointer && candidate.is_page_pointer)
    {
        let cost = count_tokens(tokenizer, &input.model_id, &page.line)? as usize + 1;
        let total = cost + pointer_header_cost;
        if total <= total_budget {
            selected_pointers.push(page.clone());
            pointer_spent += total;
        }
    }
    let mut pointer_candidates: Vec<&Candidate> = candidates
        .iter()
        .filter(|candidate| candidate.section == Section::Pointer && !candidate.is_page_pointer)
        .collect();
    pointer_candidates.sort_by(|left, right| priority(left, right));
    for candidate in pointer_candidates {
        let line_cost = count_tokens(tokenizer, &input.model_id, &candidate.line)? as usize + 1;
        let extra = line_cost
            + if selected_pointers.is_empty() {
                pointer_header_cost
            } else {
                0
            };
        if pointer_spent + extra <= pointer_reserve && pointer_spent + extra <= total_budget {
            selected_pointers.push(candidate.clone());
            pointer_spent += extra;
        }
    }
    // 2) 正文片段：按优先级贪心装入，再对未选中项做有上限的确定性交换修正，
    //    避免高分大块被较小低价值片段挤掉；代码声明与散文分别限流。
    let keeps_budget = total_budget
        .saturating_sub(pointer_spent)
        .saturating_sub(keep_header_cost);
    let mut keep_spent = 0usize;
    let mut code_per_seq: HashMap<u64, usize> = HashMap::new();
    let mut prose_per_seq: HashMap<u64, usize> = HashMap::new();
    let mut unselected: Vec<Candidate> = Vec::new();
    let mut all_keeps: Vec<Candidate> = candidates
        .iter()
        .filter(|candidate| candidate.section == Section::Keep && !candidate.is_redundant)
        .cloned()
        .collect();
    if all_keeps.is_empty() {
        all_keeps = candidates
            .iter()
            .filter(|candidate| candidate.section == Section::Keep)
            .cloned()
            .collect();
    }

    for candidate in &all_keeps {
        let cost = count_tokens(tokenizer, &input.model_id, &candidate.line)? as usize + 1;
        if !fits_type_cap(candidate, &code_per_seq, &prose_per_seq) {
            unselected.push(candidate.clone());
            continue;
        }
        if keep_spent + cost <= keeps_budget {
            keep_spent += cost;
            add_type_count(candidate, &mut code_per_seq, &mut prose_per_seq);
            selected_keeps.push(candidate.clone());
        } else {
            unselected.push(candidate.clone());
        }
    }
    for candidate in unselected {
        let cost = count_tokens(tokenizer, &input.model_id, &candidate.line)? as usize + 1;
        if cost > keeps_budget || !fits_type_cap(&candidate, &code_per_seq, &prose_per_seq) {
            continue;
        }
        let mut evicted_indices: Vec<usize> = Vec::new();
        let mut freed = 0usize;
        let mut indices_by_priority: Vec<usize> = (0..selected_keeps.len()).collect();
        indices_by_priority
            .sort_by(|&left, &right| priority(&selected_keeps[left], &selected_keeps[right]));
        indices_by_priority.reverse();
        for index in indices_by_priority {
            if evicted_indices.len() >= 2 {
                break;
            }
            if priority(&candidate, &selected_keeps[index]) != std::cmp::Ordering::Less {
                break;
            }
            freed +=
                count_tokens(tokenizer, &input.model_id, &selected_keeps[index].line)? as usize + 1;
            evicted_indices.push(index);
            if keep_spent.saturating_sub(freed) + cost <= keeps_budget {
                break;
            }
        }
        if evicted_indices.is_empty() || keep_spent.saturating_sub(freed) + cost > keeps_budget {
            continue;
        }
        let evicted_set: HashSet<usize> = evicted_indices.into_iter().collect();
        selected_keeps = selected_keeps
            .into_iter()
            .enumerate()
            .filter_map(|(index, item)| {
                if evicted_set.contains(&index) {
                    None
                } else {
                    Some(item)
                }
            })
            .collect();
        keep_spent = keep_spent.saturating_sub(freed) + cost;
        selected_keeps.push(candidate);
        code_per_seq.clear();
        prose_per_seq.clear();
        for item in &selected_keeps {
            add_type_count(item, &mut code_per_seq, &mut prose_per_seq);
        }
    }

    selected_keeps.sort_by(priority);
    let mut selected: Vec<Candidate> = Vec::new();
    selected.extend(selected_keeps.iter().cloned());
    selected.extend(selected_pointers.iter().cloned());
    let mut text = render_page(&header, &guide, &selected);
    while count_tokens(tokenizer, &input.model_id, &text)? as usize > target {
        if selected_keeps.pop().is_some() {
            selected = selected_keeps
                .iter()
                .cloned()
                .chain(selected_pointers.iter().cloned())
                .collect();
            text = render_page(&header, &guide, &selected);
            continue;
        }
        if let Some(position) = selected_pointers
            .iter()
            .rposition(|candidate| !candidate.is_page_pointer)
        {
            selected_pointers.remove(position);
            selected = selected_keeps
                .iter()
                .cloned()
                .chain(selected_pointers.iter().cloned())
                .collect();
            text = render_page(&header, &guide, &selected);
            continue;
        }
        break;
    }

    let tokens = count_tokens(tokenizer, &input.model_id, &text)?;
    let kept_fragments = selected_keeps.len();
    let pointer_lines = selected_pointers.len();

    let output = ClipOutput {
        text,
        tokens,
        kept_fragments,
        pointer_lines,
        generator_version: CLIP_GENERATOR_VERSION,
    };
    serde_json::to_string(&output).map_err(|error| format!("clip_output_invalid: {}", error))
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::EngineConfig;
    use serde_json::Value;

    fn test_input(target_tokens: u64) -> String {
        let payload = serde_json::json!({
            "kind": "compact",
            "ref": "seg10",
            "rangeStartSeq": 10,
            "rangeEndSeq": 24,
            "originalTokens": 5000,
            "targetTokens": target_tokens,
            "modelId": "deepseek-chat",
            "messages": [
                {
                    "seq": 10,
                    "role": "user",
                    "content": "必须保留：不要改测试；目标文件 src/core.ts；目标版本 1.2.3。",
                    "tokens": 100
                },
                {
                    "seq": 11,
                    "role": "assistant",
                    "content": "决定采用方案 B，因为旧方案会导致权限不足。\n```rust\npub fn build_ledger(input: &str) -> usize { input.len() }\nstruct ClipPage { text: String }\n```",
                    "tokens": 120
                },
                {
                    "seq": 12,
                    "role": "tool",
                    "toolName": "pwsh",
                    "content": "SECRET-TOOL-BODY ".repeat(2000),
                    "tokens": 2400
                },
                {
                    "seq": 13,
                    "role": "assistant",
                    "content": "下一步：验证恢复入口。中文关键词：剪报册与档案馆。",
                    "tokens": 40
                }
            ]
        });
        payload.to_string()
    }

    #[test]
    fn deterministic_clip_contains_fragments_pointers_and_guide() {
        let tokenizer = Tokenizer::new(&EngineConfig::default());
        let first = generate_clip(&tokenizer, &test_input(400)).expect("first clip");
        let second = generate_clip(&tokenizer, &test_input(400)).expect("second clip");
        assert_eq!(
            first, second,
            "same input must produce byte-identical output"
        );

        let parsed: Value = serde_json::from_str(&first).expect("json");
        let text = parsed["text"].as_str().expect("text");
        assert!(text.contains("不要改测试"));
        assert!(text.contains("src/core.ts"));
        assert!(text.contains("1.2.3"));
        assert!(text.contains("决定采用方案 B"));
        assert!(
            text.contains("pub fn build_ledger"),
            "tree-sitter should extract Rust signature: {}",
            text
        );
        assert!(
            text.contains("struct ClipPage"),
            "tree-sitter should extract Rust struct: {}",
            text
        );
        assert!(text.contains("m12"));
        assert!(text.contains("原文收进档案馆"));
        assert!(text.contains("ctx_recall"));
        assert!(text.contains("seg10"));
        assert!(!text.contains("SECRET-TOOL-BODY"));
        assert!(!text.contains("账本"));
        assert!(!text.contains("checkpoint"));
        assert!(!text.contains("compaction"));
        assert!(!text.contains("epoch"));
        assert!(parsed["tokens"].as_u64().unwrap_or(0) > 0);
        assert!(parsed["keptFragments"].as_u64().unwrap_or(0) >= 2);
        assert!(parsed["pointerLines"].as_u64().unwrap_or(0) >= 1);
    }

    #[test]
    fn tight_budget_trims_but_keeps_recovery_guide_and_deterministic() {
        let tokenizer = Tokenizer::new(&EngineConfig::default());
        let tight = generate_clip(&tokenizer, &test_input(80)).expect("tight clip");
        let parsed: Value = serde_json::from_str(&tight).expect("json");
        let text = parsed["text"].as_str().expect("text");
        assert!(text.contains("ctx_recall"));
        assert!(text.contains("seg10"));
        assert!(parsed["tokens"].as_u64().unwrap_or(9999) <= 80);
    }

    #[test]
    fn code_signature_survives_tight_budget_against_repetitive_user_text() {
        let tokenizer = Tokenizer::new(&EngineConfig::default());
        let long_user = format!(
            "必须保留：不要动 src/core.ts；南京长江大桥；{}",
            "alpha beta gamma ".repeat(80)
        );
        let long_assistant = format!(
            "决定采用方案 B。\n```rust\npub fn clip_page(input: &str) -> usize {{ input.len() }}\nstruct ClipPage {{ pages: usize }}\n```\n中文约束：档案馆必须能召回原文。{}",
            "delta epsilon ".repeat(60)
        );
        let payload = serde_json::json!({
            "kind": "force",
            "ref": "fc3",
            "rangeStartSeq": 3,
            "rangeEndSeq": 15,
            "originalTokens": 1360,
            "targetTokens": 340,
            "modelId": "test-model",
            "messages": [
                { "seq": 3, "role": "user", "content": long_user, "tokens": 100 },
                { "seq": 4, "role": "assistant", "content": long_assistant, "tokens": 100 },
                { "seq": 9, "role": "user", "content": format!("round2 user {}", "alpha beta ".repeat(80)), "tokens": 100 }
            ]
        });
        let parsed: Value =
            serde_json::from_str(&generate_clip(&tokenizer, &payload.to_string()).expect("clip"))
                .expect("json");
        let text = parsed["text"].as_str().expect("text");
        assert!(
            text.contains("src/core.ts"),
            "path must stay intact: {}",
            text
        );
        assert!(
            text.contains("pub fn clip_page"),
            "code signature must survive tight budget: {}",
            text
        );
        assert!(text.contains("ctx_recall"));
        assert!(parsed["tokens"].as_u64().unwrap_or(9999) <= 340);
    }
    #[test]
    fn long_cjk_without_delimiters_stays_verbatim() {
        let tokenizer = Tokenizer::new(&EngineConfig::default());
        let content = "中文内容".repeat(400);
        let payload = serde_json::json!({
            "kind": "clip",
            "ref": "c1",
            "rangeStartSeq": 1,
            "rangeEndSeq": 1,
            "originalTokens": 5000,
            "targetTokens": 300,
            "modelId": "qwen3",
            "messages": [{ "seq": 1, "role": "user", "content": content, "tokens": 5000 }]
        });
        let parsed: Value =
            serde_json::from_str(&generate_clip(&tokenizer, &payload.to_string()).expect("clip"))
                .expect("json");
        let text = parsed["text"].as_str().expect("text");
        assert!(
            !text.contains('\u{FFFD}'),
            "must not contain replacement chars: {}",
            text
        );
        let mut user_fragments = 0usize;
        for line in text.lines().filter(|line| line.starts_with("- m1（用户）")) {
            let (_, fragment) = line.split_once('：').expect("fragment separator");
            assert!(
                content.contains(fragment),
                "fragment is not verbatim: {}",
                fragment
            );
            user_fragments += 1;
        }
        assert!(
            user_fragments > 0,
            "should keep at least one user fragment: {}",
            text
        );
    }
    #[test]
    fn cross_message_duplicate_entities_are_demoted_only_for_user_repeats() {
        let mut candidates = vec![
            Candidate {
                section: Section::Keep,
                seq: 3,
                order: 0,
                score: 500,
                line: "- m3（用户）：必须保留 src/core.ts 版本 1.2.3".into(),
                text: "必须保留 src/core.ts 版本 1.2.3".into(),
                is_code: false,
                is_page_pointer: false,
                is_redundant: false,
            },
            Candidate {
                section: Section::Keep,
                seq: 7,
                order: 1,
                score: 900,
                line: "- m7（用户）：顺便确认不要动 src/core.ts 版本 1.2.3".into(),
                text: "顺便确认不要动 src/core.ts 版本 1.2.3".into(),
                is_code: false,
                is_page_pointer: false,
                is_redundant: false,
            },
            Candidate {
                section: Section::Keep,
                seq: 4,
                order: 2,
                score: 500,
                line: "- m4（助手）：根因分析引用 src/core.ts 版本 1.2.3".into(),
                text: "根因分析引用 src/core.ts 版本 1.2.3".into(),
                is_code: false,
                is_page_pointer: false,
                is_redundant: false,
            },
            Candidate {
                section: Section::Keep,
                seq: 3,
                order: 3,
                score: 500,
                line: "- m3（用户）：另一段也提到 src/core.ts 版本 1.2.3".into(),
                text: "另一段也提到 src/core.ts 版本 1.2.3".into(),
                is_code: false,
                is_page_pointer: false,
                is_redundant: false,
            },
        ];
        apply_cross_message_redundancy_penalty(&mut candidates);
        assert_eq!(candidates[0].score, 500);
        assert_eq!(candidates[1].score, 300);
        assert!(candidates[1].is_redundant);
        assert!(!candidates[2].is_redundant);
        assert_eq!(candidates[2].score, 500);
        assert_eq!(candidates[3].score, 500);
    }
    #[test]
    fn preserves_newlines_inside_fragments() {
        let tokenizer = Tokenizer::new(&EngineConfig::default());
        let content = "必须保留以下约束：\n1. 不要改 src/core.ts。\n2. 目标版本 1.2.3。\n3. 结论：保持零模型。";
        let payload = serde_json::json!({
            "kind": "clip", "ref": "c1", "rangeStartSeq": 1, "rangeEndSeq": 1,
            "originalTokens": 200, "targetTokens": 500, "modelId": "deepseek-chat",
            "messages": [{ "seq": 1, "role": "user", "content": content, "tokens": 100 }]
        });
        let parsed: Value =
            serde_json::from_str(&generate_clip(&tokenizer, &payload.to_string()).expect("clip"))
                .expect("json");
        let text = parsed["text"].as_str().expect("text");
        assert!(text.contains("src/core.ts"), "{}", text);
        assert!(text.contains("1.2.3"), "{}", text);
        assert!(
            !text.contains("必须保留以下约束： 1.") && !text.contains("src/core.ts。 2."),
            "newlines collapsed: {}",
            text
        );
        assert!(
            text.lines()
                .any(|line| line.trim() == "1. 不要改 src/core.ts。"),
            "list item should stay on its own line: {}",
            text
        );
    }
    #[test]
    fn multiline_old_clip_fragment_survives_reclip() {
        let tokenizer = Tokenizer::new(&EngineConfig::default());
        let content = "<剪报页>\n本页替掉 m2–m4 的旧报纸（共 2 期，约 500 token）。\n〔留着的话〕\n- m2（用户）：必须保留以下约束：\n1. 不要改 src/core.ts。\n2. 目标版本 1.2.3。\n</剪报页>";
        let payload = serde_json::json!({
            "kind": "rebase", "ref": "R2", "rangeStartSeq": 5, "rangeEndSeq": 5,
            "originalTokens": 500, "targetTokens": 500, "modelId": "deepseek-chat",
            "messages": [{ "seq": 5, "role": "clip", "checkpointRef": "c1", "content": content, "tokens": 120 }]
        });
        let parsed: Value =
            serde_json::from_str(&generate_clip(&tokenizer, &payload.to_string()).expect("clip"))
                .expect("json");
        let text = parsed["text"].as_str().expect("text");
        assert!(
            text.contains("必须保留以下约束：\n1. 不要改 src/core.ts。\n2. 目标版本 1.2.3。"),
            "old multi-line fragment must survive reclip: {}",
            text
        );
    }
    #[test]
    fn balanced_budget_reserves_pointers_and_keeps_declarations_and_decisions() {
        let tokenizer = Tokenizer::new(&EngineConfig::default());
        let user1 = "必须保留：不要改 src/core.ts；目标版本 1.2.3。\n1. 不要删除原始日志。\n2. 测试必须覆盖 tight budget。".to_string();
        let assistant1 = "决定采用方案 B。\n```rust\npub struct ClipCandidate { pub seq: u64 }\npub fn protect_inline_periods(text: &str) -> String { text.to_string() }\nimpl ClipCandidate { pub fn is_code(&self) -> bool { true } }\n```".to_string();
        let tool1 = format!(
            "error: failed at src/core.ts\n{}",
            "log line alpha beta gamma delta\n".repeat(120)
        );
        let assistant2 = "实现决定：采用 cang-jie 0.22 的 ForSearch，不引入 tantivy-jieba。\n档案馆必须继续支持带空格的中文查询。\n下一步：补回归测试验证 targetTokens=340。".to_string();
        let user2 = "好的，顺便确认不要动 src/core.ts，也不要改版本 1.2.3。".to_string();
        let payload = serde_json::json!({
            "kind": "compact", "ref": "seg3", "rangeStartSeq": 3, "rangeEndSeq": 7,
            "originalTokens": 1600, "targetTokens": 520, "modelId": "deepseek-chat",
            "messages": [
                { "seq": 3, "role": "user", "content": user1, "tokens": 120 },
                { "seq": 4, "role": "assistant", "content": assistant1, "tokens": 140 },
                { "seq": 5, "role": "tool", "toolName": "pwsh", "content": tool1, "tokens": 900 },
                { "seq": 6, "role": "assistant", "content": assistant2, "tokens": 120 },
                { "seq": 7, "role": "user", "content": user2, "tokens": 40 }
            ]
        });
        let parsed: Value =
            serde_json::from_str(&generate_clip(&tokenizer, &payload.to_string()).expect("clip"))
                .expect("json");
        let text = parsed["text"].as_str().expect("text");
        assert!(
            parsed["pointerLines"].as_u64().unwrap_or(0) >= 1,
            "pointer should be reserved: {}",
            text
        );
        assert!(
            text.contains("只留指针"),
            "pointer section missing: {}",
            text
        );
        assert!(text.contains("本页旧报"), "page pointer missing: {}", text);
        assert!(
            text.contains("pub struct ClipCandidate"),
            "type declaration should survive: {}",
            text
        );
        assert!(
            text.contains("实现决定：采用 cang-jie"),
            "decision block should survive: {}",
            text
        );
        assert!(
            text.contains("src/core.ts"),
            "authoritative constraints should survive: {}",
            text
        );
        assert!(
            !text.contains("顺便确认"),
            "later duplicate user confirmation should be folded: {}",
            text
        );
        assert!(parsed["tokens"].as_u64().unwrap_or(9999) <= 520);
    }
    #[test]
    fn typescript_export_declarations_are_not_extracted_twice() {
        let tokenizer = Tokenizer::new(&EngineConfig::default());
        let content = "接口说明。\n```typescript\nexport interface ClipLedgerConfig { readonly modelId: string; }\nexport function buildEngineConfig(input: ClipLedgerConfig): string { return JSON.stringify(input); }\n```".to_string();
        let payload = serde_json::json!({
            "kind": "clip", "ref": "c8", "rangeStartSeq": 8, "rangeEndSeq": 8,
            "originalTokens": 200, "targetTokens": 500, "modelId": "deepseek-chat",
            "messages": [{ "seq": 8, "role": "assistant", "content": content, "tokens": 120 }]
        });
        let parsed: Value =
            serde_json::from_str(&generate_clip(&tokenizer, &payload.to_string()).expect("clip"))
                .expect("json");
        let text = parsed["text"].as_str().expect("text");
        assert_eq!(
            text.matches("interface ClipLedgerConfig").count(),
            1,
            "duplicate interface signature: {}",
            text
        );
        assert_eq!(
            text.matches("function buildEngineConfig").count(),
            1,
            "duplicate function signature: {}",
            text
        );
    }
    #[test]
    fn empty_messages_return_null_json() {
        let tokenizer = Tokenizer::new(&EngineConfig::default());
        let input = serde_json::json!({
            "kind": "clip",
            "ref": "c1",
            "rangeStartSeq": 1,
            "rangeEndSeq": 2,
            "originalTokens": 0,
            "targetTokens": 100,
            "modelId": "deepseek-chat",
            "messages": []
        });
        assert_eq!(
            generate_clip(&tokenizer, &input.to_string()).expect("empty"),
            "null"
        );
    }
}
