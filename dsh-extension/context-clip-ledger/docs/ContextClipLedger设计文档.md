# ContextClipLedger 设计文档

> **实现现状（2026-12-14 · DSH 0.3.0-rc.1）**
>
> 下列设计推演保留为背景。凡涉及 SQLite 权威、旧 adapter、`PluginOrchestrator`、`CompactionDriver`、`send-view` 的章节已被当前实现取代。

## 0. 实现现状

- **唯一 backend**：`ClipLedgerCompactionEngine extends CompactionEngine` 注册为唯一 `ctx.compaction`；composition 禁用 `dsh-compaction-basic`，不做 monkey-patch。
- **唯一权威**：append-only session log + `sessionData` 状态 `clip-ledger`；SQLite 权威已删除，档案查询从日志按需重建。
- **唯一引擎**：Rust + napi；token 计量走宿主 `ctx.tokenMeter` 或 native `countTokens`，无 TS 估算、无降级引擎。
- **模型可见层**：系统提示、工具描述、nudge、剪报页框定与工具回执一律剪报语言（报头 / 剪报册 / 桌上 / 档案馆 / 版面）。
- **事务**：`compaction/start → compaction/summary(unmarked) → user/message replace → compaction/end` 紧邻；失败恰补一次 end。
- **规划时序**：pre-step nudge 先投影本轮 claimed 消息；nudge 与 `ctx_clip` 共用 `planClipLayout`，含 `maxClipRounds` 与 `minSegmentTokens`。
- **完整实现细节**见 `docs/ContextClipLedger技术实现文档.md` 第 0 节。
> 版本 2.1 · 2026-12-10 · 适用宿主：DSH / PI-agent（进程内 NAPI 插件形态，多客户端适配）
>
> 本文档整合了 ContextClipLedger 原始设计方案与 billion-context 源码 git 历史分析，
> 供 AI Agent 实施使用。
>
> **规格约定（2026-12-11）**：本文只定义机制、操作语义、门控与不变量；**所有数值一律来自 `CONFIG`（唯一来源），正文不重复定义阈值**。文中出现的具体数字均为示例配置值，不是规范。§10 的消息流是按配置生成的演示；若与机制/参数表冲突，以《ContextClipLedger规格-机制与参数.md》为准。

---

## 目录

