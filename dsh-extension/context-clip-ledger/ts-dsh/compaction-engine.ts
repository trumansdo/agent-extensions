// ts-dsh/compaction-engine.ts —— DSH 唯一 compaction backend（继承抽象 CompactionEngine）
//
// 官方注入门：class extends CompactionEngine -> super(ctx) 注册为 ctx.compaction。
// 不再 monkey-patch summarize，也不再加载 compaction-basic（composition 里禁用）。
//
// 六契约由本类自扛：
//   ① 持久锁：compaction/start…end 日志 bracket；sessionData fold 是同步快路径，崩溃/重启自动恢复。
//   ② turn 包裹：自动/工具路径使用当前 open turn；/compact 走 runMaintenance 写 turn:null。
//   ③ 失败恰好一次 close：start 之后任何失败补一条带 error 的 compaction/end。
//   ④ token 计量：全部来自 ctx.tokenMeter.measure()；shadowedTokenCount 取 heuristicTokens 之和。
//   ⑤ 边界/收益：tool pairing 平衡、排除 system 头、摘要必须比被影子更小。
//   ⑥ 紧邻替换：compaction/summary 紧接 user/message(replace, compactCheckpointSource)。
//
// 模型可见文本一律剪报语言；代码/日志/事件里才保留 ledger/epoch/compaction 等词。

import { randomUUID } from "node:crypto";
import { Service } from "@deepseek-ai/cordis";
import type { Context } from "@deepseek-ai/cordis";
import {
  CompactionEngine,
  CompactionId,
  ManualCompactionError,
  compactCheckpointSource,
  toolPairingBalancedAfter,
  toolPairingBalancedBefore,
  type CompactionAgentContext,
  type CompactionResult,
  type CompactionTrigger,
  type ManualCompactAgentContext,
} from "@deepseek-ai/dsh-compaction";
import type { Agent, PreStepDecision } from "@deepseek-ai/dsh-agent";
import {
  CONTEXT_WINDOW_EXCEEDED_CODE,
  createUserMessage,
  errorChain,
} from "@deepseek-ai/dsh-llm";
import type { ContentBlock, LlmResolvedModelInfo } from "@deepseek-ai/dsh-llm";
import { SessionSeq } from "@deepseek-ai/dsh-session";
import type { Session, UserMessage } from "@deepseek-ai/dsh-session";
import type {} from "@deepseek-ai/dsh-session-data";
import type {} from "@deepseek-ai/dsh-system-prompt";
import type {} from "@deepseek-ai/dsh-tools";
import {
  CONFIG,
  assertConfigInvariants,
  buildEngineConfigJson,
  envNumber,
} from "../ts-core/config.ts";
import type { ClipLedgerEngine } from "../ts-core/engine.ts";
import { getLogger } from "../ts-core/logger.ts";
import { loadNativeEngine } from "../ts-core/native.ts";
import { MESSAGE_OVERHEAD_TOKENS } from "../ts-core/token-count.ts";
import { CLIP_LEDGER_SECTION_NAME, CLIP_LEDGER_SYSTEM_SECTION } from "../ts-core/system-prompt.ts";
import { frameCheckpointContent } from "../ts-core/checkpoint-frame.ts";
import {
  RangeValidationError,
  appendProjectedNodes,
  modelRef,
  parseModelRef,
  planClipLayout,
  protectedStartPosition,
  rangeLabel,
  selectRawRange,
  selectRebaseRange,
  validateClipReply,
  validateSegmentCoverage,
  type ClipKind,
  type ClipPlan,
  type IncomingNodeProjection,
  type IndexedRange,
  type RequestedSegment,
  type SurfaceSnapshot,
} from "../ts-core/surface-plan.ts";
import {
  computeFloorTokens,
  decideGate,
  resolveGatePolicy,
  type GateDecision,
  type GatePolicy,
} from "../ts-core/gate.ts";
import {
  buildArchivedPages,
  recallArchivedContent,
  searchArchivedPages,
} from "./archive.ts";
import {
  NUDGE_SOURCE_KIND,
  extractiveMessagesForSeqs,
  readSurfaceSnapshot,
  textOfContent,
  type SessionRouteInfo,
  type SnapshotRead,
} from "./surface.ts";
import {
  readClipLedgerState,
  registerClipLedgerState,
  isEpochCompactLocked,
  type ClipLedgerState,
} from "./state.ts";
import { buildDshTools, type ClipToolExecutor } from "./tools.ts";

declare module "@deepseek-ai/dsh-llm" {
  interface MessageSourceMap {
    "plugin:context-clip-ledger": { kind: "plugin:context-clip-ledger" };
  }
}

export interface ClipLedgerConfig {
  logDir?: string;
  protectedRounds?: number;
  minGrowthTokens?: number;
  clipGranularityTokens?: number;
  minSegmentTokens?: number;
  maxClipRounds?: number;
  contextWindow?: number;
  reasoningReserveTokens?: number;
  modelId?: string;
}

interface EngineOptions {
  readonly protectedRounds: number;
  readonly minGrowth: number;
  readonly granularity: number;
  readonly minSegmentTokens: number;
  readonly maxClipRounds: number;
  readonly reasoningReserve: number;
  readonly contextWindow: number | null;
  readonly fallbackModelId: string;
}

interface SessionTrack {
  turn: number | null;
  forceAttempted: boolean;
  lastClipTotal: number;
  nudgedTurn: number | null;
}

interface ReadView {
  readonly route: SessionRouteInfo;
  readonly state: ClipLedgerState;
  readonly read: SnapshotRead;
  readonly policy: GatePolicy;
  readonly rawRange: IndexedRange | null;
  readonly rebaseRange: IndexedRange | null;
  readonly clipPlan: ClipPlan | null;
}

interface GateView extends ReadView {
  readonly gate: GateDecision;
  readonly planningSnapshot: SurfaceSnapshot;
  readonly effectiveTotal: number;
  readonly effectiveFloor: number;
}

interface PreStepPayloadLike {
  readonly messages: readonly UserMessage[];
  readonly turn: number;
  readonly step: number;
  readonly signal: AbortSignal;
  readonly modelSelection: Readonly<{ provider: string; model: string }>;
}

interface AutoCompactArgs {
  readonly session: Session;
  readonly agent: CompactionAgentContext;
  readonly read: SnapshotRead;
  readonly route: SessionRouteInfo;
  readonly range: IndexedRange;
  readonly kind: "force" | "compact";
  readonly ref: string;
  readonly targetTokens: number;
  readonly turnMode: "current" | "standalone";
  readonly sourceCommandId?: Parameters<CompactionEngine["compactNow"]>[2];
  readonly signal?: AbortSignal;
  readonly flush?: () => Promise<void>;
}

interface ReplaceRegionArgs {
  readonly session: Session;
  readonly startSeq: SessionSeq;
  readonly endSeq: SessionSeq;
  readonly ref: string;
  readonly kind: ClipKind;
  readonly summaryText: string;
  readonly agent: CompactionAgentContext;
  readonly signal?: AbortSignal;
  readonly turnMode: "current" | "standalone";
  readonly sourceCommandId?: Parameters<CompactionEngine["compactNow"]>[2];
  readonly summaryProvider: string;
  readonly summaryModel: string;
  readonly flush?: () => Promise<void>;
}

interface RawSummaryBlock {
  readonly type: "text";
  readonly text: string;
}

