// test/native.test.ts —— 原生 NAPI 引擎真实调用测试
//
// 直接加载编译出的 .node：容量计算、加载失败契约、抽取式折叠都走 Rust 实现。
// 闸门分支由 test/closure/gate-oracle.test.ts 覆盖；DSH 生产闸门走 ts-core/gate.ts。
import { describe, it, expect } from "vitest";
import { loadNativeEngine } from "../ts-core/native.ts";
import { testEngine } from "./helpers/engine.ts";

interface ExtractiveCompressResult {
  compressedMessages: Array<{ role: string; content: string }>;
  originalTokens: number;
  compressedTokens: number;
  savingsPct: number;
  method: string;
}

describe("引擎契约", () => {
  it("加载并实例化原生引擎：capacityCompute 产出有效容量", () => {
    const engine = loadNativeEngine(JSON.stringify({}));
    const cap = JSON.parse(
      engine.capacityCompute("s1", "deepseek-chat", JSON.stringify([{ role: "user", content: "hi" }])),
    );
    expect(cap.effectiveWindow).toBeGreaterThan(0);
    expect(cap.tokenizedInput).toBeGreaterThan(0);
  });

  it("加载失败契约：带 native_engine_unavailable、失败原因、尝试路径与构建提示", () => {
    let caught: unknown;
    try {
      loadNativeEngine("{not valid json");
    } catch (error) {
      caught = error;
    }
    const text = String(caught);
    expect(text).toContain("native_engine_unavailable");
    expect(text).toContain("Failed to parse config JSON");
    expect(text).toMatch(/clip_ledger\.[^\\/]*\.node/);
    expect(text).toContain("node scripts/build-native.mjs");
  });

  it("native capacityCompute 产出完整容量字段", () => {
    const engine = testEngine();
    const cap = JSON.parse(
      engine.capacityCompute(
        "s1",
        "deepseek-chat",
        JSON.stringify([
          { role: "system", content: "sys" },
          { role: "user", content: "hello" },
        ]),
      ),
    );
    expect(cap.effectiveWindow).toBe(1_000_000);
    expect(cap.estimatedInput).toBeGreaterThan(0);
    expect(cap.maxTokens).toBeGreaterThan(0);
    expect(cap.tokenizedInput).toBeGreaterThan(0);
    expect(cap.remainingBudget).toBeGreaterThan(0);
    expect(typeof cap.windowSource).toBe("string");
  });

  it("native extractiveCompress：保护区原文逐字保留、旧轮折成一页且 token 真下降", () => {
    const engine = testEngine();
    const messages = [
      { role: "system", content: "sys prompt must stay" },
      { role: "tool", toolName: "grep", toolArgs: JSON.stringify({ pattern: "needle", path: "src" }), content: "Found 1 match\n\nsrc/a.ts\nLine 7: needle here\n" },
      ...Array.from({ length: 20 }, (_, i) => [
        { role: "user", content: `question ${i} ` + "x".repeat(500) },
        { role: "assistant", content: `answer ${i} ` + "y".repeat(500) },
      ]).flat(),
    ];
    const inputJson = JSON.stringify(messages);
    const result = JSON.parse(
      engine.extractiveCompress(inputJson, 10_000),
    ) as ExtractiveCompressResult;

    expect(result.method).toBe("fold_page");
    expect(result.originalTokens).toBeGreaterThan(result.compressedTokens);
    expect(result.compressedTokens).toBeGreaterThan(0);
    expect(result.savingsPct).toBeGreaterThan(50);
    // 1 system + 1 折叠页 + 最后 3 轮（6 条保护区原文）
    expect(result.compressedMessages).toHaveLength(8);
    expect(result.compressedMessages[0]).toEqual(messages[0]);
    const fold = result.compressedMessages[1]!;
    expect(fold.role).toBe("assistant");
    expect(fold.content).toContain("<ctx_fold");
    expect(fold.content).toContain("ctx_recall");
    expect(fold.content).toContain("〔工作与文件感知摘要〕");
    expect(fold.content).toContain("[grep] 查询 \"needle\"（src）：命中 1 处：src/a.ts:7");
    expect(result.compressedMessages.slice(2)).toEqual(messages.slice(-6));
  });
});

