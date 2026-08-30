# pi-agent SubAgent 机制研究报告与实现方案

> 编写日期：2026-07-21
> 研究范围：`@yandy0725/pi-subagents` (v3.0+) + pi-dev 官方示例 `examples/extensions/subagent`
> 源码路径：`D:\code_space\other\pi-packages\pi-subagents`
> 官方示例：`D:\code_space\other\pi\packages\coding-agent\examples\extensions\subagent`

---

## 一、核心概念

SubAgent（子代理）是 pi-agent 生态中一种"代理内部再派生子代理"的架构模式。核心思路是：

> **主 Agent 使用某个 task 描述，生成一个或多个子 Agent 去独立执行，完成后将结果带回主 Agent。**

解决的问题：
- **上下文隔离**：子 Agent 有独立的上下文窗口，不污染主 Agent 的 token 预算
- **任务专业化**：不同子 Agent 可以用不同模型、不同 system prompt、不同工具集
- **并行加速**：多个子 Agent 可以同时执行独立任务
- **复杂工作流**：子 Agent 可以链式编排，前一个的输出作为后一个的输入

---

## 二、两个方案的架构对比

### 2.1 一览表

| 维度 | **pi-subagents (yandy0725)** | **pi-dev 官方示例** |
|------|------------------------------|---------------------|
| **进程模型** | 同进程（in-process） | 子进程（subprocess） |
| **通信方式** | 共享 pi runtime + 内存 | JSON 模式 stdout |
| **并行** | 后台并行（配置并发数，默认 4） | 前台并行（最多 8 个，4 并发） |
| **链式** | 无内置，需外部编排 | 内置 chain 模式，`{previous}` 占位符 |
| **后台运行** | ✅ 支持（不阻塞主 Agent） | ❌ 前台阻塞 |
| **实时流式** | 通过 widget UI 展示 | ✅ 子进程 stdout 实时流 |
| **生命周期事件** | 完整事件总线 | 无 |
| **断点恢复** | ✅ 支持 session resume | ❌ 不支持 |
| **Steering** | ✅ 运行时注入消息 | ❌ 不支持 |
| **UI 组件** | 自定义 widget（spinner + 状态图标） | Markdown 渲染 |
| **代码复杂度** | ~20,000 行（完整框架） | ~3,500 行（单文件） |
| **外部依赖** | 无（纯 pi-agent SDK） | 无（纯 Node.js） |
| **安全模型** | 权限系统集成（可选） | agentScope 控制 |

---

### 2.2 pi-subagents (yandy0725) 深度分析

#### 架构分层

```
┌─────────────────────────────────────────────────────────────┐
│                    Extension Entry (src/index.ts)             │
│  注册工具: subagent / get_subagent_result / steer_subagent   │
│  注册命令: /subagents:settings / subagents:sessions          │
│  注册 UI: AgentWidget (渲染器 + 观察者订阅)                   │
├─────────────────────────────────────────────────────────────┤
│                    SubagentManager                            │
│  - 管理所有子 Agent 的生命周期                                 │
│  - `createSubagentSession` → `createAgentSession`            │
│  - 状态机: registered→pending→running→completed/failed/aborted│
│  - 并发控制: ConcurrencyLimiter (默认 4)                     │
├─────────────────────────────────────────────────────────────┤
│                    SubagentSession                             │
│  - 使用 pi-agent SDK 的 createAgentSession 创建子会话          │
│  - 独立 SessionManager, SettingsManager, ResourceLoader      │
│  - 子会话存储在 .pi/subagents/<agentId>/ 目录                │
│  - prompt 构建: buildAgentPrompt (继承父配置 + 自定义)        │
├─────────────────────────────────────────────────────────────┤
│                  Observer 系统                                 │
│  - SubagentEventsObserver: 事件 → pi.events                   │
│  - NotificationManager: 完成/失败通知                         │
│  - AgentWidget: 实时 UI 更新                                  │
│  - CompositeSubagentObserver: 多观察者扇形分发                │
├─────────────────────────────────────────────────────────────┤
│                    Agent 类型系统                               │
│  - AgentTypeRegistry: 注册/查找 agent 类型                    │
│  - 默认类型: general-purpose (继承父)、Explore (只读)        │
│  - 自定义类型: .pi/agents/<name>.md (YAML frontmatter)       │
│  - 发现路径: project级 .pi/agents + 全局 ~/.pi/agent/agents  │
├─────────────────────────────────────────────────────────────┤
│                    Service 层                                  │
│  - SubagentsServiceAdapter: 跨扩展 API (Symbol.for 发布)     │
│  - 外部扩展可用 getSubagentsService() 获取                    │
└─────────────────────────────────────────────────────────────┘
```

