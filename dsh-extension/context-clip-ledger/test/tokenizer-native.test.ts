// test/tokenizer-native.test.ts —— native tiktoken 端口测试
// 注意：DSH 生产热路径只调用 native.countTokens()（摘要/召回/投影消息）；
// capacityCompute 是宿主无关端口，DSH 的容量/闸门走 ctx.tokenMeter + ts-core/gate。
//
// 这条测试咬住一个曾经的真实缺陷：native 的 tokenized_input 直接等于
// 密度估算（`// TODO: 实际分词`），而 encoding 的 encode 又只返回字符数，
// 于是"分词"从未真正发生。中文因此被低估 ~56%，闸门会触发得太晚。
import { describe, it, expect } from "vitest";
import { loadNativeEngine } from "../ts-core/native.ts";

const CONFIG = JSON.stringify({
  compact_threshold: 400_000,
  clip_threshold: 700_000,
  rebase_threshold: 700_000,
  force_threshold: 800_000,
  reject_threshold: 900_000,
  protected_recent_rounds: 3,
  visible_output_floor: 1000,
  tokenizer_version: "cl100k_base",
  cp_granularity: 50_000,
  max_clip_rounds: 10,
});

const engine = loadNativeEngine(CONFIG);
const mk = (text: string) => JSON.stringify([{ role: "user", content: text }]);
const capOf = (text: string, session = "sess-tok") =>
  JSON.parse(
    engine.capacityCompute(session, "deepseek-chat", mk(text), undefined, undefined),
  );

describe("native tiktoken 端口（capacityCompute 为宿主无关端口，DSH 不调用）", () => {
  it("capacityCompute 端口使用真实分词，而不是密度估算", () => {
    const text = "The quick brown fox jumps over the lazy dog. ".repeat(50);
    const cap = capOf(text);
    expect(cap.tokenizedInput).toBeGreaterThan(0);
    // 必须精确等于 native 对 canonical_text 的计数 + 每条 4 token 结构开销。
    const canonical = "user\n" + text + "\n";
    expect(cap.tokenizedInput).toBe(engine.countTokens("deepseek-chat", canonical) + 4);
    // 真实分词与 chars/系数 估算不应恰好相等（占位实现会让两者恒等）
    expect(cap.tokenizedInput).not.toBe(cap.estimatedInput);
    // 英文：cl100k 大约 4 字符/token
    expect(cap.tokenizedInput).toBeGreaterThan(text.length / 6);
    expect(cap.tokenizedInput).toBeLessThan(text.length / 3);
  });

  it("中文不再被低估：真实 token 数显著高于密度估算", () => {
    const text = "这是一段用于验证分词精度的中文文本，包含标点、数字 12345 与英文 words。".repeat(30);
    const cap = capOf(text);
    expect(cap.tokenizedInput).toBeGreaterThan(cap.estimatedInput);
    expect(cap.estimateErrorPct).toBeLessThan(0); // 负 = 估算偏低
  });

  it("前缀缓存命中：同一会话同一内容第二次 token 数一致且 cacheHit", () => {
    const text = "prefix cache probe ".repeat(40);
    const first = capOf(text, "sess-cache");
    const second = capOf(text, "sess-cache");
    expect(second.tokenizedInput).toBe(first.tokenizedInput);
    expect(second.prefixCacheHit).toBe(true);
  });
});

describe("countTokens：所有计数走 native", () => {
  it("直接调用 Rust tiktoken，不经过 TS 估算", () => {
    expect(engine.countTokens("deepseek-chat", "hello world")).toBeGreaterThan(0);
    expect(engine.countTokens("deepseek-chat", "")).toBe(0);
    expect(engine.countTokens("deepseek-chat", "你好世界")).toBeGreaterThan(0);
  });

  it("生产调用的 countTokens：中文显著高于 4 chars/token 启发式", () => {
    const zh = "这是一段用于验证分词精度的中文文本，包含标点、数字 12345 与英文 words。".repeat(20);
    expect(engine.countTokens("deepseek-chat", zh)).toBeGreaterThan(Math.ceil(zh.length / 4));
  });
});

