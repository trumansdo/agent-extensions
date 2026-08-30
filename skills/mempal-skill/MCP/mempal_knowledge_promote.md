<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_knowledge_promote">

<instruction spec="markdown">

# mempal_knowledge_promote

gate-enforced knowledge lifecycle promotion。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `drawer_id` | string | 是 | 要提升的 drawer |
| `status` | string | 是 | 目标状态 |
| `verification_refs` | string[] | 是 | 验证证据 |
| `reason` | string | 是 | 理由 |
| `reviewer` | string | 否 | 审查者 |
| `allow_counterexamples` | bool | 否 | 允许反例 |

</instruction>

<instruction spec="markdown">

## 响应
`{drawer_id, old_status, new_status, verification_refs, gate?}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "drawer_id": "abc123",
  "status": "promoted",
  "reason": "verified by peer review"
}
```

</instruction>

</xml>
