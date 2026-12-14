// ts-core/surface-plan.ts —— 剪报版面规划与覆盖校验（Host 无关纯函数）
//
// 输入是宿主当前 surface 的只读快照。所有边界用 surface 位置判断，
// 绝不用 seq 数值大小判断：替换会把新的高 seq 页面放回旧位置。
//
// 本模块只描述"怎么排桌面、怎么验格子"，不直接改会话，也不做 token 估算。
// token 值由宿主 tokenMeter 提供（route 价与 heuristic 价分开）。

export type ClipKind = "clip" | "compact" | "rebase" | "force";

export interface SeqRange {
  readonly start: number;
  readonly end: number;
}

export interface CheckpointInfo {
  readonly ref: string;
  readonly kind: ClipKind;
  readonly rebaseEpoch: number | null;
  readonly shadowedRange: SeqRange;
  readonly shadowedSeqs: readonly number[];
  readonly shadowedTokenCount: number;
}

export interface SurfaceNodeInfo {
  readonly seq: number;
  readonly position: number;
  readonly role: string;
  readonly sourceKind: string;
  readonly isSystem: boolean;
  readonly isCheckpoint: boolean;
  readonly checkpoint: CheckpointInfo | null;
  readonly isNudge: boolean;
  /** 宿主 tokenMeter 的 route-priced token。 */
  readonly tokens: number;
  /** 宿主 tokenMeter 的固定启发式 token（compaction shadow price 协议）。 */
  readonly heuristicTokens: number;
  /** 该节点之前的切点是否工具配对平衡。 */
  readonly balancedBefore: boolean;
  /** 该节点之后的切点是否工具配对平衡。 */
  readonly balancedAfter: boolean;
}

export interface SurfaceSnapshot {
  readonly nodes: readonly SurfaceNodeInfo[];
  /** tokenMeter.measure().totalTokens：当前请求压力。 */
  readonly totalTokens: number;
  /** 所有 surface 节点的 route-priced 之和。 */
  readonly surfaceTokens: number;
  /** totalTokens 中非 surface 的固定开销（工具 schema、基线差）。 */
  readonly overheadTokens: number;
  /** 宿主路由声明的上下文窗口；未知时为 null。 */
  readonly window: number | null;
  /** 为输出/思考预留的 token（I4 用）。 */
  readonly reservedOutput: number;
}

export interface IndexedRange {
  readonly startIdx: number;
  readonly endIdx: number;
}

export interface ClipPlanSegment {
  readonly ref: string;
  readonly startSeq: number;
  readonly endSeq: number;
  readonly startIdx: number;
  readonly endIdx: number;
  readonly tokens: number;
}

export interface ClipPlan {
  readonly range: {
    readonly startSeq: number;
    readonly endSeq: number;
    readonly startRef: string;
    readonly endRef: string;
  };
  readonly segments: readonly ClipPlanSegment[];
  readonly tokens: number;
}

export interface RequestedSegment {
  readonly startSeq: number;
  readonly endSeq: number;
  readonly summary: string;
}

export interface ValidatedSegment extends RequestedSegment {
  readonly startIdx: number;
  readonly endIdx: number;
  readonly tokens: number;
}

export class RangeValidationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "SurfaceRangeError";
    this.code = code;
  }
}

export function modelRef(seq: number): string {
  return `m${seq}`;
}

export function rangeLabel(startSeq: number, endSeq: number): string {
  return `m${startSeq}–m${endSeq}`;
}

/** 解析模型传来的 m{N}；不合法返回 null。 */
export function parseModelRef(ref: unknown): number | null {
  if (typeof ref !== "string") return null;
  const match = /^m(\d+)$/.exec(ref.trim());
  if (!match) return null;
  const seq = Number(match[1]);
  return Number.isSafeInteger(seq) && seq >= 0 ? seq : null;
}

/** 判断一条消息是不是"新一轮"的起点（用于保护区计数）。 */
export function isRoundStart(node: SurfaceNodeInfo): boolean {
  if (node.role !== "user") return false;
  if (node.isCheckpoint || node.isNudge) return false;
  // DSH 的运行时上下文快照是宿主附加环境信息，不是用户的一轮。
  if (node.sourceKind === "runtime-context") return false;
  return true;
}

/** surface 上第一条可编辑节点：若 0 号节点是 system 头，永远保护。 */
export function firstEditablePosition(nodes: readonly SurfaceNodeInfo[]): number {
  return nodes[0]?.isSystem ? 1 : 0;
}

/**
 * 保护区起点（含）：最近 rounds 个轮次的第一条 user 消息位置。
 * 若轮次不足 rounds，返回第一条可编辑节点位置（表示全部都在保护区内）。
 */
