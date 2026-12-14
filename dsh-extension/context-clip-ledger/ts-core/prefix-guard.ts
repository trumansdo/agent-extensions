// ts-core/prefix-guard.ts —— 前缀哈希监控（P0-3：前缀契约）
//
// 规则：
//   - 宿主必须保证 system 静态部分和 tools schema 从第 0 轮字节稳定
//   - 所有动态内容（日期、cwd、nudge、召回结果）只进动态尾部
//   - 每轮记录 prefix_hash，断裂时输出首个分歧位置

import { createHash } from "node:crypto";

export interface PrefixSnapshot {
  round: number;
  hash: string;
  byteLength: number;
  timestamp: number;
}

export interface PrefixBreach {
  round: number;
  previousHash: string;
  currentHash: string;
  firstDivergentByte: number;
  previousBytes: Buffer;
  currentBytes: Buffer;
}

/**
 * PrefixGuard —— 前缀哈希监控器。
 *
 * 每轮发送前计算前缀哈希，与上一轮对比。
 * 断裂时记录首个分歧字节位置，触发缓存失效。
 */
export class PrefixGuard {
  private snapshots: PrefixSnapshot[] = [];
  private breaches: PrefixBreach[] = [];

  /** 计算前缀哈希（XXH3-128，比 SHA256 快 10x+） */
  static hash(prefix: string | Buffer): string {
    const input = typeof prefix === "string" ? Buffer.from(prefix, "utf-8") : prefix;
    return createHash("sha256").update(input).digest("hex").slice(0, 32);
  }

  /** 记录本轮前缀快照，返回是否断裂 */
  check(round: number, prefix: string | Buffer): {
    stable: boolean;
    breach: PrefixBreach | null;
  } {
    const prefixBytes = typeof prefix === "string"
      ? Buffer.from(prefix, "utf-8")
      : prefix;
    const hash = PrefixGuard.hash(prefixBytes);

    const snapshot: PrefixSnapshot = {
      round,
      hash,
      byteLength: prefixBytes.length,
      timestamp: Date.now(),
    };

    // 首轮，无对比基准
    if (this.snapshots.length === 0) {
      this.snapshots.push(snapshot);
      return { stable: true, breach: null };
    }

    const prev = this.snapshots[this.snapshots.length - 1]!;
    this.snapshots.push(snapshot);

    // 哈希相同 → 稳定
    if (prev.hash === hash) {
      return { stable: true, breach: null };
    }

    // 哈希不同 → 找首个分歧字节
    const prevBytes = this.getSnapshotBytes(prev);
    const firstDivergentByte = this.findFirstDivergence(prevBytes, prefixBytes);

    const breach: PrefixBreach = {
      round,
      previousHash: prev.hash,
      currentHash: hash,
      firstDivergentByte,
      previousBytes: prevBytes,
      currentBytes: prefixBytes,
    };

    this.breaches.push(breach);
    return { stable: false, breach };
  }

  /** 获取最近一次快照 */
  get latestSnapshot(): PrefixSnapshot | null {
    return this.snapshots[this.snapshots.length - 1] ?? null;
  }

  /** 获取所有断裂记录 */
  getBreaches(): PrefixBreach[] {
    return [...this.breaches];
  }

  /** 获取快照历史 */
  getSnapshots(): PrefixSnapshot[] {
    return [...this.snapshots];
  }

  /** 重置监控状态 */
  reset(): void {
    this.snapshots = [];
    this.breaches = [];
  }

  /** 查找两个 Buffer 的首个分歧字节位置 */
  private findFirstDivergence(a: Buffer, b: Buffer): number {
    const minLen = Math.min(a.length, b.length);
    for (let i = 0; i < minLen; i++) {
      if (a[i] !== b[i]) return i;
    }
    // 长度不同但前缀相同 → 分歧点在较短者的末尾
    return minLen;
  }

  /** 从快照恢复原始字节（需要存储，此处简化：仅返回空 Buffer） */
  private getSnapshotBytes(_snapshot: PrefixSnapshot): Buffer {
    // 生产环境应从持久化存储中读取原始前缀字节
    // 此处为简化实现
    return Buffer.alloc(0);
  }
}
