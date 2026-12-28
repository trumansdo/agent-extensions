// ts-core/native.ts —— napi 绑定加载（ESM；按平台解析，失败即抛错）
//
// 放在 ts-core/ 而不是 src/：src/ 是 Rust crate 的目录，那里只应有 .rs。
//
// 只有一份实现：Rust + napi。这个模块只负责"把 .node 找出来并实例化"，
// 找不到/加载失败就抛一个带原因的错误 —— 没有 null 分支，也没有第二条加载路径。

import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ClipLedgerEngine } from "./engine.ts";

export type { ClipLedgerEngine };

const here = fileURLToPath(new URL(".", import.meta.url));
const req = createRequire(import.meta.url);

function candidateNames(): string[] {
  const platform = process.platform;
  const arch = process.arch;
  const tag =
    platform === "win32"
      ? `win32-${arch}-msvc`
      : platform === "darwin"
        ? `darwin-${arch}`
        : `linux-${arch}-gnu`;
  return [`clip_ledger.${tag}.node`, `clip_ledger.${platform}-${arch}.node`, "clip_ledger.node"];
}

/**
 * 加载并实例化原生引擎。失败时抛错，错误信息里带三样东西：
 * 失败原因、尝试过的路径、下一步该做什么（构建命令）。
 */
export function loadNativeEngine(configJson: string): ClipLedgerEngine {
  const pluginRoot = join(here, "..");
  // 标准构建产物在 dist/；根目录仅兼容旧本地构建。
  const roots = [join(pluginRoot, "dist"), join(process.cwd(), "dist"), pluginRoot, process.cwd()];
  const tried: string[] = [];
  let reason = "no_candidate_file";

  const explicit = process.env.CLIP_LEDGER_NATIVE_PATH?.trim();
  const candidates: string[] = [];
  if (explicit) candidates.push(explicit);
  for (const name of candidateNames()) {
    for (const root of roots) candidates.push(join(root, name));
  }

  for (const p of candidates) {
    tried.push(p);
    if (!existsSync(p)) continue;
    try {
      const mod = req(p) as { ClipLedger: new (configJson: string) => ClipLedgerEngine };
      return new mod.ClipLedger(configJson);
    } catch (err) {
      reason = `${p}: ${String(err)}`;
    }
  }

  throw new Error(
    `native_engine_unavailable: ${reason}\n` +
      `尝试过：\n  ${tried.join("\n  ")}\n` +
      `先构建：node scripts/build-native.mjs（或 npm run build）`,
  );
}
