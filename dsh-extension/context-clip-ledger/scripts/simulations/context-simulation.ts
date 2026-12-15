/**
 * ContextClipLedger 离线阈值推演脚本（不是测试，不是参数权威）
 * 当前实现参数以 ts-core/config.ts 与 docs/ContextClipLedger规格-机制与参数.md 为准。
 *
 * 上下文增长数值模拟 v5 — 三操作模型
 *
 * 规则（全部数值来自 SimConfig，以下为默认示例）：
 *   baseMark   20%  基础区边界；compact/clip 不触碰，rebase 可覆盖
 *   compactAt  40%  Total > compactAt 且本 epoch 未 compact → 压 [frontier, Total−T]
 *   ceiling    70%  Floor = S+C+T < ceiling → clip；Floor >= ceiling → rebase
 *   T               最近 PROTECTED_ROUNDS 轮原文，三种操作都不触碰（force 例外）
 *   force           Total + max_tokens + reasoningReserve > WINDOW 时兜底，仍不满足则 reject
 *
 * 运行: node test/context-simulation.ts [rounds]
 *       node test/context-simulation.ts --sweep
 */

interface SimConfig {
  label: string;
  WINDOW: number;
  SYSTEM: number;
  MAX_TOKENS: number;
  REASONING_RESERVE: number;
  NUDGE_TOKENS: number;
  EMERGENCY_HINT_TOKENS: number;

  // 三操作锚点（比例）
  BASE_MARK: number;    // 20%
  COMPACT_AT: number;   // 40%
  CEILING: number;      // 70%
  CLIP_FLOOR_RATIO: number; // clip 的下界：低于此值静默（默认 = COMPACT_AT）

  PROTECTED_ROUNDS: number;

  // 压缩比：原始 / 摘要（值越大压越狠）
  COMPACT_RATIO: number;
  CLIP_RATIO: number;
  REBASE_RATIO: number;
  FORCE_RATIO: number;

  // 检查点粒度：每 xK 原始内容 → 1 个检查点
  CP_GRANULARITY: number;
  CP_GRANULARITY_FACTOR: number;

  // 模型服从概率
  P_COMPACT: number;
  P_CLIP: number;
  P_REBASE: number;
  P_IGNORE_INC: number;

  CLIP_MIN_INC: number;
}

const DEFAULT: SimConfig = {
  label: "默认",
  WINDOW: 1_000_000,
  SYSTEM: 2_880,
  MAX_TOKENS: 32_000,
  REASONING_RESERVE: 8_000,
  NUDGE_TOKENS: 300,
  EMERGENCY_HINT_TOKENS: 300,

  BASE_MARK: 0.20,
  COMPACT_AT: 0.40,
  CEILING: 0.70,
  CLIP_FLOOR_RATIO: 0.40,

  PROTECTED_ROUNDS: 6,

  COMPACT_RATIO: 3.0,
  CLIP_RATIO: 6.0,
  REBASE_RATIO: 16.0,
  FORCE_RATIO: 4.0,

  CP_GRANULARITY: 50,
  CP_GRANULARITY_FACTOR: 1.0,

  P_COMPACT: 0.85,
  P_CLIP: 0.80,
  P_REBASE: 0.70,
  P_IGNORE_INC: 0.05,

  CLIP_MIN_INC: 30_000,
};

// ============================================================
// 价格模型（DeepSeek 官网 2026-12-09，per 1M tokens）
// ============================================================

interface PriceConfig {
  label: string;
  hit: number;
  miss: number;
  output: number;
}

const PRICE_FLASH_NONPEAK: PriceConfig = { label: "Flash非高峰", hit: 0.003, miss: 0.15, output: 0.60 };
const PRICE_FLASH_PEAK: PriceConfig    = { label: "Flash高峰",   hit: 0.006, miss: 0.30, output: 1.20 };
const PRICE_PRO_NONPEAK: PriceConfig   = { label: "Pro非高峰",   hit: 0.022, miss: 0.66, output: 1.98 };
const PRICE_PRO_PEAK: PriceConfig      = { label: "Pro高峰",     hit: 0.044, miss: 1.32, output: 3.96 };

