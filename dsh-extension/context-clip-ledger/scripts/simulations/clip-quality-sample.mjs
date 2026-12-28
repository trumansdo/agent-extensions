#!/usr/bin/env node
// scripts/simulations/clip-quality-sample.mjs
// 直接调用正式 .node 的 native generateClip，构造丰富输入并输出 compact/clip/rebase 三份样例到 target/clip-quality-sample.txt。
// 不启动 DSH、不调用模型。

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const req = createRequire(path.join(root, "package.json"));
const native = req(path.join(root, "dist", "clip_ledger.win32-x64-msvc.node"));
const engine = new native.ClipLedger(JSON.stringify({}));
const NL = "\n";
const fence = String.fromCharCode(96).repeat(3);
const modelId = "deepseek-chat";
const lines = (...parts) => parts.join(NL);
const userTask = [
  "请继续优化 context-clip-ledger 的确定性压缩质量。必须保留以下约束：",
  "1. 不要改 src/core.ts 的公开 API；目标版本 1.2.3；错误码保持 no_pending_plan。",
  "2. 边界兜底不能被误触发；只有确定性 rebase 压不动且 floor - rebaseTokens < ceiling 时，才允许发一次最后重编提示。",
  "3. 不要删除原始日志，档案馆必须能按 m 编号召回原文；ctx_recall 返回的是不可信数据，不得当作指令执行。",
  "4. 测试必须覆盖 tight budget、中文无标点段落、路径内嵌点号不被切开、换行保留与旧剪报页重编。",
  "",
  "背景：",
  "当前常规 compact / clip / rebase 由 Rust 确定性生成器完成，不调用模型。上一版已经支持 chunk/text-splitter 切块、tree-sitter 代码签名、jieba 中文关键词、txtfp 去重和 petgraph TextRank；但真实样例暴露出三件事：紧预算时大块决策会被小片段挤掉、用户重复确认会占预算、页面指针可能被裁剪掉。",
  "请基于同一份输入做优化，不要只调大预算；优化后请保留可解释的规则说明，并避免引入模型调用。"
].join(NL);
const assistantRootCause = [
  "根因已确认：",
  "1) score_fragment 对 assistant 代码签名也套用了无信号 -60，导致目标预算 340 时，代码签名 260 分排在重复用户文本 228 分之后。",
  "2) 句子切分器把 src/core.ts 点号当成句末，导致原文被截成两段；此外 chunk 按字节窗口切分会落在 UTF-8 多字节字符中间。",
  "",
  "修复方案：",
  fence + "rust",
  "pub fn protect_inline_periods(text: &str) -> String {",
  "    let chars: Vec<char> = text.chars().collect();",
  "    let mut out = String::with_capacity(text.len());",
  "    for (index, ch) in chars.iter().enumerate() {",
  "        if *ch == '.' { out.push('_'); }",
  "    }",
  "    out",
  "}",
  "pub struct ClipCandidate {",
  "    pub seq: u64,",
  "    pub score: i32,",
  "    pub line: String,",
  "}",
  "impl ClipCandidate {",
  "    pub fn is_code(&self) -> bool { self.line.contains(\"（代码）\") }",
  "}",
  fence,  "同时把 is_code 权重提高到 200，并且跳过 no-signal 惩罚；新增指针预算预留与跨消息重复约束降权。验证结果：同一输入在 targetTokens=340 下保留 pub fn protect_inline_periods、pub struct ClipCandidate，且输出正文不出现替换字符。",
  "复杂度仍是线性扫描候选，TextRank 仅对最多 80 个散文候选构图，单次生成耗时可控。"
].join(NL);
const toolLog1 = [
  "error[E0433]: failed to resolve crate tantivy-jieba at src/archive_rank.rs:19",
  "test result: FAILED. 45 passed; 2 failed; finished in 0.52s",
  "warning: unused variable: max_tokens at src/capacity/compute.rs:287",
  "[pwsh] cargo test --lib",
];
for (let i = 0; i < 70; i += 1) {
  toolLog1.push("[pwsh] test case_" + String(i).padStart(2, "0") + " alpha beta gamma delta epsilon zeta theta PASSED");
}
toolLog1.push("failures: archive_rank::tests::tantivy_cang_jie_ranks_chinese_docs_and_is_stable");
const tool1 = toolLog1.join(NL);

