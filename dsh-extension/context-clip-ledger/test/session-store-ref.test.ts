// test/session-store-ref.test.ts —— ref 是"会话内唯一"，不是全局唯一
//
// 真实故障：另一个会话已经用过 seg1，新会话再分配 seg1 → UNIQUE 冲突，
// 结果 surface 历史改写成功、账本却写不进去（auto-compact 报 handler 失败）。
import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SessionStore } from "../ts-core/session-store.ts";
import { resetLogger, getLogger } from "../ts-core/logger.ts";

const tmpDirs: string[] = [];
afterEach(async () => {
  resetLogger();
  for (const d of tmpDirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe("ref 的唯一性范围 = 会话", () => {
  it("两个会话可以各自使用 seg1，互不冲突", async () => {
    resetLogger();
    getLogger({ level: "ERROR" });
    const store = new SessionStore(":memory:");
    store.init();
    await store.getOrCreateSession("s-a", "deepseek-chat");
    await store.getOrCreateSession("s-b", "deepseek-chat");

    const refsA = await store.reserveCheckpointRefs("s-a", 1, "seg");
    const refsB = await store.reserveCheckpointRefs("s-b", 1, "seg");
    expect(refsA).toEqual(["seg1"]);
    expect(refsB).toEqual(["seg1"]);

    await store.createCheckpointWithRef("s-a", "seg1", "compact", 1, 2, "A 的剪报", 10);
    await store.createCheckpointWithRef("s-b", "seg1", "compact", 1, 2, "B 的剪报", 10);

    const a = await store.getActiveCheckpoints("s-a");
    const b = await store.getActiveCheckpoints("s-b");
    expect(a.map((c) => c.summary)).toEqual(["A 的剪报"]);
    expect(b.map((c) => c.summary)).toEqual(["B 的剪报"]);
    store.close();
  });

  it("同会话内 ref 不可复用（仍会跳号）", async () => {
    resetLogger();
    getLogger({ level: "ERROR" });
    const store = new SessionStore(":memory:");
    store.init();
    await store.getOrCreateSession("s-a", "deepseek-chat");
    const first = await store.reserveCheckpointRefs("s-a", 1, "c");
    await store.createCheckpointWithRef("s-a", first[0]!, "clip", 1, 2, "第一页", 10);
    const second = await store.reserveCheckpointRefs("s-a", 1, "c");
    expect(second[0]).not.toBe(first[0]);
    store.close();
  });

  it("ref_counter 落后于实际写入时，分配必须跳过已占用的 ref", async () => {
    resetLogger();
    getLogger({ level: "ERROR" });
    const dir = await mkdtemp(join(tmpdir(), "ccl-refskip-"));
    tmpDirs.push(dir);
    const dbPath = join(dir, "skip.db");

    const store = new SessionStore(dbPath);
    store.init();
    await store.getOrCreateSession("s-a", "deepseek-chat");
    const first = await store.reserveCheckpointRefs("s-a", 1, "c");
    await store.createCheckpointWithRef("s-a", first[0]!, "clip", 1, 2, "第一页", 10);

    // 伪造"计数器落后"：另一个进程回滚/脏数据会让 ref_counter 小于实际最大 ref
    const raw = new DatabaseSync(dbPath);
    raw.exec("UPDATE sessions SET ref_counter = 0 WHERE session_id = 's-a'");
    raw.close();

    const again = await store.reserveCheckpointRefs("s-a", 1, "c");
    expect(again[0]).not.toBe(first[0]); // 必须跳过 c1
    // 而且写进去不能撞 UNIQUE
    await store.createCheckpointWithRef("s-a", again[0]!, "clip", 3, 4, "第二页", 10);
    expect((await store.getActiveCheckpoints("s-a")).length).toBe(2);
    store.close();
  });

  it("旧库（ref_id 全局主键）能被自动迁移，历史行不丢", async () => {
    resetLogger();
    getLogger({ level: "ERROR" });
    const dir = await mkdtemp(join(tmpdir(), "ccl-migrate-"));
    tmpDirs.push(dir);
    const dbPath = join(dir, "legacy.db");

    // 造一个旧结构库：ref_id 是全局主键
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE sessions (
        session_id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        seq_counter INTEGER NOT NULL DEFAULT 0,
        ref_counter INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE checkpoints (
        ref_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        covered_start INTEGER NOT NULL,
        covered_end INTEGER NOT NULL,
        summary TEXT NOT NULL,
        tokens INTEGER NOT NULL,
        parent_ref TEXT,
        created_at INTEGER NOT NULL
      );
      INSERT INTO sessions (session_id, model_id, created_at, updated_at)
        VALUES ('legacy', 'deepseek-chat', 1, 1);
      INSERT INTO checkpoints
        (ref_id, session_id, type, status, covered_start, covered_end, summary, tokens, created_at)
        VALUES ('seg1', 'legacy', 'compact', 'active', 1, 2, '旧库里的剪报', 10, 1);
    `);
    legacy.close();

    const store = new SessionStore(dbPath);
    store.init();

    // 迁移后：旧行还在，且新会话可以用同名 seg1
    const migrated = await store.getActiveCheckpoints("legacy");
    expect(migrated.map((c) => c.summary)).toEqual(["旧库里的剪报"]);

    await store.getOrCreateSession("fresh", "deepseek-chat");
    await store.reserveCheckpointRefs("fresh", 1, "seg");
    await store.createCheckpointWithRef("fresh", "seg1", "compact", 1, 2, "新会话的剪报", 10);
    expect((await store.getActiveCheckpoints("fresh")).map((c) => c.summary)).toEqual([
      "新会话的剪报",
    ]);
    expect((await store.getActiveCheckpoints("legacy")).length).toBe(1);
    store.close();
  });

  it("pending clip plan 持久化，且 rebase epoch 变化后自动作废", async () => {
    resetLogger();
    getLogger({ level: "ERROR" });
    const dir = await mkdtemp(join(tmpdir(), "ccl-plan-store-"));
    tmpDirs.push(dir);
    const dbPath = join(dir, "plan.db");
    const sid = "s-plan";
    const store = new SessionStore(dbPath);
    store.init();
    await store.getOrCreateSession(sid, "deepseek-chat");
    await store.savePendingClipPlan({
      sessionId: sid,
      range: { startRef: "m1", endRef: "m2" },
      segments: [{ ref: "c1", startRef: "m1", endRef: "m2", startSeq: 1, endSeq: 2, tokens: 10 }],
      createdAt: 1,
    });
    store.close();

    const reopened = new SessionStore(dbPath);
    reopened.init();
    const restored = await reopened.getPendingClipPlan(sid);
    expect(restored).not.toBeNull();
    expect(restored!.segments.map((x) => x.ref)).toEqual(["c1"]);

    await reopened.bumpRebaseEpoch(sid);
    expect(await reopened.getPendingClipPlan(sid)).toBeNull();
    reopened.close();
  });

  it("并发 append 不会产生重复 seq / ref（mN 映射的前提）", async () => {
    resetLogger();
    getLogger({ level: "ERROR" });
    const store = new SessionStore(":memory:");
    store.init();
    await store.getOrCreateSession("s-concurrent", "deepseek-chat");
    await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        store.appendMessage("s-concurrent", "tool", "result-" + i, { toolName: "pwsh" }),
      ),
    );
    const rows = await store.getMessages("s-concurrent");
    expect(rows).toHaveLength(40);
    expect(new Set(rows.map((r) => r.seq)).size).toBe(40);
    expect(new Set(rows.map((r) => r.refId)).size).toBe(40);
    expect(rows.map((r) => r.seq).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 40 }, (_, i) => i + 1),
    );
    store.close();
  });
});
