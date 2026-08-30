<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_phase3">

<instruction spec="markdown">

# mempal_phase3

Phase-3 runtime adoption evidence 综合管理。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `action` | string | 是 | 见下方支持的操作列表 |
| `track` | string | 部分 | 记录相关 action 时必填 |
| `signal` | string | 部分 | 记录相关 action 时必填 |
| `feature` | string | 部分 | 记录相关 action 时必填 |
| `id` | string | 否 | 事件 ID |
| `candidate` | string | gate/readiness/default_proposal/rollback_control | `card-context` |
| `surface` | string | capture | capture 用 |
| `outcome` | string | capture | capture 用 |
| `subject_kind` | string | evaluator_advise | evaluator 用 |
| `subject_id` | string | evaluator_advise | evaluator 用 |
| `proposed_action` | string | evaluator_advise | evaluator 用 |
| `evidence_refs` | string[] | 否 | 证据引用 |
| `counterexample_refs` | string[] | 否 | 反例引用 |
| `risk_notes` | string[] | 否 | 风险评估 |
| `rollback_criteria` | string[] | 否 | 回滚标准 |
| `query` | string | 否 | 查询原文 |
| `context_hash` | string | 否 | 上下文 hash |
| `card_id` | string | 否 | 关联 card |
| `evaluator_id` | string | 否 | evaluator ID |
| `research_report_id` | string | 否 | research report ID |
| `note` | string | 否 | 备注 |
| `metadata` | object | 否 | 元数据 JSON |
| `limit` | number | 否 | review/list 用 |
| `execute` | bool | 否 | 实际写入 |
| `allow_warnings` | bool | 否 | 允许警告 |
| `report` | json | research | research report |

支持 actions: `guidance`, `instrumentation_policy`, `prepare_record`, `capture`, `check_record`, `record_checked`, `review`, `record`, `list`, `stats`, `gate`, `readiness`, `research_validate_plan`, `research_ingest_plan`, `evaluator_advise`, `default_proposal`, `rollback_control`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "action": "prepare_record",
  "track": "card_context",
  "signal": "accepted",
  "feature": "include_cards"
}
```

</instruction>

</xml>
