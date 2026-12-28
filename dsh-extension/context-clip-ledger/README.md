# ContextClipLedger

DSH 0.3.0-rc.1 / rc.2 的剪报式上下文压缩 backend：常规 compact / clip / rebase 零模型、确定性剪报生成；仅在确定性重编到达压缩上限时，允许一次受控边界模型兜底。没有 SQLite 权威，不改模型提供方。

## 它做什么

- 作为 ctx.compaction 注册（ClipLedgerCompactionEngine extends CompactionEngine），根层 composition 禁用 dsh-compaction-basic 与 tool-result-pruner，无 monkey-patch。
- pre-step 门控自动执行：
  - 成批剪报（compact）：旧桌面按输入大小切成 1..N 张 c{N} 页（首次批量不受 maxClipRounds 限制）；
  - 日常补页（clip）：本 epoch 首批完成后，新增够了自动补 c{N} 页（单批受 maxClipRounds 限制）；
  - compact / clip 共用统一剪报流水线，按输入区间大小输出 1..N 张 c{N} 页；
  - 整本重编（rebase）：底座顶到 ceiling 时自动重编成 R{N}；
  - 以上全部由 Rust `src/clip.rs` 确定性生成（旧 `.node` 缺失 `generateClip` 时才回退到 `ts-core/deterministic-clip.ts` 的 v1 简化 fallback；fallback 不具备五语言结构骨架、自适应档位与工作区语义切片，属能力降级），不调用模型、不发 nudge。
  - Rust 生成器锁定栈：text-splitter / chunk / jieba-rs / opencc-jieba-rs / tree-sitter（Rust/Java/Python/TS/JS/JSON）/ regex / strsim / txtfp / petgraph / tiktoken 5.9.2。
- 质量评估与输入输出：见 `CLIP_QUALITY_REPORT.md`、`target/clip-quality-sample.txt`、`target/clip-quality-cases.txt`；复现脚本 `scripts/simulations/clip-quality-sample.mjs` 与 `scripts/simulations/clip-quality-benchmark.mjs`。
- v12 无索引轻量语义切片：CompactionEngine 通过 Cordis `ctx.get` 无注入依赖读取 workingDirectory 与最新 workspace/changes 摘要，把 workspaceRoot/changedFiles 传入原生 generateClip；本次调用内纯内存只读扫描，不写任何索引/缓存文件；演示见 target/clip-quality-semantic.txt。
- 剪报页正文只含：原文片段 + 确定性工具摘要 + 指针 + 省略标记 + 调阅指引，不调用模型生成叙事；文件工具结果（read/grep/edit/write/apply_patch/glob）会抽取「工作描述 + 文件路径/行号/命中位置/改动文件」等文件感知信息；通用工具（cua_run_code/team_task/skill 等）保留截断后的任务/代码/状态/文件范围描述；无法判断工作内容的大输出才回退指针。预算很紧时优先保住工具工作摘要，不保留大段文件正文，完整原文仍进档案馆；同输入字节一致；不截断原文。
- 每次落页写紧邻四事件：compaction/start → compaction/summary（unmarked）→ user/message replace → compaction/end；被剪原文永不删除。
- 模型可见文本一律剪报语言：报头、剪报册、桌上、档案馆；审计词只留在代码、事件、日志、规格。
- 重启后从 session log + sessionData 状态 clip-ledger 重建；档案馆（ctx_index / ctx_recall）按需扫日志还原历史原文。
- ctx_index 优先走 Rust `rankArchive`：Tantivy 0.27 内存索引 + cang-jie（jieba-rs 0.11 ForSearch 分词）BM25 排序；旧 `.node` 或排序失败时回退线性子串检索。未引入 ort/candle 语义 embedding 层。
- 模型只保留一个写入口 ctx_rebase：必须先收到剪报机的「最后重编」边界提示，按提示范围连续覆盖；其它情况调用会被拒绝。
- 浏览器可视化：companion preset 包同时提供 `./client` 面板，并在主视图「轨迹」旁注册「剪报上下文」标签页；仅当前会话实时按真实接口消息顺序平铺展示 `system/user/assistant/tool` 等角色与完整内容（含系统文本、运行时上下文、技能目录、剪报页）；通过 Host `clipLedgerSurface` 投影保证局部窗口下顺序/条数准确，打开时只做有上限的接口上下文补齐并停在首条，提供「直达尾部」、诊断面板与消息默认限高/展开收起，进入面板隐藏会话发送框；点击带剪报的消息会在右侧旁开剪报列，按剪报序号展示引用的剪报页，列内旧剪报可继续旁开下一列并支持横向滚动；工具栏可查看全部工具定义与全部剪报页索引。

