# ContextClipLedger 规格：机制、参数与不变量

> 版本 1.1 · 2026-12-11 · **本文是唯一权威规格**
>
> 本文只定义机制、操作语义、门控、不变量与参数之间的**关系**。
> **所有数值一律来自 `CONFIG`（唯一来源），本文不裁定具体阈值。**
> 设计文档、技术文档、仿真脚本、README 若与本文冲突，以本文为准。

---

## 0. 文档地位

| 文档 | 职责 | 是否可定义数值 |
|---|---|---|
| **本文（规格）** | 机制、语义、门控、不变量、参数关系 | **否** |
| 设计文档 | 设计动机、架构、为什么这样做 | 否（只引用参数名） |
| 技术文档 | 工程实现、数据模型、接口 | 否（只引用参数名） |
| `CONFIG` | 唯一数值来源 | **是** |
| `context-simulation.ts` | 用 `CONFIG` 验证机制 | 读取配置，不自定义 |

---

## 1. 变量与账本

上下文是一个有序账本：

```
[ system ] → [ checkpoint* ] → [ raw* ] → [ protected tail ]
   S              C                 R              T
```

- `S`：system + tools schema，稳定头，永不被 compact/clip 改写。
- `C`：活跃检查点的 token 总和（`cp1..n`）。
- `R`：检查点链末尾到保护区之间的可压缩原文。
- `T`：最近 `protection.recentRounds` 轮原文，完整保留。
- **Total** = `S + C + R + T`
- **Floor** = `S + C + T`（不可压缩底座：检查点 + 保护区；clip 只能压 R）
- **frontier** = `max(baseMark, chainEnd)`；`chainEnd` 是最后一个检查点的末尾。compact/clip 只从 frontier 之后开始。
- **baseMark**：基础区边界（默认示例 20%）。
- **compactAt**：compact 触发线（默认示例 40%）；触发后压 `[frontier, Total − T]`。
- **ceiling**：clip 的目标上限、rebase 的底座阈值（默认示例 70%）。

三类检查点的 ref 前缀：`seg{N}`（compact）、`c{N}`（clip）、`R{N}`（rebase）、`fc{N}`（force）。消息状态 `active | archived`；检查点状态 `active | superseded`。

**结构不变量**：检查点永远位于 raw 之前；compact/clip 只把 raw 变成检查点，不改写已有检查点。压缩前沿是 `compressed_through`（链尾），不是"第一条 raw"。

---

## 2. 三个操作 + 一个兜底

### 2.1 compact（每 epoch 一次，追赶）

- **触发**：`Total > compactAt` 且本 epoch 未执行过 compact。
- **范围**：`[frontier, Total − T]` —— 从 20% 标记压到当前 tail（保留保护区 T），**不是只压 20%–40%**。
- **产物**：一个或多个 `seg{N}`（数量由 `compaction.granularity` 决定）。
- **no-op**：若 `frontier >= Total − T`，视为无可压缩；仍标记本 epoch 已 compact，避免反复重试。
- **代价**：中等（折叠点之后失效）。
- **语义**：一次性清掉 20% 之后、保护区之前的旧内容，给后续 clip 腾出空间；不追求把上下文拉回低位。

### 2.2 clip（反复，减速）

- **触发**：`Floor < ceiling` 且自上次 clip 以来新增量 `>= compaction.minGrowth`（token 或轮次）。
  - **注意**：门是 `Floor < ceiling`，不是 `Total < ceiling`。Total 超过 ceiling 但 Floor 未触顶时，clip 仍然允许且更紧迫。
- **范围**：`[frontier, Total − T]`。
- **分段**：插件在注入 nudge 前计算该范围，按轮次边界和 `compaction.granularity` 切成 N 段，**预分配 `c{N}` ref**，写入 pending clip plan；nudge 中附带每段的 `{ref, start, end}`。
- **模型职责**：只按这些 ref 填 summary；不能新增/删除/改名 ref，也不能改区间。
- **穷尽覆盖**：segments 的并集必须覆盖 `[frontier, Total − T]` 的**全部 raw**；不允许只压中间段、跳过最老的 raw、或留空洞。缺失/多余/重叠 → `incomplete_coverage` / `plan_mismatch`。clip 永远是"从最后一个检查点到 tail（保护区前）"，模型不能选择更小的范围。
- **产物**：一个或多个 `c{N}`；所有分段在**一次折叠**中应用。
- **输出预算**：所有分段 summary 的总 token 必须能装进 `output.max_tokens`；否则插件增加段数/缩小范围，或退回多轮（代价是多次折叠）。
- **代价**：最低（只失效 raw 窗口）。
- **语义**：减速器，把 Total 压在 ceiling 以下；不是逆转器。