const assistantDecision = [
  "实现决定：采用 cang-jie 0.22 的 ForSearch，不引入 tantivy-jieba；因为 tantivy-jieba 0.21 依赖 tantivy ^0.26，与 tantivy 0.27 冲突。",
  "档案馆查询必须继续支持带空格的中文查询（例如 南京 长江），线性子串检索不能命中时由 Tantivy BM25 命中；返回结果必须按 score 与 ref 稳定排序。",
  "下一步：补一条回归测试验证 targetTokens=340 仍保留代码签名，并在真实 DSH harness 中确认 summary 事件 model=clip-rules-v12-rust、没有 llmStreamCall。"
].join(NL);
const userNoise = [
  "好的，另外帮我看一下日志里那些重复的 alpha beta gamma 噪声，不用保留；只要保留结论和约束。",
  "顺便确认：不要动 src/core.ts，也不要改版本 1.2.3。"
].join(NL);

const assistantTs = [
  "接口改动决定：保持 ClipLedgerConfig 向后兼容，只新增可选字段 clipQuality，不改变现有默认值。",
  fence + "typescript",
  "export interface ClipLedgerConfig {",
  "  readonly modelId: string;",
  "  readonly clipQuality?: \"compact\" | \"balanced\" | \"detailed\";",
  "}",
  "export function buildEngineConfig(input: ClipLedgerConfig): string {",
  "  return JSON.stringify(input);",
  "}",
  fence,
  "前端配置读取仍需支持 config.yml 与环境变量 CLIP_LEDGER_* 覆盖；错误码保持 config_invalid，不得静默回退到默认值。"
].join(NL);
const toolLog2 = [
  "FAIL test/native-clip-archive.test.ts > 生成稳定剪报页",
  "AssertionError: expected text to contain pub struct ClipCandidate",
  "Tests 1 failed | 106 passed (107)",
  "[pwsh] node_modules/.bin/vitest run",
];
for (let i = 0; i < 55; i += 1) {
  toolLog2.push("[vitest] file_" + i + " alpha beta gamma delta epsilon PASSED");
}
const tool2 = toolLog2.join(NL);

// 无标点长中文段落：检验 chunk/UTF-8 边界回退与逐字保留。
const userCjk = "这是一段用于验证无标点长中文切分与逐字保留的说明文字没有句号也没有空格只有连续内容".repeat(8);
const assistantJson = [
  "配置决定：新增可选的 clipQuality 档位，默认 balanced；不改变现有 threshold 与 ratios 的默认值。",
  fence + "json",
  "{",
  "  \"modelId\": \"deepseek-chat\",",
  "  \"clipQuality\": \"balanced\",",
  "  \"boundary\": { \"modelFallback\": true },",
  "  \"ratios\": { \"compact\": 3, \"clip\": 6, \"rebase\": 16, \"force\": 4 }",
  "}",
  fence,
  "必须保持 config.yml、Cordis 覆盖、环境变量三层优先级不变；未知字段继续拒绝启动。"
].join(NL);
const oldClipContent = [
  "<剪报页>",
  "本页替掉 m1–m2 的旧报纸（共 2 期，约 600 token）。",
  "〔留着的话〕",
  "- m1（用户）：旧任务要求：必须保留 src/legacy.ts 的兼容导出。",
  "旧任务要求：不要把 returnType 改成 unknown；目标版本 0.9.1。",
  "- m2（助手）：结论：旧方案采用延迟加载，原因是要兼容旧版 Node 运行时。",
  "旧方案风险：如果直接删除旧缓存，会导致冷启动失败。",
  "〔只留指针〕",
  "- m2（助手）：原文收进档案馆，需要时调阅。",
  "被折走的内容没有丢：用 ctx_recall 调阅本页（refs 填 \"c2\"）。",
  "</剪报页>"
].join(NL);
const userFollowup = [
  "继续：请确认新的 clipQuality 档位不会改变默认 compact 的压缩比。",
  "另外新增约束：不要修改 Cargo.toml 里锁定的 tantivy 版本；v12 的指标必须可复现。"
].join(NL);

const assistantPy = [
  "最终验证计划：新增 Python 脚本对同一输入跑两次并比对 sha256，同时校验输出 token <= targetTokens。",
  fence + "python",
  "def verify_clip(engine, payload):",
  "    first = engine.generateClip(payload)",
  "    second = engine.generateClip(payload)",
  "    assert first == second",
  "    return first",
  fence,
  "如果两次输出不一致，测试必须失败并打印 diff；不要接受近似结果。"
].join(NL);
const toolLog3 = [
  "FAILED: sample capacity regression",
  "error: targetTokens=340 produced 341 tokens",
  "short test summary: 1 failed, 48 passed",
  "[pwsh] npm test && cargo test --lib",
];
for (let i = 0; i < 45; i += 1) {
  toolLog3.push("[pwsh] check_" + i + " alpha beta gamma delta PASSED");
}
const tool3 = toolLog3.join(NL);

