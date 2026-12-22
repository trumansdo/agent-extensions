# @trumansdo/context-clip-ledger-preset

用于 Desktop / TUI / Web 的 DSH companion preset bundle，注册智能体预设 `standard-clip`（显示名 `Standard · 剪报`）。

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

## 生成与漂移校验（仅仓库 clone 开发使用）

```powershell
npm run generate   # 从可解析的 @deepseek-ai/dsh-web-app 重新生成 cordis.patch.yml
npm run check      # 如果解析到的随附 standard 预设发生变化则失败
npm test           # 漂移校验 + YAML 结构化比对 + package manifest 一致性检查
```

生成与校验是开发期工具，不随 npm tarball 发布（`files` 只包含生成的 patch 与 README）。解析顺序依次为主插件、本包、cwd；都找不到时可通过 `DSH_WEB_APP_PACKAGE` 指向 `@deepseek-ai/dsh-web-app` 包目录或其 `package.json`。若开发树中无法解析 `@deepseek-ai/dsh-web-app`，请显式设置该环境变量。

DSH 更新内置 `standard` 预设后，重新运行 `npm run generate` 并审查 diff；本预设是快照 fork，不会自动继承上游更新。生成文件头部会记录源 DSH 版本与 SHA-256 哈希。

## 真实 DSH 烟测预期

在真实 Web / Desktop 会话中以 `agentPreset: standard-clip` 创建会话后，session log 应包含：

- `compaction/summary`，且 `provider: "context-clip-ledger"`、`model: "clip-rules-v12-rust"`；
- 请求 header 列出插件工具 `ctx_recall`、`ctx_index`、`ctx_status`、`ctx_rebase`，以及剪报 system prompt section；
- 真实 `ctx_recall` 工具调用能够返回归档旧报原文。
