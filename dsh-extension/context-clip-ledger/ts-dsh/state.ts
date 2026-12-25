// ts-dsh/state.ts —— DSH sessionData 状态机（剪报状态的唯一权威）
//
// 状态只从标准会话事件 fold 出来：
//   turn/start|end                 → 当前 open turn
//   compaction/start|summary|end   → 持久锁 + 待落盘摘要
//   user/message (replace，带 compact-checkpoint source) → 活跃剪报页、epoch
//   session/end-seed               → 清掉上一生命周期的锁与 open turn（保留剪报页）
//
// 没有 SQLite 权威，也没有插件自定义事件。丢失缓存时，sessionData 会从
// session log 重放同一 fold 得到完全相同的状态。

import { z } from "zod";
import type { Context } from "@deepseek-ai/cordis";
import type { Session, SessionEvent } from "@deepseek-ai/dsh-session";
import {
  classifyCheckpointRef,
  parseCheckpointRefFromText,
  type ClipKind,
} from "../ts-core/surface-plan.ts";

export const CLIP_LEDGER_STATE_KEY = "clip-ledger";
export const CLIP_LEDGER_STATE_VERSION = 1;

const rangeSchema = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
});

const checkpointSchema = z.object({
  ref: z.string().min(1),
  kind: z.enum(["clip", "rebase", "force"]),
  nodeSeq: z.number().int().nonnegative(),
  summarySeq: z.number().int().nonnegative(),
  startSeq: z.number().int().nonnegative(),
  endSeq: z.number().int().nonnegative(),
  shadowedSeqs: z.array(z.number().int().nonnegative()),
  shadowedTokenCount: z.number().int().nonnegative(),
  rebaseEpoch: z.number().int().nonnegative().nullable(),
});

const pendingSummarySchema = z.object({
  compactionId: z.string().min(1),
  summarySeq: z.number().int().nonnegative(),
  shadowedRange: rangeSchema,
  shadowedSeqs: z.array(z.number().int().nonnegative()),
  shadowedTokenCount: z.number().int().nonnegative(),
});

export const clipLedgerStateSchema = z.object({
  openTurn: z.number().int().nonnegative().nullable(),
  busyCompactionId: z.string().nullable(),
  pendingSummary: pendingSummarySchema.nullable(),
  checkpoints: z.array(checkpointSchema),
  rebaseEpoch: z.number().int().nonnegative(),
  compactedAtEpoch: z.number().int(),
});

export type ActiveCheckpointState = z.infer<typeof checkpointSchema>;
export type PendingSummaryState = z.infer<typeof pendingSummarySchema>;
export type ClipLedgerState = z.infer<typeof clipLedgerStateSchema>;

export function createInitialClipLedgerState(): ClipLedgerState {
  return {
    openTurn: null,
    busyCompactionId: null,
    pendingSummary: null,
    checkpoints: [],
    rebaseEpoch: 1,
    compactedAtEpoch: 0,
  };
}

function textOfContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const record = block as { type?: unknown; text?: unknown };
    if (record.type === "text" && typeof record.text === "string") parts.push(record.text);
  }
  return parts.join("\n");
}

