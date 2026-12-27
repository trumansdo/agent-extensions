import { describe, expect, it } from "vitest";
import { ToolCallId, createToolResultMessage, createUserMessage } from "@deepseek-ai/dsh-llm";
import { clipSourceMessagesForSeqs, renderContentBlocks, renderContentBlocksForClip } from "../ts-dsh/surface.ts";
import { textRefForSessionSeq } from "../ts-dsh/text-refs.ts";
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

it("剪报渲染将推理与工具调用分开，工具调用压成单行摘要", () => {
    const clip = renderContentBlocksForClip([
      { type: "reasoning", text: "内部推理不进入 clipContent" },
      {
        type: "tool-call",
        id: "c1",
        name: "pwsh",
        arguments: JSON.stringify({ description: "清理残留", command: "Remove-Item a\nRemove-Item b" }),
      },
      { type: "text", text: "最终答复：已清理" },
    ]);
    expect(clip).not.toContain("内部推理");
    expect(clip).toContain("工具调用 pwsh：清理残留");
    expect(clip).toContain("最终答复：已清理");
    expect(clip.split("\n")[0]).toBe("工具调用 pwsh：清理残留");
    expect(clip).not.toContain("Remove-Item");
  });

  it("无 text 的助手消息不占 m 编号，但内容随连续范围进入剪报并可按剪报页召回", async () => {
    const harness = await createDshHarness({
      contextWindow: 10_000,
      defaultMaxTokens: 200,
      engine: { protectedRounds: 1, reasoningReserveTokens: 0, clipGranularityTokens: 600, modelId: "test-model" },
    });
    const session = await harness.createSession("content-blocks-clip");
    harness.appendSystemHead(session);
    harness.addRound(session, 1, "普通用户消息", "普通助手回答");
    harness.closeTurn(session, 1);
    session.append("turn/start", { turn: 2 });
    session.append("step/start", { turn: 2, step: 1 });

    const prompt = session.append("user/message", createUserMessage({
      content: [{ type: "text", text: "查看配置 " + "alpha beta gamma ".repeat(30) }],
      source: { kind: "user" },
    }), { surfaceOp: "append" });
    const callId = ToolCallId("call-content-1");
    const toolArgs = JSON.stringify({ file_path: "src/core.ts" });
    const assistant = session.append("assistant/message", {
      turn: 2,
      step: 1,
      message: {
        id: "a-content-tool" as never,
        role: "assistant",
        content: [
          { type: "reasoning", text: "需要先读配置再决定 " + "alpha beta gamma ".repeat(20) },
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
        content: [{ type: "text", text: "配置内容 " + "alpha beta gamma ".repeat(30) }],
        isError: false,
      }),
    }, { surfaceOp: "append" });

    session.deriveMessages();
    const promptRef = textRefForSessionSeq(session, Number(prompt.seq));
    const assistantRef = textRefForSessionSeq(session, Number(assistant.seq));
    const resultRef = textRefForSessionSeq(session, Number(result.seq));
    expect(promptRef).toMatch(/^m\d+$/);
    expect(assistantRef).toBeUndefined();
    expect(resultRef).toMatch(/^m\d+$/);

    const events = await session.readEvents();
    const sources = clipSourceMessagesForSeqs(
      events,
      [Number(prompt.seq), Number(assistant.seq), Number(result.seq)],
      session,
    );
    const assistantSource = sources.find((message) => message.seq === Number(assistant.seq));
    expect(assistantSource).toBeDefined();
    expect(assistantSource!.ref).toBeUndefined();
    expect(assistantSource!.content).toContain("思考：需要先读配置再决定");
    expect(assistantSource!.content).toContain("工具调用 read");
    expect(assistantSource!.content).toContain("src/core.ts");
    expect(assistantSource!.clipContent ?? "").not.toContain("需要先读配置再决定");
    expect(assistantSource!.clipContent ?? "").toContain("工具调用 read：src/core.ts");
    expect(assistantSource!.clipContent ?? "").not.toContain('"file_path"');
    expect(assistantSource!.reasoning ?? "").toContain("需要先读配置再决定");
    expect(sources.find((message) => message.seq === Number(prompt.seq))?.ref).toBe(promptRef);
    expect(sources.find((message) => message.seq === Number(result.seq))?.ref).toBe(resultRef);

    const agent = harness.agentFor(session);
    const compaction = await harness.engine.compactRegion(
      prompt.seq,
      result.seq,
      agent,
    );
    const summaryText = compaction.summary
      .map((block) => String((block as { text?: unknown }).text ?? ""))
      .join("\n");
    // 范围端点 ref 来自连续区间：起点（无旧检查点时为首条带编号消息）→ 终点。
    expect(summaryText).toContain(`${promptRef}–${resultRef}`);
    expect(summaryText).toContain("（用户）：");
    expect(summaryText).not.toContain("（代码 · typescript");

    const state = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string }>;
    };
    const checkpointRef = state.checkpoints[state.checkpoints.length - 1]!.ref;
    const signal = new AbortController().signal;
    const recall = await harness.engine.executeTool(
      "ctx_recall",
      { refs: [checkpointRef], max_tokens: 4000 },
      agent,
      signal,
    );
    expect(recall.status).toBe("ok");
    const items = recall.recalled as Array<{ content: string }>;
    const assistantContent = items.map((entry) => entry.content).join("\n");
    expect(assistantContent).toContain("思考：需要先读配置再决定");
    expect(assistantContent).toContain("工具调用 read");
    expect(assistantContent).toContain("src/core.ts");

    // 第二次压缩：范围紧接最后一个剪报检查点；起点 ref 必须是该检查点 ref。
    session.append("step/end", { turn: 2, step: 1 });
    session.append("step/start", { turn: 2, step: 2 });
    const callId2 = ToolCallId("call-content-2");
    const toolArgs2 = JSON.stringify({ file_path: "src/second.ts" });
    const assistant2 = session.append("assistant/message", {
      turn: 2,
      step: 2,
      message: {
        id: "a-content-tool-2" as never,
        role: "assistant",
        content: [
          { type: "reasoning", text: "第二次读取前先检查 " + "alpha beta gamma ".repeat(40) },
          { type: "tool-call", id: callId2, name: "read", arguments: toolArgs2 },
        ],
        source: { kind: "model", provider: "test", model: "test-model" },
      },
      stream: [],
    }, { surfaceOp: "append" });
    session.append("tool/call", { turn: 2, step: 2, callId: callId2, name: "read", arguments: toolArgs2 });
    const result2 = session.append("tool/result", {
      turn: 2,
      step: 2,
      message: createToolResultMessage({
        callId: callId2,
        content: [{ type: "text", text: "第二次配置内容 " + "alpha beta gamma ".repeat(40) }],
        isError: false,
      }),
    }, { surfaceOp: "append" });
    session.deriveMessages();
    expect(textRefForSessionSeq(session, Number(assistant2.seq))).toBeUndefined();
    const result2Ref = textRefForSessionSeq(session, Number(result2.seq));
    expect(result2Ref).toMatch(/^m\d+$/);
    const compaction2 = await harness.engine.compactRegion(assistant2.seq, result2.seq, agent);
    const summaryText2 = compaction2.summary
      .map((block) => String((block as { text?: unknown }).text ?? ""))
      .join("\n");
    expect(summaryText2).toContain(`${checkpointRef}–${result2Ref}`);
    const state2 = session.readonlyView().getState("clip-ledger")?.value as {
      checkpoints: Array<{ ref: string }>;
    };
    const checkpointRef2 = state2.checkpoints[state2.checkpoints.length - 1]!.ref;
    const recall2 = await harness.engine.executeTool(
      "ctx_recall",
      { refs: [checkpointRef2], max_tokens: 4000 },
      agent,
      signal,
    );
    expect(recall2.status).toBe("ok");
    const joined2 = (recall2.recalled as Array<{ content: string }>)
      .map((entry) => entry.content)
      .join("\n");
    expect(joined2).toContain("第二次读取前先检查");
    expect(joined2).toContain("工具调用 read");
    expect(joined2).toContain("src/second.ts");  });
});