<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：knowledge">

<instruction spec="markdown">

# mempal knowledge

Stage-1 知识生命周期管理。

</instruction>

<instruction spec="markdown">

## 子命令

### distill — 从 evidence 创建 candidate knowledge
```
mempal knowledge distill
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--statement` | STRING | **必填**。知识陈述 |
| `--content` | STRING | **必填**。内容 |
| `--tier` | `qi\|shu\|dao_ren\|dao_tian` | **必填**。层级 |
| `--supporting-ref` | STRING[] | **必填**。支持证据引用 |
| `--counterexample-ref` | STRING[] | 反例引用 |
| `--teaching-ref` | STRING[] | 教学引用 |
| `--wing` | STRING (默认 `mempal`) | wing |
| `--room` | STRING (默认 `knowledge`) | room |
| `--domain` | `project\|agent\|skill\|global` (默认 `project`) | 领域 |
| `--field` | STRING (默认 `general`) | field |
| `--cwd` | PATH | 工作目录 |
| `--scope-constraints` | STRING | 作用域约束 |
| `--intent-tag` | STRING[] | 意图标签 |
| `--workflow-bias` | STRING[] | 工作流偏好 |
| `--tool-need` | STRING[] | 工具需求 |
| `--importance` | i32 (默认2) | 重要性 0-5 |
| `--dry-run` | flag | 预览模式 |

### promote — 提升知识状态
```
mempal knowledge promote <drawer_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--status` | `candidate\|promoted\|canonical` | **必填**。目标状态 |
| `--verification-ref` | STRING[] | **必填**。验证证据引用 |
| `--reason` | STRING | **必填**。提升理由 |
| `--reviewer` | STRING | 审查者 |

### demote — 降级知识状态
```
mempal knowledge demote <drawer_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--status` | `demoted\|retired` | **必填**。目标状态 |
| `--evidence-ref` | STRING[] | **必填**。证据引用 |
| `--reason` | STRING | **必填**。理由 |
| `--reason-type` | STRING | **必填**。理由类型 |

### gate — 检查提升门槛
```
mempal knowledge gate <drawer_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--target-status` | STRING | 目标状态 |
| `--reviewer` | STRING | 审查者 |
| `--allow-counterexamples` | flag | 允许反例 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### policy — 展示 promotion 策略
```
mempal knowledge policy
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### publish-anchor — 发布 anchor
```
mempal knowledge publish-anchor <drawer_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--to` | `global\|repo\|worktree` | **必填**。目标级别 |
| `--target-anchor-id` | STRING | 目标 anchor ID |
| `--cwd` | PATH | 工作目录 |
| `--reason` | STRING | **必填**。理由 |
| `--reviewer` | STRING | 审查者 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal knowledge distill --statement "sqlite-vec is best" --content "..." --tier shu --supporting-ref abc123
mempal knowledge promote abc123 --status promoted --reason "verified by review"
mempal knowledge policy --format json
```

</instruction>

</xml>
