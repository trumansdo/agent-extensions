/** Pure client-side fold of one current Session's raw event log into a newspaper-style context model. */

export interface RawEvent {
  type: string;
  seq: number;
  time?: number;
  data?: any;
  surfaceOp?: any;
  sourceEventSeqs?: number[];
  [key: string]: any;
}
export interface RawEntry { type?: string; event?: RawEvent }
export interface RawWindow { entries?: readonly RawEntry[]; hasMore?: boolean; revision?: number }
export interface SessionBindingLike {
  sessionId: string;
  eventSource: { getSnapshot(): RawWindow; subscribe(listener: () => void): () => void };
  session: {
    getSnapshot(): any;
    subscribe(listener: () => void): () => void;
    loadOlder(options?: any): Promise<void>;
    projections?: { faceOf(key: string): ProjectionFaceLike };
  };
}

export interface ProjectionFaceLike {
  getSnapshot(): unknown;
  subscribe(listener: () => void): () => void;
}

export type PageKind = 'clip' | 'compact' | 'rebase' | 'force' | 'unknown';
export type SurfaceBandKind = 'system' | 'raw' | 'checkpoint' | 'protected';
export interface SurfaceBandView {
  seq: number;
  kind: SurfaceBandKind;
  tokens: number;
  role: string;
  roleLabel: string;
  category: string;
  sourceKind: string;
  refs: string[];
  pageRef?: string;
  pageKind?: PageKind;
  rangeStartRef?: string;
  rangeEndRef?: string;
  shadowedRange?: { start: number; end: number };
}
export interface BlockView { kind: string; label: string; text?: string; json?: unknown; name?: string; id?: string }
export interface EventView {
  seq: number;
  type: string;
  time: number;
  role: string;
  roleLabel: string;
  sourceKind: string;
  source?: any;
  toolName?: string;
  toolCallId?: string;
  isError?: boolean;
  blocks: BlockView[];
  plainText: string;
  raw: RawEvent;
  ctxRefs?: string[];
  onSurface: boolean;
  category: string;
  checkpointRef?: string;
  checkpointKind?: PageKind;
  shadowedSeqs?: number[];
}
export interface EffectiveSection { name: string; order: number; text: string }
export interface SystemSectionChangeView { name: string; state: 'active' | 'retired'; order?: number; text?: string; notices: string[] }
export interface SystemNodeView {
  seq: number;
  time: number;
  turn?: number;
  step?: number;
  text: string;
  reset: boolean;
  complete: boolean;
  sections: SystemSectionChangeView[];
  notices: string[];
  hasSectionMetadata: boolean;
  raw: RawEvent;
}
export interface SkillCatalogView { seq: number; time: number; entries: { name: string; description: string }[]; text: string; onSurface: boolean; raw: RawEvent }
export interface ToolView { name: string; description: string; parametersJson: string; raw: unknown }
export interface CheckpointView {
  ref: string;
  kind: PageKind;
  nodeSeq: number;
  summarySeq?: number;
  provider?: string;
  model?: string;
  shadowedSeqs: number[];
  shadowedRange?: { start: number; end: number };
  /** 剪报范围端点 ref：起点取最后一个检查点/首条带编号消息，终点取范围内最后一条带编号消息。 */
  rangeStartRef?: string;
  rangeEndRef?: string;
  shadowedTokenCount?: number;
  /** 剪报页自身的 heuristic token 估算（与 DSH tokenMeter 密度一致）。 */
  pageTokenCount?: number;
  pageText: string;
  summaryText?: string;
  onSurface: boolean;
  raw?: RawEvent;
}
export interface UsageView { inputTokens?: number; outputTokens?: number; totalTokens?: number }
export interface RequestInfo {
  provider?: string;
  model?: string;
  reasoningEffort?: string;
  maxTokens?: number;
  contextWindow?: number;
  toolCount: number;
  latestUsage?: UsageView;
}
export interface ArchiveGroupView {
  ref: string;
  nodeSeq: number;
  kind: PageKind;
  onSurface: boolean;
  items: { seq: number; ref?: string; view?: EventView }[];
}
export interface SurfaceReplacementView {
  seq: number;
  startSeq: number;
  endSeq: number;
  shadowedSeqs: number[];
  declaredShadowedSeqs?: number[];
  mode: 'exact' | 'shadow-repaired' | 'unresolved';
  event: RawEvent;
}

export interface SurfaceObservability {
  windowStartSeq: number | null;
  windowEndSeq: number | null;
  windowEntries: number;
  durableEvents: number;
  messageEvents: number;
  localSurfaceNodes: number;
  hostSurfaceNodes: number | null;
  surfaceOrderSource: 'host-projection' | 'local-fold';
  surfaceLoaded: number;
  surfaceTotal: number;
  surfaceMissing: number;
  earliestSurfaceSeq: number | null;
  windowHasMore: boolean;
  historyRevision: number;
  replacements: number;
  exactReplacements: number;
  repairedReplacements: number;
  unresolvedReplacements: number;
  catchUpStatus: 'idle' | 'running' | 'complete' | 'capped' | 'unavailable' | 'error';
  catchUpPages: number;
  catchUpLimit: number;
  lastHistoryAction: string;
  lastHistoryAt: number | null;
}

export interface ClipContextSnapshot {
  sessionId: string;
  loadedEventCount: number;
  latestSeq: number | null;
  revision: number;
  running: boolean;
  historyComplete: boolean;
  loadingHistory: boolean;
  historyError: string | null;
  surfaceUncertain: boolean;
  surfaceTotal: number;
  surfaceLoaded: number;
  surfaceMissingSeqs: number[];
  surfaceOrderSource: 'host-projection' | 'local-fold';
  observability: SurfaceObservability;
  request: RequestInfo | null;
  system: {
    sections: EffectiveSection[];
    rawPrompts: { seq: number; text: string }[];
    notices: { seq: number; text: string }[];
    nodes: SystemNodeView[];
  };
  runtimeInjected: EventView[];
  skills: { catalogs: SkillCatalogView[]; loaded: EventView[] };
  tools: ToolView[];
  surface: EventView[];
  /** 当前接口 surface 的色条分段，按真实 surface 顺序排列，宽度按 heuristic token 占比。 */
  surfaceBands: SurfaceBandView[];
  /** 尾部保护区轮数（来自 clip-ledger 运行时配置）。 */
  protectedRounds: number;
  pages: CheckpointView[];
  archivedEvents: EventView[];
  archiveGroups: ArchiveGroupView[];
  eventsBySeq: Map<number, EventView>;
  pagesByRef: Map<string, CheckpointView>;
  pagesByNodeSeq: Map<number, CheckpointView>;
  shadowedBy: Map<number, string>;
}
const MESSAGE_TYPES = new Set(['system/message', 'developer/message', 'user/message', 'assistant/message', 'tool/result']);

