// ts-core/config.ts —— 剪报参数权威来源（阈值 / 保护区 / 力度 / 分词版本）
//
// 所有魔法数字集中在这里；Rust EngineConfig 由 buildEngineConfigJson() 生成。
// 运行时阈值按窗口解析成绝对 token，闸门只读解析后的数字。

export interface Threshold {
  /** 绝对 token 数；0 表示只用百分比。 */
  absolute: number;
  /** 占有效窗口百分比；0 表示只用绝对值。 */
  percent: number;
}

/** 阈值解析：取绝对值与百分比中先触及者。 */
export function resolveThreshold(threshold: Threshold, effectiveWindow: number): number {
  const byPercent =
    threshold.percent > 0 ? Math.floor((effectiveWindow * threshold.percent) / 100) : Infinity;
  const byAbsolute = threshold.absolute > 0 ? threshold.absolute : Infinity;
  return Math.min(byAbsolute, byPercent);
}

export interface RuntimeThresholds {
  compact: Threshold;
  clip: Threshold;
  rebase: Threshold;
  force: Threshold;
  reject: Threshold;
}

export interface RuntimeProtection {
  recentRounds: number;
  visibleOutputFloor: number;
  reasoningReserve: number;
  recallDefaultTokens: number;
}

export interface RuntimeCompaction {
  baseMark: number;
  minGrowth: number;
  granularity: number;
  maxClipRounds: number;
  minSegmentTokens: number;
  /** rebase 时是否保留 baseMark 之前的头部原文（默认 false，rebase 可覆盖基础区） */
  preserveBaseMarkOnRebase: boolean;
}

export interface RuntimeRatios {
  compact: number;
  clip: number;
  rebase: number;
  force: number;
}

export interface RuntimeTokenizer {
  version: string;
}

export interface RuntimeBoundary {
  /** 仅在确定性 rebase 到达压缩上限时，允许一次模型边界兜底。 */
  modelFallback: boolean;
}

/** 一份完整的运行时配置；生产由 config.yml 加载并校验，CONFIG 为同值兜底。 */
export interface RuntimeConfig {
  thresholds: RuntimeThresholds;
  protection: RuntimeProtection;
  compaction: RuntimeCompaction;
  ratios: RuntimeRatios;
  tokenizer: RuntimeTokenizer;
  boundary: RuntimeBoundary;
}
export const CONFIG: RuntimeConfig = {
  thresholds: {
    /** Total > compactAt 且本 epoch 未 compact → 自动 compact（40%） */
    compact: { absolute: 400_000, percent: 40 } as Threshold,
    /** Floor >= ceiling → 自动 rebase；同时是剪报册厚度上限（70%） */
    clip: { absolute: 700_000, percent: 70 } as Threshold,
    /** 兼容别名 */
    rebase: { absolute: 700_000, percent: 70 } as Threshold,
    /** 达到 force → 插件强制收桌（85%） */
    force: { absolute: 850_000, percent: 85 } as Threshold,
    /** 强制收桌后仍达到 reject → 拒绝发送（95%） */
    reject: { absolute: 950_000, percent: 95 } as Threshold,
  },

  protection: {
    /** 最近 N 轮原文不参与任何剪报（force 仍不碰它们） */
    recentRounds: 3,
    /** 可见输出下限（Rust 容量端口使用） */
    visibleOutputFloor: 1_000,
    /** 给模型思考/推理预留的 token（I4） */
    reasoningReserve: 4_096,
    /** ctx_recall 未显式给预算时的默认值 */
    recallDefaultTokens: 2_000,
  },

  compaction: {
    /** 基础区边界（窗口比例）：头部原文保护区右边界，c1 从这里开始 */
    baseMark: 0.2,
    /** clip 增长门限（绝对 token） */
    minGrowth: 30_000,
    /** 检查点粒度（绝对 token，按它切格） */
    granularity: 50_000,
    /** 单次 clip 最大覆盖轮数 */
    maxClipRounds: 13,
    /** 单格最小 token 数：低于它的大概率摘要框定开销 >= 原文，禁止成格 */
    minSegmentTokens: 256,
    /** rebase 是否保留 baseMark 头部原文；默认 false */
    preserveBaseMarkOnRebase: false,
  },

  /** 压缩力度（原文 token / 摘要 token），断言 compact < clip < rebase */
  ratios: {
    compact: 3,
    clip: 6,
    rebase: 16,
    force: 4,
  },

  tokenizer: {
    /** tiktoken 版本；进入 Rust 缓存键 */
    version: "5.9.0",
  },

  boundary: {
    /** 常规 compact/clip/rebase 零模型；仅 rebase 压到上限时允许一次模型兜底 */
    modelFallback: true,
  },
};

export type Config = RuntimeConfig;

