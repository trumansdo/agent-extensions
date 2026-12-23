import { describe, expect, it } from "vitest";
import type { SessionEvent } from "@deepseek-ai/dsh-session";
import {
  applyClipLedgerEvent,
  clipLedgerStateSchema,
  createInitialClipLedgerState,
} from "../ts-dsh/state.ts";

function ev(
  seq: number,
  type: string,
  data: unknown,
  extra: Record<string, unknown> = {},
): SessionEvent {
  return { seq, time: seq, type, data, ...extra } as unknown as SessionEvent;
}

function pageText(ref: string): string {
  return "下面这页是较早对话剪下后留下的接续记录。\n<ctx ref=\"" + ref + "\" />";
}

function replacementPage(
  seq: number,
  compactionId: string,
  ref: string,
  startSeq: number,
  endSeq: number,
  sourceEventSeqs: number[],
): SessionEvent {
  return ev(
    seq,
    "user/message",
    {
      id: "page-" + seq,
      role: "user",
      content: [{ type: "text", text: pageText(ref) }],
      source: { kind: "compact-checkpoint", compactionId },
    },
    {
      surfaceOp: { op: "replace", startSeq, endSeq },
      sourceEventSeqs,
    },
  );
}

describe("clip-ledger sessionData 纯 fold", () => {
  it("从标准事件重建锁、待落盘摘要、活跃剪报页与 epoch", () => {
    let state = createInitialClipLedgerState();
    expect(state).toMatchObject({ rebaseEpoch: 1, compactedAtEpoch: 0, checkpoints: [] });

    state = applyClipLedgerEvent(state, ev(1, "turn/start", { turn: 3 }));
    expect(state.openTurn).toBe(3);

    state = applyClipLedgerEvent(
      state,
      ev(2, "compaction/start", { compactionId: "c1", turn: 3 }),
    );
    expect(state.busyCompactionId).toBe("c1");

    state = applyClipLedgerEvent(
      state,
      ev(3, "compaction/summary", {
        compactionId: "c1",
        summary: [{ type: "text", text: "第一页" }],
        shadowedRange: { start: 10, end: 11 },
        shadowedSeqs: [10, 11],
        shadowedTokenCount: 50,
        provider: "test",
        model: "test",
      }),
    );
    expect(state.pendingSummary).toMatchObject({
      compactionId: "c1",
      shadowedSeqs: [10, 11],
      shadowedTokenCount: 50,
    });

    state = applyClipLedgerEvent(
      state,
      replacementPage(4, "c1", "seg10", 10, 11, [2, 3, 10, 11]),
    );
    expect(state.pendingSummary).toBeNull();
    expect(state.checkpoints).toHaveLength(1);
    expect(state.checkpoints[0]).toMatchObject({
      ref: "seg10",
      kind: "compact",
      nodeSeq: 4,
      summarySeq: 3,
      startSeq: 10,
      endSeq: 11,
      shadowedSeqs: [10, 11],
      shadowedTokenCount: 50,
      rebaseEpoch: null,
    });
    expect(state.compactedAtEpoch).toBe(1);

    state = applyClipLedgerEvent(
      state,
      ev(5, "compaction/end", { compactionId: "c1", turn: 3 }),
    );
    expect(state.busyCompactionId).toBeNull();
    expect(clipLedgerStateSchema.parse(state)).toEqual(state);

    // 第二次事务整本重编：R2 替换掉旧的 seg10
    state = applyClipLedgerEvent(
      state,
      ev(6, "compaction/start", { compactionId: "c2", turn: 3 }),
    );
    state = applyClipLedgerEvent(
      state,
      ev(7, "compaction/summary", {
        compactionId: "c2",
        summary: [{ type: "text", text: "重编页" }],
        shadowedRange: { start: 4, end: 8 },
        shadowedSeqs: [4, 8],
        shadowedTokenCount: 30,
        provider: "test",
        model: "test",
      }),
    );
    state = applyClipLedgerEvent(
      state,
      replacementPage(9, "c2", "R2", 4, 8, [6, 7, 4, 8]),
    );
    state = applyClipLedgerEvent(
      state,
      ev(10, "compaction/end", { compactionId: "c2", turn: 3 }),
    );
    expect(state.checkpoints).toHaveLength(1);
    expect(state.checkpoints[0]).toMatchObject({
      ref: "R2",
      kind: "rebase",
      nodeSeq: 9,
      rebaseEpoch: 2,
    });
    expect(state.rebaseEpoch).toBe(2);
    expect(state.compactedAtEpoch).toBe(0);
    expect(clipLedgerStateSchema.parse(state)).toEqual(state);
  });

  it("session/end-seed 清掉上一生命周期的锁与 open turn，但保留剪报页与 epoch", () => {
    let state = createInitialClipLedgerState();
    state = applyClipLedgerEvent(state, ev(1, "turn/start", { turn: 1 }));
    state = applyClipLedgerEvent(
      state,
      ev(2, "compaction/start", { compactionId: "orphan", turn: 1 }),
    );
    state = applyClipLedgerEvent(
      state,
      ev(3, "session/end-seed", {}),
    );
    expect(state.openTurn).toBeNull();
    expect(state.busyCompactionId).toBeNull();
    expect(state.pendingSummary).toBeNull();
    expect(state.rebaseEpoch).toBe(1);
    expect(clipLedgerStateSchema.parse(state)).toEqual(state);
  });

  it("无关事件返回同一引用；未匹配的 compaction/end 不清除别的锁", () => {
    const state = createInitialClipLedgerState();
    expect(applyClipLedgerEvent(state, ev(1, "step/start", { turn: 1, step: 1 }))).toBe(state);
    const busy = applyClipLedgerEvent(
      state,
      ev(2, "compaction/start", { compactionId: "a", turn: 1 }),
    );
    expect(applyClipLedgerEvent(busy, ev(3, "compaction/end", { compactionId: "b", turn: 1 }))).toBe(
      busy,
    );
  });
});

