import type { ClipLedgerEngine } from "../../ts-core/engine.ts";
// test/closure/gate-oracle.test.ts —— native.gateCheck 端口契约（真实 Rust NAPI；DSH 生产闸门由 ts-core/gate.ts 覆盖）
//
// 目标契约（来自规格/仿真）：
//   total = S+C+R+T, floor = S+C+T
//   1) total + maxTokens + reserve > W → force_soft / emergency_clear / reject
//   2) floor >= ceiling → nudge_rebase
//   3) total > compactAt && compactedAtEpoch < rebaseEpoch → nudge_compact
//   4) total >= clipFloor && floor < ceiling && growth → nudge_clip
//   5) else → none
//

import { describe, it, expect } from "vitest";
import { testEngine } from "../helpers/engine.ts";

type Cap = Record<string, unknown>;

function makeCap(over: Partial<Cap> = {}): Cap {
  return {
    sessionId: "s1",
    modelId: "deepseek-chat",
    round: 1,
    effectiveWindow: 1_000_000,
    estimatedInput: 300_000,
    totalTokens: 300_000,
    utilizationPct: 30,
    remainingBudget: 700_000,
    modelMaxOutput: 384_000,
    reasoningReserve: 8_000,
    maxTokens: 32_000,
    windowSource: "model",
    tokenizedInput: 300_000,
    prefixCacheHit: false,
    densityCoefficients: { zh: 1.9, en: 4, code: 3, mixed: 2.8 },
    estimateErrorPct: 0,
    phantomTokens: 2_000,
    visibleOutputFloor: 1_000,

    // ---- 目标契约字段 ----
    sysTokens: 2_880,
    checkpointTokens: 100_000,
    tailTokens: 9_000,
    floorTokens: 111_880,
    baseMark: 200_000,
    compactAt: 600_000,
    clipFloor: 600_000,
    ceiling: 700_000,
    minGrowth: 30_000,
    lastClipTotal: 500_000,
    rebaseEpoch: 1,
    compactedAtEpoch: 0,
    forceAttempted: false,
    emergencyAttempted: false,
    ...over,
  };
}

function gate(native: ClipLedgerEngine, cap: Cap): string {
  return JSON.parse(native.gateCheck(JSON.stringify(cap), "[]")).action;
}

describe("native gateCheck 端口契约（宿主无关；DSH 生产闸门见 gate.test.ts）", () => {
  const native = testEngine();

  it("Total > compactAt & 本 epoch 未 compact → nudge_compact", () => {
    expect(
      gate(
        native,
        makeCap({
          estimatedInput: 650_000,
          totalTokens: 650_000,
          floorTokens: 111_880,
          compactedAtEpoch: 0,
          rebaseEpoch: 1,
        }),
      ),
    ).toBe("nudge_compact");
  });

  it("Floor < ceiling & 已 compact & 增长够 → nudge_clip", () => {
    expect(
      gate(
        native,
        makeCap({
          estimatedInput: 650_000,
          totalTokens: 650_000,
          floorTokens: 400_000,
          compactedAtEpoch: 1,
          rebaseEpoch: 1,
          lastClipTotal: 500_000,
          minGrowth: 30_000,
        }),
      ),
    ).toBe("nudge_clip");
  });

  it("Floor >= ceiling → nudge_rebase", () => {
    expect(
      gate(
        native,
        makeCap({
          estimatedInput: 750_000,
          totalTokens: 750_000,
          floorTokens: 720_000,
          ceiling: 700_000,
        }),
      ),
    ).toBe("nudge_rebase");
  });

  it("硬不变量不成立且未 force → force_soft", () => {
    expect(
      gate(
        native,
        makeCap({
          estimatedInput: 970_000,
          totalTokens: 970_000,
          remainingBudget: 30_000,
          forceAttempted: false,
        }),
      ),
    ).toBe("force_soft");
  });

  it("force 后仍不成立且未 emergency → emergency_clear", () => {
    expect(
      gate(
        native,
        makeCap({
          estimatedInput: 980_000,
          totalTokens: 980_000,
          remainingBudget: 20_000,
          forceAttempted: true,
          emergencyAttempted: false,
        }),
      ),
    ).toBe("emergency_clear");
  });

  it("force + emergency 后仍不成立 → reject", () => {
    expect(
      gate(
        native,
        makeCap({
          estimatedInput: 980_000,
          totalTokens: 980_000,
          remainingBudget: 20_000,
          forceAttempted: true,
          emergencyAttempted: true,
        }),
      ),
    ).toBe("reject");
  });

  it("低水位 → none", () => {
    expect(
      gate(
        native,
        makeCap({
          estimatedInput: 300_000,
          totalTokens: 300_000,
          floorTokens: 111_880,
        }),
      ),
    ).toBe("none");
  });
});



