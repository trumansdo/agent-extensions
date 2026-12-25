// ts-dsh/config-file.ts —— 独立配置文件 config.yml 的加载、校验与按模型覆盖合并
//
// 默认读取包根目录 config.yml；配置优先级（高 → 低）：
//   环境变量 CLIP_LEDGER_* > Cordis models[modelId] > Cordis 全局 config
//   > config.yml models[modelId] > config.yml 共用配置
//
// 模型键匹配顺序：provider/modelId（如 deepseek-official/deepseek-flash）优先于裸 modelId
// （如 deepseek-flash）。Cordis config 仍保留旧扁平字段（protectedRounds / minGrowthTokens / ...）
// 与嵌套字段（thresholds / protection / compaction / ratios / tokenizer）覆盖；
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
    preserveBaseMarkOnRebase: z.boolean().default(false),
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

const boundarySchema = z
  .object({
    modelFallback: z.boolean(),
  })
  .strict();

const thresholdPatchSchema = z
  .object({
    absolute: z.number().finite().nonnegative().optional(),
    percent: z.number().finite().nonnegative().max(100).optional(),
  })
  .strict();

const thresholdsPatchSchema = z
  .object({
    compact: thresholdPatchSchema.optional(),
    clip: thresholdPatchSchema.optional(),
    force: thresholdPatchSchema.optional(),
    reject: thresholdPatchSchema.optional(),
  })
  .strict();

const protectionPatchSchema = z
  .object({
    recentRounds: z.number().int().positive().optional(),
    visibleOutputFloor: z.number().int().positive().optional(),
    reasoningReserve: z.number().int().nonnegative().optional(),
    recallDefaultTokens: z.number().int().positive().optional(),
  })
  .strict();

const compactionPatchSchema = z
  .object({
    baseMark: z.number().finite().gt(0).lt(1).optional(),
    minGrowth: z.number().int().positive().optional(),
    granularity: z.number().int().positive().optional(),
    maxClipRounds: z.number().int().positive().optional(),
    minSegmentTokens: z.number().int().positive().optional(),
    preserveBaseMarkOnRebase: z.boolean().optional(),
  })
  .strict();

const ratiosPatchSchema = z
  .object({
    compact: z.number().finite().gt(1).optional(),
    clip: z.number().finite().gt(1).optional(),
    rebase: z.number().finite().gt(1).optional(),
    force: z.number().finite().gt(1).optional(),
  })
  .strict();

const tokenizerPatchSchema = z.object({ version: z.string().min(1).optional() }).strict();

const boundaryPatchSchema = z
  .object({
    modelFallback: z.boolean().optional(),
  })
  .strict();

const modelOverrideSchema = z
  .object({
    contextWindow: z.number().int().positive().nullable().optional(),
    thresholds: thresholdsPatchSchema.optional(),
    protection: protectionPatchSchema.optional(),
    compaction: compactionPatchSchema.optional(),
    ratios: ratiosPatchSchema.optional(),
    tokenizer: tokenizerPatchSchema.optional(),
    boundary: boundaryPatchSchema.optional(),
  })
  .strict();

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
    boundary: boundarySchema.optional(),
    models: z.record(z.string().min(1), modelOverrideSchema).optional(),
  })
  .strict();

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
    boundary: boundarySchema,
  })
  .strict();

type FileConfig = z.infer<typeof fileConfigSchema>;
type ThresholdPatch = Partial<RuntimeThresholds["compact"]>;

export interface ModelOverride {
  contextWindow?: number | null;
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
  boundary?: Partial<RuntimeConfig["boundary"]>;
}

export interface ClipLedgerConfig extends ModelOverride {
  configFile?: string;
  logDir?: string;
  modelId?: string;
  protectedRounds?: number;
  minGrowthTokens?: number;
  clipGranularityTokens?: number;
  minSegmentTokens?: number;
  maxClipRounds?: number;
  reasoningReserveTokens?: number;
  modelFallback?: boolean;
  models?: Record<string, ModelOverride>;
}

export interface ResolvedModelConfig {
  readonly modelId: string;
  readonly modelKey: string | null;
  readonly contextWindow: number | null;
  readonly runtime: RuntimeConfig;
  readonly configFile: string;
  readonly logDir?: string;
}

