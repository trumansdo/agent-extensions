# ContextClipLedger 设计文档

> 版本 3.0 · 2026-12-17 · 零模型自动剪报 + 边界模型重编兜底

## 1. 剪报行为模型

ContextClipLedger 不是会计式状态模型，而是**剪报行为模型**。常规压缩是插件自动完成的确定性剪报动作；模型只在确定性剪报到达压缩上限时，被允许做一次最后的边界重编。

### 1.1 物料与流向

```text
报纸（原始会话，逐期增加）
m1  m2  m3  ...  m140  m141  m142  | m143  m144  m145 |
├────────── 已经剪走 ──────────┤    ├── 桌上还没剪 ──┤
                                      └── 保护区（原样保留）──┘

  插件自动剪报（确定性抽取+指针）      贴               归档
桌上报纸 ─────────────────────▶ 剪报动作 ──────────▶ 剪报册 ──(被替换时)──▶ 档案馆
                                                                      ctx_index 检索
                                                                      ctx_recall 调阅
```

被剪走的报纸，模型当场看不到；需要回看只能去档案馆调阅。

### 1.2 每轮模型读到的四段

```text
报头（system + tools） │ 剪报册（已装订页） │ 桌上：最近未剪原文 │ 当前问题
字节稳定                只往后贴              下一步被剪对象        不在压缩范围
```

更早的期号不在这里，进入档案馆。

### 1.3 三个自动操作 + 边界兜底

| 操作 | 剪报语言 | 触发 | 执行者 |
|---|---|---|---|
| `compact` | 成批剪报：整段积压旧报按版面切成 1..N 张 `c{N}` | 桌面太厚且本册未装订过 | 插件自动、统一确定性剪报流水线 |
| `clip` | 日常补页：新增一段就补一段 `c{N}` | 底座有余量、本 epoch 已完成首批且新增够了 | 插件自动、统一确定性剪报流水线 |
| `rebase` | 整本重编：册子太厚，整本重编、旧页作废 | 底座顶到 ceiling | 插件先自动确定性生成 `R{N}` |
| 边界模型重编 | 最后重编：只有确定性重编也压不动时 | 确定性 rebase 无法满足缩减/预算 | 插件发一次稀有提示，模型按插件范围填 `R{N}` |
| force / reject | 管理员强行收桌 / 拒绝发送 | 输出预算硬不变量不成立 | 插件确定性兜底，不依赖模型 |
## 2. 剪报的写法（确定性生成器）

1. 剪掉就看不见了：被剪原文只留在档案馆，剪报页必须保留关键事实与可调阅指针。
2. 剪报产物只含**原文片段、指针、省略标记、调阅指引**，不生成新叙事、不改写原文。
3. 文件工具结果抽取确定性工作描述 + 文件感知摘要（grep 的查询/命中文件:行号、read 的文件与行范围、edit/write/apply_patch 的改动文件、glob 的路径模式与结果），不保留大段文件正文；通用工具（cua_run_code/team_task/working_directory 等）从参数/短输出抽取任务、代码、状态、目录、文件范围等描述；skill 工具结果与用户消息中的 `<skill_content>` 不压缩、不摘要、不截断，原文强制保留；无法判断工作内容且输出很大的工具才回退指针。预算收紧时优先保住工具工作摘要；旧剪报页保留递归指针与高价值片段；用户约束、决定、错误、路径、编号等逐字保留。
4. 不许跳期、不许裁版面：范围、编号、覆盖由插件从真实 surface 计算，模型不得自造。
5. 常规 compact/clip/rebase 不调用模型；同一输入区间必须生成字节一致的剪报。
6. 模型只在边界兜底提示后动手：按提示范围连续覆盖，不能漏期、不能越界、不能碰最近几轮。

## 3. 为什么面向模型只用剪报语言

内部审计语言（S/C/R/T 等式、Floor、frontier、epoch、不变量编号、compaction 事件名）只出现在规格、实现、测试与日志。模型既不核算也不该核算；给它等式会诱导它自算阈值、猜区间、越权改版面。模型可见文本只讲：剪报页、原文片段、只留指针、调阅馆藏。

## 4. 术语映射（实现 ↔ 模型可见）

