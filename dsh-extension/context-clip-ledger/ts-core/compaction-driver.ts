// ts-core/compaction-driver.ts —— 压缩驱动（路径 A nudge + 路径 B 强制）
//
// 规格要点：
//   §2.1 compact 范围 [frontier, Total−T]，frontier = max(baseMark, chainEnd)
//   §2.2 clip   ref 由插件预分配，模型只填 summary；穷尽覆盖
//   §2.3 rebase 范围 [0, Total−T]，成功后 rebase_epoch += 1
//   §6   错误码：no_pending_plan / plan_mismatch / incomplete_coverage /
//        invalid_range / archived_ref / parallel_tool_forbidden

import type { ClipLedgerEngine } from "./engine.ts";
import { SessionStore } from "./session-store.ts";
import { CONFIG, envNumber } from "./config.ts";
import { getLogger } from "./logger.ts";
import {
  computeProtectedStartSeq,
  type ChatMessage,
} from "./send-view.ts";
import type { Checkpoint, ClipPlan, ClipSegmentPlan } from "./schema.ts";

export interface CompactionResult {
  status: string;
  checkpoint_refs: string[];
  /** 已按 0 下限收紧：真实回收量看 raw_tokens - summary_tokens */
  tokens_reclaimed: number;
  /** 覆盖到的原文 token 估算（诊断用） */
  raw_tokens?: number;
  /** 写入的摘要 token 估算（诊断用） */
  summary_tokens?: number;
}

export interface CompactSegmentInput {
  /** 新版工具 schema：range.start / range.end */
  range?: { start: string; end: string };
  /** 兼容旧调用：startRef / endRef */
  startRef?: string;
  endRef?: string;
  summary: string;
}

export interface CoverageRange {
  startRef: string;
  endRef: string;
  startSeq: number;
  endSeq: number;
  tokens: number;
}

function refToSeq(ref: string, label: string): number {
  const m = /^m(\d+)$/.exec(ref ?? "");
  if (!m) throw new Error(`invalid_range: bad ${label} ref ${ref}`);
  return parseInt(m[1]!, 10);
}

/**
 * CompactionDriver —— 压缩驱动。
 */
export class CompactionDriver {
  private native: ClipLedgerEngine;
  private store: SessionStore;
  private log = getLogger();
  private modelIdCache = new Map<string, string>();

  constructor(native: ClipLedgerEngine, store: SessionStore) {
    this.native = native;
    this.store = store;
  }

  /** 单条/摘要 token 计数：唯一来源是 Rust tiktoken。 */
  private async countForSession(sessionId: string, text: string): Promise<number> {
    let modelId = this.modelIdCache.get(sessionId);
    if (!modelId) {
      const session = await this.store.getSession(sessionId);
      modelId = session?.modelId ?? "deepseek-chat";
      this.modelIdCache.set(sessionId, modelId);
    }
    return this.native.countTokens(modelId, text);
  }

  private async countMessagesForSession(sessionId: string, messages: ChatMessage[]): Promise<number> {
    let total = 0;
    for (const m of messages) total += await this.countForSession(sessionId, m.content) + 4;
    return total;
  }

  // ========== 路径 B：强制压缩 ==========

  async forceCompress(
    sessionId: string,
    messages: ChatMessage[],
    effectiveWindow: number,
    options: { persistCheckpoint?: boolean } = {},
  ): Promise<{
    messages: ChatMessage[];
    estimatedTokens: number;
    savingsPct: number;
  }> {
    const t0 = performance.now();
    const originalTokens = await this.countMessagesForSession(sessionId, messages);
    const target = Math.floor(effectiveWindow * 0.6);

    this.log.warn("CompactionDriver", "开始路径B强制压缩", {
      sessionId,
      messageCount: messages.length,
      originalTokens,
      targetTokens: target,
    });

    const resultJson = this.native.extractiveCompress(JSON.stringify(messages), target);
    const result = JSON.parse(resultJson) as {
      compressedMessages: ChatMessage[];
      compressedTokens: number;
      savingsPct: number;
    };

    if (options.persistCheckpoint ?? true) {
      const protectedRounds = CONFIG.protection.recentRounds;
      const kept = Math.max(1, computeProtectedStartSeq(messages, protectedRounds) - 1);
      await this.store.createCheckpoint(
        sessionId,
        "force",
        1,
        kept,
        `[路径B强制压缩] 回收 ${result.savingsPct.toFixed(1)}%`,
        result.compressedTokens,
      );
    }

    this.log.info("CompactionDriver", "路径B强制压缩完成", {
      sessionId,
      savingsPct: result.savingsPct.toFixed(1),
      compressedTokens: result.compressedTokens,
      durationMs: (performance.now() - t0).toFixed(1),
    });

    return {
      messages: result.compressedMessages,
      estimatedTokens: result.compressedTokens,
      savingsPct: result.savingsPct,
    };
  }

