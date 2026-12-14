// ts-core/send-view.ts —— 发送视图重建（P0 缺失环节）
//
// 压缩的最终目的不是"写一条检查点记录"，而是让下一次请求真的变短。
// 本模块把权威状态（host 消息 + active checkpoints）拼成实际发送给
// Provider 的消息列表：
//
//   [ system* ] → [ 未被覆盖的 raw / 检查点摘要（按原位置） ] → [ 保护区 ]
//
// 不变量：
//   I1  所有 system 消息字节不变，且保持原有相对顺序、位于列表最前
//   I3  被检查点覆盖的 raw 一定不出现在视图里；未被覆盖的 raw 一定出现
//   I6  检查点消息带 <ctx ref="...">，ref 由插件分配
//   I10 保护区内的 raw 永不被检查点覆盖（由 planner 保证，这里只做防御）

import type { SessionStore } from "./session-store.ts";
import type { Checkpoint } from "./schema.ts";

export interface ChatMessage {
  role: string;
  content: string;
  [key: string]: unknown;
}

export interface SendView {
  /** 实际发送给 Provider 的消息 */
  messages: ChatMessage[];
  /** system 消息（字节不变） */
  systemMessages: ChatMessage[];
  /** 检查点摘要消息（按 coveredStart 排序） */
  checkpointMessages: ChatMessage[];
  /** 未被覆盖的原始消息（含保护区） */
  rawMessages: ChatMessage[];
  /** 被本次视图剔除的消息 seq（1-based） */
  coveredSeqs: number[];
  /** 仍然作为原文发送的消息 seq（1-based，含保护区） */
  rawSeqs: number[];
  /** 保护区内第一条消息的 seq（1-based），无 raw 时为 0 */
  protectedStartSeq: number;
}

/** 检查点摘要消息的正文格式（模型可见，ref 可引用）。 */
export function formatCheckpointMessage(cp: Checkpoint): ChatMessage {
  return {
    role: "user",
    content: `[剪报 ${cp.refId}] ${cp.summary}\n<ctx ref="${cp.refId}"/>`,
  };
}

/**
 * 计算保护区起点：最近 rounds 个"轮"的原文完整保留。
 * 一轮以 user 消息为界，包含其后的 assistant/tool 消息。
 */
export function computeProtectedStartSeq(
  messages: ReadonlyArray<ChatMessage>,
  rounds: number,
): number {
  let firstBody = 0;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.role === "system" || m.nudge) continue;
    if (firstBody === 0) firstBody = i + 1;
  }
  let seen = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role === "system" || m.nudge) continue;
    if (m.role === "user") {
      seen += 1;
      if (seen >= Math.max(1, rounds)) return i + 1;
    }
  }
  return firstBody;
}

/**
 * 重建发送视图。
 *
 * @param hostMessages 宿主按时间顺序给出的消息（system 可以有多条）
 * @param checkpoints  会话内 active 的检查点（可为空）
 */
export function buildSendViewFrom(
  hostMessages: ReadonlyArray<ChatMessage>,
  checkpoints: ReadonlyArray<Checkpoint>,
  protectedRounds: number,
): SendView {
  const systemMessages = hostMessages.filter((m) => m.role === "system");
  const body = hostMessages
    .map((m, i) => ({ message: m, seq: i + 1 }))
    .filter((x) => x.message.role !== "system" && !x.message.nudge);

  const active = [...checkpoints]
    .filter((c) => c.status === "active")
    .sort((a, b) => a.coveredStart - b.coveredStart || a.refId.localeCompare(b.refId));

  const coveredSeqs: number[] = [];
  const isCovered = (seq: number): boolean => {
    for (const c of active) {
      if (seq >= c.coveredStart && seq <= c.coveredEnd) return true;
    }
    return false;
  };

  const out: ChatMessage[] = [];
  const checkpointMessages: ChatMessage[] = [];
  const rawMessages: ChatMessage[] = [];
  const rawSeqs: number[] = [];
  let cpIdx = 0;

  for (const { message, seq } of body) {
    // 在正确的位置插入检查点：所有 coveredStart < 当前 seq 的检查点先出
    while (cpIdx < active.length && active[cpIdx]!.coveredStart <= seq) {
      const cp = active[cpIdx]!;
      const msg = formatCheckpointMessage(cp);
      out.push(msg);
      checkpointMessages.push(msg);
      cpIdx += 1;
    }
    if (isCovered(seq)) {
      coveredSeqs.push(seq);
      continue;
    }
    out.push(message);
    rawMessages.push(message);
    rawSeqs.push(seq);
  }
  // 尾部检查点（coveredStart 大于所有 host seq 的异常情况）
  while (cpIdx < active.length) {
    const cp = active[cpIdx]!;
    const msg = formatCheckpointMessage(cp);
    out.push(msg);
    checkpointMessages.push(msg);
    cpIdx += 1;
  }

  const messages = [...systemMessages, ...out];
  const protectedStartSeq = computeProtectedStartSeq(hostMessages, protectedRounds);
  return {
    messages,
    systemMessages,
    checkpointMessages,
    rawMessages,
    rawSeqs,
    coveredSeqs,
    protectedStartSeq,
  };
}

/** 从存储加载 active 检查点并重建发送视图。 */
export async function buildSendView(
  store: SessionStore,
  sessionId: string,
  hostMessages: ReadonlyArray<ChatMessage>,
  protectedRounds: number,
): Promise<SendView> {
  const checkpoints = await store.getActiveCheckpoints(sessionId);
  return buildSendViewFrom(hostMessages, checkpoints, protectedRounds);
}


