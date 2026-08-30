<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_tunnels">

<instruction spec="markdown">

# mempal_tunnels

跨 Wing 链接发现。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 默认 | 说明 |
|------|------|------|------|------|
| `action` | string | 否 | "discover" | `list\|discover\|follow\|add\|delete` |
| `wing` | string | 否 | — | 过滤 |
| `kind` | string | 否 | "all" | `passive\|explicit\|all` |
| `from` | object | follow | — | `{wing, room?}` |
| `left` | object | add | — | `{wing, room?}` |
| `right` | object | add | — | `{wing, room?}` |
| `label` | string | add | — | 标签 |
| `tunnel_id` | string | delete | — | 隧道 ID |
| `max_hops` | number | 否 | 1 | 跟随深度 |

</instruction>

<instruction spec="markdown">

## 响应
`{tunnels[]}`：tunnel_id, kind, wings[], label, etc.

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "action": "list",
  "kind": "explicit"
}
```

</instruction>

</xml>
