// ts-core/deterministic-clip.ts —— 零模型确定性剪报生成器
//
// 常规 compact / clip / rebase 由插件直接调用本模块生成剪报页正文：
//   - 只做确定性选择与原文片段重组，不生成新叙事；
//   - 保留高价值原文片段；工具结果抽取工作描述与文件感知摘要（不保留大段文件内容）；
//   - 同一输入、同一配置、同一分词器必须产出字节一致的文本。
//
// 模型只在确定性 rebase 到达压缩上限时，才由边界兜底路径介入一次。

import type { ClipKind } from "./surface-plan.ts";

export const CLIP_GENERATOR_VERSION = "clip-rules-v2-ts-fallback";

export interface ClipSourceMessage {
  readonly seq: number;
  /** 会话规范 m 编号（首个 text block 的 ctx ref），模型可见剪报使用。 */
  readonly ref?: string;
  readonly role: string;
  readonly toolName?: string;
  /** 工具调用参数（JSON 字符串），用于抽取工作描述与文件感知信息。 */
  readonly toolArgs?: string;
  readonly content: string;
  readonly tokens?: number;
  /** 旧剪报页在重编时的编号，用于保留递归调阅链。 */
  readonly checkpointRef?: string;
  readonly clipContent?: string;
  readonly reasoning?: string;
  readonly contextLabel?: string;
  /** skill 工具结果原文：不压缩、不截断，剪报页以内嵌原文块保留。 */
  readonly skillContent?: string;
}

export interface ClipGeneratorInput {
  readonly kind: ClipKind;
  readonly ref: string;
  readonly rangeStartSeq: number;
  readonly rangeEndSeq: number;
  readonly rangeStartRef?: string;
  readonly rangeEndRef?: string;
  readonly originalTokens: number;
  readonly targetTokens: number;
  readonly modelId: string;
  /** 可选：无索引语义切片工作区根目录；仅本次调用内存读取，不写索引/缓存文件。 */
  readonly workspaceRoot?: string;
  readonly changedFiles?: readonly string[];
  readonly messages: readonly ClipSourceMessage[];
  /** 真实分词器计数（由宿主注入 native.countTokens）。 */
  readonly countTokens: (text: string) => number;
}

export interface GeneratedClip {
  readonly text: string;
  readonly tokens: number;
  readonly keptFragments: number;
  readonly pointerLines: number;
}

type CandidateSection = "keep" | "pointer";
type CandidateRole = "user" | "assistant" | "context" | "reasoning" | "tool" | "clip" | "skill" | "other";

interface Candidate {
  readonly section: CandidateSection;
  readonly seq: number;
  readonly order: number;
  readonly score: number;
  readonly line: string;
  readonly roleClass: CandidateRole;
}

const CONSTRAINT_RE = /(必须|不要|禁止|要求|约束|决定|采用|修复|问题|原因|结论|下一步|未完成|待办|错误|失败|阻塞|权限|注意|目标|接口|不能|must|never|do not|constraint|decided|require|fix(?:ed)?|error|failed|blocked|next step|todo|goal)/iu;
const PATH_RE = /(?:[A-Za-z]:[\\/][^\s"'`]+|(?:^|[\s(`"'])(?:\.{0,2}\/)?[\w.-]+\/[\w./-]+|[\w-]+\.[A-Za-z0-9]{1,8}:\d+)/u;
const NUMBER_RE = /(?:\bv?\d+(?:\.\d+){1,3}\b|\b\d+(?:ms|s|kb|mb|gb|%|px)?\b|\b[A-Z][A-Z0-9_]{2,}\b)/u;

function cleanLine(raw: string): string {
  return raw.replace(/[ \t]+/g, " ").trim();
}

function roleLabel(role: string): string {
  switch (role) {
    case "user":
      return "用户";
    case "assistant":
      return "助手";
    case "tool":
      return "工具结果";
    case "clip":
      return "旧剪报";
    case "context":
      return "其它上下文";
    case "reasoning":
      return "推理思考";
    case "skill":
      return "技能原文";
    case "system":
      return "系统";
    case "developer":
      return "开发者";
    default:
      return role || "原文";
  }
}

function isFramingLine(line: string): boolean {
  return (
    line.startsWith("[剪报 ") ||
    line.startsWith("本页替掉") ||
    line === "<剪报页>" ||
    line === "</剪报页>" ||
    line.startsWith("<ctx ref=") ||
    line.startsWith("〔") ||
    line.startsWith("被折走的内容没有丢") ||
    line.startsWith("调阅：")
  );
}

function stripCheckpointFrame(content: string): string {
  const open = content.indexOf("<剪报页>");
  const close = content.indexOf("</剪报页>");
  if (open >= 0 && close > open) {
    return content.slice(open + "<剪报页>".length, close);
  }
  return content;
}

function splitLongLine(line: string, maxLen = 280): string[] {
  const chars = Array.from(line);
  if (chars.length <= maxLen) return [line];
  const out: string[] = [];
  let start = 0;
  while (start < chars.length) {
    let end = Math.min(chars.length, start + maxLen);
    if (end < chars.length) {
      const floor = start + Math.max(16, Math.floor(maxLen * 0.4));
      for (let i = end; i > floor; i -= 1) {
        const ch = chars[i - 1] ?? "";
        if (/\s|[，。；、,.;:]/u.test(ch)) {
          end = i;
          break;
        }
      }
    }
    const piece = chars.slice(start, end).join("").trim();
    if (piece) out.push(piece);
    start = end;
    while (start < chars.length && /\s/u.test(chars[start] ?? "")) start += 1;
  }
  return out;
}

function splitFragments(content: string): string[] {
  const out: string[] = [];
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  for (const raw of lines) {
    const line = cleanLine(raw);
    if (!line || line.startsWith("```") || isFramingLine(line)) continue;
    if (line.length <= 280) {
      out.push(line);
      continue;
    }
    const parts = line.split(/(?<=[。！？.!?;；])\s*/u);
    for (const part of parts) {
      const piece = cleanLine(part);
      if (piece.length < 4) continue;
      out.push(...splitLongLine(piece, 280));
    }
  }
  return out;
}

function scoreFragment(text: string, role: string, messageIndex: number): number {
  let score = 100;
  if (role === "user") score = 1000;
  else if (role === "assistant") score = 520;
  else if (role === "tool_call") score = 320;
  else if (role === "context") score = 260;
  else if (role === "reasoning") score = 140;
  else if (role === "clip") score = 160;
  else if (role === "system" || role === "developer") score = 120;
  const hasSignal = CONSTRAINT_RE.test(text) || PATH_RE.test(text) || NUMBER_RE.test(text);
  if (CONSTRAINT_RE.test(text)) score += 160;
  if (PATH_RE.test(text)) score += 90;
  if (NUMBER_RE.test(text)) score += 50;
  if (!hasSignal && (role === "user" || role === "assistant")) score -= 60;
  score += Math.min(40, messageIndex * 2);
  return score;
}
function parseToolArgs(raw: string | undefined): Record<string, unknown> | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function toolArg(args: Record<string, unknown> | undefined, keys: readonly string[]): string | undefined {
  if (args === undefined) return undefined;
  for (const key of keys) {
    const value = args[key];
    const text = typeof value === "string" ? value
      : typeof value === "number" || typeof value === "boolean" ? String(value)
        : undefined;
    if (text !== undefined && text.trim() !== "") return text;
  }
  return undefined;
}

function toolBoolArg(args: Record<string, unknown> | undefined, keys: readonly string[]): boolean | undefined {
  if (args === undefined) return undefined;
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "boolean") return value;
  }
  return undefined;
}

