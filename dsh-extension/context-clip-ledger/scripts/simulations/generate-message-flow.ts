/**
 * generate-message-flow.ts
 * 
 * 基于 context-simulation.ts 的 Slot 模型和压缩逻辑，
 * 输出 §10 插件全流程消息流所需的 JSON 数据。
 * 
 * 离线设计示例生成器（不是测试）。用法：npx tsx scripts/simulations/generate-message-flow.ts
 */

import { readFileSync } from 'fs';

// ============================================================
// 直接从 context-simulation.ts 复制核心逻辑
// ============================================================

let _s = 42;
function rng(min: number, max: number): number {
  _s = (_s * 1664525 + 1013904223) | 0;
  return min + ((_s >>> 0) % (max - min + 1));
}
function rand(): number {
  _s = (_s * 1664525 + 1013904223) | 0;
  return (_s >>> 0) / 4294967296;
}

interface RT { name: string; prob: number; uMin: number; uMax: number; mMIN: number; mMax: number; tMin: number; tMax: number; }
const RTYPES: RT[] = [
  { name:"纯对话", prob:0.20, uMin:80,  uMax:400,  mMIN:400,  mMax:1500, tMin:0,     tMax:0 },
  { name:"轻工具", prob:0.40, uMin:100, uMax:400,  mMIN:600,  mMax:2000, tMin:800,  tMax:5000 },
  { name:"中工具", prob:0.28, uMin:150, uMax:500,  mMIN:800,  mMax:2500, tMin:4000, tMax:15000 },
  { name:"重工具", prob:0.10, uMin:150, uMax:500,  mMIN:1000, mMax:3000, tMin:12000,tMax:40000 },
  { name:"构建测试",prob:0.02, uMin:80,  uMax:300,  mMIN:400,  mMax:1500, tMin:25000,tMax:100000 },
];
function pickRT(): RT {
  const r = rand(); let cum = 0;
  for (const t of RTYPES) { cum += t.prob; if (r < cum) return t; }
  return RTYPES[0];
}

interface SimConfig {
  WINDOW: number; SYSTEM: number; COMPACT_AT: number; MEDIUM_AT: number;
  HEAVY_AT: number; REBASE_AT: number; HARD_LIMIT: number;
  COMPACT_RATIO: number; CLIP_RATIO: number; REBASE_RATIO: number; FORCE_RATIO: number;
  CP_GRANULARITY: number; CLIP_MIN_INC: number;
  P_COMPACT: number; P_CLIP: number; P_REBASE: number; P_IGNORE_INC: number;
}

const C: SimConfig = {
  WINDOW: 1_000_000,
  SYSTEM: 2_880,
  COMPACT_AT: 500_000,
  MEDIUM_AT: 600_000,
  HEAVY_AT: 700_000,
  REBASE_AT: 780_000,
  HARD_LIMIT: 850_000,
  COMPACT_RATIO: 3.0,
  CLIP_RATIO: 6.0,
  REBASE_RATIO: 16.0,
  FORCE_RATIO: 8.0,
  CP_GRANULARITY: 50_000,
  CLIP_MIN_INC: 30_000,
  P_COMPACT: 0.85,
  P_CLIP: 0.80,
  P_REBASE: 0.90,
  P_IGNORE_INC: 0.05,
};

type SlotType = 'sys' | 'raw' | 'cp';
interface Slot { type: SlotType; ref: string; tokens: number; round?: number; covered?: number; }
type NudgeKind = 'compact' | 'clip' | 'rebase' | null;

function totalTokens(ctx: Slot[]): number {
  return ctx.reduce((s, x) => s + x.tokens, 0);
}

function calcCpCount(rawTokens: number, C: SimConfig): number {
  return Math.max(1, Math.ceil(rawTokens / C.CP_GRANULARITY));
}

function effectiveRatio(base: number, C: SimConfig): number {
  return base;
}

