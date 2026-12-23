import { describe, expect, it } from "vitest";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { createDshHarness } from "./helpers/dsh-harness.ts";

function longText(prefix: string, repeat: number): string {
  return prefix + " " + "alpha beta gamma ".repeat(repeat);
}

describe("长会话检查点连续性", () => {
  it("force/rebase 后继续自动 clip，活跃检查点链始终连续，中间不夹 raw 断点", async () => {
    const harness = await createDshHarness({
      contextWindow: 10_000,
      defaultMaxTokens: 100,
      engine: {
        protectedRounds: 2,
        reasoningReserveTokens: 0,
        clipGranularityTokens: 500,
        minGrowthTokens: 1,
        maxClipRounds: 13,
        minSegmentTokens: 100,
        modelId: "test-model",
      },
    });
    const session = await harness.createSession("checkpoint-continuity");
    harness.appendSystemHead(session);
    const api = harness.ctx as unknown as {
      waterfall: (name: string, data: unknown, next: () => Promise<unknown>) => Promise<unknown>;
    };
    const agent = harness.agentFor(session);

    for (let turn = 1; turn <= 100; turn += 1) {
      session.append("turn/start", { turn });
      session.append("step/start", { turn, step: 1 });
      const incoming = createUserMessage({
        content: [{ type: "text", text: longText("user " + turn, 40) }],
        source: { kind: "user" },
      });
      await api.waterfall("agent/pre-step", {
        agent,
        messages: [incoming],
        turn,
        step: 1,
        signal: new AbortController().signal,
        modelSelection: { provider: "test", model: "test-model" },
      }, async () => ({ kind: "enter", messages: [incoming] }));
      session.append("user/message", incoming, { surfaceOp: "append" });
      session.append("assistant/message", {
        turn,
        step: 1,
        message: {
          id: ("a-" + turn) as never,
          role: "assistant",
          content: [{ type: "text", text: longText("assistant " + turn, 40) }],
          source: { kind: "model", provider: "test", model: "test-model" },
        },
        stream: [],
      }, { surfaceOp: "append" });
      session.append("step/end", { turn, step: 1 });
      session.append("turn/end", { turn, reason: { kind: "completed" } });
    }

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string; kind: string; nodeSeq: number }>;
    };
    const seqs = session.surface.nodes as unknown as number[];
    const checkpointSeqs = new Set(state.checkpoints.map((cp) => cp.nodeSeq));
    const positions = seqs.map((seq, pos) => (checkpointSeqs.has(seq) ? pos : -1)).filter((pos) => pos >= 0);
    expect(positions.length).toBeGreaterThanOrEqual(2);
    const between = positions[0]! <= positions[positions.length - 1]!
      ? seqs.slice(positions[0]!, positions[positions.length - 1]! + 1)
        .filter((seq) => !checkpointSeqs.has(seq))
      : [];
    expect(between).toEqual([]);
  });
});