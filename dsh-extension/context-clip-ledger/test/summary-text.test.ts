// test/summary-text.test.ts —— 宿主摘要结果归一化
import { describe, expect, it } from "vitest";
import { summaryTextFromBlocks } from "../ts-core/summary-text.ts";

describe("summaryTextFromBlocks", () => {
  it("接受 text block 数组（DSH compactRegion 的返回形状）", () => {
    const text = summaryTextFromBlocks([
      { type: "text", text: "第一段：目标与约束" },
      { type: "text", text: "第二段：改动与验证" },
    ]);
    expect(text).toBe("第一段：目标与约束\n\n第二段：改动与验证");
  });

  it("接受裸字符串与 { summary } / { text } 包装", () => {
    expect(summaryTextFromBlocks("一句话摘要")).toBe("一句话摘要");
    expect(summaryTextFromBlocks({ summary: "包装摘要" })).toBe("包装摘要");
    expect(summaryTextFromBlocks({ text: "文本摘要" })).toBe("文本摘要");
  });

  it("忽略空块与非文本块，并压缩多余空行", () => {
    const text = summaryTextFromBlocks([
      { type: "text", text: "  " },
      { type: "image", data: "xxx" },
      null,
      undefined,
      { type: "text", text: "A\n\n\n\nB  " },
    ]);
    expect(text).toBe("A\n\nB");
  });

  it("无可用文本时返回空串（调用方据此走保底路径）", () => {
    expect(summaryTextFromBlocks([])).toBe("");
    expect(summaryTextFromBlocks(null)).toBe("");
    expect(summaryTextFromBlocks({ type: "text" })).toBe("");
  });

  it("超长摘要按上限截断，避免账本被单条摘要撑爆", () => {
    const long = "字".repeat(100);
    expect(summaryTextFromBlocks(long, 10)).toHaveLength(10);
  });
});
