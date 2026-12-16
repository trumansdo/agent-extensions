# ContextClipLedger 设计文档

> 版本 2.1 · 2026-12-15 · 与 DSH 0.3.0-rc.1 / rc.2 当前实现对齐

## 1. 剪报行为模型

ContextClipLedger 不是会计式状态模型，而是**剪报行为模型**。检查点、保护区、ref、门控与不变量都是这个行为的规则化，不是目的本身。

### 1.1 物料与流向

```text
报纸（原始会话，逐期增加）
m1  m2  m3  ...  m140  m141  m142  | m143  m144  m145 |
├────────── 已经剪走 ──────────┤    ├── 桌上还没剪 ──┤
                                      └── 保护区（原样保留）──┘

  剪（写格子里的话）              贴               归档
桌上报纸 ──────────▶ 剪报动作 ──────────▶ 剪报册 ──(被替换时)──▶ 档案馆
                    （模型执笔）        （旧页）          ctx_index 检索
                                                        ctx_recall 调阅
```

被剪走的报纸，模型当场看不到；要回看只能去档案馆调阅。

### 1.2 每轮模型读到的四段

```text
报头（system + tools） │ 剪报册（已装订页） │ 桌上：最近未剪原文 │ 当前问题
字节稳定                只往后贴              下一步被剪对象        不在压缩范围
```

更早的期号不在这里，进入档案馆。

### 1.3 三个正常操作 + 兜底

| 操作 | 剪报语言 | 触发 | 代价 |
|---|---|---|---|
| `ctx_compact` | 成批装订：积压旧报纸一次剪完 | 桌面太厚且本册未装订过 | 中等（折叠点后缓存失效） |
| `ctx_clip` | 日常剪一小段贴上去 | 底座有余量且新增够了 | 最低（只失效桌面那一段） |
| `ctx_rebase` | 册子太厚，整本重编、旧页作废 | 底座已顶到 ceiling | 最高（报头后前缀全失效） |
| force / reject | 管理员强行收桌 / 拒绝发送 | 输出预算硬不变量不成立 | 牺牲信息，不依赖模型 |

## 2. 写剪报的规矩

1. 剪掉就看不见了：信息该不该留在剪报上，必须在写的时候判断。
2. 写给未来的自己看：写目标与约束、决定与理由、改动文件与接口、踩过的坑、未完成项；不写原文复述和大段代码。
3. 不许跳期、不许裁版面：编号和范围照抄插件版面，不能自造、改名、少写或多写。
4. 没让你剪就别剪：自行动手会切碎版面，并使报头后的缓存失效。

## 3. 为什么面向模型只用剪报语言

内部审计语言（S/C/R/T 等式、Floor、frontier、epoch、不变量编号）只出现在规格、实现、测试与日志。模型既不核算也不该核算；给它等式会诱导它自算阈值、猜区间、越权改版面。剪报语言给的是内在理由：剪掉就看不见了，下一轮没人会追问你。

## 4. 术语映射（实现 ↔ 模型可见）

| 实现记号 | 模型可见语言 |
|---|---|
| S：system + tools schema | 报头 |
| C：活跃剪报页 | 剪报册 |
| R：可剪原文 | 桌上还没剪的报纸 |
| T：最近 N 轮原文 | 保护区 |
| seg{N} / c{N} / R{N} / fc{N} | 剪报页 |
| archive / ctx_index / ctx_recall | 档案馆检索 / 调阅 |
| compact / clip / rebase | 成批装订 / 日常贴页 / 整本重编 |

## 5. 当前架构原则

- **唯一 backend**：`ClipLedgerCompactionEngine` 继承 DSH `CompactionEngine`，注册为唯一 `ctx.compaction`；composition 禁用 `dsh-compaction-basic` 与 `tool-result-pruner`，不 monkey-patch。
- **唯一权威**：DSH append-only session log + `sessionData` 状态 `clip-ledger`。没有 SQLite 权威、没有独立消息表、没有 adapter 中间层。
- **档案馆按需重建**：`ts-dsh/archive.ts` 每次从日志重建历史页，递归展开 surface replace 链（剪报页 / pruner / image-offload）回到原始事件，硬预算不切片。被 replace 的原始事件从未删除。
- **唯一引擎**：Rust NAPI。token 计量走宿主 `ctx.tokenMeter` 或 native `countTokens`，不做 TS 字符系数估算。
- **独立配置**：生产参数从包内 `config.yml` 读取；支持 `models[modelId]` / `models[provider/modelId]` 按模型覆盖共用配置；profile 可在 Cordis config 覆盖，环境变量用于真机回归诊断；启动时做 schema 与不变量校验。
- **模型边界**：系统提示、工具描述、nudge、剪报页框定、工具回执一律剪报语言。

## 6. 关键时序与不变量

- **pre-step 投影**：DSH pre-step 时本轮 claimed 用户消息尚未入 surface；nudge 规划先投影这些消息，避免模型调工具时保护区后移导致区间/ref 失效。
- **nudge 与工具一致**：`ctx_clip` 的 nudge 版面与工具校验共用 `planClipLayout`；`maxClipRounds` 限制单次轮数，`minSegmentTokens` 防止过薄孤格。
- **落页事务**：`compaction/start → compaction/summary(unmarked) → user/message replace → compaction/end` 紧邻；失败恰补一次 end。落盘前拒绝无收益摘要，写后校验可见 token 下降。
- **不变量**：报头稳定、只追加剪报页、覆盖连续、I4 输出预算、epoch 门、插件定 ref、模型只写字、不截断原文。

## 7. 当前边界

- `ts-pi/` 为未启用骨架；当前生产目标是 DSH 0.3.0-rc.1 / rc.2。
- Rust crate 保留宿主无关的容量/闸门/折叠端口；DSH 热路径只使用 `countTokens` 与 `extractiveSummarize`。
- 真实 LLM headless 全链路与跨进程恢复目前做真机手动回归，自动测试覆盖真实 DSH 服务与 Cordis 事件。



