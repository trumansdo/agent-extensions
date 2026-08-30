---
type: framework
scene: "对 @opencode-ai/plugin v1.18.1 源码分析，输出完整开发参考笔记"
trigger: "需要开发 @opencode-ai 插件时；需要了解 opencode Hooks/tool/事件系统时；需要对比 v1/v2 effect/v2 promise 三套 API 时"
importance: 4
strength: 100.0
last_recalled: 2026-07-15
created: 2026-07-15 20:29
updated: 2026-07-15 20:29
tags:
  - opencode-plugin/opencode插件
  - hooks/钩子系统
  - event-system/事件系统
  - tool-factory/工具工厂
  - Effect-TS/Effect-TS
  - API-analysis/API分析
  - type-definitions/类型定义
  - reference/开发参考
status: active
source: scratch/notes/→domains/opencode/notes/
---

# @opencode-ai/plugin v1.18.1 API 分析经验笔记

> 本笔记记录分析过程和可复用经验，具体 API 细节见 `docs/opencode-plugin-hooks-tool-event-笔记.md`

## 分析路径（可复用）

```
npm install @opencode-ai/plugin
  → dist/index.d.ts（v1 主入口，322行）
  → dist/tool.d.ts（tool()工厂，60行）
  → dist/v2/effect/（Effect-TS 版，~20个.d.ts文件）
  → dist/v2/promise/（Promise 版，同 effect 结构）
  → package.json（确认依赖: effect beta.83 + zod）
```

### 关键检索策略

| 策略 | 效果 | 建议 |
|------|------|------|
| 本地 `dist/` 类型文件优先 | ✅ 最完整可靠 | 先 npm install，源码 > npm registry |
| context7 快速概览 | ⚠️ 覆盖有限（仅 v1 公开 API） | 仅用作初筛，v2 必须读源码 |
| node_modules 目录漫游 | ✅ 发现 v2/effect + v2/promise 双版本 | 系统性扫描整个 dist/ 目录 |
| package.json 依赖分析 | ✅ 确认 Effect-TS beta.83 + Zod | 从依赖推测架构风格 |

## 核心发现摘要

1. **三套插件体系并存**：
   - v1 `Hooks`（22个可选钩子，4组生命周期）
   - v2 effect（Effect-TS，Stream 事件订阅）
   - v2 promise（同 v2 结构，Promise 替代 Effect）
2. **tool() 工厂** 采用 Zod schema 驱动参数校验，`tool.schema === z`
3. **事件系统** 不支持自定义事件，类型完全由 SDK 预定义（v1: 30+ 事件，v2: 60+ 事件）
4. **v2 核心模式**：`Hooks<Spec>` 泛型工厂 + `Registration` 可取消注册

## 可复用经验

### 分析第三方 Node.js 包 API 的一般流程

1. **本地安装** → `npm install <pkg>` 获取最新版本
2. **入口扫描** → 读 `package.json` 的 `main`/`exports` 确定入口点
3. **类型文件遍历** → `dist/*.d.ts` 读取所有接口定义
4. **多版本识别** → 检查 `dist/v2/`、`dist/v1/` 等子目录
5. **依赖分析** → 通过 `peerDependencies` 判断技术栈（effect/zod 等）
6. **交叉验证** → context7 用于查文档，源码用于确认细节
7. **结构化输出** → 按主题分章 + 表格对比 + 附录文件索引

### 多版本 API 对比策略

- **独立章节 + 对比表格**：将 v1/v2 effect/v2 promise 分别追踪
- **差异点表格**：核心类型/返回类型/额外领域的差异一目了然
- **事件系统追踪**：从 Event 联合类型的定义追踪到 SDK 源码（gen/types.gen.d.ts）
- **生命周期图**：将 22 个钩子按调用顺序排列为流程图

### 事件系统分析要点

- 追踪 `Event` 类型的定义来源 → SDK 的 `gen/types.gen.d.ts`
- 确认是否可扩展 → 检查类型是联合类型（不可扩展）还是接口（可继承）
- v1 vs v2 事件粒度对比 → v2 增加了步骤生命周期级别的精确事件

## 生成笔记索引

最终输出文件：`docs/opencode-plugin-hooks-tool-event-笔记.md`
- 730行，7章节
- 基于本地源码，无推测性内容
- 包含完整源码文件索引（附录）
