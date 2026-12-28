# ContextClipLedger 技术实现文档

> 版本 3.0 · 2026-12-17 · 零模型确定性剪报 + 边界模型重编兜底

## 1. 架构总览

- 插件入口：`index.ts` → `ts-dsh/plugin.ts` → `ClipLedgerCompactionEngine`。
- `ClipLedgerCompactionEngine extends CompactionEngine`，构造时 `super(ctx)` 注册为 `ctx.compaction`。
- `cordis.yml` / `cordis.patch.yml` 禁用根层 `dsh-compaction-basic` 与 `dsh-compaction-tool-result-pruner`；无 monkey-patch、无 adapter、无降级引擎。
- **常规 compact / clip / rebase 由 pre-step 门控直接触发插件自动执行**：compact 首批与 clip 补页共用统一剪报流水线 `runClipPlan`（`planClipLayout` 按输入大小切 1..N 段，全部落 `c{N}` 页；首批覆盖全部 raw、不受 `maxClipRounds` 限制，补页受 `maxClipRounds` 限制），经 `autoCompactRange` → `replaceRegion` 落四事件事务，不调用模型、不注入 nudge。
- **边界模型兜底**：仅当确定性 rebase 无法缩小且 `boundary.modelFallback=true`、`floor - rebaseTokens < ceiling` 时，记录 `boundaryFallbackEpoch`，在同 epoch 的 enter 决策附一次边界提示；模型按插件给定范围调用 `ctx_rebase`（范围末尾若是无编号的 assistant，提示省略 `range.end`，由插件按提示范围末尾补齐），插件仍决定 ref 与覆盖边界。
- 权威状态：DSH append-only session log + `sessionData` 状态 `clip-ledger`（stateVersion 1）。
- 档案馆：按需扫描 session log 重建历史页；索引与召回递归展开 surface replace 链（剪报页/pruner/image-offload）回到原始事件。
- 原生引擎：Rust + napi 提供 tiktoken 计价与宿主无关容量/抽取端口；DSH 热路径使用 `countTokens` + 宿主 `ctx.tokenMeter`。

已删除的旧实现：SQLite/Drizzle 权威存储、`SessionStore`、`PluginOrchestrator`、`CompactionDriver`、`send-view`、独立消息表、DSH/PI adapter 归一化层、旧截断压缩函数；模型侧 `ctx_clip` / `ctx_compact` 写摘要工具已移除。

## 2. 活模块地图

| 模块 | 职责 |
|---|---|
| `ts-core/deterministic-clip.ts` | 零模型确定性剪报生成器：片段切分、线索评分、去重、工具工作描述/文件感知摘要、指针化、预算裁剪、稳定渲染 |
| `ts-core/surface-plan.ts` | surface 快照、保护区/baseMark/链尾、raw/rebase 区间、clip 版面、覆盖校验、claimed 消息投影 |
| `ts-core/gate.ts` | 门控决策与策略解析（枚举保留 `nudge_*` 作为内部历史名，实际自动执行） |
| `ts-core/checkpoint-frame.ts` | 剪报页模型可见框定 |
| `ts-core/tool-definitions.ts` | 4 个工具的唯一 schema/描述来源（boundary `ctx_rebase` + status/index/recall） |
| `ts-core/system-prompt.ts` | 字节稳定的剪报概念模型提示段 |
| `config.yml` | 独立配置文件（含 `boundary.modelFallback`） |
| `ts-dsh/config-file.ts` | config.yml 加载、zod 校验、Cordis/环境变量覆盖合并 |
| `ts-core/config.ts` | RuntimeConfig 类型、同值 CONFIG 兜底、不变量、Rust EngineConfig JSON |
| `ts-dsh/compaction-engine.ts` | DSH backend、pre-step 自动剪报、边界兜底、overflow、事务落盘、工具执行 |
| `ts-dsh/state.ts` | `sessionData` 状态定义与纯 fold |
| `ts-dsh/surface.ts` | 真实 `tokenMeter.measure(session)` → surface 快照、剪报源消息抽取 |
| `ts-dsh/archive.ts` | 日志重建档案馆、检索、硬预算调阅 |
| `ts-dsh/tools.ts` | DSH ToolDefinition 适配与剪报 prose 渲染 |
| `src/*.rs` | tiktoken 分词、宿主无关容量/闸门/抽取端口 |

## 3. DSH 宿主对接

### 3.1 服务与注册

`ClipLedgerCompactionEngine` 注入 `llm`、`tokenMeter`、`sessions`、`sessionData`、`systemPrompt`；`[Service.init]` 中：

