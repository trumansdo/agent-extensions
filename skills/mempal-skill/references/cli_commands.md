<xml role="严格遵守人格角色定义" desc="mempal 参考文档：cli_commands">

<instruction spec="markdown">

# mempal CLI 命令参考

</instruction>

<instruction spec="markdown">

## 一、核心工作流命令

| 命令 | 功能 | 示例 |
|------|------|------|
| `mempal init <DIR> [--dry-run]` | 扫描目录树，推断 wing 名和 taxonomy rooms | `mempal init ./myapp --dry-run` |
| `mempal ingest <DIR> --wing <W> [--dry-run]` | 分块、嵌入、存入记忆库 | `mempal ingest ./docs --wing myapp` |
| `mempal search <QUERY>` | 混合检索（BM25 关键词 + 向量语义 + RRF 融合），默认 top_k=10 | `mempal search "why clerk over auth0"` |
| `mempal context <QUERY>` | 组装 mind-model 运行时上下文包（dao_tian→dao_ren→shu→qi→evidence），dao_tian 默认最多 1 条 | `mempal context "当前任务" --include-cards` |
| `mempal wake-up [--format aaak]` | L0+L1 会话唤醒，按重要性排序，不是类型化的 mind-model 上下文 | `mempal wake-up` |
| `mempal status` | 宫殿概览：schema 版本、drawer 数量、taxonomy 条目、per-wing/room 分布 | `mempal status` |

参数详情见 `CLI/` 目录下对应文件。

</instruction>

<instruction spec="markdown">

## 二、search 命令参数

```
mempal search <query> [--wing W] [--room R] [--json]
    [--memory-kind evidence|knowledge]    # 记忆类型过滤
    [--domain project|agent|skill|global] # 领域过滤
    [--field STRING]                      # field 过滤
    [--tier qi|shu|dao_ren|dao_tian]     # 认知层次过滤
    [--status candidate|promoted|canonical|demoted|retired]  # 状态过滤
    [--anchor-kind global|repo|worktree]  # anchor 类型过滤
    [--top-k N] [--with-neighbors]        # 邻居 chunk 注入
```

</instruction>

<instruction spec="markdown">

## 三、context 命令参数

```
mempal context <query> [--field general] [--domain project] [--cwd PATH]
    [--format plain|json] [--include-evidence] [--include-cards]
    [--no-include-cards] [--max-items 12] [--dao-tian-limit 1]
```

</instruction>

<instruction spec="markdown">

## 四、知识生命周期（Stage-1）

```
mempal knowledge distill --statement "..." --content "..." --tier dao_ren|qi
    --supporting-ref <EVIDENCE_DRAWER_ID> [--counterexample-ref ...] [--teaching-ref ...]
    [--domain project] [--field general] [--cwd PATH] [--importance 2] [--dry-run]

mempal knowledge gate <DRAWER_ID> [--target-status promoted|canonical]
    [--reviewer human] [--allow-counterexamples] [--format plain|json]

mempal knowledge promote <DRAWER_ID> --status promoted|canonical
    --verification-ref <EVIDENCE_DRAWER_ID> --reason "..."

mempal knowledge demote <DRAWER_ID> --status demoted|retired
    --evidence-ref <EVIDENCE_DRAWER_ID> --reason "..." --reason-type contradicted|obsolete|superseded|out_of_scope|unsafe

mempal knowledge policy [--format plain|json]  # 查看晋升门槛策略

mempal knowledge publish-anchor <DRAWER_ID> --to repo|global
    --reason "..." [--target-anchor-id global://...] [--cwd PATH]
```

**知识生命周期流程**：
```
evidence drawer → distill → candidate knowledge → gate → promote → active knowledge
                                      ↑                        ↓
                                      └── demote/retire ← counterexample evidence
```

</instruction>

<instruction spec="markdown">

## 五、知识图谱

