const StatusParams = Type.Object({
  scope: Type.Optional(Type.Union([Type.Literal("compressed"), Type.Literal("uncompressed")], { description: '"compressed" = drill into blocks; "uncompressed" = show visible messages/ranges. Default: overview.' })),
  view: Type.Optional(Type.Union([Type.Literal("ranges"), Type.Literal("messages")], { description: 'For uncompressed scope: "ranges" (default) or "messages" (per-message listing).' })),
  tool: Type.Optional(Type.String({ description: 'Filter by tool name (e.g. "bash", "read"). Only for uncompressed+messages.' })),
  sort: Type.Optional(Type.Union([Type.Literal("size"), Type.Literal("time"), Type.Literal("tool"), Type.Literal("age")], { description: "Sort order. Default: size." })),
  limit: Type.Optional(Type.Number({ description: "Max items to show (default: 30)." })),
});

type StatusArgs = Static<typeof StatusParams>;

export function makeStatusTool(runtime: AcpRuntime): ToolDefinition<typeof StatusParams> {
  return {
    name: "acp_status",
    label: "ACP Status",
    description:
      "Context status: overview, compressed blocks, or uncompressed ranges/messages. No args = overview + totals + compressible ranges. scope:'uncompressed' + view:'messages' for per-message listing. scope:'compressed' for block drilldown.",
    promptSnippet: 'acp_status({}) or acp_status({ scope: "uncompressed", view: "messages" })',
    promptGuidelines: [
      "Call with no args for a quick overview of context usage.",
      "Use scope:'uncompressed' to find the largest compressible ranges.",
      "Use scope:'compressed' to inspect existing compression blocks.",
    ],
    parameters: StatusParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx): Promise<AgentToolResult<unknown>> {
      let result: string;
      try {
        result = await handleStatus(params as StatusArgs, runtime, ctx);
      } catch (e) {
        throw e;
      }
      return { details: undefined, content: [{ type: "text", text: result }] };
    },
  };
}

async function handleStatus(args: StatusArgs, runtime: AcpRuntime, ctx: ExtensionContext): Promise<string> {
  const { state, coreMessages } = await runtime.stateFor(ctx);
  const config = runtime.configFor(ctx);
  // Run the same pipeline (assign-refs → prune → hide-compress-calls → ...) that
  // the context transform runs, so what acp_status reports matches what the
  // model actually receives. Without this, consumed/hidden compress calls and
  // pruned messages showed up in acp_status even though they never reached
  // the model.
  const coveredIds = collectCoveredMessageIds(state);
  // Sent-view arbitration (same scale as the context transform): never the
  // session-tree number from getContextUsage, which includes compressed
  // originals and never shrinks (false emergencies; see src/index.ts).
  const modelId = (ctx.model as { id?: string } | undefined)?.id ?? "default";
  const systemPromptText = getSystemPromptText(ctx);
  const systemPromptTokens = systemPromptText ? defaultCountTokens(systemPromptText) : 0;
  const sentTokens = estimateTokens(coreMessages, coveredIds) + systemPromptTokens;
  const turn = runtime.core.processTurn({
    messages: coreMessages,
    state,
    config,
    tokenCount: calibrateTokens(sentTokens, runtime.density.densityFor(modelId)),
  });
  const processed = turn.messages;

  const base = buildStatusReport(turn.state, processed, defaultCountTokens, {
    scope: args.scope,
    view: args.view,
    tool: args.tool,
    sort: args.sort,
    limit: args.limit,
  });

  // Overview mode additionally surfaces the nudge decision and compressible
  // ranges — the same info the /acp slash command shows. Drill-down modes
  // (scope: compressed/uncompressed) return the base report as-is.
  if (args.scope) return base;

  const nudge = turn.nudge;
  const protectedRanges = nudge?.protectedRanges ?? [];

  const extra: string[] = [];
  if (nudge) {
    extra.push("");
    extra.push(
      nudge.shouldInject
        ? `Nudge: ACTIVE — ${nudge.reason}`
        : `Nudge: idle — ${nudge.reason}`,
    );
  }
  if (ranges.length > 0 || protectedRanges.length > 0) {
    extra.push("");
    // Reuse the kernel's merged range formatter so acp_status, the nudge,
    // and /acp all render compressible+protected ranges identically
    // (merged oldest-first, with mixed-range breakdowns).
    extra.push(formatRanges(ranges, protectedRanges));
  }
    extra.push("");}
  return extra.length > 0 ? `${base}\n${extra.join("\n")}` : base;
}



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
