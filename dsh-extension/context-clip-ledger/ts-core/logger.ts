// ts-core/logger.ts —— 可观测日志模块
//
// 设计原则：
//   - 零第三方依赖（node:fs + node:path）
//   - 异步追加，不阻塞主流程
//   - 日切文件，不无限增长
//   - 开发环境日志在项目 ./logs/，生产环境在插件安装目录 logs/
//
// 日志格式：[2026-12-11T09:41:43.123Z] [INFO] [Orchestrator] 消息内容

import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

// ============================================================================
// 类型
// ============================================================================

export type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR";

const LEVEL_RANK: Record<LogLevel, number> = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
};

export interface LoggerConfig {
  /** 日志目录（绝对路径）。不传则自动检测。 */
  logDir?: string;
  /** 最低输出级别，默认开发 DEBUG、生产 INFO */
  level?: LogLevel;
  /** 日志文件前缀，默认 "context-clip-ledger" */
  prefix?: string;
}

// ============================================================================
// Logger 实现
// ============================================================================

export class Logger {
  private logDir: string;
  private level: LogLevel;
  private prefix: string;
  private ready: Promise<void>;
  private dateStr: string = "";
  private pending: Promise<void>[] = [];

  constructor(config: LoggerConfig = {}) {
    this.prefix = config.prefix ?? "context-clip-ledger";
    this.level = config.level ?? (process.env.NODE_ENV === "development" ? "DEBUG" : "INFO");
    this.logDir = config.logDir ?? this.detectLogDir();
    this.ready = this.ensureDir();
  }

  /** 等待日志目录就绪 */
  async waitReady(): Promise<void> {
    await this.ready;
  }

  /** 等待当前所有日志写入完成（测试/审计用） */
  async flush(): Promise<void> {
    await this.ready;
    await Promise.all(this.pending.slice());
  }

  /** 当前日切日志文件路径 */
  logFile(): string {
    const today = new Date().toISOString().slice(0, 10);
    return join(this.logDir, `${this.prefix}-${today}.log`);
  }

  // ========== 级别方法 ==========

  debug(module: string, message: string, extra?: Record<string, unknown>): void {
    this.write("DEBUG", module, message, extra);
  }

  info(module: string, message: string, extra?: Record<string, unknown>): void {
    this.write("INFO", module, message, extra);
  }

  warn(module: string, message: string, extra?: Record<string, unknown>): void {
    this.write("WARN", module, message, extra);
  }

  error(module: string, message: string, extra?: Record<string, unknown>): void {
    this.write("ERROR", module, message, extra);
  }

  // ========== 内部 ==========

  private write(level: LogLevel, module: string, message: string, extra?: Record<string, unknown>): void {
    if (LEVEL_RANK[level] < LEVEL_RANK[this.level]) return;

    const now = new Date();
    const timestamp = now.toISOString();
    const today = now.toISOString().slice(0, 10);

    // 日切
    if (today !== this.dateStr) {
      this.dateStr = today;
    }

    const extraStr = extra ? " " + JSON.stringify(extra) : "";
    const line = `[${timestamp}] [${level}] [${module}] ${message}${extraStr}\n`;

    // 异步追加，不阻塞；flush() 可等待
    const p = this.ready.then(async () => {
      const file = join(this.logDir, `${this.prefix}-${today}.log`);
      try {
        await appendFile(file, line);
      } catch {
        // 静默失败：日志写入失败不应影响业务
      }
    });
    this.pending.push(p);
    void p.finally(() => {
      const i = this.pending.indexOf(p);
      if (i >= 0) this.pending.splice(i, 1);
    });
  }

  private async ensureDir(): Promise<void> {
    try {
      await mkdir(this.logDir, { recursive: true });
    } catch {
      // 目录已存在或权限不足
    }
  }

  /** 自动检测日志目录 */
  private detectLogDir(): string {
    const home = process.env.HOME || process.env.USERPROFILE || "/tmp";
    return `${home}/.agents/logs/context-clip-ledger`;
  }
}

// ============================================================================
// 全局单例
// ============================================================================

let _instance: Logger | null = null;

/** 获取全局 Logger 实例 */
export function getLogger(config?: LoggerConfig): Logger {
  if (!_instance) {
    _instance = new Logger(config);
  }
  return _instance;
}

/** 重置全局实例（测试用） */
export function resetLogger(): void {
  _instance = null;
}
