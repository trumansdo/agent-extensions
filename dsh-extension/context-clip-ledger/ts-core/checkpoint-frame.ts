// ts-core/checkpoint-frame.ts —— 剪报页替换正文的框定（模型可见）
//
// 这是模型真正读到的一页剪报。措辞必须是剪报语言：报纸、剪报册、桌上、档案馆。
// "compaction/checkpoint/ledger/epoch" 等审计词只出现在事件载荷、代码、规格与日志里。
//
// 页首的 `[剪报 ref]` 同时是持久化后重建活跃剪报页的锚点（state.ts 读它），
// 因此格式必须稳定；改格式时同步升级 sessionData 的 stateVersion。

export interface TextBlock {
  readonly type: "text";
  readonly text: string;
}

const SUMMARY_CLOSE_TAG = "</剪报页>";

/**
 * 把一页摘要框成模型可读的剪报页。
 * 引用（ref）紧跟在页首，正文保持模型/抽取器原文，不裁剪、不改写。
 */
export function frameCheckpointContent(
  ref: string,
  summaryBlocks: readonly TextBlock[],
): TextBlock[] {
  const header =
    `[剪报 ${ref}] 下面这页是从较早的报纸上剪下后贴进剪报册的接续记录，已经确认，` +
    `直接当作背景使用；不要复述、确认或解释这页。`;
  return [
    { type: "text", text: `${header}\n\n<剪报页>` },
    ...summaryBlocks,
    { type: "text", text: `${SUMMARY_CLOSE_TAG}\n\n<ctx ref="${ref}" />` },
  ];
}

/** 生成剪报页的纯文本表示（供日志/摘要检查用，不用于替换正文）。 */
export function renderCheckpointText(ref: string, summaryText: string): string {
  return frameCheckpointContent(ref, [{ type: "text", text: summaryText }])
    .map((block) => block.text)
    .join("");
}

