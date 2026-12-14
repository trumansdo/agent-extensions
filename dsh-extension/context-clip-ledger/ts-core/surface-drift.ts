// ts-core/surface-drift.ts —— 账本消息数 vs 宿主 surface 节点数的一致性检查
//
// 压缩要把"插件序号 m{N}"映射成"宿主 SessionSeq"。这个映射目前是按下标近似的，
// 一旦宿主那边少了/多了消息（它自己压缩过、ingest 漏了、会话被裁剪），
// 下标就会指向错误的消息 —— 我们必须先发现，而不是照压。
export interface DriftReport {
  /** 账本里有、宿主 surface 上没有的消息数（>0 表示宿主丢过历史） */
  phantom: number;
  /** 宿主 surface 上有、账本里没有的消息数（>0 表示 ingest 漏过） */
  missing: number;
  /** 是否不一致（超过容忍度） */
  drift: boolean;
  /** 容忍度：允许 ±1 的时序抖动（当前 user 消息可能尚未落账） */
  tolerance: number;
}

export function detectSurfaceDrift(
  ledgerMessages: number,
  surfaceNodes: number,
  tolerance = 1,
): DriftReport {
  // surface 节点包含 system prompt，账本不含
  const surfaceMessages = Math.max(0, surfaceNodes - 1);
  const phantom = Math.max(0, ledgerMessages - surfaceMessages);
  const missing = Math.max(0, surfaceMessages - ledgerMessages);
  return {
    phantom,
    missing,
    drift: phantom > tolerance || missing > tolerance,
    tolerance,
  };
}
