// test/helpers/dsh-harness.ts —— 真实 DSH 内核的进程内测试夹具
//
// 用真实 SessionStore / SessionData / TokenMeter / SystemPrompt / ToolsService / sessionData 状态机，
// 只把与网络和模型调用相关的最小 llm.resolveModelInfo 换成可控窗口。
// 不是"假引擎"：token 计量、surface 校验、compaction 状态 fold、事件落盘全部走 DSH 真实现。

import { Context, Service } from "@deepseek-ai/cordis";
import { checkSessionLog, SessionId, type Session, type SessionEvent } from "@deepseek-ai/dsh-session";
import {
  ArraySessionData,
  SessionDataService,
  type SessionData,
  type SessionDataCreateOptions,
} from "@deepseek-ai/dsh-session-data";
import type { SessionHeader } from "@deepseek-ai/dsh-session";
import { SessionStore } from "@deepseek-ai/dsh-session-store";
import SessionProjectionRegistry from "@deepseek-ai/dsh-session-projection";
import TokenMeter from "@deepseek-ai/dsh-token-meter";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import ToolsService from "@deepseek-ai/dsh-tools";
import { NativeToolRegistry } from "@deepseek-ai/dsh-tools/pipeline";
import type { Agent } from "@deepseek-ai/dsh-agent";
import {
  ClipLedgerCompactionEngine,
  type ClipLedgerConfig,
} from "../../ts-dsh/compaction-engine.ts";

class MemorySessionDataService extends SessionDataService {
  protected override async createData(
    header: SessionHeader,
    options: SessionDataCreateOptions,
  ): Promise<SessionData> {
    const log = checkSessionLog(
      header.id,
      header,
      options.seed,
      options.inheritedEventCount,
      "snapshot",
    );
    return new ArraySessionData(log, this);
  }

  override async open(): Promise<SessionData> {
    throw new Error("memory harness does not support reopen");
  }
}

interface StubLlmConfig {
  contextWindow?: number;
  defaultMaxTokens?: number;
  failFirst?: number;
}

class StubLlmService extends Service {
  private failed = 0;

  constructor(ctx: Context, private readonly config: StubLlmConfig = {}) {
    super(ctx, "llm");
  }

  async resolveModelInfo(provider: string, model: string) {
    if (this.config.failFirst !== undefined && this.failed < this.config.failFirst) {
      this.failed += 1;
      throw new Error("transient resolveModelInfo failure");
    }
    return {
      provider,
      id: model,
      name: model,
      ...(this.config.contextWindow === undefined
        ? {}
        : { context: { contextWindow: this.config.contextWindow } }),
      ...(this.config.defaultMaxTokens === undefined
        ? {}
        : { defaultMaxTokens: this.config.defaultMaxTokens }),
    };
  }
}

export interface DshHarnessOptions {
  contextWindow?: number;
  defaultMaxTokens?: number;
  llmFailures?: number;
  engine?: ClipLedgerConfig;
}

export interface DshHarness {
  readonly ctx: Context;
  readonly engine: ClipLedgerCompactionEngine;
  readonly tools: ToolsService;
  createSession(id: string): Promise<Session>;
  appendSystemHead(session: Session): void;
  addRound(session: Session, turn: number, userText: string, assistantText: string): void;
  closeTurn(session: Session, turn: number): void;
  agentFor(session: Session): Agent;
}

export async function createDshHarness(options: DshHarnessOptions = {}): Promise<DshHarness> {
  const ctx = new Context();
  ctx.plugin(MemorySessionDataService);
  ctx.plugin(SessionProjectionRegistry);
  ctx.plugin(TokenMeter);
  ctx.plugin(SessionStore);
  ctx.plugin(StubLlmService, {
    ...(options.contextWindow === undefined ? {} : { contextWindow: options.contextWindow }),
    ...(options.defaultMaxTokens === undefined ? {} : { defaultMaxTokens: options.defaultMaxTokens }),
    ...(options.llmFailures === undefined ? {} : { failFirst: options.llmFailures }),
  });
  ctx.plugin(SystemPrompt);
  ctx.plugin(ToolsService);
  ctx.plugin(ClipLedgerCompactionEngine, {
    protectedRounds: 1,
    ...options.engine,
  });

  for (let i = 0; i < 100; i += 1) {
    if (
      ctx.get("compaction") !== undefined &&
      ctx.get("sessions") !== undefined &&
      ctx.get("tools") !== undefined
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const tools = ctx.get("tools") as ToolsService | undefined;
  if (tools === undefined) throw new Error("DSH ToolsService did not activate");
  tools.setRoot(new NativeToolRegistry());
  for (let i = 0; i < 100; i += 1) {
    if (tools.getAll().length >= 4) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const engine = ctx.get("compaction") as ClipLedgerCompactionEngine | undefined;
  if (engine === undefined) throw new Error("ClipLedgerCompactionEngine did not activate");

  const openTurns = new WeakMap<Session, number>();

  const api: DshHarness = {
    ctx,
    engine,
    tools,
    async createSession(id: string): Promise<Session> {
      const data = await ctx.sessionData.create(SessionId(id));
      const session = ctx.sessions.prepare(data, { mode: "create" });
      ctx.sessions.enter(session);
      ctx.sessions.announce(session);
      return session;
    },
    appendSystemHead(session: Session): void {
      session.append(
        "system/message",
        {
          turn: 1,
          step: 1,
          message: {
            id: "sys-head" as never,
            role: "system",
            content: [{ type: "text", text: "system prompt" }],
            source: { kind: "system-prompt", sections: [] },
          },
        },
        { surfaceOp: "append" },
      );
    },
    addRound(session: Session, turn: number, userText: string, assistantText: string): void {
      const previous = openTurns.get(session);
      if (previous !== undefined) {
        session.append("turn/end", { turn: previous, reason: { kind: "completed" } });
      }
      session.append("turn/start", { turn });
      session.append("step/start", { turn, step: 1 });
      session.append(
        "user/message",
        {
          id: ("u-" + turn) as never,
          role: "user",
          content: [{ type: "text", text: userText }],
          source: { kind: "user" },
        },
        { surfaceOp: "append" },
      );
      session.append(
        "assistant/message",
        {
          turn,
          step: 1,
          message: {
            id: ("a-" + turn) as never,
            role: "assistant",
            content: [{ type: "text", text: assistantText }],
            source: { kind: "model", provider: "test", model: "test-model" },
          },
          stream: [],
        },
        { surfaceOp: "append" },
      );
      session.append("step/end", { turn, step: 1 });
      openTurns.set(session, turn);
    },
    closeTurn(session: Session, turn: number): void {
      if (openTurns.get(session) !== turn) return;
      session.append("turn/end", { turn, reason: { kind: "completed" } });
      openTurns.set(session, 0);
    },
    agentFor(session: Session): Agent {
      return {
        id: session.id,
        session,
        options: { provider: "test", model: "test-model" },
        runMaintenance: async <T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> => {
          return await task(new AbortController().signal);
        },
      } as unknown as Agent;
    },
  };
  return api;
}

export function eventsOf(session: Session): Promise<readonly SessionEvent[]> {
  return session.readEvents();
}




