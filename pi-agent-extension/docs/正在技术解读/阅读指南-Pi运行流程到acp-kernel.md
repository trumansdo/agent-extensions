# billion-context-pi 源码阅读指南

> 从 **pi-agent 运行流程** 读到 **acp-kernel 内部算法** 的完整路线图。
> 每个阅读节点标注：**文件路径 → 方法名 → 为什么先读它 → 读时关注什么**。
> 版本：billion-context-pi（工作区根目录）、acp-kernel@0.0.23。

---

## 0. 这份指南怎么用

| 项 | 说明 |
|:--|:--|
| 目标读者 | 已了解 Node/TS 基础，想彻底搞懂本项目"如何工作"的人 |
| 前置知识 | TypeScript 基础、GitHub Actions 常识；无需 pi-agent 扩展开发经验 |
| 建议节奏 | 4 个阶段，每阶段 30 分钟~2 小时，可拆多次 |
| 验证方法 | 每阶段末尾有"验证点"——能回答就说明读懂了 |

### 三个代码库的位置

| 库 | 位置 | 角色 |
|:--|:--|:--|
| pi-coding-agent（宿主） | `node_modules/@earendil-works/pi-coding-agent/dist/`（全局安装处） | 事件源，触发一切 |
| billion-context-pi（adapter） | `src/`（本仓库） | 翻译官 + 调度员 |
| acp-kernel（核心） | `node_modules/acp-kernel/dist/index.js`（或 npm 拉包） | 纯算法引擎 |

> ⚠️ 本项目 devDependencies 里 `acp-kernel` 是**构建期依赖**（tsup 内联打包进 `dist/index.js`），本地 `node_modules/acp-kernel` 可能不存在。可用 `npm pack acp-kernel@0.0.23` 拉到临时目录解压阅读（含 `DESIGN.md`）。

---

## 1. 宏观地图：三层架构

```
┌────────────────────────────────────────────────────────────┐
│  L1  pi-agent 宿主（外部程序，你无法/无需改它）               │
│      · 事件模型：input → before_agent_start → agent_start   │
│        → turn_start → context → before_provider_request     │
│        → message_update → tool_call → turn_end → agent_end  │
│      · 每次要发 LLM 前，触发 context 事件，把消息交给扩展      │
└──────────────────────────┬─────────────────────────────────┘
                           │ 扩展 API（on/registerTool/registerCommand）
┌──────────────────────────▼─────────────────────────────────┐
│  L2  billion-context-pi（adapter，本仓库 src/）              │
│      · 入口接线：index.ts（5 个 wire + 工具注册）             │
│      · 运行时：runtime.ts（状态/配置/锁）                    │
│      · 翻译：messages.ts（Pi消息 ↔ kernel消息）              │
│      · 工具：compress / decompress / search / status         │
└──────────────────────────┬─────────────────────────────────┘
                           │ 纯函数调用（state 进 state 出）
┌──────────────────────────▼─────────────────────────────────┐
│  L3  acp-kernel（纯算法引擎，零 I/O 零状态）                  │
│      · processTurn：每轮 9 节点管线（ref/剪枝/nudge/截断）     │
│      · applyCompression：模型调用 compress 时的建块流程        │
│      · 算法：assignRefs / resolveBoundaries / decideNudge     │
└────────────────────────────────────────────────────────────┘
```

**一句话分层**：L1 决定"什么时候触发"，L3 决定"做什么变换"，L2 是两者之间的翻译官——把 L1 的消息变成 L3 能懂的格式，再把 L3 的结果变回 L1 的格式。

---

## 2. 阅读路线总览（一页图）

```
阶段 A（30min）  Pi 宿主事件模型 ──► 知道扩展"挂在哪、何时被调"
     │
阶段 B（半天）   adapter 入口 + 运行流程 ──► 知道扩展"启动时干什么、每轮干什么"
     │
阶段 C（半天）   4 个工具链路 ──► 知道"模型调用工具时发生了什么"
     │
阶段 D（1-2天）  acp-kernel 核心算法 ──► 知道"压缩的本质逻辑"
     │
阶段 E（可选）   进阶专题（delegate/护栏/自更新/搜索）
```

> 建议按 A→B→C→D 顺序。**D 是重点**——前面都是为理解 D 铺路。

---

## 3. 阶段 A：Pi 宿主——理解"扩展挂在哪"

### A1 ⭐ 起点：事件模型（一次读懂，之后全靠它）

