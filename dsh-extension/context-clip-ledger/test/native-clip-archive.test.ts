// test/native-clip-archive.test.ts —— Rust 确定性剪报/档案馆排序真实 NAPI 测试
//
// 旧 .node 可能没有新方法（构建前），此时跳过；新二进制构建后必须真实走到 Rust 栈。
import { describe, expect, it } from "vitest";
import { loadNativeEngine } from "../ts-core/native.ts";

const engine = loadNativeEngine(JSON.stringify({}));
const hasClip = typeof engine.generateClip === "function";
const hasRank = typeof engine.rankArchive === "function";

describe("Rust 确定性剪报生成器（text-splitter/chunk/jieba/opencc/tree-sitter/regex/strsim/txtfp/petgraph/tiktoken）", () => {
  (hasClip ? it : it.skip)("生成稳定剪报页：保留约束/路径/代码签名，工具体折叠为指针", () => {
    const payload = {
      kind: "compact",
      ref: "seg7",
      rangeStartSeq: 7,
      rangeEndSeq: 9,
      originalTokens: 4000,
      targetTokens: 420,
      modelId: "deepseek-chat",
      messages: [
        {
          seq: 7,
          role: "user",
          content: "必须保留：不要动 src/core.ts；目标版本 1.2.3。",
          tokens: 80,
        },
        {
          seq: 8,
          role: "assistant",
          content:
            "决定采用方案 B。\n```rust\npub fn clip_page(input: &str) -> usize { input.len() }\nstruct ClipPage { pages: usize }\n```\n" +
            "中文约束：档案馆必须能召回原文。",
          tokens: 140,
        },
        {
          seq: 9,
          role: "tool",
          toolName: "pwsh",
          content: "TOOL-BODY-SHOULD-NOT-APPEAR ".repeat(1000),
          tokens: 2200,
        },
      ],
    };
    const raw1 = engine.generateClip!(JSON.stringify(payload));
    const raw2 = engine.generateClip!(JSON.stringify(payload));
    expect(raw1).toBe(raw2);
    const parsed = JSON.parse(raw1) as {
      text: string;
      tokens: number;
      keptFragments: number;
      pointerLines: number;
      generatorVersion: string;
    };
    expect(parsed.generatorVersion).toBe("clip-rules-v2-rust");
    expect(parsed.text).toContain("不要动 src/core.ts");
    expect(parsed.text).toContain("决定采用方案 B");
    expect(parsed.text).toContain("pub fn clip_page");
    expect(parsed.text).toContain("struct ClipPage");
    expect(parsed.text).toContain("中文约束");
    expect(parsed.text).toContain("ctx_recall");
    expect(parsed.text).toContain("\"seg7\"");
    expect(parsed.text).toContain("m9");
    expect(parsed.text).not.toContain("TOOL-BODY-SHOULD-NOT-APPEAR");
    expect(parsed.text).not.toMatch(/账本|ledger|checkpoint|compaction|epoch/i);
    expect(parsed.keptFragments).toBeGreaterThanOrEqual(3);
    expect(parsed.pointerLines).toBeGreaterThanOrEqual(1);
    expect(parsed.tokens).toBeGreaterThan(0);
  });

  (hasRank ? it : it.skip)("档案馆 Tantivy + cang-jie BM25 排序：中文查询命中并稳定排序", () => {
    const payload = {
      query: "南京长江",
      docs: [
        { ref: "c1", content: "南京长江大桥是重要桥梁，剪报册里保存过" },
        { ref: "c2", content: "这个是长江" },
        { ref: "c3", content: "今天天气很好，适合散步" },
      ],
    };
    const raw1 = engine.rankArchive!(JSON.stringify(payload));
    const raw2 = engine.rankArchive!(JSON.stringify(payload));
    expect(raw1).toBe(raw2);
    const parsed = JSON.parse(raw1) as { hits: Array<{ ref: string; score: number }> };
    expect(parsed.hits.length).toBeGreaterThan(0);
    expect(parsed.hits[0]?.ref).toBe("c1");
    expect(parsed.hits.every((hit) => hit.ref !== "c3")).toBe(true);
  });
});