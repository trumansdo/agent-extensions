import { describe, expect, it } from "vitest";
import {
  CLIP_GENERATOR_VERSION,
  generateDeterministicClip,
  type ClipSourceMessage,
} from "../ts-core/deterministic-clip.ts";

const countTokens = (text: string): number => Math.max(1, Math.ceil(Array.from(text).length / 2));
const INTERNAL = /账本|ledger|checkpoint|compaction|epoch|frontier|Floor\s*=|Total\s*=|S\/C\/R\/T/i;

function input(messages: ClipSourceMessage[], targetTokens = 400) {
  return {
    kind: "compact" as const,
    ref: "seg10",
    rangeStartSeq: 10,
    rangeEndSeq: 24,
    originalTokens: 5000,
    targetTokens,
    modelId: "test-model",
    messages,
    countTokens,
  };
}

describe("确定性剪报生成器", () => {
  it("同输入两次生成字节级一致，且只含原文片段、指针与恢复指引", () => {
    const messages: ClipSourceMessage[] = [
      { seq: 10, role: "user", content: "必须保留：不要改测试；目标文件 src/core.ts。", tokens: 100 },
      { seq: 11, role: "assistant", content: "决定采用方案 B，因为旧方案会导致权限不足。", tokens: 80 },
      {
        seq: 12,
        role: "tool",
        toolName: "pwsh",
        content: "SECRET-TOOL-BODY ".repeat(400),
        tokens: 2400,
      },
      { seq: 13, role: "assistant", content: "下一步：验证恢复入口。", tokens: 40 },
    ];
    const first = generateDeterministicClip(input(messages));
    const second = generateDeterministicClip(input(messages));
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first!.text).toBe(second!.text);
    expect(first!.tokens).toBe(second!.tokens);
    expect(CLIP_GENERATOR_VERSION).toBe("clip-rules-v1-ts-fallback");

    expect(first!.text).toContain("不要改测试");
    expect(first!.text).toContain("src/core.ts");
    expect(first!.text).toContain("决定采用方案 B");
    expect(first!.text).toContain("下一步：验证恢复入口");
    expect(first!.text).toContain("m12");
    expect(first!.text).toContain("原文收进档案馆");
    expect(first!.text).toContain("ctx_recall");
    expect(first!.text).toContain("seg10");
    expect(first!.text).not.toContain("SECRET-TOOL-BODY");
    expect(first!.text).not.toMatch(INTERNAL);
  });

  it("预算收紧时确定性裁剪低优先级片段，但仍保留恢复指引", () => {
    const messages: ClipSourceMessage[] = Array.from({ length: 12 }, (_, i) => ({
      seq: 100 + i,
      role: i % 2 === 0 ? "user" : "assistant",
      content: "第 " + i + " 条普通说明：alpha beta gamma delta",
    }));
    const large = generateDeterministicClip(input(messages, 500))!;
    const small = generateDeterministicClip(input(messages, 80))!;
    expect(small.tokens).toBeLessThanOrEqual(large.tokens);
    expect(small.tokens).toBeLessThanOrEqual(80);
    expect(small.text).toContain("ctx_recall");
    expect(small.text).toContain("seg10");
    expect(small.text).not.toMatch(INTERNAL);
  });

  it("旧剪报页重编时保留旧页指针与高价值片段", () => {
    const oldPage = [
      "[剪报 c8] 下面这页是从较早的报纸上剪下后贴进剪报册的接续记录。",
      "",
      "<剪报页>",
      "本页替掉 m8–m9 的旧报纸（共 2 期，约 900 token）。",
      "〔留着的话〕",
      "- m8（用户）：必须保留旧约束：不能删除原始日志。",
      "〔只留指针〕",
      "- m9（工具结果 · pwsh，约 800 token）：原文收进档案馆，需要时调阅。",
      "被折走的内容没有丢：用 ctx_recall 调阅本页（refs 填 \"c8\"）。",
      "</剪报页>",
      "<ctx ref=\"c8\" />",
    ].join("\n");
    const messages: ClipSourceMessage[] = [
      { seq: 8, role: "clip", checkpointRef: "c8", content: oldPage, tokens: 200 },
      { seq: 9, role: "tool", toolName: "pwsh", content: "tool output", tokens: 300 },
    ];
    const generated = generateDeterministicClip({ ...input(messages, 300), kind: "rebase", ref: "R2" })!;
    expect(generated.text).toContain("c8（旧剪报页）");
    expect(generated.text).toContain("不能删除原始日志");
    expect(generated.text).toContain("m9（工具结果 · pwsh");
    expect(generated.text.split("被折走的内容没有丢").length - 1).toBe(1);
    expect(generated.text).not.toMatch(INTERNAL);
  });

  it("没有可读消息时返回 null", () => {
    expect(generateDeterministicClip(input([{ seq: 1, role: "user", content: "   " }]))).toBeNull();
  });
});