- **文件**：`node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`
- **读什么**：从 `SessionEvent` / `ContextEvent` / `BeforeAgentStartEvent` 三个类型开始，通读事件类型清单。
- **为什么先读**：扩展的全部行为都是"响应这些事件"，不知道事件就没有坐标系。
- **读时关注**：
  - `ContextEvent` 注释原文：`Fired before each LLM call. Can modify messages.` —— **每次** LLM 调用前都触发，是扩展的主战场
  - `BeforeAgentStartEvent`：每次 agent loop 开始前触发一次（系统提示词注入点）
  - `InputEvent`：用户输入被接收后触发（本扩展不监听）
  - `ToolCallEvent` / `ToolResultEvent`：工具执行前后（本扩展在 tool_result 挂护栏）
  - `AgentSettledEvent`：一轮完全结束（delegate 通知相关）

**验证点**：不看源码，凭记忆说出"一次用户消息从 Enter 到显示，事件触发顺序"。

### A2 扩展 API 形状

- **文件**：同上（`ExtensionAPI`、`ExtensionFactory`、`ExtensionContext` 类型）
- **读什么**：`ExtensionAPI.on()` / `registerTool()` / `registerCommand()` 的签名；`ExtensionContext` 提供的 `sessionManager` / `getContextUsage` / `ui` / `cwd`。
- **读时关注**：`sessionManager` 有哪些方法（`getEntries`/`getEntry`/`getSessionFile`/`getSessionId`）——adapter 全靠它读消息。

---

## 4. 阶段 B：adapter 入口与运行流程

### B1 ⭐ 起点：`src/index.ts` → `createAcpExtension`

- **方法**：`createAcpExtension(adapter)`（行 1-27）
- **为什么先读**：这是扩展的生命线——Pi 加载扩展时唯一调用的入口。
- **读时关注**（按函数逐个往下钻）：
  1. `wireCompactionDisable`（行 29-31）：`session_before_compact → {cancel:true}`，为什么必须禁用 Pi 自带压实？（独占压缩权）
  2. `wireSessionLifecycle`（行 40-79）：`session_start` 里做了 7 件事（缓存失效/清 nudge/用户配置/提示词/delegate 注册/自更新/subagent 工具）
  3. `wireContextTransform`（行 82-170）⭐ 全项目核心：context 事件处理器完整 8 步（见 B1.1）
  4. `wireSystemPrompt`（行 172-179）：`before_agent_start` 注入压缩规则
  5. 工具注册（`makeCompressTool` 等 4 个）与命令注册（`makeCommands`）

#### B1.1 `wireContextTransform` 内部 8 步（读源码时对照）

```
① acquireLock(sid)             —— 同一会话串行化
② runtime.stateFor(ctx, msgs)  —— 加载 .acp.json + 转换消息（→ runtime.ts）
③ runtime.configFor(ctx)       —— 实时配置（→ config.ts）
④ tokenCount                   —— 优先 Pi 真实 usage，否则估算
⑤ runtime.core.processTurn(...)—— 交给 kernel 核心（→ 阶段 D）
⑥ runtime.save(turn.state)     —— 状态落盘（→ state.ts）
⑦ coreOutToAgentMessages(...)  —— kernel 消息 → Pi 消息 + 注入 <acp> 标签（→ messages.ts）
⑧ nudge 注入                    —— 需要时 append 一条 user 消息
```

**验证点**：能说出"为什么 context 事件处理里要 acquireLock"（同一次回复会触发多次 context）。

### B2 运行时：`src/runtime.ts` → `createRuntime`

- **方法**：`createRuntime(adapter)` → 返回 `AcpRuntime` 对象
- **读时关注**：
  - `AcpRuntime` 接口（行 30-44）：先看接口全貌——core/store/adapter/prompts/locks 五大件
  - `stateFor`（行 160-185）：**最常用**——加载状态 + 读会话条目 + 转 kernel 消息
  - `configFor`（行 148-153）：实时计算配置（见 B5）
  - `acquireLock`（行 123-132）：链式 Promise 锁实现
  - `mergeLiveEntries`（行 47-95）：omp 宿主兼容（Pi 不需要，可跳过细读）

### B3 状态持久化：`src/state.ts` → `SessionStateStore`

