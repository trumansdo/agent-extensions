import { describe, expect, it } from "vitest";
import { ToolCallId, createToolResultMessage } from "@deepseek-ai/dsh-llm";
import { clipSourceMessagesForSeqs, renderContentBlocks } from "../ts-dsh/surface.ts";
import { textRefForSessionSeq } from "../ts-dsh/text-refs.ts";
import { generateDeterministicClip } from "../ts-core/deterministic-clip.ts";
import { createDshHarness } from "./helpers/dsh-harness.ts";

describe("全内容块进入剪报与档案馆", () => {
  it("renderContentBlocks 渲染 reasoning / tool-call / image / file 等全部内容块", () => {
    const rendered = renderContentBlocks([
      { type: "reasoning", text: "先想一下" },
      { type: "text", text: "正文" },
      { type: "tool-call", id: "c1", name: "read", arguments: JSON.stringify({ file_path: "src/a.ts" }) },
      { type: "image", attachment: { attachmentId: "att-1" } },
      { type: "file", attachment: { name: "spec.md" } },
    ]);
    expect(rendered).toContain("思考：先想一下");
    expect(rendered).toContain("正文");
    expect(rendered).toContain('工具调用 read：{"file_path":"src/a.ts"}');
    expect(rendered).toContain("[图片 att-1]");
    expect(rendered).toContain("[文件 spec.md]");
  });

  it("只有 reasoning/tool-call 的助手消息进入剪报源与档案馆，并带规范 m 编号", async () => {
    const harness = await createDshHarness({
      contextWindow: 10_000,
      defaultMaxTokens: 200,
      engine: { protectedRounds: 1, reasoningReserveTokens: 0, clipGranularityTokens: 600, modelId: "test-model" },
    });
    const session = await harness.createSession("content-blocks-clip");
    harness.appendSystemHead(session);
    harness.addRound(session, 1, "普通用户消息", "普通助手回答");
    const callId = ToolCallId("call-content-1");
    const toolArgs = JSON.stringify({ file_path: "src/core.ts" });
    const assistant = session.append("assistant/message", {
      turn: 2,
      step: 1,
      message: {
        id: "a-content-tool" as never,
        role: "assistant",
        content: [
          { type: "reasoning", text: "需要先读配置再决定" },
          { type: "tool-call", id: callId, name: "read", arguments: toolArgs },
        ],
        source: { kind: "model", provider: "test", model: "test-model" },
      },
      stream: [],
    }, { surfaceOp: "append" });
    session.append("tool/call", { turn: 2, step: 1, callId, name: "read", arguments: toolArgs });
    const result = session.append("tool/result", {
      turn: 2,
      step: 1,
      message: createToolResultMessage({
        callId,
        content: [{ type: "text", text: "配置内容" }],
        isError: false,
      }),
    }, { surfaceOp: "append" });

    session.deriveMessages();
    const assistantRef = textRefForSessionSeq(session, Number(assistant.seq));
    const resultRef = textRefForSessionSeq(session, Number(result.seq));
    expect(assistantRef).toMatch(/^m\d+$/);
    expect(resultRef).toMatch(/^m\d+$/);

    const events = await session.readEvents();
    const sources = clipSourceMessagesForSeqs(
      events,
      [Number(assistant.seq), Number(result.seq)],
      session,
    );
    const assistantSource = sources.find((message) => message.seq === Number(assistant.seq));
    expect(assistantSource).toBeDefined();
    expect(assistantSource!.ref).toBe(assistantRef);
    expect(assistantSource!.content).toContain("思考：需要先读配置再决定");
    expect(assistantSource!.content).toContain("工具调用 read");
    expect(assistantSource!.content).toContain("src/core.ts");
    expect(sources.find((message) => message.seq === Number(result.seq))?.content).toContain("配置内容");

    const generated = generateDeterministicClip({
      kind: "compact",
      ref: "seg1",
      rangeStartSeq: Number(assistant.seq),
      rangeEndSeq: Number(result.seq),
      rangeStartRef: assistantRef,
      rangeEndRef: resultRef,
      originalTokens: 1200,
      targetTokens: 600,
      modelId: "test-model",
      messages: sources,
      countTokens: (text: string) => Math.max(1, Math.ceil(Array.from(text).length / 2)),
    });
    expect(generated).not.toBeNull();
    expect(generated!.text).toContain(assistantRef!);
    expect(generated!.text).toMatch(/需要先读配置|原文收进档案馆/);

    const agent = harness.agentFor(session);
    const signal = new AbortController().signal;
    const recall = await harness.engine.executeTool(
      "ctx_recall",
      { refs: [assistantRef!], max_tokens: 4000 },
      agent,
      signal,
    );
    expect(recall.status).toBe("ok");
    const items = recall.recalled as Array<{ origin: string; content: string }>;
    const item = items.find((entry) => entry.origin === assistantRef);
    expect(item).toBeDefined();
    expect(item!.content).toContain("思考：需要先读配置再决定");
    expect(item!.content).toContain("工具调用 read");
    expect(item!.content).toContain("src/core.ts");
  });
});