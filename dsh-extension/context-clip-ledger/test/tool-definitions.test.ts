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

    const clip = obj(byName.get("ctx_clip")!.parameters);
    expect(clip.type).toBe("object");
    const clipSegments = obj(obj(clip.properties).segments);
    expect(clipSegments.type).toBe("array");
    const clipItem = obj(clipSegments.items);
    expect(clipItem.required).toEqual(["ref", "summary"]);

    for (const name of ["ctx_compact", "ctx_rebase"] as const) {
      const params = obj(byName.get(name)!.parameters);
      const segments = obj(obj(params.properties).segments);
      const item = obj(segments.items);
      expect(item.required).toEqual(["range", "summary"]);
      const range = obj(obj(item.properties).range);
      expect(range.required).toEqual(["start", "end"]);
    }

    const index = obj(byName.get("ctx_index")!.parameters);
    expect(index.required).toEqual(["query"]);

    const recall = obj(byName.get("ctx_recall")!.parameters);
    expect(recall.required).toEqual(["refs"]);
    expect(obj(obj(recall.properties).max_tokens).type).toBe("number");

    const status = obj(byName.get("ctx_status")!.parameters);
    expect(status.type).toBe("object");
    expect(obj(status.properties ?? {})).toEqual({});
  });

  it("三个剪报工具的描述指向系统提示同一节", () => {
    for (const name of ["ctx_clip", "ctx_compact", "ctx_rebase"] as const) {
      const tool = toolDefinitions().find((item) => item.name === name)!;
      expect(tool.description).toContain("ContextClipLedger");
      expect(tool.description.length).toBeGreaterThan(20);
    }
  });
});