interface CostTracker {
  hitTokens: number;
  missTokens: number;
  outputTokens: number;
  totalHit: number;
  totalMiss: number;
  totalOutput: number;
  roundCosts: number[];
}

function newCostTracker(): CostTracker {
  return { hitTokens: 0, missTokens: 0, outputTokens: 0, totalHit: 0, totalMiss: 0, totalOutput: 0, roundCosts: [] };
}

function costForRound(ct: CostTracker, price: PriceConfig): number {
  return ct.hitTokens / 1e6 * price.hit + ct.missTokens / 1e6 * price.miss + ct.outputTokens / 1e6 * price.output;
}

function commitRound(ct: CostTracker, price: PriceConfig): number {
  const c = costForRound(ct, price);
  ct.totalHit += ct.hitTokens;
  ct.totalMiss += ct.missTokens;
  ct.totalOutput += ct.outputTokens;
  ct.roundCosts.push(c);
  ct.hitTokens = 0; ct.missTokens = 0; ct.outputTokens = 0;
  return c;
}

function totalCost(ct: CostTracker, price: PriceConfig): number {
  return ct.totalHit / 1e6 * price.hit + ct.totalMiss / 1e6 * price.miss + ct.totalOutput / 1e6 * price.output;
}

// ============================================================
// 数据结构
// ============================================================

interface Slot {
  type: "sys" | "cp" | "raw";
  ref: string;
  tokens: number;
  round?: number;
  covered?: number;
}

type NudgeKind = "compact" | "clip" | "rebase" | null;

interface RT {
  name: string; prob: number;
  uMin: number; uMax: number;
  mMIN: number; mMax: number;
  tMin: number; tMax: number;
}

const RTS: RT[] = [
  { name: "纯对话",   prob: 0.20, uMin: 80,  uMax: 400,  mMIN: 400,  mMax: 1500, tMin: 0,     tMax: 0 },
  { name: "轻工具",   prob: 0.40, uMin: 100, uMax: 400,  mMIN: 600,  mMax: 2000, tMin: 800,   tMax: 5000 },
  { name: "中工具",   prob: 0.28, uMin: 150, uMax: 500,  mMIN: 800,  mMax: 2500, tMin: 4000,  tMax: 15000 },
  { name: "重工具",   prob: 0.10, uMin: 150, uMax: 500,  mMIN: 1000, mMax: 3000, tMin: 12000, tMax: 40000 },
  { name: "构建测试", prob: 0.02, uMin: 80,  uMax: 300,  mMIN: 400,  mMax: 1500, tMin: 25000, tMax: 100000 },
];

let _s = 42;
function rand(): number { _s = (_s * 1664525 + 1013904223) >>> 0; return (_s >>> 0) / 0xFFFFFFFF; }
function rng(min: number, max: number): number { return Math.floor(min + rand() * (max - min + 1)); }
function pickRT(): RT { let r = rand(); let cum = 0; for (const rt of RTS) { cum += rt.prob; if (r < cum) return rt; } return RTS[RTS.length - 1]!; }

// ============================================================
// 账本helper
// ============================================================

function totalTokens(ctx: Slot[]): number { return ctx.reduce((s, x) => s + x.tokens, 0); }
function sysTokens(ctx: Slot[]): number { return ctx.filter(s => s.type === "sys").reduce((s, x) => s + x.tokens, 0); }
function cpTokens(ctx: Slot[]): number { return ctx.filter(s => s.type === "cp").reduce((s, x) => s + x.tokens, 0); }
function firstRawIdx(ctx: Slot[]): number { return ctx.findIndex(s => s.type === "raw"); }

/** 最近 PROTECTED_ROUNDS 条 raw 的下标集合（保护区） */
function protectedRawIndices(ctx: Slot[], C: SimConfig): Set<number> {
  const set = new Set<number>();
  let count = 0;
  for (let i = ctx.length - 1; i >= 0; i--) {
    if (ctx[i]!.type === "raw") {
      set.add(i); count++;
      if (count >= C.PROTECTED_ROUNDS) break;
    }
  }
  return set;
}

function protectedBoundary(ctx: Slot[], C: SimConfig): number {
  const set = protectedRawIndices(ctx, C);
  if (set.size === 0) return -1;
  return Math.min(...set);
}