| 命令 | 功能 | 示例 |
|------|------|------|
| `mempal kg add <S> <P> <O> [--source-drawer ID]` | 添加 subject-predicate-object 三元组 | `mempal kg add "Rust" "uses" "sqlite-vec"` |
| `mempal kg query [--subject S] [--predicate P] [--object O] [--all]` | 查询三元组，`--all` 含过期 | `mempal kg query --subject Rust` |
| `mempal kg timeline <ENTITY>` | 某实体的时间线视图 | `mempal kg timeline "mempal"` |
| `mempal kg stats` | 三元组统计 | `mempal kg stats` |
| `mempal kg list` | 列出所有三元组 | `mempal kg list` |

**KG 与 search 的关系**：
- `search` 是模糊召回（语义/关键词相似度），**永远是第一步**
- `kg` 是精确验证（结构化事实），用于精确关系查询、实体时间线、矛盾检测
- 典型模式：`search` 召回 → `kg` 校验 → `fact-check` 查冲突

</instruction>

<instruction spec="markdown">

## 六、隧道（Tunnels）

```
mempal tunnels                    # 列出隧道（flat 命令）
mempal tunnels add <LEFT> <RIGHT> # 添加显式跨 wing 链接
mempal tunnels follow <WING>      # 跟随隧道发现可达 wings
mempal tunnels delete <TUNNEL_ID> # 删除隧道
```

隧道用于**跨项目记忆链接**：当不同 wing 中有同名的 room（如都有 `auth`），tunnels 自动发现并提示，搜索结果里内联 `tunnel_hints`。

</instruction>

<instruction spec="markdown">

## 七、Taxonomy 路由管理

```
mempal taxonomy list
mempal taxonomy edit <WING> <ROOM> --keywords "关键词1,关键词2,..."
```

> **关键词语言规则：优先中文，必要时中英共存。** `wing`/`room` 的 `--keywords` 以及 `mempal_ingest` 时标注的关键词优先使用中文。英文技术专有名词需附带中文翻译，格式如 `ZeroFlow/零流式编程`、`MyBatis/数据库访问层`。例：
> ```bash
> mempal taxonomy edit progressive-experience-fs default --keywords "经验,记忆衰减,decay.py/衰减计算,标签/中文标签,SKILL.md"
> mempal ingest ./docs --wing myapp --keywords "用户认证,Auth/认证模块,SQL/数据库查询"
> ```

当目录名不足以区分内容时，通过 taxonomy edit 添加业务关键词，让搜索路由更准确。

</instruction>

<instruction spec="markdown">

## 八、Agent 协作 (Cowork)

```
mempal cowork-install-hooks [--global-codex]  # 安装 Claude Code + Codex 双向 UserPromptSubmit hook
mempal cowork-status --cwd <PATH>             # 只读查看双方 inbox 状态
mempal cowork-drain --target claude|codex     # 消费 inbox 消息（由 hook 调用）

</instruction>

<instruction spec="markdown">

# MCP 工具：
mempal_peek_partner   # 读 partner agent 的实时 session（不进 mempal）
mempal_cowork_push    # 向 partner 投递消息（≤ 8KB，at-next-submit 交付）
```

**协作语义**：
- `peek` — "partner 现在在做什么"（读 session 文件，纯只读）
- `push` — "确保 partner 注意到 X"（写入 inbox，下个 turn 注入）
- `drain` — 消费 inbox，原子性的 winner-takes-all（rename → read → delete）

</instruction>

<instruction spec="markdown">

## 九、事实核查

```
mempal fact-check <TEXT> [--wing W] [--room R] [--now UNIX_SECS]

</instruction>

<instruction spec="markdown">

# MCP 工具：
mempal_fact_check     # 检查文本是否与 KG 三元组 + 已知实体矛盾
```

三种矛盾类型：
| 类型 | 说明 |
|------|------|
| `SimilarNameConflict` | 文本中的名称与已知实体在编辑距离 ≤ 2 内相似 |
| `RelationContradiction` | 文本中的关系声明与 KG 中已有三元组矛盾 |
| `StaleFact` | KG 三元组的 valid_to 已过期 |

