// ts-dsh/surface.ts —— 把 DSH Session + tokenMeter 读成 Host 无关的 SurfaceSnapshot
//
// 这是唯一把 DSH 事件形状翻译成 ts-core 纯算法输入的地方。
// token 值全部来自宿主 tokenMeter.measure()；我们不在 TS 里做 chars/系数估算。

import type { Session, SessionEvent, SessionSeq } from "@deepseek-ai/dsh-session";
import {
  isCompactCheckpointSource,
  toolPairingBalancedAfter,
  toolPairingBalancedBefore,
} from "@deepseek-ai/dsh-compaction";
import type { TokenMeter } from "@deepseek-ai/dsh-token-meter";
import type { Message } from "@deepseek-ai/dsh-llm";
import {
  classifyCheckpointRef,
  parseCheckpointRefFromText,
  type CheckpointInfo,
  type SurfaceNodeInfo,
  type SurfaceSnapshot,
} from "../ts-core/surface-plan.ts";
import type { ClipLedgerState } from "./state.ts";
import type { ClipSourceMessage } from "../ts-core/deterministic-clip.ts";
import { textRefsForSessionSeq } from "./text-refs.ts";

/** 插件注入给模型的剪报提示使用独立的 source.kind，后续轮次可识别并跳过它。 */
export const NUDGE_SOURCE_KIND = "plugin:context-clip-ledger" as const;

export interface SessionRouteInfo {
  readonly modelId: string;
  readonly contextWindow: number | null;
  readonly reservedOutput: number;
}

export interface SnapshotRead {
  readonly snapshot: SurfaceSnapshot;
  readonly events: readonly SessionEvent[];
  readonly measurement: ReturnType<TokenMeter["measure"]>;
}

function stringifyBlockValue(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function attachmentLabel(block: Record<string, unknown>): string {
  const attachment = block.attachment;
  if (attachment !== null && typeof attachment === "object" && !Array.isArray(attachment)) {
    const record = attachment as Record<string, unknown>;
    for (const key of ["attachmentId", "id", "name", "displayName", "mediaType"]) {
      const value = record[key];
      if (typeof value === "string" && value.trim() !== "") return value.trim();
    }
  }
  return "";
}

function renderContentBlock(block: unknown): string {
  if (block === null || typeof block !== "object" || Array.isArray(block)) return "";
  const record = block as Record<string, unknown>;
  const type = typeof record.type === "string" ? record.type : "";
  switch (type) {
    case "text":
      return typeof record.text === "string" ? record.text : "";
    case "reasoning":
      return typeof record.text === "string" && record.text.trim() !== ""
        ? `思考：${record.text}`
        : "";
    case "tool-call": {
      const name = typeof record.name === "string" && record.name.trim() !== ""
        ? record.name.trim()
        : "未知工具";
      const args = record.arguments === undefined ? "" : stringifyBlockValue(record.arguments).trim();
      return args === "" ? `工具调用 ${name}` : `工具调用 ${name}：${args}`;
    }
    case "image": {
      const label = attachmentLabel(record);
      return label === "" ? "[图片]" : `[图片 ${label}]`;
    }
    case "file": {
      const label = attachmentLabel(record);
      return label === "" ? "[文件]" : `[文件 ${label}]`;
    }
    case "tool-addition":
      return `[工具新增 ${typeof record.toolName === "string" ? record.toolName : ""}]`.trimEnd();
    case "tool-removal":
      return `[工具移除 ${typeof record.toolName === "string" ? record.toolName : ""}]`.trimEnd();
    default:
      return type === "" ? "" : `[${type}]`;
  }
}

const CONTEXT_KIND_LABELS: Record<string, string> = {
  "runtime-context": "运行时",
  "time-context": "时间",
  "skill-catalog": "技能目录",
  "tool-registry": "工具清单",
  "ptc-mode": "模式",
  "tool-jobs": "后台任务",
  "user-approval": "审批",
  "system-prompt": "系统提示",
  "compact-checkpoint": "旧剪报",
};

export function contextKindLabel(kind: string): string {
  const key = kind.trim();
  return CONTEXT_KIND_LABELS[key] ?? (key || "注入");
}

function clipToolCallSummary(name: string, rawArgs: unknown): string {
  const toolName = name.trim() || "未知工具";
  let obj: Record<string, unknown> | undefined;
  if (typeof rawArgs === "string") {
    try {
      const parsed: unknown = JSON.parse(rawArgs);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>;
    } catch { /* 非 JSON 参数按首行摘要处理 */ }
  } else if (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) {
    obj = rawArgs as Record<string, unknown>;
  }
  const pick = (keys: string[]): string => {
    if (!obj) return "";
    for (const key of keys) {
      const value = obj[key];
      if (typeof value === "string" && value.trim() !== "") return value;
      if (typeof value === "number" || typeof value === "boolean") return String(value);
    }
    return "";
  };
  let summary = pick(["description", "summary", "file_path", "path", "target_file", "url", "query", "pattern", "file"]);
  if (summary === "") {
    const command = pick(["command", "cmd", "script"]);
    if (command !== "") summary = command.split(/\r?\n/u)[0] ?? "";
  }
  if (summary === "" && obj && Array.isArray(obj.todos)) summary = `${obj.todos.length} 项待办`;
  if (summary === "" && typeof rawArgs === "string") summary = rawArgs.split(/\r?\n/u)[0] ?? "";
  summary = summary.replace(/\s+/gu, " ").trim();
  if (summary.length > 140) summary = `${summary.slice(0, 140)}…`;
  return summary === "" ? `工具调用 ${toolName}` : `工具调用 ${toolName}：${summary}`;
}
export function renderContentBlocksForClip(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object" || Array.isArray(block)) continue;
    const record = block as Record<string, unknown>;
    if (record.type === "reasoning") continue;
    if (record.type === "tool-call") {
      parts.push(clipToolCallSummary(typeof record.name === "string" ? record.name : "", record.arguments));
      continue;
    }
    const rendered = renderContentBlock(block);
    if (rendered.trim() !== "") parts.push(rendered);
  }
  return parts.join("\n");
}

