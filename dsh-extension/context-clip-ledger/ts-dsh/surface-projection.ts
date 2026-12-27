// ts-dsh/surface-projection.ts —— surface 顺序 + 每条消息的 ctx ref 编号投影
//
// ctxRefs 只反映真实注入/持久化的编号（text-ref 记录或原始消息里已有的 m 标签），
// 绝不为了可视化自动给恢复会话的 baseline 旧消息补号。
import { z } from "zod";
import type { ProjectionDefinition, SessionProjectionSummaryExcluded } from "@deepseek-ai/dsh-session-projection";
import type { SessionEvent } from "@deepseek-ai/dsh-session";
import { TEXT_REF_EVENT_TYPE } from "./text-refs.ts";
import { extractedMRefsOfMessage, normalizeMRefsForSeq } from "./text-ref-numbering.ts";

export const DEFAULT_PROTECTED_ROUNDS = 3;

export interface ClipLedgerSurfaceState {
  nodes: number[];
  /** event seq 字符串键 -> 该消息最终请求里的 <ctx ref> 值（按 text block 顺序）。 */
  ctxRefs: Record<string, string[]>;
  /** 尾部保护区轮数，来自 clip-ledger 运行时配置，用于可视化色条。 */
  protectedRounds: number;
}

declare module "@deepseek-ai/dsh-session-projection/types" {
  interface SessionProjectionMap {
    clipLedgerSurface: SessionProjectionSummaryExcluded<ClipLedgerSurfaceState>;
  }
}

export const CLIP_LEDGER_SURFACE_PROJECTION_KEY = "clipLedgerSurface";
const surfaceStateSchema = z.object({
  nodes: z.array(z.number().int().nonnegative()),
  ctxRefs: z.record(z.string(), z.array(z.string())),
  protectedRounds: z.number().int().nonnegative(),
});
const MESSAGE_TYPES = new Set([
  "system/message", "developer/message", "user/message", "assistant/message", "tool/result",
]);
function messageOfEvent(event: SessionEvent): { content?: unknown } | undefined {
  const data = (event as { data?: any }).data;
  if (data === null || typeof data !== "object") return undefined;
  if (event.type === "user/message") return data as { content?: unknown };
  const message = data.message;
  return message !== null && typeof message === "object" ? (message as { content?: unknown }) : undefined;
}

function parseTargets(data: unknown): Array<{ seq: number; refs: string[] }> {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return [];
  const targets = (data as { targets?: unknown }).targets;
  if (!Array.isArray(targets)) return [];
  const parsed: Array<{ seq: number; refs: string[] }> = [];
  for (const item of targets) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
    const seq = (item as { seq?: unknown }).seq;
    const refs = (item as { refs?: unknown }).refs;
    if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0 || !Array.isArray(refs)) continue;
    const clean = refs.filter((ref): ref is string => typeof ref === "string" && ref.trim() !== "");
    if (clean.length === 0) continue;
    parsed.push({ seq, refs: clean });
  }
  return parsed;
}

function messageRole(event: SessionEvent, message: { content?: unknown; role?: unknown } | undefined): string {
  if (typeof message?.role === "string") return message.role;
  switch (event.type) {
    case "system/message": return "system";
    case "assistant/message": return "assistant";
    case "developer/message": return "developer";
    case "tool/result": return "tool";
    default: return "user";
  }
}

export function createClipLedgerSurfaceProjectionDefinition(
  protectedRounds: number = DEFAULT_PROTECTED_ROUNDS,
) {
  const rounds = Math.max(0, Math.floor(protectedRounds));
  return {
  key: CLIP_LEDGER_SURFACE_PROJECTION_KEY,
  stateSchema: surfaceStateSchema,
  init: (): ClipLedgerSurfaceState => ({ nodes: [], ctxRefs: {}, protectedRounds: rounds }),
  apply: (state: ClipLedgerSurfaceState, event: SessionEvent): ClipLedgerSurfaceState => {
    if (event.type === TEXT_REF_EVENT_TYPE) {
      const targets = parseTargets((event as { data?: unknown }).data);
      if (targets.length === 0) return state;
      const ctxRefs = { ...state.ctxRefs };
      for (const target of targets) {
        const seqKey = String(target.seq);
        ctxRefs[seqKey] = normalizeMRefsForSeq(ctxRefs, seqKey, target.refs);
      }
      return { ...state, ctxRefs };
    }
    if (!MESSAGE_TYPES.has(event.type)) return state;

    const ctxRefs = { ...state.ctxRefs };
    const seqKey = String(event.seq);
    const message = messageOfEvent(event);
    const role = messageRole(event, message);
    if (message === undefined || role === "system" || role === "assistant") {
      delete ctxRefs[seqKey];
    } else {
      // 只展示原始消息里已经存在的 m 标签；真实请求注入的标签由 TEXT_REF_EVENT_TYPE 记录提供。
      const existing = extractedMRefsOfMessage(message);
      if (existing !== null && new Set(existing).size === existing.length) {
        ctxRefs[seqKey] = normalizeMRefsForSeq(ctxRefs, seqKey, existing);
      } else {
        delete ctxRefs[seqKey];
      }
    }

    const op = (event as { surfaceOp?: unknown }).surfaceOp;
    if (op === "append") return { ...state, nodes: [...state.nodes, event.seq], ctxRefs };
    if (op && typeof op === "object" && (op as { op?: unknown }).op === "replace") {
      const { startSeq, endSeq } = op as { startSeq?: unknown; endSeq?: unknown };
      if (typeof startSeq === "number" && typeof endSeq === "number") {
        const start = state.nodes.indexOf(startSeq);
        const end = state.nodes.indexOf(endSeq);
        if (start >= 0 && end >= start) {
          const nodes = [...state.nodes];
          nodes.splice(start, end - start + 1, event.seq);
          return { ...state, nodes, ctxRefs };
        }
      }
    }
    return { ...state, ctxRefs };
  },
  wire: {
    viewSchema: surfaceStateSchema,
    view: (state: ClipLedgerSurfaceState): ClipLedgerSurfaceState => state,
    summary: false,
  },
  stateVersion: 6,
  } satisfies ProjectionDefinition<typeof CLIP_LEDGER_SURFACE_PROJECTION_KEY, ClipLedgerSurfaceState>;
}

export const clipLedgerSurfaceProjectionDefinition = createClipLedgerSurfaceProjectionDefinition();