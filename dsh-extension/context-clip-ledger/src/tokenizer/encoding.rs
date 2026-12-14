// src/tokenizer/encoding.rs —— 按模型 ID 取 tiktoken 编码
//
// 这里曾经是占位实现（encode 返回字符数），导致 capacity 的"分词"其实只是数了
// 一遍字符，tokenized_input 与密度估算没有本质区别。现在真正调用 tiktoken。
// tiktoken::get_encoding 内部做了全局缓存（返回 &'static CoreBpe），无需自己再缓存。

use super::cache::Encoding;

/// 按模型 ID 获取对应的 tiktoken 编码。
pub fn get_encoding(model_id: &str) -> Result<Box<dyn Encoding>, String> {
    let name = if model_id.starts_with("gpt-4o")
        || model_id.starts_with("o1")
        || model_id.starts_with("o3")
    {
        "o200k_base"
    } else {
        // DeepSeek 系列与 GPT-4 同族，用 cl100k_base
        "cl100k_base"
    };
    let bpe = tiktoken::get_encoding(name)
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
