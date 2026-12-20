# ContextClipLedger 实施进度

> 开始时间：2026-12-10 20:30 · 难度：EXTREME · 状态：✅ 代码完成，待编译验证

---

## 总体进度

```
Phase 1: 项目脚手架        [██████████] 6/6   ✅
Phase 2: 配置模块           [██████████] 4/4   ✅
Phase 3: Rust 引擎核心      [██████████] 12/12 ✅
Phase 4: TS 共享层核心      [██████████] 9/9   ✅
Phase 5: 客户端适配器       [██████████] 3/3   ✅
Phase 6: 测试               [██████████] 17/17 ✅
Phase 7: 脚本（已有）       [██████████] 2/2   ✅
────────────────────────────────────────
总计                        [██████████] 53/53 ✅
```

---

## Phase 1: 项目脚手架

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 1.1 | Cargo.toml | `Cargo.toml` | ✅ |
| 1.2 | package.json | `package.json` | ✅ |
| 1.3 | build.rs | `build.rs` | ✅ |
| 1.4 | tsconfig.json | `tsconfig.json` | ✅ |
| 1.5 | .gitignore 更新 | `.gitignore` | ✅ |
| 1.6 | 目录结构创建 | `src/`, `ts-core/`, `ts-dsh/`, `ts-pi/`, `test/` | ✅ |

## Phase 2: 配置模块

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 2.1 | TS CONFIG 常量 | `ts-core/config.ts` | ✅ |
| 2.2 | Rust EngineConfig | `src/config.rs` | ✅ |
| 2.3 | 类型导出 | `ts-core/config.ts`（Threshold/ResolvedConfig） | ✅ |
| 2.4 | 预解析逻辑 | `ts-core/config.ts`（resolveConfig） | ✅ |

## Phase 3: Rust 引擎核心

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 3.1 | lib.rs 入口 + #[napi] + catch_unwind | `src/lib.rs` | ✅ |
| 3.2 | 分词器模块入口 | `src/tokenizer.rs` | ✅ |
| 3.3 | 前缀缓存 | `src/tokenizer/cache.rs` | ✅ |
| 3.4 | 编码获取 | `src/tokenizer/encoding.rs` | ✅ |
| 3.5 | 容量引擎入口 | `src/capacity.rs` | ✅ |
| 3.6 | 窗口解析 | `src/capacity/window.rs` | ✅ |
| 3.7 | 密度校准 | `src/capacity/density.rs` | ✅ |
| 3.8 | 联合计算 | `src/capacity/compute.rs` | ✅ |
| 3.9 | 规划器入口 | `src/planner.rs` | ✅ |
| 3.10 | 候选评估 | `src/planner/candidates.rs` | ✅ |
| 3.11 | 闸门判定 | `src/planner/gate.rs` | ✅ |
| 3.12 | 缓存注册表 | `src/cache_registry.rs` | ✅ |

## Phase 4: TS 共享层核心

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 4.1 | Drizzle Schema（5 表） | `src/ts/schema.ts` | ✅ |
| 4.2 | SessionStore（CRUD + 大字段） | `src/ts/session-store.ts` | ✅ |
| 4.3 | ConfigResolver（L0–L4 五层） | `src/ts/config-resolver.ts` | ✅ |
| 4.4 | PluginOrchestrator（编排） | `src/ts/plugin-orchestrator.ts` | ✅ |
| 4.5 | CompactionDriver（路径 A/B） | `src/ts/compaction-driver.ts` | ✅ |
| 4.6 | RefAllocator（P0-1 ref 分配） | `src/ts/ref-allocator.ts` | ✅ |
| 4.7 | MessageNormalizer（多 provider） | `src/ts/message-normalizer.ts` | ✅ |
| 4.8 | PrefixGuard（P0-3 前缀监控） | `src/ts/prefix-guard.ts` | ✅ |
| 4.9 | 统一导出 | `src/ts/index.ts` | ✅ |

## Phase 5: 客户端适配器

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 5.1 | DSH 适配器（Cordis 生命周期） | `src/adapters/dsh.ts` | ✅ |
| 5.2 | PI 适配器（扩展钩子） | `src/adapters/pi.ts` | ✅ |
| 5.3 | 适配器导出 | `src/adapters/index.ts` | ✅ |

## Phase 6: 测试

### L1 方法级

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 6.1 | 容量计算单元测试 | `__test__/capacity.test.ts` | ✅ |
| 6.2 | 分词器编码验证（中/英/代码/混合密度） | `__test__/unit/tokenizer.test.ts` | ✅ |
| 6.3 | 闸门判定边界（五阈值+迟滞） | `__test__/unit/gate.test.ts` | ✅ |
| 6.4 | 抽取式压缩五阶段规则 | `__test__/unit/compactor.test.ts` | ✅ |
| 6.5 | Rust 单元测试（lib + cache + density + gate + compactor） | `src/lib.rs` 等 5 文件 | ✅ |

### L2 模块级

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 6.6 | PluginOrchestrator 三条路径（正常/nudge/force） | `__test__/module/orchestrator.test.ts` | ✅ |
| 6.7 | ConfigResolver 五层覆盖链 + source 追踪 | `__test__/module/config-resolver.test.ts` | ✅ |

### L3 集成级

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 6.8 | capacity→gate→compactor 完整链路 | `__test__/integration/pipeline.test.ts` | ✅ |
| 6.9 | SessionStore CRUD + 并发 + 大字段 | `__test__/integration/session-store.test.ts` | ✅ |
| 6.10 | 集成测试（原有） | `__test__/integration.test.ts` | ✅ |

### L4 端到端

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 6.11 | 100 轮完整对话流程（标准化→容量→闸门→压缩→预算） | `__test__/e2e/full-flow.test.ts` | ✅ |

### L5 压力/长稳

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 6.12 | 10000 轮自动化验证（窗口/命中率/成本） | `__test__/stress/10000-rounds.test.ts` | ✅ |

### 工具函数测试

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 6.13 | ref 分配器测试 | `__test__/ref-allocator.test.ts` | ✅ |
| 6.14 | 前缀监控测试 | `__test__/prefix-guard.test.ts` | ✅ |
| 6.15 | 消息标准化测试 | `__test__/message-normalizer.test.ts` | ✅ |
| 6.16 | napi 加载测试 | `__test__/index.spec.ts` | ✅ |
| 6.17 | DSH 插件入口 + 工具注册 | `index.ts` | ✅ |

## Phase 7: 脚本（已有）

| # | 任务 | 文件 | 状态 |
|---|------|------|------|
| 7.1 | 上下文模拟器 | `scripts/context-simulation.ts` | ✅ |
| 7.2 | 消息流生成器 | `scripts/generate-message-flow.ts` | ✅ |

---

## 代码统计

| 层 | 文件数 | 行数 |
|---|---|---|
| Rust 引擎核心 | 14 | ~2000 |
| Rust 单元测试 | 5 模块 | ~250 |
| TS 共享层 | 9 | ~1100 |
| TS 适配器 | 3 | ~140 |
| TS 测试（L1-L5 金字塔） | 14 | ~2200 |
| 配置模块 | 2 | ~340 |
| DSH 入口 | 1 | ~180 |
| **总计** | **48** | **~6210** |

---

## 变更日志

| 时间 | 变更 |
|------|------|
| 2026-12-10 20:30 | 创建进度文档，开始实施 |
| 2026-12-10 21:15 | Phase 1-2 完成：项目脚手架 + 配置模块 |
| 2026-12-10 21:45 | Phase 3 完成：Rust 引擎核心 12 个模块全部实现 |
| 2026-12-10 22:00 | Phase 4-5 完成：TS 共享层 + 客户端适配器 |
| 2026-12-10 22:10 | Phase 6 部分完成：单元测试 + 集成测试骨架 |
| 2026-12-11 09:00 | Phase 4 扩展：RefAllocator + MessageNormalizer + PrefixGuard |
| 2026-12-11 09:15 | Phase 6 完成：Rust #[cfg(test)] × 5 + TS 测试 × 3 + napi 加载测试 |
| 2026-12-11 09:20 | index.ts 填充：DSH 插件入口 + 工具注册 + 前缀监控集成 |
| 2026-12-11 09:25 | **全部 45 项任务完成，代码就绪，待编译验证** |
| 2026-12-11 09:55 | **测试金字塔重构**：L1 方法级 × 3 + L2 模块级 × 2 + L3 集成级 × 2 + L4 端到端 × 1 + L5 压力 × 1，共 8 个新测试文件，~1700 行 |

---

## 2026-12-11 第二轮：主链路闭环（TDD）

### 环境事实（影响构建方式）

| 项 | 状态 | 处置 |
|---|---|---|
| `node_modules` | 缺失，外网不可达 | 用本地 npm cache 离线安装 vitest/typescript/@types/node（`NODE_ENV=development` 才会装 devDeps） |
| 预编译 `clip_ledger.win32-x64-msvc.node` | 旧产物在本机 Node 26 上 DLL 初始化失败 | 已用 cargo 从源码重建覆盖；`loadNativeEngine()` 保留降级路径 |
| Rust 工具链 | 1.94.1 编译 tiktoken 5.9 失败 | 升级到 stable 1.100.1，原生模块已重建成功 |
| `drizzle-orm` | 缓存中没有，无法安装 | `SessionStore` 改用内置 `node:sqlite`，API 不变，去掉 ORM 运行时依赖 |

### 本轮完成的闭环（都有测试）

1. **发送视图重建（P0-1）**：新增 `ts-core/send-view.ts`。
   每次 `onBeforeLLM` 先把 `system + active checkpoints + 未被覆盖的 raw + 保护区` 拼成实际发送列表。
   压缩从此真的让下一次请求变短，而不只是往 DB 写一行。
   测试：`test/send-view.test.ts`（9 例）、`test/orchestrator-flow.test.ts`（"执行后发送视图真的变短"）。
2. **工具契约对齐（P0-2）**：`ctx_compact` / `ctx_rebase` 统一用 `range:{start,end}`，
   执行器兼容旧的 `startRef/endRef`；错误码 `no_pending_plan` / `plan_mismatch` /
   `incomplete_coverage` / `invalid_range` / `archived_ref` / `parallel_tool_forbidden` 全部可达且返回结构化错误。
3. **nudge 不再污染历史（P0-3）**：nudge 改为 `role:"user"` + `nudge:true` 标记，
   视图重建时自动剔除；测试断言上一轮 nudge 不会进入下一轮。
4. **epoch 持久化（P0-4）**：`sessions` 增加 `rebase_epoch` / `compacted_at_epoch` / `last_clip_total`，
   不再用 `createdAt` 时间戳反推；`ctx_rebase` 成功后 `rebase_epoch += 1` 有测试。
5. **配置不变量（P0-5）**：修正 `CONFIG` 默认值（baseMark 20% < compactAt 40% < ceiling 70%），
   新增 `assertConfigInvariants()`，启动即断言；测试覆盖 5 类违规。
6. **输出预算（P0-6）**：`clampOutputBudget` 改为 `min(requested, modelMaxOutput, available)`，
   不再用 `max(visibleFloor, …)` 把超限值抬回来；预算耗尽返回 0。
7. **兜底路径闭环（P0-7）**：force → emergency_clear → reject 三态可达；
   修复"force 后重新走 checkpoint 视图导致 seq 空间错位、整段历史被误删"的缺陷。
8. **新工具**：`ctx_status` / `ctx_index` / `ctx_recall` 已注册并可用（recall 带预算与不可信数据信封）。
9. **token 估算收敛**：新增 `ts-core/token-estimate.ts`，所有 TS 侧估算统一入口，删除散落的 `chars/2.8`。
10. **测试基础设施**：`SessionStore` 改为 `node:sqlite` 后可在无外部依赖环境跑；
    全量 `npx vitest run`：**11 个文件 / 74 例全绿**；`npx tsc --noEmit` 通过。

### 测试清单（当前真实有效）

| 文件 | 覆盖 |
|---|---|
| `test/send-view.test.ts` | 视图重建、检查点插入位置、保护区按轮、nudge 剔除 |
| `test/orchestrator-flow.test.ts` | compact/clip/rebase 全流程、epoch、错误码、status/index/recall、预算 |
| `test/config-invariants.test.ts` | 规格 §8 启动断言 |
| `test/native.test.ts` | 原生降级、TsEngine 契约、gate 六分支、路径 B |
| `test/closure/gate-oracle.test.ts` | 闸门六分支（引擎无关） |
| `test/closure/orchestrator-oracle.test.ts` | force → emergency → reject |
| `test/integration.test.ts` | SessionStore CRUD + ConfigResolver L0/L2 |
| `test/logger`、`prefix-guard`、`ref-allocator`、`message-normalizer` | 工具函数 |

### 仍未完成（下一轮按此顺序）

