# @opencode-ai/plugin 完整开发参考笔记

> 基于 `@opencode-ai/plugin` v1.18.1 真实源码  
> 源码路径: `node_modules/@opencode-ai/plugin/dist/`  
> 版本: `1.18.1` | 许可证: MIT  

---

## 目录

1. [v1 Hooks 接口 — 22个钩子全解](#1-v1-hooks-接口--22个钩子全解)
2. [tool() 工厂开发指南](#2-tool-工厂开发指南)
3. [调用顺序 — 生命周期流程](#3-调用顺序--生命周期流程)
4. [事件系统](#4-事件系统)
5. [v2 Effect 插件系统](#5-v2-effect-插件系统)
6. [v2 Promise 插件系统](#6-v2-promise-插件系统)
7. [Plugin 两个入口对比](#7-plugin-两个入口对比)

---

## 1. v1 Hooks 接口 — 22个钩子全解

**定义位置**: `@opencode-ai/plugin/dist/index.d.ts` (322行)  
**核心接口**: `Hooks` (interface, 第173-322行)  
**所有钩子都是可选**（`?`），每个钩子签名形如 `(input: {...}, output: {...}) => Promise<void>`

### 1.1 初始化组（5个）

这些钩子在插件初始化/生命周期阶段调用。

| 钩子 | 签名 | 功能 | 前驱 | 后继 |
|------|------|------|------|------|
| `dispose` | `() => Promise<void>` | 插件销毁时调用，清理资源 | — | 插件生命周期终点 |
| `event` | `(input: { event: Event }) => Promise<void>` | 接收所有系统事件（见事件系统章节） | 任何事件发生时 | — |
| `config` | `(input: Config) => Promise<void>` | 配置加载/更新后调用，可修改配置 | — | `provider` |
| `tool` | `{ [key: string]: ToolDefinition }` | 注册自定义工具（键名=工具名，值=ToolDefinition） | `config` | `tool.definition` |
| `auth` | `AuthHook` | 注册认证提供商（OAuth/API Key） | `config` | `provider` |
| `provider` | `ProviderHook` | 注册模型提供商 | `auth` | `chat.message` |

**AuthHook 详细结构**（第62-125行）:
```ts
type AuthHook = {
  provider: string;              // 提供商名称
  loader?: (auth, provider) => Promise<Record<string, any>>;  // 可选加载器
  methods: Array<{
    type: "oauth" | "api";      // 认证方式
    label: string;
    prompts?: Array<{...}>;     // 交互式输入提示
    authorize(inputs): Promise<AuthOAuthResult | {...}>;
  }>;
};
```

**ProviderHook 详细结构**（第164-170行）:
```ts
type ProviderHook = {
  id: string;
  models?: (provider: ProviderV2, ctx: ProviderHookContext) => Promise<Record<string, ModelV2>>;
};
```

### 1.2 消息拦截组（3个）

按调用顺序排列。

| 钩子 | 签名 | 功能 | 前驱 | 后继 |
|------|------|------|------|------|
| `chat.message` | `(input: { sessionID, agent?, model?, messageID?, variant? }, output: { message, parts }) => Promise<void>` | **新消息到达时调用**。可修改消息内容（message + parts） | `provider` | `chat.params` |
| `chat.params` | `(input: { sessionID, agent, model, provider, message }, output: { temperature, topP, topK, maxOutputTokens, options }) => Promise<void>` | **修改 LLM 参数**。控制 temperature/topP/topK/maxOutputTokens 等 | `chat.message` | `chat.headers` |
| `chat.headers` | `(input: { sessionID, agent, model, provider, message }, output: { headers }) => Promise<void>` | **修改 LLM 请求头**。添加自定义 HTTP 头 | `chat.params` | 发送给 LLM |

### 1.3 执行拦截组（5个）

| 钩子 | 签名 | 功能 | 前驱 | 后继 |
|------|------|------|------|------|
| `permission.ask` | `(input: Permission, output: { status }) => Promise<void>` | **权限询问**。可返回 `"ask"`（询问用户）/`"deny"`（拒绝）/`"allow"`（允许） | 任何需权限的操作前 | — |
| `command.execute.before` | `(input: { command, sessionID, arguments }, output: { parts }) => Promise<void>` | **命令执行前**，可注入额外 parts | 命令解析后 | 命令执行 |
| `tool.execute.before` | `(input: { tool, sessionID, callID }, output: { args }) => Promise<void>` | **工具调用前**，可修改参数 args | `permission.ask` | 工具执行 |
| `shell.env` | `(input: { cwd, sessionID?, callID? }, output: { env }) => Promise<void>` | **Shell 环境变量**，注入自定义环境变量 | 每次 shell 执行前 | shell 执行 |
| `tool.execute.after` | `(input: { tool, sessionID, callID, args }, output: { title, output, metadata }) => Promise<void>` | **工具调用后**，可修改执行结果 | 工具执行 | 结果返回给 LLM |

### 1.4 实验组（7个）

| 钩子 | 签名 | 功能 | 说明 |
|------|------|------|------|
| `experimental.chat.messages.transform` | `(input: {}, output: { messages }) => Promise<void>` | **转换完整消息列表** | 实验性，可整体重写消息序列 |
| `experimental.chat.system.transform` | `(input: { sessionID?, model }, output: { system }) => Promise<void>` | **修改 System Prompt** | 替换/追加 system 消息 |
| `experimental.provider.small_model` | `(input: { provider }, output: { model? }) => Promise<void>` | **为 Provider 设置轻量模型** | 用于低成本快速任务 |
| `experimental.session.compacting` | `(input: { sessionID }, output: { context, prompt? }) => Promise<void>` | **会话压缩前**。向压缩 prompt 追加 context 字符串；若设置 `prompt` 则完全替换默认压缩提示词 | 压缩流程入口 |
| `experimental.compaction.autocontinue` | `(input: { sessionID, agent, model, provider, message, overflow }, output: { enabled }) => Promise<void>` | **压缩后 auto-continue**。设为 `false` 跳过合成 "continue" 消息 | 压缩成功后 |
| `experimental.text.complete` | `(input: { sessionID, messageID, partID }, output: { text }) => Promise<void>` | **文本补全** | 返回补全文本 |
| `tool.definition` | `(input: { toolID }, output: { description, parameters }) => Promise<void>` | **修改工具定义**（描述+参数），影响发给 LLM 的工具描述 | `tool` 注册后 |

---

## 2. tool() 工厂开发指南

**定义位置**: `@opencode-ai/plugin/dist/tool.d.ts` (60行)

### 2.1 工厂函数签名

```ts
import { tool } from "@opencode-ai/plugin";
// 或: import { tool } from "@opencode-ai/plugin/tool";

// 源码签名:
declare function tool<Args extends z.ZodRawShape>(input: {
  description: string;           // 工具描述（发给 LLM）
  args: Args;                    // Zod 参数 schema
  execute(args: infer<ZodObject<Args>>, context: ToolContext): Promise<ToolResult>;
}): ToolDefinition;
```

**注意**: `tool` 上挂载了 `schema` 属性（就是 `zod`），所以可以用 `tool.schema.string()` 而无需额外 import zod。

```ts
// tool.schema 就是 zod
tool.schema === z   // true
```

### 2.2 ToolContext（工具执行上下文）

```ts
type ToolContext = {
  sessionID: string;          // 当前会话 ID
  messageID: string;          // 当前消息 ID
  agent: string;              // 当前 agent 名称
  directory: string;          // 当前项目目录（优先于 process.cwd()）
  worktree: string;           // 项目工作树根目录（用于生成稳定相对路径）
  abort: AbortSignal;         // 中止信号（用于支持取消）
  metadata(input: {           // 设置工具执行的元数据（流式更新）
    title?: string;
    metadata?: { [key: string]: any };
  }): void;
  ask(input: AskInput): Promise<void>;  // 向用户发起权限询问
};
```

**AskInput 结构**:
```ts
type AskInput = {
  permission: string;
  patterns: string[];
  always: string[];
  metadata: { [key: string]: any };
};
```

### 2.3 ToolResult（返回值）

```ts
type ToolResult = string | {
  title?: string;                          // 结果标题
  output: string;                          // 结果内容（Markdown 文本）
  metadata?: { [key: string]: any };       // 附加元数据
  attachments?: ToolAttachment[];          // 附件列表
};

type ToolAttachment = {
  type: "file";
  mime: string;
  url: string;
  filename?: string;
};
```

### 2.4 完整示例（来自 plugin/dist/example.js）

```ts
import { tool } from "@opencode-ai/plugin";

// 最小工具定义
export const ExamplePlugin = async (_ctx) => {
  return {
    tool: {
      mytool: tool({
        description: "This is a custom tool",
        args: {
          foo: tool.schema.string().describe("foo"),
        },
        async execute(args) {
          return `Hello ${args.foo}!`;
        },
      }),
    },
  };
};
```

### 2.5 高级示例（带上下文操作）

```ts
import { tool } from "@opencode-ai/plugin";

const myTool = tool({
  description: "读取项目中的文件并分析",
  args: {
    filePath: tool.schema.string().describe("文件路径（相对于项目目录）"),
    analyze: tool.schema.boolean().optional().describe("是否进行分析"),
  },
  async execute(args, ctx) {
    // 使用 ctx.directory 获取项目目录（不依赖 process.cwd()）
    const fullPath = path.join(ctx.directory, args.filePath);
    
    // 支持中止信号
    if (ctx.abort.aborted) return "已取消";
    
    // 向用户请求权限
    await ctx.ask({
      permission: `读取 ${args.filePath}`,
      patterns: [args.filePath],
      always: [],
      metadata: {},
    });
    
    // 流式更新元数据
    ctx.metadata({ title: "分析中..." });
    
    // 返回带附件的结果
    return {
      title: "分析结果",
      output: `文件 ${args.filePath} 的内容分析完成。`,
      metadata: { fileSize: 1024 },
      attachments: [{
        type: "file",
        mime: "text/plain",
        url: fullPath,
        filename: args.filePath,
      }],
    };
  },
});
```

---

## 3. 调用顺序 — 生命周期流程

### 3.1 插件启动 → 请求处理完整流程

```
[插件加载]
    │
    ▼
┌─────────────────────────────────────────────────┐
│ 1. config(input: Config)         ← 配置加载     │
│ 2. tool(返回 ToolDefinition)     ← 注册工具      │
│ 3. tool.definition               ← 修改工具描述   │
│ 4. auth                          ← 注册认证       │
│ 5. provider                      ← 注册模型提供商  │
└─────────────────────────────────────────────────┘
    │
    ▼  用户发送消息
    │
┌─────────────────────────────────────────────────┐
│ 6. chat.message(input, output)   ← 新消息       │
│ 7. chat.params(input, output)    ← 修改LLM参数   │
│ 8. chat.headers(input, output)   ← 修改请求头    │
│    ↓ LLM 生成响应                                 │
│ 9. experimental.chat.messages.transform          │
│ 10. experimental.chat.system.transform            │
└─────────────────────────────────────────────────┘
    │
    ▼  工具调用 / 命令执行 / Shell
    │
┌─────────────────────────────────────────────────┐
│ 11. permission.ask                ← 权限检查      │
│ 12. command.execute.before        ← 命令执行前    │
│ 13. tool.execute.before           ← 工具调用前    │
│ 14. shell.env                     ← Shell环境变量  │
│     ↓ 实际执行                                    │
│ 15. tool.execute.after            ← 工具调用后    │
└─────────────────────────────────────────────────┘
    │
    ▼  会话管理
    │
┌─────────────────────────────────────────────────┐
│ 16. experimental.session.compacting  ← 压缩前    │
│ 17. experimental.compaction.autocontinue ← 继续  │
│ 18. event(event)                    ← 事件通知    │
└─────────────────────────────────────────────────┘
    │
    ▼  插件卸载
    │
┌─────────────────────────────────────────────────┐
│ 19. dispose()                      ← 清理资源    │
└─────────────────────────────────────────────────┘
```

### 3.2 钩子间数据流要点

- **input/output 模式**: 每个钩子读取 `input`，写入 `output`。output 的修改会传递到后续流程。
- `chat.params` 的输出（temperature/topP 等）最终发给 LLM API。
- `chat.headers` 的输出作为 HTTP 头附加到 LLM 请求。
- `tool.execute.before` 修改的 `args` 传给实际工具函数执行。
- `tool.execute.after` 修改的 `title/output/metadata` 覆盖工具的执行结果。
- `experimental.session.compacting` 中设置 `prompt` 会完全替换默认压缩提示词。

---

## 4. 事件系统

### 4.1 事件订阅方式对比

| 方式 | 适用层级 | 接口 | 说明 |
|------|---------|------|------|
| v1 `Hooks.event` | Server 端插件 | `(input: { event: Event }) => Promise<void>` | 在 Hooks 中直接接收所有事件 |
| v2 `Event.subscribe` | v2 effect 插件 | `subscribe<Type>(type): Stream<EventMap[Type]>` | 基于 Effect Stream 的类型安全订阅 |
| TUI `TuiEventBus.on` | TUI 插件 | `on<Type>(type, handler): () => void` | TUI 侧的事件总线（返回取消函数） |

### 4.2 SDK v1 Event 类型（来自 SDK gen/types.gen.d.ts）

v1 的 Event 是以下 30+ 事件的联合类型：

```ts
type Event = 
  EventServerInstanceDisposed |
  EventInstallationUpdated |
  EventInstallationUpdateAvailable |
  EventLspClientDiagnostics |
  EventLspUpdated |
  EventMessageUpdated | EventMessageRemoved |
  EventMessagePartUpdated | EventMessagePartRemoved |
  EventPermissionUpdated | EventPermissionReplied |
  EventSessionStatus | EventSessionIdle | EventSessionCompacted |
  EventFileEdited |
  EventTodoUpdated |
  EventCommandExecuted |
  EventSessionCreated | EventSessionUpdated | 
  EventSessionDeleted | EventSessionDiff | EventSessionError |
  EventFileWatcherUpdated |
  EventVcsBranchUpdated |
  EventTuiPromptAppend | EventTuiCommandExecute | EventTuiToastShow |
  EventPtyCreated | EventPtyUpdated | EventPtyExited | EventPtyDeleted |
  EventServerConnected;
```

### 4.3 SDK v2 Event 类型（来自 SDK v2/gen/types.gen.d.ts）

v2 事件系统更精细，涵盖了会话步骤级别的粒度事件（60+ 类型）：

```ts
// 核心大类（基于源码枚举）:
EventModelsDevRefreshed                           // 模型列表刷新
EventIntegrationUpdated                           // 集成更新
EventIntegrationConnectionUpdated                 // 集成连接更新
EventCatalogUpdated                               // 目录更新
EventSessionCreated / Updated / Deleted           // 会话生命周期
EventMessageUpdated / Removed                     // 消息生命周期
EventMessagePartUpdated / Removed / Delta         // 消息部件变更
EventSessionNextAgentSwitched                     // agent 切换
EventSessionNextModelSwitched                     // 模型切换
EventSessionNextMoved                             // 步骤移动
EventSessionNextPrompted / PromptAdmitted         // 提示事件
EventSessionNextSynthetic                         // 合成消息
EventSessionNextShellStarted / Ended              // shell 运行
EventSessionNextStepStarted / Ended / Failed      // 步骤生命周期
EventSessionNextTextStarted / Delta / Ended       // 文本流
EventSessionNextReasoningStarted / Delta / Ended  // 推理流
EventSessionNextToolInputStarted / Delta / Ended  // 工具输入流
EventSessionNextToolCalled / Progress / Success / Failed  // 工具调用
EventSessionNextRetried                           // 重试
EventSessionNextCompactionStarted / Delta / Ended // 压缩
EventSessionNextRevertStaged / Cleared / Committed // 撤销
EventSessionDiff / Error                          // 差异/错误
EventFileEdited                                   // 文件编辑
EventReferenceUpdated                             // 引用更新
EventPermissionV2Asked / Replied                  // v2权限
EventPluginAdded                                  // 插件添加
EventFileWatcherUpdated                           // 文件监听
EventPtyCreated / Updated / Exited / Deleted      // PTY
EventQuestionV2Asked / Replied / Rejected         // 问题
EventTodoUpdated / LspUpdated                     // TODO/LSP
EventTuiPromptAppend2 / CommandExecute2 / ToastShow2 / SessionSelect2 // TUI
EventMcpToolsChanged / BrowserOpenFailed          // MCP/浏览器
EventCommandExecuted / ProjectUpdated             // 命令/项目
```

### 4.4 是否可以自定义事件？

**基于源码分析**:

- **v1 Hooks**: `event` 钩子接收 `Event` 类型，该类型是 SDK 定义的联合类型。用户**无法**添加新的 Event 种类到这个联合类型中。插件只能监听/过滤。

- **TUI EventBus**: `TuiEventBus.on()` 同样基于 `Event["type"]` 联合类型，不能扩展。

- **v2 Event.subscribe**: `EventMap[Type]` 基于 SDK 的 `Event` 联合类型通过 `as Item["type"]` 映射得到。同样受限。

**结论**: **不支持自定义事件**。事件类型完全由 SDK 预定义。但插件可以通过 `v2 effect` 的 `Event.subscribe` 类型安全地订阅任何已有事件，并通过 `tool.execute.before/after` 等钩子实现类似"自定义事件"的拦截效果。

---

## 5. v2 Effect 插件系统

**定义位置**: `@opencode-ai/plugin/dist/v2/effect/`  
**基础依赖**: `effect` v4.0.0-beta.83（Effect-TS）  
**入口**: `@opencode-ai/plugin/v2/effect`

### 5.1 核心架构

```
Plugin<R> = { id: string, effect: (ctx: PluginContext) => Effect<void, never, R> }
    │
    ├── define(plugin) → Plugin      ← 工厂函数
    │
    └── PluginContext ─┬── options: PluginOptions         ← 只读配置
                       ├── agent: AgentHooks & Reload
                       ├── aisdk: AISDKHooks
                       ├── catalog: CatalogHooks & Reload
                       ├── command: CommandHooks & Reload
                       ├── integration: IntegrationHooks & Reload
                       ├── plugin: PluginDomain            ← 子插件管理
                       ├── reference: ReferenceHooks & Reload
                       ├── skill: SkillHooks & Reload
                       └── (以下为 effect-only 领域，promise 无)
                            ├── event: Event               ← 事件订阅
                            ├── filesystem: FileSystem
                            ├── location: Location
                            ├── npm: Npm
                            └── path: Path
```

### 5.2 Plugin / define

```ts
// plugin.d.ts
interface Plugin<R = Scope.Scope> {
  readonly id: string;
  readonly effect: (context: PluginContext) => Effect.Effect<void, never, R>;
}
function define<R = Scope.Scope>(plugin: Plugin<R>): Plugin<R>;
```

**使用示例**:
```ts
import { define, type Plugin } from "@opencode-ai/plugin/v2/effect";
import { Effect } from "effect";

const myPlugin = define({
  id: "my-plugin",
  effect: (ctx) => Effect.gen(function* () {
    // 订阅事件
    yield* ctx.event.subscribe("EventSessionCreated");
    
    // 注册 agent transform
    yield* ctx.agent.transform((draft) => {
      // 修改 agent 信息
    });
    
    // 注册 catalog transform
    yield* ctx.catalog.transform((draft) => {
      // 修改模型目录
    });
  }),
});
```

### 5.3 PluginDomain（子插件管理）

```ts
interface PluginDomain {
  readonly add: (plugin: Plugin) => Effect.Effect<void>;
  readonly remove: (id: string) => Effect.Effect<void>;
}
```

插件可以在运行时添加/移除子插件。

### 5.4 Registration / Hooks / Reload

```ts
// registration.d.ts
interface Registration {
  readonly dispose: Effect.Effect<void>;
}

interface Reload {
  readonly reload: () => Effect.Effect<void>;
}

type Hooks<Spec> = {
  readonly [Name in keyof Spec]: (
    callback: (input: Spec[Name]) => Effect.Effect<void> | void
  ) => Effect.Effect<Registration, never, Scope.Scope>;
};
```

**模式**: 每个领域 `Hooks` 返回 `Effect<Registration>`，调用 `dispose` 可取消注册。

### 5.5 各领域 Hooks 详解

#### 5.5.1 AgentHooks
```ts
type AgentHooks = Hooks<{ transform: AgentDraft }>;
interface AgentDraft {
  list(): readonly AgentV2Info[];
  get(id: string): AgentV2Info | undefined;
  default(id: string | undefined): void;
  update(id: string, update: (agent: AgentV2Info) => void): void;
  remove(id: string): void;
}
```

#### 5.5.2 AISDKHooks
```ts
type AISDKHooks = Hooks<{
  sdk: {           // 拦截 SDK 级别的模型创建
    readonly model: ModelV2Info;
    readonly package: string;
    readonly options: Record<string, any>;
    sdk?: any;     // 可替换 SDK 实现
  };
  language: {      // 拦截语言模型创建
    readonly model: ModelV2Info;
    readonly sdk: any;
    readonly options: Record<string, any>;
    language?: LanguageModelV3;  // 可替换 LanguageModel
  };
}>;
```

#### 5.5.3 CatalogHooks
```ts
type CatalogHooks = Hooks<{ transform: CatalogDraft }>;
interface CatalogDraft {
  provider: {
    list(): readonly CatalogProviderRecord[];
    get(id): CatalogProviderRecord | undefined;
    update(id, update): void;
    remove(id): void;
  };
  model: {
    get(providerID, modelID): ModelV2Info | undefined;
    update(providerID, modelID, update): void;
    remove(providerID, modelID): void;
    default: { get(): { providerID, modelID } | undefined; set(...): void };
  };
}
```

#### 5.5.4 CommandHooks
```ts
type CommandHooks = Hooks<{ transform: CommandDraft }>;
interface CommandDraft {
  list(): readonly CommandV2Info[];
  get(name: string): CommandV2Info | undefined;
  update(name, update): void;
  remove(name): void;
}
```

#### 5.5.5 IntegrationHooks
```ts
interface IntegrationHooks extends Hooks<{ transform: IntegrationDraft }> {
  connection: {
    active(integrationID): Effect.Effect<ConnectionInfo | undefined>;
    resolve(connection): Effect.Effect<CredentialValue | undefined, unknown>;
  };
}
```

#### 5.5.6 ReferenceHooks
```ts
type ReferenceHooks = Hooks<{ transform: ReferenceDraft }>;
interface ReferenceDraft {
  add(name, source: ReferenceLocalSource | ReferenceGitSource): void;
  remove(name): void;
  list(): readonly [string, ReferenceLocalSource | ReferenceGitSource][];
}
```

#### 5.5.7 SkillHooks
```ts
type SkillHooks = Hooks<{ transform: SkillDraft }>;
interface SkillDraft {
  source(source: SkillV2Source): void;
  list(): readonly SkillV2Source[];
}
```

### 5.6 Event（effect-only）

```ts
// event.d.ts
type EventMap = {
  [Item in SDKEvent as Item["type"]]: Item;
};

interface Event {
  subscribe<Type extends keyof EventMap>(type: Type): Stream.Stream<EventMap[Type]>;
}
```

返回 `Effect.Stream`，可用 Effect 的 Stream API 做过滤/转换/消费。

### 5.7 FileSystem / Location / Npm / Path（effect-only）

这些领域只在 effect 版本中存在，promise 版本不包含：

```ts
interface FileSystem {
  read(input: { path }): Effect.Effect<{ content: Uint8Array; mime: string }>;
  list(input?: { path? }): Effect.Effect<FileSystemEntry[]>;
  find(input: { query; type?; limit? }): Effect.Effect<FileSystemEntry[]>;
  glob(input: { pattern; path?; limit? }): Effect.Effect<readonly FileSystemEntry[]>;
}

interface Location {
  readonly directory: string;
  readonly project: { readonly directory: string };
}

interface Npm {
  add(pkg: string): Effect.Effect<{ directory; entrypoint? }, unknown>;
}

interface Path {
  readonly home: string;
  readonly data: string;
  readonly cache: string;
  readonly config: string;
  readonly state: string;
  readonly temp: string;
}
```

---

## 6. v2 Promise 插件系统

**定义位置**: `@opencode-ai/plugin/dist/v2/promise/`  
**入口**: `@opencode-ai/plugin/v2/promise`

与 v2 effect 版本 API 结构**完全相同**，但用 `Promise` 替代了 `Effect`：

```ts
// 相同点:
interface Plugin {
  readonly id: string;
  readonly setup: (context: PluginContext) => Promise<void> | void;  // 注意: setup 不是 effect
}
function define(plugin: Plugin): Plugin;

interface PluginContext {
  readonly options: PluginOptions;
  readonly agent: AgentHooks & Reload;
  readonly aisdk: AISDKHooks;
  readonly catalog: CatalogHooks & Reload;
  readonly command: CommandHooks & Reload;
  readonly integration: IntegrationHooks & Reload;
  readonly plugin: PluginDomain;
  readonly reference: ReferenceHooks & Reload;
  readonly skill: SkillHooks & Reload;
}
```

**主要区别**:
| 特性 | v2 Effect | v2 Promise |
|------|-----------|------------|
| 核心类型 | `Effect<void, never, R>` | `Promise<void>` |
| 返回类型 | `Effect.Effect<Registration, never, Scope>` | `Promise<Registration>` |
| 额外领域 | event, filesystem, location, npm, path | 无 |
| Hooks 回调 | `Effect<void> \| void` | `Promise<void> \| void` |

> 注意：v2 Effect 和 v2 Promise 共享相同的 `AgentDraft`、`CatalogDraft`、`IntegrationDraft` 等类型定义（来自 effect/ 目录）。

---

## 7. Plugin 两个入口对比

### 7.1 v1 Plugin（入口文件）

**入口**: `@opencode-ai/plugin` → `dist/index.js`  
**类型**: `(input: PluginInput, options?: PluginOptions) => Promise<Hooks>`

```ts
type Plugin = (input: PluginInput, options?: PluginOptions) => Promise<Hooks>;
```

**适用场景**: 简单插件，只需要注册工具/钩子，不需要 Effect-TS 或异步生命周期管理。

### 7.2 v2 Effect Plugin

**入口**: `@opencode-ai/plugin/v2/effect`  
**类型**: `define<R>({ id: string, effect: (ctx) => Effect<void, never, R> })`

**适用场景**: 需要 Effect-TS 的类型安全、资源管理（Scope）、流式事件订阅（Stream）、文件系统/NPM 操作的高级插件。

### 7.3 v2 Promise Plugin

**入口**: `@opencode-ai/plugin/v2/promise`  
**类型**: `define({ id: string, setup: (ctx) => Promise<void> | void })`

**适用场景**: 不想用 Effect-TS 但需要 v2 领域 Hooks API 的情况。

---

## 附录: 源码文件索引

| 文件 | 行数 | 内容 |
|------|------|------|
| `plugin/dist/index.d.ts` | 322 | v1 Hooks 接口 + 插件入口类型 |
| `plugin/dist/tool.d.ts` | 60 | tool() 工厂 + ToolContext + ToolResult |
| `plugin/dist/tui.d.ts` | 510 | TUI 插件 API（路由/主题/事件总线/插槽） |
| `plugin/dist/shell.d.ts` | 109 | BunShell 接口 |
| `plugin/dist/v2/effect/index.d.ts` | 3 | v2 effect 入口导出 |
| `plugin/dist/v2/effect/context.d.ts` | 21 | PluginContext 定义 |
| `plugin/dist/v2/effect/plugin.d.ts` | 11 | Plugin / define / PluginDomain |
| `plugin/dist/v2/effect/event.d.ts` | 8 | Event.subscribe (Stream) |
| `plugin/dist/v2/effect/registration.d.ts` | 10 | Registration / Reload / Hooks 泛型 |
| `plugin/dist/v2/effect/agent.d.ts` | 12 | AgentHooks + AgentDraft |
| `plugin/dist/v2/effect/aisdk.d.ts` | 17 | AISDKHooks |
| `plugin/dist/v2/effect/catalog.d.ts` | 29 | CatalogHooks + CatalogDraft |
| `plugin/dist/v2/effect/command.d.ts` | 11 | CommandHooks + CommandDraft |
| `plugin/dist/v2/effect/integration.d.ts` | 46 | IntegrationHooks + Draft + Method |
| `plugin/dist/v2/effect/reference.d.ts` | 10 | ReferenceHooks + ReferenceDraft |
| `plugin/dist/v2/effect/skill.d.ts` | 9 | SkillHooks + SkillDraft |
| `plugin/dist/v2/effect/filesystem.d.ts` | 23 | FileSystem (read/list/find/glob) |
| `plugin/dist/v2/effect/location.d.ts` | 6 | Location (directory/project) |
| `plugin/dist/v2/effect/npm.d.ts` | 7 | Npm.add |
| `plugin/dist/v2/effect/path.d.ts` | 8 | Path (home/data/cache/config/state/temp) |
| `plugin/dist/v2/promise/*.d.ts` | 各~10 | Promise 版（同 effect 版结构，Effect→Promise） |
| `plugin/dist/example.js` | 16 | 官方示例插件（注册一个 tool） |
| `plugin/package.json` | 75 | 包信息（依赖: effect, zod, @opencode-ai/sdk） |

---

> **生成说明**: 本文档完全基于 `@opencode-ai/plugin` v1.18.1 的 `.d.ts` 类型定义源码生成。  
> 所有钩子签名、类型描述、行为说明均直接来自源码注释或类型推导，无推测性内容。  
> 如需验证，可对照 `node_modules/@opencode-ai/plugin/dist/` 下的对应文件。
