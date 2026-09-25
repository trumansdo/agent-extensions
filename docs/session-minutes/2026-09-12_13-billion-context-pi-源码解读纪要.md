# billion-context-pi 源码解读纪要

> **解读对象**：`D:\code_space\other\billion-context-pi`（v0.1.67）
> **解读时间**：2026-09-12 ~ 2026-09-13
> **解读方式**：逐段自读 + 问答式源码核实。**本文所有结论均经源码验证**；存疑项在文末第 七 节单列。
> **产出**：四层架构划分 · 36 文件归类 · 阅读路线 · 9 个核心机制

---

## 一、项目定位

| 项 | 值 |
|:--|:--|
| 包名 / 版本 | `billion-context-pi` v0.1.67（MIT，作者 ranxianglei）|
| 官方描述 | *"One billion, not one million. Model-driven context management for the Pi coding agent."* |
| 本质 | pi coding agent 的 **ACP（Active Context Pruning）适配器** |
| 压缩引擎 | 外部包 **`acp-kernel`**（208 测试）；tsup **内联打包**进 `dist/index.js`，**零运行时依赖** |
| 宿主支持 | **仅 Pi**（`@earendil-works/pi-coding-agent` >= 0.83）；**OMP 拒绝服务** |
| 源码规模 | `src/` **36 个文件** |

**核心认知**：项目名字叫 `context`，但实际已演化为一套 **pi 宿主增强套件**。
真正的差异化**不在压缩**（`acp-kernel` 才是引擎），而在**从真实事故中长出来的自愈层**。

---

## 二、四层架构总览

| 层 | 文件数 | 一句话 | 类比 | 性质 |
|:--|:--:|:--|:--|:--|
| **① 上下文压缩** | 13 | 把历史消息换成「摘要 + 引用标签」，让窗口无限延长 | 记忆术 | 设计出来 |
| **② 子代理委派** | 7 | 把重活外包给独立 pi 进程，只带回**报告文件路径** | 外包 | 设计出来 |
| **③ 健壮性自愈** | 4 | 长会话必然撞上的四类事故，一个模块治一个 | 免疫系统 | **长出来** |
| **④ 底座** | 12 | **不提供任何能力，但没有它前三层跑不起来** | 骨架 + 神经系统 | 必须要有 |

> **数功能时数三层（①②③）；数代码时分四层（12/36 即三分之一的代码在解决"怎么在别人的宿主里活下来"）。**

---

## 三、四层详解

### ① ACP 上下文压缩（13 个）

| 文件 | 职责 |
|:--|:--|
| `compress-tool.ts` / `decompress-tool.ts` | 模型调用的两个工具 |
| `search-tool.ts` / `search-index.ts` | `search_context` + 倒排索引 |
| `status-tool.ts` | `acp_status`（诊断入口）|
| `state.ts` | 压缩状态持久化（`<id>.jsonl.acp.json` sidecar）|
| `state-rebuild.ts` | 会话导入后**重放日志重建**状态（#299）|
| `summary-sanitize.ts` | 摘要 `\uXXXX` 双重转义解码 + 无 ref 引用检测（#309）|
| `tag-tokens.ts` | `<acp tokens="…" type="…">m00001</acp>` 标签生成 |
| `tokens.ts` | token 估算 + 密度校准（clamp [0.5, 2.5]）|
| `reasoning-drop.ts` | compress 之后回收 thinking（#348）|
| `floor-stale.ts` | 压缩后跳过 stale usage 锚点（#258）|
| `messages.ts` | pi ↔ kernel 消息转换 + ref 标签补丁 + thinking 体量计量（#353）|

**8 阶段管线**（`context` 钩子内）：
`assign refs → sync blocks → prune → filter → hide calls → recommend → nudge → emergency truncate`

并**取消 pi 内置 auto-compaction**，是唯一的上下文管理者。

---

### ② 子代理委派（7 个）

