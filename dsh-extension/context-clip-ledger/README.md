# ContextClipLedger

DSH 0.3.0-rc.1 / rc.2 的剪报式上下文压缩 backend：Rust NAPI 单引擎 + DSH session log / sessionData 投影。
没有第二条压缩路径，没有 SQLite 权威，不改模型提供方。

## 它做什么

- 作为唯一 `ctx.compaction` 注册（`ClipLedgerCompactionEngine extends CompactionEngine`），composition 禁用 `dsh-compaction-basic` 与 `tool-result-pruner`。
- 用 `ctx.tokenMeter.measure(session)` 称重，按闸门决定：成批装订（`ctx_compact`）、日常贴页（`ctx_clip`）、整本重编（`ctx_rebase`）。
- 每次落页写紧邻四事件：`compaction/start` → `compaction/summary`（unmarked）→ `user/message replace` → `compaction/end`；被剪原文永不删除。
- 模型可见文本一律剪报语言：报头、剪报册、桌上、档案馆、版面；审计词只留在代码、事件、日志、规格。
- 重启后从 session log + `sessionData` 状态 `clip-ledger` 重建；档案馆（`ctx_index` / `ctx_recall`）按需扫日志还原历史原文。

## 快速使用（开发期 overlay）

在插件目录内：

```powershell
node scripts/build-native.mjs
dsh --profile headless --patch cordis.yml "你的任务"
```

`cordis.yml` 禁用 `compaction-basic` / `tool-result-pruner` 并插入本插件，插件参数来自包内 `config.yml`，只影响本次命令；要在 DSH Desktop / TUI 里长期生效，必须把本包作为 bundle 安装到对应 profile（`~/.dsh/profiles/desktop` 或 `dsh-tui`）。`cordis.patch.yml` 是 bundle 安装用 patch。

## 工具

| 工具 | 用途 |
|---|---|
| `ctx_clip` | 按插件给的版面逐格写剪报 |
| `ctx_compact` | 成批装订整段旧报纸（每册一次） |
| `ctx_rebase` | 册子太厚时整本重编，旧页作废 |
| `ctx_status` | 查看报头 / 剪报册 / 桌上厚度与待写版面 |
| `ctx_index` | 在档案馆检索旧页或原文预览 |
| `ctx_recall` | 按页 ref 或 `m{N}` 调阅原文（硬预算，不切片） |

工具均按 DSH 规则串行调度（未声明 concurrency-safe）。

## 关键配置

配置按以下优先级合并（高 → 低）：

1. **环境变量 `CLIP_LEDGER_*`**：用于真机回归/诊断，最高优先级。
2. **Cordis 按模型覆盖 `models[modelId]`**：profile 的 `cordis.patch.yml` 里可按实际模型覆盖。
3. **Cordis 插件全局 config**：profile 的 `cordis.patch.yml` 里按 `id: context-clip-ledger` 覆盖；可用 `configFile` 指向另一份独立 YAML。
4. **`config.yml` 的 `models[modelId]`**：按模型覆盖共用配置。
5. **`config.yml` 共用配置**：所有参数的默认值与注释都在这里；由 `ts-dsh/config-file.ts` 读取，经 zod schema 与 `assertConfigInvariants()` 校验。`ts-core/config.ts` 的 `CONFIG` 保留同值兜底与宿主无关类型。

模型覆盖键按 `provider/modelId`（如 `deepseek-official/deepseek-flash`）优先于裸 `modelId`（如 `deepseek-flash`）匹配；运行时用当前会话实际路由到的模型解析，pre-step 日志会记录命中的 `model` / `modelConfig`。

profile 覆盖示例（`~/.dsh/profiles/<profile>/cordis.patch.yml`）：

```yaml
- id: context-clip-ledger
  config:
    modelId: deepseek-flash
    thresholds:
      compact: { percent: 35, absolute: 0 }
    configFile: D:/path/to/my-context-clip-ledger.yml   # 可选：改用外部独立文件
```

在 `config.yml` 里按模型覆盖共用配置示例：

```yaml
models:
  deepseek-flash:
    contextWindow: 1048576
    thresholds:
      compact: { percent: 40, absolute: 0 }
    protection:
      reasoningReserve: 2048
  deepseek-official/deepseek-v4-pro:
    contextWindow: 200000
    thresholds:
      compact: { absolute: 50000, percent: 0 }
```

`config.yml` 主要参数（1M 窗口默认值）：

| 参数 | 默认 | 环境变量 |
|---|---|---|
| `modelId` / `contextWindow` | `deepseek-chat` / `null` | — |
| `thresholds.compact` | 40% / 400,000 | `CLIP_LEDGER_COMPACT_PERCENT` / `CLIP_LEDGER_COMPACT_TOKENS` |
| `thresholds.clip` | 70% / 700,000 | `CLIP_LEDGER_CEILING_PERCENT` / `CLIP_LEDGER_CEILING_TOKENS` |
| `thresholds.force` / `reject` | 85% / 95% | `CLIP_LEDGER_FORCE_PERCENT` / `CLIP_LEDGER_REJECT_PERCENT`（也支持 `*_TOKENS`） |
| `protection.recentRounds` | 3 | `CLIP_LEDGER_PROTECTED_ROUNDS` |
| `compaction.baseMark` | 0.2 | `CLIP_LEDGER_BASE_MARK_PERCENT` |
| `compaction.minGrowth` | 30,000 | `CLIP_LEDGER_MIN_GROWTH` |
| `compaction.granularity` | 50,000 | `CLIP_LEDGER_GRANULARITY` |
| `compaction.minSegmentTokens` / `maxClipRounds` | 256 / 13 | `CLIP_LEDGER_MIN_SEGMENT_TOKENS` / `CLIP_LEDGER_MAX_CLIP_ROUNDS` |
| `protection.reasoningReserve` | 4,096 | `CLIP_LEDGER_REASONING_RESERVE` |
| `contextWindow` 覆盖 | 模型信息 / header | `CLIP_LEDGER_WINDOW` |

环境变量用于诊断与真机回归；测试运行时 `test/setup-env.ts` 会清除 `CLIP_LEDGER_*`。
## 目录

- `config.yml`：独立配置文件（全部参数默认值与注释）。
- `ts-core/`：宿主无关的规划、闸门、剪报框定、工具契约、系统提示、配置类型与兜底。
- `ts-dsh/`：DSH backend、sessionData 状态、surface 快照、档案馆、工具适配、独立配置加载与覆盖合并。
- `src/`：Rust NAPI 引擎（tiktoken 分词、容量、抽取式摘要）。
- `test/`：Vitest；`test/helpers/dsh-harness.ts` 使用真实 DSH SessionStore / SessionData / TokenMeter / SystemPrompt / ToolsService / NativeToolRegistry。
- `docs/` 与 `PROGRESS.md`：规格、设计与迭代记录。

## 构建与验证

```powershell
node scripts/build-native.mjs   # cargo build --release + 复制 .node
npx tsc --noEmit
npx vitest run
cargo test --lib
```

本地开发时 `@deepseek-ai/*` 通过 peerDependencies 由 DSH 宿主提供；本仓库的 `node_modules/@deepseek-ai` 用 junction 指向宿主安装（`node_modules` 不入库）。