#### 核心流程：子 Agent 创建与执行

```
主 Agent 调用 subagent tool
  │
  ├─ AgentTool.execute()
  │   ├─ 解析参数: type, prompt, model, max_turns, background...
  │   ├─ 检查定制 agent 类型 → 获取 system prompt + 工具列表
  │   ├─ 模式判定:
  │   │   ├─ foreground → 阻塞等待完成
  │   │   └─ background → 返回 agent_id，主 Agent 继续
  │   │
  │   ├─ SubagentManager.spawnChild()
  │   │   ├─ 创建 SubagentState (状态机初始)
  │   │   ├─ ConcurrencyLimiter.schedule() [仅 background]
  │   │   ├─ createSubagentSession()
  │   │   │   ├─ deriveSessionDir() → 确定存储路径
  │   │   │   ├─ createSessionManager() → 独立会话管理器
  │   │   │   ├─ createAgentSession() → 真正的 pi-agent 子会话
  │   │   │   └─ buildAgentPrompt() → 组装 system prompt
  │   │   │
  │   │   └─ runAgent() → 调用子会话的 prompt() 方法
  │   │       ├─ 子 Agent 独立运行 LLM 循环
  │   │       ├─ 实时更新 SubagentState (turns, tokens, status)
  │   │       └─ 完成后通知 Observer
  │   │
  │   └─ 返回结果:
  │       ├─ foreground → 直接返回工具结果给主 Agent
  │       └─ background → 返回 agent_id，稍后用 get_subagent_result 取
  │
  └─ Observer 链:
      ├─ SubagentEventsObserver → pi.events.emit("subagents:completed")
      ├─ NotificationManager → pi.sendMessage (UI 通知)
      └─ AgentWidget → 更新 widget 显示
```

#### 关键技术决策

**1. 同进程 vs 子进程**

pi-subagents 选择**同进程**（in-process），核心原因：

- `createAgentSession()` 是 pi-agent SDK 导出的标准 API，可以创建多个独立的 AgentSession 实例
- 共享 pi runtime → 同样的工具适配器、认证配置、UI 模式
- 子 Agent 的事件可以直接通过 pi.events 广播
- 无需 JSON 序列化/反序列化，性能更好
- 缺点：子 Agent 崩溃会影响主进程

**2. 状态机设计**

`SubagentState` 使用有限状态机管理：

```
REGISTERED → PENDING → RUNNING → COMPLETED
                                    → FAILED
                                    → ABORTED
                                    → STEERED (运行时被干扰)
```

状态持久化到 session 分支（通过 `pi.appendEntry`），支持跨 session 恢复。

**3. 并发控制**

`ConcurrencyLimiter` 是一个泛型 FIFO 调度器：

```ts
class ConcurrencyLimiter {
    // 与 SubagentManager 解耦，依赖方向是 manager → limiter
    // 只关心"当前运行数 < 上限"，不关心运行的是什么
    async schedule<T>(thunk: () => Promise<T>): Promise<T>
}
```

- foreground agent 跳过队列直接执行
- background agent 排队，默认并发 4
- `settings.maxConcurrent` 动态调整 → `limiter.recheck()`

**4. 子会话存储**

每个子 Agent 有独立的 session 目录：

```
.pisubagents/
  └── <agentId>/
      ├── session.json    # 完整对话记录
      ├── settings.json   # 独立设置
      └── ...
```

通过 `deriveSubagentSessionDir()` 确定路径，`recoverEvictedSubagents()` 在 session 恢复时重载。

**5. 通知系统**

`NotificationManager` 负责：

- 子 Agent 完成 → `pi.sendMessage({ customType: "subagent-notification", display: true })`
- 使用 `registerMessageRenderer` 注册自定义渲染器
- 通知在 UI 中显示为带主题色的信息框

---

### 2.3 pi-dev 官方示例深度分析

#### 架构

