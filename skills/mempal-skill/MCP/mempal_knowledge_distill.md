<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_knowledge_distill">

<instruction spec="markdown">

# mempal_knowledge_distill

从 evidence drawer refs 创建 candidate knowledge drawer。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `statement` | string | 是 | 知识陈述 |
| `content` | string | 是 | 内容 |
| `tier` | string | 是 | `qi\|shu\|dao_ren\|dao_tian` |
| `supporting_refs` | string[] | 是 | 支持证据 drawer IDs |
| `counterexample_refs` | string[] | 否 | 反例 |
| `teaching_refs` | string[] | 否 | 教学引用 |
| `domain` | string | 否 | 领域 |
| `field` | string | 否 | field |
| `wing` | string | 否 | wing |
| `room` | string | 否 | room |
| `scope_constraints` | string | 否 | 作用域约束 |
| `trigger_hints` | object | 否 | `{intent_tags[], workflow_bias[], tool_needs[]}` |
| `cwd` | string | 否 | 工作目录 |
| `importance` | number | 否 | 重要性 0-5 |
| `dry_run` | bool | 否 | 预览模式 |

</instruction>

<instruction spec="markdown">

## 响应
`{drawer_id, created, dry_run}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "statement": "Use Clerk for auth",
  "content": "Clerk is better than Auth0 for DX",
  "tier": "shu",
  "supporting_refs": ["drawer_abc"]
}
```

</instruction>

</xml>
