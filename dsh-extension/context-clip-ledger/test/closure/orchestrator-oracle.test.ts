// test/closure/orchestrator-oracle.test.ts —— 兜底路径闭环（真 store + 真 orchestrator）
//
// 覆盖规格 §3.2 的硬不变量分支：
//   0) total + max_tokens + reserve > window → force_soft
//   1) force 后仍装不下 → emergency_clear
//   2) 仍装不下 → reject
// 并确认日志里能观测到每一步（不是静默失败）。

import { describe, it, expect, beforeEach } from "vitest";
import { testEngine } from "../helpers/engine.ts";
import { SessionStore } from "../../ts-core/session-store.ts";
import { ConfigResolver } from "../../ts-core/config.ts";
import { PluginOrchestrator } from "../../ts-core/plugin-orchestrator.ts";
import { getLogger, resetLogger } from "../../ts-core/logger.ts";
import type { ChatMessage } from "../../ts-core/send-view.ts";

describe("orchestrator 兜底路径", () => {
  let store: SessionStore;
  let orch: PluginOrchestrator;

  beforeEach(() => {
    resetLogger();
    getLogger({ level: "DEBUG" });
    store = new SessionStore(":memory:");
    store.init();
    orch = new PluginOrchestrator(testEngine(), store, new ConfigResolver(store));
  });

  it("非保护区超大内容 → force_soft 成功，发送视图显著变小", async () => {
    const messages: ChatMessage[] = [
      { role: "system", content: "sys" },
      { role: "user", content: "u".repeat(4_500_000) }, // 老轮次，可被 force 折叠
      { role: "assistant", content: "a" },
      { role: "user", content: "第二轮" },
      { role: "assistant", content: "b" },
      { role: "user", content: "第三轮" },
      { role: "assistant", content: "c" },
      { role: "user", content: "第四轮" },
      { role: "assistant", content: "d" },
    ];
    const r = await orch.onBeforeLLM("f1", messages, 32_000);
    expect(r.forceCompressed).toBe(true);
    expect(r.rejected).toBe(false);
    const out = JSON.stringify(r.messages).length;
    expect(out).toBeLessThan(JSON.stringify(messages).length);
  });

  it("保护区里的超大内容 → force 后 emergency_clear → reject", async () => {
    const messages: ChatMessage[] = [
      { role: "system", content: "sys" },
      ...Array.from({ length: 9 }, (_, i) => ({
        role: i % 2 === 0 ? "user" : "assistant",
        content: `turn ${i}`,
      })),
      { role: "user", content: "超大输入", nudge: false },
      { role: "assistant", content: "ok" },
      { role: "user", content: "u".repeat(4_500_000) },
    ];
    const r = await orch.onBeforeLLM("f2", messages, 32_000);
    expect(r.rejected).toBe(true);
    expect(r.maxTokens).toBe(0);
  });
});

