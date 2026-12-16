# ContextClipLedger 技术实现文档

> 版本 2.1 · 2026-12-15 · 对齐 DSH 0.3.0-rc.1 / rc.2 当前实现

## 1. 架构总览

- 插件入口：`index.ts` → `ts-dsh/plugin.ts` → `ClipLedgerCompactionEngine`。
- `ClipLedgerCompactionEngine extends CompactionEngine`，构造时 `super(ctx)` 注册为唯一 `ctx.compaction`。
- `cordis.yml` / `cordis.patch.yml` 同时禁用 `dsh-compaction-basic` 与 `dsh-compaction-tool-result-pruner`；无 monkey-patch、无 adapter、无降级引擎。
- 权威状态：DSH append-only session log + `sessionData` 状态 `clip-ledger`（stateVersion 1）。
- 档案馆：按需扫描 session log 重建历史页；索引与召回会递归展开 surface replace 链（剪报页/pruner/image-offload）回到原始事件。
- 原生引擎：Rust + napi，唯一 .node 实现；DSH 热路径调用 `countTokens` / `extractiveSummarize`。

已删除的旧实现：SQLite/Drizzle 权威存储、`SessionStore`、`PluginOrchestrator`、`CompactionDriver`、`send-view`、独立消息表、DSH/PI adapter 归一化层、旧截断压缩函数与对应旧测试。

## 2. 活模块地图

| 模块 | 职责 |
|---|---|
| `ts-core/surface-plan.ts` | surface 快照、保护区/baseMark/链尾、raw/rebase 区间、clip 版面、覆盖校验、claimed 消息投影 |
| `ts-core/gate.ts` | 闸门决策与策略解析 |
| `ts-core/checkpoint-frame.ts` | 剪报页模型可见框定 |
| `ts-core/tool-definitions.ts` | 6 个工具的唯一 schema/描述来源 |
| `ts-core/system-prompt.ts` | 字节稳定的剪报概念模型提示段 |
| `config.yml` | 独立配置文件（生产参数默认值与注释） |
| `ts-dsh/config-file.ts` | config.yml 加载、zod 校验、Cordis/环境变量覆盖合并 |
| `ts-core/config.ts` | RuntimeConfig 类型、同值 CONFIG 兜底、不变量、Rust EngineConfig JSON |
| `ts-dsh/compaction-engine.ts` | DSH backend、pre-step 闸门/nudge、overflow 兜底、事务落盘、工具执行 |
| `ts-dsh/state.ts` | `sessionData` 状态定义与纯 fold |
| `ts-dsh/surface.ts` | 真实 `tokenMeter.measure(session)` → surface 快照、抽取输入 |
| `ts-dsh/archive.ts` | 日志重建档案馆、检索、硬预算调阅 |
| `ts-dsh/tools.ts` | DSH ToolDefinition 适配与剪报 prose 渲染 |
| `src/*.rs` | tiktoken 分词、抽取式摘要、宿主无关容量/闸门端口 |

## 3. DSH 宿主对接

### 3.1 服务与注册

`ClipLedgerCompactionEngine` 注入 `llm`、`tokenMeter`、`sessions`、`sessionData`、`systemPrompt`；`[Service.init]` 中：

- 向 `ctx.systemPrompt.section` 注册 `context-clip-ledger` 段（order 4500，字节稳定）；
- 通过 `ctx.inject(['tools'])` 注册 6 个工具；未声明并发安全，由 DSH 按 exclusive 串行调度；
- 注册 `agent/pre-step`（prepend）与 `agent/request-error` 事件处理；
- 通过 `ctx.effect` 绑定生命周期，卸载时释放。

### 3.2 pre-step 闸门与 nudge

1. `evaluatePreStepView` 读取真实 surface，并把本轮 claimed 用户消息投影进 planning snapshot。
2. 计算 policy、rawRange、rebaseRange、clipPlan 与闸门判定。
3. `force` / `reject` 直接处理：force 在真实 surface 上收桌，重试后仍不满足则 `{kind:'reject'}`。
4. `enter` 路径下，每 turn 至多注入一次 nudge；已有 nudge 时复用其文本。
5. nudge 只给出版面/区间/ref，不替模型写摘要；模型通过工具提交。