export function isMessageEvent(event: RawEvent): boolean {
  return MESSAGE_TYPES.has(event.type);
}

export interface HostSurfaceProjection {
  nodes: number[];
  ctxRefs: Record<string, string[]>;
  protectedRounds?: number;
}

const CTX_REF_GLOBAL = /<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))\s*\/?>/gu;

export function ctxRefsOfContent(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  const refs: string[] = [];
  let hasAny = false;
  for (const block of content) {
    if (!block || typeof block !== 'object' || (block as any).type !== 'text') continue;
    const text = (block as any).text;
    if (typeof text !== 'string') { refs.push(''); continue; }
    let found = '';
    for (const match of text.matchAll(CTX_REF_GLOBAL)) {
      const ref = String(match[1] ?? match[2] ?? '').trim();
      if (ref !== '') { found = ref; break; }
    }
    if (found !== '') hasAny = true;
    refs.push(found);
  }
  return hasAny ? refs : [];
}

function stringify(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

export function textOfContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const b = block as any;
    if (b.type === 'text' || b.type === 'reasoning') {
      if (typeof b.text === 'string') parts.push(b.text);
    } else if (b.type === 'tool-call') {
      parts.push(`[工具调用 ${String(b.name ?? b.id ?? '')}] ${stringify(b.arguments ?? b.input ?? {})}`);
    } else if (b.type === 'tool-addition' || b.type === 'tool-removal') {
      parts.push(`${b.type === 'tool-addition' ? '[工具新增]' : '[工具移除]'} ${String(b.toolName ?? '')}`);
    } else {
      const value = stringify(b);
      if (value !== '') parts.push(value);
    }
  }
  return parts.join('\n\n');
}

function blockViews(content: unknown): BlockView[] {
  const list = typeof content === 'string'
    ? [{ type: 'text', text: content }]
    : Array.isArray(content) ? content : [];
  const blocks: BlockView[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') { blocks.push({ kind: 'text', label: '正文', text: String(raw ?? '') }); continue; }
    const b = raw as any;
    if (b.type === 'text') blocks.push({ kind: 'text', label: '正文', text: String(b.text ?? '') });
    else if (b.type === 'reasoning') blocks.push({ kind: 'reasoning', label: '思考过程', text: String(b.text ?? '') });
    else if (b.type === 'tool-call') blocks.push({ kind: 'tool-call', label: `工具调用 · ${String(b.name ?? b.id ?? '')}`, name: b.name, id: b.id, json: b.arguments ?? b.input ?? b, text: stringify(b.arguments ?? b.input ?? {}) });
    else if (b.type === 'tool-addition' || b.type === 'tool-removal') blocks.push({ kind: b.type, label: b.type === 'tool-addition' ? '工具新增' : '工具移除', name: b.toolName, text: String(b.toolName ?? '') });
    else blocks.push({ kind: String(b.type ?? 'unknown'), label: `内容块 · ${String(b.type ?? 'unknown')}`, json: b, text: stringify(b) });
  }
  return blocks;
}

function roleOf(event: RawEvent): string {
  switch (event.type) {
    case 'system/message': return 'system';
    case 'developer/message': return 'developer';
    case 'user/message': return 'user';
    case 'assistant/message': return 'assistant';
    case 'tool/result': return 'tool';
    default: return event.type;
  }
}

function roleLabelOf(role: string, category: string): string {
  if (category === 'checkpoint') return '剪报页';
  if (category === 'skill-catalog') return '技能目录';
  if (category === 'runtime') return '运行时注入';
  if (category === 'nudge') return '剪报版面提示';
  if (category === 'skill') return '技能原文';
  if (category === 'system') return '系统提示词';
  if (category === 'developer') return '开发者消息';
  if (category === 'user') return '用户';
  if (category === 'assistant') return '助手';
  if (category === 'tool') return '工具结果';
  return role;
}

function classifyRef(ref: string): PageKind {
  if (/^R\d+(?:-\d+)?$/u.test(ref)) return 'rebase';
  if (ref.startsWith('seg')) return 'compact';
  if (ref.startsWith('fc')) return 'force';
  if (ref !== '') return 'clip';
  return 'unknown';
}

function parseCheckpointRef(text: string): string | null {
  // 剪报页 ref 只从 <ctx ref> 读取，不认 [剪报 ref]，也不用事件 seq 兜底。
  const match = /<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))/u.exec(text);
  const ref = (match?.[1] ?? match?.[2] ?? '').trim();
  return ref === '' ? null : ref;
}

const CHECKPOINT_RANGE_REF = "[A-Za-z]+\\d+(?:-\\d+)?";

function parseCheckpointRangeRefs(text: string): { startRef?: string; endRef?: string } {
  const both = [
    new RegExp(`本页替掉\\s+(${CHECKPOINT_RANGE_REF})–(${CHECKPOINT_RANGE_REF})\\s+的旧报纸`, "u"),
    new RegExp(`(?:^|\\n)\\s*-?\\s*(${CHECKPOINT_RANGE_REF})–(${CHECKPOINT_RANGE_REF})\\s+旧报`, "u"),
    new RegExp(`(?:^|\\n)\\s*-\\s*(${CHECKPOINT_RANGE_REF})–(${CHECKPOINT_RANGE_REF})（(?:本页旧报|旧报)`, "u"),
  ];
  for (const pattern of both) {
    const match = pattern.exec(text);
    if (match) return { startRef: match[1]!.trim(), endRef: match[2]!.trim() };
  }
  const single = [
    new RegExp(`本页替掉\\s+(${CHECKPOINT_RANGE_REF})\\s+的旧报纸`, "u"),
    new RegExp(`(?:^|\\n)\\s*-?\\s*(${CHECKPOINT_RANGE_REF})\\s+旧报`, "u"),
  ];
  for (const pattern of single) {
    const match = pattern.exec(text);
    if (match) return { startRef: match[1]!.trim(), endRef: match[1]!.trim() };
  }
  return {};
}


function messageContentOf(event: RawEvent): unknown {
  const data = event.data ?? {};
  if (event.type === 'user/message') return data.content;
  return data.message?.content;
}
function buildToolNames(events: RawEvent[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const event of events) {
    if (event.type === 'tool/call') {
      const id = event.data?.callId ?? event.data?.id;
      const name = event.data?.name ?? event.data?.tool;
      if (typeof id === 'string' && typeof name === 'string') names.set(id, name);
    }
    if (event.type === 'assistant/message') {
      for (const block of event.data?.message?.content ?? []) {
        if (block?.type === 'tool-call' && typeof block.id === 'string' && typeof block.name === 'string') names.set(block.id, block.name);
      }
    }
  }
  return names;
}

