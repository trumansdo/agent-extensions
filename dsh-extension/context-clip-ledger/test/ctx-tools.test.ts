// test/ctx-tools.test.ts —— ctx_index / ctx_recall 的边界与信封
//
// 这两条工具是"档案馆"的唯一出口：检索不到 = 历史白丢；召回不设预算 = 一次把窗口打爆。
import { describe, it, expect, beforeEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionStore } from "../ts-core/session-store.ts";
import { ConfigResolver } from "../ts-core/config.ts";
import { PluginOrchestrator } from "../ts-core/plugin-orchestrator.ts";
import { testEngine } from "./helpers/engine.ts";
import { getLogger, resetLogger } from "../ts-core/logger.ts";

describe("ctx_index / ctx_recall 边界", () => {
  let store: SessionStore;
  let orch: PluginOrchestrator;
  const SID = "s-archive";

  beforeEach(async () => {
    resetLogger();
    getLogger({ level: "ERROR" });
    store = new SessionStore(":memory:");
    store.init();
    await store.getOrCreateSession(SID, "deepseek-chat");
    orch = new PluginOrchestrator(testEngine(), store, new ConfigResolver(store));
  });

  it("ctx_index：命中摘要、无命中不报错、空查询不崩", async () => {
    await store.createCheckpointWithRef(SID, "c1", "clip", 1, 4, "认证模块改造：加了 JWT 校验", 20);

    const hit = JSON.parse(await orch.onToolResult(SID, "ctx_index", { query: "JWT" }));
    expect(hit.status).toBe("ok");
    expect(hit.matches.length).toBe(1);
    expect(hit.matches[0].ref).toBe("c1");

    const miss = JSON.parse(await orch.onToolResult(SID, "ctx_index", { query: "不存在的关键词" }));
    expect(miss.status).toBe("ok");
    expect(miss.matches).toEqual([]);

    const empty = JSON.parse(await orch.onToolResult(SID, "ctx_index", {}));
    expect(empty.status).toBe("ok");
  });

  it("ctx_recall：带不可信数据信封，且不超预算", async () => {
    await store.appendMessage(SID, "tool", "很长的归档内容 ".repeat(400), { source: "dsh" }, null);

    const out = JSON.parse(
      await orch.onToolResult(SID, "ctx_recall", { refs: ["m1"], max_tokens: 50 }),
    );
    expect(out.status).toBe("ok");
    expect(out.envelope).toContain("不可信数据");
    // 预算 50：要么召回被截断，要么内容本身不超 50
    const used = out.recalled.reduce((n: number, r: { tokens: number }) => n + r.tokens, 0);
    expect(used).toBeLessThanOrEqual(50);
    if (out.truncated) expect(out.recalled.length).toBeLessThanOrEqual(1);
  });

  it("ctx_recall：不存在的 ref 返回空结果而不是报错", async () => {
    const out = JSON.parse(await orch.onToolResult(SID, "ctx_recall", { refs: ["c999"] }));
    expect(out.status).toBe("ok");
    expect(out.recalled).toEqual([]);
  });

  it("ctx_status：pending_nudge 字段必须如实反映当前挂起动作", async () => {
    const idle = JSON.parse(await orch.onToolResult(SID, "ctx_status", {}));
    expect(idle.pending_nudge).toBeNull();

    // 造一个落在 compact band 里的会话：必须超 compactAt，但又不能大到触发 force_soft。
    // 真实 tiktoken 下 "u".repeat(900_000) ≈ 45 万 token，deepseek 窗口 1M，
    // 加输出预算后仍装得下；6 轮保证保护区之外有可剪的旧段。
    const big: any[] = [];
    for (let i = 0; i < 6; i++) {
      big.push({ role: "user", content: i === 0 ? "u".repeat(900_000) : `问题${i}` });
      big.push({ role: "assistant", content: `回答${i}` });
    }
    const r = await orch.onBeforeLLM(SID, big, 32_000);
    expect(r.rejected).toBe(false);
    expect(r.nudgeInjected).toBe(true);
    const busy = JSON.parse(await orch.onToolResult(SID, "ctx_status", {}));
    expect(String(busy.pending_nudge)).toMatch(/^nudge_/);
  });

  it("pending clip plan 已持久化：重启后仍能继续装订", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ccl-plan-"));
    const dbPath = join(dir, "plan.db");
    const sid = "s-plan-persist";
    try {
      const store1 = new SessionStore(dbPath);
      store1.init();
      await store1.getOrCreateSession(sid, "deepseek-chat");
      const messages = Array.from({ length: 5 }, (_, i) => ({ role: "user", content: "m" + i }));
      for (const m of messages) {
        await store1.appendMessage(sid, "user", m.content, { source: "test" }, "src-" + m.content);
      }
      const orch1 = new PluginOrchestrator(testEngine(), store1, new ConfigResolver(store1));
      const plan = await orch1.planClip(sid, messages, 3);
      expect(plan).not.toBeNull();
      expect(plan!.segments.length).toBeGreaterThan(0);
      store1.close();

      const store2 = new SessionStore(dbPath);
      store2.init();
      const orch2 = new PluginOrchestrator(testEngine(), store2, new ConfigResolver(store2));
      const restored = await orch2.getPendingClipPlan(sid);
      expect(restored).not.toBeNull();
      expect(restored!.segments.map((s) => s.ref)).toEqual(plan!.segments.map((s) => s.ref));
      const out = JSON.parse(await orch2.onToolResult(sid, "ctx_clip", {
        segments: restored!.segments.map((s) => ({ ref: s.ref, summary: "摘要 " + s.ref })),
      }));
      expect(out.status).toBe("ok");
      expect(await orch2.getPendingClipPlan(sid)).toBeNull();
      store2.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

});
