// ts-core/config.ts —— 配置权威来源（所有魔法数字 + 五层覆盖链）
//
// 规则：
//   - 所有魔法数字必须出自此文件，grep 不到 CONFIG. 引用的数字视为违规
//   - as const 保证类型安全 + 不可变
//   - 初始化时一次性 resolveConfig(effectiveWindow)，运行时全用 ResolvedConfig
//   - 禁止在业务代码中调 resolveThreshold()

import { SessionStore } from "./session-store.ts";
import { getLogger } from "./logger.ts";

// ============================================================================
// 类型定义
// ============================================================================

/** 阈值定义——同时支持绝对数值和百分比。
 *  运行时取 min(absolute, effectiveWindow × percent%) 作为生效值。
 *  设 absolute=0 表示只用百分比，设 percent=0 表示只用绝对数值。 */
export interface Threshold {
  /** 绝对数值（tokens），0 表示不启用 */
  absolute: number;
  /** 百分比（% of effectiveWindow），0 表示不启用 */
  percent: number;
}

/** 将 Threshold 解析为绝对 token 数。
 *  仅在 resolveConfig() 中调用，业务代码禁止直接使用。 */
export function resolveThreshold(t: Threshold, effectiveWindow: number): number {
  const byPercent = t.percent > 0
    ? Math.floor(effectiveWindow * t.percent / 100)
    : Infinity;
  const byAbsolute = t.absolute > 0 ? t.absolute : Infinity;
  return Math.min(byAbsolute, byPercent);
}

/** 配置来源层级。 */
export type ConfigSource = "L0" | "L1" | "L2" | "L3" | "L4";

// ============================================================================
// 声明式配置（absolute + percent 双格式）
// ============================================================================

export const CONFIG = {
  // === 窗口阈值 ===
  // 每个阈值同时支持绝对数值（tokens）和百分比（% of effectiveWindow）。
  // 百分比在运行时按 effectiveWindow 解析为绝对数值，取两者中先触及者。
  // 默认值基于设计文档 §10 的 1M 窗口模拟数据推算。
  thresholds: {
    /** compactAt：Total 超过它且本 epoch 未 compact → ctx_compact
     *  绝对: 400K / 百分比: 40% of effectiveWindow */
    compact: { absolute: 400_000, percent: 40 } as Threshold,
    /** ceiling：clip 的目标上限，同时是 rebase 的 Floor 阈值
     *  绝对: 700K / 百分比: 70% of effectiveWindow
     *  注意：旧版本把这里叫 "clip 姿态锚点"，语义错误；规格 §5 定义 thresholds.clip = ceiling */
    clip: { absolute: 700_000, percent: 70 } as Threshold,
    /** 兼容别名：与 ceiling 同值，供只认识 rebase 字段的旧调用方使用 */
    rebase: { absolute: 700_000, percent: 70 } as Threshold,
    /** 强制压缩阈值——触及后路径 B 接管
     *  绝对: 850K（模拟中安全发送的最后窗口）
     *  百分比: 85% of 1M */
    force: { absolute: 850_000, percent: 85 } as Threshold,
    /** 拒绝阈值——超过此值拒绝发送
     *  绝对: 950K（预留 50K 给 max_tokens + reasoningReserve）
     *  百分比: 95% of 1M */
    reject: { absolute: 950_000, percent: 95 } as Threshold,
  },

  // === 迟滞（低于 阈值+迟滞 才退出当前状态） ===
  hysteresis: {
    compact: { absolute: 20_000, percent: 2 } as Threshold,
    clip:    { absolute: 30_000, percent: 3 } as Threshold,
    rebase:  { absolute: 40_000, percent: 4 } as Threshold,
  },

  // === 前缀分词缓存 ===
  cache: {
    /** 最大缓存会话数 */
    maxSessions: 64,
    /** 最大缓存条目数 */
    maxEntries: 4096,
    /** 最大缓存内存（MB），优先级高于条目数 */
    maxMemoryMb: 256,
  },

  // === 分词器 ===
  tokenizer: {
    /** 当前使用的 tiktoken 版本，升级时强制重算缓存 */
    version: "5.9.0",
  },

  // === 停滞检测 ===
  stall: {
    /** 滑动窗口大小（轮次） */
    windowSize: 5,
    /** token 变化阈值——窗口内变化低于此值视为停滞 */
    tokenDelta: 5_000,
  },

  // === 保护区 ===
  protection: {
    /** 最近 N 轮不参与压缩 */
    recentRounds: 3,
    /** 输出预算下限——低于此值先强制压缩再发送 */
    visibleOutputFloor: 1_000,
  },

  // === 密度校准 ===
  density: {
    /** 保留的最大样本数 */
    maxSamples: 500,
    /** CUSUM 检测阈值——累计偏差超过此比例触发系数更新 */
    cusumThreshold: 0.05,
    /** 初始密度系数（chars/token） */
    initialCoefficients: {
      zh: 1.9,
      en: 4.0,
      code: 3.0,
      mixed: 2.8,
    },
  },

  // === 压缩参数 ===
  compaction: {
    /** 基础区边界（窗口比例） */
    baseMark: 0.20,
    /** clip 增长门限（token 或轮次） */
    minGrowth: 30_000,
    /** 检查点粒度：每 N 原始 token 切 1 个检查点 */
    granularity: 50_000,
    /** 单次 ctx_clip 最大覆盖轮数 */
    maxClipRounds: 13,
    /** clip 的启动下界（比例）：低于它不注入 clip nudge，避免长上下文早期空转 */
    clipFloorRatio: 0.40,
  },

  // === 压缩力度（原始 token / 摘要 token，值越大压越狠） ===
  // 规格 §5 断言：compact < clip < rebase
  ratios: {
    compact: 3,
    clip: 6,
    rebase: 16,
    force: 4,
  },

  // === 内容存储 ===
  content: {
    /** 超过此字节数的内容存文件，SQLite 只存路径 */
    fileThreshold: 4_096,
  },

  // === 超时 ===
  timeout: {
    /** 取消协议——AbortSignal 触发后 Rust 任务停止时限（ms） */
    cancelMs: 200,
    /** 抽取式压缩时限（100 条消息区间，ms） */
    extractiveMs: 50,
  },

  // === 内存 ===
  memory: {
    /** Rust 侧内存硬上限（MB） */
    hardLimitMb: 512,
    /** 安全系数——24h 运行中不超过 hardLimit × ratio */
    safetyRatio: 1.2,
  },

  // === 路径 ===
  paths: {
    /** 数据根目录 */
    dataDir: (() => {
      const home = process.env.HOME || process.env.USERPROFILE || "/tmp";
      return `${home}/.agents/data`;
    })(),
    /** 日志根目录 */
    logDir: (() => {
      const home = process.env.HOME || process.env.USERPROFILE || "/tmp";
      return `${home}/.agents/logs/context-clip-ledger`;
    })(),
    /** SQLite 数据库文件名 */
    dbName: "clip_ledger.db",
  },

  // === 代码规范 ===
  style: {
    /** 单文件最大行数（不含测试/derive/getter） */
    maxFileLines: 300,
    /** 适配器文件最大行数 */
    maxAdapterLines: 150,
  },
} as const;

