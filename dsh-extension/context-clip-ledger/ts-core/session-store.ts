// ts-core/session-store.ts —— 会话持久化（node:sqlite + drizzle-orm）
//
// 权威状态只有这一份（规格 I9）。表结构由 schema.ts 定义，
// DDL/索引/增量迁移在这里用原生 SQL 执行（drizzle-kit 只负责生成迁移文件）。
//
// drizzle-orm 1.0.0-rc.6 的 node-sqlite 驱动是异步 API：
//   const db = drizzle({ client: sqlite });
//   await db.select().from(t).where(...)

import { DatabaseSync } from "node:sqlite";
import { drizzle, type NodeSQLiteDatabase } from "drizzle-orm/node-sqlite";
import { eq, and, desc, asc, gte, lte, like, inArray } from "drizzle-orm";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONFIG } from "./config.ts";
import { getLogger } from "./logger.ts";
function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string") return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function toMessage(row: typeof messages.$inferSelect): Message {
  return { ...row, metadata: parseJsonObject(row.metadata) };
}

function toConfig(row: typeof configs.$inferSelect): Config {
  return { ...row, configData: parseJsonObject(row.configData) };
}

import {
  sessions,
  messages,
  checkpoints,
  configs,
  usageSamples,
  type Session,
  type Message,
  type Checkpoint,
  type Config,
  type UsageSample,
  type ClipPlan,
} from "./schema.ts";

const DDL = `
  CREATE TABLE IF NOT EXISTS sessions (
    session_id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    seq_counter INTEGER NOT NULL DEFAULT 0,
    ref_counter INTEGER NOT NULL DEFAULT 0,
    rebase_epoch INTEGER NOT NULL DEFAULT 1,
    compacted_at_epoch INTEGER NOT NULL DEFAULT 0,
    last_clip_total INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    ref_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    content_ref TEXT,
    metadata TEXT NOT NULL DEFAULT '{}',
    source_message_id TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS checkpoints (
    ref_id TEXT NOT NULL,
    session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    covered_start INTEGER NOT NULL,
    covered_end INTEGER NOT NULL,
    summary TEXT NOT NULL,
    tokens INTEGER NOT NULL,
    parent_ref TEXT,
    created_at INTEGER NOT NULL,
    -- 规格 I6：ref 只在会话内唯一（不是全局编号）。
    -- 旧表把 ref_id 当全局主键：两个会话都用 seg1/c1 时会 UNIQUE 冲突。
    PRIMARY KEY (session_id, ref_id)
  );
  CREATE TABLE IF NOT EXISTS clip_plans (
    session_id TEXT PRIMARY KEY REFERENCES sessions(session_id) ON DELETE CASCADE,
    rebase_epoch INTEGER NOT NULL,
    range_start_ref TEXT NOT NULL,
    range_end_ref TEXT NOT NULL,
    segments_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );  CREATE TABLE IF NOT EXISTS configs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
    config_data TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS usage_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
    round INTEGER NOT NULL,
    estimated_tokens INTEGER NOT NULL,
    billed_tokens INTEGER NOT NULL,
    content_type TEXT NOT NULL,
    recorded_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_messages_session_seq ON messages(session_id, seq);
  CREATE INDEX IF NOT EXISTS idx_messages_source_id ON messages(session_id, source_message_id);
  CREATE INDEX IF NOT EXISTS idx_checkpoints_session_status ON checkpoints(session_id, status);
`;

/**
 * SessionStore —— 权威状态持久化层。
 */
