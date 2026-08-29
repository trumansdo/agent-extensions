# agent-extensions —— 各 agent 客户端扩展仓库

本仓库集中管理各 agent 客户端的扩展/插件开发成果。

| 目录 | 客户端 | 状态 |
|---|---|---|
| `pi-agent-extension/` | pi agent | 预留 |
| `dsh-extension/` | DeepSeek Harness (DSH) | `all-events-logger` 插件 |
| `qoder-extension/` | Qoder | 预留 |

## dsh-extension/all-events-logger

DSH 插件事件全量观察器：监听 DSH 全部 56 个已声明扩展点事件，
用 Node.js 官方日志能力（node:console / node:fs / node:util）写入日志文件，
供学习观察 Cordis 插件系统的事件流。详见[插件 README](dsh-extension/all-events-logger/README.md)。