- 向 `ctx.systemPrompt.section` 注册 `context-clip-ledger` 段（order 4500，字节稳定）；
- 通过 `ctx.inject(['tools'])` 注册 4 个工具；未声明并发安全，由 DSH 按 exclusive 串行调度；
- 注册 `agent/pre-step`（prepend）与 `agent/request-error` 事件处理；
- 通过 `ctx.effect` 绑定生命周期，卸载时释放。
### 3.2 pre-step 自动剪报与边界兜底

1. `evaluatePreStepView` 读取真实 surface，并把本轮 claimed 用户消息投影进 planning snapshot（仅用于门控/保护区规划）。
2. 计算 policy、rawRange、rebaseRange、clipPlan 与门控判定。
3. `force` / `reject` 直接处理：force 在真实 surface 上确定性收桌，重试后仍不满足则 `{kind:'reject'}`。
4. `compact` / `clip` / `rebase` 动作在真实 surface 上执行 `runAutoClipStep`；一次 pre-step 至多自动执行一轮动作，然后重评门控并处理 force/reject。
5. 正常路径不注入任何 nudge；`buildNudge` 只在 `track.boundaryFallbackEpoch` 与当前 rebaseEpoch 一致且本 epoch 尚未提示时发一次边界 `ctx_rebase` 提示。
6. `runRebaseTool` 校验 `boundaryFallbackEpoch/AskedEpoch`、覆盖范围、工具配对与缩减保证；成功后清空边界状态。

### 3.3 溢出兜底

`agent/request-error` 监听 `CONTEXT_WINDOW_EXCEEDED_CODE`：每会话最多一次 `compactIfNeeded(agent,'context-overflow')`（确定性 force）后返回 `{kind:'retry'}`；`agent/status='idle'` 或 `assistant/message` 时清理重试标记。非上下文溢出错误原样透传。

## 4. 状态与事务

### 4.1 sessionData 状态（`clip-ledger`）

`ts-dsh/state.ts` 以纯 fold 从日志重建：

- `openTurn`、`busyCompactionId`、`pendingSummary`；
- `checkpoints[]`：`ref`、`kind`、`nodeSeq`、`summarySeq`、`startSeq`、`endSeq`、`shadowedSeqs`、`shadowedTokenCount`、`rebaseEpoch`；
- `rebaseEpoch`、`compactedAtEpoch`。

`compaction/start` 设锁，`summary` 暂存摘要，`user/message` replace 且 source 为 `compact-checkpoint` 时落剪报页，`compaction/end` 释放锁；`session/end-seed` 清理上一生命周期的锁但保留剪报页与 epoch。

### 4.2 事务四事件

成功落页必须紧邻：

1. `compaction/start`：自动/范围事务 `turn` 为 open turn（无 open turn 预步为 `null`）；独立 `/compact` 为 `null`。
2. `compaction/summary`：unmarked（`rawOutput`，无 `llmStreamCall`），含阴影区间/节点/token、provider、model；确定性页 `provider=context-clip-ledger`、`model=clip-rules-v13-rust`（以原生生成器版本为准）。
3. `user/message`：`surfaceOp.replace(startSeq,endSeq)`，`source=compactCheckpointSource(compactionId, sourceCommandId)`，`sourceEventSeqs=[startSeq, summarySeq, ...shadowed]`。
4. `compaction/end`。

失败时 catch 恰补一条带 `errorChain` 的 `end`。落盘前检查框定后摘要 < 原区间；写后仍以宿主 tokenMeter 验证下降。剪报页不再写 `[剪报 ref]` 页首；每个 text block 末尾都带 `<ctx ref="..." />`，剪报页 ref 只认该标签，不用事件 seq 兜底；摘要正文原样保留不截断。

## 5. 闸门、规划与工具

### 5.1 计量与预算

- total/surface/node token 来自宿主 `ctx.tokenMeter.measure(session)`；确定性生成器预算与召回预算用 native `countTokens`。
- `reservedOutput = (header.config.maxTokens ?? resolvedModelInfo.defaultMaxTokens) + reasoningReserve`。DSH `llm-deepseek` 默认 `maxTokens=256000`，真机 reservedOutput 为 260096。
- I4：`totalTokens + reservedOutput <= contextWindow` 必须成立。

### 5.2 规划器与生成器

