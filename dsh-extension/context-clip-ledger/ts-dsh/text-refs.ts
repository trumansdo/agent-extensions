// ts-dsh/text-refs.ts —— DSH 原生派生 message / projection 文本编号
//
// 设计：
//   - 原始 session log 与 UI 渲染保持原样；编号只通过注册的 SessionMessageProjection
//     出现在模型可见的派生 message / 最终 API 请求中。
//   - 编号映射以 DSH 原生 plugin record（ignorable）写入 session log，不另建文件/库；
//     关闭恢复时 DSH 重放该 projection，同一 message 得到同一编号。
//   - 编号格式：前缀 + 每前缀独立自增数字，如 m1、m2；每个前缀都从 1 开始。
//   - assistant 不分配、不登记、不占 m 编号，也不注入请求正文；其文本块仅清洗历史里模型误输出的
//     ctx 标签。非 assistant 消息的已有 text block 才注入编号，剪报/召回按剪报页 ref + 连续范围覆盖。
//   - 无 text 的消息不补块、不分配编号；剪报/召回通过剪报页 ref + 连续 seq 范围覆盖。
//   - 剪报源与档案馆渲染全部内容块（text/reasoning/tool-call/图片），不丢消息。
//   - 恢复时从最新消息倒序扫描每个前缀已编号的最大值，next = max + 1。
//   - 不回填未编号的旧消息；system prompt 永不编号。

import { SessionSeq } from "@deepseek-ai/dsh-session";
import type { Session, SessionEvent } from "@deepseek-ai/dsh-session";
import type { SessionMessageProjection } from "@deepseek-ai/dsh-session/types";
import type { ContentBlock, Message, TextBlock } from "@deepseek-ai/dsh-llm";
import { appendPluginRecord } from "@deepseek-ai/dsh-session-store";

export const TEXT_REF_PREFIX = "m";
export const TEXT_REF_EVENT_TYPE = "plugin:context-clip-ledger/text-refs" as const;
/** 仅保存规范编号到事件 seq 的映射，不注册消息投影：为恢复/历史消息编号时绝不回填到请求正文。 */
export const TEXT_REF_MAP_EVENT_TYPE = "plugin:context-clip-ledger/text-ref-map" as const;

export interface TextRefTarget {
  readonly seq: number;
  readonly refs: readonly string[];
}

export interface TextRefProjectionData {
  readonly targets: readonly TextRefTarget[];
}

declare module "@deepseek-ai/dsh-session/types" {
  interface SessionEventMap {
    "plugin:context-clip-ledger/text-refs": TextRefProjectionData;
    "plugin:context-clip-ledger/text-ref-map": TextRefProjectionData;
  }
  interface PluginRecordMap {
    "plugin:context-clip-ledger/text-refs": TextRefProjectionData;
    "plugin:context-clip-ledger/text-ref-map": TextRefProjectionData;
  }
}

const CTX_REF_GLOBAL = /<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))\s*\/?>/gu;
const CTX_TAG_SOURCE = "<ctx\\s+ref\\s*=\\s*(?:\"[^\"]+\"|[^\\s/>]+)\\s*\\/?>";
const CTX_TAG_GLOBAL = new RegExp(`\\n?${CTX_TAG_SOURCE}`, "gu");
const CTX_TAG_PREFIX = new RegExp(`^${CTX_TAG_SOURCE}[ \\t]*(?:\\r?\\n)?`, "u");
const CTX_TAG_SUFFIX = new RegExp(`(?:\\r?\\n)?${CTX_TAG_SOURCE}[ \\t]*$`, "u");
const REF_PATTERN = /^([A-Za-z]+)(\d+)(?:-\d+)?$/u;
const M_REF_PATTERN = /^m\d+$/u;

interface SessionRefState {
  baseline: Set<string>;
  baselineSeqs: Set<number>;
  assignments: Map<string, string[]>;
  persisted: Set<string>;
  lastByPrefix: Map<string, number>;
  seqRefs: Map<number, string[]>;
  refSeq: Map<string, { seq: number; blockIndex: number }>;
  objectKeys: WeakMap<object, string>;
  objectCounter: number;
}

