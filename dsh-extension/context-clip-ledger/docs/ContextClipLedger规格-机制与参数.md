# ContextClipLedger 规格：机制、参数与不变量

> 版本 3.0 · 2026-12-17 · 对齐 DSH 0.3.0-rc.1 / rc.2
>
> 本文定义机制、操作语义、门控、不变量与参数关系；生产数值以独立文件 `config.yml` 为唯一来源。
> 概念模型是**剪报行为模型**：常规 compact / clip / rebase 由插件自动完成确定性剪报；模型只在确定性重编到压缩上限时做一次边界兜底。

## 0. 文档地位

- 本文：机制、语义、门控、不变量、参数关系。
- `ContextClipLedger设计文档.md`：设计动机、剪报行为模型、架构原则。
- `ContextClipLedger技术实现文档.md`：当前模块、事件契约、宿主对接、测试策略。
- `config.yml`：生产配置唯一来源；`ts-dsh/config-file.ts` 负责加载、schema 校验与覆盖合并。`ts-core/config.ts`：类型、同值兜底与不变量。

## 1. 状态视图与变量

上下文是一份逐期增长的报纸，内部状态视图如下：

```text
[ system ] → [ checkpoint* ] → [ raw* ] → [ protected tail ]
   S              C                 R              T
```

- `S`：system + tools schema，稳定报头，永不被 compact/clip 改写。
- `C`：活跃剪报页（检查点）token 总和。
- `R`：剪报页链尾到保护区之间的可剪原文。
- `T`：最近 `protection.recentRounds` 轮原文，完整保留。
- `Total = S + C + R + T`；`Floor = S + C + T`。
- 压缩前沿：有活跃剪报页链时为 `chainEnd`（最后一张剪报页），下一页从 `chainEnd+1` 开始；无链时首段 `c1` 从 `baseMark` 边界节点开始（包含达到/越过 baseMark 的节点），此前头部 raw 保留。
- `baseMark`：头部原文保护区右边界（默认窗口 20%）；`compactAt`：首批 compact 触发线；`ceiling`：clip 目标上限与 rebase 底座阈值。

剪报页 ref：`c{N}`（compact / clip 统一剪报页）、`R{N}`（rebase）、`fc{N}`（force）。
ref 会话内唯一、不可复用；已归档/作废页不可再引用。活跃剪报页永远位于 raw 之前，compact/clip 只把 raw 变成剪报页，不改写已有剪报页。

## 2. 操作语义

### 2.1 compact（成批装订，每册至多一次）

- 触发：`Total > compactAt` 且 `compactedAtEpoch < rebaseEpoch`，存在可压缩 raw。
- 执行：pre-step 门控判定后，插件对真实 surface 的全部可压 raw 运行统一剪报流水线（`planClipLayout`，首批不受 `maxClipRounds` 限制），按 `granularity` / `minSegmentTokens` 切成 1..N 段，逐段确定性生成 `c{N}` 页；不调用模型、不注入 nudge。
- 产物：一个或多个 `c{N}`（`c1..cN` 连续）；首批落页后 `compactedAtEpoch = rebaseEpoch`。
- 若无可用区间、区间太薄或确定性剪报无法缩小，本轮跳过，不消耗 epoch。

### 2.2 clip（日常补页，可反复）

- 触发：`compactedAtEpoch >= rebaseEpoch`（本 epoch 已完成首批）、`Floor < ceiling`、`Total − lastClipTotal >= minGrowth`，存在可剪 raw。
- 执行：与 compact 共用统一剪报流水线；按当前真实 surface 的 raw 区间和 `granularity` / `maxClipRounds` / `minSegmentTokens` 切格，逐格确定性生成 `c{N}` 页，不调用模型。
- 版面由插件确定；每格至少 `minSegmentTokens`，过薄尾格并入前格，整段过薄不排面。
- 产物：一个或多个 `c{N}`；每格独立事务落页，全部完成后刷新基线。

### 2.3 rebase（整本重编，重置 epoch）

