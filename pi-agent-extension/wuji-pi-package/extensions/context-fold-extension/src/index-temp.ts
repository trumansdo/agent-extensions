// === context-fold-extension · 上下文折叠核心逻辑 ===
// 从 billion-context-pi 提取，专注 pi-agent + acp-kernel 交互
// 移除：日志/delegate/更新/备份/复杂配置
// 文件: index-temp.ts（不生效，阅读用）

import type {
  ExtensionAPI, ExtensionContext, ExtensionFactory,
  SessionEntry, SessionMessageEntry, AgentToolResult, ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import {
  createCore, defaultCountTokens, defaultConfig, defaultPrompts,
  createInitialState, searchBlocks, blockDocs, messageDocs,
  buildStatusReport, formatRanges, parseBlockIdArg, collectBlockContent,
  type CoreMessage, type CompressionCore, type CompressionState,
  type CompressionBlock, type Config, type Prompts,
  type SearchDoc, type SearchResult, type MessageInput, type MessageRole,
} from "acp-kernel";
import { Type, type Static } from "typebox";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { homedir, tmpdir } from "node:os";
import { existsSync, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { writeFile, mkdir } from "node:fs/promises";
import { resolve, relative, isAbsolute, join, basename, dirname } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { viableRanges } from "billion-context-kit";

type AgentMessage = SessionMessageEntry["message"];

// === 内部模块 ===
import { createRuntime, type AcpRuntime, MAX_COMPRESS_ATTEMPTS, readContextEntries, isPiHost } from "./runtime";
import { SessionStateStore, type LiveRefOrigin } from "./state";
import { entriesToCoreMessages, extractText, matchesStoredText, messageIdentity, messageRef, coreOutToAgentMessages } from "./messages";
import { estimateTokens, collectCoveredMessageIds, calibrateTokens, lastUserMessageId } from "./tokens";
import { DensityEstimator } from "./density";
import { getSystemPromptText, formatSystemPromptForEvent, normalizeSystemPrompt } from "./compat";
import { buildSearchDocs } from "./search-index";
import { ThrottleEpisode, isThrottleError, isKickMessage, resolveThrottleRetry, throttleDelayMs, abortableSleep, THROTTLE_RETRY_ERROR_MESSAGE, THROTTLE_KICK_TEXT, THROTTLE_KICK_SENTINEL } from "./throttle-retry";
import { OverflowEpisode, inspectOverflowMessage, reserveOutputHeadroom, shouldReserveOutputHeadroom, OVERFLOW_MARKER } from "./overflow-selfheal";
import { findUniqueLongestRun, type MatchRange } from "./sequence-match";
import { rewriteTagTokens, formatTokens, stableTagTokens } from "./tag-tokens";
import { buildAcpSystemPrompt } from "./system-prompt";
import { makeCompressTool, isCompressSuccessText } from "./tools/compress";
import { makeDecompressTool } from "./tools/decompress";
import { makeSearchTool } from "./tools/search";
import { makeStatusTool } from "./tools/status";
import { renderNudgeText } from "acp-kernel";
import { viableRanges } from "billion-context-kit";

// === Wiring 函数（内联保留，方便理解核心流程） ===

// === Wiring 函数 ===

function wireContextTransform(pi: ExtensionAPI, runtime: AcpRuntime): void {
  pi.on("context", async (event, ctx) => {
    const sid = ctx.sessionManager.getSessionId();
    const release = await runtime.acquireLock(sid);
    try {
      await runtime.reloadConfig(ctx.cwd);
      const modelId = (ctx.model as { id?: string } | undefined)?.id ?? "default";
      runtime.setCountModel(modelId);
      const { state, coreMessages, entries } = await runtime.stateFor(ctx, event.messages);
      const configBase = runtime.configFor(ctx);
      const ov = runtime.overflowFor(sid);
      let config = configBase;
      const learnedWindow = ov.learnedWindowFor(modelId);
      if (learnedWindow && learnedWindow > 0 && learnedWindow < config.modelContextLimit) {
        config = { ...config, modelContextLimit: learnedWindow };
      }
      const maxOutput = (ctx.model as { maxTokens?: number } | undefined)?.maxTokens ?? 0;
      if (shouldReserveOutputHeadroom((ctx.model as { api?: string } | undefined)?.api)) {
        const reservedWindow = reserveOutputHeadroom(config.modelContextLimit, maxOutput);
        if (reservedWindow !== config.modelContextLimit) {
          config = { ...config, modelContextLimit: reservedWindow };
        }
      }
      const coveredIds = collectCoveredMessageIds(state);
      const realUsage = ctx.getContextUsage?.();
      const systemPromptText = getSystemPromptText(ctx);
      const systemPromptTokens = systemPromptText ? defaultCountTokens(systemPromptText) : 0;
      const sentTokens = estimateTokens(coreMessages, coveredIds) + systemPromptTokens;
      let tokenCount = calibrateTokens(sentTokens, runtime.density.densityFor(modelId));
      if (ov.armed && config.modelContextLimit > 0) {
        ov.armed = false;
        const floor = Math.floor(config.modelContextLimit * 0.95);
        if (floor > tokenCount) tokenCount = floor;
      }
      const postCompression = runtime.noteActiveBlocks(
        sid, state.blocks.filter((b) => b.active).map((b) => b.blockId));
      const turn = runtime.core.processTurn({ messages: coreMessages, state, config, tokenCount });
      await runtime.save(turn.state, ctx);
      runtime.density.update(modelId, realUsage?.tokens ?? null, sentTokens, postCompression);
      const originalById = collectOriginals(entries);
      const rebuilt = coreOutToAgentMessages(turn.messages, originalById);
      const turnKey = lastUserMessageId(entries) ?? sid;
      if (turn.nudge?.shouldInject) {
        const emergency = turn.nudge.breakdown?.emergencyOverride === 1;
        turn.nudge.compressibleRanges = viableRanges(turn.nudge.compressibleRanges);
        const alreadyShown = !emergency && runtime.nudgeShownFor(turnKey);
        if (!alreadyShown) {
          rebuilt.push(nudgeMessage(turn.nudge, turn.state.blocks.filter((b) => b.active), runtime.prompts));
          if (!emergency) runtime.markNudgeShown(turnKey);
        }
      }
      const compressOutcomes = collectCompressOutcomes(entries, turnStartIndex(entries));
      if (compressOutcomes.length > 0) {
        const outcome = runtime.noteCompressOutcomes(turnKey, compressOutcomes);
        const failed = outcome.retryFor !== null ? compressOutcomes.find((o) => o.toolCallId === outcome.retryFor) : undefined;
        if (failed) {
          rebuilt.push(compressRetryMessage(failed.text, outcome.count, MAX_COMPRESS_ATTEMPTS));
        }
      }
      return { messages: rebuilt };
    } catch (e) {
      throw e;
    } finally {
      release();
    }
  });
}

function wireSystemPrompt(pi: ExtensionAPI, runtime: AcpRuntime): void {
  pi.on("before_agent_start", (event) => {
    const acp = buildAcpSystemPrompt(runtime.prompts);
    return { systemPrompt: formatSystemPromptForEvent(event.systemPrompt, acp) };
  });
}

function wireOverflowSelfHeal(pi: ExtensionAPI, runtime: AcpRuntime): void {
  pi.on("message_end", (event, ctx) => {
    const msg = event.message;
    if (msg.role !== "assistant" || msg.stopReason !== "error") return;
    const haystack = `${msg.errorMessage ?? ""}\n${extractText(msg.content)}`;
    const info = inspectOverflowMessage(haystack);
    if (!info.isOverflow) return;
    const sid = ctx.sessionManager.getSessionId();
    const modelId = (ctx.model as { id?: string } | undefined)?.id ?? "default";
    const ov = runtime.overflowFor(sid);
    if (info.window) ov.setLearnedWindow(modelId, info.window);
    ov.armed = true;
  });
  pi.on("session_shutdown", (_event, ctx) => {
    runtime.overflowDrop(ctx.sessionManager.getSessionId());
  });
}

function wireThrottleRetry(pi: ExtensionAPI, runtime: AcpRuntime): void {
  pi.on("message_end", (event, ctx) => {
    const th = runtime.throttleFor(ctx.sessionManager.getSessionId());
    const msg = event.message;
    if (msg.role === "user") { th.onUserMessage(isKickMessage(msg)); return; }
    if (msg.role !== "assistant") return;
    if (msg.stopReason !== "error") { th.onProgress(); return; }
    if (!isThrottleError(msg)) { th.onNonThrottleError(); return; }
    const cfg = resolveThrottleRetry(runtime.adapter.throttleRetry);
    if (!cfg.enabled) { th.onNonThrottleError(); return; }
    const decision = th.onThrottleError(cfg.maxRetries);
    if (decision === "exhausted") return;
    return { message: { ...msg, errorMessage: THROTTLE_RETRY_ERROR_MESSAGE } };
  });
  pi.on("agent_settled", async (_event, ctx) => {
    const th = runtime.throttleFor(ctx.sessionManager.getSessionId());
    const cfg = resolveThrottleRetry(runtime.adapter.throttleRetry);
    if (!cfg.enabled || !th.readyToKick(cfg.maxRetries)) return;
    const kickNumber = th.state.kicks + 1;
    const delayMs = throttleDelayMs(kickNumber, cfg);
    th.onKickStarted();
    const result = await abortableSleep(delayMs, th.sleepController().signal);
    if (result === "aborted") { th.onKickCancelled(); return; }
    if (!th.readyToKick(cfg.maxRetries)) return;
    pi.sendUserMessage(THROTTLE_KICK_TEXT);
  });
  pi.on("input", (event, ctx) => {
    if (event.source !== "extension") runtime.throttleFor(ctx.sessionManager.getSessionId()).cancelSleep();
  });
  pi.on("session_shutdown", (_event, ctx) => {
    runtime.throttleDrop(ctx.sessionManager.getSessionId());
  });
}

function collectOriginals(entries: Array<{ type: string; id: string; message?: AgentMessage; content?: unknown }>): Map<string, AgentMessage> {
  const map = new Map<string, AgentMessage>();
  for (const entry of entries) {
    if (entry.type === "message" && entry.message) {
      map.set(entry.id, entry.message);
    } else if (entry.type === "custom_message") {
      const content = typeof entry.content === "string"
        ? [{ type: "text" as const, text: entry.content }] : entry.content;
      map.set(entry.id, { role: "user", content } as AgentMessage);
    }
  }
  return map;
}

function turnStartIndex(entries: Array<{ type: string; message?: { role?: string } }>): number {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i]!.message?.role === "user") return i;
  }
  return -1;
}

