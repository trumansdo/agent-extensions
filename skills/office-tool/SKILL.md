---
name: office-tool
description: "命令行Office文档读写工具，统一操作Excel(.xlsx/.xls)和Word(.docx/.doc)文件。自动检测文件类型（magic bytes + 扩展名），分发到对应引擎。Excel：多引擎（calamine/xlsxwriter/umya）自动选择，支持行列范围截取、精确单元格读写、覆盖写入保留样式，输出Table/JSON/CSV。Word：office_oxide读取（含旧格式.doc）、docx-rs写入+替换，输出Text/Markdown/JSON，支持docx模板占位符替换（全局替换+按序替换）。Use when: 需要从命令行查看Excel或Word文件内容、需要读写Excel单元格数据、需要读取Word文档为文本或Markdown、需要创建或修改Office文档、需要批量导出Office数据为结构化格式、需要读取旧格式.xls或.doc文件、需要替换docx模板中的占位符文本。"
---

<xml role="严格遵守人格角色定义" desc="技能：Office文档统一读写工具">

<instruction spec="markdown">
此技能使用 `office_tool` 命令行工具。

可执行文件位置：`~/.agents/data/bin/office_tool.exe`（Windows）或 `~/.agents/data/bin/office_tool`（Linux/Mac）。调用时请使用该绝对路径。

安装方式：基于 ai_cli 库，预编译二进制，直接运行。
</instruction>

<overview spec="markdown">
Office 文档统一读写工具，自动检测文件类型（magic bytes + 扩展名），分发到 Excel 或 Word 引擎。

**Excel 引擎**：calamine（读取最快）/ xlsxwriter（写入功能最全）/ umya-spreadsheet（覆盖保留样式）。按操作自动选择，`--engine` 可强制指定。

**Word 引擎**：office_oxide（读取 DOCX+DOC，唯一支持旧格式）/ docx-rs（写入 DOCX）。按操作自动选择。

能解决以下问题：
- 从命令行查看 Excel 表格内容（Table/JSON/CSV）
- 读取或修改 Excel 指定单元格的值
- 在保留原文件样式的前提下修改 Excel 单元格
- 从命令行查看 Word 文档内容（Text/Markdown/JSON）
- 读取旧格式 .doc 文件（office_oxide 原生支持）
- 创建新的 Word 文档并写入段落或表格
- 替换 docx 模板中的占位符文本（支持全局替换和按序替换）
- 批量导出 Office 数据为结构化格式
</overview>

<examples spec="markdown">
## Excel 读取

```
# 读取前10行（默认）
~/.agents/data/bin/office_tool.exe read data.xlsx

# 读取指定sheet
~/.agents/data/bin/office_tool.exe read data.xlsx --sheet Sheet2

# 读取行范围 + 列范围
~/.agents/data/bin/office_tool.exe read data.xlsx --row-range "1-50" --col-range "A-F"

# JSON格式输出
~/.agents/data/bin/office_tool.exe read data.xlsx --format json

# CSV格式输出
~/.agents/data/bin/office_tool.exe read data.xlsx --format csv

# 读取精确单元格
~/.agents/data/bin/office_tool.exe read data.xlsx --cell "A1" "B2" "C5"

# 读取旧格式 .xls
~/.agents/data/bin/office_tool.exe read legacy.xls
```

## Excel 写入

```
# 创建新文件写入单元格
~/.agents/data/bin/office_tool.exe write out.xlsx --cell "A1=Hello" "B1=World" "A2=42"

# 覆盖原文件（自动保留样式）
~/.agents/data/bin/office_tool.exe write data.xlsx --cell "B2=999" --override

# 保留样式覆盖（umya快捷方式）
~/.agents/data/bin/office_tool.exe write data.xlsx --cell "C3=new" --override --keep-style

# 自动序号新建（文件已存在时不覆盖）
~/.agents/data/bin/office_tool.exe write data.xlsx --cell "A1=test"
# → 生成 data (1).xlsx
```

## Word 读取