### 2.3 rebase（每 epoch 一次，重置）

- **触发**：`Floor >= ceiling` —— 不可压缩底座（S+C+T）已经达到 ceiling，clip 永远压不下来。
- **范围**：`[0, Total − T]` —— 0% 到 tail，包含基础区与已有检查点；保留最近 `T`。
- **保护区**：T 对 compact/clip/rebase 一视同仁——三者都不触碰最近 T 轮；rebase 只是把 T 之前的内容整体替换。
- **产物**：一个或多个 `R{N}`，替换整条链。
- **副作用**：旧检查点 `superseded`；`rebase_epoch += 1`；全前缀缓存 miss 一次。
- **目标**：rebase 后的 Floor 必须 `< compactAt`，否则下一周期没有 compact 空间。

### 2.4 force（兜底，force_soft）

- **触发**：`Total + max_tokens + reasoningReserve > effectiveWindow` 且本轮未尝试过 force。
- **范围**：`[0, Total − T]` —— 与 rebase 相同，**保留保护区 T**；force 不自动牺牲 T。
- **产物**：`fc{N}`。
- **保证**：不依赖模型；force 后重新计算。
- **仍不满足**：直接做一次 emergency clear（同一 hook）：
  1. 归档 C+R，建检索索引；
  2. 保留 S + 当前 user + T；
  3. 插入 hint（当前任务一句话 + "先 ctx_search/recall；不要重复已完成工作；未验证事实不要假设"）；
  4. 重算；装得下发，装不下 reject。
- **前提**：索引可用、当前 user 未丢、blocker 是 C/R；否则直接 reject。

---

## 3. 门控与决策

### 3.1 两个门

- **epoch 门**：`rebase` 递增 epoch；`compact` 仅在 `compacted_at_epoch < rebase_epoch` 时允许。
- **增长门**：`clip` 仅在 `Total - lastClipTotal >= compaction.minGrowth` 时允许。

### 3.2 决策伪代码（只用参数名）

```
decide(S, C, R, T, session):
  total = S + C + R + T
  floor = S + C + T

  // 0) 硬不变量优先
  if total + max_tokens + reasoning_reserve > effective_window:
      if not session.force_attempted_this_turn:
          return ForceClip
      return Reject

  // 1) rebase：检查点底座触顶
  if floor >= ceiling:
      return NudgeRebase

  // 2) compact：每 epoch 一次，压 [frontier, Total − T]
  if total > compactAt
     and session.compacted_at_epoch < session.rebase_epoch:
      return NudgeCompact

  // 3) clip：插件先算分段/ref，再让模型按 ref 填摘要
  if floor < ceiling
     and total - session.last_clip_total >= compaction.minGrowth:
      return NudgeClip(planClipSegments(...))

  return Pass
```

### 3.3 迟滞

- `clip` 在 `Floor >= ceiling` 时停止（转为 rebase）。
- `rebase` 后 `Floor` 应远低于 ceiling，天然去抖；如需迟滞，用 `hysteresis.recover_rebase`。
- compact 由 epoch 去抖。

---

## 4. 不变量（任何配置下都必须成立）

| # | 不变量 |
|---|---|
| I1 | 前缀契约：system 与 tools 字节稳定；动态内容只进尾部；只有 rebase 允许重写 system 之后的前缀 |
| I2 | 只追加：clip 不修改已有检查点；compact 只追加分段；只有 rebase 替换整条链 |
| I3 | 覆盖连续：压缩区间从 frontier（链尾）到"当前尾部 − 保护区"，连续、无重叠、无空洞；不产生孤儿 tool 消息 |
| I4 | 输出预算：`Total + max_tokens + reasoning_reserve <= effective_window` 恒成立；不成立先 force，再 reject |
| I5 | epoch：rebase 递增 epoch；compact 每 epoch 至多一次 |
| I6 | ref：插件分配、会话内唯一、不可复用、类型编码在前缀；archived/superseded 不可再引用 |
| I7 | 串行：压缩操作串行；`ctx_clip` 不与同轮其他工具并行 |
| I8 | 模型只给语义：summary/segments 由模型填写；ref、区间、边界、覆盖校验由插件确定 |
| I9 | 权威状态：TS + 磁盘持有权威状态；Rust 只持可重建缓存 |
| I10 | 基础区：compact/clip 不触碰 `[0, baseMark]`；rebase 可以覆盖 |
| I11 | 压缩范围：compact 压 `[frontier, Total − T]`；clip 压 `[frontier, Total − T]`；rebase 压 `[0, Total − T]` |
| I12 | 安全：panic 不扩散；派生缓存有硬上限；LRU 可观测 |
| I13 | clip 穷尽尾裁：每次 clip 必须覆盖链尾到保护区前的全部 raw；不允许选择性裁剪中间段或留空洞 |

