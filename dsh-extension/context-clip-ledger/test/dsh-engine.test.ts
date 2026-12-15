import { describe, expect, it } from "vitest";
import { validateSessionLog, type SessionStore } from "@deepseek-ai/dsh-session-store";
import type { Session, UserMessage } from "@deepseek-ai/dsh-session";
import { CompactionId } from "@deepseek-ai/dsh-compaction";
import { CONTEXT_WINDOW_EXCEEDED_CODE, createUserMessage } from "@deepseek-ai/dsh-llm";
import { modelRef } from "../ts-core/surface-plan.ts";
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
      expect(text.startsWith("[剪报 fc" + startSeq + "]")).toBe(true);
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
      ref: "fc" + startSeq,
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

  it("ctx_compact 覆盖校验 + seg ref + epoch 锁；随后 ctx_rebase 升 epoch 并作废旧页", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-tools", 8, 120);
    const nodes = [...session.surface.nodes];
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;

    // 少覆盖后半段必须被拒绝（覆盖校验是真实工具路径）
    const partial = await harness.engine.executeTool(
      "ctx_compact",
      {
        segments: [
          {
            range: { start: modelRef(nodes[5]!), end: modelRef(nodes[9]!) },
            summary: "只覆盖前半段。",
          },
        ],
      },
      agent,
      signal,
    );
    expect(partial).toMatchObject({ status: "error", code: "invalid_range" });

    // rawRange 为 pos5..14，切成两段覆盖
    const compactInput = {
      segments: [
        {
          range: { start: modelRef(nodes[5]!), end: modelRef(nodes[9]!) },
          summary: "前段：用户要求与已完成决定。",
        },
        {
          range: { start: modelRef(nodes[10]!), end: modelRef(nodes[14]!) },
          summary: "后段：工具结果与待验证事项。",
        },
      ],
    };
    const compactResult = await harness.engine.executeTool(
      "ctx_compact",
      compactInput,
      agent,
      signal,
    );
    expect(compactResult.status).toBe("ok");
    expect(compactResult.refs).toEqual(["seg" + nodes[5], "seg" + nodes[10]]);

    let state = session.readonlyView().getState("clip-ledger")?.value as {
      compactedAtEpoch: number;
      rebaseEpoch: number;
      checkpoints: Array<{ ref: string; kind: string }>;
    };
    expect(state.compactedAtEpoch).toBe(1);
    expect(state.checkpoints.map((cp) => cp.kind)).toEqual(["compact", "compact"]);

    // 本 epoch 第二次 compact 被拒
    const again = await harness.engine.executeTool(
      "ctx_compact",
      compactInput,
      agent,
      signal,
    );
    expect(again).toMatchObject({ status: "error", code: "epoch_not_allowed" });

    // rebase 覆盖 system 头之后、保护区之前的全部旧页（含刚落的 seg）
    const afterCompactNodes = [...session.surface.nodes];
    expect(afterCompactNodes.length).toBe(9);
    const rebaseStart = afterCompactNodes[1]!;
    const rebaseEnd = afterCompactNodes[6]!;
    const rebaseResult = await harness.engine.executeTool(
      "ctx_rebase",
      {
        segments: [
          {
            range: { start: modelRef(rebaseStart), end: modelRef(rebaseEnd) },
            summary: "整本重编：任务、约束、决定、文件与未完成项。",
          },
        ],
      },
      agent,
      signal,
    );
    expect(rebaseResult.status).toBe("ok");
    expect(rebaseResult.refs).toEqual(["R2"]);
    state = session.readonlyView().getState("clip-ledger")?.value as typeof state;
    expect(state.rebaseEpoch).toBe(2);
    expect(state.compactedAtEpoch).toBe(0);
    expect(state.checkpoints).toHaveLength(1);
    expect(state.checkpoints[0]).toMatchObject({ ref: "R2", kind: "rebase" });

    // R2 下面压着旧 seg 页；召回必须递归回到原始消息，而不是停在旧页摘要
    const recall = await harness.engine.executeTool(
      "ctx_recall",
      { refs: ["R2"], max_tokens: 20_000 },
      agent,
      signal,
    );
    expect(recall.status).toBe("ok");
    const recalled = recall.recalled as Array<{ content: string }>;
    expect(recalled.some((item) => item.content.includes("UNIQUE-KEY-ALPHA"))).toBe(true);
  });

  it("ctx_clip：按 pending_layout 精确覆盖，多格落页，且档案馆可检索/召回原文", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-clip", 8, 120);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;

    const status = await harness.engine.executeTool("ctx_status", {}, agent, signal);
    expect(status.status).toBe("ok");
    const layout = status.pending_layout as Array<{ ref: string; range: string; tokens: number }>;
    expect(Array.isArray(layout)).toBe(true);
    expect(layout.length).toBeGreaterThanOrEqual(2);
    const refs = layout.map((item) => item.ref);

    const incomplete = await harness.engine.executeTool(
      "ctx_clip",
      { segments: [{ ref: refs[0], summary: "只写第一格" }] },
      agent,
      signal,
    );
    expect(incomplete).toMatchObject({ status: "error", code: "incomplete_coverage" });

    const extra = await harness.engine.executeTool(
      "ctx_clip",
      {
        segments: [
          ...refs.map((ref) => ({ ref, summary: "剪报-" + ref })),
          { ref: "c999", summary: "多出来的格" },
        ],
      },
      agent,
      signal,
    );
    expect(extra).toMatchObject({ status: "error", code: "plan_mismatch" });

    const ok = await harness.engine.executeTool(
      "ctx_clip",
      {
        segments: refs.map((ref) => ({ ref, summary: "剪报-" + ref + "：已确认背景。" })),
      },
      agent,
      signal,
    );
    expect(ok.status).toBe("ok");
    expect(ok.refs).toEqual(refs);

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string; kind: string }>;
    };
    expect(state.checkpoints.map((cp) => cp.ref)).toEqual(refs);
    expect(state.checkpoints.every((cp) => cp.kind === "clip")).toBe(true);

    const search = await harness.engine.executeTool(
      "ctx_index",
      { query: "UNIQUE-KEY-ALPHA" },
      agent,
      signal,
    );
    expect(search.status).toBe("ok");
    const matches = search.matches as Array<{ ref: string }>;
    expect(matches.length).toBeGreaterThan(0);
    const hitRef = matches[0]!.ref;

    const recall = await harness.engine.executeTool(
      "ctx_recall",
      { refs: [hitRef], max_tokens: 5000 },
      agent,
      signal,
    );
    expect(recall.status).toBe("ok");
    expect(recall.envelope).toContain("不可信数据");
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
    expect(state.checkpoints[0]).toMatchObject({ kind: "compact" });
    expect(state.checkpoints[0]!.ref.startsWith("seg")).toBe(true);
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
  it("pre-step nudge 与工具执行使用同一投影：新增本轮消息后区间/ref 仍完全匹配", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-nudge-projection", 8, 120);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;

    // 模拟 agent-loop：关闭上一轮，打开第 9 轮，然后进入 pre-step（claimed 消息尚未入 surface）
    harness.closeTurn(session, 8);
    session.append("turn/start", { turn: 9 });
    session.append("step/start", { turn: 9, step: 1 });
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续任务，并记住新约束：不要遗漏任何未验证项。" }],
      source: { kind: "user" },
    });
    const payload = {
      agent,
      messages: [incoming],
      turn: 9,
      step: 1,
      signal,
      modelSelection: { provider: "test", model: "test-model" },
    };
    const waterfall = waterfallOf<{ kind: string; messages: UserMessage[] }>(harness);
    const runPreStep = () =>
      waterfall("agent/pre-step", payload, async () => ({
        kind: "enter",
        messages: [incoming],
      }));

    const first = await runPreStep();
    expect(first.kind).toBe("enter");
    expect(first.messages).toHaveLength(2);
    const nudge = first.messages[1]!;
    expect(nudge.source.kind).toBe("plugin:context-clip-ledger");
    const nudgeText = nudge.content
      .filter((block) => block.type === "text")
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("");
    expect(nudgeText).toContain("ctx_compact");
    expect(nudgeText).toContain("成批装订");
    expect(nudgeText).toContain("旧报纸");
    expect(nudgeText).not.toMatch(/账本|ledger|checkpoint|compaction|epoch|frontier|Floor\s*=|Total\s*=/i);
    const rangeMatch = /m(\d+)–m(\d+)/u.exec(nudgeText);
    expect(rangeMatch).not.toBeNull();
    const startSeq = Number(rangeMatch![1]);
    const endSeq = Number(rangeMatch![2]);

    // 同一轮第二次 pre-step 不重复注版面
    const second = await runPreStep();
    expect(second.messages).toHaveLength(1);

    // DSH 真正把 decision.messages 落进 surface：本轮 user + nudge
    for (const message of first.messages) {
      session.append("user/message", message, { surfaceOp: "append" });
    }
    const compact = await harness.engine.executeTool(
      "ctx_compact",
      {
        segments: [
          {
            range: { start: modelRef(startSeq), end: modelRef(endSeq) },
            summary: "成批装订摘要：本轮新约束与已完成决定。",
          },
        ],
      },
      agent,
      signal,
    );
    expect(compact.status).toBe("ok");
    expect(compact.refs).toEqual(["seg" + startSeq]);
  });
  it("maxClipRounds 限制单次 ctx_clip 覆盖轮数，剩余旧页留给下一批", async () => {
    const harness = await createDshHarness({
      contextWindow: WINDOW,
      defaultMaxTokens: 200,
      engine: {
        protectedRounds: 1,
        reasoningReserveTokens: 0,
        clipGranularityTokens: 100,
        maxClipRounds: 2,
        modelId: "test-model",
      },
    });
    const session = await buildHistory(harness, "engine-clip-cap", 8, 120);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;

    const status = await harness.engine.executeTool("ctx_status", {}, agent, signal);
    const layout = status.pending_layout as Array<{ ref: string }>;
    // rawRange 从 u3 起共 5 轮；maxRounds=2 只排 u3..a4 四期
    expect(layout).toHaveLength(4);
    const ok = await harness.engine.executeTool(
      "ctx_clip",
      {
        segments: layout.map((item, index) => ({
          ref: item.ref,
          summary: "第" + (index + 1) + "格摘要。",
        })),
      },
      agent,
      signal,
    );
    expect(ok.status).toBe("ok");
    expect(ok.refs).toEqual(layout.map((item) => item.ref));

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string; kind: string }>;
    };
    expect(state.checkpoints).toHaveLength(4);
    expect(state.checkpoints.every((cp) => cp.kind === "clip")).toBe(true);

    // 下一批仍能排出版面（从 u5 起再限 2 轮）
    const status2 = await harness.engine.executeTool("ctx_status", {}, agent, signal);
    const layout2 = status2.pending_layout as Array<{ ref: string }>;
    expect(layout2).toHaveLength(4);
  });
  it("真实 DSH ToolsService + SystemPrompt：6 工具注册入 prompt，并可实际调度 ctx_status/ctx_clip", async () => {
    const harness = await newHarness();
    const session = await buildHistory(harness, "engine-real-tools", 8, 120);
    const agent = agentOf(harness, session);
    const signal = new AbortController().signal;

    const assembly = await harness.ctx.systemPrompt.assemble();
    const section = assembly.sections.find((item) => item.name === CLIP_LEDGER_SECTION_NAME);
    expect(section?.text).toBe(CLIP_LEDGER_SYSTEM_SECTION);
    const expectedTools = ["ctx_clip", "ctx_compact", "ctx_rebase", "ctx_status", "ctx_index", "ctx_recall"];
    expect(harness.tools.getAll().map((tool) => tool.name)).toEqual(
      expect.arrayContaining(expectedTools),
    );
    expect(assembly.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(expectedTools),
    );

    const textOf = (blocks: readonly unknown[]): string =>
      blocks
        .map((block) => {
          const value = block as { type?: string; text?: string };
          return value.type === "text" ? value.text ?? "" : "";
        })
        .join("\n");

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
      pending_layout: Array<{ ref: string }>;
    };
    expect(value.status).toBe("ok");
    expect(textOf(outcome.content)).toContain("剪报机状态：");
    expect(textOf(outcome.content)).toContain("待写版面：");
    const refs = value.pending_layout.map((item) => item.ref);
    expect(refs.length).toBeGreaterThanOrEqual(2);

    const clipBatch = await harness.tools.execute({
      agent,
      signal,
      calls: [
        {
          type: "tool-call",
          id: "call-clip" as never,
          name: "ctx_clip",
          arguments: JSON.stringify({
            segments: refs.map((ref) => ({ ref, summary: "工具链剪报-" + ref })),
          }),
        },
      ],
    });
    const clipOutcome = clipBatch.results[0]!.result;
    expect(clipOutcome.isError).toBe(false);
    if (clipOutcome.isError) throw new Error("ctx_clip failed");
    expect(textOf(clipOutcome.content)).toContain("剪报已贴好");
    expect(textOf(clipOutcome.content)).toContain(refs[0]!);
    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string; kind: string }>;
    };
    expect(state.checkpoints.map((cp) => cp.ref)).toEqual(refs);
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












