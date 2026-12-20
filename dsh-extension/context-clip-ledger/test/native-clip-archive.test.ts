// test/native-clip-archive.test.ts —— Rust 确定性剪报/档案馆排序真实 NAPI 测试
//
// 要求正式 .node 具备 generateClip / rankArchive；缺失时测试直接失败，不静默跳过。
import { describe, expect, it } from "vitest";
import { loadNativeEngine } from "../ts-core/native.ts";
import { createDshHarness } from "./helpers/dsh-harness.ts";

const engine = loadNativeEngine(JSON.stringify({}));
const hasClip = typeof engine.generateClip === "function";
const hasRank = typeof engine.rankArchive === "function";

describe("Rust 确定性剪报生成器（text-splitter/chunk/jieba/opencc/tree-sitter/regex/strsim/txtfp/petgraph/tiktoken）", () => {
  it("生成稳定剪报页：保留约束/路径/代码签名，工具体折叠为指针", () => {
    expect(hasClip).toBe(true);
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
    expect(parsed.generatorVersion).toBe("clip-rules-v12-rust");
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

  it("档案馆 Tantivy + cang-jie BM25 排序：中文查询命中并稳定排序", () => {
    expect(hasRank).toBe(true);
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
describe("真实 DSH harness 集成（SessionStore / TokenMeter / ToolsService / sessionData）", () => {
  it(
    "compact 走 native generateClip，ctx_index 走 native rankArchive，ctx_recall 取回原文",
    async () => {
      expect(hasClip && hasRank).toBe(true);
      const harness = await createDshHarness({
        contextWindow: 10_000,
        defaultMaxTokens: 200,
        engine: {
          protectedRounds: 1,
          reasoningReserveTokens: 0,
          clipGranularityTokens: 600,
          modelId: "test-model",
        },
      });
      const session = await harness.createSession("native-e2e-integration");
      harness.appendSystemHead(session);
      const longUser = "必须保留：不要动 src/core.ts；南京长江大桥；" + "alpha beta gamma ".repeat(80);
      const longAssistant =
        "决定采用方案 B。\n```rust\npub fn clip_page(input: &str) -> usize { input.len() }\nstruct ClipPage { pages: usize }\n```\n中文约束：档案馆必须能召回原文。" +
        "delta epsilon ".repeat(60);
      harness.addRound(session, 1, longUser, longAssistant);
      harness.addRound(session, 2, "round2 user " + "alpha beta ".repeat(80), "round2 assistant " + "gamma delta ".repeat(80));
      harness.addRound(session, 3, "round3 user " + "epsilon zeta ".repeat(80), "round3 assistant " + "eta theta ".repeat(80));
      const nodes = [...session.surface.nodes];
      const before = harness.ctx.tokenMeter.measure(session).totalTokens;
      const agent = harness.agentFor(session);
      const signal = new AbortController().signal;
      const result = await harness.engine.compactRegion(nodes[1]!, nodes[5]!, agent);
      const after = harness.ctx.tokenMeter.measure(session).totalTokens;
      expect(after).toBeLessThan(before);
      const events = await session.readEvents();
      const summary = events[result.summarySeq];
      expect(summary?.type).toBe("compaction/summary");
      if (summary?.type !== "compaction/summary") return;
      const text = (summary.data.rawOutput ?? [])
        .filter((block) => block.type === "text")
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("\n");
      expect(summary.data.provider).toBe("context-clip-ledger");
      expect(summary.data.model).toBe("clip-rules-v12-rust");
      expect(text).toContain("留着的话");
      expect(text).toContain("src/core.ts");
      expect(text).toContain("pub fn clip_page");
      expect(text).toContain("ctx_recall");
      expect(text).not.toMatch(/账本|checkpoint|compaction|epoch/i);
      const idx = await harness.engine.executeTool("ctx_index", { query: "南京 长江" }, agent, signal);
      const matches = idx.matches as Array<{ ref: string }>;
      expect(matches.length).toBeGreaterThan(0);
      const rec = await harness.engine.executeTool("ctx_recall", { refs: [matches[0]!.ref], max_tokens: 2000 }, agent, signal);
      const recalled = rec.recalled as Array<{ content: string }>;
      expect(recalled.some((item) => item.content.includes("南京长江大桥"))).toBe(true);
    },
  );
});
