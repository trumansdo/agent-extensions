/**
 * all-events-logger · events.ts
 *
 * DSH（DeepSeek Harness）全部已声明扩展点事件注册表。
 * 来源：官方 docs/event-producer-consumer.md（事件生产者-消费者矩阵，脚本自动生成），
 * 已对照仓库 master@cd5ef814（2026-08-28, dsh-0.1.2-alpha.1 release）本地源码校准。
 *
 * Cordis dispatch 模式语义（docs/cordis-primer.md / cordis-tutorial 04-events）：
 *   emit      —— 同步广播，不等待监听器、无返回值。观察零风险。
 *   waterfall —— around-middleware：监听器收到 (...args, next)，
 *                【必须调用并返回 next()】否则短路整个管道（veto），
 *                静默吞掉 harness 默认行为。观察型监听器铁律：return next()。
 *   serial    —— 顺序执行，第一个返回非 null/false/undefined 的监听器胜出并停止。
 *                观察型监听器必须【返回 undefined】，否则劫持决策。
 *   parallel  —— 并行等待所有监听器完成。观察零风险。
 */

/** waterfall 事件（13 个）：监听器签名 (...args, next)，必须 return next() */
export const WATERFALL_EVENTS = [
  'agent/pre-step',
  'agent/request',
  'agent/request-error',
  'approval/request',
  'fs/edit-intent',
  'fs/write-intent',
  'llm/stream',
  'session-telemetry/record',
  'system-prompt/assemble',
  'tools/code-dispatch-log',
  'tools/execute',
  'tools/post-execute',
  'tools/pre-execute',
] as const

/** serial 事件（1 个）：无 next，监听器返回值参与决策，观察时必须返回 undefined */
export const SERIAL_EVENTS = [
  'agent/turn-stopping',
] as const

/** parallel 事件（1 个）：并行等待，观察零风险 */
export const PARALLEL_EVENTS = [
  'session/flush',
] as const

/**
 * emit 事件（41 个，含 session/event）。
 * 其中 session/event 是【全量持久事件总线】——所有持久会话事件
 * （turn/*、step/*、user/message、assistant/*、tool/* 等）都通过它广播，
 * 是观察"模型可见事实流"的主入口，本插件对它做专门的高亮处理。
 */
export const EMIT_EVENTS = [
  'agent-loop/config-start-failed',
  'agent-preset/selected',
  'agent/created',
  'agent/disposed',
  'agent/error',
  'agent/inbox/claimed',
  'agent/inbox/discarded',
  'agent/inbox/inserted',
  'agent/session-start',
  'agent/status',
  'commands/change',
  'cordis/dynamic-package',
  'cordis/dynamic-retract',
  'cordis/inspect-query',
  'cordis/inspect-query-resolved',
  'cordis/request-run',
  'cordis/request-run-resolved',
  'credentials/updated',
  'domain/changed',
  'fs/observed',
  'goal/changed',
  'llm/adapters-updated',
  'session/created',
  'session/disposed',
  'session/event',
  'settings/document-updated',
  'settings/updated',
  'skills/change',
  'subagent/end',
  'subagent/provider-added',
  'subagent/provider-removed',
  'subagent/start',
  'system-prompt/change',
  'tools/change',
  'tools/result',
  'workflow/agent-end',
  'workflow/agent-start',
  'workflow/end',
  'workflow/log',
  'workflow/phase',
  'workflow/start',
] as const

/** 全部事件总数（56 = 41 emit + 13 waterfall + 1 serial + 1 parallel） */
export const TOTAL_DECLARED_EVENTS =
  EMIT_EVENTS.length + WATERFALL_EVENTS.length + SERIAL_EVENTS.length + PARALLEL_EVENTS.length
