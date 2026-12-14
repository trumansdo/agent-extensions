// ts-core/ref-allocator.ts —— ref 分配器（P0-1：ref 由插件分配，模型不生成哈希）
//
// 规则：
//   - 消息 ref：m{N}，N 为 seq 计数器，无上限，无零填充
//   - 检查点 ref：c{N}，N 为独立计数器，无上限，无零填充
//   - 两条路径（compact/clip/rebase/force）共享同一 c{N} 命名空间
//   - 模型只能引用索引中已出现的 ref，不能生成或猜测

export class RefAllocator {
  private seqCounter = 0;
  private checkpointCounter = 0;

  /** 分配消息 ref（m1, m2, m3...） */
  allocMessageRef(): string {
    this.seqCounter += 1;
    return `m${this.seqCounter}`;
  }

  /** 分配检查点 ref（c1, c2, c3...） */
  allocCheckpointRef(): string {
    this.checkpointCounter += 1;
    return `c${this.checkpointCounter}`;
  }

  /** 获取当前 seq 计数（不递增） */
  get currentSeq(): number {
    return this.seqCounter;
  }

  /** 获取当前检查点计数（不递增） */
  get currentCheckpoint(): number {
    return this.checkpointCounter;
  }

  /** 从持久化状态恢复计数器 */
  restore(seqCounter: number, checkpointCounter: number): void {
    this.seqCounter = Math.max(this.seqCounter, seqCounter);
    this.checkpointCounter = Math.max(this.checkpointCounter, checkpointCounter);
  }

  /** 校验 ref 格式是否合法 */
  static isValidRef(refId: string): boolean {
    return /^[mc]\d+$/.test(refId);
  }

  /** 校验 ref 是否为消息 ref */
  static isMessageRef(refId: string): boolean {
    return /^m\d+$/.test(refId);
  }

  /** 校验 ref 是否为检查点 ref */
  static isCheckpointRef(refId: string): boolean {
    return /^c\d+$/.test(refId);
  }

  /** 从 ref 中提取序号 */
  static extractSeq(refId: string): number | null {
    const match = refId.match(/^[mc](\d+)$/);
    return match ? parseInt(match[1]!, 10) : null;
  }
}
