// src/text_utils.rs —— 纯文本裁剪工具（**不是**压缩实现）
//
// 这些函数只做"把一段文本截短"的机械操作。压缩语义（把旧段整体折成一页剪报、
// 永不截断、永不动原内容）在 compactor.rs，禁止在压缩路径里调用这些函数。
// 放在独立文件里，就是为了不让它们再被误当成"压缩"。

pub(crate) fn truncate_user_message(content: &str, max_chars: usize) -> String {
    if content.len() <= max_chars {
        return content.to_string();
    }
    // 取首句 + 截断标记
    let first_sentence: String = content
        .chars()
        .take_while(|&c| c != '\n' && c != '。' && c != '.')
        .collect();
    if first_sentence.len() > max_chars {
        format!("{}…", &first_sentence[..max_chars])
    } else {
        format!("{}…[已截断]", first_sentence)
    }
}
