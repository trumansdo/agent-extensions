# wuji-pi-package

无极 pi 扩展包（pi package）：集合个人 pi 扩展，经 `pi install <本地路径>` 安装。

## 扩展列表

| 扩展 | 事件 | 功能 |
|---|---|---|
| add-timestamp | `input` | 用户消息前加时间戳（`/` 命令跳过） |
| all-events-logger | 全量 12+ 事件 | 记录所有 pi 事件到日志（学习观察用） |
| deepseek_add_userid | `before_provider_request` | session id 作 user_id 隔离不同会话的 kv cache |
| general-tools | `session_start` `tool_result` | skill 技能调度工具 + ls/find/grep 激活 + 读取预警 |
| asymptotic-thinking | `session_start` `before_agent_start` `before_provider_request` `turn_end` `session_shutdown` | 渐近式思考状态机：任务画像/状态流转/轮次管控 |

## 安装

```bash
# 本地路径直装（写入 ~/.pi/agent/settings.json 的 packages）
pi install D:/code_space/vscode/agent-extensions/pi-agent-extension/wuji-pi-package

# 或用仓库根一键脚本
../install.ps1   # / ../install.sh
```

## 结构

```
wuji-pi-package/
├── package.json            # pi manifest：extensions 指向约定目录
├── extensions/             # 约定目录：每个扩展一个子目录（loader 一层递归发现）
│   └── add-timestamp/
│       ├── package.json    # 扩展级 manifest：pi.extensions → ./index.ts
│       └── index.ts        # 入口与 package.json 同级（仓库约定），src/ 留辅助模块
├── tsconfig.json           # pi 规范：NodeNext + erasableSyntaxOnly + noEmit
└── README.md
```

发现规则（loader.ts:626-634）：extensions/ 下直接 .ts/.js 文件、带 index.ts 的子目录、带 pi manifest 的子目录，三者皆可；未来 skills/ prompts/ themes/ 与 extensions/ 同层并列。

## 规范要点（官方 docs/packages）

- `keywords: ["pi-package"]`：包画廊收录标记
- `pi.extensions`：扩展入口数组（约定目录 `./extensions`，支持 glob）
- 核心包（`@earendil-works/pi-*`、typebox）必须列 `peerDependencies` 且 range 为 `"*"`，pi 以虚拟模块提供，**不要打包**
- 运行时依赖放 `dependencies`（pi 安装包时自动 `npm install`）
