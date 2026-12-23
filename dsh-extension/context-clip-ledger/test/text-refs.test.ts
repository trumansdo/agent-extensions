import { describe, expect, it } from "vitest";
import type { Message } from "@deepseek-ai/dsh-llm";
import type { Session } from "@deepseek-ai/dsh-session";
import {
  allocateSessionRef,
  ensureSessionTextRefs,
  peekTextRefsForSessionSeq,
  stripTextRefTags,
  textRefsForSessionSeq,
} from "../ts-dsh/text-refs.ts";

function text(text: string) {
  return { type: "text" as const, text };
}

function msg(id: string, role: Message["role"], content: unknown[]): Message {
  return { id, role, content } as unknown as Message;
}

function fakeSession(initial: Message[]): { session: Session; state: { messages: Message[] } } {
  const state = { messages: initial };
  const session = {
    id: "fake-session",
    deriveMessages: () => state.messages,
  } as unknown as Session;
  return { session, state };
}

function richFakeSession(initial: Message[]): { session: Session; state: { messages: Message[] } } {
  const state = { messages: initial };
  const events = initial.map((message, seq) => ({
    seq,
    type: message.role === "user" ? "user/message" : "assistant/message",
    data: message.role === "user" ? message : { message },
  }));
  const session = {
    id: "rich-fake",
    seq: events.length,
    surface: { nodes: events.map((event) => event.seq) },
    deriveMessages: () => state.messages,
    eventAt: (seq: number) => events[seq],
    deriveEventMessage: (event: { type: string; data: unknown }) =>
      event.type === "user/message" ? event.data : (event.data as { message: Message }).message,
  } as unknown as Session;
  return { session, state };
}