export type Config = typeof CONFIG;

// ============================================================================
// 预解析配置（运行时使用，所有阈值已是纯数字）
// ============================================================================

/** 运行时配置——所有阈值已预解析为绝对数值，代码中直接读数字。 */
export interface ResolvedConfig {
  thresholds: {
    compact: number;
    clip: number;
    rebase: number;
    force: number;
    reject: number;
  };
  hysteresis: {
    compact: number;
    clip: number;
    rebase: number;
  };
  cache: typeof CONFIG.cache;
  tokenizer: typeof CONFIG.tokenizer;
  stall: typeof CONFIG.stall;
  protection: typeof CONFIG.protection;
  density: typeof CONFIG.density;
  compaction: typeof CONFIG.compaction;
  ratios: typeof CONFIG.ratios;
  content: typeof CONFIG.content;
  timeout: typeof CONFIG.timeout;
  memory: typeof CONFIG.memory;
  paths: typeof CONFIG.paths;
  style: typeof CONFIG.style;
}

/** 一次性解析：effectiveWindow 传入，返回所有阈值已归一的 ResolvedConfig。
 *  调用方（PluginOrchestrator 初始化时）只调一次，后续全用 resolved。 */
export function resolveConfig(effectiveWindow: number): ResolvedConfig {
  const T = CONFIG.thresholds;
  const H = CONFIG.hysteresis;
  return {
    thresholds: {
      compact: resolveThreshold(T.compact, effectiveWindow),
      clip:    resolveThreshold(T.clip, effectiveWindow),
      rebase:  resolveThreshold(T.rebase, effectiveWindow),
      force:   resolveThreshold(T.force, effectiveWindow),
      reject:  resolveThreshold(T.reject, effectiveWindow),
    },
    hysteresis: {
      compact: resolveThreshold(H.compact, effectiveWindow),
      clip:    resolveThreshold(H.clip, effectiveWindow),
      rebase:  resolveThreshold(H.rebase, effectiveWindow),
    },
    cache: CONFIG.cache,
    tokenizer: CONFIG.tokenizer,
    stall: CONFIG.stall,
    protection: CONFIG.protection,
    density: CONFIG.density,
    compaction: CONFIG.compaction,
    ratios: CONFIG.ratios,
    content: CONFIG.content,
    timeout: CONFIG.timeout,
    memory: CONFIG.memory,
    paths: CONFIG.paths,
    style: CONFIG.style,
  };
}