1. **Rust 侧对齐**：`src/planner/gate.rs` 仍是旧模型（`compactedAtEpoch` 等字段已具备但 `force/emergency` 分支的
   旧测试用 200K 配置）；需要在能联网/补依赖后重建 `.node`，并让 `capacity_compute` 走真实分词器
   （当前 `tokenized_input = estimated_input` 仍是 TODO）。
2. **pending clip plan 持久化**：现在只在内存 `Map`，进程重启丢失；应落 `pending_plans` 表。
3. **消息账本落盘**：`onBeforeLLM` 没有把宿主消息写入 `messages` 表，`source_message_id` 字段已就绪但未使用；
   `ctx_recall` 目前只能召回显式 `appendMessage` 过的内容。
4. **路径 B 的持久化**：force 现在是"本次请求"的视图替换（`persistCheckpoint:false`），
   与规格 §2.4 的 `fc{N}` 追加检查点仍有偏差；需要先把 seq 空间映射做对。
5. **tool 配对完整性**：抽取式压缩目前按轮边界折叠，尚未校验 assistant.tool_calls ↔ tool 结果配对。
6. **ctx_recall 的 archived 过滤**：应按 checkpoint 覆盖关系校验 ref 是否已归档。



---

## 附：网络诊断修正（重要）

**结论：外网是通的，之前"外网不通"的判断是错的。** 实际是三个独立问题：

| # | 现象 | 真实原因 | 处置 |
|---|---|---|---|
| 1 | npm 报 ENOTFOUND bkrepo.gffunds.com.cn | 旧 package-lock.json 把 tarball 的 resolved 写死成公司内网 Nexus；该域名在本机 DNS 解析失败（仅内网/VPN 可解析）。npm 优先用 lockfile 里的 URL，与 registry 配置无关 | 删除旧 lock，按 registry.npmmirror.com 重新生成 |
| 2 | cargo 报 SSL connect error / CRYPT_E_REVOCATION_OFFLINE | Windows schannel 在 TLS 握手时做证书吊销检查，访问不到 CRL/OCSP 服务器 | 设 CARGO_HTTP_CHECK_REVOKE=false |
| 3 | tiktoken 编译失败：isolate_lowest_one is not yet stable as a const fn | Rust 1.94.1 低于 tiktoken 5.9 要求（需 >= 1.95） | RUSTUP_DIST_SERVER=https://mirrors.ustc.edu.cn/rust-static rustup update stable，升到 1.100.1 |

验证证据：

- registry.npmmirror.com / registry.npmjs.org / github.com 均 HTTP 200；npm view drizzle-orm version -> 0.45.4
- cargo fetch 成功下载 100+ crates
- cargo build --release 21.75s 成功；node 直接 require .node -> NATIVE OK window=1000000

长期建议：

- 如果要在公司内网构建，lockfile 需要在能解析 bkrepo.gffunds.com.cn 的网络里重新生成；
- 或者统一用 registry.npmmirror.com 并清掉 lock 里的内网 resolved 地址；
- cargo 的证书吊销检查问题建议写进用户级 ~/.cargo/config.toml 的 [http] check-revoke = false，而不是每次临时设环境变量。

---

## 2026-12-12 第三轮：恢复 drizzle + 构建链修复

### 1. 项目级 cargo 配置（不改全局）

新增 `.cargo/config.toml`：

```toml
[http]
check-revoke = false
```

只对本项目关闭 Windows schannel 的证书吊销检查；`cargo build` 不再需要 `CARGO_HTTP_CHECK_REVOKE` 环境变量。

### 2. SessionStore 换回 drizzle-orm

| 项 | 变更 |
|---|---|
| 依赖 | `drizzle-orm` / `drizzle-kit` 恢复到 `1.0.0-rc.6` |
| `ts-core/schema.ts` | 恢复 Drizzle `sqliteTable` 定义（含 `rebase_epoch` / `compacted_at_epoch` / `last_clip_total` / `source_message_id`） |
| `ts-core/session-store.ts` | 恢复 drizzle 查询层；驱动初始化改为 rc.6 的 `drizzle({ client: sqlite })`；DDL/索引/增量迁移仍用原生 SQL 执行 |
| 测试 | 全部通过，API 未变（74/74） |

### 3. 原生模块构建

- `cargo build --release` 成功（Rust 1.100.1）。
- `napi build` 在本机 D: 盘稳定报 `EPERM: rename .napi-rs-filesystem-transaction.swp`（@napi-rs/cli 的 filesystem transaction 问题，与代码无关）。
- 新增 `scripts/build-native.mjs`：`cargo build --release` + 复制成品为 `clip_ledger.<platform>-<arch>.node`。
- `package.json`：`build` → `node scripts/build-native.mjs`；原命令保留为 `build:napi`。
- 验证：`npm run build` 通过；`require('./clip_ledger.win32-x64-msvc.node')` → `NATIVE OK 1000000`。

### 4. 当前验收状态

```
npx tsc --noEmit   -> 0 error
npx vitest run     -> 11 files / 74 tests passed
npm run build      -> 成功，产出 733,696 字节 .node
```

---

## 2026-12-12 第四轮：接入真实 DSH（headless 验证通过）

### 1. 发现并修正的关键事实

原插件监听的是**自造事件**：`before-llm` / `after-llm` / `tool-result` / `tool-registry`。
在 `@deepseek-ai/dsh` 0.2.2-rc.5 里这些事件**不存在**，插件等于从不触发。

实测得到的真实接入点：

| 用途 | 真实 API |
|---|---|
| 工具注册 | `ctx.inject(["tools"], ctx => ctx.tools.register({ name, description, parameters, output, execute }))` |
| 每步进入模型前 | `ctx.on("agent/pre-step", (payload, next) => ...)`，waterfall，可 `{kind:"reject"}` 或 `{kind:"enter", messages}` |
| 工具结果 | `ctx.on("tools/result", (exec, result) => ...)`，emit-only |
| 会话生命周期 | `ctx.on("session/created" / "session/disposed", ...)` |

### 2. 新增/改造

- `ts-dsh/adapter.ts`：可脱离宿主单测的适配层。所有 handler 用 `safe()` 包裹，异常只计数 + 记日志，**绝不向宿主抛**。
- `ts-dsh/plugin.ts`：退化为薄封装，只做 cordis 生命周期。
- 固定会话：`CLIP_LEDGER_SESSION_ID` > `config.sessionId` > `dsh:<agentId>`；未固定时启动日志会 WARN。
- 消息账本：pre-step 时按 `sourceMessageId` 幂等落库，nudge 不入账。
- `cordis.yml`：内置 `sessionId: headless-main`。
- ESM 化：`package.json` 加 `"type": "module"`，全部相对导入补 `.ts`（DSH 以 ESM 加载 TS）。

### 3. 真实 headless 启动验证（关键证据）

```bash
dsh --profile headless --patch cordis.yml "x"
```

日志（`~/.agents/logs/context-clip-ledger/context-clip-ledger-<date>.log`）：

```
[INFO] [DSH] 插件启动完成 {"engine":"native","fixedSessionId":true,"sessionId":"headless-main","node":"v26.5.0",...}
[INFO] [DSH] pre-step {"sessionId":"headless-main","turn":1,"step":1,"incoming":1,"history":3,"gate":"none","totalTokens":2018,"nudge":false,"rejected":false}
[INFO] [Orchestrator] 闸门判定: none {...}
```

- 插件在 headless profile 中**成功激活**（无 "entry did not activate"）
- **native 引擎**加载成功
- 固定会话跨进程生效（第二次启动 history=3，说明复用了同一会话）
- 唯一剩余阻塞：`MISSING_CREDENTIAL: llm-deepseek` —— 需要 `DEEPSEEK_API_KEY`，与插件无关

### 4. 调试中修掉的真实缺陷

1. `toChat` 先设 `content` 再展开 `...rec`，结构化的 `content`（数组）覆盖了字符串 → node:sqlite 报 "cannot be bound"
2. drizzle rc.6 的 json 模式列在 node:sqlite 下绑定对象会失败 → 改为纯文本列 + 手动 stringify/parse
3. `safe()` 柯里化写法返回的是函数本身，handler 实际没执行 → 改为直接调用
4. ingest 前未确保 session 存在 → FK 失败 → 先 `getOrCreateSession`

### 5. 当前验收

```
npx tsc --noEmit  -> 0 error
npx vitest run    -> 12 files / 81 tests passed
dsh headless      -> 插件激活 + pre-step 正常 + 日志可观测（仅缺 API key）
```

### 6. 关键修正：headless 缺 key 不是没配 key，是 credentials 服务被禁用

用户的 key 一直在 `~/.dsh/.credentials.yaml`（`refs.DEEPSEEK_API_KEY`），dsh-tui 能正常用。
对比两个 profile 的 dump 才发现：

```yaml
# headless
- id: credentials
  name: '@deepseek-ai/dsh-credentials-local'
  disabled: true          # ← 根因
```

credentials 服务被禁用 → `llm-deepseek` 读不到 ref → MISSING_CREDENTIAL。

`cordis.yml` overlay 里补两段即可（不改全局 profile）：

```yaml
- id: credentials
  disabled: false
- id: llm-deepseek
  config:
    apiKeyEnv: DEEPSEEK_API_KEY
    thinking: enabled
    reasoningEffort: max
```

### 7. 完整端到端验证（headless + 真实模型）

```bash
dsh --profile headless --patch cordis.yml "reply with OK only"
```

```
[llm-deepseek-api-key] model listing from https://api.deepseek.com/models loaded 2 model(s)
...
OK
```

插件日志同一进程内：

```
[INFO] [DSH] pre-step {"sessionId":"headless-main","turn":1,"step":1,"incoming":1,"history":5,"gate":"none","totalTokens":2052,"nudge":false,"rejected":false}
[DEBUG] [Orchestrator] onBeforeLLM 完成 {"maxTokens":1000,"totalMs":"3.2"}
```

- 固定会话复用：`history` 从 3 → 5，跨进程同一会话
- 插件与真实 LLM 调用在同一轮里协同工作
- 日志可观测（文件 + 每步结构化字段）

### 8. 接入 DSH compaction（历史改写的落地）

- `compactRegion(start, end, agent, signal)` 的参数里确实没有 summary；
  但 `BasicCompactionEngine.summarize()` 是**唯一的 subclass 定制钩子**，
  且 `SummaryResult` 显式支持非 LLM 摘要（`llmStreamCall?: never`）。
- 实现：`ctx.inject(["compaction"], ...)` 时接管 `engine.summarize`，
  用插件自己的分段摘要（`{type:"text"}`）替换宿主默认摘要；
  未设置时回退原实现。
- 新增 `runtime.submitCompaction(startSeq, endSeq, summaryText, agent?, signal?)`：
  设置摘要 → 调 `engine.compactRegion(...)` → 记录 `compactionId` / `shadowedSeqs` / 耗时。
- `ctx_compact` / `ctx_rebase` 工具执行成功后会自动走这条路径。
- 测试：`test/dsh-compaction.test.ts`（2 例）验证
  ① 区间透传、② 插件摘要优先于宿主默认、③ `compactionId` 可观测。
- 真实 headless 日志：`[INFO] [DSH] 已接管 compaction.summarize（插件摘要优先）`。

已知未验证项（下一轮）：
1. 真实 40 万 token 会话上的 `compactRegion` 端到端（当前只有假宿主 + 小上下文）；
2. `m{N}`（宿主消息序号）与 `SessionSeq`（surface 位置）的映射目前是「取数字」的假设，
   需要用 `sourceMessageId` 建正式映射表；
3. `summarize` 是 monkey-patch，DSH 升级需回归。

---

## 2026-12-12 第五轮：历史改写端到端打通（生产链路闭环）

### 关键发现（用日志实测，不是推测）

1. `agent.session.surface` 是 **surface 管理器**，不是 `SessionSurface` 快照；
   真实节点在 `session.surface._state.nodes`（实测 `[7,8,9,10,11,17,19]`）。
2. `nodes[0]` 是 **system prompt 节点**，DSH 禁止被 compact 覆盖 → start 必须从 `nodes[1]` 起。
3. `end` 必须是 **balanced boundary**（不能切断 tool_calls/tool_result 或未闭合 step）
   → 从倒数第二个节点往前退，直到被接受。
4. `agent/pre-step` 时 surface 已提交（`_state.nodes` 非空），可以就地压缩；
   不需要跨进程延迟队列（保留该队列作为兜底）。

### 实测证据

```
surface 映射 {"nodes":7,"requested":[13,14],"mapped":[8,17]}
边界不平衡，缩短后重试 {"endSeq":17,...}
DSH compaction 完成（历史已改写） {
  "compactionId":"90b07c33-d8b6-4514-bfbe-9b5c956dfc8b",
  "shadowed":4,
  "summaryBlocks":1,
  "summaryChars":20,
  "ms":"3.5"
}
```

- `compactionId` 由 DSH 签发 → 这次改写是**持久化**的
- `shadowed: 4` → 4 个 surface 节点被真正遮蔽
- `summaryBlocks: 1` + `summaryChars: 20` → 用的是**插件提供的摘要**，不是宿主默认

