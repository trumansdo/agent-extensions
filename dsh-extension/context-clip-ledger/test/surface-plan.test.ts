import { describe, expect, it } from "vitest";
import {
  classifyCheckpointRef,
  parseCheckpointRefFromText,
  planClipLayout,
  protectedStartPosition,
  selectRawRange,
  selectRebaseRange,
  validateClipReply,
  validateSegmentCoverage,
  RangeValidationError,
  type SurfaceNodeInfo,
  type SurfaceSnapshot,
} from "../ts-core/surface-plan.ts";

function node(
  seq: number,
  position: number,
  role: string,
  tokens = 10,
  extra: Partial<SurfaceNodeInfo> = {},
): SurfaceNodeInfo {
  return {
    seq,
    position,
    role,
    sourceKind: role === "user" ? "user" : role === "system" ? "system-prompt" : "model",
    isSystem: role === "system",
    isCheckpoint: false,
    checkpoint: null,
    isNudge: false,
    tokens,
    heuristicTokens: tokens,
    balancedBefore: true,
    balancedAfter: true,
    ...extra,
  };
}

function snapshot(nodes: SurfaceNodeInfo[], totalTokens?: number): SurfaceSnapshot {
  const surfaceTokens = nodes.reduce((sum, n) => sum + n.tokens, 0);
  return {
    nodes,
    totalTokens: totalTokens ?? surfaceTokens,
    surfaceTokens,
    overheadTokens: 0,
    window: 10000,
    reservedOutput: 100,
  };
}

function checkpointNode(seq: number, position: number, ref = "c" + seq): SurfaceNodeInfo {
  return node(seq, position, "user", 20, {
    sourceKind: "compact-checkpoint",
    isCheckpoint: true,
    checkpoint: {
      ref,
      kind: "clip",
      rebaseEpoch: null,
      shadowedRange: { start: seq - 1, end: seq - 1 },
      shadowedSeqs: [seq - 1],
      shadowedTokenCount: 10,
    },
  });
}

describe("保护区与可剪区间", () => {
  it("保护区按最近 N 轮真实用户消息计算，排除剪报页/nudge/运行时上下文", () => {
    const nodes = [
      node(0, 0, "system"),
      node(1, 1, "user"),
      node(2, 2, "assistant"),
      node(3, 3, "user"),
      node(4, 4, "assistant"),
      node(5, 5, "user"),
      node(6, 6, "assistant"),
      node(7, 7, "user", 10, { isNudge: true, sourceKind: "plugin:context-clip-ledger" }),
      node(8, 8, "user", 10, { sourceKind: "runtime-context" }),
      checkpointNode(9, 9),
      node(10, 10, "user"),
      node(11, 11, "assistant"),
    ];
    expect(protectedStartPosition(nodes, 3)).toBe(3);
    expect(protectedStartPosition(nodes, 1)).toBe(10);
  });

  it("selectRawRange 跳过 system 头、baseMark、活跃剪报页与保护区", () => {
    const nodes = [
      node(0, 0, "system", 500),
      node(1, 1, "user", 100),
      node(2, 2, "assistant", 100),
      checkpointNode(3, 3),
      node(4, 4, "user", 100),
      node(5, 5, "assistant", 100),
      node(6, 6, "user", 100),
      node(7, 7, "assistant", 100),
    ];
    const snap = snapshot(nodes);
    // baseMark=0 → frontier 取链尾 pos3；保护区 2 轮从 pos4 起 → 无可剪
    expect(
      selectRawRange(snap, { protectedRounds: 2, baseMarkTokens: 0 }),
    ).toBeNull();
    // 保护区 1 轮从 pos6 起，可剪 pos4..5
    const range = selectRawRange(snap, { protectedRounds: 1, baseMarkTokens: 0 });
    expect(range).toEqual({ startIdx: 4, endIdx: 5 });
    // baseMark 增加到 150 → 越过 pos1..2，frontier 仍被链尾 pos3 压住
    expect(
      selectRawRange(snap, { protectedRounds: 1, baseMarkTokens: 150 }),
    ).toEqual({ startIdx: 4, endIdx: 5 });
  });

  it("selectRebaseRange 包含旧剪报页，但不含 system 头和保护区", () => {
    const nodes = [
      node(0, 0, "system"),
      node(1, 1, "user"),
      checkpointNode(2, 2),
      node(3, 3, "user"),
      node(4, 4, "assistant"),
    ];
    expect(selectRebaseRange(snapshot(nodes), 1)).toEqual({ startIdx: 1, endIdx: 2 });
  });

  it("边界不平衡时向内吸附，绝不切开工具配对", () => {
    const nodes = [
      node(0, 0, "system"),
      node(1, 1, "user", 10, { balancedBefore: false }),
      node(2, 2, "assistant", 10, { balancedAfter: false }),
      node(3, 3, "tool", 10, { balancedBefore: true, balancedAfter: true }),
      node(4, 4, "user"),
      node(5, 5, "assistant"),
    ];
    const snap = snapshot(nodes);
    // 保护区 1 轮从 pos4 起，pos1 不可作为起点 → 只剩 pos2..3；pos2.Before true, pos3.After true
    expect(selectRawRange(snap, { protectedRounds: 1, baseMarkTokens: 0 })).toEqual({
      startIdx: 2,
      endIdx: 3,
    });
  });

  it("保护区内没有可剪内容时返回 null", () => {
    const nodes = [node(0, 0, "system"), node(1, 1, "user"), node(2, 2, "assistant")];
    expect(selectRawRange(snapshot(nodes), { protectedRounds: 3, baseMarkTokens: 0 })).toBeNull();
  });
});

