# DSH (DeepSeek Harness) 插件开发经验沉淀

> 日期: 2026-08-29 | 项目: dsh-plugin-lab (all-events-logger 插件) | DSH 版本: 0.1.2-alpha.1 (master@cd5ef814)

## 1. DSH 是什么
- DeepSeek 官方 Agent Harness，口号 "Everything is a Plugin"，TypeScript，基于 **Cordis 框架**（cordiverse/cordis，Koishi 同源）。
- 仓库 github.com/deepseek-ai/deepseek-harness，默认分支 master，MIT，developer preview（破坏性变更频繁）。
- 安装: `npm install -g @deepseek-ai/dsh` 或 `npx @deepseek-ai/dsh web`（Web UI 默认 127.0.0.1:3080）。Node >= 22.19。

## 2. 插件开发核心模式（官方 docs/user/develop/basic/index.md）
- 插件 = Cordis Service：**导出 `name` + `apply(ctx)` 的对象**（或函数/类 extends Service），`inject` 字段声明服务依赖。
- 注册: `ctx.on(event, listener)` / `ctx.effect(() => teardown)`，自动可逆清理。
- 外部插件接入: **cordis.yml** 文件，语法 `- insert:\n    - id: xxx\n      name: '<插件入口绝对路径>'`，通过 `dsh web --patch <cordis.yml路径>` 注入。
- Typed Events 靠 TypeScript declaration merging：`import type {} from '@deepseek-ai/dsh-agent'` 等包拉入 `declare module '@deepseek-ai/cordis' { interface Events {...} }`。
- waterfall 事件监听器签名 `(...args, next)`，**必须 `return next()`** 否则短路整个管道（veto 语义）；serial 事件返回值会被消费（观察插件应返回 undefined 防劫持）。

## 3. 事件矩阵（权威来源）
- 权威文件: 仓库内 `docs/event-producer-consumer.md`（脚本自动生成，76 行矩阵）。**不要信网页版/旧版 raw**——版本间会增删改名（本次 65→56：删 api-session/*×5、authorization/settled、user-questions/request、webserver/index-inject；合并 credentials/*→credentials/updated；改名 tools/ptc-dispatch-log→tools/code-dispatch-log）。
- 最新 56 事件 = emit 41 + waterfall 13 + serial 1 (agent/turn-stopping) + parallel 1 (session/flush)。
- `session/event` 是全量持久会话事件总线（turn/*、step/*、user/message、assistant/*、tool/* 都经它广播）——只监听它即可覆盖全部持久事件。
- internal/* 事件（dispatch/plugin/service/status）未声明，无法类型化监听。
- 事件声明源文件: agent/*→packages/core/agent/src/runtime-types.ts；session/*→packages/core/session/src/index.ts；tools/*→packages/core/tools/src/index.ts；fs/*→packages/fs/fs/src/index.ts；llm/stream→packages/llm/llm/src/index.ts。

## 4. 踩坑教训
- **npm install @deepseek-ai/dsh 反复超时**（600s/2400s 两次 0 包落地，原因未查明），用户手动安装秒成功。教训: 该包安装卡死时立即移交用户，别死磕。
- 文档站 deepseek-harness.github.io 是 SPA，静态抓取只有空壳；**必须抓 raw.githubusercontent.com/deepseek-ai/deepseek-harness/master/docs/** 下的 markdown 源文件。
- 批量元编程注册事件（循环 ctx.on）无法通过 TS 类型收窄 Events[K]，需要单点 `as unknown as` 断言并注释理由。
- tsconfig 用 `allowImportingTsExtensions: true`（需搭配 noEmit）才能 `import type {} from './x.ts'` 后缀导入。
- Windows PowerShell 观察日志: `Get-Content -Wait <log>`（等价 tail -f）。

## 5. 交付物位置
- C:/Users/Truma/Downloads/dsh-plugin-lab/all-events-logger/（src/logger.ts + src/events.ts + src/index.ts + cordis.yml + README.md），tsc --noEmit 零错误，未运行（用户要求）。