function categoryOf(event: RawEvent, plainText: string, toolNames: Map<string, string>): string {
  if (event.type === 'system/message') return 'system';
  if (event.type === 'developer/message') return 'developer';
  if (event.type === 'assistant/message') return 'assistant';
  if (event.type === 'user/message') {
    const source = event.data?.source ?? {};
    const kind = typeof source.kind === 'string' ? source.kind : '';
    if (kind === 'compact-checkpoint' || parseCheckpointRef(plainText) !== null) return 'checkpoint';
    if (kind === 'skill-catalog') return 'skill-catalog';
    if (kind === 'runtime-context' || plainText.includes('<system-reminder')) return 'runtime';
    if (kind === 'plugin:context-clip-ledger' || kind.startsWith('plugin:')) return 'nudge';
    return 'user';
  }
  if (event.type === 'tool/result') {
    const callId = event.data?.message?.toolCallId;
    const toolName = typeof callId === 'string' ? toolNames.get(callId) : undefined;
    const sourceKind = String(event.data?.message?.source?.kind ?? '');
    if (toolName === 'skill' || sourceKind.includes('skill') || /<skill_content|skill_content/u.test(plainText)) return 'skill';
    return 'tool';
  }
  return 'other';
}

/** Whether a surface node derives to an actual wire message (mirrors DSH deriveEventMessage). */
function producesWireMessage(event: RawEvent): boolean {
  if (event.type === 'user/message') return true;
  if (event.type === 'tool/result') return event.data?.message != null;
  if (event.type === 'system/message' || event.type === 'developer/message' || event.type === 'assistant/message') {
    return Array.isArray(event.data?.message?.content) && event.data.message.content.length > 0;
  }
  return false;
}

function buildEventView(event: RawEvent, toolNames: Map<string, string>, category: string): EventView {
  const content = messageContentOf(event);
  const blocks = blockViews(content);
  const plainText = textOfContent(content);
  const data = event.data ?? {};
  const source = event.type === 'user/message' ? data.source : data.message?.source;
  const sourceKind = typeof source?.kind === 'string' ? source.kind : '';
  const toolCallId = event.type === 'tool/result' ? data.message?.toolCallId : undefined;
  const toolName = typeof toolCallId === 'string' ? toolNames.get(toolCallId) : undefined;
  const explicitRole = event.type === 'user/message' ? data.role : data.message?.role;
  const role = typeof explicitRole === 'string' ? explicitRole : roleOf(event);
  return {
    seq: event.seq,
    type: event.type,
    time: typeof event.time === 'number' ? event.time : 0,
    role,
    roleLabel: roleLabelOf(role, category),
    sourceKind,
    source,
    toolName,
    toolCallId,
    isError: event.type === 'tool/result' ? data.message?.isError === true : undefined,
    blocks,
    plainText,
    raw: event,
    onSurface: false,
    category,
  };
}

function buildSystemNode(event: RawEvent): SystemNodeView {
  const data = event.data ?? {};
  const message = data.message ?? {};
  const content: any[] = Array.isArray(message.content) ? message.content : [];
  const source = message.source ?? {};
  const hasSectionMetadata = Array.isArray(source.sections);
  const sectionRecords: SystemSectionChangeView[] = [];
  const attributed = new Set<number>();
  if (hasSectionMetadata) {
    for (const section of source.sections) {
      const noticeIndex = Array.isArray(section.noticeIndex) ? section.noticeIndex : [];
      for (const index of noticeIndex) if (typeof index === 'number') attributed.add(index);
      const notices = noticeIndex.map((index: number) => content[index]?.type === 'text' ? String(content[index].text ?? '').trim() : '').filter(Boolean);
      if (section.state === 'retired') {
        sectionRecords.push({ name: String(section.name ?? ''), state: 'retired', notices });
        continue;
      }
      if (typeof section.contentIndex === 'number') attributed.add(section.contentIndex);
      const text = section.contentIndex !== undefined && content[section.contentIndex]?.type === 'text'
        ? String(content[section.contentIndex].text ?? '').trim()
        : '';
      sectionRecords.push({ name: String(section.name ?? ''), state: 'active', order: typeof section.order === 'number' ? section.order : 0, text, notices });
    }
  }
  const notices = content
    .map((block, index) => attributed.has(index) ? '' : block?.type === 'text' ? String(block.text ?? '').trim() : '')
    .filter(Boolean);
  const text = content.filter((block) => block?.type === 'text').map((block) => String(block.text ?? '')).join('\n\n').trim();
  return {
    seq: event.seq,
    time: typeof event.time === 'number' ? event.time : 0,
    turn: typeof data.turn === 'number' ? data.turn : undefined,
    step: typeof data.step === 'number' ? data.step : undefined,
    text,
    reset: source.reset === true,
    complete: source.complete === true,
    sections: sectionRecords,
    notices,
    hasSectionMetadata,
    raw: event,
  };
}

