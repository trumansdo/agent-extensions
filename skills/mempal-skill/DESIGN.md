<xml role="严格遵守人格角色定义" desc="mempal 设计架构">

<instruction spec="markdown">

# mempal 设计与代码架构

**版本**: 0.4.0 | **语言**: Rust (Edition 2024) | **存储**: SQLite + sqlite-vec | **嵌入**: model2vec 默认 / ONNX 可选

---

</instruction>

<instruction spec="markdown">

## 一、项目定位

> `cargo install mempal` — 单二进制项目记忆工具，让任何 coding agent 在 10 秒内带出处找回历史决策。

mempal 不是通用 AI 记忆平台。它锚定 coding agent 场景：项目级记忆的存取、检索、知识演进。

---

</instruction>

<instruction spec="markdown">

## 二、架构总览

### 模块组织结构（实际 src/ 而非 workspace crates）

```
src/
├── main.rs              # CLI 入口（clap Parser）
├── lib.rs               # 公共模块导出
│
├── core/                # 核心层
│   ├── mod.rs           # mod 声明
│   ├── types.rs         # 所有数据模型（Drawer, Triple, KnowledgeCard...）
│   ├── db.rs            # SQLite 数据库操作（schema v9, CRUD, 迁移）
│   ├── config.rs        # ~/.mempal/config.toml 配置加载
│   ├── utils.rs         # 工具函数（timestamp, ID 生成）
│   ├── anchor.rs        # Anchor 派生逻辑
│   ├── protocol.rs      # MEMORY_PROTOCOL 常量（17条规则）
│   └── phase3.rs        # Phase-3 运行时采纳逻辑
│
│── ingest/              # 导入管道
│   ├── mod.rs           # ingest_file_with_options / ingest_dir_with_options
│   ├── detect.rs        # 格式检测
│   ├── chunk.rs         # 分块
│   ├── normalize.rs     # 归一化（CURRENT_NORMALIZE_VERSION）
│   ├── noise.rs         # 噪声文本清理
│   ├── diary.rs         # Agent diary 天粒度汇总
│   ├── lock.rs          # Per-source flock 锁
│   └── reindex.rs       # 重索引
│
│── search/              # 搜索引擎
│   ├── mod.rs           # search_with_options（混合检索入口）
│   ├── route.rs         # 查询路由（taxonomy 关键词匹配）
│   ├── rerank.rs        # RRF 融合排序
│   └── filter.rs        # 结果过滤
│
│── embed/               # 嵌入层（Embedder trait）
│   ├── mod.rs           # Embedder trait
│   ├── factory.rs       # ConfiguredEmbedderFactory
│   ├── model2vec.rs     # model2vec-rs 后端
│   ├── onnx.rs          # ONNX 后端（feature-gated）
│   └── api.rs           # 外部 API 后端
│
│── aaak/                # AAAK 编解码（输出侧）
│   ├── mod.rs
│   ├── codec.rs         # 编码器 + 解码器
│   ├── model.rs         # 数据模型
│   ├── parse.rs         # BNF 语法解析器
│   ├── spec.rs          # BNF 语法常量
│   └── signals.rs       # 结构化信号分析（entities/topics/flags/emotions）
│
│── mcp/                 # MCP 服务器
│   ├── mod.rs
│   ├── server.rs        # MempalMcpServer（rmcp 实现, 20个工具）
│   └── tools.rs         # 请求/响应 DTO（JsonSchema 注解）
│
│── cowork/              # 协作模块（Claude ↔ Codex）
│   ├── mod.rs
│   ├── peek.rs          # 读 partner session
│   ├── inbox.rs         # Inbox 消息管理
│   ├── claude.rs        # Claude 侧 hooks
│   └── codex.rs         # Codex 侧 hooks
│
│── factcheck/           # 离线事实核查
│   ├── mod.rs           # FactCheck 入口
│   ├── names.rs         # SimilarNameConflict 检测
│   ├── relations.rs     # 关系匹配
│   └── contradictions.rs # RelationContradiction + StaleFact 检测
│
│── context.rs           # Context 组装（dao_tian → dao_ren → shu → qi）
│── field_taxonomy.rs    # Field taxonomy guidance
│── knowledge_distill.rs # Stage-1 knowledge distill
│── knowledge_gate.rs    # Stage-1 promotion gate policy
│── knowledge_lifecycle.rs # Stage-1 promote/demote
│── knowledge_anchor.rs  # Anchor publication
│── knowledge_card_backfill.rs  # Stage-1 → Phase-2 backfill
│── knowledge_card_lifecycle.rs # Phase-2 card promote/demote/gate
│── knowledge_card_retrieval.rs # Phase-2 card linked-evidence retrieval
│── longmemeval.rs       # LongMemEval benchmark
│── api/                 # REST API（feature-gated, axum）
│   ├── mod.rs
│   ├── handlers.rs
│   └── state.rs
```

