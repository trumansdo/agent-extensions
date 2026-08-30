<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_ingest">

<instruction spec="markdown">

# mempal_ingest

写记忆（支持 dry_run + lock_wait_ms）。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `content` | string | 是 | 记忆内容 |
| `wing` | string | 是 | wing 名称 |
| `room` | string | 否 | room |
| `source` | string | 否 | 来源 |
| `dry_run` | bool | 否 | 预览 |
| `diary_rollup` | bool | 否 | 合并到 agent-diary |
| `importance` | number | 否 | 0-5 |
| `memory_kind` | string | 否 | evidence/knowledge |
| `domain` | string | 否 | project/agent/skill/global |
| `field` | string | 否 | bootstrap field |
| `statement` | string | 否 | 知识陈述 |
| `tier` | string | 否 | knowledge tier |
| `status` | string | 否 | knowledge status |
| `supporting_refs` | string[] | 否 | 证据引用 |
| `counterexample_refs` | string[] | 否 | 反例引用 |
| `teaching_refs` | string[] | 否 | 教学引用 |
| `verification_refs` | string[] | 否 | 验证引用 |
| `provenance` | string | 否 | `runtime\|research\|human` |
| `scope_constraints` | string | 否 | 作用域约束 |
| `anchor_kind` | string | 否 | `global\|repo\|worktree` |
| `anchor_id` | string | 否 | anchor ID |
| `parent_anchor_id` | string | 否 | 父 anchor ID |
| `trigger_hints` | object | 否 | intent_tags/workflow_bias/tool_needs |
| `cwd` | string | 否 | 工作目录 |

</instruction>

<instruction spec="markdown">

## 响应
`{drawer_id, duplicate_warning?, lock_wait_ms?}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "content": "We chose Clerk over Auth0 for better DX",
  "wing": "myapp",
  "room": "decisions",
  "importance": 4
}
```

</instruction>

</xml>