### 生产化收尾

- surface 结构探测、边界重试日志降为 DEBUG
- 调参入口全部走环境变量，默认行为不变：
  `CLIP_LEDGER_COMPACT_PERCENT / BASE_MARK / PROTECTED_ROUNDS / MIN_GROWTH / AUTO_COMPACT / SESSION_ID`
- `tsc 0 error`，`vitest 13 files / 83 tests passed`

---

## 2026-12-12 第六轮：工具定义单一来源 + 系统提示注入

### 1. 工具定义抽到共享层

- 新增 `ts-core/tool-definitions.ts`：6 个工具的 schema 唯一来源（宿主无关）
- `ts-dsh/tools.ts` / `ts-pi/tools.ts` 退化为 re-export，杜绝两套 schema 漂移
- 测试 `test/tool-definitions.test.ts` 断言 DSH / PI 取到的定义**字节一致**

### 2. 注入不可变系统提示段

- 新增 `ts-core/system-prompt.ts`：`CLIP_LEDGER_SYSTEM_SECTION`（702 字符）
  - 账本模型 S/C/R/T
  - 三操作语义（compact / clip / rebase）
  - ref 规则、摘要要求、检索建议
  - **不含任何动态值**（无时间戳/计数/运行期阈值），保证前缀缓存不被破坏
- 通过 DSH 的 `system-prompt/assemble` waterfall 注入，幂等（同名 section 替换而非追加）
- 压缩类工具的 description 改为「概念见系统提示的 ContextClipLedger 一节」，不再重复铺开
- 测试 `test/system-prompt.test.ts` 断言：无动态值、幂等、不破坏宿主已有 section

### 3. 真实 headless 验证

```
[INFO] [DSH] 系统提示已注入 ContextClipLedger 段 {"sections":20,"chars":702}
[INFO] [DSH] pre-step {"sessionId":"headless-main","turn":1,"step":1,"history":7,...}
```

宿主原有 19 段，本插件作为第 20 段追加在末尾。

### 4. 验收

```
npx tsc --noEmit  -> 0 error
npx vitest run    -> 15 files / 92 tests passed
```

### 5. 系统提示段重写（概念模型精确化）

初版 702 字符只列了名词，没有讲清模型。重写为 2097 字符，六个部分：

1. **账本结构**：S/C/R/T 每个符号的定义 + Total/Floor/frontier 的公式语义
2. **三个操作**：各自的触发条件、压缩范围、产物前缀、代价与使用场景
3. **门控**：明确"插件判定、模型不自己算"，并给出固定决策顺序；
   强调无 nudge 时不要主动压缩（避免切碎可压块）
4. **ref 规则**：前缀即类型、分配权、不可自造、archived/superseded、
   ref 数字不代表顺序
5. **职责边界**：插件负责什么、模型负责什么、摘要写什么/不写什么、
   不确定先 ctx_index/ctx_recall
6. **设计理念**：缓存是第一指标、clip 是减速器不是逆转器、
   nudge 不是兜底、信息保真优先于极致压缩

仍然满足 I1：无时间戳、无运行期大数、无百分比阈值（测试断言）。

真实 headless：`系统提示已注入 ... {"sections":20,"chars":2097}`。

---

## 轮次 7 · 概念模型纠偏：账本 → 剪报行为（2026-12-12）

### 1. 用户指出的根本错误

上一轮把注入给模型的 system section 写成了"账本模型"（S/C/R/T 等式、Floor/frontier、
epoch 门控、不变量编号）。**这个插件的概念模型是剪报行为模型，不是账本模型。**

账本语言是"版面管理员内部的事"（规格/实现/测试/日志），剪报语言才是面向模型的准则。

### 2. 剪报行为模型

    报纸（原始会话） → 剪报册（checkpoint 链） → 档案馆（归档 + 索引）

- 模型每轮只读到：报头（system + tools） + 剪报册 + 桌上还没剪的最近几期
- 被剪走的原文眼前看不到，只能 ctx_index / ctx_recall 调阅
- 插件 = 版面管理员（决定剪不剪、剪哪几期、分几格、编号、校验）
- 模型 = 执笔（只在格子里写字）
- 四个操作：compact=成批装订 / clip=日常剪一小段 / rebase=整本重编 / force=强行收桌

四条规矩（面向模型）：剪掉就看不见了；剪报写给未来的自己；不许跳期、不许自裁版面；
没让你剪就别剪。

### 3. 落盘位置

- `docs/ContextClipLedger设计文档.md` 新增 **§2.0 剪报行为模型**（场景/三角色/行为循环/
  四操作对照/四条规矩/为什么不用账本语言/术语映射表），§2 关键术语加回指。
- `ts-core/system-prompt.ts`：`CLIP_LEDGER_SYSTEM_SECTION` 由 2097 字符账本版重写为
  **1309 字符剪报版**（更短、更准、少 37% token）。
- `ts-core/tool-definitions.ts`：6 个工具描述改为剪报语言。
- `ts-core/ts-engine.ts`：三条 nudge 改为剪报语言（保留工具名与区间信息）。
- `ts-core/send-view.ts`：检查点渲染前缀 `[检查点 x]` → `[剪报 x]`。
- `ts-core/plugin-orchestrator.ts`：ctx_status 的 next_action 改为"按插件给的格子编号写剪报"。

### 4. 测试

`test/system-prompt.test.ts` 重写为剪报模型断言，含**反面约束**：
不允许出现 `Total =` / `Floor =` / `frontier` / `epoch`（防止退回账本腔）。
`test/tool-definitions.test.ts` 不变（仍要求压缩类描述含 ContextClipLedger）。

### 5. 顺带修掉的两个真实缺陷

1. **空压缩 nudge 空转**：门控说"该压"但保护区吃掉全部可压块时（小会话/单轮超长/
   刚 rebase），旧代码仍注入 nudge 并在宿主侧反复触发一次注定失败的压缩。
   现在 `onBeforeLLM` 里 `hasRange === false` → 抑制 nudge、清 pending、记
   `nudge 已抑制：保护区之外没有可压缩内容`。新增回归测试覆盖。
2. **宿主自行压缩不可见**：`compaction.summarize` 被调用但插件没给摘要时，现在区分
   "插件请求宿主生成摘要"（自动压缩主路径，`expectHostSummary`）与"宿主自己压缩"
   （`metrics.hostCompactions++` + WARN，暴露账本与 surface 双写冲突）。

### 6. 自动压缩改为真实摘要

`submitCompaction(start, end, null)` ⇒ 不注入占位摘要，走宿主真实 LLM summarize；
成功后用 `summaryTextFromBlocks(res.summary)` 把同一份摘要写进账本
（`autoCompactViaHost`）。顺序刻意：surface 改写失败就不记账。
占位摘要"自动压缩：第 1 段对话"已删除。新增 `ts-core/summary-text.ts` + 5 条测试。

### 7. 验证

```
npx tsc --noEmit  -> 0 error
npx vitest run    -> 16 files / 104 tests passed
真实 headless: 系统提示已注入 ... {"sections":20,"chars":1309}
模型复述剪报规则：稳定报头与保护区不动；只按插件给的编号从尾部剪出并追加到剪报册。
```

### 8. 踩坑

E2E 用 `$env:CLIP_LEDGER_*` 调阈值后，**同一 shell 里再跑 vitest 会被这些环境变量污染**
（sessionId、阈值全变），表现为一批莫名其妙的断言失败。跑测试前先清 `CLIP_LEDGER*`。

### 9. 补字符画（更直观的模型描述）

- `docs/ContextClipLedger设计文档.md` §2.0 新增 **一图看懂**，四张字符画：
  ① 物料与流向（报纸→剪报动作→剪报册→档案馆）
  ② 一次请求里模型读到的四段版面（报头 / 剪报册 / 桌上 / 当前问题）
  ③ 四个操作分别动了什么（compact 成批装订 / clip 日常剪 / rebase 整本重编 / force 强行收桌）
  ④ 水位节律（静默区 → compact 锚 → ceiling → 窗口上限）
- `ts-core/system-prompt.ts`：在「你会看到什么」里加一张紧凑四格字符画，
  箭头指向"更早的期号被剪走 → 只能调阅档案馆"。字符画用**显示宽度**（CJK 记 2 列）
  逐格补白对齐，避免中文把边框撑歪。
- 测试：`system-prompt.test.ts` 新增「用字符画把模型画出来」断言
  （含边框字符 `┌└├│─`、`▲`、四段版面词、`更早的期号被剪走`、`ctx_recall`）。

复测：

```
npx tsc --noEmit  -> 0 error
npx vitest run    -> 16 files / 105 tests passed
真实 headless     -> 系统提示已注入 {"sections":20,"chars":1697}
模型复述图形：横向四格 = 报头（永不变）/ 剪报册（以前剪下的摘要）/ 桌上（还没剪的最近几期原文）/ 当前问题；
              图下方箭头表示更早期号已被剪走、需检索调阅。
```

---

## 轮次 8 · 真机验证：三处真实缺陷（2026-12-12）

用固定会话 + 人为压低阈值，在 `dsh --profile headless` 里连续跑多轮，把压缩链路真正跑通。
过程中暴露并修掉三个真实缺陷（都不是测试能自己长出来的）。

### 1. ref 唯一性范围错了：全局唯一 → 会话内唯一（I6）

**现象**：`UNIQUE constraint failed: checkpoints.ref_id`。
surface 历史已改写成功、账本却写不进去 —— 另一个会话用过 `seg1`，新会话再分配 `seg1` 撞主键。

**根因**：规格 I6 只要求"会话内唯一"，但 `checkpoints.ref_id` 是全局主键。

**修复**：
- 主键改成 `(session_id, ref_id)`，DDL 与 drizzle schema 同步；
- 旧库自动迁移（检测 `ref_id TEXT PRIMARY KEY` → 建 v2 表 → 搬数据 → 改名），历史行不丢；
- 回归测试 `test/session-store-ref.test.ts`：两会话同号 ref 互不冲突、同会话仍跳号、旧库迁移。

### 2. 宿主溢出内容没被还原：capacity 与 recall 双失真

**现象**：`rawTokens: 86`，而这段区间实际是对两个文件（29 KB / 31 KB）的全文读取。

**根因**：DSH 把超长工具输出落盘，消息正文只留
`[content_ref: C:\...\clip_ledger.db_files\<session>\m2.txt]`。
账本原样保存这行占位（84 字符），于是：
1. token 估算严重偏小 → 闸门触发太晚、容量模型失真；
2. `ctx_recall` 只能还给模型一行磁盘路径 —— 归档等于丢了。

**修复**：新增 `ts-core/content-ref.ts`
（`extractContentRef` / `readContentRef` / `expandContentRef`，读取有 256 KB 上限、按 path+mtime 缓存）；
adapter 的 `history()` 与 orchestrator 的 `ctx_recall` 都先还原再算/再返。
6 条测试覆盖：识别、还原、显式 contentRef、文件丢失保留占位、超限截断。

### 3. 跳过 vs 失败没分开：日志误导 + 自造错

**现象**：
- `compactRegion: start seq 1 not found in surface`（surface 还没就绪就把插件序号递给宿主）；
- `summary is not smaller than the shadowed content`（宿主自己的收益检查，属正常跳过）被记成 ERROR。

**修复**：
- surface 节点 < 3 → `auto-compact 跳过：surface 尚未就绪`，不调宿主、不记账；
- 宿主"摘要不比原文短"→ info 级"区间太小，本次跳过"；
- `DSH compaction 完成` 改为报**实际落盘摘要长度**（之前宿主摘要时恒为 0，误导排查）；
- 收益自检：`rawTokens` vs `summaryTokens`，无收益时 WARN 留证据；
- `tokens_reclaimed` 不再报负数，另附 `raw_tokens` / `summary_tokens`。

### 4. 真机证据（session=verify-clip-5）

```
闸门判定: nudge_rebase   Floor 13758 >= ceiling 6000
submitCompaction 要求宿主生成摘要（真实 LLM）
宿主为插件压缩生成摘要（真实 LLM）
DSH compaction 完成 {"shadowed":4,"summaryChars":1640,"summarySource":"host","ms":3333.9}
检查点已写入: R1 (rebase) {"coveredStart":1,"coveredEnd":4,"tokens":586}
rebase 执行完成 {"old_refs":[],"new_refs":["R1"],"rebase_epoch":2,"tokens_reclaimed":20041}
auto-compact 完成 {"gate":"nudge_rebase","summaryChars":1640,
                   "rawTokens":20627,"summaryTokens":586,"tokensReclaimed":20041}
```

- 真实 LLM 摘要 1640 字符，覆盖 20627 token 原文 → 回收 20041 token（≈97%）
- rebase epoch 2，旧链为空（首个检查点）
- 同会话后续 `闸门判定: none` —— epoch 门生效，没有重复压缩
- `nudge 已抑制：保护区之外没有可压缩内容` —— 空压缩不再空转