- `protectedStartPosition` 按最近 N 轮真实用户消息计算，排除剪报页、nudge、runtime-context。
- `selectRawRange` 跳过 system 头与保护区；有活跃剪报页链时从链尾之后开始（链尾优先于 baseMark，避免检查点之间出现 raw 断点）；无链时 `c1` 从 baseMark 边界节点开始（包含达到/越过 baseMark 的节点），此前头部 raw 保留；边界吸附到工具配对安全位置。
- `planClipLayout`：compact 首批与 clip 补页共用，按 granularity / minSegmentTokens /（clip 的）maxClipRounds 切成 1..N 段，全部落 `c{N}`；compact 首批传入 `maxClipRounds=0` 覆盖全部可压 raw，clip 补页受 `maxClipRounds` 限制；过薄尾格并入前格，整段过薄返回 null。
- `selectRebaseRange(snapshot, protectedRounds, baseMarkTokens)`：默认 `baseMarkTokens=0`（从 system 之后覆盖 baseMark）；当 `compaction.preserveBaseMarkOnRebase=true` 时从 baseMark 边界开始保留头部 raw。force 始终使用完整收桌范围，不受该开关影响。
- `generateDeterministicClip`：切分句子/长行、按角色与约束/路径/数字线索打分、去重、每消息限 3 个保留片段、工具结果抽取工作描述与文件感知摘要（read/grep/glob/edit/write/apply_patch/通用工具参数；完整或大段输出不进入剪报），极紧预算下工具摘要优先于普通正文、旧剪报保留指针与高价值片段、按 token 预算裁剪、固定顺序渲染；同输入字节一致。
- 工具结果摘要：`pwsh/powershell/bash/sh/zsh/shell/exec/terminal/cmd` 优先用 `description` + 结果高信号行（状态/错误/计数/容量/`key=value`）而非原始命令；`web_fetch` 输出 URL/HTTP 状态/页面标题；`web_search` 输出查询词、来源数与来源标题；`cua_run_code` 输出代码首行 + 结果摘要；`skill` 工具结果不摘要、不截断，原文以内嵌〔技能原文〕块强制保留，旧剪报重剪时同样原样保留；短结果直接保留状态，错误优先摘要并去重。- 剪报素材分栏：`clipSourceMessagesForSeqs` 保留完整 `content` 供档案馆/测试使用，同时生成 `clipContent`（去除 reasoning、工具调用压成单行摘要）与独立 `reasoning`、`contextLabel`。候选优先级：直接用户消息硬保护 > 助手最终 text > 工具结果摘要 > 其它上下文 > 推理思考 > 代码片段；极小预算保底一条内容行，不再产出纯指针页。`reasoning` 行输出为 `（推理思考）`，非用户上下文输出为 `（其它上下文 · <类型>）`，避免把思考误标成代码。
- 同一页至少带整页指针与恢复指引；`ctx_recall` 可按页 ref 或请求层规范 `m{N}` 调回原始事件。剪报页正文、边界提示、`ctx_status` 与 `ctx_recall` 统一使用请求层规范 m 编号，内部事件 seq 只用于日志定位。
- 请求层只给已有 text block 的非 assistant 消息（用户/工具/开发者）分配规范 m 编号并在块开头注入标签；assistant 不分配、不登记、不占用 m 编号，也不注入请求正文，只在派生请求中清洗历史误输出的 ctx 标签（空标签块移除并同步过滤 `replayState.blocks`，改文本时清 pi-ai `textSignature`）。没有 text block 的消息不补合成块、不分配 m 编号、不改 `replayState.blocks`。压缩范围是连续 seq 区间：首段从最后一个检查点开始，后续分段首尾相接不中断；区间内无标签消息照常进入剪报。编号不依赖 plugin record 写入成功：`ts-dsh/text-ref-numbering.ts` 是唯一编号规则源，请求层与宿主 `clipLedgerSurface` 投影共用；最终 HTTP 请求由 `session.deriveMessages()` 直接产出给 `llm.stream`，因此抓包里的 `<ctx ref="mN" />` 与可视化 `ctxRefs` 同源同号。跨模块导致 `appendPluginRecord` 失败时，兜底通过 `Session.commit` + 宿主 `ctx.emit("session/event")` 写入同形 ignorable 记录，保证重启后已注入过的消息仍能重放原标签。恢复/接管时已存在的 baseline 消息：请求正文不回填，投影也不预分配/展示编号（只展示已持久化记录或原始 m 标签），保护已有会话前缀缓存且可视化不会出现假回填；新消息在请求派生时分配 m 编号并落 text-ref 记录，最终 HTTP 正文与可视化同号。剪报源与档案馆使用统一块渲染覆盖 text / reasoning / tool-call / 图片占位；可视化在剪报 user 消息旁展示范围端点 ref 与 seq 区间；顶部色条按 surface 顺序、每节点一块，按 heuristic token 占比绘制 system / raw / 检查点 / 保护区四色，悬浮显示对应 ref / seq / token。

### 5.3 工具与错误

4 工具由 `ts-core/tool-definitions.ts` 唯一定义，`ts-dsh/tools.ts` 适配 `output.schema={type:'object'}` 与剪报 prose render。稳定错误码：`no_pending_plan`、`incomplete_coverage`、`plan_mismatch`、`invalid_range`、`archived_ref`、`summary_too_long`、`no_session`、`cancelled`、`unknown_tool`、`host_error`。
## 6. Rust NAPI 与配置

