# Pi-Agent ACP 扩展架构深度解读

> **范围**：排除 opencode-acp（OpenCode 平台），聚焦 pi-agent 扩展（billion-context-pi）与公共核心（acp-kernel）的实现流程与工作机制。

---

## 一、项目演进历史

```
opencode-acp (OpenCode 平台)
  │  最早实现，针对 OpenCode hook 系统深度耦合
  │  验证了 ACP 算法在真实工程场景的有效性（300M+ tokens/session）
  │
  ├─► billion-context-pi (Pi 平台)
  │    独立重写，适配 Pi 的 ExtensionAPI 事件系统
  │    保留相同的压缩算法思想，但代码完全独立
  │
  └─► acp-kernel (公共核心)
       从两个平台实现中提取的纯引擎
       零宿主依赖，MIT 许可
       被 billion-context-pi 以内联方式捆绑（bundle）
```

| 项目 | 平台 | 角色 | 许可 | 代码量 |
|------|------|------|------|--------|
| **opencode-acp** | OpenCode | 原始实现 + 平台适配 | MIT | ~1200 行 README |
| **billion-context-pi** | Pi | Pi 平台适配层 | MIT | 19 个源文件 |
| **acp-kernel** | 平台无关 | 纯压缩引擎核心 | MIT | 23 个源文件，167 测试 |

---

## 二、三层架构总览

```
┌──────────────────────────────────────────────────────────────┐
│                    Pi 终端 (TUI / RPC / JSON)                  │
│                                                              │
│  ┌──────────────────────────────────────────────────────┐   │
│  │              billion-context-pi (适配层)               │   │
│  │                                                      │   │
│  │  • 事件钩子注册 (session_start / context / ...)       │   │
│  │  • 消息格式转换 (AgentMessage ↔ CoreMessage)          │   │
│  │  • 工具注册 (compress / decompress / search / status) │   │
│  │  • 状态持久化 (SessionStateStore → .acp.json)         │   │
│  │  • 配置管理 (acp.json + 环境变量)                     │   │
│  │  • acp_delegate 子代理管理                            │   │
│  └──────────────────────┬───────────────────────────────┘   │
│                         │ 纯函数调用                          │
│  ┌──────────────────────┴───────────────────────────────┐   │
│  │                 acp-kernel (核心引擎)                  │   │
│  │                                                      │   │
│  │  • processTurn (9 阶段管道)                           │   │
│  │  • applyCompression (压缩决策执行)                     │   │
│  │  • decompress / search / status                       │   │
│  │  • Nudge 决策引擎 (阈值 + 增长门控)                     │   │
│  │  • 三层 LSM-tree 压缩 (T1→T2→T3)                      │   │
│  │  • 零 I/O，零宿主依赖                                  │   │
│  └──────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────┘
```

**核心设计原则**：acp-kernel 像 zip 库——输入数据，输出数据，不假设任何 agent/server/UI 存在。状态是显式的输入输出参数，宿主自行决定如何持久化。

---

## 三、acp-kernel 核心引擎详解

### 3.1 领域类型

```typescript
// 平台无关的消息抽象
type CoreMessage = {
  id: string;                          // 原始消息 ID
  role: "user" | "assistant" | "system" | "tool";
  contentType: "text" | "tool-call" | "tool-result" | "reasoning";
  text?: string;
  toolName?: string;                   // 用于受保护工具过滤
  toolCallId?: string;                 // 链接 tool-call ↔ tool-result
};

// 压缩块——模型生成的摘要替代原始消息
type CompressionBlock = {
  blockId: string;                     // "b0", "b1", ...
  tier: 1 | 2 | 3;                    // 三层 LSM-tree
  summary: string;                     // 模型生成的摘要文本
  directMessageIds: string[];          // 直接包含的消息 ID
  effectiveMessageIds: string[];       // 递归展开后的所有消息 ID
  directBlockIds: string[];            // 被消费的子块 ID
  active: boolean;                     // 是否仍在上下文中
  generation: "young" | "old";        // 代际（用于批量合并）
  survivedCount: number;              // 存活轮数
};

// 压缩状态——每轮输入输出的完整快照
type CompressionState = {
  blocks: CompressionBlock[];
  messageRefs: { byRaw: Record<string,string>; byRef: Record<string,string> };
  nudge: { /* 增长基线、锚点等 */ };
  stats: { tokensCompressed: number; compressionCount: number };
  nextBlockId: number;
  nextRunId: number;
};
```

### 3.2 核心 API

| 操作 | 签名 | 职责 |
|------|------|------|
| `processTurn` | `({messages, state, config, tokenCount}) → {messages, state, nudge?}` | 每轮运行 9 阶段管道，返回变换后的消息 + 更新状态 + nudge 决策 |
| `applyCompression` | `({ranges, messages, state, config}) → {state, result}` | 模型调用 compress 后，分配块、停用被消费块、更新索引 |
| `decompress` | `(blockId, state) → CompressionBlock?` | 按 ID 查找压缩块 |
| `search` | `(query, state) → CompressionBlock[]` | 相关性排序的块搜索 |
| `status` | `(state, tokenCount, config) → StatusReport` | 上下文使用报告 |

### 3.3 9 阶段管道 (processTurn)

每轮 LLM 调用前，acp-kernel 按固定顺序运行以下管道节点：

```
┌──────────────┐    ┌──────────────┐    ┌──────────────┐
│ 1. assign    │───►│ 2. sync      │───►│ 3. merge     │
│    -refs     │    │   -blocks    │    │   -blocks    │
│ 为每条消息   │    │ 推进存活计数 │    │ 批量合并     │
│ 分配 mNNNNN │    │ young→old    │    │ old-gen 块   │
│ 引用标签    │    │ 代际晋升     │    │ 为一个摘要   │
└──────────────┘    └──────────────┘    └──────────────┘
                                               │
       ┌───────────────────────────────────────┘
       ▼
┌──────────────┐    ┌──────────────┐    ┌──────────────┐
│ 4. prune     │───►│ 5. filter    │───►│ 6. hide      │
│ 用活跃块的  │    │ 应用可插拔   │    │   -consumed  │
│ 摘要替换    │    │ 消息过滤器   │    │ 隐藏已消费的 │
│ 已压缩范围  │    │ (去重/清理)  │    │ compress 调用│
└──────────────┘    └──────────────┘    └──────────────┘
                                               │
       ┌───────────────────────────────────────┘
       ▼
┌──────────────┐    ┌──────────────┐    ┌──────────────┐
│ 7. nudge     │───►│ 8. emergency │───►│ 9. render    │
│   -inject    │    │   -truncate  │    │   -refs      │
│ 注入压缩建议 │    │ 紧急截断     │    │ 渲染引用标签 │
│ (阈值+增长) │    │ 工具输出     │    │ 到消息文本   │
└──────────────┘    └──────────────┘    └──────────────┘
```

