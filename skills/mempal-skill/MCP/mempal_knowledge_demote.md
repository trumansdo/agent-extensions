<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_knowledge_demote">

<instruction spec="markdown">

# mempal_knowledge_demote

evidence-backed knowledge demotion/retirement。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `drawer_id` | string | 是 | 要降级的 drawer |
| `status` | string | 是 | 目标状态 |
| `evidence_refs` | string[] | 是 | 证据引用 |
| `reason` | string | 是 | 理由 |
| `reason_type` | string | 是 | 理由类型 |

</instruction>

<instruction spec="markdown">

## 响应
`{drawer_id, old_status, new_status, counterexample_refs}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "drawer_id": "abc123",
  "status": "demoted",
  "reason": "outdated approach",
  "reason_type": "stale"
}
```

</instruction>

</xml>