### 依赖关系

```
main.rs ──→ ingest / search / context / mcp / aaak / knowledge_*
         ──→ core (db, types, config, utils)

mcp/ ──→ search / ingest / core / cowork / factcheck / knowledge_*

search ──→ core (db, types) + embed (Embedder trait)

ingest ──→ core + embed

aaak ──→ core (只依赖数据类型，不被 ingest/search 依赖)
```

---

</instruction>

<instruction spec="markdown">

## 三、数据模型

### 核心枚举

```rust
MemoryKind     = Evidence | Knowledge
MemoryDomain   = Project | Agent | Skill | Global
AnchorKind     = Global | Repo | Worktree
KnowledgeTier  = Qi | Shu | DaoRen | DaoTian
KnowledgeStatus = Candidate | Promoted | Canonical | Demoted | Retired
KnowledgeEvidenceRole = Supporting | Verification | Counterexample | Teaching
KnowledgeEventType = Created | Promoted | Demoted | Retired | Linked | Unlinked | Updated | PublishedAnchor
RuntimeAdoptionTrack = RuntimeAdoption | CardContext | CardEmbedding | Evaluator | ResearchAdapter
RuntimeAdoptionSignal = Used | Accepted | Rejected | Miss | Rollback | Contradiction | Neutral
```

### 核心结构体

**Drawer** — 最小的记忆单元（table: `drawers`）
```rust
id, content, wing, room, source_file, source_type, added_at, chunk_index,
normalize_version, importance, memory_kind, domain, field,
anchor_kind, anchor_id, parent_anchor_id, provenance,
statement, tier, status,
supporting_refs, counterexample_refs, teaching_refs, verification_refs,
scope_constraints, trigger_hints
```

**KnowledgeCard** — Phase-2 结构化卡片（table: `knowledge_cards`）
```rust
id, statement, content, tier, status, domain, field,
anchor_kind, anchor_id, parent_anchor_id, scope_constraints,
trigger_hints, created_at, updated_at
```

**Triple** — 知识图谱三元组（table: `triples`）
```rust
id, subject, predicate, object, valid_from, valid_to, confidence, source_drawer
```

**RuntimeAdoptionEvent** — Phase-3 运行时采纳（table: `runtime_adoption_events`）
```rust
id, track, signal, feature, query, context_hash,
card_id, evaluator_id, research_report_id,
note, metadata, created_at
```

### Schema 版本演进

| 版本 | 变更 |
|------|------|
| V1 | 初始 schema：drawers, drawer_vectors, triples, taxonomy |
| V4 | L1 重要性排序 wake-up |
| V6 | 显式隧道 (explicit_tunnels) |
| V7 | normalize_version 列 |
| V8 | Phase-2 knowledge_cards / knowledge_evidence_links / knowledge_events |
| V9 | runtime_adoption_events |

---

</instruction>

<instruction spec="markdown">

## 四、核心数据流

### 导入流程 (ingest)

```
源文件/目录
  → detect.rs: 格式检测（对话/代码/文本）
  → normalize.rs: 归一化（CURRENT_NORMALIZE_VERSION=2）
  → noise.rs: 噪声清理（Claude/Codex transcript 噪音）
  → chunk.rs: 分块
  → diary.rs: 可选天粒度汇总
  → db.insert_drawer(): 写入 drawers 表
  → embed.embed(): 生成向量
  → db.insert_vector(): 写入 drawer_vectors（sqlite-vec）
  → lock.rs: per-source flock 防止并发 race
```

### 搜索流程 (search)