  // ========== 路径 A：clip 计划 ==========

  /**
   * 计算 clip 分段：覆盖 [frontier, 保护区前] 的全部未被检查点覆盖的 raw。
   * ref 由插件预分配，模型只能按 ref 填摘要。
   */
  async planClip(
    sessionId: string,
    messages: ChatMessage[],
    options: { protectedRounds: number; cpGranularity: number },
  ): Promise<ClipPlan | null> {
    const checkpoints = await this.store.getActiveCheckpoints(sessionId);
    const ranges = await this.computeEligibleRanges(sessionId, messages, checkpoints, options);
    if (ranges.length === 0) return null;

    const groups: Array<{ seqs: number[]; tokens: number }> = [];
    let current: number[] = [];
    let tokens = 0;
    const granularity = Math.max(1, options.cpGranularity);
    for (const r of ranges) {
      const t = r.tokens;
      if (current.length > 0 && tokens + t > granularity) {
        groups.push({ seqs: current, tokens });
        current = [];
        tokens = 0;
      }
      current.push(r.seq);
      tokens += t;
    }
    if (current.length > 0) groups.push({ seqs: current, tokens });

    const cRefs = await this.store.reserveCheckpointRefs(sessionId, groups.length);
    const segments: ClipSegmentPlan[] = groups.map((g, i) => {
      const startSeq = g.seqs[0]!;
      const endSeq = g.seqs[g.seqs.length - 1]!;
      return {
        ref: cRefs[i]!,
        startRef: `m${startSeq}`,
        endRef: `m${endSeq}`,
        startSeq,
        endSeq,
        tokens: g.tokens,
      };
    });

    const plan: ClipPlan = {
      sessionId,
      range: {
        startRef: segments[0]!.startRef,
        endRef: segments[segments.length - 1]!.endRef,
      },
      segments,
      createdAt: Date.now(),
    };
    await this.store.savePendingClipPlan(plan);
    this.log.info("CompactionDriver", "clip plan 已生成", {
      sessionId,
      segments: segments.length,
      refs: segments.map((s) => s.ref),
      range: plan.range,
    });
    return plan;
  }

  /** 从 SQLite 读取 pending clip plan；跨进程/重启仍然有效。 */
  async getPendingClipPlan(sessionId: string): Promise<ClipPlan | null> {
    return this.store.getPendingClipPlan(sessionId);
  }

