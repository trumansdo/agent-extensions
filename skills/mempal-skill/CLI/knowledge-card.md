<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：knowledge-card">

<instruction spec="markdown">

# mempal knowledge-card

Phase-2 知识卡片管理。

</instruction>

<instruction spec="markdown">

## 子命令

### create — 创建 card
```
mempal knowledge-card create
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--id` | STRING | 可选 ID |
| `--statement` | STRING | **必填**。陈述 |
| `--content` | STRING | **必填**。内容 |
| `--tier` | STRING | **必填**。层级 |
| `--status` | STRING | **必填**。状态 |
| `--domain` | STRING (默认 `project`) | 领域 |
| `--field` | STRING (默认 `general`) | field |
| `--anchor-kind` | STRING (默认 `repo`) | anchor 类型 |
| `--anchor-id` | STRING | **必填**。anchor ID |
| `--parent-anchor-id` | STRING | 父 anchor |
| `--scope-constraints` | STRING | 作用域 |
| `--intent-tag` | STRING[] | 意图标签 |
| `--workflow-bias` | STRING[] | 工作流偏好 |
| `--tool-need` | STRING[] | 工具需求 |
| `--format` | `plain\|json` (默认 `plain`) | 输出 |

### get — 获取 card 详情
```
mempal knowledge-card get <card_id>
```

### list — 列出 cards
```
mempal knowledge-card list
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--tier` | STRING | tier 过滤 |
| `--status` | STRING | status 过滤 |
| `--domain` | STRING | domain 过滤 |
| `--field` | STRING | field 过滤 |
| `--anchor-kind` | STRING | anchor-kind 过滤 |
| `--anchor-id` | STRING | anchor-id 过滤 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### retrieve — 通过 evidence 检索 cards
```
mempal knowledge-card retrieve <query>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--domain` | STRING (默认 `project`) | 领域 |
| `--field` | STRING (默认 `general`) | field |
| `--cwd` | PATH | 工作目录 |
| `--top-k` | usize (默认5) | 最大返回数 |
| `--evidence-top-k` | usize (默认20) | evidence 检索深度 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### link — 链接 evidence 到 card
```
mempal knowledge-card link <card_id> <evidence_drawer_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--role` | `supporting\|verification\|counterexample\|teaching` | **必填**。角色 |
| `--note` | STRING | 备注 |
| `--id` | STRING | 链接 ID |

### event — 追加 card 事件
```
mempal knowledge-card event <card_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--type` | `created\|promoted\|demoted\|retired\|linked\|unlinked\|updated\|published_anchor` | **必填**。事件类型 |
| `--reason` | STRING | **必填**。理由 |
| `--from-status` | STRING | 来源状态 |
| `--to-status` | STRING | 目标状态 |
| `--actor` | STRING | 执行者 |
| `--metadata-json` | JSON | 元数据 |
| `--id` | STRING | 事件 ID |

### events — 列出 card 事件
```
mempal knowledge-card events <card_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### gate — card 提升门槛检查
```
mempal knowledge-card gate <card_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--target-status` | STRING | 目标状态 |
| `--reviewer` | STRING | 审查者 |
| `--allow-counterexamples` | flag | 允许反例 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### promote — card 提升
```
mempal knowledge-card promote <card_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--status` | STRING | **必填**。目标状态 |
| `--verification-ref` | STRING[] | 验证证据引用 |
| `--reason` | STRING | **必填**。理由 |
| `--reviewer` | STRING | 审查者 |
| `--allow-counterexamples` | flag | 允许反例 |
| `--enforce-gate` | bool (默认 true) | 是否执行 gate 检查 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### demote — card 降级
```
mempal knowledge-card demote <card_id>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--status` | STRING | **必填**。目标状态 |
| `--evidence-ref` | STRING[] | 证据引用 |
| `--reason` | STRING | **必填**。理由 |
| `--reason-type` | STRING | **必填**。理由类型 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### backfill-plan — 回填报告
```
mempal knowledge-card backfill-plan
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--tier` | STRING | tier 过滤 |
| `--status` | STRING | status 过滤 |
| `--domain` | STRING | domain 过滤 |
| `--field` | STRING | field 过滤 |
| `--anchor-kind` | STRING | anchor-kind 过滤 |
| `--anchor-id` | STRING | anchor-id 过滤 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### backfill-apply — 执行回填
```
mempal knowledge-card backfill-apply
```
| 参数 | 类型 | 说明 |
|------|------|------|
|（同 backfill-plan 过滤条件） | | |
| `--execute` | flag | **实际写入**（默认 dry-run） |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal knowledge-card create --statement "..." --tier shu --status candidate --anchor-id repo1
mempal knowledge-card retrieve "auth decision"
mempal knowledge-card backfill-apply --execute
```

</instruction>

</xml>
