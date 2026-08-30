<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_kg">

<instruction spec="markdown">

# mempal_kg

知识图谱三元组管理。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `action` | string | 是 | `add\|query\|invalidate\|timeline\|stats` |
| `subject` | string | add | 主语 |
| `predicate` | string | add | 谓词 |
| `object` | string | add | 宾语 |
| `triple_id` | string | invalidate | 要失效的三元组 |
| `active_only` | bool | 否 | 默认 true |
| `source_drawer` | string | 否 | 来源 drawer |
| `subject` | string | timeline | 主语（timeline 用） |

</instruction>

<instruction spec="markdown">

## 响应
`{action, triples[], stats?}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "action": "add",
  "subject": "Rust",
  "predicate": "uses",
  "object": "sqlite-vec"
}
```

</instruction>

</xml>