describe("clip 版面与覆盖校验", () => {
  it("planClipLayout 按 granularity 切格，且只在 balancedAfter 处下刀", () => {
    const nodes = [
      node(0, 0, "system"),
      node(1, 1, "user", 100, { balancedAfter: true }),
      node(2, 2, "assistant", 100, { balancedAfter: false }),
      node(3, 3, "tool", 100, { balancedAfter: true }),
      node(4, 4, "user", 100, { balancedAfter: true }),
      node(5, 5, "assistant", 100),
    ];
    const plan = planClipLayout(snapshot(nodes), { startIdx: 1, endIdx: 5 }, 150);
    expect(plan?.segments).toHaveLength(2);
    expect(plan?.segments.map((s) => [s.ref, s.startIdx, s.endIdx])).toEqual([
      ["c1", 1, 3],
      ["c4", 4, 5],
    ]);
    expect(plan?.range).toMatchObject({ startRef: "m1", endRef: "m5" });
  });

  it("尾格低于 minSegmentTokens 时并入前格；整段太薄则不成版", () => {
    const nodes = [
      node(1, 0, "user", 1000, { balancedAfter: true }),
      node(2, 1, "assistant", 10),
    ];
    const merged = planClipLayout(snapshot(nodes), { startIdx: 0, endIdx: 1 }, 500, 256);
    expect(merged?.segments).toHaveLength(1);
    expect(merged?.segments[0]).toMatchObject({
      ref: "c1",
      startIdx: 0,
      endIdx: 1,
      tokens: 1010,
    });
    const tiny = [node(3, 0, "assistant", 13)];
    expect(planClipLayout(snapshot(tiny), { startIdx: 0, endIdx: 0 }, 500, 256)).toBeNull();
  });
  it("maxRounds 限制单次 clip 轮数，保留连续闭合格子", () => {
    const nodes = [
      node(1, 0, "user", 300),
      node(2, 1, "assistant", 300),
      node(3, 2, "user", 300),
      node(4, 3, "assistant", 300),
      node(5, 4, "user", 300),
      node(6, 5, "assistant", 300),
    ];
    const oneRound = planClipLayout(snapshot(nodes), { startIdx: 0, endIdx: 5 }, 1000, 256, 1);
    expect(oneRound?.range).toMatchObject({ startSeq: 1, endSeq: 2 });
    expect(oneRound?.segments).toHaveLength(1);
    expect(oneRound?.segments[0]).toMatchObject({ startSeq: 1, endSeq: 2, tokens: 600 });
    const twoRounds = planClipLayout(snapshot(nodes), { startIdx: 0, endIdx: 5 }, 1000, 256, 2);
    expect(twoRounds?.range).toMatchObject({ startSeq: 1, endSeq: 4 });
    expect(twoRounds?.segments).toHaveLength(1);
  });
  it("validateClipReply 校验缺格、多格、重复、空摘要与完全匹配", () => {
    const nodes = [node(1, 0, "user"), node(2, 1, "assistant")];
    const plan = planClipLayout(snapshot(nodes), { startIdx: 0, endIdx: 1 }, 10)!;
    const refs = plan.segments.map((s) => s.ref);
    expect(() => validateClipReply(plan, [{ ref: refs[0], summary: "ok" }])).toThrow(
      RangeValidationError,
    );
    try {
      validateClipReply(plan, [{ ref: refs[0], summary: "ok" }]);
    } catch (error) {
      expect((error as RangeValidationError).code).toBe("incomplete_coverage");
    }
    expect(() =>
      validateClipReply(plan, [
        { ref: refs[0], summary: "a" },
        { ref: refs[1], summary: "b" },
        { ref: "c999", summary: "c" },
      ]),
    ).toThrow(/plan_mismatch/);
    expect(() =>
      validateClipReply(plan, [
        { ref: refs[0], summary: "a" },
        { ref: refs[0], summary: "b" },
      ]),
    ).toThrow(/plan_mismatch/);
    expect(() =>
      validateClipReply(plan, [
        { ref: refs[0], summary: "" },
        { ref: refs[1], summary: "b" },
      ]),
    ).toThrow(/plan_mismatch/);
    const good = validateClipReply(
      plan,
      refs.map((ref) => ({ ref, summary: "摘要-" + ref })),
    );
    expect(good.get(refs[0]!)).toBe("摘要-" + refs[0]);
  });

  it("validateSegmentCoverage 接受精确连续覆盖并拒绝空洞/重叠/越界/剪报页", () => {
    const plain = [
      node(0, 0, "system"),
      node(1, 1, "user"),
      node(2, 2, "assistant"),
      node(3, 3, "user"),
      node(4, 4, "assistant"),
      node(5, 5, "user"),
    ];
    const snap = snapshot(plain);
    const range = { startIdx: 1, endIdx: 4 };
    const valid = validateSegmentCoverage(
      snap,
      range,
      [
        { startSeq: 1, endSeq: 2, summary: "前半" },
        { startSeq: 3, endSeq: 4, summary: "后半" },
      ],
      "compact",
    );
    expect(valid.map((s) => [s.startIdx, s.endIdx])).toEqual([[1, 2], [3, 4]]);

    expect(() =>
      validateSegmentCoverage(
        snap,
        range,
        [
          { startSeq: 1, endSeq: 1, summary: "a" },
          { startSeq: 3, endSeq: 4, summary: "b" },
        ],
        "compact",
      ),
    ).toThrow(/invalid_range/);
    expect(() =>
      validateSegmentCoverage(
        snap,
        range,
        [
          { startSeq: 1, endSeq: 2, summary: "a" },
          { startSeq: 2, endSeq: 4, summary: "b" },
        ],
        "compact",
      ),
    ).toThrow(/invalid_range/);
    expect(() =>
      validateSegmentCoverage(
        snap,
        range,
        [
          { startSeq: 1, endSeq: 2, summary: "a" },
          { startSeq: 3, endSeq: 3, summary: "b" },
        ],
        "compact",
      ),
    ).toThrow(/invalid_range/);
    expect(() =>
      validateSegmentCoverage(
        snap,
        range,
        [{ startSeq: 999, endSeq: 4, summary: "a" }],
        "compact",
      ),
    ).toThrow(/archived_ref/);

    const withCheckpoint = [
      node(0, 0, "system"),
      node(1, 1, "user"),
      node(2, 2, "assistant"),
      checkpointNode(3, 3),
      node(4, 4, "user"),
      node(5, 5, "assistant"),
    ];
    const cpSnap = snapshot(withCheckpoint);
    expect(() =>
      validateSegmentCoverage(
        cpSnap,
        { startIdx: 1, endIdx: 4 },
        [{ startSeq: 1, endSeq: 4, summary: "a" }],
        "compact",
      ),
    ).toThrow(/archived_ref/);
    // rebase 允许把旧剪报页一起换掉
    expect(
      validateSegmentCoverage(
        cpSnap,
        { startIdx: 1, endIdx: 4 },
        [{ startSeq: 1, endSeq: 4, summary: "整本重编" }],
        "rebase",
      ),
    ).toHaveLength(1);
  });
});

describe("剪报 ref 解析", () => {
  it("从剪报页首行读回 ref，并按前缀分类", () => {
    expect(parseCheckpointRefFromText("[剪报 R2-3] 下面这页……")).toBe("R2-3");
    expect(parseCheckpointRefFromText("[剪报 seg30] 下面这页……")).toBe("seg30");
    expect(parseCheckpointRefFromText("没有页首")).toBeNull();
    expect(classifyCheckpointRef("R2-3")).toEqual({ kind: "rebase", epoch: 2 });
    expect(classifyCheckpointRef("R2")).toEqual({ kind: "rebase", epoch: 2 });
    expect(classifyCheckpointRef("seg30")).toEqual({ kind: "compact", epoch: null });
    expect(classifyCheckpointRef("fc9")).toEqual({ kind: "force", epoch: null });
    expect(classifyCheckpointRef("c17")).toEqual({ kind: "clip", epoch: null });
  });
});