- **方法**：`load` / `save` / `invalidate` / `tryLoadParentState`
- **读时关注**：
  - `save`（行 100-122）：原子写（tmp 文件 + rename），为什么？
  - `load`（行 78-99）：无状态文件 → 初始状态；空块 → 沿 `parentSession` 链向上继承（子会话继承父压缩状态）
  - 状态文件位置：`<sessionFile>.acp.json`（如 `~/.pi/agent/sessions/xxx.jsonl.acp.json`）

### B4 消息转换：`src/messages.ts`

- **方法**：`entriesToCoreMessages` / `coreOutToAgentMessages` / `extractText` / `messageRef`
- **读时关注**：
  - `entriesToCoreMessages`（行 28-50）：Pi 消息 → kernel 消息。注意多 tool-call 的 assistant 消息被拆成 `id#callId` 多条（行 66-80）
  - `coreOutToAgentMessages`（行 160-205）：kernel 消息 → Pi 消息，`acp_summary_*` 跳过、`#callId` 合并回原消息
  - `patchRefTag`（行 238-290）：**给消息末尾注入 `<acp tokens="...">m00001</acp>` 标签**；assistant 消息跳过（防模型回声）
  - `extractText` / `stripRefTag`：文本提取 + 标签剥离

### B5 配置：`src/config.ts`

- **方法**：`resolveConfig` / `resolveDelegate` / `parsePercent`
- **读时关注**：
  - `resolveConfig`（行 96-121）：环境变量 `ACP_MODEL_CONTEXT_LIMIT` > adapter > 模型 contextWindow > 150K 兜底
  - `AdapterConfig` 接口（行 20-72）：全部可调参数（这是配置文档 `CONFIGURATION.md` 的代码来源）

---

## 5. 阶段 C：4 个工具链路

> 每个工具的模式一致：`makeXXXTool(runtime)` 返回 `ToolDefinition`，`execute` 里调 `handleXXX`。读一个就懂四个。

### C1 `src/compress-tool.ts`（最重）

- **方法**：`makeCompressTool` → `handleCompress`（行 52-135）
- **读时关注**：
  - `handleCompress` 流程：`stateFor` → `processTurn`（同步快照）→ `estimateTokens`（算 before）→ `core.applyCompression`（kernel 建块）→ `save` → 返回 `▣ ACP | 56.8K → 28.2K tokens` 摘要
  - 为什么工具执行前也要跑 `processTurn`？（保证工具看到的范围和模型看到的一致）
  - 参数 schema（TypeBox）：`content[]` 数组 + `summaryMaxChars` 覆盖

### C2 `src/decompress-tool.ts`

- **方法**：`makeDecompressTool` → `handleDecompress`（行 138-244）
- **读时关注**：
  - 参数解析顺序：**先查消息 ref（UUID）再查块 id**（行 146-152）——为什么？（十六进制消息 ref 会被误读成块号）
  - 三种输出模式：inline（消息默认）/ file（块默认）/ toFile（自定义）
  - `resolveToFilePath`（行 70-90）：路径白名单（/tmp、~/.cache/opencode、~/.cache/pi）——安全设计
  - `findMessageContent`：消息原文在 **Pi 的 session 日志**里，不在块里（块只存摘要+ref 指针）

### C3 `src/search-tool.ts`

- **方法**：`makeSearchTool` → `handleSearch`（行 39-58）
- **读时关注**：`buildSearchDocs`（src/search-index.ts）构建索引 → `searchBlocks`（kernel）评分 → 格式化结果（带 decompress 提示）

### C4 `src/status-tool.ts`

- **方法**：`makeStatusTool` → `handleStatus`（行 46-113）
- **读时关注**：
  - 也先跑 `processTurn`——"报告与模型实际看到的一致"
  - overview 模式附加 nudge 决策 + 可压缩范围 + delegate 用量

**验证点**：能说出 decompress 时"块内容"和"消息原文"分别存在哪里。

---

## 6. 阶段 D：acp-kernel 内部（核心中的核心）

> 源码：`acp-kernel@0.0.23` 的 `dist/index.js`（打包单文件，2943 行）。下面行号为该文件行号。

### D0 起点：`DESIGN.md`（20 分钟建立心智模型）

- 文件：`package/DESIGN.md`（npm pack 后可见）
- **读什么**：§1 心智模型（模型写摘要、kernel 编排）、§2 模块边界（纯函数/零 I/O）、§3 领域类型（四件套）、§5 端口面（唯一依赖 countTokens）
- **关键认知**：kernel 从不调用模型、不持有状态、不做 I/O——"压缩"的全部决策逻辑都在这里

### D1 总入口：`createCore`（行 1111）

