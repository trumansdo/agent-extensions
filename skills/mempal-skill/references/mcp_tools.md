<xml role="严格遵守人格角色定义" desc="mempal 参考文档：mcp_tools">

<instruction spec="markdown">

# mempal MCP 工具参考

mempal 通过 `mempal serve --mcp` 暴露 MCP 工具。MCP ServerInfo.instructions 中嵌入完整的 MEMORY_PROTOCOL（17 条规则），任何 MCP 客户端连接时自动学会使用方式——零配置。

</instruction>

<instruction spec="markdown">

## 全部 MCP 工具（20 个）

| 工具 | 操作 | 核心用途 | 版本 |
|------|------|---------|------|
| `mempal_status` | 只读 | 会话开始：schema 版本、drawer 数量、scope 分布、MEMORY_PROTOCOL、AAAK spec | v0.3.0 |
| `mempal_search` | 只读 | 混合检索：BM25 + 向量 + RRF + tunnel hints + AAAK 结构化 signals（entities/topics/flags/emotions/importance_stars） | v0.3.0 |
| `mempal_context` | 只读 | mind-model 运行时上下文：按 `dao_tian→dao_ren→shu→qi` 组装，`dao_tian` 默认 1 条，辅助 workflow/skill/tool 选择但不自动执行 | v0.4.0 |
| `mempal_field_taxonomy` | 只读 | 只读推荐 field 值列表，引导 typed memory 的 field 选择 | v0.4.0 |
| `mempal_ingest` | 写 | 写入记忆（支持 dry_run、importance 0-5、typed/bootstrap 全参数字段）；per-source flock 锁防并发 race | v0.3.0 |
| `mempal_delete` | 写 | 软删除 drawer，带审计日志，purge 前可恢复 | v0.3.0 |
| `mempal_taxonomy` | 读写 | Wing/Room 路由关键词管理（list/edit） | v0.3.0 |
| `mempal_kg` | 读写 | 知识图谱三元组：add/query/invalidate/timeline/stats | v0.3.0 |
| `mempal_tunnels` | 读写 | 跨 Wing 链接发现与管理（add/list/delete/follow） | v0.3.0 |
| `mempal_peek_partner` | 只读 | 读 partner agent 实时 session 文件，不进 mempal | v0.3.0 |
| `mempal_cowork_push` | 写 | 向 partner 投递 ephemeral handoff 消息（≤ 8KB），at-next-submit 交付 | v0.3.0 |
| `mempal_fact_check` | 只读 | 离线矛盾检测：SimilarNameConflict / RelationContradiction / StaleFact | v0.3.0 |
| `mempal_knowledge_distill` | 写 | 从 evidence refs 创建 candidate knowledge drawer（dao_ren/qi） | v0.4.0 |
| `mempal_knowledge_policy` | 只读 | Stage-1 晋升门槛策略表：列出各 tier 晋升条件 | v0.4.0 |
| `mempal_knowledge_gate` | 只读 | 评估 knowledge drawer 是否满足晋升门槛 | v0.4.0 |
| `mempal_knowledge_promote` | 写 | gate-enforced 知识晋升，需 verification refs | v0.4.0 |
| `mempal_knowledge_demote` | 写 | evidence-backed 知识降级/退役，需 counterexample refs | v0.4.0 |
| `mempal_knowledge_publish_anchor` | 写 | metadata-only 外向 anchor 发布（worktree → repo → global） | v0.4.0 |
| `mempal_knowledge_cards` | 读写 | Phase-2 知识卡：list/get/events/gate/promote/demote/retrieve；retrieve 通过 linked evidence 返回 active cards | v0.4.0 |
| `mempal_phase3` | 读写 | Phase-3 运行时采纳证据：guidance/prepare/capture/check/record/review/readiness/gate/evaluator_advise/default_proposal/research_validate/research_ingest | v0.4.0 |

</instruction>

<instruction spec="markdown">

## 工具选择矩阵（按场景）

| 场景 | 优先工具 | 其次 |
|------|---------|------|
| 打开项目，需要背景 | `mempal_status` → `mempal wake-up` | `mempal_context` |
| 查历史决策/设计理由 | `mempal_search`（英文 query + wing/room 过滤） | `mempal_search` 加大 top_k |
| 需要 typed 操作指导 | `mempal_context` | — |
| 保存关键决策 | `mempal_ingest`（importance ≥ 3） | — |
| 检查存储内容是否矛盾 | `mempal_fact_check` | `mempal_kg query` |
| 从证据提炼知识 | `mempal_knowledge_distill` → `mempal_knowledge_gate` → `mempal_knowledge_promote` | — |
| 管理结构化事实 | `mempal_kg add/query` | `mempal_kg timeline` |
| Partner 沟通 | `mempal_peek_partner` / `mempal_cowork_push` | — |
| 知识质量管理 | `mempal_knowledge_cards gate/promote/demote` | `mempal_knowledge_cards retrieve` |
| 运行时反馈记录 | `mempal_phase3 adoption capture/record` | `mempal_phase3 adoption review` |

</instruction>

</xml>
