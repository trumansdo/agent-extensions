# agent-extensions —— 各 agent 客户端扩展仓库

本仓库集中管理各 agent 客户端的扩展/插件开发成果。

| 目录 | 客户端 | 状态 |
|---|---|---|
| `pi-agent-extension/` | pi agent | [`wuji-pi-package`](pi-agent-extension/wuji-pi-package/README.md)（add-timestamp） |
| `dsh-extension/` | DeepSeek Harness (DSH) | [`all-events-logger`](dsh-extension/all-events-logger/README.md) 插件、[`session-insights`](dsh-extension/session-insights/README.md) UI 插件 |
| `qoder-extension/` | Qoder | 预留 |

## 一键安装

```bash
./install.sh              # bash（默认 dsh profile: web）
./install.ps1             # PowerShell（-DshProfile web）
```

自动扫描各 extension 目录，按 package.json 声明字段路由：`pi` 字段 → `pi install`；`dsh.bundle.patch` 字段 → `dsh plugin add`。幂等，可重复执行。

## 扩展开发规范（各客户端目录内）

每个客户端目录内有独立的 `docs/DEVELOPMENT.md`，记录该客户端的扩展机制与 TS 工程选型因果链：

| 目录 | 规范文档 | 要点 |
|---|---|---|
| `pi-agent-extension/` | [DEVELOPMENT.md](pi-agent-extension/docs/DEVELOPMENT.md) | NodeNext + erasableSyntaxOnly，可移植性优先 |
| `dsh-extension/` | [DEVELOPMENT.md](dsh-extension/docs/DEVELOPMENT.md) | esnext+bundler（源码即入口，jiti 转译）；含 profile 机制 |
| `qoder-extension/` | [DEVELOPMENT.md](qoder-extension/docs/DEVELOPMENT.md) | 占位，待调研；含 Qoder CN API 逆向文档 |