export function reasoningOfContent(content: unknown): string {
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object" || Array.isArray(block)) continue;
    const record = block as { type?: unknown; text?: unknown };
    if (record.type === "reasoning" && typeof record.text === "string" && record.text.trim() !== "") {
      parts.push(record.text);
    }
  }
  return parts.join("\n");
}
/** 把消息 content 的全部内容块渲染成文本：剪报与档案馆共用，不丢弃 reasoning / tool-call / 图片。 */
export function renderContentBlocks(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    const rendered = renderContentBlock(block);
    if (rendered.trim() !== "") parts.push(rendered);
  }
  return parts.join("\n");
}

export function textOfContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const record = block as { type?: unknown; text?: unknown };
    if (record.type === "text" && typeof record.text === "string") parts.push(record.text);
  }
  return parts.join("\n");
}

/** 取一条已提交事件给模型与档案馆的全部内容块文本（含 reasoning / tool-call / 图片占位）。 */
export function textOfEvent(event: SessionEvent, message?: Message | null): string {
  switch (event.type) {
    case "user/message":
      return renderContentBlocks(event.data.content);
    case "system/message":
    case "developer/message":
    case "assistant/message":
    case "tool/result":
      return renderContentBlocks(event.data.message.content);
    default:
      return message ? renderContentBlocks(message.content) : "";
  }
}

function rawContentOfEvent(event: SessionEvent): unknown {
  switch (event.type) {
    case "user/message":
      return event.data.content;
    case "system/message":
    case "developer/message":
    case "assistant/message":
    case "tool/result":
      return event.data.message.content;
    default:
      return undefined;
  }
}

function sourceKindOf(event: SessionEvent): string {
  switch (event.type) {
    case "user/message":
      return event.data.source.kind;
    case "assistant/message":
      return event.data.message.source.kind;
    case "tool/result":
      return event.data.message.source.kind;
    case "system/message":
      return event.data.message.source.kind;
    default:
      return "";
  }
}

function roleOf(event: SessionEvent): string {
  switch (event.type) {
    case "user/message":
      return "user";
    case "assistant/message":
      return "assistant";
    case "tool/result":
      return "tool";
    case "system/message":
      return "system";
    case "developer/message":
      return "developer";
    default:
      return "";
  }
}

function checkpointOfNode(
  event: SessionEvent,
  state: ClipLedgerState,
  seq: number,
): CheckpointInfo | null {
  if (event.type !== "user/message" || !isCompactCheckpointSource(event.data.source)) return null;
  const fromState = state.checkpoints.find((cp) => cp.nodeSeq === seq);
  if (fromState) {
    return {
      ref: fromState.ref,
      kind: fromState.kind,
      rebaseEpoch: fromState.rebaseEpoch,
      shadowedRange: { start: fromState.startSeq, end: fromState.endSeq },
      shadowedSeqs: [...fromState.shadowedSeqs],
      shadowedTokenCount: fromState.shadowedTokenCount,
    };
  }
  // 缓存缺失/旧日志兜底：只从替换正文的 <ctx ref> 读回编号；没有则不当剪报页，不拿 seq 兜底。
  const text = textOfContent(event.data.content);
  const ref = parseCheckpointRefFromText(text);
  if (ref === null) return null;
  const { kind, epoch } = classifyCheckpointRef(ref);
  return {
    ref,
    kind,
    rebaseEpoch: kind === "rebase" ? epoch : null,
    shadowedRange: { start: seq, end: seq },
    shadowedSeqs: [seq],
    shadowedTokenCount: 0,
  };
}

