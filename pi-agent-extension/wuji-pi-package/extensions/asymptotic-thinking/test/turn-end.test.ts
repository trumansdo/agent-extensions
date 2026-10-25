// turn-end.test.ts — turn_end 事件钩子行为级单测（node:test + jiti loader）
// 覆盖当前实现：
//   1. END + 用户消息等待 → START（复用 START 模板，taskTurnCount 不变）
//   2. hardStop 严重超限 → 仅注入 <hardStop>，不改状态/难度/visited
//   3. 非 hardStop → 提醒间隔控制 + stateGuard + 违规检测（无 pendingHint）
// 运行：node --import <jiti-register.mjs> --test test/turn-end.test.ts
import { test, after } from "node:test";
import assert from "node:assert/strict";
import registerMod from "../index.ts";
import { stateMachine } from "../src/state-machine.ts";
import { TOOL_TASK_INFO, TOOL_TRANSITION, getMaxStateTurns, getReminderInterval } from "../src/types.ts";
import type { ThinkingState } from "../src/types.ts";

// jiti CJS 转译后 default 嵌套一层（default.default 才是注册函数）
const register = (registerMod as any).default ?? (registerMod as any);

// ── mock pi 环境 ──
type Handler = (event: any, ctx: any) => any;
const handlers: Record<string, Handler[]> = {};
const sent: Array<{ msg: any; opts?: any }> = [];

const mockPi: any = {
  on: (name: string, h: Handler) => {
    (handlers[name] ??= []).push(h);
  },
  sendMessage: (msg: any, opts?: any) => {
    sent.push({ msg, opts });
  },
  registerTool: () => {},
  registerCommand: () => {},
};

register(mockPi);
const turnEnd = handlers["turn_end"];
assert.ok(turnEnd && turnEnd.length > 0, "turn_end 钩子应已注册");

// ── mock ctx / 状态摆位 ──
const TEST_SESSION = "__asym_turn_end_test__";
function makeCtx(hasPending = false): any {
  return {
    sessionManager: { getSessionId: () => TEST_SESSION },
    hasPendingMessages: () => hasPending,
  };
}

/** 直接摆位内存状态（绕开 transition 校验，聚焦 turn_end 行为） */
function seed(
  state: ThinkingState,
  difficulty: any = null,
  stateTurnCount = 0,
  visited: ThinkingState[] = [],
  taskTurnCount = 0,
): void {
  stateMachine.set(makeCtx(), {
    state,
    difficulty,
    masterTaskType: null,
    subTaskType: null,
    taskTurnCount,
    stateTurnCount,
    lastTransitionTime: Date.now(),
    visited,
  });
}

/** 触发 turn_end 并返回该轮 sendMessage 的消息列表（从上次快照起） */
async function fireTurnEnd(hasPending = false): Promise<any[]> {
  const before = sent.length;
  await turnEnd[turnEnd.length - 1]({ toolResults: [] }, makeCtx(hasPending));
  return sent.slice(before).map((s) => s.msg);
}

after(() => {
  try {
    stateMachine.deleteSession(TEST_SESSION);
  } catch {
    // 忽略清理异常
  }
});

// ═══════════ 1. END + 用户消息等待 → START（任务延续） ═══════════

test("turn_end: END + hasPending → 转 START，taskTurnCount 不变（同任务延续）", async () => {
  seed("END", null, 0, [], 42);
  const msgs = await fireTurnEnd(true);

  assert.equal(stateMachine.getState(TEST_SESSION), "START", "应重置为 START");
  assert.equal(stateMachine.getTaskTurnCount(TEST_SESSION), 42, "taskTurnCount 必须保留（同任务延续语义）");

  assert.equal(msgs.length, 1, "应发送一条 START 引导");
  const content = msgs[0].content as string;
  assert.match(content, /<task42>/, "外层以 taskTurnCount 作为标签编号");
  assert.match(content, /启动阶段/, "注入 START 阶段引导");
  assert.match(content, /深度评估调用所有tool工具/, "复用 buildTemplate 的 START 模板");
  assert.ok(content.includes(TOOL_TASK_INFO), "应引用 set-task-info 工具");
  assert.equal(msgs[0].customType, "asymptotic-thinking-reminder", "customType 不变");
  assert.equal(msgs[0].display, false, "display 保持 false");
});

test("turn_end: END + 无等待消息 → 不发消息，维持 END", async () => {
  seed("END", null, 0, [], 0);
  const msgs = await fireTurnEnd(false);
  assert.equal(msgs.length, 0, "无等待消息时不注入");
  assert.equal(stateMachine.getState(TEST_SESSION), "END", "维持 END");
});

// ═══════════ 2. hardStop 严重超限 → 仅注入强制停止指令，不改状态/难度 ═══════════

/** hardStop 触发前置轮次：bump 后 > maxTurns + max(1, ceil(maxTurns/3)) */
function hardStopPrev(state: ThinkingState, diff: any): number {
  const max = getMaxStateTurns(state, diff);
  return max + Math.max(1, Math.ceil(max / 3));
}