1. [billion-context 的真实教训](#1-billion-context-的真实教训)
2. [ContextClipLedger 的修正原则](#2-contextcliplledger-的修正原则)
3. [架构设计](#3-架构设计)
   - [3.0 多客户端适配架构](#30-多客户端适配架构)
   - [3.1 模块边界](#31-模块边界)
   - [3.2 权威状态 vs 派生缓存](#32-权威状态-vs-派生缓存)
   - [3.3 P0 修正落地位置](#33-p0-修正落地位置)
   - [3.4 消息标记机制（`<ctx>` 标签）](#34-消息标记机制ctx-标签)
   - [3.5 ref 命名与生命周期规则](#35-ref-命名与生命周期规则)
   - [3.6 压缩策略：三操作 + 门控数轴模型](#36-压缩策略三操作--门控数轴模型)
   - [3.7 ctx_clip 禁止并行规则](#37-ctx_clip-禁止并行规则)
   - [3.8 工具接口定义](#38-工具接口定义)
4. [双侧算法方案](#4-双侧算法方案)
5. [billion-context 源码 Bug 分析](#5-billion-context-源码-bug-分析)
6. [交叉验证结论](#6-交叉验证结论)
7. [依赖版本硬约束](#7-依赖版本硬约束)
8. [验证方案](#8-验证方案)
9. [实施优先级](#9-实施优先级)
10. [插件全流程消息流（真实消息模拟）](#10-插件全流程消息流真实消息模拟)
   - [10.1 静默区](#101-阶段一静默区第-140-轮)
   - [10.2 首次 ctx_compact](#102-阶段二首次-ctx_compact第-41-轮触及-500k)
   - [10.3 ctx_compact 执行与校验](#103-ctx_compact-工具执行与校验)
   - [10.4 压缩后消息列表](#104-压缩后的消息列表第-42-轮)
   - [10.5 clip 增量减速](#105-阶段三clip-增量减速第-43100-轮)
   - [10.6 clip 标准减速](#106-阶段四clip-标准减速第-101144-轮)
   - [10.7 ctx_rebase 全量重整](#107-阶段五ctx_rebase-全量重整第-144-轮触及-780k)
   - [10.8 第二周期](#108-阶段六第二周期rebase-后再次-ctx_compact)
   - [10.9 路径 B 强制压缩](#109-阶段七路径-b-强制压缩模型连续忽略-nudge)
   - [10.10 prefix_hash 验证](#1010-prefix_hash-验证)
   - [10.11 会话恢复](#1011-会话恢复跨进程)

---

## 1. billion-context 的真实教训

基于 billion-context 项目（约 8.7k stars、950+ issues、10k+ commits）2026-08 至 2026-10 的公开记录。

### 1.1 折叠截断前缀缓存 + 模型主动小额压缩

DeepSeek 前缀缓存要求**从第 0 个 token 开始的完全相同前缀**，以 64 tokens 为存储单元，不保证命中（TTL 数小时到数天）。

`compress` 一旦执行，折叠点之后的前缀缓存全部失效。更严重的是：模型会在无 nudge 情况下主动做小额压缩——实测 150 次 compress 中 107 次（71%）是模型主动的，中位数仅回收 ~11k tokens，而 nudge 强制区间 ≥50k。

**后果**：每折一次付一次全额缓存重付，但只省几 k，可折块被切碎，nudge 的 50k 单块门槛永远够不着。

### 1.2 模型输出 ref 哈希导致压缩永远失败

#3302 是 kernel 级故障：host 侧 prune 让 ref 空间变稀疏后，kernel 把"ref 不存在"一律当成"跨会话/拼写错误"，模型逐个数字探测 endId，每次一个完整往返。PR #5253 进一步确认模型会猜到尚未发号的 ref 之上，导致整批拒绝。

### 1.3 nudge 不是兜底

#453 结论：nudge 只是缓解，不是兜底。模型可连续忽略 nudge，上下文从 56% 涨到 85%，最终 `input + output > window`，上游直接 400。

### 1.4 驻留预算 512 MiB 小于单会话规模

#5403 / #5782 / #6371：resident pool budget 512 MiB 小于单个会话（实测 157/213/248/307 MB），每轮在 cold-load/evict 之间抖动，proxy 在 30–90 分钟内自我撞击 8 GiB heap 而 OOM。

### 1.5 CJK 估算多口径不一致

- `chars/4` 对中文低估约 4 倍（#386）
- `bytes/4` 对中文高估约 7 倍（#6378 / #5871）
- 整体估算偏低约 5%（#5278）

### 1.6 输出预算 margin 与估算误差精确抵消

#5278 三次独立复现：`clampOutputBudget` 的 `margin = inputEstimate × 5%` 与 CJK 低估约 5% 精确抵消，`input + output` 恒为 `window + 1`，永远触发 502。

### 1.7 解析链脆弱

默认窗口 200K，带 provider 前缀的模型名错过 1M 表（#5907），旧 pi 适配层回退 150K（#3240），64K 是用户手动钉死的窗口。真实问题是解析链脆弱 + 默认值滞后。

---

## 2. ContextClipLedger 的修正原则

### 2.0 剪报行为模型（本项目的概念模型）

ContextClipLedger **不是账本模型，而是剪报行为模型**。这是理解整个插件的唯一正确的第一层，
其他所有机制（检查点、保护区、ref、门控、不变量）都是这个行为的规则化，而不是目的本身。

#### 一图看懂

**① 物料与流向：报纸会被剪成剪报，剪走的原件进档案馆**

```text
   报纸（原始会话，逐期增加）
   m1  m2  m3  ...  m140  m141  m142  | m143  m144  m145 |
   ├────────── 已经剪走 ──────────┤    ├── 桌上还没剪 ──┤
                                              └── 保护区（原样保留）──┘

     剪（写格子里的字）                  贴                    归档
   桌上报纸 ──────────▶ 剪报动作 ──────────▶ 剪报册 ──(被替换时)──▶ 档案馆
                        （模型执笔）        （旧页）            ctx_index 检索
                                                               ctx_recall 调阅
```

要点：**被剪走的报纸，模型当场就看不到了；要回看只能去档案馆调阅。**

**② 一次请求里模型读到的顺序（永远是这四段，从左到右）**

```text
  ┌──────────────────────┬────────────────────────────┬──────────────────────────┬──────────────┐
  │ 报头                 │ 剪报册（已装订的页）       │ 桌上：还没剪的最近几期   │ 当前问题     │
  │ system + tools       │ [剪报 seg1] … [剪报 c7]    │ m141 m142 m143（原文完整）│ user 本轮    │
  └──────────────────────┴────────────────────────────┴──────────────────────────┴──────────────┘
   字节稳定        只往后贴              下一步被剪的对象          不在压缩范围

 更早的期号不在这里 ──────────────────────────────▶ 档案馆
```

**③ 四个操作分别动了什么**

```text
① ctx_compact 成批装订（每周期一次）

   桌上  [ m1 … m80 ][ m81 … m120 ][ m121 … m143 ][ 保护区 ]
                       └──── 一次剪完 ────┘
   之后  册子 [ 剪报 seg1 ][ 剪报 seg2 ]   桌上 [ m121 … m143 ][ 保护区 ]

② ctx_clip 日常剪一小段（可反复，最便宜）

   桌上  [ m121 … m140 ][ m141 … m143 ][ 保护区 ]
           └── 剪掉 ──┘
   之后  册子 [ seg1 ][ seg2 ][ 剪报 c7 ]   桌上 [ m141 … m143 ][ 保护区 ]
         ※ 格子编号由插件预分配，必须一格不落地填满（不许跳期）

③ ctx_rebase 整本重编（最贵，报头之后缓存全失效一次）

   册子+桌上 [ seg1 ][ seg2 ][ c7 ][ m141 … m143 ][ 保护区 ]
              └────────── 整本重编为一册 ──────────┘
   之后      册子 [ 剪报 R1 ][ 剪报 R2 ]            保护区    （旧页作废）

④ force / emergency_clear 管理员强行收桌（模型没动手时的兜底）

   册子 + 桌上 ──收进档案馆──▶ 只剩  报头 + 当前问题 + 保护区
```

**④ 水位节律：什么时候做什么**

```text
   静默区              compact 锚            ceiling                 窗口上限
  ─────┬──────────────────┬────────────────────┬──────────────────────┬──▶
       │                  │                    │                      │
   什么都不做         成批装订一次          日常剪报（可反复）      整本重编 / 强制收桌
   （纯缓存命中）       seg{N}                c{N}                  R{N} / fc{N}
```

#### 场景

一份不断加长的**报纸**（原始会话）、一册**剪报册**（检查点链）、一个**档案馆**（归档原文 + 索引）。

模型每轮读到的永远只有三样东西：

    报头（system + 工具说明） → 剪报册（以前剪下的摘要） → 桌上还没剪的最近几期

更早的报纸已经被剪走并收进档案馆：**眼前看不到，只能调阅**（`ctx_index` 检索、`ctx_recall` 取回原文）。

#### 三个角色

| 角色 | 是谁 | 职责 |
|---|---|---|
| 读者兼执笔 | 模型 | 读剪报与桌上几期；在管理员给的格子里写剪报上的字 |
| 版面管理员 | 插件 | 决定剪不剪、剪哪几期、切成几格、每格编号；校验是否剪全 |
| 档案馆 | `SessionStore` + `ctx_index`/`ctx_recall` | 保存被剪走的原文与检查点索引，供事后调阅 |

#### 行为循环

1. 读者读「报头 + 剪报册 + 桌上几期」干活。
2. 桌上积累到管理员设定的厚度，管理员递来一张**版面**（若干格子 + 每格的编号与范围）。
3. 执笔在每个格子里写下接续说明。写完贴上，桌上的旧报纸被收走。
4. 下一轮桌上变薄，册子变厚——读者仍然能接上。

#### 四个操作在剪报语言里的名字

| 操作 | 剪报语言 | 触发 | 代价 |
|---|---|---|---|
| `ctx_compact` | 首次成批装订：积压的旧报纸一次剪完 | 桌上太厚且本周期还没成批剪过 | 中等（折叠点之后缓存失效） |
| `ctx_clip` | 日常剪一小段贴上去，可反复 | 底座还有余量且新增够了 | 最低（只失效桌上那一段） |
| `ctx_rebase` | 册子太厚，整本重编一册，旧页作废 | 册子本身（含保护区）已经太厚 | 最高（报头之后全前缀失效一次） |
| `force` / `emergency_clear` | 执笔不动手时，管理员强行收走桌面 | 输出预算硬不变量不成立 | 信息有损（不依赖模型） |

#### 写剪报的四条规矩（面向模型的行为准则）

1. **剪掉就看不见了。** 被剪走的原文读者自己也读不到（只能事后调阅档案馆）。
   因此"这段信息该不该留在剪报上"必须在写的时候就判断掉，不能指望"以后再看原文"。
2. **剪报要写给未来的自己看。** 下一轮接手的人只读到剪报与桌上几期，不会追问。
   要写：目标与约束、决定与理由、改动的文件与接口、踩过的坑与修法、未完成与未验证项。
   不写：原文复述、大段代码、寒暄、"如上所述"。
3. **不许跳期，不许自己裁版面。** 一次必须剪完管理员给的全部格子；编号、范围照抄，
   不能自造编号、改名、少写一格、多写一格。漏掉最老的一段等于把册子撕出一个缺口，
   前后就接不上（对应 I3 / I13 穷尽尾裁）。
4. **没让你剪就别剪。** 自己动手会把版面切碎、让下一次接不上，还让报头之后的缓存全部失效
   （对应 I1 前缀契约与"nudge 不是兜底"）。

#### 为什么用剪报语言而不是账本语言

账本语言（S/C/R/T 等式、Floor、frontier、epoch、ref 校验、不变量编号）是**版面管理员内部的事**，
只应出现在规格、实现、测试、日志里。**面向模型时必须用剪报语言**，原因有三：

1. 模型既不核算也不该核算。给它等式与门控顺序，会把它推到"会计"角色上，
   于是它开始算阈值、猜区间、自选范围——这正是要避免的越权。
2. 账本语言只能给出外部理由（"校验会报 `incomplete_coverage`"），
   而剪报语言给出内在理由（"剪掉就看不见了、下一轮没人会追问你"），
   后者才真正决定摘要写多厚、为什么不许跳期。
3. 本插件的所有不变量都是剪报的美德：穷尽尾裁 = 不许跳期；只追加 = 不重贴已装订页；
   稳定报头 = 报头不改；模型只给语义 = 执笔只写字，版面与编号归管理员。

#### 术语映射（实现记号 ↔ 剪报语言）

| 实现记号 | 剪报语言 |
|---|---|
| `S` system + tools schema | 报头 |
| `C` 检查点链 | 剪报册（已装订的页） |
| `R` 可压缩 raw | 桌上还没剪的报纸 |
| `T` 保护区 | 摊在桌上、必须原样可读的最近几期 |
| `Total` | 报头 + 册子 + 桌上几期的总厚度 |
| `Floor` | 装订死的厚度（剪报动不了） |
| `frontier` | 已经剪到哪一期 |
| `seg{N}` / `c{N}` / `R{N}` / `fc{N}` | 剪报页的编号（管理员给，执笔不能自编） |
| `ctx_index` / `ctx_recall` | 档案馆检索 / 调阅原件 |
| archive / superseded | 原件已收进档案馆 / 旧页作废 |

> 结论：**唯一概念模型是剪报行为；"Ledger" 只是项目名与存储组织的遗留说法，不是理念。**
> 面向模型的文本（system prompt / 工具描述 / nudge）一律使用剪报语言。

### 原则一：提示前缀只追加

普通压缩只向稳定前缀末尾追加检查点（ΔC），**不回头替换已稳定的段**。只有稀疏的 rebase 才合并旧检查点，代价是接受一次全前缀 miss，可选做 cache warmup。

### 原则二：权威状态只有一份

TS 侧 + 磁盘持有权威状态。Rust 侧只持有**可重建、可失效、有硬上限、panic 不扩散**的派生缓存。缓存丢失 = 性能降级，不是数据丢失。

### 原则三：压缩执行拆成三条路径

| 路径 | 触发时机 | 执行者 | 产物 |
|---|---|---|---|
| **A. 模型驱动（日常温和）** | `onBeforeLLM` 注入 nudge，`Floor = S + C + T < ceiling` | 模型在响应中调用 `ctx_clip` | 追加 1 个或多个碎片检查点（c{N}），上下文小幅回落 |
| **B. 插件强制（兜底）** | 发送前 `estimatedInput + max_tokens > effectiveWindow` | 插件运行规则抽取式压缩器 | 追加 ΔC 到稳定前缀，再发送 |
| **C. 深度重整（稀疏）** | 不可压缩底座 `S + C + T` 达到 ceiling | 模型调用 `ctx_rebase`，传入分段摘要数组 | 替换全部碎片检查点为 N 个分段检查点（R{N}），全前缀缓存 miss 一次 |

### 关键术语

> 术语的剪报语言对照见 §2.0 剪报行为模型；本节保留实现记号，供规格/实现/测试/日志使用。而面向模型的文本（system prompt / 工具描述 / nudge）一律使用剪报语言。

**检查点（Checkpoint）**：一次压缩操作产生的摘要消息。分为两类：
- **碎片检查点**（ref 前缀 `c{N}`）：由 `ctx_clip` 产生，每次按 `minGrowth` 折叠一段新增内容（可生成多个 `c{N}`），温和削峰。碎片检查点追加到稳定前缀末尾，不回头替换已有内容。
- **分段检查点**（ref 前缀 `R{N}`）：由 `ctx_rebase` 产生，每段覆盖 ~10 万 token 原始内容。分段检查点**替换**全部旧检查点，是一次全量重整。

被检查点覆盖的消息标记为 `archived`，不可再单独引用。

**rebase（深度重整）**：当不可压缩底座（S+C+T）达到 ceiling、无法继续温和压缩时，触发 `ctx_rebase` 操作。模型将全部历史按每 ~10 万 token 切分为多个段，每段生成一个摘要，传入 `segments: [{range, summary}]` 数组。插件用分段检查点 R{N} 替换全部碎片检查点。rebase 是**稀疏操作**（每 ~5000 轮一次），代价是接受一次全前缀缓存 miss。触发条件：`Floor = S + C + T >= ceiling`。rebase 后旧检查点标记 `superseded`。

**保护区（Protected Zone）**：最近 `protectedRecentRounds` 轮对话完整保留、不被压缩。保护区大小由配置控制（默认 6 轮），确保模型有足够上下文理解当前任务。

**尾端裁剪（Tail-Clip）**：压缩区间的计算方式——从上一个检查点的 `compressed_through + 1` 开始，到 `当前轮 - protectedRecentRounds` 结束。区间起点由 DAG 推导，不存储冗余的 `covered_range`。

---

## 3. 架构设计

### 3.0 多客户端适配架构

ClipLedger 同时支持 DSH 和 PI-agent 两个宿主。Rust 引擎（`clip_ledger.node`）是**纯计算库**，零客户端依赖；客户端差异由 TS 适配层吸收。

```
┌──────────────────────────────────────────────────┐
│              clip_ledger.node (Rust)              │
│   分词 · 容量计算 · 候选评估 · 缓存管理           │
│   输入输出均为纯数据结构，不感知 DSH / PI          │
└──────────────────────┬───────────────────────────┘
                       │
┌──────────────────────┴───────────────────────────┐
│            clip-ledger-core (共享 TS 层)           │
│   SessionStore · CompactionDriver · ConfigResolver │
│   通过接口抽象与客户端解耦                          │
└────────────┬──────────────────────┬──────────────┘
             │                      │
┌────────────┴──────────┐  ┌────────┴──────────────┐
│   clip-ledger-dsh      │  │   clip-ledger-pi       │
│   (cordis plugin)      │  │   (pi-agent extension) │
│                        │  │                        │
│ apply(ctx: Context)    │  │ ExtensionFactory       │
│ ctx.on("beforeLLM")    │  │ pi.on("context")       │
│ ctx.on("afterLLM")     │  │ pi.on("toolResult")    │
│ ctx.on("toolResult")   │  │ pi.registerTool()      │
└────────────────────────┘  └────────────────────────┘
```

**客户端差异矩阵**：

| 维度 | DSH | PI-agent | 共享层如何处理 |
|------|-----|----------|---------------|
| 框架 | `@deepseek-ai/cordis` | `@earendil-works/pi-coding-agent` | 共享层不依赖任何框架 |
| 插件入口 | `apply(ctx: Context)` | `ExtensionFactory.activate(ctx)` | 适配器各自实现入口 |
| 生命周期 | `ctx.on("beforeLLM")` 等 | `pi.on("context")` 等 | 共享层暴露 `onBeforeLLM()` / `onAfterLLM()` 纯函数 |
| 消息模型 | DSH SessionMessage | PI SessionMessageEntry | 共享层定义 `NormalizedMessage` 统一格式 |
| 工具注册 | cordis plugin 自动注册 | `pi.registerTool()` | 共享层定义工具 schema，适配器各自注册 |
| 配置来源 | DSH 配置系统 | PI 配置系统 | 共享层 `ConfigResolver` 接受 `Record<string, unknown>` |
| 已有压缩 | 无 | `context-fold-extension`（acp-kernel） | ClipLedger 替代 PI 侧旧扩展 |

**适配器职责（薄胶水层）**：
- 消息格式归一化（客户端消息 → `NormalizedMessage`）
- 生命周期钩子桥接（客户端事件 → 共享层函数调用）
- 工具注册（共享层 schema → 客户端注册 API）
- 配置收集（客户端配置 → `ConfigResolver` 输入）

### 3.1 模块边界

```
DSH / PI-agent 宿主进程
├── TS 适配层（薄胶水，客户端差异在此终结）
│   ├── clip-ledger-dsh（cordis plugin）
│   └── clip-ledger-pi（pi-agent extension）
│
├── TS 共享层（clip-ledger-core，权威状态 + 编排）
│   ├── SessionStore          // node:sqlite + drizzle-orm/node-sqlite
│   ├── PluginOrchestrator    // onBeforeLLM / onAfterLLM / onToolResult
│   ├── CompactionDriver      // 路径 A nudge + 路径 B 强制压缩
│   └── ConfigResolver        // 收集 L0–L4 输入，调 Rust 解析，持久化
│
└── clip_ledger.node（Rust 引擎，零客户端依赖）
    ├── tokenizer             // rust-tiktoken + 前缀缓存（带分词器版本号）
    ├── capacity_engine       // 窗口解析、密度校准、幻影计算、停滞检测
    ├── planner               // 压缩候选、完整性闸门判定
    └── cache_registry        // 派生缓存统一失效入口
```

### 3.2 权威状态 vs 派生缓存

> 共享层（ts-core）持有权威状态，Rust 引擎持有派生缓存。适配器（ts-dsh / ts-pi）不持有任何状态。

| 状态 | 位置 | 崩溃恢复 |
|---|---|---|
| 会话日志、检查点 DAG、配置持久值、usage 样本 | **TS 共享层 + 磁盘** | 完好 |
| 前缀 token 缓存、配置解析缓存、密度系数、停滞滑动窗口 | **Rust 派生缓存** | 丢失 = 性能降级，TS 调 warmup 重建 |

### 3.3 P0 修正落地位置

| P0 问题 | 落地位置 |
|---|---|
| **P0-1：ref 由插件分配** | `SessionStore` 分配 ref；clip 的分段 ref/区间由插件在 nudge 前预计算；模型只按 ref 填 summary，不能自造 ref/range |
| **P0-2：三条压缩路径** | `CompactionDriver` 实现路径 A（nudge + ctx_clip 温和削峰）+ 路径 B（强制压缩器兜底）+ 路径 C（ctx_rebase 深度重整） |
| **P0-3：前缀契约** | `system` 静态部分 + `tools` schema 从第 0 轮字节稳定；`prefix_hash` 字节级监控 |
| **P0-4：输出预算** | `max_tokens = clamp(requested, visibleOutputFloor, min(effectiveWindow − estimatedInput − reasoningReserve, modelMaxOutput))` |
| **P0-5：ctx_clip 禁止并行** | `onToolResult` 检测同轮 sibling toolCall → 拒绝 ctx_clip，返回明确错误；nudge 引导模型"尽快单独调用一次 ctx_clip" |

### 3.4 消息标记机制（`<ctx>` 标签）

**为什么需要标记**：没有标记，AI 和代码都无法精准知道"压缩哪些消息"。
billion-context 用 `<acp tokens=...>` 标签解决了这个问题，但存在 token 计数漂移缺陷（#171）。
ContextClipLedger 继承这个机制并修正。

**标记格式**：

```
<ctx ref="m42"/>
```

只有 `ref` 一个属性——插件分配的唯一短 ID。

**为什么不需要 `tokens` 和 `type`**：
- `tokens`：代码侧有 Rust tokenizer 精确计算，标签里的近似值不可靠也不必要。AI 不需要知道精确 token 数就能判断压缩范围
- `type`：消息 role（user/assistant/tool）已在消息结构里，content 内容也能推断类型，纯冗余

**与 billion-context `<acp>` 的关键区别**：

| | billion `<acp>` | ContextClipLedger `<ctx>` |
|:--|:--|:--|
| 属性 | `tokens` + `type` + ref 哈希 | 仅 `ref`（插件分配短 ID） |
| ref 来源 | 模型生成哈希（#3302 死循环） | 插件分配，模型只引用 |
| token 计数 | 密度校准参与，会漂移（#171） | 不在标签中，由 Rust 侧精确计算 |
| 标记位置 | 消息末尾 | 消息 content 末尾（同位置） |

**标记生命周期**：

```
消息进入插件 → 插件分配 ref → 附加 <ctx> 到 content 末尾
     │
     ▼
发送给 Provider（标记保留在 content 中，模型可见）
     │
     ▼
模型调用 ctx_clip({ segments: [{ ref: "c1", summary: "..." }] })
     │                         ↑ ref/区间由插件在 nudge 中给出，模型只填 summary
     ▼
插件校验 ref 集合与 pending plan 一致 → 执行压缩 → 写入检查点
     │
     ▼
压缩后消息列表：被压缩的消息移除，替换为检查点消息（带 <ctx ref="c1"/>，通过索引可知其为检查点）
```

**为什么标记放在 content 里而不是独立字段**：
- 放在独立元数据字段里模型看不到，无法引用
- 标记 token 数极小（~8 tokens/条），对上下文影响可忽略

### 3.5 ref 命名与生命周期规则

**规则一：无上限格式，检查点独立前缀**

普通消息使用 `m{N}` 格式，碎片检查点使用 `c{N}` 格式，分段检查点使用 `R{N}` 格式，紧凑分段使用 `seg{N}` 格式。均无填充、无上限：

```
m1      ← 第 1 条用户消息
m2      ← 第 2 条 assistant 消息
m150    ← 第 150 条普通消息
m1000000 ← 第 100 万条消息（同一会话长期使用，无上限）

c1      ← 第 1 个碎片检查点（ctx_clip 产生，温和削峰）
c2      ← 第 2 个碎片检查点
c200    ← 第 200 个碎片检查点（触发 ctx_rebase 的临界点）

seg1    ← 第 1 个紧凑分段（ctx_compact 产生，区间分段压缩）
seg2    ← 第 2 个紧凑分段
seg5    ← 第 5 个紧凑分段

R1      ← 第 1 个分段检查点（ctx_rebase 产生，覆盖 ~10万token）
R2      ← 第 2 个分段检查点
R6      ← 第 6 个分段检查点（6段覆盖全部历史）
```

**为什么检查点用独立前缀**：
- 检查点与普通消息语义不同——它是压缩产物，不是对话内容
- 独立计数器让检查点序列清晰可读，不被普通消息编号淹没
- 模型和代码都能从 ref 直接区分消息类型，无需查索引
- `c{N}`（碎片）、`seg{N}`（紧凑分段）、`R{N}`（全量分段）三级粒度：碎片最细、紧凑居中、全量最粗
- 三条路径（A/B/C）产生的检查点共享命名空间，存储层完全等价

**为什么不用零填充**：
- 零填充隐含上限（6 位 = 99 万条，12 位 = 万亿条），总有不够的一天
- ref 是逻辑标识，不参与字符串排序——排序走 `seq`（物理位置）
- `m{N}` / `c{N}` 天然无上限，一个会话用十年也不会溢出
- 去掉填充后 ref 更短，token 消耗更低（`m1` 比 `m000001` 少 5 个字符）

**规则二：会话内单调递增**

每个会话从 `m1` 开始，每进入一条新消息分配一个 ref。永不回退、永不重用。

```
会话生命周期:
  m1 → m2 → m3 → ... → m999 → m1000 → ... → m1000000 → ...
```

**规则三：分配时机**

消息首次进入插件时立即分配（`onMessage` 或等效钩子），在内容被处理之前。

| 消息来源 | 分配时机 |
|:--|:--|
| 用户输入 | 用户提交消息时 |
| Provider 响应（assistant + tool_calls） | 响应解析后、写入日志前 |
| 工具执行结果 | 工具返回时 |
| 检查点（ctx_clip 产物） | 压缩校验通过后 |
| system 消息 | **不分配**（system 永远不被压缩） |

**规则四：唯一性**

- 会话内：ref 绝对唯一
- 跨会话：通过 `(session_id, ref)` 联合标识
- 全局：`sess_20261208_001/m42` 唯一确定一条消息

**规则五：压缩后状态变更**

```
压缩前:
  m1 [active] 用户: "搭建项目骨架"
  m2 [active] assistant: "好的..."
  ...
  m100 [active] tool: "Successfully wrote..."
  m101 [active] 用户: "修复 auth bug"

ctx_clip({ segments: [{ ref: "c1", summary: "第1-55轮摘要：搭建了 axum 0.8 Rust Web 项目骨架...\n\n## 关键决策\n- 数据库: PostgreSQL + sqlx...\n\n## 创建的文件\n- src/main.rs, src/config.rs..." }] })
  → 写入检查点 c1（ref 由插件在 nudge 中预分配）

压缩后:
  m1 [archived] ← 不可再引用
  ...
  m100 [archived] ← 不可再引用
  m101 [active]    ← 保护区，仍可引用
  c1 [active, checkpoint] ← 新检查点
```

状态机：`active → archived`（单向，不可逆）。archived ref 被 ctx_clip 引用时返回明确错误：

```jsonc
// 注意：ctx_clip 只接受 nudge 预分配的分段 ref（segments），不接受模型自造 refs/range。以下为旧接口错误示例
// ctx_clip({ refs: ["m1"] }) → 错误响应
{
  "error": "archived_ref",
  "ref": "m1",
  "archived_by": "c1",
  "message": "m1 已被检查点 c1 覆盖，不可单独引用。请引用 c1 或使用 active 区间。",
  "active_ranges": [
    { "start": "m101", "end": "m150" }
  ]
}
```

**规则六：模型调用方式**

clip 的分段与 ref 由插件在发 nudge 前计算：插件确定 `[frontier, Total−T]`，按轮次边界和 `compaction.granularity` 切成 N 段，预分配 `c{N}` ref，并把这些 `{ref, start, end}` 写进 nudge。模型只按这些 ref 填 summary，不能新增/删除/改名 ref，也不能改区间。

```jsonc
ctx_clip({
  segments: [
    { ref: "c17", summary: "..." },
    { ref: "c18", summary: "..." }
  ]
})
```

**为什么让插件定分段、模型只填摘要**：
- ref/区间由插件分配，避免 billion-context #3302 的 ref 猜测死循环；
- 一次 clip 可以产出多个检查点，模型按段填写，摘要质量更稳；
- 总摘要大小受 `output.max_tokens` 约束；插件按预算决定段数，避免一次输出溢出。

**模型仍然不指定范围**：它只填 summary；ref 和 range 都由 nudge 给定。

**穷尽覆盖**：clip 的 range 永远是从最后一个检查点（chainEnd）到 tail（保护区前）；模型必须在 nudge 给出的**所有**段上填摘要，不能只压中间段、跳过最老 raw 或留空洞。缺失/多余/重叠 → `incomplete_coverage` / `plan_mismatch`。clip 不接受"只压中间一段"的灵活调用。

**规则七：ref 与 seq 的关系**

| | ref | seq |
|:--|:--|:--|
| 本质 | 逻辑标识 | 物理位置 |
| 可变性 | 不变（分配后永不改变） | 可变（消息重排、插入检查点后 seq 漂移） |
| 用途 | AI 和代码引用消息 | 内部排序 |
| 示例 | `m42` | `seq=42`（压缩后可能变成 `seq=5`） |

**一句话总结**：ref 是消息的"身份证号"——分配后终身不变；类型编码在前缀（m/c/seg/R）；压缩后消息归档（archived）、检查点失效（superseded），均不可再引用。

**规则八：ctx_compact 区间分段 + ctx_rebase 全量重整**

三种压缩操作按粒度递增，覆盖不同场景：

> 其中 `frontier = max(baseMark, chainEnd)`，`chainEnd` 是最后一个检查点的末尾；`T` 是保护区（protected tail）；`S`=system+tools，`C`=检查点总和。

| 操作 | 折叠范围 | 触发 | 产物 | 缓存代价 |
|---|---|---|---|---|
| `ctx_clip` | `[frontier, Total − T]` | `Floor = S + C + T < ceiling` 且新增量 ≥ minGrowth | c{N}（插件预分段，可多个） | 最低（只失效 raw 窗口） |
| `ctx_compact` | `[max(baseMark, chainEnd), Total − T]` | `Total > compactAt` 且本 epoch 未执行 | seg{N}（可多个） | 中等（折叠点之后失效） |
| `ctx_rebase` | `[0, Total − T]` | `Floor = S + C + T >= ceiling` | R{N} | 最高（全前缀失效） |

**ctx_compact 执行逻辑**：

```
ctx_compact 触发（每 epoch 首次，Total > compactAt）：
  1. frontier = max(compaction.baseMark, chainEnd)
  2. 范围 = [frontier, Total − T]（20% 到 tail，保留保护区）
  3. 若 frontier >= Total − T → no-op，仍标记本 epoch 已 compact
  4. 扫描范围内所有 raw，减去已覆盖部分
  5. 按轮次边界分段（段大小由 compaction.granularity 决定）
  6. 每段生成摘要 → 分配 seg{N} ref
  7. 写入分段检查点，更新 covered_ranges
```

**ctx_rebase 执行逻辑**：

```
重整前（192 个碎片检查点，384K tokens）：
  c1(2K) + c2(2K) + ... + c192(2K) + 保护区(10K) + 剩余消息(91K) = 485K

ctx_rebase({ segments: [
  { range: {start:"m2", end:"m800"},   summary: "第1-80轮：项目骨架..." },
  { range: {start:"m801", end:"m1600"}, summary: "第81-160轮：业务接口..." },
  ...
]})

重整后（6 个分段检查点，12K tokens）：
  R1(2K) + R2(2K) + ... + R6(2K) + 保护区(10K) + 剩余消息(91K) = 113K
  旧检查点 c1~c192 → superseded
  covered_ranges 整体替换为 R1-R6
  全前缀缓存 miss 一次
```

**ctx_compact 的 epoch 闸门**：每个 rebase 周期仅允许一次 ctx_compact，其余时间走 ctx_clip。实现方式——将 compact 权限绑定到 rebase epoch：

```typescript
// SessionStore 中两个字段
rebase_epoch: number;        // ctx_rebase 每执行一次 +1
compacted_at_epoch: number;  // 上次 ctx_compact 执行时的 rebase_epoch

// 判断逻辑（一行）
const compactAllowed = session.compacted_at_epoch < session.rebase_epoch;

// ctx_compact 执行后：compacted_at_epoch = session.rebase_epoch
// ctx_rebase 执行后：rebase_epoch += 1（不等式自动重新成立）
```

**ctx_clip、ctx_compact、ctx_rebase 的协作**：ctx_compact 追赶一次（中等代价），ctx_clip 反复减速（最低代价），ctx_rebase 周期性重置（最高代价，接受一次全前缀 miss）。三者交替，让上下文在目标带内波动，而不是贴着某个水位。

### 3.6 压缩策略：三操作 + 门控数轴模型

把百万上下文窗口视为数轴。设计只定义三种操作（compact / clip / rebase）、两种门控（epoch、增长）与一个兜底（force）；所有阈值、比例、粒度均为配置项，按模型 ID 独立 profile。**本节出现的数字均为示例配置值，实际以 `CONFIG` 为准。**

#### 3.6.1 数轴全景

```
0 ─── 基础区 ─── compact 锚点 ─── clip 姿态段 ─── rebase 锚点 ─── 窗口上限
       永不压缩      追赶一次          反复减速          周期重置
```

#### 3.6.2 参数速查表

> 所有阈值同时支持**绝对数值**和**百分比**两种配置方式；运行时取 `min(absolute, effectiveWindow × percent%)`。
> **本表只定义参数角色与关系；具体数值见 `CONFIG`（唯一来源），正文不复述。**

| 参数（配置名） | 角色 | 关系约束 |
|---|---|---|
| `compaction.baseMark` | 基础区边界 B | `0 < B < compactAt`；compact/clip 不触碰 |
| `thresholds.compact` | compact 触发线 K | `B < K < ceiling`；触发后压 `[frontier, Total − T]` |
| `thresholds.clip` | ceiling H：clip 目标上限、rebase 底座阈值 | `K < H < 100%`；rebase 触发是 `S+C+T >= H` |
| `thresholds.rebase` | 可选：Total 的安全上限（诊断/保底） | 不作为主触发；主触发是 Floor |
| `thresholds.force` | 可选：提前触发路径 B 的软锚点 | 不是 Total 的 rebase 阈值 |
| `thresholds.reject` | 可选：拒绝线的诊断上限 | 实际拒绝由输出预算硬不变量推导 |
| `Floor = S + C + T` | 不可压缩底座（含保护区） | rebase 的判定变量 |
| `ratios.compact/clip/rebase/force` | 压缩力度（原始/摘要） | `compact < clip < rebase` |
| `compaction.granularity` | 检查点粒度（每 N 原始 token 切 1 个） | 与 ratio 共同决定单检查点大小 |
| `compaction.minGrowth` | clip 的增长门限 | `> 0`；token 或轮次 |
| `protection.recentRounds` | 保护区轮数 T | `>= 1`；compact/clip 不触碰 |

#### 3.6.3 区间行为表

| 操作 | 折叠范围 | 触发条件 | 动作 | 缓存代价 |
|---|---|---|---|---|
| **compact** | `[max(baseMark, chainEnd), Total − T]` | `Total > compactAt` 且本 epoch 未执行 | 区间分段为 seg{N}（可多个） | 折叠点之后失效 |
| **clip** | `[max(baseMark, chainEnd), Total − T]` | `Floor = S + C + T < ceiling` 且新增量 ≥ `minGrowth` | 插件预分段后追加 c{N}（可多个） | 只失效 raw 窗口 |
| **rebase** | `[0, Total − T]` | `Floor = S + C + T >= ceiling` | 替换为 R{N}，epoch+1 | 全前缀失效 |
| **force** | system 之后全部 | 输出预算硬不变量不成立且未尝试过 | 强制压缩为 fc{N} | 全前缀失效（兜底） |

#### 3.6.4 基础区：永不压缩

覆盖 system prompt + tools schema + 前几轮对话。这部分极少变化，是前缀缓存命中率最高的区域；compact/clip 不触碰基础区，rebase 可以覆盖基础区（0%–tail）。

#### 3.6.5 静默区：不压缩

低于 compact 锚点时，不注入 nudge，不执行任何压缩，享受纯前缀缓存命中。

#### 3.6.6 compact：一次性追赶

当 `Total > compactAt` 时，对 `[max(baseMark, chainEnd), Total − T]` 做分段压缩；把 20% 到 tail（保留保护区）的旧内容压成 seg{N}，不是只压 20%–40%。compact 每 epoch 只做一次；之后进入静默，直到需要 clip。

**nudge 强度**：建议语气（上下文尚充裕）。

#### 3.6.7 clip：日常减速

只要 `Floor = S + C + T < ceiling`，就按"新增量 ≥ minGrowth"反复追加一个或多个 c{N}。Total 超过 ceiling 但 Floor 未触顶时，clip 仍允许且更紧迫。clip 是减速器，不是逆转器：它把 Total 压在 ceiling 以下，但不负责把上下文拉回低位。压力越大，nudge 强度越高（建议 → 要求 → 警告）。

#### 3.6.8 rebase：周期性重置

当 `Floor = S + C + T >= ceiling` 时，模型传入 segments，插件用 R{N} 替换 system 之后、保护区之前的全部内容（`[0, Total − T]`），`rebase_epoch += 1`。rebase 后的 Floor 应低于 compactAt，给下一周期留出 compact 空间。这是唯一允许重写稳定前缀的操作，因此必须稀疏。

**为什么不在窗口快满时才做**：rebase 需要模型生成多段摘要 + 重建消息列表，本身消耗 token，必须留出缓冲（billion-context #453 的教训）。

#### 3.6.9 兜底与硬不变量

若输出预算硬不变量不成立，先由路径 B `force_soft`（保留 T）；仍不成立则在**同一 hook** 做一次 `emergency_clear`（归档 C+R、保留 S+当前 user+T、插入检索提示）；仍不成立才拒绝。**拒绝不是固定水位，而是 `estimated_input + max_tokens + reasoningReserve > effectiveWindow` 的推论。**

#### 3.6.10 迟滞

rebase 使用 `hysteresis.recover_rebase` 作为恢复点；clip 由 `Floor < ceiling` 和增长门控制，不需要单独的恢复点。compact / rebase 由 epoch 天然去抖。

#### 3.6.11 保护区

最近 `protection.recentRounds` 轮原文完整保留，compact/clip/rebase 一视同仁。**默认使用固定值**（按任务 profile 配置；建议用 token 预算，轮数兜底）。如未来需要自适应，最多保留两档（normal / emergency）+ 迟滞，不采用多档递减阶梯。保护区大小直接影响"信息保真 vs 成本"，是主要调优参数之一。

#### 3.6.13 覆盖区间减法

ctx_compact 和 ctx_clip 执行时，通过区间减法自动跳过已覆盖内容，保证操作天然幂等：

```typescript
// SessionStore 中的覆盖记录
covered_ranges: [
  { start: "m2",    end: "m4750", by: "R1-R6",   layer: "rebase" },
  { start: "m4751", end: "m6000", by: "seg5-7",  layer: "compact" },
]

// ctx_compact 执行时
const targetRange = [window20PercentMark, currentTail];
const uncompressed = subtractRanges(targetRange, covered_ranges);
// uncompressed = 仅原始消息，已覆盖的 R/seg/c 全部跳过
if (uncompressed.length === 0) return; // no-op
```

ctx_rebase 执行后，covered_ranges **整体替换**为新 R 段（旧条目标记 superseded），保证覆盖表不会无限膨胀。

#### 3.6.14 onBeforeLLM 决策流程

```typescript
// onBeforeLLM 中的完整决策逻辑（参数名对应 CONFIG；数值不在此定义）
const total = S + C + R + T;
const floor = S + C + T;   // 不可压缩底座（含保护区）

// 0) 硬不变量：发送视图必须装得下
if (total + maxTokens + reasoningReserve > effectiveWindow) {
  if (!forceAttempted) return forceClip();   // 路径B兜底
  return reject();
}

// 1) rebase：不可压缩底座触顶（不是 Total）
if (floor >= ceiling) {
  injectNudge("ctx_rebase");
}
// 2) compact：每 epoch 一次，压 [max(baseMark, chainEnd), Total − T]
else if (total > compactAt && compactedAtEpoch < rebaseEpoch) {
  injectNudge("ctx_compact");
}
// 3) clip：底座未触顶，按增长门反复减速（可多个 c）
else if (floor < ceiling && total - lastClipTotal >= minGrowth) {
  injectNudge("ctx_clip");
}
// else: 静默
```

### 3.7 ctx_clip 禁止并行规则

**规则**：`ctx_clip` 不能与其他工具调用在同一轮 assistant turn 中并行执行。

**为什么禁止**（来自 billion-context #8084 / #8089 的教训）：

1. **兄弟工具输出被永久锁死**：ctx_clip 执行后消息列表被修改（被压缩的消息移除、检查点插入），兄弟工具调用的 tool_result 插入位置语义混乱。更严重的是——压缩后 `buildCompressibleRanges` 跳过已被覆盖的区间，兄弟工具输出被"永久锁在可压缩范围外"（stranded），后续压缩永远覆盖不到，上下文基线被钉在高位。

2. **前缀缓存断裂风险**：ctx_clip 修改消息列表后，后续请求的前缀哈希必然变化，缓存全部失效。如果兄弟工具还在执行中，缓存失效的时机不可控。

3. **错误恢复复杂**：并行场景下任一工具失败，回滚逻辑需要同时处理"压缩已生效但兄弟工具失败"或"兄弟工具成功但压缩失败"两种不对称状态，复杂度远超收益。

**执行机制**：

```
onToolResult 触发
  → 检测当前 assistant turn 是否包含 ctx_clip + 其他工具调用
  → 若是：拒绝 ctx_clip，返回明确错误回执
  → 其他工具正常执行
  → 错误回执内容：
      "ctx_clip 不能与其他工具并行调用。请在本轮其他工具执行完毕后，
       单独调用 ctx_clip 压缩上下文。"
  → 若 ctx_clip 单独调用：代码强制确定压缩区间，执行压缩
```

**nudge 语义**：nudge 的强度随档位递增（建议 → 要求 → 强制），但任何强度都不是保证——模型可能忽略。区间由代码强制计算（`frontier` → 当前尾部 − 保护区），并把分段 `{ref, start, end}` 附在 nudge 中；不暴露 token 数字。nudge 给出**全部段**，模型必须全部填，不能只压中间段。nudge 末尾追加引导语，告知模型按 ref 单独调用 ctx_clip（文案见 §10.2）。

### 3.8 工具接口定义

插件向模型暴露以下上下文管理工具，模型在对话中按需调用：

#### ctx_clip

压缩上下文。插件先计算分段并预分配 ref；模型按 nudge 给出的 ref 填 summary；插件校验后一次性写入多个检查点。

```typescript
// nudge 中由插件给出（示例）：
// c17: m101–m118
// c18: m119–m136

// 模型调用：
ctx_clip({
  segments: [
    { ref: "c17", summary: "..." },
    { ref: "c18", summary: "..." }
  ]
})

// 插件处理流程：
// 1. 校验：ctx_clip 是否单独调用（非并行）
// 2. 读取 pending clip plan：ref/range 必须与 nudge 中一致
// 3. 校验 segments：ref 集合完整、无重复、无新增、summary 非空
// 3a. 覆盖校验：所有段的并集必须覆盖 [frontier, Total − T] 的全部 raw；不允许子集/中间段/空洞
// 4. 写入检查点：SessionStore.writeCheckpoints([{ ref, compressed_through, summary_hash, ... }])
// 5. 标记归档：markArchived(区间内所有 ref, checkpointRefs)
// 6. 清除 pending plan；移除 nudge
// 7. 返回 tool_result：{ status: "ok", checkpoint_refs: ["c17", "c18", ...], tokens_reclaimed: N }
```

#### ctx_compact

与 ctx_compact 的区别：compact 的 range 由模型给（插件校验连续性）；clip 的 ref/range 由插件预分配，模型只填 summary。

区间分段压缩。当 `Total > compactAt` 时，对 `[max(baseMark, chainEnd), Total − T]` 区间内的原始消息做分段压缩；**从 20% 标记压到 tail，保留保护区 T**。每段大小由 `compaction.granularity` 决定。每个 rebase 周期仅执行一次。

```typescript
// 模型调用（在 assistant turn 的 tool_calls 中）
ctx_compact({
  segments: [
    {
      range: { start: string, end: string },  // 消息区间（ref），模型从 ctx_index 获取
      summary: string                          // 该段摘要
    }
  ]
})

// 插件处理流程：
// 1. 校验：compacted_at_epoch < rebase_epoch（每周期仅一次）
// 2. 校验：segments 覆盖完整性（区间连续无间隙）
// 3. 区间减法：跳过已被 covered_ranges 覆盖的消息
// 4. 分配分段 ref：SessionStore.allocateRef() → "seg{N}"（每段一个）
// 5. 写入检查点：SessionStore.writeCheckpoints([...])
// 6. 更新 covered_ranges：追加 seg{N} 区间
// 7. 标记归档：markArchived(区间内原始消息, segRef)
// 8. 移除 nudge：从消息列表删除已消费的 nudge 消息
// 9. 更新 compacted_at_epoch = rebase_epoch
// 10. 返回 tool_result：{ status: "ok", segments: ["seg1", "seg2", ...], tokens_reclaimed: N }
```

#### ctx_status

查询当前上下文状态，返回检查点链、保护区边界、token 使用情况。

```typescript
// 模型调用
ctx_status()

// 返回
{
  checkpoints: [{ ref: "c1", compressed_through: "m141", tokens: 420 }, ...],
  protected_zone: { start: "m142", end: "m150", rounds: 6 },
  token_usage: { estimated_input: 6500, effective_window: 1000000, usage_pct: 0.65 }, // 单位：百分比，0.65 = 0.65%
  pending_nudge: false
}
```

#### ctx_index

查询 ref 索引，按关键词搜索已归档内容。

```typescript
// 模型调用
ctx_index({ query: "auth middleware bug" })

// 返回
{
  matches: [
    { ref: "c1", preview: "第1-55轮摘要：...认证中间件...", tokens: 420 },
    { ref: "m144", preview: "pub async fn auth_middleware(...)", tokens: 180 }
  ]
}
```

#### ctx_recall

从已归档内容中召回指定区间的原始消息（受限操作，有 token 预算）。

```typescript
// 模型调用
ctx_recall({ refs: ["m50", "m51"], max_tokens: 2000 })

// 返回
{
  recalled: [{ ref: "m50", content: "...", tokens: 450 }, ...],
  truncated: false,
  budget_remaining: 1550
}
```

#### ctx_rebase

深度重整——当碎片检查点链膨胀到无法继续温和压缩时，将全部历史按段切分重新摘要。

```typescript
// 模型调用（稀疏操作，每 ~5000 轮一次）
ctx_rebase({
  segments: [
    { range: { start: "m2", end: "m800" }, summary: "第1-80轮：项目骨架+数据库+认证..." },
    { range: { start: "m801", end: "m1600" }, summary: "第81-160轮：业务接口+中间件..." },
    { range: { start: "m1601", end: "m2400" }, summary: "第161-240轮：CI/CD+部署..." },
    { range: { start: "m2401", end: "m3200" }, summary: "第241-320轮：性能优化+监控..." },
    { range: { start: "m3201", end: "m4000" }, summary: "第321-400轮：重构+安全审计..." },
    { range: { start: "m4001", end: "m4750" }, summary: "第401-475轮：微服务拆分..." },
  ]
  // 每段大小由 compaction.granularity 决定；摘要大小由 ratios.rebase 决定
  // 6段 × 2K = 12K 总检查点
})

// 插件处理流程：
// 1. 校验：所有 range 连续无间隙、覆盖全部已归档消息
// 2. 分配分段检查点 ref：SessionStore.allocateRef() → "R1"~"R6"
// 3. 写入分段检查点，替换全部旧碎片检查点
// 4. 旧检查点标记 superseded
// 5. 全前缀缓存 miss 一次（检查点内容完全变化）
// 6. 返回 tool_result：{ status: "ok", segments: 6, total_tokens: 12000 }
```

**触发条件**：`Floor = S + C + T >= ceiling`（不可压缩底座触顶）。

**与 ctx_clip 的关系**：ctx_clip 是日常操作（每 ~13 轮），ctx_rebase 是稀疏重整（每 ~5000 轮）。ctx_clip 追加碎片检查点，ctx_rebase 用分段检查点替换全部碎片。两者互补，共同维持上下文在阈值附近。

---

## 4. 双侧算法方案

### 4.1 Rust 侧

**分词与前缀缓存**
- 键：`(session_id, prefix_hash, tokenizer_version)`。`tokenizer_version` 必须参与键——rust-tiktoken 在 3.6.0、3.8.0、5.0.0 修正了 token ID。
- 命中时只对 `tail_text` 增量分词；未命中时全量分词并写入。
- 硬上限 LRU（64 session / 4096 条目），驱逐事件输出 tracing 指标。

**容量联合计算**
- 一次调用完成分词 + 窗口解析 + 密度校准 + 幻影计算。
- 窗口解析链：L0 全局默认 → L1 模型族 → L2 模型 ID → L3 会话覆盖 → L4 运行时修正。每字段带 `source`。
- 密度校准：按内容类型（zh / en / code / mixed）维护系数，TS 推送 usage 样本，Rust 用置信区间 / CUSUM 检测系统性偏差。
- `estimate_error` 带符号：只对 `under`（低估）做安全告警。

**压缩候选与完整性闸门**
- `keptHasCall` 判断调用是否被活跃检查点覆盖。
- 图片消息折叠时只保留引用 + 描述。
- 压缩工具调用对默认只保留最新一对成功调用。

**取消协议**
- napi-rs `AbortSignal` 只能取消 queued 的 `AsyncTask`，运行中 compute 需 Rust 侧协作式 `CancellationToken`。

### 4.2 TS 侧

**持久化**
- `node:sqlite`（Node ≥24.15.0）+ `drizzle-orm/node-sqlite`（@rc 线）。
- 写操作放 worker thread 或批量提交，大字段走文件、SQLite 只存引用。

**编排**
- `onBeforeLLM`：算 `prefix_hash` → 调 `native.capacityCompute` → 按三操作 + 门控决策（§3.6）：rebase / compact / clip / 兜底与拒绝。
- `onAfterLLM`：追加 `usage` → `native.updateDensity` → 若检测到 fork，`native.invalidate(sessionId, "Prefix")`。
- `onToolResult`：记录并分配短 ref；若溢出触发回合内自愈。

**召回预算与提示注入防护**
- `ctx_recall` 限制单次 token 数，返回预览 + offset。
- 召回内容用"不可信数据"信封包裹，归档内容不能定义规则。

---

## 5. billion-context 源码 Bug 分析

> 基于 `D:\code_workspace\github\billion-context-pi` 约 500 条提交（2026-08 至 2026-10）的 git 历史分析。

### 5.1 压缩死循环 / Ref 解析失败（→ P0-1）

| 提交 | Issue | Bug | 修复 |
|---|---|---|---|
| `51c0d10` | #250 | 小模型在相同 compress 调用上死循环——ref 永远无法解析，kernel 每次拒绝 | 死区间重复断路器：2 次全死区间失败后返回硬拒绝 + 列出 LIVE 可压缩区间 |
| `d941e0c` | dog#3 | T3 块无限重压缩循环——每次都成功创建新 T3 块，重置 nudge 基线 | 适配器侧守卫：检测仅重压缩终端 T3 块的操作，回滚状态并抛错 |
| `c944d2e` | — | no-op 压缩被计为成功，紧急 nudge 无限重注入 | no-op 计为失败；紧急 nudge 注入上限 |
| `2067261` | #309 | 双重转义的摘要被吞入；不可验证的用户引用被当作事实 | 摄入时规范化双重转义；标记不可验证引用 |
| `1482342` | #480 | 裸对象 compress content 字符串导致 kernel 解析失败 | 发送前重新包装 |
| `732f689` | #540 | 重新折叠的非尾部块被 receipt 错误标记 | 修正 receipt 标签逻辑 |

### 5.2 Nudge 被忽略 / 压缩不触发（→ P0-2）

| 提交 | Issue | Bug | 修复 |
|---|---|---|---|
| `3f193c6` | #453 | fork host 下 compress-retry cap 永远无法锁存——live-id 每轮重新编号导致 breaker key 抖动 | 用持久化条目派生的稳定 key（`retryBreakerKey`）替代 live-id |
| `3ec5441` | #223 | 瞬态 compress-retry prompt 注入导致模型困惑 | 移除瞬态注入 |
| `a5b2763` | #269 | nudge 增长 floor 后同轮不再重注入，模型错过压缩窗口 | 同轮 growth 后重新注入 |
| `27363db` | #598 | token 规模翻转时 nudge 无滞后死区，growth 无法累积 | 添加滞后死区 |
| `927cde2` | #326 | nudge 注入不可见，用户不知道系统在提示模型压缩 | 持久化 nudge 为显示条目 |

### 5.3 前缀缓存断裂（→ P0-3）

| 提交 | Issue | Bug | 修复 |
|---|---|---|---|
| `830d771` | #171 | `<acp tokens=...>` 标签值随密度校准漂移（1.0→2.5），snapshot miss 后重写标签字节 → 前缀缓存从该消息起全部失效 | 标签 token 改用确定性 `defaultCountTokens`，密度校准仅用于 nudge/紧急仲裁 |
| `345ad02` | — | live-only-tail 缓存存储 `min(p,l)` 而非已验证对齐的前缀 | 改为存储已验证对齐的前缀 |
| `f7775cb` | #477 | 上下文重建时丢失 host system message（toolsAdded） | 重建时携带 system message |
| `72086b2` | #471 | Pi-host 重建时丢弃 host 注入的 live-only 消息 | 重建后重新追加 |

### 5.4 输出预算 / 窗口溢出（→ P0-4）

| 提交 | Issue | Bug | 修复 |
|---|---|---|---|
| `b1b1273` | #207 | 输出 headroom 预留过大，挤占输入空间 | headroom 上限设为窗口的 1/8 |
| `819e415` | — | 无 body 的 4xx 错误无法自愈 | 对模糊 no-body 错误也启用自愈 |
| `326a07c` | — | 自愈逻辑不感知协议差异 | 协议感知 headroom + 完整 provider 标记集 |
| `225bce2` / `b280b76` | #289 | token 计数与实际发送视图不一致 | 在发送视图上测量 tokenCount |

### 5.5 其他重要 Bug

| 提交 | Issue | Bug | ContextClipLedger 关联 |
|---|---|---|---|
| `ee06de9` | #351 | 模型退化为单字符重复（4655 个连续括号），退化的 thinking 被重放 → 会话 abort 循环 | 验证了压缩需要内容质量守卫 |
| `cc6f3e6` | #308 | 小模型在字节完全相同的工具调用上死循环（`acp_status` ×30） | 验证了工具调用也需要断路器 |
| `40dde44` | — | 压缩后孤儿 tool result 导致 upstream 400 | 验证了压缩后消息完整性校验 |
| `becbebc` | #322 | 内存会话压缩后状态丢失 | 验证了"权威状态必须持久化" |
| `5d65384` | #299 | 导入会话后 `.acp.json` sidecar 丢失，压缩状态静默重置 | 验证了 sidecar 与主日志的耦合风险 |

---

## 6. 交叉验证结论

billion-context 的 git 历史**完全验证了 ContextClipLedger 设计文档的 7 个教训**：

| 文档教训 | Git 证据 |
|---|---|
| 1.1 折叠截断前缀缓存 + 模型主动小额压缩 | `830d771` (#171) 标签 token 漂移 → 缓存全失效 |
| 1.2 模型输出 ref 哈希导致压缩永远失败 | `51c0d10` (#250) 死区间循环 |
| 1.3 nudge 不是兜底 | `3f193c6` (#453) cap 无法锁存 |
| 1.4 驻留预算冲突 | （运行时配置问题，未在 git 中直接体现） |
| 1.5 CJK 估算多口径不一致 | `f8ea1b0` (#455) 校准锚点 |
| 1.6 margin 与估算误差抵消 | `b1b1273` (#207) headroom 上限 |
| 1.7 解析链脆弱 | `a318112` (#467) acp.json 解析提取 |

**核心结论**：billion-context 的 bug 不是设计缺陷，而是**结构性约束的必然产物**——在 DeepSeek token-0 精确前缀语义下，任何"事后修补"都会引入新故障。ContextClipLedger 的"只追加 + 插件强制压缩 + ref 由插件分配"是从根本上避开这些结构性陷阱。

---

## 7. 依赖版本硬约束

| 依赖 | 要求 | 依据 |
|---|---|---|
| **Node.js** | **≥24.15.0**（`node:sqlite` RC，API 冻结） | WAL-reset 修复需要 SQLite 3.51.3 |
| **drizzle-orm / drizzle-kit** | **`@rc`**（当前 rc.4 / rc.6） | `./node-sqlite` 导出在 rc.4 存在 |
| **drizzle-kit CLI** | 必须做 smoke test：`push`/`migrate` 在 `node:sqlite` 下是否回退 `better-sqlite3` | 已知限制：CLI 部分路径可能要求 fallback |
| **rust-tiktoken** | **5.9.x 最新稳定版**（当前 5.9.0） | 3.6/3.8/5.0 修正 token ID，缓存必须带版本号 |
| **napi-rs** | v3（MSRV Rust 1.88） | `AsyncTask`/`AbortSignal` 语义 |
| **Rust** | > 1.94 | 兼容 rust-tiktoken（MSRV 1.85）和 napi-rs（1.88） |

---

## 8. 验证方案

| 测试 | 断言 |
|---|---|
| **P0-1 ref 分配** | clip 的 ref/区间由插件预分配；模型只按 ref 填 summary；自造 ref、缺失 ref、plan 不匹配、只覆盖子集/中间段（incomplete_coverage）均返回可操作错误 |
| **P0-2 路径 B 兜底** | 模拟模型忽略 nudge，`estimatedInput + max_tokens` 越界；断言插件自己运行抽取式压缩并成功发送 |
| **P0-3 前缀契约** | 每轮记录 `prefix_hash`；动态系统信息只进尾部；工具 schema 跨轮字节稳定 |
| **P0-4 输出预算** | `input + max_tokens` 永不超过 `effectiveWindow`；reasoning 模型有 `reasoningReserve` |
| **取消协议** | `AbortSignal` 触发后，Rust 任务在 200ms 内停止 |
| **CJK 估算** | 统一分词器下，`estimate_error` 的绝对值 < 10%（相对 `billed_tokens`） |
| **缓存指标分离** | `prefix_cache_hit_ratio` 和 `provider_cache_hit_tokens / prompt_tokens` 分开报告 |
| **进程内 OOM 安全** | Rust 侧内存在 24 小时连续运行中不超过硬上限的 120%；LRU 驱逐可观测 |
| **多客户端适配** | DSH 和 PI-agent 适配器各自通过相同的集成测试套件；共享层零框架依赖可验证 |

---

## 9. 实施优先级

```
第1步：drizzle node-sqlite smoke test（验证硬约束）
第2步：P0-1 ref 分配（SessionStore + ctx_clip 校验）
第3步：P0-2 路径 A ctx_clip 温和压缩 + 路径 B 强制压缩（五阶段规则抽取式）
第4步：P0-2 路径 C ctx_rebase 深度重整（分段摘要数组）
第5步：P0-3 前缀契约 + P0-4 输出预算（依赖前两步的基础设施）
第6步：容量计算 + 密度校准（Rust 侧核心引擎）
第7步：取消协议 + OOM 安全（稳定性兜底）
第8步：多客户端适配（ts-dsh + ts-pi 适配器，共享层不动）
```

> **第 8 步说明**：前 7 步在共享层（ts-core）完成，第 8 步为 DSH 和 PI-agent 各写一个薄适配器（各 ≤ 150 行），将客户端事件桥接到共享层函数。适配器不含业务逻辑。

## 10. 插件全流程消息流（生成式示例）

> **示例说明（2026-12-11）**：以下消息流由配置与生成脚本产出，数字仅用于演示，不代表规范；若与机制/参数表冲突，以《ContextClipLedger规格-机制与参数.md》为准。
> 特别注意：§10.3 的 compact 示例从 m2 开始，按新模型应从 20% 标记（frontier）开始、压到 tail；示例待脚本重生成。
> 已知历史笔误（408000/412000 被标注为同一锚点、147K、940K 等）不再作为实现断言；示例将在脚本重跑后整体替换。
>
> 场景设定：用户在用 DSH 开发一个 Rust Web 项目（axum + sqlx + PostgreSQL），
> 模型为 DeepSeek-V3（窗口与各锚点取 `CONFIG` 当前值，max_tokens 与 reasoningReserve 取输出预算配置）。
> 消息分布（基于 test/context-simulation.ts 数值模拟）：用户 ~277t/轮，模型 ~1.4K/轮，工具结果 ~7.7K/轮，合计 ~9.4K/轮。
> 以下用真实 JSON 消息格式模拟从第 1 轮到多周期压缩的完整消息流。

### 10.1 阶段一：静默区（第 1–40 轮）

插件初始化后，上下文从 0 增长到 ~480K。`onBeforeLLM` 中 `capacityCompute` 返回 `estimatedInput < 500K`，处于静默区——不注入 nudge，不执行任何压缩。享受纯前缀缓存命中。

```jsonc
// === 发送给 Provider 的 messages（第 1 轮）===
[
  {
    "role": "system",
    "content": "你是基于多维度心理学模型构建的通用认知实体..."
    // 静态部分 ~2800t + 动态尾部 ~80t = 2880 tokens（基础区，永不压缩）
  },
  {
    "role": "user",
    "content": "帮我用 axum 0.8 搭建一个 Rust Web 项目骨架...<ctx ref=\"m1\"/>"
  }
]
// total: ~3200 tokens, 使用率 0.3%
```

经过 40 轮密集开发（创建 20+ 源文件、数据库迁移、集成测试），上下文膨胀到 ~480K。仍处于静默区（< 500K），不触发任何压缩。

```jsonc
// === 发送给 Provider 的 messages（第 40 轮，截取首尾）===
[
  { "role": "system", "content": "你是基于多维度心理学模型..." },
  { "role": "user", "content": "帮我用 axum 0.8 搭建...<ctx ref=\"m1\"/>" },
  // ... 中间 38 轮省略 ...
  { "role": "user", "content": "认证中间件有个 bug，token 过期后 panic 了<ctx ref=\"m78\"/>" },
  { "role": "assistant", "content": "让我看看 auth.rs...<ctx ref=\"m79\"/>", "tool_calls": [
    { "id": "call_78", "function": { "name": "read", "arguments": "{\"path\":\"src/middleware/auth.rs\"}" } }
  ]},
  { "role": "tool", "tool_call_id": "call_78", "content": "pub async fn auth_middleware(...) ...<ctx ref=\"m80\"/>" }
]
// total: ~395000 tokens, 使用率 39.5%（静默区，不压缩）
```

---

### 10.2 阶段二：首次 ctx_compact（第 41 轮，触及 compact 锚点）

第 41 轮用户继续追问 auth bug，`capacityCompute` 返回 `estimatedInput=507000`，**首次触及 500K 轻量阈值**。

`CompactionDriver` 检查 epoch 闸门：`compacted_at_epoch(0) < rebase_epoch(1)` → true ✅，触发 ctx_compact。

```jsonc
// === 发送给 Provider 的 messages（第 41 轮，含 ctx_compact nudge）===
[
  { "role": "system", "content": "你是基于多维度心理学模型..." },
  { "role": "user", "content": "帮我用 axum 0.8 搭建...<ctx ref=\"m1\"/>" },
  // ... 中间 54 轮 ...
  { "role": "user", "content": "auth 中间件的 panic 问题还没定位到根因，帮我再查一下<ctx ref=\"m81\"/>" },

  // ── ctx_compact nudge（独立 user 消息，不碰 system）──
  {
    "role": "user",
    "content": "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n⚠️ [系统指令] 上下文较充裕，建议择机压缩。\n\n请调用 ctx_compact，对基础区边界（compaction.baseMark）到当前末尾（保留保护区）的区间做分段压缩。\n将区间内的原始消息按轮次边界分段，每段生成一个摘要。\n\n传入格式：ctx_compact({ segments: [{range: {start, end}, summary}] })\n区间边界可从 ctx_index 获取。\n\n请尽快单独调用 ctx_compact（不要与其他工具并行）。\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    // nudge 不分配 ref
  },

  { "role": "user", "content": "auth 中间件的 panic 问题还没定位到根因，帮我再查一下<ctx ref=\"m82\"/>" }
]
// total: ~405000 tokens
```

Provider 返回——模型响应 ctx_compact：

```jsonc
// === Provider 响应（第 41 轮）===
{
  "choices": [{
    "message": {
      "role": "assistant",
      "content": "收到，我先做一次分段压缩释放空间。",
      "tool_calls": [{
        "id": "call_82",
        "function": {
          "name": "ctx_compact",
          "arguments": JSON.stringify({
            "segments": [
              {
                "range": { "start": "m2", "end": "m30" },
                "summary": "第1-15轮：搭建 axum 0.8 Rust Web 项目骨架。\n\n## 关键决策\n- 数据库: PostgreSQL + sqlx\n- 配置: toml (config crate)\n- 认证: JWT + bcrypt\n\n## 创建的文件\n- src/main.rs, src/config.rs, src/db.rs\n- src/middleware/auth.rs, src/routes/users.rs\n\n## 踩过的坑\n- sqlx::migrate! 需要 DATABASE_URL 环境变量"
              },
              {
                "range": { "start": "m31", "end": "m60" },
                "summary": "第16-30轮：业务接口开发 + 中间件完善。\n\n## 新增功能\n- CRUD: users, posts, comments\n- 中间件: rate_limiter (token bucket), cors\n- 集成测试: users_api (12 cases), auth_flow (8 cases)\n\n## 修复的 bug\n- auth 中间件 panic → 401\n- rate_limiter Mutex 持有时间过长 → RwLock"
              },
              {
                "range": { "start": "m61", "end": "m77" },
                "summary": "第31-39轮：CI/CD + Docker + 部署准备。\n\n## 新增\n- Dockerfile (multi-stage)\n- docker-compose.yml (app + postgres + redis)\n- GitHub Actions: test, lint, build\n- 环境配置: dev/staging/prod"
              }
            ]
          })
        }
      }]
    }
  }],
  "usage": { "prompt_tokens": 407000, "completion_tokens": 1800 }
}
```

---

### 10.3 ctx_compact 工具执行与校验

`onToolResult` 触发，插件处理 `ctx_compact`：

```jsonc
// === 插件侧：ctx_compact 校验与执行 ===

// 1. epoch 闸门校验
//    compacted_at_epoch(0) < rebase_epoch(1) → PASS ✅

// 2. 区间减法：确定实际待压缩范围
//    targetRange = [200K_mark, current_tail] = [m2, m81]
//    covered_ranges = []（尚无任何覆盖记录）
//    uncompressed = subtractRanges(targetRange, []) = [m2, m81]（全部原始消息）

// 3. 校验 segments 覆盖完整性
//    m2~m30 + m31~m60 + m61~m77 = m2~m77 ✅ 连续无间隙
//    覆盖 uncompressed 区间 ✅

// 4. 分配分段 ref
//    SessionStore.allocateRef() → "seg1", "seg2", "seg3"

// 5. 写入检查点
//    SessionStore.writeCheckpoints([
//      { ref: "seg1", compressed_through: "m30",  summary_hash: "...", tokens: 2100 },
//      { ref: "seg2", compressed_through: "m60",  summary_hash: "...", tokens: 1950 },
//      { ref: "seg3", compressed_through: "m77", summary_hash: "...", tokens: 1800 },
//    ])

// 6. 更新 covered_ranges
//    covered_ranges = [
//      { start: "m2", end: "m30",  by: "seg1", layer: "compact" },
//      { start: "m31", end: "m60",  by: "seg2", layer: "compact" },
//      { start: "m61", end: "m77", by: "seg3", layer: "compact" },
//    ]

// 7. 标记归档：m2~m77 → archived
// 8. 更新闸门：compacted_at_epoch = 1
// 9. 返回 tool_result：{ status: "ok", segments: ["seg1","seg2","seg3"], tokens_reclaimed: 212000 }
```

---

### 10.4 压缩后的消息列表（第 42 轮）

第 42 轮 `onBeforeLLM`，消息列表变为"分段检查点 + 保护区"结构。nudge 已移除。

```jsonc
// === 发送给 Provider 的 messages（第 42 轮）===
[
  { "role": "system", "content": "你是基于多维度心理学模型..." },

  // ── ctx_compact 分段 seg1~seg3（追加到稳定前缀末尾）──
  { "role": "user", "content": "[分段摘要 seg1] 第1-15轮：搭建 axum 0.8 Rust Web 项目骨架...<ctx ref=\"seg1\"/>" },
  { "role": "user", "content": "[分段摘要 seg2] 第16-30轮：业务接口开发 + 中间件完善...<ctx ref=\"seg2\"/>" },
  { "role": "user", "content": "[分段摘要 seg3] 第31-39轮：CI/CD + Docker + 部署准备...<ctx ref=\"seg3\"/>" },

  // ── 保护区：最近 protectedRecentRounds(=6) 轮完整保留 ──
  { "role": "user", "content": "auth 中间件的 panic 问题还没定位到根因，帮我再查一下<ctx ref=\"m78\"/>" },
  { "role": "assistant", "content": "让我看看 auth.rs...<ctx ref=\"m79\"/>", "tool_calls": [...] },
  { "role": "tool", "tool_call_id": "call_78", "content": "pub async fn auth_middleware(...) ...<ctx ref=\"m80\"/>" },
  { "role": "user", "content": "（继续调试）auth 中间件的 panic 问题还没定位到根因<ctx ref=\"m81\"/>" },
  { "role": "assistant", "content": "收到，我先做一次分段压缩释放空间。<ctx ref=\"m82\"/>", "tool_calls": [
    { "id": "call_82", "function": { "name": "ctx_compact", "arguments": "{...}" } }
  ]},
  { "role": "tool", "tool_call_id": "call_82", "content": "压缩完成，继续未完成的对话<ctx ref=\"m83\"/>" }
]
// total: 2880 + 5850 + 保护区(~18000) = ~26730 tokens, 使用率 2.7% ✅
```

**关键观察**：
- 压缩比：407K → 27K，回收 93%
- 前缀缓存：system(2880t) + seg1-3(5850t) = 8730t 稳定前缀
- 缓存代价：仅 200K 处 miss 一次（vs 多次 ctx_clip 的多次 miss）
- epoch 闸门：compacted_at_epoch 已更新为 1，后续 500K 不再触发 ctx_compact

---

### 10.5 阶段三：clip 增量减速（第 43–100 轮）

ctx_compact 后上下文降至 27K。继续对话，上下文再次增长。第 65 轮再次触及 compact 锚点：

```jsonc
// === 第 65 轮 onBeforeLLM ===
// capacityCompute: estimatedInput=408000
// epoch 闸门: compacted_at_epoch(1) < rebase_epoch(1) → false ❌
// → 不触发 ctx_compact，走 ctx_clip 增量压缩

// nudge 注入（建议语气）：
// "上下文较充裕，建议择机压缩。请在本次响应中调用 ctx_clip。"
```

模型调用 ctx_clip，压缩新增内容（~80K → ~13K 的 c1 检查点）。后续在 500K–600K 区间，ctx_clip 每 +80K 触发一次，维持上下文在 430K–530K 波动。

> ctx_clip 是减速器：每 13 轮净增 ~11K（13×6K 产生 − 67K 节省），方向仍是涨，只是从 +6K/轮 降到 +0.85K/轮。

---

### 10.6 阶段四：clip 标准减速（第 101–144 轮）

上下文达到 clip 姿态锚点。ctx_clip 更积极——每 +60K 触发一次（60K → ~10K）。

> clip 段净增：每 10 轮 +10K（10×6K 产生 − 43K 节省），几乎持平。

```jsonc
// === 第 120 轮 onBeforeLLM ===
// capacityCompute: estimatedInput=658000
// 达到 clip 姿态锚点

// nudge 注入（要求语气）：
// "上下文已过半，请在本次响应中调用 ctx_clip。"
```

---

### 10.7 阶段五：ctx_rebase 全量重整（第 144 轮，不可压缩底座超过 ceiling）

不可压缩底座 `Floor = S + C + T` 达到 ceiling。此时检查点链：seg1-3 + c1-c8（11 个检查点，~22K tokens），剩余未压缩原始消息 ~620K。

> **为什么未压缩部分这么大？** ctx_clip 每 13 轮触发一次（80K/6K≈13），每次省 ~60K，净增长仍为 +20K/13轮。ctx_clip 是减速器，不是逆转器——这正是 ctx_rebase 存在的理由。

```jsonc
// === 第 144 轮 onBeforeLLM ===
// capacityCompute: estimatedInput=805000
// Floor = S + C + T >= ceiling → 触发 ctx_rebase

// nudge 注入（指令语气）：
// "⚠️ 上下文即将耗尽，必须立即调用 ctx_rebase，否则下一轮将强制压缩。
//  请将全部历史按每 ~10万token 切分为段，每段生成一个摘要。
//  传入格式：ctx_rebase({ segments: [{range: {start, end}, summary}] })"
```

模型调用 ctx_rebase，将全部历史（m2–当前）切分为 8 段：

```jsonc
ctx_rebase({
  segments: [
    { range: {start:"m2", end:"m180"},   summary: "第1-22轮：项目骨架 + 数据库 + 认证..." },
    { range: {start:"m181", end:"m360"}, summary: "第23-44轮：业务接口 + 中间件..." },
    { range: {start:"m361", end:"m540"}, summary: "第45-66轮：CI/CD + Docker..." },
    { range: {start:"m541", end:"m720"}, summary: "第67-88轮：性能优化 + 缓存..." },
    { range: {start:"m721", end:"m900"}, summary: "第89-110轮：代码重构 + 文档..." },
    { range: {start:"m901", end:"m1080"},summary: "第111-132轮：安全审计 + 修复..." },
    { range: {start:"m1081",end:"m1260"},summary: "第133-143轮：微服务拆分准备..." },
    { range: {start:"m1261",end:"m1400"},summary: "第144轮：消息队列调试..." }
  ]
})
```

插件执行 ctx_rebase：

```jsonc
// 1. 校验覆盖完整性 → PASS
// 2. 分配 R1~R8
// 3. 写入分段检查点，替换全部旧检查点
//    seg1-3 + c1-c8 → superseded
//    covered_ranges 整体替换为 R1-R8
// 4. rebase_epoch = 2（闸门自动重置）
// 5. 上下文：780K → ~120K（R1-R8: 16K + 保护区: 10K + 新消息: 94K）
```

---

### 10.8 阶段六：第二周期（rebase 后再次 ctx_compact）

rebase 后上下文 ~120K。继续对话，第 167 轮再次触及 compact 锚点：

```jsonc
// === 第 167 轮 onBeforeLLM ===
// capacityCompute: estimatedInput=412000
// epoch 闸门: compacted_at_epoch(1) < rebase_epoch(2) → true ✅
// → 再次触发 ctx_compact！

// 区间减法：
//   targetRange = [200K_mark, tail] = [m2, m1650]
//   covered_ranges = [R1-R8 覆盖 m2-m1400]
//   uncompressed = subtractRanges → m1401-m1650（仅 rebase 后的新原始消息）
// → ctx_compact 仅压缩新内容，R1-R8 保持不变
```

模型调用 ctx_compact，仅压缩 m1401–m1650 → seg4-6。covered_ranges 追加 seg4-6（R1-R8 保留）。

**关键**：epoch 闸门 + 区间减法 = ctx_compact 在任意周期都安全可复用，不会重复压缩已覆盖内容。

> **模拟验证**：`npx tsx test/context-simulation.ts 10000`（1 万轮，1M 窗口，均 ~9.4K/轮）。结果：compact:24 clip:921 rebase:23 路径B:0。上下文稳定在 ~616K（61.6%），clip 为主力（9.2% 轮次），路径 B 零触发，rebase 周期约 435 轮。

---

### 10.9 阶段七：路径 B 强制压缩（模型连续忽略 nudge）

假设模型在 clip 段连续 3 轮忽略 nudge，上下文逼近硬不变量：

```jsonc
// === 第 250 轮 onBeforeLLM ===
// capacityCompute: estimatedInput=840000
// nudge 历史：第 247/248/249 轮连续忽略
// 840K ≥ 850K? 否，但已极度危险

// → 触发路径 B：插件强制压缩
// CompactionDriver.forceCompact() 执行五阶段规则抽取式压缩
// 不依赖模型，永远可用

// 强制压缩后：上下文 840K → ~180K
// 写入 c{N} 检查点（source: "forced"），追加到 covered_ranges
```

---

### 10.10 prefix_hash 验证

每轮 `onAfterLLM` 末尾执行字节级验证：

```jsonc
{
  "round": 200,
  "prefix_hash": "sha256:7f83b165...",
  "segments": [
    { "segment": "system_static",  "hash": "sha256:abc123...", "stable": true },
    { "segment": "system_dynamic", "hash": "sha256:789012...", "stable": false },
    { "segment": "checkpoints",    "hash": "sha256:345678...", "stable": true }
  ],
  "verdict": "OK",
  "cacheable_prefix_tokens": 8730
}
```

---

### 10.11 会话恢复（跨进程）

```jsonc
// === SessionStore.load(sessionId) ===
{
  "session_id": "sess_20261209_001",
  "compression_state": {
    "rebase_epoch": 2,
    "compacted_at_epoch": 2,
    "checkpoints": [
      { "ref": "R1", "compressed_through": "m250",  "tokens": 2100, "layer": "rebase" },
      { "ref": "R8", "compressed_through": "m1950", "tokens": 1700, "layer": "rebase" },
      { "ref": "seg4", "compressed_through": "m2200", "tokens": 1950, "layer": "compact" }
    ],
    "covered_ranges": [
      { "start": "m2",    "end": "m1950", "by": "R1-R8",  "layer": "rebase" },
      { "start": "m1951", "end": "m2800", "by": "seg4-6", "layer": "compact" }
    ]
  },
  "status": "ready"
}
// → Rust warmup(sessionId) 重建派生缓存 → 就绪
```

---

> **一句话给 AI Agent**：先实现 P0-1（ref 由插件分配）和 P0-2（路径 B 插件强制压缩），再实现"只追加检查点"的前缀策略；依赖版本按 Node ≥24.15.0、`drizzle-orm@rc`、`rust-tiktoken 5.9.x` 钉，写代码前先跑 drizzle 的 `node-sqlite` smoke test；P0 修正必须有对应测试。