function buildSurface(events: RawEvent[]): { nodes: number[]; replacements: SurfaceReplacementView[]; uncertain: boolean } {
  const nodes: number[] = [];
  const replacements: SurfaceReplacementView[] = [];
  const eventBySeq = new Map<number, RawEvent>(events.map((event) => [event.seq, event]));
  const summaryByCompactionId = new Map<string, RawEvent>();
  for (const event of events) {
    if (event.type === 'compaction/summary' && typeof event.data?.compactionId === 'string') {
      summaryByCompactionId.set(event.data.compactionId, event);
    }
  }
  for (const event of events) {
    if (!isMessageEvent(event)) continue;
    const op = event.surfaceOp;
    if (op && typeof op === 'object' && op.op === 'replace') {
      const startIndex = nodes.indexOf(op.startSeq);
      const endIndex = nodes.indexOf(op.endSeq);
      const compactionId = typeof event.data?.source?.compactionId === 'string' ? event.data.source.compactionId : '';
      const summary = compactionId !== '' ? summaryByCompactionId.get(compactionId) : undefined;
      const declared = Array.isArray(summary?.data?.shadowedSeqs)
        ? summary!.data.shadowedSeqs.filter((n: unknown): n is number => typeof n === 'number')
        : undefined;
      if (startIndex >= 0 && endIndex >= startIndex) {
        const shadowed = nodes.splice(startIndex, endIndex - startIndex + 1, event.seq);
        replacements.push({ seq: event.seq, startSeq: op.startSeq, endSeq: op.endSeq, shadowedSeqs: shadowed, declaredShadowedSeqs: declared, mode: 'exact', event });
        continue;
      }
      // Partial history window: endpoints are outside the loaded range. Use compaction
      // shadow metadata (or sourceEventSeqs) to remove shadowed loaded nodes, then place
      // the replacement at the boundary of the replaced surface range.
      const shadowSet = new Set<number>(declared ?? []);
      if (shadowSet.size === 0 && Array.isArray(event.sourceEventSeqs)) {
        for (const sourceSeq of event.sourceEventSeqs) {
          if (typeof sourceSeq !== 'number') continue;
          const source = eventBySeq.get(sourceSeq);
          if (source && isMessageEvent(source)) shadowSet.add(sourceSeq);
        }
      }
      if (typeof op.startSeq === 'number') {
        const source = eventBySeq.get(op.startSeq);
        if (source && isMessageEvent(source)) shadowSet.add(op.startSeq);
      }
      if (typeof op.endSeq === 'number') {
        const source = eventBySeq.get(op.endSeq);
        if (source && isMessageEvent(source)) shadowSet.add(op.endSeq);
      }
      let insertAt = -1;
      const kept: number[] = [];
      const removedLoaded: number[] = [];
      for (let index = 0; index < nodes.length; index += 1) {
        const seq = nodes[index]!;
        if (shadowSet.has(seq)) {
          if (insertAt < 0) insertAt = index;
          removedLoaded.push(seq);
        } else {
          kept.push(seq);
        }
      }
      if (insertAt < 0) {
        if (event.type === 'system/message') {
          insertAt = 0;
        } else {
          insertAt = kept.length;
          for (let index = 0; index < kept.length; index += 1) {
            if (kept[index]! > op.endSeq) { insertAt = index; break; }
          }
        }
      }
      kept.splice(Math.min(Math.max(0, insertAt), kept.length), 0, event.seq);
      nodes.length = 0;
      nodes.push(...kept);
      const mode: SurfaceReplacementView['mode'] = (shadowSet.size > 0 || event.type === 'system/message') ? 'shadow-repaired' : 'unresolved';
      replacements.push({ seq: event.seq, startSeq: op.startSeq, endSeq: op.endSeq, shadowedSeqs: removedLoaded, declaredShadowedSeqs: declared, mode, event });
    } else if (!nodes.includes(event.seq)) {
      nodes.push(event.seq);
    }
  }
  return { nodes, replacements, uncertain: replacements.some((item) => item.mode === 'unresolved') };
}

export interface ModelHistoryState {
  loading: boolean;
  error: string | null;
  catchUpStatus: 'idle' | 'running' | 'complete' | 'capped' | 'unavailable' | 'error';
  catchUpPages: number;
  catchUpLimit: number;
  lastHistoryAction: string;
  lastHistoryAt: number | null;
}

const DEFAULT_PROTECTED_ROUNDS = 3;
const ESTIMATE_CHARS_PER_TOKEN = 4;
const ESTIMATE_BLOCK_OVERHEAD = 4;
const ESTIMATE_ROLE_OVERHEAD = 4;

function estimateBlockTokens(block: unknown): number {
  if (block === null || typeof block !== 'object' || Array.isArray(block)) return 0;
  const record = block as Record<string, unknown>;
  const type = typeof record.type === 'string' ? record.type : '';
  if (type === 'text' || type === 'reasoning') {
    const text = typeof record.text === 'string' ? record.text : '';
    return Math.ceil(text.length / ESTIMATE_CHARS_PER_TOKEN) + ESTIMATE_BLOCK_OVERHEAD;
  }
  if (type === 'tool-call') {
    const name = typeof record.name === 'string' ? record.name : '';
    const args = typeof record.arguments === 'string' ? record.arguments : JSON.stringify(record.arguments ?? '');
    return Math.ceil(name.length / ESTIMATE_CHARS_PER_TOKEN)
      + Math.ceil(String(args).length / ESTIMATE_CHARS_PER_TOKEN)
      + ESTIMATE_BLOCK_OVERHEAD;
  }
  try {
    return ESTIMATE_BLOCK_OVERHEAD + Math.ceil(JSON.stringify(block).length / ESTIMATE_CHARS_PER_TOKEN);
  } catch {
    return ESTIMATE_BLOCK_OVERHEAD;
  }
}

/** 与 DSH tokenMeter 的固定密度 heuristic 一致的估算，用于色条宽度。 */
function estimateEventTokens(event: RawEvent): number {
  if (event.type === 'system/message') {
    const content = event.data?.message?.content;
    if (!Array.isArray(content)) return 0;
    let characters = 0;
    for (const block of content) {
      if (block === null || typeof block !== 'object') continue;
      const record = block as { type?: unknown; text?: unknown };
      const text = record.type === 'text' && typeof record.text === 'string'
        ? record.text.trim()
        : JSON.stringify(block);
      if (text.length === 0) continue;
      if (characters > 0) characters += 2;
      characters += text.length;
    }
    return characters === 0 ? 0 : Math.ceil(characters / ESTIMATE_CHARS_PER_TOKEN) + ESTIMATE_ROLE_OVERHEAD;
  }
  const content = messageContentOf(event);
  if (typeof content === 'string') {
    return content.length === 0 ? 0 : Math.ceil(content.length / ESTIMATE_CHARS_PER_TOKEN) + ESTIMATE_ROLE_OVERHEAD;
  }
  if (!Array.isArray(content) || content.length === 0) return 0;
  let tokens = ESTIMATE_ROLE_OVERHEAD;
  for (const block of content) tokens += estimateBlockTokens(block);
  return tokens;
}

function isProtectedRoundStart(view: EventView): boolean {
  return view.role === 'user'
    && view.category !== 'checkpoint'
    && view.category !== 'nudge'
    && view.sourceKind !== 'runtime-context';
}

function protectedStartIndexOf(views: readonly EventView[], protectedRounds: number): number {
  if (protectedRounds <= 0) return views.length;
  let seen = 0;
  for (let index = views.length - 1; index >= 0; index -= 1) {
    if (!isProtectedRoundStart(views[index]!)) continue;
    seen += 1;
    if (seen >= protectedRounds) return index;
  }
  return views[0]?.role === 'system' ? Math.min(1, views.length) : 0;
}

function uniqueBandRefs(refs: readonly string[] | undefined): string[] {
  if (!refs || refs.length === 0) return [];
  return [...new Set(refs.map((ref) => ref.trim()).filter((ref) => ref !== ''))];
}