**关键节点说明**：

| 节点 | 触发条件 | 效果 |
|------|----------|------|
| **assign-refs** | 每轮 | 为每条消息生成 `[m00001]` 格式引用，模型用这些引用指定压缩范围 |
| **sync-blocks** | 每轮 | `survivedCount++`；达到 `promotionThreshold` 时 young→old |
| **merge-blocks** | old-gen 块 ≥ `minOldGenBlocks` | 将多个 old-gen 块合并为一个摘要，减少碎片 |
| **prune** | 有活跃块 | 用块的 `summary` 替换原始消息范围 |
| **nudge-inject** | 上下文使用率 ≥ `minContextLimitPct` | 生成 `NudgeDecision`，包含可压缩范围列表 |
| **emergency-truncate** | 上下文使用率 ≥ `truncate.threshold` (100%) | 最后安全阀：截断最大工具输出，绝不触碰模型摘要 |

### 3.4 Nudge 系统（增长门控）

Nudge 是告诉模型"该压缩了"的机制，核心逻辑：

```
上下文使用率 ≥ minContextLimitPct (默认 45%)?
  │
  ├─ 否 → 不注入 nudge
  │
  └─ 是 → 计算自上次 nudge 以来的 token 增长
           │
           ├─ 正增长 → 注入 nudge（含可压缩范围列表）
           │
           └─ 无增长 → 抑制（防止每轮重复触发）
                       除非 force="strong" 强制放松
```

**三层触发**：
- **T1 触发**：上下文超过阈值 → 压缩原始对话
- **T2 触发**：T1 摘要 token 累积超过 `tier2Trigger` → 蒸馏 T1 块
- **T3 触发**：T2 摘要 token 累积超过 `tier3Trigger` → 浓缩 T2 块

优先级：T1 > T2 > T3（原始上下文压缩优先，影响最大）

### 3.5 保护机制

| 保护类型 | 机制 | 效果 |
|----------|------|------|
| **硬保护** | `protectedTools` 列表中的工具调用+结果 | 完全排除在压缩范围外，永不进入摘要 |
| **软保护** | `preserveRecentMessages` 最近 N 条消息 | 排除在压缩范围外，但不阻止范围成立 |
| **用户消息保护** | 最后一条用户消息始终保护 | 用户意图永不丢失 |
| **compress 自身保护** | `compress` 工具调用强制硬保护 | 摘要参数是唯一记录，不可恢复丢失 |

---

## 四、billion-context-pi 适配层详解

### 4.1 模块结构

```
src/
├── index.ts              # 入口：createAcpExtension() 工厂函数
├── runtime.ts            # AcpRuntime：封装 core + store + 锁 + nudge 追踪
├── config.ts             # AdapterConfig → acp-kernel Config 转换
├── state.ts              # SessionStateStore：.acp.json 文件持久化
├── messages.ts           # AgentMessage ↔ CoreMessage 双向转换
├── compress-tool.ts      # compress 工具注册 + 执行
├── decompress-tool.ts    # decompress 工具注册 + 执行
├── search-tool.ts        # search_context 工具注册 + 执行
├── status-tool.ts        # acp_status 工具注册 + 执行
├── delegate-tool.ts      # acp_delegate / wait / cancel 子代理工具
├── system-prompt.ts      # ACP 系统提示词模板
├── commands.ts           # /acp 命令注册
├── tokens.ts             # Token 估算 + 覆盖消息收集
├── user-config.ts        # ~/.pi/acp.json 用户配置加载
├── update.ts             # npm 自动更新检查
├── setup-subagent-tools.ts # pi-subagents 工具白名单补丁
├── fleet-widget.ts       # TUI 异步委托状态组件
└── log.ts                # 调试日志
```

### 4.2 核心运行时 (AcpRuntime)

```typescript
interface AcpRuntime {
  core: CompressionCore;           // acp-kernel 引擎实例
  store: SessionStateStore;        // 状态持久化
  adapter: AdapterConfig;          // 当前适配配置

  // 每轮 LLM 调用前获取状态 + 消息
  stateFor(ctx): Promise<{state, coreMessages, entries}>;
  // 每轮 LLM 调用后保存状态
  save(state, ctx): Promise<void>;
  // 构建 acp-kernel Config
  configFor(ctx): Config;

  // 并发锁（按 sessionId）
  acquireLock(sid): Promise<() => void>;

  // Nudge 去重（每 turn 最多注入一次）
  markNudgeShown(turnKey): void;
  nudgeShownFor(turnKey): boolean;
  clearNudgeTracking(): void;
}
```

### 4.3 消息转换 (messages.ts)

**Pi AgentMessage → CoreMessage**（`entriesToCoreMessages`）：

| Pi 消息角色 | CoreMessage 映射 |
|-------------|-----------------|
| `user` | `{ role:"user", contentType:"text" }` |
| `assistant` + toolCall | `{ role:"assistant", contentType:"tool-call" }`（多个 toolCall 拆分为多条） |
| `assistant` 纯文本 | `{ role:"assistant", contentType:"text" }` |
| `toolResult` | `{ role:"tool", contentType:"tool-result" }` |

**CoreMessage → Pi AgentMessage**（`coreOutToAgentMessages`）：
- 按原始 ID 重建消息，应用引用标签（`[m00001]`）
- 过滤掉被压缩消费的 toolCall
- 跳过 `acp_summary_*` 内部摘要消息

### 4.4 状态持久化 (state.ts)

```
会话文件: ~/.pi/sessions/<session-id>.json
ACP 状态: ~/.pi/sessions/<session-id>.json.acp.json
```

- **原子写入**：先写临时文件，再 `rename`（防止崩溃损坏）
- **前向兼容**：加载时用 `mergeInitialState` 填充缺失字段
- **临时会话**：`sessionFile` 为空时不持久化（delegate 子进程等）

---

## 五、Pi-Agent 事件顺序与 ACP 集成机制

> **核心原则**：ACP 通过 Pi 的 `context` 事件拦截每次 LLM 调用前的消息数组，运行压缩管道后返回变换结果。这是整个集成的核心。

### 5.1 完整事件生命周期（ACP 视角）