export class SessionStore {
  private sqlite: DatabaseSync;
  private db: NodeSQLiteDatabase;
  private dbPath: string;
  private log = getLogger();

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
    this.sqlite = new DatabaseSync(dbPath);
    this.sqlite.exec("PRAGMA journal_mode=WAL");
    this.sqlite.exec("PRAGMA foreign_keys=ON");
    this.db = drizzle({ client: this.sqlite });
    this.log.info("SessionStore", `数据库已连接: ${dbPath}`);
  }

  /** 初始化表结构（幂等，含增量列迁移）。 */
  init(): void {
    const t0 = performance.now();
    this.sqlite.exec(DDL);
    this.addColumnIfMissing("sessions", "rebase_epoch", "INTEGER NOT NULL DEFAULT 1");
    this.addColumnIfMissing("sessions", "compacted_at_epoch", "INTEGER NOT NULL DEFAULT 0");
    this.addColumnIfMissing("sessions", "last_clip_total", "INTEGER NOT NULL DEFAULT 0");
    this.addColumnIfMissing("messages", "source_message_id", "TEXT");
    this.migrateCheckpointsCompositePk();
    this.log.info("SessionStore", `表初始化完成 (${(performance.now() - t0).toFixed(1)}ms)`);
  }

  /**
   * 迁移：checkpoints 主键从 (ref_id) 改成 (session_id, ref_id)。
   *
   * 真实 headless 复现：另一个会话已用过 seg1，新会话再分配 seg1 就
   * UNIQUE 冲突 —— surface 历史改写成功，账本却写不进去。
   * 规格 I6 只要求会话内唯一，所以主键必须是复合键。
   */
  private migrateCheckpointsCompositePk(): void {
    const row = this.sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='checkpoints'")
      .get() as { sql?: string } | undefined;
    const sql = row?.sql ?? "";
    if (!/ref_id\s+TEXT\s+PRIMARY\s+KEY/i.test(sql)) return;
    this.log.info("SessionStore", "迁移 checkpoints 主键 → (session_id, ref_id)");
    this.sqlite.exec(`
      BEGIN;
      CREATE TABLE checkpoints_v2 (
        ref_id TEXT NOT NULL,
        session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        covered_start INTEGER NOT NULL,
        covered_end INTEGER NOT NULL,
        summary TEXT NOT NULL,
        tokens INTEGER NOT NULL,
        parent_ref TEXT,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (session_id, ref_id)
      );
      INSERT INTO checkpoints_v2
        SELECT ref_id, session_id, type, status, covered_start, covered_end,
               summary, tokens, parent_ref, created_at
        FROM checkpoints;
      DROP TABLE checkpoints;
      ALTER TABLE checkpoints_v2 RENAME TO checkpoints;
      COMMIT;
    `);
    this.log.info("SessionStore", "checkpoints 主键迁移完成");
  }

  private addColumnIfMissing(table: string, column: string, ddl: string): void {
    const cols = this.sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (cols.some((c) => c.name === column)) return;
    this.sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    this.log.info("SessionStore", `列迁移: ${table}.${column}`);
  }

  close(): void {
    this.sqlite.close();
  }

  // ========== Session ==========

  async createSession(sessionId: string, modelId: string): Promise<Session> {
    const now = Date.now();
    await this.db.insert(sessions).values({
      sessionId,
      modelId,
      status: "active",
      seqCounter: 0,
      refCounter: 0,
      rebaseEpoch: 1,
      compactedAtEpoch: 0,
      lastClipTotal: 0,
      createdAt: now,
      updatedAt: now,
    });
    const session = (await this.getSession(sessionId))!;
    this.log.info("SessionStore", `会话已创建: ${sessionId}`, { modelId });
    return session;
  }

  async getOrCreateSession(sessionId: string, modelId: string): Promise<Session> {
    return (await this.getSession(sessionId)) ?? this.createSession(sessionId, modelId);
  }

  async getSession(sessionId: string): Promise<Session | null> {
    const rows = await this.db
      .select()
      .from(sessions)
      .where(eq(sessions.sessionId, sessionId))
      .limit(1);
    return rows[0] ?? null;
  }

  async updateSessionStatus(sessionId: string, status: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ status, updatedAt: Date.now() })
      .where(eq(sessions.sessionId, sessionId));
    this.log.debug("SessionStore", `会话状态更新: ${sessionId} → ${status}`);
  }

  // ========== Epoch（规格 I5） ==========

  async bumpRebaseEpoch(sessionId: string): Promise<number> {
    const current = await this.getSession(sessionId);
    if (!current) throw new Error(`Session not found: ${sessionId}`);
    const next = current.rebaseEpoch + 1;
    await this.db
      .update(sessions)
      .set({ rebaseEpoch: next, updatedAt: Date.now() })
      .where(eq(sessions.sessionId, sessionId));
    this.log.info("SessionStore", `rebase_epoch → ${next}`, { sessionId });
    return next;
  }

  async markCompacted(sessionId: string): Promise<void> {
    const current = await this.getSession(sessionId);
    if (!current) throw new Error(`Session not found: ${sessionId}`);
    await this.db
      .update(sessions)
      .set({ compactedAtEpoch: current.rebaseEpoch, updatedAt: Date.now() })
      .where(eq(sessions.sessionId, sessionId));
    this.log.info("SessionStore", "compacted_at_epoch 已同步到当前 epoch", { sessionId });
  }

  async setLastClipTotal(sessionId: string, total: number): Promise<void> {
    await this.db
      .update(sessions)
      .set({ lastClipTotal: total, updatedAt: Date.now() })
      .where(eq(sessions.sessionId, sessionId));
  }

  // ========== Message ==========

  async appendMessage(
    sessionId: string,
    role: string,
    content: string,
    metadata?: Record<string, unknown>,
    sourceMessageId?: string | null,
  ): Promise<Message> {
    // 原子分配 seq：并发 tools/result 同时 append 时，先读后写会产生重复 mN。
    // 真实故障：两个 tool 结果都拿到 m15，后续 mN ↔ surface 映射直接错位。
    const now = Date.now();
    const counter = this.sqlite
      .prepare("UPDATE sessions SET seq_counter = seq_counter + 1, updated_at = ? WHERE session_id = ? RETURNING seq_counter")
      .get(now, sessionId) as { seq_counter: number } | undefined;
    if (!counter) throw new Error("Session not found: " + sessionId);
    const seq = Number(counter.seq_counter);
    const refId = "m" + seq;

    let contentRef: string | null = null;
    let storedContent = content;
    if (content.length > CONFIG.content.fileThreshold && this.dbPath !== ":memory:") {
      contentRef = join(`${this.dbPath}_files`, sessionId, `${refId}.txt`);
      mkdirSync(dirname(contentRef), { recursive: true });
      writeFileSync(contentRef, content, "utf8");
      storedContent = `[content_ref: ${contentRef}]`;
    }

    const [inserted] = await this.db
      .insert(messages)
      .values({
        sessionId,
        seq,
        refId,
        role,
        content: storedContent,
        contentRef,
        metadata: JSON.stringify(metadata ?? {}),
        sourceMessageId: sourceMessageId ?? null,
        createdAt: Date.now(),
      })
      .returning();

    await this.db
      .update(sessions)
      .set({ seqCounter: seq, updatedAt: Date.now() })
      .where(eq(sessions.sessionId, sessionId));

    return toMessage(inserted!);
  }

  async getMessages(
    sessionId: string,
    startSeq?: number,
    endSeq?: number,
  ): Promise<Message[]> {
    const conditions = [eq(messages.sessionId, sessionId)];
    if (startSeq !== undefined) conditions.push(gte(messages.seq, startSeq));
    if (endSeq !== undefined) conditions.push(lte(messages.seq, endSeq));
    return this.db
      .select()
      .from(messages)
      .where(and(...conditions))
      .orderBy(asc(messages.seq))
      .then((rows) => rows.map(toMessage));
  }

  async getMessageByRef(sessionId: string, refId: string): Promise<Message | null> {
    const rows = await this.db
      .select()
      .from(messages)
      .where(and(eq(messages.sessionId, sessionId), eq(messages.refId, refId)))
      .limit(1);
    return rows[0] ? toMessage(rows[0]) : null;
  }

  /** 按宿主稳定 ID 查消息（幂等去重用）。 */
  async findMessageBySourceId(sessionId: string, sourceMessageId: string): Promise<Message | null> {
    const rows = await this.db
      .select()
      .from(messages)
      .where(and(eq(messages.sessionId, sessionId), eq(messages.sourceMessageId, sourceMessageId)))
      .limit(1);
    return rows[0] ? toMessage(rows[0]) : null;
  }

  // ========== Checkpoint ==========

  async createCheckpoint(
    sessionId: string,
    type: string,
    coveredStart: number,
    coveredEnd: number,
    summary: string,
    tokens: number,
    parentRef?: string,
  ): Promise<Checkpoint> {
    const prefix = type === "compact" ? "seg" : type === "rebase" ? "R" : "c";
    const [refId] = await this.reserveCheckpointRefs(sessionId, 1, prefix);
    return this.createCheckpointWithRef(
      sessionId,
      refId!,
      type,
      coveredStart,
      coveredEnd,
      summary,
      tokens,
      parentRef,
    );
  }

  /** 为 plan 预留检查点 ref（未使用则留空号，不回退）。prefix 区分 c / seg / R。 */
  async reserveCheckpointRefs(
    sessionId: string,
    count: number,
    prefix = "c",
  ): Promise<string[]> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    let counter = session.refCounter;
    const existing = new Set((await this.getCheckpoints(sessionId)).map((c) => c.refId));
    const refs: string[] = [];
    for (let i = 0; i < count; i++) {
      counter += 1;
      // 防止 ref_counter 落后于实际写入（历史脏数据/回滚）导致 UNIQUE 冲突
      while (existing.has(`${prefix}${counter}`)) counter += 1;
      refs.push(`${prefix}${counter}`);
    }
    await this.db
      .update(sessions)
      .set({ refCounter: counter, updatedAt: Date.now() })
      .where(eq(sessions.sessionId, sessionId));
    return refs;
  }

  /** 用 plan 预分配的 ref 写入检查点。 */
  async createCheckpointWithRef(
    sessionId: string,
    refId: string,
    type: string,
    coveredStart: number,
    coveredEnd: number,
    summary: string,
    tokens: number,
    parentRef?: string,
  ): Promise<Checkpoint> {
    const [inserted] = await this.db
      .insert(checkpoints)
      .values({
        refId,
        sessionId,
        type,
        status: "active",
        coveredStart,
        coveredEnd,
        summary,
        tokens,
        parentRef: parentRef ?? null,
        createdAt: Date.now(),
      })
      .returning();
    this.log.info("SessionStore", `检查点已写入: ${refId} (${type})`, {
      sessionId,
      coveredStart,
      coveredEnd,
      tokens,
    });
    return inserted!;
  }

  async getCheckpoints(sessionId: string): Promise<Checkpoint[]> {
    return this.db
      .select()
      .from(checkpoints)
      .where(eq(checkpoints.sessionId, sessionId))
      .orderBy(asc(checkpoints.createdAt), asc(checkpoints.refId));
  }

  async getActiveCheckpoints(sessionId: string): Promise<Checkpoint[]> {
    return this.db
      .select()
      .from(checkpoints)
      .where(
        and(eq(checkpoints.sessionId, sessionId), eq(checkpoints.status, "active")),
      )
      .orderBy(asc(checkpoints.createdAt), asc(checkpoints.refId));
  }

  async archiveCheckpoint(sessionId: string, refId: string): Promise<void> {
    await this.db
      .update(checkpoints)
      .set({ status: "archived" })
      .where(and(eq(checkpoints.sessionId, sessionId), eq(checkpoints.refId, refId)));
    this.log.debug("SessionStore", `检查点已归档: ${refId}`);
  }

  // ========== pending clip plan ==========

  /** 持久化 ctx_clip 版面；同一会话只保留最新一份。 */
  async savePendingClipPlan(plan: ClipPlan): Promise<void> {
    const session = await this.getSession(plan.sessionId);
    if (!session) throw new Error("Session not found: " + plan.sessionId);
    const rebaseEpoch = plan.rebaseEpoch ?? session.rebaseEpoch;
    this.sqlite
      .prepare(
        "INSERT INTO clip_plans " +
          "(session_id, rebase_epoch, range_start_ref, range_end_ref, segments_json, created_at) " +
          "VALUES (?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(session_id) DO UPDATE SET " +
          "rebase_epoch = excluded.rebase_epoch, " +
          "range_start_ref = excluded.range_start_ref, " +
          "range_end_ref = excluded.range_end_ref, " +
          "segments_json = excluded.segments_json, " +
          "created_at = excluded.created_at",
      )
      .run(
        plan.sessionId,
        rebaseEpoch,
        plan.range.startRef,
        plan.range.endRef,
        JSON.stringify(plan.segments),
        plan.createdAt,
      );
    this.log.info("SessionStore", "clip plan 已持久化", {
      sessionId: plan.sessionId,
      rebaseEpoch,
      segments: plan.segments.length,
      range: plan.range,
    });
  }

  /** 读取 pending clip plan；rebase epoch 变了就自动作废。 */
  async getPendingClipPlan(sessionId: string): Promise<ClipPlan | null> {
    const row = this.sqlite
      .prepare(
        "SELECT rebase_epoch, range_start_ref, range_end_ref, segments_json, created_at " +
          "FROM clip_plans WHERE session_id = ?",
      )
      .get(sessionId) as
      | {
          rebase_epoch: number;
          range_start_ref: string;
          range_end_ref: string;
          segments_json: string;
          created_at: number;
        }
      | undefined;
    if (!row) return null;
    const session = await this.getSession(sessionId);
    if (!session || Number(row.rebase_epoch) !== session.rebaseEpoch) {
      await this.deletePendingClipPlan(sessionId);
      this.log.info("SessionStore", "clip plan 因 epoch 变化作废", {
        sessionId,
        planEpoch: row.rebase_epoch,
        currentEpoch: session?.rebaseEpoch ?? null,
      });
      return null;
    }
    let segments: ClipPlan["segments"];
    try {
      segments = JSON.parse(row.segments_json) as ClipPlan["segments"];
    } catch {
      await this.deletePendingClipPlan(sessionId);
      return null;
    }
    if (!Array.isArray(segments) || segments.length === 0) {
      await this.deletePendingClipPlan(sessionId);
      return null;
    }
    return {
      sessionId,
      range: { startRef: row.range_start_ref, endRef: row.range_end_ref },
      segments,
      createdAt: Number(row.created_at),
      rebaseEpoch: Number(row.rebase_epoch),
    };
  }

  async deletePendingClipPlan(sessionId: string): Promise<void> {
    this.sqlite.prepare("DELETE FROM clip_plans WHERE session_id = ?").run(sessionId);
  }

  // ========== 配置 / Usage ==========

  async saveConfig(
    sessionId: string,
    configData: Record<string, unknown>,
    source: string,
  ): Promise<Config> {
    const [inserted] = await this.db
      .insert(configs)
      .values({ sessionId, configData: JSON.stringify(configData), source, createdAt: Date.now() })
      .returning();
    this.log.debug("SessionStore", `配置已保存: ${sessionId} (${source})`);
    return toConfig(inserted!);
  }

  async getLatestConfig(sessionId: string): Promise<Config | null> {
    const rows = await this.db
      .select()
      .from(configs)
      .where(eq(configs.sessionId, sessionId))
      .orderBy(desc(configs.createdAt), desc(configs.id))
      .limit(1);
    return rows[0] ? toConfig(rows[0]) : null;
  }

  async recordUsage(
    sessionId: string,
    round: number,
    estimatedTokens: number,
    billedTokens: number,
    contentType: string,
  ): Promise<UsageSample> {
    const [inserted] = await this.db
      .insert(usageSamples)
      .values({
        sessionId,
        round,
        estimatedTokens,
        billedTokens,
        contentType,
        recordedAt: Date.now(),
      })
      .returning();
    return inserted!;
  }

  async getRecentUsage(sessionId: string, limit = 100): Promise<UsageSample[]> {
    return this.db
      .select()
      .from(usageSamples)
      .where(eq(usageSamples.sessionId, sessionId))
      .orderBy(desc(usageSamples.recordedAt), desc(usageSamples.id))
      .limit(limit);
  }

  // ========== 检索（ctx_index / ctx_recall） ==========

  /** 在检查点摘要里做子串检索（含已归档）。 */
  async searchCheckpoints(
    sessionId: string,
    query: string,
    limit = 5,
  ): Promise<Array<{ refId: string; type: string; summary: string; tokens: number }>> {
    const q = query.trim();
    if (!q) return [];
    const rows = await this.db
      .select({
        refId: checkpoints.refId,
        type: checkpoints.type,
        summary: checkpoints.summary,
        tokens: checkpoints.tokens,
      })
      .from(checkpoints)
      .where(
        and(
          eq(checkpoints.sessionId, sessionId),
          like(checkpoints.summary, `%${q}%`),
        ),
      )
      .orderBy(desc(checkpoints.createdAt))
      .limit(limit);
    return rows;
  }

  /** 按 ref 取消息（ctx_recall 用）。 */
  async getMessagesByRefs(sessionId: string, refs: string[]): Promise<Message[]> {
    if (refs.length === 0) return [];
    return this.db
      .select()
      .from(messages)
      .where(and(eq(messages.sessionId, sessionId), inArray(messages.refId, refs)))
      .orderBy(asc(messages.seq))
      .then((rows) => rows.map(toMessage));
  }
}


