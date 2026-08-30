<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_knowledge_cards">

<instruction spec="markdown">

# mempal_knowledge_cards

Phase-2 knowledge card 综合管理。通过 `action` 参数选择操作。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `action` | string | 是 | `list\|get\|events\|gate\|promote\|demote\|retrieve` |
| `card_id` | string | 部分 | get/events/gate/promote/demote 时必填 |
| `query` | string | retrieve | 检索用 |
| `top_k` | number | 否 | retrieve 时默认5 |
| `evidence_top_k` | number | 否 | retrieve 时默认20 |
| `tier` | string | 否 | 过滤 |
| `status` | string | 否 | 过滤 |
| `target_status` | string | 否 | gate/promote |
| `verification_refs` | string[] | 否 | promote |
| `evidence_refs` | string[] | 否 | demote |
| `reason` | string | 否 | promote/demote |
| `enforce_gate` | bool | 否 | promote 时默认 true |
| `reviewer` | string | 否 | 审查者 |
| `allow_counterexamples` | bool | 否 | 允许反例 |
| `reason_type` | string | 否 | demote 的理由类型 |
| `domain` | string | 否 | 领域过滤 |
| `field` | string | 否 | field 过滤 |
| `anchor_kind` | string | 否 | anchor 类型过滤 |
| `anchor_id` | string | 否 | anchor ID 过滤 |
| `cwd` | string | 否 | 工作目录 |

</instruction>

<instruction spec="markdown">

## 响应
`{cards[], retrieved[], events[], gate?, promote?, demote?}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "action": "retrieve",
  "query": "auth decision",
  "top_k": 3
}
```

</instruction>

</xml>
