---
type: outline
role: terminal-outline
scope: agent工具
contains: 笔记列表、关键词索引
description: agent工具领域 — agent使用的各类工具（MCP、CLI）的踩坑、限制与使用技巧
---

# agent工具 — 领域大纲

## 笔记列表

### ast-grep二元表述法重写手册-20260713-1300-001.md
- 类型: workflow
- 标签: ast-grep/ast-grep, binary-expression/二元表述法, skill-writing/技能手册编写, testing/测试验证, PowerShell/PowerShell, Rust/Rust
- 路径: `notes/ast-grep二元表述法重写手册-20260713-1300-001.md`
- 状态: active
- 摘要: 在iced源码库实测ast-grep 0.42.3全部命令/参数（含第二轮6项补充：test全参数/new子命令/strictness6种/no-ignore6种/scan参数补充/test调试），用二元表述法重写skill手册。run--selector非独立过滤、scan pattern不能单用、scan不支持--heading、valid/invalid语义确认

### markitdown-mcp返回空原因分析-20260524-2352-004.md
- 类型: trap
- 标签: markitdown/markitdown, PDF/PDF, OCR/OCR, MCP/MCP, tool-limitation/工具限制, troubleshooting/故障排查
- 路径: `notes/markitdown-mcp返回空原因分析-20260524-2352-004.md`
- 状态: active
- 摘要: markitdown-mcp 对扫描件PDF返回空——无内置OCR能力，非配置问题
