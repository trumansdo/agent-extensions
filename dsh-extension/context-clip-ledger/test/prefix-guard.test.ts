// __test__/prefix-guard.test.ts —— 前缀哈希监控测试

import { describe, it, expect } from "vitest";
import { PrefixGuard } from "../ts-core/prefix-guard.ts";

describe("PrefixGuard", () => {
  it("should return stable on first check", () => {
    const guard = new PrefixGuard();
    const { stable, breach } = guard.check(1, "system: you are helpful");
    expect(stable).toBe(true);
    expect(breach).toBeNull();
  });

  it("should return stable when prefix unchanged", () => {
    const guard = new PrefixGuard();
    guard.check(1, "system: you are helpful");
    const { stable, breach } = guard.check(2, "system: you are helpful");
    expect(stable).toBe(true);
    expect(breach).toBeNull();
  });

  it("should detect breach when prefix changes", () => {
    const guard = new PrefixGuard();
    guard.check(1, "system: you are helpful");
    const { stable, breach } = guard.check(2, "system: you are NOT helpful");
    expect(stable).toBe(false);
    expect(breach).not.toBeNull();
    expect(breach!.round).toBe(2);
    expect(breach!.firstDivergentByte).toBeGreaterThanOrEqual(0);
  });

  it("should track multiple snapshots", () => {
    const guard = new PrefixGuard();
    guard.check(1, "prefix-a");
    guard.check(2, "prefix-a");
    guard.check(3, "prefix-a");
    expect(guard.getSnapshots()).toHaveLength(3);
  });

  it("should track breaches", () => {
    const guard = new PrefixGuard();
    guard.check(1, "prefix-a");
    guard.check(2, "prefix-b");
    guard.check(3, "prefix-c");
    expect(guard.getBreaches()).toHaveLength(2);
  });

  it("should reset state", () => {
    const guard = new PrefixGuard();
    guard.check(1, "prefix-a");
    guard.check(2, "prefix-b");
    guard.reset();
    expect(guard.getSnapshots()).toHaveLength(0);
    expect(guard.getBreaches()).toHaveLength(0);
  });

  it("should return latest snapshot", () => {
    const guard = new PrefixGuard();
    guard.check(1, "prefix-a");
    guard.check(2, "prefix-b");
    const latest = guard.latestSnapshot;
    expect(latest).not.toBeNull();
    expect(latest!.round).toBe(2);
  });

  it("should hash consistently", () => {
    const hash1 = PrefixGuard.hash("hello world");
    const hash2 = PrefixGuard.hash("hello world");
    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(32); // SHA256 truncated to 32 hex chars
  });

  it("should produce different hashes for different inputs", () => {
    const hash1 = PrefixGuard.hash("hello world");
    const hash2 = PrefixGuard.hash("hello World");
    expect(hash1).not.toBe(hash2);
  });
});