function buildSurfaceBands(
  surfaceViews: readonly EventView[],
  pagesByNodeSeq: ReadonlyMap<number, CheckpointView>,
  protectedRounds: number,
): SurfaceBandView[] {
  const protectedStart = protectedStartIndexOf(surfaceViews, protectedRounds);
  return surfaceViews.map((view, index) => {
    const page = pagesByNodeSeq.get(view.seq);
    const kind: SurfaceBandKind = view.role === 'system' || view.category === 'system'
      ? 'system'
      : view.category === 'checkpoint'
        ? 'checkpoint'
        : index >= protectedStart
          ? 'protected'
          : 'raw';
    return {
      seq: view.seq,
      kind,
      tokens: estimateEventTokens(view.raw),
      role: view.role,
      roleLabel: view.roleLabel,
      category: view.category,
      sourceKind: view.sourceKind,
      refs: uniqueBandRefs(view.ctxRefs),
      ...(page === undefined ? {} : {
        pageRef: page.ref,
        pageKind: page.kind,
        ...(page.rangeStartRef === undefined ? {} : { rangeStartRef: page.rangeStartRef }),
        ...(page.rangeEndRef === undefined ? {} : { rangeEndRef: page.rangeEndRef }),
        ...(page.shadowedRange === undefined ? {} : { shadowedRange: page.shadowedRange }),
      }),
    };
  });
}

