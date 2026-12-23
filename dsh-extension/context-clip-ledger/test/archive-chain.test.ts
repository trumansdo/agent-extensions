import { describe, expect, it } from "vitest";
import type { Session, SessionEvent } from "@deepseek-ai/dsh-session";
import {
  buildArchivedPages,
  recallArchivedContent,
  resolveOriginalEventSeqs,
  searchArchivedPages,
} from "../ts-dsh/archive.ts";
import { testEngine } from "./helpers/engine.ts";

function ev(seq: number, type: string, data: unknown, extra: Record<string, unknown> = {}): SessionEvent {
  return { seq, time: seq, type, data, ...extra } as unknown as SessionEvent;
}

function textBlock(text: string): Array<{ type: "text"; text: string }> {
  return [{ type: "text", text }];
}

function messageEvent(seq: number, role: string, text: string, source: unknown, extra: Record<string, unknown> = {}) {
  return ev(seq, role === "tool" ? "tool/result" : "user/message", {
    turn: 1,
    step: 1,
    message: { id: "m-" + seq, role, content: textBlock(text), source },
    ...(role === "user" ? { content: textBlock(text), source } : {}),
  }, extra);
}

const events: SessionEvent[] = [
  messageEvent(1, "user", "用户原始请求 UNIQUE-USER-ORIGINAL", { kind: "user" }),
  messageEvent(2, "tool", "HEAD " + "x".repeat(200) + " TOOL-ORIGINAL-MIDDLE " + "y".repeat(200) + " TAIL", {
    kind: "tool",
    callId: "call-1",
    toolName: "read",
  }),
  messageEvent(3, "tool", "HEAD [... tool result middle pruned ...] TAIL", {
    kind: "tool",
    callId: "call-1",
    toolName: "read",
  }, { surfaceOp: { op: "replace", startSeq: 2, endSeq: 2 }, sourceEventSeqs: [2] }),
  ev(4, "compaction/start", { compactionId: "cid-1", turn: 1 }),
  ev(5, "compaction/summary", {
    compactionId: "cid-1",
    summary: textBlock("剪报摘要"),
    shadowedRange: { start: 1, end: 3 },
    shadowedSeqs: [1, 3],
    shadowedTokenCount: 120,
    provider: "test",
    model: "test-model",
  }),
  messageEvent(6, "user", "下面这页是接续记录。\n<ctx ref=\"c1\" />", {
    kind: "compact-checkpoint",
    compactionId: "cid-1",
  }, { surfaceOp: { op: "replace", startSeq: 1, endSeq: 3 }, sourceEventSeqs: [4, 5, 1, 3] }),
  ev(7, "compaction/end", { compactionId: "cid-1", turn: 1 }),
];

// 纯函数单测；真实 DSH Session + validateSessionLog 的 pruner 替换链集成测试见 dsh-pruner-archive.test.ts
describe("档案馆纯函数：跨 pruner / 剪报页的替换链还原", () => {
  const session = {
    surface: { nodes: [6] },
    seq: events.length,
    deriveMessages: () => [],
    eventAt: (seq: number) => events.find((event) => event.seq === seq),
  } as unknown as Session;

  it("递归展开 replace 链回到原始事件 seq", () => {
    expect(resolveOriginalEventSeqs(events, [6])).toEqual([1, 2]);
    expect(resolveOriginalEventSeqs(events, [3])).toEqual([2]);
  });

  it("buildArchivedPages 重建页面，索引能搜到被 pruner 裁掉的原文", () => {
    const pages = buildArchivedPages(session, events);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ ref: "c1", active: true, shadowedSeqs: [1, 3] });
    const hits = searchArchivedPages(pages, events, "TOOL-ORIGINAL-MIDDLE");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ ref: "c1", matched: "original" });
    expect(hits[0]!.preview).toContain("TOOL-ORIGINAL-MIDDLE");
    const summaryHit = searchArchivedPages(pages, events, "剪报摘要");
    expect(summaryHit[0]).toMatchObject({ ref: "c1", matched: "summary" });
  });

  it("recall 返回替换链底下的原文，而不是 pruner 占位文本；预算不足不切片", () => {
    const native = testEngine();
    const recalled = recallArchivedContent(session, events, ["c1"], 10_000, "deepseek-chat", native);
    expect(recalled.missing).toEqual([]);
    expect(recalled.truncated).toBe(false);
    const contents = recalled.recalled.map((item) => item.content).join("\n");
    expect(contents).toContain("UNIQUE-USER-ORIGINAL");
    expect(contents).toContain("TOOL-ORIGINAL-MIDDLE");
    expect(contents).not.toContain("tool result middle pruned");
    expect(recalled.recalled.map((item) => item.origin)).toEqual(["m1", "m2"]);

    const tight = recallArchivedContent(session, events, ["c1"], 1, "deepseek-chat", native);
    expect(tight.recalled).toEqual([]);
    expect(tight.truncated).toBe(true);
    expect(tight.budget_remaining).toBe(1);
  });
});

