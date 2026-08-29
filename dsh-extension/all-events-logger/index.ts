/**
 * all-events-logger · index.ts —— DSH（DeepSeek Harness）插件入口
 *
 * 目标：监听 DSH 全部 56 个已声明扩展点事件 + session/event 全量持久事件总线，
 *       用 Node.js 官方日志能力（node:console / node:fs / node:util）写入日志文件，
 *       供学习观察 DSH 插件系统的事件流。
 *
 * 官方插件模式（docs/user/develop/basic/index.md）：
 *   - 插件 = 导出 apply(ctx: Context) 的 TypeScript 模块
 *   - export const name 提供可读标识
 *   - ctx.on() 注册的监听器随插件卸载自动清理（effect 语义）
 *   - ctx.effect(() => disposer) 处理需要显式释放的资源（此处：日志文件流）
 *
 * 加载方式（cordis.yml patch，见同目录 cordis.yml；入口为本文件，与 package.json 同级）：
 *   dsh web --patch <本插件目录>/cordis.yml
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'

// 拉入各域包的 Typed Events 声明合并（declaration merging）。
// import type {} 在运行时零开销，仅让下方事件名字符串获得类型检查与文档提示。
// 包名已通过 npm registry 验证存在（@deepseek-ai/dsh-* 均为 dsh 依赖树成员）。
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-user-questions'

import { EventLogger } from './src/logger.ts'
import {
  EMIT_EVENTS,
  PARALLEL_EVENTS,
  SERIAL_EVENTS,
  TOTAL_DECLARED_EVENTS,
  WATERFALL_EVENTS,
} from './src/events.ts'

export const name = 'all-events-logger'

/** 宽松监听器形状：批量元编程注册时的统一签名 */
type LooseListener = (...args: unknown[]) => unknown

/**
 * 单点类型断言注册器（全插件唯一的类型断言点）。
 *
 * Cordis 的 ctx.on<K extends keyof Events>(event: K, listener: Events[K])
 * 要求监听器签名与具体事件精确匹配。本插件批量注册 56 个事件且只做观察
 * （参数以 util.inspect 全量输出，不解读语义），在 for 循环中联合 K 无法收窄，
 * 故集中在此断言为宽松签名。若只监听个别事件，请直接写
 * ctx.on('tools/result', (exec, result) => {...}) 获得完整类型推导。
 */
function observe(ctx: Context, event: string, listener: LooseListener): void {
  ;(ctx.on as unknown as (e: string, l: LooseListener) => unknown)(event, listener)
}

export function apply(ctx: Context): void {
  // 日志目录固定在插件根目录（本文件所在目录）下的 logs/
  const pluginRoot = dirname(fileURLToPath(import.meta.url))
  const logger = new EventLogger({ logDir: join(pluginRoot, 'logs') })
  logger.logSessionStart({
    plugin: name,
    declaredEvents: TOTAL_DECLARED_EVENTS,
    cwd: process.cwd(),
    node: process.version,
  })

  // ── emit 事件（41 个）：同步广播，不等待、无返回值，观察零风险 ──
  // session/event 在下方单独高亮注册，循环中跳过避免重复记录
  for (const event of EMIT_EVENTS) {
    if (event === 'session/event') continue
    observe(ctx, event, (...args) => {
      logger.logEvent('emit', event, args)
    })
  }

  // ── session/event：全量持久事件总线 ──
  // 所有持久会话事实（turn/*、step/*、user/message、assistant/*、tool/* 等）
  // 都通过它广播——这是观察"模型可见事实流"的主入口（"Model-visible means logged"）
  observe(ctx, 'session/event', (...args) => {
    logger.logEvent('emit', 'session/event', args, 'persistent event bus: all durable session facts')
  })

  // ── waterfall 事件（13 个）：around-middleware ──
  // 铁律（官方 standing rule）：观察型监听器【必须调用并返回 next()】，
  // 否则短路整个管道、静默吞掉 harness 默认行为（veto）。
  // waterfall 调用约定：最后一个参数永远是 next。
  for (const event of WATERFALL_EVENTS) {
    observe(ctx, event, (...args: unknown[]) => {
      const next = args.at(-1)
      if (typeof next !== 'function') {
        // 防御分支：约定被破坏时无法委托，只能放弃并留下显式痕迹
        logger.logEvent('waterfall', event, args, 'WARNING: next() not found at last argument — cannot delegate')
        return undefined
      }
      logger.logEvent('waterfall', event, args.slice(0, -1), 'delegating via next()')
      return (next as (...n: unknown[]) => unknown)()
    })
  }

  // ── serial 事件（1 个）：agent/turn-stopping ──
  // serial 语义：按序执行，第一个返回非 null/false/undefined 的监听器胜出并停止。
  // 观察型监听器必须返回 undefined，否则劫持 harness 的 turn 停止决策。
  for (const event of SERIAL_EVENTS) {
    observe(ctx, event, (...args: unknown[]) => {
      logger.logEvent('serial', event, args, 'returning undefined to not hijack the decision')
      return undefined
    })
  }

  // ── parallel 事件（1 个）：session/flush ──
  // parallel 语义：等待所有监听器完成，观察零风险
  for (const event of PARALLEL_EVENTS) {
    observe(ctx, event, (...args: unknown[]) => {
      logger.logEvent('parallel', event, args)
      return undefined
    })
  }

  // ── 生命周期：插件卸载时优雅关闭日志文件流（flush + end）──
  ctx.effect(() => () => logger.close())
}