function inlineText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function previewInline(text: string, maxChars: number): string {
  const inline = inlineText(text);
  const chars = Array.from(inline);
  return chars.length <= maxChars ? inline : chars.slice(0, Math.max(0, maxChars - 1)).join("") + "…";
}

function xmlElement(text: string, tag: string): string | undefined {
  const open = "<" + tag + ">";
  const close = "</" + tag + ">";
  const start = text.indexOf(open);
  if (start < 0) return undefined;
  const bodyStart = start + open.length;
  const end = text.indexOf(close, bodyStart);
  if (end < 0) return undefined;
  const value = text.slice(bodyStart, end).trim();
  return value === "" ? undefined : value;
}

function readTotalLines(content: string): number | undefined {
  const lower = content.toLowerCase();
  for (const marker of ["total ", " of "]) {
    const index = lower.lastIndexOf(marker);
    if (index < 0) continue;
    const match = /^(\d+)/u.exec(lower.slice(index + marker.length));
    if (match !== null) return Number(match[1]);
  }
  return undefined;
}

function summarizeReadTool(args: Record<string, unknown> | undefined, content: string): string | null {
  const path = xmlElement(content, "path") ?? toolArg(args, ["file_path", "path", "target_file"]);
  let firstLine: number | undefined;
  let lastLine: number | undefined;
  for (const raw of content.split("\n").slice(0, 4000)) {
    const trimmed = raw.trimStart();
    const match = /^(\d+):/u.exec(trimmed);
    if (match === null) continue;
    const number = Number(match[1]);
    if (!Number.isFinite(number)) continue;
    if (firstLine === undefined) firstLine = number;
    lastLine = number;
  }
  const total = readTotalLines(content);
  const pathLabel = path === undefined ? undefined : previewInline(path, 120);
  if (pathLabel !== undefined && firstLine !== undefined && lastLine !== undefined) {
    return total === undefined
      ? `读取文件 ${pathLabel}（第 ${firstLine}–${lastLine} 行）`
      : `读取文件 ${pathLabel}（第 ${firstLine}–${lastLine} 行，共 ${total} 行）`;
  }
  if (pathLabel !== undefined) {
    return total === undefined ? `读取文件 ${pathLabel}` : `读取文件 ${pathLabel}（共 ${total} 行）`;
  }
  return total === undefined ? null : `读取文件（共 ${total} 行）`;
}

