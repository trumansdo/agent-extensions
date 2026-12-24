import { describe, expect, it } from "vitest";
import {
  CLIP_GENERATOR_VERSION,
  generateDeterministicClip,
  type ClipSourceMessage,
} from "../ts-core/deterministic-clip.ts";

const countTokens = (text: string): number => Math.max(1, Math.ceil(Array.from(text).length / 2));
const INTERNAL = /账本|ledger|checkpoint|compaction|epoch|frontier|Floor\s*=|Total\s*=|S\/C\/R\/T/i;

function input(messages: ClipSourceMessage[], targetTokens = 400) {
  return {
    kind: "compact" as const,
    ref: "seg10",
    rangeStartSeq: 10,
    rangeEndSeq: 24,
    rangeStartRef: messages[0]?.ref,
    rangeEndRef: messages[messages.length - 1]?.ref,
    originalTokens: 5000,
    targetTokens,
    modelId: "test-model",
    messages,
    countTokens,
  };
}

describe("确定性剪报生成器", () => {
  it("同输入两次生成字节级一致，且只含原文片段、指针与恢复指引", () => {
    const messages: ClipSourceMessage[] = [
      { seq: 10, ref: "m1", role: "user", content: "必须保留：不要改测试；目标文件 src/core.ts。", tokens: 100 },
      { seq: 11, ref: "m2", role: "assistant", content: "决定采用方案 B，因为旧方案会导致权限不足。", tokens: 80 },
      {
        seq: 12,
        ref: "m3",
        role: "tool",
        toolName: "pwsh",
        content: "SECRET-TOOL-BODY ".repeat(400),
        tokens: 2400,
      },
      { seq: 13, ref: "m4", role: "assistant", content: "下一步：验证恢复入口。", tokens: 40 },
    ];
    const first = generateDeterministicClip(input(messages));
    const second = generateDeterministicClip(input(messages));
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first!.text).toBe(second!.text);
    expect(first!.tokens).toBe(second!.tokens);
    expect(CLIP_GENERATOR_VERSION).toBe("clip-rules-v2-ts-fallback");

    expect(first!.text).toContain("不要改测试");
    expect(first!.text).toContain("src/core.ts");
    expect(first!.text).toContain("决定采用方案 B");
    expect(first!.text).toContain("下一步：验证恢复入口");
    expect(first!.text).toContain("m3");
    expect(first!.text).toContain("m1–m4");
    expect(first!.text).toContain("原文收进档案馆");
    expect(first!.text).toContain("ctx_recall");
    expect(first!.text).toContain("seg10");
    expect(first!.text).not.toContain("SECRET-TOOL-BODY");
    expect(first!.text).not.toMatch(INTERNAL);
  });

  it("预算收紧时确定性裁剪低优先级片段，但仍保留恢复指引", () => {
    const messages: ClipSourceMessage[] = Array.from({ length: 12 }, (_, i) => ({
      seq: 100 + i,
      role: i % 2 === 0 ? "user" : "assistant",
      content: "第 " + i + " 条普通说明：alpha beta gamma delta",
    }));
    const large = generateDeterministicClip(input(messages, 500))!;
    const small = generateDeterministicClip(input(messages, 80))!;
    expect(small.tokens).toBeLessThanOrEqual(large.tokens);
    expect(small.tokens).toBeLessThanOrEqual(80);
    expect(small.text).toContain("ctx_recall");
    expect(small.text).toContain("seg10");
    expect(small.text).not.toMatch(INTERNAL);
  });

  it("旧剪报页重编时保留旧页指针与高价值片段", () => {
    const oldPage = [
      "[剪报 c8] 下面这页是从较早的报纸上剪下后贴进剪报册的接续记录。",
      "",
      "<剪报页>",
      "本页替掉 m8–m9 的旧报纸（共 2 期，约 900 token）。",
      "〔留着的话〕",
      "- m8（用户）：必须保留旧约束：不能删除原始日志。",
      "〔只留指针〕",
      "- m9（工具结果 · pwsh，约 800 token）：原文收进档案馆，需要时调阅。",
      "被折走的内容没有丢：用 ctx_recall 调阅本页（refs 填 \"c8\"）。",
      "</剪报页>",
      "<ctx ref=\"c8\" />",
    ].join("\n");
    const messages: ClipSourceMessage[] = [
      { seq: 8, ref: "m1", role: "clip", checkpointRef: "c8", content: oldPage, tokens: 200 },
      { seq: 9, ref: "m2", role: "tool", toolName: "pwsh", content: "tool output", tokens: 300 },
    ];
    const generated = generateDeterministicClip({ ...input(messages, 300), kind: "rebase", ref: "R2" })!;
    expect(generated.text).toContain("c8（旧剪报页）");
    expect(generated.text).toContain("不能删除原始日志");
    expect(generated.text).toContain("m2（工具结果 · pwsh");
    expect(generated.text.split("被折走的内容没有丢").length - 1).toBe(1);
    expect(generated.text).not.toMatch(INTERNAL);
  });

  it("没有可读消息时返回 null", () => {
    expect(generateDeterministicClip(input([{ seq: 1, role: "user", content: "   " }]))).toBeNull();
  });

  it("文件工具结果抽取工作描述与文件感知，不保留大段正文", () => {
    const messages: ClipSourceMessage[] = [
      { seq: 1, role: "user", content: "必须核对 grep 结果和 read 范围。", tokens: 30 },
      {
        seq: 2, role: "tool", toolName: "grep",
        toolArgs: JSON.stringify({ pattern: "fn build_clip", path: "src", include: "*.rs" }),
        content: "Found 3 matches\n\nsrc/clip.rs\nLine 101: fn build_clip() {}\nLine 202: fn build_clip_impl() {}\n\nsrc/other.rs\nLine 9: fn build_clip_other() {}\n",
        tokens: 120,
      },
      {
        seq: 3, role: "tool", toolName: "read",
        toolArgs: JSON.stringify({ file_path: "src/clip.rs", offset: 95, limit: 20 }),
        content: "<path>src/clip.rs</path>\n<type>file</type>\n<content>\n95: fn x() {}\n96: let secret = \"SECRET_FILE_BODY\";\n\n(Showing lines 95-96 of 500. Use offset=97 to continue.)\n</content>",
        tokens: 200,
      },
      {
        seq: 4, role: "tool", toolName: "edit",
        toolArgs: JSON.stringify({ file_path: "src/clip.rs", old_string: "let old = 1;", new_string: "let old = 2;", replace_all: false }),
        content: "The file src/clip.rs has been updated successfully.",
        tokens: 40,
      },
      {
        seq: 5, role: "tool", toolName: "apply_patch",
        toolArgs: JSON.stringify({ input: "*** Add File: src/new.rs\n+pub fn new_fn() {}\n*** Update File: src/clip.rs\n@@\n-old\n+new" }),
        content: "Success. Updated the following files:\nA src/new.rs\nM src/clip.rs",
        tokens: 80,
      },
      {
        seq: 6, role: "tool", toolName: "write",
        toolArgs: JSON.stringify({ file_path: "src/out.rs", content: "SECRET_WRITE_BODY" }),
        content: "<path>src/out.rs</path>\n<type>file</type>\n<content>\nCreated file\n</content>",
        tokens: 80,
      },
    ];
    const generated = generateDeterministicClip(input(messages, 1800));
    expect(generated).not.toBeNull();
    const text = generated!.text;
    expect(text).toContain("查询 \"fn build_clip\"（src，include *.rs）：命中 3 处：src/clip.rs:101、src/clip.rs:202、src/other.rs:9");
    expect(text).toContain("读取文件 src/clip.rs（第 95–96 行，共 500 行）");
    expect(text).toContain("修改文件 src/clip.rs（替换：\"let old = 1;\" → \"let old = 2;\"）");
    expect(text).toContain("应用补丁：新增 src/new.rs、修改 src/clip.rs");
    expect(text).toContain("创建文件 src/out.rs");
    expect(text).not.toContain("SECRET_FILE_BODY");
    expect(text).not.toContain("SECRET_WRITE_BODY");
  });

  it("通用工具保留工作描述与文件范围，无描述的大输出仍回退指针", () => {
    const messages: ClipSourceMessage[] = [
      { seq: 1, role: "user", content: "必须记录通用工具做了什么。", tokens: 20 },
      { seq: 2, role: "tool", toolName: "cua_run_code", toolArgs: JSON.stringify({ code: "console.log('x')", title: "验证构建" }), content: "ok", tokens: 40 },
      { seq: 3, role: "tool", toolName: "team_task_create", toolArgs: JSON.stringify({ subject: "修复剪报摘要", description: "保留文件感知", write_scopes: ["src/a.ts", "src/b.ts"] }), content: "created task", tokens: 40 },
      { seq: 4, role: "tool", toolName: "working_directory", toolArgs: "{}", content: "D:\\code_space\\demo", tokens: 20 },
      { seq: 5, role: "tool", toolName: "unknown_huge_tool", content: "SECRET-HUGE-OUTPUT ".repeat(200), tokens: 1000 },
    ];
    const generated = generateDeterministicClip(input(messages, 2000));
    expect(generated).not.toBeNull();
    const text = generated!.text;
    expect(text).toContain("调用 cua_run_code：任务 \"验证构建\"，代码 \"console.log('x')\"");
    expect(text).toContain("调用 team_task_create：任务 \"修复剪报摘要\"，说明 \"保留文件感知\"，文件 src/a.ts、src/b.ts");
    expect(text).toContain("目录 \"D:\\code_space\\demo\"");
    expect(text).toContain("原文收进档案馆");
    expect(text).not.toContain("SECRET-HUGE-OUTPUT");
  });

  it("system prompt 禁止压缩：system 消息不进入剪报", () => {
    const messages: ClipSourceMessage[] = [
      { seq: 1, role: "system", content: "SYSTEM-PROMPT-MUST-NOT-LEAK", tokens: 100 },
      { seq: 2, role: "user", content: "必须保留：不要改测试；目标文件 src/core.ts。", tokens: 20 },
    ];
    const generated = generateDeterministicClip(input(messages, 400))!;
    expect(generated.text).not.toContain("SYSTEM-PROMPT-MUST-NOT-LEAK");
    expect(generated.text).toContain("不要改测试");
  });  it("无 m 编号的消息不伪造编号：仍按连续范围进入剪报，范围端点使用范围 ref", () => {
    const messages: ClipSourceMessage[] = [
      { seq: 10, ref: "m1", role: "user", content: "必须核对 src/core.ts。", tokens: 40 },
      { seq: 11, role: "assistant", content: "思考：需要先读配置再决定\n工具调用 read：{\"file_path\":\"src/core.ts\"}", tokens: 80 },
      { seq: 12, ref: "m2", role: "user", content: "继续执行。", tokens: 20 },
    ];
    const generated = generateDeterministicClip({
      ...input(messages, 800),
      rangeStartRef: "c8",
      rangeEndRef: "m2",
    })!;
    expect(generated.text).toContain("本页替掉 c8–m2");
    expect(generated.text).toContain("思考：需要先读配置");
    expect(generated.text).toContain("- （助手）：");
    expect(generated.text).not.toContain("- m1（助手）");
    expect(generated.text).not.toContain("- m2（助手）");
  });});