function resolveEngineOptions(config: ClipLedgerConfig): EngineOptions {
  const protectedRaw = envNumber("CLIP_LEDGER_PROTECTED_ROUNDS") ?? config.protectedRounds ?? CONFIG.protection.recentRounds;
  const minGrowthRaw = envNumber("CLIP_LEDGER_MIN_GROWTH") ?? config.minGrowthTokens ?? CONFIG.compaction.minGrowth;
  const granularityRaw = envNumber("CLIP_LEDGER_GRANULARITY") ?? config.clipGranularityTokens ?? CONFIG.compaction.granularity;
  const minSegmentRaw =
    envNumber("CLIP_LEDGER_MIN_SEGMENT_TOKENS") ??
    config.minSegmentTokens ??
    CONFIG.compaction.minSegmentTokens;
  const maxClipRoundsRaw =
    envNumber("CLIP_LEDGER_MAX_CLIP_ROUNDS") ??
    config.maxClipRounds ??
    CONFIG.compaction.maxClipRounds;
  const reserveRaw = envNumber("CLIP_LEDGER_REASONING_RESERVE") ?? config.reasoningReserveTokens ?? CONFIG.protection.reasoningReserve;
  const windowRaw = envNumber("CLIP_LEDGER_WINDOW") ?? config.contextWindow ?? null;
  return {
    protectedRounds: Math.max(1, Math.floor(protectedRaw)),
    minGrowth: Math.max(1, Math.floor(minGrowthRaw)),
    granularity: Math.max(1, Math.floor(granularityRaw)),
    minSegmentTokens: Math.max(1, Math.floor(minSegmentRaw)),
    maxClipRounds: Math.max(1, Math.floor(maxClipRoundsRaw)),
    reasoningReserve: Math.max(0, Math.floor(reserveRaw)),
    contextWindow: windowRaw !== null && windowRaw > 0 ? Math.floor(windowRaw) : null,
    fallbackModelId: config.modelId ?? "deepseek-chat",
  };
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause;
    return cause instanceof Error ? error.message + " | cause: " + cause.message : error.message;
  }
  return String(error);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function sumRangeTokens(snapshot: SurfaceSnapshot, range: IndexedRange): number {
  let total = 0;
  for (let i = range.startIdx; i <= range.endIdx; i += 1) {
    total += Math.max(0, snapshot.nodes[i]?.tokens ?? 0);
  }
  return total;
}

function parseRequestedSegments(args: unknown): RequestedSegment[] {
  const record = asRecord(args);
  if (!Array.isArray(record.segments)) {
    throw new RangeValidationError("invalid_range", "没有给出要剪的格子");
  }
  return record.segments.map((item) => {
    const seg = asRecord(item);
    const range = asRecord(seg.range);
    const startSeq = parseModelRef(range.start);
    const endSeq = parseModelRef(range.end);
    if (startSeq === null || endSeq === null) {
      throw new RangeValidationError("invalid_range", "范围必须写成 m编号（如 m12）");
    }
    return {
      startSeq,
      endSeq,
      summary: typeof seg.summary === "string" ? seg.summary : "",
    };
  });
}

export class ClipLedgerCompactionEngine extends CompactionEngine implements ClipToolExecutor {
  static inject = ["llm", "tokenMeter", "sessions", "sessionData", "systemPrompt"];

  private readonly native: ClipLedgerEngine;
  private readonly log = getLogger();
  private readonly options: EngineOptions;
  private readonly tracks = new WeakMap<Session, SessionTrack>();
  private readonly modelInfoCache = new Map<string, LlmResolvedModelInfo | null>();
  private readonly overflowRetries = new WeakMap<Session, number>();

  constructor(ctx: Context, config: ClipLedgerConfig = {}) {
    super(ctx);
    assertConfigInvariants();
    this.native = loadNativeEngine(buildEngineConfigJson());
    this.options = resolveEngineOptions(config);
    registerClipLedgerState(ctx);
  }

  protected async [Service.init](): Promise<void> {
    this.ctx.effect(() =>
      this.ctx.systemPrompt.section({
        name: CLIP_LEDGER_SECTION_NAME,
        order: 4500,
        interpolate: false,
        text: CLIP_LEDGER_SYSTEM_SECTION,
      }),
    );

    this.ctx.inject(["tools"], (toolsCtx) => {
      for (const tool of buildDshTools(this)) {
        toolsCtx.effect(() => toolsCtx.tools.register(tool));
      }
      this.log.info("CompactionEngine", "剪报工具已注册", {
        tools: buildDshTools(this).map((tool) => tool.name),
      });
    });

    this.ctx.on("agent/pre-step", async (payload, next) => {
      if (payload.signal.aborted) return next();
      try {
        const prepared = await this.prepareStep(payload.agent, payload);
        if (prepared.reject) {
          this.log.warn("CompactionEngine", "本步拒绝发送：即使强制收桌后仍超出窗口", {
            sessionId: payload.agent.session.id,
            turn: payload.turn,
            step: payload.step,
          });
          return { kind: "reject" };
        }
      } catch (error) {
        this.log.warn("CompactionEngine", "pre-step 强制体检失败，继续交给宿主", {
          error: errorText(error),
        });
      }
      const decision = await next();
      if (decision.kind === "reject" || payload.signal.aborted) return decision;
      try {
        const nudge = await this.buildNudge(payload.agent, payload, decision);
        if (nudge !== null) {
          this.log.info("CompactionEngine", "剪报版面提示已附到本步输入末尾", {
            sessionId: payload.agent.session.id,
            turn: payload.turn,
            step: payload.step,
          });
          return { ...decision, messages: [...decision.messages, nudge] };
        }
      } catch (error) {
        this.log.warn("CompactionEngine", "构建剪报提示失败，继续原请求", {
          error: errorText(error),
        });
      }
      return decision;
    }, { prepend: true });

    this.ctx.on("agent/request-error", async ({ agent, failure, signal }, next) => {
      if (signal.aborted || failure.code !== CONTEXT_WINDOW_EXCEEDED_CODE) return next();
      const retries = this.overflowRetries.get(agent.session) ?? 0;
      if (retries >= 1) return next();
      try {
        const result = await this.compactIfNeeded(agent, "context-overflow", signal);
        if (result === null) return next();
        this.overflowRetries.set(agent.session, retries + 1);
        this.log.warn("CompactionEngine", "上下文溢出：已强制收桌并请求宿主重试", {
          sessionId: agent.session.id,
          compactionId: result.compactionId,
          shadowed: result.shadowedSeqs.length,
          shadowedTokenCount: result.shadowedTokenCount,
        });
        return { kind: "retry" };
      } catch (error) {
        this.log.warn("CompactionEngine", "上下文溢出恢复失败，保留原始错误", {
          error: errorText(error),
        });
        return next();
      }
    });

    this.ctx.on("agent/status", ({ agent, status }) => {
      if (status === "idle") this.overflowRetries.delete(agent.session);
    });
    this.ctx.on("session/event", (session, event) => {
      if (event.type === "assistant/message") this.overflowRetries.delete(session);
    });

    this.log.info("CompactionEngine", "剪报机已作为唯一 compaction backend 启动", {
      protectedRounds: this.options.protectedRounds,
      granularity: this.options.granularity,
      minGrowth: this.options.minGrowth,
      reasoningReserve: this.options.reasoningReserve,
    });
  }

