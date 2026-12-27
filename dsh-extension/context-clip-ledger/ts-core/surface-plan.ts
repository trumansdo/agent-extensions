// ts-core/surface-plan.ts —— 剪报版面规划与覆盖校验（Host 无关纯函数）
//
// 输入是宿主当前 surface 的只读快照。所有边界用 surface 位置判断，
// 绝不用 seq 数值大小判断：替换会把新的高 seq 页面放回旧位置。
//
// 本模块只描述"怎么排桌面、怎么验格子"，不直接改会话，也不做 token 估算。
// token 值由宿主 tokenMeter 提供（route 价与 heuristic 价分开）。

export type ClipKind = "clip" | "rebase" | "force";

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
  /** skill 工具结果/技能原文：不参与压缩。 */
  readonly isSkill: boolean;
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

/** 模型可见范围文案：只接收已经解析好的规范 ref。 */
export function rangeLabel(startRef: string, endRef: string): string {
  return `${startRef}–${endRef}`;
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

/** baseMark 头部保护区的右边界：第一条让累计 token 达到/越过 baseMark 的节点。
 * 无 baseMark 时退回第一条可编辑节点。
 */
export function baseMarkStartPosition(
  nodes: readonly SurfaceNodeInfo[],
  baseMarkTokens: number,
): number {
  const head = firstEditablePosition(nodes);
  if (baseMarkTokens <= 0 || head >= nodes.length) return head;
  return Math.max(head, baseMarkEndPosition(nodes, baseMarkTokens));
}

/**
 * 选择可做 clip 的原始区间：有活跃剪报页链时紧跟链尾；
 * 无链时 c1 从 baseMark 边界开始（头部 raw 保留），终点在保护区之前，
 * 并吸附到工具配对平衡边界。
 * 链尾优先于 baseMark：否则 rebase/force 压缩前缀后 baseMark 可能越过链尾，
 * 新剪报会跳过链尾到 baseMark 之间的 raw，在检查点链中间留下永久断点。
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

  const chainEnd = checkpointChainEndPosition(nodes);
  const startIdx = chainEnd >= 0
    ? chainEnd + 1
    : options.ignoreBaseMark
      ? head
      : baseMarkStartPosition(nodes, options.baseMarkTokens);
  const endIdx = protectedStart - 1;
  return adjustBalancedRange(nodes, startIdx, endIdx);
}

/**
 * 选择 rebase 区间：默认从第一条可编辑节点（system 之后）到保护区前，包含旧剪报页。
 * 传入 baseMarkTokens > 0 时保留 baseMark 头部原文，从 baseMark 边界开始。
 */
export function selectRebaseRange(
  snapshot: SurfaceSnapshot,
  protectedRounds: number,
  baseMarkTokens = 0,
): IndexedRange | null {
  const nodes = snapshot.nodes;
  if (nodes.length === 0) return null;
  const head = firstEditablePosition(nodes);
  const start = baseMarkTokens > 0 ? baseMarkStartPosition(nodes, baseMarkTokens) : head;
  const protectedStart = protectedStartPosition(nodes, protectedRounds);
  if (protectedStart <= start) return null;
  return adjustBalancedRange(nodes, start, protectedStart - 1);
}

/**
 * 按 granularity 把原始区间切成若干格；切点只落在工具配对平衡的位置。
 * 页 ref 由引擎在真正落页时从会话前缀计数器分配，规划器不碰 seq 编号。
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
  let segHasCompressible = false;

  for (let i = range.startIdx; i <= effectiveEnd; i += 1) {
    const node = nodes[i];
    if (!node) continue;
    segTokens += Math.max(0, node.tokens);
    if (!node.isSkill) segHasCompressible = true;
    const last = i === effectiveEnd;
    // 纯技能原文段不可压缩：继续并入后续非技能节点；若整段只有技能原文则不落页。
    const canClose = last || (segTokens >= granularity && node.balancedAfter && segHasCompressible && !node.isSkill);
    if (!canClose) continue;
    const first = nodes[segStart];
    if (first && segHasCompressible) {
      segments.push({
        startSeq: first.seq,
        endSeq: node.seq,
        startIdx: segStart,
        endIdx: i,
        tokens: segTokens,
      });
    }
    segStart = i + 1;
    segTokens = 0;
    segHasCompressible = false;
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
    },
    segments,
    tokens: segments.reduce((sum, seg) => sum + seg.tokens, 0),
  };
}

/**
 * 校验边界兜底 ctx_rebase 提交的分段区间（正常路径不调用模型）：
 *   - 必须精确覆盖 range，不能有空洞、重叠或越界
 *   - 每个边界必须工具配对平衡，不能切开头或尾
 *   - clip 不能把已有剪报页再当原始页覆盖（rebase 才允许）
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

/** 剪报页 ref 只从 `<ctx ref="...">` 读取；不认 `[剪报 ref]`，也不用事件 seq 兜底。 */
export function parseCheckpointRefFromText(text: string): string | null {
  const match = /<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))/u.exec(text);
  const ref = (match?.[1] ?? match?.[2] ?? "").trim();
  return ref === "" ? null : ref;
}

export function classifyCheckpointRef(ref: string): { kind: ClipKind; epoch: number | null } {
  const rebase = /^R(\d+)(?:-\d+)?$/u.exec(ref);
  if (rebase) {
    return { kind: "rebase", epoch: Number(rebase[1]) };
  }
  if (ref.startsWith("fc")) return { kind: "force", epoch: null };
  return { kind: "clip", epoch: null };
}

/** 预投影一条即将入 surface 的 user 消息（pre-step 门控规划与自动执行保持保护区一致）。 */
export interface IncomingNodeProjection {
  readonly role: string;
  readonly sourceKind: string;
  readonly isNudge: boolean;
  readonly isSkill?: boolean;
  readonly tokens: number;
  readonly heuristicTokens: number;
}

/**
 * 把本轮 claimed 但尚未 append 的消息投影到 surface 尾部。
 *
 * pre-step 里门控规划必须看到本轮用户消息：它入 surface 后保护区会整体后移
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
      isSkill: item.isSkill === true,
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



