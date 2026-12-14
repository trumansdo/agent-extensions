// context-clip-ledger · index.ts —— DSH 插件入口（薄转发）
//
// 所有业务逻辑在 ts-dsh/plugin.ts 中。
// 此文件仅做 re-export，保持 cordis 插件入口约定。

export { name, apply } from "./ts-dsh/plugin.ts";
export type { ClipLedgerConfig } from "./ts-dsh/plugin.ts";
