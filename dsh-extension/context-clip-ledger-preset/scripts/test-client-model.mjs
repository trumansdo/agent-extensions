#!/usr/bin/env node
// Pure fold tests for the browser half's raw-session model. No browser or network needed.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mainPluginRoot = path.resolve(packageRoot, "..", "context-clip-ledger");
const esbuild = createRequire(path.join(mainPluginRoot, "package.json"))("esbuild");
const result = await esbuild.build({
  entryPoints: [path.join(packageRoot, "src", "client", "model.ts")],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  target: ["es2020"],
  logLevel: "silent",
});
const module = { exports: {} };
new Function("module", "exports", "require", result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
const { ClipContextModel } = module.exports;

const ev = (seq, type, data, extra = {}) => ({ seq, time: 1_700_000_000_000 + seq, type, data, ...extra });
const msg = (role, content, source) => ({ role, content, source, id: `id-${role}` });
const events = [
  ev(1, "system/message", { turn: 1, step: 1, message: msg("system", [
    { type: "text", text: "Harness identity" },
    { type: "text", text: "Skill guidance" },
    { type: "text", text: "CLIP_PROMPT" },
  ], { kind: "system-prompt", sections: [
    { name: "harness:identity", state: "active", order: -1000, contentIndex: 0 },
    { name: "skill:guidance", state: "active", order: 2000, contentIndex: 1 },
    { name: "context-clip-ledger", state: "active", order: 4500, contentIndex: 2 },
  ] }) }, { surfaceOp: "append" }),
  ev(2, "user/message", { role: "user", id: "u1", source: { kind: "user" }, content: [{ type: "text", text: "read file" }] }, { surfaceOp: "append" }),
  ev(3, "tool/result", { turn: 1, step: 1, message: { role: "tool", source: { kind: "tool", callId: "c1" }, toolCallId: "c1", isError: false, content: [{ type: "text", text: "FILE BODY" }] } }, { surfaceOp: "append" }),
  ev(4, "compaction/start", { compactionId: "cmp1", turn: 1 }),
  ev(5, "compaction/summary", { compactionId: "cmp1", summary: [{ type: "text", text: "下面这页是接续记录。\n<ctx ref=\"R2\" />\n本页替掉 c17–m33 的旧报纸（共 2 期，约 123 token）。\n〔留着的话〕\n- FILE BODY" }], rawOutput: [], shadowedRange: { start: 2, end: 3 }, shadowedSeqs: [2, 3], shadowedTokenCount: 123, provider: "context-clip-ledger", model: "clip-rules-v12-rust" }),
  ev(6, "user/message", { role: "user", id: "cp1", source: { kind: "compact-checkpoint", compactionId: "cmp1" }, content: [{ type: "text", text: "下面这页是接续记录。\n<ctx ref=\"R2\" />\n本页替掉 c17–m33 的旧报纸（共 2 期，约 123 token）。\n〔留着的话〕\n- FILE BODY" }] }, { surfaceOp: { op: "replace", startSeq: 2, endSeq: 3 }, sourceEventSeqs: [2, 3] }),
  ev(7, "compaction/end", { compactionId: "cmp1", turn: 1 }),
  ev(8, "request/header", { reason: "initial", header: { config: { provider: "p", model: "m", maxTokens: 1000 }, tools: [{ name: "read", description: "Read file", parameters: { type: "object" } }, { name: "skill", description: "Load skill", parameters: { type: "object" } }] } }),
  ev(9, "user/message", { role: "user", id: "u2", source: { kind: "skill-catalog", form: "catalog", entries: [{ name: "ast-grep", description: "AST search" }] }, content: [{ type: "text", text: "SKILL CATALOG TEXT" }] }, { surfaceOp: "append" }),
  ev(10, "user/message", { role: "user", id: "u3", source: { kind: "runtime-context", form: "snapshot", sections: [] }, content: [{ type: "text", text: "Current working directory: X" }] }, { surfaceOp: "append" }),
];

const eventListeners = new Set();
const sessionListeners = new Set();
let windowSnap = { entries: events.map((event) => ({ type: "event", event })), hasMore: false, revision: 1 };
const binding = {
  sessionId: "session-test",
  eventSource: { getSnapshot: () => windowSnap, subscribe: (listener) => { eventListeners.add(listener); return () => eventListeners.delete(listener); } },
  session: {
    getSnapshot: () => ({ hasMore: windowSnap.hasMore, loadingOlder: false, historyLoadStatus: "idle", running: false }),
    subscribe: (listener) => { sessionListeners.add(listener); return () => sessionListeners.delete(listener); },
    loadOlder: async () => {},
  },
};
const model = new ClipContextModel(binding);
const snap = model.getSnapshot();
assert.deepEqual(snap.surface.map((view) => view.seq), [1, 6, 9, 10], "surface replace removes shadowed nodes and keeps the checkpoint page");
assert.deepEqual(snap.surface.map((view) => view.role), ["system", "user", "user", "user"], "surface views carry real API roles in surface order");
assert.equal(snap.archivedEvents.find((view) => view.seq === 3).role, "tool", "archived views keep their API role");
assert.equal(snap.pages.length, 1);
assert.equal(snap.pages[0].ref, "R2");
assert.equal(snap.pages[0].kind, "rebase");
assert.equal(snap.pages[0].model, "clip-rules-v12-rust");
assert.equal(snap.pages[0].shadowedTokenCount, 123);
assert.equal(snap.pages[0].rangeStartRef, "c17");
assert.equal(snap.pages[0].rangeEndRef, "m33");
assert.equal(typeof snap.pages[0].pageTokenCount, "number");
assert.ok(snap.pages[0].pageTokenCount > 0, "checkpoint page token estimate is present");
assert.equal(snap.protectedRounds, 3);
assert.deepEqual(snap.surfaceBands.map((band) => [band.seq, band.kind]), [[1, "system"], [6, "checkpoint"], [9, "protected"], [10, "protected"]]);
assert.deepEqual(snap.pages[0].shadowedSeqs, [2, 3]);
assert.deepEqual(snap.archivedEvents.map((view) => view.seq), [3, 2]);

// assistant 原始文本里的模型误输出 <ctx ref> 不作为编号展示（无 host projection 时）。
{
  const assistantEvents = [
    ev(0, "user/message", { role: "user", id: "au0", source: { kind: "user" }, content: [{ type: "text", text: "hi" }] }, { surfaceOp: "append" }),
    ev(1, "assistant/message", { turn: 1, step: 1, message: { role: "assistant", source: { kind: "model" }, id: "aa1", content: [{ type: "reasoning", text: "think" }, { type: "text", text: '<ctx ref="m7" /> reply' }] } }, { surfaceOp: "append" }),
  ];
  const assistantBinding = {
    sessionId: "session-assistant-ref",
    eventSource: { getSnapshot: () => ({ entries: assistantEvents.map((event) => ({ type: "event", event })), hasMore: false, revision: 1 }), subscribe: () => () => {} },
    session: {
      getSnapshot: () => ({ hasMore: false, loadingOlder: false, historyLoadStatus: "idle", running: false }),
      subscribe: () => () => {},
      loadOlder: async () => {},
    },
  };
  const assistantSnap = new ClipContextModel(assistantBinding).getSnapshot();
  assert.equal(assistantSnap.eventsBySeq.get(1)?.ctxRefs, undefined, "assistant raw ctx tags are not treated as refs");
}
assert.deepEqual(snap.system.sections.map((section) => section.name), ["harness:identity", "skill:guidance", "context-clip-ledger"]);
assert.equal(snap.system.sections.find((section) => section.name === "context-clip-ledger").text, "CLIP_PROMPT");
assert.equal(snap.tools.length, 2);
assert.equal(snap.tools[0].name, "read");
assert.equal(snap.skills.catalogs.length, 1);
assert.equal(snap.skills.catalogs[0].entries[0].name, "ast-grep");
assert.deepEqual(snap.runtimeInjected.map((view) => view.seq), [10]);
assert.equal(snap.shadowedBy.get(2), "R2");
assert.equal(snap.archiveGroups[0].items.length, 2);
assert.equal(snap.request?.contextWindow, undefined);
assert.equal(snap.request?.latestUsage, undefined);

// Live append while mounted must re-fold without a page reload.
model.mount();
windowSnap = { entries: [...windowSnap.entries, { type: "event", event: ev(11, "user/message", { role: "user", id: "u4", source: { kind: "user" }, content: [{ type: "text", text: "live addition" }] }, { surfaceOp: "append" }) }], hasMore: false, revision: 2 };
for (const listener of eventListeners) listener();
const live = model.getSnapshot();
assert.equal(live.latestSeq, 11);
assert.deepEqual(live.surface.map((view) => view.seq), [1, 6, 9, 10, 11]);
assert.equal(live.surface.at(-1).plainText, "live addition");
model.unmount();

// Opening a partial window must auto-load older pages until the current Session is complete.
const olderEvents = events.slice(0, 5);
const newerEvents = events.slice(5);
let oldWindow = { entries: newerEvents.map((event) => ({ type: "event", event })), hasMore: true, revision: 10 };
const oldEventListeners = new Set();
const oldSessionListeners = new Set();
let loadCalls = 0;
const olderBinding = {
  sessionId: "session-older",
  eventSource: { getSnapshot: () => oldWindow, subscribe: (listener) => { oldEventListeners.add(listener); return () => oldEventListeners.delete(listener); } },
  session: {
    getSnapshot: () => ({ hasMore: oldWindow.hasMore, loadingOlder: false, historyLoadStatus: "idle", running: false }),
    subscribe: (listener) => { oldSessionListeners.add(listener); return () => oldSessionListeners.delete(listener); },
    loadOlder: async () => {
      loadCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      oldWindow = { entries: [...olderEvents, ...newerEvents].map((event) => ({ type: "event", event })), hasMore: false, revision: oldWindow.revision + 1 };
      for (const listener of [...oldEventListeners, ...oldSessionListeners]) listener();
    },
  },
};
const olderModel = new ClipContextModel(olderBinding);
assert.equal(olderModel.getSnapshot().surfaceUncertain, true, "partial window flags uncertain surface fold");
olderModel.mount();
await new Promise((resolve) => setTimeout(resolve, 30));
assert.equal(loadCalls, 0, "mounting the viewer must not automatically page history");
assert.equal(olderModel.getSnapshot().historyComplete, false);
assert.equal(olderModel.getSnapshot().loadingHistory, false);
await olderModel.loadOlderOnce();
const complete = olderModel.getSnapshot();
assert.equal(loadCalls, 1);
assert.equal(complete.historyComplete, true);
assert.equal(complete.surfaceUncertain, false);
assert.equal(complete.loadedEventCount, events.length);
assert.deepEqual(complete.surface.map((view) => view.seq), [1, 6, 9, 10]);
olderModel.unmount();


// A replacement whose start endpoint is outside the loaded window is repaired from compaction shadowedSeqs.
{
  const partialEvents = [
    ev(1, "user/message", { role: "user", id: "p1", source: { kind: "user" }, content: [{ type: "text", text: "old one" }] }, { surfaceOp: "append" }),
    ev(2, "user/message", { role: "user", id: "p2", source: { kind: "user" }, content: [{ type: "text", text: "old two" }] }, { surfaceOp: "append" }),
    ev(3, "compaction/start", { compactionId: "c-part", turn: 1 }),
    ev(4, "compaction/summary", { compactionId: "c-part", summary: [{ type: "text", text: "下面这页是接续记录。\n<ctx ref=\"seg1\" />" }], shadowedSeqs: [1, 2], shadowedRange: { start: 1, end: 2 }, shadowedTokenCount: 10 }),
    ev(5, "user/message", { role: "user", id: "cp", source: { kind: "compact-checkpoint", compactionId: "c-part" }, content: [{ type: "text", text: "下面这页是接续记录。 repaired\n<ctx ref=\"seg1\" />" }] }, { surfaceOp: { op: "replace", startSeq: 1, endSeq: 2 }, sourceEventSeqs: [1, 2] }),
    ev(6, "user/message", { role: "user", id: "p3", source: { kind: "user" }, content: [{ type: "text", text: "new tail" }] }, { surfaceOp: "append" }),
  ];
  const partialWindow = { entries: partialEvents.filter((event) => event.seq >= 2).map((event) => ({ type: "event", event })), hasMore: false, revision: 1 };
  const partialBinding = {
    sessionId: "session-partial",
    eventSource: { getSnapshot: () => partialWindow, subscribe: () => () => {} },
    session: { getSnapshot: () => ({ hasMore: false, loadingOlder: false, historyLoadStatus: "idle", running: false }), subscribe: () => () => {}, loadOlder: async () => {} },
  };
  const partialModel = new ClipContextModel(partialBinding);
  const partialSnap = partialModel.getSnapshot();
  assert.equal(partialSnap.surfaceUncertain, false, "shadow metadata repairs missing replace endpoints");
  assert.deepEqual(partialSnap.surface.map((view) => view.seq), [5, 6], "shadowed loaded nodes are removed and replacement lands at the range start");
  assert.equal(partialSnap.observability.repairedReplacements, 1);
}

// Host projection gives the exact surface order and drives a bounded catch-up of missing interface messages only.
{
  const pEvents = [
    ev(0, "user/message", { role: "user", id: "h0", source: { kind: "user" }, content: [{ type: "text", text: "first" }] }, { surfaceOp: "append" }),
    ev(1, "user/message", { role: "user", id: "h1", source: { kind: "user" }, content: [{ type: "text", text: "second" }] }, { surfaceOp: "append" }),
    ev(2, "assistant/message", { turn: 1, step: 1, message: { role: "assistant", source: { kind: "model" }, id: "a2", content: [{ type: "text", text: "third" }] } }, { surfaceOp: "append" }),
  ];
  let hostWindow = { entries: pEvents.slice(1).map((event) => ({ type: "event", event })), hasMore: true, revision: 1 };
  const projectionValue = { nodes: [0, 1, 2], ctxRefs: { "1": ["m1"], "2": ["m2", "m3"] } };
  const pEventListeners = new Set();
  const pSessionListeners = new Set();
  let pLoadCalls = 0;
  const projectionBinding = {
    sessionId: "session-projection",
    eventSource: { getSnapshot: () => hostWindow, subscribe: (listener) => { pEventListeners.add(listener); return () => pEventListeners.delete(listener); } },
    session: {
      getSnapshot: () => ({ hasMore: hostWindow.hasMore, loadingOlder: false, historyLoadStatus: "idle", running: false }),
      subscribe: (listener) => { pSessionListeners.add(listener); return () => pSessionListeners.delete(listener); },
      projections: { faceOf: (key) => key === "clipLedgerSurface" ? { getSnapshot: () => projectionValue, subscribe: () => () => {} } : { getSnapshot: () => undefined, subscribe: () => () => {} } },
      loadOlder: async () => {
        pLoadCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        hostWindow = { entries: pEvents.map((event) => ({ type: "event", event })), hasMore: false, revision: 2 };
        for (const listener of [...pEventListeners, ...pSessionListeners]) listener();
      },
    },
  };
  const projectionModel = new ClipContextModel(projectionBinding);
  const initialProjection = projectionModel.getSnapshot();
  assert.equal(initialProjection.surfaceOrderSource, "host-projection");
  assert.equal(initialProjection.surfaceTotal, 3);
  assert.equal(initialProjection.surfaceLoaded, 2);
  assert.deepEqual(initialProjection.surfaceMissingSeqs, [0]);
  assert.deepEqual(initialProjection.eventsBySeq.get(1)?.ctxRefs, ["m1"]);
  assert.deepEqual(initialProjection.eventsBySeq.get(2)?.ctxRefs, ["m2", "m3"]);
  projectionModel.mount();
  for (let attempt = 0; attempt < 100 && projectionModel.getSnapshot().surfaceMissingSeqs.length > 0; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const caught = projectionModel.getSnapshot();
  assert.equal(pLoadCalls, 1, "projection-guided catch-up loads exactly the page needed to cover the surface");
  assert.equal(caught.surfaceLoaded, 3);
  assert.equal(caught.eventsBySeq.get(0)?.ctxRefs, undefined);
  assert.equal(caught.surfaceTotal, 3);
  assert.deepEqual(caught.surfaceMissingSeqs, []);
  assert.deepEqual(caught.surface.map((view) => view.seq), [0, 1, 2]);
  assert.equal(caught.observability.catchUpStatus, "complete");
  assert.equal(caught.observability.catchUpPages, 1);
  projectionModel.unmount();
}

// Legacy <compacted-summary> checkpoint has no <ctx ref>: never fabricate a page ref from event seq.
{
  const legacyEvents = [
    ev(1, "user/message", { role: "user", id: "l1", source: { kind: "user" }, content: [{ type: "text", text: "old content" }] }, { surfaceOp: "append" }),
    ev(2, "compaction/start", { compactionId: "legacy-1", turn: 1 }),
    ev(3, "compaction/summary", { compactionId: "legacy-1", summary: [{ type: "text", text: "<compacted-summary>\nlegacy summary\n</compacted-summary>" }], shadowedSeqs: [1], shadowedRange: { start: 1, end: 1 }, shadowedTokenCount: 10 }),
    ev(4, "user/message", { role: "user", id: "lcp", source: { kind: "compact-checkpoint", compactionId: "legacy-1" }, content: [{ type: "text", text: "This is an automatically generated checkpoint...\n<compacted-summary>\nlegacy summary\n</compacted-summary>" }] }, { surfaceOp: { op: "replace", startSeq: 1, endSeq: 1 }, sourceEventSeqs: [1] }),
    ev(5, "compaction/end", { compactionId: "legacy-1", turn: 1 }),
  ];
  const legacyWindow = { entries: legacyEvents.map((event) => ({ type: "event", event })), hasMore: false, revision: 1 };
  const legacyBinding = {
    sessionId: "session-legacy",
    eventSource: { getSnapshot: () => legacyWindow, subscribe: () => () => {} },
    session: { getSnapshot: () => ({ hasMore: false, loadingOlder: false, historyLoadStatus: "idle", running: false }), subscribe: () => () => {}, loadOlder: async () => {} },
  };
  const legacySnap = new ClipContextModel(legacyBinding).getSnapshot();
  assert.equal(legacySnap.pages.length, 0, "legacy compacted-summary is not a numbered clip page");
  const legacyCheckpoint = legacySnap.surface.find((view) => view.seq === 4);
  assert.equal(legacyCheckpoint.category, "checkpoint", "source kind still displays as a checkpoint message");
  assert.equal(legacyCheckpoint.checkpointRef, undefined, "never fall back to event seq as a clip ref");
}
// Surface color bands: every node one block, token estimate width, protected boundary from host projection.
{
  const bEvents = [
    ev(1, "system/message", { message: { role: "system", content: [{ type: "text", text: "sys prompt" }] } }, { surfaceOp: "append" }),
    ev(2, "user/message", { role: "user", id: "bu1", source: { kind: "user" }, content: [{ type: "text", text: "round one user" }] }, { surfaceOp: "append" }),
    ev(3, "assistant/message", { turn: 1, step: 1, message: { role: "assistant", source: { kind: "model" }, id: "ba1", content: [{ type: "text", text: "round one answer" }] } }, { surfaceOp: "append" }),
    ev(4, "user/message", { role: "user", id: "bu2", source: { kind: "user" }, content: [{ type: "text", text: "round two user" }] }, { surfaceOp: "append" }),
    ev(5, "assistant/message", { turn: 2, step: 1, message: { role: "assistant", source: { kind: "model" }, id: "ba2", content: [{ type: "text", text: "round two answer with much more text ".repeat(4) }] } }, { surfaceOp: "append" }),
  ];
  const bWindow = { entries: bEvents.map((event) => ({ type: "event", event })), hasMore: false, revision: 1 };
  const bBinding = {
    sessionId: "session-bands",
    eventSource: { getSnapshot: () => bWindow, subscribe: () => () => {} },
    session: {
      getSnapshot: () => ({ hasMore: false, loadingOlder: false, historyLoadStatus: "idle", running: false }),
      subscribe: () => () => {},
      loadOlder: async () => {},
      projections: {
        faceOf: (key) => key === "clipLedgerSurface"
          ? { getSnapshot: () => ({ nodes: [1, 2, 3, 4, 5], ctxRefs: {}, protectedRounds: 1 }), subscribe: () => () => {} }
          : { getSnapshot: () => undefined, subscribe: () => () => {} },
      },
    },
  };
  const bSnap = new ClipContextModel(bBinding).getSnapshot();
  assert.equal(bSnap.protectedRounds, 1);
  assert.deepEqual(bSnap.surfaceBands.map((band) => [band.seq, band.kind]), [
    [1, "system"],
    [2, "raw"],
    [3, "raw"],
    [4, "protected"],
    [5, "protected"],
  ]);
  assert.ok(bSnap.surfaceBands.every((band) => band.tokens > 0), "every node gets a positive token estimate");
  assert.ok(
    bSnap.surfaceBands.at(-1).tokens > bSnap.surfaceBands[3].tokens,
    "longer node has a larger token estimate for width",
  );
}
console.log(JSON.stringify({ ok: true, foldCases: 12, liveUpdate: true, manualLoadOlder: true, noAutoPaging: true, hostProjection: true, projectGuidedCatchUp: true }, null, 2));