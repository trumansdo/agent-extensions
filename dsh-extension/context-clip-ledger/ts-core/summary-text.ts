// ts-core/summary-text.ts —— 从宿主摘要结果里提取纯文本（跨宿主/版本容错）
//
// 宿主的 compaction.summarize 返回的"摘要"形状随版本变化：
//   - string
//   - { summary: string } / { text: string }
//   - Array<{ type: "text", text: string }>
// 账本只关心"一段可持久化的文本"，所以统一在这里归一化。
// 归一化失败时返回空串——调用方据此判定"没有可用摘要"并走保底路径。

export interface SummaryBlockLike {
  type?: string;
  text?: string;
}

/** 把任意宿主摘要结果归一化为纯文本；无可用文本时返回 ""。 */
export function summaryTextFromBlocks(input: unknown, maxChars = 8000): string {
  const parts: string[] = [];

  const push = (v: unknown): void => {
    if (typeof v === "string") {
      if (v.trim()) parts.push(v);
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) push(item);
      return;
    }
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      for (const key of ["text", "summary", "content"]) {
        if (typeof o[key] === "string") {
          push(o[key]);
          return;
        }
        if (Array.isArray(o[key])) {
          push(o[key]);
          return;
        }
      }
    }
  };

  push(input);
  const text = parts
    .join("\n\n")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > maxChars ? text.slice(0, maxChars) : text;
}
