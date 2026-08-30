<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_delete">

<instruction spec="markdown">

# mempal_delete

soft-delete + audit。

</instruction>

<instruction spec="markdown">

## 请求
| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `drawer_id` | string | 是 | 要删除的 drawer |

</instruction>

<instruction spec="markdown">

## 响应
`{drawer_id, deleted, message}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "drawer_id": "abc123"
}
```

</instruction>

</xml>