function tailTokens(ctx: Slot[], C: SimConfig): number {
  let sum = 0;
  for (const i of protectedRawIndices(ctx, C)) sum += ctx[i]!.tokens;
  return sum;
}

/** 不可压缩底座：sys + cp + 保护区 */
function floorTokens(ctx: Slot[], C: SimConfig): number {
  return sysTokens(ctx) + cpTokens(ctx) + tailTokens(ctx, C);
}

/** 最后一个检查点之后的位置 */
function chainEndIdx(ctx: Slot[]): number {
  let last = -1;
  for (let i = 0; i < ctx.length; i++) if (ctx[i]!.type === "cp") last = i;
  return last + 1;
}

/** 累计 token 达到 target 的第一个槽位下标 */
function idxAtToken(ctx: Slot[], target: number): number {
  if (target <= 0) return 0;
  let acc = 0;
  for (let i = 0; i < ctx.length; i++) {
    acc += ctx[i]!.tokens;
    if (acc >= target) return i;
  }
  return ctx.length;
}

/** 压缩前沿：max(baseMark, 链尾) */
function frontierIdx(ctx: Slot[], C: SimConfig): number {
  return Math.max(idxAtToken(ctx, C.BASE_MARK * C.WINDOW), chainEndIdx(ctx));
}

function effectiveRatio(baseRatio: number, C: SimConfig): number {
  const factor = 1.0 + (C.CP_GRANULARITY - 50) / 50 * C.CP_GRANULARITY_FACTOR;
  return baseRatio * Math.max(0.5, factor);
}

function calcCpCount(rawTokens: number, C: SimConfig): number {
  return Math.max(1, Math.ceil(rawTokens / (C.CP_GRANULARITY * 1000)));
}

let g_stablePrefixAfterCompression = 0;

// ============================================================
// 压缩操作
// ============================================================

function doCompact(ctx: Slot[], C: SimConfig): string {
  const boundary = protectedBoundary(ctx, C);
  if (boundary < 0) { g_stablePrefixAfterCompression = totalTokens(ctx); return "无可压缩区间"; }
  const start = frontierIdx(ctx, C);
  if (start >= boundary) { g_stablePrefixAfterCompression = totalTokens(ctx); return "无可压缩区间"; }

  const toCompress: Slot[] = [];
  const indices: number[] = [];
  for (let i = start; i < boundary; i++) {
    const s = ctx[i]!;
    if (s.type === "raw") { toCompress.push(s); indices.push(i); }
  }
  if (toCompress.length === 0) { g_stablePrefixAfterCompression = totalTokens(ctx); return "无可压缩区间"; }

  const rawTokens = toCompress.reduce((s, x) => s + x.tokens, 0);
  const eff = effectiveRatio(C.COMPACT_RATIO, C);
  const summary = Math.floor(rawTokens / eff);
  const n = calcCpCount(rawTokens, C);
  const each = Math.floor(summary / n);

  const cps: Slot[] = [];
  for (let j = 0; j < n; j++) cps.push({ type: "cp", ref: `seg${j + 1}`, tokens: each, covered: Math.floor(rawTokens / n) });

  g_stablePrefixAfterCompression = ctx.slice(0, indices[0]!).reduce((s, x) => s + x.tokens, 0);
  ctx.splice(indices[0]!, indices[indices.length - 1]! - indices[0]! + 1, ...cps);
  return `${(rawTokens / 1000).toFixed(0)}K→${n}段 ${(summary / 1000).toFixed(1)}K (×${eff.toFixed(1)})`;
}

