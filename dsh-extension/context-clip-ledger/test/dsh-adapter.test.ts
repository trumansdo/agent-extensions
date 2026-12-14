// test/dsh-adapter.test.ts —— DSH 适配层（用真实事件形状 + 假宿主）
//
// 断言的是"能不能在 dsh --profile headless 里活下来"：
//   1) 工具按 DSH ToolsService 的形状注册（name/description/parameters/output/execute）
//   2) 固定 sessionId 生效（headless 复测要求）
//   3) agent/pre-step 走真实 payload，历史落账本，日志可观测
//   4) handler 抛错被吞掉，只计数 + 记日志，不打断宿主
//   5) 触发 nudge 时用 {kind:'enter', messages} 返回，且 nudge 不进持久历史

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testEngine } from "./helpers/engine.ts";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClipLedgerRuntime, type HostLike } from "../ts-dsh/adapter.ts";
import { getLogger, resetLogger } from "../ts-core/logger.ts";
import type { ClipLedgerEngine } from "../ts-core/engine.ts";

type Handler = (...args: any[]) => any;

class FakeHost implements HostLike {
  handlers = new Map<string, Handler[]>();
  registered: any[] = [];
  logger = { info: () => {}, warn: () => {}, error: () => {} };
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

  async fire(event: string, ...args: any[]): Promise<any> {
    for (const h of this.handlers.get(event) ?? []) {
      const r = await h(...args);
      if (r !== undefined) return r;
    }
    return undefined;
  }
}

