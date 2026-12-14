// ts-core/token-count.ts —— 所有 token 计数的唯一 TS 入口
//
// 这里不做任何 chars/系数估算，只调用 native.countTokens()（Rust tiktoken）。
import type { ClipLedgerEngine } from "./engine.ts";

/** 与 Rust capacity/compute 的逐消息结构开销保持一致。 */
export const MESSAGE_OVERHEAD_TOKENS = 4;

export function countTokens(native: ClipLedgerEngine, modelId: string, text: string): number {
  return native.countTokens(modelId, text);
}

export function countMessagesTokens(
  native: ClipLedgerEngine,
  modelId: string,
  messages: ReadonlyArray<{ content: string }>,
): number {
  let total = 0;
  for (const m of messages) {
    total += native.countTokens(modelId, m.content) + MESSAGE_OVERHEAD_TOKENS;
  }
  return total;
}
