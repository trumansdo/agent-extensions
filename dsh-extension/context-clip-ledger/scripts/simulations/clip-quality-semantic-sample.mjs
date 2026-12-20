#!/usr/bin/env node
// scripts/simulations/clip-quality-semantic-sample.mjs
// 无索引文件的轻量语义切片演示：只读工作区源文件，所有符号/引用信息仅在本次调用内存中存在。
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const req = createRequire(path.join(root, "package.json"));
const native = req(path.join(root, "clip_ledger.win32-x64-msvc.node"));
const engine = new native.ClipLedger(JSON.stringify({}));
const fixture = path.join(root, "fixtures", "semantic-workspace");
const modelId = "deepseek-chat";

function snapshotTree(dir) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const rel = path.relative(dir, full).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        out.push("D:" + rel);
        stack.push(full);
      } else {
        const bytes = fs.readFileSync(full);
        const hash = crypto.createHash("sha256").update(bytes).digest("hex");
        out.push("F:" + rel + ":" + bytes.length + ":" + hash);
      }
    }
  }
  return out.sort();
}

const changedFiles = ["src/core.ts", "src/ClipRuleService.java", "src/clip_rules.py"];
const messages = [
  { seq: 1, role: "user", content: "必须保留 src/core.ts 的公开接口，并保持 Java ClipRuleService 与 Python ClipRules 的入口签名。", tokens: 0 },
  { seq: 2, role: "assistant", content: "结论：先改 TS core.ts，再同步 Java/Python 调用方并补测试；不要改错误码。", tokens: 0 },
];
for (const m of messages) m.tokens = engine.countTokens(modelId, m.content);
const originalTokens = messages.reduce((sum, m) => sum + m.tokens, 0);
const payload = { kind: "compact", ref: "seg1", rangeStartSeq: 1, rangeEndSeq: 2, originalTokens, targetTokens: 700, modelId, workspaceRoot: fixture, changedFiles, messages };
const before = snapshotTree(fixture);
const raw1 = engine.generateClip(JSON.stringify(payload));
const raw2 = engine.generateClip(JSON.stringify(payload));
const output = JSON.parse(raw1);
const after = snapshotTree(fixture);
const added = after.filter((entry) => !before.includes(entry));
const removed = before.filter((entry) => !after.includes(entry));
const treeUnchanged = JSON.stringify(before) === JSON.stringify(after);
const failures = [];
if (raw1 !== raw2) failures.push("byteIdentical=false");
if (!treeUnchanged) failures.push("fixture tree changed");
if (!output.text.includes("变更上下文")) failures.push("missing 变更上下文");
if (!output.text.includes("相关引用")) failures.push("missing 相关引用");
if (!output.text.includes("相关测试")) failures.push("missing 相关测试");
if (failures.length > 0) {
  console.error("semantic sample failed: " + failures.join("; "));
  process.exit(1);
}

const lines = [];
lines.push("=".repeat(80));
lines.push("ContextClipLedger 无索引文件轻量语义切片演示（clip-rules-v11-rust）");
lines.push("=".repeat(80));
lines.push("生成方式：直接调用原生 generateClip；零模型；仅只读扫描工作区，所有符号/引用信息只在内存中，不写任何索引/缓存文件。");
lines.push("workspaceRoot: fixtures/semantic-workspace");
lines.push("changedFiles: " + changedFiles.join(", "));
lines.push("", "--- 输入消息 ---");
for (const m of messages) {
  lines.push("", "[m" + m.seq + " | " + m.role + " | tokens≈" + m.tokens + "]", m.content);
}
lines.push("", "--- 压缩输出（原样）---", "", output.text);
lines.push("", "--- 输出元数据 ---", JSON.stringify({ tokens: output.tokens, keptFragments: output.keptFragments, pointerLines: output.pointerLines, generatorVersion: output.generatorVersion, qualityProfile: output.qualityProfile, byteIdentical: raw1 === raw2 }, null, 2));
lines.push("", "--- 无索引文件校验 ---", "fixtureSnapshotBefore: " + JSON.stringify(before, null, 2), "fixtureSnapshotAfter: " + JSON.stringify(after, null, 2), "addedEntries: " + JSON.stringify(added), "removedEntries: " + JSON.stringify(removed), "fixtureTreeUnchanged: " + treeUnchanged, "workspaceIndexFilesWritten: 0");

const targetPath = path.join(root, "target", "clip-quality-semantic.txt");
fs.writeFileSync(targetPath, lines.join("\n") + "\n", "utf8");
console.log(JSON.stringify({ targetPath, bytes: fs.statSync(targetPath).size, bytesIdentical: raw1 === raw2, fixtureTreeUnchanged: treeUnchanged, addedEntries: added, removedEntries: removed, outputTokens: output.tokens, keptFragments: output.keptFragments, pointerLines: output.pointerLines }, null, 2));
