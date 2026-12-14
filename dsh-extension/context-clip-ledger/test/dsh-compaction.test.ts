import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testEngine } from "./helpers/engine.ts";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClipLedgerRuntime, type HostLike } from "../ts-dsh/adapter.ts";
import { getLogger, resetLogger } from "../ts-core/logger.ts";

type Handler = (...args: any[]) => any;

class FakeCompaction {
  calls: Array<{ start: number; end: number }> = [];
  patched = false;
  summarize = async () => ({
    summary: [{ type: "text", text: "HOST-DEFAULT-SUMMARY" }],
    provider: "host",
    model: "host",
  });
  async compactRegion(start: number, end: number, _agent: unknown) {
    this.calls.push({ start, end });
    if ((this as any).fail) throw new Error("host boom");
    const r: any = await this.summarize();
    return { compactionId: "cmp-test-1", shadowedSeqs: [start, end], summary: r.summary };
  }
}

class FakeHost implements HostLike {
  handlers = new Map<string, Handler[]>();
  registered: any[] = [];
  logger = { info: () => {}, warn: () => {}, error: () => {} };
  compaction: any = new FakeCompaction();
  tools = {
    register: (def: any) => {
      this.registered.push(def);
      return () => {};
    },
  };
  on(event: string, handler: Handler): void {
    const list = this.handlers.get(event) ?? [];
    list.push(handler);
    this.handlers.set(event, list);
  }
  inject(_deps: string[], callback: (ctx: HostLike) => void): void {
    callback(this);
  }
}

/**
 * 带 surface 的 agent：nodes[k] = k，且 projectedMessages 带宿主消息 id。
 * 真实 DSH 里 assistant 消息也在 surface 上，但账本收不到；数量必然不同，
 * 所以映射必须按消息 id，不是按下标。
 */
function surfaceAgent(id = "sess", count = 20) {
  const projectedMessages = new Map<number, any>();
  for (let i = 0; i < count; i++) {
    projectedMessages.set(i + 1, {
      id: `seed-${i}`,
      role: "user",
      content: [{ type: "text", text: `m${i}` }],
      source: { kind: "user" },
    });
  }
  return {
    session: {
      id,
      surface: {
        _state: {
          nodes: Array.from({ length: count + 1 }, (_, i) => i),
          projectedMessages,
        },
      },
    },
  };
}

/** 没有 projectedMessages 的宿主：只能靠数量对齐，用来验证拒绝路径。 */
function surfaceAgentNoProjection(id = "sess") {
  return {
    session: {
      id,
      surface: { _state: { nodes: Array.from({ length: 21 }, (_, i) => i) } },
    },
  };
}

/** 让账本消息数对上假 surface 的 21 个节点（含 system）：drift 守卫要求两边一致。 */
async function seedLedger(rt: any, sid: string, count = 20) {
  await rt.store.getOrCreateSession(sid, "deepseek-chat");
  for (let i = 0; i < count; i++) {
    await rt.store.appendMessage(sid, "user", `m${i}`, { source: "test" }, `seed-${i}`);
  }
}