  private trackOf(session: Session): SessionTrack {
    let track = this.tracks.get(session);
    if (!track) {
      track = { turn: null, forceAttempted: false, lastClipTotal: 0, nudgedTurn: null };
      this.tracks.set(session, track);
    }
    return track;
  }

  private beginTurn(session: Session, turn: number): void {
    const track = this.trackOf(session);
    if (track.turn === turn) return;
    track.turn = turn;
    track.forceAttempted = false;
    track.nudgedTurn = null;
  }

  private async modelInfoFor(
    provider: string,
    model: string,
    signal?: AbortSignal,
  ): Promise<LlmResolvedModelInfo | null> {
    const key = provider + "/" + model;
    if (this.modelInfoCache.has(key)) return this.modelInfoCache.get(key) ?? null;
    try {
      const info = await this.ctx.llm.resolveModelInfo(provider, model, signal);
      this.modelInfoCache.set(key, info);
      return info;
    } catch (error) {
      this.log.warn("CompactionEngine", "宿主未解析模型窗口，本次仅禁用自动闸门", {
        provider,
        model,
        error: errorText(error),
      });
      this.modelInfoCache.set(key, null);
      return null;
    }
  }

  private async resolveRoute(
    session: Session,
    agentOptions?: { readonly provider?: string; readonly model?: string },
    modelSelection?: Readonly<{ provider: string; model: string }>,
    signal?: AbortSignal,
  ): Promise<SessionRouteInfo> {
    const header = session.requestHeader();
    const config = header?.config;
    const context = session.requestContext();
    const provider = modelSelection?.provider ?? config?.provider ?? agentOptions?.provider;
    const model = modelSelection?.model ?? config?.model ?? agentOptions?.model ?? this.options.fallbackModelId;

    let contextWindow: number | null = this.options.contextWindow;
    let info: LlmResolvedModelInfo | null = null;
    if (provider) {
      info = await this.modelInfoFor(provider, model, signal);
      if (contextWindow === null) {
        if (
          context !== undefined &&
          context.provider === provider &&
          context.model === model &&
          typeof context.contextWindow === "number" &&
          context.contextWindow > 0
        ) {
          contextWindow = context.contextWindow;
        } else {
          contextWindow = info?.context?.contextWindow ?? null;
        }
      }
    }

    const headerMaxTokens =
      config !== undefined && config.provider === provider && config.model === model
        ? config.maxTokens
        : undefined;
    const maxOut = headerMaxTokens ?? info?.defaultMaxTokens ?? 0;
    return {
      modelId: model,
      contextWindow,
      reservedOutput: maxOut + this.options.reasoningReserve,
    };
  }

  private async readView(
    session: Session,
    agentOptions?: { readonly provider?: string; readonly model?: string },
    modelSelection?: Readonly<{ provider: string; model: string }>,
    signal?: AbortSignal,
  ): Promise<ReadView> {
    const route = await this.resolveRoute(session, agentOptions, modelSelection, signal);
    const state = readClipLedgerState(session);
    const read = await readSurfaceSnapshot(session, this.ctx.tokenMeter, state, route);
    const policy = {
      ...resolveGatePolicy(route.contextWindow ?? 0),
      // config.minGrowthTokens / CLIP_LEDGER_MIN_GROWTH 已由 resolveEngineOptions 归一；
      // 闸门必须使用同一份值，否则配置与启动日志、实际行为不一致。
      minGrowth: this.options.minGrowth,
    };
    const rawRange = selectRawRange(read.snapshot, {
      protectedRounds: this.options.protectedRounds,
      baseMarkTokens: policy.baseMark,
    });
    const rebaseRange = selectRebaseRange(read.snapshot, this.options.protectedRounds);
    const clipPlan = rawRange !== null
      ? planClipLayout(read.snapshot, rawRange, this.options.granularity, this.options.minSegmentTokens, this.options.maxClipRounds)
      : null;
    return { route, state, read, policy, rawRange, rebaseRange, clipPlan };
  }

