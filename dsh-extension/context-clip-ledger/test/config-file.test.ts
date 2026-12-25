import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parse, stringify } from "yaml";
import { CONFIG } from "../ts-core/config.ts";
import { resolveGatePolicy } from "../ts-core/gate.ts";
import { loadClipLedgerConfig } from "../ts-dsh/config-file.ts";

describe("独立 config.yml 加载与覆盖优先级", () => {
  it("默认读取包内 config.yml，并与内置 CONFIG 默认值一致", () => {
    const loaded = loadClipLedgerConfig();
    expect(loaded.configFile).toMatch(/config\.yml$/);
    expect(loaded.modelId).toBe("deepseek-chat");
    expect(loaded.contextWindow).toBeNull();
    expect(loaded.runtime.thresholds.compact).toEqual(CONFIG.thresholds.compact);
    expect(loaded.runtime.thresholds.clip).toEqual(CONFIG.thresholds.clip);
    expect(loaded.runtime.thresholds.rebase).toEqual(CONFIG.thresholds.rebase);
    expect(loaded.runtime.thresholds.force).toEqual(CONFIG.thresholds.force);
    expect(loaded.runtime.thresholds.reject).toEqual(CONFIG.thresholds.reject);
    expect(loaded.runtime.protection).toEqual(CONFIG.protection);
    expect(loaded.runtime.compaction).toEqual(CONFIG.compaction);
    expect(loaded.runtime.compaction.preserveBaseMarkOnRebase).toBe(false);
    expect(loaded.runtime.ratios).toEqual(CONFIG.ratios);
    expect(loaded.runtime.tokenizer).toEqual(CONFIG.tokenizer);
    expect(loaded.runtime.boundary).toEqual(CONFIG.boundary);
    expect(resolveGatePolicy(1_000_000, loaded.runtime)).toMatchObject({
      compactAt: 400_000,
      ceiling: 700_000,
      forceAt: 850_000,
      rejectAt: 950_000,
      baseMark: 200_000,
      minGrowth: 30_000,
    });
  });

  it("Cordis profile config 覆盖 config.yml，且新旧字段都生效", () => {
    const loaded = loadClipLedgerConfig({
      modelId: "deepseek-flash",
      contextWindow: 200_000,
      protectedRounds: 2,
      minGrowthTokens: 12_345,
      thresholds: { compact: { percent: 30, absolute: 0 } },
      compaction: { maxClipRounds: 5, preserveBaseMarkOnRebase: true },
    });
    expect(loaded.modelId).toBe("deepseek-flash");
    expect(loaded.contextWindow).toBe(200_000);
    expect(loaded.runtime.protection.recentRounds).toBe(2);
    expect(loaded.runtime.compaction.minGrowth).toBe(12_345);
    expect(loaded.runtime.compaction.maxClipRounds).toBe(5);
    expect(loaded.runtime.compaction.preserveBaseMarkOnRebase).toBe(true);
    expect(resolveGatePolicy(1_000_000, loaded.runtime).compactAt).toBe(300_000);
  });

  it("环境变量 CLIP_LEDGER_* 优先级最高，且 *_TOKENS 生效", () => {
    const keys = [
      "CLIP_LEDGER_COMPACT_TOKENS",
      "CLIP_LEDGER_COMPACT_PERCENT",
      "CLIP_LEDGER_MIN_GROWTH",
      "CLIP_LEDGER_PROTECTED_ROUNDS",
    ];
    const previous = new Map(keys.map((key) => [key, process.env[key]]));
    try {
      process.env.CLIP_LEDGER_COMPACT_TOKENS = "123456";
      process.env.CLIP_LEDGER_MIN_GROWTH = "777";
      process.env.CLIP_LEDGER_PROTECTED_ROUNDS = "1";
      const loaded = loadClipLedgerConfig({
        thresholds: { compact: { percent: 50, absolute: 0 } },
      });
      expect(resolveGatePolicy(1_000_000, loaded.runtime).compactAt).toBe(123456);
      expect(loaded.runtime.compaction.minGrowth).toBe(777);
      expect(loaded.runtime.protection.recentRounds).toBe(1);

      process.env.CLIP_LEDGER_COMPACT_PERCENT = "25";
      const loaded2 = loadClipLedgerConfig();
      expect(resolveGatePolicy(1_000_000, loaded2.runtime).compactAt).toBe(250000);
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("边界模型兜底可配置、可被环境变量关闭", () => {
    const previous = process.env.CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK;
    try {
      const nested = loadClipLedgerConfig({ boundary: { modelFallback: false } });
      expect(nested.runtime.boundary.modelFallback).toBe(false);
      const flat = loadClipLedgerConfig({ modelFallback: false });
      expect(flat.runtime.boundary.modelFallback).toBe(false);

      process.env.CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK = "0";
      const off = loadClipLedgerConfig({ boundary: { modelFallback: true } });
      expect(off.runtime.boundary.modelFallback).toBe(false);

      process.env.CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK = "1";
      const on = loadClipLedgerConfig({ modelFallback: false });
      expect(on.runtime.boundary.modelFallback).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK;
      else process.env.CLIP_LEDGER_BOUNDARY_MODEL_FALLBACK = previous;
    }
  });

  it("configFile 可指向外部 YAML，并拒绝非法/缺失配置", () => {
    const dir = mkdtempSync(join(tmpdir(), "clip-ledger-config-"));
    try {
      const raw = parse(readFileSync(join(process.cwd(), "config.yml"), "utf8")) as {
        modelId: string;
        compaction: Record<string, unknown>;
      };
      const custom = {
        ...raw,
        modelId: "custom-model",
        compaction: { ...raw.compaction, minGrowth: 4321 },
      };
      const customPath = join(dir, "custom.yml");
      writeFileSync(customPath, stringify(custom), "utf8");
      const loaded = loadClipLedgerConfig({ configFile: customPath });
      expect(loaded.modelId).toBe("custom-model");
      expect(loaded.runtime.compaction.minGrowth).toBe(4321);
      expect(loaded.configFile).toBe(customPath);

      const badPath = join(dir, "bad.yml");
      writeFileSync(
        badPath,
        stringify({ ...custom, compaction: { ...custom.compaction, baseMark: 0.9 } }),
        "utf8",
      );
      expect(() => loadClipLedgerConfig({ configFile: badPath })).toThrow(
        /config_invariant|base_mark_ge_compact/,
      );
      expect(() => loadClipLedgerConfig({ configFile: join(dir, "missing.yml") })).toThrow(
        /config_file_read_failed/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("按 modelId 覆盖共用配置", () => {
  it("config.yml 的 models 可用 modelId 或 provider/modelId 覆盖", () => {
    const dir = mkdtempSync(join(tmpdir(), "clip-ledger-modelcfg-"));
    try {
      const raw = parse(readFileSync(join(process.cwd(), "config.yml"), "utf8")) as Record<string, unknown>;
      const file = join(dir, "models.yml");
      writeFileSync(
        file,
        stringify({
          ...raw,
          models: {
            "deepseek-flash": {
              contextWindow: 1_048_576,
              thresholds: { compact: { percent: 30, absolute: 0 } },
              protection: { reasoningReserve: 2_048 },
              compaction: { minGrowth: 1_234 },
              ratios: { compact: 4 },
            },
            "deepseek-official/deepseek-v4-pro": {
              contextWindow: 200_000,
              thresholds: { compact: { percent: 0, absolute: 50_000 } },
            },
          },
        }),
        "utf8",
      );
      const loaded = loadClipLedgerConfig({ configFile: file });
      const flash = loaded.resolveForModel("deepseek-flash", "deepseek-official");
      expect(flash.modelKey).toBe("deepseek-flash");
      expect(flash.contextWindow).toBe(1_048_576);
      expect(flash.runtime.thresholds.compact).toEqual({ percent: 30, absolute: 0 });
      expect(flash.runtime.protection.reasoningReserve).toBe(2_048);
      expect(flash.runtime.compaction.minGrowth).toBe(1_234);
      expect(flash.runtime.ratios.compact).toBe(4);

      const shared = loaded.resolveForModel("deepseek-chat", "deepseek-official");
      expect(shared.modelKey).toBeNull();
      expect(shared.contextWindow).toBeNull();
      expect(shared.runtime.thresholds.compact).toEqual({ percent: 40, absolute: 400_000 });
      expect(shared.runtime.compaction.minGrowth).toBe(30_000);

      const pro = loaded.resolveForModel("deepseek-v4-pro", "deepseek-official");
      expect(pro.modelKey).toBe("deepseek-official/deepseek-v4-pro");
      expect(pro.contextWindow).toBe(200_000);
      expect(resolveGatePolicy(1_000_000, pro.runtime).compactAt).toBe(50_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("优先级：环境变量 > Cordis models > Cordis 全局 > config.yml models > 共用", () => {
    const dir = mkdtempSync(join(tmpdir(), "clip-ledger-modelprec-"));
    const previous = process.env.CLIP_LEDGER_COMPACT_PERCENT;
    try {
      const raw = parse(readFileSync(join(process.cwd(), "config.yml"), "utf8")) as Record<string, unknown>;
      const file = join(dir, "models.yml");
      writeFileSync(
        file,
        stringify({
          ...raw,
          models: {
            "deepseek-flash": {
              thresholds: { compact: { percent: 30, absolute: 0 } },
              compaction: { minGrowth: 1_234 },
            },
          },
        }),
        "utf8",
      );

      const globalOverride = loadClipLedgerConfig({
        configFile: file,
        thresholds: { compact: { percent: 25, absolute: 0 } },
        minGrowthTokens: 888,
      });
      const flashGlobal = globalOverride.resolveForModel("deepseek-flash");
      expect(flashGlobal.runtime.thresholds.compact.percent).toBe(25);
      expect(flashGlobal.runtime.compaction.minGrowth).toBe(888);

      const modelOverride = loadClipLedgerConfig({
        configFile: file,
        minGrowthTokens: 888,
        models: { "deepseek-flash": { compaction: { minGrowth: 555 } } },
      });
      expect(modelOverride.resolveForModel("deepseek-flash").runtime.compaction.minGrowth).toBe(555);

      process.env.CLIP_LEDGER_COMPACT_PERCENT = "35";
      const envOverride = loadClipLedgerConfig({ configFile: file });
      expect(envOverride.resolveForModel("deepseek-flash").runtime.thresholds.compact.percent).toBe(35);
    } finally {
      if (previous === undefined) delete process.env.CLIP_LEDGER_COMPACT_PERCENT;
      else process.env.CLIP_LEDGER_COMPACT_PERCENT = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
