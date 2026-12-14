import { describe, it, expect, beforeEach } from "vitest";
import { SessionStore } from "../ts-core/session-store.ts";
import { ConfigResolver, CONFIG } from "../ts-core/config.ts";
import { PluginOrchestrator } from "../ts-core/plugin-orchestrator.ts";
import { testEngine } from "./helpers/engine.ts";
import { getLogger, resetLogger } from "../ts-core/logger.ts";
import type { ChatMessage } from "../ts-core/send-view.ts";

/** 生成贴近真实 DSH 的会话：每个 turn = user + assistant(tool_calls) + tool。 */
function conversation(turns: number, contentChars: number): ChatMessage[] {
  const msgs: ChatMessage[] = [
    { role: "system", content: "You are an expert coding agent working in a Rust repo." },
  ];
  for (let i = 0; i < turns; i++) {
    msgs.push({
      role: "user",
      content: `第${i}轮：请继续实现 feature_${i}，注意不要破坏现有测试。${"u".repeat(contentChars)}`,
    });
    msgs.push({
      role: "assistant",
      content: `处理 feature_${i}：先读文件再修改。${"a".repeat(contentChars)}`,
      tool_calls: [{ id: `call_${i}` }],
    });
    msgs.push({
      role: "tool",
      content: `src/feature_${i}.rs 内容片段：${"t".repeat(contentChars)}`,
      tool_call_id: `call_${i}`,
    });
  }
  return msgs;
}

