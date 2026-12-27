import { describe, expect, it } from "vitest";
import {
  computeFloorTokens,
  decideGate,
  resolveGatePolicy,
  type GateInput,
  type GatePolicy,
} from "../ts-core/gate.ts";
import type { SurfaceNodeInfo, SurfaceSnapshot } from "../ts-core/surface-plan.ts";

const policy: GatePolicy = {
  compactAt: 400,
  ceiling: 700,
  forceAt: 850,
  rejectAt: 950,
  baseMark: 200,
  minGrowth: 100,
};

function input(overrides: Partial<GateInput> = {}): GateInput {
  return {
    totalTokens: 500,
    floorTokens: 100,
    window: 1000,
    reservedOutput: 50,
    compactedAtEpoch: 0,
    rebaseEpoch: 1,
    lastClipTotal: 0,
    forceAttempted: false,
    hasRawRange: true,
    hasRebaseRange: true,
    policy,
    ...overrides,
  };
}

describe("剪报闸门 decideGate", () => {
  it("窗口未知时直接 pass", () => {
    expect(decideGate(input({ window: 0 })).action).toBe("pass");
  });

  it("I4 硬不变量优先：未兜底先 force，已兜底则 reject", () => {
    const hit = input({ totalTokens: 900, reservedOutput: 150 });
    expect(decideGate(hit)).toMatchObject({ action: "force", reason: "hard_budget_exceeded" });
    expect(decideGate({ ...hit, forceAttempted: true })).toMatchObject({
      action: "reject",
      reason: "hard_budget_exceeded_after_force",
    });
  });

  it("达到 force / reject 阈值都先强制收桌，重试后仍超则 reject", () => {
    expect(decideGate(input({ totalTokens: 860, floorTokens: 100 }))).toMatchObject({
      action: "force",
      reason: "force_threshold",
    });
    expect(
      decideGate(input({ totalTokens: 960, floorTokens: 100, reservedOutput: 10, forceAttempted: false })),
    ).toMatchObject({ action: "force", reason: "reject_threshold" });
    expect(
      decideGate(input({ totalTokens: 960, floorTokens: 100, reservedOutput: 10, forceAttempted: true })),
    ).toMatchObject({ action: "reject", reason: "reject_threshold_after_force" });
  });

  it("底座顶到 ceiling 时优先 nudge_rebase", () => {
    const decision = decideGate(input({ totalTokens: 600, floorTokens: 700 }));
    expect(decision).toMatchObject({ action: "nudge_rebase", reason: "floor_at_ceiling" });
    expect(decideGate(input({ floorTokens: 700, hasRebaseRange: false })).action).toBe("pass");
  });

  it("total 超 compactAt 且本 epoch 未 compact → nudge_compact", () => {
    expect(decideGate(input({ totalTokens: 401 }))).toMatchObject({
      action: "nudge_compact",
      reason: "compact_threshold",
    });
    const locked = decideGate(input({ totalTokens: 401, compactedAtEpoch: 1 }));
    expect(locked.action).toBe("nudge_clip");
  });

  it("未完成本 epoch 首批剪报前不会提前 clip", () => {
    const early = decideGate(input({ totalTokens: 350, compactedAtEpoch: 0, lastClipTotal: 0 }));
    expect(early.action).toBe("pass");
  });

  it("增长门决定 clip；未达增量不发 nudge", () => {
    const clip = decideGate(input({ totalTokens: 500, compactedAtEpoch: 1, lastClipTotal: 350 }));
    expect(clip).toMatchObject({ action: "nudge_clip", reason: "growth_threshold" });
    const quiet = decideGate(input({ totalTokens: 500, compactedAtEpoch: 1, lastClipTotal: 450 }));
    expect(quiet.action).toBe("pass");
  });

  it("没有可剪区间时不会发 nudge", () => {
    expect(decideGate(input({ totalTokens: 500, hasRawRange: false })).action).toBe("pass");
  });

  it("默认策略按 1M 窗口解析：40% / 70% / 85% / 95%，baseMark 20%", () => {
    const resolved = resolveGatePolicy(1_000_000);
    expect(resolved).toMatchObject({
      compactAt: 400_000,
      ceiling: 700_000,
      forceAt: 850_000,
      rejectAt: 950_000,
      baseMark: 200_000,
      minGrowth: 30_000,
    });
  });
});

describe("computeFloorTokens", () => {
  it("Floor = 固定开销 + system + 活跃剪报页 + 保护区原文", () => {
    const mk = (
      seq: number,
      position: number,
      role: string,
      tokens: number,
      extra: Partial<SurfaceNodeInfo> = {},
    ): SurfaceNodeInfo => ({
      seq,
      position,
      role,
      sourceKind: role === "user" ? "user" : "model",
      isSystem: role === "system",
      isCheckpoint: false,
      checkpoint: null,
      isNudge: false,
    isSkill: false,
      tokens,
      heuristicTokens: tokens,
      balancedBefore: true,
      balancedAfter: true,
      ...extra,
    });
    const snapshot: SurfaceSnapshot = {
      nodes: [
        mk(0, 0, "system", 10),
        mk(1, 1, "user", 300),
        mk(2, 2, "assistant", 20),
        mk(3, 3, "user", 200, { isCheckpoint: true }),
        mk(4, 4, "user", 40),
        mk(5, 5, "assistant", 50),
      ],
      totalTokens: 625,
      surfaceTokens: 620,
      overheadTokens: 5,
      window: 1000,
      reservedOutput: 100,
    };
    // 最近 1 轮从 pos4 起；floor = 5 + system10 + checkpoint200 + protected(40+50)
    expect(computeFloorTokens(snapshot, 1)).toBe(305);
  });
});

