// ts-core/index.ts —— TS 核心层统一导出

export { Logger, getLogger, resetLogger } from "./logger.ts";
export type { LogLevel, LoggerConfig } from "./logger.ts";
export { SessionStore } from "./session-store.ts";
export { ConfigResolver, resolveConfig, resolveThreshold, CONFIG, assertConfigInvariants, checkConfigInvariants } from "./config.ts";
export type { ResolvedConfig, ModelConfig, ConfigSource, Threshold, ConfigInvariantViolation } from "./config.ts";
export { PluginOrchestrator } from "./plugin-orchestrator.ts";
export { CompactionDriver } from "./compaction-driver.ts";
export { RefAllocator } from "./ref-allocator.ts";
export { normalizeMessage, normalizeMessages } from "./message-normalizer.ts";
export type { NormalizedMessage } from "./message-normalizer.ts";
export { PrefixGuard } from "./prefix-guard.ts";
export type { PrefixSnapshot, PrefixBreach } from "./prefix-guard.ts";
export * from "./schema.ts";

export type { ClipLedgerEngine, CapacityResult, ExtractiveCompressResult } from "./engine.ts";
export { buildSendView, buildSendViewFrom, formatCheckpointMessage, computeProtectedStartSeq } from "./send-view.ts";
export type { ChatMessage, SendView } from "./send-view.ts";
export { countTokens, countMessagesTokens, MESSAGE_OVERHEAD_TOKENS } from "./token-count.ts";
export { extractContentRef, readContentRef, expandContentRef, clearContentRefCache } from "./content-ref.ts";

