// src/tokenizer/encoding.rs —— 按模型 ID 取 tiktoken 编码
//
// tiktoken 5.9.x 是带 8 家 provider vocab 的统一 crate：OpenAI / Meta / DeepSeek /
// Alibaba(Qwen) / Mistral / Moonshot / Zhipu / MiniMax。优先用 tiktoken 自带的
// encoding_for_model / model_to_encoding 映射，不再把 DeepSeek/Qwen 硬编码成 cl100k_base。

use super::cache::Encoding;

/// 解析模型对应的 tiktoken 编码名。
fn encoding_name_for(model_id: &str) -> &'static str {
    let trimmed = model_id.trim();
    if let Some(name) = tiktoken::model_to_encoding(trimmed) {
        return name;
    }
    let lower = trimmed.to_ascii_lowercase();
    if let Some(name) = tiktoken::model_to_encoding(&lower) {
        return name;
    }
    if lower.contains("deepseek") {
        if lower.contains("v4")
            || lower.contains("chat")
            || lower.contains("reasoner")
            || lower.contains("flash")
        {
            return "deepseek_v4";
        }
        return "deepseek_v3";
    }
    if lower.contains("qwen") {
        if lower.contains("3.5")
            || lower.contains("3_5")
            || lower.contains("3.6")
            || lower.contains("qwen4")
        {
            return "qwen3_5";
        }
        return "qwen2";
    }
    if lower.starts_with("gpt-4o") || lower.starts_with("o1") || lower.starts_with("o3") {
        return "o200k_base";
    }
    "cl100k_base"
}

/// 按模型 ID 获取对应的 tiktoken 编码。
pub fn get_encoding(model_id: &str) -> Result<Box<dyn Encoding>, String> {
    let trimmed = model_id.trim();
    if let Some(bpe) = tiktoken::encoding_for_model(trimmed) {
        return Ok(Box::new(TiktokenEncoding { bpe }));
    }
    let name = encoding_name_for(trimmed);
    let bpe = tiktoken::get_encoding(name)
        .or_else(|| tiktoken::get_encoding("cl100k_base"))
        .ok_or_else(|| format!("tiktoken 不支持编码: {}", name))?;
    Ok(Box::new(TiktokenEncoding { bpe }))
}

/// tiktoken 编码包装（只读共享）。
struct TiktokenEncoding {
    bpe: &'static tiktoken::CoreBpe,
}

impl Encoding for TiktokenEncoding {
    fn encode(&self, text: &str) -> Vec<u32> {
        self.bpe.encode(text)
    }
}