// ============================================================================
// 五层配置覆盖链（L0–L4）
// ============================================================================

/**
 * 模型级配置——经 L0→L4 覆盖链解析后的会话配置。
 * 与上面的 ResolvedConfig 不同：ResolvedConfig 是"阈值已归一为数字"，
 * ModelConfig 是"模型参数已按优先级覆盖"。
 */
export interface ModelConfig {
  modelId: string;
  effectiveWindow: number;
  modelMaxOutput: number;
  reasoningReserve: number;
  visibleOutputFloor: number;
  nudgeThresholdPct: number;
  compactThresholdPct: number;
  rebaseThresholdPct: number;
  compactTargetTokens: number;
  rebaseTargetTokens: number;
  protectedRounds: number;
  compactWindowSize: number;
  source: Record<string, ConfigSource>;
}

/**
 * 默认配置（L0 全局默认）。
 */
const L0_DEFAULTS: Partial<ModelConfig> = {
  effectiveWindow: 200000,
  modelMaxOutput: 8192,
  reasoningReserve: 4096,
  visibleOutputFloor: 1024,
  nudgeThresholdPct: 60,
  compactThresholdPct: 70,
  rebaseThresholdPct: 78,
  compactTargetTokens: 50000,
  rebaseTargetTokens: 500000,
  protectedRounds: 3,
  compactWindowSize: 50,
};

/**
 * 模型族配置（L1）。
 */
const L1_MODEL_FAMILY: Record<string, Partial<ModelConfig>> = {
  deepseek: {
    effectiveWindow: 1000000,
    modelMaxOutput: 8192,
    reasoningReserve: 4096,
  },
  anthropic: {
    effectiveWindow: 200000,
    modelMaxOutput: 8192,
    reasoningReserve: 4096,
  },
  openai: {
    effectiveWindow: 128000,
    modelMaxOutput: 16384,
    reasoningReserve: 4096,
  },
};

/**
 * 模型 ID 配置（L2）。
 */
const L2_MODEL_ID: Record<string, Partial<ModelConfig>> = {
  "deepseek-chat": {
    effectiveWindow: 1000000,
    modelMaxOutput: 8192,
    reasoningReserve: 4096,
  },
  "deepseek-reasoner": {
    effectiveWindow: 1000000,
    modelMaxOutput: 8192,
    reasoningReserve: 16384,
  },
  "claude-sonnet-4-20250514": {
    effectiveWindow: 200000,
    modelMaxOutput: 8192,
    reasoningReserve: 4096,
  },
};

/**
 * ConfigResolver —— 五层配置覆盖链。
 *
 * L0: 全局默认
 * L1: 模型族（deepseek / anthropic / openai）
 * L2: 模型 ID（deepseek-chat / claude-sonnet-4-20250514）
 * L3: 会话级覆盖（用户手动设置，最高优先级）
 * L4: 运行时修正（插件自动调整，如窗口探测结果）
 */
export class ConfigResolver {
  private store: SessionStore;
  private log = getLogger();

  constructor(store: SessionStore) {
    this.store = store;
  }

  /**
   * 解析会话配置。
   */
  async resolve(sessionId: string): Promise<ModelConfig> {
    const session = await this.store.getSession(sessionId);
    const modelId = session?.modelId ?? "deepseek-chat";

    // L0 → L1 → L2 逐层覆盖
    const config: ModelConfig = {
      modelId,
      ...L0_DEFAULTS,
      source: {},
    } as ModelConfig;

    // 初始化 source 追踪
    for (const key of Object.keys(L0_DEFAULTS)) {
      config.source[key] = "L0";
    }

    // L1: 模型族
    const family = this.detectFamily(modelId);
    if (family && L1_MODEL_FAMILY[family]) {
      this.applyLayer(config, L1_MODEL_FAMILY[family], "L1");
    }

    // L2: 模型 ID
    if (L2_MODEL_ID[modelId]) {
      this.applyLayer(config, L2_MODEL_ID[modelId], "L2");
    }

    // L3: 会话级覆盖
    const sessionConfig = await this.store.getLatestConfig(sessionId);
    if (sessionConfig) {
      this.applyLayer(config, sessionConfig.configData as Partial<ModelConfig>, "L3");
    }

    this.log.debug("ConfigResolver", `配置解析: ${modelId}`, {
      sessionId,
      modelId,
      family,
      effectiveWindow: config.effectiveWindow,
      highestSource: this.highestSource(config),
    });

    return config;
  }

