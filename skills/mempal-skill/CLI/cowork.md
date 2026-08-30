<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：cowork">

<instruction spec="markdown">

# mempal cowork

Claude↔Codex 协作命令。

</instruction>

<instruction spec="markdown">

## 子命令

### drain — 消费 partner 消息
```
mempal cowork-drain
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--target` | `claude\|codex` | **必填**。目标 agent |
| `--cwd` | PATH | 项目目录（与 --cwd-source 二选一） |
| `--cwd-source` | `stdin-json` | cwd 来源（与 --cwd 二选一） |
| `--format` | `plain\|codex-hook-json` (默认 `plain`) | 输出格式 |

### status — 收件箱状态
```
mempal cowork-status
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--cwd` | PATH | **必填**。项目目录 |

### install-hooks — 安装 hooks
```
mempal cowork-install-hooks
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--global-codex` | flag | 同时安装 Codex 全局 hooks |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal cowork-drain --target claude --cwd .
mempal cowork-status --cwd .
mempal cowork-install-hooks --global-codex
```

</instruction>

</xml>