function doClip(ctx: Slot[], C: SimConfig): string {
  const boundary = protectedBoundary(ctx, C);
  if (boundary < 0) { g_stablePrefixAfterCompression = totalTokens(ctx); return "无可压缩区间"; }
  const start = frontierIdx(ctx, C);
  if (start >= boundary) { g_stablePrefixAfterCompression = totalTokens(ctx); return "无可压缩区间"; }

  const toCompress: Slot[] = [];
  const indices: number[] = [];
  for (let i = start; i < boundary; i++) {
    const s = ctx[i]!;
    if (s.type === "raw") { toCompress.push(s); indices.push(i); }
  }
  if (toCompress.length === 0) { g_stablePrefixAfterCompression = totalTokens(ctx); return "无可压缩区间"; }

  const rawTokens = toCompress.reduce((s, x) => s + x.tokens, 0);
  const eff = effectiveRatio(C.CLIP_RATIO, C);
  const summary = Math.floor(rawTokens / eff);
  const n = calcCpCount(rawTokens, C);
  const each = Math.floor(summary / n);

  const cps: Slot[] = [];
  for (let j = 0; j < n; j++) cps.push({ type: "cp", ref: `c${j + 1}`, tokens: each, covered: Math.floor(rawTokens / n) });

  g_stablePrefixAfterCompression = ctx.slice(0, indices[0]!).reduce((s, x) => s + x.tokens, 0);
  ctx.splice(indices[0]!, indices[indices.length - 1]! - indices[0]! + 1, ...cps);
  return `${(rawTokens / 1000).toFixed(0)}K→${n}段 ${(summary / 1000).toFixed(1)}K (×${eff.toFixed(1)})`;
}

function doRebase(ctx: Slot[], C: SimConfig): string {
  const keep = protectedRawIndices(ctx, C);
  const compressibleIndices: number[] = [];
  for (let i = 1; i < ctx.length; i++) if (!keep.has(i)) compressibleIndices.push(i);

  const visible = compressibleIndices.reduce((s, i) => s + ctx[i]!.tokens, 0);
  if (visible <= 0) { g_stablePrefixAfterCompression = totalTokens(ctx); return "无可压缩区间"; }

  const scale = Math.log10(Math.max(1, visible / 100_000));
  const eff = effectiveRatio(C.REBASE_RATIO, C) * (1 + scale * 0.25);
  let summary = Math.floor(visible / eff);
  const softCap = Math.floor(C.WINDOW * 0.65);
  const capped = summary > softCap;
  if (capped) summary = softCap;

  const n = calcCpCount(visible, C);
  const each = Math.floor(summary / n);

  const cps: Slot[] = [];
  for (let j = 0; j < n; j++) cps.push({ type: "cp", ref: `R${j + 1}`, tokens: each, covered: Math.floor(visible / n) });

  const kept = [...keep].sort((a, b) => a - b).map(i => ctx[i]!);
  g_stablePrefixAfterCompression = sysTokens(ctx);
  ctx.splice(1, ctx.length - 1, ...cps, ...kept);
  return `可见${(visible / 1000).toFixed(0)}K→${n}段R1-R${n} ${(summary / 1000).toFixed(1)}K (×${eff.toFixed(1)})${capped ? " ⚠️触顶" : ""}`;
}

function doForce(ctx: Slot[], C: SimConfig): string {
  const keep = protectedRawIndices(ctx, C);
  const compressibleIndices: number[] = [];
  for (let i = 1; i < ctx.length; i++) if (!keep.has(i)) compressibleIndices.push(i);

  const visible = compressibleIndices.reduce((s, i) => s + ctx[i]!.tokens, 0);
  if (visible <= 0) { g_stablePrefixAfterCompression = totalTokens(ctx); return "无可压缩区间"; }

  const eff = effectiveRatio(C.FORCE_RATIO, C);
  let summary = Math.floor(visible / eff);
  const hardCap = Math.floor(C.WINDOW * 0.60);
  if (summary > hardCap) summary = hardCap;

  const n = calcCpCount(visible, C);
  const each = Math.floor(summary / n);

  const cps: Slot[] = [];
  for (let j = 0; j < n; j++) cps.push({ type: "cp", ref: `fc${j + 1}`, tokens: each, covered: Math.floor(visible / n) });

  const kept = [...keep].sort((a, b) => a - b).map(i => ctx[i]!);
  g_stablePrefixAfterCompression = sysTokens(ctx);
  ctx.splice(1, ctx.length - 1, ...cps, ...kept);
  return `路径B force_soft ${(visible / 1000).toFixed(0)}K→${n}段fc1-fc${n} ${(summary / 1000).toFixed(1)}K (×${eff.toFixed(1)})`;
}