- 触发：`Floor >= ceiling`，且存在可重编区间。
- 默认执行：插件确定性地对 `system 头之后到保护区之前` 生成 `R{nextEpoch}`，旧页作废；`rebaseEpoch += 1`，`compactedAtEpoch = 0`。若 `compaction.preserveBaseMarkOnRebase=true`，rebase 区间从 `baseMark` 边界开始，保留头部 raw（force 不受此开关影响）。
- 边界模型兜底：仅当确定性 rebase 无法满足缩减（框定页 >= 原区间），且 `boundary.modelFallback=true`，并且 `floor - rebaseTokens < ceiling`（rebase 确实可能救回底座）时：
  - 记录当前 epoch 的边界兜底状态；
  - 在 enter 决策附**一次**边界重编提示（同一 epoch 不再重复）；
  - 模型按提示范围调用 `ctx_rebase`，插件仍决定 ref、覆盖边界与预算，模型只提供剪报内容；
  - 模型失败/忽略/关闭兜底时，不假成功；继续由 force/reject 处理。

### 2.4 force / reject（兜底）

- I4 硬不变量：`Total + reservedOutput > contextWindow` 时先强制收桌（`force`）；同一轮重试后仍不成立则 `reject`。
- 达到 `forceAt` 先强制收桌；达到 `rejectAt` 在强制后仍超则 `reject`。
- force 使用确定性生成器，产物 ref 为 `fc{N}`；不依赖模型。
- 强制收桌仍无区间或无法缩小则 continue 重评，最终 reject。

## 3. 门控顺序（`ts-core/gate.ts`）

1. `window <= 0` → pass（窗口未知）。
2. I4 硬不变量：`Total + reservedOutput > window` → 未尝试过则 force，否则 reject。
3. `Total >= rejectAt` → 未尝试过则 force，否则 reject。
4. `Total >= forceAt` → 未尝试过则 force，否则 reject。
5. `Floor >= ceiling` → 有可重编区间则自动 rebase，否则 pass。
6. `Total > compactAt` 且 `compactedAtEpoch < rebaseEpoch` → 有可压缩 raw 则自动 compact，否则 pass。
7. `compactedAtEpoch >= rebaseEpoch` 且 `Floor < ceiling` 且 `Total − lastClipTotal >= minGrowth` → 有可剪 raw 且能排出版面则自动 clip，否则 pass。
8. 其余 pass。

> 门控枚举在代码里保留 `nudge_*` 名称作为历史标识；实际动作已由插件在 pre-step 自动执行，只有边界模型兜底才会向模型发提示。
## 4. 不变量

| # | 不变量 |
|---|---|
| I1 | 前缀契约：system 与 tools 字节稳定；动态内容只进尾部；只有 rebase 可重写 system 之后的前缀 |
| I2 | 只追加：clip 不修改已有剪报页；compact 只追加分页；只有 rebase 替换整条链 |
| I3 | 覆盖连续：每个事务覆盖自身声明范围的全部节点，无空洞、无重叠、不切开工具配对 |
| I4 | 输出预算：`Total + reservedOutput <= contextWindow` 恒成立；不成立先 force，再 reject |
| I5 | epoch：rebase 递增 epoch；compact 每 epoch 至多一次 |
| I6 | ref：插件分配、会话内唯一、不可复用；archived/superseded 不可再引用 |
| I7 | 串行：压缩操作不并行；DSH 工具未声明 concurrency-safe，由宿主串行调度 |
| I8 | 内容归属：常规 compact/clip/rebase 的剪报内容由确定性生成器生成；边界模型兜底时模型只填受控内容；ref、区间、边界、覆盖始终由插件确定 |
| I9 | 权威：DSH append-only session log + `sessionData` 状态 `clip-ledger`；Rust/TS 生成器只持可重建派生数据 |
| I10 | 头部保护与连续性：baseMark 之前的头部 raw 保留；无活跃链时首段 `c1` 从 baseMark 边界节点开始；有活跃链后必须紧跟链尾追加，`c1→cN` 连续、检查点之间不得留下 raw 断点；rebase 默认可覆盖 baseMark，`preserveBaseMarkOnRebase=true` 时从 baseMark 开始 |
| I11 | 单次 clip 覆盖当前版面规划范围（受 `maxClipRounds` 限制）；compact 首批覆盖全部可压 raw（不受 `maxClipRounds` 限制，按 `granularity` 拆成多段 `c{N}`） |
| I12 | 安全：panic 不扩散；派生缓存有硬上限；截断不发生在原文上 |
| I13 | 收益：每页框定后必须严格小于该页影子原文；确定性生成器失败不得落页 |
| I14 | 确定性：同一输入区间、配置、分词器与生成器版本必须产出字节一致的剪报内容；禁止时间戳、随机数与不稳定集合顺序 |
| I15 | 模型边界：模型不得自行发起 rebase；`ctx_rebase` 仅在一次已发出的边界提示后、同一 epoch 内可用 |