function collectCompressOutcomes(entries: Array<{ type: string; id: string; message?: AgentMessage }>, startIndex: number): Array<{ toolCallId: string; isError: boolean; success: boolean; text: string }> {
  const out: Array<{ toolCallId: string; isError: boolean; success: boolean; text: string }> = [];
  for (let i = Math.max(startIndex, -1) + 1; i < entries.length; i++) {
    const entry = entries[i]!;
    if (entry.type !== "message" || !entry.message) continue;
    const m = entry.message as { role?: string; toolName?: string; toolCallId?: string; isError?: boolean; content?: unknown };
    if (m.role !== "toolResult" || m.toolName !== "compress" || !m.toolCallId) continue;
    const text = extractText(m.content);
    out.push({ toolCallId: m.toolCallId, isError: m.isError === true, success: m.isError !== true && isCompressSuccessText(text), text });
  }
  return out;
}

function compressRetryMessage(errorText: string, attempt: number, maxAttempts: number): AgentMessage {
  const cut = errorText.indexOf("\n\nReceived arguments:");
  const quote = (cut !== -1 ? errorText.slice(0, cut) : errorText).slice(0, 600);
  const text = [
    `[ACP] Your compress call FAILED (attempt ${attempt} of ${maxAttempts}) — nothing was compressed.`,
    "", quote, "",
    "The failed tool result is still in context — check it, fix the arguments, and call compress again NOW:",
    "- content must be an ARRAY of { startId, endId, summary } objects.",
    '- Example: compress({ content: [{ startId: "m00005", endId: "m00080", summary: "..." }] })',
    attempt >= maxAttempts - 1 ? "- This is your LAST retry for this turn." : null,
  ].filter((l): l is string => l !== null).join("\n");
  return { role: "user", content: [{ type: "text", text }], timestamp: Date.now() } as AgentMessage;
}

