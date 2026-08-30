<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_peek_partner">

<instruction spec="markdown">

# mempal_peek_partner

读 partner agent 当前 session（live，不存储）。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 默认 | 说明 |
|------|------|------|------|------|
| `tool` | string | 是 | — | `auto\|claude\|codex` |
| `limit` | number | 否 | 30 | 最大消息数 |
| `since` | string | 否 | — | RFC3339 时间过滤 |

</instruction>

<instruction spec="markdown">

## 响应
`{partner_tool, session_path?, session_mtime?, partner_active, messages[], truncated}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "tool": "auto",
  "limit": 10
}
```

</instruction>

</xml>