function buildSnapshot(binding: SessionBindingLike, history: ModelHistoryState, hostProjection?: HostSurfaceProjection): ClipContextSnapshot {
  const window = binding.eventSource.getSnapshot() ?? {};
  const sessionSnap = binding.session.getSnapshot() ?? {};
  const entries = Array.isArray(window.entries) ? window.entries : [];
  const events: RawEvent[] = entries
    .filter((entry) => entry && entry.type === 'event' && entry.event && typeof entry.event.seq === 'number')
    .map((entry) => entry.event as RawEvent)
    .sort((a, b) => a.seq - b.seq);
  const eventBySeq = new Map<number, RawEvent>(events.map((event) => [event.seq, event]));
  const toolNames = buildToolNames(events);
  const eventViews = new Map<number, EventView>();
  const viewList: EventView[] = [];
  for (const event of events) {
    if (!isMessageEvent(event)) continue;
    const plain = textOfContent(messageContentOf(event));
    const category = categoryOf(event, plain, toolNames);
    const view = buildEventView(event, toolNames, category);
    const hostRefs = hostProjection?.ctxRefs?.[String(event.seq)];
    // assistant 不参与 m 编号；原始文本里模型误输出的 ctx 标签不能当规范编号展示。
    const rawRefs = event.type === 'assistant/message' ? [] : ctxRefsOfContent(messageContentOf(event));
    view.ctxRefs = Array.isArray(hostRefs) && hostRefs.some((ref) => typeof ref === 'string' && ref.trim() !== '')
      ? hostRefs.map((ref) => String(ref).trim())
      : rawRefs;
    if (view.ctxRefs.length === 0) delete view.ctxRefs;
    eventViews.set(event.seq, view);
    viewList.push(view);
  }
  const surfaceFold = buildSurface(events);
  const hostNodes = hostProjection?.nodes;
  const hasHostOrder = Array.isArray(hostNodes);
  const hostOrder = hasHostOrder ? hostNodes.filter((seq): seq is number => typeof seq === 'number' && Number.isSafeInteger(seq)) : [];
  const wireHostOrder = hasHostOrder ? hostOrder.filter((seq) => {
    const view = eventViews.get(seq);
    return view === undefined || producesWireMessage(view.raw);
  }) : undefined;
  const surfaceOrderSeqs = wireHostOrder ?? [...surfaceFold.nodes].filter((seq) => {
    const view = eventViews.get(seq);
    return view === undefined || producesWireMessage(view.raw);
  });
  const surfaceOrderSet = new Set(surfaceOrderSeqs);
  for (const view of viewList) view.onSurface = surfaceOrderSet.has(view.seq);

  const summaries = events
    .filter((event) => event.type === 'compaction/summary')
    .map((event) => ({
      seq: event.seq,
      id: typeof event.data?.compactionId === 'string' ? event.data.compactionId : '',
      text: textOfContent(event.data?.summary ?? event.data?.rawOutput ?? ''),
      shadowedSeqs: Array.isArray(event.data?.shadowedSeqs) ? event.data.shadowedSeqs.filter((n: unknown): n is number => typeof n === 'number') : [],
      range: event.data?.shadowedRange && typeof event.data.shadowedRange.start === 'number' && typeof event.data.shadowedRange.end === 'number'
        ? { start: event.data.shadowedRange.start, end: event.data.shadowedRange.end } : undefined,
      tokens: typeof event.data?.shadowedTokenCount === 'number' ? event.data.shadowedTokenCount : undefined,
      provider: typeof event.data?.provider === 'string' ? event.data.provider : undefined,
      model: typeof event.data?.model === 'string' ? event.data.model : undefined,
    }));

  const pages: CheckpointView[] = [];
  const pagesByNodeSeq = new Map<number, CheckpointView>();
  for (const op of surfaceFold.replacements) {
    const view = eventViews.get(op.seq);
    if (!view || view.category !== 'checkpoint') continue;
    const ref = parseCheckpointRef(view.plainText);
    if (ref === null) continue; // 旧内置压缩页没有剪报编号，绝不拿事件 seq 兜底当 ref
    const kind = classifyRef(ref);
    const compactionId = typeof op.event.data?.source?.compactionId === 'string' ? op.event.data.source.compactionId : '';
    let summary = compactionId !== '' ? summaries.find((item) => item.id === compactionId) : undefined;
    if (!summary) {
      summary = summaries.find((item) => item.seq < op.seq && item.shadowedSeqs.length > 0 && item.shadowedSeqs.length === op.shadowedSeqs.length && item.shadowedSeqs.every((seq) => op.shadowedSeqs.includes(seq)));
    }
    if (!summary) summary = [...summaries].reverse().find((item) => item.seq < op.seq);
    const shadowedSeqs = summary && summary.shadowedSeqs.length > 0
      ? [...summary.shadowedSeqs]
      : op.shadowedSeqs.length > 0
        ? [...op.shadowedSeqs]
        : Array.isArray(op.event.sourceEventSeqs) ? [...op.event.sourceEventSeqs] : [];
    const range = summary?.range ?? (shadowedSeqs.length > 0 ? { start: Math.min(...shadowedSeqs), end: Math.max(...shadowedSeqs) } : undefined);
    const page: CheckpointView = {
      ref,
      kind,
      nodeSeq: view.seq,
      summarySeq: summary?.seq,
      provider: summary?.provider,
      model: summary?.model,
      shadowedSeqs,
      shadowedRange: range,
      shadowedTokenCount: summary?.tokens,
      pageTokenCount: estimateEventTokens(view.raw),
      pageText: view.plainText || summary?.text || '',
      summaryText: summary?.text,
      onSurface: surfaceOrderSet.has(view.seq),
      raw: op.event,
    };
    view.checkpointRef = ref;
    view.checkpointKind = kind;
    view.shadowedSeqs = shadowedSeqs;
    const parsedRange = parseCheckpointRangeRefs(page.pageText || page.summaryText || '');
    if (parsedRange.startRef !== undefined) page.rangeStartRef = parsedRange.startRef;
    if (parsedRange.endRef !== undefined) page.rangeEndRef = parsedRange.endRef;
    pages.push(page);
    pagesByNodeSeq.set(view.seq, page);
  }
  pages.sort((a, b) => a.nodeSeq - b.nodeSeq);
  // 回退：旧 clipping 页没有范围行时，用上一页 ref 与范围内首尾带 m 的事件补端点。
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index]!;
    if (page.rangeStartRef === undefined) {
      const previous = pages
        .slice(0, index)
        .reverse()
        .find((candidate) => candidate.nodeSeq < page.nodeSeq && !page.shadowedSeqs.includes(candidate.nodeSeq));
      if (previous !== undefined) page.rangeStartRef = previous.ref;
    }
    if (page.rangeStartRef === undefined) {
      for (const seq of page.shadowedSeqs) {
        const ref = eventViews.get(seq)?.ctxRefs?.[0]?.trim();
        if (ref) { page.rangeStartRef = ref; break; }
      }
    }
    if (page.rangeEndRef === undefined) {
      for (const seq of [...page.shadowedSeqs].reverse()) {
        const ref = eventViews.get(seq)?.ctxRefs?.[0]?.trim();
        if (ref) { page.rangeEndRef = ref; break; }
      }
    }
    if (page.rangeEndRef === undefined) page.rangeEndRef = page.rangeStartRef;
  }
  const pagesByRef = new Map<string, CheckpointView>();
  for (const page of pages) if (!pagesByRef.has(page.ref)) pagesByRef.set(page.ref, page);
  const shadowedBy = new Map<number, string>();
  for (const page of pages) {
    for (const seq of page.shadowedSeqs) if (!shadowedBy.has(seq)) shadowedBy.set(seq, page.ref);
  }

  const systemNodes: SystemNodeView[] = [];
  const effective = new Map<string, EffectiveSection>();
  const rawPrompts: { seq: number; text: string }[] = [];
  const systemNotices: { seq: number; text: string }[] = [];
  for (const seq of surfaceOrderSeqs) {
    const event = eventBySeq.get(seq);
    if (!event || event.type !== 'system/message') continue;
    const node = buildSystemNode(event);
    systemNodes.push(node);
    if (node.hasSectionMetadata) {
      if (node.reset) { effective.clear(); rawPrompts.length = 0; }
      for (const section of node.sections) {
        if (section.state === 'retired') effective.delete(section.name);
        else effective.set(section.name, { name: section.name, order: section.order ?? 0, text: section.text ?? '' });
      }
    } else if (node.text !== '') {
      rawPrompts.push({ seq: node.seq, text: node.text });
    }
    for (const notice of node.notices) if (notice !== '') systemNotices.push({ seq: node.seq, text: notice });
    for (const section of node.sections) for (const notice of section.notices) if (notice !== '') systemNotices.push({ seq: node.seq, text: notice });
  }
  const sections = [...effective.values()].sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const surfaceViews: EventView[] = [];
  for (const seq of surfaceOrderSeqs) {
    const view = eventViews.get(seq);
    if (view && producesWireMessage(view.raw)) surfaceViews.push(view);
  }
  const protectedRounds = hostProjection?.protectedRounds !== undefined && Number.isFinite(hostProjection.protectedRounds)
    ? Math.max(0, Math.floor(hostProjection.protectedRounds))
    : DEFAULT_PROTECTED_ROUNDS;
  const surfaceBands = buildSurfaceBands(surfaceViews, pagesByNodeSeq, protectedRounds);
  const surfaceMissingSeqs = wireHostOrder ? wireHostOrder.filter((seq) => !eventViews.has(seq)) : [];
  const surfaceTotal = wireHostOrder ? wireHostOrder.length : surfaceViews.length;
  const exactReplacements = surfaceFold.replacements.filter((item) => item.mode === 'exact').length;
  const repairedReplacements = surfaceFold.replacements.filter((item) => item.mode === 'shadow-repaired').length;
  const unresolvedReplacements = surfaceFold.replacements.filter((item) => item.mode === 'unresolved').length;
  const windowHasMore = window.hasMore === true || sessionSnap.hasMore === true;
  const observability: SurfaceObservability = {
    windowStartSeq: events.length > 0 ? events[0]!.seq : null,
    windowEndSeq: events.length > 0 ? events[events.length - 1]!.seq : null,
    windowEntries: entries.length,
    durableEvents: events.length,
    messageEvents: viewList.length,
    localSurfaceNodes: surfaceFold.nodes.length,
    hostSurfaceNodes: hasHostOrder ? hostOrder.length : null,
    surfaceOrderSource: hasHostOrder ? 'host-projection' : 'local-fold',
    surfaceLoaded: surfaceViews.length,
    surfaceTotal,
    surfaceMissing: surfaceMissingSeqs.length,
    earliestSurfaceSeq: surfaceOrderSeqs.length > 0 ? surfaceOrderSeqs[0]! : null,
    windowHasMore,
    historyRevision: typeof window.revision === 'number' ? window.revision : 0,
    replacements: surfaceFold.replacements.length,
    exactReplacements,
    repairedReplacements,
    unresolvedReplacements,
    catchUpStatus: history.catchUpStatus,
    catchUpPages: history.catchUpPages,
    catchUpLimit: history.catchUpLimit,
    lastHistoryAction: history.lastHistoryAction,
    lastHistoryAt: history.lastHistoryAt,
  };
  const runtimeInjected = surfaceViews.filter((view) => view.category === 'runtime' || view.category === 'nudge');
  const skillCatalogs: SkillCatalogView[] = [];
  const loadedSkills: EventView[] = [];
  for (const view of eventViews.values()) {
    if (view.category === 'skill-catalog') {
      const sourceEntries = Array.isArray(view.source?.entries) ? view.source.entries : [];
      skillCatalogs.push({
        seq: view.seq,
        time: view.time,
        entries: sourceEntries.map((entry: any) => ({ name: String(entry?.name ?? ''), description: String(entry?.description ?? '') })),
        text: view.plainText,
        onSurface: view.onSurface,
        raw: view.raw,
      });
    }
    if (view.category === 'skill') loadedSkills.push(view);
  }
  skillCatalogs.sort((a, b) => a.seq - b.seq);
  loadedSkills.sort((a, b) => a.seq - b.seq);

  let lastHeader: RawEvent | undefined;
  let lastContext: RawEvent | undefined;
  let latestUsage: UsageView | undefined;
  for (const event of events) {
    if (event.type === 'request/header') lastHeader = event;
    if (event.type === 'request/context') lastContext = event;
    const usage = event.data?.usage ?? event.data?.message?.usage;
    if (usage && typeof usage === 'object') {
      const next: UsageView = {};
      if (typeof usage.inputTokens === 'number') next.inputTokens = usage.inputTokens;
      if (typeof usage.outputTokens === 'number') next.outputTokens = usage.outputTokens;
      if (typeof usage.totalTokens === 'number') next.totalTokens = usage.totalTokens;
      if (Object.keys(next).length > 0) latestUsage = next;
    }
  }
  const header = lastHeader?.data?.header ?? {};
  const config = header.config ?? {};
  const rawTools: any[] = Array.isArray(header.tools) ? header.tools : [];
  const tools: ToolView[] = rawTools.map((tool) => ({
    name: String(tool?.name ?? ''),
    description: String(tool?.description ?? ''),
    parametersJson: stringify(tool?.parameters ?? {}),
    raw: tool,
  }));
  const request: RequestInfo | null = lastHeader || lastContext
    ? {
        provider: typeof config.provider === 'string' ? config.provider : typeof lastContext?.data?.provider === 'string' ? lastContext.data.provider : undefined,
        model: typeof config.model === 'string' ? config.model : typeof lastContext?.data?.model === 'string' ? lastContext.data.model : undefined,
        reasoningEffort: typeof config.reasoningEffort === 'string' ? config.reasoningEffort : undefined,
        maxTokens: typeof config.maxTokens === 'number' ? config.maxTokens : undefined,
        contextWindow: typeof lastContext?.data?.contextWindow === 'number' ? lastContext.data.contextWindow : undefined,
        toolCount: tools.length,
        latestUsage,
      }
    : null;

  const archivedEvents = viewList.filter((view) => !view.onSurface && producesWireMessage(view.raw)).sort((a, b) => b.seq - a.seq);
  const archiveGroups: ArchiveGroupView[] = [...pages].reverse().map((page) => ({
    ref: page.ref,
    nodeSeq: page.nodeSeq,
    kind: page.kind,
    onSurface: page.onSurface,
    items: page.shadowedSeqs.map((seq) => ({
      seq,
      ref: pagesByNodeSeq.get(seq)?.ref,
      view: eventViews.get(seq),
    })),
  }));

  return {
    sessionId: String(binding.sessionId ?? ''),
    loadedEventCount: events.length,
    latestSeq: events.length > 0 ? events[events.length - 1]!.seq : null,
    revision: typeof window.revision === 'number' ? window.revision : 0,
    running: sessionSnap.running === true,
    historyComplete: !windowHasMore,
    loadingHistory: history.loading || sessionSnap.loadingOlder === true || sessionSnap.historyLoadStatus === 'loading' || sessionSnap.historyLoadStatus === 'pendingConsumption',
    historyError: history.error,
    surfaceUncertain: surfaceFold.uncertain,
    surfaceTotal,
    surfaceLoaded: surfaceViews.length,
    surfaceMissingSeqs,
    surfaceOrderSource: hasHostOrder ? 'host-projection' : 'local-fold',
    observability,
    request,
    system: { sections, rawPrompts, notices: systemNotices, nodes: systemNodes },
    runtimeInjected,
    skills: { catalogs: skillCatalogs, loaded: loadedSkills },
    tools,
    surface: surfaceViews,
    surfaceBands,
    protectedRounds,
    pages,
    archivedEvents,
    archiveGroups,
    eventsBySeq: eventViews,
    pagesByRef,
    pagesByNodeSeq,
    shadowedBy,
  };
}
class SnapshotStore<T> {
  private value: T;
  private readonly listeners = new Set<() => void>();
  constructor(initial: T) { this.value = initial; }
  getSnapshot = (): T => this.value;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  set(next: T): void {
    this.value = next;
    for (const listener of [...this.listeners]) listener();
  }
}