  private async evaluatePreStepView(
    session: Session,
    messages: readonly UserMessage[],
    agentOptions?: { readonly provider?: string; readonly model?: string },
    modelSelection?: Readonly<{ provider: string; model: string }>,
    signal?: AbortSignal,
  ): Promise<GateView> {
    const view = await this.readView(session, agentOptions, modelSelection, signal);
    const incoming: IncomingNodeProjection[] = [];
    for (const message of messages) {
      const text = textOfContent(message.content);
      const tokens = this.native.countTokens(view.route.modelId, text) + MESSAGE_OVERHEAD_TOKENS;
      incoming.push({
        role: message.role,
        sourceKind: message.source.kind,
        isNudge: message.source.kind === NUDGE_SOURCE_KIND,
        tokens,
        heuristicTokens: tokens,
      });
    }
    const planningSnapshot = appendProjectedNodes(view.read.snapshot, incoming);
    const rawRange = selectRawRange(planningSnapshot, {
      protectedRounds: this.options.protectedRounds,
      baseMarkTokens: view.policy.baseMark,
    });
    const rebaseRange = selectRebaseRange(planningSnapshot, this.options.protectedRounds);
    const clipPlan = rawRange !== null
      ? planClipLayout(planningSnapshot, rawRange, this.options.granularity, this.options.minSegmentTokens, this.options.maxClipRounds)
      : null;
    const rawTokens = rawRange !== null ? sumRangeTokens(planningSnapshot, rawRange) : 0;
    const rebaseTokens = rebaseRange !== null ? sumRangeTokens(planningSnapshot, rebaseRange) : 0;
    const rawCompressible = rawRange !== null && rawTokens >= this.options.minSegmentTokens;
    const rebaseCompressible = rebaseRange !== null && rebaseTokens >= this.options.minSegmentTokens;
    const track = this.trackOf(session);
    const effectiveTotal = planningSnapshot.totalTokens;
    const effectiveFloor = computeFloorTokens(planningSnapshot, this.options.protectedRounds);
    const gate = decideGate({
      totalTokens: effectiveTotal,
      floorTokens: effectiveFloor,
      window: view.route.contextWindow ?? 0,
      reservedOutput: view.route.reservedOutput,
      compactedAtEpoch: view.state.compactedAtEpoch,
      rebaseEpoch: view.state.rebaseEpoch,
      lastClipTotal: track.lastClipTotal,
      forceAttempted: track.forceAttempted,
      hasRawRange: rawCompressible,
      hasRebaseRange: rebaseCompressible,
      policy: view.policy,
    });
    return {
      ...view,
      rawRange,
      rebaseRange,
      clipPlan,
      gate,
      effectiveTotal,
      effectiveFloor,
      planningSnapshot,
    };
  }
  private async prepareStep(agent: Agent, payload: PreStepPayloadLike): Promise<{ reject: boolean }> {
    const session = agent.session;
    this.beginTurn(session, payload.turn);
    const track = this.trackOf(session);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const evaluated = await this.evaluatePreStepView(
        session,
        payload.messages,
        agent.options,
        payload.modelSelection,
        payload.signal,
      );
      this.log.info("CompactionEngine", "pre-step 闸门判定", {
        sessionId: session.id,
        turn: payload.turn,
        step: payload.step,
        action: evaluated.gate.action,
        reason: evaluated.gate.reason,
        totalTokens: evaluated.effectiveTotal,
        floorTokens: evaluated.effectiveFloor,
        window: evaluated.route.contextWindow,
        reservedOutput: evaluated.route.reservedOutput,
        nodes: evaluated.read.snapshot.nodes.length,
        rawNodes: evaluated.rawRange
          ? evaluated.rawRange.endIdx - evaluated.rawRange.startIdx + 1
          : 0,
        activePages: evaluated.state.checkpoints.length,
        rebaseEpoch: evaluated.state.rebaseEpoch,
        compactedAtEpoch: evaluated.state.compactedAtEpoch,
        forceAttempted: track.forceAttempted,
      });

      if (evaluated.gate.action === "reject") return { reject: true };
      if (evaluated.gate.action !== "force") return { reject: false };
      if (track.forceAttempted) return { reject: true };

      track.forceAttempted = true;
      try {
        const before = evaluated.effectiveTotal;
        const result = await this.forceCompact(agent, payload.signal, evaluated);
        if (result !== null) {
          const after = this.ctx.tokenMeter.measure(session).totalTokens;
          this.rememberBaseline(session);
          this.log.warn("CompactionEngine", "强制收桌完成", {
            sessionId: session.id,
            compactionId: result.compactionId,
            ref: "fc-range",
            shadowed: result.shadowedSeqs.length,
            shadowedTokenCount: result.shadowedTokenCount,
            totalBefore: before,
            totalAfter: after,
          });
        } else {
          this.log.warn("CompactionEngine", "强制收桌找不到可剪区间", { sessionId: session.id });
        }
      } catch (error) {
        this.log.error("CompactionEngine", "强制收桌失败", {
          sessionId: session.id,
          error: errorText(error),
        });
      }
    }
    return { reject: track.forceAttempted };
  }

  private latestNudgeText(read: SnapshotRead): string | null {
    const surface = new Set<number>(read.snapshot.nodes.map((node) => node.seq));
    for (let i = read.events.length - 1; i >= 0; i -= 1) {
      const event = read.events[i];
      if (!event || event.type !== "user/message") continue;
      if (!surface.has(event.seq)) continue;
      if (event.data.source.kind !== NUDGE_SOURCE_KIND) continue;
      return textOfContent(event.data.content);
    }
    return null;
  }

  private async buildNudge(
    agent: Agent,
    payload: PreStepPayloadLike,
    decision: PreStepDecision,
  ): Promise<UserMessage | null> {
    if (decision.kind !== "enter" || payload.signal.aborted) return null;
    const session = agent.session;
    const track = this.trackOf(session);
    if (track.nudgedTurn === payload.turn) return null;

    const view = await this.evaluatePreStepView(
      session,
      payload.messages,
      agent.options,
      payload.modelSelection,
      payload.signal,
    );
    if (
      view.gate.action !== "nudge_compact" &&
      view.gate.action !== "nudge_clip" &&
      view.gate.action !== "nudge_rebase"
    ) {
      return null;
    }

    const nodes = view.planningSnapshot.nodes;
    let text: string | null = null;

    if (view.gate.action === "nudge_compact") {
      if (view.rawRange === null) return null;
      const first = nodes[view.rawRange.startIdx];
      const last = nodes[view.rawRange.endIdx];
      if (!first || !last) return null;
      const tokens = sumRangeTokens(view.planningSnapshot, view.rawRange);
      text = [
        "桌面上 " + rangeLabel(first.seq, last.seq) + " 这一段旧报纸该成批装订了（约 " + tokens + " token）。",
        "请调用 ctx_compact({\"segments\":[{\"range\":{\"start\":\"" + modelRef(first.seq) +
          "\",\"end\":\"" + modelRef(last.seq) + "\"},\"summary\":\"...\"}]})；",
        "可以切成连续的几格，但必须覆盖整段，不能漏期、不能越界、不能碰最近几轮。",
      ].join("\n");
    } else if (view.gate.action === "nudge_clip") {
      const plan = view.clipPlan;
      if (!plan || plan.segments.some((segment) => segment.startSeq < 0)) return null;
      const lines = plan.segments.map(
        (segment) =>
          segment.ref + ": " + rangeLabel(segment.startSeq, segment.endSeq) +
          "（约 " + segment.tokens + " token）",
      );
      text = [
        "剪报册该补页了。请按下面的格子逐格写字，调用 ctx_clip({\"segments\":[{\"ref\":\"...\",\"summary\":\"...\"}]})：",
        ...lines,
        "一格都不能少、不能改名、不能留空；没列出的期不要动。",
      ].join("\n");
    } else {
      if (view.rebaseRange === null) return null;
      const first = nodes[view.rebaseRange.startIdx];
      const last = nodes[view.rebaseRange.endIdx];
      if (!first || !last) return null;
      const tokens = sumRangeTokens(view.planningSnapshot, view.rebaseRange);
      text = [
        "剪报册和桌面已经太厚（约 " + tokens + " token 的旧页堆在一起），该整本重编了。",
        "请调用 ctx_rebase({\"segments\":[{\"range\":{\"start\":\"" + modelRef(first.seq) +
          "\",\"end\":\"" + modelRef(last.seq) + "\"},\"summary\":\"...\"}]})；",
        "把 " + rangeLabel(first.seq, last.seq) + " 的旧页和旧剪报一次换掉，segments 必须连续覆盖整段；旧页会作废。",
      ].join("\n");
    }

    if (!text) return null;
    const existing = this.latestNudgeText(view.read);
    if (existing === text) {
      track.nudgedTurn = payload.turn;
      return null;
    }

    track.nudgedTurn = payload.turn;
    this.log.info("CompactionEngine", "生成剪报版面提示", {
      sessionId: session.id,
      action: view.gate.action,
      nudgeText: text,
    });
    return createUserMessage({
      content: [{ type: "text", text }],
      source: { kind: NUDGE_SOURCE_KIND },
    });
  }

  private assertRangeBoundaries(
    session: Session,
    startSeq: SessionSeq,
    endSeq: SessionSeq,
  ): { startIdx: number; endIdx: number; shadowedSeqs: SessionSeq[] } {
    const nodes = session.surface.nodes;
    const startIdx = nodes.indexOf(startSeq);
    const endIdx = nodes.indexOf(endSeq);
    if (startIdx === -1 || endIdx === -1 || startIdx > endIdx) {
      throw new ManualCompactionError("changed", "compaction range is missing or reversed on the surface");
    }
    if (startIdx === 0 && session.surface.systemNodes.some((node) => node.seq === nodes[0])) {
      throw new ManualCompactionError("changed", "compaction range includes the protected system head");
    }
    if (!toolPairingBalancedBefore(session, startSeq) || !toolPairingBalancedAfter(session, endSeq)) {
      throw new ManualCompactionError("changed", "compaction range boundary is not tool-pairing balanced");
    }
    return { startIdx, endIdx, shadowedSeqs: [...nodes.slice(startIdx, endIdx + 1)] };
  }

  private makeCheckpointMessage(
    ref: string,
    summaryBlocks: readonly RawSummaryBlock[],
    compactionId: ReturnType<typeof CompactionId>,
    sourceCommandId?: Parameters<CompactionEngine["compactNow"]>[2],
  ): UserMessage {
    const framed = frameCheckpointContent(ref, summaryBlocks);
    return createUserMessage({
      content: framed as unknown as ContentBlock[],
      source: compactCheckpointSource(compactionId, sourceCommandId),
    });
  }

  private assertSummaryShrinks(
    snapshot: SurfaceSnapshot,
    ref: string,
    startIdx: number,
    endIdx: number,
    summaryText: string,
  ): void {
    let rawTokens = 0;
    for (let i = startIdx; i <= endIdx; i += 1) {
      rawTokens += Math.max(0, snapshot.nodes[i]?.tokens ?? 0);
    }
    const cid = CompactionId(randomUUID());
    const message = this.makeCheckpointMessage(ref, [{ type: "text", text: summaryText }], cid);
    const framedTokens = this.ctx.tokenMeter.estimateMessage(message);
    if (framedTokens >= rawTokens) {
      throw new RangeValidationError(
        "summary_too_long",
        "这一格写得太长，剪下来没有比原文薄；请写短一点。",
      );
    }
  }

  private async replaceRegion(args: ReplaceRegionArgs): Promise<CompactionResult> {
    const {
      session,
      startSeq,
      endSeq,
      ref,
      kind,
      summaryText,
      signal,
      turnMode,
      sourceCommandId,
      summaryProvider,
      summaryModel,
      flush,
    } = args;
    signal?.throwIfAborted();

    const text = summaryText.trim();
    if (!text) throw new ManualCompactionError("summary", "compaction summary is empty");

    const state = readClipLedgerState(session);
    if (state.busyCompactionId !== null) {
      throw new ManualCompactionError("busy", "compaction already in progress; the session compaction lock is active");
    }

    let owner: number | null;
    if (turnMode === "standalone") {
      if (state.openTurn !== null) {
        throw new ManualCompactionError("busy", "manual compaction: the session already has an open turn");
      }
      owner = null;
    } else {
      if (state.openTurn === null) {
        throw new Error("compactRegion: no open turn — automatic compaction events must be enclosed in a turn");
      }
      owner = state.openTurn;
    }

    const { startIdx, endIdx, shadowedSeqs } = this.assertRangeBoundaries(session, startSeq, endSeq);
    const nodes = session.surface.nodes;
    const measurement = this.ctx.tokenMeter.measure(session);
    if (measurement.nodes.length !== nodes.length) {
      throw new ManualCompactionError("changed", "token meter surface does not match the current session surface");
    }
    const priced = measurement.nodes.slice(startIdx, endIdx + 1);
    if (priced.some((node, index) => node.seq !== shadowedSeqs[index])) {
      throw new ManualCompactionError("changed", "token meter surface does not match the selected span");
    }

    const shadowedTokenCount = priced.reduce(
      (sum, node) => sum + Math.max(0, node.heuristicTokens),
      0,
    );
    const shadowedRouteTokens = priced.reduce(
      (sum, node) => sum + Math.max(0, node.tokens),
      0,
    );

    const cid = CompactionId(randomUUID());
    const summaryBlocks: RawSummaryBlock[] = [{ type: "text", text }];
    const checkpointMessage = this.makeCheckpointMessage(ref, summaryBlocks, cid, sourceCommandId);
    const framedSummaryTokens = this.ctx.tokenMeter.estimateMessage(checkpointMessage);
    if (framedSummaryTokens >= shadowedRouteTokens) {
      throw new ManualCompactionError(
        "summary",
        "summary is not smaller than the shadowed content (" +
          framedSummaryTokens + " estimated framed tokens >= " + shadowedRouteTokens + ")",
      );
    }

    const lifecycle = {
      compactionId: cid,
      ...(sourceCommandId === undefined ? {} : { sourceCommandId }),
      turn: owner,
    };

    const startEvent = session.append("compaction/start", lifecycle);
    let result: CompactionResult | undefined;
    let failure: unknown;
    let closing = false;

    try {
      const summaryEvent = session.append("compaction/summary", {
        compactionId: cid,
        ...(sourceCommandId === undefined ? {} : { sourceCommandId }),
        summary: summaryBlocks,
        rawOutput: summaryBlocks,
        shadowedRange: { start: startSeq, end: endSeq },
        shadowedSeqs: [...shadowedSeqs],
        shadowedTokenCount,
        provider: summaryProvider,
        model: summaryModel,
      });

      session.append("user/message", checkpointMessage, {
        surfaceOp: { op: "replace", startSeq, endSeq },
        sourceEventSeqs: [startEvent.seq, summaryEvent.seq, ...shadowedSeqs],
      });

      closing = true;
      const endEvent = session.append("compaction/end", lifecycle);
      result = {
        compactionId: cid,
        ...(sourceCommandId === undefined ? {} : { sourceCommandId }),
        startSeq: startEvent.seq,
        summarySeq: summaryEvent.seq,
        endSeq: endEvent.seq,
        summary: summaryBlocks,
        shadowedRange: { start: startSeq, end: endSeq },
        shadowedSeqs,
        shadowedTokenCount,
      };

      this.log.info("CompactionEngine", "剪报落盘完成", {
        sessionId: session.id,
        compactionId: cid,
        kind,
        ref,
        turn: owner,
        startSeq: startEvent.seq,
        summarySeq: summaryEvent.seq,
        endSeq: endEvent.seq,
        shadowed: shadowedSeqs.length,
        shadowedTokenCount,
        shadowedRouteTokens,
        framedSummaryTokens,
        summaryChars: text.length,
      });
    } catch (error) {
      failure = error;
      if (!closing) {
        closing = true;
        try {
          session.append("compaction/end", {
            ...lifecycle,
            error: errorChain(error),
          });
        } catch (closeError) {
          failure = new ManualCompactionError(
            "commit",
            "compaction failed and its closing marker could not be recorded",
            { cause: new AggregateError([error, closeError]) },
          );
        }
      }
    }

    let flushFailure: unknown;
    if (failure === undefined && flush !== undefined) {
      try {
        await flush();
      } catch (error) {
        flushFailure = error;
      }
    }

    if (failure !== undefined) {
      if (failure instanceof ManualCompactionError) throw failure;
      throw new ManualCompactionError(
        "commit",
        "compaction failed while committing the replacement",
        { cause: failure },
      );
    }
    if (flushFailure !== undefined) {
      throw new ManualCompactionError(
        "persistence",
        "compaction durability checkpoint failed",
        { cause: flushFailure },
      );
    }
    if (result === undefined) {
      throw new ManualCompactionError("commit", "compaction committed without a result");
    }
    return result;
  }

  private rememberBaseline(session: Session): void {
    try {
      this.trackOf(session).lastClipTotal = this.ctx.tokenMeter.measure(session).totalTokens;
    } catch (error) {
      this.log.debug("CompactionEngine", "更新剪报基线失败", { error: errorText(error) });
    }
  }

  private async autoCompactRange(args: AutoCompactArgs): Promise<CompactionResult> {
    const nodes = args.read.snapshot.nodes;
    const first = nodes[args.range.startIdx];
    const last = nodes[args.range.endIdx];
    if (!first || !last) {
      throw new ManualCompactionError("changed", "compaction range is no longer on the surface");
    }
    const seqs: number[] = [];
    for (let i = args.range.startIdx; i <= args.range.endIdx; i += 1) {
      const node = nodes[i];
      if (node) seqs.push(node.seq);
    }

    const targets = [
      Math.floor(args.targetTokens),
      Math.floor(args.targetTokens / 2),
      24,
      16,
    ]
      .map((value) => Math.max(16, value))
      .filter((value, index, all) => all.indexOf(value) === index);

    let lastError: unknown;
    for (const target of targets) {
      args.signal?.throwIfAborted();
      const messages = extractiveMessagesForSeqs(args.read.events, seqs, args.session);
      if (messages.length === 0) {
        throw new ManualCompactionError("summary", "compaction range contains no readable text");
      }
      const raw = this.native.extractiveSummarize(
        args.route.modelId,
        JSON.stringify(messages),
        target,
      );
      const parsed = asRecord(JSON.parse(raw) as unknown);
      const summaryText = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
      if (!summaryText) {
        throw new ManualCompactionError("summary", "extractive summary produced no text");
      }
      try {
        return await this.replaceRegion({
          session: args.session,
          startSeq: SessionSeq(first.seq),
          endSeq: SessionSeq(last.seq),
          ref: args.ref,
          kind: args.kind,
          summaryText,
          agent: args.agent,
          signal: args.signal,
          turnMode: args.turnMode,
          sourceCommandId: args.sourceCommandId,
          summaryProvider: "context-clip-ledger",
          summaryModel: "extractive-v1",
          flush: args.flush,
        });
      } catch (error) {
        lastError = error;
        if (args.signal?.aborted) throw error;
        if (error instanceof ManualCompactionError && error.code === "summary") continue;
        throw error;
      }
    }
    if (lastError instanceof Error) throw lastError;
    throw new ManualCompactionError("summary", "extractive summary could not shrink the selected range");
  }

  private async forceCompact(
    agent: CompactionAgentContext,
    signal: AbortSignal,
    evaluated?: GateView,
  ): Promise<CompactionResult | null> {
    signal.throwIfAborted();
    const session = agent.session;
    const view = evaluated ?? await this.readView(session, agent.options, undefined, signal);
    // 强制收桌作用在真实 surface 上；pre-step 的 planningSnapshot 含尚未入表的新消息，
    // 不能拿来当 append/replace 的 seq 来源。
    const actual = view.read.snapshot;
    const range =
      selectRebaseRange(actual, this.options.protectedRounds) ??
      selectRawRange(actual, {
        protectedRounds: this.options.protectedRounds,
        baseMarkTokens: 0,
        ignoreBaseMark: true,
      });
    if (range === null) return null;
    const first = actual.nodes[range.startIdx];
    if (!first) return null;
    const rangeTokens = sumRangeTokens(actual, range);
    const target = Math.max(
      24,
      Math.floor(rangeTokens / Math.max(2, CONFIG.ratios.force)),
    );
    return this.autoCompactRange({
      session,
      agent,
      read: view.read,
      route: view.route,
      range,
      kind: "force",
      ref: "fc" + first.seq,
      targetTokens: target,
      turnMode: "current",
      signal,
    });
  }

  override async compactIfNeeded(
    agent: CompactionAgentContext,
    trigger: CompactionTrigger,
    signal: AbortSignal,
  ): Promise<CompactionResult | null> {
    signal.throwIfAborted();
    if (trigger === "pressure") {
      const session = agent.session;
      const route = await this.resolveRoute(session, agent.options, undefined, signal);
      if (route.contextWindow === null || route.contextWindow <= 0) return null;
      const measurement = this.ctx.tokenMeter.measure(session);
      const policy = resolveGatePolicy(route.contextWindow);
      const hardInvariant = measurement.totalTokens + route.reservedOutput > route.contextWindow;
      if (!hardInvariant && measurement.totalTokens < policy.forceAt) return null;
    }
    const result = await this.forceCompact(agent, signal);
    if (result !== null) this.rememberBaseline(agent.session);
    return result;
  }

  override compactNow(
    agent: ManualCompactAgentContext,
    signal: AbortSignal,
    sourceCommandId?: Parameters<CompactionEngine["compactNow"]>[2],
  ): Promise<CompactionResult | null> {
    signal.throwIfAborted();
    try {
      return agent.runMaintenance(async (agentSignal) => {
        const operationSignal = AbortSignal.any([agentSignal, signal]);
        try {
          operationSignal.throwIfAborted();
          const session = agent.session;
          const view = await this.readView(session, agent.options, undefined, operationSignal);
          if (view.state.openTurn !== null) {
            throw new ManualCompactionError("busy", "manual compaction: the session already has an open turn");
          }
          if (view.state.busyCompactionId !== null) {
            throw new ManualCompactionError("busy", "compaction already in progress");
          }
          if (view.rawRange === null) return null;
          const first = view.read.snapshot.nodes[view.rawRange.startIdx];
          if (!first) return null;
          const rangeTokens = sumRangeTokens(view.read.snapshot, view.rawRange);
          const result = await this.autoCompactRange({
            session,
            agent,
            read: view.read,
            route: view.route,
            range: view.rawRange,
            kind: "compact",
            ref: "seg" + first.seq,
            targetTokens: Math.max(
              24,
              Math.floor(rangeTokens / Math.max(2, CONFIG.ratios.compact)),
            ),
            turnMode: "standalone",
            sourceCommandId,
            signal: operationSignal,
            flush: async () => {
              await this.ctx.sessions.flush(session);
            },
          });
          this.rememberBaseline(session);
          return result;
        } catch (error) {
          if (agentSignal.aborted && operationSignal.reason === agentSignal.reason) {
            throw new ManualCompactionError("cancelled", "manual compaction was cancelled", {
              cause: error,
            });
          }
          operationSignal.throwIfAborted();
          throw error;
        }
      });
    } catch (error) {
      throw new ManualCompactionError(
        "busy",
        "manual compaction requires an idle agent with no waking queued work",
        { cause: error },
      );
    }
  }

  override async compactRegion(
    start: SessionSeq,
    end: SessionSeq,
    agent: CompactionAgentContext,
    signal?: AbortSignal,
  ): Promise<CompactionResult> {
    signal?.throwIfAborted();
    const session = agent.session;
    const state = readClipLedgerState(session);
    if (state.busyCompactionId !== null) {
      throw new ManualCompactionError("busy", "compaction already in progress");
    }
    if (state.openTurn === null) {
      throw new Error("compactRegion: no open turn — automatic compaction events must be enclosed in a turn");
    }
    this.assertRangeBoundaries(session, start, end);
    const view = await this.readView(session, agent.options, undefined, signal);
    const nodes = view.read.snapshot.nodes;
    const startIdx = nodes.findIndex((node) => node.seq === start);
    const endIdx = nodes.findIndex((node) => node.seq === end);
    if (startIdx === -1 || endIdx === -1 || startIdx > endIdx) {
      throw new ManualCompactionError("changed", "compaction range is no longer on the surface");
    }
    const rangeTokens = sumRangeTokens(view.read.snapshot, { startIdx, endIdx });
    return this.autoCompactRange({
      session,
      agent,
      read: view.read,
      route: view.route,
      range: { startIdx, endIdx },
      kind: "force",
      ref: "fc" + start,
      targetTokens: Math.max(
        24,
        Math.floor(rangeTokens / Math.max(2, CONFIG.ratios.force)),
      ),
      turnMode: "current",
      signal,
    });
  }

  async executeTool(
    toolName: string,
    args: unknown,
    agent: Agent,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (signal.aborted) {
      return { status: "error", code: "cancelled", message: "这次剪报被取消了。" };
    }
    try {
      switch (toolName) {
        case "ctx_clip":
          return await this.runClipTool(agent, args, signal);
        case "ctx_compact":
          return await this.runCompactTool(agent, args, signal);
        case "ctx_rebase":
          return await this.runRebaseTool(agent, args, signal);
        case "ctx_status":
          return await this.runStatusTool(agent, signal);
        case "ctx_index":
          return await this.runIndexTool(agent, args, signal);
        case "ctx_recall":
          return await this.runRecallTool(agent, args, signal);
        default:
          return { status: "error", code: "unknown_tool", message: "没有这个剪报工具。" };
      }
    } catch (error) {
      return this.toolFailure(error);
    }
  }

  private modelOrigin(
    session: Session,
    agent: CompactionAgentContext,
    route: SessionRouteInfo,
  ): { provider: string; model: string } {
    const config = session.requestHeader()?.config;
    return {
      provider: config?.provider ?? agent.options.provider ?? "context-clip-ledger",
      model: config?.model ?? agent.options.model ?? route.modelId,
    };
  }

  private async runClipTool(
    agent: Agent,
    args: unknown,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const session = agent.session;
    const view = await this.readView(session, agent.options, undefined, signal);
    if (view.rawRange === null) {
      throw new RangeValidationError("no_pending_plan", "桌面上没有可剪的旧页。");
    }
    const plan = planClipLayout(view.read.snapshot, view.rawRange, this.options.granularity, this.options.minSegmentTokens, this.options.maxClipRounds);
    if (plan === null) {
      throw new RangeValidationError("no_pending_plan", "桌面上排不出待写的剪报版面。");
    }

    const record = asRecord(args);
    const reply = Array.isArray(record.segments)
      ? (record.segments as Array<{ ref?: unknown; summary?: unknown }>)
      : [];
    const summaries = validateClipReply(plan, reply);
    for (const segment of plan.segments) {
      const summary = summaries.get(segment.ref) ?? "";
      this.assertSummaryShrinks(
        view.read.snapshot,
        segment.ref,
        segment.startIdx,
        segment.endIdx,
        summary,
      );
    }

    const origin = this.modelOrigin(session, agent, view.route);
    const refs: string[] = [];
    let rawTokens = 0;
    let summaryTokens = 0;

    for (const segment of plan.segments) {
      const summary = summaries.get(segment.ref) ?? "";
      const result = await this.replaceRegion({
        session,
        startSeq: SessionSeq(segment.startSeq),
        endSeq: SessionSeq(segment.endSeq),
        ref: segment.ref,
        kind: "clip",
        summaryText: summary,
        agent,
        signal,
        turnMode: "current",
        summaryProvider: origin.provider,
        summaryModel: origin.model,
      });
      refs.push(segment.ref);
      rawTokens += segment.tokens;
      summaryTokens += this.native.countTokens(view.route.modelId, summary);
      this.log.info("CompactionEngine", "日常剪报落页", {
        sessionId: session.id,
        ref: segment.ref,
        compactionId: result.compactionId,
        shadowed: result.shadowedSeqs.length,
        rangeTokens: segment.tokens,
      });
    }

    this.rememberBaseline(session);
    this.log.info("CompactionEngine", "ctx_clip 完成", {
      sessionId: session.id,
      refs,
      rawTokens,
      summaryTokens,
      tokensReclaimed: Math.max(0, rawTokens - summaryTokens),
    });
    return {
      status: "ok",
      refs,
      tokens_reclaimed: Math.max(0, rawTokens - summaryTokens),
      raw_tokens: rawTokens,
      summary_tokens: summaryTokens,
    };
  }

  private async runCompactTool(
    agent: Agent,
    args: unknown,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const session = agent.session;
    const view = await this.readView(session, agent.options, undefined, signal);
    if (isEpochCompactLocked(view.state)) {
      throw new RangeValidationError(
        "epoch_not_allowed",
        "这一册已经成批装订过一次；等整本重编后再装订。",
      );
    }
    if (view.rawRange === null) {
      throw new RangeValidationError("invalid_range", "桌面上没有可成批装订的旧页。");
    }
    if (sumRangeTokens(view.read.snapshot, view.rawRange) < this.options.minSegmentTokens) {
      throw new RangeValidationError("invalid_range", "这一段原文太薄，成批装订后不会更小。");
    }

    const requested = parseRequestedSegments(args);
    const validated = validateSegmentCoverage(
      view.read.snapshot,
      view.rawRange,
      requested,
      "compact",
    );
    const refs = validated.map((segment) => "seg" + segment.startSeq);
    for (let i = 0; i < validated.length; i += 1) {
      const segment = validated[i]!;
      this.assertSummaryShrinks(
        view.read.snapshot,
        refs[i]!,
        segment.startIdx,
        segment.endIdx,
        segment.summary,
      );
    }

    const origin = this.modelOrigin(session, agent, view.route);
    let rawTokens = 0;
    let summaryTokens = 0;
    for (let i = 0; i < validated.length; i += 1) {
      const segment = validated[i]!;
      const result = await this.replaceRegion({
        session,
        startSeq: SessionSeq(segment.startSeq),
        endSeq: SessionSeq(segment.endSeq),
        ref: refs[i]!,
        kind: "compact",
        summaryText: segment.summary,
        agent,
        signal,
        turnMode: "current",
        summaryProvider: origin.provider,
        summaryModel: origin.model,
      });
      rawTokens += segment.tokens;
      summaryTokens += this.native.countTokens(view.route.modelId, segment.summary);
      this.log.info("CompactionEngine", "成批装订落页", {
        sessionId: session.id,
        ref: refs[i],
        compactionId: result.compactionId,
        shadowed: result.shadowedSeqs.length,
        rangeTokens: segment.tokens,
      });
    }

    this.rememberBaseline(session);
    this.log.info("CompactionEngine", "ctx_compact 完成", {
      sessionId: session.id,
      refs,
      rawTokens,
      summaryTokens,
      tokensReclaimed: Math.max(0, rawTokens - summaryTokens),
    });
    return {
      status: "ok",
      refs,
      tokens_reclaimed: Math.max(0, rawTokens - summaryTokens),
      raw_tokens: rawTokens,
      summary_tokens: summaryTokens,
    };
  }

  private async runRebaseTool(
    agent: Agent,
    args: unknown,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const session = agent.session;
    const view = await this.readView(session, agent.options, undefined, signal);
    if (view.rebaseRange === null) {
      throw new RangeValidationError("invalid_range", "桌面上没有可整本重编的旧页。");
    }
    if (sumRangeTokens(view.read.snapshot, view.rebaseRange) < this.options.minSegmentTokens) {
      throw new RangeValidationError("invalid_range", "旧页太薄，整本重编后不会更小。");
    }

    const requested = parseRequestedSegments(args);
    const validated = validateSegmentCoverage(
      view.read.snapshot,
      view.rebaseRange,
      requested,
      "rebase",
    );
    const nextEpoch = view.state.rebaseEpoch + 1;
    const refs = validated.map((_segment, index) =>
      index === 0 ? "R" + nextEpoch : "R" + nextEpoch + "-" + (index + 1),
    );
    for (let i = 0; i < validated.length; i += 1) {
      const segment = validated[i]!;
      this.assertSummaryShrinks(
        view.read.snapshot,
        refs[i]!,
        segment.startIdx,
        segment.endIdx,
        segment.summary,
      );
    }

    const origin = this.modelOrigin(session, agent, view.route);
    let rawTokens = 0;
    let summaryTokens = 0;
    for (let i = 0; i < validated.length; i += 1) {
      const segment = validated[i]!;
      const result = await this.replaceRegion({
        session,
        startSeq: SessionSeq(segment.startSeq),
        endSeq: SessionSeq(segment.endSeq),
        ref: refs[i]!,
        kind: "rebase",
        summaryText: segment.summary,
        agent,
        signal,
        turnMode: "current",
        summaryProvider: origin.provider,
        summaryModel: origin.model,
      });
      rawTokens += segment.tokens;
      summaryTokens += this.native.countTokens(view.route.modelId, segment.summary);
      this.log.info("CompactionEngine", "整本重编落页", {
        sessionId: session.id,
        ref: refs[i],
        compactionId: result.compactionId,
        shadowed: result.shadowedSeqs.length,
        rangeTokens: segment.tokens,
      });
    }

    this.rememberBaseline(session);
    this.log.info("CompactionEngine", "ctx_rebase 完成", {
      sessionId: session.id,
      refs,
      rebaseEpoch: nextEpoch,
      rawTokens,
      summaryTokens,
      tokensReclaimed: Math.max(0, rawTokens - summaryTokens),
    });
    return {
      status: "ok",
      refs,
      tokens_reclaimed: Math.max(0, rawTokens - summaryTokens),
      raw_tokens: rawTokens,
      summary_tokens: summaryTokens,
    };
  }

  private async runStatusTool(
    agent: Agent,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const session = agent.session;
    const view = await this.readView(session, agent.options, undefined, signal);
    const track = this.trackOf(session);
    const snapshot = view.read.snapshot;
    const protectedStart = protectedStartPosition(snapshot.nodes, this.options.protectedRounds);
    let deskWeight = 0;
    let bookWeight = 0;
    let tailWeight = 0;
    for (const node of snapshot.nodes) {
      if (node.isSystem) continue;
      if (node.isCheckpoint) {
        bookWeight += Math.max(0, node.tokens);
      } else {
        deskWeight += Math.max(0, node.tokens);
        if (node.position >= protectedStart) tailWeight += Math.max(0, node.tokens);
      }
    }
    const floorTokens = computeFloorTokens(snapshot, this.options.protectedRounds);
    const rawCompressible =
      view.rawRange !== null &&
      sumRangeTokens(snapshot, view.rawRange) >= this.options.minSegmentTokens;
    const rebaseCompressible =
      view.rebaseRange !== null &&
      sumRangeTokens(snapshot, view.rebaseRange) >= this.options.minSegmentTokens;
    const gate = decideGate({
      totalTokens: snapshot.totalTokens,
      floorTokens,
      window: view.route.contextWindow ?? 0,
      reservedOutput: view.route.reservedOutput,
      compactedAtEpoch: view.state.compactedAtEpoch,
      rebaseEpoch: view.state.rebaseEpoch,
      lastClipTotal: track.lastClipTotal,
      forceAttempted: track.forceAttempted,
      hasRawRange: rawCompressible,
      hasRebaseRange: rebaseCompressible,
      policy: view.policy,
    });

    let nextAction = "正常干活，不需要剪报。";
    if (gate.action === "nudge_compact") {
      nextAction = "按桌面上的区间调用 ctx_compact 成批装订。";
    } else if (gate.action === "nudge_clip") {
      nextAction = "按待写版面调用 ctx_clip，每格都写、一格不少。";
    } else if (gate.action === "nudge_rebase") {
      nextAction = "调用 ctx_rebase 整本重编，把旧页和旧剪报换掉。";
    } else if (gate.action === "force") {
      nextAction = "马上按版面剪报；再不动手，剪报机会强制收桌。";
    } else if (gate.action === "reject") {
      nextAction = "剪报册太厚，先整本重编腾出空间。";
    }

    const pendingLayout = view.clipPlan
      ? view.clipPlan.segments.map((segment) => ({
          ref: segment.ref,
          range: rangeLabel(segment.startSeq, segment.endSeq),
          tokens: segment.tokens,
        }))
      : null;

    return {
      status: "ok",
      on_desk: view.rawRange
        ? view.rawRange.endIdx - view.rawRange.startIdx + 1
        : 0,
      clipped_pages: view.state.checkpoints.length,
      protected_rounds: this.options.protectedRounds,
      desk_weight: deskWeight,
      book_weight: bookWeight,
      tail_weight: tailWeight,
      total_weight: snapshot.totalTokens,
      pending_layout: pendingLayout,
      next_action: nextAction,
    };
  }

  private async runIndexTool(
    agent: Agent,
    args: unknown,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    signal.throwIfAborted();
    const record = asRecord(args);
    const query = typeof record.query === "string" ? record.query.trim() : "";
    const session = agent.session;
    const events = await session.readEvents();
    const pages = buildArchivedPages(session, events);
    const matches = searchArchivedPages(pages, events, query, 5);
    return { status: "ok", query, matches };
  }

  private async runRecallTool(
    agent: Agent,
    args: unknown,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    signal.throwIfAborted();
    const record = asRecord(args);
    const refs = Array.isArray(record.refs)
      ? record.refs.filter((value): value is string => typeof value === "string")
      : [];
    const requestedBudget = typeof record.max_tokens === "number"
      ? record.max_tokens
      : CONFIG.protection.recallDefaultTokens;
    const budget = Number.isFinite(requestedBudget) && requestedBudget > 0
      ? Math.floor(requestedBudget)
      : CONFIG.protection.recallDefaultTokens;
    const session = agent.session;
    const route = await this.resolveRoute(session, agent.options, undefined, signal);
    const events = await session.readEvents();
    const result = recallArchivedContent(
      session,
      events,
      refs,
      budget,
      route.modelId,
      this.native,
    );
    this.log.info("CompactionEngine", "档案馆调阅", {
      sessionId: session.id,
      refs,
      recalled: result.recalled.length,
      missing: result.missing,
      truncated: result.truncated,
      budgetRemaining: result.budget_remaining,
    });
    return { ...result };
  }

  private toolFailure(error: unknown): Record<string, unknown> {
    if (error instanceof RangeValidationError) {
      const message = error.message.replace(/^[a-z_]+:\s*/i, "");
      this.log.warn("CompactionEngine", "工具拒绝", {
        code: error.code,
        message,
      });
      return { status: "error", code: error.code, message };
    }
    if (error instanceof ManualCompactionError) {
      const messages: Record<string, string> = {
        busy: "剪报机正在装订上一批，请稍后再试。",
        cancelled: "这次剪报被取消了。",
        changed: "桌面在你写字时变了，这张版面作废；请等下一轮新版面。",
        summary: "这一页剪下来没有比原文薄；写短一点再试。",
        commit: "装订时出了岔子，这一页没有落好；请稍后重试。",
        persistence: "这一页写好了，但还没能存稳；请稍后重试。",
      };
      const message = messages[error.code] ?? error.message;
      this.log.warn("CompactionEngine", "装订事务失败", {
        code: error.code,
        error: errorText(error),
      });
      return { status: "error", code: error.code, message };
    }
    this.log.error("CompactionEngine", "剪报工具异常", {
      error: errorText(error),
    });
    return {
      status: "error",
      code: "host_error",
      message: "剪报机这一次没有改成，请继续当前任务或稍后再试。",
    };
  }
}
