function doEmergencyClear(ctx: Slot[], C: SimConfig): string {
  // 清 C+R，保留 S + 当前 user + 保护区 T，插入检索 hint
  const keep = protectedRawIndices(ctx, C);
  const kept = [...keep].sort((a, b) => a - b).map(i => ctx[i]!);
  const hint: Slot = { type: "sys", ref: "hint", tokens: C.EMERGENCY_HINT_TOKENS };
  g_stablePrefixAfterCompression = ctx[0]?.tokens ?? C.SYSTEM;
  ctx.splice(1, ctx.length - 1, hint, ...kept);
  return `emergency clear: 保留 S+T (hint ${C.EMERGENCY_HINT_TOKENS}t)`;
}

// ============================================================
// 单次运行
// ============================================================

interface RunResult {
  label: string;
  compact: number; clip: number; rebase: number; force: number; rejected: number; emergency: number;
  finalPct: number; finalTokens: number; floorTokens: number;
  avgUtilPct: number; avgUtilSteadyPct: number; p50UtilPct: number; p95UtilPct: number; avgFloorPct: number;
  cpCount: number; cpTokens: number; rawTokens: number; tailTokens: number; totalProduced: number;
  totalHitK: number; totalMissK: number; totalOutputK: number;
  costFlashNonpeak: number; costFlashPeak: number; costProNonpeak: number; costProPeak: number;
  avgCostPerRound: number;
}

