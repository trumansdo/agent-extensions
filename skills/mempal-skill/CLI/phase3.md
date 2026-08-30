<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：phase3">

<instruction spec="markdown">

# mempal phase3

Phase-3 运行时采纳证据系统。

</instruction>

<instruction spec="markdown">

## 子命令：adoption
### guidance — 记录语义指导
```
mempal phase3 adoption guidance
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### instrumentation-policy — 仪表化策略
```
mempal phase3 adoption instrumentation-policy
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### prepare-record — 生成 record 命令
```
mempal phase3 adoption prepare-record
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--track` | `runtime_adoption\|card_context\|card_embedding\|evaluator\|research_adapter` | **必填** |
| `--signal` | `used\|accepted\|rejected\|miss\|rollback\|contradiction\|neutral` | **必填** |
| `--feature` | STRING | **必填**。特性名 |
| `--query` | STRING | 查询原文 |
| `--context-hash` | STRING | 上下文 hash |
| `--card-id` | STRING | 关联 card ID |
| `--evaluator-id` | STRING | evaluator ID |
| `--research-report-id` | STRING | research report ID |
| `--note` | STRING | 备注 |
| `--metadata-json` | JSON | 元数据 |
| `--id` | STRING | 事件 ID |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### capture — surface/outcome 映射到 checked record
```
mempal phase3 adoption capture
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--surface` | STRING | **必填**。使用的表面 |
| `--outcome` | STRING | **必填**。结果 |
| `--query` | STRING | 查询原文 |
| `--context-hash` | STRING | 上下文 hash |
| `--card-id` | STRING | 关联 card ID |
| `--evaluator-id` | STRING | evaluator ID |
| `--research-report-id` | STRING | research report ID |
| `--note` | STRING | 备注 |
| `--metadata-json` | JSON | 元数据 |
| `--id` | STRING | 事件 ID |
| `--execute` | flag | 实际写入 |
| `--allow-warnings` | flag | 允许警告时仍写入 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### check-record — 只读质量检查
同 prepare-record 参数集。

### record-checked — 质量门控写入
同 prepare-record 参数集 + `--allow-warnings`。

### review — 汇总采纳证据
```
mempal phase3 adoption review
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--track` | STRING | track 过滤 |
| `--feature` | STRING | feature 过滤 |
| `--signal` | STRING | signal 过滤 |
| `--limit` | usize (默认10000) | 最大事件数 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### record — 直接写入
同 prepare-record 参数集。

### list — 列出事件
```
mempal phase3 adoption list
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--track` | STRING | track 过滤 |
| `--feature` | STRING | feature 过滤 |
| `--limit` | usize (默认50) | 最大返回数 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### stats — 统计
```
mempal phase3 adoption stats
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--track` | STRING | track 过滤 |
| `--feature` | STRING | feature 过滤 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

</instruction>

<instruction spec="markdown">

## 子命令：evaluator
### advise — evaluator 建议
```
mempal phase3 evaluator advise
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--evaluator-id` | STRING | evaluator ID |
| `--subject-kind` | STRING | **必填**。主体类型 |
| `--subject-id` | STRING | **必填**。主体 ID |
| `--proposed-action` | STRING | **必填**。提议操作 |
| `--evidence-ref` | STRING[] | 证据引用 |
| `--counterexample-ref` | STRING[] | 反例引用 |
| `--risk-note` | STRING[] | 风险备注 |
| `--note` | STRING | 备注 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

</instruction>

<instruction spec="markdown">

## 子命令
### default-proposal — card-context 默认开启提案
```
mempal phase3 default-proposal <candidate>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `<candidate>` | `card-context` | 提案候选 |
| `--rollback-criterion` | STRING[] | 回滚标准 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### default-control — card-context 开关控制
```
mempal phase3 default-control <candidate>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--enable` | flag | 启用（与 --disable 互斥） |
| `--disable` | flag | 禁用（与 --enable 互斥） |
| `--rollback-criterion` | STRING[] | 回滚标准 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### rollback-control — 回滚策略
```
mempal phase3 rollback-control <candidate>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `<candidate>` | `card-context` | 候选 |
| `--execute` | flag | 执行回滚 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### gate — gate 检查
```
mempal phase3 gate <candidate>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `<candidate>` | `card-context-default` \| `card-embeddings` \| `evaluator-api` \| `research-adapter` | 候选 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### readiness — 就绪检查
```
mempal phase3 readiness <candidate>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `<candidate>` | `card-context-default` | 候选 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### research-validate-plan — 验证 research report
```
mempal phase3 research-validate-plan <path>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `<path>` | PATH | research report JSON 路径 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

### research-ingest-plan — research 写入 evidence
```
mempal phase3 research-ingest-plan <path>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `<path>` | PATH | research report JSON 路径 |
| `--execute` | flag | 实际写入（默认 dry-run） |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal phase3 adoption guidance
mempal phase3 adoption prepare-record --track card_context --signal accepted --feature include_cards
mempal phase3 adoption capture --surface mempal_context --outcome useful --execute
mempal phase3 evaluator advise --subject-kind card --subject-id card_abc --proposed-action promote
mempal phase3 readiness card-context
```

</instruction>

</xml>
