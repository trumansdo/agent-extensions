// ts-dsh/config-file.ts —— 独立配置文件 config.yml 的加载、校验与覆盖合并
//
// 默认读取包根目录 config.yml；优先级（高 → 低）：
//   环境变量 CLIP_LEDGER_* > Cordis 插件 config（profile 覆盖）> config.yml
//
// Cordis config 仍保留兼容入口：旧扁平字段（protectedRounds / minGrowthTokens / ...）
// 与嵌套字段（thresholds / protection / compaction / ratios / tokenizer）都可覆盖；
// configFile 可让某个 profile 改用独立的外部 YAML 文件。

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import {
  CONFIG,
  assertConfigInvariants,
  envNumber,
  type RuntimeConfig,
  type RuntimeThresholds,
} from "../ts-core/config.ts";

const DEFAULT_CONFIG_FILE = fileURLToPath(new URL("../config.yml", import.meta.url));

const thresholdSchema = z
  .object({
    absolute: z.number().finite().nonnegative(),
    percent: z.number().finite().nonnegative().max(100),
  })
  .strict();

const protectionSchema = z
  .object({
    recentRounds: z.number().int().positive(),
    visibleOutputFloor: z.number().int().positive(),
    reasoningReserve: z.number().int().nonnegative(),
    recallDefaultTokens: z.number().int().positive(),
  })
  .strict();

const compactionSchema = z
  .object({
    baseMark: z.number().finite().gt(0).lt(1),
    minGrowth: z.number().int().positive(),
    granularity: z.number().int().positive(),
    maxClipRounds: z.number().int().positive(),
    minSegmentTokens: z.number().int().positive(),
  })
  .strict();

const ratiosSchema = z
  .object({
    compact: z.number().finite().gt(1),
    clip: z.number().finite().gt(1),
    rebase: z.number().finite().gt(1),
    force: z.number().finite().gt(1),
  })
  .strict();

const tokenizerSchema = z.object({ version: z.string().min(1) }).strict();

const fileConfigSchema = z
  .object({
    modelId: z.string().min(1).optional(),
    contextWindow: z.number().int().positive().nullable().optional(),
    thresholds: z
      .object({
        compact: thresholdSchema,
        clip: thresholdSchema,
        force: thresholdSchema,
        reject: thresholdSchema,
      })
      .strict(),
    protection: protectionSchema,
    compaction: compactionSchema,
    ratios: ratiosSchema,
    tokenizer: tokenizerSchema,
  })
  .strict();

type FileConfig = z.infer<typeof fileConfigSchema>;
type ThresholdPatch = Partial<RuntimeThresholds["compact"]>;

export interface ClipLedgerConfig {
  configFile?: string;
  logDir?: string;
  modelId?: string;
  contextWindow?: number | null;
  protectedRounds?: number;
  minGrowthTokens?: number;
  clipGranularityTokens?: number;
  minSegmentTokens?: number;
  maxClipRounds?: number;
  reasoningReserveTokens?: number;
  thresholds?: {
    compact?: ThresholdPatch;
    clip?: ThresholdPatch;
    force?: ThresholdPatch;
    reject?: ThresholdPatch;
  };
  protection?: Partial<RuntimeConfig["protection"]>;
  compaction?: Partial<RuntimeConfig["compaction"]>;
  ratios?: Partial<RuntimeConfig["ratios"]>;
  tokenizer?: Partial<RuntimeConfig["tokenizer"]>;
}

export interface LoadedClipLedgerConfig {
  readonly runtime: RuntimeConfig;
  readonly modelId: string;
  readonly contextWindow: number | null;
  readonly configFile: string;
  readonly logDir?: string;
}
const runtimeSchema = z
  .object({
    thresholds: z
      .object({
        compact: thresholdSchema,
        clip: thresholdSchema,
        rebase: thresholdSchema,
        force: thresholdSchema,
        reject: thresholdSchema,
      })
      .strict(),
    protection: protectionSchema,
    compaction: compactionSchema,
    ratios: ratiosSchema,
    tokenizer: tokenizerSchema,
  })
  .strict();

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readFileConfig(path: string): FileConfig {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(`config_file_read_failed: ${path}: ${errorText(error)}`);
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (error) {
    throw new Error(`config_file_parse_failed: ${path}: ${errorText(error)}`);
  }
  const result = fileConfigSchema.safeParse(parsed);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
      .join("; ");
    throw new Error(`config_file_invalid: ${path}: ${detail}`);
  }
  return result.data;
}

