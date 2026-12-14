// ts-pi/extension.ts —— PI pi-agent 扩展入口（骨架）
//
// ContextClipLedger 的 PI 适配层。
// 待实现：pi-agent extension 生命周期绑定。

export const name = "context-clip-ledger";

export interface ClipLedgerConfig {
  dbPath: string;
  modelId?: string;
}

// TODO: 实现 PI extension 入口
// - 加载原生模块
// - 创建 SessionStore / ConfigResolver / PluginOrchestrator
// - 绑定 pi-agent 生命周期钩子
// - 注册 ctx_clip / ctx_compact / ctx_rebase 工具
