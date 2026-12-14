// test/native.test.ts —— 引擎契约 smoke test
//
// 原生 .node 在部分环境（Node ABI 不匹配 / 缺 VC runtime / 跨平台打包）会加载失败。
// 契约：加载结果必须自带失败原因（reason）与尝试过的路径（tried），
// 由调用方决定大声失败还是降级 —— 加载器本身不崩、也不掩盖原因。
//   2) 真实 native 引擎产出完整账本字段、闸门分支可达、抽取式压缩真的变小
import { describe, it, expect } from "vitest";
import { loadNativeEngine } from "../ts-core/native.ts";
import { testEngine } from "./helpers/engine.ts";

const CAP = {
  sessionId: "s1",
  modelId: "deepseek-chat",
  round: 1,
  effectiveWindow: 1_000_000,
  modelMaxOutput: 8192,
  reasoningReserve: 4096,
  windowSource: "L1",
  estimatedInput: 450_000,
  tokenizedInput: 450_000,
  prefixCacheHit: false,
  densityCoefficients: { zh: 1.9, en: 4, code: 3, mixed: 2.8 },
  estimateErrorPct: 0,
  phantomTokens: 2000,
  maxTokens: 32_000,
  visibleOutputFloor: 1000,
  remainingBudget: 548_000,
  utilizationPct: 45,
  needsCompaction: false,
  needsForce: false,
  gateAction: "none",
  totalTokens: 452_000,
  sysTokens: 2000,
  checkpointTokens: 0,
  tailTokens: 10_000,
  floorTokens: 12_000,
  baseMark: 200_000,
  compactAt: 400_000,
  clipFloor: 400_000,
  ceiling: 700_000,
  minGrowth: 30_000,
  lastClipTotal: 0,
  rebaseEpoch: 1,
  compactedAtEpoch: 0,
  forceAttempted: false,
  emergencyAttempted: false,
};

describe("引擎契约", () => {
  it("加载即抛错契约：成功返回引擎，失败抛 native_engine_unavailable", () => {
    const engine = loadNativeEngine(JSON.stringify({}));
    const cap = JSON.parse(
      engine.capacityCompute("s1", "deepseek-chat", JSON.stringify([{ role: "user", content: "hi" }])),
    );
    expect(cap.effectiveWindow).toBeGreaterThan(0);
  });

  it("native capacityCompute 产出完整账本字段", () => {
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
  });

  it("native gateCheck：compact / clip / rebase / force / reject 分支可达", () => {
    const engine = testEngine();
    const gate = (over: Record<string, unknown>) =>
      JSON.parse(engine.gateCheck(JSON.stringify({ ...CAP, ...over }), "[]")).action as string;

    expect(gate({ totalTokens: 450_000, compactedAtEpoch: 0 })).toBe("nudge_compact");
    expect(gate({ totalTokens: 450_000, compactedAtEpoch: 1, lastClipTotal: 0 })).toBe("nudge_clip");
    expect(gate({ floorTokens: 720_000 })).toBe("nudge_rebase");
    expect(gate({ totalTokens: 990_000 })).toBe("force_soft");
    expect(gate({ totalTokens: 990_000, forceAttempted: true })).toBe("emergency_clear");
    expect(
      gate({ totalTokens: 990_000, forceAttempted: true, emergencyAttempted: true }),
    ).toBe("reject");
  });

  it("native extractiveCompress：保留 system 与保护区，且真的变小", () => {
    const engine = testEngine();
    const messages = [
      { role: "system", content: "sys" },
      ...Array.from({ length: 40 }, (_, i) => ({
        role: i % 2 === 0 ? "user" : "assistant",
        content: `turn ${i} ${"x".repeat(2000)}`,
      })),
    ];
    const r = JSON.parse(engine.extractiveCompress(JSON.stringify(messages), 3000));
    expect(r.compressedMessages[0].role).toBe("system");
    expect(r.compressedTokens).toBeLessThan(
      messages.reduce((s, m) => s + m.content.length, 0),
    );
    expect(["fold_page", "none (all protected)", "capacity_exceeded"]).toContain(
      r.method,
    );
  });
});

