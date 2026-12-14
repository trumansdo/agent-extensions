// test/content-ref.test.ts —— 宿主溢出占位必须还原成真实文本
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expandContentRef, extractContentRef, clearContentRefCache } from "../ts-core/content-ref.ts";

let dir = "";
beforeEach(async () => {
  clearContentRefCache();
  dir = await mkdtemp(join(tmpdir(), "ccl-ref-"));
});
afterEach(async () => {
  clearContentRefCache();
  await rm(dir, { recursive: true, force: true });
});

describe("content_ref（宿主溢出占位）", () => {
  it("识别占位并取出路径", () => {
    expect(extractContentRef("[content_ref: C:\\tmp\\m2.txt]")).toBe("C:\\tmp\\m2.txt");
    expect(extractContentRef("  [content_ref: /tmp/a/b.txt]  ")).toBe("/tmp/a/b.txt");
    expect(extractContentRef("普通消息")).toBeNull();
    expect(extractContentRef("[content_ref: ]")).toBeNull();
  });

  it("占位 → 真实内容（token 估算和 recall 才有意义）", async () => {
    const file = join(dir, "m2.txt");
    const body = "第一行\n第二行\n".repeat(50);
    await writeFile(file, body, "utf8");
    const placeholder = `[content_ref: ${file}]`;

    const expanded = expandContentRef(placeholder);
    expect(expanded).toBe(body);
    expect(expanded.length).toBeGreaterThan(300);
  });

  it("优先用显式 content_ref 列，正文不是占位也能还原", async () => {
    const file = join(dir, "m4.txt");
    await writeFile(file, "真实内容", "utf8");
    expect(expandContentRef("……", file)).toBe("真实内容");
  });

  it("文件不存在 → 原样保留占位，绝不丢消息", () => {
    const placeholder = "[content_ref: C:\\not\\exists\\m9.txt]";
    expect(expandContentRef(placeholder)).toBe(placeholder);
  });

  it("超过上限时截断并标注，避免单条消息吃光内存", async () => {
    const file = join(dir, "big.txt");
    await writeFile(file, "x".repeat(5000), "utf8");
    const out = expandContentRef(`[content_ref: ${file}]`, null, 1000);
    expect(out.startsWith("x".repeat(1000))).toBe(true);
    expect(out).toContain("已截断");
  });

  it("普通消息不受影响", () => {
    expect(expandContentRef("你好")).toBe("你好");
  });
});
