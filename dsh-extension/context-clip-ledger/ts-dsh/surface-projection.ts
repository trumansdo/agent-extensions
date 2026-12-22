// ts-dsh/surface-projection.ts —— 当前模型可见 surface 的节点序号投影
//
// 只把当前 surface 的消息节点 seq 顺序发给客户端（不重复发送消息正文）。
// 客户端事件窗口可能只是局部历史；有了这个投影，即可准确知道“真实接口消息”
// 的条数、顺序，以及哪些节点还没载入，不会再从局部窗口猜错 replace 范围。

import { z } from "zod";
import type { ProjectionDefinition, SessionProjectionSummaryExcluded } from "@deepseek-ai/dsh-session-projection";
import type { SessionEvent } from "@deepseek-ai/dsh-session";

declare module "@deepseek-ai/dsh-session-projection/types" {
  interface SessionProjectionMap {
    clipLedgerSurface: SessionProjectionSummaryExcluded<number[]>;
  }
}

export const CLIP_LEDGER_SURFACE_PROJECTION_KEY = "clipLedgerSurface";

const surfaceNodeSeqsSchema = z.array(z.number().int().nonnegative());

const MESSAGE_TYPES = new Set([
  "system/message",
  "developer/message",
  "user/message",
  "assistant/message",
  "tool/result",
]);

/** 与 dsh-session-store foldSurface 一致的节点成员维护；只保留 seq 顺序。 */
export const clipLedgerSurfaceProjectionDefinition = {
  key: CLIP_LEDGER_SURFACE_PROJECTION_KEY,
  stateSchema: surfaceNodeSeqsSchema,
  init: (): number[] => [],
  apply: (state: number[], event: SessionEvent): number[] => {
    if (!MESSAGE_TYPES.has(event.type)) return state;
    const op = (event as { surfaceOp?: unknown }).surfaceOp;
    if (op === "append") return [...state, event.seq];
    if (op && typeof op === "object" && (op as { op?: unknown }).op === "replace") {
      const { startSeq, endSeq } = op as { startSeq?: unknown; endSeq?: unknown };
      if (typeof startSeq !== "number" || typeof endSeq !== "number") return state;
      const start = state.indexOf(startSeq);
      const end = state.indexOf(endSeq);
      if (start < 0 || end < start) return state;
      const next = [...state];
      next.splice(start, end - start + 1, event.seq);
      return next;
    }
    return state;
  },
  wire: {
    viewSchema: surfaceNodeSeqsSchema,
    view: (state: number[]): number[] => state,
    summary: false,
  },
  stateVersion: 1,
} satisfies ProjectionDefinition<typeof CLIP_LEDGER_SURFACE_PROJECTION_KEY, number[]>;