```
pi starts
  │
  ├─► session_start { reason: "startup" }
  │     ├── store.invalidate()              // 清空状态缓存
  │     ├── clearNudgeTracking()            // 重置 nudge 去重集合
  │     ├── loadUserConfig(cwd)             // 加载 ~/.pi/acp.json
  │     ├── registerTool(acp_delegate*)     // 条件注册子代理工具
  │     ├── checkForUpdate()                // 检查 npm 更新
  │     ├── runSetupAndNotify()             // 修补 pi-subagents 工具白名单
  │     └── delegateStatusWidget.setContext() // 绑定 TUI 状态组件
  │
  ├─► resources_discover { reason: "startup" }
  │     (ACP 不监听此事件)
  │
  ▼
user sends prompt
  │
  ├─► before_agent_start
  │     └── 注入 ACP 系统提示词到 systemPrompt 末尾
  │         (含压缩哲学、工具说明、多层蒸馏规则)
  │
  ├─► agent_start
  │
  ├─► ★ context ★  ←── ACP 核心集成点（每次 LLM 调用前触发）
  │     │
  │     ├── 1. acquireLock(sid)             // 获取会话级互斥锁
  │     ├── 2. stateFor(ctx)                // 加载状态 + 构建 CoreMessage[]
  │     │      ├── store.load(sessionFile)  // 从 .acp.json 读取 CompressionState
  │     │      └── entriesToCoreMessages()  // AgentMessage → CoreMessage 转换
  │     │
  │     ├── 3. configFor(ctx)               // 构建 acp-kernel Config
  │     │      └── resolveConfig(adapter, liveContextLimit)
  │     │
  │     ├── 4. getContextUsage()            // 获取 Pi 实时 token 计数
  │     │      (优先使用 Pi 的 provider 级精确计数)
  │     │
  │     ├── 5. core.processTurn({           // ★ 运行 9 阶段管道
  │     │      messages, state, config, tokenCount
  │     │    })
  │     │    → { messages, state, nudge? }
  │     │
  │     ├── 6. save(turn.state, ctx)        // 持久化更新后的状态
  │     │
  │     ├── 7. coreOutToAgentMessages()     // CoreMessage → AgentMessage 反向转换
  │     │
  │     ├── 8. if nudge.shouldInject:       // 注入 nudge 消息
  │     │      ├── 去重检查 (per-turn key)
  │     │      ├── 追加 nudge 到消息数组末尾
  │     │      └── debug 模式下 notify 到终端
  │     │
  │     └── 9. return { messages: rebuilt } // 返回变换后的消息数组给 Pi
  │
  ├─► turn_start
  │
  ├─► before_provider_request
  │     (ACP 不监听，但消息数组已被 context 事件变换)
  │
  ├─► LLM 响应（可能调用工具）
  │     │
  │     ├─► tool_execution_start
  │     ├─► tool_call (ACP 不拦截)
  │     │
  │     │   ★ 如果模型调用 compress 工具：
  │     │     ├── handleCompress(args, runtime, ctx)
  │     │     ├── core.applyCompression({ranges, messages, state, config})
  │     │     │     ├── 分配新 CompressionBlock
  │     │     │     ├── 停用被消费的块
  │     │     │     ├── 更新 messageRefs 索引
  │     │     │     └── 重置 nudge 增长基线
  │     │     ├── save(applied.state, ctx)
  │     │     └── 返回压缩统计 (before→after tokens)
  │     │
  │     ├─► tool_execution_update
  │     ├─► tool_result
  │     └─► tool_execution_end
  │
  ├─► turn_end
  │
  │   ┌─── 下一轮 turn（如有工具调用需要后续处理）───┐
  │   │  再次触发 context 事件 → processTurn        │
  │   └────────────────────────────────────────────┘
  │
  ├─► agent_end
  └─► agent_settled

user sends another prompt → 循环
```

### 5.2 关键事件详解

#### 5.2.1 `session_start` — 初始化

```
目的：为新会话（或恢复会话）准备 ACP 运行时环境

执行顺序：
  1. store.invalidate()         → 清空内存缓存，强制下次从磁盘加载
  2. clearNudgeTracking()       → 清空 nudge 去重 Set
  3. loadUserConfig(ctx.cwd)    → 读取 ~/.pi/acp.json + <project>/.pi/acp.json
  4. applyUserConfig()          → 合并到 adapter 配置
  5. registerTool(delegate*)    → 条件注册 acp_delegate 系列工具
  6. checkForUpdate()           → 检查 npm 新版本（3 分钟节流）
  7. runSetupAndNotify()        → 修补 pi-subagents 工具白名单
  8. delegateStatusWidget       → 绑定 TUI 异步委托状态组件
```

#### 5.2.2 `session_before_compact` — 接管 Pi 压缩（cancel 模式）

```
目的：ACP 完全接管上下文管理，阻止 Pi 内置 auto-compaction

实现：
  pi.on("session_before_compact", () => ({ cancel: true }));

Pi 的 session_before_compact 事件支持两种模式：
  ┌─────────────────────────────────────────────────────────────┐
  │ 模式 1: cancel                                              │
  │   return { cancel: true }                                   │
  │   → 完全阻止本次压缩，Pi 不生成 CompactionEntry             │
  │                                                             │
  │ 模式 2: custom summary（自定义摘要）                        │
  │   return { compaction: {                                    │
  │     summary: "...",           // 自定义摘要文本            │
  │     firstKeptEntryId: "...",  // 保留消息的起始 entry ID   │
  │     tokensBefore: 12345,      // 压缩前 token 数           │
  │     usage?: {...},            // LLM 用量（可选）           │
  │     details?: {...}           // 自定义数据（可选）         │
  │   }}                                                        │
  │   → Pi 保存 CompactionEntry，后续用此摘要替代旧消息         │
  │   事件参数 preparation 提供：                               │
  │     • messagesToSummarize  — 待摘要的消息数组               │
  │     • turnPrefixMessages    — 拆分 turn 的前缀（如有）      │
  │     • previousSummary       — 上一次压缩的摘要              │
  │     • fileOps               — 提取的文件操作记录            │
  │     • tokensBefore          — 压缩前上下文 token 数         │
  │     • firstKeptEntryId      — 保留消息的起始 entry ID       │
  │     • settings              — 压缩配置                      │
  └─────────────────────────────────────────────────────────────┘

ACP 选择 cancel 而非 custom summary 的原因：

  1. 触发机制根本不同
     ACP：模型主动压缩（nudge 建议 → 模型决策 → 调用 compress 工具）
     Pi： 系统自动压缩（阈值触发 → 系统调用 LLM → 生成全量摘要）
     若在 session_before_compact 中提供自定义摘要，等于系统替模型
     做压缩决策——违背 ACP "模型决定何时/何物压缩" 的核心理念。

  2. 粒度不兼容
     Pi compaction：一次性全量替换（所有旧消息 → 单个 CompactionEntry）
     ACP compression：增量式范围压缩（保留块结构、支持多层蒸馏、
     支持 decompress/search、每个块独立可寻址）
     两者语义模型互斥，无法将 ACP 块结构映射到 CompactionEntry。

  3. 状态管理独立
     ACP 维护自己的 CompressionState（块、引用映射、nudge 状态），
     持久化到 .acp.json。Pi 的 CompactionEntry 是另一种状态模型，
     两者无法互操作。cancel 保持状态边界清晰。

  4. 安全阀保留
     Pi 的 emergency-truncate 节点（acp-kernel 管道第 8 阶段）是
     ACP 自己的最后安全阀——当上下文达 100% 时截断最大工具输出。
     不需要依赖 Pi 的 compaction 作为后备。
```

