<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_knowledge_publish_anchor">

<instruction spec="markdown">

# mempal_knowledge_publish_anchor

metadata-only outward anchor publication。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `drawer_id` | string | 是 | 要发布的 drawer |
| `to` | string | 是 | `global\|repo\|worktree` |
| `target_anchor_id` | string | 否 | 目标 anchor ID |
| `cwd` | string | 否 | 工作目录 |
| `reason` | string | 是 | 理由 |
| `reviewer` | string | 否 | 审查者 |

</instruction>

<instruction spec="markdown">

## 响应
`{drawer_id, old_anchor_kind, old_anchor_id, old_parent_anchor_id?, new_anchor_kind, new_anchor_id, new_parent_anchor_id?}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "drawer_id": "abc123",
  "to": "repo",
  "reason": "stable design decision"
}
```

</instruction>

</xml>
