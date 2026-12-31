# dsh-extension —— DeepSeek Harness 扩展

DSH = DeepSeek Harness（Cordis 框架插件体系）。

## 目录内容

| 路径 | 说明 |
|---|---|
| [`all-events-logger/`](all-events-logger/README.md) | 插件：监听 DSH 全部 56 个已声明扩展点事件，用 Node.js 官方日志能力（node:console / node:fs / node:util）写入日志文件，供学习观察 Cordis 插件系统的事件流 |
| [`session-insights/`](session-insights/README.md) | 插件：Desktop / Web UI 展示——会话列表大小与悬浮明细、对话右侧的 skill / tool / MCP 资源面板、输入框底部的 Git 分支 |
| [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) | 开发规范：profile 机制（源码实证）+ TS 选型因果链（esnext+bundler）+ tsconfig 模板 |
