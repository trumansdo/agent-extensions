// ts-dsh/plugin.ts —— DSH cordis 插件入口
//
// 本插件向 composition 提供唯一的 ctx.compaction backend。
// 它不再 monkey-patch 任何宿主方法，也不再使用 SQLite 作权威存储：
// 会话日志 + sessionData State Map 就是权威。

import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-session-projection";
import {
  ClipLedgerCompactionEngine,
  type ClipLedgerConfig,
} from "./compaction-engine.ts";
import { loadClipLedgerConfig } from "./config-file.ts";
import { createClipLedgerSurfaceProjectionDefinition } from "./surface-projection.ts";

export const name = "context-clip-ledger";

export type { ClipLedgerConfig };

export function apply(ctx: Context, config: ClipLedgerConfig = {}): void {
  ctx.plugin(ClipLedgerCompactionEngine, config);
  const protectedRounds = loadClipLedgerConfig(config).runtime.protection.recentRounds;
  const surfaceProjection = createClipLedgerSurfaceProjectionDefinition(protectedRounds);
  // 发布当前 surface 的节点 seq 顺序与保护区轮数，供剪报上下文视图准确还原真实接口消息与色条。
  ctx.inject(["sessionProjections"], (scope) => {
    scope.effect(() => {
      let active = true;
      let handle: { dispose(): Promise<void> } | undefined;
      const pending = scope.sessionProjections.register(surfaceProjection);
      void pending.then((registered) => {
        if (active) handle = registered;
        else void registered.dispose();
      }).catch((error: unknown) => {
        scope.logger.warn("context-clip-ledger: failed to register clipLedgerSurface projection: %s", String(error));
      });
      return () => {
        active = false;
        if (handle !== undefined) void handle.dispose();
      };
    }, "context-clip-ledger: clipLedgerSurface projection");
  });
}
