// ts-dsh/adapter.ts —— DSH 宿主适配层（可脱离宿主单测）
//
// 真实 DSH 0.2.2-rc.5 的接入点：
//   ctx.inject(["tools"], ctx => ctx.tools.register(def))   工具注册（带 execute）
//   ctx.on("agent/pre-step", (payload, next) => ...)        每步进入模型前（waterfall，可拒/可换本步消息）
//   ctx.on("tools/result", (exec, result) => ...)           工具最终结果（emit，只观测）
//   ctx.on("session/created" / "session/disposed", ...)     会话生命周期
//
// 约束：任何 handler 抛错都可能打断 agent loop，因此全部包在 safe() 里；
// 出错只写日志 + 计数，不向宿主抛。

import {
  PluginOrchestrator,
  SessionStore,
  ConfigResolver,
  getLogger,
  CONFIG,
  type ChatMessage,
  type ClipLedgerEngine,
} from "../ts-core/index.ts";
import { loadNativeEngine } from "../ts-core/native.ts";
import { toolDefinitions } from "./tools.ts";
import { appendSystemSection, CLIP_LEDGER_SYSTEM_SECTION } from "../ts-core/system-prompt.ts";
import { summaryTextFromBlocks } from "../ts-core/summary-text.ts";
import { expandContentRef } from "../ts-core/content-ref.ts";
import { detectSurfaceDrift } from "../ts-core/surface-drift.ts";

export interface HostLike {
  logger: { info(m: string): void; warn(m: string): void; error(m: string): void };
  inject(deps: string[], callback: (ctx: HostLike) => void): void;
  on(event: string, handler: (...args: any[]) => any): unknown;
  provide?(name: string, service: unknown): void;
  tools?: { register(def: unknown, options?: unknown): () => void };
  compaction?: {
    compactRegion(start: number, end: number, agent: unknown, signal?: AbortSignal): Promise<unknown>;
    summarize?: (input: unknown, agent: unknown, signal?: AbortSignal) => Promise<unknown>;
    [k: string]: unknown;
  };
}

export interface AdapterOptions {
  dbPath?: string;
  modelId?: string;
  /** 固定会话 id。headless 测试必须设置，否则跨进程会开新会话。 */
  sessionId?: string;
  logDir?: string;
  /** 测试替身注入点（单测无法加载 .node 时使用）。生产路径只有 native 一份实现。 */
  engine?: ClipLedgerEngine;
}

export interface AdapterMetrics {
  rounds: number;
  nudges: number;
  compactions: number;
  rejects: number;
  errors: number;
  ingested: number;
  lastTotalTokens: number;
  lastGate: string | null;
  /** 宿主自行发起的压缩次数（非插件触发，双写告警指标） */
  hostCompactions: number;
  /** 插件自动压缩（宿主 LLM 摘要）成功次数 */
  autoCompactions: number;
  /** nudge 真正注入本轮请求的次数 */
  injected: number;
}

export interface ClipLedgerRuntime {
  orchestrator: PluginOrchestrator;
  store: SessionStore;
  engine: ClipLedgerEngine;
  sessionId: string;
  resolveSessionId(agent?: { id?: string; sessionId?: string }): string;
  metrics(): AdapterMetrics;
  logFile(): string;
  /** summaryText 传 null ⇒ 由宿主真实 LLM 生成摘要（插件只记账） */
  submitCompaction(startSeq: number, endSeq: number, summaryText: string | null, agent?: unknown, signal?: AbortSignal): Promise<unknown>;
  dispose(): void;
}

const NUDGE_PREFIX = "<ctx_nudge>";

/** 判断一条消息是不是插件注入的 nudge（不进入持久历史）。 */
export function isNudgeMessage(m: ChatMessage): boolean {
  return m.nudge === true || String(m.content ?? "").startsWith(NUDGE_PREFIX);
}

function toChat(m: unknown): ChatMessage | null {
  if (!m || typeof m !== "object") return null;
  const rec = m as Record<string, unknown>;
  const role = typeof rec.role === "string" ? rec.role : "";
  if (!role) return null;
  const content =
    typeof rec.content === "string" ? rec.content : JSON.stringify(rec.content ?? "");
  // 注意：必须先展开 rec 再覆盖 role/content，否则结构化的 content（数组）会盖掉字符串
  return { ...rec, role, content };
}

/**
 * 创建插件运行时并挂接宿主事件。
 * 返回的 runtime 暴露 orchestrator/store/metrics，便于工具与测试使用。
 */
