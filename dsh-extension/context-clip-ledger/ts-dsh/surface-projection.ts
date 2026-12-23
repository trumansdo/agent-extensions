// ts-dsh/surface-projection.ts —— surface 顺序 + 每条消息的 ctx ref 编号投影
import { z } from "zod";
import type { ProjectionDefinition, SessionProjectionSummaryExcluded } from "@deepseek-ai/dsh-session-projection";
import type { SessionEvent } from "@deepseek-ai/dsh-session";
import { TEXT_REF_EVENT_TYPE } from "./text-refs.ts";

export interface ClipLedgerSurfaceState {
  nodes: number[];
  /** event seq 字符串键 -> 该消息最终请求里的 <ctx ref> 值（按 text block 顺序）。 */
  ctxRefs: Record<string, string[]>;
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
});
const MESSAGE_TYPES = new Set([
  "system/message", "developer/message", "user/message", "assistant/message", "tool/result",
]);
const CTX_REF_GLOBAL = /<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))\s*\/?>/gu;
function messageOfEvent(event: SessionEvent): { content?: unknown } | undefined {
  const data = (event as { data?: any }).data;
  if (data === null || typeof data !== "object") return undefined;
  if (event.type === "user/message") return data as { content?: unknown };
  const message = data.message;
  return message !== null && typeof message === "object" ? (message as { content?: unknown }) : undefined;
}

function extractMessageCtxRefs(event: SessionEvent): string[] {
  const message = messageOfEvent(event);
  if (message === undefined || !Array.isArray(message.content)) return [];
  const refs: string[] = [];
  let hasAny = false;
  for (const block of message.content) {
    if (block === null || typeof block !== "object" || (block as { type?: unknown }).type !== "text") continue;
    const text = (block as { text?: unknown }).text;
    if (typeof text !== "string") { refs.push(""); continue; }
    let found = "";
    for (const match of text.matchAll(CTX_REF_GLOBAL)) {
      const ref = (match[1] ?? match[2] ?? "").trim();
      if (ref !== "") { found = ref; break; }
    }
    if (found !== "") hasAny = true;
    refs.push(found);
  }
  return hasAny ? refs : [];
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
export const clipLedgerSurfaceProjectionDefinition = {
  key: CLIP_LEDGER_SURFACE_PROJECTION_KEY,
  stateSchema: surfaceStateSchema,
  init: (): ClipLedgerSurfaceState => ({ nodes: [], ctxRefs: {} }),
  apply: (state: ClipLedgerSurfaceState, event: SessionEvent): ClipLedgerSurfaceState => {
    if (event.type === TEXT_REF_EVENT_TYPE) {
      const targets = parseTargets((event as { data?: unknown }).data);
      if (targets.length === 0) return state;
      const ctxRefs = { ...state.ctxRefs };
      for (const target of targets) ctxRefs[String(target.seq)] = target.refs;
      return { nodes: state.nodes, ctxRefs };
    }
    if (!MESSAGE_TYPES.has(event.type)) return state;

    const ctxRefs = { ...state.ctxRefs };
    const refs = extractMessageCtxRefs(event);
    if (refs.length > 0) ctxRefs[String(event.seq)] = refs;
    else delete ctxRefs[String(event.seq)];

    const op = (event as { surfaceOp?: unknown }).surfaceOp;
    if (op === "append") return { nodes: [...state.nodes, event.seq], ctxRefs };
    if (op && typeof op === "object" && (op as { op?: unknown }).op === "replace") {
      const { startSeq, endSeq } = op as { startSeq?: unknown; endSeq?: unknown };
      if (typeof startSeq === "number" && typeof endSeq === "number") {
        const start = state.nodes.indexOf(startSeq);
        const end = state.nodes.indexOf(endSeq);
        if (start >= 0 && end >= start) {
          const nodes = [...state.nodes];
          nodes.splice(start, end - start + 1, event.seq);
          return { nodes, ctxRefs };
        }
      }
    }
    return { nodes: state.nodes, ctxRefs };
  },
  wire: {
    viewSchema: surfaceStateSchema,
    view: (state: ClipLedgerSurfaceState): ClipLedgerSurfaceState => state,
    summary: false,
  },
  stateVersion: 2,
} satisfies ProjectionDefinition<typeof CLIP_LEDGER_SURFACE_PROJECTION_KEY, ClipLedgerSurfaceState>;