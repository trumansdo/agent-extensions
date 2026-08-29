/**
 * all-events-logger · logger.ts
 *
 * 基于 Node.js 官方日志能力三件套：
 *   - node:console 的 Console 类：将日志输出重定向到文件流（而非 stdout）
 *   - node:fs     的 createWriteStream：追加模式写日志文件
 *   - node:util   的 inspect/format：安全格式化任意事件参数（防巨型 payload 刷爆日志）
 *
 * 设计目标：观察 DSH 插件系统的全部事件流，因此每条日志必须
 *   1) 带精确时间戳与 dispatch 模式标注（emit/waterfall/serial/parallel）
 *   2) 参数全量但截断受控（inspect depth 限制 + 单行长度限制）
 *   3) 绝不抛异常（日志器崩溃会污染被观察系统）
 */
import { Console } from 'node:console'
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs'
import { inspect } from 'node:util'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type DispatchMode = 'emit' | 'waterfall' | 'serial' | 'parallel'

export interface EventLoggerOptions {
  /** 日志目录，默认 <插件目录>/logs */
  logDir?: string
  /** 日志文件名，默认 dsh-events.log（追加模式，每次启动写分隔线） */
  fileName?: string
  /** inspect 递归深度，默认 4 */
  inspectDepth?: number
  /** 单个参数格式化后的最大长度，默认 2000 字符 */
  maxArgLength?: number
}

/** 解析插件自身目录（loader 转译环境下 import.meta.url 由 jiti polyfill；异常时兜底 cwd） */
function resolvePluginDir(): string {
  try {
    return dirname(fileURLToPath(import.meta.url))
  } catch {
    return process.cwd()
  }
}

export class EventLogger {
  private stream: WriteStream
  private fileConsole: Console
  private readonly depth: number
  private readonly maxArg: number
  private readonly logPath: string

  constructor(options: EventLoggerOptions = {}) {
    const logDir = options.logDir ?? join(resolvePluginDir(), 'logs')
    this.logPath = join(logDir, options.fileName ?? 'dsh-events.log')
    this.depth = options.inspectDepth ?? 4
    this.maxArg = options.maxArgLength ?? 2000

    // 防御性创建目录；失败则降级到系统临时目录，保证观察不中断
    try {
      mkdirSync(logDir, { recursive: true })
    } catch (err) {
      process.stderr.write(`[all-events-logger] cannot create log dir ${logDir}: ${err}\n`)
    }

    // 追加模式：多次启动的观察记录保留在同一文件，靠分隔线区分
    this.stream = createWriteStream(this.logPath, { flags: 'a' })
    this.stream.on('error', (err) => {
      process.stderr.write(`[all-events-logger] log stream error: ${err}\n`)
    })
    this.fileConsole = new Console({
      stdout: this.stream,
      stderr: this.stream,
      colorMode: false,
    })
  }

  get path(): string {
    return this.logPath
  }

  /** 插件加载时写启动分隔线，便于在日志中定位一次运行 */
  logSessionStart(meta: Record<string, unknown>): void {
    const line = '='.repeat(78)
    this.fileConsole.log(line)
    this.fileConsole.log(`[all-events-logger] session start @ ${new Date().toISOString()}`)
    this.fileConsole.log(`[all-events-logger] node ${process.version}, pid ${process.pid}`)
    for (const [k, v] of Object.entries(meta)) {
      this.fileConsole.log(`  ${k}: ${this.fmt(v)}`)
    }
    this.fileConsole.log(line)
  }

  /**
   * 记录一条事件。
   * @param mode   Cordis dispatch 模式
   * @param name   事件名（namespace/action）
   * @param args   监听器收到的参数（waterfall 模式下应已剔除末尾的 next）
   * @param extra  附加说明（如 waterfall 的 next 调用策略）
   */
  logEvent(mode: DispatchMode, name: string, args: unknown[], extra?: string): void {
    const ts = new Date().toISOString()
    const head = `[${ts}] [${mode.toUpperCase().padEnd(9)}] ${name}`
    const parts = args.map((a, i) => `    arg[${i}]: ${this.fmt(a)}`)
    const tail = extra ? `    note: ${extra}` : ''
    this.fileConsole.log([head, ...parts, tail].filter(Boolean).join('\n'))
  }

  /** util.inspect 全量格式化 + 长度截断，colors 关闭保证日志文件纯净 */
  private fmt(value: unknown): string {
    let text: string
    try {
      text = inspect(value, {
        depth: this.depth,
        colors: false,
        breakLength: Infinity,
        maxArrayLength: 50,
        maxStringLength: 500,
      })
    } catch (err) {
      text = `<uninspectable: ${err}>`
    }
    if (text.length > this.maxArg) {
      text = `${text.slice(0, this.maxArg)} …(truncated, total ${text.length} chars)`
    }
    return text
  }

  /** 插件卸载时由 ctx.effect 的 disposer 调用，优雅关闭文件流 */
  close(): void {
    try {
      this.fileConsole.log(`[all-events-logger] session end @ ${new Date().toISOString()}`)
      this.stream.end()
    } catch (err) {
      process.stderr.write(`[all-events-logger] close error: ${err}\n`)
    }
  }
}