| 文件 | 职责 |
|:--|:--|
| `delegate-tool.ts` | `acp_delegate` / `_wait` / `_cancel` + `ConcurrencyGate`（#294）|
| `delegate-events.ts` | pi JSON 事件流 → 内部 `kind` 的 **ACL 适配层** |
| `delegate-watchdog.ts` | 子进程三级看门狗（EOF grace / settled grace / kill grace）|
| `fleet-inspector.ts` | 运行中 delegate 巡检 |
| `fleet-widget.ts` | TUI 实时状态部件 |
| `footer-status.ts` | 页脚 delegate usage 行（500ms tick，文本不变则 no-op）|
| `setup-subagent-tools.ts` | `/acp-subagents`：给 pi-subagents 的 agent 注入 ACP 工具 |

**5 个角色**：`reviewer` / `researcher` / `worker` / `planner` / `oracle`。
前四个受限工具白名单（`read,bash,grep,find,ls`）+ ACP 四件套；`worker` 全量工具集。

---

### ③ 健壮性自愈（4 个）— 护城河

| 文件 | 治什么病 | Issue |
|:--|:--|:--|
| `degeneration.ts` | 单字符退化连击（实测 thinking 末尾 **4655 个「【」** → 连环 abort）。折叠 ≥200 个连续同码点为标记 + 一次性恢复通知 | #351 |
| `overflow-selfheal.ts` | API 报 context overflow 400 → **学习真实窗口** + 下一轮强制紧急压缩 | #177 / #207 |
| `throttle-retry.ts` | Bedrock 429 限流 → 改写 `errorMessage` 触发 pi 原生重试 + `agent_settled` 渐进 kick（60s 起指数退避）| #170 |
| `tool-guardrails.ts` | 工具输出字节上限（200 KB）+ **重复调用熔断**（实测 `acp_status` 同参连发 30 次，上下文 57K→130K）| #308 |

> 这四块与"压缩""子代理"**均无依赖**，属横切关注点 —— 任何长会话都会撞上。
> **读累了主链路可以跳到本节，不会断线。**

---

### ④ 底座（12 个）— 拆四小组

#### 🅐 入口与中枢（2）

| 文件 | 公开接口 |
|:--|:--|
| `index.ts` | `createAcpExtension(adapter)` —— 注册 7 工具 + 2 命令 + 8 类钩子 |
| `runtime.ts` | `createRuntime(adapter)` → `AcpRuntime`；`readContextEntries()`；`isPiHost()`；`MAX_COMPRESS_ATTEMPTS = 3` |

`runtime.ts` 是 **per-session 状态中枢**：压缩状态、溢出自愈 episode、限流 episode 全挂于此。

#### 🅑 宿主适配（3）— 三种截然不同的策略

| 文件 | 公开接口 | 策略 |
|:--|:--|:--|
| `compat.ts` | `normalizeSystemPrompt()` / `formatSystemPromptForEvent()` / `getSystemPromptText()` | **兼容** —— pi 的 `systemPrompt` 是 `string`，omp 是 `string[]` |
| `omp.ts` | `isOmpHost()` + `OMP_UNSUPPORTED_MESSAGE` | **拒绝** —— OMP 上 refs 会失同步（#234），明确报错好过静默错乱 |
| `proxy-detect.ts` | `isBiliProxyBaseUrl()` + `PROXY_STAND_DOWN_MESSAGE` | **让位** —— 检测到 bili 代理就故意不跑，避免双重压缩 |

> **能跑就跑（兼容）/ 跑不了就说清（拒绝）/ 能跑但故意不跑（让位）** —— 这套判断力比代码本身更值钱。

#### 🅒 配置（2）

| 文件 | 内容 |
|:--|:--|
| `config.ts` | 类型：`AdapterConfig` / `DelegateConfig` / `CompressConfig` / `RepetitionGuardConfig`；解析：`resolveConfig` / `resolveDelegate` / `resolveCompress` / `mergeCompress` / `parsePercent`；默认值：`DEFAULT_TOOL_OUTPUT_MAX_BYTES = 200_000`、`REPETITION_GUARD_DEFAULTS = { warn: 3, abort: 5 }` |
| `user-config.ts` | `loadUserConfig(cwd)` / `applyUserConfig()` —— 读 `~/.pi/acp.json` + `<project>/.pi/acp.json` |

