---
name: mempal-skill
slug: mempal-skill
chinese-name: mempal 记忆系统技能
description: "给AI用的本地记忆系统，让AI在不同对话之间记住重要的事情，下次聊天不用从头解释。就像一个外挂大脑——AI可以把项目决策、技术方案、踩过的坑都存进去，下次遇到类似场景能自动回想起来。支持用自然语言搜索记忆（如'上次那个数据库连接池配置怎么调的'），也能按知识图谱查关联关系（如'这个bug跟之前哪个改动有关'），还能自动检查新信息跟已有记忆有没有矛盾，防止错误信息污染记忆库。跨会话保持项目知识和决策记录，让AI越用越了解你的项目。Use when: 每次开新对话AI都像失忆一样重新问项目背景、之前做的技术选型和设计决策找不到当时的讨论依据和上下文、多个AI工具协作时信息不互通各说各话、不确定某个结论是经过验证的还是随口说的需要溯源、需要在对话开始时快速恢复上次未完成任务的上下文。"
emoji: 🧠
---

<xml role="严格遵守人格角色定义" desc="技能：mempal 记忆系统">

<instruction spec="markdown">
此技能使用 **mempal** 记忆系统。mempal 是一个 cmd/powershell/git-bash 的命令行工具，在 Windows 下是 `mempal.exe`。

安装命令：`cargo install mempal`

配置文件：`~/.mempal/config.toml`（可选），数据库路径：`~/.mempal/palace.db`
</instruction>

<overview spec="markdown">
mempal 是一个 Rust 实现的本地记忆系统，专为 coding agent 设计。基于 SQLite (schema v9) + sqlite-vec 向量嵌入，提供 CLI 命令行工具和 MCP 协议两种使用方式。核心功能包括混合搜索（BM25+向量+RRF）、知识图谱（三元组，支持时间有效性）、跨项目隧道、代理日记、离线事实检查（冲突检测）。

能解决以下问题：

- 跨会话保持项目知识，查找历史决策依据
- 协作开发时传递上下文
- 验证决策一致性，避免重复错误
- 保存、检索和验证项目决策上下文
</overview>

<examples spec="markdown">
```
# 检查记忆系统状态
mempal status

# 获取最近上下文（项目唤醒）
mempal wake-up

# 获取分层上下文指导
mempal context "当前任务描述"

# 搜索记忆（BM25+向量混合）
mempal search "查询内容" --top-k 3

# 存入项目目录到记忆（ingest 扫描目录内容）
mempal ingest --wing project_name ./path/to/dir

# 知识图谱：添加三元组
mempal kg add "主语" "谓词" "宾语"

# 知识图谱：查询
mempal kg query --subject "X" --predicate "Y"

# 事实检查（从文件或 stdin 读取）
mempal fact-check ./file.txt
```
</examples>

<instruction spec="markdown">
如以上示例不能达成目的，使用 **mempal skill** 技能检索记忆系统，用关键词：`mempal`, `记忆系统`, `记忆检索`, `知识图谱`, `项目记忆`, `混合搜索`, `决策记录` 等检索。
</instruction>

<resources spec="markdown">
完整的说明文档在：

- `references/cli_commands.md` — 13类CLI命令完整参考
- `references/mcp_tools.md` — 20个MCP工具+选择矩阵
- `references/memory_protocol.md` — 17条MEMORY_PROTOCOL规则
- `references/triggers.md` — 触发信号表+自动触发
</resources>

</xml>
