# all-events-logger —— DSH 插件事件全量观察器

> 学习用途：把 DeepSeek Harness（DSH）插件系统的**全部已声明扩展点事件**写入日志文件，
> 通过日志观察 Cordis 事件机制如何驱动整个 harness。

## 它做什么

- 监听 **56 个已声明扩展点事件**（清单来自官方 `docs/event-producer-consumer.md` 事件矩阵，
  已对照仓库 master@cd5ef814 / dsh-0.1.2-alpha.1 校准）：
  - `emit` × 41 —— 同步广播，观察零风险
  - `waterfall` × 13 —— around-middleware，**必须 `return next()`**（本插件已严格遵守）
  - `serial` × 1（`agent/turn-stopping`）—— 返回值参与决策，本插件**只观察、返回 undefined**
  - `parallel` × 1（`session/flush`）
- 单独高亮监听 `session/event` —— **全量持久事件总线**，所有持久会话事实
  （`turn/*`、`step/*`、`user/message`、`assistant/*`、`tool/*`）都经它广播
- 日志写入 Node.js 官方日志能力三件套：
  - `node:console` 的 `Console` 类（输出重定向到文件流）
  - `node:fs` 的 `createWriteStream`（追加模式）
  - `node:util` 的 `inspect`（参数全量格式化，深度 4 / 单参 2000 字符截断，防巨型 payload 刷爆日志）

## 前置条件

- Node.js ≥ 22.19
- DSH 已安装（`npm install -g @deepseek-ai/dsh`）
- pnpm 在 PATH 上（`dsh plugin` 依赖它管理 profile 依赖）

## 安装为 profile bundle（方案④，官方 publish.md 模式）

本插件是标准 **dsh bundle**（`package.json` 声明 `dsh.bundle.patch`），
用官方命令安装进 profile，永久生效：

```powershell
# 安装到 web profile（首次使用某 profile 会自动初始化）
# 路径参数是安装时的一次性参数，link 记录在 profile 的 package.json 里；
# 换机器时重新执行一次即可（路径按新机器实际位置）
dsh plugin --profile web add <本插件目录>

# 验证层已挂上（不启动，只打印组合配置树，应看到 "# == dsh-all-events-logger" 层）
dsh --profile web --dump-config

# 启动
dsh web
```

卸载：

```powershell
dsh plugin --profile web remove dsh-all-events-logger
```

> 入口是 TypeScript 源码（`main: ./index.ts`，与 package.json 同级）：DSH loader 内置 TS 转译，
> Node ≥22.19 亦原生支持 type stripping，因此**无需构建步骤**，
> git 安装也不会触发 pnpm 的 build-script allowlist。

## profile 机制与启动命令的关系（源码实证）

> **profile = 一套独立的"配置+依赖"快照；启动时点名要哪套，插件就只在哪套里生效。**

### 启动命令只有一种形态：`dsh --profile <名字>`

- `dsh web` 只是 `--profile web` 的**硬编码别名**（`apps/cli/src/args.ts:156`：
  *"web is a hardcoded alias for --profile web"*）。
- 裸 `dsh` 不带 `--profile` 直接报错 `--profile <name> is required` —— **没有默认 profile**。
- `dsh --profile tui --resume abc` = 启动名为 tui 的 profile，`--resume abc` 原样传给里面的 app。

### profile 名与 app 形态的绑定是官方模板表

`packages/boot/app-boot/src/profile.ts:142` `PROFILE_TEMPLATES`：

| profile 名 | bundles | patchReload |
|---|---|---|
| `acp` | dsh-base + dsh-acp-app | startup |
| `web` | dsh-base + dsh-web-app | live |
| `headless` | dsh-base + dsh-headless | startup |
| `sdk` | dsh-base + dsh-sdk-app | startup |
| `sdk-minimal` | dsh-sdk-minimal | startup |
| **任意自造名**（如 `tui`） | 仅 dsh-base（`DEFAULT_PROFILE_BUNDLES`） | live |

社区若做了 TUI app（如 `dsh-tui` 包），不会自动出现——需新建 profile 装入：

```powershell
dsh plugin --profile tui add dsh-tui   # 自造名 profile 首次使用自动初始化（只有 dsh-base）
dsh --profile tui                       # 启动
```

profile 名完全自定（叫 `tui` 只是人为约定便于辨识）；无模板的名字走默认 bundles。

### 本插件（事件观察器）应该进哪个 profile？

事件监听与 app 形态无关，与 profile 绑定：

| 场景 | 做法 |
|---|---|
| 只观察 web 界面 | 留在 `web`（现状），`dsh web` 即生效 |
| 换 tui profile 观察 | `dsh plugin --profile tui add <本插件目录>`，之后 `dsh --profile tui` 生效 |
| 所有 profile 都要 | 每个 profile 各 add 一次（bundles 列表是 per-profile 的） |
| 临时跨所有 profile | 不进任何 profile：`dsh --profile <名字> --patch cordis.yml`（overlay 谁用谁带） |

> 策略：学习观察期用 overlay（改代码即生效）；稳定后 add 进常用 profile。

## 开发期临时加载（--patch overlay，免安装）

```powershell
# 在插件目录内运行，相对路径跨机器可移植
cd <本插件目录>
dsh web --patch cordis.yml
```

