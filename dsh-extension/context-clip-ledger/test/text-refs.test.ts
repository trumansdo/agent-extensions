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
  it("只有非 assistant 文本块注入请求标签；assistant 不占 m 编号；system 永不编号", () => {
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
    expect((first[2]!.content[0] as { text: string }).text).toBe("第一段");
    expect((first[2]!.content[1] as { text: string }).text).toBe("第二段");
    expect(JSON.stringify(first[2])).not.toContain("<ctx ref=");
    expect(first[3]!.content).toHaveLength(1);
    expect(first[3]!.content[0]).toMatchObject({ type: "tool-call", id: "c1" });
    expect(JSON.stringify(first[3])).not.toContain("<ctx ref=");
    expect((first[4]!.content[0] as { text: string }).text).toBe("<ctx ref=\"m2\" />\n工具结果正文");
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

  it("恢复会话不回填请求正文，也不预分配旧消息编号；新消息从 m1 开始", () => {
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

  it("恢复旧消息保持原样；新消息注入请求标签并剥离旧页前缀；渲染文本可剥离标签", () => {
    const oldPage = msg("old-page", "user", [text("页面正文\n<ctx ref=\"c9\" />")]);
    const { session, state } = fakeSession([oldPage]);
    ensureSessionTextRefs(session);
    const newPage = msg("new-page", "user", [text("新正文\n<ctx ref=\"c10\" />")]);
    state.messages = [oldPage, newPage];
    const derived = session.deriveMessages();
    expect(derived[0]!.content[0]).toEqual({ type: "text", text: "页面正文\n<ctx ref=\"c9\" />" });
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
    expect((derived[4]!.content[0] as { text: string }).text).toBe("<ctx ref=\"m5\" />\n恢复后的新消息");
  });
  it("assistant 里模型误输出的 m13 会被清理且不占号，下一条 user 从 m1 开始", () => {
    const system = msg("sys-dup", "system", [text("sys")]);
    const { session, state } = fakeSession([system]);
    ensureSessionTextRefs(session);
    const assistant = msg("a-m13", "assistant", [text("模型输出\n\n<ctx ref=\"m13\" />")]);
    const user = msg("u-after", "user", [text("紧接的用户消息")]);
    state.messages = [system, assistant, user];
    const derived = session.deriveMessages();
    expect((derived[1]!.content[0] as { text: string }).text).toBe("模型输出");
    expect((derived[2]!.content[0] as { text: string }).text).toBe("<ctx ref=\"m1\" />\n紧接的用户消息");
  });
  it("恢复出 assistant m13 / user m13 时，assistant 标签被清理且不占号，user 保留 m13 后续从 m14 递增", () => {
    const system = msg("sys-dup2", "system", [text("sys")]);
    const assistant = msg("a-old-m13", "assistant", [text("助手\n<ctx ref=\"m13\" />")]);
    const user = msg("u-old-m13", "user", [text("用户\n<ctx ref=\"m13\" />")]);
    const { session, state } = fakeSession([system, assistant, user]);
    ensureSessionTextRefs(session);
    const derived = session.deriveMessages();
    expect((derived[1]!.content[0] as { text: string }).text).toBe("助手\n<ctx ref=\"m13\" />");
    expect((derived[2]!.content[0] as { text: string }).text).toBe("用户\n<ctx ref=\"m13\" />");

    state.messages = [system, assistant, user, msg("u-next", "user", [text("下一条")])];
    const next = session.deriveMessages();
    expect((next[2]!.content[0] as { text: string }).text).toBe("用户\n<ctx ref=\"m13\" />");
    expect((next[3]!.content[0] as { text: string }).text).toBe("<ctx ref=\"m14\" />\n下一条");
  });
  it("恢复前旧消息不回填请求正文，但仍保留内部编号；新消息从下一号继续", () => {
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
  it("日志顺序旧消息不回填也不预分配；assistant 不占号，新消息从 m1 开始", () => {
    const system = msg("sys-log", "system", [text("sys")]);
    const user1 = msg("u-log-1", "user", [text("第一问")]);
    const assistant = msg("a-log-1", "assistant", [text("第一答")]);
    const user2 = msg("u-log-2", "user", [text("第二问上"), text("第二问下")]);
    const tool = msg("t-log-1", "tool", [text("工具结果")]);
    const events: Array<{ seq: number; type: string; data: unknown }> = [
      { seq: 0, type: "system/message", data: { message: system } },
      { seq: 1, type: "user/message", data: user1 },
      { seq: 2, type: "assistant/message", data: { message: assistant } },
      { seq: 3, type: "user/message", data: user2 },
      { seq: 4, type: "tool/result", data: { message: tool } },
    ];
    const messages = [system, user1, assistant, user2, tool];
    const nodes = [0, 1, 2, 3, 4];
    const session = {
      id: "canonical-log-session",
      seq: events.length,
      surface: { nodes },
      deriveMessages: () => messages,
      eventAt: (seq: number) => events[seq],
      deriveEventMessage: (event: { type: string; data: unknown }) =>
        event.type === "user/message" ? event.data : (event.data as { message: Message }).message,
    } as unknown as Session;
    ensureSessionTextRefs(session);
    const derived = session.deriveMessages();
    expect(JSON.stringify(derived[0])).not.toContain("<ctx ref=");
    expect((derived[1]!.content[0] as { text: string }).text).toBe("第一问");
    expect(JSON.stringify(derived[2])).not.toContain("<ctx ref=");
    expect((derived[3]!.content[0] as { text: string }).text).toBe("第二问上");
    expect((derived[3]!.content[1] as { text: string }).text).toBe("第二问下");
    expect((derived[4]!.content[0] as { text: string }).text).toBe("工具结果");

    const newUser = msg("u-log-new", "user", [text("新问题")]);
    const newEvent = { seq: 5, type: "user/message", data: newUser };
    messages.push(newUser);
    nodes.push(5);
    events.push(newEvent);
    const sessionMutable = session as unknown as { seq: number };
    sessionMutable.seq = events.length;
    const next = session.deriveMessages();
    expect((next[5]!.content[0] as { text: string }).text).toBe('<ctx ref="m1" />\n新问题');
  });

  it("无 text 的助手工具调用消息不插入 ctx 标签块、不分配 m 编号，tool-call 保持在末尾", () => {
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
      "tool-call",
      "tool-call",
    ]);
    expect(JSON.stringify(derived[1])).not.toContain("<ctx ref=");
    // 助手消息没有 text block：不插入标签块、也不占用编号；工具结果直接从 m1 开始。
    expect((derived[2]!.content[0] as { text: string }).text).toBe('<ctx ref="m1" />\nok');
  });

  it("无 text 的助手消息不改变 content/replayState，DeepSeek signature 保持原索引", () => {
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
    expect(blocks.map((block) => block.type)).toEqual(["reasoning", "tool-call", "tool-call"]);
    expect(JSON.stringify(derived[1])).not.toContain("<ctx ref=");
    const source = (derived[1] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source;
    expect(source.replayState.blocks.map((block) => block.type)).toEqual([
      "reasoning",
      "tool-call",
      "tool-call",
    ]);
    expect(source.replayState.blocks[0]!.signature).toBe("sig-1");
    // 原始消息与 replayState 不可被原地修改。
    expect(replayState.blocks.map((block) => block.type)).toEqual(["reasoning", "tool-call", "tool-call"]);
    expect(assistant.content).toHaveLength(3);
  });

  it("pi-ai replayState：assistant 文本不注入、不清签名；无 text 时原样保留 replay blocks 与 signature", () => {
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
    expect(textBlocks[1]!.text).toBe('正文');
    const textReplay = (derived[1] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source.replayState.blocks;
    expect(textReplay.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(textReplay[0]!.thinkingSignature).toBe("think-1");
    expect(textReplay[1]).toEqual({ type: "text", textSignature: "text-sig-1" });
    expect(textReplay[2]!.thoughtSignature).toBe("thought-1");

    const toolBlocks = derived[2]!.content as Array<{ type: string; text?: string }>;
    expect(toolBlocks.map((block) => block.type)).toEqual(["reasoning", "tool-call"]);
    expect(JSON.stringify(derived[2])).not.toContain("<ctx ref=");
    const toolReplay = (derived[2] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source.replayState.blocks;
    expect(toolReplay.map((block) => block.type)).toEqual(["reasoning", "tool-call"]);
    expect(toolReplay[0]!.thinkingSignature).toBe("think-2");
    expect(toolReplay[1]!.thoughtSignature).toBe("thought-2");
  });

  it("只有 reasoning 的助手消息保持原样，不插入编号块也不改 replayState", () => {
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
    expect(blocks.map((block) => block.type)).toEqual(["reasoning"]);
    expect(JSON.stringify(derived[1])).not.toContain("<ctx ref=");
    const replayBlocks = (derived[1] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source.replayState.blocks;
    expect(replayBlocks.map((block) => block.type)).toEqual(["reasoning"]);
    expect(replayBlocks[0]!.signature).toBe("sig-r");
  });

  it("DSH 原生 textRefProjection.project：无 text 助手消息不加标签、不改 replayState", () => {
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
    expect(content.map((block) => block.type)).toEqual(["reasoning", "tool-call"]);
    expect(JSON.stringify(message)).not.toContain("<ctx ref=");
    const replayed = (message.source as unknown as {
      replayState: { blocks: Array<{ type: string; signature?: string }> };
    }).replayState;
    expect(replayed.blocks.map((block) => block.type)).toEqual(["reasoning", "tool-call"]);
    expect(replayed.blocks[0]!.signature).toBe("proj-sig");
  });  it("assistant 文本块不注入标签；历史里误输出的 ctx 标签会在派生请求中清洗并保持 replay 对齐", () => {
    const system = msg("sys-sanitize", "system", [text("sys")]);
    const { session, state } = fakeSession([system]);
    ensureSessionTextRefs(session);
    const replay = {
      response: { kind: "deepseek-messages", version: 1, model: "deepseek-flash" },
      blocks: [
        { type: "reasoning", signature: "sig-a" },
        { type: "text" },
        { type: "tool-call" },
      ],
    };
    const assistant = {
      id: "a-sanitize",
      role: "assistant",
      content: [
        { type: "reasoning", text: "先思考" },
        { type: "text", text: '<ctx ref="m7" /> 测试继续，一切正常。😄' },
        { type: "tool-call", id: "c1", name: "pwsh", arguments: "{}" },
      ],
      source: { kind: "model", provider: "deepseek-official", model: "deepseek-flash", replayState: replay },
    } as unknown as Message;
    state.messages = [system, assistant];
    const derived = session.deriveMessages();
    const blocks = derived[1]!.content as Array<{ type: string; text?: string }>;
    expect(blocks.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(blocks[1]!.text).toBe("测试继续，一切正常。😄");
    expect(JSON.stringify(derived[1])).not.toContain("<ctx ref=");
    const replayBlocks = (derived[1] as unknown as {
      source: { replayState: { blocks: Array<{ type: string; signature?: string }> } };
    }).source.replayState.blocks;
    expect(replayBlocks.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(replayBlocks[0]!.signature).toBe("sig-a");
    expect((assistant.content[1] as { text: string }).text).toContain("<ctx ref=");
  });

  it("assistant 只剩 ctx 标签的 text block 会从派生 content/replayState 同步移除；pi-ai 改文本清 textSignature", () => {
    const system = msg("sys-sanitize2", "system", [text("sys")]);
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
    const tagged = {
      id: "a-pi-sanitize",
      role: "assistant",
      content: [
        { type: "reasoning", text: "想" },
        { type: "text", text: '<ctx ref="m8" />\n正文' },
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
    const tagOnly = {
      id: "a-pi-tagonly",
      role: "assistant",
      content: [
        { type: "reasoning", text: "想2" },
        { type: "text", text: '<ctx ref="m9" />' },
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
            { type: "text", textSignature: "text-sig-2" },
            { type: "tool-call", thoughtSignature: "thought-2" },
          ],
        },
      },
    } as unknown as Message;
    state.messages = [system, tagged, tagOnly];
    const derived = session.deriveMessages();

    const firstBlocks = derived[1]!.content as Array<{ type: string; text?: string }>;
    expect(firstBlocks.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(firstBlocks[1]!.text).toBe("正文");
    const firstReplay = (derived[1] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source.replayState.blocks;
    expect(firstReplay.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(firstReplay[1]).toEqual({ type: "text" });
    expect(firstReplay[0]!.thinkingSignature).toBe("think-1");
    expect(firstReplay[2]!.thoughtSignature).toBe("thought-1");

    const secondBlocks = derived[2]!.content as Array<{ type: string; text?: string }>;
    expect(secondBlocks.map((block) => block.type)).toEqual(["reasoning", "tool-call"]);
    expect(JSON.stringify(derived[2])).not.toContain("<ctx ref=");
    const secondReplay = (derived[2] as unknown as {
      source: { replayState: { blocks: Array<Record<string, unknown>> } };
    }).source.replayState.blocks;
    expect(secondReplay.map((block) => block.type)).toEqual(["reasoning", "tool-call"]);
    expect(secondReplay[0]!.thinkingSignature).toBe("think-2");
    expect(secondReplay[1]!.thoughtSignature).toBe("thought-2");
  });  it("DSH 原生 textRefProjection.project 会清洗 assistant 历史误输出的 ctx 标签", () => {
    const replayState = {
      response: { kind: "deepseek-messages", version: 1, model: "deepseek-flash" },
      blocks: [
        { type: "reasoning", signature: "sig-proj" },
        { type: "text" },
        { type: "tool-call" },
      ],
    };
    const raw = {
      seq: 0,
      time: 0,
      type: "assistant/message",
      data: {
        message: {
          id: "a-proj-tag",
          role: "assistant",
          content: [
            { type: "reasoning", text: "想" },
            { type: "text", text: '<ctx ref="m7" />\n回复正文' },
            { type: "tool-call", id: "call-t", name: "pwsh", arguments: "{}" },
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
    expect(content[1]!.text).toBe("回复正文");
    expect(JSON.stringify(message)).not.toContain("<ctx ref=");
    const replayed = (message.source as unknown as {
      replayState: { blocks: Array<{ type: string; signature?: string }> };
    }).replayState.blocks;
    expect(replayed.map((block) => block.type)).toEqual(["reasoning", "text", "tool-call"]);
    expect(replayed[0]!.signature).toBe("sig-proj");
  });});