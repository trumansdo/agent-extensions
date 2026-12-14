import { describe, it, expect } from "vitest";
import {
  CLIP_LEDGER_SECTION_NAME,
  CLIP_LEDGER_SYSTEM_SECTION,
  appendSystemSection,
} from "../ts-core/system-prompt.ts";

function presentation(sections: Array<{ name: string; text: string }> = []) {
  return { sections, contexts: [], variables: {} };
}

describe("系统提示段：剪报行为模型（I1：字节稳定）", () => {
  const S = CLIP_LEDGER_SYSTEM_SECTION;

  it("不含时间戳 / 运行期大数 / 百分比阈值", () => {
    expect(S).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(S).not.toMatch(/\d{4,}/); // 不放具体 token 数
    expect(S).not.toMatch(/\d+(\.\d+)?%/); // 阈值来自 CONFIG
  });

  it("骨架是剪报行为模型，而不是账本模型", () => {
    for (const token of ["报纸", "剪报册", "档案馆", "版面", "报头", "下一轮"]) {
      expect(S).toContain(token);
    }
    // 反面约束：不允许把内部会计等式当概念讲给模型
    expect(S).not.toMatch(/Total\s*=/);
    expect(S).not.toMatch(/Floor\s*=/);
    expect(S).not.toMatch(/frontier/);
    expect(S).not.toMatch(/epoch/);
    expect(S).not.toMatch(/compaction|checkpoint/i);
  });

  it("用字符画把「模型每轮看到什么」画出来", () => {
    // 结构性提示：横竖线 + 箭头，且四段版面都在图里
    expect(S).toMatch(/[┌└├│─]/);
    expect(S).toContain("▲");
    for (const token of ["报头", "剪报册", "桌上", "当前问题"]) {
      expect(S).toContain(token);
    }
    // 图不是装饰：必须点明"更早的期号被剪走"与"档案馆调阅"
    expect(S).toContain("更早的期号被剪走");
    expect(S).toContain("ctx_recall");
  });

  it("三个操作都用剪报语言讲清代价差别", () => {
    for (const token of ["ctx_compact", "ctx_clip", "ctx_rebase"]) {
      expect(S).toContain(token);
    }
    expect(S).toContain("成批装订");
    expect(S).toContain("整本重编");
    expect(S).toContain("最便宜");
    expect(S).toContain("越贵越稀疏");
  });

  it("写剪报的四条规矩齐全（含内在理由）", () => {
    expect(S).toContain("剪掉就看不见了");
    expect(S).toContain("写给未来的自己");
    expect(S).toContain("不许跳期");
    expect(S).toContain("没让你剪就别剪");
    // 目标与约束 / 决定与理由 / 坑 / 未验证项
    for (const token of ["目标与约束", "理由", "坑", "还没验证"]) {
      expect(S).toContain(token);
    }
  });

  it("职责边界：版面归插件，执笔只写字", () => {
    expect(S).toContain("你负责的只有格子里的字");
    expect(S).toContain("插件判定");
    expect(S).toContain("不能自造编号");
  });

  it("保留设计动机（缓存 / 减速 / 不依赖模型兜底）", () => {
    expect(S).toContain("缓存");
    expect(S).toContain("增长变慢");
    expect(S).toContain("不是兜底");
  });

  it("篇幅够用（>1200 字符）且不撑爆稳定头", () => {
    expect(S.length).toBeGreaterThan(1200);
    expect(S.length).toBeLessThan(4000); // 概念段别把稳定头撑太大
  });

  it("appendSystemSection 幂等：重复注入不会膨胀", () => {
    const once = appendSystemSection(presentation());
    const twice = appendSystemSection(once);
    expect(once.sections).toHaveLength(1);
    expect(twice.sections).toHaveLength(1);
    expect(twice.sections[0]!.name).toBe(CLIP_LEDGER_SECTION_NAME);
  });

  it("不破坏宿主已有 sections，且追加在末尾", () => {
    const base = presentation([{ name: "identity", text: "you are ..." }]);
    const out = appendSystemSection(base);
    expect(out.sections[0]!.name).toBe("identity");
    expect(out.sections[out.sections.length - 1]!.name).toBe(CLIP_LEDGER_SECTION_NAME);
  });
});

