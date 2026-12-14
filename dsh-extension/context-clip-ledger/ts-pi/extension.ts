// ts-pi/extension.ts —— PI pi-agent 扩展入口（骨架，未启用）
//
// ContextClipLedger 的 PI 适配层。目标：与 DSH 共用 ts-core 的规划器、闸门、
// 剪报框定与工具契约；权威仍是宿主 session log，不建立 SQLite 权威库。
// 待实现：pi-agent extension 生命周期绑定与宿主 log / token 计量适配。

export const name = "context-clip-ledger";

export interface ClipLedgerConfig {
  modelId?: string;
  protectedRounds?: number;
  contextWindow?: number;
}

// TODO: 绑定 pi-agent 生命周期：
// - 从宿主消息历史构造 surface 快照并做 token 计量
// - 调用 ts-core/gate 与 surface-plan 生成版面 / 落页
// - 复用 ts-core/tool-definitions.ts 注册剪报工具