function runSilent(C: SimConfig, N: number): RunResult {
  _s = 42;
  const ctx: Slot[] = [{ type: "sys", ref: "sys", tokens: C.SYSTEM }];
  let msgRef = 1;
  let lastClipTotal = 0;
  let hasCompacted = false;
  let cntCompact = 0, cntClip = 0, cntRebase = 0, cntForce = 0, cntReject = 0, cntEmergency = 0;
  let totalU = 0, totalM = 0, totalT = 0, ignoredCount = 0;
  let pendingNudge: NudgeKind = null;
  const ct = newCostTracker();
  let hadCompressionLastRound = false;
  const utilSamples: number[] = [];
  const floorSamples: number[] = [];

  for (let round = 1; round <= N; round++) {
    const rt = pickRT();
    const u = rng(rt.uMin, rt.uMax), m = rng(rt.mMIN, rt.mMax), t = rng(rt.tMin, rt.tMax);
    totalU += u; totalM += m; totalT += t;

    const nudgeCost = pendingNudge ? C.NUDGE_TOKENS : 0;
    const ctxBeforeAdd = totalTokens(ctx);

    if (hadCompressionLastRound) {
      ct.hitTokens = g_stablePrefixAfterCompression;
      ct.missTokens = Math.max(0, ctxBeforeAdd - g_stablePrefixAfterCompression) + u + m + t + nudgeCost;
    } else {
      ct.hitTokens = ctxBeforeAdd;
      ct.missTokens = u + m + t + nudgeCost;
    }
    ct.outputTokens = m;
    hadCompressionLastRound = false;

    ctx.push({ type: "raw", ref: `m${msgRef++}`, tokens: u + m + t, round });

    // 模型执行上一轮挂起的 nudge（概率服从）
    if (pendingNudge !== null) {
      const baseP = pendingNudge === "compact" ? C.P_COMPACT : pendingNudge === "clip" ? C.P_CLIP : C.P_REBASE;
      const effP = Math.min(1, baseP + ignoredCount * C.P_IGNORE_INC);
      if (rand() < effP) {
        ignoredCount = 0;
        switch (pendingNudge) {
          case "compact":
            doCompact(ctx, C); cntCompact++; lastClipTotal = totalTokens(ctx); hasCompacted = true; hadCompressionLastRound = true; break;
          case "clip":
            doClip(ctx, C); cntClip++; lastClipTotal = totalTokens(ctx); hadCompressionLastRound = true; break;
          case "rebase":
            doRebase(ctx, C); cntRebase++; lastClipTotal = totalTokens(ctx); hasCompacted = false; hadCompressionLastRound = true; break;
        }
      } else {
        ignoredCount++;
      }
      pendingNudge = null;
    }

    let total = totalTokens(ctx);
    let floor = floorTokens(ctx, C);

    // 硬不变量：这一次请求装得下吗？
    if (total + nudgeCost + C.MAX_TOKENS + C.REASONING_RESERVE > C.WINDOW) {
      doForce(ctx, C);
      cntForce++; hasCompacted = false; lastClipTotal = totalTokens(ctx); hadCompressionLastRound = true;
      pendingNudge = null;
      total = totalTokens(ctx);
      floor = floorTokens(ctx, C);
      if (total + C.MAX_TOKENS + C.REASONING_RESERVE > C.WINDOW) {
        doEmergencyClear(ctx, C);
        cntEmergency++; hasCompacted = false; lastClipTotal = totalTokens(ctx); hadCompressionLastRound = true;
        pendingNudge = null;
        total = totalTokens(ctx);
        floor = floorTokens(ctx, C);
        if (total + C.MAX_TOKENS + C.REASONING_RESERVE > C.WINDOW) cntReject++;
      }
    }

    // 决定下一轮 nudge
    if (floor >= C.CEILING * C.WINDOW) {
      pendingNudge = "rebase";
    } else if (total > C.COMPACT_AT * C.WINDOW && !hasCompacted) {
      pendingNudge = "compact";
    } else if (total >= C.CLIP_FLOOR_RATIO * C.WINDOW && floor < C.CEILING * C.WINDOW && total - lastClipTotal >= C.CLIP_MIN_INC) {
      pendingNudge = "clip";
    } else {
      pendingNudge = null;
    }

    utilSamples.push(total / C.WINDOW * 100);
    floorSamples.push(floor / C.WINDOW * 100);

    commitRound(ct, PRICE_FLASH_NONPEAK);
  }

  const finalTotal = totalTokens(ctx);
  const cpSlots = ctx.filter(s => s.type === "cp");
  const rawSlots = ctx.filter(s => s.type === "raw");
  const avg = (a: number[]) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
  const pct = (a: number[], p: number) => {
    if (!a.length) return 0;
    const sorted = [...a].sort((x, y) => x - y);
    return sorted[Math.min(sorted.length - 1, Math.floor(p / 100 * sorted.length))]!;
  };
  const steadyStart = Math.floor(N / 2);
  const steadyUtil = utilSamples.slice(steadyStart);
  return {
    label: C.label,
    compact: cntCompact, clip: cntClip, rebase: cntRebase, force: cntForce, rejected: cntReject, emergency: cntEmergency,
    finalPct: finalTotal / C.WINDOW * 100, finalTokens: finalTotal,
    floorTokens: floorTokens(ctx, C),
    avgUtilPct: avg(utilSamples),
    avgUtilSteadyPct: avg(steadyUtil),
    p50UtilPct: pct(utilSamples, 50),
    p95UtilPct: pct(utilSamples, 95),
    avgFloorPct: avg(floorSamples),
    cpCount: cpSlots.length, cpTokens: cpSlots.reduce((s, x) => s + x.tokens, 0),
    rawTokens: rawSlots.reduce((s, x) => s + x.tokens, 0),
    tailTokens: tailTokens(ctx, C),
    totalProduced: totalU + totalM + totalT,
    totalHitK: ct.totalHit / 1000, totalMissK: ct.totalMiss / 1000, totalOutputK: ct.totalOutput / 1000,
    costFlashNonpeak: totalCost(ct, PRICE_FLASH_NONPEAK),
    costFlashPeak: totalCost(ct, PRICE_FLASH_PEAK),
    costProNonpeak: totalCost(ct, PRICE_PRO_NONPEAK),
    costProPeak: totalCost(ct, PRICE_PRO_PEAK),
    avgCostPerRound: totalCost(ct, PRICE_FLASH_NONPEAK) / N,
  };
}

// ============================================================
// Sweep
// ============================================================

function printRow(r: RunResult, col1: string, w1: number): void {
  console.log(
    `${col1.padEnd(w1)} ${String(r.compact).padStart(7)} ${String(r.clip).padStart(7)} ${String(r.rebase).padStart(7)} ${String(r.force).padStart(7)} ${String(r.rejected).padStart(7)} ${(r.finalPct.toFixed(1) + "%").padStart(8)} ${(r.avgUtilSteadyPct.toFixed(1) + "%").padStart(7)} ${(r.finalTokens / 1000).toFixed(0).padStart(7)}K ${String(r.cpCount).padStart(6)} ${(r.cpTokens / 1000).toFixed(0).padStart(7)}K ${(r.rawTokens / 1000).toFixed(0).padStart(7)}K ${(r.totalProduced / 1000).toFixed(0).padStart(8)}K ${r.costFlashNonpeak.toFixed(4).padStart(9)} ${r.avgCostPerRound.toFixed(6).padStart(10)}`
  );
}