function runtimeFromFile(raw: FileConfig): RuntimeConfig {
  return {
    thresholds: {
      compact: { ...raw.thresholds.compact },
      clip: { ...raw.thresholds.clip },
      rebase: { ...raw.thresholds.clip },
      force: { ...raw.thresholds.force },
      reject: { ...raw.thresholds.reject },
    },
    protection: { ...raw.protection },
    compaction: { ...raw.compaction },
    ratios: { ...raw.ratios },
    tokenizer: { ...raw.tokenizer },
  };
}

function applyCordisOverrides(runtime: RuntimeConfig, overrides: ClipLedgerConfig): void {
  const t = overrides.thresholds;
  if (t?.compact !== undefined) {
    runtime.thresholds.compact = { ...runtime.thresholds.compact, ...t.compact };
  }
  if (t?.clip !== undefined) {
    runtime.thresholds.clip = { ...runtime.thresholds.clip, ...t.clip };
    runtime.thresholds.rebase = { ...runtime.thresholds.clip };
  }
  if (t?.force !== undefined) {
    runtime.thresholds.force = { ...runtime.thresholds.force, ...t.force };
  }
  if (t?.reject !== undefined) {
    runtime.thresholds.reject = { ...runtime.thresholds.reject, ...t.reject };
  }
  if (overrides.protection !== undefined) {
    runtime.protection = { ...runtime.protection, ...overrides.protection };
  }
  if (overrides.compaction !== undefined) {
    runtime.compaction = { ...runtime.compaction, ...overrides.compaction };
  }
  if (overrides.ratios !== undefined) {
    runtime.ratios = { ...runtime.ratios, ...overrides.ratios };
  }
  if (overrides.tokenizer !== undefined) {
    runtime.tokenizer = { ...runtime.tokenizer, ...overrides.tokenizer };
  }
  // 旧扁平字段（兼容已有 profile / 测试夹具）；放在嵌套覆盖之后，语义更直观。
  if (overrides.protectedRounds !== undefined) {
    runtime.protection.recentRounds = overrides.protectedRounds;
  }
  if (overrides.reasoningReserveTokens !== undefined) {
    runtime.protection.reasoningReserve = overrides.reasoningReserveTokens;
  }
  if (overrides.minGrowthTokens !== undefined) {
    runtime.compaction.minGrowth = overrides.minGrowthTokens;
  }
  if (overrides.clipGranularityTokens !== undefined) {
    runtime.compaction.granularity = overrides.clipGranularityTokens;
  }
  if (overrides.minSegmentTokens !== undefined) {
    runtime.compaction.minSegmentTokens = overrides.minSegmentTokens;
  }
  if (overrides.maxClipRounds !== undefined) {
    runtime.compaction.maxClipRounds = overrides.maxClipRounds;
  }
}