## 5. 参数（独立 `config.yml`；`ts-core/config.ts` 同值兜底）

- 阈值：`compact 40%`、`clip/ceiling 70%`、`force 85%`、`reject 95%`（同时有绝对上限，取先触及者）。
- 保护区：`recentRounds=3`、`visibleOutputFloor=1000`、`reasoningReserve=4096`、`recallDefaultTokens=2000`。
- 压缩：`baseMark=0.2`、`minGrowth=30000`、`granularity=50000`、`maxClipRounds=13`、`minSegmentTokens=256`、`preserveBaseMarkOnRebase=false`。
- 力度比：`compact=3`、`clip=6`、`rebase=16`、`force=4`；作为确定性生成器的目标压缩比（原区间 token / 目标页 token）。- 剪报页表达与优先级：直接用户消息每 seq 至少保留一条（硬保护）；reasoning 单列为 `（推理思考）`，非用户 `user/message` 注入上下文标为 `（其它上下文 · <类型>）`；工具调用压成单行摘要；极小段至少保留一条内容行，允许略超正文预算（页框固定开销仍不计入 ratios 正文口径）。
- 边界：`boundary.modelFallback=true`；可用环境变量 `CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK=0/1` 开关。
- 分词：`tokenizer.version=5.9.0`。
- 加载顺序（高 → 低）：环境变量 `CLIP_LEDGER_*` > Cordis `models[modelId]` > Cordis 全局 profile config（可用 `configFile` 指向外部 YAML）> `config.yml` 的 `models[modelId]` > `config.yml` 共用配置。
- 按模型覆盖：键支持 `provider/modelId` 与裸 `modelId`，前者优先；引擎每次按当前会话实际路由模型解析有效配置。
- 启动时 `ts-dsh/config-file.ts` 用 zod schema 校验格式，并调用 `assertConfigInvariants()` 校验关系（含纯绝对值阈值单调性）；缺文件/格式错误/关系冲突直接拒绝启动。

## 6. 工具与错误语义

工具唯一来源：`ts-core/tool-definitions.ts`。

| 工具 | 输入 | 输出/行为 |
|---|---|---|
| `ctx_rebase` | `{segments:[{range,summary}]}` | 仅边界兜底使用；按插件提示范围连续覆盖，落 `R{N}` 页并作废旧页；最后一段可省略 `range.end` 表示覆盖到提示范围末尾 |
| `ctx_status` | `{}` | 报头/剪报册/桌上厚度、保护区、剪报机下一步自动动作或边界等待 |
| `ctx_index` | `{query}` | 档案馆检索日志中的旧页与原文预览 |
| `ctx_recall` | `{refs,max_tokens}` | 硬预算调阅原文，带不可信数据信封 |

常规 `ctx_clip` / `ctx_compact` 写摘要工具已移除。模型可见错误使用剪报语言；稳定错误码：
`no_pending_plan`、`incomplete_coverage`、`plan_mismatch`、`invalid_range`、`archived_ref`、`summary_too_long`、`no_session`、`cancelled`、`unknown_tool`、`host_error`。