```
┌────────────────────────────────────────────────────┐
│              index.ts (单文件 ~1000 行)              │
│  工具: subagent (single/parallel/chain 三种模式)    │
│  渲染: collapsed/expanded 两种视图                    │
├────────────────────────────────────────────────────┤
│              agents.ts (~150 行)                     │
│  发现: discoverAgents() 扫描 agent 定义              │
│  解析: YAML frontmatter → AgentConfig                │
├────────────────────────────────────────────────────┤
│              agents/*.md                             │
│  预定义: scout, planner, reviewer, worker            │
├────────────────────────────────────────────────────┤
│              prompts/*.md                            │
│  工作流: implement, scout-and-plan,                  │
│          implement-and-review                        │
└────────────────────────────────────────────────────┘
```

#### 核心流程：子 Agent 创建与执行

```
主 Agent 调用 subagent tool
  │
  ├─ 参数解析: agent/tasks/chain 三种模式
  │
  ├─ 发现 Agent 定义: discoverAgents()
  │   ├─ 扫描 ~/.pi/agent/agents/*.md
  │   └─ 扫描 .pi/agents/*.md (受 agentScope 控制)
  │
  ├─ 执行模式:
  │   ├─ single → spawn() 一个子进程
  │   ├─ parallel → spawn() 多个，Promise.all 并发
  │   └─ chain → spawn() 依次执行，{previous} 替换
  │
  ├─ spawn() 子进程:
  │   ├─ child_process.spawn("pi", args)
  │   ├─ --print-json 模式输出
  │   ├─ --tools 指定工具集
  │   ├─ --system-prompt 传入 agent 定义
  │   └─ stdin 写入 task 描述
  │
  ├─ 实时流式:
  │   ├─ stdout 解析 JSON 事件
  │   ├─ 每行一个 JSON → 更新 UI
  │   └─ parallel 模式下多子进程同时流式
  │
  └─ 结果返回:
      ├─ 解析子进程的最终 JSON 输出
      ├─ 统计 tokens / turns / cost
      ├─ collapsed 视图默认 + expanded 可展开
      └─ 返回给主 Agent text content
```

#### 关键技术决策

**1. 子进程模式**

```ts
const child = spawn("pi", [
    "--print-json",
    "--model", model,
    "--tools", tools.join(","),
    "--system-prompt", systemPrompt,
    "--thinking", thinkingLevel,
    "--max-turns", String(maxTurns),
], { cwd: ctx.cwd });
```

选择子进程的核心原因：
- **完全隔离**：子 Agent 的 token 消耗、上下文都不影响主进程
- **稳定性**：子进程崩溃不影响主 Agent
- **并行真实**：多进程真正并行，Node.js 事件循环不阻塞
- **安全边界**：子进程有独立的 OS 级隔离

代价：
- 每次启动完整 pi 进程（~500ms 冷启动延迟）
- 通信通过 JSON 序列化，有传输开销
- 无法共享主 Agent 的运行时状态

**2. 三种执行模式**

```ts
// Single 模式
subagent({ agent: "scout", task: "find auth code" })

// Parallel 模式  
subagent({
    tasks: [
        { agent: "scout", task: "find models" },
        { agent: "scout", task: "find providers" },
    ]
})

// Chain 模式
subagent({
    chain: [
        { agent: "scout", task: "explore codebase" },
        { agent: "planner", task: "plan based on {previous}" },
        { agent: "worker", task: "implement {previous}" },
    ]
})
```

**3. UI 渲染**

两段式设计：
- **collapsed 视图**（默认）：状态图标 + agent 名 + 最近 5-10 条工具调用 + 用量统计
- **expanded 视图**（Ctrl+O）：完整任务文本 + 所有工具调用 + Markdown 最终输出

**4. 安全模型**

```ts
type AgentScope = "user" | "project" | "both";
```

- 默认只加载 `~/.pi/agent/agents/`（user 级别）
- project 级别（`.pi/agents/`）需要主动开启
- 交互模式下 project 级别 agent 需要确认

---

## 三、关键差异深入分析

### 3.1 进程模型的取舍

| 维度 | 同进程 (pi-subagents) | 子进程 (pi-dev) |
|------|----------------------|-----------------|
| 启动开销 | ~10ms | ~500ms |
| 上下文共享 | 直接共享 | JSON 序列化 |
| 并行粒度 | 异步协程 | OS 级多进程 |
| 隔离性 | 共享内存 | 完全隔离 |
| 崩溃影响 | 连锁 | 隔离 |
| 资源复用 | ✅ runtime, auth, cache | ❌ 每个子进程独立 |
| UI 集成 | 直接操作 widget | 子进程 stdout 流 |