---

## 5. 参数表（角色与关系，不含最终数值）

> 默认示例值仅用于说明量级（B=20%、K=40%、H=70%），最终以 `CONFIG` 为准。

| 参数（配置名） | 角色 | 关系 / 约束 |
|---|---|---|
| `effectiveWindow` | 有效窗口 | `> 0` |
| `compaction.baseMark` | 基础区边界 B | `0 < B < compactAt` |
| `thresholds.compact` | compact 触发线 K | `B < K < ceiling` |
| `thresholds.clip` | ceiling H：clip 目标上限、rebase 底座阈值 | `K < H < 100%` |
| `thresholds.rebase` | 可选：Total 的安全上限（诊断/保底，不作为主触发） | `>= ceiling` |
| `thresholds.reject` | 可选：拒绝线的诊断上限 | 实际拒绝由 I4 推导 |
| `hysteresis.recover_rebase` | rebase 迟滞恢复点 | `< ceiling` |
| `ratios.compact` | compact 压缩比 | `> 1` |
| `ratios.clip` | clip 压缩比 | `> ratios.compact` |
| `ratios.rebase` | rebase 压缩比 | `> ratios.clip`；rebase 后 Floor 必须 `< compactAt` |
| `ratios.force` | 路径 B 压缩比 | `> 1` |
| `compaction.granularity` | 检查点粒度 | 与 ratio 共同决定单检查点大小 |
| `compaction.minGrowth` | clip 的增长门限（token 或轮次） | `> 0` |
| `compaction.maxClipRounds` | 单次 clip 最大覆盖轮数 | `>= 1` |
| `protection.recentRounds` | 保护区 T（默认固定；可选两档 emergency + 迟滞；建议 token 预算，轮数兜底） | `>= 1` |
| `output.max_tokens` | 输出上限 | `>= output.visibleOutputFloor` |
| `output.reasoningReserve` | 推理预留 | `< effective_window` |
| `output.visibleOutputFloor` | 可见输出下限 | `<= output.max_tokens` |

**纯设计常量（不进配置）**：ref 前缀、消息/检查点状态、操作排序 `clip < compact < rebase = force`。

---

## 6. 工具契约

### ctx_compact
```
ctx_compact({ segments: [{ range: {start, end}, summary }] })
```
- 仅当 epoch 门允许时执行。
- segments 必须连续覆盖 `[frontier, Total − T]`；`frontier = max(baseMark, chainEnd)`。
- 每条 `range` 的起点不得早于 frontier，终点不得超过 `Total − T`。
- 产物：`seg{N}`（可多个）；`compacted_at_epoch = rebase_epoch`。

### ctx_clip
```
ctx_clip({
  segments: [
    { ref: "c17", summary: "..." },
    { ref: "c18", summary: "..." }
  ]
})
```
- 调用前必须存在 pending clip plan（由插件在 nudge 中给出）。
- 模型只填 summary；ref 必须与 plan 完全一致（不多、不少、不重、不改名）。
- 校验：`segments.length`、ref 集合、summary 非空；区间由 plan 固定，模型不可指定。
- 覆盖校验：segments 的并集必须覆盖 `[frontier, Total − T]` 的**全部 raw**；只覆盖子集/中间段/留空洞 → `incomplete_coverage`。
- 模型不能选择更小的范围；clip 永远是"从最后一个检查点到 tail（保护区前）"。
- 产物：一个或多个 `c{N}`；所有分段一次折叠；覆盖消息归档；清除 pending plan；移除 nudge。
- 错误：`no_pending_plan` / `plan_mismatch` / `archived_ref`。

### ctx_rebase
```
ctx_rebase({ segments: [{ range: {start, end}, summary }] })
```
- 触发：`Floor >= ceiling`。
- segments 必须连续覆盖 `[0, Total − T]`（保留保护区）。
- 产物：`R{N}`；旧检查点 `superseded`；`rebase_epoch += 1`。

### ctx_status / ctx_index / ctx_recall
- `ctx_status()`：S/C/R/T、Floor、ceiling、检查点链、保护区、pending nudge。
- `ctx_index({query})`：检查点与归档内容预览。
- `ctx_recall({refs, max_tokens})`：受限召回；不可信数据信封。

### 并行限制
`ctx_clip` 不得与同轮其他工具并行；检测到 sibling toolCall 时拒绝。

---

## 7. 错误语义