  /** 执行 clip：ref 必须与 plan 完全一致且穷尽覆盖。 */
  async executeClip(
    sessionId: string,
    segments: Array<{ ref: string; summary: string }>,
    options?: { siblingToolCalls?: number },
  ): Promise<CompactionResult> {
    if ((options?.siblingToolCalls ?? 0) > 0) {
      throw new Error("parallel_tool_forbidden: ctx_clip 不能与其他工具并行调用");
    }
    const plan = await this.getPendingClipPlan(sessionId);
    if (!plan) throw new Error("no_pending_plan");

    const planRefs = plan.segments.map((s) => s.ref);
    const gotRefs = segments.map((s) => s.ref);
    if (new Set(gotRefs).size !== gotRefs.length) {
      throw new Error("plan_mismatch: duplicate ref");
    }
    const missing = planRefs.filter((r) => !gotRefs.includes(r));
    if (missing.length > 0) {
      throw new Error(`incomplete_coverage: missing ${missing.join(",")}`);
    }
    const extra = gotRefs.filter((r) => !planRefs.includes(r));
    if (extra.length > 0) {
      throw new Error(`plan_mismatch: unknown ${extra.join(",")}`);
    }

    // 先整体校验，再落盘，避免部分写入
    for (const seg of plan.segments) {
      const item = segments.find((s) => s.ref === seg.ref)!;
      if (!item.summary || !item.summary.trim()) {
        throw new Error(`plan_mismatch: empty summary ${seg.ref}`);
      }
    }

    let rawTokens = 0;
    let summaryTokens = 0;
    for (const seg of plan.segments) {
      const item = segments.find((s) => s.ref === seg.ref)!;
      await this.store.createCheckpointWithRef(
        sessionId,
        seg.ref,
        "clip",
        seg.startSeq,
        seg.endSeq,
        item.summary,
        await this.countForSession(sessionId, item.summary),
      );
      rawTokens += seg.tokens;
      summaryTokens += await this.countForSession(sessionId, item.summary);
    }

    await this.store.deletePendingClipPlan(sessionId);
    this.log.info("CompactionDriver", "clip 执行完成", {
      sessionId,
      refs: planRefs,
      segments: planRefs.length,
      tokens_reclaimed: rawTokens - summaryTokens,
    });
    return {
      status: "ok",
      checkpoint_refs: planRefs,
      tokens_reclaimed: Math.max(0, rawTokens - summaryTokens),
    };
  }

  // ========== ctx_compact ==========

