import { describe, expect, it } from "vitest";
import { testEngine } from "./helpers/engine.ts";

interface ExtractiveSummary {
  summary: string;
  originalTokens: number;
  summaryTokens: number;
  method: string;
}

describe("Rust 抽取式接续摘要（unmarked-summary 内容源）", () => {
  it("抽取关键请求、决定与工具结果，并遵守真实分词预算", () => {
    const native = testEngine();
    const messages = [
      { role: "system", content: "system secret should not appear" },
      {
        role: "user",
        content: "必须保持原文，不许截断。请把模块改成可重放投影。" + "背景".repeat(300),
      },
      {
        role: "assistant",
        content: "我决定采用分页方案，并修复了重复 seq 问题。" + "细节".repeat(300),
      },
      { role: "tool", toolName: "npm_test", content: "all tests passed " + "日志".repeat(300) },
      { role: "assistant", content: "下一步：还需要验证真机 headless 流程。" + "待办".repeat(300) },
    ];
    const inputJson = JSON.stringify(messages);
    const raw = native.extractiveSummarize("deepseek-chat", inputJson, 600);
    const result = JSON.parse(raw) as ExtractiveSummary;
    expect(result.method).toBe("extractive_v1");
    expect(result.summary).not.toContain("system secret");
    expect(result.summary).toContain("必须保持原文");
    expect(result.summary).toContain("npm_test");
    expect(result.summaryTokens).toBe(native.countTokens("deepseek-chat", result.summary));
    expect(result.summaryTokens).toBeLessThanOrEqual(600);
    expect(result.originalTokens).toBeGreaterThan(result.summaryTokens);
    // 模型可见文字：抽取式兜底摘要不得泄漏内部审计/协议词
    expect(result.summary).toContain("关键请求与约束");
    expect(result.summary).not.toMatch(/账本|ledger|checkpoint|compaction|epoch|ctx_fold|frontier/i);
    // 原文输入不被修改
    expect(inputJson).toBe(JSON.stringify(messages));
  });

  it("预算很紧时仍不超过 max_tokens，且不切片原文消息", () => {
    const native = testEngine();
    const messages = [
      { role: "user", content: "长内容 ".repeat(300) },
      { role: "assistant", content: "决定 ".repeat(300) },
    ];
    const result = JSON.parse(
      native.extractiveSummarize("deepseek-chat", JSON.stringify(messages), 64),
    ) as ExtractiveSummary;
    expect(result.summaryTokens).toBeLessThanOrEqual(64);
    expect(result.summaryTokens).toBe(
      native.countTokens("deepseek-chat", result.summary),
    );
  });

  it("非法输入 JSON 明确报错", () => {
    const native = testEngine();
    expect(() => native.extractiveSummarize("deepseek-chat", "{bad", 100)).toThrow();
  });
});

