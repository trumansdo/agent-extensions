// ts-dsh/plugin.ts —— DSH cordis 插件入口（薄封装）
//
// 真正的接入逻辑在 adapter.ts；这里只负责 cordis 生命周期。
// 插件配置（cordis.yml 的 config: 或 profile patch）：
//   dbPath      SQLite 路径，默认 ~/.agents/data/clip_ledger.db
//   modelId     模型 id，默认 deepseek-chat
//   sessionId   固定会话 id；headless 复测必须设置
//   logDir      日志目录，默认 ~/.agents/logs/context-clip-ledger

import type { Context } from "@deepseek-ai/cordis";
import { createClipLedgerRuntime, type AdapterOptions } from "./adapter.ts";

export const name = "context-clip-ledger";

export type ClipLedgerConfig = AdapterOptions;

export function apply(ctx: Context, config: ClipLedgerConfig = {}): void {
  const runtime = createClipLedgerRuntime(ctx as never, config);
  ctx.effect(() => () => {
    runtime.dispose();
  });
}