#### 5.2.3 `before_agent_start` — 注入系统提示词

```
目的：在每个 agent 启动前，将 ACP 操作指南注入系统提示词

注入内容：
  - ACP 标签说明（mNNNNN 引用格式）
  - 压缩摘要语义（历史记录 vs 当前指令）
  - 四个工具说明（compress / decompress / search_context / acp_status）
  - 压缩哲学（何时压缩 / 何时不压缩）
  - 压缩规则（保留什么 / 丢弃什么）
  - 多层蒸馏规则（T2 / T3）
  - acp_delegate 通知处理规则（如启用）

注入方式：
  return { systemPrompt: `${event.systemPrompt}\n\n${ACP_PROMPT}` };
  追加到现有系统提示词末尾，不替换。
```

#### 5.2.4 `context` — ★ 核心集成点

```
触发时机：每次 LLM 调用前，Pi 构建好消息数组后
事件参数：{ messages: AgentMessage[] } — 即将发送给模型的消息
返回格式：{ messages: AgentMessage[] } — 变换后的消息

ACP 在此事件中完成全部上下文管理工作：

┌─ 输入阶段 ─────────────────────────────────────┐
│ 1. 获取互斥锁（按 sessionId）                    │
│    → 防止同一会话的并发 context 事件竞态         │
│                                                  │
│ 2. 加载压缩状态                                  │
│    state = store.load(sessionFile)               │
│    → 从 .acp.json 反序列化 CompressionState      │
│                                                  │
│ 3. 转换消息格式                                  │
│    coreMessages = entriesToCoreMessages(entries) │
│    → AgentMessage[] → CoreMessage[]              │
│    → 剥离 <acp> 标签，提取纯文本                 │
│    → 拆分多 toolCall 的 assistant 消息           │
│                                                  │
│ 4. 获取实时 token 计数                           │
│    tokenCount = ctx.getContextUsage()?.tokens     │
│    → 优先使用 Pi 的 provider 级精确计数          │
│    → 回退到 chars/4 估算                         │
├──────────────────────────────────────────────────┤
│                                                  │
│ 5. ★ 运行压缩管道                                │
│    turn = core.processTurn({                     │
│      messages: coreMessages,                     │
│      state,                                      │
│      config,                                     │
│      tokenCount                                  │
│    })                                            │
│                                                  │
│    管道内部（9 阶段）：                           │
│      assign-refs → sync-blocks → merge-blocks    │
│      → prune → filter → hide-consumed            │
│      → nudge-inject → emergency-truncate         │
│      → render-refs                               │
│                                                  │
│    输出：                                        │
│      turn.messages  — 变换后的 CoreMessage[]     │
│      turn.state     — 更新后的 CompressionState  │
│      turn.nudge     — NudgeDecision（可选）      │
│                                                  │
├──────────────────────────────────────────────────┤
│                                                  │
│ 6. 持久化状态                                    │
│    save(turn.state, ctx)                         │
│    → 原子写入 .acp.json                          │
│                                                  │
│ 7. 反向转换消息                                  │
│    rebuilt = coreOutToAgentMessages(             │
│      turn.messages, originalById                 │
│    )                                             │
│    → CoreMessage[] → AgentMessage[]              │
│    → 重建原始消息结构                            │
│    → 应用引用标签到消息文本                      │
│    → 过滤被压缩消费的 toolCall                   │
│                                                  │
│ 8. Nudge 注入（条件）                            │
│    if turn.nudge?.shouldInject:                  │
│      → 去重检查（per-turn key）                  │
│      → 追加 nudge 消息到 rebuilt 末尾            │
│      → debug 模式通知终端                        │
│                                                  │
│ 9. 返回                                          │
│    return { messages: rebuilt }                  │
└──────────────────────────────────────────────────┘
```

#### 5.2.5 `compress` 工具执行 — 模型主动压缩

```
触发：模型在响应中调用 compress 工具

执行流程：
  1. 解析参数
     content: [{ startId, endId, summary, topic? }]
     → 支持单范围或批量多范围

  2. 获取当前状态
     { state, coreMessages } = runtime.stateFor(ctx)

  3. 调用核心
     applied = core.applyCompression({
       ranges: [{ startRef, endRef, summary, topic }],
       messages: coreMessages,
       state,
       config
     })

  4. applyCompression 内部：
     ├── resolveBoundaries()     → 解析引用为数组索引
     ├── 验证范围有效性          → 检查是否已被压缩
     ├── 分配新 CompressionBlock → blockId, tier, summary
     ├── 停用被消费的块          → active = false
     ├── 更新 messageRefs        → 新块 ↔ 消息映射
     ├── 重置 nudge 增长基线     → 防止压缩后立即再次 nudge
     └── 返回 { state, result }

  5. 持久化
     save(applied.state, ctx)

  6. 返回统计
     "▣ ACP | 150K → 120K tokens (~30K reclaimed, 1 block)"
```

#### 5.2.6 `session_shutdown` — 清理

```
目的：释放 TUI 组件等资源

实现：
  pi.on("session_shutdown", () => {
    delegateStatusWidget.dispose();
  });
```

### 5.3 事件不监听清单

ACP **有意不监听**以下 Pi 事件（设计决策）：

| 事件 | 原因 |
|------|------|
| `input` | ACP 不拦截/变换用户输入 |
| `tool_call` | ACP 不阻止工具调用（不同于权限门控扩展） |
| `tool_result` | 工具结果在下一轮 `context` 事件中统一处理 |
| `before_provider_request` | 消息变换已在 `context` 中完成 |
| `after_provider_response` | ACP 不检查 provider 响应头 |
| `agent_end` | 无需在 agent 结束时做额外处理 |
| `turn_start` / `turn_end` | 管道在 `context` 中统一运行 |
| `session_before_switch` / `session_before_fork` | 不阻止会话切换 |
| `model_select` / `thinking_level_select` | 不响应模型/思考级别变更 |

---

## 六、完整工作流程示例

### 6.1 场景：长会话中的一次典型压缩