describe("API 请求层文本编号（前缀 m + 会话内自增）", () => {
  it("所有非 system 消息的每个 text 块都编号；无 text 块时补一个标签块；system 永不编号", () => {
    const system = msg("sys", "system", [text("system prompt must stay clean")]);
    const user = msg("u1", "user", [text("用户问题")]);
    const { session, state } = fakeSession([system]);
    ensureSessionTextRefs(session);

    const assistantMulti = msg("a1", "assistant", [text("第一段"), text("第二段")]);
    const toolCallOnly = msg("a2", "assistant", [{ type: "tool-call", id: "c1", name: "read", arguments: "{}" }]);
    const toolResult = msg("t1", "tool", [text("工具结果正文")]);
    state.messages = [system, user, assistantMulti, toolCallOnly, toolResult];

    const first = session.deriveMessages();
    expect(first[0]?.content).toEqual(system.content);
    expect(stripTextRefTags((first[1]!.content[0] as { text: string }).text)).toBe("用户问题");
    expect((first[1]!.content[0] as { text: string }).text).toContain("<ctx ref=\"m1\" />");
    expect((first[2]!.content[0] as { text: string }).text).toContain("<ctx ref=\"m2\" />");
    expect((first[2]!.content[1] as { text: string }).text).toContain("<ctx ref=\"m3\" />");
    expect(first[3]!.content.at(-1)).toEqual({ type: "text", text: "<ctx ref=\"m4\" />" });
    expect((first[4]!.content[0] as { text: string }).text).toContain("<ctx ref=\"m5\" />");
    expect(JSON.stringify(first[0])).not.toContain("<ctx ref=");

    // 多次 deriveMessages 复用同一批编号，不重复累加标签。
    const second = session.deriveMessages();
    expect(second).toEqual(first);
    expect((state.messages[1]!.content[0] as { text: string }).text).toBe("用户问题");
    expect(state.messages[1]!.content.some((block) => JSON.stringify(block).includes("<ctx ref="))).toBe(false);
  });

  it("会话隔离：新会话重新从 m1 开始", () => {
    const a = fakeSession([msg("sys-a", "system", [text("sys")])]);
    const b = fakeSession([msg("sys-b", "system", [text("sys")])]);
    ensureSessionTextRefs(a.session);
    ensureSessionTextRefs(b.session);
    a.state.messages = [...a.state.messages, msg("ua", "user", [text("A")])];
    b.state.messages = [...b.state.messages, msg("ub", "user", [text("B")])];
    expect((a.session.deriveMessages()[1]!.content[0] as { text: string }).text).toContain("<ctx ref=\"m1\" />");
    expect((b.session.deriveMessages()[1]!.content[0] as { text: string }).text).toContain("<ctx ref=\"m1\" />");
  });

  it("恢复会话不回填旧消息；前缀独立计数：c17 不推高 m，m 从 m1 开始", () => {
    const oldUser = msg("old-u", "user", [text("恢复前的旧消息")]);
    const oldPage = msg("old-page", "user", [text("旧剪报页\n<ctx ref=\"c17\" />")]);
    const { session, state } = fakeSession([oldUser, oldPage]);
    ensureSessionTextRefs(session);
    const newUser = msg("new-u", "user", [text("恢复后的新消息")]);
    state.messages = [oldUser, oldPage, newUser];

    const derived = session.deriveMessages();
    expect((derived[0]!.content[0] as { text: string }).text).toBe("恢复前的旧消息");
    expect((derived[1]!.content[0] as { text: string }).text).toBe("旧剪报页\n<ctx ref=\"c17\" />");
    expect((derived[2]!.content[0] as { text: string }).text).toContain("<ctx ref=\"m1\" />");

    const bare = fakeSession([msg("old", "user", [text("没有 ctx ref 的旧消息")])]);
    ensureSessionTextRefs(bare.session);
    bare.state.messages = [...bare.state.messages, msg("fresh", "user", [text("新消息")])];
    expect((bare.session.deriveMessages()[1]!.content[0] as { text: string }).text).toContain("<ctx ref=\"m1\" />");
  });

  it("已有标签会被替换为请求层新标签，渲染文本剥离标签", () => {
    const oldPage = msg("old-page", "user", [text("页面正文\n<ctx ref=\"c9\" />")]);
    const { session, state } = fakeSession([oldPage]);
    ensureSessionTextRefs(session);
    const newPage = msg("new-page", "user", [text("新正文\n<ctx ref=\"c10\" />")]);
    state.messages = [oldPage, newPage];
    const derived = session.deriveMessages();
    expect(derived[1]!.content[0]).toEqual({ type: "text", text: "新正文\n<ctx ref=\"m1\" />" });
    expect(stripTextRefTags("新正文\n<ctx ref=\"m1\" />")).toBe("新正文");
  });

  it("恢复后同 messageId 复用原 m 编号，新消息从每前缀最大 m 续号；c/m 互不影响", () => {
    const system = msg("sys-r", "system", [text("sys")]);
    const oldUser = msg("u-r", "user", [text("恢复用户\n<ctx ref=\"m4\" />")]);
    const oldAssistant = msg("a-r", "assistant", [text("恢复助手\n<ctx ref=\"m5\" />")]);
    const oldClip = msg("c-r", "user", [text("旧剪报页\n<ctx ref=\"c17\" />")]);
    const { session, state } = fakeSession([system, oldUser, oldAssistant, oldClip]);
    ensureSessionTextRefs(session);

    expect(allocateSessionRef(session, "c")).toBe("c18");
    expect(allocateSessionRef(session, "c")).toBe("c19");
    state.messages = [system, oldUser, oldAssistant, oldClip, msg("u-new-r", "user", [text("恢复后的新消息")])];
    const derived = session.deriveMessages();
    expect((derived[1]!.content[0] as { text: string }).text).toBe("恢复用户\n<ctx ref=\"m4\" />");
    expect((derived[2]!.content[0] as { text: string }).text).toBe("恢复助手\n<ctx ref=\"m5\" />");
    expect((derived[3]!.content[0] as { text: string }).text).toBe("旧剪报页\n<ctx ref=\"c17\" />");
    expect((derived[4]!.content[0] as { text: string }).text).toBe("恢复后的新消息\n<ctx ref=\"m6\" />");
  });
  it("已有消息含 m13 时，下一条新消息必须从 m14 继续，不能重号", () => {
    const system = msg("sys-dup", "system", [text("sys")]);
    const { session, state } = fakeSession([system]);
    ensureSessionTextRefs(session);
    const assistant = msg("a-m13", "assistant", [text("模型输出\n\n<ctx ref=\"m13\" />")]);
    const user = msg("u-after", "user", [text("紧接的用户消息")]);
    state.messages = [system, assistant, user];
    const derived = session.deriveMessages();
    expect((derived[1]!.content[0] as { text: string }).text).toBe("模型输出\n\n<ctx ref=\"m13\" />");
    expect((derived[2]!.content[0] as { text: string }).text).toBe("紧接的用户消息\n<ctx ref=\"m14\" />");
  });
  it("恢复出已有重复编号（assistant m13 / user m13）时，后一条自动修到 m14 并继续递增", () => {
    const system = msg("sys-dup2", "system", [text("sys")]);
    const assistant = msg("a-old-m13", "assistant", [text("助手\n<ctx ref=\"m13\" />")]);
    const user = msg("u-old-m13", "user", [text("用户\n<ctx ref=\"m13\" />")]);
    const { session, state } = fakeSession([system, assistant, user]);
    ensureSessionTextRefs(session);
    const derived = session.deriveMessages();
    expect((derived[1]!.content[0] as { text: string }).text).toBe("助手\n<ctx ref=\"m13\" />");
    expect((derived[2]!.content[0] as { text: string }).text).toBe("用户\n<ctx ref=\"m14\" />");

    state.messages = [system, assistant, user, msg("u-next", "user", [text("下一条")])];
    const next = session.deriveMessages();
    expect((next[2]!.content[0] as { text: string }).text).toBe("用户\n<ctx ref=\"m14\" />");
    expect((next[3]!.content[0] as { text: string }).text).toBe("下一条\n<ctx ref=\"m15\" />");
  });
  it("恢复前旧消息按需分配规范编号时只登记映射，绝不回填到请求正文", () => {
    const system = msg("sys-base", "system", [text("sys")]);
    const oldUser = msg("old-base", "user", [text("恢复前旧消息")]);
    const { session, state } = richFakeSession([system, oldUser]);
    ensureSessionTextRefs(session);

    expect(textRefsForSessionSeq(session, 1)).toEqual(["m1"]);
    expect(peekTextRefsForSessionSeq(session, 1)).toEqual(["m1"]);

    state.messages = [system, oldUser, msg("new-base", "user", [text("新消息")])];
    const derived = session.deriveMessages();
    expect((derived[1]!.content[0] as { text: string }).text).toBe("恢复前旧消息");
    expect((derived[2]!.content[0] as { text: string }).text).toContain('<ctx ref="m2" />');
  });
});