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
    expect(loaded.runtime.ratios).toEqual(CONFIG.ratios);
    expect(loaded.runtime.tokenizer).toEqual(CONFIG.tokenizer);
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
      compaction: { maxClipRounds: 5 },
    });
    expect(loaded.modelId).toBe("deepseek-flash");
    expect(loaded.contextWindow).toBe(200_000);
    expect(loaded.runtime.protection.recentRounds).toBe(2);
    expect(loaded.runtime.compaction.minGrowth).toBe(12_345);
    expect(loaded.runtime.compaction.maxClipRounds).toBe(5);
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
