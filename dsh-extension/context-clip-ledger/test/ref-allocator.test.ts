// __test__/ref-allocator.test.ts —— ref 分配器测试

import { describe, it, expect } from "vitest";
import { RefAllocator } from "../ts-core/ref-allocator.ts";

describe("RefAllocator", () => {
  it("should allocate message refs sequentially", () => {
    const allocator = new RefAllocator();
    expect(allocator.allocMessageRef()).toBe("m1");
    expect(allocator.allocMessageRef()).toBe("m2");
    expect(allocator.allocMessageRef()).toBe("m3");
    expect(allocator.currentSeq).toBe(3);
  });

  it("should allocate checkpoint refs sequentially", () => {
    const allocator = new RefAllocator();
    expect(allocator.allocCheckpointRef()).toBe("c1");
    expect(allocator.allocCheckpointRef()).toBe("c2");
    expect(allocator.currentCheckpoint).toBe(2);
  });

  it("should use independent counters for messages and checkpoints", () => {
    const allocator = new RefAllocator();
    expect(allocator.allocMessageRef()).toBe("m1");
    expect(allocator.allocCheckpointRef()).toBe("c1");
    expect(allocator.allocMessageRef()).toBe("m2");
    expect(allocator.allocCheckpointRef()).toBe("c2");
    expect(allocator.currentSeq).toBe(2);
    expect(allocator.currentCheckpoint).toBe(2);
  });

  it("should restore counters from persisted state", () => {
    const allocator = new RefAllocator();
    allocator.restore(100, 50);
    expect(allocator.allocMessageRef()).toBe("m101");
    expect(allocator.allocCheckpointRef()).toBe("c51");
  });

  it("should not decrease counters on restore", () => {
    const allocator = new RefAllocator();
    allocator.allocMessageRef(); // m1
    allocator.allocMessageRef(); // m2
    allocator.restore(1, 0); // 不应回退
    expect(allocator.allocMessageRef()).toBe("m3");
  });

  it("should validate ref format", () => {
    expect(RefAllocator.isValidRef("m1")).toBe(true);
    expect(RefAllocator.isValidRef("c999")).toBe(true);
    expect(RefAllocator.isValidRef("m1234567890")).toBe(true);
    expect(RefAllocator.isValidRef("x1")).toBe(false);
    expect(RefAllocator.isValidRef("m")).toBe(false);
    expect(RefAllocator.isValidRef("")).toBe(false);
  });

  it("should distinguish message and checkpoint refs", () => {
    expect(RefAllocator.isMessageRef("m1")).toBe(true);
    expect(RefAllocator.isMessageRef("c1")).toBe(false);
    expect(RefAllocator.isCheckpointRef("c1")).toBe(true);
    expect(RefAllocator.isCheckpointRef("m1")).toBe(false);
  });

  it("should extract sequence numbers", () => {
    expect(RefAllocator.extractSeq("m42")).toBe(42);
    expect(RefAllocator.extractSeq("c100")).toBe(100);
    expect(RefAllocator.extractSeq("invalid")).toBeNull();
  });

  it("should handle large numbers (infinite ref)", () => {
    const allocator = new RefAllocator();
    allocator.restore(999999999, 0);
    expect(allocator.allocMessageRef()).toBe("m1000000000");
    // 无零填充，无上限
  });
});
