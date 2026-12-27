import { describe, expect, it } from "vitest";
import type { Message } from "@deepseek-ai/dsh-llm";
import { SessionSeq, type Session } from "@deepseek-ai/dsh-session";
import { createDshHarness } from "./helpers/dsh-harness.ts";
import { createClipLedgerSurfaceProjectionDefinition } from "../ts-dsh/surface-projection.ts";
import { ensureSessionTextRefs, TEXT_REF_EVENT_TYPE } from "../ts-dsh/text-refs.ts";

function longText(prefix: string, repeat: number): string {
  return prefix + " " + "alpha beta gamma ".repeat(repeat);
}

function replayProjection(events: readonly any[], protectedRounds = 1) {
  const definition = createClipLedgerSurfaceProjectionDefinition(protectedRounds);
  let state = definition.init();
  for (const event of events) state = definition.apply(state, event);
  return state;
}

function mOnly(refs: readonly string[] | undefined): string[] {
  return (refs ?? []).filter((ref) => /^m\d+$/u.test(ref));
}

function textOf(message: Message): string {
  if (!Array.isArray(message.content)) return "";
  return message.content
    .filter((block): block is { type: "text"; text: string } => block !== null && typeof block === "object" && (block as any).type === "text" && typeof (block as any).text === "string")
    .map((block) => block.text)
    .join("\n");
}

function requestMRefs(message: Message): string[] {
  if (message.role === "system" || message.role === "assistant") return [];
  if (!Array.isArray(message.content)) return [];
  const refs: string[] = [];
  for (const block of message.content) {
    if (block === null || typeof block !== "object") continue;
    if ((block as any).type !== "text" || typeof (block as any).text !== "string") continue;
    const match = /<ctx\s+ref\s*=\s*"(m\d+)"\s*\/>/u.exec((block as any).text);
    if (match !== null) refs.push(match[1]!);
  }
  return refs;
}

function assertDerivedMatchesProjection(
  session: Session,
  derived: readonly Message[],
  ctxRefs: Record<string, string[]>,
): void {
  const nodes = [...session.surface.nodes];
  const seqById = new Map<string, number>();
  for (const seq of nodes) {
    const event = session.eventAt(seq);
    const raw = event === undefined ? undefined : session.deriveEventMessage(event);
    const id = (raw as { id?: unknown } | undefined)?.id;
    if (typeof id === "string" && id !== "") seqById.set(id, Number(seq));
  }
  let compared = 0;
  for (const message of derived) {
    const id = (message as { id?: unknown }).id;
    if (typeof id !== "string" || id === "") continue;
    const seq = seqById.get(id);
    if (seq === undefined) continue;
    expect(requestMRefs(message), `seq ${seq} (${message.role})`).toEqual(mOnly(ctxRefs[String(seq)]));
    compared += 1;
  }
  expect(compared).toBeGreaterThan(0);
}

