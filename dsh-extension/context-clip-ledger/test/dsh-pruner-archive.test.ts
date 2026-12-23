import { expect, it } from "vitest";
import { validateSessionLog, type SessionStore } from "@deepseek-ai/dsh-session-store";
import { ToolCallId, createToolResultMessage, createUserMessage, freezeMessage } from "@deepseek-ai/dsh-llm";
import { CompactionId, compactCheckpointSource } from "@deepseek-ai/dsh-compaction";
import type { SessionEvent } from "@deepseek-ai/dsh-session";
import { createDshHarness } from "./helpers/dsh-harness.ts";
import { textRefsForSessionSeq } from "../ts-dsh/text-refs.ts";

it("real DSH pruner replace chain is valid and recallable through archive", async () => {
  const harness = await createDshHarness({
    contextWindow: 10_000,
    defaultMaxTokens: 200,
    engine: { protectedRounds: 1, reasoningReserveTokens: 0, clipGranularityTokens: 600, modelId: "test-model" },
  });
  const session = await harness.createSession("engine-pruner-real");
  harness.appendSystemHead(session);
  const long = (p: string) => p + " " + "alpha beta gamma ".repeat(120);
  const callId = ToolCallId("call-unique-1");
  let originalResultSeq = -1;
  let originalResultEvent: SessionEvent<"tool/result"> | undefined;
  for (let turn = 1; turn <= 8; turn += 1) {
    session.append("turn/start", { turn });
    session.append("step/start", { turn, step: 1 });
    session.append("user/message", {
      id: ("u-" + turn) as never,
      role: "user",
      content: [{ type: "text", text: long("user round " + turn) }],
      source: { kind: "user" },
    }, { surfaceOp: "append" });
    if (turn === 3) {
      session.append("assistant/message", {
        turn, step: 1,
        message: {
          id: "a-tool" as never, role: "assistant",
          content: [{ type: "tool-call", id: callId, name: "read", arguments: "{}" }],
          source: { kind: "model", provider: "test", model: "test-model" },
        },
        stream: [],
      }, { surfaceOp: "append" });
      session.append("tool/call", { turn, step: 1, callId, name: "read", arguments: "{}" });
      const resultMsg = createToolResultMessage({
        callId,
        content: [{ type: "text", text: "HEAD " + "x".repeat(200) + " UNIQUE-TOOL-ORIGINAL-MIDDLE " + "y".repeat(200) + " TAIL" }],
        isError: false,
      });
      originalResultEvent = session.append("tool/result", { turn, step: 1, message: resultMsg }, { surfaceOp: "append" });
      originalResultSeq = originalResultEvent.seq;
      session.append("step/end", { turn, step: 1 });
      session.append("step/start", { turn, step: 2 });
      session.append("assistant/message", {
        turn, step: 2,
        message: { id: "a-3" as never, role: "assistant", content: [{ type: "text", text: long("assistant round 3 answer") }], source: { kind: "model", provider: "test", model: "test-model" } },
        stream: [],
      }, { surfaceOp: "append" });
      session.append("step/end", { turn, step: 2 });
    } else {
      session.append("assistant/message", {
        turn, step: 1,
        message: { id: ("a-" + turn) as never, role: "assistant", content: [{ type: "text", text: long("assistant round " + turn + " answer") }], source: { kind: "model", provider: "test", model: "test-model" } },
        stream: [],
      }, { surfaceOp: "append" });
      session.append("step/end", { turn, step: 1 });
    }
    if (turn < 8) session.append("turn/end", { turn, reason: { kind: "completed" } });
  }

  if (originalResultEvent === undefined) throw new Error("tool result was not appended");

  // 模拟 DSH 自带 tool-result-pruner 的 surface replace（消息形状、surfaceOp、sourceEventSeqs 与真实 pruner 一致）
  const pruned = freezeMessage({
    ...originalResultEvent.data.message,
    content: [{ type: "text", text: "HEAD [... tool result middle pruned ...] TAIL" }],
  });
  const appendAny = session.append.bind(session) as unknown as (type: string, data: unknown) => SessionEvent;
  appendAny("compaction/prune", {
    shadowedRange: { start: originalResultSeq, end: originalResultSeq },
    shadowedSeqs: [originalResultSeq],
    shadowedTokenCount: 123,
  });
  session.append("tool/result", { ...originalResultEvent.data, message: pruned }, {
    surfaceOp: { op: "replace", startSeq: originalResultSeq as never, endSeq: originalResultSeq as never },
    sourceEventSeqs: [originalResultSeq as never],
  });

  const eventsBeforeCompact = await session.readEvents();
  expect(eventsBeforeCompact.some((event) => event.seq === originalResultSeq)).toBe(true);
  const user3 = eventsBeforeCompact.find((event) => event.type === "user/message" && JSON.stringify(event.data.content).includes("user round 3"));
  const assistant6 = [...eventsBeforeCompact].reverse().find((event) => event.type === "assistant/message" && JSON.stringify(event.data.message.content).includes("assistant round 6"));
  expect(user3).toBeTruthy();
  expect(assistant6).toBeTruthy();

  const agent = harness.agentFor(session);
  const signal = new AbortController().signal;
  const compacted = await harness.engine.compactRegion(user3!.seq as never, assistant6!.seq as never, agent);
  expect(compacted.shadowedSeqs.length).toBeGreaterThan(0);

  const idx = await harness.engine.executeTool("ctx_index", { query: "UNIQUE-TOOL-ORIGINAL-MIDDLE" }, agent, signal);
  expect(idx.status).toBe("ok");
  const matches = idx.matches as Array<{ ref: string }>;
  expect(matches.length).toBeGreaterThan(0);



  const rec = await harness.engine.executeTool("ctx_recall", { refs: [matches[0]!.ref], max_tokens: 5000 }, agent, signal);
  expect(rec.status).toBe("ok");
  const recalled = rec.recalled as Array<{ content: string }>;
  expect(recalled.some((item) => item.content.includes("UNIQUE-TOOL-ORIGINAL-MIDDLE"))).toBe(true);
  expect(recalled.some((item) => item.content.includes("tool result middle pruned"))).toBe(false);

  const finalEvents = await session.readEvents();
  expect(() => validateSessionLog(
    session.header,
    finalEvents,
    session.inheritedEventCount,
    undefined,
    (harness.ctx.sessions as SessionStore).messageProjections,
  )).not.toThrow();
});


