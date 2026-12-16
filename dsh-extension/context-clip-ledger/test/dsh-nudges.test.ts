import { describe, expect, it } from "vitest";
import type { UserMessage } from "@deepseek-ai/dsh-session";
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

function userText(message: UserMessage): string {
  return message.content
    .filter((block) => block.type === "text")
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("");
}

describe("pre-step 剪报版面提示（真实 DSH waterfall + tokenMeter）", () => {
  it("nudge_clip：成批装订后的日常补页版面使用剪报语言", async () => {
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
    const session = await harness.createSession("engine-nudge-clip");
    harness.appendSystemHead(session);
    for (let turn = 1; turn <= 8; turn += 1) {
      harness.addRound(
        session,
        turn,
        longText("user round " + turn, 120),
        longText("assistant round " + turn, 120),
      );
    }
    const agent = harness.agentFor(session);
    const signal = new AbortController().signal;
    const status = await harness.engine.executeTool("ctx_status", {}, agent, signal);
    const layout = status.pending_layout as Array<{ range: string }>;
    expect(layout.length).toBeGreaterThan(0);
    const parseRange = (range: string) => {
      const match = /^m(\d+)–m(\d+)$/u.exec(range);
      if (!match) throw new Error("unexpected range label: " + range);
      return { start: "m" + match[1], end: "m" + match[2] };
    };
    const compact = await harness.engine.executeTool(
      "ctx_compact",
      { segments: layout.map((item) => ({ range: parseRange(item.range), summary: "成批装订摘要。" })) },
      agent,
      signal,
    );
    expect(compact.status).toBe("ok");

    harness.addRound(session, 9, longText("user round 9", 120), longText("assistant round 9", 120));
    harness.closeTurn(session, 9);
    session.append("turn/start", { turn: 10 });
    session.append("step/start", { turn: 10, step: 1 });
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续任务。" }],
      source: { kind: "user" },
    });
    const result = await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
      "agent/pre-step",
      {
        agent,
        messages: [incoming],
        turn: 10,
        step: 1,
        signal,
        modelSelection: { provider: "test", model: "test-model" },
      },
      async () => ({ kind: "enter", messages: [incoming] }),
    );
    expect(result.kind).toBe("enter");
    expect(result.messages).toHaveLength(2);
    const nudgeText = userText(result.messages[1]!);
    expect(nudgeText).toContain("剪报册该补页了");
    expect(nudgeText).toContain("ctx_clip");
    expect(nudgeText).not.toMatch(INTERNAL);
  });

  it("nudge_rebase：底座顶到上限时的整本重编提示与真实 floor 判定一致", async () => {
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
    const session = await harness.createSession("engine-nudge-rebase");
    harness.appendSystemHead(session);
    harness.addRound(session, 1, longText("user old", 30), longText("assistant old", 30));
    harness.addRound(session, 2, longText("user old", 30), longText("assistant old", 30));
    harness.addRound(session, 3, longText("user huge", 420), longText("assistant huge", 420));
    harness.addRound(session, 4, longText("user huge", 420), longText("assistant huge", 420));
    harness.closeTurn(session, 4);
    session.append("turn/start", { turn: 5 });
    session.append("step/start", { turn: 5, step: 1 });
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
    expect(result.messages).toHaveLength(2);
    const nudgeText = userText(result.messages[1]!);
    expect(nudgeText).toContain("整本重编");
    expect(nudgeText).toContain("ctx_rebase");
    expect(nudgeText).not.toMatch(INTERNAL);
  });

  it("按实际路由 modelId 应用 models 覆盖（阈值随模型变化）", async () => {
    const run = async (index: number, engineExtra: Record<string, unknown>) => {
      const harness = await createDshHarness({
        contextWindow: WINDOW,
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
      for (let turn = 1; turn <= 3; turn += 1) {
        harness.addRound(
          session,
          turn,
          longText("user round " + turn, 120),
          longText("assistant round " + turn, 120),
        );
      }
      harness.closeTurn(session, 3);
      session.append("turn/start", { turn: 4 });
      session.append("step/start", { turn: 4, step: 1 });
      const incoming = createUserMessage({
        content: [{ type: "text", text: "继续任务。" }],
        source: { kind: "user" },
      });
      return await waterfallOf<{ kind: string; messages: UserMessage[] }>(harness)(
        "agent/pre-step",
        {
          agent: harness.agentFor(session),
          messages: [incoming],
          turn: 4,
          step: 1,
          signal: new AbortController().signal,
          modelSelection: { provider: "test", model: "test-model" },
        },
        async () => ({ kind: "enter", messages: [incoming] }),
      );
    };

    const defaultRun = await run(0, {});
    expect(defaultRun.messages).toHaveLength(1);
    const modelRun = await run(1, {
      models: {
        "test-model": {
          thresholds: { compact: { percent: 25, absolute: 0 } },
        },
      },
    });
    expect(modelRun.messages).toHaveLength(2);
    expect(userText(modelRun.messages[1]!)).toContain("ctx_compact");
  });
});



