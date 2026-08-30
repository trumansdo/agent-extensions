<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_taxonomy">

<instruction spec="markdown">

# mempal_taxonomy

Wing/Room 路由关键词管理。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `action` | string | 是 | `list` 或 `edit` |
| `wing` | string | edit | 编辑时的 wing |
| `room` | string | edit | 编辑时的 room |
| `keywords` | string[] | edit | 编辑时的关键词 |

</instruction>

<instruction spec="markdown">

## 响应
`{action, entries[]}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "action": "list"
}
```

</instruction>

</xml>
