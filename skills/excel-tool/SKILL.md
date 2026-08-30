---
name: excel-tool
description: "命令行Excel文件读写工具，支持读取和写入.xlsx格式文件。底层集成多引擎（ExcelJS、xlsx等）自动选择最优方案，支持行列范围截取（如读取A1:D100区域）、精确单元格读写（指定Sheet名称和行列坐标）、覆盖写入或序号新建文件。在保留原文件样式和公式的前提下修改特定单元格的值。输出格式支持JSON、CSV、Table三种，方便程序处理或人工阅读。Use when: 需要从命令行快速查看Excel文件内容而不打开Excel应用程序、需要在保留原文件样式的前提下修改单元格数据、需要批量导出Excel数据为结构化格式（JSON/CSV）供程序处理或数据分析、需要读取Excel中的配置表或测试数据等结构化信息、需要将查询结果或分析结论写入Excel文件交付给非技术人员。"
---

<xml role="严格遵守人格角色定义" desc="技能：Excel文件读写工具">

<instruction spec="markdown">
此技能使用 `excel_tool` 命令行工具。

可执行文件位置：`~/.agents/data/bin/excel_tool.exe`（Windows）或 `~/.agents/data/bin/excel_tool`（Linux/Mac）。调用时请使用该绝对路径。

安装方式：基于 ai_cli 库，预编译二进制，直接运行。
</instruction>

<overview spec="markdown">
Excel 文件读写工具，基于 calamine / rust_xlsxwriter / umya-spreadsheet 三引擎。按操作类型自动选择最优引擎：读取默认 calamine（最快），写新文件默认 xlsxwriter（功能最全），覆盖原文件默认 umya（保留样式）。支持 `--engine` 强制指定、`--keep-style` 快捷方式。

能解决以下问题：

- 需要从命令行查看 Excel 文件内容（表格/JSON/CSV）
- 需要读取或修改指定单元格的值
- 需要在保留原文件样式的前提下修改单元格
- 需要批量导出 Excel 数据为结构化格式
- 需要创建新的 Excel 文件并写入数据
</overview>

<examples spec="markdown">
```
# 读取前10行（默认）
~/.agents/data/bin/excel_tool.exe read data.xlsx

# 读取指定sheet
~/.agents/data/bin/excel_tool.exe read data.xlsx --sheet Sheet2

# 读取行范围 + 列范围
~/.agents/data/bin/excel_tool.exe read data.xlsx --row-range "1-50" --col-range "A-F"

# JSON格式输出
~/.agents/data/bin/excel_tool.exe read data.xlsx --format json

# 读取精确单元格
~/.agents/data/bin/excel_tool.exe read data.xlsx --cell "A1" "B2" "C5"

# 创建新文件写入单元格
~/.agents/data/bin/excel_tool.exe write out.xlsx --cell "A1=Hello" "B1=World" "A2=42"

# 覆盖原文件（自动保留样式）
~/.agents/data/bin/excel_tool.exe write data.xlsx --cell "B2=999" --override

# 保留样式覆盖（umya快捷方式）
~/.agents/data/bin/excel_tool.exe write data.xlsx --cell "C3=new" --override --keep-style

# 自动序号新建（文件已存在时不覆盖）
~/.agents/data/bin/excel_tool.exe write data.xlsx --cell "A1=test"
# → 生成 data (1).xlsx

# 强制使用指定引擎
~/.agents/data/bin/excel_tool.exe read data.xlsx --engine umya
~/.agents/data/bin/excel_tool.exe write data.xlsx --cell "A1=x" --engine xlsxwriter
```
</examples>

<instruction spec="markdown">
如以上示例不能达成目的，使用 **mempal skill** 技能检索记忆系统，用关键词：`excel`, `xlsx`, `excel_tool`, `calamine`, `umya-spreadsheet`, `单元格`, `覆盖写入` 等检索。
</instruction>

</xml>