## 7. DSH 事件契约

成功落页必须是紧邻四事件：

1. `compaction/start`：自动/范围压缩 `turn` 为当前 open turn（无 open turn 时预步使用 `null`）；独立 `/compact` 为 `null`。
2. `compaction/summary`：unmarked（`rawOutput`，无 `llmStreamCall`），含 `shadowedRange`、`shadowedSeqs`、`shadowedTokenCount`、`provider`、`model`；确定性页面 `provider=context-clip-ledger`、`model=clip-rules-v13-rust`（以原生生成器版本为准）。
3. `user/message`：`surfaceOp.replace(startSeq,endSeq)`，`source` 为 `compactCheckpointSource(compactionId, sourceCommandId)`，`sourceEventSeqs` 包含 `[startSeq, summarySeq, ...全部被影子节点]`。
4. `compaction/end`。

失败时 catch 恰补一条带 `errorChain` 的 `compaction/end`，锁释放。剪报页不再写 `[剪报 ref]` 页首；原始剪报页每个 text block 末尾都带 `<ctx ref="..." />`，这是剪报页 ref 的唯一来源（不认事件 seq 兜底）。模型请求层只给已有 text block 的非 assistant 消息（用户/工具/开发者）分配会话内自增的规范 `m{N}` 并在块开头注入标签；assistant 不分配、不登记、不占用编号，也不注入请求正文，只清洗历史误输出的 ctx 标签（空标签块移除并同步过滤 `replayState.blocks`）。没有 text block 的消息不补合成块、不分配编号、不改 `replayState.blocks`。压缩区间连续且首段必须从最后一个检查点开始，分段间不中断；区间内无标签消息照常进入剪报。编号规则由 `ts-dsh/text-ref-numbering.ts` 单一实现，请求层注入 `session.deriveMessages()`（最终 HTTP 请求正文）与 UI 投影 `ctxRefs` 共用同一套分配/归一化逻辑，保证抓包与可视化绝对对应；恢复/接管时已存在的 baseline 消息：请求正文不回填，投影也不预分配/展示编号（只展示持久化记录或原始 m 标签），以保护已有会话前缀缓存并避免视觉假回填；新消息在请求派生时分配并落 text-ref 记录，HTTP 与可视化同号；剪报源与档案馆通过统一块渲染覆盖 text / reasoning / tool-call / 图片占位；可视化在剪报 user 旁展示范围端点 ref 与 seq 区间；剪报页正文、边界提示、`ctx_rebase`、`ctx_status` 与 `ctx_recall` 统一使用这套规范 m 编号，内部事件 seq 只作日志定位。

## 8. 当前边界与非目标

- PI 适配层 `ts-pi/` 仍是骨架，未启用；本规格的宿主契约覆盖 DSH 0.3.0-rc.1 / rc.2（`engines.dsh >=0.3.0-rc.1 <0.4.0`）。
- 确定性剪报规则在 `ts-core/deterministic-clip.ts`，使用宿主 `ctx.tokenMeter` 与 native `countTokens`；Rust 保留宿主无关的容量/抽取端口及测试。
- **宿主 preset 限制**：DSH 0.3.0-rc.2 的 agent preset 在隔离域里自带 `compaction-basic` / `tool-result-pruner`；根层 patch 只能禁根层 id。要在 Desktop/TUI 预设会话中实现唯一 backend，需要 DSH host-level 覆盖点或 preset-level 集成；本插件不提供自定义 preset 绑定。
- 原文永不截断、永不删除；压缩只生成新剪报页并通过 `surfaceOp.replace` 遮蔽旧节点，原事件保留供 `ctx_recall` 调阅；索引与召回递归展开 replace 链（剪报页 / tool-result-pruner / image-offload）回到原始事件。
- 宿主级 `spill-policy`（超大工具输出落 spill 文件并附 locator）与 `image-offload`（图片预算错误兜底）仍独立存在。