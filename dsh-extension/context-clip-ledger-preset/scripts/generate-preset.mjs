#!/usr/bin/env node
// Generate the ContextClipLedger agent preset from the installed DSH shipped standard preset.
// Only the preset identity and the compaction group are changed; prompts/tools stay verbatim.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveDshWebAppPackage } from "./resolve-dsh-web-app.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(scriptDir, "..");
const mainPluginRoot = path.resolve(packageRoot, "..", "context-clip-ledger");
const webAppPackagePath = resolveDshWebAppPackage({ packageRoot, mainPluginRoot });
const webAppVersion = JSON.parse(fs.readFileSync(webAppPackagePath, "utf8")).version;
const sourcePath = path.join(path.dirname(webAppPackagePath), "presets", "standard.patch.yml");
const sourceText = fs.readFileSync(sourcePath, "utf8");
const sourceHash = crypto.createHash("sha256").update(sourceText).digest("hex");

const lines = sourceText.split(/\r?\n/);
const firstContent = lines.findIndex((line) => line.trim().startsWith("- insert:"));
if (firstContent < 0) throw new Error("source standard preset has no top-level insert list");
const topLevel = lines.slice(firstContent).filter((line) => {
  const trimmed = line.trim();
  return trimmed !== "" && !trimmed.startsWith("#") && !/^\s/.test(line);
});
if (topLevel.length !== 1 || topLevel[0].trim() !== "- insert:") {
  throw new Error("unsupported source standard preset: expected exactly one top-level '- insert:' patch");
}

const presetRow = lines.findIndex((line) => /^    - id: preset-standard\s*$/.test(line));
if (presetRow < 0) throw new Error("source standard preset row not found");
lines[presetRow] = "    - id: preset-standard-clip";

let pluginsMarker = lines.findIndex((line, index) => index > presetRow && /^        plugins:\s*$/.test(line));
if (pluginsMarker < 0) throw new Error("source standard preset plugins list not found");
const configId = lines.findIndex((line, index) => index > presetRow && index < pluginsMarker && /^        id: standard\s*$/.test(line));
if (configId < 0) throw new Error("source standard preset config id not found");
lines[configId] = "        id: standard-clip";
lines.splice(
  configId + 1,
  0,
  "        name: 'Standard · 剪报'",
  "        description: 'Standard coding agent with ContextClipLedger deterministic compaction'",
);
pluginsMarker = lines.findIndex((line, index) => index > presetRow && /^        plugins:\s*$/.test(line));
const orderIndex = lines.findIndex((line, index) => index > configId && index < pluginsMarker && /^        order:\s*\d+\s*$/.test(line));
if (orderIndex < 0) throw new Error("source standard preset config order not found");
lines[orderIndex] = "        order: 0";
const compactionMatches = lines
  .map((line, index) => ({ index, match: /^(\s*)- id: compaction\s*$/.test(line) }))
  .filter((entry) => entry.match && entry.index > pluginsMarker);
if (compactionMatches.length !== 1) {
  throw new Error(`expected exactly one compaction group in source preset plugins, found ${compactionMatches.length}`);
}
const compactionStart = compactionMatches[0].index;
const indent = lines[compactionStart].match(/^(\s*)/)[1];
let compactionEnd = compactionStart + 1;
while (compactionEnd < lines.length) {
  const line = lines[compactionEnd];
  const trimmed = line.trim();
  if (trimmed === "" || trimmed.startsWith("#")) {
    compactionEnd += 1;
    continue;
  }
  const leading = line.match(/^(\s*)/)[1].length;
  if (leading <= indent.length && trimmed.startsWith("- ")) break;
  compactionEnd += 1;
}
const replacement = [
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
];
lines.splice(compactionStart, compactionEnd - compactionStart, ...replacement);
// The companion bundle also mounts its own inert Host entry so dsh-client-modules can attach the browser UI half.
lines.splice(firstContent + 1, 0,
  "    - id: context-clip-ledger-viewer",
  "      name: '@trumansdo/context-clip-ledger-preset'",
);

const header = [
  "# 本文件由脚本生成，请勿手工修改。",
  "# 在本包内运行 `npm run generate`，从已安装的 DSH standard 预设重新生成。",
  `# 源文件：@deepseek-ai/dsh-web-app@${webAppVersion} presets/standard.patch.yml`,
  `# 源文件 SHA-256：${sourceHash}`,
  "# 变换：预设 id 改为 standard-clip；仅将 compaction group 的内置 compactor/pruner 替换为 context-clip-ledger + command-compact；另插入 viewer Host 行以挂载本包的 ./client 界面。",
  "# 其余提示词、工具、skills、planning、delegation 条目均逐字复制自随附 standard 预设。",
  "",
];
const body = lines.slice(firstContent).join("\n").replace(/\s+$/, "");
const generated = header.join("\n") + body + "\n";
const targetPath = path.join(packageRoot, "cordis.patch.yml");
const mode = process.argv.includes("--write") ? "write" : "check";

if (mode === "write") {
  fs.writeFileSync(targetPath, generated, "utf8");
  console.log(JSON.stringify({ targetPath, sourcePath, webAppVersion, sourceHash, bytes: Buffer.byteLength(generated) }, null, 2));
} else {
  const current = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, "utf8") : "";
  if (current !== generated) {
    console.error("preset drift detected: run `npm run generate` to refresh cordis.patch.yml from the installed DSH standard preset");
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, targetPath, sourcePath, webAppVersion, sourceHash }, null, 2));
}