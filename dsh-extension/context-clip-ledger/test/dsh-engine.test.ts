import { describe, expect, it } from "vitest";
import { validateSessionLog, type SessionStore } from "@deepseek-ai/dsh-session-store";
import type { Session, UserMessage } from "@deepseek-ai/dsh-session";
import { CompactionId } from "@deepseek-ai/dsh-compaction";
import { CONTEXT_WINDOW_EXCEEDED_CODE, createUserMessage } from "@deepseek-ai/dsh-llm";
import { CLIP_LEDGER_SECTION_NAME, CLIP_LEDGER_SYSTEM_SECTION } from "../ts-core/system-prompt.ts";
import { createDshHarness, type DshHarness } from "./helpers/dsh-harness.ts";

const WINDOW = 10_000;

function longText(prefix: string, repeat: number): string {
  return prefix + " " + "alpha beta gamma ".repeat(repeat);
}

async function buildHistory(
  harness: DshHarness,
  id: string,
  rounds: number,
  repeat: number,
  options: { closeLastTurn?: boolean } = {},
): Promise<Session> {
  const session = await harness.createSession(id);
  harness.appendSystemHead(session);
  for (let turn = 1; turn <= rounds; turn += 1) {
    const marker = turn === 5 ? " UNIQUE-KEY-ALPHA " : " ";
    harness.addRound(
      session,
      turn,
      longText("user round " + turn + marker, repeat),
      longText("assistant round " + turn + " decision and result", repeat),
    );
  }
  if (options.closeLastTurn) harness.closeTurn(session, rounds);
  return session;
}

async function newHarness(): Promise<DshHarness> {
  return createDshHarness({
    contextWindow: WINDOW,
    defaultMaxTokens: 200,
    engine: {
      protectedRounds: 1,
      reasoningReserveTokens: 0,
      clipGranularityTokens: 600,
      modelId: "test-model",
    },
  });
}

function waterfallOf<T = unknown>(harness: DshHarness) {
  const api = harness.ctx as unknown as {
    waterfall: (name: string, data: unknown, next: () => Promise<unknown>) => Promise<T>;
  };
  return (name: string, data: unknown, next: () => Promise<unknown>): Promise<T> =>
    api.waterfall(name, data, next);
}
function agentOf(harness: DshHarness, session: Session) {
  return harness.agentFor(session);
}

function startStep(session: Session, turn: number): void {
  session.append("turn/start", { turn });
  session.append("step/start", { turn, step: 1 });
}

function closeStepAndTurn(session: Session, turn: number): void {
  session.append("step/end", { turn, step: 1 });
  session.append("turn/end", { turn, reason: { kind: "completed" } });
}