it("legacy compaction-basic checkpoint：不冒充剪报页，原消息仍可按 m 编号召回", async () => {
  const harness = await createDshHarness({
    contextWindow: 10_000,
    defaultMaxTokens: 200,
    engine: { protectedRounds: 1, reasoningReserveTokens: 0, clipGranularityTokens: 600, modelId: "test-model" },
  });
  const session = await harness.createSession("engine-legacy-checkpoint");
  harness.appendSystemHead(session);
  const long = (p: string) => p + " " + "alpha beta gamma ".repeat(120);
  harness.addRound(session, 1, long("LEGACY-OLD-UNIQUE user round 1"), long("old answer 1"));
  harness.addRound(session, 2, long("user round 2"), long("old answer 2"));
  harness.addRound(session, 3, long("user round 3"), long("old answer 3"));

  const surfaceBefore = [...session.surface.nodes];
  const shadowed = surfaceBefore.slice(1, 5);
  expect(shadowed).toHaveLength(4);
  const legacyOldRef = textRefsForSessionSeq(session, shadowed[0]!)[0];
  expect(legacyOldRef).toBeDefined();
  const compactionId = CompactionId("legacy-cid");
  const startEvent = session.append("compaction/start", { compactionId, turn: 3 });
  // 本 fixture 仅模拟宿主旧 compaction-basic 的历史页（兼容性输入），不是本插件生成路径。
  const summaryEvent = session.append("compaction/summary", {
    compactionId,
    summary: [{ type: "text", text: "This is an automatically generated checkpoint condensing an earlier span." }],
    rawOutput: [{ type: "text", text: "raw output" }],
    llmStreamCall: true,
    shadowedRange: { start: shadowed[0]!, end: shadowed[shadowed.length - 1]! },
    shadowedSeqs: shadowed,
    shadowedTokenCount: 1234,
    provider: "deepseek-official",
    model: "deepseek-flash",
  } as never);
  const checkpoint = createUserMessage({
    content: [{ type: "text", text: "This is an automatically generated checkpoint condensing an earlier span." }],
    source: compactCheckpointSource(compactionId),
  });
  session.append("user/message", checkpoint, {
    surfaceOp: { op: "replace", startSeq: shadowed[0]!, endSeq: shadowed[shadowed.length - 1]! },
    sourceEventSeqs: [startEvent.seq, summaryEvent.seq, ...shadowed],
  });
  session.append("compaction/end", { compactionId, turn: 3 });

  for (let turn = 4; turn <= 8; turn += 1) {
    harness.addRound(session, turn, long("user round " + turn), long("assistant round " + turn));
  }

  const agent = harness.agentFor(session);
  const signal = new AbortController().signal;
  const status = await harness.engine.executeTool("ctx_status", {}, agent, signal);
  expect(status.status).toBe("ok");
  expect(status.clipped_pages).toBe(0);

  // Legacy <compacted-summary> 没有 <ctx ref>，不生成剪报页；原始消息仍可按 m 编号调阅。



  const rec = await harness.engine.executeTool("ctx_recall", { refs: [legacyOldRef!], max_tokens: 4000 }, agent, signal);
  expect(rec.status).toBe("ok");
  const recalled = rec.recalled as Array<{ content: string }>;
  expect(recalled.some((item) => item.content.includes("LEGACY-OLD-UNIQUE"))).toBe(true);

  const finalEvents = await session.readEvents();
  expect(() => validateSessionLog(
    session.header,
    finalEvents,
    session.inheritedEventCount,
    undefined,
    (harness.ctx.sessions as SessionStore).messageProjections,
  )).not.toThrow();
});