  /**
   * 检测模型族。
   */
  private detectFamily(modelId: string): string | null {
    const lower = modelId.toLowerCase();
    if (lower.includes("deepseek")) return "deepseek";
    if (lower.includes("claude") || lower.includes("anthropic")) return "anthropic";
    if (lower.includes("gpt") || lower.includes("openai") || lower.includes("o1") || lower.includes("o3")) return "openai";
    return null;
  }

  /**
   * 应用一层配置覆盖。
   */
  private applyLayer(
    config: ModelConfig,
    layer: Partial<ModelConfig>,
    source: ConfigSource,
  ): void {
    for (const [key, value] of Object.entries(layer)) {
      if (value !== undefined && key !== "source" && key !== "modelId") {
        (config as unknown as Record<string, unknown>)[key] = value;
        config.source[key] = source;
      }
    }
  }

  /** 获取最高优先级配置来源 */
  private highestSource(config: ModelConfig): string {
    const ranks: Record<ConfigSource, number> = { L0: 0, L1: 1, L2: 2, L3: 3, L4: 4 };
    let highest: ConfigSource = "L0";
    for (const src of Object.values(config.source)) {
      if (ranks[src] > ranks[highest]) highest = src;
    }
    return highest;
  }
}


// ============================================================================
// 环境变量覆盖（调参 / 回归实验用；不设置时完全走 CONFIG）
// ============================================================================

export function envNumber(name: string): number | null {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// ============================================================================
// 启动断言（规格 §8）
// ============================================================================

export interface ConfigInvariantViolation {
  code: string;
  message: string;
}

/**
 * 校验参数之间的关系。返回违规列表；空数组表示通过。
 * 与 assertConfigInvariants 分离，便于单测逐个构造违规场景。
 */
export function checkConfigInvariants(
  cfg: typeof CONFIG = CONFIG,
): ConfigInvariantViolation[] {
  const v: ConfigInvariantViolation[] = [];
  const push = (code: string, message: string) => v.push({ code, message });

  const b = cfg.compaction.baseMark * 100;
  const k = cfg.thresholds.compact.percent;
  const h = cfg.thresholds.clip.percent;

  if (!(b > 0)) push("base_mark_nonpositive", `baseMark 必须 > 0，当前 ${b}%`);
  if (!(b < k)) push("base_mark_ge_compact", `baseMark(${b}%) 必须 < compactAt(${k}%)`);
  if (!(k < h)) push("compact_ge_ceiling", `compactAt(${k}%) 必须 < ceiling(${h}%)`);
  if (!(h < 100)) push("ceiling_ge_100", `ceiling(${h}%) 必须 < 100%`);

  const { compact: rc, clip: rl, rebase: rr } = cfg.ratios;
  if (!(rc > 1)) push("compact_ratio_lte_1", `ratios.compact 必须 > 1，当前 ${rc}`);
  if (!(rc < rl)) push("compact_ratio_ge_clip", `ratios.compact(${rc}) 必须 < ratios.clip(${rl})`);
  if (!(rl < rr)) push("clip_ratio_ge_rebase", `ratios.clip(${rl}) 必须 < ratios.rebase(${rr})`);
  if (!(cfg.ratios.force > 1)) push("force_ratio_lte_1", `ratios.force 必须 > 1`);

  if (!(cfg.compaction.minGrowth > 0)) push("min_growth_nonpositive", "minGrowth 必须 > 0");
  if (!(cfg.compaction.maxClipRounds >= 1)) push("max_clip_rounds_lt_1", "maxClipRounds 必须 >= 1");
  if (!(cfg.protection.recentRounds >= 1)) push("protected_rounds_lt_1", "protection.recentRounds 必须 >= 1");
  if (!(cfg.protection.visibleOutputFloor > 0)) push("visible_floor_nonpositive", "visibleOutputFloor 必须 > 0");

  // rebase 后必须给下一个 compact 周期留出空间（规格 §2.3）
  if (!(h - k >= 10)) {
    push(
      "ceiling_compact_gap_too_small",
      `ceiling(${h}%) - compactAt(${k}%) 必须 >= 10%，否则 rebase 后立刻又触顶`,
    );
  }

  return v;
}

/** 启动时调用：不满足参数关系直接抛错，禁止带病启动。 */
export function assertConfigInvariants(cfg: typeof CONFIG = CONFIG): void {
  const violations = checkConfigInvariants(cfg);
  if (violations.length > 0) {
    const detail = violations.map((x) => `[${x.code}] ${x.message}`).join("; ");
    throw new Error(`config_invariant: ${detail}`);
  }
}