function sweep(): void {
  const N = 2000;
  const hdr = `${"参数".padEnd(24)} ${"compact".padStart(7)} ${"clip".padStart(7)} ${"rebase".padStart(7)} ${"路径B".padStart(7)} ${"reject".padStart(7)} ${"最终%".padStart(8)} ${"均%".padStart(7)} ${"最终K".padStart(8)} ${"cp数".padStart(6)} ${"cpK".padStart(8)} ${"rawK".padStart(8)} ${"总产K".padStart(9)} ${"总价$".padStart(9)} ${"均价$/轮".padStart(10)}`;
  console.log("=".repeat(140));
  console.log(`ContextClipLedger 参数扫描 — 每配置 ${N} 轮，1M 窗口，三操作模型`);
  console.log("=".repeat(140));

  console.log("\n【维度 0】COMPACT_AT × CEILING（触发线 × 天花板）");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const ca of [0.35, 0.40, 0.45, 0.50]) {
    for (const ce of [0.65, 0.70, 0.75]) {
      if (ca >= ce) continue;
      const cfg = { ...DEFAULT, label: `compact=${(ca * 100).toFixed(0)}% ceiling=${(ce * 100).toFixed(0)}%`, COMPACT_AT: ca, CEILING: ce };
      printRow(runSilent(cfg, N), cfg.label, 24);
    }
  }

  console.log("\n【维度 0b】CLIP_FLOOR_RATIO（clip 下界：低于此值静默）");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const v of [0, 0.30, 0.35, 0.40, 0.45, 0.50]) {
    const cfg = { ...DEFAULT, label: `clipFloor=${(v * 100).toFixed(0)}%`, CLIP_FLOOR_RATIO: v };
    printRow(runSilent(cfg, N), cfg.label, 24);
  }

  console.log("\n【维度 0c】目标 70%：compact × clipFloor × ceiling");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const ca of [0.50, 0.60, 0.70]) {
    for (const cf of [0.55, 0.60, 0.65]) {
      for (const ce of [0.75, 0.80, 0.85]) {
        if (cf >= ce) continue;
        const cfg = {
          ...DEFAULT,
          label: `C${(ca * 100).toFixed(0)}/F${(cf * 100).toFixed(0)}/H${(ce * 100).toFixed(0)}`,
          COMPACT_AT: ca,
          CLIP_FLOOR_RATIO: cf,
          CEILING: ce,
        };
        printRow(runSilent(cfg, N), cfg.label, 24);
      }
    }
  }

  console.log("\n【维度 0d】弱 compact：C70/F60/F65/H80 × COMPACT_RATIO");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const cf of [0.60, 0.65]) {
    for (const cr of [1.5, 2, 2.5, 3, 4]) {
      const cfg = {
        ...DEFAULT,
        label: `C70/F${(cf * 100).toFixed(0)}/H80 CR=${cr}`,
        COMPACT_AT: 0.70,
        CLIP_FLOOR_RATIO: cf,
        CEILING: 0.80,
        COMPACT_RATIO: cr,
      };
      printRow(runSilent(cfg, N), cfg.label, 24);
    }
  }

  console.log("\n【维度 0e】整体上移：BASE_MARK × COMPACT_AT（clip 下界=compactAt）");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const bm of [0.20, 0.30, 0.40, 0.50]) {
    for (const ca of [0.40, 0.50, 0.60, 0.70]) {
      if (bm >= ca) continue;
      const ce = Math.max(0.70, ca + 0.10);
      const cfg = {
        ...DEFAULT,
        label: `B${(bm * 100).toFixed(0)}/C${(ca * 100).toFixed(0)}/H${(ce * 100).toFixed(0)}`,
        BASE_MARK: bm,
        COMPACT_AT: ca,
        CLIP_FLOOR_RATIO: ca,
        CEILING: ce,
      };
      printRow(runSilent(cfg, N), cfg.label, 24);
    }
  }

  console.log("\n【维度 1】CLIP_RATIO — 日常增量压缩力度（原始/摘要，值越大压越狠）");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const v of [2, 3, 4, 5, 6, 8, 10]) {
    const cfg = { ...DEFAULT, label: `CLIP_RATIO=${v}`, CLIP_RATIO: v };
    printRow(runSilent(cfg, N), `每${v}K→1K摘要`, 24);
  }

  console.log("\n【维度 2】COMPACT_RATIO — 首次大规模压缩力度（原始/摘要）");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const v of [2, 3, 4, 5, 6]) {
    const cfg = { ...DEFAULT, label: `COMPACT_RATIO=${v}`, COMPACT_RATIO: v };
    printRow(runSilent(cfg, N), `每${v}K→1K摘要`, 24);
  }

  console.log("\n【维度 3】REBASE_RATIO — 全量重整压缩力度（原始/摘要）");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const v of [8, 12, 16, 20, 24]) {
    const cfg = { ...DEFAULT, label: `REBASE_RATIO=${v}`, REBASE_RATIO: v };
    printRow(runSilent(cfg, N), `每${v}K→1K摘要`, 24);
  }

  console.log("\n【维度 4】CP_GRANULARITY — 检查点粗细（每 xK 原始内容切 1 个检查点）");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const v of [10, 25, 50, 100, 200]) {
    const cfg = { ...DEFAULT, label: `CP_GRANULARITY=${v}K`, CP_GRANULARITY: v, CP_GRANULARITY_FACTOR: 0.5 };
    printRow(runSilent(cfg, N), `每${v}K→1个检查点`, 24);
  }

  console.log("\n【维度 5】交叉 CLIP_RATIO × CP_GRANULARITY");
  console.log("-".repeat(140)); console.log(hdr); console.log("-".repeat(140));
  for (const cr of [3, 4, 5, 6]) {
    for (const cpg of [25, 50, 100]) {
      const cfg = { ...DEFAULT, label: `CLIP=${cr} CP粒度=${cpg}K`, CLIP_RATIO: cr, CP_GRANULARITY: cpg, CP_GRANULARITY_FACTOR: 0.5 };
      printRow(runSilent(cfg, N), cfg.label, 24);
    }
  }

  console.log("\n" + "=".repeat(140));
}