function doCompact(ctx: Slot[], C: SimConfig): string {
  const indices: number[] = []; ctx.forEach((s, i) => { if (s.type === 'raw') indices.push(i); });
  if (indices.length === 0) return '无原始消息';
  const rawTokens = indices.reduce((s, i) => s + ctx[i].tokens, 0);
  const eff = effectiveRatio(C.COMPACT_RATIO, C);
  let summary = Math.floor(rawTokens / eff);
  const n = calcCpCount(rawTokens, C);
  const each = Math.floor(summary / n);
  const cps: Slot[] = [];
  for (let j = 0; j < n; j++) cps.push({ type: 'cp', ref: `seg${j+1}`, tokens: each, covered: Math.floor(rawTokens / n) });
  ctx.splice(indices[0], indices[indices.length-1] - indices[0] + 1, ...cps);
  return `${(rawTokens/1000).toFixed(0)}K→${n}段 ${(summary/1000).toFixed(1)}K (×${eff.toFixed(1)})`;
}

function doClip(ctx: Slot[], C: SimConfig): string {
  const indices: number[] = []; ctx.forEach((s, i) => { if (s.type === 'raw') indices.push(i); });
  if (indices.length === 0) return '无原始消息';
  const rawTokens = indices.reduce((s, i) => s + ctx[i].tokens, 0);
  const eff = effectiveRatio(C.CLIP_RATIO, C);
  let summary = Math.floor(rawTokens / eff);
  const n = calcCpCount(rawTokens, C);
  const each = Math.floor(summary / n);
  const cps: Slot[] = [];
  for (let j = 0; j < n; j++) cps.push({ type: 'cp', ref: `c${j+1}`, tokens: each, covered: Math.floor(rawTokens / n) });
  ctx.splice(indices[0], indices[indices.length-1] - indices[0] + 1, ...cps);
  return `${(rawTokens/1000).toFixed(0)}K→${n}段 ${(summary/1000).toFixed(1)}K (×${eff.toFixed(1)})`;
}

function doRebase(ctx: Slot[], C: SimConfig): string {
  const allContent = ctx.slice(1);
  const visibleTokens = allContent.reduce((s, x) => s + x.tokens, 0);
  const scale = Math.log10(Math.max(1, visibleTokens / 100_000));
  const eff = effectiveRatio(C.REBASE_RATIO, C) * (1 + scale * 0.25);
  let summary = Math.floor(visibleTokens / eff);
  const softCap = Math.floor(C.WINDOW * 0.65);
  const capped = summary > softCap;
  if (capped) summary = softCap;
  const n = calcCpCount(visibleTokens, C);
  const each = Math.floor(summary / n);
  const cps: Slot[] = [];
  for (let j = 0; j < n; j++) cps.push({ type: 'cp', ref: `R${j+1}`, tokens: each, covered: Math.floor(visibleTokens / n) });
  ctx.length = 1; ctx.push(...cps);
  return `可见${(visibleTokens/1000).toFixed(0)}K→${n}段R1-R${n} ${(summary/1000).toFixed(1)}K (×${eff.toFixed(1)})${capped?" ⚠️触顶":""}`;
}

function doForce(ctx: Slot[], C: SimConfig): string {
  const allContent = ctx.slice(1);
  const visibleTokens = allContent.reduce((s, x) => s + x.tokens, 0);
  const eff = effectiveRatio(C.FORCE_RATIO, C);
  let summary = Math.floor(visibleTokens / eff);
  const hardCap = Math.floor(C.WINDOW * 0.60);
  if (summary > hardCap) summary = hardCap;
  const n = calcCpCount(visibleTokens, C);
  const each = Math.floor(summary / n);
  const cps: Slot[] = [];
  for (let j = 0; j < n; j++) cps.push({ type: 'cp', ref: `fc${j+1}`, tokens: each, covered: Math.floor(visibleTokens / n) });
  ctx.length = 1; ctx.push(...cps);
  return `路径B ${(visibleTokens/1000).toFixed(0)}K→${n}段fc1-fc${n} ${(summary/1000).toFixed(1)}K (×${eff.toFixed(1)})`;
}

// ============================================================
// 消息流 JSON 生成
// ============================================================