#### 🅓 运维与胶水（5）

| 文件 | 公开接口 |
|:--|:--|
| `log.ts` | `logError` / `logWarn` / `logInfo` / `logThrow`、`debug.event`、`setDebugEnabled`、`closeLogStream` |
| `update.ts` | `checkForUpdate` / `autoInstallLatest` / `verifyInstall` / `findNpmRoot` / `findExtensionDir` / `isVersionNewer`；`InstallOutcome = "ok" \| "failed" \| "rolled-back" \| "read-only"` |
| `commands.ts` | `makeCommands(runtime, pi)` → `/acp`、`/acp-subagents` |
| `system-prompt.ts` | `buildAcpSystemPrompt(prompts)` + `ACP_DELEGATE_PROMPT` |
| `sequence-match.ts` | `findUniqueLongestRun(candidates, live)` —— **无歧义序列对齐**（见下）|

**`sequence-match.ts` 为何算"底座"** —— 它填的是宿主的一个时序坑（`runtime.ts:124-134` 注释原文）：

> *"omp fires the context event **before the current user message is persisted** to the session branch, so merge `event.messages` (exact messages about to be sent, including the not-yet-persisted tail) with the persisted branch: matching messages keep their stable entry id, unmatched tail messages get `live-N` ids until persisted."*

```
已持久化的 branch   →  [m1, m2, m3]        （少一条）
event.messages      →  [m1, m2, m3, m4]    （多一条，m4 未落盘）
                        ↑ 需要对齐
```

函数名的 **`Unique`** 是关键：公共段必须在两侧**都只出现一次**才能安全对齐。否则对错 → 压缩引用标签（`m00042`）指向错误消息 → **整个压缩状态崩掉**。

> **宁可不对齐，也不冒险错位。**

---

## 四、九个核心机制

### 1. `.out` 文件：谁写的？

**不是子代理写的**，是**父进程对子进程 stdout 的重定向**（等价于 `pi -p "task" > del_xxx.out`）。

| 层 | 是否知道 `.out` 存在 |
|:--|:--:|
| 子代理（被派出的 pi 进程）| ❌ 完全不知道 |
| 父进程（`delegate-tool.ts`）| ✅ 它创建的 |
| 父模型（主对话）| ✅ 由 tool description 告知路径 |

写文件的**从来不是子代理**；提示词里（5 个角色）**一个字都没提文件**。

### 2. `.out` 什么时候写？写什么？

判定式（`delegate-tool.ts:1583`）：
```ts
const isAsync = args.async !== false && ctx.mode !== "print" && ctx.mode !== "json";
```

| 路径 | `.out` 内容 | 代码 |
|:--|:--|:--|
| **async 正常** | `applier.getReplyText()`（stdout 抽出的 reply）| `:1388`, `:1396` |
| async 空回复 | 回填 stderr，再没有则 `"(no output)"` | `:1426` |
| async 失败 | **仍是流式 partial reply**；为空才回填 stderr | `:1409-1428` |
| async 取消 | 保留 partial reply（*Cancelled runs KEEP their files*）| `:1411-1417` |
| async spawn 失败 | `spawn error: <err>` 直接 `writeFile` | `:1493-1495` |
| **sync 成功** | **stdout 全文** | `:1554-1557` |
| **sync 失败/超时** | **stderr 全文（stdout 被丢弃）** | `:1554-1557` |

sync 的三元表达式：
```ts
const body =
  result.timedOut || result.code !== 0
    ? (result.stderr.trim() || "(no stderr)")
    : (result.stdout || "(no output)");
```

**`.out` 永远不会被删除** —— 全文件唯一的 `rm()` 在 `cleanupTmp`（`:1968`），删的是 `tmpDir`，不是 `.out`。

### 3. stdout 被"分流"成两个文件

async 用 `--mode json`，stdout 是**混合事件流**，`makeEventApplier` 按 kind 分发：

| 事件 | 去向 |
|:--|:--|
| `reply-delta` / `reply-complete` | **`.out`** |
| `thinking-*` / `tool-update` / 其它 | **`.activity`** |
| `usage-update` | 内存（不落盘）|

