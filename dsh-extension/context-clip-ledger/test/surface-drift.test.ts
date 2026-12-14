// test/surface-drift.test.ts —— 账本与宿主 surface 的一致性检查
import { describe, it, expect } from "vitest";
import { detectSurfaceDrift } from "../ts-core/surface-drift.ts";

describe("surface drift（m{N} ↔ SessionSeq 映射的前提）", () => {
  it("数量一致（扣掉 system 节点）→ 不漂移", () => {
    const r = detectSurfaceDrift(10, 11);
    expect(r.phantom).toBe(0);
    expect(r.missing).toBe(0);
    expect(r.drift).toBe(false);
  });

  it("容忍 1 条时序抖动（当前 user 可能还没落账）", () => {
    expect(detectSurfaceDrift(10, 10).drift).toBe(false);
    expect(detectSurfaceDrift(10, 12).drift).toBe(false);
  });

  it("宿主丢过历史（账本多出 >1 条）→ 漂移，且报出多出多少", () => {
    const r = detectSurfaceDrift(20, 11);
    expect(r.drift).toBe(true);
    expect(r.phantom).toBe(10);
  });

  it("ingest 漏过消息（surface 多出 >1 条）→ 漂移", () => {
    const r = detectSurfaceDrift(5, 11);
    expect(r.drift).toBe(true);
    expect(r.missing).toBe(5);
  });

  it("surface 只有 system 节点时不会算成负数", () => {
    const r = detectSurfaceDrift(0, 1);
    expect(r.phantom).toBe(0);
    expect(r.missing).toBe(0);
  });
});