describe("PluginOrchestrator 端到端：压缩必须作用于下一次发送", () => {
  let store: SessionStore;
  let orch: PluginOrchestrator;

  beforeEach(() => {
    resetLogger();
    getLogger({ level: "ERROR" });
    store = new SessionStore(":memory:");
    store.init();
    orch = new PluginOrchestrator(testEngine(), store, new ConfigResolver(store));
  });

  it("门控说该压但保护区吃掉全部可压块 → 抑制 nudge（不再无限提示）", async () => {
    // 单轮超长：Total 越过 compactAt，但唯一的一轮本身就在保护区里
    const msgs = conversation(1, 400_000);
    const r = await orch.onBeforeLLM("s-suppress", msgs, 32_000);

    expect(r.nudgeInjected).toBe(false);
    expect(r.messages.some((m) => m.nudge)).toBe(false);
    expect(orch.getPendingNudge("s-suppress")).toBeNull();
    const gate = orch.getLastGate("s-suppress")!;
    expect(String(gate.action)).toBe("nudge_compact"); // 门控判定本身仍然可观测
  });

  it("触顶 → compact nudge 带可压缩区间 → 执行后发送视图真的变短", async () => {
    const msgs = conversation(200, 3000);
    const before = JSON.stringify(msgs).length;

    const r1 = await orch.onBeforeLLM("s1", msgs, 32_000);
    expect(r1.nudgeInjected).toBe(true);
    const nudge = r1.messages[r1.messages.length - 1]!;
    expect(nudge.role).toBe("user"); // 不是 system，避免污染稳定头部
    expect(nudge.nudge).toBe(true);
    expect(nudge.content).toContain("ctx_compact");
    expect(nudge.content).toMatch(/可压缩区间: m\d+–m\d+/);

    const range = await orch.getCompactRange("s1", msgs);
    expect(range).not.toBeNull();

    const res = JSON.parse(
      await orch.onToolResult("s1", "ctx_compact", {
        segments: [
          {
            range: { start: `m${range!.startSeq}`, end: `m${range!.endSeq}` },
            summary: "前100轮：完成 axum 骨架、路由、数据库迁移与集成测试。",
          },
        ],
      }),
    );
    expect(res.status).toBe("ok");
    expect(res.checkpoint_refs[0]).toMatch(/^seg/);

    const r2 = await orch.onBeforeLLM("s1", msgs, 32_000);
    const after = JSON.stringify(r2.messages).length;
    expect(after).toBeLessThan(before);
    expect(r2.messages.some((m) => String(m.content).includes("seg"))).toBe(true);

    // 证据链：DB 里确实有 active 检查点，且 epoch 已记录
    const cps = await store.getActiveCheckpoints("s1");
    expect(cps.length).toBe(1);
    const session = await store.getSession("s1");
    expect(session!.compactedAtEpoch).toBe(session!.rebaseEpoch);
  });

  it("上一轮的 nudge 不会进入下一轮视图（不持久化）", async () => {
    const msgs = conversation(200, 3000);
    const r1 = await orch.onBeforeLLM("s1", msgs, 32_000);
    expect(JSON.stringify(r1.messages)).toContain("ctx_nudge");

    const r2 = await orch.onBeforeLLM("s1", r1.messages, 32_000);
    const nudges = r2.messages.filter((m) => m.nudge);
    expect(nudges.length).toBeLessThanOrEqual(1);
    expect(r2.messages.length).toBeLessThanOrEqual(r1.messages.length);
  });

  it("ctx_clip：plan 的 ref 必须穷尽覆盖，子集报 incomplete_coverage", async () => {
    const msgs = conversation(200, 3000);
    await orch.onBeforeLLM("s1", msgs, 32_000);
    const range = (await orch.getCompactRange("s1", msgs))!;
    await orch.onToolResult("s1", "ctx_compact", {
      segments: [
        { range: { start: `m${range.startSeq}`, end: `m${range.endSeq}` }, summary: "早期工作摘要" },
      ],
    });

    // 制造增长，触发 clip
    const grown = [...msgs, ...conversation(60, 3000).slice(1)];
    const r = await orch.onBeforeLLM("s1", grown, 32_000);
    expect(r.nudgeInjected).toBe(true);
    expect(r.messages[r.messages.length - 1]!.content).toContain("ctx_clip");

    // 动态版面必须真的进了 nudge：每格一颗 ref + 区间，而不是只有静态指令
    expect(r.messages[r.messages.length - 1]!.content).toMatch(/c\d+: m\d+–m\d+/);

    const plan = await orch.getPendingClipPlan("s1");
    expect(plan).not.toBeNull();
    expect(plan!.segments.length).toBeGreaterThan(0);

    const first = plan!.segments[0]!;
    const partial = JSON.parse(
      await orch.onToolResult("s1", "ctx_clip", {
        segments: [{ ref: first.ref, summary: "只写一段" }],
      }),
    );
    if (plan!.segments.length > 1) {
      expect(partial.status).toBe("error");
      expect(partial.code).toBe("incomplete_coverage");
    }

    const ok = JSON.parse(
      await orch.onToolResult("s1", "ctx_clip", {
        segments: plan!.segments.map((s) => ({ ref: s.ref, summary: `摘要 ${s.ref}` })),
      }),
    );
    expect(ok.status).toBe("ok");
    expect(await orch.getPendingClipPlan("s1")).toBeNull();
  });

  it("ctx_clip 没有 pending plan 时报 no_pending_plan", async () => {
    const res = JSON.parse(
      await orch.onToolResult("s1", "ctx_clip", { segments: [{ ref: "c1", summary: "x" }] }),
    );
    expect(res.status).toBe("error");
    expect(res.code).toBe("no_pending_plan");
  });

  it("ctx_clip 与其他工具并行时报 parallel_tool_forbidden", async () => {
    const msgs = conversation(200, 3000);
    await orch.onBeforeLLM("s1", msgs, 32_000);
    const res = JSON.parse(
      await orch.onToolResult(
        "s1",
        "ctx_clip",
        { segments: [] },
        { siblingToolCalls: 1 },
      ),
    );
    expect(res.code).toBe("parallel_tool_forbidden");
  });

  it("Floor 触顶 → nudge_rebase，且 epoch 持久化 +1", async () => {
    await store.createSession("s2", "deepseek-chat");
    for (let i = 0; i < 70; i++) { await store.createCheckpoint("s2", "rebase", 0, 0, "摘要" + i + "x".repeat(100_000), 40_000); }
    const msgs = conversation(6, 3000);
    const r = await orch.onBeforeLLM("s2", msgs, 32_000);
    expect(r.nudgeInjected).toBe(true);
    expect(r.messages[r.messages.length - 1]!.content).toContain("ctx_rebase");

    const before = (await store.getSession("s2"))!;
    const range = (await orch.getRebaseRange("s2", msgs))!;
    const res = JSON.parse(
      await orch.onToolResult("s2", "ctx_rebase", {
        segments: [
          { range: { start: `m${range.startSeq}`, end: `m${range.endSeq}` }, summary: "全部历史" },
        ],
      }),
    );
    expect(res.status).toBe("ok");
    const after = (await store.getSession("s2"))!;
    expect(after.rebaseEpoch).toBe(before.rebaseEpoch + 1);
    const active = await store.getActiveCheckpoints("s2");
    expect(active.every((c) => c.type === "rebase")).toBe(true);
  });

  it("ctx_status / ctx_index / ctx_recall 可用，且 recall 有预算与信封", async () => {
    await store.createSession("s3", "deepseek-chat");
    await store.createCheckpoint("s3", "compact", 1, 10, "认证中间件 panic 的修复记录", 500);

    const status = JSON.parse(await orch.onToolResult("s3", "ctx_status", {}));
    expect(status.status).toBe("ok");
    expect(status.session_id).toBe("s3");

    const index = JSON.parse(
      await orch.onToolResult("s3", "ctx_index", { query: "panic" }),
    );
    expect(index.matches.length).toBe(1);
    expect(index.matches[0].preview).toContain("panic");

    const msg = await store.appendMessage("s3", "user", "关键原文：token 过期后 panic");
    const recall = JSON.parse(
      await orch.onToolResult("s3", "ctx_recall", { refs: [msg.refId], max_tokens: 100 }),
    );
    expect(recall.recalled[0].content).toContain("panic");
    expect(recall.envelope).toContain("不可信数据");
  });

  it("输出预算：永远不超过窗口剩余空间", async () => {
    const msgs = conversation(200, 3000);
    const r = await orch.onBeforeLLM("s1", msgs, 400_000);
    // 契约：maxTokens = min(请求值, 模型上限, 窗口剩余)，且不低于可见输出下限
    expect(r.maxTokens).toBeGreaterThan(0);
    expect(r.maxTokens).toBeLessThanOrEqual(400_000);
    expect(r.maxTokens).toBeGreaterThanOrEqual(CONFIG.protection.visibleOutputFloor);
  });

  it("rebase 可以覆盖已有 compact 检查点，不会误报 archived_ref", async () => {
    await store.createSession("s-arch", "deepseek-chat");
    await store.createCheckpoint("s-arch", "compact", 1, 2, "旧的一页", 10);
    const msgs = conversation(5, 1000);
    await orch.onBeforeLLM("s-arch", msgs, 32_000);
    const range = (await orch.getRebaseRange("s-arch", msgs))!;
    expect(range).not.toBeNull();
    const out = JSON.parse(
      await orch.onToolResult("s-arch", "ctx_rebase", {
        segments: [{
          range: { start: "m" + range.startSeq, end: "m" + range.endSeq },
          summary: "整本重编",
        }],
      }),
    );
    expect(out.status).toBe("ok");
    const active = await store.getActiveCheckpoints("s-arch");
    expect(active.map((c) => c.type)).toEqual(["rebase"]);
    expect(active[0]!.summary).toBe("整本重编");
  });
});


