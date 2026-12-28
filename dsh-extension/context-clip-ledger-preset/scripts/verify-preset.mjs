#!/usr/bin/env node
// 断言生成的预设除 compaction group 外完整保留随附 standard 预设，
// 只替换预期的 compaction 条目，并与 companion 包清单保持一致。
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolveDshWebAppPackage } from "./resolve-dsh-web-app.mjs";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mainPluginRoot = path.resolve(packageRoot, "..", "context-clip-ledger");
const webAppPackagePath = resolveDshWebAppPackage({ packageRoot, mainPluginRoot });
const webAppVersion = JSON.parse(fs.readFileSync(webAppPackagePath, "utf8")).version;
const sourcePath = path.join(path.dirname(webAppPackagePath), "presets", "standard.patch.yml");
const sourceText = fs.readFileSync(sourcePath, "utf8");
const generatedPath = path.join(packageRoot, "cordis.patch.yml");
const generatedText = fs.readFileSync(generatedPath, "utf8");
const sourceHash = crypto.createHash("sha256").update(sourceText).digest("hex");

const mainPkg = JSON.parse(fs.readFileSync(path.join(mainPluginRoot, "package.json"), "utf8"));
const presetPkg = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
assert.equal(presetPkg.name, "@trumansdo/context-clip-ledger-preset");
assert.equal(presetPkg.dsh?.manifestVersion, 1);
assert.equal(presetPkg.dsh?.bundle?.patch, "./cordis.patch.yml");
assert.ok(Array.isArray(presetPkg.files) && presetPkg.files.includes("cordis.patch.yml"), "npm files must include cordis.patch.yml");
assert.ok(presetPkg.files.includes("index.js"), "npm files must include the Host entry index.js");
assert.ok(presetPkg.files.includes("lib/client.js"), "npm files must include the built client bundle");
assert.equal(presetPkg.main, "./index.js");
assert.equal(presetPkg.exports?.["./client"], "./lib/client.js");
assert.equal(presetPkg.dsh?.client?.platform, "web");
assert.ok(Array.isArray(presetPkg.dsh?.client?.inject) && presetPkg.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-conversation"));
assert.ok(fs.existsSync(path.join(packageRoot, "index.js")), "Host entry index.js must exist");
const clientBundlePath = path.join(packageRoot, "lib", "client.js");
assert.ok(fs.existsSync(clientBundlePath), "built client bundle lib/client.js must exist (run npm run build:client)");
const clientBundle = fs.readFileSync(clientBundlePath, "utf8");
assert.ok(clientBundle.includes("window.__ModuleLoader__.load({id:`@trumansdo/context-clip-ledger-preset`"), "client bundle must register the package id");
assert.ok(clientBundle.includes("conversation.view"), "client bundle must register a main conversation view tab");
assert.ok(clientBundle.includes("id: \"clip-ledger\""), "client bundle must register the clip-ledger view id");
assert.equal(
  presetPkg.dependencies?.["@trumansdo/context-clip-ledger"],
  `>=${mainPkg.version}`,
  "companion dependency must be an open-ended lower bound matching the sibling plugin version",
);
assert.equal(presetPkg.engines?.dsh, mainPkg.engines?.dsh, "companion engines.dsh must match the sibling plugin");
assert.equal(presetPkg.engines?.node, mainPkg.engines?.node, "companion engines.node must match the sibling plugin");

function loadYaml() {
  for (const base of [path.join(mainPluginRoot, "package.json"), path.join(packageRoot, "package.json"), path.join(process.cwd(), "package.json")]) {
    try {
      return createRequire(base)("yaml");
    } catch {}
  }
  throw new Error("cannot resolve the yaml package; install dependencies before running tests");
}
const yaml = loadYaml();
const jsTag = { tag: "tag:yaml.org,2002:js", resolve: (value) => ({ __js: value }) };
function parsePreset(text) {
  const doc = yaml.parseDocument(text, { customTags: [jsTag] });
  assert.equal(doc.errors.length, 0, `YAML parse errors: ${doc.errors.map((error) => error.message).join("; ")}`);
  return doc.toJS();
}const sourceDoc = parsePreset(sourceText);
const generatedDoc = parsePreset(generatedText);
assert.ok(Array.isArray(sourceDoc) && sourceDoc.length === 1, "source preset must contain one patch list");
assert.ok(Array.isArray(generatedDoc) && generatedDoc.length === 1, "generated patch must contain one patch list");
assert.ok(Array.isArray(generatedDoc[0].insert) && generatedDoc[0].insert.length === 2, "generated patch must contain the viewer host row and one preset row");
const viewerRow = generatedDoc[0].insert.find((row) => row?.id === "context-clip-ledger-viewer");
assert.deepEqual(viewerRow, { id: "context-clip-ledger-viewer", name: "@trumansdo/context-clip-ledger-preset" });
const sourceRow = sourceDoc[0].insert.find((row) => row?.config?.id === "standard");
assert.ok(sourceRow, "source standard preset row not found");
const generatedRow = generatedDoc[0].insert.find((row) => row?.id === "preset-standard-clip");
assert.ok(generatedRow, "generated standard-clip preset row not found");
assert.equal(generatedRow.id, "preset-standard-clip");
assert.equal(generatedRow.name, "@deepseek-ai/dsh-agent-preset");
assert.equal(generatedRow.config?.id, "standard-clip");
assert.equal(generatedRow.config?.name, "Standard · 剪报");
assert.equal(generatedRow.config?.description, "标准编码智能体，使用 ContextClipLedger 做确定性上下文压缩");
assert.equal(generatedRow.config?.order, 0);
assert.ok(Array.isArray(generatedRow.config?.plugins), "generated preset plugins must be an array");

const sourcePlugins = sourceRow.config.plugins;
const generatedPlugins = generatedRow.config.plugins;
assert.deepEqual(
  generatedPlugins.filter((plugin) => plugin?.id !== "compaction"),
  sourcePlugins.filter((plugin) => plugin?.id !== "compaction"),
  "parsed plugin rows outside compaction must equal the shipped standard preset",
);
const generatedCompaction = generatedPlugins.filter((plugin) => plugin?.id === "compaction");
assert.equal(generatedCompaction.length, 1, "generated preset must contain exactly one compaction group");
assert.deepEqual(generatedCompaction[0], {
  id: "compaction",
  name: "cordis:group",
  group: true,
  isolate: { compaction: true },
  config: [
    { id: "context-clip-ledger", name: "@trumansdo/context-clip-ledger" },
    { id: "command-compact", name: "@deepseek-ai/dsh-command-compact" },
  ],
});
const serializedGenerated = JSON.stringify(generatedDoc);
for (const forbidden of ["compaction-basic", "tool-result-pruner"]) {
  assert.ok(!serializedGenerated.includes(forbidden), `generated preset must not load ${forbidden}`);
}

const generatedHeader = generatedText.split(/\r?\n/).slice(0, 6).join("\n");
assert.ok(
  generatedHeader.includes("# 源文件：@deepseek-ai/dsh-web-app 随附的 presets/standard.patch.yml") &&
    generatedHeader.includes(`# 生成时版本：${webAppVersion}`),
  "generated header must record the source DSH standard preset and generation version",
);
assert.ok(generatedHeader.includes(sourceHash), "generated header must record the exact source preset hash");

const contentLines = (text) => text.split(/\r?\n/).filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
function splitPlugins(lines) {
  const marker = lines.findIndex((line) => /^        plugins:\s*$/.test(line));
  assert.ok(marker >= 0, "missing preset plugins marker");
  return lines.slice(marker + 1);
}
function stripCompactionBlock(lines) {
  const start = lines.findIndex((line) => /^(\s*)- id: compaction\s*$/.test(line));
  assert.ok(start >= 0, "missing compaction group");
  const indent = lines[start].match(/^(\s*)/)[1].length;
  let end = start + 1;
  while (end < lines.length) {
    const trimmed = lines[end].trim();
    const leading = lines[end].match(/^(\s*)/)[1].length;
    if (trimmed.startsWith("- ") && leading <= indent) break;
    end += 1;
  }
  return { block: lines.slice(start, end), remaining: [...lines.slice(0, start), ...lines.slice(end)] };
}
const sourceLines = contentLines(sourceText);
const generatedLines = contentLines(generatedText);
const sourcePluginLines = stripCompactionBlock(splitPlugins(sourceLines));
const generatedPluginLines = stripCompactionBlock(splitPlugins(generatedLines));
assert.deepEqual(
  generatedPluginLines.remaining,
  sourcePluginLines.remaining,
  "every prompt/tool/skill/planning/delegation row outside the compaction group must stay verbatim",
);
assert.ok(sourcePluginLines.remaining.some((line) => line.includes("tool-fs")));
assert.ok(sourcePluginLines.remaining.some((line) => line.includes("plan-mode")));
assert.ok(sourcePluginLines.remaining.some((line) => line.includes("tool-subagent")));

const generatedCompactionMarker = generatedLines.findIndex((line) => /^        plugins:\s*$/.test(line));
assert.deepEqual(generatedLines.slice(0, generatedCompactionMarker), [
  "- insert:",
  "    - id: context-clip-ledger-viewer",
  "      name: '@trumansdo/context-clip-ledger-preset'",
  "    - id: preset-standard-clip",
  "      name: '@deepseek-ai/dsh-agent-preset'",
  "      config:",
  "        id: standard-clip",
  "        name: 'Standard · 剪报'",
  "        description: '标准编码智能体，使用 ContextClipLedger 做确定性上下文压缩'",
  "        order: 0",
]);
const rawCompaction = generatedPluginLines.block;
const indent = rawCompaction[0].match(/^(\s*)/)[1];
assert.deepEqual(rawCompaction, [
  `${indent}- id: compaction`,
  `${indent}  name: cordis:group`,
  `${indent}  group: true`,
  `${indent}  isolate:`,
  `${indent}    compaction: true`,
  `${indent}  config:`,
  `${indent}    - id: context-clip-ledger`,
  `${indent}      name: '@trumansdo/context-clip-ledger'`,
  `${indent}    - id: command-compact`,
  `${indent}      name: '@deepseek-ai/dsh-command-compact'`,
], "compaction block indentation and contents must match exactly");
console.log(JSON.stringify({ ok: true, sourceEntries: sourcePlugins.length, generatedEntries: generatedPlugins.length, webAppVersion, sourceHash, sourcePath }, null, 2));