export interface LoadedClipLedgerConfig {
  /** 回退模型（config.yml modelId）解析后的有效配置，供启动日志/默认值使用。 */
  readonly runtime: RuntimeConfig;
  readonly modelId: string;
  readonly contextWindow: number | null;
  readonly configFile: string;
  readonly logDir?: string;
  resolveForModel(modelId?: string | null, provider?: string | null): ResolvedModelConfig;
}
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
    compaction: { ...CONFIG.compaction, ...raw.compaction },
    ratios: { ...raw.ratios },
    tokenizer: { ...raw.tokenizer },
    boundary: raw.boundary ? { ...raw.boundary } : { ...CONFIG.boundary },
  };
}

function cloneRuntime(runtime: RuntimeConfig): RuntimeConfig {
  return {
    thresholds: {
      compact: { ...runtime.thresholds.compact },
      clip: { ...runtime.thresholds.clip },
      rebase: { ...runtime.thresholds.rebase },
      force: { ...runtime.thresholds.force },
      reject: { ...runtime.thresholds.reject },
    },
    protection: { ...runtime.protection },
    compaction: { ...runtime.compaction },
    ratios: { ...runtime.ratios },
    tokenizer: { ...runtime.tokenizer },
    boundary: { ...runtime.boundary },
  };
}

function applyThresholdOverrides(
  runtime: RuntimeConfig,
  thresholds: ModelOverride["thresholds"],
): void {
  if (thresholds === undefined) return;
  if (thresholds.compact !== undefined) {
    runtime.thresholds.compact = { ...runtime.thresholds.compact, ...thresholds.compact };
  }
  if (thresholds.clip !== undefined) {
    runtime.thresholds.clip = { ...runtime.thresholds.clip, ...thresholds.clip };
    runtime.thresholds.rebase = { ...runtime.thresholds.clip };
  }
  if (thresholds.force !== undefined) {
    runtime.thresholds.force = { ...runtime.thresholds.force, ...thresholds.force };
  }
  if (thresholds.reject !== undefined) {
    runtime.thresholds.reject = { ...runtime.thresholds.reject, ...thresholds.reject };
  }
}

function applyModelOverride(runtime: RuntimeConfig, override: ModelOverride): void {
  applyThresholdOverrides(runtime, override.thresholds);
  if (override.protection !== undefined) {
    runtime.protection = { ...runtime.protection, ...override.protection };
  }
  if (override.compaction !== undefined) {
    runtime.compaction = { ...runtime.compaction, ...override.compaction };
  }
  if (override.ratios !== undefined) {
    runtime.ratios = { ...runtime.ratios, ...override.ratios };
  }
  if (override.tokenizer !== undefined) {
    runtime.tokenizer = { ...runtime.tokenizer, ...override.tokenizer };
  }
  if (override.boundary !== undefined) {
    runtime.boundary = { ...runtime.boundary, ...override.boundary };
  }
}