export function createClipLedgerRuntime(
  host: HostLike,
  options: AdapterOptions = {},
): ClipLedgerRuntime {
  const log = getLogger(options.logDir ? { logDir: options.logDir } : undefined);
  // 只有一份实现：Rust + napi。没有降级引擎，也没有 null 分支。
  // options.engine 是测试替身注入点；生产路径必须由 native 提供。
  const engineConfigJson = buildEngineConfigJson();
  const engine: ClipLedgerEngine = options.engine ?? loadNativeEngine(engineConfigJson);

  const dbPath =
    options.dbPath ?? process.env.CLIP_LEDGER_DB ?? `${CONFIG.paths.dataDir}/${CONFIG.paths.dbName}`;
  const store = new SessionStore(dbPath);
  store.init();
  const orchestrator = new PluginOrchestrator(engine, store, new ConfigResolver(store));
  const defaultSessionId = process.env.CLIP_LEDGER_SESSION_ID ?? options.sessionId ?? "";

  /** compaction 服务上下文（inject 就绪后赋值） */
  let compactionCtx: HostLike | null = null;
  /** 最近一次 pre-step 的 agent（compactRegion 需要） */
  let lastAgent: unknown = null;
  /** 待提交的 DSH compaction（等 surface 有已提交节点后再执行） */
  let pendingCompactionRequest: {
    sessionId: string;
    startSeq: number;
    endSeq: number;
    summary: string;
    agent: unknown;
  } | null = null;
  /** 只打印一次 surface 结构，避免刷屏 */
  let surfaceProbed = false;

  /** 插件提供的摘要块，等待下一次 summarize() 取走 */
  let pendingSummary: Array<{ type: "text"; text: string }> | null = null;
  /** 这次 summarize 是插件主动请求宿主生成摘要（区别于宿主自行压缩） */
  let expectHostSummary = false;
  /** nudge 注入序号（保证克隆消息 id 唯一，避免被账本去重吞掉） */
  let nudgeSeq = 0;
  /**
   * 最近一条宿主 user 消息的合法形状（作为注入模板）。
   * 宿主只在"新用户输入"那一步给出 payload.messages；同一 turn 的后续 step
   * incoming 为空，所以必须记住第 1 步拿到的模板，否则注入会失败。
   */
  let lastHostUserTemplate: Record<string, unknown> | null = null;
  /** 只在首个 pre-step 探测一次模型可见工具目录 */
  let schemasProbed = false;
  /** 持有 tools 服务的 ctx（用于运行期探测） */
  let toolsCtx: unknown = null;

  const metrics: AdapterMetrics = {
    rounds: 0,
    nudges: 0,
    compactions: 0,
    rejects: 0,
    errors: 0,
    ingested: 0,
    lastTotalTokens: 0,
    lastGate: null,
    hostCompactions: 0,
    autoCompactions: 0,
    injected: 0,
  };

  const resolveSessionId = (agent?: { id?: string; sessionId?: string }): string => {
    if (defaultSessionId) return defaultSessionId;
    const fromHost = agent?.sessionId ?? agent?.id;
    if (fromHost) return `dsh:${fromHost}`;
    return "dsh:headless";
  };

  /** 把宿主消息写入账本（按 sourceMessageId 去重，跳过 nudge）。 */
  const ingest = async (sessionId: string, messages: ChatMessage[]): Promise<void> => {
    await store.getOrCreateSession(sessionId, options.modelId ?? "deepseek-chat");
    for (const m of messages) {
      if (isNudgeMessage(m)) continue;
      const sourceId =
        (m as Record<string, unknown>).id ?? (m as Record<string, unknown>).messageId;
      if (typeof sourceId === "string" && sourceId) {
        const existing = await store.findMessageBySourceId(sessionId, sourceId);
        if (existing) continue;
      }
      await store.appendMessage(
        sessionId,
        m.role,
        String(m.content ?? ""),
        { source: "dsh" },
        typeof sourceId === "string" ? sourceId : null,
      );
      metrics.ingested += 1;
    }
  };

  const history = async (sessionId: string): Promise<ChatMessage[]> => {
    const rows = await store.getMessages(sessionId);
    // 宿主会把超长工具输出溢出到磁盘、正文只留 [content_ref: 路径]。
    // 这里必须还原：否则 token 估算严重偏小（实测 29 KB 只算成 ~20 token），
    // 闸门会触发得太晚，容量模型全线失真。
    return rows.map((r: { role: string; content: string; contentRef?: string | null }) => ({
      role: r.role,
      content: expandContentRef(r.content, r.contentRef),
    }));
  };

  const safe = async <R>(
    name: string,
    fn: () => Promise<R> | R,
  ): Promise<R | undefined> => {
    try {
      return await fn();
    } catch (err) {
      metrics.errors += 1;
      const cause = (err as { cause?: { message?: string } })?.cause?.message;
      const msg = (err instanceof Error ? err.stack ?? err.message : String(err)) + (cause ? " | cause: " + cause : "");
      log.error("DSH", "handler 失败: " + name, { error: msg });
      host.logger.error("[ClipLedger] " + name + " 失败（已忽略，不影响会话）：" + msg);
      return undefined;
    }
  };

  /** 尝试从 agent.session 读取已提交 surface 的节点序号。 */
  const readSurfaceNodes = (agent: unknown): number[] => {
    const s = (agent as { session?: Record<string, unknown> })?.session;
    const surf = s?.["surface"] as Record<string, unknown> | undefined;
    const st = surf?.["_state"] as Record<string, unknown> | undefined;
    const candidates: unknown[] = [
      surf?.["nodes"],
      st?.["nodes"],
      (st?.["surface"] as Record<string, unknown> | undefined)?.["nodes"],
      (s?.["surface"] as unknown),
    ];
    if (!surfaceProbed) {
      surfaceProbed = true;
      log.debug("DSH", "surface 结构探测", {
        sessionKeys: Object.keys(s ?? {}),
        surfaceKeys: Object.keys(surf ?? {}),
        stateKeys: Object.keys(st ?? {}),
      });
    }
    for (const c of candidates) {
      if (Array.isArray(c) && c.every((x) => typeof x === "number")) return c as number[];
    }
    return [];
  };

  /**
   * 读取 surface 的 projectedMessages：seq -> 宿主消息。
   *
   * 账本只记录插件能看见的 user/tool 消息；assistant 消息由模型循环产生，
   * 不在 payload.messages 里，因此两边数量天然不同。绝不能按数组下标硬映射：
   * 真实 headless 里账本 9 条、surface 31 个节点，按下标会把 m4 指到错误消息。
   * 这里按宿主消息 id / tool callId / 内容做身份映射，映射不上就拒绝改写。
   */
  const readSurfaceMessages = (agent: unknown): Map<number, Record<string, unknown>> => {
    const s = (agent as { session?: Record<string, unknown> })?.session;
    const st = (s?.["surface"] as Record<string, unknown> | undefined)?.["_state"] as
      | Record<string, unknown>
      | undefined;
    const raw = st?.["projectedMessages"];
    const out = new Map<number, Record<string, unknown>>();
    if (raw instanceof Map) {
      for (const [seq, message] of raw.entries()) {
        if (typeof seq === "number" && message && typeof message === "object") {
          out.set(seq, message as Record<string, unknown>);
        }
      }
    } else if (raw && typeof raw === "object") {
      for (const [key, message] of Object.entries(raw as Record<string, unknown>)) {
        const seq = Number(key);
        if (Number.isFinite(seq) && message && typeof message === "object") {
          out.set(seq, message as Record<string, unknown>);
        }
      }
    }
    // _state.projectedMessages 只在宿主用到投影时才填充；普通消息事件不会进 Map。
    // 这时直接从 surface.log 的原始事件派生 Message（deriveEventMessage 是公开 API）。
    if (out.size === 0) {
      const surf = s?.["surface"] as
        | { log?: unknown[]; deriveEventMessage?: (event: unknown) => unknown }
        | undefined;
      const events = Array.isArray(surf?.log) ? surf.log : [];
      const nodes = new Set<number>(
        Array.isArray(st?.["nodes"]) ? (st["nodes"] as number[]) : [],
      );
      for (const event of events) {
        const seq = (event as { seq?: unknown })?.seq;
        if (typeof seq !== "number" || !nodes.has(seq)) continue;
        try {
          const message = surf?.deriveEventMessage?.(event);
          if (message && typeof message === "object") {
            out.set(seq, message as Record<string, unknown>);
          }
        } catch {
          // 某个事件无法投影就跳过；映射不上会在调用侧拒绝改写。
        }
      }
    }
    if (!surfaceProbed) {
      log.debug("DSH", "surface 消息投影探测", {
        projectedMessages: raw instanceof Map ? raw.size : raw ? Object.keys(raw).length : null,
        derivedMessages: out.size,
        logEvents: Array.isArray((s?.["surface"] as { log?: unknown[] })?.log)
          ? ((s?.["surface"] as { log?: unknown[] }).log as unknown[]).length
          : null,
      });
    }
    return out;
  };

  /** 当前 surface 的完整消息列表（含 system/assistant/tool），只用于容量分词。 */
  const readSurfaceChatMessages = (agent: unknown): ChatMessage[] => {
    const nodes = readSurfaceNodes(agent);
    const projected = readSurfaceMessages(agent);
    const out: ChatMessage[] = [];
    for (const seq of nodes) {
      const message = projected.get(seq);
      if (!message) continue;
      const chat = toChat(message);
      if (chat) out.push(chat);
    }
    return out;
  };
  /** 把账本里第 index 条（0-based）消息映射到 surface SessionSeq。 */
  const mapLedgerRowToSurfaceSeq = (
    row: { content: string; sourceMessageId?: string | null },
    index: number,
    nodes: number[],
    projected: Map<number, Record<string, unknown>>,
    ledgerCount: number,
  ): number | null => {
    const nodeSet = new Set(nodes);
    const sourceId = row.sourceMessageId ?? null;
    if (sourceId) {
      for (const [seq, message] of projected) {
        if (!nodeSet.has(seq)) continue;
        const msgId = typeof message.id === "string" ? message.id : null;
        const callId =
          message.source && typeof message.source === "object"
            ? (message.source as { callId?: unknown }).callId
            : undefined;
        if (msgId === sourceId || String(callId ?? "") === sourceId) return seq;
      }
    }
    // 内容兜底：user 消息在账本里是 content blocks 的 JSON 序列化。
    for (const [seq, message] of projected) {
      if (!nodeSet.has(seq)) continue;
      const content = message.content;
      const text = typeof content === "string" ? content : JSON.stringify(content ?? "");
      if (text === row.content) return seq;
    }
    // 没有 projectedMessages 的宿主（测试替身）才允许按数量对齐的下标映射。
    if (ledgerCount === nodes.length - 1 && index + 1 < nodes.length) return nodes[index + 1]!;
    return null;
  };

  /** 把插件摘要交给 DSH compaction 落盘（真正改写历史）。 */
  const submitCompaction = async (
    startSeq: number,
    endSeq: number,
    /** null = 让宿主用真实 LLM 生成摘要（插件只记账） */
    summaryText: string | null,
    agent: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const engine = compactionCtx?.compaction;
    if (!engine || typeof engine.compactRegion !== "function") {
      log.warn("DSH", "宿主未提供 compaction.compactRegion，跳过历史改写");
      return null;
    }
    // 插件侧是 1-based 位置；DSH 要的是 surface 上真实 SessionSeq。
    // 不能按数组下标映射：assistant 消息不在 payload.messages 里，账本与
    // surface 节点数天然不同。必须按宿主消息 id / tool callId / 内容对齐。
    const nodes = readSurfaceNodes(agent);
    if (nodes.length < 3) {
      // surface 还没长到可映射的形状（典型：本进程的第一步）：直接跳过。
      // 绝不能拿插件侧序号去调宿主 —— 那会报 "start seq 1 not found in surface"。
      log.info("DSH", "surface 尚未就绪，跳过本次历史改写", { nodes: nodes.length });
      return null;
    }
    const sid = resolveSessionId(agent as { id?: string });
    const ledgerRows = await store.getMessages(sid);
    if (startSeq < 1 || endSeq < startSeq || endSeq > ledgerRows.length) {
      log.warn("DSH", "请求的账本区间越界，拒绝改写历史", {
        requested: [startSeq, endSeq],
        ledgerMessages: ledgerRows.length,
      });
      return null;
    }
    const projected = readSurfaceMessages(agent);
    const startRow = (await store.getMessageByRef(sid, "m" + startSeq)) ?? ledgerRows[startSeq - 1]!;
    const endRow = (await store.getMessageByRef(sid, "m" + endSeq)) ?? ledgerRows[endSeq - 1]!;
    const dshStart = mapLedgerRowToSurfaceSeq(startRow, startSeq - 1, nodes, projected, ledgerRows.length);
    const dshEnd = mapLedgerRowToSurfaceSeq(endRow, endSeq - 1, nodes, projected, ledgerRows.length);
    const startIdx = dshStart === null ? -1 : nodes.indexOf(dshStart);
    const endIdx = dshEnd === null ? -1 : nodes.indexOf(dshEnd);
    if (startIdx <= 0 || endIdx < startIdx || endIdx >= nodes.length - 1) {
      const drift = detectSurfaceDrift(ledgerRows.length, nodes.length);
      log.warn("DSH", "账本与 surface 无法按消息身份对齐，拒绝改写历史", {
        ledgerMessages: ledgerRows.length,
        surfaceNodes: nodes.length,
        projectedMessages: projected.size,
        requested: [startSeq, endSeq],
        startSourceId: startRow.sourceMessageId ?? null,
        endSourceId: endRow.sourceMessageId ?? null,
        phantom: drift.phantom,
        missing: drift.missing,
        hint: "按 sourceMessageId / tool callId / 内容找不到对应 surface 节点；绝不能退回下标猜测",
      });
      return null;
    }
    log.info("DSH", "surface 映射", {
      nodes: nodes.length,
      ledgerMessages: ledgerRows.length,
      projectedMessages: projected.size,
      requested: [startSeq, endSeq],
      mapped: [dshStart, dshEnd],
      indexes: [startIdx, endIdx],
      startSourceId: startRow.sourceMessageId ?? null,
      endSourceId: endRow.sourceMessageId ?? null,
    });
    const holder = engine as { __clipLedgerPendingSummary?: unknown };
    const setSummary = () => {
      if (summaryText) {
        holder.__clipLedgerPendingSummary = [{ type: "text", text: summaryText }];
      } else {
        // null ⇒ 清掉插件摘要，明确走宿主自己的 summarize（真实 LLM）
        holder.__clipLedgerPendingSummary = undefined;
        pendingSummary = null;
        expectHostSummary = true;
      }
    };

    if (summaryText) log.info("DSH", "submitCompaction 使用插件摘要", { chars: summaryText.length });
    else log.info("DSH", "submitCompaction 要求宿主生成摘要（真实 LLM）");

    // 只允许从请求终点向前找 balanced boundary。
    // 绝不向后扩：那会改写插件没有记账的消息，账本与宿主立刻失真。
    const endCandidates: number[] = [];
    for (let i = endIdx; i >= Math.max(1, startIdx); i--) endCandidates.push(nodes[i]!);

    let lastError: unknown = null;
    for (const endSeq of endCandidates) {
      setSummary();
      const t0 = performance.now();
      try {
        const res = (await engine.compactRegion(dshStart!, endSeq, agent, signal)) as {
          compactionId?: string;
          shadowedSeqs?: number[];
          summary?: unknown[];
        } | null;
        // 报"实际落盘的摘要长度"：宿主生成摘要时 summaryText 是 null，
        // 只报它会把真实长度记成 0（曾经误导过一次排查）。
        const actualSummaryChars = summaryTextFromBlocks(res?.summary).length;
        log.info("DSH", "DSH compaction 完成（历史已改写）", {
          compactionId: res?.compactionId,
          shadowed: res?.shadowedSeqs?.length,
          summaryBlocks: res?.summary?.length,
          summaryChars: actualSummaryChars,
          summarySource: summaryText ? "plugin" : "host",
          ms: (performance.now() - t0).toFixed(1),
        });
        return res;
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("not smaller than the shadowed content")) {
          // 宿主自己的收益检查：摘要不比原文短就拒绝。属于"区间太小，不值得压"，
          // 不是故障，按跳过处理，不要打成 ERROR。
          log.info("DSH", "区间太小：宿主拒绝改写（摘要不比原文短），本次跳过", { endSeq });
          return null;
        }
        if (!msg.includes("balanced boundary")) break;
        log.debug("DSH", "边界不平衡，缩短后重试", { endSeq, msg: msg.slice(0, 120) });
      }
    }
    log.error("DSH", "DSH compaction 失败", {
      error: lastError instanceof Error ? lastError.message : String(lastError),
    });
    return null;
  };

  /**
   * 自动压缩（DSH 版路径 B）：先让宿主用真实 LLM 生成摘要并改写 surface，
   * 成功后再把同一份摘要写进账本。
   *
   * 顺序是刻意的：surface 改写失败就不记账，避免账本声称"已压缩"而实际没压。
   * 摘要来自宿主 summarize（真实 LLM），不是占位文本——占位摘要会丢信息。
   */
  const autoCompactViaHost = async (
    sessionId: string,
    gate: string,
    messages: ChatMessage[],
    agent: unknown,
  ): Promise<void> => {
    if (gate !== "nudge_compact" && gate !== "nudge_rebase") {
      log.debug("DSH", "auto-compact 跳过（该 gate 只提示模型，不自动改写）", { gate });
      return;
    }
    const isRebase = gate === "nudge_rebase";
    const range = isRebase
      ? await orchestrator.getRebaseRange(sessionId, messages)
      : await orchestrator.getCompactRange(sessionId, messages);
    if (!range) {
      log.warn("DSH", "auto-compact: 无可压缩区间", { gate });
      return;
    }
    // surface 还没长到能映射（本进程第一步、或宿主尚未提交消息）：跳过，
    // 这不是失败，别打 WARN 也别记账。
    const nodes = readSurfaceNodes(agent);
    if (nodes.length < 3) {
      log.info("DSH", "auto-compact 跳过：surface 尚未就绪", { gate, nodes: nodes.length });
      return;
    }
    const res = (await submitCompaction(range.startSeq, range.endSeq, null, agent)) as
      | { summary?: unknown }
      | null;
    if (!res) {
      log.warn("DSH", "auto-compact: 宿主历史改写失败，账本保持不变", {
        gate,
        range: [`m${range.startSeq}`, `m${range.endSeq}`],
      });
      return;
    }
    const hostSummary = summaryTextFromBlocks(res.summary);
    if (!hostSummary) {
      log.warn("DSH", "auto-compact: 宿主未返回可用摘要，账本不写入（下轮 ingest 对齐）", {
        gate,
        range: [`m${range.startSeq}`, `m${range.endSeq}`],
        summaryBlocks: Array.isArray(res.summary) ? res.summary.length : 0,
      });
      return;
    }
    // 收益自检：宿主摘要也有可能比被覆盖的原文还长（区间太小时很常见）。
    // 这种情况不阻止写入（surface 已经改了），但必须在日志里留证据。
    const rawTokens = range.tokens ?? 0;
    const session = await store.getSession(sessionId);
    const summaryTokens = engine.countTokens(session?.modelId ?? options.modelId ?? "deepseek-chat", hostSummary);
    if (rawTokens > 0 && summaryTokens >= rawTokens) {
      log.warn("DSH", "auto-compact: 摘要不比覆盖原文短，这次压缩没有收益", {
        gate,
        range: [`m${range.startSeq}`, `m${range.endSeq}`],
        rawTokens,
        summaryTokens,
      });
    }
    const segments = [
      {
        range: { start: `m${range.startSeq}`, end: `m${range.endSeq}` },
        summary: hostSummary,
      },
    ];
    const written = isRebase
      ? await orchestrator.executeRebase(sessionId, segments)
      : await orchestrator.executeCompact(sessionId, segments);
    metrics.autoCompactions += 1;
    metrics.compactions += 1;
    log.info("DSH", "auto-compact 完成（宿主摘要 + 账本记账）", {
      gate,
      range: [`m${range.startSeq}`, `m${range.endSeq}`],
      refs: written.checkpoint_refs,
      summaryChars: hostSummary.length,
      rawTokens,
      summaryTokens,
      tokensReclaimed: written.tokens_reclaimed,
    });
  };

  // ========== 工具注册 ==========
  const registerAllTools = (ctx: HostLike): void => {
    toolsCtx = ctx;
    if (!ctx.tools || typeof ctx.tools.register !== "function") {
      log.warn("DSH", "宿主未提供 tools 服务，跳过工具注册");
      return;
    }
    for (const def of toolDefinitions()) {
      const dispose = ctx.tools.register({
        name: def.name,
        description: def.description,
        parameters: def.parameters,
        // DSH ToolsService 的 register() 强制要求 output { schema, render }。
        // 只给 schema 会被 register() 直接抛 TypeError；插件加载器吞掉后，
        // 模型侧就一个 ctx_* 工具都看不到（已用真实 headless 复现）。
        output: {
          schema: { type: "object" },
          render: (_args: unknown, value: unknown) => [
            { type: "text", text: JSON.stringify(value) },
          ],
        },
        execute: async (args: unknown, exec: { signal?: AbortSignal & { agent?: unknown } }) => {
          const sid = resolveSessionId();
          const needsDsCompaction =
            def.name === "ctx_compact" || def.name === "ctx_rebase" || def.name === "ctx_clip";
          const segs = (args as { segments?: Array<{ ref?: string; range?: { start?: string; end?: string }; summary?: string }> })?.segments ?? [];
          let summaryText = segs.map((x) => x.summary ?? "").filter(Boolean).join("\n\n");
          let startSeq: number | null = null;
          let endSeq: number | null = null;

          if (def.name === "ctx_clip") {
            const plan = await orchestrator.getPendingClipPlan(sid);
            if (!plan) {
              return { status: "error", code: "no_pending_plan", message: "没有待写的剪报版面。" };
            }
            const planRefs = plan.segments.map((s) => s.ref);
            const gotRefs = segs.map((x) => x.ref ?? "");
            if (new Set(gotRefs).size !== gotRefs.length) {
              return { status: "error", code: "plan_mismatch", message: "剪报 ref 重复。" };
            }
            const missing = planRefs.filter((r) => !gotRefs.includes(r));
            const extra = gotRefs.filter((r) => !planRefs.includes(r));
            if (missing.length > 0 || extra.length > 0) {
              return {
                status: "error",
                code: missing.length > 0 ? "incomplete_coverage" : "plan_mismatch",
                message: `剪报 ref 与插件版面不一致（缺 ${missing.join(",") || "无"}，多 ${extra.join(",") || "无"}）。`,
              };
            }
            const ordered = plan.segments.map((seg) => {
              const item = segs.find((x) => x.ref === seg.ref);
              return { seg, summary: item?.summary ?? "" };
            });
            if (ordered.some((x) => !x.summary.trim())) {
              return { status: "error", code: "plan_mismatch", message: "每格剪报都必须写字，不能留空。" };
            }
            summaryText = ordered.map((x) => x.summary).join("\n\n");
            startSeq = plan.segments[0]?.startSeq ?? null;
            endSeq = plan.segments[plan.segments.length - 1]?.endSeq ?? null;
          } else {
            const seqs = segs
              .flatMap((x) => [x.range?.start, x.range?.end])
              .map((r) => Number(String(r ?? "").replace(/^m/, "")))
              .filter((n) => Number.isFinite(n) && n > 0);
            if (seqs.length >= 2) {
              startSeq = Math.min(seqs[0]!, seqs[seqs.length - 1]!);
              endSeq = Math.max(seqs[0]!, seqs[seqs.length - 1]!);
            }
          }

          // 顺序必须是"宿主先落盘，账本后记账"。
          // 反过来会出现：插件说压缩成功、模型看到 seg1，但 DSH surface 没改，
          // 下一轮仍然带着全文。失败时也必须不写账本，让模型下一轮重试。
          if (needsDsCompaction && summaryText && startSeq !== null && endSeq !== null) {
            const agent = (exec as unknown as { agent?: unknown })?.agent ?? lastAgent;
            const hostResult = await safe("dsh/compactRegion", () =>
              submitCompaction(startSeq!, endSeq!, summaryText, agent, exec?.signal),
            );
            if (!hostResult) {
              return {
                status: "error",
                code: "host_compaction_failed",
                message: "宿主未改写历史，本次没有记账；下一轮会重试。",
              };
            }
          }

          const result = await orchestrator.onToolResult(
            sid,
            def.name,
            args ?? {},
            { siblingToolCalls: 0 },
          );
          const parsed = JSON.parse(result) as { status?: string };
          if (parsed.status === "ok") metrics.compactions += 1;
          if (exec?.signal?.aborted) return { status: "cancelled" };
          return parsed;
        },
      });
      if (typeof dispose !== "function") {
        log.warn("DSH", `工具注册未返回 disposer: ${def.name}`);
      }
    }
    log.info("DSH", "工具已注册", { tools: toolDefinitions().map((t) => t.name) });
    // 关键可观测性：register() 成功 ≠ 模型看得到。这里读一次模型侧的 schema 目录。
    try {
      const schemas = (ctx.tools as { schemas?: () => unknown }).schemas?.();
      const names = Array.isArray(schemas)
        ? schemas.map((x) => String((x as { name?: string })?.name ?? "")).filter(Boolean)
        : null;
      log.info("DSH", "模型可见工具目录", {
        count: names?.length ?? null,
        hasCtxTools: names ? names.filter((n) => n.startsWith("ctx_")) : null,
      });
    } catch (err) {
      log.warn("DSH", "读取 tools.schemas() 失败", { error: String(err) });
    }
  };

  // ========== agent/pre-step ==========
  host.on("agent/pre-step", async (payload: any, next: () => Promise<unknown>) => {
    const sid = resolveSessionId(payload?.agent);
    lastAgent = payload?.agent ?? lastAgent;
    const incomingRaw: unknown[] = Array.isArray(payload?.messages) ? payload.messages : [];
    const incoming = incomingRaw.map(toChat).filter((m): m is ChatMessage => m !== null);
    for (const m of incomingRaw) {
      const rec = m as Record<string, unknown> | null;
      if (rec && typeof rec === "object" && rec.role === "user") lastHostUserTemplate = rec;
    }

    const decision = await safe("agent/pre-step", async () => {
      await ingest(sid, incoming);

      // 上一轮排队的压缩：此时 surface 已有已提交节点
      if (pendingCompactionRequest && pendingCompactionRequest.sessionId === sid) {
        const req = pendingCompactionRequest;
        const nodes = readSurfaceNodes(req.agent);
        if (nodes.length >= 2) {
          pendingCompactionRequest = null;
          await safe("dsh/deferred-compact", () =>
            submitCompaction(req.startSeq, req.endSeq, req.summary, req.agent),
          );
        } else {
          log.info("DSH", "延迟压缩：surface 仍无节点，继续等待", { nodeCount: nodes.length });
        }
      }

      const all = await history(sid);
      const maxTokens =
        typeof payload?.maxTokens === "number" ? payload.maxTokens : CONFIG.protection.visibleOutputFloor;
      // 容量必须按宿主 surface 的完整消息走 native 分词；账本只用于剪报区间。
      const surfaceMessages = readSurfaceChatMessages(payload?.agent);
      const result = await orchestrator.onBeforeLLM(
        sid,
        all,
        maxTokens,
        surfaceMessages.length > 0 ? surfaceMessages : undefined,
      );
      metrics.rounds += 1;
      metrics.lastGate = String(orchestrator.getLastGate(sid)?.action ?? "none");
      metrics.lastTotalTokens = Number(orchestrator.getLastGate(sid)?.totalTokens ?? 0);

      // 每个会话第一次 pre-step 时确认一次"模型可见工具目录"：
      // register() 成功 ≠ 模型看得到，必须在运行期读一次 schema 目录。
      if (!schemasProbed) {
        schemasProbed = true;
        try {
          const probe = (toolsCtx as { tools?: { schemas?: () => unknown } } | null)?.tools;
          const schemas = probe?.schemas?.();
          const names = Array.isArray(schemas)
            ? schemas.map((x) => String((x as { name?: string })?.name ?? "")).filter(Boolean)
            : null;
          log.info("DSH", "模型可见工具目录", {
            count: names?.length ?? null,
            ctxTools: names ? names.filter((n) => n.startsWith("ctx_")) : null,
          });
        } catch (err) {
          log.warn("DSH", "读取 tools.schemas() 失败", { error: String(err) });
        }
      }
      log.info("DSH", "pre-step", {
        sessionId: sid,
        turn: payload?.turn,
        step: payload?.step,
        incoming: incoming.length,
        history: all.length,
        gate: metrics.lastGate,
        totalTokens: metrics.lastTotalTokens,
        nudge: result.nudgeInjected,
        rejected: result.rejected,
      });

      if (result.rejected) {
        metrics.rejects += 1;
        return { kind: "reject" };
      }
      if (result.nudgeInjected) {
        metrics.nudges += 1;
        // 路径 A 的真正落地：把 nudge 作为一条**宿主合法**的用户消息注入本轮请求。
        // 不能凭空造 UserMessage（缺 source.kind 会让宿主读 undefined.kind 崩溃），
        // 所以克隆宿主已有的 user 消息、只替换 content —— 形状由宿主自己保证。
        const nudgeText = orchestrator.getPendingNudge(sid)?.message?.content;
        // 两条路径互斥：开着自动压缩（路径 B，宿主真实摘要）时不再注入 nudge，
        // 否则注入会先 return，把自动压缩整条路挡死（曾经的坑）。
        const autoCompactOn = process.env.CLIP_LEDGER_AUTO_COMPACT === "1";
        const injectEnabled = process.env.CLIP_LEDGER_INJECT_NUDGE !== "0" && !autoCompactOn;
        const template =
          [...incomingRaw]
            .reverse()
            .find((m: any) => m && typeof m === "object" && m.role === "user") ??
          lastHostUserTemplate;
        if (injectEnabled && nudgeText && template) {
          const injected: any = {
            ...(template as Record<string, unknown>),
            id: `${String((template as any).id ?? "nudge")}#cl-nudge-${++nudgeSeq}`,
            content:
              typeof (template as any).content === "string"
                ? nudgeText
                : [{ type: "text", text: nudgeText }],
            clipLedgerNudge: true,
          };
          metrics.injected += 1;
          log.info("DSH", "nudge 已注入本轮请求", {
            sessionId: sid,
            gate: metrics.lastGate,
            chars: nudgeText.length,
            messages: incomingRaw.length + 1,
          });
          return { kind: "enter", messages: [...incomingRaw, injected] };
        }
        log.warn("DSH", "nudge 无法注入（缺少宿主 user 消息可克隆），仅记录", {
          sessionId: sid,
          gate: metrics.lastGate,
          injectEnabled,
        });
        if (process.env.CLIP_LEDGER_AUTO_COMPACT === "1") {
          await safe("dsh/auto-compact", () => autoCompactViaHost(sid, String(metrics.lastGate), all, payload?.agent));
        }
      }
      return next();
    });
    // safe() 捕获异常时返回 undefined；waterfall 必须拿到合法决策
    return decision ?? next();
  });

  // ========== tools/result（只观测） ==========
  host.on("tools/result", async (exec: any, result: any) => {
    await safe("tools/result", async () => {
      const name = String(exec?.name ?? exec?.tool ?? "unknown");
      if (name.startsWith("ctx_")) return;
      const sid = resolveSessionId(exec?.agent);
      const value = result?.value ?? result;
      await store.appendMessage(
        sid,
        "tool",
        JSON.stringify(value),
        { toolName: name },
        typeof exec?.callId === "string" ? exec.callId : null,
      );
      log.debug("DSH", "tool result 已记录", { sessionId: sid, tool: name });
    });
  });

  // ========== 会话生命周期 ==========
  host.on("session/created", async (payload: any) => {
    await safe("session/created", async () => {
      const sid = resolveSessionId(payload?.agent ?? payload);
      await store.getOrCreateSession(sid, options.modelId ?? "deepseek-chat");
      log.info("DSH", "会话已登记", { sessionId: sid });
    });
  });

  host.on("session/disposed", async (payload: any) => {
    await safe("session/disposed", async () => {
      const sid = resolveSessionId(payload?.agent ?? payload);
      await store.updateSessionStatus(sid, "archived");
      log.info("DSH", "会话已归档", { sessionId: sid });
    });
  });

  // ========== 依赖注入：tools 就绪后注册 ==========
  host.inject(["tools"], (ctx) => {
    registerAllTools(ctx);
  });

  // 注入不可变的系统提示段（I1：字节稳定，不含任何动态值）
  host.on("system-prompt/assemble", async (_presentation: any, _context: unknown, next: () => Promise<any>) => {
    return safe("dsh/system-prompt", async () => {
      const base = await next();
      const out = appendSystemSection(base, CLIP_LEDGER_SYSTEM_SECTION);
      log.info("DSH", "系统提示已注入 ContextClipLedger 段", {
        sections: out.sections.length,
        chars: CLIP_LEDGER_SYSTEM_SECTION.length,
      });
      return out;
    }).then((r) => r ?? next());
  });

  host.inject(["compaction"], (ctx) => {
    compactionCtx = ctx;
    const engine = ctx.compaction;
    if (!engine || typeof engine.summarize !== "function") {
      log.warn("DSH", "compaction.summarize 不可用，历史改写将退回宿主默认摘要");
      return;
    }
    if ((engine as { __clipLedgerPatched?: boolean }).__clipLedgerPatched) return;
    const origin = engine.summarize.bind(engine);
    engine.summarize = async (input: unknown, agent: unknown, signal?: AbortSignal) => {
      const holder = engine as { __clipLedgerPendingSummary?: Array<{ type: "text"; text: string }> };
      const blocks = holder.__clipLedgerPendingSummary ?? pendingSummary;
      log.info("DSH", "summarize 被调用", { hasBlocks: !!blocks });
      holder.__clipLedgerPendingSummary = undefined;
      pendingSummary = null;
      if (blocks && blocks.length > 0) {
        log.info("DSH", "compaction.summarize 使用插件摘要", {
          blocks: blocks.length,
          chars: blocks.reduce((n, b) => n + b.text.length, 0),
        });
        return { summary: blocks, provider: "context-clip-ledger", model: "plugin-supplied" };
      }
      if (expectHostSummary) {
        // 插件主动不提供摘要 ⇒ 让宿主用真实 LLM 生成（自动压缩的主路径）
        expectHostSummary = false;
        log.info("DSH", "宿主为插件压缩生成摘要（真实 LLM）");
        return origin(input, agent, signal);
      }
      // 没有插件摘要、也不是插件请求 ⇒ 宿主自己在压缩：账本与 surface 会双写，
      // 属于架构级冲突，必须让它在日志里可见（生产排查的第一现场）。
      metrics.hostCompactions += 1;
      log.warn("DSH", "宿主自行发起压缩（非插件触发）", {
        count: metrics.hostCompactions,
        hint: "宿主 compaction 与账本压缩同时生效会双写；建议关掉宿主自动压缩，只留插件自动压缩",
      });
      return origin(input, agent, signal);
    };
    (engine as { __clipLedgerPatched?: boolean }).__clipLedgerPatched = true;
    log.info("DSH", "已接管 compaction.summarize（插件摘要优先）");
  });

  if (host.provide) host.provide("clipLedger", orchestrator);

  const fixed = Boolean(defaultSessionId);
  log.info("DSH", "插件启动完成", {
    dbPath,
    fixedSessionId: fixed,
    sessionId: defaultSessionId || "(per-agent)",
    node: process.version,
    config: {
      baseMark: CONFIG.compaction.baseMark,
      compactAt: CONFIG.thresholds.compact.percent,
      ceiling: CONFIG.thresholds.clip.percent,
      protectedRounds: CONFIG.protection.recentRounds,
      minGrowth: CONFIG.compaction.minGrowth,
    },
  });
  if (!fixed) {
    log.warn("DSH", "未固定 sessionId：每个 agent 会各自成会话；headless 复测请设 CLIP_LEDGER_SESSION_ID");
  }

  return {
    orchestrator,
    store,
    engine,
    sessionId: defaultSessionId || "dsh:headless",
    resolveSessionId,
    metrics: () => ({ ...metrics }),
    logFile: () => log.logFile(),
    submitCompaction: (startSeq: number, endSeq: number, summaryText: string | null, agent?: unknown, signal?: AbortSignal) =>
      submitCompaction(startSeq, endSeq, summaryText, agent ?? lastAgent, signal),
    dispose: () => store.close(),
  };
}

/** 把 CONFIG 映射成 Rust EngineConfig JSON（字段 snake_case）。 */
export function buildEngineConfigJson(): string {
  const t = CONFIG.thresholds;
  return JSON.stringify({
    compact_threshold: t.compact.absolute,
    clip_threshold: t.clip.absolute,
    rebase_threshold: t.rebase.absolute,
    force_threshold: t.force.absolute,
    reject_threshold: t.reject.absolute,
    protected_recent_rounds: CONFIG.protection.recentRounds,
    visible_output_floor: CONFIG.protection.visibleOutputFloor,
    tokenizer_version: CONFIG.tokenizer.version,
    cp_granularity: CONFIG.compaction.granularity,
    max_clip_rounds: CONFIG.compaction.maxClipRounds,
  });
}









