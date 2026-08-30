<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_context">

<instruction spec="markdown">

# mempal_context

mind-model runtime context 组装。按 dao_tian→dao_ren→shu→qi 层级注入。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 默认 | 说明 |
|------|------|------|------|------|
| `query` | string | 是 | — | 当前任务简述 |
| `field` | string | 否 | "general" | field |
| `domain` | string | 否 | "project" | `project\|agent\|skill\|global` |
| `cwd` | string | 否 | — | 工作目录 |
| `include_evidence` | bool | 否 | false | 包含 evidence |
| `include_cards` | bool | 否 | false | 包含 cards |
| `max_items` | number | 否 | 12 | 最大条目 |
| `dao_tian_limit` | number | 否 | 1 | dao_tian 上限，0=禁用 |

</instruction>

<instruction spec="markdown">

## 响应
`query`, `domain`, `field`, `anchors[]`, `sections[]`（含 name, items[]）

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "query": "implement auth",
  "domain": "project",
  "field": "backend",
  "sections": [{
    "name": "dao_tian",
    "items": [{"drawer_id": "abc", "text": "use Clerk for auth"}]
  }]
}
```

</instruction>

</xml>
