import { describe, expect, it } from "vitest";
import type { Message } from "@deepseek-ai/dsh-llm";
import type { Session, SessionEvent } from "@deepseek-ai/dsh-session";
import {
  allocateSessionRef,
  ensureSessionTextRefs,
  peekTextRefsForSessionSeq,
  stripTextRefTags,
  TEXT_REF_EVENT_TYPE,
  textRefProjection,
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
    expect(first[3]!.content[0]).toEqual({ type: "text", text: "<ctx ref=\"m4\" />" });
    expect(first[3]!.content.at(-1)).toMatchObject({ type: "tool-call", id: "c1" });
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
    expect(derived[1]!.content[0]).toEqual({ type: "text", text: "<ctx ref=\"m1\" />\n新正文" });
    expect(stripTextRefTags("新正文\n<ctx ref=\"m1\" />")).toBe("新正文");
    expect(stripTextRefTags("<ctx ref=\"m1\" />\n新正文")).toBe("新正文");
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
    expect((derived[4]!.content[0] as { text: string }).text).toBe("<ctx ref=\"m6\" />\n恢复后的新消息");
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
    expect((derived[2]!.content[0] as { text: string }).text).toBe("<ctx ref=\"m14\" />\n紧接的用户消息");
  });
  it("恢复出已有重复编号（assistant m13 / user m13）时，后一条自动修到 m14 并继续递增", () => {
    const system = msg("sys-dup2", "system", [text("sys")]);
    const assistant = msg("a-old-m13", "assistant", [text("助手\n<ctx ref=\"m13\" />")]);
    const user = msg("u-old-m13", "user", [text("用户\n<ctx ref=\"m13\" />")]);
    const { session, state } = fakeSession([system, assistant, user]);
    ensureSessionTextRefs(session);
    const derived = session.deriveMessages();
    expect((derived[1]!.content[0] as { text: string }).text).toBe("助手\n<ctx ref=\"m13\" />");
    expect((derived[2]!.content[0] as { text: string }).text).toBe("<ctx ref=\"m14\" />\n用户");

    state.messages = [system, assistant, user, msg("u-next", "user", [text("下一条")])];
    const next = session.deriveMessages();
    expect((next[2]!.content[0] as { text: string }).text).toBe("<ctx ref=\"m14\" />\n用户");
    expect((next[3]!.content[0] as { text: string }).text).toBe("<ctx ref=\"m15\" />\n下一条");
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
  it("无 text 的助手工具调用消息把补充编号块插在 tool-call 之前，避免破坏 tool_use/tool_result 配对", () => {
    const system = msg("sys-tools", "system", [text("sys")]);
    const { session, state } = fakeSession([system]);
    ensureSessionTextRefs(session);
    const assistant = msg("a-tools", "assistant", [
      { type: "reasoning", text: "先查一下" },
      { type: "tool-call", id: "call-1", name: "pwsh", arguments: "{}" },
      { type: "tool-call", id: "call-2", name: "pwsh", arguments: "{}" },
    ]);
    const toolResult = msg("t-tools", "tool", [text("ok")]);
    state.messages = [system, assistant, toolResult];
    const derived = session.deriveMessages();
    const blocks = derived[1]!.content as Array<{ type: string; text?: string }>;
    expect(blocks.map((block) => block.type)).toEqual([
      "reasoning",
      "text",
      "tool-call",
      "tool-call",
    ]);
    expect(blocks[1]!.text).toContain('<ctx ref="m1" />');
    expect((derived[2]!.content[0] as { text: string }).text).toContain('<ctx ref="m2" />');
  });
  it("无 text 的助手消息补块时同步镜像 DeepSeek replayState，signature 保留且索引对齐", () => {
    const system = msg("sys-replay-ds", "system", [text("sys")]);
    const { session, state } = fakeSession([system]);
    ensureSessionTextRefs(session);
    const replayState = {
      response: { kind: "deepseek-messages", version: 1, model: "deepseek-flash" },
      blocks: [
        { type: "reasoning", signature: "sig-1" },
        { type: "tool-call" },
        { type: "tool-call" },
      ],
    };
    const assistant = {
      id: "a-ds-replay",
      role: "assistant",
      content: [
        { type: "reasoning", text: "先分析" },
        { type: "tool-call", id: "call-1", name: "pwsh", arguments: "{}" },
        { type: "tool-call", id: "call-2", name: "pwsh", arguments: "{}" },
      ],
      source: {
        kind: "model",
        provider: "deepseek-official",
        model: "deepseek-flash",
        replayState,
      },
    } as unknown as Message;
    state.messages = [system, assistant];
    const derived = session.deriveMessages();
    const blocks = derived[1]!.content as Array<{ type: string; text?: string }>;
    expect(blocks.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call", "tool-call"]);
    expect(blocks[1]!.text).toBe('<ctx ref="m1" />');
    const source = (derived[1] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source;
    expect(source.replayState.blocks.map((block) => block.type)).toEqual([
      "reasoning",
      "text",
      "tool-call",
      "tool-call",
    ]);
    expect(source.replayState.blocks[0]!.signature).toBe("sig-1");
    expect(source.replayState.blocks[1]).toEqual({ type: "text" });
    // 原始消息与 replayState 不可被原地修改。
    expect(replayState.blocks.map((block) => block.type)).toEqual(["reasoning", "tool-call", "tool-call"]);
    expect(assistant.content).toHaveLength(3);
  });

  it("pi-ai replayState：改 text 清 textSignature；无 text 时插入对齐块并保留 thinking/thought signature", () => {
    const system = msg("sys-replay-pi", "system", [text("sys")]);
    const { session, state } = fakeSession([system]);
    ensureSessionTextRefs(session);
    const response = {
      kind: "pi-ai",
      version: 2,
      api: "google-generative-ai",
      provider: "google",
      model: "gemini",
      stopReason: "toolUse",
    };
    const withText = {
      id: "a-pi-text",
      role: "assistant",
      content: [
        { type: "reasoning", text: "想一下" },
        { type: "text", text: "正文" },
        { type: "tool-call", id: "call-1", name: "pwsh", arguments: "{}" },
      ],
      source: {
        kind: "model",
        provider: "google",
        model: "gemini",
        replayState: {
          response,
          blocks: [
            { type: "reasoning", thinkingSignature: "think-1" },
            { type: "text", textSignature: "text-sig-1" },
            { type: "tool-call", thoughtSignature: "thought-1" },
          ],
        },
      },
    } as unknown as Message;
    const noText = {
      id: "a-pi-tools",
      role: "assistant",
      content: [
        { type: "reasoning", text: "再想一下" },
        { type: "tool-call", id: "call-2", name: "pwsh", arguments: "{}" },
      ],
      source: {
        kind: "model",
        provider: "google",
        model: "gemini",
        replayState: {
          response,
          blocks: [
            { type: "reasoning", thinkingSignature: "think-2" },
            { type: "tool-call", thoughtSignature: "thought-2" },
          ],
        },
      },
    } as unknown as Message;
    state.messages = [system, withText, noText];
    const derived = session.deriveMessages();

    const textBlocks = derived[1]!.content as Array<{ type: string; text?: string }>;
    expect(textBlocks.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(textBlocks[1]!.text).toBe('<ctx ref="m1" />\n正文');
    const textReplay = (derived[1] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source.replayState.blocks;
    expect(textReplay.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(textReplay[0]!.thinkingSignature).toBe("think-1");
    expect(textReplay[1]).toEqual({ type: "text" });
    expect(textReplay[2]!.thoughtSignature).toBe("thought-1");

    const toolBlocks = derived[2]!.content as Array<{ type: string; text?: string }>;
    expect(toolBlocks.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(toolBlocks[1]!.text).toBe('<ctx ref="m2" />');
    const toolReplay = (derived[2] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source.replayState.blocks;
    expect(toolReplay.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(toolReplay[0]!.thinkingSignature).toBe("think-2");
    expect(toolReplay[1]).toEqual({ type: "text" });
    expect(toolReplay[2]!.thoughtSignature).toBe("thought-2");
  });

  it("只有 reasoning 的助手消息把补充编号放在 reasoning 之后，并同步 replayState", () => {
    const system = msg("sys-reason-only", "system", [text("sys")]);
    const { session, state } = fakeSession([system]);
    ensureSessionTextRefs(session);
    const assistant = {
      id: "a-reason-only",
      role: "assistant",
      content: [{ type: "reasoning", text: "只思考" }],
      source: {
        kind: "model",
        provider: "deepseek-official",
        model: "deepseek-flash",
        replayState: {
          response: { kind: "deepseek-messages", version: 1, model: "deepseek-flash" },
          blocks: [{ type: "reasoning", signature: "sig-r" }],
        },
      },
    } as unknown as Message;
    state.messages = [system, assistant];
    const derived = session.deriveMessages();
    const blocks = derived[1]!.content as Array<{ type: string; text?: string }>;
    expect(blocks.map((block) => block.type)).toEqual(["reasoning", "text"]);
    expect(blocks[1]!.text).toBe('<ctx ref="m1" />');
    const replayBlocks = (derived[1] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source.replayState.blocks;
    expect(replayBlocks.map((block) => block.type)).toEqual(["reasoning", "text"]);
    expect(replayBlocks[0]!.signature).toBe("sig-r");
  });  it("DSH 原生 textRefProjection.project 也使用前缀并在补块时镜像 replayState", () => {
    const replayState = {
      response: { kind: "deepseek-messages", version: 1, model: "deepseek-flash" },
      blocks: [
        { type: "reasoning", signature: "proj-sig" },
        { type: "tool-call" },
      ],
    };
    const raw = {
      seq: 0,
      time: 0,
      type: "assistant/message",
      data: {
        message: {
          id: "a-proj",
          role: "assistant",
          content: [
            { type: "reasoning", text: "想" },
            { type: "tool-call", id: "call-p", name: "pwsh", arguments: "{}" },
          ],
          source: {
            kind: "model",
            provider: "deepseek-official",
            model: "deepseek-flash",
            replayState,
          },
        },
      },
    } as unknown as SessionEvent;
    const record = {
      seq: 1,
      time: 1,
      type: TEXT_REF_EVENT_TYPE,
      data: { targets: [{ seq: 0, refs: ["m7"] }] },
      ignorable: true,
    } as unknown as SessionEvent;
    const projected = textRefProjection.project(record as never, {
      nodes: [0 as never],
      events: [raw, record],
      baseSeq: 0 as never,
      messages: new Map(),
    });
    const message = projected.get(0 as never)!;
    const content = message.content as Array<{ type: string; text?: string }>;
    expect(content.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(content[1]!.text).toBe('<ctx ref="m7" />');
    const replayed = (message.source as unknown as {
      replayState: { blocks: Array<{ type: string; signature?: string }> };
    }).replayState;
    expect(replayed.blocks.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(replayed.blocks[0]!.signature).toBe("proj-sig");
  });});