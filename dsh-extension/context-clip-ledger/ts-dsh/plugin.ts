// ts-dsh/plugin.ts —— DSH cordis 插件入口
//
// 本插件向 composition 提供唯一的 ctx.compaction backend。
// 它不再 monkey-patch 任何宿主方法，也不再使用 SQLite 作权威存储：
// 会话日志 + sessionData State Map 就是权威。

import type { Context } from "@deepseek-ai/cordis";
import {
  ClipLedgerCompactionEngine,
  type ClipLedgerConfig,
} from "./compaction-engine.ts";

export const name = "context-clip-ledger";

export type { ClipLedgerConfig };

export function apply(ctx: Context, config: ClipLedgerConfig = {}): void {
  ctx.plugin(ClipLedgerCompactionEngine, config);
}
