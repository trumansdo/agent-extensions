# ContextClipLedger 技术实现文档

> **实现状态更新（2026-12-14 · DSH 0.3.0-rc.1）**
>
> 以下章节保留历史推演。凡涉及 SQLite 权威、`PluginOrchestrator` / `CompactionDriver` /
> `send-view` / monkey-patch adapter 的描述均已作废；当前实现以本节为准。

## 0. 当前实现（DSH 0.3.0-rc.1）

### 0.1 唯一 backend

- 入口：`index.ts` → `ts-dsh/plugin.ts` → `ClipLedgerCompactionEngine`。
- `ClipLedgerCompactionEngine extends CompactionEngine`，构造时 `super(ctx)` 注册为唯一 `ctx.compaction`。
- `cordis.yml` / `cordis.patch.yml` 禁用 `@deepseek-ai/dsh-compaction-basic`；不 monkey-patch，不存在第二条 compaction 路径。
- 实现抽象三方法：`compactIfNeeded`、`compactNow`、`compactRegion`。
- `compactIfNeeded` 仅在 I4 硬不变量（`totalTokens + reservedOutput > contextWindow`）或 `forceAt` 时强制收桌；
  `compactNow` 在 `agent.runMaintenance` 中写 `turn:null` 独立事务；`compactRegion` 在当前 open turn 内写显式区间。

### 0.2 权威与恢复

- 唯一权威是 DSH append-only session log。
- `ts-dsh/state.ts` 注册 `sessionData` 状态 `clip-ledger`（stateVersion 1），纯 fold 重建：
  `openTurn`、`busyCompactionId`、`pendingSummary`、活跃剪报页、`rebaseEpoch`、`compactedAtEpoch`。
- 剪报页页首固定 `[剪报 ref]`，既是模型可读框定，也是重启后重建链尾的锚点。
- `ts-dsh/archive.ts` 按需扫描完整日志重建历史页（含已作废旧页），支持 `ctx_index` 检索、
  `ctx_recall` 按页 ref 或 `m{N}` 原文 ref 调阅；硬预算不切片。
- 无 SQLite、无额外归档文件；被 replace 的原始事件从未删除。

### 0.3 活模块地图

| 模块 | 职责 |
|---|---|
| `ts-core/surface-plan.ts` | 快照、保护区/baseMark/链尾、`selectRawRange`/`selectRebaseRange`、`planClipLayout`、覆盖校验、claimed 消息投影 |
| `ts-core/gate.ts` | I4 → reject/force → floor≥ceiling 重编 → 未 compact 成批装订 → 增长门 clip → pass |
| `ts-core/checkpoint-frame.ts` | 模型可见剪报页框定（`<剪报页>` + `[剪报 ref]` + `<ctx ref>`） |
| `ts-core/tool-definitions.ts` | 6 个工具的唯一 schema / 描述来源 |
| `ts-core/system-prompt.ts` | 字节稳定的剪报概念模型提示段（order 4500） |
| `ts-core/config.ts` | 阈值 / 保护区 / 力度 / 配置不变量 / Rust EngineConfig JSON |
| `ts-dsh/compaction-engine.ts` | DSH backend、pre-step 闸门与 nudge、overflow 兜底、事务、工具执行 |
| `ts-dsh/state.ts` / `surface.ts` / `archive.ts` / `tools.ts` | sessionData fold、真实 tokenMeter 快照、日志档案馆、剪报 prose 渲染 |
| `src/*.rs` | tiktoken 分词、容量/闸门、抽取式摘要 `extractive_summarize` |

已删除：`session-store.ts`、`schema.ts`、`compaction-driver.ts`、`plugin-orchestrator.ts`、`send-view.ts`、`content-ref.ts`、`message-normalizer.ts`、`prefix-guard.ts`、`ref-allocator.ts`、`surface-drift.ts`、`summary-text.ts`、`ts-dsh/adapter.ts` 及旧测试。

### 0.4 事务与事件契约

成功落页为紧邻四事件：

1. `compaction/start`：`turn` = 当前 open turn（独立 `/compact` 为 `null`）。
2. `compaction/summary`：unmarked 分支（`rawOutput`，无 `llmStreamCall`），含 `shadowedRange`、`shadowedSeqs`、`shadowedTokenCount`、`provider`、`model`。
3. `user/message`：`surfaceOp` 为 replace（`startSeq` 到 `endSeq`），`source` 用 `compactCheckpointSource(compactionId, sourceCommandId)`，`sourceEventSeqs` 包含 `[startSeq, summarySeq, ...被影子节点]`。
4. `compaction/end`。

失败时恰补一条带 `errorChain` 的 `compaction/end`，锁释放。落盘前拒绝无收益事务；写后校验可见 token 严格小于影子区间路由 token。

### 0.5 闸门、保护区与 planning 时序

- 默认阈值（1M 窗口）：`compactAt 40%`、`ceiling 70%`、`force 85%`、`reject 95%`、`baseMark 20%`、`minGrowth 30,000 token`、`minSegmentTokens 256`、`maxClipRounds 13`。
- 保护区默认最近 3 轮真实用户消息；剪报页、nudge、runtime-context 不计轮次。
- `reservedOutput = header.config.maxTokens ?? llm.resolveModelInfo().defaultMaxTokens + reasoningReserve`；DSH `llm-deepseek` 默认 `maxTokens=256000`，故真机 `reservedOutput=260096` 与宿主请求一致。
- **pre-step 投影**：DSH pre-step 时本轮 claimed 用户消息尚未入 surface，模型调工具时它已入表并使保护区后移一轮。nudge 规划用 `appendProjectedNodes` 先投影本轮消息，保证区间/ref 与工具重算一致。
- 单 turn 至多注入一次 nudge；下一轮优先复用 surface 上已有 nudge。
- `ctx_clip` 的 nudge 版面与工具校验共用 `planClipLayout`：`maxClipRounds` 限单次轮数，`minSegmentTokens` 合并过薄尾格或整段不出面。
- `agent/request-error` 收到 `CONTEXT_WINDOW_EXCEEDED_CODE` 时每会话最多一次 `compactIfNeeded` 后 retry；状态变化时清理重试标记。
- 6 工具通过 `ctx.tools.register` 注册，未声明并发安全即按宿主规则串行（exclusive）。
- 模型可见文本一律剪报语言；审计词只出现在代码、事件、日志、规格。

### 0.6 验证

```text
npx tsc --noEmit              -> 0 error
npx vitest run                -> 13 files / 80 tests passed
cargo test --lib              -> 41 passed
node scripts/build-native.mjs -> clip_ledger.win32-x64-msvc.node
```

`test/helpers/dsh-harness.ts` 用真实 DSH `SessionStore / SessionData / TokenMeter / SystemPrompt / sessionData` 构造夹具，仅替换模型信息。真机 headless 已验证 `ctx_compact`、`ctx_clip`（多格一次提交）、`ctx_rebase`（R2 升 epoch）、跨进程恢复与默认配置 smoke。

> **版本**：1.1 · **日期**：2026-12-10 · **依赖设计文档**：`ContextClipLedger设计文档.md` v2.1
>
> 本文档是设计文档的工程落地篇——定义算法流程细节、数据模型、TS+Rust 编程规范。设计决策的"为什么"见设计文档，本文档只讲"怎么做"。
>
> **多客户端支持**：Rust 引擎零客户端依赖；TS 层分共享核心（clip-ledger-core）和适配器（clip-ledger-dsh / clip-ledger-pi），适配器只做薄胶水。
>
> **规格约定（2026-12-11）**：本文只讲实现，**不得在此重新定义阈值或行为**。所有数值来自 `CONFIG`（唯一来源），文中出现的数字均为示例默认值。机制与不变量以《ContextClipLedger规格-机制与参数.md》为准。

---

## 目录

