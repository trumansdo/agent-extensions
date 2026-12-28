# @trumansdo/context-clip-ledger-preset

用于 Desktop / TUI / Web 的 DSH companion preset bundle，注册智能体预设 `standard-clip`（显示名 `Standard · 剪报`，说明：`标准编码智能体，使用 ContextClipLedger 做确定性上下文压缩`）。

## 它改了什么

本预设由 `scripts/generate-preset.mjs` 从已安装 DSH 随附的 `standard` 预设（`@deepseek-ai/dsh-web-app/presets/standard.patch.yml`）生成。除预设身份与隔离的 `compaction` group 外，其余 persona、提示词、工具、skills、planning、delegation 行全部逐字保留：

- `compaction-basic` -> `@trumansdo/context-clip-ledger`
- 移除 `tool-result-pruner`
- 保留 `command-compact`，使 `/compact` 命中 ContextClipLedger 的 `ctx.compaction`

主插件包 `@trumansdo/context-clip-ledger` 是本 bundle 的依赖。从 npm 安装预设时，主插件只会在 `standard-clip` 预设作用域内加载，不会作为根 profile bundle 被叠加。

## 安装

发布包安装：

```powershell
dsh plugin --profile web add @trumansdo/context-clip-ledger-preset
```

依赖会在运行时加载原生模块 `clip_ledger.<platform>.node`，因此需要安装到主插件提供匹配预构建二进制的平台。当前本机构建只产出 `win32-x64-msvc`；跨平台发布前需要先补齐其他目标平台的二进制，才能宣称支持。

本地 clone 使用 `link:` 包：

```powershell
# 前提：主插件依赖已安装，且已构建匹配平台的原生模块
cd dsh-extension/context-clip-ledger
npm install
node scripts/build-native.mjs
cd ../context-clip-ledger-preset
npm run link-dev
dsh plugin --profile web add link:<clone>/dsh-extension/context-clip-ledger-preset
```

`npm run link-dev` 仅用于本地开发：pnpm 不会为 linked package 安装依赖，因此该脚本会在 `context-clip-ledger-preset/node_modules/@trumansdo/context-clip-ledger` 创建指向同级主插件 checkout 的 junction/symlink。它会拒绝替换真实的非 symlink 依赖目录，并校验同级包名与版本。

### Desktop 特别说明

Desktop 的 `desktop` profile 由 Electron 应用独占，全局 `dsh plugin --profile desktop ...` 会被拒绝。安装/更新 Desktop 预设请使用 Desktop 安装目录自带的 CLI（或 Desktop 插件页）：

```powershell
& "$env:ProgramFiles\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add link:<clone>/dsh-extension/context-clip-ledger-preset
```

安装或更新后需重启 Desktop 应用，新会话才会加载新 bundle；然后在 agent preset 选择器里选择 `Standard · 剪报`。

安装后，新建 Desktop / TUI / Web 会话时选择 `Standard · 剪报` 这个 agent preset。内置 `standard` 保持不动，可随时切回。

## 可视化：剪报上下文（Desktop / Web）

companion 包包含浏览器半侧 `./client`（构建产物 `lib/client.js`），通过 `conversation.view` 注册为主视图标签页，标签名为「剪报上下文」，紧挨「对话」「轨迹」之后（id `clip-ledger`，order 20）。

- 视图只绑定当前会话，不列出其他会话。客户端读取 Host 投影 `clipLedgerSurface`（只包含当前 surface 的消息节点 seq 顺序，不重复传正文）来还原真实接口消息的顺序与总数；打开后仅对当前会话做有上限（6 页）的接口上下文补齐，补齐到当前接口首条即停止，不会无界翻历史或触碰其他会话。新消息或压缩落盘后自动刷新；需要更早存档时点「加载更早存档」，每次只加载一页。
- 主列「接口消息」严格按模型实际收到的接口消息顺序平铺展示（按 surface 节点顺序，跳过不产生 wire message 的空节点），每条消息直接标记真实 `role`：`system` / `user` / `assistant` / `tool` / `developer`，并保留 subtype（如 `runtime-context`、`skill-catalog`、`compact-checkpoint`、工具名）与全部内容块：system 文本、运行时/user 上下文、assistant 思考/正文/工具调用、tool 结果、剪报页正文。不做分组展示。每条消息默认限高 220px，超出时显示渐隐与「展开全文 ▼（N 字）」按钮，可展开/收起详情，避免长工具输出占满屏幕。
- 点击带「有剪报」标记的消息（例如剪报页，或包含 `ctx_recall refs=["R2"]` 引用的消息），会在右侧旁开一列，按剪报序号排列展示该消息引用的剪报页。
- 展开的剪报页内会列出「其中的旧剪报」（按剪报序号）以及「剪下来的旧报原文」；点击旧剪报按钮继续在右侧旁开下一列，可连续递归。列容器允许横向滚动；列总宽超出时出现横向滚动条，顶部另有剪报列导航与 ←/→ 横向滚动按钮。
- 工具栏「工具定义」保留当前 request/header 的全部工具名称、说明与完整参数 Schema；「全部剪报」按剪报序号列出所有剪报页，点击可在右侧打开对应剪报列。

客户端源码在 `src/client/`，修改后执行：

```powershell
npm run build:client
```

构建产物 `lib/client.js` 随 npm 包发布。本地 `link:` 安装修改客户端后需重新构建，并重启 Desktop（或刷新 Web 页面）让新 bundle 生效。

## 生成与漂移校验（仅仓库 clone 开发使用）

```powershell
npm run generate   # 从可解析的 @deepseek-ai/dsh-web-app 重新生成 cordis.patch.yml
npm run check      # 如果解析到的随附 standard 预设发生变化则失败
npm test           # 重建客户端 bundle + 漂移校验 + YAML 结构化比对 + package manifest 检查 + 客户端数据折叠单测
```

生成、校验与客户端构建脚本是开发期工具，不随 npm tarball 发布（`files` 包含生成的 patch、Host 入口 `index.js`、客户端 bundle `lib/client.js` 与 README）。解析顺序依次为主插件、本包、cwd；都找不到时可通过 `DSH_WEB_APP_PACKAGE` 指向 `@deepseek-ai/dsh-web-app` 包目录或其 `package.json`。若开发树中无法解析 `@deepseek-ai/dsh-web-app`，请显式设置该环境变量。

DSH 更新内置 `standard` 预设后，重新运行 `npm run generate` 并审查 diff；本预设是快照 fork，不会自动继承上游更新。生成文件头部会记录源 DSH 版本与 SHA-256 哈希。

## 真实 DSH 烟测预期

在真实 Web / Desktop 会话中以 `agentPreset: standard-clip` 创建会话后，session log 应包含：

- `compaction/summary`，且 `provider: "context-clip-ledger"`、`model: "clip-rules-v12-rust"`；
- 请求 header 列出插件工具 `ctx_recall`、`ctx_index`、`ctx_status`、`ctx_rebase`，以及剪报 system prompt section；
- 真实 `ctx_recall` 工具调用能够返回归档旧报原文。
- Desktop / Web 主视图「轨迹」旁出现「剪报上下文」标签；接口消息按真实顺序带 `system/user/assistant/tool` 标记展示，点击有剪报的消息可旁开剪报列并递归展开旧剪报，支持横向滚动。

- 主列默认从第一条接口消息开始展示；「直达尾部 ↓」一键跳到最新消息；进入剪报上下文时隐藏发送框；顶部「诊断」弹层展示 surface 来源、窗口范围、计数与 replace 修复等可观测数据。