</instruction>

<instruction spec="markdown">

## 十、Field Taxonomy

```
mempal field-taxonomy [--format plain|json]
```

只读查看推荐的 `field` 值列表。用于 typed memory 的 `field` 维度选择——`field` 是 mind-model 元数据维度，与 wing/room 路由不同。推荐值仅供参考，自定义 field 始终有效。

</instruction>

<instruction spec="markdown">

## 十一、Phase-2 知识卡 (Knowledge Cards)

```
mempal knowledge-card create --statement "..." --content "..." --tier dao_ren|shu|qi
mempal knowledge-card get <CARD_ID>
mempal knowledge-card list [--tier ...] [--status ...] [--top-k N]
mempal knowledge-card link <CARD_ID> --evidence <DRAWER_ID> --role supporting|verification|counterexample|teaching
mempal knowledge-card event <CARD_ID> --event-type ... --reason "..."
mempal knowledge-card events <CARD_ID>
mempal knowledge-card gate <CARD_ID> [--target-status ...] [--reviewer human]
mempal knowledge-card promote <CARD_ID> --status promoted --verification-refs ... --reason "..."
mempal knowledge-card demote <CARD_ID> --status demoted --evidence-refs ... --reason "..." --reason-type contradicted
mempal knowledge-card retrieve <QUERY> [--top-k N] [--evidence-top-k N]  # 通过 linked evidence 检索 active cards
mempal knowledge-card backfill-plan    # Stage-1 knowledge drawer → Phase-2 card 迁移预览
mempal knowledge-card backfill-apply [--execute]  # 显式迁移
```

**注意**：知识卡已实现在 schema v8/v9 中，但默认不注入 context（`include_cards_default=false`），通过 `--include-cards` 显式启用。

</instruction>

<instruction spec="markdown">

## 十二、Phase-3 运行时采纳

```
mempal phase3 adoption record/list/stats/gate --track ... --signal ... --feature ...
mempal phase3 adoption guidance                # 记录语义说明
mempal phase3 adoption prepare-record --subject-kind ... --subject-id ...  # 预览 record payload
mempal phase3 adoption capture --surface "..." --outcome "..."  # 从系统表面/结果生成 record
mempal phase3 adoption check-record            # 检查 record 质量
mempal phase3 adoption record-checked          # 质量门控写入
mempal phase3 adoption review                  # 汇总运行时采纳证据

mempal phase3 evaluator advise --proposed-action "..." --evidence-refs ...  # 只读建议

mempal phase3 default-proposal   # 查看默认启用提案
mempal phase3 default-control card-context --enable|disable
mempal phase3 rollback-control card-context    # 执行回滚

mempal phase3 research-validate-plan --candidate ... --report ...
mempal phase3 research-ingest-plan --candidate ... --report ... [--execute]
```

</instruction>

<instruction spec="markdown">

## 十三、其他命令

| 命令 | 功能 | 示例 |
|------|------|------|
| `mempal delete <DRAWER_ID>` | 软删除 drawer（purge 前可恢复） | `mempal delete drawer_myapp_auth_1234abcd` |
| `mempal purge [--before ISO_TIMESTAMP]` | 永久清除软删除的 drawers | `mempal purge --before 2026-01-01T00:00:00Z` |
| `mempal compress <TEXT>` | AAAK 压缩输出 | `mempal compress "long text to compress"` |
| `mempal reindex [--stale] [--force] [--dry-run]` | 重生成嵌入索引 | `mempal reindex --stale` |
| `mempal serve [--mcp]` | 启动 MCP 服务（stdio 传输） | `mempal serve --mcp` |
| `mempal bench longmemeval <FILE> [--limit N]` | 运行 LongMemEval 检索 benchmark | `mempal bench longmemeval data.json --limit 20` |

</instruction>

</xml>