```
# 读取为纯文本（默认）
~/.agents/data/bin/office_tool.exe read document.docx

# 读取为 Markdown（保留标题、加粗、列表、表格）
~/.agents/data/bin/office_tool.exe read document.docx --format markdown

# JSON格式输出（含 text + markdown 双字段）
~/.agents/data/bin/office_tool.exe read document.docx --format json

# 读取旧格式 .doc
~/.agents/data/bin/office_tool.exe read legacy.doc
```

## Word 写入

```
# 写入段落
~/.agents/data/bin/office_tool.exe write out.docx --para "第一段内容" --para "第二段内容"

# 写入带标题的文档
~/.agents/data/bin/office_tool.exe write out.docx --title "文档标题" --para "正文内容"

# 写入表格（表头行 + 数据行，逗号分隔）
~/.agents/data/bin/office_tool.exe write out.docx --table "姓名,年龄,部门" "张三,30,技术部" "李四,25,产品部"
```

## Word 模板替换

替换 docx 模板中的占位符文本。核心特性：
- **全局替换**：同一 key 指定一次 → 所有匹配处替换为同一 value
- **按序替换**：同一 key 指定多次 → 按文档中出现顺序依次替换（第 i 个匹配用第 i 个 value，超出用最后一个）
- **跨 Run 合并**：自动处理 Word 将文本拆分到多个 `<w:r>` 的情况
- **格式保留**：继承首个 Run 的字体、字号、颜色等格式

```
# 全局替换（所有 {{name}} → 张三）
~/.agents/data/bin/office_tool.exe replace template.docx --kv "{{name}}=张三" -o result.docx

# 多对替换
~/.agents/data/bin/office_tool.exe replace template.docx --kv "{{name}}=张三" --kv "{{date}}=2024-01-01" -o result.docx

# 覆盖原文件
~/.agents/data/bin/office_tool.exe replace template.docx --kv "{{name}}=张三" --override

# 不指定输出 → 自动序号备份（template (1).docx）
~/.agents/data/bin/office_tool.exe replace template.docx --kv "{{name}}=张三"

# 按序替换：同一占位符出现多次，映射到不同变量
~/.agents/data/bin/office_tool.exe replace template.docx \
  --kv "XXX={{contactName}}" \
  --kv "XXX={{contactPhone}}" \
  --kv "XXX={{contactMobile}}" \
  --kv "YYYY年MM月DD日={{startDate}}" \
  --kv "YYYY年MM月DD日={{endDate}}" \
  -o result.docx
# 第1个XXX→{{contactName}}，第2个→{{contactPhone}}，第3个→{{contactMobile}}
# 第1个YYYY年MM月DD日→{{startDate}}，第2个→{{endDate}}
```

### 替换策略说明

| 场景 | 用法 | 行为 |
|:--|:--|:--|
| 不同占位符不同值 | `--kv "A=v1" --kv "B=v2"` | 各自全局替换 |
| 同一占位符全局替换 | `--kv "XXX=v"` | 所有 XXX → v |
| 同一占位符按序替换 | `--kv "XXX=v1" --kv "XXX=v2" --kv "XXX=v3"` | 第1个→v1, 第2个→v2, 第3个→v3, 其余→v3 |

### 典型工作流：模板规范化

将原始 Word 模板（`XXX` 占位符）转换为 poi-tl 兼容模板（`{{变量名}}` 占位符）：

```bash
# 1. 读取模板，确认占位符及其顺序
~/.agents/data/bin/office_tool.exe read 原始模板.docx

# 2. 按序替换为 poi-tl 变量
~/.agents/data/bin/office_tool.exe replace 原始模板.docx \
  --kv "XXX={{name}}" \
  --kv "XXX={{phone}}" \
  --kv "XXX={{email}}" \
  -o poi模板.docx

# 3. 后续用 poi-tl / docxtpl 等引擎填充 {{name}} {{phone}} {{email}}
```
</examples>

<instruction spec="markdown">
如以上示例不能达成目的，使用 **mempal skill** 技能检索记忆系统，用关键词：`office_tool`, `excel`, `word`, `xlsx`, `docx`, `doc`, `xls`, `calamine`, `umya-spreadsheet`, `office_oxide`, `docx-rs`, `单元格`, `段落`, `覆盖写入` 等检索。
</instruction>

</xml>