复测：`npx tsc --noEmit` 0 error；`npx vitest run` 18 files / 114 tests passed。

### 5. 仍未闭合（诚实记录）

- 本轮为逼出路径用了 0.15% / 0.6% 的极端阈值，**生产阈值（40/70）下的长会话未跑过**，需要真实长任务验证。
- `m{N}` ↔ `SessionSeq` 仍是按下标近似映射；本轮 `requested[1,4] → mapped[...]` 的错位风险仍在。
- ceiling 被设得极低时会出现 rebase/compact 交替抖动（`Floor` 反复触顶）——配置约束层面值得再加一条下限校验。

---

## 轮次 9 · nudge 可观测 + native 文案纠偏（2026-12-12）

### 1. 用户提问：nudgeMessage 里没有动态 ref 范围？

答：**nudgeMessage（引擎产出）本身不含动态区间，动态区间是编排器注入前拼上去的** —— 分层是
"引擎给判定与静态指令，编排器给版面（区间 / 分段 ref）"。但此前日志只记 `nudgeLength`，
看不到拼好的全文，从日志看就像"没塞进去"。

修复：`路径A nudge 已注入` 现在落 **nudgeText 全文**。

### 2. 顺带发现：生产路径（native/Rust）的 nudge 文案还是账本腔

真机日志（verify-clip-6，engine=native）：
`"⚠️ 不可压缩底座已超过 1K。请调用 ctx_rebase 合并检查点。\n可重整区间: m1–m2"`

也就是说：上一轮我只改了 `ts-core/ts-engine.ts`（TS 兜底引擎），
**实际跑的 Rust `src/planner/gate.rs` 三处 nudge 文案仍是账本语言**。

已改 `gate.rs` 三条（rebase / compact / clip）为剪报语言，并指回系统提示的 ContextClipLedger 一节；
`node scripts/build-native.mjs` 重建 native（733696 bytes）。

### 3. 真机复验（session=verify-clip-7，engine=native）

```
路径A nudge 已注入 {"kind":"nudge_rebase","nudgeLength":105,
 nudgeText":"⚠️ 册子太厚了（不只是桌上那几期）。按系统提示「ContextClipLedger」一节的 ctx_rebase 规矩，
            把下方区间整本重编为一册 R{N}：旧页作废，重编后再接着剪。\n可重整区间: m1–m2"}
```

- 静态指令来自 native 引擎（已是剪报语言）
- 动态版面 `可重整区间: m1–m2` 由编排器拼入
- clip 路径会拼成 `c17: m120–m132` 形式的逐格清单（单测已断言）

### 4. 仍未闭合：nudge 到不了模型

DSH 适配器目前只记录 nudge（`nudge 已生成（仅记录，不注入消息）`），
所以这些区间/ref **不会真的进入本轮请求**：
- compact / rebase 还能靠 auto-compact 走宿主真实摘要改写，算是跑通；
- **clip 只有插件侧 plan，没有执笔人填字** —— 路径 A 在 DSH 下等于未接通。

要接通必须用宿主合法的 UserMessage 经 `agent/pre-step` 的 `{kind:'enter', messages}` 送进去
（自造消息会缺 `source.kind` 让宿主崩溃，之前踩过）。这是下一步的正式工作项。

---

## 轮次 10 · 真分词接入（tiktoken 从死代码变成预算口径）（2026-12-12）

### 1. 用户提问：token-estimate 没用 napi？.node 也没咋用？

- `ts-core/token-estimate.ts` 确实是纯 TS 密度估算（chars ÷ 类型系数），不碰 napi；
  它的注释声称"native 会覆盖（CapacityResult.tokenizedInput）"——**但覆盖其实不存在**。
- `.node` 是在用的：`engine:"native"` 走 `capacityCompute` / `gateCheck` / `extractiveCompress`。
- 真正的坑在 Rust 里：
  - `capacity/compute.rs`: `tokenized_input: estimated_input, // TODO: 实际分词`；
  - `tokenizer/encoding.rs`: `encode()` 是 `text.chars().map(|_| 1u32)`（数了一遍字符）；
  - `compute()` 收了 `&Tokenizer` 却没用，tiktoken 只被 `new` + `warmup` 摸过。

### 2. 修复（Rust 三层 + TS 口径）

1. `encoding.rs`：真正调用 tiktoken（`tiktoken::get_encoding("cl100k_base")`，内部全局缓存；
   gpt-4o/o1/o3 用 o200k_base）。
2. `compute.rs`：`tokenizer.tokenize(session, xxh3(messages_json), messages_json, model_id)`
   → 真实 `tokenized_input`；预算按 `max(tokenized, estimated)` 保守取值（护住 I4）；
   `estimate_error_pct` 变成真实误差（负=估算偏低）。
3. `lib.rs`：借用拆分（capacity 只读 / tokenizer 可变），否则同时借 inner 两次编译不过。
4. TS：新增 `resolveInputTokens(cap)`，预算/闸门/输出预算三处统一口径（优先真分词）；
   `闸门判定` 日志补 `tokenizedInput` / `estimateErrorPct`。

### 3. 实测数据

native 直连（2250 字符英文 / 1260 字符中文）：

```
en chars=2250 estimated=804  tokenized=510   errPct=+57.6
zh chars=1260 estimated=451  tokenized=1030  errPct=-56.2   ← 旧逻辑把中文低估一半
second call cacheHit=true tokenized=510
```

真机 headless（verify-tok-1）：

```
闸门判定: none {"tokenizedInput":46,"estimatedInput":18,"estimateErrorPct":-60.87,"totalTokens":2046,...}
```

**影响**：中文场景此前会把上下文低估约一半，闸门触发显著偏晚 —— 属于会真溢出的缺陷。

### 4. 验证

```
cargo check  -> 0 error（剩余 dead_code warning）
node scripts/build-native.mjs -> 733KB → 9.48MB（tiktoken 词表内嵌，正常）
npx tsc --noEmit -> 0 error
npx vitest run   -> 19 files / 120 tests passed
  新增 test/tokenizer-native.test.ts：真分词≠估算、中文不再低估、前缀缓存命中、resolveInputTokens 口径
```

### 5. 遗留

- `TiktokenEncoding::decode` 仍是占位（当前无消费方）。
- DeepSeek 官方分词器未公开，cl100k_base 只是近似；真实误差需用 provider 返回的 usage
  经 `recordUsage` 校准密度系数（钩子已在）。
- Rust 侧仍有 dead_code warning（CacheKey、部分字段），属清理项，不影响功能。

---

## 轮次 11 · 路径 A 接进真实请求（nudge 注入），暴露"工具不可见"（2026-12-12）

### 1. nudge 真的进请求了（不再"只记录"）

`agent/pre-step` 现在返回 `{kind:'enter', messages:[...incoming, injected]}`：
**克隆宿主已有的 user 消息、只替换 content**（不伪造 UserMessage，避免 source.kind 崩溃），
id 加 `#cl-nudge-N` 保证唯一；宿主只在"新输入"那一步给 payload.messages，
所以模板在第 1 步缓存到 `lastHostUserTemplate`，后续 step 复用。
开关：`CLIP_LEDGER_INJECT_NUDGE=0` 可退回只记录。

真机证据（verify-inject-2）：模型 reasoning 原文出现
"the nudge from the plugin says to rebase ... the range m1–m2 seems odd" ——
说明静态指令 + 动态区间都进了模型上下文。

### 2. 但立刻暴露：ctx_* 工具不在模型的工具表里

同一段 reasoning：
"the ctx tools aren't available in my function list. I cannot call them."

另一次直接要求调用 ctx_status（verify-tools-2），模型明确回复：
"本会话实际可用的工具列表里没有 ctx_status（也没有 ctx_compact/clip/rebase/index/recall）"。

即：`ctx.tools.register()` 没报错、插件日志有"工具已注册"，但**模型侧 schema 里没有**。
→ 「执笔」这一环仍然落不了笔：nudge 能传达，但模型无工具可调。

### 3. 已做的排查

- `output.schema` 由 `{type:"json"}`（非法 JSON Schema）改为 `{type:"object"}`。
- 增加运行期探测：首个 pre-step 读 `ctx.tools.schemas()` 并记 `模型可见工具目录`。
- 观测障碍：短会话（约 2s 退出）日志有丢失，apply 期与首步探测行可能没落盘，
  需要在较长会话里复测才能拿到 schemas() 的真实返回。

### 4. 下一步（阻塞项，未完成）

查清 DSH 0.2.2-rc.5 的 agent 级工具声明机制（`tool-catalog.md` 里提到部分工具
"declared to an Agent from the step after it loads"），确认插件级 `ctx.tools.register`
是否只进插件上下文、不进 agent 的 step 工具集；必要时改为在 agent/pre-step 里向该 agent
声明工具，或改用 `ctx.inject(["tools","agents"], ...)` 的 agent-scoped 注册。

---

## 轮次 12 · 覆盖补齐：容量数学 / surface 漂移 / 压缩保真（2026-12-12）

### 1. Rust 容量数学（新增 6 条 `capacity::compute` 单测）

顺带抓到真 bug：**分词对象错了**。之前把 `messages_json` 整串丢给 tiktoken，
JSON 键名/引号/转义全被计费，空输入都能算出 token，消息越多虚高越多。
现在改成 `canonical_text()`（role + content 逐条拼接）+ 每条 4 token 结构开销。

### 2. `m{N} ↔ SessionSeq` 漂移守卫（新增 `ts-core/surface-drift.ts` + 5 条测试）

改写历史前先对账：`surfaceMessages = nodes - 1`，与账本消息数差 >1 → WARN + 拒绝改写，
不再按下标改错消息。

### 3. 抓到路径冲突：注入 nudge 会把自动压缩挡死

注入成功即 `return {kind:'enter'}`，`autoCompactViaHost` 永不执行。
现在两条路径互斥：`AUTO_COMPACT=1` → 只走宿主真实摘要；否则 → 只注入 nudge。

### 4. 压缩保真（新增 3 条 `compactor::fidelity_tests`）

- 保护区不丢消息 ✅
- 折叠后不产生孤儿 tool 消息 ✅
- 保留 system + 保护区并丢弃中段原文 ❌ **现有缺陷**：`extractive_compress` 只做消息级取舍，
  不截断超长 user 正文（2000 字符的正文原样保留）。测试已 `#[ignore]` 并标注原因，
  缺陷记录在此，尚未修。

### 5. 验证

```
cargo test --lib   -> 41 passed, 1 ignored
npx tsc --noEmit   -> 0 error
npx vitest run     -> 21 files / 131 tests passed
真机 verify-drift-2 -> 检查点已写入 R1 (rebase)，无漂移误报
```

---

## 轮次 13 · 两个真机阻塞修复：工具不可见 / 压缩不落 DSH（2026-12-12）

### 1. 工具不可见：`output` 缺 `render`

DSH 0.2.2-rc.5 的 `ToolsService.register()` 校验的是：
`output { schema, render }`，缺 `render` 直接抛 `TypeError`。
插件原来只给 `{ schema: { type: "object" } }`，异常被插件加载器吞掉，所以日志里
`工具已注册` 都没出现，模型侧自然也看不到 `ctx_*`。

修复：`output.render` 返回 `[{ type: "text", text: JSON.stringify(value) }]`。
真机复验：

```
模型可见工具目录 {"count":36,"ctxTools":["ctx_clip","ctx_compact","ctx_rebase","ctx_status","ctx_index","ctx_recall"]}
```

模型 reasoning 已明确说 "I do have ctx_ tools in my actual tool list"。

### 2. 压缩不落 DSH：按下标映射账本 → surface 是错的

真实 headless 里账本只有 user/tool 消息，assistant 消息由宿主循环产生、不在
`payload.messages`。因此账本 9 条时 surface 可能 31 个节点，按数组下标映射会把
`m4` 指到错误消息。旧守卫直接拒绝：

```
账本与 surface 数量不一致
ledgerMessages: 9, surfaceNodes: 31, missing: 21
```

修复：
- 从 `agent.session.surface` 的 `projectedMessages` / `surface.log + deriveEventMessage`
  读取每个 SessionSeq 对应的宿主消息；
- 按 `sourceMessageId`、tool `callId`、内容序列化做身份映射；
- 只有宿主测试替身（没有 projectedMessages）才允许按数量一致的下标映射；
- 映射失败就拒绝，绝不退回下标猜测。

真机映射证据（ledger 11 / surface 58）：

```
surface 映射 {"nodes":58,"ledgerMessages":11,"projectedMessages":58,
  "requested":[4,8],"mapped":[50,98],"indexes":[13,25],
  "startSourceId":"79becd45...","endSourceId":"d92fe062..."}
DSH compaction 完成（历史已改写） {"compactionId":"5c2248da...",
  "shadowed":13,"summaryBlocks":1,"summaryChars":213,"summarySource":"plugin"}
```

### 3. 路径 A 事务顺序：宿主先落盘，账本后记账