export function envNumber(name: string): number | null {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export interface ConfigInvariantViolation {
  code: string;
  message: string;
}

/** 校验参数关系；空数组表示通过。 */
export function checkConfigInvariants(cfg: RuntimeConfig = CONFIG): ConfigInvariantViolation[] {
  const violations: ConfigInvariantViolation[] = [];
  const push = (code: string, message: string): void => {
    violations.push({ code, message });
  };

  const baseMarkPct = cfg.compaction.baseMark * 100;
  const compactPct = cfg.thresholds.compact.percent;
  const ceilingPct = cfg.thresholds.clip.percent;
  const forcePct = cfg.thresholds.force.percent;
  const rejectPct = cfg.thresholds.reject.percent;

  if (!(baseMarkPct > 0)) push("base_mark_nonpositive", `baseMark 必须 > 0，当前 ${baseMarkPct}%`);
  // 阈值可以只写 absolute（percent=0），也可以只写 percent；只在相邻阈值都有 percent 时比较比例关系。
  if (compactPct > 0 && !(baseMarkPct < compactPct)) {
    push("base_mark_ge_compact", `baseMark(${baseMarkPct}%) 必须 < compactAt(${compactPct}%)`);
  }
  if (compactPct > 0 && ceilingPct > 0 && !(compactPct < ceilingPct)) {
    push("compact_ge_ceiling", `compactAt(${compactPct}%) 必须 < ceiling(${ceilingPct}%)`);
  }
  if (ceilingPct > 0 && forcePct > 0 && !(ceilingPct < forcePct)) {
    push("ceiling_ge_force", `ceiling(${ceilingPct}%) 必须 < force(${forcePct}%)`);
  }
  if (forcePct > 0 && rejectPct > 0 && !(forcePct < rejectPct)) {
    push("force_ge_reject", `force(${forcePct}%) 必须 < reject(${rejectPct}%)`);
  }
  if (rejectPct > 0 && !(rejectPct < 100)) {
    push("reject_ge_100", `reject(${rejectPct}%) 必须 < 100%`);
  }

  // 纯绝对值阈值（percent=0）时也要保证顺序，避免 *_TOKENS 把阈值倒置。
  const cAbs = cfg.thresholds.compact.absolute;
  const lAbs = cfg.thresholds.clip.absolute;
  const fAbs = cfg.thresholds.force.absolute;
  const rAbs = cfg.thresholds.reject.absolute;
  if (compactPct === 0 && ceilingPct === 0 && cAbs > 0 && lAbs > 0 && !(cAbs < lAbs)) {
    push("compact_ge_ceiling_absolute", `compactAt(${cAbs}) 必须 < ceiling(${lAbs})`);
  }
  if (ceilingPct === 0 && forcePct === 0 && lAbs > 0 && fAbs > 0 && !(lAbs < fAbs)) {
    push("ceiling_ge_force_absolute", `ceiling(${lAbs}) 必须 < force(${fAbs})`);
  }
  if (forcePct === 0 && rejectPct === 0 && fAbs > 0 && rAbs > 0 && !(fAbs < rAbs)) {
    push("force_ge_reject_absolute", `force(${fAbs}) 必须 < reject(${rAbs})`);
  }

  const { compact: rc, clip: rl, rebase: rr } = cfg.ratios;
  if (!(rc > 1)) push("compact_ratio_lte_1", `ratios.compact 必须 > 1，当前 ${rc}`);
  if (!(rc < rl)) push("compact_ratio_ge_clip", `ratios.compact(${rc}) 必须 < ratios.clip(${rl})`);
  if (!(rl < rr)) push("clip_ratio_ge_rebase", `ratios.clip(${rl}) 必须 < ratios.rebase(${rr})`);
  if (!(cfg.ratios.force > 1)) push("force_ratio_lte_1", "ratios.force 必须 > 1");

  if (!(cfg.compaction.minGrowth > 0)) {
    push("min_growth_nonpositive", "minGrowth 必须 > 0");
  }
  if (!(cfg.compaction.maxClipRounds >= 1)) {
    push("max_clip_rounds_lt_1", "maxClipRounds 必须 >= 1");
  }
  if (!(cfg.protection.recentRounds >= 1)) {
    push("protected_rounds_lt_1", "protection.recentRounds 必须 >= 1");
  }
  if (!(cfg.protection.visibleOutputFloor > 0)) {
    push("visible_floor_nonpositive", "visibleOutputFloor 必须 > 0");
  }
  if (compactPct > 0 && ceilingPct > 0 && !(ceilingPct - compactPct >= 10)) {
    push(
      "ceiling_compact_gap_too_small",
      `ceiling(${ceilingPct}%) - compactAt(${compactPct}%) 必须 >= 10%`,
    );
  }
  return violations;
}

export function assertConfigInvariants(cfg: RuntimeConfig = CONFIG): void {
  const violations = checkConfigInvariants(cfg);
  if (violations.length > 0) {
    const detail = violations.map((v) => `[${v.code}] ${v.message}`).join("; ");
    throw new Error(`config_invariant: ${detail}`);
  }
}

/** 生成 Rust EngineConfig JSON（字段 snake_case）。 */
export function buildEngineConfigJson(cfg: RuntimeConfig = CONFIG): string {
  const t = cfg.thresholds;
  return JSON.stringify({
    compact_threshold: t.compact.absolute,
    clip_threshold: t.clip.absolute,
    rebase_threshold: t.rebase.absolute,
    force_threshold: t.force.absolute,
    reject_threshold: t.reject.absolute,
    protected_recent_rounds: cfg.protection.recentRounds,
    visible_output_floor: cfg.protection.visibleOutputFloor,
    tokenizer_version: cfg.tokenizer.version,
    cp_granularity: cfg.compaction.granularity,
    max_clip_rounds: cfg.compaction.maxClipRounds,
  });
}



