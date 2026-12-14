// __test__/logger.test.ts —— Logger 模块测试

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Logger, resetLogger, getLogger } from "../ts-core/logger.ts";
import { readFile, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

const TEST_DIR = join(tmpdir(), `clip-ledger-logger-test-${randomUUID()}`);

describe("Logger", () => {
  beforeEach(async () => {
    resetLogger();
    await mkdir(TEST_DIR, { recursive: true });
  });

  afterEach(async () => {
    resetLogger();
    await rm(TEST_DIR, { recursive: true, force: true });
  });

  it("应创建日志目录", async () => {
    const logDir = join(TEST_DIR, "logs");
    const logger = new Logger({ logDir, level: "DEBUG" });
    await logger.waitReady();

    // 写一条日志触发文件创建
    logger.info("Test", "hello");
    // 等待异步写入
    await new Promise((r) => setTimeout(r, 100));

    const today = new Date().toISOString().slice(0, 10);
    const logFile = join(logDir, `context-clip-ledger-${today}.log`);
    const content = await readFile(logFile, "utf-8");
    expect(content).toContain("[INFO] [Test] hello");
  });

  it("应按级别过滤日志", async () => {
    const logDir = join(TEST_DIR, "logs2");
    const logger = new Logger({ logDir, level: "WARN" });
    await logger.waitReady();

    logger.debug("Test", "debug msg");
    logger.info("Test", "info msg");
    logger.warn("Test", "warn msg");
    logger.error("Test", "error msg");

    await new Promise((r) => setTimeout(r, 100));

    const today = new Date().toISOString().slice(0, 10);
    const logFile = join(logDir, `context-clip-ledger-${today}.log`);
    const content = await readFile(logFile, "utf-8");

    expect(content).not.toContain("debug msg");
    expect(content).not.toContain("info msg");
    expect(content).toContain("warn msg");
    expect(content).toContain("error msg");
  });

  it("应包含时间戳和模块名", async () => {
    const logDir = join(TEST_DIR, "logs3");
    const logger = new Logger({ logDir, level: "DEBUG" });
    await logger.waitReady();

    logger.info("Orchestrator", "test message", { key: "value" });

    await new Promise((r) => setTimeout(r, 100));

    const today = new Date().toISOString().slice(0, 10);
    const logFile = join(logDir, `context-clip-ledger-${today}.log`);
    const content = await readFile(logFile, "utf-8");

    expect(content).toMatch(/\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\]/);
    expect(content).toContain("[INFO] [Orchestrator] test message");
    expect(content).toContain('"key":"value"');
  });

  it("getLogger 应返回单例", () => {
    resetLogger();
    const a = getLogger({ logDir: TEST_DIR });
    const b = getLogger();
    expect(a).toBe(b);
  });

  it("应支持自定义前缀", async () => {
    const logDir = join(TEST_DIR, "logs4");
    const logger = new Logger({ logDir, level: "DEBUG", prefix: "my-plugin" });
    await logger.waitReady();

    logger.info("Test", "custom prefix");

    await new Promise((r) => setTimeout(r, 100));

    const today = new Date().toISOString().slice(0, 10);
    const logFile = join(logDir, `my-plugin-${today}.log`);
    const content = await readFile(logFile, "utf-8");
    expect(content).toContain("custom prefix");
  });
});