- **方法**：`createCore(ports)` → 返回 `{processTurn, applyCompression, decompress, search, status}`
- **读时关注**：ports 只有 `countTokens`（可注入）；`defaultNodes()` 暴露 9 节点管线

### D2 ⭐ `processTurn`（行 1253）—— 每轮被动执行的管线

- **读法**：先看 `buildNodes`（行 1320-1330）拿到 9 节点顺序，再逐个读节点实现：
  ```
  ① assignRefsNode       行 1327  → assignRefs（行 31）
  ② syncBlocksNode       行 1335  → syncBlocks（行 246）+ advanceSurvival（行 123）
  ③ pruneNode            行 1342  → prune（行 135）
  ④ filterNode           行 1348  → applyMessageFilters（行 684）
  ⑤ hideCompressCallsNode 行 1355 → hideConsumedCompressCalls（行 599）
  ⑥ recommendNode        行 1362  → buildCompressibleRanges（行 999）
  ⑦ nudgeNode            行 1373  → decideNudge（行 1684）
  ⑧ emergencyTruncateNode 行 1407 → truncateLargeToolOutputs（行 529）
  ⑨ renderRefsNode       行 1322  → renderVisibleRefs（行 807）
  ```
- **读时关注**：每个节点输入输出都是 `{messages, state, effects}`（IO 结构，行 1095）——节点管线模式的精髓

### D3 ⭐ `applyCompression`（行 1113）—— 模型调用 compress 时的主动流程

- **读法**：五步走——
  1. 范围分类（行 1127-1160）：每个 range 跑 `resolveBoundaries` → ok/consumed/unknown/invalid 四态
  2. 排序去重（行 1162-1186）：重叠范围后者跳过
  3. minCompressRange 门控（行 1188-1216）：太小拒绝
  4. 逐 range `applySingleRange`（行 1218-1240）
  5. 收尾（行 1241-1249）：stats 更新 + **nudge 基线重置**（反馈环修复）

### D4 核心算法逐个深读（按依赖顺序）

| # | 方法（行号） | 一句话 | 读时关注 |
|:--|:--|:--|:--|
| 1 | `assignRefs`（31） | 分配 mNNNNN | 单调递增、保护消息用 `BLOCKED` 占位 |
| 2 | `resolveBoundaries`（417） | ref → 消息索引 | 错误分类 unknown vs consumed；nestedBlockIds 检测 |
| 3 | `prune`（135） | 覆盖消息→摘要消息 | 首条 user 永不替换；孤儿 tool/result/reasoning 清理链 |
| 4 | `syncBlocks`（246） | 块激活同步 | 被消费/消息消失 → active=false；`advanceSurvival` 年轻→年老 |
| 5 | `buildCompressibleRanges`（999） | 算可压缩范围 | 区间合并：refNum 连续 + user 消息≥3 条断开 |
| 6 | `applySingleRange`（1441） | 一个范围→一个块 | 边界配对调整（tool/reasoning）→ tier 解析 → 保护过滤 → 建块 |
| 7 | `decideNudge`（1684） | 要不要劝压缩 | 三条路径（正常增长/超限/紧急）+ cadence 节流 + 三层 tier |
| 8 | `hideConsumedCompressCalls`（599） | 隐藏历史 compress 调用 | 防止模型重复压同一范围 |
| 9 | `truncateLargeToolOutputs`（529） | 紧急截断 | 最后安全阀，usage≥95% 才触发 |

### D5 关键机制：多级压缩 T1→T2→T3

- **读法**：顺着 `applySingleRange` 里的两行核心：
  ```js
  // 行 1458-1461
  const targetTier = resolveTargetTier(state, resolved.nestedBlockIds, isBlockBoundary);
  const outputTier = isBlockBoundary ? Math.min(3, targetTier + 1) : 1;
  ```
- **理解**：压缩"消息范围"→ 永远 T1；压缩"块范围"（如 b1..b5）→ T2（或 T3），且被消费的块 `active=false` 但数据保留（`directBlockIds` 记录）。这就是"蒸馏"。
- 对照阅读：`decompress(full:true)` 沿 `directBlockIds` 递归恢复（adapter 侧 `decompress-tool.ts` 的 `resolveBlockMessages`）。

**验证点**：能画出"压缩 b1..b3 三个 T1 块后，state.blocks 里发生了什么变化"。

---

## 7. 验证理解的方法（读完别信，要测）

