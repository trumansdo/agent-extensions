import { describe, expect, it } from "vitest";
import {
  clipLedgerSurfaceProjectionDefinition as projection,
  createClipLedgerSurfaceProjectionDefinition,
} from "../ts-dsh/surface-projection.ts";
import { TEXT_REF_EVENT_TYPE } from "../ts-dsh/text-refs.ts";

function ev(seq: number, type: string, data: unknown, surfaceOp?: unknown) {
  return { seq, type, time: 0, data, ...(surfaceOp === undefined ? {} : { surfaceOp }) } as any;
}

describe("clipLedgerSurface 投影：只展示真实注入的 <ctx ref> 编号", () => {
  it("没有记录/原始 m 标签时不产生条目；请求层记录提供并归一化编号；system/assistant 永不出现", () => {
    let state = projection.init();
    expect(state.protectedRounds).toBe(3);
    state = projection.apply(state, ev(1, "system/message", {
      message: { role: "system", content: [{ type: "text", text: "SYSTEM PROMPT" }] },
    }, "append"));
    state = projection.apply(state, ev(2, "user/message", {
      role: "user", id: "u1", content: [{ type: "text", text: "hello" }],
    }, "append"));
    expect(state.nodes).toEqual([1, 2]);
    expect(state.ctxRefs).toEqual({});

    state = projection.apply(state, ev(3, TEXT_REF_EVENT_TYPE, { targets: [{ seq: 2, refs: ["m1"] }] }));
    expect(state.ctxRefs["2"]).toEqual(["m1"]);
    expect(state.ctxRefs["1"]).toBeUndefined();

    state = projection.apply(state, ev(4, "assistant/message", {
      message: { role: "assistant", content: [{ type: "text", text: "a1" }, { type: "text", text: "a2" }] },
    }, "append"));
    expect(state.ctxRefs["4"]).toBeUndefined();
    state = projection.apply(state, ev(5, TEXT_REF_EVENT_TYPE, { targets: [{ seq: 4, refs: ["m2", "m3"] }] }));
    expect(state.ctxRefs["4"]).toEqual(["m2", "m3"]);

    state = projection.apply(state, ev(6, "user/message", {
      role: "user", id: "p1", source: { kind: "compact-checkpoint" },
      content: [{ type: "text", text: "<ctx ref=\"c1\" />\n正文\n<ctx ref=\"c1\" />" }],
    }, { op: "replace", startSeq: 2, endSeq: 2 }));
    expect(state.nodes).toEqual([1, 6, 4]);
    expect(state.ctxRefs["6"]).toBeUndefined();
    state = projection.apply(state, ev(7, TEXT_REF_EVENT_TYPE, { targets: [{ seq: 6, refs: ["m4"] }] }));
    expect(state.ctxRefs["6"]).toEqual(["m4"]);

    state = projection.apply(state, ev(8, "user/message", {
      role: "user", id: "u2", content: [{ type: "text", text: "next" }],
    }, "append"));
    expect(state.ctxRefs["8"]).toBeUndefined();
    state = projection.apply(state, ev(9, TEXT_REF_EVENT_TYPE, { targets: [{ seq: 8, refs: ["m4"] }] }));
    expect(state.ctxRefs["8"]).toEqual(["m5"]);
    expect(projection.wire.view(state)).toEqual(state);
  });

  it("记录按多 text block 原样落入 ctxRefs；无记录替换页不预分配，记录后与请求一致", () => {
    let state = projection.init();
    state = projection.apply(state, ev(1, "user/message", { role: "user", content: [{ type: "text", text: "u1" }] }, "append"));
    state = projection.apply(state, ev(2, "assistant/message", {
      message: { role: "assistant", content: [{ type: "text", text: "a1" }] },
    }, "append"));
    state = projection.apply(state, ev(3, "user/message", {
      role: "user", content: [{ type: "text", text: "u2a" }, { type: "text", text: "u2b" }],
    }, "append"));
    state = projection.apply(state, ev(4, "tool/result", {
      message: { role: "tool", content: [{ type: "text", text: "t1" }] },
    }, "append"));
    state = projection.apply(state, ev(5, "user/message", { role: "user", content: [{ type: "text", text: "u3" }] }, "append"));
    expect(state.ctxRefs).toEqual({});

    state = projection.apply(state, ev(6, TEXT_REF_EVENT_TYPE, {
      targets: [
        { seq: 1, refs: ["m1"] },
        { seq: 3, refs: ["m2", "m3"] },
        { seq: 4, refs: ["m4"] },
        { seq: 5, refs: ["m5"] },
      ],
    }));
    expect(state.ctxRefs["1"]).toEqual(["m1"]);
    expect(state.ctxRefs["2"]).toBeUndefined();
    expect(state.ctxRefs["3"]).toEqual(["m2", "m3"]);
    expect(state.ctxRefs["4"]).toEqual(["m4"]);
    expect(state.ctxRefs["5"]).toEqual(["m5"]);

    state = projection.apply(state, ev(7, "user/message", {
      role: "user", source: { kind: "compact-checkpoint" },
      content: [{ type: "text", text: "页首" }, { type: "text", text: "正文" }, { type: "text", text: "页尾" }],
    }, { op: "replace", startSeq: 1, endSeq: 1 }));
    expect(state.nodes).toEqual([7, 2, 3, 4, 5]);
    expect(state.ctxRefs["7"]).toBeUndefined();
    state = projection.apply(state, ev(8, TEXT_REF_EVENT_TYPE, {
      targets: [{ seq: 7, refs: ["m6", "m7", "m8"] }],
    }));
    expect(state.ctxRefs["7"]).toEqual(["m6", "m7", "m8"]);
    expect(state.ctxRefs["3"]).toEqual(["m2", "m3"]);
    expect(state.ctxRefs["5"]).toEqual(["m5"]);
  });

  it("保护区轮数由注册时的运行时配置带入颜色条投影", () => {
    const configured = createClipLedgerSurfaceProjectionDefinition(1);
    const state = configured.init();
    expect(state.protectedRounds).toBe(1);
    expect(configured.wire.view(state).protectedRounds).toBe(1);
    let next = configured.apply(state, ev(1, "user/message", {
      role: "user", id: "u1", content: [{ type: "text", text: "hello" }],
    }, "append"));
    expect(next.protectedRounds).toBe(1);
    expect(next.nodes).toEqual([1]);
  });
});