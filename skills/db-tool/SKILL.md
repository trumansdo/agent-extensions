---
name: db-tool
description: "命令行数据库操作工具，支持SELECT查询和INSERT、UPDATE、DELETE等DML操作，Oracle优先但可扩展至MySQL、PostgreSQL等关系型数据库。通过exe同级目录的binconfig.toml配置文件管理多个数据库连接（开发、测试、生产环境），每个连接可指定独立的Oracle Instant Client路径以支持多版本Oracle客户端共存。不启用连接池，每次操作独立连接，避免多版本Oracle Client冲突。输出格式支持JSON、CSV、Table三种，查询结果可直接用于程序处理或人工阅读。Use when: 查询数据库验证数据状态或排查问题、查看表结构（列名、类型、索引）和列出Schema下所有表、执行DML操作并通过命令行提交、导出查询结果为结构化JSON/CSV供后续分析、切换开发测试生产等多个数据库连接。"
---

<xml role="严格遵守人格角色定义" desc="技能：数据库操作工具">

<instruction spec="markdown">
此技能使用 `db_tool` 命令行工具。

可执行文件位置：`~/.agents/data/bin/db_tool.exe`（Windows）或 `~/.agents/data/bin/db_tool`（Linux/Mac）。调用时请使用该绝对路径。

安装方式：基于 ai_cli 库，预编译二进制，直接运行。需在 exe 同级目录放置 `binconfig.toml` 配置文件。
</instruction>

<overview spec="markdown">
数据库操作工具，支持 SELECT 查询和 INSERT/UPDATE/DELETE 操作（execute 支持 --sql 多次指定，统一事务 commit）。当前实现 Oracle，通过 DbConnector/DbConnection trait 可扩展 MySQL、PostgreSQL 等。通过 exe 同级目录的 binconfig.toml 配置多个数据库连接，每个连接可指定独立的 Oracle Instant Client 路径以支持多版本共存。不启用连接池，每次操作独立连接，避免多版本 Oracle Client 冲突。

能解决以下问题：

- 需要查询数据库获取结构化数据（JSON/CSV/Table）
- 需要通过命令行执行 INSERT/UPDATE/DELETE 操作
- 需要快速查看表有哪些列、什么类型、有什么索引
- 需要列出某个 Schema 下所有表
- 需要同时管理开发/测试/生产等多个数据库连接
- 环境中存在多个 Oracle 版本，需要切换不同 Instant Client
</overview>

<examples spec="markdown">
```
# 列出所有数据库
~/.agents/data/bin/db_tool.exe list

# 查询数据（JSON，默认最多100行）
~/.agents/data/bin/db_tool.exe query IPM_TEST "SELECT * FROM t_stockinfo WHERE ROWNUM <= 5"

# 查询数据（CSV，限制返回行数）
~/.agents/data/bin/db_tool.exe -f csv query IPM_TEST "SELECT VC_STOCK_CODE, VC_STOCK_NAME FROM t_stockinfo" --limit 10

# 查询数据（表格）
~/.agents/data/bin/db_tool.exe -f table query IPM_TEST "SELECT * FROM t_stockinfo WHERE ROWNUM <= 3"

# 执行UPDATE
~/.agents/data/bin/db_tool.exe execute --sql "UPDATE t_config SET value='new' WHERE key='version'" IPM_TEST

# 执行INSERT（多条SQL统一事务commit）
~/.agents/data/bin/db_tool.exe execute --sql "INSERT INTO t_log(msg) VALUES('deployed')" --sql "INSERT INTO t_log(msg) VALUES('done')" IPM_TEST

# 提交事务（Oracle默认不自动提交）
~/.agents/data/bin/db_tool.exe execute --sql "COMMIT" IPM_TEST

# 查看表结构（列+索引，指定Schema）
~/.agents/data/bin/db_tool.exe struct IPM_TEST t_stockinfo bba

# 查看表结构（当前用户Schema）
~/.agents/data/bin/db_tool.exe struct IPM_TEST t_stockinfo

# 列出指定Schema的表
~/.agents/data/bin/db_tool.exe tables IPM_TEST bba

# 列出当前用户的表
~/.agents/data/bin/db_tool.exe tables IPM_TEST

# 生成示例配置文件
~/.agents/data/bin/db_tool.exe init
```
</examples>

<instruction spec="markdown">
如以上示例不能达成目的，使用 **mempal skill** 技能检索记忆系统，用关键词：`db_tool`, `数据库查询`, `Oracle`, `SQL`, `表结构`, `DML`, `binconfig.toml`, `多版本Oracle` 等检索。
</instruction>

<resources spec="markdown">
完整的说明文档在：`references/cli_reference.md`
</resources>

</xml>
