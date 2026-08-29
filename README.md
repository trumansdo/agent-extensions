# agent-extensions —— 各 agent 客户端扩展仓库

本仓库集中管理各 agent 客户端的扩展/插件开发成果。

| 目录 | 客户端 | 状态 |
|---|---|---|
| `pi-agent-extension/` | pi agent | 预留 |
| `dsh-extension/` | DeepSeek Harness (DSH) | `all-events-logger` 插件 |
| `qoder-extension/` | Qoder | 预留 |

## 扩展开发规范（各客户端目录内）

每个客户端目录内有独立的 `DEVELOPMENT.md`，记录该客户端的扩展机制与 TS 工程选型因果链：

| 目录 | 规范文档 | 要点 |
|---|---|---|
| `pi-agent-extension/` | [DEVELOPMENT.md](pi-agent-extension/DEVELOPMENT.md) | NodeNext + erasableSyntaxOnly，可移植性优先 |
| `dsh-extension/` | [DEVELOPMENT.md](dsh-extension/DEVELOPMENT.md) | esnext+bundler（源码即入口，jiti 转译）；含 profile 机制 |
| `qoder-extension/` | [DEVELOPMENT.md](qoder-extension/DEVELOPMENT.md) | 占位，待调研 |

## dsh-extension/all-events-logger

DSH 插件事件全量观察器：监听 DSH 全部 56 个已声明扩展点事件，
用 Node.js 官方日志能力（node:console / node:fs / node:util）写入日志文件，
供学习观察 Cordis 插件系统的事件流。详见[插件 README](dsh-extension/all-events-logger/README.md)。
