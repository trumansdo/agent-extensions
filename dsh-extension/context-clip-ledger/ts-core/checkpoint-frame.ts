// ts-core/checkpoint-frame.ts —— 剪报页替换正文的框定（模型可见）
//
// 这是模型真正读到的一页剪报。措辞必须是剪报语言：报纸、剪报册、桌上、档案馆。
// "compaction/checkpoint/ledger/epoch" 等审计词只出现在事件载荷、代码、规格与日志里。
//
// 剪报页 ref 的唯一来源是 `<ctx ref="..." />` 标签；每个 text block 都必须带。
// 不使用事件 JSON 的 seq 兜底，也不写页首标记作为 ref 锚点。

export interface TextBlock {
  readonly type: "text";
  readonly text: string;
}

const SUMMARY_CLOSE_TAG = "</剪报页>";

function appendCtx(text: string, ref: string): string {
  const tag = `<ctx ref="${ref}" />`;
  if (text.includes(tag)) return text;
  const withBreak = text.endsWith("\n") ? text : `${text}\n`;
  return `${withBreak}${tag}\n`;
}

/**
 * 把一页摘要框成模型可读的剪报页。
 * 每个返回的 text block 都带 `<ctx ref="..." />`，任意分段都能被识别为所属剪报页。
 */
export function frameCheckpointContent(
  ref: string,
  summaryBlocks: readonly TextBlock[],
): TextBlock[] {
  const header =
    `下面这页是从较早的报纸上剪下后贴进剪报册的接续记录，已经确认，` +
    `直接当作背景使用；不要复述、确认或解释这页。`;
  return [
    { type: "text", text: appendCtx(`${header}\n\n<剪报页>`, ref) },
    ...summaryBlocks.map((block) => ({ ...block, text: appendCtx(block.text, ref) })),
    { type: "text", text: appendCtx(SUMMARY_CLOSE_TAG, ref) },
  ];
}

/** 生成剪报页的纯文本表示（供日志/摘要检查用，不用于替换正文）。 */
export function renderCheckpointText(ref: string, summaryText: string): string {
  return frameCheckpointContent(ref, [{ type: "text", text: summaryText }])
    .map((block) => block.text)
    .join("\n");
}