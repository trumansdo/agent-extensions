---
type: config
scene: "用户查询 opencode 源码中 plugin 是否可以按 agent 限定激活范围"
trigger: "用户询问 opencode.jsonc 中 plugin 配置与 agent 激活的关系"
importance: 3
strength: 100.0
last_recalled: 2026-07-15
created: 2026-07-15 14:00
updated: 2026-07-15 14:00
tags:
  - opencode/opencode
  - plugin/插件
  - agent/代理
  - activation/激活
  - permission/权限
  - config/配置
status: active
---

# opencode plugin 按 agent 限定激活范围查询结果

## 问题
opencode 中，plugin/MCP Server 配置是否可以指定只在某个 agent 下激活？

## 答案

### 直接结论：Plugin/MCP 自身没有 agent 级别激活字段

`opencode.jsonc` 中的 `plugin` 和 `mcp` 配置**没有**任何类似 `agentsAllowed`、`scopedAgents`、`agents` 的字段。Plugin 和 MCP Server 一旦配置就是**全局加载**的。

相关的 Schema 定义路径：
- `packages/core/src/v1/config/plugin.ts` — Spec = `string | [string, Options]`，仅包名+选项
- `packages/core/src/v1/config/mcp.ts` — Local = `{type, command, cwd, environment, enabled, timeout}`，Remote = `{type, url, enabled, headers, oauth, timeout}`，均无 agent 相关字段
- `packages/core/src/v1/config/config.ts` — `plugin: Array<Spec>` 和 `mcp: Record<string, Local|Remote>` 均直接是顶层字段

### 替代方案：通过 Permission/Tools 间接控制工具可见性

虽然 plugin/MCP 无法限定 agent，但**它们暴露的工具**可以通过权限系统在 agent 级别控制：

**方案 A：`tools` 字段（V1，已废弃）**
```jsonc
{
  "tools": {
    "my-mcp*": false          // 全局禁用
  },
  "agent": {
    "my-agent": {
      "tools": {
        "my-mcp*": true       // 在特定 agent 中启用
      }
    }
  }
}
```

**方案 B：`permission` 字段（推荐）**
```jsonc
{
  "permission": {
    "my-mcp*": "deny"         // 全局禁用
  },
  "agent": {
    "my-agent": {
      "permission": {
        "my-mcp*": "allow"    // 在特定 agent 中允许
      }
    }
  }
}
```

### 权限解析流程

1. `Permission.merge()` 合并 agent 级别 + 全局的权限规则
2. `Permission.disabled()` 使用 `findLast` 检查每个工具的最后一条匹配规则
3. 若规则为 `deny` → 该工具被禁用，从可见列表中移除

核心代码：
- `packages/opencode/src/permission/index.ts` — `disabled()` 函数（line 204-214）
- `packages/opencode/src/session/llm/request.ts` — `resolveTools()` 函数（line 208-214）

### Agent 配置 Schema

V1 agent (`packages/core/src/v1/config/agent.ts`)：
- `tools: Record<string, boolean>` — deprecated，自动迁移到 permission
- `permission: ConfigPermissionV1.Info` — 推荐方式

V2 agent (`packages/core/src/config/agent.ts`)：
- `permissions: Permission.Ruleset` — 仅新方式

### 局限性

此方案是**工具级别的限制**，不是 plugin/MCP Server 本身级别的限制。Plugin 和 MCP Server 仍然会在启动时加载，只是其工具对特定 agent 不可见。Plugin 的 hooks、events 等非工具能力不受此控制。