interface JsonMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: { id: string; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

function expandSlotsToJson(ctx: Slot[], roundInfo: Map<number, { u: number; m: number; t: number; rt: string }>, startRef: number): { msgs: JsonMessage[]; nextRef: number } {
  const msgs: JsonMessage[] = [];
  let msgRef = startRef;

  for (const slot of ctx) {
    if (slot.type === 'sys') {
      msgs.push({
        role: "system",
        content: "你是基于多维度心理学模型...\n当前工作目录: /home/user/rust-web-app\n日期: 2026-12-09",
      });
    } else if (slot.type === 'cp') {
      msgs.push({
        role: "user",
        content: `[检查点 ${slot.ref}] 覆盖 ~${(slot.covered||0)/1000}K tokens 的对话摘要...<ctx ref="${slot.ref}"/>`,
      });
    } else if (slot.type === 'raw' && slot.round) {
      const info = roundInfo.get(slot.round);
      if (info) {
        msgRef++;
        msgs.push({
          role: "user",
          content: `[用户输入 第${slot.round}轮] ${info.rt}相关请求...<ctx ref="m${msgRef}"/>`,
        });
        msgRef++;
        if (info.t > 0) {
          const callId = `call_${msgRef}`;
          msgs.push({
            role: "assistant",
            content: `[助手响应 第${slot.round}轮] 处理${info.rt}...<ctx ref="m${msgRef}"/>`,
            tool_calls: [{ id: callId, function: { name: "read", arguments: `{"path":"src/example_${slot.round}.rs"}` } }],
          });
          msgRef++;
          msgs.push({
            role: "tool",
            tool_call_id: callId,
            content: `[工具结果 第${slot.round}轮] pub fn example_${slot.round}() { ... }<ctx ref="m${msgRef}"/>`,
          });
        } else {
          msgs.push({
            role: "assistant",
            content: `[助手响应 第${slot.round}轮] 处理${info.rt}...<ctx ref="m${msgRef}"/>`,
          });
        }
      }
    }
  }
  return { msgs, nextRef: msgRef };
}

function fmtJson(msgs: JsonMessage[]): string {
  const lines: string[] = ["["];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    const comma = i < msgs.length - 1 ? "," : "";
    if (m.tool_calls) {
      lines.push(`  { "role": "${m.role}", "content": ${JSON.stringify(m.content)}, "tool_calls": ${JSON.stringify(m.tool_calls)} }${comma}`);
    } else if (m.tool_call_id) {
      lines.push(`  { "role": "${m.role}", "tool_call_id": "${m.tool_call_id}", "content": ${JSON.stringify(m.content)} }${comma}`);
    } else {
      lines.push(`  { "role": "${m.role}", "content": ${JSON.stringify(m.content)} }${comma}`);
    }
  }
  lines.push("]");
  return lines.join('\n');
}