const states = new WeakMap<Session, SessionRefState>();
const prototypePatched = new WeakSet<object>();

function isTextBlock(block: unknown): block is TextBlock {
  return (
    block !== null &&
    typeof block === "object" &&
    (block as { type?: unknown }).type === "text" &&
    typeof (block as { text?: unknown }).text === "string"
  );
}

function textBlocksOf(message: Message): TextBlock[] {
  if (!Array.isArray(message.content)) return [];
  return message.content.filter(isTextBlock);
}

function stripCtxTags(text: string): string {
  const strippedPrefix = text.replace(CTX_TAG_PREFIX, "");
  const strippedSuffix = strippedPrefix.replace(CTX_TAG_SUFFIX, "");
  return strippedSuffix.replace(CTX_TAG_GLOBAL, "").replace(/[ \t]+$/gmu, "").trimEnd();
}

/** 统一前缀：每个 text block 的规范编号固定在实际内容开头。 */
function prefixCtxTag(text: string, ref: string): string {
  const cleaned = stripCtxTags(text);
  const tag = `<ctx ref="${ref}" />`;
  return cleaned === "" ? tag : `${tag}\n${cleaned}`;
}

interface ReplayBlockLike {
  readonly type: string;
  readonly [key: string]: unknown;
}

interface ReplayEnvelopeLike {
  readonly response: { readonly kind: string; readonly [key: string]: unknown };
  readonly blocks: readonly ReplayBlockLike[];
  readonly [key: string]: unknown;
}

/**
 * 只接受与 content 块一一对齐、且来自已知适配器的 replay 信封。
 * DeepSeek Messages 与 pi-ai 都按 content 下标校验 replay block 数量与类型；
 * 清理 assistant 文本块里的 ctx 标签时，必须同步过滤 replay blocks 并移除失效的 textSignature。
 */
function parseBlockAlignedReplayState(value: unknown, contentLength: number): ReplayEnvelopeLike | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const response = record.response;
  if (response === null || typeof response !== "object" || Array.isArray(response)) return null;
  const kind = (response as { kind?: unknown }).kind;
  if (kind !== "deepseek-messages" && kind !== "pi-ai") return null;
  const blocks = record.blocks;
  if (!Array.isArray(blocks) || blocks.length !== contentLength) return null;
  const aligned = blocks.every((block) => (
    block !== null
    && typeof block === "object"
    && !Array.isArray(block)
    && typeof (block as { type?: unknown }).type === "string"
  ));
  if (!aligned) return null;
  return record as unknown as ReplayEnvelopeLike;
}

function patchReplaySource(
  source: unknown,
  originalContentLength: number,
  keptIndexes: readonly number[],
  modifiedTextIndexes: ReadonlySet<number>,
): unknown {
  if (source === null || typeof source !== "object" || Array.isArray(source)) return source;
  const src = source as Record<string, unknown>;
  if (src.kind !== "model" || src.replayState === undefined) return source;
  const envelope = parseBlockAlignedReplayState(src.replayState, originalContentLength);
  if (envelope === null) return source;

  let changed = keptIndexes.length !== envelope.blocks.length;
  const blocks: ReplayBlockLike[] = [];
  for (const index of keptIndexes) {
    const block = envelope.blocks[index];
    if (block === undefined) continue;
    if (modifiedTextIndexes.has(index) && block.type === "text" && "textSignature" in block) {
      changed = true;
      const rest: Record<string, unknown> = { ...block };
      delete rest.textSignature;
      blocks.push(rest as ReplayBlockLike);
    } else {
      blocks.push(block);
    }
  }
  if (!changed) return source;
  return {
    ...src,
    replayState: { ...envelope, blocks },
  };
}

const CTX_TAG_TEST = /<ctx\s+ref\s*=/u;