function applyReplacementCheckpoint(
  state: ClipLedgerState,
  event: SessionEvent<"user/message">,
): ClipLedgerState {
  const data = event.data as unknown as {
    source?: { kind?: unknown; compactionId?: unknown };
    content?: unknown;
  };
  if (data.source?.kind !== "compact-checkpoint") return state;
  if (typeof data.source.compactionId !== "string") return state;
  const compactionId = data.source.compactionId;
  const pending = state.pendingSummary;
  if (pending === null || pending.compactionId !== compactionId) return state;

  const text = textOfContent(data.content);
  const ref = parseCheckpointRefFromText(text);
  if (ref === null) {
    // 没有 `<ctx ref>` 的旧内置压缩页不生成剪报编号，也绝不拿事件 seq 兜底。
    return { ...state, pendingSummary: null };
  }
  const { kind, epoch } = classifyCheckpointRef(ref);

  const shadowed = new Set<number>(pending.shadowedSeqs);
  const checkpoints = state.checkpoints.filter((cp) => !shadowed.has(cp.nodeSeq));
  checkpoints.push({
    ref,
    kind,
    nodeSeq: event.seq,
    summarySeq: pending.summarySeq,
    startSeq: pending.shadowedRange.start,
    endSeq: pending.shadowedRange.end,
    shadowedSeqs: [...pending.shadowedSeqs],
    shadowedTokenCount: pending.shadowedTokenCount,
    rebaseEpoch: kind === "rebase" ? epoch : null,
  });

  let rebaseEpoch = state.rebaseEpoch;
  let compactedAtEpoch = state.compactedAtEpoch;
  if (kind === "rebase") {
    rebaseEpoch = Math.max(rebaseEpoch, epoch ?? rebaseEpoch + 1);
    compactedAtEpoch = 0;
  } else if (kind === "clip") {
    // 统一剪报流水线：本 epoch 第一次产出 cN（首次批量）即视作已完成 compact 门。
    compactedAtEpoch = rebaseEpoch;
  }

  return {
    ...state,
    checkpoints,
    pendingSummary: null,
    rebaseEpoch,
    compactedAtEpoch,
  };
}

/** 纯 fold：只读 state 与 event，未变化时返回同一引用。 */
export function applyClipLedgerEvent(
  state: ClipLedgerState,
  event: SessionEvent,
): ClipLedgerState {
  switch (event.type) {
    case "turn/start":
      return state.openTurn === event.data.turn
        ? state
        : { ...state, openTurn: event.data.turn };
    case "turn/end":
      return state.openTurn === null ? state : { ...state, openTurn: null };
    case "session/end-seed":
      if (
        state.openTurn === null &&
        state.busyCompactionId === null &&
        state.pendingSummary === null
      ) {
        return state;
      }
      return { ...state, openTurn: null, busyCompactionId: null, pendingSummary: null };
    case "compaction/start":
      return {
        ...state,
        busyCompactionId: event.data.compactionId,
        pendingSummary: null,
      };
    case "compaction/summary":
      if (state.busyCompactionId !== event.data.compactionId) return state;
      return {
        ...state,
        pendingSummary: {
          compactionId: event.data.compactionId,
          summarySeq: event.seq,
          shadowedRange: {
            start: event.data.shadowedRange.start,
            end: event.data.shadowedRange.end,
          },
          shadowedSeqs: [...event.data.shadowedSeqs],
          shadowedTokenCount: event.data.shadowedTokenCount,
        },
      };
    case "compaction/end":
      if (
        state.busyCompactionId !== null &&
        state.busyCompactionId !== event.data.compactionId
      ) {
        return state;
      }
      if (state.busyCompactionId === null && state.pendingSummary === null) return state;
      return { ...state, busyCompactionId: null, pendingSummary: null };
    case "user/message":
      return applyReplacementCheckpoint(state, event);
    default:
      return state;
  }
}

/** 引擎初始化时注册；返回注册 disposer（Cordis effect 也会自动持有）。 */
export function registerClipLedgerState(ctx: Context): void {
  ctx.sessionData.register({
    key: CLIP_LEDGER_STATE_KEY,
    stateVersion: CLIP_LEDGER_STATE_VERSION,
    stateSchema: clipLedgerStateSchema,
    init: () => createInitialClipLedgerState(),
    apply: (state, event) => applyClipLedgerEvent(state, event),
  });
}

/** 同步读当前日志末端的剪报状态（sessionData 在 session/event 上同步推进）。 */
export function readClipLedgerState(session: Session): ClipLedgerState {
  const entry = session.readonlyView().getState(CLIP_LEDGER_STATE_KEY);
  if (entry === undefined) return createInitialClipLedgerState();
  if (entry.error !== undefined) throw entry.error;
  return entry.value as ClipLedgerState;
}

export function isEpochCompactLocked(state: ClipLedgerState): boolean {
  return state.compactedAtEpoch >= state.rebaseEpoch;
}

export function activeCheckpointsOfKind(
  state: ClipLedgerState,
  kind: ClipKind,
): readonly ActiveCheckpointState[] {
  return state.checkpoints.filter((cp) => cp.kind === kind);
}


