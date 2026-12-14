// __test__/integration.test.ts —— 集成测试

import { describe, it, expect, beforeAll } from "vitest";
import { SessionStore } from "../ts-core/session-store.ts";
import { ConfigResolver } from "../ts-core/config.ts";

const TEST_DB = ":memory:";

describe("Integration: SessionStore + ConfigResolver + PluginOrchestrator", () => {
  let store: SessionStore;
  let configResolver: ConfigResolver;

  beforeAll(async () => {
    store = new SessionStore(TEST_DB);
    store.init();
    configResolver = new ConfigResolver(store);
  });

  it("should create and retrieve a session", async () => {
    const session = await store.createSession("test-session-1", "deepseek-chat");
    expect(session.sessionId).toBe("test-session-1");
    expect(session.modelId).toBe("deepseek-chat");
    expect(session.status).toBe("active");

    const retrieved = await store.getSession("test-session-1");
    expect(retrieved).not.toBeNull();
    expect(retrieved!.seqCounter).toBe(0);
  });

  it("should append and retrieve messages", async () => {
    await store.createSession("test-session-2", "deepseek-chat");

    const msg1 = await store.appendMessage("test-session-2", "user", "你好");
    expect(msg1.seq).toBe(1);
    expect(msg1.refId).toBe("m1");

    const msg2 = await store.appendMessage("test-session-2", "assistant", "你好！有什么可以帮助你的？");
    expect(msg2.seq).toBe(2);
    expect(msg2.refId).toBe("m2");

    const messages = await store.getMessages("test-session-2");
    expect(messages).toHaveLength(2);
  });

  it("should create and retrieve checkpoints", async () => {
    await store.createSession("test-session-3", "deepseek-chat");

    const cp = await store.createCheckpoint(
      "test-session-3",
      "compact",
      1,
      10,
      "测试检查点摘要",
      5000,
    );
    expect(cp.refId).toBe("seg1");
    expect(cp.status).toBe("active");

    const checkpoints = await store.getActiveCheckpoints("test-session-3");
    expect(checkpoints).toHaveLength(1);
  });

  it("should resolve config with L0 defaults", async () => {
    await store.createSession("test-session-4", "unknown-model");
    const config = await configResolver.resolve("test-session-4");
    expect(config.effectiveWindow).toBe(200000); // L0 default
    expect(config.source.effectiveWindow).toBe("L0");
  });

  it("should resolve config with L2 model-specific overrides", async () => {
    await store.createSession("test-session-5", "deepseek-chat");
    const config = await configResolver.resolve("test-session-5");
    expect(config.effectiveWindow).toBe(1000000); // L2 override
    expect(config.source.effectiveWindow).toBe("L2");
  });

  it("should resolve config with L2 reasoner reserve", async () => {
    await store.createSession("test-session-6", "deepseek-reasoner");
    const config = await configResolver.resolve("test-session-6");
    expect(config.reasoningReserve).toBe(16384); // L2 reasoner override
  });

  it("should record and retrieve usage samples", async () => {
    await store.createSession("test-session-7", "deepseek-chat");

    await store.recordUsage("test-session-7", 1, 50000, 52000, "zh");
    await store.recordUsage("test-session-7", 2, 55000, 57000, "zh");

    const samples = await store.getRecentUsage("test-session-7", 10);
    expect(samples).toHaveLength(2);
    expect(samples[0]!.contentType).toBe("zh");
  });
});