/**
 * assistant 历史里若出现模型自己输出的 ctx 标签，在模型请求与投影里清洗掉：
 * 不能给它注入新的 ctx 标签（否则模型会把自己历史里的前缀当成输出范例模仿）；
 * 若某个 text block 清洗后为空（例如只剩一个标签块），整块移除并同步过滤 replay blocks。
 */
function sanitizeAssistantMessage(message: Message): Message {
  if (!Array.isArray(message.content)) return message;
  const original = message.content;
  const keptIndexes: number[] = [];
  const content: ContentBlock[] = [];
  const modifiedTextIndexes = new Set<number>();
  let changed = false;
  original.forEach((block, index) => {
    keptIndexes.push(index);
    if (!isTextBlock(block) || !CTX_TAG_TEST.test(block.text)) {
      content.push(block);
      return;
    }
    const cleaned = stripCtxTags(block.text);
    changed = true;
    if (cleaned === "") {
      keptIndexes.pop();
      return;
    }
    modifiedTextIndexes.add(index);
    content.push({ ...block, text: cleaned });
  });
  if (!changed) return message;
  const source = (message as { source?: unknown }).source;
  const patchedSource = patchReplaySource(source, original.length, keptIndexes, modifiedTextIndexes);
  const next = { ...message, content } as Message;
  if (patchedSource !== source) {
    (next as { source?: unknown }).source = patchedSource;
  }
  return next;
}
function messageKey(message: Message, state: SessionRefState): string {
  const id = (message as { id?: unknown }).id;
  if (typeof id === "string" && id !== "") return `id:${id}`;
  let key = state.objectKeys.get(message);
  if (key === undefined) {
    key = `obj:${state.objectCounter++}`;
    state.objectKeys.set(message, key);
  }
  return key;
}

function extractMRefs(message: Message): string[] | null {
  const blocks = textBlocksOf(message);
  if (blocks.length === 0) return null;
  const refs: string[] = [];
  for (const block of blocks) {
    const matches = [...block.text.matchAll(CTX_REF_GLOBAL)];
    let found: string | null = null;
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const raw = (matches[i]![1] ?? matches[i]![2] ?? "").trim();
      if (M_REF_PATTERN.test(raw)) {
        found = raw;
        break;
      }
    }
    if (found === null) return null;
    refs.push(found);
  }
  return refs;
}

function updatePrefixFromRef(ref: string, lastByPrefix: Map<string, number>): void {
  const match = REF_PATTERN.exec(ref.trim());
  if (match === null) return;
  const prefix = match[1]!;
  const value = Number(match[2]);
  if (!Number.isSafeInteger(value)) return;
  if (value > (lastByPrefix.get(prefix) ?? 0)) lastByPrefix.set(prefix, value);
}

function updatePrefixesFromText(text: string, lastByPrefix: Map<string, number>): void {
  for (const match of text.matchAll(CTX_REF_GLOBAL)) {
    const raw = (match[1] ?? match[2] ?? "").trim();
    if (raw !== "") updatePrefixFromRef(raw, lastByPrefix);
  }
}

/** 从最新消息倒序扫描每个前缀已编号的最大值。 */
function scanMaxByPrefix(messages: readonly Message[], lastByPrefix: Map<string, number>): void {
  for (let mi = messages.length - 1; mi >= 0; mi -= 1) {
    const message = messages[mi];
    if (!message || message.role === "system" || message.role === "assistant") continue;
    for (const block of textBlocksOf(message)) {
      updatePrefixesFromText(block.text, lastByPrefix);
    }
  }
}

function parseProjectionData(data: unknown): TextRefTarget[] {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return [];
  const targets = (data as { targets?: unknown }).targets;
  if (!Array.isArray(targets)) return [];
  const parsed: TextRefTarget[] = [];
  for (const item of targets) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
    const seq = (item as { seq?: unknown }).seq;
    const refs = (item as { refs?: unknown }).refs;
    if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) continue;
    if (!Array.isArray(refs) || refs.length === 0) continue;
    const clean = refs.filter((ref): ref is string => typeof ref === "string" && ref.trim() !== "");
    if (clean.length === 0) continue;
    parsed.push({ seq, refs: clean });
  }
  return parsed;
}