| 实现记号 | 模型可见语言 |
|---|---|
| S：system + tools schema | 报头 |
| C：活跃剪报页 | 剪报册 |
| R：可剪原文 | 桌上还没剪的报纸 |
| T：最近 N 轮原文 | 保护区 |
| m{N} | 规范消息编号：只给非 assistant 的已有 text block 注入并分配；assistant 不分配、不登记、不占号，只清洗历史误标签；无 text 不补块不占号；压缩区间首段从最后检查点开始且连续不中断；全内容块渲染；不是事件 seq |
| c{N} / R{N} / fc{N} | 剪报页编号（compact / clip 统一产出 `c{N}`） |
| archive / ctx_index / ctx_recall | 档案馆检索 / 调阅 |
| compact / clip / rebase | 成批装订 / 日常补页 / 整本重编 |
| boundary rebase nudge | 最后重编提示（仅边界一次） |

## 5. 当前架构原则

- **唯一 backend**：`ClipLedgerCompactionEngine` 继承 DSH `CompactionEngine`，注册为 `ctx.compaction`；根层 composition 禁用 `dsh-compaction-basic` 与 `tool-result-pruner`，不 monkey-patch。
- **宿主已知限制**：DSH 0.3.0-rc.2 的 agent preset 在自己的隔离域里挂载 `compaction-basic` / `tool-result-pruner`；根层 profile patch 盖不到 preset 内部。因此在预设会话里实现真正唯一 backend，需要 DSH 提供 host-level compaction 覆盖点（或把 provider 移回 host plane）；本插件不绑定自定义 preset。
- **唯一权威**：DSH append-only session log + `sessionData` 状态 `clip-ledger`。没有 SQLite 权威、没有独立消息表、没有 adapter 中间层。
- **确定性剪报生成器**：`ts-core/deterministic-clip.ts`，输入原文、保护区、token 预算与真实分词计数，输出固定排序的片段/指针/调阅指引；不依赖时间、随机数或模型。
- **统一剪报流水线**：compact 首批与 clip 补页共用 `planClipLayout` + 统一执行器，全部产出 `c{N}`；按输入区间大小与 `granularity` 自动决定输出 1 段或多段。首批 compact 覆盖全部可压 raw（不受 `maxClipRounds` 限制），日常 clip 受 `maxClipRounds` 限制。
- **头部保护与连续链**：`baseMark`（默认窗口 20%）之前的头部 raw 保留；首段 `c1` 从 `baseMark` 边界节点开始，后续 c 页紧跟链尾追加，`c1 → c2 → … → cN` 连续不夹 raw。rebase 默认覆盖 baseMark；配置 `compaction.preserveBaseMarkOnRebase=true` 时 rebase 从 baseMark 边界开始，保留头部 raw。
- **唯一引擎**：Rust NAPI 负责 tiktoken 计价与宿主无关容量/抽取端口；DSH 热路径使用 `native.countTokens` 和真实 `ctx.tokenMeter`。
- **独立配置**：生产参数从包内 `config.yml` 读取；支持 `models[modelId]` / `models[provider/modelId]` 按模型覆盖；`boundary.modelFallback` 控制边界模型兜底；启动时 schema 与不变量校验。
- **模型边界**：系统提示、工具描述、剪报页框定、工具回执一律剪报语言；模型只有 `ctx_rebase` 一个边界写入口，且必须先收到插件提示。

## 6. 关键时序与不变量

- **pre-step 自动执行**：门控在投影 claimed 消息后的 planning snapshot 上判定；真正落页只作用于真实 surface，未入表的 claimed 消息绝不被误剪。
- **边界兜底**：确定性 rebase 失败且 `floor - rebaseTokens < ceiling` 时，才记录 boundaryFallbackEpoch；下一次 enter 决策附一次稀有提示；模型调用 `ctx_rebase` 后清空；同一 epoch 不重复提示。
- **落页事务**：`compaction/start → compaction/summary(unmarked) → user/message replace → compaction/end` 紧邻；摘要框定后必须小于原区间。
- **不变量**：报头稳定、只追加剪报页、覆盖连续、I4 输出预算、epoch 门、插件定 ref、确定性生成、不截断原文。

## 7. 当前边界

- `ts-pi/` 为未启用骨架；当前生产目标是 DSH 0.3.0-rc.1 / rc.2。
- Rust crate 保留宿主无关的容量/闸门/抽取端口；DSH 热路径只使用 `countTokens`（剪报生成器的确定性规则在 TS 核心）。
- 真实 LLM 驱动的边界重编与跨进程恢复仍需真机手动回归；自动测试覆盖真实 DSH 服务与 Cordis 事件。
- Desktop/TUI 的 preset 隔离域问题见 §5；在上游提供 host-level 覆盖前，不能宣称这两个宿主里已唯一接管 compaction。