function safeBalancedBefore(session: Session, seq: SessionSeq): boolean {
  try {
    return toolPairingBalancedBefore(session, seq);
  } catch {
    return false;
  }
}

function safeBalancedAfter(session: Session, seq: SessionSeq): boolean {
  try {
    return toolPairingBalancedAfter(session, seq);
  } catch {
    return false;
  }
}

/**
 * 读取当前日志与 surface 快照。readEvents() 是 async 公共 API；
 * 这里只在一次模型步的边界调用，不在高频同步路径里扫整本日志。
 */
export async function readSurfaceSnapshot(
  session: Session,
  meter: TokenMeter,
  state: ClipLedgerState,
  route: SessionRouteInfo,
): Promise<SnapshotRead> {
  const events = await session.readEvents();
  const eventBySeq = new Map<number, SessionEvent>();
  const toolNames = new Map<string, string>();
  for (const event of events) {
    eventBySeq.set(event.seq, event);
    if (event.type === "tool/call") toolNames.set(event.data.callId, event.data.name);
  }

  const measurement = meter.measure(session);
  const surfaceSeqs = session.surface.nodes;
  if (measurement.nodes.length !== surfaceSeqs.length) {
    throw new Error(
      `token_meter_surface_mismatch: meter=${measurement.nodes.length} surface=${surfaceSeqs.length}`,
    );
  }

  const nodes: SurfaceNodeInfo[] = [];
  for (let position = 0; position < surfaceSeqs.length; position += 1) {
    const seq = surfaceSeqs[position]!;
    const priced = measurement.nodes[position]!;
    if (priced.seq !== seq) {
      throw new Error(
        `token_meter_surface_mismatch: position ${position} meter=${priced.seq} surface=${seq}`,
      );
    }
    const event = eventBySeq.get(seq);
    if (!event) throw new Error(`surface_seq_missing_event: ${seq}`);
    const role = roleOf(event);
    const sourceKind = sourceKindOf(event);
    const checkpoint = checkpointOfNode(event, state, seq);
    let isSkill = false;
    if (event.type === "tool/result") {
      const callId = event.data.message.source.callId;
      const name = toolNames.get(callId)?.trim().toLowerCase();
      isSkill = name === "skill" || hasSkillContentBlock(textOfEvent(event));
    } else if (event.type === "user/message") {
      isSkill = hasSkillContentBlock(textOfContent(event.data.content));
    }
    nodes.push({
      seq,
      position,
      role,
      sourceKind,
      isSystem: role === "system",
      isCheckpoint: checkpoint !== null,
      checkpoint,
      isNudge: sourceKind === NUDGE_SOURCE_KIND,
      isSkill,
      tokens: priced.tokens,
      heuristicTokens: priced.heuristicTokens,
      balancedBefore: safeBalancedBefore(session, seq),
      balancedAfter: safeBalancedAfter(session, seq),
    });
  }

  const surfaceTokens = nodes.reduce((sum, node) => sum + Math.max(0, node.tokens), 0);
  const totalTokens = Math.max(0, measurement.totalTokens);
  const overheadTokens = Math.max(0, totalTokens - surfaceTokens);

  return {
    snapshot: {
      nodes,
      totalTokens,
      surfaceTokens,
      overheadTokens,
      window: route.contextWindow,
      reservedOutput: route.reservedOutput,
    },
    events,
    measurement,
  };
}


/**
 * 从选区 surface 节点构造给确定性剪报生成器的原文列表。
 * 旧剪报页标记为 clip 并保留其 ref；套用 NUDGE_SOURCE_KIND 的版面提示不进入剪报。
 */
