// ts-dsh/text-ref-numbering.ts —— 请求层与宿主投影共用的 m 编号纯函数
//
// 单一规则源：请求层与宿主投影共用同一套 m 编号语法/提取/归一化规则。
// 请求层负责分配并落 text-ref record，投影只按记录或原始 m 标签展示，
// 从而保证最终 HTTP 请求里的 <ctx ref="mN" /> 与 companion 可视化 ctxRefs 绝对一致。

const CTX_REF_GLOBAL = /<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))\s*\/?>/gu;
const M_REF_PATTERN = /^m(\d+)$/u;

export function mRefNumber(ref: string): number | null {
  const match = M_REF_PATTERN.exec(ref.trim());
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) ? value : null;
}

export function textBlockCountOfMessage(message: { content?: unknown }): number {
  if (!Array.isArray(message.content)) return 0;
  let count = 0;
  for (const block of message.content) {
    if (block === null || typeof block !== "object") continue;
    const record = block as { type?: unknown; text?: unknown };
    if (record.type === "text" && typeof record.text === "string") count += 1;
  }
  return count;
}

/** 每个 text block 末尾已有的规范 m 编号；任一 block 缺失则返回 null。 */
export function extractedMRefsOfMessage(message: { content?: unknown }): string[] | null {
  if (!Array.isArray(message.content)) return null;
  const refs: string[] = [];
  let textCount = 0;
  for (const block of message.content) {
    if (block === null || typeof block !== "object") continue;
    const record = block as { type?: unknown; text?: unknown };
    if (record.type !== "text" || typeof record.text !== "string") continue;
    textCount += 1;
    let found: string | null = null;
    for (const match of record.text.matchAll(CTX_REF_GLOBAL)) {
      const raw = (match[1] ?? match[2] ?? "").trim();
      if (mRefNumber(raw) !== null) found = raw;
    }
    if (found === null) return null;
    refs.push(found);
  }
  return textCount === 0 ? null : refs;
}

export function usedMRefsInMap(ctxRefs: Record<string, readonly string[]>): Set<string> {
  const used = new Set<string>();
  for (const refs of Object.values(ctxRefs)) {
    for (const ref of refs) {
      if (mRefNumber(ref) !== null) used.add(ref);
    }
  }
  return used;
}

export function maxMRefNumberInMap(ctxRefs: Record<string, readonly string[]>): number {
  let max = 0;
  for (const refs of Object.values(ctxRefs)) {
    for (const ref of refs) {
      const value = mRefNumber(ref);
      if (value !== null && value > max) max = value;
    }
  }
  return max;
}

/** 记录覆盖时按当前上下文归一化，避免与其它消息重号。 */
export function normalizeMRefsForSeq(
  ctxRefs: Record<string, readonly string[]>,
  seqKey: string,
  refs: readonly string[],
): string[] {
  if (!refs.some((ref) => mRefNumber(ref) !== null)) return [...refs];
  let max = 0;
  const usedElsewhere = new Set<string>();
  for (const [key, list] of Object.entries(ctxRefs)) {
    if (key === seqKey) continue;
    for (const ref of list) {
      const value = mRefNumber(ref);
      if (value !== null) {
        if (value > max) max = value;
        usedElsewhere.add(ref);
      }
    }
  }
  for (const ref of refs) {
    const value = mRefNumber(ref);
    if (value !== null && value > max) max = value;
  }
  let next = max + 1;
  const result: string[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    if (mRefNumber(ref) === null) {
      result.push(ref);
      continue;
    }
    if (!usedElsewhere.has(ref) && !seen.has(ref)) {
      result.push(ref);
      seen.add(ref);
      continue;
    }
    let candidate = `m${next}`;
    while (usedElsewhere.has(candidate) || seen.has(candidate)) {
      next += 1;
      candidate = `m${next}`;
    }
    result.push(candidate);
    seen.add(candidate);
    next += 1;
  }
  return result;
}

/** 为一条非 system/assistant 消息分配 m 编号；无 text block 返回 null。 */
export function allocateMRefsForMessage(
  message: { content?: unknown },
  ctxRefs: Record<string, readonly string[]>,
  nextM: number,
): { refs: string[]; nextM: number } | null {
  const count = textBlockCountOfMessage(message);
  if (count === 0) return null;
  const used = usedMRefsInMap(ctxRefs);
  const extracted = extractedMRefsOfMessage(message);
  let next = nextM;
  if (
    extracted !== null
    && new Set(extracted).size === extracted.length
    && extracted.every((ref) => !used.has(ref))
  ) {
    for (const ref of extracted) {
      const value = mRefNumber(ref);
      if (value !== null) next = Math.max(next, value + 1);
    }
    return { refs: extracted, nextM: next };
  }
  const refs: string[] = [];
  for (let index = 0; index < count; index += 1) {
    let ref = `m${next++}`;
    while (used.has(ref)) ref = `m${next++}`;
    used.add(ref);
    refs.push(ref);
  }
  return { refs, nextM: next };
}