test("turn_end: hardStop → 只发 <hardStop>，状态与难度均不变", async () => {
  seed("EXECUTE", "HARD", hardStopPrev("EXECUTE", "HARD"), ["DEEP_UNDERSTAND", "EXECUTE"], 5);
  const msgs = await fireTurnEnd(false);

  assert.equal(msgs.length, 1, "hardStop 始终发送（不受间隔限制）");
  const content = msgs[0].content as string;
  assert.match(content, /<hardStop>/, "含 hardStop 标签");
  assert.match(content, /强制停止/, "含强制停止措辞");
  assert.doesNotMatch(content, /<stateGuard>/, "hardStop 整条替换，不拼接 stateGuard");
  assert.equal(stateMachine.getState(TEST_SESSION), "EXECUTE", "不强制流转");
  assert.equal(stateMachine.getDifficulty(TEST_SESSION), "HARD", "不提升难度");
});

test("turn_end: hardStop(EXTREME) → 同样只警告，不改状态与难度", async () => {
  seed("EXECUTE", "EXTREME", hardStopPrev("EXECUTE", "EXTREME"), [], 6);
  const msgs = await fireTurnEnd(false);

  assert.match(msgs[0].content as string, /<hardStop>/);
  assert.equal(stateMachine.getState(TEST_SESSION), "EXECUTE", "状态不变");
  assert.equal(stateMachine.getDifficulty(TEST_SESSION), "EXTREME", "最高档保持");
});

test("turn_end: hardStop(难度 null) → 防御性计数仍生效，不改难度", async () => {
  // difficulty=null 时 maxTurns=0 → excess=1，3 轮后 bump 到 4 > 1
  seed("EXECUTE", null, 3, [], 7);
  const msgs = await fireTurnEnd(false);

  assert.match(msgs[0].content as string, /<hardStop>/);
  assert.equal(stateMachine.getDifficulty(TEST_SESSION), null, "难度保持 null");
  assert.equal(stateMachine.getState(TEST_SESSION), "EXECUTE", "状态不变");
});

test("turn_end: hardStop 不改变 visited", async () => {
  seed("VERIFY", "SIMPLE", hardStopPrev("VERIFY", "SIMPLE"), ["EXECUTE"], 8);
  await fireTurnEnd(false);

  assert.deepEqual(stateMachine.getVisited(TEST_SESSION), ["EXECUTE"], "visited 不因警告变化");
});

// ═══════════ 3. 非 hardStop：间隔控制 + stateGuard + 违规检测 ═══════════

/** 命中间隔的前置轮次：bump 后为 interval 的整数倍 */
function intervalPrev(state: ThinkingState, diff: any): number {
  return getReminderInterval(state, diff) - 1;
}

test("turn_end: 非 hardStop 且命中间隔 → 发 stateGuard（无 pendingHint）", async () => {
  seed("EXECUTE", "SIMPLE", intervalPrev("EXECUTE", "SIMPLE"), ["EXECUTE"], 9);
  const msgs = await fireTurnEnd(true);

  assert.equal(msgs.length, 1, "命中间隔应发送");
  const content = msgs[0].content as string;
  assert.match(content, /<stateGuard>/, "保留 stateGuard");
  assert.doesNotMatch(content, /<pendingHint>/, "pendingHint 已移除");
  assert.match(content, /<task9>/, "外层以任务轮次包裹");
  assert.equal(stateMachine.getState(TEST_SESSION), "EXECUTE", "不强制流转");
  assert.equal(stateMachine.getDifficulty(TEST_SESSION), "SIMPLE", "不提升难度");
});

test("turn_end: 非 hardStop 且未命中间隔 → 不发送，计数仍 +1", async () => {
  seed("DEEP_UNDERSTAND", "MODERATE", 2, ["DEEP_UNDERSTAND"], 10);
  const msgs = await fireTurnEnd(false);

  assert.equal(msgs.length, 0, "未命中间隔不发送");
  assert.equal(stateMachine.getStateTurnCount(TEST_SESSION), 3, "计数仍递增");
});

test("turn_end: 本轮未调用 transition → 追加 violationWarning", async () => {
  seed("EXECUTE", "SIMPLE", intervalPrev("EXECUTE", "SIMPLE"), ["EXECUTE"], 11);
  const msgs = await fireTurnEnd(false);

  assert.match(msgs[0].content as string, /<violationWarning>/, "未流转时提示");
});

test("turn_end: 本轮已调用 transition → 不发 violationWarning", async () => {
  seed("EXECUTE", "SIMPLE", intervalPrev("EXECUTE", "SIMPLE"), ["EXECUTE"], 12);
  const before = sent.length;
  await turnEnd[turnEnd.length - 1](
    { toolResults: [{ toolName: TOOL_TRANSITION }] },
    makeCtx(false),
  );
  const msgs = sent.slice(before).map((s) => s.msg);

  assert.equal(msgs.length, 1, "命中间隔仍发送 stateGuard");
  assert.doesNotMatch(msgs[0].content as string, /<violationWarning>/, "已流转不提示");
});
