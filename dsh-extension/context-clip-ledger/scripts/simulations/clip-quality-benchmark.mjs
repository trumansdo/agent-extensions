#!/usr/bin/env node
// scripts/simulations/clip-quality-benchmark.mjs
// 零模型 Rust 确定性剪报基准：7 个代码修改/调试/紧预算用例，输出完整输入输出与可量化指标到 target/clip-quality-cases.txt。
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const req = createRequire(path.join(root, "package.json"));
const native = req(path.join(root, "clip_ledger.win32-x64-msvc.node"));
const engine = new native.ClipLedger(JSON.stringify({}));
const NL = "\n";
const fence = String.fromCharCode(96).repeat(3);
const modelId = "deepseek-chat";
const expectedVersion = "clip-rules-v12-rust";
const cases = [];
const roleLabel = (role) => ({ user: "用户", assistant: "助手", tool: "工具结果", clip: "旧剪报" }[role] || role);

function addCase(name, kind, ref, rangeStartSeq, rangeEndSeq, specs, ratio, expectKeys, forbidden) {
  const messages = specs.map((spec) => ({ ...spec, tokens: engine.countTokens(modelId, spec.content) }));
  const originalTokens = messages.reduce((sum, m) => sum + m.tokens, 0);
  const targetTokens = Math.max(24, Math.floor(originalTokens / ratio));
  const payload = { kind, ref, rangeStartSeq, rangeEndSeq, originalTokens, targetTokens, modelId, messages };
  const raw1 = engine.generateClip(JSON.stringify(payload));
  const raw2 = engine.generateClip(JSON.stringify(payload));
  const output = JSON.parse(raw1);
  const matched = expectKeys.filter((key) => output.text.includes(key));
  const leaked = forbidden.filter((key) => output.text.includes(key));
  cases.push({ name, kind, ref, rangeStartSeq, rangeEndSeq, ratio, messages, originalTokens, targetTokens, output, verifiedTokens: engine.countTokens(modelId, output.text), byteIdentical: raw1 === raw2, expectKeys, matched, forbidden, leaked });
}

