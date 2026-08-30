<xml role="严格遵守人格角色定义" desc="mempal 参考文档：triggers">

<instruction spec="markdown">

# mempal 触发信号

</instruction>

<instruction spec="markdown">

## 用户话语 → 触发动作

| 用户话语 | 触发动作 | 具体操作 |
|----------|---------|---------|
| "还记得之前怎么做的吗"、"查一下历史" | search | `mempal search "keyword" --wing X` |
| "为什么不选 X"、"设计理由是什么" | search | `mempal search "reason choose X" --wing X` |
| "记下来"、"记录一下"、"记住这个" | ingest | `mempal ingest`（importance ≥ 3） |
| "这个决定要存下来" | ingest | `mempal ingest`（importance ≥ 4） |
| "这次踩了个坑" | ingest | `mempal ingest`（room=bugs, importance ≥ 3） |
| "给我一些上下文"、"当前背景是什么" | search + context | `mempal_search` → `mempal_context` |
| "看看 Claude/Codex 在做什么" | peek | `mempal_peek_partner` |
| "告诉 X…"、"给 X 留个言" | push | `mempal_cowork_push` |
| "检查一下有没有矛盾" | fact-check | `mempal_fact_check` |
| "这个经验值得提炼" | distill | `mempal_knowledge_distill` |

</instruction>

<instruction spec="markdown">

## 自动触发（无需用户明示）

1. **每个新 session** — `mempal status` → `mempal wake-up` → `mempal_context`
2. **回答项目历史问题前** — 先 `mempal search` 核实
3. **每次 git commit 前** — `mempal ingest` 关键决策
4. **引用之前决策时** — 必须带 `drawer_id` + `source_file`

</instruction>

</xml>
