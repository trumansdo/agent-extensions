// ts-core/schema.ts —— Drizzle ORM 表定义（node:sqlite）
//
// 与《技术实现文档 §3.3/§3.3a》一致；新增列见注释。
// 注意：drizzle-orm 1.0.0-rc.6 的 json 模式列需要显式 $type 才会有正确类型。

import { sqliteTable, text, integer, primaryKey } from "drizzle-orm/sqlite-core";

// ========== sessions ==========
export const sessions = sqliteTable("sessions", {
  sessionId: text("session_id").primaryKey(),
  modelId: text("model_id").notNull(),
  status: text("status").notNull().default("active"), // active | archived
  seqCounter: integer("seq_counter").notNull().default(0),
  refCounter: integer("ref_counter").notNull().default(0),
  /** rebase 纪元：ctx_rebase 每次 +1（规格 I5） */
  rebaseEpoch: integer("rebase_epoch").notNull().default(1),
  /** 最近一次 ctx_compact 所在的 rebase 纪元 */
  compactedAtEpoch: integer("compacted_at_epoch").notNull().default(0),
  /** 上次压缩完成时的 Total（clip 增长门基线） */
  lastClipTotal: integer("last_clip_total").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export type Session = typeof sessions.$inferSelect;

// ========== messages ==========
export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.sessionId, { onDelete: "cascade" }),
  seq: integer("seq").notNull(),
  refId: text("ref_id").notNull(),
  role: text("role").notNull(), // system | user | assistant | tool
  content: text("content").notNull(),
  contentRef: text("content_ref"), // 大内容文件路径
  metadata: text("metadata").notNull(),
  /** 宿主侧稳定消息 ID（DSH/PI 原始 id，用于幂等与跨客户端迁移） */
  sourceMessageId: text("source_message_id"),
  createdAt: integer("created_at").notNull(),
});

export type Message = Omit<typeof messages.$inferSelect, "metadata"> & { metadata: Record<string, unknown> };

// ========== checkpoints ==========
export const checkpoints = sqliteTable(
  "checkpoints",
  {
    refId: text("ref_id").notNull(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.sessionId, { onDelete: "cascade" }),
    type: text("type").notNull(), // clip | compact | rebase | force
    status: text("status").notNull().default("active"), // active | archived
    coveredStart: integer("covered_start").notNull(),
    coveredEnd: integer("covered_end").notNull(),
    summary: text("summary").notNull(),
    tokens: integer("tokens").notNull(),
    parentRef: text("parent_ref"),
    createdAt: integer("created_at").notNull(),
  },
  // 规格 I6：ref 只在会话内唯一，所以主键是 (session_id, ref_id)
  (t) => [primaryKey({ columns: [t.sessionId, t.refId] })],
);

export type Checkpoint = typeof checkpoints.$inferSelect;

// ========== clip_plans ==========
/** ctx_clip 的一格：ref 由插件预分配，模型只填 summary。 */
export interface ClipSegmentPlan {
  ref: string;
  startRef: string;
  endRef: string;
  startSeq: number;
  endSeq: number;
  tokens: number;
}

/** 一次 ctx_clip 的完整版面（必须跨进程存活）。 */
export interface ClipPlan {
  sessionId: string;
  range: { startRef: string; endRef: string };
  segments: ClipSegmentPlan[];
  createdAt: number;
  rebaseEpoch?: number;
}

export const clipPlans = sqliteTable("clip_plans", {
  sessionId: text("session_id")
    .primaryKey()
    .references(() => sessions.sessionId, { onDelete: "cascade" }),
  rebaseEpoch: integer("rebase_epoch").notNull(),
  rangeStartRef: text("range_start_ref").notNull(),
  rangeEndRef: text("range_end_ref").notNull(),
  segmentsJson: text("segments_json").notNull(),
  createdAt: integer("created_at").notNull(),
});

export type ClipPlanRow = typeof clipPlans.$inferSelect;
// ========== configs ==========
export const configs = sqliteTable("configs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.sessionId, { onDelete: "cascade" }),
  configData: text("config_data").notNull(),
  source: text("source").notNull(), // L0 | L1 | L2 | L3 | L4
  createdAt: integer("created_at").notNull(),
});

export type Config = Omit<typeof configs.$inferSelect, "configData"> & { configData: Record<string, unknown> };

// ========== usage_samples ==========
export const usageSamples = sqliteTable("usage_samples", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.sessionId, { onDelete: "cascade" }),
  round: integer("round").notNull(),
  estimatedTokens: integer("estimated_tokens").notNull(),
  billedTokens: integer("billed_tokens").notNull(),
  contentType: text("content_type").notNull(), // zh | en | code | mixed
  recordedAt: integer("recorded_at").notNull(),
});

export type UsageSample = typeof usageSamples.$inferSelect;

