import { describe, it, expect } from "vitest";
import { toolDefinitions, TOOL_NAMES } from "../ts-core/tool-definitions.ts";
import * as dshTools from "../ts-dsh/tools.ts";
import * as piTools from "../ts-pi/tools.ts";

describe("工具定义：单一来源", () => {
  it("6 个工具，名字稳定", () => {
    expect(TOOL_NAMES).toEqual([
      "ctx_clip",
      "ctx_compact",
      "ctx_rebase",
      "ctx_status",
      "ctx_index",
      "ctx_recall",
    ]);
  });

  it("DSH 与 PI 取到的是同一份定义（防止各自漂移）", () => {
    expect(JSON.stringify(dshTools.toolDefinitions())).toBe(
      JSON.stringify(piTools.toolDefinitions()),
    );
    expect(JSON.stringify(dshTools.toolDefinitions())).toBe(
      JSON.stringify(toolDefinitions()),
    );
  });

  it("每个定义都有 name/description/parameters；压缩类工具指向系统提示", () => {
    const requiresConcept = new Set(["ctx_clip", "ctx_compact", "ctx_rebase"]);
    for (const t of toolDefinitions()) {
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.description.length).toBeGreaterThan(0);
      expect(t.parameters).toBeTypeOf("object");
      if (requiresConcept.has(t.name)) {
        expect(t.description).toContain("ContextClipLedger");
      }
    }
  });

  it("定义是纯函数：多次调用字节一致", () => {
    expect(JSON.stringify(toolDefinitions())).toBe(JSON.stringify(toolDefinitions()));
  });
});
