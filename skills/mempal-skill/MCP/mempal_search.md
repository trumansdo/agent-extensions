<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_search">

<instruction spec="markdown">

# mempal_search

混合检索（BM25 + 向量 + RRF + tunnel hints）+ AAAK 结构化 signals。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 默认 | 说明 |
|------|------|------|------|------|
| `query` | string | 是 | — | 自然语言查询 |
| `wing` | string | 否 | — | wing 精确匹配。不确定时留空 |
| `room` | string | 否 | — | room 精确匹配 |
| `top_k` | number | 否 | 10 | 最大返回数 |
| `memory_kind` | string | 否 | — | `evidence` 或 `knowledge` |
| `domain` | string | 否 | — | `project\|agent\|skill\|global` |
| `field` | string | 否 | — | bootstrap field |
| `tier` | string | 否 | — | `qi\|shu\|dao_ren\|dao_tian` |
| `status` | string | 否 | — | `candidate\|promoted\|canonical\|demoted\|retired` |
| `anchor_kind` | string | 否 | — | `global\|repo\|worktree` |
| `with_neighbors` | bool | 否 | false | 包含前后邻居 chunk |

</instruction>

<instruction spec="markdown">

## 响应
```json
{
  "results": [{
    "drawer_id": "str",
    "content": "str",
    "wing": "str",
    "room": "str",
    "source_file": "str",
    "similarity": 0.95,
    "route": {
      "wing": "str",
      "room": "str",
      "confidence": 0.85,
      "reason": "str"
    },
    "tunnel_hints": ["other_wing"],
    "neighbors": {
      "prev": { "drawer_id": "str", "content": "str", "chunk_index": 0 },
      "next": { "drawer_id": "str", "content": "str", "chunk_index": 1 }
    },
    "entities": ["ENT"],
    "topics": ["topic"],
    "flags": ["DECISION"],
    "emotions": ["neutral"],
    "importance_stars": 4,
    "memory_kind": "evidence",
    "domain": "project",
    "field": "str",
    "statement": "str",
    "tier": "shu",
    "status": "promoted",
    "anchor_kind": "repo",
    "anchor_id": "str",
    "parent_anchor_id": "str"
  }]
}
```

</instruction>

<instruction spec="markdown">

## 示例
```json
// 请求
{
  "query": "why clerk over auth0",
  "wing": "myapp",
  "top_k": 5
}
```

</instruction>

</xml>
