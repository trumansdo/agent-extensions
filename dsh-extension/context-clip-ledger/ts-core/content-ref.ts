// ts-core/content-ref.ts —— 还原宿主的"内容溢出"占位
//
// 宿主会把超长工具输出落盘，消息正文只留一行：
//   [content_ref: C:\Users\...\clip_ledger.db_files\verify-clip-4\m2.txt]
//
// 账本必须把占位还原成真实文本，否则会犯两个错（都实测过）：
//   1) token 估算严重偏小：29 KB 的文件读取结果只被算成 ~20 token，
//      于是闸门很晚才触发、容量模型失真；
//   2) ctx_recall 只能还给模型一行磁盘路径，而不是内容 —— 归档等于丢了。
//
// 读取有硬上限并按 (path, mtime, 上限) 缓存，避免每轮重复读盘。

import { closeSync, openSync, readSync, statSync } from "node:fs";

const REF_PATTERN = /^\[content_ref:\s*(.+?)\]\s*$/;

/** 从占位正文里取出溢出文件路径；不是占位则返回 null。 */
export function extractContentRef(text: string): string | null {
  const m = REF_PATTERN.exec(text.trim());
  const ref = m?.[1]?.trim() ?? "";
  return ref.length > 0 ? ref : null;
}

interface CacheEntry {
  mtimeMs: number;
  maxBytes: number;
  text: string;
}

const cache = new Map<string, CacheEntry>();

/** 读溢出文件（有上限、有缓存）；读不到时抛错，由调用方决定降级。 */
export function readContentRef(ref: string, maxBytes = 262_144): string {
  const stat = statSync(ref);
  const hit = cache.get(ref);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.maxBytes === maxBytes) return hit.text;

  const size = Math.min(stat.size, maxBytes);
  const fd = openSync(ref, "r");
  try {
    const buf = Buffer.alloc(size);
    if (size > 0) readSync(fd, buf, 0, size, 0);
    const text = buf.toString("utf8");
    cache.set(ref, { mtimeMs: stat.mtimeMs, maxBytes, text });
    return text;
  } finally {
    closeSync(fd);
  }
}

/**
 * 把正文还原成真实内容。
 * - 正文是占位且文件可读 → 返回文件内容（超过 maxBytes 会截断并标注）
 * - 否则原样返回（保留占位，绝不因为读盘失败而丢消息）
 */
export function expandContentRef(
  text: string,
  contentRef?: string | null,
  maxBytes = 262_144,
): string {
  const ref = contentRef ?? extractContentRef(text);
  if (!ref) return text;
  try {
    const body = readContentRef(ref, maxBytes);
    const truncated = Buffer.byteLength(body, "utf8") >= maxBytes;
    return truncated ? body + "\n…（内容过长，已截断）" : body;
  } catch {
    return text;
  }
}

/** 清理缓存（测试/长会话用）。 */
export function clearContentRefCache(): void {
  cache.clear();
}