> **stdout 不是"完整写入 `.out`"** —— 它一分为二：**正文进 `.out`，过程进 `.activity`**。

### 4. 事件协议有三层，别混为一谈

| 层 | 提供者 | 内容 |
|:--|:--|:--|
| ① 管道 | **Node `spawn`** | `child.stdout` = `Readable`，**原始 Buffer 块**，无结构 |
| ② 协议 | **子进程 pi 的 `--mode json`** | 按行输出 NDJSON，每行一个 JSON 对象 |
| ③ 适配 | **`delegate-events.ts`** | `parseEventLine` 把 pi 事件名翻译成内部 `kind` |

**反证**：omp 没有 json 模式 → `useJsonStream = false` → 退化为 `-p` 纯文本。
**同一份 spawn 代码、同一份 `stdio:["pipe","pipe","pipe"]`，事件却消失了** —— 证明事件来自子进程的 CLI 模式，不是 spawn 的能力。

切行证据（`:1357-1372`）：`stdoutBuf` 手动 `indexOf("\n")` —— chunk 边界与行边界无关。

### 5. 为什么要翻译成内部 `kind`（ACL 防腐层）

**"能翻译出来" ≠ "形状匹配"。** 原始事件是**会话日志**形状，写入器要的是**增量文本流**形状。四道工序：

| 工序 | 原始 | 内部 |
|:--|:--|:--|
| 全量 → 增量 | `tool_execution_update.partialResult` 是**累积快照** | `newPortion(ev.text, prev)` 算 diff |
| 两套表示归一 | `text_delta`（流式）+ `text_end`（全量）| `msgWritten` 游标去重 + 补漏 |
| 结构 → 文本 | `args` 对象、嵌套结构 | `formatArgs` / `extractContentText` |
| 多源分流 | usage 累加、thinking 缓冲 | `accumulateUsage` / `ThinkingCollector` |

**铁证**：`:537-543` 专门为「全量比增量还短」写了告警分支 `reply-content-shorter-than-delta` ——
**成熟的事件不需要下游防守。**

工程收益（ACL / Hexagonal Adapter）：解耦（pi 改 schema 只改一个纯函数文件）、容错（未知事件 `return null` 静默忽略）、可测（`makeEventApplier` 注释明说 *"Extracted from the spawn closure so the write logic is unit-testable"*）、类型安全（`ParsedEvent` 是 discriminated union，可穷尽 switch）。

### 6. 读取抑制（`notifyIfRead`）— 省一个完整 LLM 回合

`wireDelegateReadTracking` 解决的是 **"重复投递"而非"重复读取"**。它是 `tool_result` 的**被动观察者**，读取照常成功，只盖一个 `readAt` 时间戳。

三个必要闸门（缺一不可）：

| 条件 | 位置 | 理由 |
|:--|:--|:--|
| `notifyIfRead === "skip"` | `:354` | 配 `"always"` 则机制失效 |
| `run.status === "completed"` | `:1801` | 失败文件里**没有失败标记**，模型看不出失败 → *failures are loud*，永不抑制 |
| `readAt >= finishedAt` | `:1772-1779` | 读发生在完成**之前** = 文件还在追加，只看到部分输出 |

抑制时置 **`injected = true`** —— 连带封死 wait / recovery / 合并队列 flush 三条重投递路径。

> **前台不拦你翻柜子，只是翻完柜子后别再来敲门 —— 省的不是翻柜的力气，是一次全员会议。**

### 7. 上下文经济学（通知为什么必须短）

**核心事实**：大模型没有记忆，**每次回复都要把整段历史重新发一遍**。

> 任何一条消息进入上下文后，其 token 数要**乘以它后面还会发生多少轮对话**。

| | pi-subagents | ACP delegate |
|:--|--:|--:|
| 4 个并发完成的通知 | 4 条 ≈ **3,200 tok** | 1 条 ≈ **250 tok** |
| 内容何时进上下文 | **强制**（`<result>` 预览内联）| **模型自己决定**（`read`）|