function applyCordisGlobalOverrides(runtime: RuntimeConfig, overrides: ClipLedgerConfig): void {
  applyModelOverride(runtime, overrides);
  // 旧扁平字段（兼容已有 profile / 测试夹具）；放在嵌套覆盖之后。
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
  if (overrides.modelFallback !== undefined) {
    runtime.boundary.modelFallback = overrides.modelFallback;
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

  const rawModelFallback = process.env.CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK;
  if (rawModelFallback !== undefined && rawModelFallback.trim() !== "") {
    runtime.boundary.modelFallback = !["0", "false", "off", "no"].includes(rawModelFallback.trim().toLowerCase());
  }

  const baseMarkPercent = envNumber("CLIP_LEDGER_BASE_MARK_PERCENT");
  if (baseMarkPercent !== null) runtime.compaction.baseMark = baseMarkPercent / 100;

  const window = envNumber("CLIP_LEDGER_WINDOW");
  if (window !== null) return window > 0 ? Math.floor(window) : null;
  return contextWindow;
}

function normalizeWindow(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

function pickModelOverride(
  map: Readonly<Record<string, ModelOverride>> | undefined,
  modelId: string,
  provider: string | null,
): { key: string; override: ModelOverride } | null {
  if (map === undefined) return null;
  const keys: string[] = [];
  if (provider !== null && provider.length > 0) keys.push(provider + "/" + modelId);
  keys.push(modelId);
  for (const key of keys) {
    const override = map[key];
    if (override !== undefined) return { key, override };
  }
  return null;
}

function validateRuntime(runtime: RuntimeConfig, configFile: string, label: string): RuntimeConfig {
  const checked = runtimeSchema.safeParse(runtime);
  if (!checked.success) {
    const detail = checked.error.issues
      .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
      .join("; ");
    throw new Error(`config_effective_invalid: ${configFile} (${label}): ${detail}`);
  }
  assertConfigInvariants(checked.data);
  return checked.data;
}
function splitModelKey(key: string): { provider: string | null; modelId: string } {
  const split = key.indexOf("/");
  if (split <= 0 || split === key.length - 1) return { provider: null, modelId: key };
  return { provider: key.slice(0, split), modelId: key.slice(split + 1) };
}

/**
 * 加载独立配置文件并返回按模型解析器。加载时会校验共用配置、所有配置的模型覆盖与回退模型。
 * @param overrides - Cordis 插件 config；可含 configFile 指向外部 YAML、models 按模型覆盖。
 * @returns 已校验配置与 `resolveForModel(modelId, provider)`。
 */
export function loadClipLedgerConfig(overrides: ClipLedgerConfig = {}): LoadedClipLedgerConfig {
  const configFile =
    overrides.configFile !== undefined
      ? resolve(process.cwd(), overrides.configFile)
      : DEFAULT_CONFIG_FILE;
  const raw = readFileConfig(configFile);
  const sharedRuntime = runtimeFromFile(raw);
  const fileModels = raw.models ?? {};
  const cordisModels = overrides.models ?? {};
  const fallbackModelId = overrides.modelId ?? raw.modelId ?? "deepseek-chat";

  const resolveForModel = (
    modelId?: string | null,
    provider?: string | null,
  ): ResolvedModelConfig => {
    const targetModel = modelId !== undefined && modelId !== null && modelId.trim() !== ""
      ? modelId.trim()
      : fallbackModelId;
    const runtime = cloneRuntime(sharedRuntime);
    const fileMatch = pickModelOverride(fileModels, targetModel, provider ?? null);
    if (fileMatch !== null) applyModelOverride(runtime, fileMatch.override);

    // Cordis 全局覆盖高于 config.yml 的模型覆盖；Cordis models 覆盖又高于 Cordis 全局。
    applyCordisGlobalOverrides(runtime, overrides);
    const cordisMatch = pickModelOverride(cordisModels, targetModel, provider ?? null);
    if (cordisMatch !== null) applyModelOverride(runtime, cordisMatch.override);

    let contextWindow = normalizeWindow(raw.contextWindow);
    if (fileMatch?.override.contextWindow !== undefined) {
      contextWindow = normalizeWindow(fileMatch.override.contextWindow);
    }
    if (overrides.contextWindow !== undefined) {
      contextWindow = normalizeWindow(overrides.contextWindow);
    }
    if (cordisMatch?.override.contextWindow !== undefined) {
      contextWindow = normalizeWindow(cordisMatch.override.contextWindow);
    }
    contextWindow = applyEnvOverrides(runtime, contextWindow);

    const checked = validateRuntime(runtime, configFile, `model=${targetModel}`);
    const modelKey = cordisMatch?.key ?? fileMatch?.key ?? null;
    return {
      modelId: targetModel,
      modelKey,
      contextWindow,
      runtime: checked,
      configFile,
      ...(overrides.logDir !== undefined ? { logDir: overrides.logDir } : {}),
    };
  };

  // 启动即校验全部显式模型覆盖，避免坏配置拖到实际请求才爆。
  const explicitKeys = new Set<string>([...Object.keys(fileModels), ...Object.keys(cordisModels)]);
  for (const key of explicitKeys) {
    const { provider, modelId } = splitModelKey(key);
    resolveForModel(modelId, provider);
  }
  const fallback = resolveForModel(fallbackModelId, null);
  return {
    runtime: fallback.runtime,
    modelId: fallbackModelId,
    contextWindow: fallback.contextWindow,
    configFile,
    ...(overrides.logDir !== undefined ? { logDir: overrides.logDir } : {}),
    resolveForModel,
  };
}

/** 默认配置文件名与路径（供测试/诊断）。 */
export const CLIP_LEDGER_DEFAULT_CONFIG_FILE = DEFAULT_CONFIG_FILE;
export const CLIP_LEDGER_DEFAULT_CONFIG = CONFIG;