describe("ClipLedgerCompactionEngine 六契约（真实 DSH Session/TokenMeter/sessionData）", () => {
  it("compactRegion：start → summary(unmarked) → replace → end 紧邻，真实降 token 并写状态", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-tx", 8, 120);
    const nodes = [...session.surface.nodes];
    expect(nodes.length).toBe(17);
    const before = harness.ctx.tokenMeter.measure(session);
    const startSeq = nodes[5]!;
    const endSeq = nodes[14]!;
    const expectedShadowed = nodes.slice(5, 15);
    const expectedShadowTokens = before.nodes
      .filter((node) => expectedShadowed.includes(node.seq))
      .reduce((sum, node) => sum + node.heuristicTokens, 0);

    const result = await harness.engine.compactRegion(
      startSeq,
      endSeq,
      agentOf(harness, session),
    );
    expect(result.shadowedSeqs).toEqual(expectedShadowed);
    expect(result.shadowedTokenCount).toBe(expectedShadowTokens);
    expect(result.endSeq).toBe(result.summarySeq + 2);

    const events = await session.readEvents();
    const start = events[result.startSeq]!;
    const summary = events[result.summarySeq]!;
    const replacement = events[result.summarySeq + 1]!;
    const end = events[result.endSeq]!;
    expect([start.type, summary.type, replacement.type, end.type]).toEqual([
      "compaction/start",
      "compaction/summary",
      "user/message",
      "compaction/end",
    ]);
    expect(summary.type === "compaction/summary" && "llmStreamCall" in summary.data).toBe(false);
    expect(summary.type === "compaction/summary" && summary.data.rawOutput).toBeTruthy();
    expect(replacement.surfaceOp).toEqual({ op: "replace", startSeq, endSeq });
    expect(replacement.sourceEventSeqs).toEqual([
      result.startSeq,
      result.summarySeq,
      ...expectedShadowed,
    ]);
    expect(replacement.type === "user/message" && replacement.data.source.kind).toBe(
      "compact-checkpoint",
    );
    if (replacement.type === "user/message") {
      const text = replacement.data.content
        .filter((block) => block.type === "text")
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("");
      expect(text).toContain('<ctx ref="fc1" />');
      expect(text).not.toContain("[剪报");
      expect(text).not.toMatch(/账本|checkpoint|compaction|epoch|ledger/i);
    }

    const after = harness.ctx.tokenMeter.measure(session);
    expect(after.totalTokens).toBeLessThan(before.totalTokens);

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      busyCompactionId: string | null;
      checkpoints: Array<{ ref: string; kind: string; nodeSeq: number; rebaseEpoch: number | null }>;
    };
    expect(state.busyCompactionId).toBeNull();
    expect(state.checkpoints).toHaveLength(1);
    expect(state.checkpoints[0]).toMatchObject({
      ref: "fc1",
      kind: "force",
      nodeSeq: result.summarySeq + 1,
      rebaseEpoch: null,
    });
    // 自动收桌（extractive 摘要）后档案馆仍能调回被剪走的原文
    const recall = await harness.engine.executeTool(
      "ctx_recall",
      { refs: [state.checkpoints[0]!.ref], max_tokens: 5000 },
      agentOf(harness, session),
      new AbortController().signal,
    );
    expect(recall.status).toBe("ok");
    const recalled = recall.recalled as Array<{ content: string }>;
    expect(recalled.some((item) => item.content.includes("UNIQUE-KEY-ALPHA"))).toBe(true);

    // 持久化/replay 校验：事件结构、surface replace、sourceEventSeqs 全部合法
    expect(() =>
      validateSessionLog(
        session.header,
        events,
        session.inheritedEventCount,
        undefined,
        (harness.ctx.sessions as SessionStore).messageProjections,
      ),
    ).not.toThrow();
  });

  it("持久锁：日志里存在未匹配 compaction/start 时拒绝并发事务", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-lock", 8, 120);
    const nodes = [...session.surface.nodes];
    session.append("compaction/start", { compactionId: CompactionId("lock-test"), turn: 8 });
    await expect(
      harness.engine.compactRegion(nodes[5]!, nodes[6]!, agentOf(harness, session)),
    ).rejects.toMatchObject({ code: "busy" });
  });

  it("失败恰好一次 close：summary 落盘失败后补一条带 error 的 compaction/end", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-fail", 8, 120);
    const nodes = [...session.surface.nodes];
    const surfaceBefore = [...session.surface.nodes];
    const mutable = session as unknown as { append: (...args: unknown[]) => unknown };
    const original = mutable.append.bind(session);
    mutable.append = (type: unknown, ...rest: unknown[]) => {
      if (type === "compaction/summary") throw new Error("injected summary failure");
      return original(type, ...rest);
    };
    await expect(
      harness.engine.compactRegion(nodes[5]!, nodes[14]!, agentOf(harness, session)),
    ).rejects.toMatchObject({ code: "commit" });
    mutable.append = original;

    const events = await session.readEvents();
    const lastStart = events.map((e) => e.type).lastIndexOf("compaction/start");
    expect(lastStart).toBeGreaterThan(0);
    const afterStart = events.slice(lastStart);
    const ends = afterStart.filter((e) => e.type === "compaction/end");
    expect(ends).toHaveLength(1);
    expect(ends[0]!.type === "compaction/end" && ends[0]!.data.error).toContain(
      "injected summary failure",
    );
    expect([...session.surface.nodes]).toEqual(surfaceBefore);
    const state = session.readonlyView().getState("clip-ledger")?.value as {
      busyCompactionId: string | null;
    };
    expect(state.busyCompactionId).toBeNull();
  });

  it("自动成批剪报（零模型）：pre-step 直接落多段 c 页，不再发 nudge；ctx_rebase 无边界提示时拒绝", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-auto-compact", 8, 120);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;
    const before = harness.ctx.tokenMeter.measure(session).totalTokens;

    harness.closeTurn(session, 8);
    startStep(session, 9);
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续任务。" }],
      source: { kind: "user" },
    });
    const decision = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
      "agent/pre-step",
      {
        agent,
        messages: [incoming],
        turn: 9,
        step: 1,
        signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming] }),
    );
    expect(decision.messages).toHaveLength(1);
    expect(decision.messages[0]!.source.kind).toBe("user");

    const after = harness.ctx.tokenMeter.measure(session).totalTokens;
    expect(after).toBeLessThan(before);
    let state = session.readonlyView().getState("clip-ledger")?.value as {
      compactedAtEpoch: number;
      rebaseEpoch: number;
      checkpoints: Array<{ ref: string; kind: string; shadowedSeqs: number[] }>;
    };
    expect(state.compactedAtEpoch).toBe(state.rebaseEpoch);
    expect(state.checkpoints.length).toBeGreaterThan(1);
    expect(state.checkpoints.every((cp) => cp.kind === "clip" && cp.ref.startsWith("c"))).toBe(true);

    const rebase = await harness.engine.executeTool(
      "ctx_rebase",
      {
        segments: [
          {
            range: { start: "m1", end: "m1" },
            summary: "模型不应在没有边界提示时重编。",
          },
        ],
      },
      agent,
      signal,
    );
    expect(rebase).toMatchObject({ status: "error", code: "no_pending_plan" });

    const second = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
      "agent/pre-step",
      {
        agent,
        messages: [incoming],
        turn: 9,
        step: 1,
        signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming] }),
    );
    expect(second.messages).toHaveLength(1);
    state = session.readonlyView().getState("clip-ledger")?.value as typeof state;
    expect(state.checkpoints.length).toBeGreaterThan(0);
    expect(state.checkpoints.every((cp) => cp.kind === "clip" && cp.ref.startsWith("c"))).toBe(true);
  });
  it("自动日常补页（零模型）：compact 后增长触发自动 clip 页，且档案馆可检索/召回原文", async () => {
    const harness = await createDshHarness({
      contextWindow: WINDOW,
      defaultMaxTokens: 200,
      engine: {
        protectedRounds: 1,
        reasoningReserveTokens: 0,
        clipGranularityTokens: 600,
        minGrowthTokens: 1,
        modelId: "test-model",
      },
    });
    const session = await buildHistory(harness, "engine-auto-clip", 8, 120);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;

    harness.closeTurn(session, 8);
    startStep(session, 9);
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续任务。" }],
      source: { kind: "user" },
    });
    const first = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
      "agent/pre-step",
      {
        agent,
        messages: [incoming],
        turn: 9,
        step: 1,
        signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming] }),
    );
    expect(first.messages).toHaveLength(1);
    session.append("user/message", incoming, { surfaceOp: "append" });
    closeStepAndTurn(session, 9);

    harness.addRound(
      session,
      10,
      longText("user round 10 必须保留 UNIQUE-KEY-ALPHA", 120),
      longText("assistant round 10 决定采用方案 B", 120),
    );
    harness.closeTurn(session, 10);
    startStep(session, 11);
    const incoming2 = createUserMessage({
      content: [{ type: "text", text: "继续下一步。" }],
      source: { kind: "user" },
    });
    const second = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
      "agent/pre-step",
      {
        agent,
        messages: [incoming2],
        turn: 11,
        step: 1,
        signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming2] }),
    );
    expect(second.messages).toHaveLength(1);

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string; kind: string }>;
    };
    const clipPages = state.checkpoints.filter((cp) => cp.kind === "clip");
    expect(clipPages.length).toBeGreaterThan(0);
    expect(clipPages.every((cp) => cp.ref.startsWith("c"))).toBe(true);

    const events = await session.readEvents();
    const summaries = events.filter((event) => event.type === "compaction/summary");
    const texts = summaries.map((event) =>
      event.type === "compaction/summary"
        ? (event.data.rawOutput ?? [])
              .filter((block) => (block as { type?: string }).type === "text")
            .map((block) => String((block as { text?: unknown }).text ?? ""))
            .join("\n")
        : "",
    );
    expect(texts.some((text) => text.includes("留着的话"))).toBe(true);
    expect(texts.some((text) => text.includes("ctx_recall"))).toBe(true);
    for (const text of texts) {
      expect(text).not.toMatch(/账本|ledger|checkpoint|compaction|epoch|frontier|Floor\s*=|Total\s*=/i);
    }

    const search = await harness.engine.executeTool(
      "ctx_index",
      { query: "UNIQUE-KEY-ALPHA" },
      agent,
      signal,
    );
    expect(search.status).toBe("ok");
    const matches = search.matches as Array<{ ref: string }>;
    expect(matches.length).toBeGreaterThan(0);
    const recall = await harness.engine.executeTool(
      "ctx_recall",
      { refs: [matches[0]!.ref], max_tokens: 5000 },
      agent,
      signal,
    );
    expect(recall.status).toBe("ok");
    const recalled = recall.recalled as Array<{ content: string }>;
    expect(recalled.some((item) => item.content.includes("UNIQUE-KEY-ALPHA"))).toBe(true);
  });
  it("compactNow：runMaintenance 内写 turn:null 的独立事务并刷新状态", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-now", 8, 120, {
      closeLastTurn: true,
    });
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;
    const result = await harness.engine.compactNow(agent, signal);
    expect(result).not.toBeNull();
    const events = await session.readEvents();
    const start = events[result!.startSeq]!;
    const end = events[result!.endSeq]!;
    expect(start.type === "compaction/start" && start.data.turn).toBeNull();
    expect(end.type === "compaction/end" && end.data.turn).toBeNull();
    const state = session.readonlyView().getState("clip-ledger")?.value as {
      compactedAtEpoch: number;
      checkpoints: Array<{ ref: string; kind: string }>;
    };
    expect(state.compactedAtEpoch).toBe(1);
    expect(state.checkpoints.length).toBeGreaterThan(0);
    expect(state.checkpoints.every((cp) => cp.kind === "clip" && cp.ref.startsWith("c"))).toBe(true);
  });

  it("compactIfNeeded：pressure 低于 force 阈值返回 null；超阈值强制收桌", async () => {
    const harness = await newHarness();
    const small = await buildHistory(harness, "engine-if-needed-small", 3, 10);
    const smallAgent = agentOf(harness, small);
    const signal = new AbortController().signal;
    expect(await harness.engine.compactIfNeeded(smallAgent, "pressure", signal)).toBeNull();

    const big = await buildHistory(harness, "engine-if-needed-big", 8, 150);
    const before = harness.ctx.tokenMeter.measure(big).totalTokens;
    const result = await harness.engine.compactIfNeeded(
      agentOf(harness, big),
      "pressure",
      signal,
    );
    expect(result).not.toBeNull();
    const after = harness.ctx.tokenMeter.measure(big).totalTokens;
    expect(after).toBeLessThan(before);
  });
  it("pre-step 自动剪报在真实 surface 落页：claimed 消息不会被误剪，也不发 nudge", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-auto-projection", 8, 120);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;

    harness.closeTurn(session, 8);
    startStep(session, 9);
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续任务，并记住新约束：不要遗漏任何未验证项。" }],
      source: { kind: "user" },
    });
    const first = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
      "agent/pre-step",
      {
        agent,
        messages: [incoming],
        turn: 9,
        step: 1,
        signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming] }),
    );
    expect(first.messages).toHaveLength(1);
    expect(first.messages[0]!.source.kind).toBe("user");

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string; shadowedSeqs: number[]; summarySeq: number; kind: string }>;
    };
    expect(state.checkpoints.length).toBeGreaterThan(0);
    const page = state.checkpoints[state.checkpoints.length - 1]!;
    expect(page.kind).toBe("clip");
    expect(page.ref.startsWith("c")).toBe(true);

    // claimed 消息尚未入 surface：此时 append 后绝不能落入刚才剪报的影子区间
    session.append("user/message", incoming, { surfaceOp: "append" });
    const nodes = [...session.surface.nodes];
    const incomingSeq = nodes[nodes.length - 1]!;
    expect(page.shadowedSeqs).not.toContain(incomingSeq);
    expect(nodes).toContain(incomingSeq);

    const events = await session.readEvents();
    const summary = events[page.summarySeq];
    expect(summary?.type).toBe("compaction/summary");
    if (summary?.type === "compaction/summary") {
      const text = (summary.data.rawOutput ?? [])
        .filter((block) => (block as { type?: string }).type === "text")
        .map((block) => String((block as { text?: unknown }).text ?? ""))
        .join("\n");
      expect(text).toContain("ctx_recall");
      expect(text).not.toMatch(/账本|ledger|checkpoint|compaction|epoch|frontier|Floor\s*=|Total\s*=/i);
    }
  });
  it("maxClipRounds 限制自动补页单批覆盖轮数，剩余旧页留给下一批", async () => {
    const harness = await createDshHarness({
      contextWindow: WINDOW,
      defaultMaxTokens: 200,
      engine: {
        protectedRounds: 1,
        reasoningReserveTokens: 0,
        clipGranularityTokens: 100,
        minGrowthTokens: 1,
        maxClipRounds: 2,
        modelId: "test-model",
      },
    });
    const session = await buildHistory(harness, "engine-clip-cap", 8, 120);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;

    harness.closeTurn(session, 8);
    startStep(session, 9);
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续任务。" }],
      source: { kind: "user" },
    });
    await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
      "agent/pre-step",
      {
        agent,
        messages: [incoming],
        turn: 9,
        step: 1,
        signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming] }),
    );
    session.append("user/message", incoming, { surfaceOp: "append" });
    closeStepAndTurn(session, 9);

    for (const turn of [10, 11, 12]) {
      harness.addRound(
        session,
        turn,
        longText("user round " + turn, 120),
        longText("assistant round " + turn, 120),
      );
      harness.closeTurn(session, turn);
    }
    startStep(session, 13);
    const beforeClipBatch = await session.readEvents();
    const incoming2 = createUserMessage({
      content: [{ type: "text", text: "继续。" }],
      source: { kind: "user" },
    });
    await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
      "agent/pre-step",
      {
        agent,
        messages: [incoming2],
        turn: 13,
        step: 1,
        signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming2] }),
    );

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string; kind: string }>;
    };
    const clipRefs = state.checkpoints.filter((cp) => cp.kind === "clip").map((cp) => cp.ref);
    expect(clipRefs.length).toBeGreaterThan(0);
    expect(clipRefs.every((ref) => ref.startsWith("c"))).toBe(true);

    const events = await session.readEvents();
    const clipSummaries = events.slice(beforeClipBatch.length).filter(
      (event) => event.type === "compaction/summary" && event.data.shadowedSeqs.length <= 4,
    );
    expect(clipSummaries.length).toBeGreaterThan(0);
    // 单批最多覆盖 2 轮，即最多 4 条原始消息；剩余旧页仍留在下一批版面里。
    const shadowedTotal = clipSummaries.reduce(
      (sum, event) => sum + (event.type === "compaction/summary" ? event.data.shadowedSeqs.length : 0),
      0,
    );
    expect(shadowedTotal).toBeLessThanOrEqual(4);
  });
  it("真实 DSH ToolsService + SystemPrompt：4 工具注册，常规剪报工具已移除，ctx_status 可调度", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-real-tools", 8, 120);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;

    const assembly = await harness.ctx.systemPrompt.assemble();
    const section = assembly.sections.find((item) => item.name === CLIP_LEDGER_SECTION_NAME);
    expect(section?.text).toBe(CLIP_LEDGER_SYSTEM_SECTION);
    const expectedTools = ["ctx_rebase", "ctx_status", "ctx_index", "ctx_recall"];
    expect(harness.tools.getAll().map((tool) => tool.name)).toEqual(
      expect.arrayContaining(expectedTools),
    );
    expect(harness.tools.getAll().map((tool) => tool.name)).not.toContain("ctx_clip");
    expect(harness.tools.getAll().map((tool) => tool.name)).not.toContain("ctx_compact");
    expect(assembly.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(expectedTools),
    );

    const textOf = (blocks: readonly unknown[]): string =>
      blocks
        .map((block) => {
          const value = block as { type?: string; text?: string };
          return value.type === "text" ? value.text ?? "" : "";
        })
        .join("\\n");

    const statusBatch = await harness.tools.execute({
      agent,
      signal,
      calls: [
        {
          type: "tool-call",
          id: "call-status" as never,
          name: "ctx_status",
          arguments: "{}",
        },
      ],
    });
    const outcome = statusBatch.results[0]!.result;
    expect(outcome.isError).toBe(false);
    if (outcome.isError) throw new Error("ctx_status failed");
    const value = outcome.value as {
      status: string;
      pending_layout: Array<{ ref: string; range: string }>;
    };
    expect(value.status).toBe("ok");
    expect(textOf(outcome.content)).toContain("剪报机状态：");
    expect(textOf(outcome.content)).toContain("剪报机自动安排：");
    expect(value.pending_layout.length).toBeGreaterThanOrEqual(2);
    for (const item of value.pending_layout) {
      expect(item.ref).toMatch(/^c\d+$/u);
      expect(item.range).toMatch(/^(?:m\d+–m\d+|seq \d+–\d+)$/u);
      expect(textOf(outcome.content)).toContain(item.ref + "：" + item.range);
    }
  });
  it("agent/request-error：上下文溢出触发一次强制收桌并重试，第二次不再重复", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-overflow", 8, 150);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;
    const waterfall = waterfallOf<{ kind: string }>(harness);
    const before = harness.ctx.tokenMeter.measure(session).totalTokens;
    expect(before).toBeGreaterThan(8500);

    const payload = { agent, failure: { code: CONTEXT_WINDOW_EXCEEDED_CODE }, signal };
    const passThrough = async () => ({ kind: "passthrough" });
    expect(await waterfall("agent/request-error", payload, passThrough)).toEqual({ kind: "retry" });
    const after = harness.ctx.tokenMeter.measure(session).totalTokens;
    expect(after).toBeLessThan(before);
    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ kind: string }>;
    };
    expect(state.checkpoints.at(-1)?.kind).toBe("force");
    expect(await waterfall("agent/request-error", payload, passThrough)).toEqual({
      kind: "passthrough",
    });

    const other = await buildHistory(harness, "engine-other-failure", 2, 5);
    const otherAgent = agentOf(harness, other);
    expect(
      await waterfall(
        "agent/request-error",
        { agent: otherAgent, failure: { code: "provider_other_error" }, signal },
        passThrough,
      ),
    ).toEqual({ kind: "passthrough" });
  });
  it("pre-step I4：保护内容超硬预算且无区间可收桌时返回 reject，不追加消息", async () => {
    const harness = await createDshHarness({
      contextWindow: 1_000,
      defaultMaxTokens: 100,
      engine: { protectedRounds: 3, reasoningReserveTokens: 0, modelId: "test-model" },
    });
    const session = await harness.createSession("engine-reject");
    harness.appendSystemHead(session);
    harness.addRound(session, 1, "x".repeat(8000), "ok");
    harness.closeTurn(session, 1);
    session.append("turn/start", { turn: 2 });
    session.append("step/start", { turn: 2, step: 1 });
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续" }],
      source: { kind: "user" },
    });
    const result = await waterfallOf<{ kind: string }>(harness)(
      "agent/pre-step",
      {
        agent: agentOf(harness, session),
        messages: [incoming],
        turn: 2,
        step: 1,
        signal: new AbortController().signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming] }),
    );
    expect(result).toEqual({ kind: "reject" });
    // system + 第 1 轮 user/assistant；被拒绝的 incoming 没有进 surface
    expect([...session.surface.nodes]).toHaveLength(3);
  });
});












