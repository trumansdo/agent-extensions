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

  it("纯绝对阈值（percent=0）也必须保持 monotonic 顺序", () => {
    const bad = {
      ...CONFIG,
      thresholds: {
        ...CONFIG.thresholds,
        compact: { absolute: 500_000, percent: 0 },
        clip: { absolute: 400_000, percent: 0 },
        rebase: { absolute: 400_000, percent: 0 },
        force: { absolute: 300_000, percent: 0 },
        reject: { absolute: 200_000, percent: 0 },
      },
    };
    const codes = checkConfigInvariants(bad as typeof CONFIG).map((x) => x.code);
    expect(codes).toContain("compact_ge_ceiling_absolute");
    expect(codes).toContain("ceiling_ge_force_absolute");
    expect(codes).toContain("force_ge_reject_absolute");
  });

  it("违规时抛错且带可定位的错误码", () => {
    const bad = { ...CONFIG, compaction: { ...CONFIG.compaction, minGrowth: 0 } };
    expect(() => assertConfigInvariants(bad as typeof CONFIG)).toThrow(/config_invariant.*min_growth_nonpositive/);
  });
});