`delegate-tool.ts:1912-1915` 注释原文：

> *"**NO preview**: the model uses `read` for details, and that read (not this message) is the large content. **Keeping this minimal means it stays cheap to retain in context (or to compress away).**"*

### 8. 与 pi-subagents 的取舍对照

| 能力 | pi-subagents | ACP delegate |
|:--|:--:|:--:|
| 通知内联结果预览 | ✅ | ❌（**刻意不给**）|
| 通知合并（N 完成 = 1 轮）| ❌ | ✅ #157 |
| 已读则跳过通知 | ❌ | ✅ |
| 过程日志 `.activity` | ❌ | ✅ |
| `resumeFrom` 续跑 | ❌ | ✅ #235 |
| **运行中转向 `steer_subagent`** | ✅ | ❌ **完全没有** |
| **上下文继承** | ✅ | ❌ |
| 自定义 agent 类型（`.pi/agents/*.md`）| ✅ | ⚠️ 5 个硬编码角色 |
| 优雅轮次上限 | ✅ | ❌ 仅时间超时 |
| 进程模型 | 进程内（快，依赖 pi 内部 API）| 进程外（隔离，只依赖 CLI 契约）|

> pi-subagents 是**功能完备的 agent 运行时**；ACP delegate 是**为长会话抠 token 的委派管道**。
> 前者问"能不能让 agent 更听话"，后者问"**这次委派要在父上下文里留下多少字**"。

### 9. 上下文透镜（读整个仓库的通用视角）

> **每个设计决策先问一句："这东西进上下文吗？进的话，它要在里面待多久？"**

| 现象 | 用透镜解释 |
|:--|:--|
| `.out` 存文件、只给路径 | 大内容**根本不进**上下文 |
| `.activity` 另存一份 | **过程**也隔离在外 |
| 通知不给预览 | 通知的**驻留成本**永远很小 |
| 读取抑制 | 模型已读过 → 通知连"进"都不必进 |
| 通知合并 | 4 条变 1 条 = 减少**进入次数** |
| 受限工具白名单 | 限制子代理**产出的膨胀量** |
| `degenerationGuard` | 单块 message 的**体量**失控 |
| `repetitionGuard` | 工具结果**累积**失控 |
| `overflow-selfheal` | 总预算**爆了** |

**前四个是"不让它进来"，中间三个是"进来了也别长胖"，最后一个是"胖了怎么办"。**

---

## 五、阅读路线（跳过子代理后 29 个文件）

| 阶段 | 读什么 | 目标问题 | 停止条件 |
|:--:|:--|:--|:--|
| **0** | `CHANGELOG.md` | **"它踩过哪些坑？"** | 读完全部 issue 编号，不求细节 |
| **1** | `package.json` → `index.ts`（只扫注册）→ `runtime.ts` → `config.ts` | "什么时候发生什么？状态放哪？" | 能画出钩子时间线 |
| **2** | `index.ts` 的 `context` handler → `messages.ts` → `tokens.ts`/`tag-tokens.ts` → `compress-tool.ts`/`decompress-tool.ts` → `state.ts`/`state-rebuild.ts` | **① 压缩主链路** | 能复述 8 阶段管线 |
| **3** | `degeneration.ts` → `tool-guardrails.ts` → `overflow-selfheal.ts` → `throttle-retry.ts` | **③ 自愈四件事** | 每个都能说出"治什么病" |
| **4** | `compat.ts`/`omp.ts`/`proxy-detect.ts` → `system-prompt.ts` → `commands.ts` → `log.ts`/`user-config.ts`/`update.ts`/`sequence-match.ts` | **④ 宿主适配** | 知道三种宿主策略 |
| **5** | `devlog/2026-08-13_decompress-full-tree-fallback/`<br>`devlog/2026-08-21_update-check-robustness/` | 真实开发过程 | 选读 |

**要回头深潜 ② 时**，插在阶段 2 与 3 之间，顺序为：
`delegate-events.ts`（先协议）→ `delegate-tool.ts`（后实现，1900+ 行分块读）→ `delegate-watchdog.ts` → 三个 UI 文件。

