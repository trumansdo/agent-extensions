import { describe, expect, it } from "vitest";
import {
  frameCheckpointContent,
  renderCheckpointText,
} from "../ts-core/checkpoint-frame.ts";
import { parseCheckpointRefFromText } from "../ts-core/surface-plan.ts";

describe("剪报页框定（模型可见）", () => {
  it("页首带 [剪报 ref]，正文原样保留、不截断", () => {
    const longSummary = "关键事实：".repeat(2000);
    const blocks = frameCheckpointContent("c17", [{ type: "text", text: longSummary }]);
    const text = blocks.map((block) => block.text).join("");
    expect(text.startsWith("[剪报 c17]")).toBe(true);
    expect(text).toContain(longSummary);
    expect(text).toContain("<ctx ref=\"c17\" />");
    expect(parseCheckpointRefFromText(text)).toBe("c17");
  });

  it("模型可见框定只用剪报语言，不泄漏账本/协议词", () => {
    const text = renderCheckpointText("R2-2", "接续摘要");
    expect(text).not.toMatch(/账本|checkpoint|compaction|epoch|ledger/i);
    expect(text).toContain("剪报 R2-2");
    expect(parseCheckpointRefFromText(text)).toBe("R2-2");
  });

  it("不同 ref 的框定都稳定可解析", () => {
    for (const ref of ["c25", "seg30", "R2", "R2-2", "fc42"]) {
      const text = renderCheckpointText(ref, "页内容");
      expect(parseCheckpointRefFromText(text)).toBe(ref);
    }
  });
});