/** 只保留工具摘要需要的参数，避免把 write/apply_patch 的大块正文塞进剪报输入。 */
function compactToolArgs(name: string, rawArgs: unknown): string | undefined {
  const text = typeof rawArgs === "string"
    ? rawArgs
    : rawArgs === undefined ? undefined : JSON.stringify(rawArgs);
  if (text === undefined) return undefined;
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return text.length <= 512 ? text : undefined; }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const obj = parsed as Record<string, unknown>;
  const pick = (keys: readonly string[]): Record<string, unknown> => {
    const kept: Record<string, unknown> = {};
    for (const key of keys) if (Object.hasOwn(obj, key)) kept[key] = obj[key];
    return kept;
  };
  const tool = name.trim().toLowerCase();
  let kept: Record<string, unknown> = {};
  if (tool === "read" || tool === "read_file") {
    kept = pick(["file_path", "path", "target_file", "offset", "limit"]);
  } else if (tool === "grep" || tool === "search" || tool === "search_files") {
    kept = pick(["pattern", "query", "regex", "search", "path", "directory", "dir", "include", "glob", "file_glob"]);
  } else if (tool === "glob" || tool === "find" || tool === "find_files") {
    kept = pick(["pattern", "glob", "query", "path", "directory", "dir"]);
  } else if (tool === "edit" || tool === "str_replace" || tool === "str_replace_editor") {
    kept = pick(["file_path", "path", "target_file", "replace_all"]);
    for (const key of ["old_string", "old_str", "old", "new_string", "new_str", "new"]) {
      const value = obj[key];
      if (typeof value === "string") kept[key] = value.slice(0, 240);
    }
  } else if (tool === "write" || tool === "write_file") {
    kept = pick(["file_path", "path", "target_file"]);
  } else if (tool === "apply_patch" || tool === "patch") {
    const input = typeof obj.input === "string" ? obj.input
      : typeof obj.patch === "string" ? obj.patch : "";
    const headers = input.split(/\r?\n/u)
      .filter((line) => /^\*\*\* (Add File|Update File|Delete File|Move to):/u.test(line))
      .slice(0, 20)
      .join("\n");
    kept = headers === "" ? {} : { input: headers };
  } else if (["pwsh", "bash", "shell", "exec", "terminal"].includes(tool)) {
    for (const key of ["command", "cmd", "script"]) {
      const value = obj[key];
      if (typeof value === "string") kept[key] = value.slice(0, 500);
    }
  } else {
    kept = pick([
      "title", "subject", "task", "topic", "name", "goal", "description", "prompt",
      "question", "objective", "query", "pattern", "command", "code", "taskId",
      "task_id", "status", "note", "notes", "file_path", "path", "target_file",
      "file", "url", "message", "write_scopes", "files", "paths",
    ]);
    for (const key of Object.keys(kept)) {
      const value = kept[key];
      if (typeof value === "string" && value.length > 400) kept[key] = value.slice(0, 400);
      else if (Array.isArray(value)) {
        kept[key] = value.slice(0, 6).map((item) => typeof item === "string" ? item.slice(0, 200) : item);
      }
    }
  }
  return Object.keys(kept).length === 0 ? undefined : JSON.stringify(kept);
}

const SKILL_CONTENT_BLOCK_RE = /<skill_content\b[^>]*>[\s\S]*?<\/skill_content>/giu;
const SKILL_CONTENT_BLOCK_TEST_RE = /<skill_content\b[^>]*>[\s\S]*?<\/skill_content>/iu;

function hasSkillContentBlock(text: string): boolean {
  return SKILL_CONTENT_BLOCK_TEST_RE.test(text);
}

function extractSkillContentBlocks(text: string): string[] {
  return text.match(SKILL_CONTENT_BLOCK_RE) ?? [];
}

function stripSkillContentBlocks(text: string): string {
  return text.replace(SKILL_CONTENT_BLOCK_RE, "").trim();
}

