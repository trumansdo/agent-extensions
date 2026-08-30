<xml role="严格遵守人格角色定义" desc="mempal 参考文档：memory_protocol">

<instruction spec="markdown">

# MEMORY_PROTOCOL 规则

MCP ServerInfo.instructions 嵌入的 17 条规则（完整版）：

| # | 规则 | 核心要求 |
|---|------|---------|
| 0 | FIRST-TIME SETUP | 每次会话开始必调 `mempal_status` |
| 1 | WAKE UP | `wake-up` 是 L0/L1 刷新，不是 typed 上下文组装器 |
| 2 | VERIFY BEFORE ASSERTING | 先搜再断言 |
| 3 | QUERY WHEN UNCERTAIN | 不确定时用 `mempal_search` |
| 3a | TRANSLATE QUERIES TO ENGLISH | 非英语查询翻译为英语再搜 |
| 3b | USE MIND-MODEL CONTEXT | 用 `mempal_context` 获取 typed 指导 |
| 4 | SAVE AFTER DECISIONS | 决定后 `mempal_ingest`（importance ≥ 3） |
| 5 | CITE EVERYTHING | 引用 `drawer_id` + `source_file` |
| 5a | KEEP A DIARY | `wing="agent-diary"` 记录行为观察 |
| 8 | PARTNER AWARENESS | `mempal_peek_partner` 查看伙伴实时状态 |
| 9 | DECISION CAPTURE | ingest 是存决策，不是存聊天日志 |
| 10 | COWORK PUSH | `mempal_cowork_push` 向伙伴投递消息 |
| 11 | VERIFY BEFORE INGEST | 存前 `mempal_fact_check` 检测矛盾 |
| 12 | CHECK GATE | 先用 `mempal_knowledge_gate` 检查晋升门槛 |
| 13 | DISTILL FROM EVIDENCE | 用 `mempal_knowledge_distill` 从证据提炼 |
| 14 | MUTATE WITH EVIDENCE | promote/demote 需证据引用 |
| 15 | PUBLISH ACROSS ANCHORS | anchor 发布与 tier/status 分开 |
| 16 | GOVERN CARDS | Phase-2 知识卡生命周期 |
| 17 | RECORD ADOPTION | Phase-3 运行时采纳证据 |

</instruction>

</xml>