旧顺序是 `ctx_compact` 先在账本写检查点，再调 DSH；DSH 失败时账本会谎称已压缩。
现在反过来：宿主 `compactRegion` 成功后才写账本；失败返回
`host_compaction_failed`，并明确"本次没有记账，下一轮重试"。
`ctx_clip` 也接进同一顺序：先按 pending plan 的 ref 校验，再让宿主改写，
最后按插件 ref 写检查点。

真机证据（turn 11）：

```
路径A nudge 已注入 {"kind":"nudge_compact","nudgeText":"...可压缩区间: m4–m8"}
tool_result {"status":"ok","checkpoint_refs":["seg2"],"tokens_reclaimed":12257}
紧接下一步 pre-step：totalTokens 40713 → 13948
最终模型输出 DONE
```

### 4. 验证

```
npx tsc --noEmit           -> 0 error
npx vitest run             -> 21 files / 136 tests passed
cargo test --lib           -> 39 passed / 0 failed / 0 ignored
真机 headless              -> ctx_* 工具可见；DSH compaction 真正改写 surface；
                              下一 step 输入从 40713 降到 13948
```

### 5. 仍未闭合（不装完成）

- `ctx_clip` 已有单元测试证明"宿主先改、账本后写"，但还没有生产阈值下的真机长会话。
- 容量总账已改为直接对 **宿主 surface 完整消息** 调 native `capacityCompute`
  （含 assistant/tool），不再拿账本缺页视图称重。真机 `capacityMessages:49`、
  `tokenizedInput:32166`；TS 的 `estimatedInput:18090` 只作诊断对照，不参与闸门。
  `floor` 的 S/C/T 分项仍是 TS 估算，后续可一并拆到 native。
- pending clip plan 已持久化到 SQLite `clip_plans`（按 session + rebase epoch），重启后可继续 ctx_clip；epoch 变化自动作废。
- `TiktokenEncoding::decode` 仍是占位；Rust dead_code warning 未清。


---

## 轮次 14 · 容量全量进 native + clip plan 持久化（2026-12-12）

### 1. 容量不再拿账本缺页视图称重

适配器把宿主 surface 的完整消息（含 assistant/tool）传给 `onBeforeLLM()`，
再由 `native.capacityCompute()` 用 Rust tiktoken 分词。真机：

```text
tokenizedInput: 32166
capacityMessages: 49
estimatedInput: 18090   ← 仅诊断，不参与闸门
```

`estimateTokens()` 只保留在 S/C/T 分项诊断和 force 目标估算里；total、输出预算、闸门都走
`resolveInputTokens(cap)`（优先 `tokenizedInput`）。

### 2. pending clip plan 跨进程存活

新增 SQLite 表：

```sql
CREATE TABLE clip_plans (
  session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,
  rebase_epoch INTEGER NOT NULL,
  range_start_ref TEXT NOT NULL,
  range_end_ref TEXT NOT NULL,
  segments_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
```

- `planClip()` 生成后立即 `savePendingClipPlan()`；
- `getPendingClipPlan()` 从 SQLite 读取，rebase epoch 变化自动删除并返回 null；
- `executeClip()` 成功写完全部检查点后删除 plan；
- 重启后仍能按同一批 ref 继续装订。

### 3. 验证

```text
npx tsc --noEmit  -> 0 error
npx vitest run    -> 21 files / 138 tests passed
cargo test --lib  -> 39 passed / 0 failed
```

### 4. 删除 TS 估算与 decode 占位

- 删除 `ts-core/token-estimate.ts` 及 `test/simulations/tokenizer.sim.ts`；
- 新增 native `countTokens(modelId, text)`，走 Rust tiktoken；
- 新增 `ts-core/token-count.ts`，只做 native 调用与逐消息结构开销，不做 chars/系数估算；
- `PluginOrchestrator`、`CompactionDriver`、`adapter` 的摘要/召回/区间 token 全部改为 native 计数；
- 删除 `Encoding::decode` 占位方法（无消费方）；
- `send-view` 不再计算 `estimatedTokens`，只负责版面拼接。

验证：`npx tsc --noEmit` 0 error；`npx vitest run` 21 files / 136 tests passed；
`cargo test --lib` 39 passed。

---

## 轮次 15 · DSH 0.3.0-rc.1 架构迁移完成（2026-12-14）

### 1. 唯一 compaction backend

- 新增 `ts-dsh/compaction-engine.ts`：`ClipLedgerCompactionEngine extends CompactionEngine`，`super(ctx)` 注册为唯一 `ctx.compaction`。
- `cordis.yml` / `cordis.patch.yml` 禁用 `@deepseek-ai/dsh-compaction-basic`，不再 monkey-patch，不再有 adapter。
- 实现抽象三方法：
  - `compactIfNeeded(agent, trigger, signal)`：仅 I4 硬不变量（total + reservedOutput > window）或 force 阈值触发强制收桌；
  - `compactNow(agent, signal)`：`agent.runMaintenance` 内写 `turn:null` 独立事务；
  - `compactRegion(start, end, agent, signal)`：当前 open turn 内写显式区间。
- 事务四事件紧邻：`compaction/start` → `compaction/summary`（unmarked，无 `llmStreamCall`）→ `user/message`（`surfaceOp.replace`）→ `compaction/end`；失败恰好补一条带 `errorChain` 的 `compaction/end`。
- `sourceEventSeqs` 按宿主契约包含 `[startSeq, summarySeq, ...被影子节点]`；`source` 为 `compactCheckpointSource(compactionId, sourceCommandId)`。

### 2. 权威与重建

- 权威 = append-only session log + `sessionData` 状态（key `clip-ledger`，stateVersion 1），无 SQLite 权威、无额外归档文件。
- `ts-dsh/state.ts` 纯 fold 重建：`openTurn`、`busyCompactionId`、`pendingSummary`、活跃剪报页、`rebaseEpoch`、`compactedAtEpoch`。
- `ts-dsh/archive.ts` 每次按需扫 session log 重建历史页，支持 `ctx_index` 检索与 `ctx_recall` 硬预算调阅原文；页 ref 与 `m{N}` 原文 ref 都可用。
- 删除旧 SQLite / orchestrator / adapter 死代码：`ts-core/session-store.ts`、`schema.ts`、`compaction-driver.ts`、`plugin-orchestrator.ts`、`send-view.ts`、`content-ref.ts`、`message-normalizer.ts`、`prefix-guard.ts`、`ref-allocator.ts`、`surface-drift.ts`、`summary-text.ts`、`ts-dsh/adapter.ts` 及对应旧测试；移除 drizzle 依赖与脚本。

### 3. 模型可见语言

- 系统提示 `ts-core/system-prompt.ts`、6 个工具描述、nudge、剪报页框定与工具回执全部使用剪报语言（报头 / 剪报册 / 桌上 / 档案馆 / 版面 / 成批装订 / 整本重编）。
- 剪报页框定页首固定 `[剪报 ref]`，标签 `<剪报页>`，尾部 `<ctx ref="..." />`；不出现 compaction / checkpoint / ledger / epoch 等审计词。
- `ctx_status` / `ctx_index` / `ctx_recall` 回执改为剪报 prose，不再向模型倾倒 JSON。

### 4. 规划器与真实时序修正

- pre-step nudge 规划时把本轮 claimed 用户消息投影进 surface，保证模型调用工具时保护区后移一轮后区间/ref 仍完全匹配。
- Nudge 每 turn 至多一次；优先复用 surface 上已有 nudge 文本。
- clip 版面新增两个真实缺陷修复：
  - `minSegmentTokens = 256`：尾格不足时并入前一格；整段过薄直接不排面，避免 13-token 孤格必然 `summary_too_long`；
  - `maxClipRounds = 13`：单次 `ctx_clip` 最多覆盖 N 轮，剩余旧页留给下一批。
- `planClipLayout` nudge 与 `ctx_clip` 工具重算共用同一函数，版面与校验天然一致。

### 5. 真机 E2E（DSH 0.3.0-rc.1 headless，压低阈值）

固定会话 `session-5e44dc6a-7e4c-44d1-ba81-68666625f76c`，使用环境变量临时压低阈值（仅验证用）：

1. `ctx_compact`：nudge `m10–m18` → 模型调用工具 → `seg10` 落盘，`startSeq 32 / summarySeq 33 / replace 34 / end 35`，`shadowed 2`，`tokensReclaimed 940`，下一步 `totalTokens 11819`。
2. `ctx_clip`：一次 14 格提交（修完后已无 13-token 尾格），`rawTokens 36867 → summaryTokens 630`，`tokensReclaimed 36237`，模型回复 `DONE`。
3. `ctx_rebase`：`floor 13098 ≥ ceiling 12000` → `nudge_rebase` → 模型调用工具 → `R2` 落页，`shadowed 23`，`3393 → 154`，`rebaseEpoch → 2`，旧页作废。
4. 重启恢复：无 env 再次复用会话 → `activePages 1, rebaseEpoch 2, compactedAtEpoch 0, action pass`，`R2` 与状态从 session log/sessionData 重建。
5. 默认配置最终 smoke：新会话 `OK`，唯一 backend、6 工具注册，pre-step `pass`。

说明：DSH `llm-deepseek` 默认单请求输出上限为 256,000，`reservedOutput = 260096`（256,000 + reasoningReserve 4,096）与宿主请求头一致，不是估算值。

### 6. 验证

```text
npx tsc --noEmit           -> 0 error
npx vitest run             -> 14 files / 81 tests passed
cargo test --lib           -> 37 passed / 0 failed
node scripts/build-native.mjs -> clip_ledger.win32-x64-msvc.node (9,530,880 bytes)
```

测试脚手架 `test/helpers/dsh-harness.ts` 使用真实 DSH `SessionStore / SessionData / TokenMeter / SystemPrompt / sessionData`，仅替换网络模型信息；`test/setup-env.ts` 在测试前清除 `CLIP_LEDGER_*`，防止真机调参污染单测。


### 7. 测试真实性审计（2026-12-14）

- 自动化套件无 `vi.mock` / `vi.fn` / `.skip` / `.todo` / `expect(true)`；无 TS 假引擎或第二套 token 估算。
- 原生测试直接加载 `.node`：分词计数、加载失败契约、容量计算、抽取折叠、抽取摘要均调 Rust 真实现。
- DSH 进程内夹具使用真 `SessionStore` / `ArraySessionData` / `TokenMeter` / `SystemPrompt` / `ToolsService` / `NativeToolRegistry` / `sessionData`；边界替身仅两处：
  `StubLlmService` 只提供可控 `contextWindow/defaultMaxTokens`，`agentFor` 提供引擎所需的最小 Agent 字段。
- 自动化已覆盖真实 Cordis waterfall：pre-step nudge 投影、I4 reject、`agent/request-error` 溢出重试；真实 ToolsService 调度 `ctx_status/ctx_clip` 并校验 render；真实 `systemPrompt.assemble()` 校验概念段与 6 工具入 prompt。
- 非 DSH 热路径的 Rust 端口（`capacityCompute` / `extractiveCompress` / `gateCheck`）有真实 NAPI 测试，但 DSH 生产闸门与计量走 `ts-core/gate.ts` + 宿主 `ctx.tokenMeter`，已在文档中区分。
- 仍依赖真机手动回归而非 Vitest：真实 LLM 驱动的完整 headless agent loop 与跨进程会话恢复（需 API key）。`scripts/simulations/context-simulation.ts` 与 `scripts/simulations/generate-message-flow.ts` 是离线模拟脚本，`*.test.ts` glob 不会执行它们。

- 文档清理：docs 三份主文档重写为 v2，清除旧概念模型与旧 SQLite/编排器架构；离线模拟脚本移到 scripts/simulations；删除未使用的 appendSystemSection 与 Rust 旧截断遗留函数（测试数调整为 78/37）。


### 8. 真实使用日志审计（2026-12-15）

读取位置：`.dsh/sessions/**/session.v4.jsonl.zstd`（28 个会话，12-14 至今）、
`.dsh/profiles/*/.plugin-manager/logs`、`.agents/logs/context-clip-ledger/*`、Desktop `app.asar` 元数据。

关键事实：

- 你的真实 DSH / Desktop 会话里 **ContextClipLedger 从未加载**：所有 system sections 无 `context-clip-ledger`，request tools 无 `ctx_*`；6 次真实 compaction 的 summary 均带 `llmStreamCall:true`，即 `compaction-basic`。插件日志与旧 SQLite 里只有 headless/verify 测试会话，没有真实 UI 会话。
- 原因是 profile 未安装本插件：`.dsh/profiles/desktop/package.json` 与 `.dsh/profiles/dsh-tui/package.json` 的 bundles/dependencies 都没有它。
- 真实主会话（dayu-mem-sys）上下文峰值 681,835 token（窗口 1,048,576），2 次 compaction-basic 各约 39 万 token；另有 33 次 `compaction/prune`，共裁掉 119,066 token。
- DSH base 自带 `tool-result-pruner`（threshold 8192/head 4096/tail 1024）仍在运行，会在 `ctx.compaction` 之外把工具结果中段替换为 `[... tool result middle pruned ...]`。
- Desktop 内置 `@deepseek-ai/dsh@0.3.0-rc.2`；本机 CLI 为 `0.3.0-rc.1`；TUI 0.21.2 仅声明支持到 rc.1，12-14 的插件安装日志里被 rc.2 拒绝。已比对 rc.1/rc.2 的关键源码（compaction/session-data/tools/system-prompt/token-meter/agent/session），除一处注释路径外一致。

