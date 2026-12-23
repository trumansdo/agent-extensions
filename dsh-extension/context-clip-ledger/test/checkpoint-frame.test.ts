import { describe, expect, it } from "vitest";
import {
  frameCheckpointContent,
  renderCheckpointText,
} from "../ts-core/checkpoint-frame.ts";
import { parseCheckpointRefFromText } from "../ts-core/surface-plan.ts";

describe("剪报页框定（模型可见）", () => {
  it("每个 text block 都带 <ctx ref>，不再写 [剪报 ref] 页首标记", () => {
    const longSummary = "关键事实：".repeat(2000);
    const blocks = frameCheckpointContent("c17", [
      { type: "text", text: longSummary },
      { type: "text", text: "第二段正文" },
    ]);
    expect(blocks).toHaveLength(4);
    for (const block of blocks) {
      expect(block.text).toContain('<ctx ref="c17" />');
      expect(block.text).not.toContain("[剪报");
    }
    const text = blocks.map((block) => block.text).join("\n");
    expect(text).toContain(longSummary);
    expect(text).toContain("第二段正文");
    expect(parseCheckpointRefFromText(text)).toBe("c17");
  });

  it("模型可见框定只用剪报语言，不泄漏账本/协议词", () => {
    const text = renderCheckpointText("R2-2", "接续摘要");
    expect(text).not.toMatch(/账本|checkpoint|compaction|epoch|ledger/i);
    expect(text).not.toContain("[剪报");
    expect(text).toContain('<ctx ref="R2-2" />');
    expect(parseCheckpointRefFromText(text)).toBe("R2-2");
  });

  it("不同 ref 的框定都稳定可解析", () => {
    for (const ref of ["c25", "seg30", "R2", "R2-2", "fc42"]) {
      const blocks = frameCheckpointContent(ref, [{ type: "text", text: "页内容" }]);
      for (const block of blocks) {
        expect(block.text).toContain(`<ctx ref="${ref}" />`);
      }
      expect(parseCheckpointRefFromText(renderCheckpointText(ref, "页内容"))).toBe(ref);
    }
  });
});