```
状态：会话已运行 50 轮，上下文使用率 52%

1. 用户发送 prompt: "继续实现用户认证模块"

2. before_agent_start 触发
   → ACP 注入系统提示词（含压缩指南）

3. context 事件触发（第 1 次 LLM 调用）
   ├── 加载状态：3 个活跃 T1 块，上下文 520K / 1M
   ├── processTurn 运行：
   │   ├── assign-refs：为所有消息分配 mNNNNN 标签
   │   ├── sync-blocks：推进块存活计数
   │   ├── prune：用块摘要替换已压缩范围
   │   ├── nudge-inject：52% ≥ 45% 阈值 → 生成 nudge
   │   │   → compressibleRanges: [{startRef:"m00050", endRef:"m00180", tokens:45K}]
   │   └── render-refs：渲染引用标签到消息文本
   ├── 保存状态
   ├── 反向转换消息
   └── 注入 nudge 到消息末尾：
       "Context at 52% (520K/1M). Compressible ranges: ..."

4. LLM 收到消息（含 nudge），决定压缩
   → 调用 compress({ content: [{
       startId: "m00050", endId: "m00180",
       summary: "## Auth Module Exploration\n- Examined JWT token flow in auth.ts:42-89\n- Decision: use RS256 instead of HS256\n- Key files: src/auth/token.ts, src/auth/middleware.ts\n- Error encountered: 'invalid signature' due to missing public key in config\n- Resolution: added publicKey to AuthConfig"
     }] })

5. compress 工具执行
   ├── core.applyCompression() 分配 b4 (T1)
   ├── 停用范围内消息，替换为 b4 摘要
   ├── 重置 nudge 基线
   └── 返回："▣ ACP | 520K → 478K tokens (~42K reclaimed, 1 block)"

6. 下一轮 context 事件
   ├── 上下文降至 478K（47.8%）
   ├── nudge-inject：47.8% ≥ 45%，但增长为负 → 抑制 nudge
   └── 模型继续处理用户请求，上下文保持精简
```

### 6.2 场景：多层蒸馏

```
状态：会话已运行 500+ 轮，30 个活跃 T1 块

1. context 事件触发
   ├── nudge-inject 检测到 T1 摘要 token 超过 tier2Trigger
   └── 注入 T2 蒸馏 nudge：
       "30 T1 blocks (45K summary tokens). Distill into T2 summary."

2. LLM 调用 compress 以块 ID 为边界：
   compress({ content: [{
     startId: "b3", endId: "b25",
     summary: "## Phase 1-3 Summary\n- Built auth system (JWT+RS256)\n- Implemented user CRUD API\n- Database migration v3→v4 complete\n- Key decisions: PostgreSQL for sessions, Redis for rate limiting"
   }] })

3. applyCompression：
   ├── 检测到 startId/endId 是块引用 → 判定为 T2
   ├── 停用 b3-b25（30 个 T1 块）
   ├── 分配 b26 (T2)，包含所有被消费块的摘要
   └── 上下文大幅缩减
```

---

## 七、关键设计决策

### 7.1 为什么压缩管道放在 `context` 事件而非 `before_agent_start`？

这是 ACP 集成中最关键的设计决策。理解它需要先区分两个事件的触发频率：

```
用户发送 prompt
  │
  ├─► before_agent_start     ← 每个 agent 触发 1 次
  │     （ACP 在此注入系统提示词——一次性操作，正确）
  │
  ├─► agent_start
  │
  ├─► context  ←── 第 1 次 LLM 调用前触发
  │     （ACP 在此运行 processTurn 管道）
  │
  ├─► LLM 响应：调用工具（如 read / bash / search）
  │     │
  │     ├─► 工具执行 → 工具结果追加到消息数组
  │     │
  │     └─► context  ←── 第 2 次 LLM 调用前触发
  │           （ACP 再次运行 processTurn 管道）
  │
  ├─► LLM 响应：调用工具（如 compress）
  │     │
  │     └─► context  ←── 第 3 次 LLM 调用前触发
  │           （ACP 再次运行 processTurn 管道）
  │
  └─► LLM 最终响应 → agent_end
```

**如果 processTurn 放在 `before_agent_start` 中会怎样？**

| 问题 | 后果 |
|------|------|
| 只运行一次 | 第 2、3 次 LLM 调用的消息没有 mNNNNN 引用标签 → 模型无法指定压缩范围 |
| 上下文 token 数过时 | 工具调用循环中每轮追加工具结果，token 数持续增长，但 nudge 决策基于过时数据 |
| 压缩状态不更新 | 工具调用循环中新消息无法被 sync-blocks / prune 处理 |
| nudge 无法响应变化 | 模型调用工具后上下文可能暴涨（如 read 大文件），需要实时 nudge 但无法触发 |

**对比三个候选事件**：

| 事件 | 触发频率 | 适合 ACP processTurn？ | 原因 |
|------|----------|----------------------|------|
| `before_agent_start` | 每 agent 1 次 | ❌ | 频率太低，无法响应工具调用循环中的上下文变化 |
| `context` | 每 LLM 调用 1 次 | ✅ | 精确匹配——每次 LLM 看到消息前完成变换 |
| `before_provider_request` | 每 LLM 调用 1 次 | ⚠️ 可行但不必要 | 需要解析 provider 特定 payload 格式，增加耦合 |

**结论**：`context` 是唯一正确选择。ACP 的 processTurn 必须在**每次 LLM 调用前**运行——因为工具调用循环中上下文持续变化，引用标签、nudge 决策、压缩状态都需要逐轮更新。`before_agent_start` 只适合一次性操作（如注入系统提示词），ACP 正确地将其用于此目的。

### 7.2 `context` 返回的消息是临时的——压缩效果如何持久化？

这是理解 ACP 架构最关键的一点。

**Pi 源码验证：没有任何事件能修改持久化消息**

查看 Pi 源码 `packages/coding-agent/src/core/extensions/runner.ts` 中 `emitContext` 的实现：

```typescript
// runner.ts:962 — context 事件的核心调度逻辑
async emitContext(messages: AgentMessage[]): Promise<AgentMessage[]> {
  const ctx = this.createContext();
  let currentMessages = structuredClone(messages);  // ← 深拷贝！

  for (const ext of this.extensions) {
    for (const handler of handlers) {
      const event: ContextEvent = { type: "context", messages: currentMessages };
      const handlerResult = await handler(event, ctx);
      if (handlerResult && handlerResult.messages) {
        currentMessages = handlerResult.messages;  // ← 仅更新内存副本
      }
    }
  }
  return currentMessages;  // ← 返回给 LLM 调用，不写回会话存储
}
```

关键事实：
- Pi 对消息执行 `structuredClone`（深拷贝），扩展拿到的永远是**副本**
- 扩展返回的 `{ messages }` 仅替换内存中的 `currentMessages`，用于当次 LLM 调用
- **没有任何代码将扩展返回的消息写回 Pi 的会话存储**
- `before_provider_request` 同理——替换的是 provider payload 副本

这不是 Pi 的疏漏，而是**有意设计**：扩展不应污染会话存储。卸载扩展后，会话应完全恢复原状。

**结论：ACP 的 CompressionState 方案不是 workaround，而是唯一正确方案。**

**ACP 的解决方案：CompressionState 作为独立持久化层**