DSH 热路径使用：

- `countTokens(modelId, text)`：真实 tiktoken 计数；确定性剪报生成器用它做预算与裁剪。

宿主无关端口（DSH 当前不调用，保留给其他宿主与测试）：`capacityCompute`、`gateCheck`、`evaluateCandidates`、`extractiveCompress`（折页保留工作/文件感知摘要，不再只写一句指针）、`extractiveSummarize`（工具结果复用工作感知摘要）、`updateDensity`、`invalidate`、`warmup`。

- 配置加载（高 → 低）：环境变量 `CLIP_LEDGER_*` → Cordis `models[modelId]` → Cordis 全局 profile config（按 `id: context-clip-ledger`，可用 `configFile` 指定外部 YAML）→ `config.yml` 的 `models[modelId]` → `config.yml` 共用配置；加载与按模型解析在 `ts-dsh/config-file.ts`，`provider/modelId` 优先于裸 `modelId`。
- 校验：先过 zod schema，再过 `assertConfigInvariants()`；缺文件、未知字段、格式错误、关系冲突直接拒绝启动。
- `boundary.modelFallback`（默认 `true`）：控制确定性 rebase 到上限后是否允许一次边界模型重编；可用环境变量 `CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK=0/1` 覆盖。
- `compaction.preserveBaseMarkOnRebase`（默认 `false`）：rebase 时是否保留 baseMark 头部 raw；默认 false（rebase 覆盖基础区），设为 true 时 rebase 从 baseMark 边界开始。
- 构建：`node scripts/build-native.mjs`（cargo release + 输出 `dist/clip_ledger.<platform>.node`）。
- 包入口：`index.ts`；bundle patch：`cordis.patch.yml`；peerDependencies 由 DSH 宿主提供。

## 7. 测试与验证

```text
npx tsc --noEmit
npx vitest run
cargo test --lib
node scripts/build-native.mjs
```

- 当前自动化：**31 files / 151 tests**；Rust `cargo test --lib` 72 passed。
- `test/helpers/dsh-harness.ts` 使用真实 DSH `SessionStore` / `ArraySessionData` / `TokenMeter` / `SystemPrompt` / `ToolsService` / `NativeToolRegistry` / `sessionData` 状态机；仅 `llm.resolveModelInfo` 与最小 Agent 字段是边界替身。没有 mock 压缩引擎、token 计量、surface 校验或 sessionData fold。
- 自动化覆盖：确定性生成器字节一致/片段/指针/调阅指引/预算裁剪；pre-step 自动 compact/clip/rebase（无 nudge、不调用模型）；claimed 消息不被误剪；四事件事务、锁、失败 close、真实 token 下降、sessionData fold、`validateSessionLog` 回放；I4 reject、request-error 重试；真实 ToolsService 调度 `ctx_status` 与 render；真实 systemPrompt 装配；边界模型兜底（`ctx_rebase` 无提示拒绝、提示一次、模型重编成功、关闭兜底保持零模型）；按模型配置在 engine 生效；legacy `compaction-basic` 页迁移与递归召回。
- `test/dsh-pruner-archive.test.ts` 是按真实 DSH pruner 事件形状复刻的 replace 链测试，不是直接运行 `ToolResultPruner` 类。
- 真机 headless（真实 LLM 驱动的边界重编、跨进程 JSONL 会话恢复）仍依赖 API key 手动回归；`scripts/simulations/` 是离线推演脚本，不是测试。

## 8. 宿主版本与边界补充（2026-12-17）

- 兼容范围：`engines.dsh = ">=0.3.0-rc.1"`，peerDependencies 同步为 `>=0.3.0-rc.1`，不再限制 DSH 核心版本上限。
- `cordis.yml` 是开发期 `--patch` overlay；`cordis.patch.yml` 是 bundle 安装用 patch。两者只禁根层 `compaction-basic` / `tool-result-pruner`。
- **preset 隔离限制（未解决，需宿主侧支持）**：Desktop/TUI 的 agent preset 在各自隔离域里挂载 `compaction-basic` / `tool-result-pruner`；根层 patch 看不到 preset 内部，profile patch 也只能整份替换 preset 的 `config.plugins`。按当前产品决策（不绑定自定义 preset），真正唯一接管需要 DSH 提供 host-level compaction 覆盖点或把 compaction 移回 host plane。
- `spill-policy` / `image-offload` 仍属宿主层：前者把超大工具输出落到 spill 文件并保留 locator；后者只在 provider 图片预算错误时替换旧图。
- Desktop 进程运行时会占用 `.node`，原地重建 native 可能 EBUSY；本次确定性生成器位于 `ts-core`，不改 Rust ABI，因此无需重建 `.node` 即可运行测试；后续若把生成器下沉到 Rust 需在关闭 DSH 后重建。