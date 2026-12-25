import { describe, expect, it } from "vitest";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { createDshHarness, type DshHarness } from "./helpers/dsh-harness.ts";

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

describe("模型窗口解析临时失败不得永久禁用门控", () => {
  it("首次 resolveModelInfo 失败后，下一次 pre-step 会重试并正常自动成批装订", async () => {
    const harness = await createDshHarness({
      contextWindow: 10_000,
      defaultMaxTokens: 200,
      llmFailures: 1,
      engine: {
        protectedRounds: 1,
        reasoningReserveTokens: 0,
        clipGranularityTokens: 600,
        modelId: "test-model",
      },
    });
    const session = await harness.createSession("model-window-retry");
    harness.appendSystemHead(session);
    for (let turn = 1; turn <= 8; turn += 1) {
      harness.addRound(
        session,
        turn,
        longText("user round " + turn, 120),
        longText("assistant round " + turn, 120),
      );
    }
    harness.closeTurn(session, 8);
    session.append("turn/start", { turn: 9 });
    session.append("step/start", { turn: 9, step: 1 });
    const agent = harness.agentFor(session);
    const incoming = createUserMessage({
      content: [{ type: "text", text: "继续任务。" }],
      source: { kind: "user" },
    });
    const runPreStep = () =>
      waterfallOf<{ kind: string; messages: unknown[] }>(harness)(
        "agent/pre-step",
        {
          agent,
          messages: [incoming],
          turn: 9,
          step: 1,
          signal: new AbortController().signal,
          modelSelection: { provider: "test", model: "test-model" },
        },
        async () => ({ kind: "enter", messages: [incoming] }),
      );

    const first = await runPreStep();
    expect(first.messages).toHaveLength(1);
    let state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ kind: string }>;
    };
    expect(state.checkpoints).toHaveLength(0);

    const second = await runPreStep();
    expect(second.messages).toHaveLength(1);
    state = session.readonlyView().getState("clip-ledger")?.value as typeof state;
    expect(state.checkpoints.length).toBeGreaterThan(0);
    expect(state.checkpoints.every((cp) => cp.kind === "clip")).toBe(true);
  });
});