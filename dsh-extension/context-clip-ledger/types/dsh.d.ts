// types/dsh.d.ts —— DSH 宿主 API 的最小环境声明（按 @deepseek-ai/dsh 0.2.2-rc.5 实测签名）
//
// 只声明本插件用到的部分；真实运行由宿主提供实现。
// 事件名来自 dsh-agent / dsh-tools 的 d.ts（不是自造名）。

declare module "@deepseek-ai/cordis" {
  export interface ToolRunContext {
    signal?: AbortSignal;
    [k: string]: unknown;
  }

  export interface ToolSchemaLike {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }

  export interface ToolDefinitionLike extends ToolSchemaLike {
    output: { schema: Record<string, unknown>; [k: string]: unknown };
    execute(args: unknown, exec: ToolRunContext): Promise<unknown>;
  }

  export interface ToolsService {
    register(definition: ToolDefinitionLike, options?: unknown): () => void;
  }

  export interface HostMessage {
    role: string;
    content: string;
    [k: string]: unknown;
  }

  export interface Context {
    logger: {
      debug?(message: string): void;
      info(message: string): void;
      warn(message: string): void;
      error(message: string): void;
    };
    /** 注入依赖服务；依赖未就绪时回调延后执行 */
    inject(deps: string[], callback: (ctx: Context) => void): void;
    on(event: string, handler: (...args: any[]) => any): () => void;
    provide(name: string, service: unknown): void;
    effect(fn: () => () => void): void;
    tools: ToolsService;
    /** @deepseek-ai/dsh-compaction 提供；compactRegion 负责真正改写会话历史 */
    compaction?: {
      compactRegion(start: number, end: number, agent: unknown, signal?: AbortSignal): Promise<unknown>;
      summarize?: (input: unknown, agent: unknown, signal?: AbortSignal) => Promise<unknown>;
      [k: string]: unknown;
    };
    /** @deepseek-ai/dsh-token-meter 提供 */
    tokenMeter?: Record<string, unknown>;
    [k: string]: unknown;
  }
}

declare module "@deepseek-ai/dsh-agent" {
  export interface Agent {
    id?: string;
    sessionId?: string;
    [k: string]: unknown;
  }
}
declare module "@deepseek-ai/dsh-session";
declare module "@deepseek-ai/dsh-tools";
declare module "@deepseek-ai/dsh-llm";