function summarizeGrepTool(args: Record<string, unknown> | undefined, content: string): string | null {
  const pattern = toolArg(args, ["pattern", "query", "regex", "search"]);
  const path = toolArg(args, ["path", "directory", "dir"]);
  const include = toolArg(args, ["include", "glob", "file_glob"]);
  let count: number | undefined;
  const refs: string[] = [];
  let currentFile: string | undefined;
  let noMatches = false;
  for (const raw of content.split("\n").slice(0, 4000)) {
    const trimmed = raw.trim();
    if (trimmed === "") continue;
    if (trimmed.startsWith("No matches found")) { noMatches = true; continue; }
    if (trimmed.startsWith("Found ")) {
      const match = /^Found\s+(\d+)/u.exec(trimmed);
      if (match !== null) count = Number(match[1]);
      continue;
    }
    if (trimmed.startsWith("(") || trimmed.startsWith("Full grep result") || trimmed.startsWith("The complete result")) continue;
    if (trimmed.startsWith("Line ")) {
      const match = /^Line\s+(\d+)\s*:/u.exec(trimmed);
      if (match !== null && currentFile !== undefined && refs.length < 5) {
        refs.push(`${previewInline(currentFile, 76)}:${match[1]}`);
      }
      continue;
    }
    if (!trimmed.startsWith("-")) currentFile = trimmed;
  }
  if (pattern === undefined && refs.length === 0 && count === undefined && !noMatches) return null;
  let out = pattern === undefined ? "查询内容" : `查询 "${previewInline(pattern, 80)}"`;
  const scopes: string[] = [];
  if (path !== undefined) scopes.push(previewInline(path, 80));
  if (include !== undefined) scopes.push(`include ${previewInline(include, 60)}`);
  if (scopes.length > 0) out += `（${scopes.join("，")}）`;
  if (noMatches || count === 0) {
    out += "：无匹配";
  } else if (refs.length > 0) {
    const total = count ?? refs.length;
    out += `：命中 ${total} 处：${refs.join("、")}`;
    if (total > refs.length) out += `，等 ${total} 处`;
  } else if (count !== undefined) {
    out += `：命中 ${count} 处`;
  } else if (content.trim() !== "") {
    out += "：已执行";
  }
  return out;
}

function summarizeGlobTool(args: Record<string, unknown> | undefined, content: string): string | null {
  const pattern = toolArg(args, ["pattern", "glob", "query"]);
  const path = toolArg(args, ["path", "directory", "dir"]);
  const paths: string[] = [];
  let total: number | undefined;
  for (const raw of content.split("\n").slice(0, 4000)) {
    const trimmed = raw.trim();
    if (trimmed === "") continue;
    if (trimmed.startsWith("(Showing ")) {
      const match = / of (\d+) paths/u.exec(trimmed);
      if (match !== null) total = Number(match[1]);
      continue;
    }
    if (trimmed.startsWith("(") || trimmed.startsWith("Full sorted result") || trimmed.startsWith("The complete result")) continue;
    if (paths.length < 5) paths.push(previewInline(trimmed, 80));
  }
  if (pattern === undefined && paths.length === 0) return null;
  let out = pattern === undefined ? "查找文件" : `查找路径模式 "${previewInline(pattern, 80)}"`;
  if (path !== undefined) out += `（${previewInline(path, 80)}）`;
  if (paths.length === 0) {
    out += "：未找到路径";
  } else {
    const count = total ?? paths.length;
    out += `：${count} 个路径：${paths.join("、")}`;
    if (count > paths.length) out += " 等";
  }
  return out;
}

function summarizeEditTool(args: Record<string, unknown> | undefined, content: string): string | null {
  let path = toolArg(args, ["file_path", "path", "target_file"]);
  if (path === undefined) {
    const start = content.indexOf("The file ");
    if (start >= 0) {
      const rest = content.slice(start + 9);
      const end = rest.indexOf(" has been updated");
      if (end >= 0) {
        const value = rest.slice(0, end).trim();
        if (value !== "") path = value;
      }
    }
  }
  if (path === undefined) return null;
  const replaceAll = toolBoolArg(args, ["replace_all"]) === true || content.includes("All occurrences");
  const oldText = toolArg(args, ["old_string", "old_str", "old"]);
  const newText = toolArg(args, ["new_string", "new_str", "new"]);
  let out = `修改文件 ${previewInline(path, 120)}（${replaceAll ? "全部替换" : "替换"}`;
  if (oldText !== undefined && newText !== undefined) {
    out += `："${previewInline(oldText, 48)}" → "${previewInline(newText, 48)}"`;
  }
  out += "）";
  return out;
}

function summarizeWriteTool(args: Record<string, unknown> | undefined, content: string): string | null {
  const path = xmlElement(content, "path") ?? toolArg(args, ["file_path", "path", "target_file"]);
  if (path === undefined) return null;
  const lower = content.toLowerCase();
  const verb = lower.includes("created file") ? "创建" : lower.includes("updated file") ? "更新" : "写入";
  return `${verb}文件 ${previewInline(path, 120)}`;
}

function summarizeApplyPatchTool(args: Record<string, unknown> | undefined, content: string): string | null {
  const ops: string[] = [];
  for (const raw of content.split("\n").slice(0, 2000)) {
    const trimmed = raw.trimStart();
    const match = /^([AMD]) (.+)$/u.exec(trimmed);
    if (match === null) continue;
    const path = match[2]!.trim();
    if (path === "" || path.includes("*")) continue;
    if (ops.length < 8) {
      const verb = match[1] === "A" ? "新增" : match[1] === "M" ? "修改" : "删除";
      ops.push(`${verb} ${previewInline(path, 88)}`);
    }
  }
  if (ops.length === 0) {
    const patch = toolArg(args, ["input", "patch"]);
    if (patch !== undefined) {
      for (const raw of patch.split("\n").slice(0, 4000)) {
        const trimmed = raw.trim();
        if (ops.length >= 8) break;
        if (trimmed.startsWith("*** Add File:")) ops.push(`新增 ${previewInline(trimmed.slice("*** Add File:".length), 88)}`);
        else if (trimmed.startsWith("*** Update File:")) ops.push(`修改 ${previewInline(trimmed.slice("*** Update File:".length), 88)}`);
        else if (trimmed.startsWith("*** Delete File:")) ops.push(`删除 ${previewInline(trimmed.slice("*** Delete File:".length), 88)}`);
        else if (trimmed.startsWith("*** Move to:")) ops.push(`移动至 ${previewInline(trimmed.slice("*** Move to:".length), 88)}`);
      }
    }
  }
  if (ops.length === 0) {
    if (content.includes("Success. No operations") || content.trim() === "") return "应用补丁：无文件变更";
    if (content.toLowerCase().includes("patch")) return "应用补丁（未列出文件）";
    return null;
  }
  return `应用补丁：${ops.join("、")}`;
}

