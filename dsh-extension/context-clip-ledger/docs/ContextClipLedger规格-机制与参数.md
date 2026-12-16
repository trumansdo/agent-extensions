# ContextClipLedger 规格：机制、参数与不变量

> 版本 2.1 · 2026-12-15 · 对齐 DSH 0.3.0-rc.1 / rc.2 当前实现
>
> 本文定义机制、操作语义、门控、不变量与参数关系；生产数值以独立文件 `config.yml` 为唯一来源（`ts-core/config.ts` 提供同值兜底与类型/不变量）。
> 概念模型是**剪报行为模型**：面向模型一律使用报纸 / 剪报册 / 桌上 / 档案馆 / 版面语言。

## 0. 文档地位

- 本文：机制、语义、门控、不变量、参数关系。
- `ContextClipLedger设计文档.md`：设计动机、剪报行为模型、架构原则。
- `ContextClipLedger技术实现文档.md`：当前模块、事件契约、宿主对接、测试策略。
- `config.yml`：生产配置唯一来源；`ts-dsh/config-file.ts` 负责加载、schema 校验与覆盖合并。`ts-core/config.ts`：宿主无关类型、同值兜底与不变量；`scripts/simulations/` 是离线推演脚本，不是测试也不是参数权威。

## 1. 状态视图与变量

上下文是一份逐期增长的报纸，内部状态视图如下：

```
[ system ] → [ checkpoint* ] → [ raw* ] → [ protected tail ]
   S              C                 R              T
```

- `S`：system + tools schema，稳定报头，永不被 compact/clip 改写。
- `C`：活跃剪报页（检查点）token 总和。
- `R`：剪报页链尾到保护区之间的可剪原文。
- `T`：最近 `protection.recentRounds` 轮原文，完整保留。
- `Total = S + C + R + T`；`Floor = S + C + T`。
- `frontier = max(baseMark, chainEnd)`；compact/clip 只从 frontier 之后开始。
- `baseMark`：基础区边界；`compactAt`：compact 触发线；`ceiling`：clip 目标上限与 rebase 底座阈值。

剪报页 ref：`seg{N}`（compact）、`c{N}`（clip）、`R{N}`（rebase）、`fc{N}`（force）。
ref 会话内唯一、不可复用；已归档/作废页不可再引用。活跃剪报页永远位于 raw 之前，compact/clip 只把 raw 变成剪报页，不改写已有剪报页。

## 2. 操作语义

### 2.1 compact（成批装订，每册至多一次）

- 触发：`Total > compactAt` 且 `compactedAtEpoch < rebaseEpoch`，存在可压缩 raw。
- 范围：`[frontier, Total − T]`，保留最近 `T` 轮原文。
- 产物：一个或多个 `seg{N}`；`compactedAtEpoch = rebaseEpoch`。
- 若无可用区间，不消耗本 epoch，也不发 nudge。
- 允许模型把范围切成连续多段；每段都必须框定后小于原区间。

### 2.2 clip（日常贴页，可反复）

- 触发：`Floor < ceiling`，本 epoch 已 compact，`Total − lastClipTotal >= minGrowth`，存在可剪 raw。
- 版面由插件在 nudge 前按当前 surface 计算：把本轮 claimed 消息投影进 surface，按 `baseMark`、保护区与粒度切格，预分配 `c{N}` ref。
- 单次最多覆盖 `maxClipRounds` 轮；每格至少 `minSegmentTokens`，过薄尾格并入前格，整段过薄不排面。
- 模型只填每个 ref 的摘要，不能改名、增删、改区间。
- 工具执行时从真实 surface 重新计算同一版面并校验；不依赖 SQLite 持久化 plan。
- 产物：一个或多个 `c{N}`；每格独立事务落页，全部完成后刷新基线。

### 2.3 rebase（整本重编，重置 epoch）

- 触发：`Floor >= ceiling`，且存在可重编区间。
- 范围：system 头之后到保护区之前，包含基础区与已有剪报页。
- 产物：`R{N}`（多段为 `R{N}-1` 等）；旧页作废；`rebaseEpoch += 1`，`compactedAtEpoch = 0`。

### 2.4 force / reject（兜底）

- I4 硬不变量：`Total + reservedOutput > contextWindow` 时先强制收桌（`force`）；同一轮重试后仍不成立则 `reject`。
- 达到 `forceAt` 先强制收桌；达到 `rejectAt` 在强制后仍超则 `reject`。
- force 使用与 rebase 相同的区间约束，产物 ref 为 `fc{N}`；不依赖模型。
- 当前 DSH 实现没有独立的 emergency_clear 路径；强制收桌仍无区间时直接 reject。

## 3. 门控顺序（`ts-core/gate.ts`）

1. `window <= 0` → pass（窗口未知）。
2. I4 硬不变量：`Total + reservedOutput > window` → 未尝试过则 force，否则 reject。
3. `Total >= rejectAt` → 未尝试过则 force，否则 reject。
4. `Total >= forceAt` → 未尝试过则 force，否则 reject。
5. `Floor >= ceiling` → 有可重编区间则 nudge_rebase，否则 pass。
6. `Total > compactAt` 且 `compactedAtEpoch < rebaseEpoch` → 有可压缩 raw 则 nudge_compact，否则 pass。
7. `Floor < ceiling` 且 `Total − lastClipTotal >= minGrowth` → 有可剪 raw 且能排出版面则 nudge_clip，否则 pass。
8. 其余 pass。