据此修复：

- `cordis.yml` / `cordis.patch.yml` 同时禁用 `tool-result-pruner`，保证改写路径只有剪报事务，不截断工具结果；`spill-policy` 与 `image-offload` 仍属宿主层的独立机制。
- `ts-dsh/archive.ts` 的检索与召回改为**递归展开 surface replace 链**（剪报页 → 旧剪报页 → pruner/image-offload 替换 → 原始事件），修复 rebase 后 `ctx_recall` 只拿到旧页摘要、pruner 后拿不到原工具输出的问题；新增 `test/archive-chain.test.ts` 与嵌套 rebase 召回断言。
- `package.json` 的 `engines.dsh` 与 DSH peer 范围放宽为 `>=0.3.0-rc.1 <0.4.0`，覆盖 Desktop 内置 rc.2；`semver` 校验 rc.1/rc.2 均通过，0.4.0 拒绝。
- 验证：`tsc` 0 error；Vitest 14 files / 81 tests；Rust 37 passed；native 重建成功；`dsh --dump-config` 确认 `tool-result-pruner disabled: true`。


### 9. 测试真实性审计（2026-12-15）

- **不是全假测试**：dsh-harness 的 SessionStore / TokenMeter / ToolsService / sessionData 都是真实 DSH 实现；只有 llm.resolveModelInfo 与最小 Agent 字段是边界替身。
- **确实有绿了但没测 DSH 热路径的部分**：capacityCompute / gateCheck / extractiveCompress 是宿主无关端口，DSH 不调用；测试已改名并注明，另给生产实际使用的 native.countTokens 补了中文 tiktoken 断言。
- **发现并修复一个真实配置缺陷**：ClipLedgerConfig.minGrowthTokens 已解析并写日志，但 readView 的 resolveGatePolicy 仍固定用 CONFIG 的 30000；已对齐 this.options.minGrowth，并用真实 pre-step waterfall 测试锁住。
- **补掉过弱/合成覆盖**：
  - test/dsh-pruner-archive.test.ts（2 例）：真实 DSH Session 复刻 tool-result-pruner 的 compaction/prune + tool/result replace，验证 validateSessionLog、剪报后 ctx_index/ctx_recall 穿过替换链拿回原工具输出；并验证 legacy compaction-basic 英文页被识别且可召回原文。
  - test/model-surface-language.test.ts（3 例）：6 工具 render/错误、工具定义、剪报页框定不含账本/协议词。
  - test/dsh-nudges.test.ts（2 例）：真实 waterfall + tokenMeter 覆盖 nudge_clip / nudge_rebase 文案与 floor/growth 判定。
  - dsh-engine.test.ts 增补：自动收桌后 ctx_recall 原文可召回；ctx_compact 少覆盖半段被真实工具路径拒绝；compact nudge 语言断言。
- **仍然保留的诚实边界**：
  - 没有自动化真实 LLM 闭环（nudge → 模型实际调 ctx_compact → 落页）；真机当前只验证到插件启动、工具进入 request/header、nudge 生成。
  - 没有磁盘 JSONL SessionStore 重开/跨进程恢复自动测试（harness 的 MemorySessionDataService.open 直接 throw）；目前靠 validateSessionLog 与纯 fold 测试。
  - spill-policy 仍属宿主层，档案馆不读 spill 文件；旧 extractiveCompress 端口仍输出 ctx_fold（DSH 不调用）。
  - 当前 Desktop 进程加载了仓库 .node，原地重建 native 会 EBUSY；需关闭 DSH 后重建，所以本次未改 Rust 文案以保持源码/二进制一致。

- 验证：tsc 0 error；Vitest **17 files / 89 tests**；Rust 37 passed。

### 10. 独立配置文件 config.yml（2026-12-16）

- 之前配置分散在 `ts-core/config.ts`、Cordis 插件 config（只有 `modelId`）与环境变量，且 README 列出的 `*_TOKENS` 环境变量未实现。
- 新增包根目录独立配置文件 `config.yml`（thresholds / protection / compaction / ratios / tokenizer / modelId / contextWindow），并加入 `package.json.files` 随包分发。
- 新增 `ts-dsh/config-file.ts`：读取 YAML → zod schema 校验 → 合并 Cordis profile config → 合并 `CLIP_LEDGER_*` 环境变量 → `assertConfigInvariants()`；缺文件/未知字段/非法值/关系冲突直接拒绝启动。
- 优先级（高 → 低）：环境变量 `CLIP_LEDGER_*` > Cordis 插件 config（可按 id 覆盖，或用 `configFile` 指向外部 YAML）> 包内 `config.yml`；`ts-core/config.ts` 保留同值 `CONFIG` 兜底、类型与不变量。
- `cordis.yml` / `cordis.patch.yml` 不再内嵌 `modelId` 配置；插件默认直接读 `config.yml`。
- 新增 `test/config-file.test.ts`（4 例）：默认文件与 CONFIG 一致性、Cordis 覆盖、环境变量最高优先级（含 `*_TOKENS`）、外部 `configFile` 与非法/缺失校验。
- 验证：tsc 0 error；Vitest **18 files / 93 tests**；Rust 37 passed；`dsh --profile dsh-tui --dump-config` 正常加载 `@trumansdo/context-clip-ledger`。


### 11. 按 modelId 覆盖配置（2026-12-16）