// ============================================================
// 入口
// ============================================================

const args = process.argv.slice(2);
if (args.includes("--sweep")) {
  sweep();
} else {
  const N = parseInt(args[0] ?? "", 10) || 300;
  const r = runSilent(DEFAULT, N);
  console.log(`${N} 轮: compact:${r.compact} clip:${r.clip} rebase:${r.rebase} 路径B:${r.force} reject:${r.rejected} emergency:${r.emergency}`);
  console.log(`最终: ${r.cpCount}cp/${(r.cpTokens / 1000).toFixed(0)}K + ${(r.rawTokens / 1000).toFixed(0)}Kraw = ${(r.finalTokens / 1000).toFixed(0)}K (${r.finalPct.toFixed(1)}%) | Floor=${(r.floorTokens / 1000).toFixed(0)}K | Tail=${(r.tailTokens / 1000).toFixed(0)}K`);
  console.log(`利用率: 后50%平均 ${r.avgUtilSteadyPct.toFixed(1)}% | 全程平均 ${r.avgUtilPct.toFixed(1)}% | p50 ${r.p50UtilPct.toFixed(1)}% | p95 ${r.p95UtilPct.toFixed(1)}% | 平均Floor ${r.avgFloorPct.toFixed(1)}%`);
  console.log(`成本: Flash非高峰 $${r.costFlashNonpeak.toFixed(4)} | Flash高峰 $${r.costFlashPeak.toFixed(4)} | Pro非高峰 $${r.costProNonpeak.toFixed(4)} | Pro高峰 $${r.costProPeak.toFixed(4)}`);
  console.log(`均价: $${r.avgCostPerRound.toFixed(6)}/轮 (Flash非高峰)`);
  console.log(`Token: 命中${(r.totalHitK / 1000).toFixed(1)}M | 未命中${(r.totalMissK / 1000).toFixed(1)}M | 输出${(r.totalOutputK / 1000).toFixed(1)}M`);
  console.log(`命中率: ${(r.totalHitK / (r.totalHitK + r.totalMissK) * 100).toFixed(1)}%`);
}

