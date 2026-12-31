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

const ACTIVE_ENGINES = new WeakMap<object, ClipLedgerCompactionEngine>();

import { randomUUID } from "node:crypto";
import { Context, Service } from "@deepseek-ai/cordis";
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
import {
  allocateSessionRef,
  ensureSessionTextRefs,
  peekSessionRef,
  resolveTextRefSeq,
  textRefForSessionSeq,
  textRefProjection,
} from "./text-refs.ts";
import type { Session, SessionEvent, UserMessage } from "@deepseek-ai/dsh-session";
import type {} from "@deepseek-ai/dsh-session-data";
import type {} from "@deepseek-ai/dsh-system-prompt";
import type {} from "@deepseek-ai/dsh-tools";
import {
  assertConfigInvariants,
  buildEngineConfigJson,
  type RuntimeConfig,
} from "../ts-core/config.ts";
import { loadClipLedgerConfig, type ClipLedgerConfig, type LoadedClipLedgerConfig } from "./config-file.ts";
import type { ClipLedgerEngine } from "../ts-core/engine.ts";
import { getLogger } from "../ts-core/logger.ts";
import { loadNativeEngine } from "../ts-core/native.ts";
import { MESSAGE_OVERHEAD_TOKENS } from "../ts-core/token-count.ts";
import { CLIP_LEDGER_SECTION_NAME, CLIP_LEDGER_SYSTEM_SECTION } from "../ts-core/system-prompt.ts";
import { frameCheckpointContent } from "../ts-core/checkpoint-frame.ts";
import {
  CLIP_GENERATOR_VERSION,
  generateDeterministicClip,
  type ClipSourceMessage,
  type GeneratedClip,
} from "../ts-core/deterministic-clip.ts";
import {
  RangeValidationError,
  appendProjectedNodes,
  planClipLayout,
  protectedStartPosition,
  rangeLabel,
  selectRawRange,
  selectRebaseRange,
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
  archiveSearchHitForPage,
  buildArchiveSearchDocs,
  buildArchivedPages,
  findArchivedPage,
  recallArchivedContent,
  searchArchivedPages,
  type ArchiveSearchHit,
  type ArchivedPage,
} from "./archive.ts";
import {
  NUDGE_SOURCE_KIND,
  clipSourceMessagesForSeqs,
  readSurfaceSnapshot,
  textOfContent,
  type SessionRouteInfo,
  type SnapshotRead,
} from "./surface.ts";
import {
  readClipLedgerState,
  registerClipLedgerState,
  type ClipLedgerState,
} from "./state.ts";
import { buildDshTools, type ClipToolExecutor } from "./tools.ts";

declare module "@deepseek-ai/dsh-llm" {
  interface MessageSourceMap {
    "plugin:context-clip-ledger": { kind: "plugin:context-clip-ledger" };
  }
}

export type { ClipLedgerConfig } from "./config-file.ts";


interface EngineOptions {
  readonly protectedRounds: number;
  readonly minGrowth: number;
  readonly granularity: number;
  readonly minSegmentTokens: number;
  readonly maxClipRounds: number;
  readonly reasoningReserve: number;
  readonly modelFallback: boolean;
  readonly preserveBaseMarkOnRebase: boolean;
}

interface ResolvedRoute extends SessionRouteInfo {
  readonly provider: string | null;
  readonly runtime: RuntimeConfig;
  readonly modelKey: string | null;
}

interface SessionTrack {
  turn: number | null;
  forceAttempted: boolean;
  lastClipTotal: number;
  /** 确定性 rebase 压到上限时记下当前 epoch；模型只在这次边界兜底一次。 */
  boundaryFallbackEpoch: number | null;
  boundaryAskedEpoch: number | null;
}