| 方法 | 操作 | 验证什么 |
|:--|:--|:--|
| 改参数跑 E2E | `scripts/e2e/scenarios/*.json` 里改剧本，`npm run e2e` | 端到端行为是否符合预期 |
| 开调试日志 | `ACP_DEBUG=1 pi` → 看 `~/.pi/acp.log` | context 管线各节点实际输出（context-in/processTurn/context-out 事件） |
| 看状态文件 | 会话后读 `~/.pi/agent/sessions/*.acp.json` | 块结构/tier/stats 是否如你所想 |
| 单测对照 | `tests/` 目录按文件名对照 src/ | kernel/adapter 边界行为 |
| 手动 acp_status | 会话中调 `acp_status({scope:"compressed"})` | 实际压缩块与状态文件一致 |

---

## 8. 常见误区对照表

| ❌ 误区 | ✅ 真相 |
|:--|:--|
| kernel 会写摘要 | kernel **从不调用模型**，摘要是模型通过 compress 工具传入的字符串 |
| 压缩 = 删除消息 | 数据仍在块里（`effectiveMessageIds` 指针 + 摘要），decompress 可恢复 |
| 状态存在内存里 | 每次 context 事件后原子写盘 `<session>.acp.json` |
| `<acp>` 标签是 kernel 加的 | adapter 的 `coreOutToAgentMessages.patchRefTag` 加的；kernel 只产生纯文本 ref 逻辑 |
| mNNNNN 是消息 ID | 是**引用号**（ref），映射到内部 rawId；保护消息是 `BLOCKED` |
| 压缩只压消息 | 还能压**块**（T2/T3 蒸馏），边界写 `b3` 而非 `m00001` |
| 模型想压哪就压哪 | 有保护机制：最近 N 条、最后 user、protectedTools 及其 tool-result 配对 |

---

## 9. 速查表：关键方法 → 文件 → 行号

### billion-context-pi（src/）

| 方法 | 文件 | 作用 |
|:--|:--|:--|
| `createAcpExtension` | index.ts:17 | 入口，接线全部 hook |
| `wireContextTransform` | index.ts:82 | ⭐ context 事件 8 步管线 |
| `createRuntime` | runtime.ts:113 | 运行时容器 |
| `stateFor` | runtime.ts:160 | 加载状态+转消息 |
| `SessionStateStore.load/save` | state.ts:78/100 | 状态持久化 |
| `entriesToCoreMessages` | messages.ts:28 | Pi→kernel 消息 |
| `coreOutToAgentMessages` | messages.ts:160 | kernel→Pi 消息 |
| `patchRefTag` | messages.ts:238 | 注入 <acp> 标签 |
| `handleCompress` | compress-tool.ts:52 | compress 工具实现 |
| `handleDecompress` | decompress-tool.ts:138 | decompress 工具实现 |
| `handleSearch` | search-tool.ts:39 | search 工具实现 |
| `handleStatus` | status-tool.ts:46 | status 工具实现 |

### acp-kernel（dist/index.js @0.0.23）

| 方法 | 行号 | 作用 |
|:--|:--|:--|
| `createCore` | 1111 | 总入口 |
| `processTurn` | 1253 | 每轮管线 |
| `applyCompression` | 1113 | 模型调 compress 时的流程 |
| `applySingleRange` | 1441 | 一个范围→一个块 |
| `assignRefs` | 31 | ref 分配 |
| `resolveBoundaries` | 417 | ref→索引 |
| `prune` | 135 | 覆盖→摘要消息 |
| `syncBlocks` | 246 | 块同步 |
| `buildCompressibleRanges` | 999 | 可压缩范围 |
| `decideNudge` | 1684 | nudge 决策 |
| `hideConsumedCompressCalls` | 599 | 隐藏历史调用 |
| `truncateLargeToolOutputs` | 529 | 紧急截断 |

---

## 附：推荐的"第一次通读"顺序（最小闭环）

```
1. DESIGN.md（kernel 心智模型，20min）
2. types.d.ts 事件模型（坐标系，20min）
3. index.ts wireContextTransform（扩展主战场，30min）
4. runtime.ts stateFor + config.ts resolveConfig（数据来源，20min）
5. kernel processTurn → decideNudge（算法核心，1h）
6. kernel applyCompression → applySingleRange（压缩执行，1h）
7. compress-tool.ts + decompress-tool.ts（工具闭环，30min）
→ 完成。此时你已经能回答"压缩到底怎么发生的"。
```