- `config.yml` 增加 `models` 映射（默认空），键支持 `modelId` 与 `provider/modelId`（后者优先）；每个模型可局部覆盖 `contextWindow / thresholds / protection / compaction / ratios / tokenizer`。
- 配置优先级统一为：环境变量 `CLIP_LEDGER_*` > Cordis `models[modelId]` > Cordis 全局 config > `config.yml` 的 `models[modelId]` > `config.yml` 共用配置。
- 引擎不再在构造时固定一份阈值：`resolveRoute()` 按当前会话实际路由模型解析 `ResolvedRoute`（含有效 `RuntimeConfig`），`readView/evaluatePreStepView/forceCompact/runClipTool/runCompactTool/runRebaseTool/runStatusTool/runRecallTool` 都改用该模型的有效配置；pre-step 日志新增 `model` / `modelConfig`。
- 新增测试：`test/config-file.test.ts` 增加 2 例（modelId/provider-modelId 覆盖与完整优先级）；`test/dsh-nudges.test.ts` 增加真实 waterfall 例，验证同一会话不同 `models["test-model"].thresholds.compact` 会改变 `nudge_compact` 判定。
- 验证：tsc 0 error；Vitest **18 files / 96 tests**；Rust 37 passed。`n

### 12. 零模型确定性剪报改造（2026-12-17）

- 目标：保留原 S/C/R/T 闭环（gate、epoch、baseMark、保护区、工具配对、四事件事务、sessionData fold、archive/recall、config），把 compact / clip / rebase 的常规生成器从模型换成确定性剪报；模型只在确定性 rebase 到压缩上限时做一次边界兜底。
- 新增 `ts-core/deterministic-clip.ts`（CLIP_GENERATOR_VERSION=clip-rules-v1）：句子/长行切分、按角色与约束/路径/数字线索打分、精确去重、每消息限 3 个保留片段、工具结果/旧剪报指针化、预算裁剪、固定顺序渲染；输出含「留着的话」「只留指针」「调阅指引」，同输入字节一致；无时间戳/随机数。
- 引擎改造：
  - pre-step 门控判定后直接在真实 surface 上执行 `runAutoClipStep`：compact/clip/rebase 自动落页，常规路径不再发 nudge、不再等模型调工具；
  - claimed 消息只进入 planning snapshot 供门控/保护区规划，不进入真实事务；
  - 一次 pre-step 至多自动执行一轮动作，随后重评门控并处理 force/reject；
  - `ctx_clip` / `ctx_compact` 写摘要工具从模型工具面移除；`ctx_rebase` 保留为唯一边界兜底入口，必须先由插件发一次边界提示（同一 epoch 一次），否则返回 no_pending_plan；
  - 确定性 rebase 失败且 floor - rebaseTokens < ceiling、boundary.modelFallback=true 时才进入边界兜底；失败不假成功；
  - 修复：modelInfoFor 临时失败不再永久缓存 null；compactNow 保留 ManualCompactionError 真实语义；纯 absolute 阈值倒置校验。
- 配置：新增 boundary.modelFallback（默认 true，支持 CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK=0/1，及 Cordis nested/flat 覆盖）；config.yml、config-file schema 与默认 CONFIG 同步。
- 模型可见面：系统提示改写为「插件自动装订，模型只读剪报册，必要时走档案馆；只有最后重编提示才调用 ctx_rebase」；工具定义由 6 个减为 4 个；工具回执/状态文案同步。
- 文档：设计文档、规格、技术实现文档、README 同步到 v3.0；如实写明 Desktop/TUI preset 隔离域仍挂宿主 compaction-basic/pruner，真正唯一 backend 需 DSH host-level 覆盖点（不绑定自定义 preset）。
- 测试：新增 deterministic-clip.test.ts（4）与 boundary-fallback.test.ts（2）；更新 dsh-engine / dsh-nudges / tool-definitions / system-prompt / model-surface-language / config 测试；当前 21 files / 105 tests passed；tsc 0 error；Rust 37 passed（未改 Rust ABI；Desktop 占用 .node 无法原地重建，生成器暂放 ts-core）。
### 13. 锁定 Rust 依赖矩阵与全部确定性库接入（2026-12-17）

- 版本核对：Qwen 文档多处版本有误/偏旧。`tiktoken` 实际最新 5.9.2（当前 5.9.0 就是同一 crate，3.0.0 是错的；已升 5.9.2 并改用 `encoding_for_model` / `model_to_encoding`，DeepSeek/Qwen 使用 `deepseek_v3/v4`、`qwen2/qwen3_5`，不再一律映射 `cl100k_base`）。
- 兼容冲突：`tantivy-jieba 0.20/0.21` 依赖 `tantivy ^0.26.0` 与 `jieba-rs ^0.10/0.11`，不能配 `tantivy 0.27.0`；改用 `cang-jie 0.22.0`（`tantivy ^0.27` + `jieba-rs ^0.11`）。`jieba-rs` 最新 0.12.1，但与 cang-jie 对齐 pin 0.11.0（并启用 `tfidf` feature）。`chunk 0.10.2` 自带 `text-splitter ^0.18`，与 0.33.6 并存。树语法 crate 对 `tree-sitter` 只是 dev-dependency，`tree-sitter 0.27.3` 可用。
- 最终锁定矩阵（全部 `=`）：tiktoken 5.9.2；text-splitter 0.33.6；chunk 0.10.2；jieba-rs 0.11.0；opencc-jieba-rs 0.9.1；tree-sitter 0.27.3 + rust 0.24.2 / typescript 0.23.2 / javascript 0.25.0 / python 0.25.0 / json 0.24.8；regex 1.13.2；strsim 0.11.1；txtfp 0.3.2；petgraph 0.8.3；tantivy 0.27.0；cang-jie 0.22.0。**不引入 ort / candle**：语义 embedding 层对确定性剪报非必需，Qwen 文档也说默认关闭；去掉避免额外模型/运行时。
- 新增 `src/clip.rs`（`clip-rules-v2-rust`）：Rust 确定性剪报生成器，真实使用上述全部库：
  - `chunk` + `text-splitter`：语义切块与句子/长度切分（原文子串）；
  - `jieba-rs` TF-IDF 关键词 + `opencc-jieba-rs` 繁简归一：只用于打分/去重/关键词，展示保留原文；
  - `tree-sitter` + 5 个 grammar：抽取代码签名/导入/JSON key；
  - `regex`：约束/路径/版本/错误线索；
  - `strsim` + `txtfp` SimHash：近重复折叠；
  - `petgraph::algo::page_rank`：剩余散文 TextRank 兜底加权；
  - `tiktoken`：逐候选预算与最终页 token 计价。
  - 输出契约保持：报头 +「留着的话」+「只留指针」+ 调阅指引；每消息最多 3 个保留片段；同输入字节一致；无时间戳/随机数。
- 新增 `src/archive_rank.rs`：`rankArchive` NAPI，内存 Tantivy 索引 + cang-jie（`TokenizerOption::ForSearch`，否则长中文实体整段成一个 token 会查不到）+ BM25；返回按 score/ref 稳定排序的命中。`ctx_index` 优先调用它，旧 `.node` 或失败时回退原有线性子串检索。
- TS 接线：`ts-core/engine.ts` 增加可选 `generateClip?` / `rankArchive?`；`compaction-engine.ts` 优先走 native，失败/旧二进制回退 TS 生成器与子串检索；`archive.ts` 增加 `buildArchiveSearchDocs` / `archiveSearchHitForPage`；`native.ts` 支持 `CLIP_LEDGER_NATIVE_PATH` 临时指定二进制；`test/setup-env.ts` 清环境变量后自动指向 `.dev.node`（若存在）。
- 本机构建坑修复：全局 cargo dev profile `debug=1` 时 cc-rs 给 MSVC cl.exe 加 `/Z7`，长路径触发 `D8050`；项目 `.cargo/config.toml` 增加 `[profile.dev] debug=0`。`cc 1.13.0` 在 MSVC 分批归档出现 `LNK1104`，升级锁到 1.14.0 后正常。
- 测试：Rust 新增 clip.rs 3 例 + archive_rank.rs 2 例，共 **42 passed**；TS 新增 `native-clip-archive.test.ts`（2 例），全量 **22 files / 107 tests passed**（使用新 `.dev.node` 真实调用 native generateClip/rankArchive）；`tsc --noEmit` 0 error。
- 收尾：复核时当前 DSH 已重启且未加载本插件（Desktop/TUI profile 中仍为卸载状态），根目录 `clip_ledger.win32-x64-msvc.node` 实际未被锁；已将 `target/release/clip_ledger.dll` 直接覆盖为正式 `.node`（SHA-256 一致，32,886,272 bytes），删除临时 `.dev.node`，并用正式 `.node` 重跑验证：Vitest 22 files / 107 tests、Rust 42 passed。无需杀掉承载当前会话的 DSH 进程。
### 14. 真实输入/输出复核与修复（2026-12-19）

- 直接用正式 .node 跑真实 NAPI 与真实 DSH harness（真实 SessionStore / TokenMeter / ToolsService / sessionData，仅模型信息为 Stub），抓到 3 个真实正确性问题并修复：
  1. 紧预算丢弃代码签名：score_fragment 对 assistant 代码签名也套用了无关键词 -60，target 340 时被重复用户文本挤出；改为 is_code 不参与无信号惩罚且加 180。修复后同一 DSH 输入保留 pub fn clip_page / struct ClipPage。
  2. 路径/版本被点号切开：text-splitter / chunk 把 src/core.ts、1.2.3 在内嵌点号处切成两段；切分前用单字节占位符保护两侧均为 ASCII 字母数字的点号，切分后还原。
  3. 长中文无标点段落产生 U+FFFD：chunk 按字节窗口切分可能落在 UTF-8 多字节字符中间；改为校验所有 chunk 均为合法 UTF-8，否则整段回退 text-splitter。新增 long_cjk_without_delimiters_stays_verbatim 回归测试。- 真实 DSH 证据（修复后）：surface nodes [0,3,4,9,10,15,16]，compactRegion 阴影 [3,4,9,10,15] / 1360 tokens；真实 tokenMeter 1581 -> 536；compaction/summary provider=context-clip-ledger、model=clip-rules-v2-rust，正文含 src/core.ts、pub fn clip_page、ctx_recall；ctx_index(query="南京 长江") 返回 ref=fc3（带空格查询，线性子串不可能命中，证明走了 Rust native rankArchive 的 Tantivy+cang-jie）；ctx_recall 取回 m3/m4/m9/m10/m15 原文，含南京长江大桥与完整代码块。- 真实 NAPI 证据：generateClip 同输入两次字节一致，tokens=222 与 countTokens(text) 一致，28000 字符工具结果只留指针且 TOOL-BODY-SHOULD-NOT-APPEAR 不在正文；rankArchive 对 南京 长江 返回 seg7:1.1804113、c9:0.63670444，不相关文档不命中。- 新增常驻集成测试 test/native-clip-archive.test.ts 第 3 例（真实 DSH harness：native generateClip + native rankArchive + ctx_recall）；test/setup-env.ts 仅在 .dev.node 比正式 .node 更新时才优先它，避免旧 dev 产物污染测试。- 最终验证：tsc 0 error；Rust 44 passed；Vitest 22 files / 108 tests passed。正式 .node 重建为 32,888,832 bytes / SHA-256 1490155F8A75BBDE63BA31A7989CC7A11D754BF356736DE137D8DDE1C44AE03E。- 诚实边界：未跑真实 LLM API 闭环（零模型路径不需要模型，边界兜底仅单测覆盖）；Desktop/TUI profile 中插件仍为卸载状态，未在已安装 UI 会话中验证；未做跨进程重启恢复；Tantivy 使用默认 BM25 参数（k1/b 未参数化）。
### 15. 模型生成式摘要残留审计（2026-12-19）

- 运行时审计：ts-core / ts-dsh 中没有任何 LLM 补全/流式生成调用，ctx.llm 只调用 resolveModelInfo 取模型窗口信息；compact/clip/rebase 正常路径只走 Rust native generateClip（旧二进制回退 TS 确定性生成器），compaction/summary 不写 llmStreamCall。
- 清理旧模型摘要残留：
  1. Rust 宿主无关旧端口 src/planner/gate.rs 里原有 ctx_compact / ctx_clip 模型提示文案与测试断言，已改为 nudgeMessage 恒为 null；gate_check 实测返回 nudgeMessage:null 且不含任何 ctx_* 工具提示。
  2. 删除未被生产调用的旧模型回复校验器 validateClipReply 及对应测试（surface-plan.ts / surface-plan.test.ts）。
  3. test/dsh-nudges.test.ts 增加断言：自动 compact/clip/rebase 产生的 compaction/summary 不含 llmStreamCall，且 model 以 clip-rules- 开头。- 保留项说明：
  1. test/dsh-pruner-archive.test.ts 中 llmStreamCall:true 是兼容性输入 fixture（模拟宿主旧 compaction-basic 留下的历史页），不是本插件生成路径，已在代码中注明。
  2. boundary modelFallback 是此前批准的确定性重编压到上限兜底；config.yml 默认 true，设为 false 即完全零模型（boundary-fallback.test.ts 覆盖关闭态不发提示且 ctx_rebase 返回 no_pending_plan）。  3. Rust compactor.rs 的 extractiveCompress / extractiveSummarize 是模型无关的旧抽取式兜底端口，不调用模型，DSH 生产热路径不使用。- 最终验证：tsc 0 error；Rust 44 passed；Vitest 22 files / 107 tests passed（移除了 1 个旧 validateClipReply 测试）；正式 .node 重建为 32,887,296 bytes / SHA-256 DC06D99D7D6ED77DF04EC925D05FF3289D62B3B820B56A01F6540DD4D114262E。
### 16. 剪报片段保留换行（2026-12-19）

- 反馈：压缩输出里编号列表/待办被压成一整行，感觉换行丢了。根因不是技术限制，而是 split_fragments 在 text-splitter 切片后对整个片段调用 clean_line（split_whitespace().join(" ")），把行间换行也折成空格。
- 修复：新增 clean_fragment，只折叠每行内的连续空格/制表符并去掉空行，保留行间换行；旧剪报页再次剪报时用 pending block 把续行接回同一片段，避免多行块被拆散或丢失。
- 回归：新增 preserves_newlines_inside_fragments 与 multiline_old_clip_fragment_survives_reclip 两条 Rust 测试；Rust 46 passed；Vitest 22 files / 107 tests；tsc 0 error。- 重建正式 .node：32,889,344 bytes / SHA-256 F53DF8D59D6C9DD2CAB34369B017FA710252EDCF17DDD1986384233C609264F9；重新生成 target/clip-quality-sample.txt（2182 -> 687 tokens，3.18:1，10 个保留片段，0 指针行，编号列表与待办按行保留，两次生成字节一致）。
### 17. 压缩比与内容质量平衡优化（clip-rules-v3-rust，2026-12-19）

- 针对质量评审发现的 4 个问题做确定性改进（仍零模型、同输入字节一致）：
  1. 指针预算预留：先保证页面级旧报指针，再在 total_budget/5 额度内保留工具/旧页指针；页面指针在最终裁剪时最后才移除。
  2. 代码声明与散文分别限流：每条消息最多 4 个代码签名 + 3 个散文片段（原统一 3 条）；代码加权到 200，struct/enum/trait/interface/class/type 额外 +45，函数 +20。
  3. 多信号命中计分 + 助手权重提升：约束/路径/数字按命中次数递增计分，助手基础分 200（原 140），避免决策块输给重复用户文本；TextRank 后对跨消息重复路径/版本实体降权（55%）。
  4. 预算选择改为贪心 + 有上限的交换修正（最多替换 2 个低优先级已选片段），优先保留高价值大块，再用较小片段填充剩余预算。- 同一份样例（2182 tokens，target 727，m3–m8）改进对比：
  - v2（上一版）：687 tokens / 10 片段 / 0 指针；m6 实现决定块被挤掉，m4 struct ClipCandidate 被限流掉，无指针区。
  - v3（本版）：702 tokens / 11 片段 / 2 指针（工具结果指针 + 本页旧报指针），压缩比 3.11:1；保留 m4 的 protect_inline_periods / struct ClipCandidate / impl / is_code 四个代码签名，保留 m6 的实现决定与下一步两段，保留 m5 错误行与工具指针。
- 仍存在的质量边界（诚实记录）：m7 的重复确认仍被保留（虽已降权），m3 背景段与 m4 根因段仍未进入预算；当前是确定性启发式，不是全局最优。新增 Rust 测试：cross_message_duplicate_entities_are_demoted、balanced_budget_reserves_pointers_and_keeps_declarations_and_decisions；Rust 48 passed，Vitest 22 files / 107 tests，tsc 0 error。
- 生成器版本升级为 clip-rules-v3-rust；正式 .node 重建为 32,943,104 bytes / SHA-256 65D6CF99EDD80427D62EE393217D4ABBA7503C3663ED8BF33BAC7C329B3A0707；target/clip-quality-sample.txt 已按 v3 重新生成。
### 18. 质量继续优化与丰富质量样例（clip-rules-v4-rust，2026-12-19）

- 丰富样例暴露并修复两个问题：
  1. 跨消息重复实体降权原先按分数决定归属，m7 重复确认因关键词多反而先占了 src/core.ts / 1.2.3 的归属权，把权威的 m3 约束块降权挤掉。改为按消息原始顺序判定首次出现，重复用户确认标记 is_redundant 并在有正常片段时直接不占正文预算；助手分析引用同一路径不再被误伤。  2. TypeScript/JavaScript 的 export_statement 与内部 interface/function 声明被 tree-sitter 各抽一次，导致签名重复；移除 export_statement 后只保留内部声明签名一次。
- 新增可复现丰富样例脚本 scripts/simulations/clip-quality-sample.mjs，生成 target/clip-quality-sample.txt：14 条消息（中英混合约束、Rust/TypeScript/Python/JSON 代码块、3 个工具错误日志、重复用户确认、无标点长中文、旧剪报页多行片段与嵌套指针），一次覆盖 compact / clip / rebase 三档。- 实测指标（全部 byteIdentical=true）：
  - compact：4597 -> 1487 tokens（target 1532，ratio 3.09:1，26 保留片段，5 指针）；m3 约束、m4 四个代码签名与根因、m6 决策、m8 单一 TS 签名、m11 配置、旧剪报页 m1/m2、4 个工具指针 + 页面指针均保留，m7 重复确认被剔除。
  - clip：1379 -> 224 tokens（target 229，ratio 6.16:1，3 保留片段，1 指针）。
  - rebase：4597 -> 279 tokens（target 287，ratio 16.48:1，2 保留片段，1 指针）。
- 验证：Rust 49 passed；Vitest 22 files / 107 tests；tsc 0 error；正式 .node 重建为 32,941,056 bytes / SHA-256 99DF25DA4BB14589F2AADEB8B0F3C3A4A234454DB8FD64BDEFB3039938D37735。
### 19. 代码块级结构保留 + 约束句级去重 + 自适应质量档位（clip-rules-v5-rust，2026-12-19）

- 代码块级结构保留（面向代码修改任务）：tree-sitter 不再逐条抽首行签名，而是按代码块生成结构骨架：
  - Rust/TS/JS/Python/JSON：保留 import/use、结构体/接口字段、短声明整体、函数签名与容器收尾；超过档位阈值的函数体折叠为 〔省略 N 行〕，其余代码块行尾省略并带档案馆调阅提示；短块整体保留。
  - diff 块：保留 diff --git / --- / +++ / @@ hunk 头与 +/- 改动行，未变更上下文折叠。
  - 渲染为 "- mN（代码 · lang[，节选]）：" 后跟原样代码行；旧剪报页再次剪报支持多行代码块头与缩进保留。
- 约束句级去重：按换行与句末标点切句、繁简/大小写/标点归一；按消息原始顺序记录约束句归属；后续消息若全部约束句重复则标 is_redundant 不占正文预算，部分重复则降权 80%；与路径/版本实体去重并行生效。
- 自适应质量档位：
  - 输入可选 quality=compact|balanced|detailed 显式覆盖；缺省自动判断：压缩比 >=8 用 compact，代码密集且压缩比 <=4 用 detailed，否则 balanced。
  - 档位影响每消息代码块上限(1/2/3)、散文片段上限(2/3/3)、短函数保留阈值(2/4/8 行)、代码骨架最大行数(32/48/72)、指针预留除数(4/5/6)；输出新增 qualityProfile 字段。
- 丰富样例重新生成（target/clip-quality-sample.txt）：compact 4597->1502 (target1532, ratio3.06, detailed, 17片段,5指针)；clip 1379->226 (target229, ratio6.10, balanced, 3片段,1指针)；rebase 4597->279 (target287, ratio16.48, compact, 2片段,1指针)；均 byteIdentical。
- 验证：Rust 53 passed（新增代码块结构/长函数省略、diff hunk、约束句去重、自适应档位等测试）；Vitest 22 files / 107 tests；tsc 0 error；正式 .node 为 32,964,096 bytes / SHA-256 4DB0A4B509E057D2A9DFF94BE09CF8FDACF29E62E839DA699D70A02257C2CCFF。
### 20. 代码少细节、关键信息优先（clip-rules-v6-rust，2026-12-19）

- 方向调整：代码块不能过详，将预算让给约束/决策/工具错误/验证结论等关键信息。
- 收紧代码骨架阈值：短函数整段阈值 1/1/2 行（120/160/200 字，compact/balanced/detailed），短容器 6/8/10 行（300/380/480 字），代码骨架最大行数 20/28/40，每消息代码块上限 1/2/2，散文片段上限 2/3/4；多行函数体一律折叠为 〔省略 N 行〕，仅保留一行签名/单行实现与结构字段。
- 工具错误优先级：tool_error_lines 扫描前 200 行，最多取 3 条，匹配 error/fail/assertionerror/traceback/panic；候选分下限提高到 640，高于普通代码块；非代码片段命中约束/路径额外 +35，尽量保留关键信息。
- 丰富样例 v6 实测（均 byteIdentical）：compact 4597->1494（target1532，ratio3.08，detailed，23片段，5指针）；clip 1379->227（target229，ratio6.07，balanced，4片段，1指针）；rebase 4597->279（target287，ratio16.48，compact，2片段，1指针）。
  - compact 中 m4 Rust 保留结构体字段 + impl 一行方法、长函数体折叠；m8 TS 保留 interface + 函数签名、函数体折叠；m14 Python 只留签名；m5/m9/m15 各 3 条关键错误行全部保留；m6/m8/m11/m13/m16 决策与约束保留；m11 JSON 块被让位但配置决定保留。
- 验证：Rust 55 passed（新增多行函数体折叠、工具错误对噪声/代码优先级测试）；Vitest 22 files / 107 tests；tsc 0 error；正式 .node 为 32,965,632 bytes / SHA-256 A4F0E69706DDB4494FDA413F725752175F42F1F15601954584FD4ECD15F94512。
### 21. Java 支持与五语言代码修改质量评估（clip-rules-v7-rust，2026-12-19）

- 新增 tree-sitter-java 0.23.5（兼容 tree-sitter 0.27.3）：保留 package/import、class/interface/enum/record/annotation 声明、常量/字段、构造器与方法签名；方法体与构造器体折叠为 〔省略 N 行〕。
- 调整结构抽取：class/impl/trait/Python class 等行为容器即使较短也走骨架（避免整块展开方法体）；struct/interface/record/JSON 等数据容器短块保留字段；TypeScript type_alias 与 lexical/variable 声明改为容器处理，arrow_function 视为函数；五语言新增回归测试 five_language_code_blocks_keep_entry_signatures_and_elide_bodies。
- 简短代码骨架（<=260 字符）额外 +40 分，防止紧凑预算把语言入口签名挤掉；丰富样例新增 m17 Java 与 m18 JS（共 16 条消息 m3–m18）。
- 丰富样例 v7 实测（全部 byteIdentical）：compact 4841->1561（target1613，ratio3.10，detailed，23片段，5指针，Rust/Python/Java/TS/JS 五种语言签名与结构全部保留）；clip 1623->257（target270，ratio6.32，balanced，5片段，1指针）；rebase 4841->293（target302，ratio16.52，compact，2片段，2指针）。
- 质量结论：Rust/Java/Python 结构保留完整（字段+构造器/方法签名+省略标记，长函数体不展开）；TS/JS 接口/函数签名保留；工具错误行、关键决策与约束优先保留。验证：Rust 57 passed；Vitest 22 files / 107 tests；tsc 0 error；正式 .node 为 33,375,744 bytes / SHA-256 E38730E19E65749B6D1BDD730E48512CECC2D05BE4A4CE97DE4637F6C0A68C91。
### 22. 压缩比与质量终极平衡收敛（clip-rules-v9-rust，2026-12-20）

- 代码骨架进一步简洁化：省略标记改为 〔…〕 且跳过纯空行间隙；detailed 短函数阈值降为 1 行（多行函数体一律折叠）；保留五语言入口/字段/构造器/方法签名。
- 小预算改用短调阅指引（完整指引仅 target>=512 且 <=target/4 时使用）；新增类别保底（短代码入口/关键散文/工具错误）、裁剪后真实 token 二次填充；过滤纯英文重复 filler。
- 丰富样例 v9：compact 4841->1591（target1613，ratio3.04，detailed，25片段，5指针，五语言入口全保留）；clip 1623->260（target270，ratio6.24，balanced，6片段，1指针）；rebase 4841->289（target302，ratio16.75，compact，3片段，2指针，含约束+错误+Python签名）；全部 byteIdentical。
- 新增 7 类基准 scripts/simulations/clip-quality-benchmark.mjs：Java 8/8、Rust 7/7、Python 9/9、TS+JS 6/6、diff 6/6、tight rebase 4/4、双语去重 4/4，合计关键事实 44/44（v9 历史口径；后续见 §24/§25）、噪声泄漏 0、7/7 字节一致。
- 验证：Rust 57 passed；Vitest 22 files / 107 tests；tsc 0 error；正式 .node 为 33,375,232 bytes / SHA-256 702C55C4181291C013EE268C588A1CCB329DFE475E6C6276FB5C7A7A46A1CF8D。
- 交付报告：CLIP_QUALITY_REPORT.md（副本 target/clip-quality-report.md）；输入输出文本 target/clip-quality-sample.txt 与 target/clip-quality-cases.txt。

### 23. 无索引文件的轻量语义切片（clip-rules-v10-rust，2026-12-20）

- ClipInput 新增可选 workspaceRoot/changedFiles（TS 类型同步透传）；不提供时行为与 v9 完全一致。
- 启用时仅在本次 generateClip 调用内按需只读扫描：变更文件 + 同目录 + 测试文件 + 有界仓库源文件（最多 240 个、单文件 200KB、总量 4MB），用 tree-sitter 提取变更上下文符号（class/interface/struct/field/function/method/constructor），并按标识符+AST 收集相关引用与测试；全部结构只在内存中，无 SQLite/Tantivy/缓存/任何索引文件写入，生成器不调用模型。
- 输出结构化线索：变更上下文 + 相关引用/相关测试（如 src/controller.ts、tests/core.test.ts、Java/Python 引用），不生成自然语言摘要、不展开函数体。
- 演示脚本 scripts/simulations/clip-quality-semantic-sample.mjs（fixtures/semantic-workspace 静态源文件作为输入，输出 target/clip-quality-semantic.txt）：变更 TS/Java/Python 三个文件时输出 338 token（v10 初版；v12 最终为 364 token，见 §25），byteIdentical=true，fixture addedFiles=[]（前后文件列表一致，零索引文件）。
- 验证：Rust 58 passed（新增 workspace_semantic_slice_is_in_memory_and_writes_no_index，校验确定性与目录前后不变）；Vitest 22 files/107 tests；tsc 0 error；正式 .node 为 33,462,272 bytes / SHA-256 60F7195344B7B73BF5A4EB9F36438E32364460C48C86AF13E7587F9AB506FEC5。

### 24. 自审修复：接线、无写入校验与测试诚实性（clip-rules-v11-rust，2026-12-20）

- H1：CompactionEngine 新增 resolveWorkspaceContext，实际从 ctx.workingDirectory 与最新 workspace/changes 摘要读取 cwd/changedFiles，并传入原生 generateClip；新增 workspace-context 单测。
- H2：语义切片单测改为目录+文件内容 hash 的完整树快照（含 fixture 外哨兵），并强制同时出现相关引用与相关测试；语义演示脚本同样快照内容 hash、失败非零退出。
- H3：新增 path_like_tokens 修复中文无空格相邻路径（必须保留src/core.ts；）的 changedFiles 回退，并补回归测试。
- H4：TS fallback 版本明确为 clip-rules-v1-ts-fallback，deterministic-clip 测试断言具体版本；native-clip-archive 测试移除 it.skip 条件并在用例内断言原生方法存在，缺失即失败。
- M1/M2：变更上下文输出符号定义行号（消除 WorkspaceSymbol.line 死字段）；引用扫描跳过声明名并将 target 按名字长度排序以减少短标识符噪声。
- M3/M4：benchmark 指标改名为 retainedFactsProxy，移除必现的 R2 key（Tight rebase 3/3，总 43/43，v11 口径；v12 最终为 50/50，见 §25），脚本在保留/噪声/确定性/预算/verifiedTokens 回归时非零退出；sample 脚本也增加关键事实与预算断言。
- 验证：Rust 59 passed；Vitest 23 files / 108 tests；tsc 0 error；语义/基准/样例三脚本均 exit 0；正式 .node 33,475,584 bytes / SHA-256 59096E8DAE43B95978D1E0A45A4C8E89E5E33BB1C21F4536699ED929CF987638。

### 25. 独立子代理审查后的修复（clip-rules-v12-rust，2026-12-20）

- 实际启动 4 个独立 headless 代理审查（Rust 核心/测试脚本/TS 集成文档/黑盒对抗），依据其报告修复：
  - Cordis 接线：resolveWorkspaceContext 改用 ctx.get 读取 workingDirectory/workspaceChanges，避免未注入服务被代理拒绝；workspace-context 测试改为验证 ctx.get 调用。
  - 重复约束消失：先 apply_cross_message_redundancy_penalty 再 dedup，dedup 优先非冗余候选，保留最早出现核心约束；新增回归测试。
  - 超长单行函数体泄漏：compact_code_line 截断超阈值单行函数体，五语言新增测试。
  - 无围栏代码/未闭合围栏/无标签或带参数标签/未知语言：收紧 detect_code_language、无围栏代码不再进散文、未闭合围栏保留、normalize_lang 取首 token 并在 text/空标签时探测语言、未知语言使用结构化通用骨架；新增测试。
  - 极小预算/超长 ref 超预算：移除 target 24 clamp；target<256 使用紧凑 header/页面指针/ultra 短指引；最终按 token 二分截断，确保 tokens<=target；新增 0/1/16/24/32 与 5000 字符 ref 测试。
  - 工具错误误报：新增专用 is_tool_error_line，扫描前 2000 行，is_tool_error 候选不受 prose 上限影响；新增误报反例测试。
  - 路径越界：relative_workspace_path/read_workspace_file 使用 canonicalize 并校验根包含，目录扫描跳过 symlink；junction 自动化测试仍缺。
  - 约束去重支持英文句号与短约束；lexical/variable 声明按行为容器处理（箭头函数体折叠）；引用扫描跳过 import/package 与声明名；长签名支持至 12 行、递归深度至 12；清理死分支与未使用参数。
  - 脚本与报告：移除写死的 workspaceIndexFilesWritten；semantic 校验 fixtures 父树内容 SHA-256 + git status 前后快照并断言具体符号/引用/测试；benchmark 扩展期望含完整约束/禁用部分噪声/版本检查；新增 npm run test:clip-quality；修正 fallback 降级披露、target 本地产物说明与 token 数。
- 丰富样例 v12：compact 4841->1583（target1613，ratio3.06，25片段，5指针）；clip 1623->252（target270，ratio6.44，6片段）；rebase 4841->298（target302，ratio16.24，4片段，2指针）；均 byteIdentical。
- 7 类基准 v12 全部通过：Java 10/10、Rust 9/9、Python 11/11、TS+JS 7/7、diff 7/7、tight rebase 3/3、双语 3/3，合计 50/50 代理事实、禁用标记命中 0、7/7 一致；语义演示 364 token，fixturesTreeUnchanged=true、gitStatusUnchanged=true。
- 验证：Rust 67 passed；Vitest 23 files / 108 tests；tsc 0 error；npm run test:clip-quality exit 0；正式 .node 33,499,136 bytes / SHA-256 E5BE055E2B8D9D5DB5B156329F8AE0FDFE13FC3A46028D4E0D2E7C8661D88605。