function nudgeMessage(nudge: any, blocks: CompressionBlock[], prompts: Prompts): AgentMessage {
  const rendered = renderNudgeText(nudge, prompts);
  const lines = [rendered.text];
  if (blocks.length > 0) {
    const ids = blocks.slice(0, 10).map((b) => b.blockId).join(", ");
    const extra = blocks.length > 10 ? ` (+${blocks.length - 10} more)` : "";
    lines.push("", `Compressed blocks: ${blocks.length} active. Blocks: ${ids}${extra}.`);
  }
  return { role: "user", content: [{ type: "text", text: lines.join("\n") }], timestamp: Date.now() } as AgentMessage;
}

// === 入口逻辑 ===

export function createAcpExtension(adapter: { modelContextLimit?: number } = {}): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    const runtime = createRuntime(adapter);
    pi.on("session_before_compact", () => ({ cancel: true }));
    wireContextTransform(pi, runtime);
    wireSystemPrompt(pi, runtime);
    wireOverflowSelfHeal(pi, runtime);
    wireThrottleRetry(pi, runtime);
    pi.registerTool(makeCompressTool(runtime));
    pi.registerTool(makeDecompressTool(runtime));
    pi.registerTool(makeSearchTool(runtime));
    pi.registerTool(makeStatusTool(runtime));
  };
}

export default createAcpExtension();