const block = (lang, lines) => [fence + lang, ...lines, fence].join(NL);
const javaLines = [
  "package com.example.clip;",
  "",
  "import java.util.List;",
  "",
  "public class ClipService {",
  "    private final int limit;",
  "",
  "    public ClipService(int limit) {",
  "        this.limit = limit;",
  "    }",
  "",
  "    public List<String> clip(String input) {",
  "        var normalized = input.trim();",
  "        var secretBody = normalized.substring(0, Math.min(normalized.length(), limit));",
  "        var ignored = secretBody.toLowerCase();",
  "        return List.of(ignored);",
  "    }",
  "}",
];
addCase(
  "Java compact", "compact", "seg9", 9, 11,
  [
    { seq: 9, role: "user", content: "必须保留 src/core.ts 1.2.3 的接口；不要改错误码 no_pending_plan。" },
    { seq: 10, role: "assistant", content: "Java 方案：保持构造器签名不变。\n" + block("java", javaLines) },
    { seq: 11, role: "tool", toolName: "pwsh", content: "error: compile failed at src/core.ts:42\nFAILED testService\n" + "noise alpha beta gamma\n".repeat(60) },
  ],
  3,
  ["package com.example.clip;", "import java.util.List;", "public class ClipService {", "private final int limit;", "public ClipService(int limit) {", "public List<String> clip(String input) {", "src/core.ts", "error: compile failed", "src/core.ts 1.2.3", "不要改错误码 no_pending_plan"],
  ["var secretBody", "secretBody", "noise alpha beta gamma", "noise alpha beta"],
);
const rustLines = [
  "use std::collections::HashMap;",
  "pub struct ClipPage {",
  "    pub seq: u64,",
  "    pub score: i32,",
  "}",
  "impl ClipPage {",
  "    pub fn score(&self, input: &str) -> usize {",
  "        let normalized = input.trim();",
  "        let secretBody = normalized.len();",
  "        let ignored = secretBody * 2;",
  "        ignored",
  "    }",
  "}",
];
addCase(
  "Rust compact", "compact", "seg4", 4, 6,
  [
    { seq: 4, role: "user", content: "必须保持零模型与 src/core.ts 的 API；目标版本 1.2.3。" },
    { seq: 5, role: "assistant", content: "Rust 方案：结构体字段与 impl 保持不变。\n" + block("rust", rustLines) },
    { seq: 6, role: "tool", toolName: "pwsh", content: "error[E0433]: failed to resolve crate tantivy-jieba at src/archive_rank.rs:19\n" + "noise delta epsilon zeta\n".repeat(70) },
  ],
  3,
  ["use std::collections::HashMap;", "pub struct ClipPage {", "pub seq: u64,", "impl ClipPage {", "pub fn score(&self, input: &str) -> usize {", "src/core.ts", "error[E0433]", "必须保持零模型", "目标版本 1.2.3"],
  ["let secretBody", "secretBody", "noise delta epsilon zeta", "noise delta epsilon"],
);
const pyLines = [
  "import json",
  "from dataclasses import dataclass",
  "",
  "@dataclass",
  "class ClipConfig:",
  "    limit: int = 10",
  "",
  "class ClipService:",
  "    def __init__(self, config: ClipConfig):",
  "        self.config = config",
  "",
  "    def select(self, text: str) -> list[str]:",
  "        normalized = text.strip()",
  "        secret_body = normalized[: self.config.limit]",
  "        return [secret_body]",
];
addCase(
  "Python compact", "compact", "seg12", 12, 14,
  [
    { seq: 12, role: "user", content: "必须保留 src/core.ts 的接口；目标版本 1.2.3；不要改错误码 no_pending_plan。" },
    { seq: 13, role: "assistant", content: "Python 方案：保留类和方法签名。\n" + block("python", pyLines) },
    { seq: 14, role: "tool", toolName: "pwsh", content: "Traceback (most recent call last):\nAssertionError: expected src/core.ts to keep limit\n" + "noise theta iota kappa\n".repeat(60) },
  ],
  3,
  ["import json", "from dataclasses import dataclass", "class ClipConfig:", "limit: int = 10", "class ClipService:", "def __init__(self, config: ClipConfig):", "def select(self, text: str) -> list[str]:", "src/core.ts", "Traceback", "目标版本 1.2.3", "不要改错误码 no_pending_plan"],
  ["secret_body =", "secret_body", "noise theta iota kappa", "noise theta iota"],
);
const tsBlock = block("typescript", [
  "export interface ClipConfig {",
  "  readonly limit: number;",
  "}",
  "export function clipTs(input: string, limit: number): string[] {",
  "  const secretTs = input.slice(0, limit);",
  "  return [secretTs];",
  "}",
]);
const jsBlock = block("javascript", [
  "export function clipJs(items, limit) {",
  "  const secretJs = items.slice(0, limit);",
  "  return secretJs;",
  "}",
]);
addCase(
  "TypeScript + JavaScript compact", "compact", "seg15", 15, 17,
  [
    { seq: 15, role: "user", content: "必须保留 src/core.ts 的导入路径；版本 1.2.3。" },
    { seq: 16, role: "assistant", content: "TS/JS 方案：接口与函数签名保持不变。\n" + tsBlock + "\n" + jsBlock },
    { seq: 17, role: "tool", toolName: "pwsh", content: "FAILED: tsc type error at src/core.ts\n" + "noise lambda mu nu\n".repeat(120) },
  ],
  3,
  ["interface ClipConfig {", "readonly limit: number;", "function clipTs(input: string, limit: number): string[] {", "function clipJs(items, limit) {", "src/core.ts", "FAILED: tsc", "版本 1.2.3"],
  ["secretTs", "secretJs", "noise lambda mu nu", "noise lambda mu"],
);
const diffLines = [
  "diff --git a/src/core.ts b/src/core.ts",
  "--- a/src/core.ts",
  "+++ b/src/core.ts",
  "@@ -10,7 +10,7 @@ export function clip(input: string) {",
  " const unchangedOne = 1;",
  " const unchangedTwo = 2;",
  "-const oldValue = 3;",
  "+const newValue = 4;",
  " const unchangedThree = 5;",
];
addCase(
  "Diff review compact", "compact", "seg18", 18, 21,
  [
    { seq: 18, role: "user", content: "必须审查 src/core.ts 的改动；不要漏掉 hunk。" },
    { seq: 19, role: "assistant", content: "补丁摘要：\n" + block("diff", diffLines) },
    { seq: 21, role: "tool", toolName: "pwsh", content: "git status noise alpha beta gamma\n".repeat(80) },
  ],
  3,
  ["diff --git a/src/core.ts", "+++ b/src/core.ts", "@@ -10,7 +10,7 @@", "-const oldValue = 3;", "+const newValue = 4;", "src/core.ts", "必须审查 src/core.ts"],
  ["unchangedOne", "unchangedTwo", "unchangedThree", "git status noise"],
);
const oldClip = [
  "<剪报页>",
  "本页替掉 m1–m2 的旧报纸（共 2 期，约 400 token）。",
  "〔留着的话〕",
  "- m1（用户）：旧约束：必须保持零模型，不要删除原始日志。",
  "旧约束补充：目标版本 1.2.3；不要改 src/core.ts。",
  "</剪报页>",
].join(NL);
addCase(
  "Tight rebase with old clip", "rebase", "R2", 20, 24,
  [
    { seq: 20, role: "user", content: "必须保持零模型，不要删除原始日志；目标版本 1.2.3。" },
    { seq: 21, role: "clip", checkpointRef: "c2", content: oldClip },
    { seq: 22, role: "assistant", content: "验证方案：\n" + block("python", ["def verify_clip(engine, payload):", "    first = engine.generateClip(payload)", "    second = engine.generateClip(payload)", "    assert first == second", "    return first"]) },
    { seq: 23, role: "tool", toolName: "pwsh", content: "FAILED: test sample\n" + "noise alpha beta gamma\n".repeat(120) },
  ],
  5,
  ["必须保持零模型，不要删除原始日志；目标版本 1.2.3。", "def verify_clip", "FAILED: test sample"],
  ["noise alpha beta gamma", "noise alpha beta", "first = engine"],
);
addCase(
  "Bilingual constraint dedup", "compact", "seg3", 3, 8,
  [
    { seq: 3, role: "user", content: "必须保持零模型与字节一致；不要删除 src/core.ts；目标版本 1.2.3。\nDo not call any model for clipping." },
    { seq: 4, role: "assistant", content: "结论：采用确定性 Rust 生成器，下一步补 Java/Python 回归测试。" },
    { seq: 7, role: "user", content: "顺便确认：不要动 src/core.ts，也不要改版本 1.2.3；噪声不用保留。" + " filler".repeat(80) },
    { seq: 8, role: "tool", toolName: "pwsh", content: "noise log delta epsilon\n".repeat(100) },
  ],
  3,
  ["必须保持零模型与字节一致；不要删除 src/core.ts；目标版本 1.2.3。", "Do not call any model for clipping.", "结论：采用确定性 Rust 生成器"],
  ["顺便确认", "filler filler", "noise log delta epsilon"],
);
const benchFailures = [];
for (const c of cases) {
  if (c.matched.length !== c.expectKeys.length) {
    benchFailures.push(c.name + ": retained " + c.matched.length + "/" + c.expectKeys.length);
  }
  if (c.leaked.length > 0) benchFailures.push(c.name + ": noise leak " + c.leaked.join(","));
  if (!c.byteIdentical) benchFailures.push(c.name + ": not byte-identical");
  if (c.output.tokens > c.targetTokens) benchFailures.push(c.name + ": over target " + c.output.tokens + ">" + c.targetTokens);
  if (c.verifiedTokens !== c.output.tokens) benchFailures.push(c.name + ": verifiedTokens mismatch");
  if (c.output.generatorVersion !== expectedVersion) benchFailures.push(c.name + ": unexpected generatorVersion " + c.output.generatorVersion);
}
if (benchFailures.length > 0) {
  console.error("clip quality benchmark failed: " + benchFailures.join("; "));
  process.exitCode = 1;
}
const bar = "=".repeat(80);
const lines = [];
lines.push(bar, "ContextClipLedger · 零模型 Rust 确定性剪报基准（v11）", bar);
lines.push("生成方式：直接调用正式 clip_ledger.win32-x64-msvc.node 的 native generateClip；未启动 DSH、未调用模型。");
lines.push("评分口径：budgetUse=实际输出 tokens / targetTokens；retainedFactsProxy=手工预期的保留事实命中数 / 总数（非独立 ground truth）；noiseLeak=正文命中的禁用标记个数（非完整噪声质量评估）；deterministic=同输入两次字节一致。");
lines.push("", "汇总：");
for (const c of cases) {
  const budgetUse = ((c.output.tokens / c.targetTokens) * 100).toFixed(1);
  lines.push("- " + c.name + " [" + c.output.qualityProfile + "] " + c.originalTokens + "->" + c.output.tokens + " (target " + c.targetTokens + ", use " + budgetUse + "%, ratio " + (c.originalTokens / Math.max(1, c.output.tokens)).toFixed(2) + ":1) | retainedFactsProxy " + c.matched.length + "/" + c.expectKeys.length + " | noiseLeak " + c.leaked.length + " | deterministic " + c.byteIdentical);
}
lines.push("", bar);
for (const c of cases) {
  lines.push("", "【用例：" + c.name + "】", bar);
  const budgetUse = ((c.output.tokens / c.targetTokens) * 100).toFixed(1);
  lines.push("kind=" + c.kind + " ref=" + c.ref + " range=m" + c.rangeStartSeq + "–m" + c.rangeEndSeq + " | input=" + c.originalTokens + " target=" + c.targetTokens + " output=" + c.output.tokens + " verified=" + c.verifiedTokens + " budgetUse=" + budgetUse + "% ratio=" + (c.originalTokens / Math.max(1, c.output.tokens)).toFixed(2) + ":1 profile=" + c.output.qualityProfile + " kept=" + c.output.keptFragments + " pointers=" + c.output.pointerLines + " deterministic=" + c.byteIdentical);
  lines.push("保留事实代理命中 " + c.matched.length + "/" + c.expectKeys.length + "：" + c.expectKeys.map((k) => (c.matched.includes(k) ? "✓ " : "✗ ") + k).join(" | "));
  lines.push("噪声泄漏 " + c.leaked.length + "：" + (c.leaked.length ? c.leaked.join(" | ") : "无"));  lines.push("", "--- 输入消息 ---");
  for (const m of c.messages) {
    lines.push("", "[m" + m.seq + " | " + roleLabel(m.role) + " | tokens≈" + m.tokens + (m.toolName ? " | tool=" + m.toolName : "") + "]");
    lines.push(m.content);
  }
  lines.push("", "--- 压缩输出（原样）---", "", c.output.text);
  lines.push("", "--- 输出元数据 ---", JSON.stringify({ kind: c.kind, ref: c.ref, tokens: c.output.tokens, verifiedTokens: c.verifiedTokens, keptFragments: c.output.keptFragments, pointerLines: c.output.pointerLines, generatorVersion: c.output.generatorVersion, qualityProfile: c.output.qualityProfile, originalTokens: c.originalTokens, targetTokens: c.targetTokens, byteIdentical: c.byteIdentical }, null, 2));
  lines.push("", bar);
}
const targetPath = path.join(root, "target", "clip-quality-cases.txt");
fs.writeFileSync(targetPath, lines.join(NL) + NL, "utf8");
const summary = cases.map((c) => ({ name: c.name, profile: c.output.qualityProfile, originalTokens: c.originalTokens, targetTokens: c.targetTokens, outputTokens: c.output.tokens, budgetUsePct: Number(((c.output.tokens / c.targetTokens) * 100).toFixed(1)), ratio: Number((c.originalTokens / Math.max(1, c.output.tokens)).toFixed(2)), retainedFactsProxy: c.matched.length + "/" + c.expectKeys.length, noiseLeak: c.leaked.length, keptFragments: c.output.keptFragments, pointerLines: c.output.pointerLines, deterministic: c.byteIdentical }));
console.log(JSON.stringify({ targetPath, bytes: fs.statSync(targetPath).size, cases: summary }, null, 2));