function rawMessageOfEvent(event: SessionEvent): Message | undefined {
  switch (event.type) {
    case "user/message":
      return event.data as unknown as Message;
    case "developer/message":
    case "system/message":
    case "assistant/message":
    case "tool/result":
      return (event.data as { message?: Message }).message;
    default:
      return undefined;
  }
}

function applyRefsToMessage(message: Message, refs: readonly string[]): Message {
  // assistant 绝不注入 ctx 标签、也不分配编号；这里只清洗历史里模型误输出的标签。
  if (message.role === "assistant") return sanitizeAssistantMessage(message);
  if (refs.length === 0 || !Array.isArray(message.content)) return message;
  if (textBlocksOf(message).length === 0) return message;

  let textIndex = 0;
  const tagged = message.content.map((block) => {
    if (!isTextBlock(block)) return block;
    const ref = refs[Math.min(textIndex, refs.length - 1)]!;
    textIndex += 1;
    return { ...block, text: prefixCtxTag(block.text, ref) };
  });
  return { ...message, content: tagged } as Message;
}
/** DSH 原生 message projection：只改模型可见派生 message，原始事件与 UI 渲染不变。 */
export const textRefProjection: SessionMessageProjection<typeof TEXT_REF_EVENT_TYPE> = {
  type: TEXT_REF_EVENT_TYPE,
  project(event, context) {
    const targets = parseProjectionData(event.data);
    const projected = new Map<SessionSeq, Message>();
    for (const target of targets) {
      const seq = SessionSeq(target.seq);
      let base = context.messages.get(seq);
      if (base === undefined) {
        const raw = context.events[target.seq - context.baseSeq];
        base = raw === undefined ? undefined : rawMessageOfEvent(raw);
      }
      if (base === undefined) continue;
      projected.set(seq, applyRefsToMessage(base, target.refs));
    }
    return projected;
  },
};
function recordSeqRefs(state: SessionRefState, seq: number, refs: readonly string[]): void {
  if (!Number.isSafeInteger(seq) || seq < 0) return;
  const canonical = refs.filter((ref) => M_REF_PATTERN.test(ref));
  if (canonical.length === 0) return;
  const previous = state.seqRefs.get(seq);
  if (previous !== undefined) {
    for (const ref of previous) {
      if (state.refSeq.get(ref)?.seq === seq) state.refSeq.delete(ref);
    }
  }
  state.seqRefs.set(seq, canonical);
  canonical.forEach((ref, blockIndex) => state.refSeq.set(ref, { seq, blockIndex }));
}

function nextRef(state: SessionRefState, prefix: string): string {
  const next = (state.lastByPrefix.get(prefix) ?? 0) + 1;
  state.lastByPrefix.set(prefix, next);
  return `${prefix}${next}`;
}

function scanLogRecordPrefixes(session: Session, state: SessionRefState): void {
  try {
    const total = Number((session as unknown as { seq?: unknown }).seq ?? 0);
    const eventAt = (session as unknown as { eventAt?: (seq: SessionSeq) => SessionEvent | undefined }).eventAt;
    if (typeof eventAt !== "function") return;
    for (let i = 0; i < total; i += 1) {
      const event = eventAt.call(session, SessionSeq(i));
      if (
        event === undefined
        || (event.type !== TEXT_REF_EVENT_TYPE && event.type !== TEXT_REF_MAP_EVENT_TYPE)
      ) continue;
      for (const target of parseProjectionData(event.data)) {
        const targetEvent = eventAt.call(session, SessionSeq(target.seq));
        if (targetEvent?.type === "assistant/message") continue;
        for (const ref of target.refs) updatePrefixFromRef(ref, state.lastByPrefix);
        recordSeqRefs(state, target.seq, target.refs);
      }
    }
  } catch {
    // 独立/伪造 Session 可能不提供同步 eventAt；真实 DSH Session 会走上面的记录扫描。
  }
}

