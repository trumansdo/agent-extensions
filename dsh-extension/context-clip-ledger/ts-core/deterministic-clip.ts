// ts-core/deterministic-clip.ts —— 零模型确定性剪报生成器
//
// 常规 compact / clip / rebase 由插件直接调用本模块生成剪报页正文：
//   - 只做确定性选择与原文片段重组，不生成新叙事；
//   - 保留高价值原文片段，工具结果与旧剪报折叠为可调阅指针；
//   - 同一输入、同一配置、同一分词器必须产出字节一致的文本。
//
// 模型只在确定性 rebase 到达压缩上限时，才由边界兜底路径介入一次。

import type { ClipKind } from "./surface-plan.ts";

export const CLIP_GENERATOR_VERSION = "clip-rules-v1-ts-fallback";

export interface ClipSourceMessage {
  readonly seq: number;
  readonly role: string;
  readonly toolName?: string;
  readonly content: string;
  readonly tokens?: number;
  /** 旧剪报页在重编时的编号，用于保留递归调阅链。 */
  readonly checkpointRef?: string;
}

export interface ClipGeneratorInput {
  readonly kind: ClipKind;
  readonly ref: string;
  readonly rangeStartSeq: number;
  readonly rangeEndSeq: number;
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

interface Candidate {
  readonly section: CandidateSection;
  readonly seq: number;
  readonly order: number;
  readonly score: number;
  readonly line: string;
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
  if (role === "user") score = 280;
  else if (role === "assistant") score = 140;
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
function extractCandidates(messages: readonly ClipSourceMessage[], ref: string): Candidate[] {
  const raw: Candidate[] = [];
  let order = 0;
  messages.forEach((message, index) => {
    const seq = message.seq;
    const role = message.role;
    const tokens = Math.max(0, Math.floor(message.tokens ?? 0));

    if (role === "tool") {
      const label = message.toolName ? `工具结果 · ${message.toolName}` : "工具结果";
      const suffix = tokens > 0 ? `，约 ${tokens} token` : "";
      raw.push({
        section: "pointer",
        seq,
        order: order++,
        score: 360 + Math.min(20, index),
        line: `- m${seq}（${label}${suffix}）：原文收进档案馆，需要时调阅。`,
      });
      const errorLines = splitFragments(message.content)
        .filter((line) => CONSTRAINT_RE.test(line))
        .slice(0, 2);
      for (const line of errorLines) {
        raw.push({
          section: "keep",
          seq,
          order: order++,
          score: 380,
          line: `- m${seq}（${label}）：${line}`,
        });
      }
      return;
    }

    if (role === "clip") {
      const oldRef = message.checkpointRef ?? `m${seq}`;
      raw.push({
        section: "pointer",
        seq,
        order: order++,
        score: 350,
        line: `- ${oldRef}（旧剪报页）：原样收进档案馆，需要时调阅。`,
      });
      const body = stripCheckpointFrame(message.content);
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
          line: isOldFragment ? fragment : `- ${oldRef}（旧剪报）：${cleaned}`,
        });
      }
      return;
    }

    const fragments = splitFragments(message.content);
    if (fragments.length === 0) {
      if (message.content.trim()) {
        raw.push({
          section: "pointer",
          seq,
          order: order++,
          score: 260,
          line: `- m${seq}（${roleLabel(role)}）：原文收进档案馆，需要时调阅。`,
        });
      }
      return;
    }
    for (const fragment of fragments) {
      raw.push({
        section: "keep",
        seq,
        order: order++,
        score: scoreFragment(fragment, role, index),
        line: `- m${seq}（${roleLabel(role)}）：${fragment}`,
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
    line: `- m${messages[0]?.seq ?? 0}–m${messages[messages.length - 1]?.seq ?? 0}（本页旧报）：整段都收进档案馆，调阅编号 "${ref}"。`,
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

  const target = Math.max(24, Math.floor(input.targetTokens));
  const header = `本页替掉 m${input.rangeStartSeq}–m${input.rangeEndSeq} 的旧报纸（共 ${messages.length} 期，约 ${input.originalTokens} token）。`;
  const guideFull =
    `被折走的内容没有丢：用 ctx_recall 调阅本页（refs 填 "${input.ref}"），` +
    `或按 m 编号（如 m${input.rangeStartSeq}）取回；也可用 ctx_index 搜关键词。`;
  const guideShort = `调阅：ctx_recall refs=["${input.ref}"]。`;
  const chooseGuide = (): string =>
    input.countTokens(header + "\n" + guideFull) <= Math.max(48, Math.floor(target * 0.5))
      ? guideFull
      : guideShort;
  const guide = chooseGuide();

  const candidates = extractCandidates(messages, input.ref).sort(byPriority);
  const selected: Candidate[] = [];
  let hasKeepSection = false;
  let hasPointerSection = false;
  let approxUsed = input.countTokens(header + "\n" + guide) + 1;

  const keepHeaderCost = input.countTokens("〔留着的话〕") + 1;
  const pointerHeaderCost = input.countTokens("〔只留指针〕") + 1;
  const keptPerMessage = new Map<number, number>();

  for (const candidate of candidates) {
    if (candidate.section === "keep" && (keptPerMessage.get(candidate.seq) ?? 0) >= 3) continue;
    const lineCost = input.countTokens(candidate.line) + 1;
    let extra = lineCost;
    if (candidate.section === "keep" && !hasKeepSection) extra += keepHeaderCost;
    if (candidate.section === "pointer" && !hasPointerSection) extra += pointerHeaderCost;
    if (approxUsed + extra > target) continue;
    selected.push(candidate);
    approxUsed += extra;
    if (candidate.section === "keep") {
      hasKeepSection = true;
      keptPerMessage.set(candidate.seq, (keptPerMessage.get(candidate.seq) ?? 0) + 1);
    } else {
      hasPointerSection = true;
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
    selected.pop();
    text = renderSelected();
  }

  return {
    text,
    tokens: input.countTokens(text),
    keptFragments: selected.filter((c) => c.section === "keep").length,
    pointerLines: selected.filter((c) => c.section === "pointer").length,
  };
}