```
┌─ 第 N 次 context 事件 ─────────────────────────────────────┐
│                                                             │
│  输入（从 Pi 获取）：                                        │
│    • 原始会话消息（从 Pi 会话存储读取，始终完整）            │
│    • CompressionState（从 .acp.json 读取）                   │
│                                                             │
│  processTurn 运行：                                          │
│    • 根据 CompressionState.blocks 修剪消息（prune 节点）     │
│    • 为消息分配 mNNNNN 引用标签（assign-refs + render-refs） │
│    • 生成 nudge 决策（nudge-inject 节点）                    │
│                                                             │
│  输出：                                                      │
│    • 变换后的消息 → 返回给 Pi，发送给 LLM（临时，不持久化）  │
│    • 更新后的 CompressionState → 持久化到 .acp.json          │
│                                                             │
└─────────────────────────────────────────────────────────────┘

┌─ 第 N+1 次 context 事件 ────────────────────────────────────┐
│                                                             │
│  输入（从 Pi 获取）：                                        │
│    • 原始会话消息（和上次一样——Pi 没有修改它们）            │
│    • CompressionState（从 .acp.json 读取——已包含上次的更新）│
│                                                             │
│  processTurn 再次运行：                                      │
│    • 根据更新后的 CompressionState 重新修剪消息              │
│    • 压缩效果"自动恢复"——因为状态已持久化                   │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

**核心机制：消息是"视图"，状态是"真相"**

| 层 | 存储位置 | 持久化？ | 内容 |
|----|----------|----------|------|
| Pi 会话消息 | Pi 会话存储 | ✅ | 完整的原始对话历史，**永不修改** |
| CompressionState | `.acp.json` | ✅ | 哪些消息被压缩、块摘要、引用映射、nudge 基线 |
| context 返回的消息 | 无（仅内存） | ❌ | 每次从原始消息 + CompressionState **重新构建**的"视图" |

**这就是 acp-kernel 设计为"状态显式传入/传出"的根本原因**：

```typescript
// 每次 context 事件的标准流程（index.ts wireContextTransform）
pi.on("context", async (event, ctx) => {
  // 1. 加载持久化的 CompressionState
  const { state, coreMessages } = await runtime.stateFor(ctx);
  //    ↑ state 来自 .acp.json，coreMessages 来自 Pi 原始会话消息

  // 2. 运行管道：state 作为输入，变换消息 + 更新 state 作为输出
  const turn = runtime.core.processTurn({ messages: coreMessages, state, config, tokenCount });

  // 3. 持久化更新后的 state（这是压缩效果"记住"的关键）
  await runtime.save(turn.state, ctx);
  //    ↑ 写入 .acp.json，下次 context 事件从这里恢复

  // 4. 返回临时消息给 LLM
  return { messages: rebuilt };
  //    ↑ 仅当次 LLM 调用使用，不持久化
});
```

**compress 工具执行时同样遵循此模式**：

```typescript
// compress 工具执行（compress-tool.ts handleCompress）
// 1. 加载当前状态
const { state, coreMessages } = await runtime.stateFor(ctx);

// 2. 应用压缩：分配新块、停用旧块、更新索引
const applied = runtime.core.applyCompression({ ranges, messages: coreMessages, state, config });

// 3. 持久化更新后的 state（新块被"记住"）
await runtime.save(applied.state, ctx);

// 4. 返回统计信息给模型
return "▣ ACP | 150K → 120K tokens (~30K reclaimed, 1 block)";
```

**设计优势**：

| 优势 | 说明 |
|------|------|
| Pi 会话数据不变 | ACP 不污染 Pi 的会话存储，卸载扩展后会话完全恢复 |
| 压缩可重建 | 每次 context 事件从原始消息 + state 重新构建，无累积误差 |
| 状态可迁移 | `.acp.json` 是纯 JSON，可跨会话复制、备份、检查 |
| 崩溃安全 | 原子写入（tmp + rename），最坏情况丢失一次压缩 |
| 调试友好 | 原始消息始终完整，state 可独立检查，问题定位清晰 |

**消息 ID 对应关系——动态重建的锚点**

每次 `context` 事件重建消息时，ACP 如何保证 CompressionState 中的引用与当前消息数组正确对应？答案：**Pi 的 entry.id 是稳定锚点**。

```
Pi 会话存储                          ACP CompressionState
┌──────────────────────┐            ┌──────────────────────────────┐
│ SessionEntry         │            │ messageRefs.byRaw            │
│   id: "abc123"  ←──────────────→ │   "abc123" → "m00042"       │
│   type: "message"    │   稳定锚点  │                              │
│   message: {...}     │            │ CompressionBlock             │
│                      │            │   directMessageIds:          │
│ SessionEntry         │            │     ["abc123", "def456"]    │
│   id: "def456"  ←──────────────→ │   effectiveMessageIds:       │
│   type: "message"    │            │     ["abc123", "def456", ...]│
└──────────────────────┘            └──────────────────────────────┘
```

**三层锚定机制**：

| 层 | 锚点 | 保证 |
|----|------|------|
| Pi 会话存储 | `SessionEntry.id` | 会话生命周期内**永不变化**（Pi 的主键保证） |
| CoreMessage | `CoreMessage.id = entry.id` | `entriesToCoreMessages()` 直接透传 |
| CompressionState | `messageRefs.byRaw[entry.id]` | 通过 ID 而非索引引用消息 |

**为什么用 ID 而非数组索引**：

```
❌ 用索引：
  state 记录 "压缩了第 5~20 条消息"
  → 新消息插入后索引偏移 → 压缩范围错位 → 数据损坏

✅ 用 ID：
  state 记录 "压缩了 abc123~def456 这些消息"
  → 新消息插入不影响已有 ID → 压缩范围始终正确
```

**syncBlocks 的验证逻辑**（`acp-kernel/src/sync.ts`）：

```typescript
// 每次 processTurn 时运行：检查压缩块引用的消息是否仍存在于当前上下文
const presentIds = new Set(messages.map(m => m.id));  // 当前消息 ID 集合

for (const block of state.blocks) {
  // 块的有效消息中至少有一条仍存在于当前上下文 → 块保持活跃
  const stillPresent = block.effectiveMessageIds.some(id => presentIds.has(id));
  if (!stillPresent) {
    block.active = false;  // 消息全部消失 → 停用块（如 Pi compaction 后）
  }
}
```

**这就是 ACP 必须 cancel Pi compaction 的深层原因**：Pi compaction 创建新的 CompactionEntry（新 ID），旧消息 ID 从上下文中消失 → syncBlocks 检测到消息不在 presentIds 中 → 压缩块被错误停用 → 压缩历史丢失。

### 7.3 `session_before_compact` 三种处理方案对比

| 方案 | 描述 | 优势 | 劣势 | 结论 |
|------|------|------|------|------|
| **cancel**（当前） | `return { cancel: true }` 完全阻止 Pi 压缩 | 状态边界清晰；ACP 完全自主；无语义冲突 | Pi 的 compaction 安全阀被移除（但 ACP 有自己的 emergency-truncate） | ✅ 采用 |
| **custom summary** | 在 `session_before_compact` 中提供自定义摘要 | 可利用 Pi 的 CompactionEntry 基础设施；与 Pi 会话模型集成更深 | 触发机制冲突（系统替模型决策）；粒度不兼容（全量 vs 增量）；CompressionState 与 CompactionEntry 无法互操作 | ❌ 不采用 |
| **共存**（不监听） | Pi 和 ACP 各自独立压缩 | 双重安全阀 | Pi 全量压缩破坏 ACP 块结构 → decompress/search 失效；压缩状态互相覆盖；上下文可能被重复压缩浪费 token | ❌ 不采用 |

**选择 cancel**：ACP 的多层结构化压缩与 Pi 的单次全量压缩在触发机制、粒度、状态模型三个维度上均互斥。cancel 是最干净的方案——ACP 通过自己的 emergency-truncate 节点提供等效安全阀。

### 7.4 为什么 acp-kernel 是纯函数式设计？

```
状态作为显式参数传入/传出，而非内部持有