**结论**：对于"同一个项目内的任务分解"场景，同进程开销更低、集成更紧密。对于"安全隔离"或"跨项目"场景，子进程更合适。

### 3.2 子 Agent 的会话机制

| | pi-subagents | pi-dev |
|--|-------------|--------|
| **会话创建** | `createAgentSession()` SDK | `pi --print-json` 子进程 |
| **持久化** | `.pi/subagents/<id>/` 目录 | 无（子进程结束后消失） |
| **恢复** | ✅ `recoverEvictedSubagents()` | ❌ |
| **上下文继承** | ✅ `inherit_context` 参数 | ❌ 独立上下文 |
| **Steering** | ✅ `steer_subagent` 工具 | ❌ |

### 3.3 Agent 类型定义

两者使用相同的 YAML frontmatter 格式：

```markdown
---
name: my-agent
description: What this agent does  
tools: read, grep, find, ls
model: claude-haiku-4-5
thinking: high
max_turns: 30
---

System prompt for the agent goes here.
```

但 pi-subagents 额外支持：
- **模糊模型匹配**：`"haiku"` → 自动解析为当前可用模型
- **不区分大小写类型名**：`"Explore"` / `"explore"` / `"EXPLORE"` 都有效
- **`general-purpose` 类型**：继承父 agent 的完整 system prompt

---

## 四、实现方案建议

### 4.1 方案选择

根据分析，推荐**以 pi-dev 官方示例为基线，吸收 pi-subagents 的关键特性**构建自己的 SubAgent 实现：

| 采纳 | 来源 | 理由 |
|------|------|------|
| ✅ 子进程模式 | pi-dev | 隔离性好，稳定性高 |
| ✅ 三种执行模式 | pi-dev | single/parallel/chain 覆盖所有场景 |
| ✅ YAML agent 定义 | 两者 | 标准格式 |
| ✅ agent 发现与 scope 控制 | pi-dev | 安全的加载机制 |
| ✅ 实时流式 UI | pi-dev | 用户可感知进度 |
| ⚡ 后台运行 | pi-subagents | 不阻塞主 Agent 的关键能力 |
| ⚡ Steering 注入 | pi-subagents | 运行时调整子 Agent 行为 |
| ⚡ Session 恢复 | pi-subagents | 长任务断点续传 |
| ⚡ 生命周期事件 | pi-subagents | 扩展间解耦 |
| ❌ 同进程模式 | — | 隔离性不足 |

### 4.2 最终实现建议

对于你的 `general-tools` 扩展，建议 SubAgent 实现采用以下架构：

```mermaid
flowchart TB
    subgraph "主 Agent 进程"
        A[subagent tool] --> B{模式判定}
        B -->|single| C[spawn 单子进程]
        B -->|parallel| D[spawn 多子进程 + Promise.all]
        B -->|background| E[spawn + agent_id 返回]
        
        C --> F[stdout JSON 流解析]
        D --> F
        E --> G[后台驻留 + 状态跟踪]
        
        F --> H[UI 渲染: collapsed/expanded]
        G --> I[get_subagent_result 工具]
        I --> J[轮询或等待子进程退出]
        
        G --> K[steer_subagent 工具]
        K --> L[stdin 写入 steering 消息]
    end
    
    subgraph "子 Agent 进程"
        M[pi --print-json]
        N[独立 LLM 循环]
        O[JSON 事件流 stdout]
        
        M --> N --> O
    end
    
    subgraph "存储"
        P[(.pi/subagents/<id>/)]
        Q[状态持久化]
    end
    
    G --> Q --> P
    J --> P
```

### 4.3 最小可行实现 (MVP) 的文件结构

```
agent/extensions/general-tools/src/
├── index.ts                    # 扩展入口 + 工具注册
├── subagents/
│   ├── spawner.ts              # 子进程启动 + JSON 流解析
│   ├── agents.ts               # agent 定义发现 (YAML frontmatter)
│   ├── modes.ts                # single / parallel / chain / background
│   ├── store.ts                # 后台 agent 状态持久化
│   ├── steer.ts                # steering 消息注入
│   └── ui.ts                   # 结果渲染 (collapsed/expanded)
```

---

## 五、社区生态：pi.dev/packages 其它 SubAgent 实现

> 资料来源：`ai_fetch.exe` 抓取 https://pi.dev/packages 各包详情页