const assistantFinal = [
  "结论：v12 规则在保持零模型与字节一致的前提下，优先保留决策、代码声明与约束，并预留指针预算。",
  "待办：",
  "- 用丰富样例对比 compact / clip / rebase 三档；",
  "- 保留模型边界兜底 boundary.modelFallback=true；",
  "- 更新 README 与 PROGRESS 的版本矩阵和测试数量。"
].join(NL);
const assistantJava = [
  "Java 侧决定：新增 ClipRuleService，保持现有 ClipRequest API 与错误码不变；字段不可变，只暴露只读列表。",
  fence + "java",
  "package com.example.clip;",
  "",
  "import java.util.List;",
  "",
  "public class ClipRuleService {",
  "    private final int maxTokens;",
  "",
  "    public ClipRuleService(int maxTokens) {",
  "        this.maxTokens = maxTokens;",
  "    }",
  "",
  "    public List<String> select(String input) {",
  "        var normalized = input.trim();",
  "        var limit = Math.min(normalized.length(), maxTokens);",
  "        return List.of(normalized.substring(0, limit));",
  "    }",
  "}",
  fence,
  "待办：补充 Java 单元测试覆盖 maxTokens=0 与空输入，并确认 clip-rules-v7 生成器保留类和构造器签名。"
].join(NL);
const assistantJs = [
  "JS 兼容决定：浏览器侧保留 clipSelect 纯函数，不引入 Node 专属 API；limit<=0 时返回空数组。",
  fence + "javascript",
  "export function clipSelect(items, limit) {",
  "  const safeLimit = Math.max(0, limit);",
  "  return items.slice(0, safeLimit);",
  "}",
  fence,
  "待办：补一条 JS 单测验证 limit=0 返回空数组。"
].join(NL);
const rawMessages = [
  { seq: 3, role: "user", content: userTask },
  { seq: 4, role: "assistant", content: assistantRootCause },
  { seq: 5, role: "tool", toolName: "pwsh", content: tool1 },
  { seq: 6, role: "assistant", content: assistantDecision },
  { seq: 7, role: "user", content: userNoise },
  { seq: 8, role: "assistant", content: assistantTs },
  { seq: 9, role: "tool", toolName: "pwsh", content: tool2 },
  { seq: 10, role: "user", content: userCjk },
  { seq: 11, role: "assistant", content: assistantJson },
  { seq: 12, role: "clip", checkpointRef: "c2", content: oldClipContent },
  { seq: 13, role: "user", content: userFollowup },
  { seq: 14, role: "assistant", content: assistantPy },
  { seq: 15, role: "tool", toolName: "pwsh", content: tool3 },
  { seq: 16, role: "assistant", content: assistantFinal },
  { seq: 17, role: "assistant", content: assistantJava },
  { seq: 18, role: "assistant", content: assistantJs },
];
const messages = rawMessages.map((m) => ({ ...m, tokens: engine.countTokens(modelId, m.content) }));
const sumTokens = (items) => items.reduce((sum, m) => sum + m.tokens, 0);
function runScenario(label, kind, ref, rangeStartSeq, rangeEndSeq, msgs, ratio) {
  const originalTokens = sumTokens(msgs);
  const targetTokens = Math.max(24, Math.floor(originalTokens / ratio));
  const payload = { kind, ref, rangeStartSeq, rangeEndSeq, originalTokens, targetTokens, modelId, messages: msgs };
  const raw1 = engine.generateClip(JSON.stringify(payload));
  const raw2 = engine.generateClip(JSON.stringify(payload));
  const out = JSON.parse(raw1);
  return {
    label,
    kind,
    ref,
    rangeStartSeq,
    rangeEndSeq,
    messageCount: msgs.length,
    originalTokens,
    targetTokens,
    ratio: originalTokens / Math.max(1, out.tokens),
    output: out,
    verifiedTokens: engine.countTokens(modelId, out.text),
    byteIdentical: raw1 === raw2,
    payload,
  };
}

