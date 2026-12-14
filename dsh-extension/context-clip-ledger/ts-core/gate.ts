// ts-core/gate.ts —— 剪报闸门（纯函数）
//
// 决策顺序（规格 §3.2 / 终版实施引导 §5.2）：
//   0. I4 硬不变量：输入 + 输出预留 > 窗口；本回合未兜底过 → force，否则 reject。
//   1. floor >= ceiling → nudge_rebase（整本重编）。
//   2. total > compactAt 且本 epoch 尚未 compact → nudge_compact（成批装订）。
//   3. floor < ceiling 且自上次 clip 后增长 >= minGrowth → nudge_clip（日常减速）。
//   4. 否则 pass。
//
// 这里只做判定，不改会话。token 数一律由调用方从宿主 tokenMeter 与 native 计数取得。

import { CONFIG, resolveThreshold, envNumber } from "./config.ts";
import {
  protectedStartPosition,
  type SurfaceSnapshot,
} from "./surface-plan.ts";

export type GateAction =
  | "pass"
  | "force"
  | "reject"
  | "nudge_compact"
  | "nudge_clip"
  | "nudge_rebase";

export interface GatePolicy {
  readonly compactAt: number;
  readonly ceiling: number;
  readonly forceAt: number;
  readonly rejectAt: number;
  readonly baseMark: number;
  readonly minGrowth: number;
}

export interface GateInput {
  readonly totalTokens: number;
  readonly floorTokens: number;
  readonly window: number;
  readonly reservedOutput: number;
  readonly compactedAtEpoch: number;
  readonly rebaseEpoch: number;
  readonly lastClipTotal: number;
  readonly forceAttempted: boolean;
  readonly hasRawRange: boolean;
  readonly hasRebaseRange: boolean;
  readonly policy: GatePolicy;
}

export interface GateDecision {
  readonly action: GateAction;
  readonly reason: string;
}

/** 从窗口解析全部绝对阈值；运行时只读这一份。 */
function envThreshold(name: string, window: number, fallback: number): number {
  const percent = envNumber(name);
  return percent !== null ? Math.floor((window * percent) / 100) : fallback;
}

export function resolveGatePolicy(window: number): GatePolicy {
  return {
    compactAt: envThreshold(
      "CLIP_LEDGER_COMPACT_PERCENT",
      window,
      resolveThreshold(CONFIG.thresholds.compact, window),
    ),
    ceiling: envThreshold(
      "CLIP_LEDGER_CEILING_PERCENT",
      window,
      resolveThreshold(CONFIG.thresholds.clip, window),
    ),
    forceAt: envThreshold(
      "CLIP_LEDGER_FORCE_PERCENT",
      window,
      resolveThreshold(CONFIG.thresholds.force, window),
    ),
    rejectAt: envThreshold(
      "CLIP_LEDGER_REJECT_PERCENT",
      window,
      resolveThreshold(CONFIG.thresholds.reject, window),
    ),
    baseMark: envThreshold(
      "CLIP_LEDGER_BASE_MARK_PERCENT",
      window,
      Math.floor(window * CONFIG.compaction.baseMark),
    ),
    minGrowth: envNumber("CLIP_LEDGER_MIN_GROWTH") ?? CONFIG.compaction.minGrowth,
  };
}

/**
 * Floor = 不可压缩底座：system + 活跃剪报页 + 保护区 tail + fixed overhead。
 * 它就是 rebase 的触发依据（底座顶到 ceiling 时只能整本重编）。
 */
export function computeFloorTokens(
  snapshot: SurfaceSnapshot,
  protectedRounds: number,
): number {
  const nodes = snapshot.nodes;
  if (nodes.length === 0) return snapshot.overheadTokens;
  const protectedStart = protectedStartPosition(nodes, protectedRounds);
  let floor = snapshot.overheadTokens;
  for (const node of nodes) {
    if (node.isSystem || node.isCheckpoint || node.position >= protectedStart) {
      floor += Math.max(0, node.tokens);
    }
  }
  return floor;
}

export function decideGate(input: GateInput): GateDecision {
  if (input.window <= 0) {
    return { action: "pass", reason: "context_window_unknown" };
  }

  const hardInvariant = input.totalTokens + input.reservedOutput > input.window;
  if (hardInvariant) {
    return input.forceAttempted
      ? { action: "reject", reason: "hard_budget_exceeded_after_force" }
      : { action: "force", reason: "hard_budget_exceeded" };
  }

  if (input.totalTokens >= input.policy.rejectAt) {
    return input.forceAttempted
      ? { action: "reject", reason: "reject_threshold_after_force" }
      : { action: "force", reason: "reject_threshold" };
  }

  if (input.totalTokens >= input.policy.forceAt) {
    return input.forceAttempted
      ? { action: "reject", reason: "force_unsatisfied" }
      : { action: "force", reason: "force_threshold" };
  }

  if (input.floorTokens >= input.policy.ceiling) {
    return input.hasRebaseRange
      ? { action: "nudge_rebase", reason: "floor_at_ceiling" }
      : { action: "pass", reason: "floor_at_ceiling_without_range" };
  }

  if (
    input.totalTokens > input.policy.compactAt &&
    input.compactedAtEpoch < input.rebaseEpoch
  ) {
    if (input.hasRawRange) return { action: "nudge_compact", reason: "compact_threshold" };
    return { action: "pass", reason: "compact_threshold_without_range" };
  }

  if (
    input.floorTokens < input.policy.ceiling &&
    input.totalTokens - input.lastClipTotal >= input.policy.minGrowth
  ) {
    if (input.hasRawRange) return { action: "nudge_clip", reason: "growth_threshold" };
    return { action: "pass", reason: "growth_threshold_without_range" };
  }

  return { action: "pass", reason: "within_policy" };
}

/** 给日志/测试用的当前策略快照。 */
export function describePolicy(policy: GatePolicy): string {
  return [
    `compactAt=${policy.compactAt}`,
    `ceiling=${policy.ceiling}`,
    `forceAt=${policy.forceAt}`,
    `rejectAt=${policy.rejectAt}`,
    `baseMark=${policy.baseMark}`,
    `minGrowth=${policy.minGrowth}`,
  ].join(" ");
}


