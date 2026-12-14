// context-clip-ledger · index.ts —— DSH 插件入口（薄转发）
//
// 所有业务逻辑在 ts-dsh/ 与 ts-core/ 中；这里只做 cordis 插件入口约定。

export { name, apply } from "./ts-dsh/plugin.ts";
export type { ClipLedgerConfig } from "./ts-dsh/plugin.ts";