  async executeCompact(
    sessionId: string,
    messages: ChatMessage[],
    segments: CompactSegmentInput[],
    options: { protectedRounds: number },
  ): Promise<CompactionResult> {
    const ranges = await this.validateCoverage(sessionId, messages, segments, options);
    const refs = await this.store.reserveCheckpointRefs(sessionId, ranges.length, "seg");

    let rawTokens = 0;
    let summaryTokens = 0;
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i]!;
      const item = this.findSegment(segments, r)!;
      if (!item.summary || !item.summary.trim()) {
        throw new Error(`invalid_range: empty summary ${r.startRef}`);
      }
      await this.store.createCheckpointWithRef(
        sessionId,
        refs[i]!,
        "compact",
        r.startSeq,
        r.endSeq,
        item.summary,
        await this.countForSession(sessionId, item.summary),
      );
      rawTokens += r.tokens;
      summaryTokens += await this.countForSession(sessionId, item.summary);
    }
    await this.store.markCompacted(sessionId);

    this.log.info("CompactionDriver", "compact 执行完成", {
      sessionId,
      refs,
      segments: refs.length,
      tokens_reclaimed: rawTokens - summaryTokens,
    });
    return {
      status: "ok",
      checkpoint_refs: refs,
      tokens_reclaimed: Math.max(0, rawTokens - summaryTokens),
      raw_tokens: rawTokens,
      summary_tokens: summaryTokens,
    };
  }

  // ========== ctx_rebase ==========

  async executeRebase(
    sessionId: string,
    messages: ChatMessage[],
    segments: CompactSegmentInput[],
    options: { protectedRounds: number },
  ): Promise<CompactionResult> {
    const ranges = await this.validateCoverage(sessionId, messages, segments, options, true);
    const refs = await this.store.reserveCheckpointRefs(sessionId, ranges.length, "R");

    const old = await this.store.getActiveCheckpoints(sessionId);
    let rawTokens = 0;
    let summaryTokens = 0;
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i]!;
      const item = this.findSegment(segments, r)!;
      if (!item.summary || !item.summary.trim()) {
        throw new Error(`invalid_range: empty summary ${r.startRef}`);
      }
      await this.store.createCheckpointWithRef(
        sessionId,
        refs[i]!,
        "rebase",
        r.startSeq,
        r.endSeq,
        item.summary,
        await this.countForSession(sessionId, item.summary),
      );
      rawTokens += r.tokens;
      summaryTokens += await this.countForSession(sessionId, item.summary);
    }
    for (const cp of old) {
      await this.store.archiveCheckpoint(sessionId, cp.refId);
    }
    const epoch = await this.store.bumpRebaseEpoch(sessionId);

    this.log.info("CompactionDriver", "rebase 执行完成", {
      sessionId,
      old_refs: old.map((c) => c.refId),
      new_refs: refs,
      rebase_epoch: epoch,
      tokens_reclaimed: rawTokens - summaryTokens,
    });
    return {
      status: "ok",
      checkpoint_refs: refs,
      tokens_reclaimed: Math.max(0, rawTokens - summaryTokens),
    };
  }

  /** 当前可压缩区间（compact 用）：附在 nudge 里，避免模型猜范围。 */
  async compactRange(sessionId: string, messages: ChatMessage[], protectedRounds: number) {
    const cps = await this.store.getActiveCheckpoints(sessionId);
    const r = await this.computeEligibleRanges(sessionId, messages, cps, { protectedRounds });
    if (r.length === 0) return null;
    // tokens 供调用方判断"这次压缩值不值得"（摘要可能比原文还长）
    return { startSeq: r[0]!.seq, endSeq: r[r.length - 1]!.seq, tokens: r.reduce((n, x) => n + x.tokens, 0) };
  }

  /** 当前可重整区间（rebase 用）。 */
  async rebaseRange(sessionId: string, messages: ChatMessage[], protectedRounds: number) {
    const r = await this.computeRebaseRanges(sessionId, messages, { protectedRounds });
    if (r.length === 0) return null;
    return { startSeq: r[0]!.seq, endSeq: r[r.length - 1]!.seq, tokens: r.reduce((n, x) => n + x.tokens, 0) };
  }

  // ========== 覆盖计算与校验 ==========

  /**
   * 计算可压缩的 raw 序列：
   *   起点 = max(baseMark 之后的第一个未覆盖 seq, 最后一个检查点的 coveredEnd + 1)
   *   终点 = 保护区起点 - 1
   */
  private async computeEligibleRanges(
    sessionId: string,
    messages: ChatMessage[],
    checkpoints: Checkpoint[],
    options: { protectedRounds: number },
  ): Promise<Array<{ seq: number; tokens: number }>> {
    const body = messages
      .map((m, i) => ({ message: m, seq: i + 1 }))
      .filter((x) => x.message.role !== "system");
    if (body.length === 0) return [];

    const protectedStart = computeProtectedStartSeq(messages, options.protectedRounds);

    // baseMark：按 token 累计找到基础区末端（1-based seq）
    const baseMarkRatio = envNumber("CLIP_LEDGER_BASE_MARK") ?? CONFIG.compaction.baseMark;
    const baseMarkTokens = Math.floor(baseMarkRatio * this.inferWindow(messages));
    let acc = 0;
    let baseMarkSeq = 0;
    if (baseMarkTokens > 0) {
      for (const { message, seq } of body) {
        acc += await this.countForSession(sessionId, message.content);
        if (acc >= baseMarkTokens) { baseMarkSeq = seq; break; }
      }
    }

    const active = checkpoints
      .filter((c) => c.status === "active")
      .sort((a, b) => a.coveredStart - b.coveredStart);
    const chainEnd = active.length > 0
      ? Math.max(...active.map((c) => c.coveredEnd))
      : 0;
    const frontier = Math.max(baseMarkSeq, chainEnd);

    const covered = (seq: number): boolean =>
      active.some((c) => seq >= c.coveredStart && seq <= c.coveredEnd);

    const out: Array<{ seq: number; tokens: number }> = [];
    for (const { message, seq } of body) {
      if (seq <= frontier) continue;
      if (protectedStart > 0 && seq >= protectedStart) continue;
      if (covered(seq)) continue;
      out.push({ seq, tokens: await this.countForSession(sessionId, message.content) });
    }
    return out;
  }

  /** 测试与仿真用：没有窗口信息时按 1M 推断 baseMark 绝对位。 */
  private inferWindow(_messages: ChatMessage[]): number {
    return 1_000_000;
  }

  private findSegment(
    segments: CompactSegmentInput[],
    r: CoverageRange,
  ): CompactSegmentInput | undefined {
    return segments.find((s) => {
      const start = s.range?.start ?? s.startRef;
      const end = s.range?.end ?? s.endRef;
      return start === r.startRef && end === r.endRef;
    });
  }

  private async validateCoverage(
    sessionId: string,
    messages: ChatMessage[],
    segments: CompactSegmentInput[],
    options: { protectedRounds: number },
    isRebase = false,
  ): Promise<CoverageRange[]> {
    if (segments.length === 0) throw new Error("invalid_range: no segments");

    const checkpoints = await this.store.getActiveCheckpoints(sessionId);
    // rebase 覆盖 [0, T)，不受已有检查点/基础区限制
    const eligible = isRebase
      ? await this.computeRebaseRanges(sessionId, messages, options)
      : await this.computeEligibleRanges(sessionId, messages, checkpoints, options);
    if (eligible.length === 0) throw new Error("invalid_range: no eligible raw");

    const expectedStart = eligible[0]!.seq;
    const expectedEnd = eligible[eligible.length - 1]!.seq;

    const parsed = segments
      .map((s) => {
        const startRef = s.range?.start ?? s.startRef ?? "";
        const endRef = s.range?.end ?? s.endRef ?? "";
        return {
          startRef,
          endRef,
          startSeq: refToSeq(startRef, "start"),
          endSeq: refToSeq(endRef, "end"),
          tokens: 0,
        };
      })
      .sort((a, b) => a.startSeq - b.startSeq);

    // 只有 compact 需要拒绝已归档区间；rebase 的语义就是整本重编、旧页作废，
    // 因此必须允许覆盖旧检查点，否则 host 已改写 surface、账本却拒绝记账。
    if (!isRebase) {
      for (const p of parsed) {
        for (const cp of checkpoints) {
          if (p.startSeq <= cp.coveredEnd && p.endSeq >= cp.coveredStart) {
            throw new Error(
              `archived_ref: m${p.startSeq}-m${p.endSeq} 已被 ${cp.refId} 覆盖`,
            );
          }
        }
      }
    }

    if (parsed[0]!.startSeq !== expectedStart) {
      throw new Error(`invalid_range: must start at m${expectedStart}`);
    }
    if (parsed[parsed.length - 1]!.endSeq !== expectedEnd) {
      throw new Error(`invalid_range: must end at m${expectedEnd}`);
    }
    for (let i = 0; i < parsed.length; i++) {
      if (parsed[i]!.startSeq > parsed[i]!.endSeq) {
        throw new Error("invalid_range: start > end");
      }
      if (i > 0 && parsed[i]!.startSeq !== parsed[i - 1]!.endSeq + 1) {
        throw new Error("invalid_range: gap or overlap");
      }
    }

    const withTokens: CoverageRange[] = [];
    for (const p of parsed) {
      withTokens.push({
        ...p,
        tokens: await this.sumMessageTokens(sessionId, messages, p.startSeq, p.endSeq),
      });
    }
    return withTokens;
  }

  /** rebase 的可压缩范围：[1, 保护区起点)。 */
  private async computeRebaseRanges(
    sessionId: string,
    messages: ChatMessage[],
    options: { protectedRounds: number },
  ): Promise<Array<{ seq: number; tokens: number }>> {
    const protectedStart = computeProtectedStartSeq(messages, options.protectedRounds);
    const out: Array<{ seq: number; tokens: number }> = [];
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i]!;
      const seq = i + 1;
      if (m.role === "system") continue;
      if (protectedStart > 0 && seq >= protectedStart) continue;
      out.push({ seq, tokens: await this.countForSession(sessionId, m.content) });
    }
    return out;
  }

  private async sumMessageTokens(
    sessionId: string,
    messages: ChatMessage[],
    startSeq: number,
    endSeq: number,
  ): Promise<number> {
    let sum = 0;
    for (let i = startSeq - 1; i < endSeq; i++) {
      const msg = messages[i];
      if (msg) sum += await this.countForSession(sessionId, msg.content) + 4;
    }
    return sum;
  }
}
