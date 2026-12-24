import { describe, it, expect } from "vitest";
import { toolDefinitions, TOOL_NAMES } from "../ts-core/tool-definitions.ts";
import { buildDshTools } from "../ts-dsh/tools.ts";
import * as piTools from "../ts-pi/tools.ts";

function obj(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("expected object");
  }
  return value as Record<string, unknown>;
}

describe("工具定义：单一来源与真实 schema 形状", () => {
  it("4 个工具，名字稳定（常规剪报自动执行，不再向模型暴露写摘要工具）", () => {
    expect(TOOL_NAMES).toEqual([
      "ctx_rebase",
      "ctx_status",
      "ctx_index",
      "ctx_recall",
    ]);
    expect(TOOL_NAMES).not.toContain("ctx_clip");
    expect(TOOL_NAMES).not.toContain("ctx_compact");
  });

  it("PI 直接复用同一函数；DSH 适配器不改变 schema/描述", () => {
    expect(piTools.toolDefinitions).toBe(toolDefinitions);
    const dsh = buildDshTools({
      executeTool: async () => ({ status: "ok" }),
    });
    expect(
      dsh.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      })),
    ).toEqual(toolDefinitions());
    for (const tool of dsh) {
      expect(tool.output.schema).toEqual({ type: "object" });
      expect(typeof tool.output.render).toBe("function");
    }
  });

  it("每个工具的参数 schema 与必填项正确", () => {
    const byName = new Map(toolDefinitions().map((tool) => [tool.name, tool]));

    const rebase = obj(byName.get("ctx_rebase")!.parameters);
    const segments = obj(obj(rebase.properties).segments);
    const item = obj(segments.items);
    expect(item.required).toEqual(["range", "summary"]);
    const range = obj(obj(item.properties).range);
    expect(range.required).toEqual(["start"]);
    expect(JSON.stringify(obj(range.properties).end)).toContain("省略");

    const index = obj(byName.get("ctx_index")!.parameters);
    expect(index.required).toEqual(["query"]);

    const recall = obj(byName.get("ctx_recall")!.parameters);
    expect(recall.required).toEqual(["refs"]);
    expect(obj(obj(recall.properties).max_tokens).type).toBe("number");

    const status = obj(byName.get("ctx_status")!.parameters);
    expect(status.type).toBe("object");
    expect(obj(status.properties ?? {})).toEqual({});
  });

  it("ctx_rebase 是边界兜底工具，描述明确只在插件提示时调用", () => {
    const tool = toolDefinitions().find((item) => item.name === "ctx_rebase")!;
    expect(tool.description).toContain("最后重编");
    expect(tool.description).toContain("只在压缩上限");
    expect(tool.description).toContain("不能自己发起");
    expect(tool.description.length).toBeGreaterThan(20);
  });
});