| 错误码 | 场景 | 可操作提示 |
|---|---|---|
| `archived_ref` | 引用已归档/失效内容 | 列出 active 区间或可引用检查点 |
| `invalid_range` | 区间有空洞、重叠、越界、跨越保护区 | 给出期望的 frontier 与 compactAt |
| `epoch_not_allowed` | compact 在本 epoch 已执行 | 提示改用 ctx_clip 或等待 rebase |
| `parallel_tool_forbidden` | ctx_clip 与其他工具同轮 | 提示单独调用 |
| `no_pending_plan` | 调用 ctx_clip 时没有待执行的 clip plan | 先等待/触发一次 clip nudge |
| `plan_mismatch` | 模型返回的 ref 集合与 plan 不一致 | 按 nudge 中给出的 ref 原样填写 |
| `incomplete_coverage` | 接收的 ref 未覆盖链尾到保护区前的全部 raw | 按 nudge 给出的全部段填写，不能跳过最老 raw 或留空洞 |
| `capacity_exceeded` | 硬不变量无法满足 | 返回 force/reject 的选择与原因 |
| `native_error` / `db_error` | 引擎或存储失败 | 降级说明与重试建议 |

### 7.1 reject 前的 emergency clear（自动一次）

force_soft 后仍不满足时，插件在**同一 hook** 直接执行一次 `emergency_clear`：

- 归档 C+R，建检索索引；
- 保留 S + 当前 user + 保护区 T；
- 插入 hint：当前任务一句话 + "先 ctx_search/ctx_recall；不要重复已完成工作；未验证事实不要假设"；
- 重算：装得下发；仍装不下 reject。

约束：

- 索引不可用、当前 user 会被丢掉、blocker 是 S/T/输出预算 → 不做，直接 reject；
- 记录 `ec{N}` 审计事件并通知用户"较早历史已移入检索索引"；
- 不做 handoff 卡、不做配置开关、不做 one-shot 计数；一次即可。

---

## 8. 配置校验（启动时断言）

```text
assert 0 < compaction.baseMark < thresholds.compact < thresholds.clip < 100%
assert ratios.compact < ratios.clip < ratios.rebase
assert rebaseOutputFloor < thresholds.compact
assert compaction.minGrowth > 0
assert compaction.maxClipRounds >= 1
assert protection.recentRounds >= 1
assert output.visibleOutputFloor <= output.max_tokens
assert output.reasoningReserve < effectiveWindow
```

---

## 9. 示例与文档规则

1. 正文不写阈值；数值只出现在 `CONFIG` 与参数表。
2. 示例由脚本生成，标注"由配置生成，勿手改"。
3. 测试断言针对机制与不变量，不针对具体 token 数。
4. 参数变更流程：改 `CONFIG` → 跑配置校验 → 重跑仿真 → 更新生成的示例。

---

## 10. 与既有文档的关系

- **设计文档**：§3.5/§3.6/§3.8 按本文的三操作、带/底座/ceiling 改写；§10 为生成式示例。
- **技术文档**：gate 伪代码按本文 §3.2；ctx_compact 压 `[frontier, Total − T]`；ctx_clip 可产多个 `c`；rebase 由 Floor 触发。
- **PROGRESS**：过程记录，不是规格。
- **仿真脚本**：机制的可执行形式；其 DEFAULT 只是一组配置。

---

## 11. 实现对齐（2026-12-14 · DSH 0.3.0-rc.1）

- 权威：append-only session log + `sessionData` 状态 `clip-ledger`（stateVersion 1）；SQLite 已从实现删除。
- 闸门顺序：I4 硬不变量（`totalTokens + reservedOutput > contextWindow`）→ `rejectAt` / `forceAt` → `floorTokens >= ceiling` 重编 → `total > compactAt` 且本 epoch 未 compact → 增长门 clip → pass。
- `reservedOutput = header.config.maxTokens ?? resolvedModelInfo.defaultMaxTokens + reasoningReserve`；DSH `llm-deepseek` 默认 `maxTokens=256000`。
- 默认参数：`compactAt 40%`、`ceiling 70%`、`force 85%`、`reject 95%`、`baseMark 20%`、`minGrowth 30_000`、`recentRounds 3`、`reasoningReserve 4_096`、`recallDefaultTokens 2_000`、`minSegmentTokens 256`、`maxClipRounds 13`。
- clip 版面：每格至少 `minSegmentTokens`；尾格不足并入前格；整段过薄不出面；单次最多 `maxClipRounds` 轮。
- 工具：`ctx_clip`、`ctx_compact`、`ctx_rebase`、`ctx_status`、`ctx_index`、`ctx_recall`；均未声明并发安全，按 DSH 规则串行调度。
- 落页四事件紧邻：`compaction/start`、`compaction/summary`（unmarked）、`user/message` replace（`sourceEventSeqs` 含 start/summary/全部影子节点）、`compaction/end`；失败恰补一次 end。
- 启动时执行 `assertConfigInvariants()`，配置自相矛盾直接拒绝启动。
