// __test__/message-normalizer.test.ts —— 消息标准化测试

import { describe, it, expect } from "vitest";
import { normalizeMessage, normalizeMessages } from "../ts-core/message-normalizer.ts";

describe("normalizeMessage", () => {
  it("should normalize simple text message", () => {
    const result = normalizeMessage({ role: "user", content: "hello" });
    expect(result.role).toBe("user");
    expect(result.content).toBe("hello");
  });

  it("should normalize Anthropic content array", () => {
    const result = normalizeMessage({
      role: "user",
      content: [
        { type: "text", text: "hello" },
        { type: "text", text: "world" },
      ],
    });
    expect(result.content).toBe("hello\nworld");
  });

  it("should normalize tool_use blocks", () => {
    const result = normalizeMessage({
      role: "assistant",
      content: [
        { type: "text", text: "Let me search" },
        { type: "tool_use", name: "search", id: "t1", input: {} },
      ],
    });
    expect(result.content).toContain("[tool_use: search]");
  });

  it("should normalize tool_calls (OpenAI format)", () => {
    const result = normalizeMessage({
      role: "assistant",
      content: "calling tool",
      tool_calls: [
        {
          id: "call_123",
          type: "function",
          function: { name: "search", arguments: '{"q":"test"}' },
        },
      ],
    });
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls![0]!.name).toBe("search");
    expect(result.toolCalls![0]!.arguments).toBe('{"q":"test"}');
  });

  it("should normalize tool_calls (PI/camelCase format)", () => {
    const result = normalizeMessage({
      role: "assistant",
      content: "calling tool",
      toolCalls: [
        {
          id: "call_456",
          name: "read_file",
          arguments: { path: "/tmp/test" },
        },
      ],
    });
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls![0]!.name).toBe("read_file");
  });

  it("should normalize tool result", () => {
    const result = normalizeMessage({
      role: "tool",
      tool_call_id: "call_123",
      content: "search results here",
    });
    expect(result.role).toBe("tool");
    expect(result.toolResult).toBeDefined();
    expect(result.toolResult!.toolCallId).toBe("call_123");
  });

  it("should handle missing role", () => {
    const result = normalizeMessage({ content: "no role" });
    expect(result.role).toBe("user");
  });

  it("should handle null/undefined content", () => {
    const result = normalizeMessage({ role: "user" });
    expect(result.content).toBe("");
  });
});

describe("normalizeMessages", () => {
  it("should normalize batch", () => {
    const results = normalizeMessages([
      { role: "system", content: "You are helpful" },
      { role: "user", content: "hello" },
    ]);
    expect(results).toHaveLength(2);
    expect(results[0]!.role).toBe("system");
    expect(results[1]!.role).toBe("user");
  });
});