describe("DSH compaction 接入（真正改写历史）", () => {
  let logDir: string;
  let host: FakeHost;

  beforeEach(async () => {
    logDir = await mkdtemp(join(tmpdir(), "ccl-cmp-"));
    resetLogger();
    host = new FakeHost();
  });

  afterEach(async () => {
    resetLogger();
    await rm(logDir, { recursive: true, force: true });
  });

  it("接管 summarize：插件摘要优先，区间透传，compactionId 可观测", async () => {
    const rt = createClipLedgerRuntime(host, {
      dbPath: ":memory:",
      sessionId: "sess-cmp",
      logDir,
      engine: testEngine(),
    });

    expect((host.compaction as any).__clipLedgerPatched).toBe(true);

    await seedLedger(rt, "sess-cmp");
    const res: any = await rt.submitCompaction(2, 10, "我们的分段摘要：完成骨架与认证", surfaceAgent("sess-cmp"));

    expect(host.compaction.calls).toEqual([{ start: 2, end: 10 }]);
    expect(res.compactionId).toBe("cmp-test-1");
    expect(res.summary[0].text).toBe("我们的分段摘要：完成骨架与认证");
    expect(res.summary[0].text).not.toContain("HOST-DEFAULT");

    await getLogger().flush();
    const text = await readFile(rt.logFile(), "utf8");
    expect(text).toContain("已接管 compaction.summarize");
    expect(text).toContain("submitCompaction 使用插件摘要");
    expect(text).toContain("summarize 被调用");
    expect(text).toContain("DSH compaction 完成（历史已改写）");
    expect(text).toContain("cmp-test-1");
    rt.dispose();
  });

  it("summaryText=null 时明确要求宿主生成摘要（真实 LLM 路径）", async () => {
    const rt = createClipLedgerRuntime(host, {
      dbPath: ":memory:",
      sessionId: "sess-cmp3",
      logDir,
      engine: testEngine(),
    });

    await seedLedger(rt, "sess-cmp3");
    const res: any = await rt.submitCompaction(2, 10, null, surfaceAgent("sess-cmp3"));

    // 关键：插件没有塞入占位摘要，宿主自己的 summarize（真实 LLM）得以生效
    expect(res.summary[0].text).toBe("HOST-DEFAULT-SUMMARY");

    await getLogger().flush();
    const text = await readFile(rt.logFile(), "utf8");
    expect(text).toContain("submitCompaction 要求宿主生成摘要");
    expect(text).toContain('"summarySource":"host"');
    rt.dispose();
  });

  it("宿主自行发起的压缩可被识别并计数（双写告警）", async () => {
    const rt = createClipLedgerRuntime(host, {
      dbPath: ":memory:",
      sessionId: "sess-cmp4",
      logDir,
      engine: testEngine(),
    });

    const out: any = await (host.compaction as any).summarize();
    expect(out.provider).toBe("host");
    expect(rt.metrics().hostCompactions).toBe(1);

    await getLogger().flush();
    const text = await readFile(rt.logFile(), "utf8");
    expect(text).toContain("宿主自行发起压缩（非插件触发）");
    rt.dispose();
  });

  it("账本与 surface 数量不一致时拒绝改写历史", async () => {
    const rt = createClipLedgerRuntime(host, {
      dbPath: ":memory:",
      sessionId: "sess-drift",
      logDir,
      engine: testEngine(),
    });
    // surface 有 21 个节点，账本只有 3 条消息 → 明显漂移
    await seedLedger(rt, "sess-drift", 3);
    const res = await rt.submitCompaction(2, 3, "不该被写入的摘要", surfaceAgentNoProjection("sess-drift"));
    expect(res).toBeNull();
    expect((host.compaction as any).calls.length).toBe(0);

    await getLogger().flush();
    const text = await readFile(rt.logFile(), "utf8");
    expect(text).toContain("无法按消息身份对齐");
    rt.dispose();
  });

  it("路径A：宿主改写成功后才记账；宿主失败则账本不留检查点", async () => {
    const rt = createClipLedgerRuntime(host, {
      dbPath: ":memory:",
      sessionId: "sess-path-a",
      logDir,
      engine: testEngine(),
    });
    await seedLedger(rt, "sess-path-a", 5);
    const sid = "sess-path-a";
    const messages = Array.from({ length: 5 }, (_, i) => ({ role: "user", content: `m${i}` }));
    await rt.orchestrator.onBeforeLLM(sid, messages, 1000);

    const tool = host.registered.find((t) => t.name === "ctx_compact");
    expect(tool).toBeTruthy();

    const ok: any = await tool.execute(
      { segments: [{ range: { start: "m1", end: "m2" }, summary: "前两期剪报" }] },
      { agent: surfaceAgent("sess-path-a", 5) },
    );
    expect(ok.status).toBe("ok");
    expect((host.compaction as any).calls).toEqual([{ start: 1, end: 2 }]);
    const cps = await rt.store.getActiveCheckpoints(sid);
    expect(cps.map((c) => `${c.coveredStart}-${c.coveredEnd}`)).toEqual(["1-2"]);

    // 再跑一次但让宿主失败：账本不能被写成"已压缩"
    await rt.store.archiveCheckpoint(sid, cps[0]!.refId);
    (host.compaction as any).fail = true;
    const failed: any = await tool.execute(
      { segments: [{ range: { start: "m1", end: "m2" }, summary: "这次不该记账" }] },
      { agent: surfaceAgent("sess-path-a", 5) },
    );
    expect(failed.status).toBe("error");
    expect(failed.code).toBe("host_compaction_failed");
    const after = await rt.store.getActiveCheckpoints(sid);
    expect(after).toEqual([]);
    rt.dispose();
  });
  it("路径A ctx_clip：先让宿主改写，再按插件 ref 写账本", async () => {
    const rt = createClipLedgerRuntime(host, {
      dbPath: ":memory:",
      sessionId: "sess-path-clip",
      logDir,
      engine: testEngine(),
    });
    await seedLedger(rt, "sess-path-clip", 5);
    const sid = "sess-path-clip";
    const messages = Array.from({ length: 5 }, (_, i) => ({ role: "user", content: `m${i}` }));
    await rt.orchestrator.onBeforeLLM(sid, messages, 1000);

    const plan = await rt.orchestrator.planClip(sid, messages, 3);
    expect(plan).toBeTruthy();
    const tool = host.registered.find((t) => t.name === "ctx_clip");
    const out: any = await tool.execute(
      {
        segments: plan!.segments.map((s) => ({ ref: s.ref, summary: `剪报 ${s.ref}` })),
      },
      { agent: surfaceAgent("sess-path-clip", 5) },
    );
    expect(out.status).toBe("ok");
    expect((host.compaction as any).calls).toEqual([
      { start: plan!.segments[0]!.startSeq, end: plan!.segments[plan!.segments.length - 1]!.endSeq },
    ]);
    const cps = await rt.store.getActiveCheckpoints(sid);
    expect(cps.map((c) => c.type)).toEqual(["clip"]);
    expect(cps.map((c) => c.refId)).toEqual(plan!.segments.map((s) => s.ref));
    rt.dispose();
  });
  it("账本缺 assistant 消息时，仍按 sourceMessageId 映射到真实 SessionSeq", async () => {
    const rt = createClipLedgerRuntime(host, {
      dbPath: ":memory:",
      sessionId: "sess-interleaved",
      logDir,
      engine: testEngine(),
    });
    await seedLedger(rt, "sess-interleaved", 20);

    // 20 条 user 账本消息之间夹着 20 条 assistant 消息，surface 共 41 个节点。
    const projectedMessages = new Map<number, any>();
    for (let i = 0; i < 20; i++) {
      const userSeq = i * 2 + 1;
      projectedMessages.set(userSeq, {
        id: `seed-${i}`,
        role: "user",
        content: `m${i}`,
        source: { kind: "user" },
      });
      projectedMessages.set(userSeq + 1, {
        id: `assistant-${i}`,
        role: "assistant",
        content: [{ type: "text", text: `answer ${i}` }],
        source: { kind: "model" },
      });
    }
    const agent = {
      session: {
        id: "sess-interleaved",
        surface: {
          _state: {
            nodes: Array.from({ length: 41 }, (_, i) => i),
            projectedMessages,
          },
        },
      },
    };

    const res: any = await rt.submitCompaction(2, 10, "跨过 assistant 的摘要", agent);
    expect(res.compactionId).toBe("cmp-test-1");
    // 账本 #2 = seed-1 → surface seq 3；账本 #10 = seed-9 → surface seq 19。
    expect((host.compaction as any).calls).toEqual([{ start: 3, end: 19 }]);
    rt.dispose();
  });

  it("没有 pending 摘要时回退到宿主默认 summarize", async () => {
    createClipLedgerRuntime(host, {
      dbPath: ":memory:",
      sessionId: "sess-cmp2",
      logDir,
      engine: testEngine(),
    });
    const out: any = await (host.compaction as any).summarize();
    expect(out.provider).toBe("host");
    expect(out.summary[0].text).toBe("HOST-DEFAULT-SUMMARY");
  });
});