优势：
  • 可测试性：每次调用输入输出确定，167 个测试覆盖
  • 多宿主：OpenCode / Pi / 自定义 agent 共享同一核心
  • 许可清晰：独立重实现，MIT 许可，与 DCP (AGPL-3.0) 无代码共享
  • 无副作用：核心不执行 I/O，适配层自行决定持久化策略
```

### 7.5 为什么 Nudge 需要增长门控？

```
问题：没有增长门控时，一旦上下文超过阈值，每轮都会注入 nudge
      → 模型被反复催促压缩 → 浪费 token → 可能压缩尚未消费的内容

解决：记录上次 nudge 时的 token 数量作为基线
      → 仅当 token 正增长时才再次注入
      → 压缩成功后重置基线（防止压缩后立即再次触发）
```

### 7.6 为什么 `compress` 工具自身被硬保护？

```
compress 调用的 summary 参数是压缩范围的唯一记录。
如果 compress 调用自身被后续压缩消费：
  → 摘要丢失 → 压缩内容不可恢复 → 数据永久丢失

因此 compress 始终在 protectedTools 中，且不可被用户配置移除。
```

### 7.7 多扩展的执行顺序如何保证？

当多个扩展监听同一事件（如 `context`），执行顺序至关重要。Pi 的机制如下：

**源码验证：扩展按 settings.json 中的声明顺序执行**

```typescript
// resource-loader.ts:562 — 扩展按配置数组顺序排列
const orderedExtensions = extensionPaths
  .map((path) => loadedByPath.get(this.resolveExtensionLoadPath(path)))
  .filter((extension): extension is Extension => extension !== undefined);

// runner.ts:966 — 事件处理按 this.extensions 数组顺序迭代
for (const ext of this.extensions) {
  const handlers = ext.handlers.get("context");
  // ... 按数组顺序依次执行每个扩展的 handler
}
```

**`context` 事件的链式处理模型**：

```
settings.json: extensions: ["ext-A", "ext-B", "ext-C"]
                            │         │         │
                            ▼         ▼         ▼
原始消息 ──► ext-A 处理 ──► ext-B 处理 ──► ext-C 处理 ──► 发送给 LLM
            (修改消息)     (基于A的输出)   (基于B的输出)
```

每个扩展的**输入是前一个扩展的输出**，形成处理链。

**冲突处理原则**：

```typescript
// resource-loader.ts:572
// Conflicts are reported as diagnostics, and precedence is handled by load order.
```

Pi 没有显式的 `priority` 字段。冲突（如同名工具、命令）通过**加载顺序**解决——先加载的扩展优先。

**ACP 与思考框架扩展的顺序分析**：

| 场景 | 顺序 | 效果 |
|------|------|------|
| 思考框架先，ACP 后 ✅ | `["asymptotic-thinking", "billion-context-pi"]` | 思考框架在干净消息上注入指导；ACP 最后统一添加 ref 标签、修剪压缩、注入 nudge |
| ACP 先，思考框架后 ❌ | `["billion-context-pi", "asymptotic-thinking"]` | 思考框架看到已被 ACP 污染的元数据（ref 标签、nudge 文本），可能误操作或污染这些基础设施标记 |

**推荐顺序**：

```jsonc
// ~/.pi/agent/settings.json
{
  "extensions": [
    ".pi/extensions/asymptotic-thinking", // 1. 应用层先执行：在干净消息上注入思考指导
    "npm:billion-context-pi"              // 2. ACP 最后执行：统一添加 ref 标签、修剪压缩、注入 nudge
  ]
}
```

理由：ACP 是**透明代理层**——它应该包裹在所有应用层扩展之外。应用层扩展在干净消息上完成内容注入后，ACP 作为最后一步统一格式化（引用标签、压缩修剪）。这样：
- 所有扩展看到的是干净的原始消息，不受 ACP 元数据干扰
- ACP 的 ref 标签和 nudge 是模型最终看到的最外层包装
- 符合"压缩是基础设施、应透明化"的设计哲学

**注意事项**：

| 注意点 | 说明 |
|--------|------|
| 顺序由用户控制 | 扩展自身无法声明优先级，完全依赖用户在 settings.json 中的排列 |
| 卸载不影响 | 移除扩展后，后续扩展自动前移，无 gap |
| 同扩展多 handler | 同一扩展可注册多个 handler，按注册顺序执行 |
| 错误隔离 | 某个扩展抛错不影响后续扩展执行（错误被捕获并记录） |

### 7.8 架构边界：其他扩展的临时注入与 ACP 的动态重建

用户指出了一个真实的架构张力：**如果其他扩展在 `context` 事件中注入了临时消息，ACP 的动态重建模型如何处理？**

**问题场景**：

```
第 N 次 context：
  原始消息 [msg1, msg2, msg3]
  → 思考框架注入临时消息 [msg1, msg2, msg3, thinking_nudge(id="tmpX")]
  → ACP 分配 ref：[m00001]msg1, [m00002]msg2, [m00003]msg3, [m00004]thinking_nudge

第 N+1 次 context：
  原始消息 [msg1, msg2, msg3, msg4]  ← thinking_nudge("tmpX") 消失了！
  → 思考框架注入新临时消息 [msg1, msg2, msg3, msg4, thinking_nudge(id="tmpY")]
  → ACP 分配 ref：m00001~m00003 保留，m00004 变成孤儿引用
