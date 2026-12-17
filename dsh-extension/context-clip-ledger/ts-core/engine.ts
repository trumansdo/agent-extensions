// ts-core/engine.ts —— 引擎端口（Engine Port）
//
// 设计约束（规格 I9）：Rust 侧只持可重建派生缓存，TS 侧持权威状态。
// 只有一份实现：Rust + napi。这里只定义结构化端口，所有 token 计数都必须过 native。

/** 容量计算结果（与 Rust CapacityResult 字段一一对应，camelCase）。 */
export interface CapacityResult {
  sessionId: string;
  modelId: string;
  round: number;
  effectiveWindow: number;
  modelMaxOutput: number;
  reasoningReserve: number;
  windowSource: string;
  estimatedInput: number;
  tokenizedInput: number;
  prefixCacheHit: boolean;
  densityCoefficients: { zh: number; en: number; code: number; mixed: number };
  estimateErrorPct: number;
  phantomTokens: number;
  maxTokens: number;
  visibleOutputFloor: number;
  remainingBudget: number;
  utilizationPct: number;
  needsCompaction: boolean;
  needsForce: boolean;
  gateAction: string;
  totalTokens: number;
  sysTokens: number;
  checkpointTokens: number;
  tailTokens: number;
  floorTokens: number;
  baseMark: number;
  compactAt: number;
  clipFloor: number;
  ceiling: number;
  minGrowth: number;
  lastClipTotal: number;
  rebaseEpoch: number;
  compactedAtEpoch: number;
  forceAttempted: boolean;
  emergencyAttempted: boolean;
}

/** Rust 抽取式兜底摘要结果（model-free，unmarked-summary 路径）。 */
export interface ExtractiveSummaryResult {
  summary: string;
  originalTokens: number;
  summaryTokens: number;
  method: string;
}

export interface ExtractiveCompressResult {
  compressedMessages: Array<{ role: string; content: string }>;
  compressedTokens: number;
  savingsPct: number;
  method: string;
}

/** 引擎端口：唯一实现是 Rust napi 绑定（loadNativeEngine）。 */
export interface ClipLedgerEngine {
  capacityCompute(
    sessionId: string,
    modelId: string,
    messagesJson: string,
    toolsSchemaJson?: string | null,
    configOverridesJson?: string | null,
  ): string;
  /** 确定性剪报页生成（Rust 侧；旧 .node 无此方法时由 TS 兜底）。 */
  generateClip?(inputJson: string): string;
  /** 档案馆 Tantivy + cang-jie BM25 检索排序。 */
  rankArchive?(inputJson: string): string;
  /** 直接走 Rust tiktoken 计数（摘要、单条消息、召回预算）。 */
  countTokens(modelId: string, text: string): number;
  gateCheck(capacityResultJson: string, checkpointsJson: string): string;
  evaluateCandidates(
    sessionId: string,
    messagesJson: string,
    checkpointsJson: string,
  ): string;
  extractiveCompress(messagesJson: string, maxTokens: number): string;
  /** 对一段被剪走的对话生成 model-free 接续摘要（Rust 侧真实分词并压到 maxTokens 内）。 */
  extractiveSummarize(modelId: string, messagesJson: string, maxTokens: number): string;
  updateDensity(
    sessionId: string,
    estimatedInput: number,
    actualPromptTokens: number,
    contentType: string,
  ): void;
  invalidate(sessionId: string, reason: string): void;
  warmup(sessionId: string, messagesJson: string): void;
}