export function protectedStartPosition(
  nodes: readonly SurfaceNodeInfo[],
  rounds: number,
): number {
  if (nodes.length === 0) return 0;
  const head = firstEditablePosition(nodes);
  if (rounds <= 0) return nodes.length;

  let seen = 0;
  for (let i = nodes.length - 1; i >= head; i -= 1) {
    const node = nodes[i];
    if (!node || !isRoundStart(node)) continue;
    seen += 1;
    if (seen >= rounds) return i;
  }
  return head;
}

/** baseMark 的末端位置：从第一条可编辑节点起累计 token 到 baseMark 预算。 */
export function baseMarkEndPosition(
  nodes: readonly SurfaceNodeInfo[],
  baseMarkTokens: number,
): number {
  const head = firstEditablePosition(nodes);
  if (baseMarkTokens <= 0 || head >= nodes.length) return head - 1;
  let accumulated = 0;
  for (let i = head; i < nodes.length; i += 1) {
    accumulated += Math.max(0, nodes[i]?.tokens ?? 0);
    if (accumulated >= baseMarkTokens) return i;
  }
  return nodes.length - 1;
}

/** 当前 surface 上最后一个活跃剪报页的位置；没有则 -1。 */
export function checkpointChainEndPosition(nodes: readonly SurfaceNodeInfo[]): number {
  let end = -1;
  for (const node of nodes) {
    if (node.isCheckpoint) end = Math.max(end, node.position);
  }
  return end;
}

export function adjustBalancedRange(
  nodes: readonly SurfaceNodeInfo[],
  startIdx: number,
  endIdx: number,
): IndexedRange | null {
  let start = Math.max(0, startIdx);
  let end = Math.min(nodes.length - 1, endIdx);
  while (start <= end && !nodes[start]?.balancedBefore) start += 1;
  while (end >= start && !nodes[end]?.balancedAfter) end -= 1;
  return start <= end ? { startIdx: start, endIdx: end } : null;
}

export interface RawRangeOptions {
  readonly protectedRounds: number;
  readonly baseMarkTokens: number;
  /** force/overflow 时允许越过 baseMark，但仍不碰保护区与 system 头。 */
  readonly ignoreBaseMark?: boolean;
}

/**
 * 选择可做 clip/compact 的原始区间：链尾之后、baseMark 之后、保护区之前，
 * 并吸附到工具配对平衡边界。不会包含已有剪报页。
 */
export function selectRawRange(
  snapshot: SurfaceSnapshot,
  options: RawRangeOptions,
): IndexedRange | null {
  const nodes = snapshot.nodes;
  if (nodes.length === 0) return null;
  const head = firstEditablePosition(nodes);
  const protectedStart = protectedStartPosition(nodes, options.protectedRounds);
  if (protectedStart <= head) return null;

  const baseEnd = options.ignoreBaseMark
    ? head - 1
    : baseMarkEndPosition(nodes, options.baseMarkTokens);
  const chainEnd = checkpointChainEndPosition(nodes);
  const frontier = Math.max(head - 1, baseEnd, chainEnd);
  const startIdx = Math.max(head, frontier + 1);
  const endIdx = protectedStart - 1;
  return adjustBalancedRange(nodes, startIdx, endIdx);
}

/**
 * 选择 rebase 区间：第一条可编辑节点到保护区前，包含旧剪报页。
 */
export function selectRebaseRange(
  snapshot: SurfaceSnapshot,
  protectedRounds: number,
): IndexedRange | null {
  const nodes = snapshot.nodes;
  if (nodes.length === 0) return null;
  const head = firstEditablePosition(nodes);
  const protectedStart = protectedStartPosition(nodes, protectedRounds);
  if (protectedStart <= head) return null;
  return adjustBalancedRange(nodes, head, protectedStart - 1);
}

/**
 * 按 granularity 把原始区间切成若干格；切点只落在工具配对平衡的位置。
 * ref 由插件按起点 seq 确定性分配：c{startSeq}，跨重启稳定。
 */