### 钩子时间线（阶段 1 的产出）

```
session_start          → 初始化 + 检查更新
before_agent_start     → 注入 ACP 系统提示词
context                → ★ 主战场：8 阶段管线
tool_result            → delegate 结果文件读取追踪
message_end            → 溢出检测 / 限流错误改写
agent_settled          → 限流 kick
input                  → 用户输入取消 pending kick
session_before_compact → ★ 取消 pi 内置压缩
session_shutdown       → 清理
```

**`context` 和 `session_before_compact` 才是灵魂**，其余都是辅助。

### 三条"不要这样读"

| ❌ | 原因 |
|:--|:--|
| 别按文件名字母序读 | 会先撞上 `commands.ts` / `compat.ts` 这类边角料 |
| 别先读 `acp-kernel` | **不在本仓库**，是外部 npm 包；`dist/index.js` 里只是打包产物 |
| 别一上来读 `AGENTS.md` 的 Module Map | **已过时**（见第六节）|

---

## 六、勘误与存疑

### 勘误 1：`AGENTS.md` 的 Module Map 已严重过时

| AGENTS.md 写的 | 实际 |
|:--|:--|
| **15** 个 src 文件 | **36** 个 |
| 无 `delegate-*` / `degeneration` / `overflow-selfheal` / `throttle-retry` / `tool-guardrails` / `compat` / `omp` / `proxy-detect` / `user-config` / `sequence-match` / `summary-sanitize` / `reasoning-drop` / `floor-stale` / `tag-tokens` / `state-rebuild` | 全部存在 |
| "tests/ # **45** tests" | 仅 `degeneration.test.ts` 一个文件就 **31 例** |

> 它停留在项目早期（仅有压缩功能时）。但第 2 节的 **Key Design Decisions 6 条**仍然有效且有价值，那部分要读。

### 勘误 2：源文件数 36（非 37）

### 已澄清的存疑项

| 早期存疑 | 结论 |
|:--|:--|
| `sequence-match.ts` 用途未知 | `findUniqueLongestRun(candidates, live)`，用于 omp 的上下文事件时序对齐 |
| `.out` 是否读后即删 | **否**。全文件无删除 `.out` 的代码，永久留存 |
| 子进程是否 `stdio: inherit` | **否**。全文件仅一处 `stdio: ["pipe","pipe","pipe"]`（`:51-58`）|
| 任务是否经命令行位置参数传入 | **否**。走 **stdin**（`:1204` `delegateStdinText`）|

---

## 七、参考：关键行号

| 内容 | 位置 |
|:--|:--|
| `OUT_DIR = join(tmpdir(), "acp-delegate")` | `src/delegate-tool.ts:28` |
| spawn 选项（`stdio: pipe`）| `src/delegate-tool.ts:51-58` |
| `makeDelegateTool` 的 tool description | `src/delegate-tool.ts:704-738` |
| `makeEventApplier`（事件分发核心）| `src/delegate-tool.ts:489-562` |
| `parseEventLine`（协议适配）| `src/delegate-events.ts:179-240` |
| `isAsync` 判定式 | `src/delegate-tool.ts:1583` |
| `useJsonStream` 判定式 | `src/delegate-tool.ts:1584` |
| async `createWriteStream(replyFile, {flags:"a"})` | `src/delegate-tool.ts:1334` |
| stdout `data` 处理器（含手动切行）| `src/delegate-tool.ts:1357-1372` |
| `persistResult`（sync 落盘）| `src/delegate-tool.ts:1948-1962` |
| sync `body` 三元表达式 | `src/delegate-tool.ts:1554-1557` |
| `formatPayload`（通知载荷，NO preview）| `src/delegate-tool.ts:1916-1920` |
| 读取抑制三闸门 | `src/delegate-tool.ts:1772-1801` |
| `cleanupTmp`（唯一 `rm()`）| `src/delegate-tool.ts:1965-1968` |
| `mergeLiveEntries`（序列对齐调用点）| `src/runtime.ts:124-144` |

---

*本纪要由对话过程逐轮核实生成；如与源码不符，以源码为准。*
