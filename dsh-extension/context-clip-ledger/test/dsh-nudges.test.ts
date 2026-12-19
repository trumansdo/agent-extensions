import { describe, expect, it } from "vitest";
import type { Session, UserMessage } from "@deepseek-ai/dsh-session";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { createDshHarness, type DshHarness } from "./helpers/dsh-harness.ts";

const WINDOW = 10_000;
const INTERNAL = /账本|ledger|checkpoint|compaction|epoch|frontier|Floor\s*=|Total\s*=|S\/C\/R\/T/i;

function longText(prefix: string, repeat: number): string {
  return prefix + " " + "alpha beta gamma ".repeat(repeat);
}

function waterfallOf<T>(harness: DshHarness) {
  const api = harness.ctx as unknown as {
    waterfall: (name: string, data: unknown, next: () => Promise<unknown>) => Promise<T>;
  };
  return (name: string, data: unknown, next: () => Promise<unknown>): Promise<T> =>
    api.waterfall(name, data, next);
}

function startStep(session: Session, turn: number): void {
  session.append("turn/start", { turn });
  session.append("step/start", { turn, step: 1 });
}

function closeStepAndTurn(session: Session, turn: number): void {
  session.append("step/end", { turn, step: 1 });
  session.append("turn/end", { turn, reason: { kind: "completed" } });
}

function appendRound(harness: DshHarness, session: Session, turn: number, repeat = 120): void {
  harness.addRound(
    session,
    turn,
    longText("user round " + turn, repeat),
    longText("assistant round " + turn, repeat),
  );
  harness.closeTurn(session, turn);
}

describe("pre-step 自动剪报（零模型 + 边界模型兜底）", () => {
  it("自动 compact 后的日常补页：无 nudge、直接落确定性剪报页", async () => {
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
    const session = await harness.createSession("engine-auto-clip");
    harness.appendSystemHead(session);
    for (let turn = 1; turn <= 8; turn += 1) appendRound(harness, session, turn);
    const agent = harness.agentFor(session);
    const signal = new AbortController().signal;

    startStep(session, 9);
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续任务。" }],
      source: { kind: "user" },
    });
    const compactStep = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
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
    expect(compactStep.kind).toBe("enter");
    expect(compactStep.messages).toHaveLength(1);
    session.append("user/message", incoming, { surfaceOp: "append" });
    closeStepAndTurn(session, 9);

    appendRound(harness, session, 10);
    startStep(session, 11);
    const incoming2 = createUserMessage({
      content: [{ type: "text", text: "继续下一步。" }],
      source: { kind: "user" },
    });
    const clipStep = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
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
    expect(clipStep.kind).toBe("enter");
    expect(clipStep.messages).toHaveLength(1);
    expect(clipStep.messages[0]!.source.kind).toBe("user");

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string; kind: string; summarySeq: number }>;
    };
    const clipPages = state.checkpoints.filter((cp) => cp.kind === "clip");
    expect(clipPages.length).toBeGreaterThan(0);
    expect(clipPages.every((cp) => cp.ref.startsWith("c"))).toBe(true);

    const events = await session.readEvents();
    const lastSummary = events[clipPages[clipPages.length - 1]!.summarySeq]!;
    expect(lastSummary.type).toBe("compaction/summary");
    if (lastSummary.type === "compaction/summary") {
      const text = (lastSummary.data.rawOutput ?? [])
        .map((block) => String((block as { text?: unknown }).text ?? ""))
        .join("\n");
      expect(text).toContain("ctx_recall");
      expect(text).not.toMatch(INTERNAL);
      expect("llmStreamCall" in lastSummary.data).toBe(false);
      expect(String(lastSummary.data.model ?? "")).toMatch(/^clip-rules-/);
    }
  });

  it("底座顶到上限时自动确定性 rebase，不发 nudge、下一页为 R 新纪元", async () => {
    const harness = await createDshHarness({
      contextWindow: WINDOW,
      defaultMaxTokens: 200,
      engine: {
        protectedRounds: 3,
        reasoningReserveTokens: 0,
        minSegmentTokens: 1,
        modelId: "test-model",
      },
    });
    const session = await harness.createSession("engine-auto-rebase");
    harness.appendSystemHead(session);
    harness.addRound(session, 1, longText("user old", 30), longText("assistant old", 30));
    harness.addRound(session, 2, longText("user old", 30), longText("assistant old", 30));
    harness.addRound(session, 3, longText("user huge", 420), longText("assistant huge", 420));
    harness.addRound(session, 4, longText("user huge", 420), longText("assistant huge", 420));
    harness.closeTurn(session, 4);
    startStep(session, 5);
    const agent = harness.agentFor(session);
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续任务。" }],
      source: { kind: "user" },
    });
    const result = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
      "agent/pre-step",
      {
        agent,
        messages: [incoming],
        turn: 5,
        step: 1,
        signal: new AbortController().signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming] }),
    );
    expect(result.kind).toBe("enter");
    expect(result.messages).toHaveLength(1);

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      rebaseEpoch: number;
      checkpoints: Array<{ ref: string; kind: string }>;
    };
    expect(state.rebaseEpoch).toBe(2);
    expect(state.checkpoints).toHaveLength(1);
    expect(state.checkpoints[0]).toMatchObject({ ref: "R2", kind: "rebase" });
    const events = await session.readEvents();
    const summaries = events.filter((event) => event.type === "compaction/summary");
    expect(summaries.length).toBeGreaterThan(0);
    for (const summary of summaries) {
      if (summary.type !== "compaction/summary") continue;
      expect("llmStreamCall" in summary.data).toBe(false);
      expect(String(summary.data.model ?? "")).toMatch(/^clip-rules-/);
    }
  });

  it("按实际路由 modelId 应用 models 覆盖（阈值随模型变化，触发自动装订）", async () => {
    const run = async (index: number, engineExtra: Record<string, unknown>) => {
      const harness = await createDshHarness({
        contextWindow: 12_000,
        defaultMaxTokens: 200,
        engine: {
          protectedRounds: 1,
          reasoningReserveTokens: 0,
          clipGranularityTokens: 600,
          minGrowthTokens: 1_000_000,
          modelId: "test-model",
          ...engineExtra,
        },
      });
      const session = await harness.createSession("engine-model-config-" + index);
      harness.appendSystemHead(session);
      for (let turn = 1; turn <= 4; turn += 1) appendRound(harness, session, turn);
      startStep(session, 5);
      const incoming = createUserMessage({
        content: [{ type: "text", text: "继续任务。" }],
        source: { kind: "user" },
      });
      const result = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
        "agent/pre-step",
        {
          agent: harness.agentFor(session),
          messages: [incoming],
          turn: 5,
          step: 1,
          signal: new AbortController().signal,
          modelSelection: { provider: "test", model: "test-model" },
        },
        async () => ({ kind: "enter", messages: [incoming] }),
      );
      const state = session.readonlyView().getState("clip-ledger")?.value as {
        checkpoints: Array<{ kind: string }>;
      };
      return { result, checkpoints: state.checkpoints };
    };

    const defaultRun = await run(0, {});
    expect(defaultRun.result.messages).toHaveLength(1);
    expect(defaultRun.checkpoints).toHaveLength(0);

    const modelRun = await run(1, {
      models: {
        "test-model": {
          thresholds: { compact: { percent: 30, absolute: 0 } },
        },
      },
    });
    expect(modelRun.result.messages).toHaveLength(1);
    expect(modelRun.checkpoints.some((cp) => cp.kind === "compact")).toBe(true);
  });
});