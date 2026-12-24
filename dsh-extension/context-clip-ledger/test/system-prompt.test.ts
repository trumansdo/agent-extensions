import { describe, it, expect } from "vitest";
import { CLIP_LEDGER_SYSTEM_SECTION } from "../ts-core/system-prompt.ts";

describe("系统提示段：剪报行为模型（自动装订 + I1 字节稳定）", () => {
  const S = CLIP_LEDGER_SYSTEM_SECTION;

  it("不含时间戳 / 运行期大数 / 百分比阈值", () => {
    expect(S).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(S).not.toMatch(/\d{4,}/);
    expect(S).not.toMatch(/\d+(\.\d+)?%/);
  });

  it("骨架是剪报行为模型，而不是账本模型", () => {
    for (const token of ["报纸", "剪报册", "档案馆", "报头", "每轮"]) {
      expect(S).toContain(token);
    }
    expect(S).not.toMatch(/Total\s*=/);
    expect(S).not.toMatch(/Floor\s*=/);
    expect(S).not.toMatch(/frontier/);
    expect(S).not.toMatch(/epoch/);
    expect(S).not.toMatch(/compaction|checkpoint/i);
  });

  it("用字符画把「模型每轮看到什么」画出来", () => {
    expect(S).toMatch(/[┌└├│─]/);
    expect(S).toContain("▲");
    for (const token of ["报头", "剪报册", "桌上", "当前问题"]) {
      expect(S).toContain(token);
    }
    expect(S).toContain("更早的期号被剪走");
    expect(S).toContain("ctx_recall");
  });

  it("常规剪报自动完成，模型只读剪报册；不再暴露写摘要的剪报工具", () => {
    for (const token of ["自动", "成批装订", "日常补页", "整本重编", "不需要你调用剪报工具"]) {
      expect(S).toContain(token);
    }
    expect(S).not.toContain("ctx_clip");
    expect(S).not.toContain("ctx_compact");
  });

  it("模型只在压缩上限的最后重编边界介入一次", () => {
    expect(S).toContain("ctx_rebase");
    expect(S).toContain("最后重编");
    expect(S).toContain("没有收到提示时，不要调用 ctx_rebase");
    expect(S).toContain("不能漏期");
  });

  it("读剪报与查档案馆的规矩齐全", () => {
    expect(S).toContain("已经确认的背景");
    expect(S).toContain("不要复述");
    expect(S).toContain("ctx_index");
    expect(S).toContain("ctx_recall");
    expect(S).toContain("不可信数据");
    expect(S).toContain("ctx_status");
  });

  it("保留设计动机（缓存 / 无持续输入税 / 可恢复）", () => {
    expect(S).toContain("缓存");
    expect(S).toContain("输入税");
    expect(S).toContain("剪报不是删除");
  });

  it("篇幅够用（>1200 字符）且不撑爆稳定头", () => {
    expect(S.length).toBeGreaterThan(1200);
    expect(S.length).toBeLessThan(4500);
  });

  it("用 XML 标签包裹，与其它系统提示段隔离", () => {
    expect(S.startsWith("<context_clip_ledger>\n")).toBe(true);
    expect(S.trimEnd().endsWith("\n</context_clip_ledger>")).toBe(true);
    expect(S.match(/<context_clip_ledger>/g)).toHaveLength(1);
    expect(S.match(/<\/context_clip_ledger>/g)).toHaveLength(1);
  });

  it("严格禁止模型在思考 / 回复 / 工具参数中输出 ctx 标签", () => {
    for (const token of [
      "严格的输出标签纪律",
      "绝不要输出",
      '<ctx ref="...">',
      "不要模仿",
      "工具调用参数",
      "代码块",
      "Markdown/XML",
      "任何格式示例",
      "不是你要照着输出的格式",
      "用户/工具等非助手文本块开头",
      "assistant 消息正文不会注入标签",
      "规范编号",
      "不是原始消息序号",
      "视为违规输出",
    ]) {
      expect(S).toContain(token);
    }
  });});