```

**影响分析**：

| 影响 | 严重程度 | 说明 |
|------|----------|------|
| 孤儿 ref 累积 | 低 | `messageRefs.byRaw["tmpX"] = "m00004"` 永远不被引用，仅占内存/磁盘 |
| 压缩块引用临时消息 | 中 | 如果模型压缩了包含临时消息的范围，块的 `effectiveMessageIds` 包含临时 ID → 下次 syncBlocks 发现 ID 不存在 → 块可能被停用 |
| ref 编号膨胀 | 低 | 每次分配新 ref，编号持续增长（上限 99999，够用） |

**实际缓解因素**：

1. **模型通常压缩旧消息**：ACP 的 nudge 引导模型压缩 `m00050~m00180` 这样的旧范围，临时注入通常在数组末尾，不在压缩范围内
2. **ACP 在最后执行**：ACP 看到的是最终消息形态，它分配的 ref 覆盖了所有扩展的注入，至少当次 LLM 调用中引用是一致的
3. **syncBlocks 的容错**：如果块引用的消息全部消失，块被停用（而非崩溃），不会导致功能性错误

**根本原因**：

这不是 ACP 的 bug，而是 Pi 架构的必然结果——`context` 事件中**所有扩展的修改都是临时的**。ACP 的 CompressionState 是唯一跨越 context 调用的持久化机制。其他扩展如果想持久化其效果，应该使用 `before_agent_start`（注入系统提示词）或 `session_start`（注册工具/命令），而非在 `context` 中追加临时消息。

**最佳实践**：

| 扩展需求 | 推荐事件 | 原因 |
|----------|----------|------|
| 注入持久化提示词/指导 | `before_agent_start` | 系统提示词在整个 agent 生命周期内保持，Pi 负责持久化 |
| 注册工具/命令 | `session_start` | 一次性注册，跨 turn 有效 |
| 临时消息变换 | `context` | 仅当次 LLM 调用有效，不期望持久化 |
| 与 ACP 协作的消息注入 | `before_agent_start` | 避免临时 ID 污染 ACP 的 messageRefs |

### 7.9 `.acp.json` 存什么？会不会很大？

`.acp.json` **不存会话内容**，只存压缩元数据。它是 `CompressionState` 的 JSON 序列化。

**存储内容**：

```typescript
// CompressionState 完整结构（acp-kernel/src/types.ts）
{
  blocks: CompressionBlock[],   // 所有压缩块（含已停用的）
  messageRefs: {                // 消息 ID ↔ mNNNNN 双向映射
    byRaw: { "entryId": "m00001", ... },
    byRef: { "m00001": "entryId", ... }
  },
  nudge: {                      // Nudge 状态（增长基线、锚点）
    lastPerMessageNudgeTokens: number,
    lastNudgeShownTokens: number,
    baselineTokens: number,
    anchors: {},
    lastShownByTier: {}
  },
  stats: {                      // 累计统计
    tokensCompressed: number,
    compressionCount: number
  },
  nextBlockId: number,          // 下一个块 ID 计数器
  nextRunId: number             // 下一个 run ID 计数器
}
```

**每个 CompressionBlock 的内容**：

| 字段 | 大小特征 | 说明 |
|------|----------|------|
| `summary` | 500~3000 字符 | 模型生成的摘要文本——**这是最大的字段** |
| `directMessageIds` | 数组，每项 ~36 字节 | 直接包含的消息 ID 列表 |
| `effectiveMessageIds` | 数组，可能很大 | 递归展开后的所有消息 ID（含子块的消息） |
| `directBlockIds` | 数组，每项 ~4 字节 | 被消费的子块 ID |
| 其他标量字段 | 可忽略 | blockId, tier, topic, survivedCount 等 |

**文件大小估算**：

| 会话规模 | messageRefs | blocks | 总大小 |
|----------|-------------|--------|--------|
| 100 条消息，3 个块 | ~4KB | ~3KB | **~7KB** |
| 1000 条消息，15 个块 | ~40KB | ~25KB | **~65KB** |
| 3000 条消息，30 个块 | ~120KB | ~60KB | **~180KB** |
| 10000 条消息，100 个块 | ~400KB | ~200KB | **~600KB** |

**不会无限膨胀的原因**：

1. **messageRefs 增长有上限**：每条消息约 40 字节，10000 条消息仅 400KB。Pi 会话本身的消息存储远大于此（消息内容可能几十 MB）
2. **block summary 是压缩后的**：模型生成的摘要本身就是对原始内容的压缩（压缩比 ~45×），不会比原始消息大
3. **T2/T3 蒸馏减少块数量**：多层蒸馏将多个 T1 块合并为一个 T2 块，减少总块数
4. **inactive 块不清理但也不增长**：已停用的块不再追加新数据

**已知局限**：

| 局限 | 影响 | 缓解 |
|------|------|------|
| 孤儿 ref 不清理 | messageRefs 持续累积已消失消息的映射 | 每条仅 40 字节，影响极小 |
| inactive 块不删除 | 历史块永久保留在文件中 | 块数量通常 < 200，summary 总量可控 |
| 无压缩/归档机制 | 文件只增不减 | 可手动删除 `.acp.json` 重置状态（丢失压缩历史但会话消息完整） |

**结论**：`.acp.json` 在极端场景（10000+ 消息）下约 600KB，远小于会话消息本身（几十 MB）。它不是性能瓶颈。

---

## 八、扩展点与可插拔机制

| 扩展点 | 位置 | 说明 |
|--------|------|------|
| **消息过滤器** | `config.messageFilters` | 可插拔的消息去重/清理（如 OMO 注入清理） |
| **质量门控** | `config.qualityGate` | 压缩后摘要质量检测（默认关闭） |
| **Token 计数器** | `createCore({ countTokens })` | 可替换为模型专用 tokenizer |
| **Nudge 文本渲染** | `renderNudgeText()` | 适配层负责将 NudgeDecision 渲染为宿主消息格式 |
| **受保护工具** | `config.protectedTools` | 可配置哪些工具输出不可压缩 |
| **子代理角色** | `acp_delegate` 五种角色 | reviewer / researcher / worker / planner / oracle |

---

## 九、总结

```
┌─────────────────────────────────────────────────────────────┐
│                    ACP 在 Pi 中的本质                        │
│                                                             │
│  ACP 是一个"透明代理"：                                      │
│                                                             │
│  每次 LLM 调用前，它拦截消息数组，运行压缩管道，              │
│  然后返回变换后的结果。模型和 Pi 核心都无感知。               │
│                                                             │
│  模型看到的是：                                              │
│    • 带 mNNNNN 标签的消息                                    │
│    • 被块摘要替换的已压缩范围                                 │
│    • 适时注入的 nudge 压缩建议                                │
│    • 四个上下文管理工具                                       │
│                                                             │
│  Pi 核心看到的是：                                           │
│    • 正常的 AgentMessage[] 流                                │
│    • 被取消的内置压缩                                         │
│    • 其他一切照旧                                             │
│                                                             │
│  这一切通过一个事件完成：context                              │
└─────────────────────────────────────────────────────────────┘
```

---

> **文档版本**：v1.0  
> **生成日期**：2026-08-07  
> **基于源码**：acp-kernel (23 modules) + billion-context-pi (19 files)  
> **参考文档**：https://pi.dev/docs/latest/extensions#lifecycle-overview
