import { describe, expect, it } from "vitest";
import { peekTextRefsForSessionSeq, textRefForSessionSeq } from "../ts-dsh/text-refs.ts";
import { createDshHarness } from "./helpers/dsh-harness.ts";

function longText(prefix: string, repeat: number): string {
  return prefix + " " + "alpha beta gamma ".repeat(repeat);
}

describe("统一规范 m 编号", () => {
  it("剪报页正文/范围/上下文调用/召回统一使用自动 m 编号，不再使用事件 seq", async () => {
    const harness = await createDshHarness({
      contextWindow: 10_000,
      defaultMaxTokens: 200,
      engine: { protectedRounds: 1, reasoningReserveTokens: 0, clipGranularityTokens: 600, modelId: "test-model" },
    });
    const session = await harness.createSession("canonical-refs");
    harness.appendSystemHead(session);
    harness.addRound(session, 1, longText("UNIQUE-ORIGINAL-FIRST user round 1", 100), longText("assistant round 1", 100));
    harness.addRound(session, 2, longText("user round 2", 100), longText("assistant round 2", 100));
    harness.addRound(session, 3, longText("user round 3", 100), longText("assistant round 3", 100));
    // 先走一次模型请求派生，确保消息都拿到会话规范 m 编号。
    session.deriveMessages();
    const nodes = [...session.surface.nodes];
    const startNode = nodes[1]!;
    const endNode = nodes[nodes.length - 1]!;
    const startRef = textRefForSessionSeq(session, startNode)!;
    // assistant 不分配 m 编号；范围终点 ref 落在范围内最后一个有编号的消息（这里是 user round 3）。
    expect(textRefForSessionSeq(session, endNode)).toBeUndefined();
    expect(peekTextRefsForSessionSeq(session, endNode)).toHaveLength(0);
    const endRef = [...nodes]
      .reverse()
      .map((seq) => textRefForSessionSeq(session, seq))
      .find((ref): ref is string => ref !== undefined)!;
    expect(endRef).toBeDefined();
    expect(peekTextRefsForSessionSeq(session, startNode).length).toBeGreaterThan(0);
    expect(Number(startRef.slice(1))).not.toBe(startNode);

    const agent = harness.agentFor(session);
    const signal = new AbortController().signal;
    const result = await harness.engine.compactRegion(startNode, endNode, agent, signal);
    expect(result.shadowedSeqs.length).toBeGreaterThan(0);

    const events = await session.readEvents();
    const pageEvent = [...events].reverse().find(
      (event) => event.type === "user/message"
        && (event.data.source as { kind?: string }).kind === "compact-checkpoint",
    );
    expect(pageEvent).toBeDefined();
    const pageData = pageEvent!.data as { content?: Array<{ type?: string; text?: string }> };
    const pageText = (pageData.content ?? [])
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("\n");
    expect(pageText).toContain(`本页替掉 ${startRef}–${endRef}`);
    expect(pageText).toContain(`- ${startRef}（用户`);
    // assistant 不分配 m 编号，剪报页里不能出现带 m 编号的助手条目。
    expect(pageText).not.toMatch(/- m\d+（助手/u);

    const recall = await harness.engine.executeTool(
      "ctx_recall",
      { refs: [startRef], max_tokens: 5000 },
      agent,
      signal,
    );
    expect(recall.status).toBe("ok");
    const recalled = recall.recalled as Array<{ origin: string; content: string }>;
    expect(recalled.some((item) => item.origin === startRef && item.content.includes("UNIQUE-ORIGINAL-FIRST"))).toBe(true);

    // 未登记的 m 编号只报缺失，绝不回退成事件 seq。
    const missing = await harness.engine.executeTool(
      "ctx_recall",
      { refs: ["m999999"], max_tokens: 500 },
      agent,
      signal,
    );
    expect(missing.status).toBe("ok");
    expect(missing.missing).toEqual(["m999999"]);
    expect((missing.recalled as unknown[]).length).toBe(0);
  });
});