```
query
  → route.rs: taxonomy 关键词匹配 → RouteDecision (wing/room/confidence)
  → 并行：
    ├── FTS5 BM25 检索（SQLite FTS5）
    └── 向量检索（sqlite-vec, cosine 距离）
  → rerank.rs: RRF 融合排序
  → aaak/signals.rs: 可选 AAAK 结构化信号附加（entities/topics/flags/emotions）
  → tunnel_hints 动态添加
  → 返回 Vec<SearchResult>
```

### Context 组装流程 (context)

```
ContextRequest (query, domain, field, cwd, ...)
  → 解析 anchor（worktree → repo → global）
  → 按层级检索：
    1. dao_tian（tier=DaoTian, status=Promoted|Canonical, 默认最多1条）
    2. dao_ren（tier=DaoRen）
    3. shu（tier=Shu）
    4. qi（tier=Qi）
    5. evidence（如果 include_evidence）
    6. knowledge cards（如果 include_cards）
  → 组装 ContextPack（sections + anchors + trigger_hints）
  → 返回
```

### AAAK 编码 (输出侧，可选)

```
raw text
  → AaakCodec::encode()
  → BNF 语法压缩:
    V1|mempal|default|2026-05-24|search
    abc: ENT+TOP "quote" ★★★ sad+angry DECISION+TECHNICAL
  → decode + verify_roundtrip（确保 >90% 事实保留）
  → signals.rs: 从 encoded 提取 entities/topics/flags/emotions/importance_stars
```

---

</instruction>

<instruction spec="markdown">

## 五、数据库 Schema (V9)

```sql
-- 核心记忆表
CREATE TABLE drawers (id TEXT PK, content TEXT, wing TEXT, room TEXT, ...);
CREATE VIRTUAL TABLE drawer_vectors USING vec0(id TEXT PK, embedding FLOAT[N]);
CREATE TABLE triples (id TEXT PK, subject TEXT, predicate TEXT, object TEXT, ...);
CREATE TABLE taxonomy (wing TEXT, room TEXT, display_name TEXT, keywords TEXT, PK(wing,room));

-- Phase-2 知识卡片
CREATE TABLE knowledge_cards (id TEXT PK, statement TEXT, content TEXT, ...);
CREATE TABLE knowledge_evidence_links (id TEXT PK, card_id TEXT, evidence_drawer_id TEXT, role TEXT, ...);
CREATE TABLE knowledge_events (id TEXT PK, card_id TEXT, event_type TEXT, ...);

-- Phase-3 运行时采纳
CREATE TABLE runtime_adoption_events (id TEXT PK, track TEXT, signal TEXT, feature TEXT, ...);

-- 显式隧道
CREATE TABLE explicit_tunnels (tunnel_id TEXT PK, left_wing TEXT, right_wing TEXT, label TEXT, ...);
```

---

</instruction>

<instruction spec="markdown">

## 六、MCP 协议

### 传输层

MCP stdio transport（通过 `mempal serve --mcp` 启动）。使用 `rmcp` crate 实现 ServerHandler trait。

### ServerInfo.instructions 嵌入 MEMORY_PROTOCOL（17条规则）

规则覆盖：检索优先、引用规范、AAAK 定位、wake-up 用法、embedder 非 LLM、KG 手动、隧道语义、协作规则等。

### 工具签名

所有工具请求/响应都通过 JSON Schema（`schemars`）生成，支持 rmcp 的自动发现。

---

</instruction>

<instruction spec="markdown">

## 七、关键设计决策

| 决策 | 选择 | 理由 |
|------|------|------|
| 语言 | Rust | 单二进制，零依赖，性能 |
| 存储 | SQLite + sqlite-vec | 单文件，备份即复制 |
| 嵌入 | model2vec 默认 / ONNX 可选 | 离线优先，灵活 |
| 接口 | MCP + CLI + REST（feature-gate） | 覆盖所有 agent |
| AAAK | 输出格式化器，非存储编码器 | bug 不影响存储和检索 |
| 架构 | 单体（非 workspace crates） | 简化构建和发布 |
| 搜索 | BM25 + 向量 + RRF 融合 | 混合检索的最优性价比 |
| 协作 | 文件系统 inbox + UserPromptSubmit hooks | 无中心化依赖 |
| Phase-3 | 基于事件的证据驱动 | 可审计、可回滚的特性门控 |

### 不做的（YAGNI）

- Web UI
- 团队协作/权限
- 自动 KG 抽取
- Specialist agent 系统
- Hall 分类层 / Closet 存储层

</instruction>

</xml>