export function clipSourceMessagesForSeqs(
  events: readonly SessionEvent[],
  seqs: readonly number[],
  session?: Session,
  tokensBySeq?: ReadonlyMap<number, number>,
): ClipSourceMessage[] {
  const eventBySeq = new Map<number, SessionEvent>();
  const toolCalls = new Map<string, { name: string; args?: string }>();
  for (const event of events) {
    eventBySeq.set(event.seq, event);
    if (event.type === "tool/call") {
      const args = compactToolArgs(event.data.name, event.data.arguments);
      toolCalls.set(event.data.callId, {
        name: event.data.name,
        ...(args === undefined ? {} : { args }),
      });
    }
  }

  const out: ClipSourceMessage[] = [];
  for (const seq of seqs) {
    const event = eventBySeq.get(seq);
    if (!event) continue;
    if (event.type === "system/message") continue; // system prompt 禁止压缩
    if (event.type === "user/message" && event.data.source.kind === NUDGE_SOURCE_KIND) continue;
    const role = roleOf(event);
    if (!role) continue;
    const canonicalRef = session === undefined ? undefined : textRefsForSessionSeq(session, seq)[0];
    const tokens = tokensBySeq?.get(seq);
    if (event.type === "user/message" && isCompactCheckpointSource(event.data.source)) {
      const content = textOfContent(event.data.content);
      if (!content.trim()) continue;
      const checkpointRef = parseCheckpointRefFromText(content) ?? undefined;
      out.push({
        seq,
        role: "clip",
        content,
        ...(canonicalRef === undefined ? {} : { ref: canonicalRef }),
        ...(checkpointRef === undefined ? {} : { checkpointRef }),
        ...(tokens === undefined ? {} : { tokens }),
      });
      continue;
    }
    const content = session
      ? textOfEvent(event, session.deriveEventMessage(event))
      : textOfEvent(event);
    if (!content.trim()) continue;
    const rawContent = rawContentOfEvent(event);
    const clipContent = renderContentBlocksForClip(rawContent);
    const reasoning = reasoningOfContent(rawContent);
    const contextLabel = event.type === "user/message" && event.data.source.kind !== "user"
      ? contextKindLabel(event.data.source.kind)
      : undefined;
    const item: ClipSourceMessage = {
      seq,
      role,
      content,
      /** 剪报专用正文：reasoning 不混入，工具调用压成单行摘要。 */
      clipContent,
      ...(reasoning === "" ? {} : { reasoning }),
      ...(contextLabel === undefined ? {} : { contextLabel }),
      ...(canonicalRef === undefined ? {} : { ref: canonicalRef }),
      ...(tokens === undefined ? {} : { tokens }),
    };
    if (event.type === "tool/result") {
      const callId = event.data.message.source.callId;
      const call = toolCalls.get(callId);
      if (call) {
        const isSkill = call.name.trim().toLowerCase() === "skill" || hasSkillContentBlock(content);
        out.push({
          ...item,
          role: "tool",
          toolName: call.name,
          ...(call.args === undefined ? {} : { toolArgs: call.args }),
          ...(isSkill ? { skillContent: content, clipContent: "" } : {}),
        });
      } else if (hasSkillContentBlock(content)) {
        out.push({ ...item, role: "tool", skillContent: content, clipContent: "" });
      } else {
        out.push({ ...item, role: "tool" });
      }
    } else {
      const skillBlocks = extractSkillContentBlocks(content);
      if (skillBlocks.length > 0) {
        out.push({
          ...item,
          skillContent: skillBlocks.join("\n"),
          clipContent: stripSkillContentBlocks(clipContent),
        });
      } else {
        out.push(item);
      }
    }
  }
  return out;
}

/** 从选区 surface 节点构造给 Rust 抽取式摘要的 {role, content, toolName?} 列表。 */
export function extractiveMessagesForSeqs(
  events: readonly SessionEvent[],
  seqs: readonly number[],
  session?: Session,
): Array<{ role: string; content: string; toolName?: string; toolArgs?: string }> {
  const eventBySeq = new Map<number, SessionEvent>();
  const toolCalls = new Map<string, { name: string; args?: string }>();
  for (const event of events) {
    eventBySeq.set(event.seq, event);
    if (event.type === "tool/call") {
      const args = compactToolArgs(event.data.name, event.data.arguments);
      toolCalls.set(event.data.callId, { name: event.data.name, ...(args === undefined ? {} : { args }) });
    }
  }

  const out: Array<{ role: string; content: string; toolName?: string; toolArgs?: string }> = [];
  for (const seq of seqs) {
    const event = eventBySeq.get(seq);
    if (!event) continue;
    if (event.type === "system/message") continue; // system prompt 禁止压缩
    // 插件自己注入的版面提示不是报纸内容，不能进入兜底摘要。
    if (event.type === "user/message" && event.data.source.kind === NUDGE_SOURCE_KIND) continue;
    const role = roleOf(event);
    if (!role) continue;
    let content = "";
    if (session) {
      content = textOfEvent(event, session.deriveEventMessage(event));
    } else {
      content = textOfEvent(event);
    }
    if (!content.trim()) continue;
    const item: { role: string; content: string; toolName?: string; toolArgs?: string } = { role, content };
    if (event.type === "tool/result") {
      const callId = event.data.message.source.callId;
      const call = toolCalls.get(callId);
      if (call) {
        item.toolName = call.name;
        if (call.args !== undefined) item.toolArgs = call.args;
      }
    }
    out.push(item);
  }
  return out;
}