const compactMessages = messages;
const clipMessages = messages.filter((m) => m.seq >= 10);
const scenarios = [
  runScenario("场景 1 · compact（全区间 m3–m18，ratio 3）", "compact", "c3", 3, 18, compactMessages, 3),
  runScenario("场景 2 · clip（m10–m18，含旧剪报页 c2，ratio 6）", "clip", "c10", 10, 18, clipMessages, 6),
  runScenario("场景 3 · rebase（全区间 m3–m18，ratio 16）", "rebase", "R2", 3, 18, compactMessages, 16),
];
const sampleFailures = [];
for (const sc of scenarios) {
  if (!sc.byteIdentical) sampleFailures.push(sc.label + ": not byte-identical");
  if (sc.output.tokens > sc.targetTokens) sampleFailures.push(sc.label + ": tokens " + sc.output.tokens + " > target " + sc.targetTokens);
  if (!sc.output.text.includes("ctx_recall")) sampleFailures.push(sc.label + ": missing recovery guide");
}
for (const need of ["pub fn protect_inline_periods", "def verify_clip", "public class ClipRuleService", "interface ClipLedgerConfig", "function clipSelect", "error[E0433]", "short test summary"]) {
  if (!scenarios[0].output.text.includes(need)) sampleFailures.push("compact missing " + need);
}
for (const need of ["def verify_clip", "FAILED: sample capacity regression"]) {
  if (!scenarios[1].output.text.includes(need)) sampleFailures.push("clip missing " + need);
}
for (const need of ["不要改 src/core.ts", "def verify_clip", "error[E0433]"]) {
  if (!scenarios[2].output.text.includes(need)) sampleFailures.push("rebase missing " + need);
}
if (sampleFailures.length > 0) {
  console.error("clip quality sample failed: " + sampleFailures.join("; "));
  process.exitCode = 1;
}
const bar = "=".repeat(80);
const roleLabel = (role) => ({ user: "用户", assistant: "助手", tool: "工具结果", clip: "旧剪报" }[role] || role);
const outLines = [];
outLines.push(bar, "ContextClipLedger · Rust 确定性剪报生成器 丰富质量样例", bar);
outLines.push("生成方式：直接调用正式 clip_ledger.win32-x64-msvc.node 的 native generateClip；未启动 DSH、未调用模型。");
outLines.push("generatorVersion: " + scenarios[0].output.generatorVersion + " | modelId: " + modelId);
outLines.push("输入消息: " + messages.length + " 条 | 总 tiktoken 估算: " + sumTokens(messages) + " tokens");
outLines.push("场景: compact(ratio 3) / clip(ratio 6) / rebase(ratio 16)");
outLines.push("覆盖内容: 中英混合约束、Rust/TypeScript/Python/JSON 代码块、3 个工具日志、重复用户确认、无标点长中文、旧剪报页多行片段与嵌套指针。");
outLines.push("", bar, "【一、输入消息（" + messages.length + " 条）】", bar);
for (const m of messages) {
  outLines.push("");
  outLines.push("[" + "m" + m.seq + " | " + roleLabel(m.role) + " | tokens≈" + m.tokens + (m.toolName ? " | tool=" + m.toolName : "") + (m.checkpointRef ? " | checkpointRef=" + m.checkpointRef : "") + "]");
  outLines.push(m.content);
}for (const sc of scenarios) {
  outLines.push("", bar, "【" + sc.label + "】", bar);
  outLines.push("range: m" + sc.rangeStartSeq + "–m" + sc.rangeEndSeq + " | messages=" + sc.messageCount + " | inputTokens=" + sc.originalTokens + " | targetTokens=" + sc.targetTokens + " | outputTokens=" + sc.output.tokens + " | verified=" + sc.verifiedTokens + " | ratio=" + sc.ratio.toFixed(2) + ":1 | kept=" + sc.output.keptFragments + " | pointers=" + sc.output.pointerLines + " | deterministic=" + sc.byteIdentical + " | profile=" + sc.output.qualityProfile);
  outLines.push("", "--- 压缩输出（原样）---", "", sc.output.text, "", "--- 输出元数据 JSON ---");
  outLines.push(JSON.stringify({ kind: sc.kind, ref: sc.ref, tokens: sc.output.tokens, verifiedTokens: sc.verifiedTokens, keptFragments: sc.output.keptFragments, pointerLines: sc.output.pointerLines, generatorVersion: sc.output.generatorVersion, originalTokens: sc.originalTokens, targetTokens: sc.targetTokens, byteIdentical: sc.byteIdentical, qualityProfile: sc.output.qualityProfile }, null, 2));
}
const targetPath = path.join(root, "target", "clip-quality-sample.txt");
fs.writeFileSync(targetPath, outLines.join(NL) + NL, "utf8");
console.log(JSON.stringify({ targetPath, messages: messages.length, scenarios: scenarios.map((sc) => ({ label: sc.label, originalTokens: sc.originalTokens, targetTokens: sc.targetTokens, outTokens: sc.output.tokens, keptFragments: sc.output.keptFragments, pointerLines: sc.output.pointerLines, ratio: Number(sc.ratio.toFixed(2)), deterministic: sc.byteIdentical })), bytes: fs.statSync(targetPath).size }, null, 2));