export function planClipLayout(
  snapshot: SurfaceSnapshot,
  range: IndexedRange,
  granularityTokens: number,
  minSegmentTokens = 0,
  maxRounds = 0,
): ClipPlan | null {
  const nodes = snapshot.nodes;
  // 每格至少 minSegmentTokens：否则摘要框定开销本身就可能 >= 原格 token，
  // 模型无论写多短都会被收益自检拒绝（真实 headless 已复现 13 token 尾格）。
  const granularity = Math.max(1, granularityTokens, minSegmentTokens);
  let effectiveEnd = range.endIdx;
  if (maxRounds > 0) {
    let roundStarts = 0;
    let cutAt = -1;
    for (let i = range.startIdx; i <= range.endIdx; i += 1) {
      if (!isRoundStart(nodes[i]!)) continue;
      roundStarts += 1;
      if (roundStarts > maxRounds) {
        cutAt = i;
        break;
      }
    }
    if (cutAt >= 0) {
      effectiveEnd = cutAt - 1;
      while (effectiveEnd >= range.startIdx && !nodes[effectiveEnd]!.balancedAfter) {
        effectiveEnd -= 1;
      }
      if (effectiveEnd < range.startIdx) return null;
    }
  }
  const segments: ClipPlanSegment[] = [];
  let segStart = range.startIdx;
  let segTokens = 0;

  for (let i = range.startIdx; i <= effectiveEnd; i += 1) {
    const node = nodes[i];
    if (!node) continue;
    segTokens += Math.max(0, node.tokens);
    const last = i === effectiveEnd;
    const canClose = last || (segTokens >= granularity && node.balancedAfter);
    if (!canClose) continue;
    const first = nodes[segStart];
    if (first) {
      segments.push({
        ref: `c${first.seq}`,
        startSeq: first.seq,
        endSeq: node.seq,
        startIdx: segStart,
        endIdx: i,
        tokens: segTokens,
      });
    }
    segStart = i + 1;
    segTokens = 0;
  }

  if (segments.length === 0) return null;

  // 尾格不足最小可剪厚度：并入前一格，绝不生成"注定压缩失败"的孤格。
  for (let i = segments.length - 1; i >= 1; i -= 1) {
    const current = segments[i]!;
    if (current.tokens >= minSegmentTokens) continue;
    const previous = segments[i - 1]!;
    segments[i - 1] = {
      ...previous,
      endSeq: current.endSeq,
      endIdx: current.endIdx,
      tokens: previous.tokens + current.tokens,
    };
    segments.splice(i, 1);
  }
  if (segments.length === 1 && segments[0]!.tokens < minSegmentTokens) return null;

  const first = nodes[range.startIdx];
  const last = nodes[effectiveEnd];
  if (!first || !last) return null;
  return {
    range: {
      startSeq: first.seq,
      endSeq: last.seq,
      startRef: modelRef(first.seq),
      endRef: modelRef(last.seq),
    },
    segments,
    tokens: segments.reduce((sum, seg) => sum + seg.tokens, 0),
  };
}

/** 校验 ctx_clip 的格子回复：ref 集合必须与版面完全一致，一格不能少/多/重名/留空。 */
export function validateClipReply(
  plan: ClipPlan,
  reply: ReadonlyArray<{ ref?: unknown; summary?: unknown }>,
): Map<string, string> {
  const planRefs = plan.segments.map((seg) => seg.ref);
  const gotRefs: string[] = [];
  const summaries = new Map<string, string>();

  for (const item of reply) {
    const ref = typeof item.ref === "string" ? item.ref.trim() : "";
    if (!ref) throw new RangeValidationError("plan_mismatch", "剪报格缺少编号");
    if (gotRefs.includes(ref)) throw new RangeValidationError("plan_mismatch", `编号重复：${ref}`);
    gotRefs.push(ref);
    const summary = typeof item.summary === "string" ? item.summary.trim() : "";
    if (!summary) throw new RangeValidationError("plan_mismatch", `这一格还没写字：${ref}`);
    summaries.set(ref, summary);
  }

  const missing = planRefs.filter((ref) => !summaries.has(ref));
  if (missing.length > 0) {
    throw new RangeValidationError("incomplete_coverage", `少了这些格子：${missing.join(", ")}`);
  }
  const extra = gotRefs.filter((ref) => !planRefs.includes(ref));
  if (extra.length > 0) {
    throw new RangeValidationError("plan_mismatch", `多出不存在的格子：${extra.join(", ")}`);
  }
  return summaries;
}

/**
 * 校验模型/调用方给出的分段区间：
 *   - 必须精确覆盖 range，不能有空洞、重叠或越界
 *   - 每个边界必须工具配对平衡，不能切开头或尾
 *   - compact/clip 不能把已有剪报页再当原始页覆盖（rebase 才允许）
 */