`reservedOutput = header.config.maxTokens ?? resolvedModelInfo.defaultMaxTokens + reasoningReserve`；DSH `llm-deepseek` 默认 `maxTokens=256000`，故真机 reservedOutput 为 260096，这是宿主契约值。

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
| I8 | 模型只给语义：摘要与分段内容由模型填写；ref、区间、边界、覆盖由插件确定 |
| I9 | 权威：DSH append-only session log + `sessionData` 状态 `clip-ledger`；Rust 只持可重建派生数据 |
| I10 | 基础区：compact/clip 不触碰 baseMark 之前；rebase 可覆盖 |
| I11 | 单次 clip 覆盖当前版面范围（受 `maxClipRounds` 限制）；compact 覆盖全部可压 raw |
| I12 | 安全：panic 不扩散；派生缓存有硬上限；截断不发生在原文上 |
| I13 | 收益：每格框定后摘要必须严格小于该格影子原文；否则拒绝落页 |

## 5. 参数（独立 `config.yml`；`ts-core/config.ts` 同值兜底）

- 阈值：`compact 40%`、`clip/ceiling 70%`、`force 85%`、`reject 95%`（同时有绝对上限，取先触及者）。
- 保护区：`recentRounds=3`、`visibleOutputFloor=1000`、`reasoningReserve=4096`、`recallDefaultTokens=2000`。
- 压缩：`baseMark=0.2`、`minGrowth=30000`、`granularity=50000`、`maxClipRounds=13`、`minSegmentTokens=256`。
- 力度比：`compact=3`、`clip=6`、`rebase=16`、`force=4`（仅用于要求 `ratios.compact < clip < rebase`）。
- 分词：`tokenizer.version=5.9.0`。
- 加载顺序（高 → 低）：环境变量 `CLIP_LEDGER_*` > Cordis `models[modelId]` > Cordis 全局 profile config（可用 `configFile` 指向外部 YAML）> `config.yml` 的 `models[modelId]` > `config.yml` 共用配置。
- 按模型覆盖：键支持 `provider/modelId` 与裸 `modelId`，前者优先；引擎每次按当前会话实际路由模型解析有效配置。
- 启动时 `ts-dsh/config-file.ts` 用 zod schema 校验格式，并调用 `assertConfigInvariants()` 校验关系；缺文件/格式错误/关系冲突直接拒绝启动。

环境变量 `CLIP_LEDGER_*` 用于真机回归调参（阈值支持 `*_PERCENT` 与 `*_TOKENS`），测试 setup 会清除它们；不是生产配置主入口。

## 6. 工具与错误语义

工具唯一来源：`ts-core/tool-definitions.ts`。

| 工具 | 输入 | 输出/行为 |
|---|---|---|
| `ctx_clip` | `{segments:[{ref,summary}]}` | 按插件版面逐格落 `c{N}` 页 |
| `ctx_compact` | `{segments:[{range:{start,end},summary}]}` | 连续覆盖当前 raw，落 `seg{N}` |
| `ctx_rebase` | 同上 | 整本重编，落 `R{N}`，作废旧页 |
| `ctx_status` | `{}` | 报头/剪报册/桌上厚度与待写版面 |
| `ctx_index` | `{query}` | 档案馆检索日志中的旧页与原文预览 |
| `ctx_recall` | `{refs,max_tokens}` | 硬预算调阅原文，带不可信数据信封 |

模型可见错误使用剪报语言；稳定错误码：
`incomplete_coverage`、`plan_mismatch`、`epoch_not_allowed`、`invalid_range`、`archived_ref`、`no_pending_plan`、`summary_too_long`、`no_session`、`cancelled`、`unknown_tool`、`host_error`。

## 7. DSH 事件契约

成功落页必须是紧邻四事件：

1. `compaction/start`：自动/范围压缩 `turn` 为当前 open turn；独立 `/compact` 为 `null`。
2. `compaction/summary`：unmarked 分支（`rawOutput`，无 `llmStreamCall`），含 `shadowedRange`、`shadowedSeqs`、`shadowedTokenCount`、`provider`、`model`。
3. `user/message`：`surfaceOp.replace(startSeq,endSeq)`，`source` 为 `compactCheckpointSource(compactionId, sourceCommandId)`，`sourceEventSeqs` 包含 `[startSeq, summarySeq, ...全部被影子节点]`。
4. `compaction/end`。

失败时 catch 恰补一条带 `errorChain` 的 `compaction/end`，锁释放。剪报页页首固定 `[剪报 ref]`，模型可见标签为 `<剪报页>` 与 `<ctx ref="..." />`。

## 8. 当前边界与非目标

- PI 适配层 `ts-pi/` 仍是骨架，未启用；本规格的宿主契约覆盖 DSH 0.3.0-rc.1 / rc.2（`engines.dsh >=0.3.0-rc.1 <0.4.0`）。
- Rust crate 保留了宿主无关的 `capacityCompute` / `extractiveCompress` / `gateCheck` 端口及测试；DSH 热路径只使用 `countTokens` 与 `extractiveSummarize`，容量/闸门使用宿主 `ctx.tokenMeter` 与 `ts-core/gate.ts`。
- 真实 LLM 驱动的完整 headless agent loop 与跨进程恢复目前依赖手动真机回归（需 API key）；自动测试覆盖真实 DSH 服务与 Cordis 事件。
- 原文永不截断、永不删除；压缩只生成新剪报页并通过 `surfaceOp.replace` 遮蔽旧节点，原事件保留供 `ctx_recall` 调阅；索引与召回递归展开 replace 链（剪报页 / tool-result-pruner / image-offload）回到原始事件。
- 组合层禁用 `compaction-basic` 与 `tool-result-pruner`；宿主级 `spill-policy`（超大工具输出落 spill 文件并附 locator）与 `image-offload`（图片预算错误兜底）仍独立存在。