interface SeqLocations {
  readonly byId: Map<string, number>;
  readonly ordered: number[];
}

function sequenceLocations(session: Session): SeqLocations {
  const byId = new Map<string, number>();
  const ordered: number[] = [];
  try {
    for (const seqBrand of session.surface.nodes) {
      const event = session.eventAt(seqBrand);
      if (event === undefined) continue;
      const message = session.deriveEventMessage(event);
      if (!message) continue;
      ordered.push(Number(seqBrand));
      const id = (message as { id?: unknown }).id;
      if (typeof id === "string" && id !== "") byId.set(id, Number(seqBrand));
    }
  } catch {
    // ignore detached session
  }
  return { byId, ordered };
}

function persistTargets(
  session: Session,
  targets: readonly TextRefTarget[],
  eventType: string = TEXT_REF_EVENT_TYPE,
): boolean {
  if (targets.length === 0) return true;
  try {
    const append = appendPluginRecord as unknown as (
      target: Session,
      type: string,
      data: TextRefProjectionData,
    ) => unknown;
    append(session, eventType, { targets });
    return true;
  } catch {
    return false;
  }
}

function mRefNumber(ref: string): number | null {
  const match = /^m(\d+)$/u.exec(ref.trim());
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) ? value : null;
}

function applySessionTextRefs(
  session: Session,
  state: SessionRefState,
  messages: readonly Message[],
): Message[] {
  const locations = sequenceLocations(session);
  const output: Message[] = [];
  const toPersist: Array<{ key: string; target: TextRefTarget }> = [];

  // 先扫描当前消息里已存在的全部 ctx ref，把每个前缀计数器顶到已有最大值。
  // 模型可能自行输出 <ctx ref="m13" />，或恢复消息带已有标签；不先扫会导致后续消息重号。
  for (const message of messages) {
    if (!message || message.role === "system" || message.role === "assistant") continue;
    for (const block of textBlocksOf(message)) {
      updatePrefixesFromText(block.text, state.lastByPrefix);
    }
  }
  for (const refs of state.assignments.values()) {
    for (const ref of refs) updatePrefixFromRef(ref, state.lastByPrefix);
  }

  const usedMRefs = new Set<string>();

  messages.forEach((message, index) => {
    if (!message || message.role === "system") {
      output.push(message);
      return;
    }
    if (message.role === "assistant") {
      // assistant 不占 m 编号；只清洗派生请求里历史误输出的 ctx 标签。
      output.push(sanitizeAssistantMessage(message));
      return;
    }
    const textCount = textBlocksOf(message).length;
    if (textCount === 0) {
      // 无 text block 不分配 m 编号、不改内容；剪报/召回按连续范围覆盖。
      output.push(message);
      return;
    }
    const key = messageKey(message, state);
    const id = (message as { id?: unknown }).id;
    const seq = typeof id === "string" && id !== ""
      ? locations.byId.get(id) ?? (locations.ordered.length === messages.length ? locations.ordered[index] : undefined)
      : locations.ordered.length === messages.length ? locations.ordered[index] : undefined;

    const assigned = state.assignments.get(key);
    const extracted = assigned === undefined ? extractMRefs(message) : null;
    const candidate = assigned ?? extracted;

    if (candidate !== null && candidate !== undefined) {
      const seen = new Set<string>();
      const valid = candidate.every((ref) => {
        if (mRefNumber(ref) === null || usedMRefs.has(ref) || seen.has(ref)) return false;
        seen.add(ref);
        return true;
      });
      if (valid) {
        state.assignments.set(key, candidate);
        if (extracted !== null) state.persisted.add(key);
        if (seq !== undefined) recordSeqRefs(state, seq, candidate);
        for (const ref of candidate) usedMRefs.add(ref);
        if (assigned !== undefined && seq !== undefined && !state.persisted.has(key)) {
          toPersist.push({ key, target: { seq, refs: candidate } });
        }
        output.push(assigned !== undefined ? applyRefsToMessage(message, candidate) : message);
        return;
      }
      // 已编号但与前面消息重号（例如模型自己输出了重复 m 标签，或旧记录冲突）：重新分配并落新记录覆盖。
    }

    if (candidate === null && (state.baseline.has(key) || (seq !== undefined && state.baselineSeqs.has(seq)))) {
      output.push(message);
      return;
    }

    const count = textCount;
    const refs = Array.from({ length: count }, () => nextRef(state, TEXT_REF_PREFIX));
    state.assignments.set(key, refs);
    if (seq !== undefined) recordSeqRefs(state, seq, refs);
    for (const ref of refs) usedMRefs.add(ref);
    if (seq !== undefined) toPersist.push({ key, target: { seq, refs } });
    output.push(applyRefsToMessage(message, refs));
  });

  if (toPersist.length > 0) {
    if (persistTargets(session, toPersist.map((item) => item.target))) {
      for (const item of toPersist) state.persisted.add(item.key);
    }
  }
  return output;
}
function patchPrototype(session: Session): boolean {
  const proto = Object.getPrototypeOf(session) as { deriveMessages?: () => Message[] } | null;
  if (proto === null || typeof proto.deriveMessages !== "function") return false;
  if (prototypePatched.has(proto)) return true;
  prototypePatched.add(proto);
  const original = proto.deriveMessages;
  proto.deriveMessages = function deriveMessagesWithTextRefs(this: Session): Message[] {
    const messages = original.call(this);
    const state = states.get(this);
    return state === undefined ? messages : applySessionTextRefs(this, state, messages);
  };
  return true;
}

