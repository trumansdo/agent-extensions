import { describe, expect, it } from "vitest";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { createDshHarness, type DshHarness } from "./helpers/dsh-harness.ts";

const INTERNAL = /账本|ledger|checkpoint|compaction|epoch|frontier|Floor\s*=|Total\s*=/i;

function longText(prefix: string, repeat: number): string {
  return prefix + " " + "alpha beta gamma ".repeat(repeat);
}

async function boundaryHarness(modelFallback: boolean): Promise<{
  harness: DshHarness;
  session: Awaited<ReturnType<DshHarness["createSession"]>>;
  incoming: ReturnType<typeof createUserMessage>;
  runPreStep: () => Promise<{ kind: string; messages: ReturnType<typeof createUserMessage>[] }>;
}> {
  const harness = await createDshHarness({
    contextWindow: 10_000,
    defaultMaxTokens: 0,
    engine: {
      protectedRounds: 3,
      reasoningReserveTokens: 0,
      minSegmentTokens: 1,
      minGrowthTokens: 1_000_000,
      modelId: "test-model",
      modelFallback,
      thresholds: { clip: { percent: 0, absolute: 900 } },
    },
  });
  const session = await harness.createSession("boundary-" + String(modelFallback));
  harness.appendSystemHead(session);
  harness.addRound(session, 1, "old tiny round one", "old tiny assistant one");
  harness.addRound(session, 2, "old tiny round two", "old tiny assistant two");
  harness.addRound(session, 3, longText("user r3", 50), longText("assistant r3", 50));
  harness.addRound(session, 4, longText("user r4", 50), longText("assistant r4", 50));
  harness.closeTurn(session, 4);
  session.append("turn/start", { turn: 5 });
  session.append("step/start", { turn: 5, step: 1 });
  const incoming = createUserMessage({
    content: [{ type: "text", text: "继续。" }],
    source: { kind: "user" },
  });
  const api = harness.ctx as unknown as {
    waterfall: (name: string, data: unknown, next: () => Promise<unknown>) => Promise<{
      kind: string;
      messages: ReturnType<typeof createUserMessage>[];
    }>;
  };
  const runPreStep = () =>
    api.waterfall(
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
  return { harness, session, incoming, runPreStep };
}

describe("最后边界模型兜底", () => {
  it("确定性 rebase 压不动时只发一次边界提示；模型按提示范围重编成功并清掉兜底", async () => {
    const { harness, session, incoming, runPreStep } = await boundaryHarness(true);
    const first = await runPreStep();
    expect(first.messages).toHaveLength(2);
    const nudge = first.messages[1]!;
    const nudgeText = nudge.content
      .filter((block) => block.type === "text")
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("\n");
    expect(nudgeText).toContain("ctx_rebase");
    expect(nudgeText).toContain("压缩上限");
    const startMatch = /"start":"(m\d+)"/.exec(nudgeText);
    expect(startMatch).not.toBeNull();
    const startRef = startMatch![1]!;
    // 范围末尾是 assistant（不分配 m 编号），提示不提供 end；ctx_rebase 最后一段省略 end 覆盖到范围末尾。
    const endMatch = /"end":"(m\d+)"/.exec(nudgeText);
    expect(endMatch).toBeNull();
    expect(nudgeText).toContain(`${startRef}–末尾`);
    expect(nudgeText).not.toMatch(INTERNAL);

    // 模型忽略提示时，不重复注入边界提示
    const ignored = await runPreStep();
    expect(ignored.messages).toHaveLength(1);

    // 真实 DSH 在 pre-step 后把 incoming 消息追加到 surface；模型随后调用 ctx_rebase
    session.append("user/message", incoming, { surfaceOp: "append" });
    const agent = harness.agentFor(session);
    const result = await harness.engine.executeTool(
      "ctx_rebase",
      {
        segments: [
          {
            range: { start: startRef },
            summary: "最后重编：保留目标与关键约束，旧原文留档案馆。",
          },
        ],
      },
      agent,
      new AbortController().signal,
    );
    expect(result.status).toBe("ok");
    expect(result.refs).toEqual(["R2"]);

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      rebaseEpoch: number;
      checkpoints: Array<{ ref: string; kind: string }>;
    };
    expect(state.rebaseEpoch).toBe(2);
    expect(state.checkpoints).toHaveLength(1);
    expect(state.checkpoints[0]).toMatchObject({ ref: "R2", kind: "rebase" });

    const recall = await harness.engine.executeTool(
      "ctx_recall",
      { refs: ["R2"], max_tokens: 5000 },
      agent,
      new AbortController().signal,
    );
    expect(recall.status).toBe("ok");
    const recalled = recall.recalled as Array<{ content: string }>;
    expect(recalled.some((item) => item.content.includes("old tiny round one"))).toBe(true);
  });

  it("关闭边界模型兜底时不发提示、也不调用 ctx_rebase，保持零模型", async () => {
    const { harness, session, runPreStep } = await boundaryHarness(false);
    const first = await runPreStep();
    expect(first.messages).toHaveLength(1);
    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: unknown[];
    };
    expect(state.checkpoints).toHaveLength(0);

    const result = await harness.engine.executeTool(
      "ctx_rebase",
      {
        segments: [
          {
            range: { start: "m3", end: "m10" },
            summary: "不应被允许。",
          },
        ],
      },
      harness.agentFor(session),
      new AbortController().signal,
    );
    expect(result).toMatchObject({ status: "error", code: "no_pending_plan" });
  });
});