const SURFACE_PROJECTION_KEY = 'clipLedgerSurface';
const AUTO_CATCHUP_PAGE_LIMIT = 6;

export class ClipContextModel {
  readonly sessionId: string;
  private readonly binding: SessionBindingLike;
  private readonly store: SnapshotStore<ClipContextSnapshot>;
  private mounted = false;
  private unsubscribeEvent: (() => void) | undefined;
  private unsubscribeSession: (() => void) | undefined;
  private surfaceNodesFace: ProjectionFaceLike | undefined;
  private unsubscribeProjection: (() => void) | undefined;
  private loading = false;
  private history: ModelHistoryState;
  private autoCatchUpStarted = false;
  private catchUpRunning = false;
  private catchUpGeneration = 0;

  constructor(binding: SessionBindingLike) {
    this.binding = binding;
    this.sessionId = String(binding.sessionId ?? '');
    try {
      this.surfaceNodesFace = binding.session.projections?.faceOf?.(SURFACE_PROJECTION_KEY);
    } catch {
      this.surfaceNodesFace = undefined;
    }
    this.history = {
      loading: false,
      error: null,
      catchUpStatus: 'idle',
      catchUpPages: 0,
      catchUpLimit: AUTO_CATCHUP_PAGE_LIMIT,
      lastHistoryAction: 'init',
      lastHistoryAt: null,
    };
    this.store = new SnapshotStore(buildSnapshot(binding, this.history, this.readHostProjection()));
  }

  getSnapshot = (): ClipContextSnapshot => this.store.getSnapshot();
  subscribe = (listener: () => void): (() => void) => this.store.subscribe(listener);

  /** Subscribe to this Session only. No raw history paging happens until projection-guided catch-up or a manual click. */
  mount(): void {
    if (this.mounted) return;
    this.mounted = true;
    this.catchUpGeneration += 1;
    this.autoCatchUpStarted = false;
    this.catchUpRunning = false;
    this.history = {
      ...this.history,
      catchUpStatus: 'idle',
      catchUpPages: 0,
      catchUpLimit: AUTO_CATCHUP_PAGE_LIMIT,
    };
    const onChange = () => this.refresh();
    this.unsubscribeEvent = this.binding.eventSource.subscribe(onChange);
    this.unsubscribeSession = this.binding.session.subscribe(onChange);
    if (this.surfaceNodesFace !== undefined) {
      try {
        this.unsubscribeProjection = this.surfaceNodesFace.subscribe(onChange);
      } catch {
        this.unsubscribeProjection = undefined;
      }
    }
    this.refresh();
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;
    this.catchUpGeneration += 1;
    this.catchUpRunning = false;
    this.unsubscribeEvent?.();
    this.unsubscribeEvent = undefined;
    this.unsubscribeSession?.();
    this.unsubscribeSession = undefined;
    this.unsubscribeProjection?.();
    this.unsubscribeProjection = undefined;
  }