/** 为会话安装文本编号投影消费逻辑；幂等。编号本体由 DSH projection record 持久化。 */
export function ensureSessionTextRefs(session: Session): void {
  if (states.has(session)) return;
  if (typeof session.deriveMessages !== "function") return;
  const originalDerive = session.deriveMessages.bind(session);
  let initialMessages: Message[];
  try {
    initialMessages = originalDerive();
  } catch {
    return;
  }
  const state: SessionRefState = {
    baseline: new Set<string>(),
    baselineSeqs: new Set<number>(),
    assignments: new Map<string, string[]>(),
    persisted: new Set<string>(),
    lastByPrefix: new Map<string, number>(),
    seqRefs: new Map<number, string[]>(),
    refSeq: new Map<string, { seq: number; blockIndex: number }>(),
    objectKeys: new WeakMap<object, string>(),
    objectCounter: 0,
  };
  for (const message of initialMessages) {
    if (!message || message.role === "system") continue;
    state.baseline.add(messageKey(message, state));
  }
  const surfaceNodes = (session as unknown as { surface?: { nodes?: unknown } }).surface?.nodes;
  if (Array.isArray(surfaceNodes)) {
    for (const value of surfaceNodes) {
      if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
        state.baselineSeqs.add(value);
      }
    }
  }
  scanMaxByPrefix(initialMessages, state.lastByPrefix);
  scanLogRecordPrefixes(session, state);
  scanRawLogPrefixes(session, state.lastByPrefix);
  states.set(session, state);
  try {
    const target = session as unknown as { deriveMessages: () => Message[] };
    target.deriveMessages = () => applySessionTextRefs(session, state, originalDerive());
  } catch {
    if (!patchPrototype(session)) states.delete(session);
  }
}

/** 从该会话的独立前缀计数器分配一个编号；c/seg/fc 等页前缀与 m 文本前缀互不影响。 */
export function allocateSessionRef(session: Session, prefix: string): string {
  ensureSessionTextRefs(session);
  const state = states.get(session);
  if (state === undefined) return `${prefix}1`;
  return nextRef(state, prefix);
}