`cordis.yml` 是 overlay 形态（insert 按 `./index.ts` 相对路径引用源码，
DSH 相对 patch 文件所在目录解析）；
`cordis.patch.yml` 是 bundle 形态（insert 按包名引用）。两者二选一。

## 观察日志

```powershell
# 在插件目录内运行（<插件目录> 按实际位置）
Get-Content <插件目录>/logs/dsh-events.log -Wait
```

日志文件为**追加模式**，多次启动靠分隔线区分 session：

```
==============================================================================
[all-events-logger] session start @ 2026-08-29T07:03:21.000Z
[all-events-logger] node v26.5.0, pid 12345
==============================================================================
[2026-08-29T07:03:21.123Z] [EMIT     ] agent/created
    arg[0]: { ... }
[2026-08-29T07:03:21.456Z] [WATERFALL] tools/pre-execute
    arg[0]: { ... }
    note: delegating via next()
```

## 文件结构

```
all-events-logger/
├── package.json        # bundle 清单：dsh.bundle.patch 声明（方案④核心）
├── index.ts            # 插件入口：apply(ctx) + 全部监听器注册（与 package.json 同级）
├── cordis.patch.yml    # bundle 层：insert by 包名
├── cordis.yml          # 开发期 overlay：insert by 相对路径（./index.ts）
├── tsconfig.json       # 类型检查配置（tsc --noEmit）
├── logs/               # 日志输出目录（运行时自动创建，git 忽略）
└── src/
    ├── events.ts       # 56 事件注册表（按 dispatch 模式分组，含语义注释）
    └── logger.ts       # 日志器：Console + fs 流 + util.inspect
```

## 事件清单（56 个）

### waterfall（13 个）—— 监听器签名 `(...args, next)`，观察必须 `return next()`

`agent/pre-step` `agent/request` `agent/request-error` `approval/request`
`fs/edit-intent` `fs/write-intent` `llm/stream` `session-telemetry/record`
`system-prompt/assemble` `tools/code-dispatch-log` `tools/execute` `tools/post-execute`
`tools/pre-execute`

### serial（1 个）—— 第一个非 undefined 返回值胜出，观察必须返回 undefined

`agent/turn-stopping`

### parallel（1 个）

`session/flush`

### emit（41 个）

`agent-loop/config-start-failed` `agent-preset/selected` `agent/created` `agent/disposed`
`agent/error` `agent/inbox/claimed` `agent/inbox/discarded` `agent/inbox/inserted`
`agent/session-start` `agent/status` `commands/change` `cordis/dynamic-package`
`cordis/dynamic-retract` `cordis/inspect-query` `cordis/inspect-query-resolved`
`cordis/request-run` `cordis/request-run-resolved` `credentials/updated` `domain/changed`
`fs/observed` `goal/changed` `llm/adapters-updated` `session/created` `session/disposed`
`session/event` `settings/document-updated` `settings/updated` `skills/change`
`subagent/end` `subagent/provider-added` `subagent/provider-removed` `subagent/start`
`system-prompt/change` `tools/change` `tools/result` `workflow/agent-end`
`workflow/agent-start` `workflow/end` `workflow/log` `workflow/phase` `workflow/start`

## 学习要点（读日志时对照）

1. **waterfall 的 veto 语义**：日志里 waterfall 事件都带 `note: delegating via next()`——
   如果一个监听器不调 `next()`，管道在它这里短路，harness 默认行为被静默吞掉。
   这是 Cordis around-middleware 的核心机制（也是最容易踩的坑）。
2. **serial 的决策语义**：`agent/turn-stopping` 的监听器返回非 undefined 会**劫持**停止决策。
3. **事件三域**（docs/architecture.md）：
   - Session events（持久事实）→ 走 `session/event` 总线，日志里看 `session/event` 条目
   - Agent events（`agent/*`，live）→ 协调层
   - Capability events（`fs/*`、`tools/*`、telemetry）→ 能力层
4. **一次 turn 的完整事件序列**（发起对话后按时间戳观察）：
   `turn/start` → `agent/pre-step` → `step/start` → `user/message` → `agent/request` →
   `llm/stream` → `assistant/chunk*` → `assistant/message` → `tool/call*` →
   `tools/pre-execute` → `tools/execute` → `tools/post-execute` → `tool/result*` →
   `step/end` → `agent/turn-stopping` → `turn/end`

## 已知限制

- **启动早期事件可能错过**：本插件不声明 `inject`（为了尽早加载），但 bundle 层
  相对内置插件的加载顺序由 loader 决定，个别启动期事件（如最早的 `agent/created`）
  可能先于监听器注册发出。
- **类型检查**：`npm run typecheck`（tsc --noEmit）需要本目录先装 devDependencies：
  ```powershell
  cd <本插件目录>
  npm install --ignore-scripts
  ```
  （运行时零依赖——cordis 与各域包由 harness 自身提供，这里仅作类型来源。）

## 官方文档索引

- 插件开发：`docs/user/develop/basic/index.md`
- 打包安装（本插件 bundle 形态依据）：`docs/user/develop/basic/publish.md`
- 事件矩阵（本插件清单来源）：`docs/event-producer-consumer.md`
- Cordis 入门：`docs/cordis-primer.md` / `docs/cordis-tutorial/04-events.md`
- 架构总览：`docs/architecture.md`
