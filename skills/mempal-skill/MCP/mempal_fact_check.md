<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_fact_check">

<instruction spec="markdown">

# mempal_fact_check

离线矛盾检测（SimilarNameConflict/RelationContradiction/StaleFact）。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `text` | string | 是 | 要检查的文本 |
| `wing` | string | 否 | wing 过滤 |
| `room` | string | 否 | room 过滤 |
| `now` | string | 否 | RFC3339 当前时间 |

</instruction>

<instruction spec="markdown">

## 响应
`{issues[], checked_entities[], kg_triples_scanned}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "text": "We use Auth0 for authentication",
  "wing": "myapp"
}
```

</instruction>

</xml>