describe("DSH adapter（headless 接入形状）", () => {
  let logDir: string;
  let host: FakeHost;

  beforeEach(async () => {
    logDir = await mkdtemp(join(tmpdir(), "ccl-dsh-"));
    resetLogger();
    host = new FakeHost();
  });

  afterEach(async () => {
    resetLogger();
    await rm(logDir, { recursive: true, force: true });
  });

  const opts = () => ({
    dbPath: ":memory:",
    sessionId: "sess-fixed-001",
    modelId: "deepseek-chat",
    logDir,
    engine: testEngine(),
  });

  it("注册 6 个工具，形状符合 ToolsService 要求", () => {
    const rt = createClipLedgerRuntime(host, opts());
    expect(host.registered.map((t) => t.name).sort()).toEqual([
      "ctx_clip",
      "ctx_compact",
      "ctx_index",
      "ctx_rebase",
      "ctx_recall",
      "ctx_status",
    ]);
    for (const t of host.registered) {
      expect(typeof t.description).toBe("string");
      expect(t.parameters).toBeTypeOf("object");
      // DSH ToolsService.register() 强制校验 output { schema, render }。
      // 只给 schema 会在真实宿主里抛 TypeError，模型侧一个工具都看不到。
      expect(t.output).toBeTypeOf("object");
      expect(t.output.schema).toBeTypeOf("object");
      expect(typeof t.output.render).toBe("function");
      expect(t.output.render({}, { status: "ok" })).toEqual([
        { type: "text", text: '{"status":"ok"}' },
      ]);
      expect(typeof t.execute).toBe("function");
    }
    rt.dispose();
  });

  it("固定 sessionId 生效，且启动日志带 fixedSessionId:true", async () => {
    const rt = createClipLedgerRuntime(host, opts());
    expect(rt.resolveSessionId()).toBe("sess-fixed-001");
    expect(rt.resolveSessionId({ id: "agent-x" })).toBe("sess-fixed-001");
    await getLogger().flush();
    const text = await readFile(rt.logFile(), "utf8");
    expect(text).toContain("插件启动完成");
    expect(text).toContain('"fixedSessionId":true');
    rt.dispose();
  });

  it("agent/pre-step 用真实 payload：落账本 + 调 next + 记日志", async () => {
    const rt = createClipLedgerRuntime(host, opts());
    const next = async () => ({ kind: "enter", messages: [], from: "next" });

    const r = await host.fire("agent/pre-step", {
      agent: { id: "agent-1" },
      messages: [{ id: "msg-1", role: "user", content: "你好，帮我改代码" }],
      turn: 1,
      step: 1,
      maxTokens: 32000,
    }, next);

    expect(r).toEqual({ kind: "enter", messages: [], from: "next" });
    expect(rt.metrics().rounds).toBe(1);
    expect(rt.metrics().ingested).toBe(1);

    const stored = await rt.store.getMessages("sess-fixed-001");
    expect(stored).toHaveLength(1);
    expect(stored[0]!.content).toContain("帮我改代码");
    expect(stored[0]!.sourceMessageId).toBe("msg-1");

    await getLogger().flush();
    const text = await readFile(rt.logFile(), "utf8");
    expect(text).toContain("pre-step");
    expect(text).toContain("sess-fixed-001");
    rt.dispose();
  });

  it("容量分词使用宿主 surface 的完整消息（含 assistant）", async () => {
    const seen: string[] = [];
    const engine: ClipLedgerEngine = {
      capacityCompute: (_sid: string, _model: string, messagesJson: string) => {
        seen.push(messagesJson);
        return JSON.stringify({
          effectiveWindow: 1_000_000,
          tokenizedInput: 321,
          estimatedInput: 100,
          phantomTokens: 0,
          maxTokens: 1000,
          modelMaxOutput: 8192,
          reasoningReserve: 4096,
          visibleOutputFloor: 1024,
        });
      },
      countTokens: () => 1,
      gateCheck: () => JSON.stringify({ action: "none", reason: "", urgency: "low" }),
      evaluateCandidates: () => "{}",
      extractiveCompress: () => "{}",
      updateDensity: () => {},
      invalidate: () => {},
      warmup: () => {},
    };
    const rt = createClipLedgerRuntime(host, { ...opts(), engine });
    const agent = {
      id: "a",
      session: {
        surface: {
          _state: {
            nodes: [0, 1, 2],
            projectedMessages: new Map<number, any>([
              [1, { id: "u1", role: "user", content: [{ type: "text", text: "user-visible" }] }],
              [2, {
                id: "a1",
                role: "assistant",
                content: [{ type: "text", text: "assistant-only-sentinel" }],
              }],
            ]),
          },
        },
      },
    };
    await host.fire("agent/pre-step", {
      agent,
      messages: [{ id: "u1", role: "user", content: "hello" }],
      turn: 1,
      step: 1,
      maxTokens: 1000,
    }, async () => undefined);

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.some((json) => json.includes("assistant-only-sentinel"))).toBe(true);
    rt.dispose();
  });
  it("相同 sourceMessageId 不重复落账", async () => {
    const rt = createClipLedgerRuntime(host, opts());
    const payload = {
      agent: { id: "a" },
      messages: [{ id: "dup-1", role: "user", content: "hello" }],
      turn: 1,
      step: 1,
    };
    await host.fire("agent/pre-step", payload, async () => undefined);
    await host.fire("agent/pre-step", payload, async () => undefined);
    const stored = await rt.store.getMessages("sess-fixed-001");
    expect(stored).toHaveLength(1);
    rt.dispose();
  });

  it("工具 execute 走 orchestrator：ctx_status 返回当前会话", async () => {
    const rt = createClipLedgerRuntime(host, opts());
    const status = host.registered.find((t) => t.name === "ctx_status");
    const out = await status.execute({}, {});
    expect(out.status).toBe("ok");
    expect(out.session_id).toBe("sess-fixed-001");
    rt.dispose();
  });

  it("handler 抛错被吞掉：不打断宿主，只记 errors", async () => {
    const broken: ClipLedgerEngine = {
      capacityCompute: () => { throw new Error("boom"); },
      countTokens: () => 1,
      gateCheck: () => "{}",
      evaluateCandidates: () => "{}",
      extractiveCompress: () => "{}",
      updateDensity: () => {},
      invalidate: () => {},
      warmup: () => {},
    };
    const rt = createClipLedgerRuntime(host, { ...opts(), engine: broken });
    const r = await host.fire("agent/pre-step", {
      agent: { id: "a" },
      messages: [{ id: "m1", role: "user", content: "hi" }],
      turn: 1,
      step: 1,
    }, async () => "next-called");

    expect(r).toBe("next-called"); // 失败时回退 next()，保证 waterfall 决策合法
    expect(rt.metrics().errors).toBe(1);
    await getLogger().flush();
    const text = await readFile(rt.logFile(), "utf8");
    expect(text).toContain("handler 失败");
    expect(text).toContain("boom");
    rt.dispose();
  });

  it("触发 nudge 时把它注入本轮请求（克隆宿主消息），且 nudge 不入账", async () => {
    const rt = createClipLedgerRuntime(host, opts());
    const big = "u".repeat(900_000);
    // 要有可剪的区间：保护区只保护最近若干轮，前面必须有多轮原文
    const messages: any[] = [];
    for (let i = 0; i < 6; i++) {
      messages.push({ id: `m${i * 2 + 1}`, role: "user", content: (i === 0 ? big : "继续" + i) });
      messages.push({ id: `m${i * 2 + 2}`, role: "assistant", content: "ok" + i });
    }
    const r: any = await host.fire("agent/pre-step", {
      agent: { id: "a" },
      messages,
      turn: 2,
      step: 1,
    }, async () => "next-called");

    // 路径 A 落地：{kind:'enter', messages} 把 nudge 作为宿主合法消息送进本轮
    expect(r.kind).toBe("enter");
    expect(r.messages).toHaveLength(messages.length + 1);
    const injected = r.messages[r.messages.length - 1];
    expect(injected.content).toContain("<ctx_nudge>");
    expect(injected.clipLedgerNudge).toBe(true);
    expect(injected.id).not.toBe(messages[messages.length - 2].id); // id 唯一
    expect(rt.metrics().injected).toBe(1);

    // 克隆宿主消息 ⇒ 形状合法（不伪造 UserMessage，避免 source.kind 崩溃）
    expect(injected.role).toBe("user");

    // nudge 不进账本
    const stored = await rt.store.getMessages("sess-fixed-001");
    expect(stored.every((m) => !m.content.startsWith("<ctx_nudge>"))).toBe(true);

    await getLogger().flush();
    const text = await readFile(rt.logFile(), "utf8");
    expect(text).toContain("nudge 已注入本轮请求");
    rt.dispose();
  });

  it("CLIP_LEDGER_INJECT_NUDGE=0 时退回只记录（可关断开关）", async () => {
    const prev = process.env.CLIP_LEDGER_INJECT_NUDGE;
    process.env.CLIP_LEDGER_INJECT_NUDGE = "0";
    try {
      const rt = createClipLedgerRuntime(host, opts());
      const big = "u".repeat(900_000);
      const messages: any[] = [];
      for (let i = 0; i < 6; i++) {
        messages.push({ id: `n${i * 2 + 1}`, role: "user", content: (i === 0 ? big : "继续" + i) });
        messages.push({ id: `n${i * 2 + 2}`, role: "assistant", content: "ok" + i });
      }
      const r = await host.fire("agent/pre-step", {
        agent: { id: "a" },
        messages,
        turn: 2,
        step: 1,
      }, async () => "next-called");

      expect(r).toBe("next-called");
      expect(rt.metrics().injected).toBe(0);
      await getLogger().flush();
      const text = await readFile(rt.logFile(), "utf8");
      expect(text).toContain("nudge 无法注入");
      rt.dispose();
    } finally {
      if (prev === undefined) delete process.env.CLIP_LEDGER_INJECT_NUDGE;
      else process.env.CLIP_LEDGER_INJECT_NUDGE = prev;
    }
  });
});