  /** Load exactly one older history page for this Session, only on explicit user request. */
  async loadOlderOnce(): Promise<boolean> {
    return this.loadOlderOnceInternal('manual');
  }

  retryHistory(): void {
    void this.loadOlderOnce();
  }

  private readHostProjection(): HostSurfaceProjection | undefined {
    try {
      const value = this.surfaceNodesFace?.getSnapshot();
      if (Array.isArray(value)) {
        const nodes = value.filter((item): item is number => typeof item === 'number' && Number.isSafeInteger(item));
        return nodes.length === value.length ? { nodes, ctxRefs: {} } : undefined;
      }
      if (value !== null && typeof value === 'object' && Array.isArray((value as { nodes?: unknown }).nodes)) {
        const rawNodes = (value as { nodes: unknown[] }).nodes;
        const nodes = rawNodes.filter((item): item is number => typeof item === 'number' && Number.isSafeInteger(item));
        if (nodes.length !== rawNodes.length) return undefined;
        const ctxRefs: Record<string, string[]> = {};
        const rawRefs = (value as { ctxRefs?: unknown }).ctxRefs;
        if (rawRefs !== null && typeof rawRefs === 'object' && !Array.isArray(rawRefs)) {
          for (const [key, list] of Object.entries(rawRefs as Record<string, unknown>)) {
            if (!Array.isArray(list)) continue;
            const clean = list.filter((ref): ref is string => typeof ref === 'string').map((ref) => ref.trim());
            if (clean.some((ref) => ref !== '')) ctxRefs[key] = clean;
          }
        }
        const rawProtectedRounds = (value as { protectedRounds?: unknown }).protectedRounds;
        const protectedRounds = typeof rawProtectedRounds === 'number' && Number.isFinite(rawProtectedRounds) && rawProtectedRounds >= 0
          ? Math.floor(rawProtectedRounds)
          : undefined;
        return { nodes, ctxRefs, ...(protectedRounds === undefined ? {} : { protectedRounds }) };
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  private publish(): void {
    if (!this.mounted) return;
    this.store.set(buildSnapshot(this.binding, this.history, this.readHostProjection()));
  }

  private refresh(): void {
    if (!this.mounted) return;
    this.publish();
    this.maybeStartCatchUp();
  }

  private async loadOlderOnceInternal(action: string): Promise<boolean> {
    if (!this.mounted || this.loading) return false;
    const sessionSnap = this.binding.session.getSnapshot() ?? {};
    const windowSnap = this.binding.eventSource.getSnapshot() ?? {};
    if (sessionSnap.hasMore !== true && windowSnap.hasMore !== true) {
      this.history = { ...this.history, error: null, lastHistoryAction: action, lastHistoryAt: Date.now() };
      this.refresh();
      return false;
    }
    if (sessionSnap.loadingOlder === true || sessionSnap.historyLoadStatus === 'loading' || sessionSnap.historyLoadStatus === 'pendingConsumption') {
      return false;
    }
    this.loading = true;
    this.history = {
      ...this.history,
      loading: true,
      error: null,
      lastHistoryAction: action,
      lastHistoryAt: Date.now(),
    };
    this.refresh();
    const revisionBefore = windowSnap.revision;
    const countBefore = Array.isArray(windowSnap.entries) ? windowSnap.entries.length : 0;
    try {
      await this.binding.session.loadOlder();
    } catch (error) {
      this.loading = false;
      this.history = {
        ...this.history,
        loading: false,
        error: error instanceof Error ? error.message : String(error),
      };
      this.refresh();
      return false;
    }
    this.loading = false;
    const windowAfter = this.binding.eventSource.getSnapshot() ?? {};
    const countAfter = Array.isArray(windowAfter.entries) ? windowAfter.entries.length : 0;
    const progressed = windowAfter.revision !== revisionBefore || countAfter !== countBefore;
    const afterSession = this.binding.session.getSnapshot() ?? {};
    this.history = {
      ...this.history,
      loading: false,
      error: afterSession.historyLoadStatus === 'error' ? '加载更早历史失败，请重试' : null,
    };
    this.refresh();
    return progressed;
  }

  private maybeStartCatchUp(): void {
    if (!this.mounted || this.autoCatchUpStarted) return;
    const snapshot = this.store.getSnapshot();
    if (snapshot.surfaceOrderSource !== 'host-projection') return;
    // 投影可能先到空值/会话可能尚未打开：等有真实节点且窗口可读时再启动一次。
    if (snapshot.surfaceTotal === 0 || snapshot.observability.durableEvents === 0) return;
    const openState = this.binding.session.getSnapshot()?.openState;
    if (openState !== undefined && openState !== 'open') return;
    this.autoCatchUpStarted = true;
    if (snapshot.surfaceMissingSeqs.length === 0) {
      this.history = { ...this.history, catchUpStatus: 'complete', catchUpPages: 0 };
      this.publish();
      return;
    }
    if (!snapshot.observability.windowHasMore) {
      this.history = { ...this.history, catchUpStatus: 'complete', catchUpPages: 0 };
      this.publish();
      return;
    }
    void this.runCatchUp(this.catchUpGeneration);
  }

  private async runCatchUp(generation: number): Promise<void> {
    if (this.catchUpRunning) return;
    this.catchUpRunning = true;
    this.history = { ...this.history, catchUpStatus: 'running', catchUpPages: 0 };
    this.publish();
    try {
      for (let page = 0; page < AUTO_CATCHUP_PAGE_LIMIT; page += 1) {
        if (!this.mounted || generation !== this.catchUpGeneration) return;
        const current = this.store.getSnapshot();
        if (current.surfaceMissingSeqs.length === 0 || !current.observability.windowHasMore) break;
        const progressed = await this.loadOlderOnceInternal('auto-catchup-surface');
        if (!this.mounted || generation !== this.catchUpGeneration) return;
        if (progressed) this.history = { ...this.history, catchUpPages: this.history.catchUpPages + 1 };
        const after = this.store.getSnapshot();
        if (after.surfaceMissingSeqs.length === 0) break;
        if (!progressed) break;
      }
    } finally {
      if (generation === this.catchUpGeneration && this.mounted) {
        this.catchUpRunning = false;
        const final = this.store.getSnapshot();
        let status: ModelHistoryState['catchUpStatus'];
        if (final.surfaceMissingSeqs.length === 0) status = 'complete';
        else if (this.history.catchUpPages >= AUTO_CATCHUP_PAGE_LIMIT && final.observability.windowHasMore) status = 'capped';
        else status = 'idle';
        this.history = { ...this.history, catchUpStatus: status };
        this.publish();
      }
    }
  }
}