1. [技术栈与硬约束](#1-技术栈与硬约束)
2. [项目结构](#2-项目结构)
   - [2.1 配置模块](#21-配置模块ts-coreconfigts--srcconfigrs)
3. [数据模型](#3-数据模型)
4. [Rust 侧算法流程](#4-rust-侧算法流程)
5. [TS 侧编排流程](#5-ts-侧编排流程)
6. [napi-rs 接口契约](#6-napi-rs-接口契约)
7. [编程规范](#7-编程规范)
8. [测试策略](#8-测试策略)
9. [实施顺序](#9-实施顺序)

---

## 1. 技术栈与硬约束

| 层 | 技术 | 版本 | 约束 |
|:--|:--|:--|:--|
| 运行时 | Node.js | ≥24.15.0（当前 24.23.0 LTS） | `node:sqlite` RC，API 冻结；26.13.1 Active LTS 可选 |
| 原生引擎 | Rust + napi-rs | edition 2024, v3 (实际 MSRV 1.94) | `catch_unwind` 所有入口；最新 @napi-rs/cli@3.12.0 |
| 分词 | rust-tiktoken | 5.9.0（2026-12-09） | 缓存键带 `tokenizer_version`；5.7→5.8→5.9 连续修正 |
| ORM | drizzle-orm | `@rc` (rc.6, 2026-11-20) | `./node-sqlite` 导出；ESM-only；drizzle-kit CLI 需 `better-sqlite3` fallback（dev-only） |
| 数据库 | node:sqlite | Node 内置 | WAL 模式，单文件 |
| 宿主 | DSH / PI | 进程内 NAPI 插件 | 不拖垮宿主进程 |
| TypeScript | TS 5.x/6.x | `strict` + `verbatimModuleSyntax` | `moduleResolution: "bundler"` |

### 1.1 强制约束

- **Rust edition = "2024"**：async closures、let chains、gen blocks、RPIT 生命周期自动捕获、`resolver = "3"`
- **MSRV 由依赖决定**：napi-rs v3 要求 ≥1.88，rust-tiktoken 5.9 要求 ≥1.94，实际 MSRV = max(依赖 MSRV)。不在 Cargo.toml 中写死 `rust-version`，避免人为抬高门槛。当前 Rust 稳定版 1.99.1（2026-10-15），完全覆盖。
- **Node.js 双线支持**：最低 24.15.0（`node:sqlite` RC），推荐 24.23.0 LTS；26.13.1 Active LTS 可选但非必须。
- **禁止** Rust 侧持有权威状态（只持有可重建派生缓存）
- **禁止** 模型生成或猜测 ref（ref 由 TS 侧 `SessionStore` 分配）
- **禁止** 并行压缩操作（同一会话的压缩必须串行）
- **禁止** 用 `bytes/4` 估算 token（必须走真实分词器）
- **禁止** `margin` 使用估算值的比例（必须是独立绝对上界）
- **禁止** Rust panic 扩散到 JS（所有 `#[napi]` 入口 `catch_unwind`）
- **禁止** TypeScript barrel files（`index.ts` 重导出）——破坏 tree-shaking，引发循环依赖
- **禁止** `import type` 混用——启用 `verbatimModuleSyntax` 强制显式类型导入

---

## 2. 项目结构

> **结构说明（2026-12-11）**：下图为目标结构示意；实际文件名以仓库为准（例如 `ts-core/plugin-orchestrator.ts`、`ts-core/config.ts`、`ts-core/schema.ts` 为平铺文件，Rust 侧无 `planner/rebase.rs`，`compactor.rs` 为单文件）。实现时以实际文件组织为准，本文不再以结构图作为验收标准。

```
context-clip-ledger/
├── Cargo.toml                  # Rust 工作区根
├── package.json                # npm 包（napi-rs 构建）
├── build.rs                    # napi-build 脚本
├── npm/                        # napi-rs 多平台 npm 包
│   ├── darwin-arm64/
│   ├── darwin-x64/
│   ├── linux-x64-gnu/
│   └── win32-x64-msvc/
├── src/                        # Rust 源码（零客户端依赖）
│   ├── lib.rs                  # #[napi] 入口 + catch_unwind 包装
│   ├── config.rs               # EngineConfig（与 TS CONFIG 镜像）
│   ├── tokenizer.rs            # 分词器模块入口
│   ├── tokenizer/
│   │   ├── cache.rs            # 前缀缓存（LRU + tokenizer_version 键）
│   │   └── encoding.rs         # 编码获取（按模型 ID 查 tiktoken 编码）
│   ├── capacity.rs             # 容量引擎入口
│   ├── capacity/
│   │   ├── window.rs           # 五层窗口解析链（L0–L4）
│   │   ├── density.rs          # 密度校准（CUSUM + 置信区间）
│   │   └── compute.rs          # 联合计算（分词+窗口+密度+幻影）
│   ├── planner.rs              # 规划器入口
│   ├── planner/
│   │   ├── candidate.rs        # 压缩候选评估（keptHasCall + 覆盖区间减法）
│   │   ├── gate.rs             # 完整性闸门（阈值判定 + 迟滞）
│   │   └── rebase.rs           # rebase 规划（合并旧检查点）
│   ├── compactor.rs            # 压缩器入口
│   ├── compactor/
│   │   ├── extractive.rs       # 抽取式兜底压缩器（路径 B）
│   │   └── summary.rs          # 摘要生成（可选便宜模型）
│   └── cache_registry.rs       # 派生缓存统一失效入口
├── ts-core/                    # 共享 TS 层（clip-ledger-core，框架无关）
│   ├── config.ts               # 配置常量（所有魔法数字的权威来源）
│   ├── orchestrator.ts         # PluginOrchestrator（纯函数，不依赖 cordis/pi）
│   ├── compaction-driver.ts    # CompactionDriver（路径 A + 路径 B）
│   ├── session-store.ts        # SessionStore（node:sqlite + drizzle-orm）
│   ├── config-resolver.ts      # ConfigResolver（L0–L4 收集 + 持久化）
│   ├── ref-allocator.ts        # RefAllocator（短 ref 分配 + 校验）
│   ├── prefix-guard.ts         # PrefixGuard（prefix_hash 监控 + 断裂检测）
│   ├── message-normalizer.ts   # 消息归一化（客户端消息 → NormalizedMessage）
│   ├── db/
│   │   ├── schema.ts           # Drizzle schema 定义
│   │   ├── migrations/         # Drizzle 迁移文件
│   │   └── client.ts           # 数据库连接管理
│   └── types.ts                # 共享类型定义（含 NormalizedMessage）
├── ts-dsh/                     # DSH 适配器（clip-ledger-dsh，cordis plugin）
│   ├── index.ts                # apply(ctx: Context) 入口
│   ├── hooks.ts                # ctx.on("beforeLLM") 等钩子桥接
│   ├── tool-registry.ts        # cordis 工具注册
│   └── config-adapter.ts       # DSH 配置 → ConfigResolver 输入
├── ts-pi/                      # PI-agent 适配器（clip-ledger-pi，pi extension）
│   ├── index.ts                # ExtensionFactory.activate(ctx) 入口
│   ├── hooks.ts                # pi.on("context") 等钩子桥接
│   ├── tool-registry.ts        # pi.registerTool() 工具注册
│   └── config-adapter.ts       # PI 配置 → ConfigResolver 输入
├── __test__/                   # napi-rs v3 默认测试目录
│   └── index.spec.ts           # 原生模块加载测试
├── test/                       # 扩展测试
│   ├── rust/                   # Rust 单元测试（#[cfg(test)]）
│   ├── ts-core/                # 共享层单元测试（vitest）
│   ├── ts-dsh/                 # DSH 适配器测试
│   ├── ts-pi/                  # PI 适配器测试
│   └── integration/            # 集成测试（TS 调 Rust）
├── docs/
│   ├── ContextClipLedger设计文档.md
│   └── ContextClipLedger技术实现文档.md  # 本文档
└── scripts/
    ├── context-simulation.ts   # 上下文模拟器（验证阈值设计）
    └── generate-message-flow.ts # 消息流生成器（验证 ref 规则）
```

### 2.1 配置模块（ts-core/config.ts + src/config.rs）

所有常量与可调参数集中管理，禁止散落硬编码。Rust 和 TS 各维护一份镜像配置，TS 侧为权威默认值，Rust 侧在 `new()` 时从 TS 传入覆盖。

> **注意（2026-12-11）**：下面的 `CONFIG` 是**默认配置示例**，用于展示字段与结构，不是设计规范；数值可在配置中调整，参数关系与不变量见规格文档。本文后续不再重复数值解释。
> **语义映射**：`thresholds.compact` = compactAt（compact 触发线；触发后压到 tail，保留保护区）；`thresholds.clip` = ceiling（clip 目标上限、rebase 底座阈值）；`thresholds.rebase` / `force` / `reject` 为可选安全/诊断线，不作为主触发。
> 下列 absolute/percent 数值可能仍是旧语义示例；迁移时只以参数角色（baseMark/compactAt/ceiling）为准。

```typescript
// ts-core/config.ts

/** 阈值定义——同时支持绝对数值和百分比。
 *  运行时取 min(absolute, effectiveWindow × percent%) 作为生效值。
 *  设 absolute=0 表示只用百分比，设 percent=0 表示只用绝对数值。 */
export interface Threshold {
  /** 绝对数值（tokens），0 表示不启用 */
  absolute: number;
  /** 百分比（% of effectiveWindow），0 表示不启用 */
  percent: number;
}

/** 将 Threshold 解析为绝对 token 数 */
export function resolveThreshold(t: Threshold, effectiveWindow: number): number {
  const byPercent = t.percent > 0
    ? Math.floor(effectiveWindow * t.percent / 100)
    : Infinity;
  const byAbsolute = t.absolute > 0 ? t.absolute : Infinity;
  return Math.min(byAbsolute, byPercent);
}

/** 运行时配置——所有阈值已预解析为绝对数值，代码中直接读数字，不再调 resolve。 */
export interface ResolvedConfig {
  thresholds: {
    compact: number;
    clip: number;
    rebase: number;
    force: number;
    reject: number;
  };
  hysteresis: {
    compact: number;
    clip: number;
    rebase: number;
  };
  cache: typeof CONFIG.cache;
  tokenizer: typeof CONFIG.tokenizer;
  stall: typeof CONFIG.stall;
  protection: typeof CONFIG.protection;
  density: typeof CONFIG.density;
  compaction: typeof CONFIG.compaction;
  content: typeof CONFIG.content;
  timeout: typeof CONFIG.timeout;
  memory: typeof CONFIG.memory;
  style: typeof CONFIG.style;
}

/** 一次性解析：effectiveWindow 传入，返回所有阈值已归一的 ResolvedConfig。
 *  调用方（PluginOrchestrator 初始化时）只调一次，后续全用 resolved。 */
export function resolveConfig(effectiveWindow: number): ResolvedConfig {
  const T = CONFIG.thresholds;
  const H = CONFIG.hysteresis;
  return {
    thresholds: {
      compact: resolveThreshold(T.compact, effectiveWindow),
      clip:    resolveThreshold(T.clip, effectiveWindow),
      rebase:  resolveThreshold(T.rebase, effectiveWindow),
      force:   resolveThreshold(T.force, effectiveWindow),
      reject:  resolveThreshold(T.reject, effectiveWindow),
    },
    hysteresis: {
      compact: resolveThreshold(H.compact, effectiveWindow),
      clip:    resolveThreshold(H.clip, effectiveWindow),
      rebase:  resolveThreshold(H.rebase, effectiveWindow),
    },
    cache: CONFIG.cache,
    tokenizer: CONFIG.tokenizer,
    stall: CONFIG.stall,
    protection: CONFIG.protection,
    density: CONFIG.density,
    compaction: CONFIG.compaction,
    content: CONFIG.content,
    timeout: CONFIG.timeout,
    memory: CONFIG.memory,
    style: CONFIG.style,
  };
}

export const CONFIG = {
  // === 窗口阈值 ===
  // 每个阈值同时支持绝对数值（tokens）和百分比（% of effectiveWindow）。
  // 百分比在运行时按 effectiveWindow 解析为绝对数值，取两者中先触及者。
  // 默认值基于设计文档 §10 的 1M 窗口模拟数据推算。
  thresholds: {
    /** compact 触发线 K：Total > K 时压 [frontier, Total − T]
     *  绝对: 默认示例值（实际以 CONFIG 为准）
     *  百分比: 占 effectiveWindow 的比例 */
    compact: {
      absolute: 400_000,
      percent: 40,
    },
    /** ceiling H：clip 目标上限、rebase 底座阈值（Floor = S+C+T >= H 时 rebase）
     *  绝对: 默认示例值（实际以 CONFIG 为准）
     *  百分比: 占 effectiveWindow 的比例 */
    clip: {
      absolute: 600_000,
      percent: 60,
    },
    /** 可选：Total 的安全上限（诊断/保底，不作为主触发）
     *  绝对: 默认示例值（实际以 CONFIG 为准）
     *  百分比: 占 effectiveWindow 的比例 */
    rebase: {
      absolute: 780_000,
      percent: 78,
    },
    /** 路径 B 软锚点——触及后可提前强制压缩
     *  绝对: 默认示例值（实际以 CONFIG 为准）
     *  百分比: 占 effectiveWindow 的比例 */
    force: {
      absolute: 850_000,
      percent: 85,
    },
    /** 可选拒绝线（诊断用）——实际拒绝由输出预算硬不变量推导
     *  绝对: 默认示例值（实际以 CONFIG 为准）
     *  百分比: 占 effectiveWindow 的比例 */
    reject: {
      absolute: 950_000,
      percent: 95,
    },
  },

  // === 迟滞（低于 阈值+迟滞 才退出当前状态） ===
  // 同样支持绝对数值和百分比。百分比基于 effectiveWindow。
  hysteresis: {
    compact: { absolute: 20_000, percent: 2 },
    clip:    { absolute: 30_000, percent: 3 },
    rebase:  { absolute: 40_000, percent: 4 },
  },

  // === 前缀分词缓存 ===
  cache: {
    /** 最大缓存会话数 */
    maxSessions: 64,
    /** 最大缓存条目数 */
    maxEntries: 4096,
    /** 最大缓存内存（MB），优先级高于条目数 */
    maxMemoryMb: 256,
  },

  // === 分词器 ===
  tokenizer: {
    /** 当前使用的 tiktoken 版本，升级时强制重算缓存 */
    version: "5.9.0",
  },

  // === 停滞检测 ===
  stall: {
    /** 滑动窗口大小（轮次） */
    windowSize: 5,
    /** token 变化阈值——窗口内变化低于此值视为停滞 */
    tokenDelta: 5_000,
  },

  // === 保护区 ===
  protection: {
    /** 最近 N 轮不参与压缩 */
    recentRounds: 3,
    /** 输出预算下限——低于此值先强制压缩再发送 */
    visibleOutputFloor: 1_000,
  },

  // === 密度校准 ===
  density: {
    /** 保留的最大样本数 */
    maxSamples: 500,
    /** CUSUM 检测阈值——累计偏差超过此比例触发系数更新 */
    cusumThreshold: 0.05,
    /** 初始密度系数（chars/token） */
    initialCoefficients: {
      zh: 1.9,
      en: 4.0,
      code: 3.0,
      mixed: 2.8,
    },
  },

  // === 压缩参数 ===
  compaction: {
    /** 检查点粒度：每 N 原始 token 切 1 个检查点 */
    granularity: 50_000,
    /** 单次 ctx_clip 最大覆盖轮数 */
    maxClipRounds: 13,
    // maxCheckpoints / minCompressibleTokens 已删除：rebase 只由 Floor = S+C+T >= ceiling 触发
  },

  // === 内容存储 ===
  content: {
    /** 超过此字节数的内容存文件，SQLite 只存路径 */
    fileThreshold: 4_096,
  },

  // === 超时 ===
  timeout: {
    /** 取消协议——AbortSignal 触发后 Rust 任务停止时限 */
    cancelMs: 200,
    /** 抽取式压缩时限（100 条消息区间） */
    extractiveMs: 50,
  },

  // === 内存 ===
  memory: {
    /** Rust 侧内存硬上限（MB） */
    hardLimitMb: 512,
    /** 安全系数——24h 运行中不超过 hardLimit × ratio */
    safetyRatio: 1.2,
  },

  // === 代码规范 ===
  style: {
    /** 单文件最大行数（不含测试/derive/getter） */
    maxFileLines: 300,
    /** 适配器文件最大行数 */
    maxAdapterLines: 150,
  },
} as const;

// 类型导出——让其他模块可以引用具体值类型
export type Config = typeof CONFIG;
```

**Rust 侧镜像**（`src/config.rs`）：

```rust
/// 引擎配置——由 TS 侧在 new() 时传入。
/// 所有阈值/迟滞已是预解析的绝对数值，Rust 侧不再做百分比转换。
#[derive(Debug, Clone)]
pub struct EngineConfig {
    // 窗口阈值（已解析为绝对 token 数）
    pub compact_threshold: u64,
    pub clip_threshold: u64,
    pub rebase_threshold: u64,
    pub force_threshold: u64,
    pub reject_threshold: u64,
    // 迟滞（已解析为绝对 token 数）
    pub compact_hyst: u64,
    pub clip_hyst: u64,
    pub rebase_hyst: u64,
    // 缓存
    pub max_cache_sessions: u32,
    pub max_cache_entries: u32,
    pub max_cache_memory_mb: u32,
    // 分词器
    pub tokenizer_version: String,
    // 停滞检测
    pub stall_window_size: u32,
    pub stall_token_delta: u64,
    // 保护区
    pub protected_recent_rounds: u32,
    pub visible_output_floor: u64,
    // 密度校准
    pub density_max_samples: u32,
    pub density_cusum_threshold: f64,
    pub density_initial_zh: f64,
    pub density_initial_en: f64,
    pub density_initial_code: f64,
    pub density_initial_mixed: f64,
    // 压缩参数
    pub cp_granularity: u64,
    pub max_checkpoints: u32,
    pub min_compressible_tokens: u64,
    pub max_clip_rounds: u32,
    // 超时
    pub cancel_timeout_ms: u64,
    pub extractive_timeout_ms: u64,
    // 内存
    pub memory_hard_limit_mb: u64,
    pub memory_safety_ratio: f64,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            compact_threshold: 400_000,
            clip_threshold: 600_000,
            rebase_threshold: 780_000,
            force_threshold: 850_000,
            reject_threshold: 950_000,
            compact_hyst: 20_000,
            clip_hyst: 30_000,
            rebase_hyst: 40_000,
            max_cache_sessions: 64,
            max_cache_entries: 4096,
            max_cache_memory_mb: 256,
            tokenizer_version: "5.9.0".into(),
            stall_window_size: 5,
            stall_token_delta: 5_000,
            protected_recent_rounds: 3,
            visible_output_floor: 1_000,
            density_max_samples: 500,
            density_cusum_threshold: 0.05,
            density_initial_zh: 1.9,
            density_initial_en: 4.0,
            density_initial_code: 3.0,
            density_initial_mixed: 2.8,
            cp_granularity: 50_000,
            max_checkpoints: 50,
            min_compressible_tokens: 100_000,
            max_clip_rounds: 13,
            cancel_timeout_ms: 200,
            extractive_timeout_ms: 50,
            memory_hard_limit_mb: 512,
            memory_safety_ratio: 1.2,
        }
    }
}
```

**配置流向**：

```
CONFIG（声明式，absolute + percent 双格式）
    │
    │  resolveConfig(effectiveWindow)  ← 只调一次，初始化时
    │
    ▼
ResolvedConfig（所有阈值已是纯数字）
    │
    ├─→ new ClipLedger(resolved) → Rust EngineConfig
    │       · 传入的已是绝对数值，Rust 侧不再做百分比解析
    │
    ├─→ SessionStore、CompactionDriver 等模块 import resolved
    │       · 代码中直接读 resolved.thresholds.compact，干净无杂音
    │
    └─→ L3 会话级覆盖：sessions.config_json 覆盖后重新 resolveConfig()
```

**规则**：
- 所有魔法数字必须出自 `CONFIG`，grep 不到 `CONFIG.` 引用的数字视为违规
- TS 侧 `CONFIG` 是 `as const`，类型安全 + 不可变
- **初始化时一次性 `resolveConfig(effectiveWindow)`，运行时全用 `ResolvedConfig`，禁止在业务代码中调 `resolveThreshold()`**
- Rust 侧 `EngineConfig` 在 `new()` 时一次性传入，运行期不可变
- 会话级覆盖（L3）只覆盖白名单字段（窗口、阈值），不覆盖引擎参数（缓存、超时）
- 新增常量时 TS 和 Rust 双端同步，默认值一致

---

## 3. 数据模型

### 3.1 核心类型（Rust 侧）

```rust
// === 分词与缓存 ===

/// 分词器版本化缓存键
struct CacheKey {
    session_id: String,        // 会话 ID
    prefix_hash: u64,          // 前缀字节级哈希（xxhash）
    tokenizer_version: String, // "5.9.0"
}

/// 前缀缓存条目
struct PrefixCacheEntry {
    tokens: Vec<u32>,          // 已缓存的 token 序列
    tail_offset: usize,        // 下次增量分词的起始字节偏移
    last_access: Instant,      // LRU 驱逐用
}

/// 分词结果
struct TokenizeResult {
    tokens: Vec<u32>,          // 完整 token 序列
    token_count: usize,        // token 总数
    cache_hit: bool,           // 是否命中前缀缓存
    tail_tokens: usize,        // 增量分词数（未命中时 = token_count）
}

// === 容量计算 ===

/// 五层配置来源
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ConfigSource {
    L0Global,      // 全局默认
    L1ModelFamily, // 模型族（如 deepseek）
    L2ModelId,     // 模型 ID（如 deepseek-chat）
    L3Session,     // 会话级覆盖
    L4Runtime,     // 运行时修正
}

/// 带来源标记的配置字段
struct Sourced<T> {
    value: T,
    source: ConfigSource,
}

/// 解析后的窗口配置
struct ResolvedWindow {
    native_window: Sourced<usize>,     // 模型原生窗口（如 131072）
    effective_window: Sourced<usize>,  // 有效窗口（扣除系统保留）
    model_max_output: Sourced<usize>,  // 模型最大输出
    reasoning_reserve: Sourced<usize>, // 推理预留（非推理模型 = 0）
}

/// 密度系数（按内容类型）
struct DensityCoefficients {
    zh: f64,      // 中文：chars/token ≈ 1.6–2.2
    en: f64,      // 英文：chars/token ≈ 3.5–4.5
    code: f64,    // 代码：chars/token ≈ 2.5–3.5
    mixed: f64,   // 混合：加权平均
}

/// 估算误差（带符号）
struct EstimateError {
    signed_pct: f64,  // 正=高估(over), 负=低估(under)
    absolute_pct: f64, // 绝对误差百分比
    direction: ErrorDirection,
}

enum ErrorDirection {
    Over,   // 高估：成本/质量告警
    Under,  // 低估：安全告警（可能溢出）
    Within, // 在容差内
}

/// 容量联合计算结果（一次调用返回，保证一致性）
struct CapacityResult {
    tokenize: TokenizeResult,
    window: ResolvedWindow,
    density: DensityCoefficients,
    estimated_input: usize,       // 估算输入 token 数
    phantom_tokens: usize,        // 幻影 token（工具定义等不可见消耗）
    max_tokens: usize,            // 建议 max_tokens
    estimate_error: EstimateError,
    stall_detected: bool,         // 是否检测到停滞
    stall_rounds: usize,          // 停滞持续轮数
}

// === 压缩规划 ===

/// 压缩候选评估结果
struct CompactionCandidate {
    range: MessageRange,          // 候选压缩区间
    current_tokens: usize,        // 当前占用 token
    estimated_saved: usize,       // 预计节省 token
    kept_has_call: bool,          // 是否包含活跃工具调用
    risk_level: RiskLevel,
}

enum RiskLevel {
    Safe,       // 纯文本，无工具调用
    Caution,    // 含已完成的工具调用
    Dangerous,  // 含活跃工具调用（不能压缩）
}

/// 消息区间
struct MessageRange {
    start_seq: u64,    // 起始消息序号
    end_seq: u64,      // 结束消息序号（含）
}

/// 完整性闸门判定结果
struct GateDecision {
    action: GateAction,
    reason: String,
    candidate: Option<CompactionCandidate>,
}

enum GateAction {
    Pass,            // 无需操作
    NudgeCompact,    // 建议模型执行 ctx_compact
    NudgeClip,       // 建议模型执行 ctx_clip
    NudgeRebase,     // 建议模型执行 ctx_rebase
    ForceClip,       // 路径 B：插件强制压缩（原 ForceCompact）
    ForceRebase,     // 路径 B：插件强制合并（原 plan_rebase）
    Reject,          // 硬不变量无法满足，拒绝发送
}

/// 压缩计划
struct CompactionPlan {
    action: GateAction,
    ranges: Vec<MessageRange>,    // 要压缩的区间列表
    estimated_saved: usize,       // 预计节省 token
    post_compaction_est: usize,   // 压缩后估算输入
    new_checkpoint_ref: String,   // 新检查点 ref（如 "c3"）
}

// === 停滞检测 ===

/// 停滞检测器状态
struct StallDetector {
    window_size: usize,           // 滑动窗口大小（默认 5 轮）
    history: VecDeque<usize>,     // 最近 N 轮的 estimated_input
    threshold: usize,             // 停滞阈值（如 5000 tokens 变化）
    consecutive_stall: usize,     // 连续停滞轮数
}
```

### 3.2 核心类型（TS 侧）

```typescript
// === 会话存储 ===

interface SessionRecord {
  id: string;                    // UUID
  model_id: string;              // 模型 ID
  created_at: Date;
  updated_at: Date;
  config_json: string;           // JSON 序列化的会话配置
}

interface MessageRecord {
  id: number;                    // 自增主键
  session_id: string;
  seq: number;                   // 消息序号（全局递增）
  ref: string;                   // 短 ref（m42/c3/seg2/R1），插件分配
  source_message_id: string;     // DSH/PI 原始消息 ID（稳定关联）
  role: "user" | "assistant" | "system" | "tool";
  content: string | null;        // 文本内容（大内容存文件）
  content_file: string | null;   // 大内容文件路径
  tool_calls_json: string | null; // JSON 序列化的工具调用
  tool_call_id: string | null;   // 工具调用 ID（tool 角色）
  token_count: number | null;    // 实际 token 数（已知时）
  status: MessageStatus;         // 消息状态
  created_at: Date;
}

type MessageStatus = "active" | "archived";  // 检查点状态另用 "active" | "superseded"

// === 消息归一化（多客户端适配） ===

/** 客户端无关的统一消息格式。适配器负责将 DSH/PI 消息转为此格式。 */
interface NormalizedMessage {
  sourceMessageId: string;       // DSH/PI 原始消息 ID
  role: "user" | "assistant" | "system" | "tool";
  content: string | null;
  toolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  toolCallId?: string;           // tool 角色时关联的调用 ID
  tokenCount?: number;           // 已知 token 数（可选）
}

/** 适配器接口——每个客户端实现此接口 */
interface ClientAdapter {
  /** 客户端标识 */
  readonly clientType: "dsh" | "pi";
  /** 将客户端消息转为统一格式 */
  normalizeMessage(raw: unknown): NormalizedMessage;
  /** 注册工具到客户端 */
  registerTool(schema: ToolSchema): void;
  /** 收集客户端配置 */
  collectConfig(): Record<string, unknown>;
}

interface CheckpointRecord {
  id: number;
  session_id: string;
  ref: string;                   // 检查点 ref（如 "c1"）
  message_ref: string;           // 指向 messages.ref，摘要内容存那里
  covered_start_seq: number;     // 覆盖起始 seq
  covered_end_seq: number;       // 覆盖结束 seq
  parent_ref: string | null;     // 父检查点 ref（DAG）
  status: "active" | "superseded";
  created_at: Date;
}

interface UsageSample {
  id: number;
  session_id: string;
  round: number;
  estimated_input: number;       // 估算输入 token
  actual_prompt_tokens: number;  // API 返回的 prompt_tokens
  actual_output_tokens: number;  // API 返回的 completion_tokens
  content_type: ContentType;     // 本轮主要内容类型
  created_at: Date;
}

type ContentType = "zh" | "en" | "code" | "mixed";

// === 编排 ===

interface BeforeLLMContext {
  session_id: string;
  model_id: string;
  messages: Message[];           // 当前上下文消息
  tools?: Tool[];                // 工具定义
  requested_max_tokens?: number; // 用户/上游请求的 max_tokens
}

interface AfterLLMContext {
  session_id: string;
  model_id: string;
  response: LLMResponse;
  usage: UsageInfo;
}

interface LLMResponse {
  content: string;
  tool_calls?: ToolCall[];
}

interface UsageInfo {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

interface ToolResultContext {
  session_id: string;
  tool_call_id: string;
  tool_name: string;
  result: unknown;
}

// === 压缩驱动 ===

interface NudgePayload {
  type: "compact" | "clip" | "rebase";
  urgency: "low" | "medium" | "high" | "critical";
  estimated_input: number;
  effective_window: number;
  threshold: number;
  suggested_range?: { start_seq: number; end_seq: number };
  available_refs?: string[];     // 可用的检查点 ref 列表
  segments?: Array<{ ref: string; start_ref: string; end_ref: string; tokens: number }>;
}

interface ClipPlan {
  session_id: string;
  round: number;
  range: { start_ref: string; end_ref: string };
  segments: Array<{ ref: string; start_ref: string; end_ref: string; tokens: number }>;
}

interface ForceCompactionResult {
  success: boolean;
  action: "compact" | "clip" | "rebase" | "none";
  new_checkpoint_ref?: string;
  tokens_saved: number;
  post_est: number;
  error?: string;
}

// === 前缀守卫 ===

interface PrefixGuardState {
  last_hash: string;             // 上轮 prefix_hash（hex）
  stable_prefix_len: number;     // 稳定前缀字节数
  fracture_count: number;        // 断裂次数
  last_fracture_at?: number;     // 上次断裂位置（字节偏移）
}
```

### 3.3 数据库 Schema（Drizzle）

```typescript
// ts/db/schema.ts
import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  modelId: text("model_id").notNull(),
  configJson: text("config_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id").notNull().references(() => sessions.id),
  seq: integer("seq").notNull(),
  ref: text("ref").notNull(),
  sourceMessageId: text("source_message_id").notNull(),
  role: text("role").notNull(),
  content: text("content"),
  contentFile: text("content_file"),
  toolCallsJson: text("tool_calls_json"),
  toolCallId: text("tool_call_id"),
  tokenCount: integer("token_count"),
  status: text("status").notNull().default("active"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const checkpoints = sqliteTable("checkpoints", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id").notNull().references(() => sessions.id),
  ref: text("ref").notNull(),
  messageRef: text("message_ref").notNull(),
  coveredStartSeq: integer("covered_start_seq").notNull(),
  coveredEndSeq: integer("covered_end_seq").notNull(),
  parentRef: text("parent_ref"),
  status: text("status").notNull().default("active"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const usageSamples = sqliteTable("usage_samples", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id").notNull().references(() => sessions.id),
  round: integer("round").notNull(),
  estimatedInput: integer("estimated_input").notNull(),
  actualPromptTokens: integer("actual_prompt_tokens"),
  actualOutputTokens: integer("actual_output_tokens"),
  contentType: text("content_type").notNull().default("mixed"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

// 索引
export const messagesSessionSeqIdx = sqliteIndex("idx_messages_session_seq")
  .on(messages, [messages.sessionId, messages.seq]);
export const messagesRefIdx = sqliteIndex("idx_messages_ref")
  .on(messages, [messages.sessionId, messages.ref]);
export const checkpointsSessionRefIdx = sqliteIndex("idx_checkpoints_session_ref")
  .on(checkpoints, [checkpoints.sessionId, checkpoints.ref]);
```

### 3.3a 消息关联设计：ClipLedger ↔ DSH/PI

ClipLedger 的消息表是**独立账本**，不与 DSH/PI 的消息存储耦合。关联通过 `source_message_id` + 适配器桥接实现。

```
DSH SessionMessage                PI SessionMessageEntry
│   id: "msg_dsh_abc123"          │   id: "entry_pi_xyz789"
│   role: "user"                  │   type: "message"
│   content: "..."                │   message: { role, content }
└──────────┬──────────────────────┴──────────┬──────────
           │                                  │
     ┌─────┴─────┐                      ┌─────┴─────┐
     │ dshAdapter │                      │ piAdapter  │
     │ normalize  │                      │ normalize  │
     └─────┬─────┘                      └─────┬─────┘
           │                                  │
           └────────────┬─────────────────────┘
                        │
              ┌─────────┴─────────┐
              │  message-normalizer │
              │  (ts-core)          │
              └─────────┬─────────┘
                        │
              ┌─────────┴─────────┐
              │  messages 表        │
              │  source_message_id  │ ← 存 DSH/PI 原始 ID
              │  seq (自增)         │ ← ClipLedger 内部序号
              │  ref (m42/c3/seg2/R1)│ ← 压缩操作引用
              └────────────────────┘
```

**关联规则**：

| 场景 | 如何关联 |
|------|---------|
| 消息首次记录 | 适配器提取 `raw.id` → `source_message_id`，`message-normalizer` 分配 `seq` + `ref` |
| 压缩时定位消息 | `checkpoints.covered_start_seq` → 查 `messages` 表 → 得到 `source_message_id` 列表 |
| 去重 | `onBeforeLLM` 中按 `source_message_id` 查重，已存在则跳过（幂等） |
| 归档通知宿主 | 压缩后，按 `source_message_id` 列表通知适配器："这些消息已被检查点覆盖" |
| 跨客户端迁移 | `source_message_id` 保留原始来源，换客户端时重新归一化但 seq 不变 |

**为什么不用 seq 直接做位置关联**：
- DSH/PI 的消息列表可能因重连、重试、编辑等操作发生变化
- `source_message_id` 是稳定标识，不受位置变化影响
- 去重依赖稳定 ID，而非位置猜测

**索引补充**：

```typescript
export const messagesSourceIdIdx = sqliteIndex("idx_messages_source_id")
  .on(messages, [messages.sessionId, messages.sourceMessageId]);
```

---

## 4. Rust 侧算法流程

### 4.1 分词与前缀缓存

```
tokenize(session_id, prefix_hash, text) → TokenizeResult

1. 构造 CacheKey(session_id, prefix_hash, TOKENIZER_VERSION)
2. 查 LRU 缓存：
   a. 命中 → 取 cached.tokens, tail_offset
      - 对 text[tail_offset..] 增量分词 → tail_tokens
      - 返回 cached.tokens + tail_tokens, cache_hit=true
   b. 未命中 → 全量分词 text → tokens
      - 写入缓存（可能触发 LRU 驱逐）
      - 返回 tokens, cache_hit=false
3. 更新 last_access
4. 若驱逐发生 → tracing::info!(evicted_sessions, evicted_entries)
```

**LRU 硬上限**：64 session × 4096 条目。驱逐策略：最久未访问优先。

**tokenizer_version 参与键的原因**：rust-tiktoken 3.6→3.8→5.0 修正了 token ID 映射，5.7→5.8→5.9 连续修正。升级后旧缓存必须失效重算，否则 token 计数错误。当前最新稳定版 5.9.0（2026-12-09）。

### 4.2 容量联合计算

```
capacity_compute(session_id, model_id, messages, tools_schema, config_overrides) → CapacityResult

1. 窗口解析：
   a. L0 全局默认 → native_window=131072, effective_window=127072
   b. L1 模型族 → 查 MODEL_FAMILY_TABLE[family]
   c. L2 模型 ID → 查 MODEL_ID_TABLE[model_id]
   d. L3 会话覆盖 → config_overrides（最高优先级）
   e. L4 运行时修正 → 暂不启用，预留
   每字段记录 source

2. 前缀哈希：
   - 取 messages[0..stable_prefix_len] 的字节级 xxhash
   - stable_prefix_len 由 TS 侧 PrefixGuard 提供

3. 分词：
   - 拼接 messages 为文本（含角色标记）
   - 调 tokenize(session_id, prefix_hash, text)

4. 密度校准：
   - 查当前 density 系数（按 model_id）
   - 若有新 usage 样本 → 更新 CUSUM 检测器
   - 若 CUSUM 触发 → 调整系数 + tracing::warn!

5. 幻影计算：
   - tools_schema 的 token 开销（一次性）
   - 系统提示的 token 开销（固定）
   - 消息格式开销（每条 ~4 tokens）

6. 估算输入：
   estimated_input = tokenize.token_count + phantom_tokens
   按 density 系数校准（zh 消息用 zh 系数，以此类推）

7. 输出预算：
   max_tokens = clamp(
     requested_max_tokens,
     VISIBLE_OUTPUT_FLOOR,  // 默认 1024
     min(
       effective_window - estimated_input - reasoning_reserve,
       model_max_output
     )
   )

8. 停滞检测：
   - 推入 estimated_input 到滑动窗口
   - 若连续 N 轮变化 < STALL_THRESHOLD → stall_detected=true

9. 估算误差：
   - 若有 actual_prompt_tokens → 计算 signed_pct
   - 更新误差滑动平均
```

**关键约束**：所有消费者（nudge 注入、路径 B 判定、max_tokens 钳制）必须读**同一个 `CapacityResult`**，避免 billion-context 的"钳制用 nativeWindow、preflight 用 effectiveWindow"分裂。

### 4.3 压缩候选评估

```
evaluate_candidates(session_id, messages, checkpoints, capacity) → Vec<CompactionCandidate>

1. 遍历消息列表，按以下规则分段：
   a. 已被活跃检查点覆盖的消息 → 跳过（已压缩）
   b. 纯文本连续段 → 候选区间
   c. 含工具调用的段 → 检查 keptHasCall：
      - 工具调用已被后续结果消费 → 可压缩
      - 工具调用尚未完成 → 不可压缩（keptHasCall=true）
   d. 图片消息 → 保留引用 + 描述，不钉死整轮

2. 对每个候选区间：
   - 计算 current_tokens（该区间 token 数）
   - 估算压缩后 token 数（按压缩比：纯文本 ~15%，代码 ~30%，混合 ~20%）
   - estimated_saved = current_tokens - compressed_tokens
   - 判定 risk_level

3. 按 estimated_saved 降序排列
```

### 4.4 完整性闸门判定

```
gate_check(capacity, session) → GateDecision

输入：S（system+tools）、C（检查点）、R（raw）、T（保护区）
输出：GateDecision（action + 原因）

  total = S + C + R + T
  floor = S + C + T        // 不可压缩底座（含保护区）

硬不变量（优先于一切阈值）：
  fits = total + max_tokens + reasoning_reserve <= effective_window

判定顺序：
  0. if !fits:
       if !force_attempted_this_turn: → ForceSoft（路径 B，保留 T）
       else if !emergency_attempted:   → EmergencyClear（保留 S+当前 user+T，插检索提示）
       else:                           → Reject
  1. if floor >= ceiling:
       → NudgeRebase          // 不可压缩底座触顶，clip 已无法压到 ceiling 以下
  2. if total > compactAt && compacted_at_epoch < rebase_epoch:
       → NudgeCompact         // 每 epoch 一次，范围 [max(baseMark, chainEnd), total − T]
  3. if floor < ceiling && total - last_clip_total >= compaction.minGrowth:
       → NudgeClip            // 范围 [max(baseMark, chainEnd), total − T]，可产多个 c
  4. else:
       → Pass

迟滞：
  - NudgeClip 在 floor >= ceiling 时退出（转 rebase）
  - NudgeRebase 后 floor 应远低于 ceiling；如需迟滞用 hysteresis.recover_rebase
```

### 4.5 抽取式兜底压缩器（路径 B）

```
extractive_compact(messages, candidate, capacity) → CompactionPlan

输入：消息列表 + 选中的 CompactionCandidate + CapacityResult
输出：CompactionPlan（含 new_checkpoint_ref）

算法（五阶段规则抽取式）：

阶段 1 — 角色识别：
  - 标记每条消息的角色（user/assistant/system/tool）
  - 标记消息边界（一轮 = user + assistant + tool_results）

阶段 2 — 关键句抽取：
  - 用户消息：保留完整（用户意图不可丢失）
  - assistant 消息：抽取结论句 + 决策句 + 代码块签名
    · 结论句：以"结论"/"总结"/"因此"/"所以"开头的句子
    · 决策句：含"选择"/"决定"/"采用"/"方案"的句子
    · 代码块：保留 ``` 块的第一行（语言+签名）和最后一行
  - tool 消息：保留 tool_name + 结果摘要（前 200 字符）
  - system 消息：丢弃（已在稳定前缀中）

阶段 3 — 去重合并：
  - 相邻同角色消息合并
  - 重复结论去重（相似度 > 0.8 的句子只保留一条）

阶段 4 — 结构化输出：
  - 按轮次组织：`## 第 N 轮\n- 用户: ...\n- 助手: ...\n- 工具: ...`
  - 每轮不超过 3 行

阶段 5 — 截断：
  - 若输出仍超预算 → 优先保留最近 N 轮完整，旧轮只保留用户消息
  - 最终截断到 target_tokens

返回 CompactionPlan：
  - action = ForceClip（路径B）
  - ranges = [candidate.range]
  - estimated_saved = candidate.current_tokens - compressed_tokens
  - post_compaction_est = capacity.estimated_input - estimated_saved
  - new_checkpoint_ref = ""（由 TS 侧分配）
```

### 4.6 Rebase 规划

```
force_rebase(checkpoints, capacity) → CompactionPlan   // 仅路径B兜底；路径A由模型 ctx_rebase 提供 segments

输入：所有活跃检查点 + CapacityResult
输出：CompactionPlan（合并旧检查点）

算法：
1. 取所有 status=active 的检查点，按 covered_start_seq 排序
2. 从最旧的检查点开始，合并连续检查点：
   - 合并条件：covered_end_seq 连续且无间隙
   - 合并后摘要 = 拼接各检查点摘要（去重）
3. 生成新检查点：
   - covered_start_seq = 最旧检查点的 start
   - covered_end_seq = 最新检查点的 end
   - summary_text = 合并摘要
   - parent_ref = 被合并检查点的 ref 列表
4. 旧检查点标记为 superseded
5. 返回 CompactionPlan（action=ForceRebase）
```

---

## 5. TS 侧编排流程

> **多客户端说明**：以下流程描述共享层（ts-core）逻辑。适配器（ts-dsh / ts-pi）负责将客户端事件桥接到这些函数，并将客户端消息归一化为 `NormalizedMessage`。共享层不感知 DSH 还是 PI。

### 5.1 onBeforeLLM

```
onBeforeLLM(ctx: BeforeLLMContext) → ModifiedContext

1. 加载/创建会话：
   session = await sessionStore.getOrCreate(ctx.session_id, ctx.model_id)

2. 前缀守卫检查：
   prefix_hash = prefixGuard.computeHash(ctx.messages, stable_prefix_len)
   if prefix_hash != prefixGuard.last_hash:
     fracture = prefixGuard.detectFracture(ctx.messages)
     native.invalidate(session.id, "Prefix")
     log.warn("前缀断裂", { fracture })

3. 容量联合计算：
   capacity = native.capacityCompute(
     session.id,
     ctx.model_id,
     ctx.messages,
     ctx.tools,
     session.config
   )

4. 闸门判定：
   decision = native.gateCheck(capacity, session.checkpoints)

5. 按 decision.action 分支：

   a. Pass → 直接发送（可能注入轻量上下文提示）

   b. NudgeCompact / NudgeClip / NudgeRebase：
      - 构造 NudgePayload
      - NudgeClip：先调 `planClipSegments()` 计算分段/预分配 ref，写入 pending plan，再把 segments 附在 NudgePayload 中
      - 注入到 messages 末尾（动态尾部，不影响前缀缓存）
      - 记录 nudge 轮次（用于后续检测"模型忽略 nudge"）

   c. ForceClip：
      - 调 compactionDriver.forceCompact(session, capacity)
      - 成功后更新 messages（替换压缩区间为检查点引用）
      - 重新计算 capacity
      - 若仍超 FORCE_THRESHOLD → 降 max_tokens
      - 若仍超 REJECT_THRESHOLD → 拒绝发送

   d. Reject：
      - 返回错误给上游（上下文过大，无法压缩）

6. 钳制 max_tokens：
   ctx.requested_max_tokens = capacity.max_tokens

7. 返回修改后的 ctx
```

### 5.2 onAfterLLM

```
onAfterLLM(ctx: AfterLLMContext) → void

1. 记录 usage 样本：
   await sessionStore.insertUsage({
     session_id: ctx.session_id,
     round: currentRound,
     estimated_input: lastCapacity.estimated_input,
     actual_prompt_tokens: ctx.usage.prompt_tokens,
     actual_output_tokens: ctx.usage.completion_tokens,
     content_type: detectContentType(ctx.response),
   })

2. 更新密度校准：
   native.updateDensity(
     ctx.session_id,
     ctx.usage.prompt_tokens,  // 真实 token 数
     lastCapacity.estimated_input,  // 估算值
     detectContentType(ctx.response)
   )

3. 检测 fork：
   if ctx.response 含 ctx_clip / ctx_compact / ctx_rebase 调用:
     → 不在此处理，由 onToolResult 处理

4. 检测前缀断裂：
   if ctx.usage.prompt_tokens 与 estimated_input 偏差 > 30%:
     → 可能前缀断裂，标记待验证
```

### 5.3 onToolResult

```
onToolResult(ctx: ToolResultContext) → void

1. 分配短 ref：
   ref = refAllocator.allocate(ctx.session_id)
   // 格式：m1/m2…（消息）、c1…（clip）、seg1…（compact）、R1…（rebase）；无填充、无上限

2. 记录消息：
   await sessionStore.insertMessage({
     session_id: ctx.session_id,
     seq: nextSeq(),
     ref,
     role: "tool",
     tool_call_id: ctx.tool_call_id,
     content: truncateForStorage(ctx.result),
     status: "active",
   })

3. 特殊工具处理：

   a. ctx_status：
      - 返回当前会话的检查点列表 + 消息统计
      - 格式：{ checkpoints: [...], total_messages, estimated_tokens }

   b. ctx_index：
      - 返回可压缩区间的索引
      - 格式：{ ranges: [{ start_seq, end_seq, tokens, summary_line }] }

   c. ctx_clip：
      - 调用前必须存在 pending clip plan（由插件在 nudge 前计算）
      - 只接受 segments:[{ref, summary}]；ref 集合必须与 plan 完全一致（不多/不少/不重/不改名）
      - 区间/ref 由 plan 固定，模型不可指定
      - 覆盖校验：segments 的并集必须覆盖 [frontier, total−T] 的全部 raw；只覆盖子集/中间段/空洞 → incomplete_coverage
      - clip 不接受"只压中间一段"的调用
      - 调 compactionDriver.executeClip(session, segments)
      - 所有分段一次折叠；标记被覆盖消息为 archived；清除 pending plan
      - 返回 { success: true, checkpoint_refs: [...], tokens_saved: N }
      - 错误：no_pending_plan / plan_mismatch / incomplete_coverage / archived_ref

   d. ctx_compact：
      - 仅 epoch 门允许时；范围 [max(baseMark, chainEnd), total − T]，压到 tail（保留保护区）
      - 生成一个或多个 seg{N} 检查点
      - 返回 { success: true, checkpoint_refs: ["seg5", ...], tokens_saved: N }

   e. ctx_rebase：
      - 调 compactionDriver.executeRebase(session)
      - 合并旧检查点，生成新 R{N} 检查点
      - 返回 { success: true, checkpoint_ref: "R2", old_refs: [...], tokens_saved: N }

4. 溢出检测：
   est = native.estimateCurrent(session.id)
   if est + lastMaxTokens > effectiveWindow:
     → 触发回合内自愈：
       a. 先尝试强制压缩
       b. 仍不够 → 降 max_tokens
       c. 仍不够 → 拒绝（返回错误给模型）
```

### 5.4 压缩驱动（CompactionDriver）

```
// 路径 A：nudge 注入
injectNudge(messages, nudge: NudgePayload) → Message[]

1. 构造 nudge 消息（system 角色，放在消息列表末尾）：
   ```
   <ctx_nudge>
   当前上下文占用 {nudge.estimated_input} / {nudge.effective_window} tokens。
   必须立即执行 {nudge.action} 操作。
   可用检查点: {nudge.available_refs}
   {nudge.suggested_range ? `建议区间: seq ${range.start}–${range.end}` : ''}
   </ctx_nudge>
   ```

2. 追加到 messages 末尾（动态尾部，不影响前缀缓存）

3. 不分配 ref（nudge 不是持久消息）


// 路径 A：clip 分段计划
planClipSegments(session, capacity) → ClipPlan

1. range = [frontier, total − T]；frontier = max(baseMark, chainEnd)
2. 按轮次边界 + compaction.granularity 切成 N 段，segments 连续覆盖整个 range（无空洞/重叠）
3. SessionStore.reserveRefs(N) → c{N}（未使用则留空号，不回退）
4. 保存 pending plan：{ session, round, range, segments }
5. 返回 ClipPlan（附在 NudgePayload.segments 中）

// emergency clear：force_soft 仍不满足时，同一 hook 直接执行
emergencyClear(session, messages) → { messages, fits }

1. 归档 C+R；建检索索引（ctx_search/ctx_recall 可用）
2. 保留 system + 当前 user + 保护区 T
3. 插入 hint：当前任务一句话 + "先 ctx_search/ctx_recall；不要重复已完成工作；未验证事实不要假设"
4. 重算；装得下 fits=true，否则 false（false → reject）

// 路径 B：强制压缩（force_soft，保留 T）
forceCompact(session, capacity) → ForceCompactionResult

1. 获取候选区间：
   candidates = native.evaluateCandidates(session.id, messages, checkpoints, capacity)

2. 选最大候选（estimated_saved 最大且 risk_level != Dangerous）

3. 执行抽取式压缩：
   plan = native.extractiveCompact(messages, candidate, capacity)

4. 分配检查点 ref：
   ref = refAllocator.allocateCheckpoint(session.id, "c")  // "c3"

5. 持久化检查点：
   await sessionStore.insertCheckpoint({
     session_id: session.id,
     ref,
     covered_start_seq: candidate.range.start_seq,
     covered_end_seq: candidate.range.end_seq,
     summary_text: plan.summary,
     token_count: plan.compressed_tokens,
     parent_ref: null,
     status: "active",
   })

6. 标记消息为 archived：
   await sessionStore.archiveMessages(session.id, candidate.range)

7. 更新消息列表：
   - 移除被压缩的消息
   - 在压缩位置插入检查点引用消息

8. 返回结果
```

---

## 6. napi-rs 接口契约

> **客户端无关**：以下所有接口的输入输出均为纯数据结构（字符串、数字、JSON），不包含任何 DSH 或 PI 的类型引用。Rust 引擎是纯计算库。

### 6.1 接口清单

```rust
// src/lib.rs

#[napi]
pub struct ClipLedger {
    // 内部状态：LRU 缓存、密度系数、停滞检测器
    // 全部为派生缓存，丢失可重建
}

#[napi]
impl ClipLedger {
    /// 创建引擎实例
    #[napi(constructor)]
    pub fn new(config: ClipLedgerConfig) -> Self;

    /// 容量联合计算（分词 + 窗口 + 密度 + 幻影 + 停滞）
    #[napi]
    pub fn capacity_compute(
        &mut self,
        session_id: String,
        model_id: String,
        messages: Vec<JsMessage>,        // JS 侧传入的消息
        tools_schema: Option<String>,     // JSON 序列化的 tools schema
        config_overrides: Option<String>, // JSON 序列化的会话配置覆盖
    ) -> CapacityResultJs;

    /// 压缩候选评估
    #[napi]
    pub fn evaluate_candidates(
        &self,
        session_id: String,
        messages: Vec<JsMessage>,
        checkpoints: Vec<JsCheckpoint>,
        capacity: CapacityResultJs,
    ) -> Vec<CompactionCandidateJs>;

    /// 闸门判定
    #[napi]
    pub fn gate_check(
        &self,
        capacity: CapacityResultJs,
        candidates: Vec<CompactionCandidateJs>,
        current_action: Option<String>,  // 当前 nudge 状态（用于迟滞）
    ) -> GateDecisionJs;

    /// 抽取式压缩（路径 B）
    #[napi]
    pub fn extractive_compact(
        &self,
        messages: Vec<JsMessage>,
        candidate: CompactionCandidateJs,
        capacity: CapacityResultJs,
    ) -> CompactionPlanJs;

    /// Rebase 规划
    #[napi]
    pub fn force_rebase(
        &self,
        checkpoints: Vec<JsCheckpoint>,
        capacity: CapacityResultJs,
    ) -> CompactionPlanJs;

    /// 更新密度样本
    #[napi]
    pub fn update_density(
        &mut self,
        session_id: String,
        actual_tokens: u32,
        estimated_tokens: u32,
        content_type: String,
    );

    /// 失效指定会话的派生缓存
    #[napi]
    pub fn invalidate(&mut self, session_id: String, reason: String);

    /// 预热缓存（崩溃恢复后调用）
    #[napi]
    pub fn warmup(&mut self, session_id: String, messages: Vec<JsMessage>);
}

/// 引擎配置（详见 §2.1 config.rs）
#[napi(object)]
pub struct ClipLedgerConfig {
    // 所有字段与 ts-core/config.ts 的 CONFIG 常量一一对应
    // 详见 §2.1 的 EngineConfig 完整定义
}
```

### 6.2 napi-rs v3 配置要点

```json
// package.json
{
  "napi": {
    "binaryName": "clip-ledger",       // v3: 替代 v2 的 napi.name
    "packageName": "@scope/clip-ledger", // v3: 替代 v2 的 napi.package.name
    "targets": [                        // v3: 扁平数组，替代 v2 的 triples
      "x86_64-apple-darwin",
      "aarch64-apple-darwin",
      "x86_64-unknown-linux-gnu",
      "x86_64-pc-windows-msvc"
    ]
  }
}
```

```toml
# Cargo.toml
[package]
name = "clip-ledger"
edition = "2024"
# 不写 rust-version —— MSRV 由依赖自动决定
# napi-rs v3 要求 ≥1.88，rust-tiktoken 5.9 要求 ≥1.94

[lib]
crate-type = ["cdylib"]

[dependencies]
napi = "3"
napi-derive = "3"

[build-dependencies]
napi-build = "2"
```

CLI 变更（v2 → v3）：
- `--cargo-cwd` → `--manifest-path`
- `napi create-npm-dir` → `napi create-npm-dirs`
- `JsObject`/`JsFunction` 等旧 API 移至 `compat-mode` feature flag
- 最新版本：`@napi-rs/cli@3.12.0`（2026-12-07），`napi@3.17.0`，`napi-derive@3.8.0`

### 6.3 错误处理模式

```rust
// 所有 #[napi] 入口统一包装
#[napi]
pub fn capacity_compute(...) -> CapacityResultJs {
    // catch_unwind 由 napi-rs 自动处理（v3 默认行为）
    // 业务错误用 napi::Error 返回
    match inner_capacity_compute(...) {
        Ok(result) => result.into(),
        Err(e) => {
            tracing::error!(error = %e, "capacity_compute failed");
            // 返回降级结果而非抛异常
            CapacityResultJs::degraded(e.to_string())
        }
    }
}
```

**降级策略**：Rust 侧计算失败时，返回带 `degraded: true` 标记的结果，使用保守估算值。TS 侧检测到降级后记录告警，但不阻断发送。

### 6.4 取消协议

```rust
use tokio_util::sync::CancellationToken;

// 长时任务接受 CancellationToken
pub fn force_rebase_with_cancel(
    &self,
    checkpoints: Vec<JsCheckpoint>,
    capacity: CapacityResultJs,
    cancel: CancellationToken,  // TS AbortSignal 桥接
) -> Result<CompactionPlanJs> {
    for checkpoint in &checkpoints {
        if cancel.is_cancelled() {
            return Err(anyhow::anyhow!("Cancelled"));
        }
        // 处理逻辑...
    }
}
```

TS 侧桥接：
```typescript
const controller = new AbortController();
const cancel = CancellationToken.fromAbortSignal(controller.signal);
// 超时或用户中断时 controller.abort()
```

---

## 7. 编程规范

### 7.1 Rust 规范

**7.1.1 Edition 2024 基线**

```toml
# Cargo.toml
[package]
edition = "2024"
# 不写 rust-version —— MSRV 由依赖自动决定

[workspace]
resolver = "3"  # MSRV-aware resolver（2024 edition 默认）
```

必须使用的 2024 edition 特性：
- **async closures**：`async |x| { ... }` 替代 `|x| async move { ... }`，零分配、正确捕获借用
- **let chains**：`if let Some(x) = foo && x > 0 { }` 替代嵌套 `if let`
- **RPIT 生命周期自动捕获**：`impl Trait` 返回类型默认捕获所有输入生命周期
- **`Future` / `IntoFuture` 在 prelude**：无需显式 `use`

**7.1.2 模块组织**

```
// ❌ 旧式 mod.rs（Rust 2015 风格，不推荐）
src/tokenizer/mod.rs
src/tokenizer/cache.rs

// ✅ 现代命名文件（Rust 2018+ 推荐，2024 edition 默认）
src/tokenizer.rs        // pub mod cache; pub mod encoding;
src/tokenizer/cache.rs
src/tokenizer/encoding.rs
```

规则：
- 单文件 ≤ 300 行（不含测试/derive/getter）→ 超过则拆子模块
- 模块入口文件与目录同名（`tokenizer.rs` + `tokenizer/`），不用 `mod.rs`
- 禁止 `pub use` 重导出链——破坏 `cargo doc` 和 IDE 跳转
- 禁止 `#[path]` 属性——走 Cargo 约定

**7.1.3 错误处理**
```rust
// 用 anyhow::Result 做内部错误传播
// 用 thiserror 定义模块级错误类型
#[derive(Debug, thiserror::Error)]
pub enum CapacityError {
    #[error("Unknown model: {0}")]
    UnknownModel(String),
    #[error("Tokenizer error: {0}")]
    Tokenizer(#[from] tiktoken::Error),
    #[error("Config parse error: {0}")]
    Config(#[from] serde_json::Error),
}

// 禁止裸 unwrap()——用 expect() 带上下文
let config = MODEL_TABLE.get(model_id)
    .expect("MODEL_TABLE must contain all supported models");
```

**7.1.4 日志与可观测性**
```rust
use tracing::{info, warn, error, debug, instrument};

#[instrument(skip(self, messages), fields(session_id = %session_id))]
pub fn capacity_compute(&mut self, session_id: &str, ...) -> CapacityResult {
    debug!("Starting capacity compute");
    // ...
    if stall_detected {
        warn!(rounds = stall_rounds, "Stall detected");
    }
    info!(
        estimated_input = result.estimated_input,
        max_tokens = result.max_tokens,
        cache_hit = result.tokenize.cache_hit,
        "Capacity compute complete"
    );
    result
}
```

**7.1.5 性能约束**
- 分词缓存命中时，增量分词 O(tail_len)，不命中时 O(full_len)
- 容量计算单次调用 < 5ms（不含首次全量分词）
- 压缩候选评估 < 10ms（1000 条消息）
- 抽取式压缩 < 50ms（100 条消息区间）
- 所有分配用 `Arc<str>` 或 `SmallString` 减少堆分配

**7.1.6 测试要求**
```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tokenize_cache_hit() { /* ... */ }

    #[test]
    fn test_tokenize_cache_miss() { /* ... */ }

    #[test]
    fn test_tokenize_version_mismatch() {
        // 验证 tokenizer_version 不同时缓存 miss
    }

    #[test]
    fn test_window_resolution_chain() {
        // 验证 L0→L4 优先级
    }

    #[test]
    fn test_density_cusum_trigger() {
        // 验证 CUSUM 检测系统性偏差
    }

    #[test]
    fn test_gate_hysteresis() {
        // 验证迟滞退出条件
    }

    #[test]
    fn test_extractive_compact_preserves_user() {
        // 验证用户消息完整保留
    }

    #[test]
    fn test_cancel_token_stops_task() {
        // 验证取消协议
    }
}
```

### 7.2 TypeScript 规范

**7.2.1 tsconfig 基线**

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "verbatimModuleSyntax": true,
    "moduleResolution": "bundler",
    "target": "ES2022",
    "forceConsistentCasingInFileNames": true,
    "exactOptionalPropertyTypes": true
  }
}
```

关键约束：
- `verbatimModuleSyntax: true` → 强制 `import type` / `export type`，类型导入零运行时
- `noUncheckedIndexedAccess: true` → `arr[i]` 返回 `T | undefined`，消除 off-by-one
- `moduleResolution: "bundler"` → 匹配 Vite/Next.js/esbuild 解析语义

**7.2.2 模块组织**

```
// ❌ 技术分层（旧式，不推荐）
src/controllers/user.controller.ts
src/services/user.service.ts
src/models/user.model.ts

// ✅ 功能模块（2026 推荐）
src/features/auth/
  api.ts          # auth 相关 API 调用
  types.ts        # AuthUser, LoginPayload
  hooks.ts        # useAuth, useSession
src/shared/
  ui/             # Button, Input, Modal
  lib/            # date utils, validators
  types/          # 全局类型
```

规则：
- 按功能模块组织，非技术分层
- **禁止 barrel files**（`index.ts` 重导出）——破坏 tree-shaking，引发循环依赖。唯一例外：包入口 `index.ts` 作为 cordis/PI 的挂载点，只做入口转发，不做批量重导出
- 用 `paths` 别名（`@features/auth`）替代深层相对路径
- 每个文件单一职责，≤ 300 行
- 类型定义集中 `types.ts`，不散落各处

**7.2.2a 适配器模式（多客户端）**

```typescript
// ts-core/types.ts —— 共享层定义接口，不依赖任何客户端框架
interface ClientAdapter {
  readonly clientType: "dsh" | "pi";
  normalizeMessage(raw: unknown): NormalizedMessage;
  registerTool(schema: ToolSchema): void;
  collectConfig(): Record<string, unknown>;
}

// ts-dsh/hooks.ts —— DSH 适配器实现
import type { ClientAdapter, NormalizedMessage } from "../ts-core/types";

export const dshAdapter: ClientAdapter = {
  clientType: "dsh",
  normalizeMessage(raw) {
    const msg = raw as DshMessage;
    return { sourceMessageId: msg.id, role: msg.role, content: msg.content, toolCalls: msg.tool_calls };
  },
  registerTool(schema) { /* cordis ctx.registerTool() */ },
  collectConfig() { /* 从 DSH 配置系统收集 */ },
};

// ts-pi/hooks.ts —— PI 适配器实现
export const piAdapter: ClientAdapter = {
  clientType: "pi",
  normalizeMessage(raw) {
    const msg = raw as PiMessage;
    return { sourceMessageId: msg.id, role: msg.role, content: msg.content, toolCalls: msg.toolCalls };
  },
  registerTool(schema) { /* pi.registerTool() */ },
  collectConfig() { /* 从 PI 配置系统收集 */ },
};
```

规则：
- 共享层（ts-core）**零框架依赖**——不 import cordis、pi-agent、React 等
- 适配器只做类型转换 + 钩子桥接，**不含业务逻辑**
- 适配器文件 ≤ 150 行（薄胶水原则）
- 新增客户端只需新增一个适配器目录，共享层不动

**7.2.3 类型系统**

```typescript
// ✅ discriminated union 替代 enum
type Result<T> =
  | { status: "success"; data: T }
  | { status: "error"; message: string };

// ✅ satisfies 验证类型不拓宽
const config = {
  apiUrl: "https://api.example.com",
  timeout: 5000,
} satisfies AppConfig;
// config.timeout 仍是 5000（字面量类型），不是 number

// ✅ const 类型参数保留字面量
function createRouter<const T extends Record<string, string>>(routes: T) { ... }

// ✅ NoInfer 阻止意外推断
function map<T>(values: T[], fn: (v: NoInfer<T>) => string): string[] { ... }

// ❌ 禁止 any——用 unknown + narrowing
function parse(input: unknown): ParsedData {
  if (typeof input === "string") { ... }
  throw new Error("Invalid input");
}
```

**7.2.4 错误处理**
```typescript
// 自定义错误类
class ClipLedgerError extends Error {
  constructor(
    message: string,
    public code: ClipLedgerErrorCode,
    public recoverable: boolean = true,
  ) {
    super(message);
    this.name = "ClipLedgerError";
  }
}

enum ClipLedgerErrorCode {
  CAPACITY_EXCEEDED = "CAPACITY_EXCEEDED",
  COMPACTION_FAILED = "COMPACTION_FAILED",
  REF_NOT_FOUND = "REF_NOT_FOUND",
  PREFIX_FRACTURE = "PREFIX_FRACTURE",
  DB_ERROR = "DB_ERROR",
  NATIVE_ERROR = "NATIVE_ERROR",
}

// 禁止空 catch
try {
  await doSomething();
} catch (e) {
  logger.error("doSomething failed", { error: e });
  throw new ClipLedgerError(
    "Operation failed",
    ClipLedgerErrorCode.NATIVE_ERROR,
    true,
  );
}
```

**7.2.5 日志规范**
```typescript
import { createLogger } from "../utils/logger";

const logger = createLogger("CompactionDriver");

logger.info("Force compaction started", {
  sessionId,
  estimatedInput: capacity.estimatedInput,
  threshold: FORCE_THRESHOLD,
});

logger.warn("Model ignored nudge", {
  sessionId,
  nudgeRound: nudgeRound,
  consecutiveIgnore: consecutiveIgnore,
});
```

**7.2.6 数据库操作**
```typescript
// 写操作放 worker thread 或批量提交
class SessionStore {
  private writeQueue: WriteOp[] = [];
  private flushTimer: NodeJS.Timeout;

  async insertMessage(msg: InsertMessage): Promise<void> {
    this.writeQueue.push({ type: "insert_message", data: msg });
    if (this.writeQueue.length >= BATCH_SIZE) {
      await this.flush();
    }
  }

  private async flush(): Promise<void> {
    const batch = this.writeQueue.splice(0);
    await this.db.batch(batch.map(op => this.buildStatement(op)));
  }

  // 大内容存文件，SQLite 只存引用
  private async storeContent(content: string): Promise<string> {
    if (content.length > LARGE_CONTENT_THRESHOLD) {
      const filePath = this.contentFilePath(nextId());
      await fs.writeFile(filePath, content, "utf-8");
      return filePath;
    }
    return content;
  }
}
```

**7.2.7 测试要求**
```typescript
import { describe, it, expect, beforeEach, afterEach } from "vitest";

describe("SessionStore", () => {
  let store: SessionStore;
  let dbPath: string;

  beforeEach(async () => {
    dbPath = path.join(tmpDir, `test-${nanoid()}.db`);
    store = new SessionStore(dbPath);
    await store.init();
  });

  afterEach(async () => {
    await store.close();
    await fs.unlink(dbPath);
  });

  it("should allocate sequential refs", async () => {
    const r1 = await store.allocateRef("session-1");
    const r2 = await store.allocateRef("session-1");
    expect(r1).toBe("m1");
    expect(r2).toBe("r_2");
  });

  it("should archive messages in range", async () => {
    // 插入 10 条消息
    // archive seq 3–7
    // 验证 status 变更
  });

  it("should handle concurrent ref allocation", async () => {
    // 并发分配 100 个 ref，验证无重复
  });
});

describe("CompactionDriver", () => {
  it("should force compact when threshold exceeded", async () => {
    // 模拟 estimatedInput > FORCE_THRESHOLD
    // 验证 forceCompact 被调用
    // 验证消息列表被更新
  });

  it("should reject when compaction insufficient", async () => {
    // 模拟极端情况：压缩后仍超 REJECT_THRESHOLD
    // 验证返回错误
  });
});
```

### 7.3 跨边界规范

**7.3.1 Rust ↔ TS 数据传递**
- 大字符串用 `String`（napi-rs 自动管理内存）
- 复杂结构体用 `#[napi(object)]` 自动映射
- 禁止传递 Rust 内部指针或引用到 JS
- JSON 序列化作为兜底（`serde_json::to_string` → JS `JSON.parse`）

**7.3.2 ES 模块导入规范**

```typescript
// ✅ type-only 导入（verbatimModuleSyntax 强制）
import type { User, Session } from "./types.js";
import { createUser, type CreateUserInput } from "./user.js";

// ❌ 运行时导入类型（verbatimModuleSyntax 下编译报错）
import { User } from "./types.js";  // Error: 'User' is a type

// ✅ 所有导入必须带 .js 扩展名（ES 模块要求）
import { SessionStore } from "./session-store.js";

// ❌ 无扩展名导入
import { SessionStore } from "./session-store";
```

**7.3.3 内存安全**
- 派生缓存上限 256 MB（`cache.maxMemoryMb`）；进程安全硬上限 512 MB（`memory.hardLimitMb`）——两者用途不同，不再混用
- TS 侧大内容落盘，SQLite 只存引用路径
- 24 小时连续运行内存不超过硬上限的 120%

**7.3.4 崩溃恢复**
- Rust panic → napi-rs 自动转 JS Error，不拖垮宿主
- TS 侧启动时检测 Rust 缓存状态，必要时调 `warmup()`
- 数据库 WAL 模式保证崩溃后自动恢复

---

## 8. 测试策略

### 8.1 测试金字塔

```
         ┌──────┐
         │ E2E  │  全流程模拟（context-simulation.ts）
         ├──────┤
         │ 集成  │  TS 调 Rust 完整链路
         ├──────┤
         │ 单元  │  Rust #[cfg(test)] + TS vitest
         └──────┘
```

### 8.2 P0 修正对应测试

| P0 修正 | 测试文件 | 断言 |
|:--|:--|:--|
| P0-1 ref 分配 | `test/ref-allocator.test.ts` | clip 的 ref/区间由插件预分配；模型只按 ref 填 summary；自造/缺失/plan 不匹配/只覆盖子集或中间段（incomplete_coverage）均拒绝 |
| P0-2 路径 B 兜底 | `test/integration/force-compact.test.ts` | 模拟模型忽略 nudge，插件自己运行抽取式压缩并成功发送 |
| P0-3 前缀契约 | `test/ts/prefix-guard.test.ts` | 每轮记录 prefix_hash；动态信息只进尾部；断裂时输出首个分歧字节 |
| P0-4 输出预算 | `test/rust/capacity_compute.rs` | input + max_tokens 永不超过 effectiveWindow；reasoning 模型有 reasoningReserve |
| 取消协议 | `test/rust/cancel.rs` | AbortSignal 触发后 Rust 任务在 200ms 内停止 |
| CJK 估算 | `test/rust/density.rs` | 统一分词器下 estimate_error 绝对值 < 10% |

### 8.3 模拟验证

`scripts/context-simulation.ts` 已实现并验证通过：
- 10000 轮模拟，compact:24 clip:921 rebase:23 force:0
- 缓存命中率 96.4%
- 成本 $48.13/万轮

每次修改阈值或算法后重新运行模拟验证。

---

## 9. 实施顺序

按依赖关系和风险排序：

| 阶段 | 内容 | 预估工时 | 前置依赖 |
|:--|:--|:--|:--|
| **Phase 1** | 项目脚手架：Cargo.toml + package.json + build.rs + tsconfig | 0.5d | 无 |
| **Phase 2** | Rust 分词器 + 前缀缓存（tokenizer/cache.rs） | 1d | Phase 1 |
| **Phase 3** | Rust 窗口解析 + 容量计算（capacity/） | 1d | Phase 2 |
| **Phase 4** | TS SessionStore + drizzle schema + 数据库初始化 | 1d | Phase 1 |
| **Phase 5** | TS RefAllocator + PrefixGuard | 0.5d | Phase 4 |
| **Phase 6** | napi-rs 接口对接（lib.rs + 类型映射） | 1d | Phase 3 + 5 |
| **Phase 7** | Rust 闸门判定 + 候选评估（planner/） | 1d | Phase 3 |
| **Phase 8** | Rust 抽取式压缩器（compactor/） | 1.5d | Phase 7 |
| **Phase 9** | TS CompactionDriver（路径 A + 路径 B） | 1d | Phase 6 + 8 |
| **Phase 10** | TS PluginOrchestrator（onBeforeLLM/onAfterLLM/onToolResult） | 1d | Phase 9 |
| **Phase 11** | 集成测试 + 模拟验证 | 1d | Phase 10 |
| **Phase 12** | 性能调优 + 压力测试 | 1d | Phase 11 |

**总计**：约 11.5 个工作日。

**关键路径**：Phase 2 → 3 → 7 → 8 → 9 → 10（Rust 算法链 + TS 编排链）。

---

> **给 AI Agent 的实施提示**：
> 1. 先搭脚手架（Phase 1），确保 `cargo build` 和 `npm run build` 通过
> 2. 先实现 Rust 分词器（Phase 2），这是所有下游的依赖
> 3. TS 和 Rust 可以并行开发到 Phase 5，Phase 6 开始需要联调
> 4. 每个 Phase 完成后跑对应测试，不要攒到最后
> 5. 修改阈值后必须重跑 `context-simulation.ts` 验证