// ============================================================
// 主模拟
// ============================================================
function simulate(): void {
  _s = 42;
  const ctx: Slot[] = [{ type: 'sys', ref: 'sys', tokens: C.SYSTEM }];
  const roundInfo = new Map<number, { u: number; m: number; t: number; rt: string }>();
  let lastClipTotal = 0, hasCompacted = false, ignoredCount = 0;
  let pendingNudge: NudgeKind = null;
  let compactRound = 0, firstClipRound = 0, rebaseRound = 0, forceRound = 0;
  const N = 300;

  // 记录关键轮次的消息列表快照
  const snapshots: { round: number; label: string; msgs: JsonMessage[]; total: number }[] = [];
  let globalRef = 0;

  for (let round = 1; round <= N; round++) {
    const rt = pickRT();
    const u = rng(rt.uMin, rt.uMax), m = rng(rt.mMIN, rt.mMax), t = rng(rt.tMin, rt.tMax);
    roundInfo.set(round, { u, m, t, rt: rt.name });
    ctx.push({ type: 'raw', ref: `m${round}`, tokens: u + m + t, round });

    if (pendingNudge !== null) {
      const baseP = pendingNudge === 'compact' ? C.P_COMPACT : pendingNudge === 'clip' ? C.P_CLIP : C.P_REBASE;
      const effP = Math.min(1, baseP + ignoredCount * C.P_IGNORE_INC);
      if (rand() < effP) {
        ignoredCount = 0;
        switch (pendingNudge) {
          case 'compact': {
            if (compactRound === 0) compactRound = round;
            const detail = doCompact(ctx, C);
            lastClipTotal = totalTokens(ctx); hasCompacted = true;
            console.log(`\n// ─── compact @ round ${round}: ${detail}`);
            break;
          }
          case 'clip': {
            if (firstClipRound === 0) firstClipRound = round;
            const detail = doClip(ctx, C);
            lastClipTotal = totalTokens(ctx);
            console.log(`// ─── clip @ round ${round}: ${detail}`);
            break;
          }
          case 'rebase': {
            if (rebaseRound === 0) rebaseRound = round;
            const detail = doRebase(ctx, C);
            lastClipTotal = totalTokens(ctx); hasCompacted = false;
            console.log(`\n// ─── rebase @ round ${round}: ${detail}`);
            break;
          }
        }
      } else { ignoredCount++; }
      pendingNudge = null;
    }

    const total = totalTokens(ctx);
    if (total >= C.HARD_LIMIT) {
      if (forceRound === 0) forceRound = round;
      const detail = doForce(ctx, C);
      console.log(`\n// ─── FORCE @ round ${round}: ${detail}`);
      ignoredCount = 0; pendingNudge = null;
      lastClipTotal = totalTokens(ctx); hasCompacted = false;
    } else if (total >= C.REBASE_AT) {
      pendingNudge = 'rebase';
    } else if (total >= C.HEAVY_AT) {
      if (total - lastClipTotal >= C.CLIP_MIN_INC) pendingNudge = 'clip';
    } else if (total >= C.MEDIUM_AT) {
      if (total - lastClipTotal >= C.CLIP_MIN_INC) pendingNudge = 'clip';
    } else if (total >= C.COMPACT_AT) {
      if (!hasCompacted) pendingNudge = 'compact';
      else if (total - lastClipTotal >= C.CLIP_MIN_INC) pendingNudge = 'clip';
    }

    // 关键轮次快照
    if (round === 1 || round === compactRound || round === compactRound + 1 ||
        round === firstClipRound || round === rebaseRound || round === forceRound ||
        round === 40 || round === N) {
      const result = expandSlotsToJson(ctx, roundInfo, globalRef);
      globalRef = result.nextRef;
      snapshots.push({ round, label: `第 ${round} 轮`, msgs: result.msgs, total });
    }
  }

  // 输出快照
  for (const snap of snapshots) {
    console.log(`\n// === ${snap.label} ===`);
    console.log(`// total: ~${(snap.total/1000).toFixed(0)}K tokens, 使用率 ${(snap.total/C.WINDOW*100).toFixed(1)}%`);
    console.log(fmtJson(snap.msgs));
  }

  // 最终统计
  const finalTotal = totalTokens(ctx);
  console.log(`\n// ========== 最终统计 ==========`);
  console.log(`// 首次 compact: round ${compactRound}`);
  console.log(`// 首次 clip: round ${firstClipRound}`);
  console.log(`// 首次 rebase: round ${rebaseRound || '未触发'}`);
  console.log(`// 路径B: round ${forceRound || '未触发'}`);
  console.log(`// 最终上下文: ${(finalTotal/1000).toFixed(0)}K (${(finalTotal/C.WINDOW*100).toFixed(1)}%)`);
  const cpSlots = ctx.filter(s => s.type === 'cp');
  const rawSlots = ctx.filter(s => s.type === 'raw');
  console.log(`// cp: ${cpSlots.length}个/${(cpSlots.reduce((s,x)=>s+x.tokens,0)/1000).toFixed(0)}K, raw: ${rawSlots.length}个/${(rawSlots.reduce((s,x)=>s+x.tokens,0)/1000).toFixed(0)}K`);
}

simulate();