interface ReadView {
  readonly route: ResolvedRoute;
  readonly state: ClipLedgerState;
  readonly read: SnapshotRead;
  readonly policy: GatePolicy;
  readonly options: EngineOptions;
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
  readonly startSeq: SessionSeq;
  readonly endSeq: SessionSeq;
  readonly originalTokens: number;
  readonly kind: ClipKind;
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

function resolveEngineOptions(runtime: RuntimeConfig): EngineOptions {
  return {
    protectedRounds: Math.max(1, Math.floor(runtime.protection.recentRounds)),
    minGrowth: Math.max(1, Math.floor(runtime.compaction.minGrowth)),
    granularity: Math.max(1, Math.floor(runtime.compaction.granularity)),
    minSegmentTokens: Math.max(1, Math.floor(runtime.compaction.minSegmentTokens)),
    maxClipRounds: Math.max(1, Math.floor(runtime.compaction.maxClipRounds)),
    reasoningReserve: Math.max(0, Math.floor(runtime.protection.reasoningReserve)),
    modelFallback: runtime.boundary.modelFallback,
    preserveBaseMarkOnRebase: runtime.compaction.preserveBaseMarkOnRebase,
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

function parseRequestedSegments(session: Session, args: unknown, fallbackEndSeq?: number): RequestedSegment[] {
  const record = asRecord(args);
  if (!Array.isArray(record.segments)) {
    throw new RangeValidationError("invalid_range", "没有给出要剪的格子");
  }
  const lastIndex = record.segments.length - 1;
  return record.segments.map((item, index) => {
    const seg = asRecord(item);
    const range = asRecord(seg.range);
    const startSeq = typeof range.start === "string" ? resolveTextRefSeq(session, range.start) : undefined;
    const rawEnd = typeof range.end === "string" ? range.end.trim() : "";
    const endSeq = rawEnd !== ""
      ? resolveTextRefSeq(session, rawEnd)
      : index === lastIndex
        ? fallbackEndSeq
        : undefined;
    if (startSeq === undefined || endSeq === undefined) {
      throw new RangeValidationError("invalid_range", "范围必须写成已存在的 m 编号（如 m12）；最后一段缺少结束编号时覆盖到提示范围末尾");
    }
    return {
      startSeq,
      endSeq,
      summary: typeof seg.summary === "string" ? seg.summary : "",
    };
  });
}

/**
 * 计算剪报连续区间的端点 ref：
 * - 起点：必须锚定范围开始处（或紧邻其前）的最后一个剪报检查点；首次压缩没有检查点时，
 *   才退回范围内第一条有 text block 的规范 m 编号。
 * - 终点：范围内最后一个有 text block 的规范 m 编号（无 text 的尾部消息仍纳入范围，只是不占 m）。
 */
function rangeEndpointRefs(
  session: Session,
  nodes: readonly { seq: number }[],
  startIdx: number,
  endIdx: number,
): { readonly rangeStartRef?: string; readonly rangeEndRef?: string } {
  let rangeStartRef: string | undefined;
  const liveSurface = session.surface.nodes as unknown as readonly number[];
  const firstSeq = Number(nodes[startIdx]?.seq);
  const liveStartIdx = Number.isSafeInteger(firstSeq) ? liveSurface.indexOf(firstSeq) : -1;
  if (liveStartIdx >= 0) {
    const state = readClipLedgerState(session);
    let bestPos = -1;
    for (const checkpoint of state.checkpoints) {
      const pos = liveSurface.indexOf(checkpoint.nodeSeq);
      if (pos < 0 || pos > liveStartIdx) continue;
      if (pos > bestPos) {
        bestPos = pos;
        rangeStartRef = checkpoint.ref;
      }
    }
  }
  if (rangeStartRef === undefined) {
    for (let i = startIdx; i <= endIdx && rangeStartRef === undefined; i += 1) {
      const seq = Number(nodes[i]?.seq);
      if (!Number.isSafeInteger(seq)) continue;
      rangeStartRef = textRefForSessionSeq(session, seq);
    }
  }
  let rangeEndRef: string | undefined;
  for (let i = endIdx; i >= startIdx && rangeEndRef === undefined; i -= 1) {
    const seq = Number(nodes[i]?.seq);
    if (!Number.isSafeInteger(seq)) continue;
    rangeEndRef = textRefForSessionSeq(session, seq);
  }
  return {
    ...(rangeStartRef === undefined ? {} : { rangeStartRef }),
    ...(rangeEndRef === undefined ? {} : { rangeEndRef }),
  };
}
export class ClipLedgerCompactionEngine extends CompactionEngine implements ClipToolExecutor {
  static inject = ["llm", "tokenMeter", "sessions", "sessionData", "systemPrompt"];

  private readonly native: ClipLedgerEngine;
  private readonly loadedConfig: LoadedClipLedgerConfig;
  private readonly defaultRuntime: RuntimeConfig;
  private readonly configFile: string;
  private readonly log = getLogger();
  private readonly defaultOptions: EngineOptions;
  private readonly tracks = new WeakMap<Session, SessionTrack>();
  private readonly modelInfoCache = new Map<string, LlmResolvedModelInfo>();
  private readonly overflowRetries = new WeakMap<Session, number>();

  constructor(ctx: Context, config: ClipLedgerConfig = {}) {
    super(ctx);
    const loaded = loadClipLedgerConfig(config);
    this.loadedConfig = loaded;
    this.defaultRuntime = loaded.runtime;
    this.configFile = loaded.configFile;
    assertConfigInvariants(this.defaultRuntime);
    this.native = loadNativeEngine(buildEngineConfigJson(this.defaultRuntime));
    this.defaultOptions = resolveEngineOptions(this.defaultRuntime);
    registerClipLedgerState(ctx);
  }

  protected async [Service.init](): Promise<void> {
    const rootContext = (Reflect.get(this.ctx, Context.root) as Context | undefined) ?? this.ctx;
    const activeOwner = ACTIVE_ENGINES.get(rootContext);
    if (activeOwner !== undefined && activeOwner !== this) {
      // 同一 root 同时存在两个实例（profile bundle + companion preset）：
      // 本实例保留构造函数注册的 ctx.compaction 供隔离组内的 command-compact 使用，
      // 不再重复注册投影、系统提示、工具和事件。
      this.log.warn("CompactionEngine", "检测到已有剪报实例，当前实例仅提供 compaction 服务", {});
      return;
    }
    ACTIVE_ENGINES.set(rootContext, this);
    this.ctx.effect(() => () => {
      if (ACTIVE_ENGINES.get(rootContext) === this) ACTIVE_ENGINES.delete(rootContext);
    });

    const rootSessions = (rootContext as unknown as { sessions: unknown }).sessions as {
      messageProjections?: readonly { type?: string }[];
      registerMessageProjection(projection: typeof textRefProjection): () => Promise<void>;
    };
    if (rootSessions.messageProjections?.some((projection) => projection.type === textRefProjection.type) !== true) {
      // 投影定义挂在 root 生命周期：agent preset 的 generation 可以卸载/重建，
      // 但会话日志里的 text-refs 事件不能因为 preset 卸载而失去解释器。
      rootSessions.registerMessageProjection(textRefProjection);
    }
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

    const notifyTextRefEvent = (eventName: string, ...args: unknown[]): void => {
      (this.ctx.emit as unknown as (name: string, ...args: unknown[]) => void)(eventName, ...args);
    };

    this.ctx.on("agent/pre-step", async (payload, next) => {
      ensureSessionTextRefs(payload.agent.session, notifyTextRefEvent);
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
    this.ctx.on("session/created", (session) => {
      ensureSessionTextRefs(session, notifyTextRefEvent);
    });
    this.ctx.on("session/event", (session, event) => {
      ensureSessionTextRefs(session, notifyTextRefEvent);
      if (event.type === "assistant/message") this.overflowRetries.delete(session);
    });

    this.log.info("CompactionEngine", "剪报机已作为唯一 compaction backend 启动", {
      configFile: this.configFile,
      modelId: this.loadedConfig.modelId,
      protectedRounds: this.defaultOptions.protectedRounds,
      granularity: this.defaultOptions.granularity,
      minGrowth: this.defaultOptions.minGrowth,
      reasoningReserve: this.defaultOptions.reasoningReserve,
    });
  }

  private trackOf(session: Session): SessionTrack {
    let track = this.tracks.get(session);
    if (!track) {
      track = { turn: null, forceAttempted: false, lastClipTotal: 0, boundaryFallbackEpoch: null, boundaryAskedEpoch: null };
      this.tracks.set(session, track);
    }
    return track;
  }

  private beginTurn(session: Session, turn: number): void {
    const track = this.trackOf(session);
    if (track.turn === turn) return;
    track.turn = turn;
    track.forceAttempted = false;
  }

  private async modelInfoFor(
    provider: string,
    model: string,
    signal?: AbortSignal,
  ): Promise<LlmResolvedModelInfo | null> {
    const key = provider + "/" + model;
    const cached = this.modelInfoCache.get(key);
    if (cached !== undefined) return cached;
    try {
      const info = await this.ctx.llm.resolveModelInfo(provider, model, signal);
      if (info !== null && info !== undefined) this.modelInfoCache.set(key, info);
      return info ?? null;
    } catch (error) {
      this.log.warn("CompactionEngine", "宿主未解析模型窗口，本次仅禁用自动闸门", {
        provider,
        model,
        error: errorText(error),
      });
      // 临时失败不得永久缓存；下一次路由解析会重新尝试。
      return null;
    }
  }

  private async resolveRoute(
    session: Session,
    agentOptions?: { readonly provider?: string; readonly model?: string },
    modelSelection?: Readonly<{ provider: string; model: string }>,
    signal?: AbortSignal,
  ): Promise<ResolvedRoute> {
    const header = session.requestHeader();
    const config = header?.config;
    const context = session.requestContext();
    const provider = modelSelection?.provider ?? config?.provider ?? agentOptions?.provider ?? null;
    const model = modelSelection?.model ?? config?.model ?? agentOptions?.model ?? this.loadedConfig.modelId;
    const resolved = this.loadedConfig.resolveForModel(model, provider);

    let contextWindow: number | null = resolved.contextWindow;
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
      provider,
      contextWindow,
      reservedOutput: maxOut + resolved.runtime.protection.reasoningReserve,
      runtime: resolved.runtime,
      modelKey: resolved.modelKey,
    };
  }

  private async readView(
    session: Session,
    agentOptions?: { readonly provider?: string; readonly model?: string },
    modelSelection?: Readonly<{ provider: string; model: string }>,
    signal?: AbortSignal,
  ): Promise<ReadView> {
    const route = await this.resolveRoute(session, agentOptions, modelSelection, signal);
    const options = resolveEngineOptions(route.runtime);
    const state = readClipLedgerState(session);
    const read = await readSurfaceSnapshot(session, this.ctx.tokenMeter, state, route);
    const policy = resolveGatePolicy(route.contextWindow ?? 0, route.runtime);
    const rawRange = selectRawRange(read.snapshot, {
      protectedRounds: options.protectedRounds,
      baseMarkTokens: policy.baseMark,
    });
    const rebaseRange = selectRebaseRange(
      read.snapshot,
      options.protectedRounds,
      options.preserveBaseMarkOnRebase ? policy.baseMark : 0,
    );
    const clipPlan = rawRange !== null
      ? planClipLayout(read.snapshot, rawRange, options.granularity, options.minSegmentTokens, options.maxClipRounds)
      : null;
    return { route, state, read, policy, options, rawRange, rebaseRange, clipPlan };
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
      protectedRounds: view.options.protectedRounds,
      baseMarkTokens: view.policy.baseMark,
    });
    const rebaseRange = selectRebaseRange(
      planningSnapshot,
      view.options.protectedRounds,
      view.options.preserveBaseMarkOnRebase ? view.policy.baseMark : 0,
    );
    const clipPlan = rawRange !== null
      ? planClipLayout(planningSnapshot, rawRange, view.options.granularity, view.options.minSegmentTokens, view.options.maxClipRounds)
      : null;
    const rawTokens = rawRange !== null ? sumRangeTokens(planningSnapshot, rawRange) : 0;
    const rebaseTokens = rebaseRange !== null ? sumRangeTokens(planningSnapshot, rebaseRange) : 0;
    const rawCompressible = rawRange !== null && rawTokens >= view.options.minSegmentTokens;
    const rebaseCompressible = rebaseRange !== null && rebaseTokens >= view.options.minSegmentTokens;
    const track = this.trackOf(session);
    const effectiveTotal = planningSnapshot.totalTokens;
    const effectiveFloor = computeFloorTokens(planningSnapshot, view.options.protectedRounds);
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
    let autoAttempted = false;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (payload.signal.aborted) return { reject: false };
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
        model: evaluated.route.modelId,
        modelConfig: evaluated.route.modelKey,
        action: evaluated.gate.action,
        reason: evaluated.gate.reason,
        totalTokens: evaluated.effectiveTotal,
        floorTokens: evaluated.effectiveFloor,
        window: evaluated.route.contextWindow,
        reservedOutput: evaluated.route.reservedOutput,
        nodes: evaluated.read.snapshot.nodes.length,
        rawNodes: evaluated.rawRange ? evaluated.rawRange.endIdx - evaluated.rawRange.startIdx + 1 : 0,
        activePages: evaluated.state.checkpoints.length,
        rebaseEpoch: evaluated.state.rebaseEpoch,
        compactedAtEpoch: evaluated.state.compactedAtEpoch,
        forceAttempted: track.forceAttempted,
      });

      if (evaluated.gate.action === "reject") return { reject: true };

      if (evaluated.gate.action === "force") {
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
        continue;
      }

      if (
        evaluated.gate.action === "nudge_compact" ||
        evaluated.gate.action === "nudge_clip" ||
        evaluated.gate.action === "nudge_rebase"
      ) {
        if (autoAttempted) break;
        autoAttempted = true;
        const outcome = await this.runAutoClipStep(agent, payload, evaluated);
        if (outcome === "performed") continue;
        break;
      }
      break;
    }
    return { reject: false };
  }

  /**
   * 零模型自动剪报：按门控动作在真实 surface 上直接生成确定性剪报页。
   * performed 表示已落页并应重新评估；boundary 表示确定性 rebase 到上限；
   * skipped 表示本轮没有可执行区间。
   */
  private async runAutoClipStep(
    agent: Agent,
    payload: PreStepPayloadLike,
    evaluated: GateView,
  ): Promise<"performed" | "boundary" | "skipped"> {
    const session = agent.session;
    const actual = await this.readView(session, agent.options, payload.modelSelection, payload.signal);
    const turnMode = actual.state.openTurn !== null ? "current" : "standalone";
    const action = evaluated.gate.action;

    if (action === "nudge_compact" || action === "nudge_clip") {
      if (action === "nudge_compact" && actual.state.compactedAtEpoch >= actual.state.rebaseEpoch) {
        return "skipped";
      }
      const plan = action === "nudge_compact"
        ? (actual.rawRange === null
          ? null
          : planClipLayout(actual.read.snapshot, actual.rawRange, actual.options.granularity, actual.options.minSegmentTokens, 0))
        : actual.clipPlan;
      if (plan === null || plan.segments.length === 0) return "skipped";
      const ratio = action === "nudge_compact"
        ? actual.route.runtime.ratios.compact
        : actual.route.runtime.ratios.clip;
      const runs = await this.runClipPlan({
        session,
        agent,
        read: actual.read,
        route: actual.route,
        plan,
        ratio,
        kind: "clip",
        turnMode,
        signal: payload.signal,
      });
      if (runs.length === 0) return "skipped";
      this.rememberBaseline(session);
      this.log.info("CompactionEngine", action === "nudge_compact" ? "自动成批剪报完成" : "自动日常补页完成", {
        sessionId: session.id,
        pages: runs.length,
        refs: runs.map((run) => run.ref),
        shadowed: runs.reduce((sum, run) => sum + run.result.shadowedSeqs.length, 0),
        shadowedTokenCount: runs.reduce((sum, run) => sum + run.result.shadowedTokenCount, 0),
      });
      return "performed";
    }

    if (action === "nudge_rebase") {
      if (actual.rebaseRange === null) return "skipped";
      const tokens = sumRangeTokens(actual.read.snapshot, actual.rebaseRange);
      if (tokens < actual.options.minSegmentTokens) return "skipped";
      const first = actual.read.snapshot.nodes[actual.rebaseRange.startIdx];
      const last = actual.read.snapshot.nodes[actual.rebaseRange.endIdx];
      if (!first || !last) return "skipped";
      const nextEpoch = actual.state.rebaseEpoch + 1;
      try {
        const result = await this.autoCompactRange({
          session,
          agent,
          read: actual.read,
          route: actual.route,
          startSeq: SessionSeq(first.seq),
          endSeq: SessionSeq(last.seq),
          originalTokens: tokens,
          kind: "rebase",
          ref: "R" + nextEpoch,
          targetTokens: Math.max(24, Math.floor(tokens / Math.max(2, actual.route.runtime.ratios.rebase))),
          turnMode,
          signal: payload.signal,
        });
        this.rememberBaseline(session);
        const track = this.trackOf(session);
        track.boundaryFallbackEpoch = null;
        track.boundaryAskedEpoch = null;
        this.log.info("CompactionEngine", "自动整本重编完成", {
          sessionId: session.id,
          ref: "R" + nextEpoch,
          compactionId: result.compactionId,
          shadowed: result.shadowedSeqs.length,
          shadowedTokenCount: result.shadowedTokenCount,
        });
        return "performed";
      } catch (error) {
        if (!(error instanceof ManualCompactionError) || error.code !== "summary") throw error;
        // 保护区/系统本身已把底座顶到 ceiling 时，rebase 再怎么压也救不回来，不能误请模型兜底。
        if (evaluated.effectiveFloor - tokens >= actual.policy.ceiling) {
          this.log.warn("CompactionEngine", "rebase 无法降低底座，跳过边界模型兜底", {
            sessionId: session.id,
            floor: evaluated.effectiveFloor,
            rebaseTokens: tokens,
            ceiling: actual.policy.ceiling,
            error: errorText(error),
          });
          return "skipped";
        }
        if (!actual.options.modelFallback) {
          this.log.warn("CompactionEngine", "确定性重编到达上限，模型兜底已关闭", {
            sessionId: session.id,
            error: errorText(error),
          });
          return "skipped";
        }
        const track = this.trackOf(session);
        const alreadyPending = track.boundaryFallbackEpoch === actual.state.rebaseEpoch;
        track.boundaryFallbackEpoch = actual.state.rebaseEpoch;
        this.log.warn("CompactionEngine", "确定性重编压到上限，转入边界模型兜底", {
          sessionId: session.id,
          rebaseEpoch: actual.state.rebaseEpoch,
          alreadyPending,
          error: errorText(error),
        });
        return "boundary";
      }
    }

    return "skipped";
  }

  private async buildNudge(
    agent: Agent,
    payload: PreStepPayloadLike,
    decision: PreStepDecision,
  ): Promise<UserMessage | null> {
    if (decision.kind !== "enter" || payload.signal.aborted) return null;
    const session = agent.session;
    const track = this.trackOf(session);
    if (track.boundaryFallbackEpoch === null) return null;
    const view = await this.evaluatePreStepView(
      session,
      payload.messages,
      agent.options,
      payload.modelSelection,
      payload.signal,
    );
    if (!view.options.modelFallback) return null;
    if (track.boundaryFallbackEpoch !== view.state.rebaseEpoch) return null;
    if (track.boundaryAskedEpoch === view.state.rebaseEpoch) return null;
    if (view.rebaseRange === null) return null;
    const floor = computeFloorTokens(view.planningSnapshot, view.options.protectedRounds);
    const rebaseTokens = sumRangeTokens(view.planningSnapshot, view.rebaseRange);
    if (floor - rebaseTokens >= view.policy.ceiling) {
      track.boundaryFallbackEpoch = null;
      return null;
    }
    const nodes = view.planningSnapshot.nodes;
    const first = nodes[view.rebaseRange.startIdx];
    const last = nodes[view.rebaseRange.endIdx];
    if (!first || !last) return null;
    const tokens = sumRangeTokens(view.planningSnapshot, view.rebaseRange);
    const firstRef = textRefForSessionSeq(session, first.seq);
    if (firstRef === undefined) return null;
    const lastRef = textRefForSessionSeq(session, last.seq);
    const coverRange = lastRef === undefined ? `${firstRef}–末尾` : rangeLabel(firstRef, lastRef);
    const rangeJson = lastRef === undefined
      ? `{"start":"${firstRef}"}`
      : `{"start":"${firstRef}","end":"${lastRef}"}`;
    const text = [
      "剪报册已经到压缩上限，普通剪报和确定性重编都压不动了（这一段约 " + tokens + " token）。",
      "请做最后一次重编：调用 ctx_rebase({\"segments\":[{\"range\":" + rangeJson + ",\"summary\":\"...\"}]})；",
      "segments 必须连续覆盖 " + coverRange + "，不能漏期、不能越界、不能碰最近几轮。",
    ].join("\n");
    this.trackOf(session).boundaryAskedEpoch = view.state.rebaseEpoch;
    this.log.info("CompactionEngine", "生成边界重编提示", {
      sessionId: session.id,
      rebaseEpoch: view.state.rebaseEpoch,
      range: coverRange,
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

  private async resolveWorkspaceContext(session: Session): Promise<{
    readonly workspaceRoot?: string;
    readonly changedFiles?: readonly string[];
  }> {
    let workspaceRoot: string | undefined;
    let changedFiles: string[] | undefined;
    const ctxGet = (
      this.ctx as unknown as {
        get?: (name: string, strict?: boolean) => unknown;
      }
    ).get;
    const readService = <T>(name: string): T | undefined => {
      if (typeof ctxGet !== "function") return undefined;
      try {
        return ctxGet.call(this.ctx, name) as T | undefined;
      } catch {
        return undefined;
      }
    };
    try {
      const workingDirectory = readService<{ get(session: Session): string }>("workingDirectory");
      workspaceRoot = workingDirectory?.get(session) ?? session.header.cwd;
    } catch {
      workspaceRoot = session.header.cwd;
    }
    try {
      const workspaceChanges = readService<{
        summary(
          sessionId: Session["id"],
          seq: SessionEvent["seq"],
        ):
          | {
              readonly cwd: string;
              readonly files: readonly { readonly path: string }[];
            }
          | undefined;
      }>("workspaceChanges");
      if (workspaceChanges) {
        const events = await session.readEvents();
        for (let index = events.length - 1; index >= 0; index -= 1) {
          const event = events[index];
          const typedEvent = event as unknown as {
            readonly type: string;
            readonly seq: SessionEvent["seq"];
          };
          if (typedEvent.type !== "workspace/changes") continue;
          const summary = workspaceChanges.summary(session.id, typedEvent.seq);
          if (!summary) continue;
          if (summary.cwd) workspaceRoot = summary.cwd;
          const files = summary.files
            .map((file) => file.path)
            .filter((path) => typeof path === "string" && path.length > 0)
            .slice(0, 8);
          if (files.length > 0) changedFiles = files;
          break;
        }
      }
    } catch {
      // 工作区变更服务不可用时保持可选，不阻断剪报。
    }
    return {
      ...(workspaceRoot ? { workspaceRoot } : {}),
      ...(changedFiles ? { changedFiles } : {}),
    };
  }
  private generateClipPage(input: {
    readonly kind: ClipKind;
    readonly ref: string;
    readonly rangeStartSeq: number;
    readonly rangeEndSeq: number;
    readonly rangeStartRef?: string;
    readonly rangeEndRef?: string;
    readonly originalTokens: number;
    readonly targetTokens: number;
    readonly modelId: string;
    readonly workspaceRoot?: string;
    readonly changedFiles?: readonly string[];
    readonly messages: readonly ClipSourceMessage[];
  }): (GeneratedClip & { readonly generatorVersion?: string }) | null {
    const nativeGenerate = this.native.generateClip;
    if (typeof nativeGenerate !== "function") {
      this.log.warn(
        "CompactionEngine",
        "原生 generateClip 不可用，回退 TS 简单生成器（无五语言骨架/自适应档位/语义切片）",
      );
    }
    if (typeof nativeGenerate === "function") {
      try {
        const raw = nativeGenerate.call(this.native, JSON.stringify(input));
        const parsed = raw
          ? (JSON.parse(raw) as Partial<GeneratedClip> & { generatorVersion?: unknown })
          : null;
        if (
          parsed &&
          typeof parsed.text === "string" &&
          typeof parsed.tokens === "number" &&
          typeof parsed.keptFragments === "number" &&
          typeof parsed.pointerLines === "number"
        ) {
          return {
            text: parsed.text,
            tokens: parsed.tokens,
            keptFragments: parsed.keptFragments,
            pointerLines: parsed.pointerLines,
            ...(typeof parsed.generatorVersion === "string"
              ? { generatorVersion: parsed.generatorVersion }
              : {}),
          };
        }
      } catch (error) {
        this.log.warn("CompactionEngine", "Rust 剪报生成失败，回退 TS 确定性生成器", {
          error: errorText(error),
        });
      }
    }
    return generateDeterministicClip({
      ...input,
      countTokens: (text) => this.native.countTokens(input.modelId, text),
    });
  }

  /** 统一剪报执行器：一段输入区间按版面规划拆成 1..N 张 c{N} 页。 */
  private async runClipPlan(args: {
    readonly session: Session;
    readonly agent: CompactionAgentContext;
    readonly read: SnapshotRead;
    readonly route: SessionRouteInfo;
    readonly plan: ClipPlan;
    readonly ratio: number;
    readonly kind: ClipKind;
    readonly turnMode: "current" | "standalone";
    readonly sourceCommandId?: Parameters<CompactionEngine["compactNow"]>[2];
    readonly signal?: AbortSignal;
    readonly flush?: () => Promise<void>;
  }): Promise<Array<{ ref: string; result: CompactionResult }>> {
    const runs: Array<{ ref: string; result: CompactionResult }> = [];
    for (const segment of args.plan.segments) {
      args.signal?.throwIfAborted();
      const ref = allocateSessionRef(args.session, "c");
      const result = await this.autoCompactRange({
        session: args.session,
        agent: args.agent,
        read: args.read,
        route: args.route,
        startSeq: SessionSeq(segment.startSeq),
        endSeq: SessionSeq(segment.endSeq),
        originalTokens: segment.tokens,
        kind: args.kind,
        ref,
        targetTokens: Math.max(24, Math.floor(segment.tokens / Math.max(2, args.ratio))),
        turnMode: args.turnMode,
        ...(args.sourceCommandId === undefined ? {} : { sourceCommandId: args.sourceCommandId }),
        ...(args.signal === undefined ? {} : { signal: args.signal }),
        ...(args.flush === undefined ? {} : { flush: args.flush }),
      });
      runs.push({ ref, result });
      this.log.info("CompactionEngine", "自动剪报落页", {
        sessionId: args.session.id,
        ref,
        compactionId: result.compactionId,
        shadowed: result.shadowedSeqs.length,
        rangeTokens: segment.tokens,
      });
    }
    return runs;
  }

  private async autoCompactRange(args: AutoCompactArgs): Promise<CompactionResult> {
    const nodes = args.read.snapshot.nodes;
    const startIdx = nodes.findIndex((node) => node.seq === args.startSeq);
    const endIdx = nodes.findIndex((node) => node.seq === args.endSeq);
    if (startIdx === -1 || endIdx === -1 || startIdx > endIdx) {
      throw new ManualCompactionError("changed", "compaction range is no longer on the surface");
    }
    const first = nodes[startIdx];
    const last = nodes[endIdx];
    if (!first || !last) {
      throw new ManualCompactionError("changed", "compaction range is no longer on the surface");
    }
    const seqs: number[] = [];
    const tokensBySeq = new Map<number, number>();
    for (let i = startIdx; i <= endIdx; i += 1) {
      const node = nodes[i];
      if (!node) continue;
      seqs.push(node.seq);
      tokensBySeq.set(node.seq, Math.max(0, node.tokens));
    }
    const originalTokens =
      args.originalTokens > 0
        ? args.originalTokens
        : sumRangeTokens(args.read.snapshot, { startIdx, endIdx });
    const messages = clipSourceMessagesForSeqs(
      args.read.events,
      seqs,
      args.session,
      tokensBySeq,
    );
    if (messages.length === 0) {
      throw new ManualCompactionError("summary", "compaction range contains no readable text");
    }

    const { rangeStartRef, rangeEndRef } = rangeEndpointRefs(args.session, nodes, startIdx, endIdx);
    const targets = [
      Math.floor(args.targetTokens),
      Math.floor(args.targetTokens / 2),
      96,
      48,
      24,
    ]
      .map((value) => Math.max(16, value))
      .filter((value, index, all) => all.indexOf(value) === index);

    const workspaceContext = await this.resolveWorkspaceContext(args.session);
    let lastError: unknown;
    for (const target of targets) {
      args.signal?.throwIfAborted();
      const generated = this.generateClipPage({
        kind: args.kind,
        ref: args.ref,
        rangeStartSeq: first.seq,
        rangeEndSeq: last.seq,
        ...(rangeStartRef === undefined ? {} : { rangeStartRef }),
        ...(rangeEndRef === undefined ? {} : { rangeEndRef }),
        originalTokens,
        targetTokens: target,
        modelId: args.route.modelId,
        ...workspaceContext,
        messages,
      });
      if (generated === null) continue;
      try {
        const result = await this.replaceRegion({
          session: args.session,
          startSeq: SessionSeq(first.seq),
          endSeq: SessionSeq(last.seq),
          ref: args.ref,
          kind: args.kind,
          summaryText: generated.text,
          agent: args.agent,
          signal: args.signal,
          turnMode: args.turnMode,
          sourceCommandId: args.sourceCommandId,
          summaryProvider: "context-clip-ledger",
          summaryModel: generated.generatorVersion ?? CLIP_GENERATOR_VERSION,
          flush: args.flush,
        });
        this.log.info("CompactionEngine", "确定性剪报生成完成", {
          sessionId: args.session.id,
          kind: args.kind,
          ref: args.ref,
          targetTokens: target,
          generatorTokens: generated.tokens,
          keptFragments: generated.keptFragments,
          pointerLines: generated.pointerLines,
        });
        return result;
      } catch (error) {
        lastError = error;
        if (args.signal?.aborted) throw error;
        if (error instanceof ManualCompactionError && error.code === "summary") continue;
        throw error;
      }
    }
    if (lastError instanceof Error) throw lastError;
    throw new ManualCompactionError(
      "summary",
      "deterministic clip could not shrink the selected range",
    );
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
      selectRebaseRange(actual, view.options.protectedRounds) ??
      selectRawRange(actual, {
        protectedRounds: view.options.protectedRounds,
        baseMarkTokens: 0,
        ignoreBaseMark: true,
      });
    if (range === null) return null;
    const first = actual.nodes[range.startIdx];
    const last = actual.nodes[range.endIdx];
    if (!first || !last) return null;
    const rangeTokens = sumRangeTokens(actual, range);
    const ref = allocateSessionRef(session, "fc");
    return this.autoCompactRange({
      session,
      agent,
      read: view.read,
      route: view.route,
      startSeq: SessionSeq(first.seq),
      endSeq: SessionSeq(last.seq),
      originalTokens: rangeTokens,
      kind: "force",
      ref,
      targetTokens: Math.max(
        24,
        Math.floor(rangeTokens / Math.max(2, view.route.runtime.ratios.force)),
      ),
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
      const policy = resolveGatePolicy(route.contextWindow, route.runtime);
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
          const plan = planClipLayout(
            view.read.snapshot,
            view.rawRange,
            view.options.granularity,
            view.options.minSegmentTokens,
            0,
          );
          if (plan === null) return null;
          const runs = await this.runClipPlan({
            session,
            agent,
            read: view.read,
            route: view.route,
            plan,
            ratio: view.route.runtime.ratios.compact,
            kind: "clip",
            turnMode: "standalone",
            sourceCommandId,
            signal: operationSignal,
            flush: async () => {
              await this.ctx.sessions.flush(session);
            },
          });
          if (runs.length === 0) return null;
          this.rememberBaseline(session);
          return runs[runs.length - 1]!.result;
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
      // 保留内部 summary / commit / persistence / cancelled 的真实语义，只有真正拿不到空闲
      // maintenance 通道时才归类为 busy。
      if (error instanceof ManualCompactionError) throw error;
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
    const ref = allocateSessionRef(session, "fc");
    return this.autoCompactRange({
      session,
      agent,
      read: view.read,
      route: view.route,
      startSeq: start,
      endSeq: end,
      originalTokens: rangeTokens,
      kind: "force",
      ref,
      targetTokens: Math.max(
        24,
        Math.floor(rangeTokens / Math.max(2, view.route.runtime.ratios.force)),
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
  private async runRebaseTool(
    agent: Agent,
    args: unknown,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const session = agent.session;
    const view = await this.readView(session, agent.options, undefined, signal);
    const track = this.trackOf(session);
    if (
      !view.options.modelFallback ||
      track.boundaryFallbackEpoch === null ||
      track.boundaryFallbackEpoch !== view.state.rebaseEpoch ||
      track.boundaryAskedEpoch !== view.state.rebaseEpoch
    ) {
      throw new RangeValidationError(
        "no_pending_plan",
        "还没到必须做最后重编的边界；等剪报机给出提示再动手。",
      );
    }
    if (view.rebaseRange === null) {
      throw new RangeValidationError("invalid_range", "桌面上没有可整本重编的旧页。");
    }
    if (sumRangeTokens(view.read.snapshot, view.rebaseRange) < view.options.minSegmentTokens) {
      throw new RangeValidationError("invalid_range", "旧页太薄，整本重编后不会更小。");
    }

    const endNode = view.read.snapshot.nodes[view.rebaseRange.endIdx];
    const fallbackEndSeq = endNode === undefined ? undefined : Number(endNode.seq);
    const requested = parseRequestedSegments(session, args, fallbackEndSeq);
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
    track.boundaryFallbackEpoch = null;
    track.boundaryAskedEpoch = null;
    this.log.info("CompactionEngine", "边界模型重编完成", {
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
    const protectedStart = protectedStartPosition(snapshot.nodes, view.options.protectedRounds);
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
    const floorTokens = computeFloorTokens(snapshot, view.options.protectedRounds);
    const rawCompressible =
      view.rawRange !== null &&
      sumRangeTokens(snapshot, view.rawRange) >= view.options.minSegmentTokens;
    const rebaseCompressible =
      view.rebaseRange !== null &&
      sumRangeTokens(snapshot, view.rebaseRange) >= view.options.minSegmentTokens;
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
      nextAction = "剪报机会在下一步自动成批装订，无需操作。";
    } else if (gate.action === "nudge_clip") {
      nextAction = "剪报机会在下一步自动补页，无需操作。";
    } else if (gate.action === "nudge_rebase") {
      nextAction =
        track.boundaryFallbackEpoch === view.state.rebaseEpoch
          ? "已经到压缩上限，等待边界兜底的最后重编。"
          : "剪报机会在下一步自动整本重编，无需操作。";
    } else if (gate.action === "force") {
      nextAction = "剪报机正在强制收桌。";
    } else if (gate.action === "reject") {
      nextAction = "剪报册太厚，已超出当前窗口的硬预算。";
    }

    const pendingLayout = view.clipPlan
      ? view.clipPlan.segments.map((segment, index) => {
          const startIdx = snapshot.nodes.findIndex((node) => node.seq === segment.startSeq);
          const endIdx = snapshot.nodes.findIndex((node) => node.seq === segment.endSeq);
          const endpoints = startIdx >= 0 && endIdx >= 0
            ? rangeEndpointRefs(session, snapshot.nodes, startIdx, endIdx)
            : {};
          const range = endpoints.rangeStartRef !== undefined && endpoints.rangeEndRef !== undefined
            ? rangeLabel(endpoints.rangeStartRef, endpoints.rangeEndRef)
            : `seq ${segment.startSeq}–${segment.endSeq}`;
          return {
            ref: peekSessionRef(session, "c", index),
            range,
            tokens: segment.tokens,
          };
        })
      : null;

    return {
      status: "ok",
      on_desk: view.rawRange
        ? view.rawRange.endIdx - view.rawRange.startIdx + 1
        : 0,
      clipped_pages: view.state.checkpoints.length,
      protected_rounds: view.options.protectedRounds,
      desk_weight: deskWeight,
      book_weight: bookWeight,
      tail_weight: tailWeight,
      total_weight: snapshot.totalTokens,
      pending_layout: pendingLayout,
      next_action: nextAction,
    };
  }

  private rankArchiveMatches(
    query: string,
    pages: readonly ArchivedPage[],
    events: readonly SessionEvent[],
  ): ArchiveSearchHit[] {
    const needle = query.trim();
    if (!needle) return [];
    const nativeRank = this.native.rankArchive;
    if (typeof nativeRank === "function") {
      try {
        const docs = buildArchiveSearchDocs(pages, events);
        if (docs.length > 0) {
          const raw = nativeRank.call(this.native, JSON.stringify({ query: needle, docs }));
          const parsed = raw ? (JSON.parse(raw) as { hits?: Array<{ ref?: unknown }> }) : null;
          const refs = Array.isArray(parsed?.hits)
            ? parsed.hits
                .map((hit) => hit?.ref)
                .filter((ref): ref is string => typeof ref === "string")
            : [];
          const ranked: ArchiveSearchHit[] = [];
          for (const ref of refs) {
            if (ranked.length >= 5) break;
            const page = findArchivedPage(pages, ref);
            if (page) ranked.push(archiveSearchHitForPage(page, events, needle));
          }
          if (ranked.length > 0) return ranked;
        }
      } catch (error) {
        this.log.warn("CompactionEngine", "Rust 档案馆排序失败，回退线性检索", {
          error: errorText(error),
        });
      }
    }
    return searchArchivedPages(pages, events, needle, 5);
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
    const matches = this.rankArchiveMatches(query, pages, events);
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
    const session = agent.session;
    const route = await this.resolveRoute(session, agent.options, undefined, signal);
    const defaultBudget = route.runtime.protection.recallDefaultTokens;
    const requestedBudget = typeof record.max_tokens === "number"
      ? record.max_tokens
      : defaultBudget;
    const budget = Number.isFinite(requestedBudget) && requestedBudget > 0
      ? Math.floor(requestedBudget)
      : defaultBudget;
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
        summary: "这一页没能比原文更薄，剪报机没有落页。",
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






















