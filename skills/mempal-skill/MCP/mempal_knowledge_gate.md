<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_knowledge_gate">

<instruction spec="markdown">

# mempal_knowledge_gate

只读 promotion readiness check。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `drawer_id` | string | 是 | 要检查的 drawer |
| `target_status` | string | 否 | 目标状态 |
| `reviewer` | string | 否 | 审查者 |
| `allow_counterexamples` | bool | 否 | 允许反例 |

</instruction>

<instruction spec="markdown">

## 响应
`{drawer_id, tier, status, target_status, allowed, reasons, requirements, evidence_counts}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "drawer_id": "abc123",
  "allowed": true,
  "reasons": ["meets minimum supporting refs"]
}
```

</instruction>

</xml>