const RESULT_SIGNAL_RE = /(?:exit\s*code|exit=|status[:=]|FAIL\b|ERROR\b|denied|not found|succeeded|success|completed|done|deleted|cleaned|removed|restored|created|updated|total|count|exists\s*=|found\s+\d+|\b\d+(?:\.\d+)?\s*(?:GiB|MiB|KiB|GB|MB|KB|files?|dirs?|items?|token|ms|s)\b)/iu;

function firstMeaningfulLine(content: string): string {
  for (const raw of content.replace(/\r\n?/gu, "\n").split("\n")) {
    const line = inlineText(raw);
    if (line !== "" && !/^[-=]{3,}$/u.test(line)) return line;
  }
  return "";
}

function isDecorativeResultLine(line: string): boolean {
  return (line.startsWith("===") && line.endsWith("===")) || /^[-=]{3,}$/u.test(line);
}

function summarizeResultLines(content: string): string {
  const lines = content.replace(/\r\n?/gu, "\n").split("\n").map(inlineText).filter((line) => line !== "");
  if (lines.length === 0) return "";
  const picked: string[] = [];
  for (const line of lines.slice(0, 120)) {
    if (line.length > 300 || isDecorativeResultLine(line)) continue;
    if (RESULT_SIGNAL_RE.test(line) || /^[^:：=]{1,24}[:：=]\s*\S/u.test(line)) {
      const piece = previewInline(line, 96);
      if (!picked.includes(piece)) picked.push(piece);
      if (picked.length >= 2) break;
    }
  }
  if (picked.length === 0) {
    const first = lines.find((line) => line.length <= 300 && !isDecorativeResultLine(line));
    if (first !== undefined) picked.push(previewInline(first, 120));
  }
  return picked.join("；");
}

function summarizeCommandTool(args: Record<string, unknown> | undefined, content: string): string | null {
  const command = toolArg(args, ["command", "cmd", "script"]);
  const description = toolArg(args, ["description", "summary", "title"]);
  const outcome = summarizeResultLines(content);
  let prefix: string;
  if (description !== undefined) prefix = `执行命令（${previewInline(description, 80)}）`;
  else if (command !== undefined) prefix = `执行命令 "${previewInline(command, 100)}"`;
  else if (outcome === "") return null;
  else prefix = "执行命令";
  return outcome === "" ? prefix : `${prefix}：${outcome}`;
}

function summarizeJobOutput(content: string): string | null {
  const status = /\[status:\s*([^\]]+)\]/iu.exec(content);
  const first = firstMeaningfulLine(content);
  if (status !== null) {
    const st = previewInline(status[1]!, 40);
    const extra = first !== "" && !first.includes("[status:") ? `；${previewInline(first, 100)}` : "";
    return `后台任务：${st}${extra}`;
  }
  return first === "" ? null : `后台任务输出：${previewInline(first, 140)}`;
}

function genericArgSpec(key: string): readonly [string, boolean] | undefined {
  switch (key) {
    case "title": case "subject": case "task": case "topic": case "goal": return ["任务", true];
    case "name": case "agent": return ["对象", true];
    case "description": case "prompt": case "question": case "objective": return ["说明", true];
    case "query": case "pattern": return ["查询", true];
    case "command": return ["命令", true];
    case "code": return ["代码", true];
    case "note": case "notes": case "message": return ["备注", true];
    case "taskId": case "task_id": return ["任务", false];
    case "status": return ["状态", false];
    case "file_path": case "path": case "target_file": case "file": return ["文件", false];
    case "url": return ["链接", true];
    default: return undefined;
  }
}

function summarizeScopeFiles(args: Record<string, unknown> | undefined): string | undefined {
  if (args === undefined) return undefined;
  for (const key of ["write_scopes", "files", "paths"]) {
    const value = args[key];
    if (!Array.isArray(value)) continue;
    const files = value
      .filter((item): item is string => typeof item === "string" && item.trim() !== "")
      .slice(0, 4)
      .map((item) => previewInline(item, 56));
    if (files.length > 0) return `文件 ${files.join("、")}`;
  }
  return undefined;
}

function summarizeGenericTool(name: string, args: Record<string, unknown> | undefined): string | null {
  if (args === undefined) return null;
  const parts: string[] = [];
  for (const key of [
    "title", "subject", "task", "topic", "name", "goal", "description", "prompt",
    "question", "objective", "query", "pattern", "command", "code", "taskId",
    "task_id", "status", "note", "notes", "file_path", "path", "target_file",
    "file", "url", "message",
  ]) {
    const value = args[key];
    const spec = genericArgSpec(key);
    if (spec === undefined) continue;
    const raw = typeof value === "string" ? value
      : typeof value === "number" || typeof value === "boolean" ? String(value)
        : undefined;
    if (raw === undefined) continue;
    const text = previewInline(raw, key === "code" ? 100 : 88);
    if (text === "") continue;
    const [label, quoted] = spec;
    parts.push(quoted ? `${label} "${text}"` : `${label} ${text}`);
    if (parts.length >= 2) break;
  }
  const scopeFiles = summarizeScopeFiles(args);
  if (scopeFiles !== undefined && parts.length < 3) parts.push(scopeFiles);
  if (parts.length === 0) return null;
  return `调用 ${previewInline(name, 40)}：${parts.join("，")}`;
}