describe("请求层 m 编号与可视化投影绝对对应", () => {
  it("真实 Session（含 compact 替换页）请求与投影逐条一致；移除记录后投影不伪造编号", async () => {
    const harness = await createDshHarness({
      contextWindow: 10_000,
      defaultMaxTokens: 200,
      engine: {
        protectedRounds: 1,
        reasoningReserveTokens: 0,
        clipGranularityTokens: 600,
        modelId: "test-model",
      },
    });
    const session = await harness.createSession("text-ref-correspondence");
    harness.appendSystemHead(session);
    for (let turn = 1; turn <= 6; turn += 1) {
      harness.addRound(
        session,
        turn,
        longText("user round " + turn, 20),
        longText("assistant round " + turn, 20),
      );
    }
    harness.closeTurn(session, 6);
    ensureSessionTextRefs(session);
    // 压缩前先走一次真实请求派生，旧消息拿到各自 m 编号并生成记录。
    const before = session.deriveMessages();
    expect(requestMRefs(before.find((message) => message.role === "user")!)).toEqual(["m1"]);

    session.append("turn/start", { turn: 7 });
    session.append("step/start", { turn: 7, step: 1 });
    const agent = harness.agentFor(session);
    const nodes = [...session.surface.nodes];
    await harness.engine.compactRegion(SessionSeq(nodes[1]!), SessionSeq(nodes[4]!), agent);

    ensureSessionTextRefs(session);
    const derived = session.deriveMessages();
    expect(derived.some((message) => message.source?.kind === "compact-checkpoint")).toBe(true);
    const checkpoint = derived.find((message) => message.source?.kind === "compact-checkpoint")!;
    expect(requestMRefs(checkpoint).length).toBeGreaterThanOrEqual(2);

    const events = await session.readEvents();
    const projected = replayProjection(events, 1);
    assertDerivedMatchesProjection(session, derived, projected.ctxRefs);

    const withoutRecords = replayProjection(
      events.filter((event) => event.type !== TEXT_REF_EVENT_TYPE),
      1,
    );
    // 没有 text-ref 记录时，投影只保留原始消息里的 m 标签；不会为旧消息自动补号。
    expect(Object.values(withoutRecords.ctxRefs).flat()).toEqual([]);
  });

  it("无 text-ref 记录日志：压缩替换后的请求层与投影层编号完全一致，新增消息继续同步续号", () => {
    const text = (value: string) => ({ type: "text" as const, text: value });
    const msg = (id: string, role: Message["role"], content: unknown[]) =>
      ({ id, role, content } as unknown as Message);
    const system = msg("sys", "system", [text("sys")]);
    const user1 = msg("u1", "user", [text("u1")]);
    const assistant1 = msg("a1", "assistant", [text("a1")]);
    const user2 = msg("u2", "user", [text("u2a"), text("u2b")]);
    const tool1 = msg("t1", "tool", [text("t1")]);
    const checkpoint = msg("cp", "user", [text("页首"), text("正文"), text("页尾")]);
    const assistant2 = msg("a2", "assistant", [text("a2")]);
    const user3 = msg("u3", "user", [text("u3")]);
    const events: any[] = [
      { seq: 0, type: "system/message", data: { message: system }, surfaceOp: "append" },
      { seq: 1, type: "user/message", data: user1, surfaceOp: "append" },
      { seq: 2, type: "assistant/message", data: { message: assistant1 }, surfaceOp: "append" },
      { seq: 3, type: "user/message", data: user2, surfaceOp: "append" },
      { seq: 4, type: "tool/result", data: { message: tool1 }, surfaceOp: "append" },
      {
        seq: 5,
        type: "user/message",
        data: { ...checkpoint, source: { kind: "compact-checkpoint" } },
        surfaceOp: { op: "replace", startSeq: 1, endSeq: 2 },
      },
      { seq: 6, type: "assistant/message", data: { message: assistant2 }, surfaceOp: "append" },
      { seq: 7, type: "user/message", data: user3, surfaceOp: "append" },
    ];
    const foldNodes = (list: readonly any[]): number[] => {
      const nodes: number[] = [];
      for (const event of list) {
        const op = event.surfaceOp;
        if (op === "append") nodes.push(event.seq);
        else if (op && op.op === "replace") {
          const start = nodes.indexOf(op.startSeq);
          const end = nodes.indexOf(op.endSeq);
          if (start >= 0 && end >= start) nodes.splice(start, end - start + 1, event.seq);
        }
      }
      return nodes;
    };
    const messageOf = (event: any): Message | undefined =>
      event.type === "user/message" ? event.data : event.data?.message;
    const nodes = foldNodes(events);
    const session = {
      id: "no-record-correspondence",
      seq: events.length,
      surface: { nodes },
      eventAt: (seq: number) => events[seq],
      deriveEventMessage: (event: any) => messageOf(event),
      deriveMessages: () => nodes.map((seq) => messageOf(events[seq])).filter(Boolean),
    } as unknown as Session;

    ensureSessionTextRefs(session);
    let derived = session.deriveMessages();
    let projected = replayProjection(events, 1);
    // 接管前已有的旧消息：请求不回填，投影也不预分配/展示假编号。
    for (const message of derived) {
      if (message.role === "system" || message.role === "assistant") continue;
      expect(requestMRefs(message)).toEqual([]);
    }
    expect(Object.values(projected.ctxRefs).flat()).toEqual([]);

    const user4 = msg("u4", "user", [text("u4")]);
    events.push({ seq: 8, type: "user/message", data: user4, surfaceOp: "append" });
    nodes.push(8);
    (session as unknown as { seq: number }).seq = events.length;
    derived = session.deriveMessages();
    const appended = derived[derived.length - 1]!;
    // 恢复旧会话后，新消息从 m1 开始注入请求；对应 text-ref 记录落盘后可视化同号。
    expect(requestMRefs(appended)).toEqual(["m1"]);
    expect(textOf(appended)).toContain('<ctx ref="m1" />');
    events.push({
      seq: events.length,
      type: TEXT_REF_EVENT_TYPE,
      data: { targets: [{ seq: 8, refs: ["m1"] }] },
      ignorable: true,
    });
    projected = replayProjection(events, 1);
    expect(mOnly(projected.ctxRefs["8"])).toEqual(["m1"]);
    expect(mOnly(projected.ctxRefs["7"])).toEqual([]);
    expect(requestMRefs(derived[0]!)).toEqual([]);
  });
});