## 宿主 Preset 限制与解决方案（重要）

DSH 0.3.0-rc.2 的 agent preset（dsh-web-app/presets/*.patch.yml）在各自隔离域里自带 compaction-basic 与 tool-result-pruner，根层 profile patch 只能禁根层 id，盖不到 preset 内部。

因此本仓库同时提供 companion preset bundle：`dsh-extension/context-clip-ledger-preset`，注册一个新的 agent preset：

- preset id：`standard-clip`
- 显示名：`Standard · 剪报`
- 由已安装的 DSH 随附 `standard` preset 生成；persona、提示词、工具、skills、planning、delegation 全部原样保留；
- 只替换隔离的 `compaction` group：
  - `compaction-basic` → `@trumansdo/context-clip-ledger`
  - 移除 `tool-result-pruner`
  - 保留 `command-compact`，让 `/compact` 命中本插件的 `ctx.compaction`

使用方式：

- headless / 自组根层 composition：直接安装本插件包，根层 patch 会接管 `ctx.compaction`；
- Desktop / TUI / Web 预设会话：安装 companion preset bundle，在新会话里选择 `Standard · 剪报`；内置 `standard` 等 preset 保持不动，可随时切回。
- 不要同时把主插件和 companion 都作为同一 profile 的根 bundle 安装；预设场景只需要 companion（它声明主插件为依赖）。
- DSH 升级后，在仓库 clone 的 companion 包内执行 `npm run generate && npm test` 同步随附 `standard` preset 的变化（复制的是完整插件列表，不自动继承上游更新）。该命令需要 `@deepseek-ai/dsh-web-app` 可在主插件、companion 或 cwd 中解析，或通过 `DSH_WEB_APP_PACKAGE` 指定其 package.json；发布包不携带生成脚本。
- companion 的 `engines.dsh` 与主插件一致，不兼容的 DSH 大版本会被跳过；主插件依赖匹配平台的 `dist/clip_ledger.<platform>.node`，当前本机只构建了 win32-x64-msvc，跨平台发布前需补齐目标二进制。

## 安装

面向普通用户，不需要手工改 ~/.dsh 的 profile patch；cordis.yml 只用于开发调试。

注意：仓库 `.gitignore` 忽略 `*.node` 与 `target/`，`CLIP_QUALITY_REPORT.md` 与 `target/clip-quality-*.txt` 中提到的原生模块和 `target/` 报告是本机构建产物，不随 git 仓库分发；全新克隆后需先按构建说明生成 `dist/clip_ledger.win32-x64-msvc.node`（如果上传了预构建 `.node`，放进 `dsh-extension/context-clip-ledger/dist/` 即可）。

### 主插件：headless / 自组根层 composition

    git clone https://github.com/trumansdo/agent-extensions.git
    dsh plugin --profile headless add link:<clone 目录>/dsh-extension/context-clip-ledger

发布到 npm 后：

    dsh plugin --profile headless add @trumansdo/context-clip-ledger

### 配套预设：Desktop / TUI / Web

使用自定义 preset `Standard · 剪报`（见上一节），安装 companion 包即可；它会声明主插件为依赖，不要再把主插件同时加入同一 profile 的 bundles。

本地 clone 使用 `link:` 时，先确保主插件依赖已安装且已构建匹配平台的 `dist/*.node`，再建立本地依赖链接（pnpm 不会为 linked package 安装依赖）：

    cd dsh-extension/context-clip-ledger
    npm install
    node scripts/build-native.mjs
    cd ../context-clip-ledger-preset
    npm run link-dev
    dsh plugin --profile web add link:<clone 目录>/dsh-extension/context-clip-ledger-preset

发布到 npm 后：

    dsh plugin --profile web add @trumansdo/context-clip-ledger-preset

Web 用 `--profile web`，TUI 用 `--profile dsh-tui`。Desktop 的 `desktop` profile 由 Electron 独占，全局 `dsh plugin --profile desktop ...` 会拒绝；请使用 Desktop 安装目录自带的 CLI（或 Desktop 插件页）：

    & "$env:ProgramFiles\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add link:<clone 目录>/dsh-extension/context-clip-ledger-preset

安装或更新后重启 Desktop 应用，再在新建会话的 agent preset 选择器里选择 `Standard · 剪报`；打开会话后点击「轨迹」旁边的「剪报上下文」标签页打开实时面板。如需改阈值，优先改主插件包内 `config.yml`；预设场景里也可在 companion preset 的 `context-clip-ledger` 条目 config 中按插件支持字段覆盖。

卸载：

    dsh plugin --profile web remove @trumansdo/context-clip-ledger-preset

## 开发期 overlay

在插件目录内：

    node scripts/build-native.mjs
    dsh --profile headless --patch cordis.yml "你的任务"

cordis.yml 仅用于 --patch 临时加载（并启用 headless 的 credentials 配置），不是用户安装路径。生产打包入口是 index.ts + cordis.patch.yml + config.yml。

## 工具

| 工具 | 用途 |
|---|---|
| ctx_rebase | 仅在边界提示后使用的最后重编入口；按提示给出的规范 m 编号范围提交，落页为 R{N} |
| ctx_status | 查看报头 / 剪报册 / 桌上厚度、保护区与剪报机下一步自动动作 |
| ctx_index | 在档案馆检索旧页或原文预览（Rust Tantivy + cang-jie BM25；旧二进制回退子串） |
| ctx_recall | 按剪报页 ref 或规范 m{N} 调阅原文（硬预算，不切片） |

常规 ctx_clip / ctx_compact 写摘要工具已移除。工具均按 DSH 规则串行调度（未声明 concurrency-safe）。

## 边界模型兜底

- compact / clip / rebase 默认全部由插件确定性生成，常规路径不调用模型。
- 只有确定性 rebase 无法满足缩减/预算、且 floor - rebaseTokens < ceiling 时，才记录边界状态并在同一 epoch 发一次最后重编提示。
- 模型只能按提示范围提交 ctx_rebase，插件决定 ref、覆盖边界与预算；没有提示时调用会被拒绝。
- boundary.modelFallback=false 时完全零模型，边界只走确定性与 force/reject。
## 关键配置

配置优先级（高 → 低）：

1. 环境变量 CLIP_LEDGER_*（诊断/真机回归，最高）
2. Cordis models[modelId]（按模型覆盖）
3. Cordis 插件全局 config（按 id: context-clip-ledger 覆盖，可用 configFile 指向外部 YAML）
4. config.yml 的 models[modelId]
5. config.yml 共用配置

模型覆盖键按 provider/modelId 优先于裸 modelId 匹配；运行时按当前会话实际路由模型解析，pre-step 日志记录命中的 model / modelConfig。

config.yml 主要参数（1M 窗口默认值）：

| 参数 | 默认 | 环境变量 |
|---|---|---|
| modelId / contextWindow | deepseek-chat / null | — |
| boundary.modelFallback | true | CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK |
| thresholds.compact | 40% / 400,000 | CLIP_LEDGER_COMPACT_PERCENT / CLIP_LEDGER_COMPACT_TOKENS |
| thresholds.clip | 70% / 700,000 | CLIP_LEDGER_CEILING_PERCENT / CLIP_LEDGER_CEILING_TOKENS |
| thresholds.force / reject | 85% / 95% | CLIP_LEDGER_FORCE_PERCENT / CLIP_LEDGER_REJECT_PERCENT（也支持 *_TOKENS） |
| protection.recentRounds | 3 | CLIP_LEDGER_PROTECTED_ROUNDS |
| compaction.baseMark | 0.2 | CLIP_LEDGER_BASE_MARK_PERCENT |
| compaction.minGrowth | 30,000 | CLIP_LEDGER_MIN_GROWTH |
| compaction.granularity | 50,000 | CLIP_LEDGER_GRANULARITY |
| compaction.minSegmentTokens / maxClipRounds | 256 / 13 | CLIP_LEDGER_MIN_SEGMENT_TOKENS / CLIP_LEDGER_MAX_CLIP_ROUNDS |
| protection.reasoningReserve | 4,096 | CLIP_LEDGER_REASONING_RESERVE |
| contextWindow 覆盖 | 模型信息 / header | CLIP_LEDGER_WINDOW |

ratios.compact/clip/rebase/force 现在作为确定性生成器的目标压缩比（原区间 token / 目标页 token）。
环境变量用于诊断与真机回归；测试运行时 test/setup-env.ts 会清除 CLIP_LEDGER_*。

## 目录

- config.yml：独立配置文件（全部参数默认值与注释）。
- ts-core/：确定性剪报生成器、规划、闸门、剪报框定、工具契约、系统提示、配置类型与兜底。
- ts-dsh/：DSH backend、sessionData 状态、surface 快照、档案馆、工具适配、配置加载与覆盖合并。
- src/：Rust NAPI 引擎（tiktoken 分词、容量/抽取端口、`clip.rs` 确定性剪报、`archive_rank.rs` 档案馆排序）。
- test/：Vitest；test/helpers/dsh-harness.ts 使用真实 DSH SessionStore / SessionData / TokenMeter / SystemPrompt / ToolsService / NativeToolRegistry。
- docs/ 与 PROGRESS.md：设计、规格、技术实现与迭代记录。

## 构建与验证

    node scripts/build-native.mjs   # cargo build --release + 输出 dist/*.node
    npx tsc --noEmit
    npx vitest run
    cargo test --lib

本地开发时 @deepseek-ai/* 通过 peerDependencies 由 DSH 宿主提供；node_modules 不入库。

原生依赖锁定矩阵见 `Cargo.toml`（全部 `=` 精确版本）：tiktoken 5.9.2、text-splitter 0.33.6、chunk 0.10.2、jieba-rs 0.11.0（+tfidf）、opencc-jieba-rs 0.9.1、tree-sitter 0.27.3（含 Java 0.23.5 等 grammar）、regex 1.13.2、strsim 0.11.1、txtfp 0.3.2、petgraph 0.8.3、tantivy 0.27.0、cang-jie 0.22.0。注意 tantivy-jieba 0.20/0.21 依赖 tantivy ^0.26，不能与 tantivy 0.27 混用，因此用 cang-jie 替代。

构建注意：本项目 `.cargo/config.toml` 把 dev/test 的 `debug` 设为 0，避免 MSVC `cl.exe /Z7` 在长命令/路径下触发 D8050；`Cargo.lock` 需要 `cc >= 1.14.0`（1.13.0 在 MSVC 分批归档时可能出现 LNK1104）。如果 DSH 正在运行，正式 `dist/clip_ledger.win32-x64-msvc.node` 会被进程锁住；先关闭 DSH 再执行 `node scripts/build-native.mjs`，或临时用 `CLIP_LEDGER_NATIVE_PATH` 指向新产品做验证。
