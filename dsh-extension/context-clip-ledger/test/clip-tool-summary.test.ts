// test/clip-tool-summary.test.ts —— tool/call 参数 → 剪报输入 → 原生文件感知摘要
import { describe, expect, it } from "vitest";
import { clipSourceMessagesForSeqs } from "../ts-dsh/surface.ts";
import { loadNativeEngine } from "../ts-core/native.ts";

const engine = loadNativeEngine(JSON.stringify({}));

function toolCall(seq: number, callId: string, name: string, args: unknown) {
  return { seq, type: "tool/call", time: 1000 + seq, data: { turn: 1, step: 1, callId, name, arguments: JSON.stringify(args) } };
}
function toolResult(seq: number, callId: string, text: string) {
  return {
    seq, type: "tool/result", time: 1000 + seq, surfaceOp: "append",
    data: { turn: 1, step: 1, message: { role: "tool", id: "t" + seq, source: { kind: "tool", callId }, toolCallId: callId, isError: false, content: [{ type: "text", text }] } },
  };
}

describe("工具结果文件感知摘要（真实事件形状）", () => {
  it("从 tool/call 读取参数并把工作描述/文件位置写入剪报，不保留大段文件正文", () => {
    const events = [
      { seq: 1, type: "user/message", time: 1001, surfaceOp: "append", data: { role: "user", id: "u1", source: { kind: "user" }, content: [{ type: "text", text: "必须核对文件工具结果。" }] } },
      toolCall(2, "c1", "grep", { pattern: "build_clip", path: "src", include: "*.rs" }),
      toolResult(3, "c1", "Found 2 matches\n\nsrc/clip.rs\nLine 10: fn build_clip() {}\nLine 20: fn build_clip_two() {}\n"),
      toolCall(4, "c2", "read", { file_path: "src/clip.rs", offset: 1, limit: 10 }),
      toolResult(5, "c2", "<path>src/clip.rs</path>\n<type>file</type>\n<content>\n1: SECRET_READ_BODY\n\n(Showing lines 1-1 of 42. Use offset=2 to continue.)\n</content>"),
      toolCall(6, "c3", "write", { file_path: "src/out.rs", content: "SECRET_WRITE_BODY" }),
      toolResult(7, "c3", "<path>src/out.rs</path>\n<type>file</type>\n<content>\nCreated file\n</content>"),
      toolCall(8, "c4", "cua_run_code", { code: "console.log('ok')", title: "跑冒烟测试", secret: "SECRET_ARG_BODY" }),
      toolResult(9, "c4", "ok"),
    ];
    const messages = clipSourceMessagesForSeqs(events as any, [1, 3, 5, 7, 9]);
    const grep = messages.find((message) => message.seq === 3)!;
    const write = messages.find((message) => message.seq === 7)!;
    const code = messages.find((message) => message.seq === 9)!;
    expect(grep.toolName).toBe("grep");
    expect(grep.toolArgs).toContain("build_clip");
    expect(write.toolArgs).toContain("src/out.rs");
    expect(write.toolArgs).not.toContain("SECRET_WRITE_BODY");
    expect(code.toolArgs).toContain("跑冒烟测试");
    expect(code.toolArgs).not.toContain("SECRET_ARG_BODY");
    const raw = engine.generateClip!(JSON.stringify({
      kind: "compact", ref: "seg1", rangeStartSeq: 1, rangeEndSeq: 9,
      originalTokens: 2000, targetTokens: 1800, modelId: "deepseek-chat", messages,
    }));
    const text = (JSON.parse(raw) as { text: string }).text;
    expect(text).toContain("查询 \"build_clip\"（src，include *.rs）：命中 2 处：src/clip.rs:10、src/clip.rs:20");
    expect(text).toContain("读取文件 src/clip.rs（第 1–1 行，共 42 行）");
    expect(text).toContain("创建文件 src/out.rs");
    expect(text).toContain("调用 cua_run_code：任务 \"跑冒烟测试\"，代码 \"console.log('ok')\"");
    expect(text).not.toContain("SECRET_READ_BODY");
    expect(text).not.toContain("SECRET_WRITE_BODY");
    expect(text).not.toContain("SECRET_ARG_BODY");
  });
});