function applyEnvOverrides(runtime: RuntimeConfig, contextWindow: number | null): number | null {
  const positiveInt = (name: string): number | null => {
    const value = envNumber(name);
    return value === null ? null : Math.max(1, Math.floor(value));
  };
  const nonNegativeInt = (name: string): number | null => {
    const value = envNumber(name);
    return value === null ? null : Math.max(0, Math.floor(value));
  };

  const rounds = positiveInt("CLIP_LEDGER_PROTECTED_ROUNDS");
  if (rounds !== null) runtime.protection.recentRounds = rounds;
  const reserve = nonNegativeInt("CLIP_LEDGER_REASONING_RESERVE");
  if (reserve !== null) runtime.protection.reasoningReserve = reserve;
  const minGrowth = positiveInt("CLIP_LEDGER_MIN_GROWTH");
  if (minGrowth !== null) runtime.compaction.minGrowth = minGrowth;
  const granularity = positiveInt("CLIP_LEDGER_GRANULARITY");
  if (granularity !== null) runtime.compaction.granularity = granularity;
  const minSegment = positiveInt("CLIP_LEDGER_MIN_SEGMENT_TOKENS");
  if (minSegment !== null) runtime.compaction.minSegmentTokens = minSegment;
  const maxRounds = positiveInt("CLIP_LEDGER_MAX_CLIP_ROUNDS");
  if (maxRounds !== null) runtime.compaction.maxClipRounds = maxRounds;

  const envThreshold = (
    key: "compact" | "clip" | "force" | "reject",
    percentName: string,
    tokensName: string,
  ): void => {
    const tokens = envNumber(tokensName);
    if (tokens !== null) {
      runtime.thresholds[key] = { absolute: Math.max(0, tokens), percent: 0 };
    }
    const percent = envNumber(percentName);
    if (percent !== null) {
      runtime.thresholds[key] = { absolute: 0, percent: Math.max(0, percent) };
    }
  };
  envThreshold("compact", "CLIP_LEDGER_COMPACT_PERCENT", "CLIP_LEDGER_COMPACT_TOKENS");
  envThreshold("clip", "CLIP_LEDGER_CEILING_PERCENT", "CLIP_LEDGER_CEILING_TOKENS");
  runtime.thresholds.rebase = { ...runtime.thresholds.clip };
  envThreshold("force", "CLIP_LEDGER_FORCE_PERCENT", "CLIP_LEDGER_FORCE_TOKENS");
  envThreshold("reject", "CLIP_LEDGER_REJECT_PERCENT", "CLIP_LEDGER_REJECT_TOKENS");

  const baseMarkPercent = envNumber("CLIP_LEDGER_BASE_MARK_PERCENT");
  if (baseMarkPercent !== null) runtime.compaction.baseMark = baseMarkPercent / 100;

  const window = envNumber("CLIP_LEDGER_WINDOW");
  if (window !== null) return window > 0 ? Math.floor(window) : null;
  return contextWindow;
}

/**
 * 加载独立配置文件并合并 Cordis 覆盖与环境变量，最后做 schema 与不变量校验。
 * @param overrides - Cordis 插件 config；可含 configFile 指向外部 YAML。
 * @returns 已校验的运行时配置、模型回退名、窗口覆盖与配置文件路径。
 */
export function loadClipLedgerConfig(overrides: ClipLedgerConfig = {}): LoadedClipLedgerConfig {
  const configFile =
    overrides.configFile !== undefined
      ? resolve(process.cwd(), overrides.configFile)
      : DEFAULT_CONFIG_FILE;
  const raw = readFileConfig(configFile);
  const runtime = runtimeFromFile(raw);
  applyCordisOverrides(runtime, overrides);

  let contextWindow: number | null =
    overrides.contextWindow !== undefined ? overrides.contextWindow : raw.contextWindow ?? null;
  if (contextWindow !== null && (!Number.isFinite(contextWindow) || contextWindow <= 0)) {
    contextWindow = null;
  }
  contextWindow = applyEnvOverrides(runtime, contextWindow);

  const checked = runtimeSchema.safeParse(runtime);
  if (!checked.success) {
    const detail = checked.error.issues
      .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
      .join("; ");
    throw new Error(`config_effective_invalid: ${configFile}: ${detail}`);
  }
  assertConfigInvariants(checked.data);
  return {
    runtime: checked.data,
    modelId: overrides.modelId ?? raw.modelId ?? "deepseek-chat",
    contextWindow,
    configFile,
    ...(overrides.logDir !== undefined ? { logDir: overrides.logDir } : {}),
  };
}

/** 默认配置文件名与路径（供测试/诊断）。 */
export const CLIP_LEDGER_DEFAULT_CONFIG_FILE = DEFAULT_CONFIG_FILE;
export const CLIP_LEDGER_DEFAULT_CONFIG = CONFIG;