/** 解析规范 m{N} 编号回到原始事件 seq；未注册的编号返回 undefined（绝不当成 seq）。 */
export function resolveTextRefSeq(session: Session, ref: string): number | undefined {
  ensureSessionTextRefs(session);
  const state = states.get(session);
  if (state === undefined) return undefined;
  const trimmed = ref.trim();
  if (!M_REF_PATTERN.test(trimmed)) return undefined;
  return state.refSeq.get(trimmed)?.seq;
}

/** 只读查询某条事件已分配的规范 m 编号；不分配、不写记录。 */
export function peekTextRefsForSessionSeq(session: Session, seq: number): readonly string[] {
  ensureSessionTextRefs(session);
  return states.get(session)?.seqRefs.get(seq) ?? [];
}

/** 取某条事件的规范 m 编号；缺失时为该消息分配并写入 DSH projection record。 */
export function textRefsForSessionSeq(session: Session, seq: number): readonly string[] {
  ensureSessionTextRefs(session);
  const state = states.get(session);
  if (state === undefined) return [];
  const existing = state.seqRefs.get(seq);
  if (existing !== undefined && existing.length > 0) return existing;

  let raw: Message | undefined;
  try {
    const event = session.eventAt(SessionSeq(seq));
    if (event !== undefined) raw = rawMessageOfEvent(event);
  } catch {
    // detached/fake session
  }
  if (raw === undefined || raw.role === "system" || raw.role === "assistant") return [];
  const textCount = textBlocksOf(raw).length;
  if (textCount === 0) return [];

  const rawRefs = extractMRefs(raw);
  if (rawRefs !== null && new Set(rawRefs).size === rawRefs.length) {
    recordSeqRefs(state, seq, rawRefs);
    return rawRefs;
  }

  const count = textCount;
  const refs = Array.from({ length: count }, () => nextRef(state, TEXT_REF_PREFIX));
  recordSeqRefs(state, seq, refs);
  const key = messageKey(raw, state);
  if (state.baseline.has(key) || state.baselineSeqs.has(seq)) {
    // 恢复前就存在的旧消息：只为裁剪/调阅登记映射，绝不回填到 API 请求正文。
    persistTargets(session, [{ seq, refs }], TEXT_REF_MAP_EVENT_TYPE);
  } else {
    state.assignments.set(key, refs);
    if (persistTargets(session, [{ seq, refs }])) state.persisted.add(key);
  }
  return refs;
}

/** 取某条事件的首个规范 m 编号（消息代表编号）。 */
export function textRefForSessionSeq(session: Session, seq: number): string | undefined {
  return textRefsForSessionSeq(session, seq)[0];
}

/** 只读预览下一个前缀编号（不消耗计数器，用于状态版面预览）。 */
export function peekSessionRef(session: Session, prefix: string, offset = 0): string {
  ensureSessionTextRefs(session);
  const last = states.get(session)?.lastByPrefix.get(prefix) ?? 0;
  return `${prefix}${last + 1 + offset}`;
}

/** 供查看器/测试剥离请求标签（不用于写回原始消息）。 */
export function stripTextRefTags(text: string): string {
  return stripCtxTags(text);
}
/** 倒序扫描原始事件文本中的 <ctx ref>，恢复 c/R/seg/fc 等已落盘页前缀最大值。 */
function scanRawLogPrefixes(session: Session, lastByPrefix: Map<string, number>): void {
  try {
    const total = Number((session as unknown as { seq?: unknown }).seq ?? 0);
    const eventAt = (session as unknown as { eventAt?: (seq: SessionSeq) => SessionEvent | undefined }).eventAt;
    if (typeof eventAt !== "function") return;
    for (let i = total - 1; i >= 0; i -= 1) {
      const event = eventAt.call(session, SessionSeq(i));
      if (event === undefined) continue;
      const message = rawMessageOfEvent(event);
      if (message === undefined || message.role === "system" || message.role === "assistant") continue;
      for (const block of textBlocksOf(message)) {
        updatePrefixesFromText(block.text, lastByPrefix);
      }
    }
  } catch {
    // 伪造/独立 Session 无同步事件访问时忽略。
  }
}