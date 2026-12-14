import { describe, it, expect } from "vitest";
import {
  buildSendViewFrom,
  computeProtectedStartSeq,
  formatCheckpointMessage,
} from "../ts-core/send-view.ts";
import type { ChatMessage } from "../ts-core/send-view.ts";
import type { Checkpoint } from "../ts-core/schema.ts";

function cp(over: Partial<Checkpoint>): Checkpoint {
  return {
    refId: "seg1",
    sessionId: "s1",
    type: "compact",
    status: "active",
    coveredStart: 2,
    coveredEnd: 5,
    summary: "第1-2轮：搭建项目骨架",
    tokens: 20,
    parentRef: null,
    createdAt: 1,
    ...over,
  };
}

/** 贴近 DSH 真实形态：system → user → assistant(tool_calls) → tool → user ... */
function host(): ChatMessage[] {
  return [
    { role: "system", content: "You are a coding agent." },
    { role: "user", content: "帮我用 axum 搭一个项目骨架" },
    { role: "assistant", content: "好的，先建 Cargo.toml", tool_calls: [{ id: "c1" }] },
    { role: "tool", content: "wrote Cargo.toml", tool_call_id: "c1" },
    { role: "user", content: "加一个 /health 路由" },
    { role: "assistant", content: "已添加" },
    { role: "user", content: "跑一下测试" },
    { role: "assistant", content: "cargo test 通过" },
    { role: "user", content: "把端口改成 8080" },
  ];
}

describe("buildSendViewFrom：压缩必须真的改变发送列表", () => {
  it("system 字节不变且始终在最前", () => {
    const msgs = host();
    const view = buildSendViewFrom(msgs, [cp({ coveredStart: 2, coveredEnd: 4 })], 2);
    expect(view.messages[0]).toEqual(msgs[0]);
    expect(JSON.stringify(view.messages[0])).toBe(JSON.stringify(msgs[0]));
  });

  it("检查点插在被覆盖区间的位置，被覆盖的 raw 全部消失", () => {
    const view = buildSendViewFrom(host(), [cp({ coveredStart: 2, coveredEnd: 4 })], 2);
    const json = JSON.stringify(view.messages);
    expect(json).not.toContain("帮我用 axum 搭一个项目骨架");
    expect(json).not.toContain("好的，先建 Cargo.toml");
    expect(json).not.toContain("wrote Cargo.toml");
        expect(view.messages[1]!.content).toContain("seg1");
        expect(view.messages[1]!.content).toContain("seg1");
    // 检查点位于 system 之后、第一条未覆盖 raw 之前
    expect(view.messages[1]!.content).toContain("seg1");
    expect(view.messages[2]!.content).toContain("加一个 /health 路由");
  });

  it("未被覆盖的 raw 一条不少，顺序不变", () => {
    const msgs = host();
    const view = buildSendViewFrom(msgs, [cp({ coveredStart: 2, coveredEnd: 4 })], 2);
    const kept = view.rawMessages.map((m) => m.content);
    expect(kept).toEqual([
      "加一个 /health 路由",
      "已添加",
      "跑一下测试",
      "cargo test 通过",
      "把端口改成 8080",
    ]);
  });

  it("被检查点覆盖的原文不再出现在发送视图", () => {
    const msgs = host();
    const long = { role: "user", content: "x".repeat(40_000) };
    msgs.splice(1, 0, long);
    const view = buildSendViewFrom(msgs, [cp({ coveredStart: 2, coveredEnd: 2, summary: "很短" })], 2);
    expect(view.coveredSeqs).toContain(2);
    expect(JSON.stringify(view.messages)).not.toContain("x".repeat(100));
  });

  it("nudge 消息不进入下一次发送视图（不持久化）", () => {
    const msgs = host();
    msgs.push({ role: "user", content: "<ctx_nudge>请压缩</ctx_nudge>", nudge: true });
    const view = buildSendViewFrom(msgs, [], 2);
    expect(JSON.stringify(view.messages)).not.toContain("ctx_nudge");
  });

  it("archived 检查点不参与视图重建", () => {
    const view = buildSendViewFrom(
      host(),
      [cp({ refId: "seg9", status: "archived", coveredStart: 2, coveredEnd: 4 })],
      2,
    );
    expect(JSON.stringify(view.messages)).not.toContain("seg9");
    expect(view.coveredSeqs).toEqual([]);
  });

  it("多检查点按 coveredStart 顺序插入", () => {
    const view = buildSendViewFrom(
      host(),
      [
        cp({ refId: "seg2", coveredStart: 6, coveredEnd: 6, summary: "第二段" }),
        cp({ refId: "seg1", coveredStart: 2, coveredEnd: 4, summary: "第一段" }),
      ],
      2,
    );
    const order = view.messages.map((m) => m.content).join("|");
    expect(order.indexOf("seg1")).toBeLessThan(order.indexOf("seg2"));
  });
});

describe("保护区按轮计算", () => {
  it("最近 2 轮从倒数第二个 user 开始", () => {
    // user 位于 seq 2 / 5 / 7 / 9
    expect(computeProtectedStartSeq(host(), 2)).toBe(7);
    expect(computeProtectedStartSeq(host(), 1)).toBe(9);
  });
});

describe("formatCheckpointMessage", () => {
  it("只带 ref，不带 token 数（避免计数漂移破坏前缀）", () => {
    const msg = formatCheckpointMessage(cp({ refId: "c7" }));
    expect(msg.content).toContain('<ctx ref="c7"/>');
    expect(msg.content).not.toMatch(/tokens=/);
  });
});

