// ts-core/index.ts —— TS 核心层统一导出（剪报 backend 使用的活模块）
export { Logger, getLogger, resetLogger } from "./logger.ts";
export type { LogLevel, LoggerConfig } from "./logger.ts";
export {
  CONFIG,
  envNumber,
  resolveThreshold,
  checkConfigInvariants,
  assertConfigInvariants,
  buildEngineConfigJson,
} from "./config.ts";
export type { Threshold, Config, ConfigInvariantViolation } from "./config.ts";
export { loadNativeEngine } from "./native.ts";
export type {
  ClipLedgerEngine,
  CapacityResult,
  ExtractiveCompressResult,
  ExtractiveSummaryResult,
} from "./engine.ts";
export { countTokens, countMessagesTokens, MESSAGE_OVERHEAD_TOKENS } from "./token-count.ts";
export * from "./surface-plan.ts";
export * from "./gate.ts";
export * from "./checkpoint-frame.ts";
export {
  toolDefinitions,
  TOOL_NAMES,
  registerTools,
} from "./tool-definitions.ts";
export type { ToolDefinition } from "./tool-definitions.ts";
export {
  CLIP_LEDGER_SECTION_NAME,
  CLIP_LEDGER_SECTION_REF,
  CLIP_LEDGER_SYSTEM_SECTION,
  appendSystemSection,
} from "./system-prompt.ts";
export type { PromptPresentationLike } from "./system-prompt.ts";