### 3.3 溢出兜底

`agent/request-error` 监听 `CONTEXT_WINDOW_EXCEEDED_CODE`：每会话最多一次 `compactIfNeeded(agent,'context-overflow')` 后返回 `{kind:'retry'}`；`agent/status='idle'` 或会话状态变化时清理重试标记。非上下文溢出错误原样透传。

## 4. 状态与事务

### 4.1 sessionData 状态（`clip-ledger`）

`ts-dsh/state.ts` 以纯 fold 从日志重建：

- `openTurn`、`busyCompactionId`、`pendingSummary`；
- `checkpoints[]`：`ref`、`kind`、`nodeSeq`、`summarySeq`、`startSeq`、`endSeq`、`shadowedSeqs`、`shadowedTokenCount`、`rebaseEpoch`；
- `rebaseEpoch`、`compactedAtEpoch`。

`compaction/start` 设锁，`summary` 暂存摘要，`user/message` replace 且 source 为 `compact-checkpoint` 时落剪报页，`compaction/end` 释放锁；`session/end-seed` 清理上一生命周期的锁但保留剪报页与 epoch。

### 4.2 事务四事件

成功落页必须紧邻：

1. `compaction/start`：自动/范围事务 `turn` = open turn；独立 `/compact` 为 `null`。
2. `compaction/summary`：unmarked（`rawOutput`，无 `llmStreamCall`），含阴影区间/节点/token、provider、model。
3. `user/message`：`surfaceOp.replace(startSeq,endSeq)`，`source=compactCheckpointSource(compactionId, sourceCommandId)`，`sourceEventSeqs=[startSeq, summarySeq, ...shadowed]`。
4. `compaction/end`。

失败时 catch 恰补一条带 `errorChain` 的 `end`。落盘前检查框定后摘要 < 原区间；写后检查新 surface 可见 token 严格下降。剪报页正文页首固定 `[剪报 ref]`，模型可见标签 `<剪报页>` / `<ctx ref="..." />`；摘要正文原样保留不截断。

## 5. 闸门、规划与工具

### 5.1 计量与预算

- total/surface/node token 来自宿主 `ctx.tokenMeter.measure(session)`；摘要/召回预算用 native `countTokens`。
- `reservedOutput = header.config.maxTokens ?? resolvedModelInfo.defaultMaxTokens + reasoningReserve`。DSH `llm-deepseek` 默认 `maxTokens=256000`，真机 reservedOutput 为 260096。
- I4：`totalTokens + reservedOutput <= contextWindow` 必须成立。

### 5.2 规划器

- `protectedStartPosition` 按最近 N 轮真实用户消息计算，排除剪报页、nudge、runtime-context。
- `selectRawRange` 跳过 system 头、baseMark、活跃剪报页链尾与保护区，并把边界吸附到工具配对安全位置。
- `planClipLayout`：按 granularity 切格；每格至少 `minSegmentTokens`，过薄尾格并入前格，整段过薄返回 null；单次最多 `maxClipRounds` 轮。
- nudge 规划与 `ctx_clip` 校验共用 `planClipLayout`，并在 pre-step 投影 claimed 消息，保证跨步骤一致。

### 5.3 工具与错误

6 工具由 `ts-core/tool-definitions.ts` 唯一定义，`ts-dsh/tools.ts` 适配 `output.schema={type:'object'}` 与剪报 prose render。稳定错误码：`incomplete_coverage`、`plan_mismatch`、`epoch_not_allowed`、`invalid_range`、`archived_ref`、`no_pending_plan`、`summary_too_long`、`no_session`、`cancelled`、`unknown_tool`、`host_error`。

## 6. Rust NAPI 与配置

DSH 热路径使用：

- `countTokens(modelId, text)`：真实 tiktoken 计数；
- `extractiveSummarize(modelId, messagesJson, maxTokens)`：模型不可用时的抽取式接续摘要，遵守真实分词预算。

宿主无关端口（DSH 当前不调用，保留给其他宿主与测试）：`capacityCompute`、`gateCheck`、`evaluateCandidates`、`extractiveCompress`、`updateDensity`、`invalidate`、`warmup`（`warmup` 目前为空实现）。DSH 的容量/闸门由宿主 tokenMeter 与 `ts-core/gate.ts` 负责。