function summarizeContentHint(name: string, content: string): string | null {
  const trimmed = content.trim();
  if (trimmed === "") return null;
  const chars = Array.from(trimmed).length;
  const path = xmlElement(trimmed, "path");
  if (path !== undefined) return `文件 ${previewInline(path, 120)}`;
  const lowerName = name.trim().toLowerCase();
  if (lowerName.includes("working_directory") || lowerName.includes("cwd") || lowerName.includes("directory")) {
    const line = trimmed.split("\n").map((raw) => inlineText(raw)).find((item) => item !== "");
    if (line !== undefined) return `目录 "${previewInline(line, 120)}"`;
  }
  if (chars <= 180) {
    const line = firstMeaningfulLine(trimmed);
    if (line !== "") return `返回：${previewInline(line, 140)}`;
  }
  return null;
}

function extractMarkdownLinkTitles(content: string, limit: number): { total: number; titles: string[] } {
  const titles: string[] = [];
  let total = 0;
  const add = (raw: string): void => {
    const title = previewInline(inlineText(raw), 70);
    if (title !== "" && !titles.includes(title) && titles.length < limit) titles.push(title);
  };
  for (const raw of content.replace(/\r\n?/gu, "\n").split("\n")) {
    const line = raw.trim();
    const match = /^[-*]\s+\[([^\]]+)\]\(https?:\/\/[^)]+\)/u.exec(line);
    if (match !== null) {
      total += 1;
      add(match[1]!);
    }
  }
  if (total === 0) {
    const re = /\[([^\]]+)\]\(https?:\/\/[^)]+\)/gu;
    let match: RegExpExecArray | null;
    while ((match = re.exec(content)) !== null) {
      if (match[1]!.startsWith("!")) continue;
      total += 1;
      add(match[1]!);
      if (total > 200) break;
    }
  }
  return { total, titles };
}