export function validateSegmentCoverage(
  snapshot: SurfaceSnapshot,
  range: IndexedRange,
  requested: readonly RequestedSegment[],
  kind: Exclude<ClipKind, "clip">,
): ValidatedSegment[] {
  if (requested.length === 0) {
    throw new RangeValidationError("invalid_range", "没有任何剪报分段");
  }
  const nodes = snapshot.nodes;
  const parsed: ValidatedSegment[] = [];

  for (const item of requested) {
    const summary = typeof item.summary === "string" ? item.summary.trim() : "";
    if (!summary) throw new RangeValidationError("invalid_range", "分段摘要不能为空");
    const startIdx = nodes.findIndex((node) => node.seq === item.startSeq);
    const endIdx = nodes.findIndex((node) => node.seq === item.endSeq);
    if (startIdx === -1 || endIdx === -1) {
      throw new RangeValidationError("archived_ref", "指定的历史页已经不在桌面上");
    }
    if (startIdx > endIdx) {
      throw new RangeValidationError("invalid_range", "分段起点在终点之后");
    }
    if (!nodes[startIdx]?.balancedBefore || !nodes[endIdx]?.balancedAfter) {
      throw new RangeValidationError("invalid_range", "分段边界会切开工具调用与结果");
    }
    if (startIdx === 0 && nodes[0]?.isSystem) {
      throw new RangeValidationError("invalid_range", "不能剪掉报头");
    }
    const tokens = nodes
      .slice(startIdx, endIdx + 1)
      .reduce((sum, node) => sum + Math.max(0, node.tokens), 0);
    parsed.push({
      startSeq: item.startSeq,
      endSeq: item.endSeq,
      summary,
      startIdx,
      endIdx,
      tokens,
    });
  }

  parsed.sort((a, b) => a.startIdx - b.startIdx);
  if (parsed[0]?.startIdx !== range.startIdx) {
    throw new RangeValidationError(
      "invalid_range",
      "分段必须从插件指定的最早一期开始",
    );
  }
  if (parsed[parsed.length - 1]?.endIdx !== range.endIdx) {
    throw new RangeValidationError(
      "invalid_range",
      "分段必须覆盖到插件指定的最后一期",
    );
  }
  for (let i = 0; i < parsed.length; i += 1) {
    const current = parsed[i]!;
    if (i > 0) {
      const previous = parsed[i - 1]!;
      if (current.startIdx !== previous.endIdx + 1) {
        throw new RangeValidationError("invalid_range", "分段之间有空洞或重叠");
      }
    }
    if (kind !== "rebase") {
      for (let p = current.startIdx; p <= current.endIdx; p += 1) {
        if (nodes[p]?.isCheckpoint) {
          throw new RangeValidationError(
            "archived_ref",
            "这一段里有已经装订好的剪报页，只能整本重编",
          );
        }
      }
    }
  }
  return parsed;
}

/** 从剪报页首个文本块里的 `[剪报 ref]` 读回插件分配的 ref。 */
export function parseCheckpointRefFromText(text: string): string | null {
  const match = /^\s*\[剪报\s+([^\]\s]+)\]/u.exec(text);
  return match?.[1] ?? null;
}

export function classifyCheckpointRef(ref: string): { kind: ClipKind; epoch: number | null } {
  const rebase = /^R(\d+)(?:-\d+)?$/u.exec(ref);
  if (rebase) {
    return { kind: "rebase", epoch: Number(rebase[1]) };
  }
  if (ref.startsWith("seg")) return { kind: "compact", epoch: null };
  if (ref.startsWith("fc")) return { kind: "force", epoch: null };
  return { kind: "clip", epoch: null };
}

/** 预投影一条即将入 surface 的 user 消息（pre-step nudge 规划与工具执行时保持一致）。 */
export interface IncomingNodeProjection {
  readonly role: string;
  readonly sourceKind: string;
  readonly isNudge: boolean;
  readonly tokens: number;
  readonly heuristicTokens: number;
}

/**
 * 把本轮 claimed 但尚未 append 的消息投影到 surface 尾部。
 *
 * pre-step 里 nudge 规划必须看到本轮用户消息：它入 surface 后保护区会整体后移
 * 一轮；不投影就会让 nudge 给出的区间/ref 在模型调工具时立刻失效。
 */
export function appendProjectedNodes(
  snapshot: SurfaceSnapshot,
  incoming: readonly IncomingNodeProjection[],
): SurfaceSnapshot {
  if (incoming.length === 0) return snapshot;
  const nodes = [...snapshot.nodes];
  let addedTokens = 0;
  for (const item of incoming) {
    const position = nodes.length;
    nodes.push({
      // 合成 seq 仅用于规划位置；保护区内不会被当作真实 ref 暴露。
      seq: -1 - position,
      position,
      role: item.role,
      sourceKind: item.sourceKind,
      isSystem: item.role === "system",
      isCheckpoint: false,
      checkpoint: null,
      isNudge: item.isNudge,
      tokens: item.tokens,
      heuristicTokens: item.heuristicTokens,
      balancedBefore: true,
      balancedAfter: true,
    });
    addedTokens += Math.max(0, item.tokens);
  }
  return {
    ...snapshot,
    nodes,
    totalTokens: snapshot.totalTokens + addedTokens,
    surfaceTokens: snapshot.surfaceTokens + addedTokens,
  };
}