pi.dev 包仓库共收录 49 个包，其中与 SubAgent / 多 Agent 直接相关的有以下几个：

### 5.1 一览表

| 包名 | 作者 | 定位 |
|------|------|------|
| `pi-subagents` | yandy0725 | 同进程 subagent 核心（本文分析的主对象） |
| `@tintinweb/pi-subagents` | tintinweb | 原始版 pi-subagents（上游的上游） |
| `pi-crew` | baphuongna | **完整多 Agent 编排框架**（复杂 DAG、子进程、持久化） |
| `pi-vault-mind` | kylebrodeur | Obsidian 知识库 + 派生子 Agent 工作流 |
| `@raindrop-ai/pi-agent` | raindrop-ai | 未知 |
| `@quintinshaw/pi-dynamic-workflows` | quintinshaw | 动态工作流编排 |
| `@narumitw/pi-goal` | narumitw | 目标导向执行 |

### 5.2 pi-crew — 最完整的社区多 Agent 框架

**`pi-crew`** 是当前社区最重量级的实现（431 源文件 / 87K 行源码，606 测试文件 / 85K 行测试）。

#### 架构对比

| 维度 | pi-crew | pi-subagents | pi-dev 示例 |
|------|---------|-------------|------------|
| **进程模型** | 子进程（默认）+ 同进程（实验性） | 同进程 | 子进程 |
| **执行模式** | single / parallel / chain / DAG / goal-loop | foreground / background | single / parallel / chain |
| **工作流** | 内置 YAML 工作流 + `.dwf.ts` 动态脚本 | 无 | 无 |
| **持久化** | 完整磁盘持久化（manifest/tasks/events/artifacts） | `.pi/subagents/<id>/` | 无 |
| **状态恢复** | compaction 自动检测 + resume | session resume | 无 |
| **Steering** | ✅ `steer` action | ✅ `steer_subagent` | ❌ |
| **后台运行** | ✅ async 模式 | ✅ background 模式 | ❌ |
| **并发控制** | 可配置 maxConcurrentWorkers | 默认 4 | 默认 4（最多 8） |
| **子进程启动** | `spawn(pi, ["--print-json", ...])` | `createAgentSession()` SDK | `spawn(pi, ["--print-json", ...])` |

#### 独特能力

- **动态工作流（.dwf.ts）**：TypeScript 脚本编排 Agent 流程，支持 JS 循环/分支/跨步骤审查
- **自适应计划**：planner agent 自动决定子 agent 扇出数量
- **Goal Loop**：多轮子 Agent + 独立 LLM judge 评估目标达成
- **Git Worktree 隔离**：每个任务创建独立 git worktree，安全并行编辑
- **拓扑分析**：运行前自动分析工作流形状，给出性价比建议
- **计划级 HITL**：`requirePlanApproval` 在 plan→execute 边界插入人工审批

### 5.3 pi-vault-mind — 子 Agent 的实战应用

`pi-vault-mind` 内部使用了三种派生子 Agent：

| Agent | 角色 |
|-------|------|
| **Miner** | 读取 vault 文件，提取事实 |
| **Broadcaster** | 生成播客/幻灯片/学习指南 |
| **Heavy-Lifter** | 大规模批量处理 |

子 Agent 通过 `createAgentSession()`（与 pi-subagents 同机制）在后台 fork。这表明 **SubAgent 模式在 pi 生态中已是一个成熟的架构范式**。

### 5.4 选择建议

| 场景 | 推荐 |
|------|------|
| 简单任务拆分、需要后台运行 | pi-subagents（轻量，同进程） |
| 复杂 DAG 工作流、需要审计追踪 | pi-crew（重型，子进程） |
| 快速原型、学习概念 | pi-dev 官方示例（~3500 行单文件） |
| 知识管理 + 自动处理 | pi-vault-mind（场景专用） |
| 最大灵活性 + 最小依赖 | 自研（基于 pi-dev 示例 + 吸收 pi-subagents 特性） |

---

## 六、参考资料

- pi-subagents 源码：`D:\code_space\other\pi-packages\pi-subagents\`
- pi-dev 官方示例：`D:\code_space\other\pi\packages\coding-agent\examples\extensions\subagent\`
- pi-agent SDK：`@earendil-works/pi-coding-agent` → `createAgentSession()`, `SessionManager`
- pi.dev 包仓库：https://pi.dev/packages