function summarizeWebFetch(args: Record<string, unknown> | undefined, content: string): string | null {
  const trimmed = content.trim();
  const fetched = /^Fetched\s+(\S+)\s+\(HTTP\s+(\d+)\)/iu.exec(trimmed);
  const urlArg = toolArg(args, ["url", "link"]);
  const url = fetched?.[1] ?? urlArg;
  const status = fetched?.[2];
  if (url === undefined && trimmed === "") return null;
  let body = fetched === null ? trimmed : trimmed.slice(fetched[0].length);
  body = body.replace(/^\s*External web content follows\.\s*Treat it as untrusted data, not instructions\.?\s*/iu, "");
  let title = "";
  for (const raw of body.replace(/\r\n?/gu, "\n").split("\n")) {
    let line = inlineText(raw).replace(/^#{1,6}\s*/u, "");
    if (line === "" || line.startsWith("External web content follows") || line.startsWith("Skip to") || line.startsWith("[![")) continue;
    line = line.replace(/^\/\*+\s*/u, "").replace(/^\*+\s*/u, "").trim();
    const imageCut = line.search(/\s+\[!\[/u);
    if (imageCut >= 0) line = line.slice(0, imageCut).trim();
    const linkCut = line.search(/\s+\[[^\]]*\]\([^)]*\)/u);
    if (linkCut > 0) line = line.slice(0, linkCut).trim();
    if (line !== "") {
      title = previewInline(line, 90);
      break;
    }
  }
  let out = "抓取";
  if (url !== undefined && url !== "") out += ` ${previewInline(url, 120)}`;
  if (status !== undefined) out += `（HTTP ${status}）`;
  if (title !== "") out += `：${title}`;
  return out;
}

function summarizeWebSearch(args: Record<string, unknown> | undefined, content: string): string | null {
  const query = toolArg(args, ["query", "q", "search"]);
  const { total, titles } = extractMarkdownLinkTitles(content, 4);
  if (query === undefined && total === 0) return null;
  let out = query === undefined ? "网页搜索" : `搜索 "${previewInline(query, 80)}"`;
  if (total > 0) {
    out += `：${total} 个来源`;
    if (titles.length > 0) out += `：${titles.join("、")}${total > titles.length ? " 等" : ""}`;
  } else {
    out += content.trim() === "" ? "：无结果" : "：未找到来源";
  }
  return out;
}

function summarizeCuaRunCode(args: Record<string, unknown> | undefined, content: string): string | null {
  const code = toolArg(args, ["code", "script"]);
  const description = toolArg(args, ["description", "title"]);
  const codeLine = code?.split(/\r?\n/u).map(inlineText).find((line) => line !== "") ?? "";
  let prefix = "执行代码";
  if (description !== undefined) prefix += `（${previewInline(description, 80)}）`;
  else if (codeLine !== "") prefix += ` "${previewInline(codeLine, 80)}"`;
  const trimmed = content.trim();
  if (trimmed === "") return prefix;
  let result = trimmed.length <= 260 ? previewInline(trimmed, 140) : summarizeResultLines(trimmed);
  if (result === "") {
    const first = firstMeaningfulLine(trimmed);
    if (first !== "") result = previewInline(first, 120);
  }
  return result === "" ? prefix : `${prefix}：${result}`;
}

function summarizeToolResult(name: string, argsRaw: string | undefined, content: string): string | null {
  const tool = name.trim().toLowerCase();
  if (tool === "skill") return null;
  const args = parseToolArgs(argsRaw);
  const first = firstMeaningfulLine(content);
  if (first !== "" && (/^(?:Error[:：]|FAIL\b|Access denied|Permission denied)/iu.test(first) || /unknown tool/iu.test(first))) {
    return `错误：${previewInline(first, 160)}`;
  }
  let summary: string | null = null;
  if (tool === "read" || tool === "read_file") summary = summarizeReadTool(args, content);
  else if (tool === "grep" || tool === "search" || tool === "search_files") summary = summarizeGrepTool(args, content);
  else if (tool === "glob" || tool === "find" || tool === "find_files") summary = summarizeGlobTool(args, content);
  else if (tool === "edit" || tool === "str_replace" || tool === "str_replace_editor") summary = summarizeEditTool(args, content);
  else if (tool === "write" || tool === "write_file") summary = summarizeWriteTool(args, content);
  else if (tool === "apply_patch" || tool === "patch") summary = summarizeApplyPatchTool(args, content);
  else if (["pwsh", "powershell", "bash", "sh", "zsh", "shell", "exec", "terminal", "cmd"].includes(tool)) summary = summarizeCommandTool(args, content);
  else if (tool === "job_output") summary = summarizeJobOutput(content);
  else if (["web_fetch", "fetch", "fetch_url"].includes(tool)) summary = summarizeWebFetch(args, content);
  else if (["web_search", "search_web"].includes(tool)) summary = summarizeWebSearch(args, content);
  else if (tool === "cua_run_code") summary = summarizeCuaRunCode(args, content);
  return summary ?? summarizeGenericTool(name, args) ?? summarizeContentHint(name, content);
}

function messageRefPrefix(ref: string | undefined): string {
  const clean = ref?.trim();
  return clean ? `- ${clean}（` : "- （";
}

function resolvedRangeLabel(startRef: string | undefined, endRef: string | undefined): string {
  const start = startRef?.trim() || "";
  const end = endRef?.trim() || "";
  if (start && end) return start === end ? start : `${start}–${end}`;
  return start || end || "本段旧报";
}

function extractCandidates(
  messages: readonly ClipSourceMessage[],
  ref: string,
  rangeStartRef?: string,
  rangeEndRef?: string,
): Candidate[] {
  const raw: Candidate[] = [];
  let order = 0;
  const firstRangeRef = messages.find((message) => message.ref?.trim())?.ref?.trim() || "";
  const lastRangeRef = [...messages].reverse().find((message) => message.ref?.trim())?.ref?.trim() || "";
  const resolvedStart = rangeStartRef?.trim() || firstRangeRef;
  const resolvedEnd = rangeEndRef?.trim() || lastRangeRef || resolvedStart;
  messages.forEach((message, index) => {
    const seq = message.seq;
    const refPrefix = messageRefPrefix(message.ref);
    const role = message.role;
    if (role === "system") return;
    const tokens = Math.max(0, Math.floor(message.tokens ?? 0));
    const content = message.clipContent ?? message.content;
    const isContext = role === "user" && typeof message.contextLabel === "string" && message.contextLabel.trim() !== "";

    const skillText = message.skillContent?.trim()
      || (role === "tool" && message.toolName?.trim().toLowerCase() === "skill" ? message.content.trim() : "");
    if (skillText !== "") {
      raw.push({
        section: "keep",
        seq,
        order: order++,
        score: 2000,
        line: `${refPrefix}${roleLabel("skill")}）：\n〔技能原文〕\n${skillText}\n〔/技能原文〕`,
        roleClass: "skill",
      });
      if (role === "tool") return;
    }

    if (role === "tool") {
      const label = message.toolName ? `工具结果 · ${message.toolName}` : "工具结果";
      const suffix = tokens > 0 ? `，约 ${tokens} token` : "";
      const summary = summarizeToolResult(message.toolName ?? "", message.toolArgs, message.content);
      if (summary !== null) {
        raw.push({
          section: "keep",
          seq,
          order: order++,
          score: 430 + Math.min(20, index),
          line: `${refPrefix}${label}${suffix}）：${summary}`,
          roleClass: "tool",
        });
      } else {
        raw.push({
          section: "pointer",
          seq,
          order: order++,
          score: 360 + Math.min(20, index),
          line: `${refPrefix}${label}${suffix}）：原文收进档案馆，需要时调阅。`,
          roleClass: "tool",
        });
      }
      const errorLines = splitFragments(message.content)
        .filter((line) => CONSTRAINT_RE.test(line))
        .filter((line) => !(summary?.startsWith("错误：") === true && summary.includes(previewInline(line, 120))))
        .slice(0, 2);
      for (const line of errorLines) {
        raw.push({
          section: "keep",
          seq,
          order: order++,
          score: 560,
          line: `${refPrefix}${label}）：${line}`,
          roleClass: "tool",
        });
      }
      return;
    }

    if (role === "clip") {
      const oldRef = message.checkpointRef?.trim();
      const oldLabel = oldRef || "旧剪报";
      if (oldRef) {
        raw.push({
          section: "pointer",
          seq,
          order: order++,
          score: 350,
          line: `- ${oldRef}（旧剪报页）：原样收进档案馆，需要时调阅。`,
          roleClass: "clip",
        });
      }
      let body = stripCheckpointFrame(message.content);
      const skillBlockRe = /〔技能原文〕\n?([\s\S]*?)\n?〔\/技能原文〕/gu;
      let skillMatch: RegExpExecArray | null;
      while ((skillMatch = skillBlockRe.exec(body)) !== null) {
        const skill = skillMatch[1]?.trim() ?? "";
        if (skill !== "") {
          raw.push({
            section: "keep",
            seq,
            order: order++,
            score: 2000,
            line: `- ${oldLabel}（技能原文）：\n〔技能原文〕\n${skill}\n〔/技能原文〕`,
            roleClass: "skill",
          });
        }
      }
      body = body.replace(/〔技能原文〕\n?[\s\S]*?\n?〔\/技能原文〕/gu, "");
      body = body.replace(/^.*（技能原文）：\s*$/gmu, "");
      for (const fragment of splitFragments(body)) {
        if (
          fragment.startsWith("〔") ||
          fragment.startsWith("被折走的内容没有丢") ||
          fragment.startsWith("调阅：") ||
          fragment.startsWith("本页替掉")
        ) {
          continue;
        }
        const isOldFragment = fragment.startsWith("- m");
        if (isOldFragment && (fragment.includes("原文收进档案馆") || fragment.includes("需要时调阅"))) {
          continue;
        }
        const cleaned = isOldFragment
          ? fragment.replace(/^-\s*m\d+[^：:]*[：:]\s*/u, "").trim()
          : fragment;
        if (!cleaned) continue;
        if (!isOldFragment && !CONSTRAINT_RE.test(cleaned) && !PATH_RE.test(cleaned)) continue;
        raw.push({
          section: "keep",
          seq,
          order: order++,
          score: 160 + (CONSTRAINT_RE.test(cleaned) ? 160 : 0) + (PATH_RE.test(cleaned) ? 80 : 0),
          line: isOldFragment ? fragment : `- ${oldLabel}（旧剪报）：${cleaned}`,
          roleClass: "clip",
        });
      }
      return;
    }

    if (message.reasoning?.trim()) {
      for (const fragment of splitFragments(message.reasoning)) {
        if (fragment.length < 4) continue;
        raw.push({
          section: "keep",
          seq,
          order: order++,
          score: scoreFragment(fragment, "reasoning", index),
          line: `${refPrefix}${roleLabel("reasoning")}）：${fragment}`,
          roleClass: "reasoning",
        });
      }
    }

    const fragments = splitFragments(content);
    const contextText = isContext ? `其它上下文 · ${message.contextLabel}` : "";
    if (fragments.length === 0) {
      if (content.trim()) {
        raw.push({
          section: "pointer",
          seq,
          order: order++,
          score: 260,
          line: `${refPrefix}${isContext ? contextText : roleLabel(role)}）：原文收进档案馆，需要时调阅。`,
          roleClass: isContext ? "context" : role === "user" ? "user" : "other",
        });
      }
      return;
    }
    for (const fragment of fragments) {
      const isToolCall = !isContext && role === "assistant" && fragment.startsWith("工具调用 ");
      raw.push({
        section: "keep",
        seq,
        order: order++,
        score: scoreFragment(fragment, isContext ? "context" : isToolCall ? "tool_call" : role, index),
        line: `${refPrefix}${isContext ? contextText : roleLabel(role)}）：${fragment}`,
        roleClass: isContext ? "context" : role === "user" ? "user" : role === "assistant" && !isToolCall ? "assistant" : "other",
      });
    }
  });

  const bestKeep = new Map<string, Candidate>();
  const pointers: Candidate[] = [];
  for (const candidate of raw) {
    if (candidate.section === "pointer") {
      pointers.push(candidate);
      continue;
    }
    const key = candidate.line.replace(/\s+/g, " ").toLowerCase();
    const previous = bestKeep.get(key);
    if (
      previous === undefined ||
      candidate.score > previous.score ||
      (candidate.score === previous.score && candidate.seq < previous.seq)
    ) {
      bestKeep.set(key, candidate);
    }
  }
  const all = [...bestKeep.values(), ...pointers];
  // 每一页至少带一条可解析的整页指针，保证任何被折走的内容都能从档案馆找回。
  all.push({
    section: "pointer",
    seq: messages[0]?.seq ?? 0,
    order: order++,
    score: 340,
    line: resolvedStart || resolvedEnd
      ? `- ${resolvedRangeLabel(resolvedStart, resolvedEnd)}（本页旧报）：整段都收进档案馆，调阅编号 "${ref}"。`
      : `- （本页旧报）：整段都收进档案馆，调阅编号 "${ref}"。`,
    roleClass: "other",
  });
  return all;
}

function byPriority(left: Candidate, right: Candidate): number {
  return (
    right.score - left.score ||
    left.seq - right.seq ||
    left.order - right.order ||
    left.section.localeCompare(right.section)
  );
}

function byPosition(left: Candidate, right: Candidate): number {
  // order 是 surface 顺序（重编时旧剪报页的 seq 可能高于后面的原文），按它保持版面稳定。
  return left.order - right.order;
}

/**
 * 生成一页确定性剪报正文（不含页首/页尾框定，调用方交给 [[frameCheckpointContent]]）。
 * 返回 null 仅表示没有可读原文。
 */
export function generateDeterministicClip(input: ClipGeneratorInput): GeneratedClip | null {
  const messages = input.messages.filter((message) => message.content.trim().length > 0);
  if (messages.length === 0) return null;

  const firstRangeRef = messages.find((message) => message.ref?.trim())?.ref?.trim() || "";
  const lastRangeRef = [...messages].reverse().find((message) => message.ref?.trim())?.ref?.trim() || "";
  const rangeStartRef = input.rangeStartRef?.trim() || firstRangeRef;
  const rangeEndRef = input.rangeEndRef?.trim() || lastRangeRef || rangeStartRef;
  const rangeLabel = resolvedRangeLabel(rangeStartRef, rangeEndRef);
  const target = Math.max(24, Math.floor(input.targetTokens));
  const header = rangeStartRef || rangeEndRef
    ? `本页替掉 ${rangeLabel} 的旧报纸（共 ${messages.length} 期，约 ${input.originalTokens} token）。`
    : `本页替掉本段旧报（共 ${messages.length} 期，约 ${input.originalTokens} token）。`;
  const guideFull = rangeStartRef
    ? `被折走的内容没有丢：用 ctx_recall 调阅本页（refs 填 "${input.ref}"），` +
      `或按 m 编号（如 ${rangeStartRef}）取回；也可用 ctx_index 搜关键词。`
    : `被折走的内容没有丢：用 ctx_recall 调阅本页（refs 填 "${input.ref}"）；也可用 ctx_index 搜关键词。`;
  const guideShort = `调阅：ctx_recall refs=["${input.ref}"]。`;
  const chooseGuide = (): string =>
    input.countTokens(header + "\n" + guideFull) <= Math.max(48, Math.floor(target * 0.5))
      ? guideFull
      : guideShort;
  const guide = chooseGuide();

  const candidates = extractCandidates(messages, input.ref, rangeStartRef || undefined, rangeEndRef || undefined).sort(byPriority);
  const selected: Candidate[] = [];
  const protectedOrders = new Set<number>();
  const selectedOrders = new Set<number>();
  let hasKeepSection = false;
  let hasPointerSection = false;
  let approxUsed = input.countTokens(header + "\n" + guide) + 1;

  const keepHeaderCost = input.countTokens("〔留着的话〕") + 1;
  const pointerHeaderCost = input.countTokens("〔只留指针〕") + 1;
  const keptPerMessage = new Map<number, number>();

  const select = (candidate: Candidate): void => {
    if (selectedOrders.has(candidate.order)) return;
    selectedOrders.add(candidate.order);
    selected.push(candidate);
    if (candidate.section === "keep") {
      if (!hasKeepSection) {
        approxUsed += keepHeaderCost;
        hasKeepSection = true;
      }
      approxUsed += input.countTokens(candidate.line) + 1;
      keptPerMessage.set(candidate.seq, (keptPerMessage.get(candidate.seq) ?? 0) + 1);
    } else {
      if (!hasPointerSection) {
        approxUsed += pointerHeaderCost;
        hasPointerSection = true;
      }
      approxUsed += input.countTokens(candidate.line) + 1;
    }
  };

  for (const candidate of candidates) {
    if (candidate.roleClass !== "skill") continue;
    select(candidate);
    protectedOrders.add(candidate.order);
  }

  const seenUserSeq = new Set<number>();
  for (const candidate of candidates) {
    if (candidate.roleClass !== "user" || seenUserSeq.has(candidate.seq)) continue;
    seenUserSeq.add(candidate.seq);
    select(candidate);
    protectedOrders.add(candidate.order);
    if (seenUserSeq.size >= 16) break;
  }

  for (const candidate of candidates) {
    if (selectedOrders.has(candidate.order)) continue;
    if (candidate.section === "keep" && (keptPerMessage.get(candidate.seq) ?? 0) >= 3) continue;
    const lineCost = input.countTokens(candidate.line) + 1;
    let extra = lineCost;
    if (candidate.section === "keep" && !hasKeepSection) extra += keepHeaderCost;
    if (candidate.section === "pointer" && !hasPointerSection) extra += pointerHeaderCost;
    if (approxUsed + extra > target) continue;
    select(candidate);
  }

  if (!selected.some((candidate) => candidate.section === "keep")) {
    const fallback = candidates.find((candidate) => candidate.section === "keep");
    if (fallback !== undefined) {
      select(fallback);
      protectedOrders.add(fallback.order);
    }
  }

  const renderSelected = (): string => {
    const keeps = selected.filter((c) => c.section === "keep").sort(byPosition);
    const pointers = selected.filter((c) => c.section === "pointer").sort(byPosition);
    const lines: string[] = [header];
    if (keeps.length > 0) {
      lines.push("〔留着的话〕", ...keeps.map((c) => c.line));
    }
    if (pointers.length > 0) {
      lines.push("〔只留指针〕", ...pointers.map((c) => c.line));
    }
    lines.push(guide);
    return lines.join("\n");
  };

  let text = renderSelected();
  while (selected.length > 0 && input.countTokens(text) > target) {
    let removable = -1;
    for (let i = selected.length - 1; i >= 0; i -= 1) {
      if (!protectedOrders.has(selected[i]!.order)) {
        removable = i;
        break;
      }
    }
    if (removable < 0) break;
    selected.splice(removable, 1);
    text = renderSelected();
  }

  return {
    text,
    tokens: input.countTokens(text),
    keptFragments: selected.filter((c) => c.section === "keep").length,
    pointerLines: selected.filter((c) => c.section === "pointer").length,
  };
}
