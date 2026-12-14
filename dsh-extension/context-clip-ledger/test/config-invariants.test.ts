import { describe, it, expect } from "vitest";
import { CONFIG, checkConfigInvariants, assertConfigInvariants } from "../ts-core/config.ts";

describe("CONFIG 参数不变量（规格 §8）", () => {
  it("默认配置自洽", () => {
    expect(checkConfigInvariants(CONFIG)).toEqual([]);
    expect(() => assertConfigInvariants()).not.toThrow();
  });

  it("baseMark 必须小于 compactAt", () => {
    const bad = {
      ...CONFIG,
      compaction: { ...CONFIG.compaction, baseMark: 0.5 },
    };
    const v = checkConfigInvariants(bad as typeof CONFIG);
    expect(v.map((x) => x.code)).toContain("base_mark_ge_compact");
  });

  it("compactAt 必须小于 ceiling", () => {
    const bad = {
      ...CONFIG,
      thresholds: { ...CONFIG.thresholds, compact: { absolute: 800_000, percent: 80 } },
    };
    const v = checkConfigInvariants(bad as typeof CONFIG);
    expect(v.map((x) => x.code)).toContain("compact_ge_ceiling");
  });

  it("压缩力度必须 compact < clip < rebase", () => {
    const bad = { ...CONFIG, ratios: { ...CONFIG.ratios, clip: 2 } };
    const v = checkConfigInvariants(bad as typeof CONFIG);
    expect(v.map((x) => x.code)).toContain("compact_ratio_ge_clip");
  });

  it("违规时抛错且带可定位的错误码", () => {
    const bad = { ...CONFIG, compaction: { ...CONFIG.compaction, minGrowth: 0 } };
    expect(() => assertConfigInvariants(bad as typeof CONFIG)).toThrow(/config_invariant.*min_growth_nonpositive/);
  });
});