- 配置加载（高 → 低）：环境变量 `CLIP_LEDGER_*` → Cordis `models[modelId]` → Cordis 全局 profile config（按 `id: context-clip-ledger`，可用 `configFile` 指定外部 YAML）→ `config.yml` 的 `models[modelId]` → `config.yml` 共用配置；加载与按模型解析在 `ts-dsh/config-file.ts`，`provider/modelId` 优先于裸 `modelId`。
- 校验：先过 zod schema，再过 `assertConfigInvariants()`；缺文件、未知字段、格式错误、关系冲突直接拒绝启动。
- `ts-core/config.ts` 保留同值 `CONFIG` 兜底与宿主无关类型；引擎用合并后的 `RuntimeConfig` 调 `buildEngineConfigJson()` 生成 Rust EngineConfig JSON。
- 构建：`node scripts/build-native.mjs`（cargo release + 复制 `.node`）。
- 包入口：`index.ts`；bundle patch：`cordis.patch.yml`；peerDependencies 由 DSH 宿主提供。

## 7. 测试与验证

```text
npx tsc --noEmit
npx vitest run
cargo test --lib
node scripts/build-native.mjs
```

- `test/helpers/dsh-harness.ts` 使用真实 DSH `SessionStore` / `ArraySessionData` / `TokenMeter` / `SystemPrompt` / `ToolsService` / `NativeToolRegistry` / `sessionData` 状态机；仅 `llm.resolveModelInfo` 与最小 Agent 字段是边界替身。没有 mock 压缩引擎、token 计量、surface 校验或 sessionData fold。
- 自动化覆盖：四事件事务、锁、失败 close、真实 token 下降、sessionData fold、`validateSessionLog` 回放、pre-step 三类 nudge（compact/clip/rebase）投影、I4 reject、request-error 重试、真实 ToolsService 调度与 render、真实 systemPrompt 装配、真实 DSH `tool/result` pruner replace 链的 `ctx_index`/`ctx_recall` 原文还原、legacy `compaction-basic` 剪报页迁移与召回、模型可见工具/提示/摘要语言边界。
- 原生测试直接加载 `.node`。注意：`capacityCompute` / `gateCheck` / `extractiveCompress` 是宿主无关端口，**DSH 热路径不调用**；DSH 热路径的容量/闸门走 `ctx.tokenMeter` + `ts-core/gate.ts`，摘要/召回预算是 `native.countTokens`，强制收桌摘要是 `native.extractiveSummarize`。`test/tokenizer-native.test.ts` 中 capacityCompute 测试只验证端口契约，不代表 DSH 容量计算。
- 真机 headless（真实 LLM 驱动的 nudge → 模型工具调用 → 落页、跨进程 JSONL 会话恢复）依赖 API key 手动回归；`scripts/simulations/` 为离线推演脚本，不是测试。`test/dsh-pruner-archive.test.ts` 与 `test/dsh-nudges.test.ts` 覆盖真实 DSH 服务内的落页与 nudge，但不替代真机模型闭环。


## 8. 宿主版本与边界补充（2026-12-15）

- 兼容范围：`engines.dsh = ">=0.3.0-rc.1 <0.4.0"`，peerDependencies 同步覆盖 rc.1 / rc.2；已比对 rc.1 与 Desktop 内置 rc.2 的关键 API 源码（compaction、session-data、tools、system-prompt、token-meter、agent、session），除一处注释路径外一致。0.4.0 会被拒绝。
- 本机版本矩阵：CLI 0.3.0-rc.1；Desktop 内置 0.3.0-rc.2；TUI 0.21.2 自身只声明到 rc.1（其安装曾被 rc.2 拒绝）。
- 本插件禁用的是 `compaction-basic` 与 `tool-result-pruner`；`spill-policy` / `image-offload` 仍属宿主层：前者把超大工具输出落到 spill 文件并保留 locator（session log 只含预览+通知），后者只在 provider 图片预算错误时替换旧图。
- 要让插件在 Desktop/TUI 生效，必须把本包作为 bundle 安装到对应 profile（`.dsh/profiles/desktop` 或 `.dsh/profiles/dsh-tui`）；只在插件目录用 `--patch cordis.yml` 只影响该次命令。



