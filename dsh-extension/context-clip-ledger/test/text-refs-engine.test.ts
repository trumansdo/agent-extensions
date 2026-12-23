import { describe, expect, it } from "vitest";
import { createUserMessage, type ContentBlock } from "@deepseek-ai/dsh-llm";
import { appendPluginRecord, foldSurface, validateSessionLog, type SessionStore } from "@deepseek-ai/dsh-session-store";
import { TEXT_REF_EVENT_TYPE, TEXT_REF_MAP_EVENT_TYPE } from "../ts-dsh/text-refs.ts";
import { createDshHarness } from "./helpers/dsh-harness.ts";

function textOf(content: readonly ContentBlock[]): string {
  return content
    .filter((block): block is Extract<ContentBlock, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("\n");
}

describe("真实 DSH 请求链路：文本块自动编号", () => {
  it("deriveMessages() 的最终 API 请求非 system 文本带 <ctx ref=mN>；原始事件与 system prompt 不变", async () => {
    const harness = await createDshHarness({});
    const session = await harness.createSession("text-refs-engine");
    harness.appendSystemHead(session);
    harness.addRound(session, 1, "用户原始文本", "助手原始回答");

    const request = session.deriveMessages();
    const system = request.find((message) => message.role === "system");
    const user = request.find((message) => message.role === "user");
    const assistant = request.find((message) => message.role === "assistant");
    expect(system).toBeDefined();
    expect(JSON.stringify(system)).not.toContain("<ctx ref=");
    expect(textOf(user!.content)).toContain('用户原始文本');
    expect(textOf(user!.content)).toContain('<ctx ref="m1" />');
    expect(textOf(user!.content).startsWith('<ctx ref="m1" />\n')).toBe(true);
    expect(textOf(assistant!.content)).toContain('助手原始回答');
    expect(textOf(assistant!.content)).toContain('<ctx ref="m2" />');

    const events = await session.readEvents();
    const rawUser = events.find((event) => event.type === "user/message" && JSON.stringify(event.data.content).includes("用户原始文本"));
    const rawAssistant = events.find((event) => event.type === "assistant/message" && JSON.stringify(event.data.message.content).includes("助手原始回答"));
    expect(JSON.stringify(rawUser)).not.toContain("<ctx ref=");
    expect(JSON.stringify(rawAssistant)).not.toContain("<ctx ref=");
    const refRecords = events.filter((event) => event.type === TEXT_REF_EVENT_TYPE);
    expect(refRecords.length).toBeGreaterThanOrEqual(1);
    expect(refRecords.every((event) => event.ignorable === true)).toBe(true);
    const rawSystem = events.find((event) => event.type === "system/message");
    expect(rawSystem).toBeDefined();

    // 模拟关闭后恢复：DSH 原生 foldSurface + 已注册 projection 重放，编号固定不变。
    const folded = foldSurface(events, harness.ctx.sessions.messageProjections);
    const restoredUser = folded.projectedMessages.get(rawUser!.seq);
    const restoredAssistant = folded.projectedMessages.get(rawAssistant!.seq);
    expect(textOf(restoredUser!.content)).toContain('<ctx ref="m1" />');
    expect(textOf(restoredUser!.content).startsWith('<ctx ref="m1" />\n')).toBe(true);
    expect(textOf(restoredAssistant!.content)).toContain('<ctx ref="m2" />');
    expect(folded.projectedMessages.has(rawSystem!.seq)).toBe(false);

    // 再取一次请求消息，编号保持稳定且不重复堆积标签。
    const second = session.deriveMessages();
    expect(textOf(second.find((message) => message.role === "user")!.content)).toContain('<ctx ref="m1" />');
    expect(textOf(second.find((message) => message.role === "assistant")!.content)).toContain('<ctx ref="m2" />');
    const afterSecond = await session.readEvents();
    expect(afterSecond.filter((event) => event.type === TEXT_REF_EVENT_TYPE).length).toBe(refRecords.length);
  });
  it("text-ref-map 记录可被真实 session log 接受，且只保存编号映射、不投影回请求正文", async () => {
    const harness = await createDshHarness({});
    const session = await harness.createSession("text-ref-map-record");
    harness.appendSystemHead(session);
    harness.addRound(session, 1, "第一轮用户", "第一轮助手");
    session.deriveMessages();

    const second = createUserMessage({ content: [{ type: "text", text: "第二轮用户" }], source: { kind: "user" } });
    const appended = session.append("user/message", second as never, { surfaceOp: "append" });
    appendPluginRecord(session, TEXT_REF_MAP_EVENT_TYPE, {
      targets: [{ seq: Number(appended.seq), refs: ["m77"] }],
    });
    const events = await session.readEvents();
    expect(() => validateSessionLog(
      session.header,
      events,
      session.inheritedEventCount,
      undefined,
      (harness.ctx.sessions as SessionStore).messageProjections,
    )).not.toThrow();
    const folded = foldSurface(events, harness.ctx.sessions.messageProjections);
    expect(folded.projectedMessages.has(appended.seq)).toBe(false);
  });
});
