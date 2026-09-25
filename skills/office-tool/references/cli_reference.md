<xml role="严格遵守人格角色定义" desc="excel-tool 参考文档：cli_reference">

<instruction spec="markdown">

# excel_tool CLI 完整参考

</instruction>

<instruction spec="markdown">

## 语法

```
excel_tool <COMMAND>
```

</instruction>

<instruction spec="markdown">

## 子命令

### read — 读取 Excel 文件

```
excel_tool read <FILE> [OPTIONS]
```

| 参数/选项 | 说明 |
|-----------|------|
| `FILE` | Excel 文件路径 |
| `--sheet NAME` | 工作表名称，默认第一个 |
| `--cell CELL...` | 精确单元格引用，如 `A1` `B2`，可多个 |
| `--row-range RANGE` | 行范围：`1-50` / `1-` / `-100`，默认 `1-10` |
| `--col-range RANGE` | 列范围：`A-F` / `A-` / `-Z`，默认全部 |
| `--format FMT` | 输出格式：`table`（默认）/ `json` / `csv` |
| `--engine ENG` | 强制引擎：`calamine` / `umya` |

</instruction>

<instruction spec="markdown">

### write — 写入 Excel 文件

```
excel_tool write <FILE> --cell CELL... [OPTIONS]
```

| 参数/选项 | 说明 |
|-----------|------|
| `FILE` | Excel 文件路径 |
| `--cell CELL=VALUE...` | **必须**。格式 `A1=hello`，可多个 |
| `--sheet NAME` | 工作表名称，默认 `Sheet1` |
| `--override` | 覆盖原文件（不加则文件存在时自动序号新建） |
| `--keep-style` | 保留样式覆盖（等同于 `--engine umya`） |
| `--engine ENG` | 强制引擎：`xlsxwriter` / `umya` |

</instruction>

<instruction spec="markdown">

## 引擎策略

| 操作 | 默认引擎 | 说明 |
|------|----------|------|
| `read` | calamine | 只读，最快，lazy按需加载 |
| `write` 新建 | xlsxwriter | 只写，格式最丰富（图表/条件格式等） |
| `write --override` | umya | 读写，**保留原文件样式** |
| `--keep-style` | umya | 快捷方式 |
| `--engine` | 指定值 | 强制覆盖默认 |

</instruction>

<instruction spec="markdown">

## 单元格引用格式

| 引用 | 含义 |
|------|------|
| `A1` | 第A列第1行 |
| `B2` | 第B列第2行 |
| `Z100` | 第Z列第100行 |
| `AA5` | 第27列第5行 |
| XFD | 最大列（16384） |

</instruction>

<instruction spec="markdown">

## 自动序号规则

`write` 不加 `--override`，文件已存在时自动加序号：

```
demo.xlsx → demo (1).xlsx → demo (2).xlsx → ...
```

</instruction>

<instruction spec="markdown">

## 输出格式

| 格式 | 说明 |
|------|------|
| `table` | 对齐表格（默认） |
| `json` | JSON 数组，供程序消费 |
| `csv` | CSV 纯文本，可直接再导入 Excel |

</instruction>

<instruction spec="markdown">

## 环境变量

| 变量 | 说明 |
|------|------|
| `RUST_LOG` | 日志级别，默认 `ai_cli=warn` |

</instruction>

<instruction spec="markdown">

## 使用示例

```bash
# 读取前10行
excel_tool read data.xlsx

# 读取指定sheet
excel_tool read data.xlsx --sheet Sheet2

# 读取行范围 + 列范围
excel_tool read data.xlsx --row-range "1-50" --col-range "A-F"

# JSON格式输出
excel_tool read data.xlsx --format json

# 读取精确单元格
excel_tool read data.xlsx --cell "A1" "B2" "C5"

# 创建新文件写入
excel_tool write out.xlsx --cell "A1=Hello" "B1=World" "A2=42"

# 覆盖原文件（保留样式）
excel_tool write data.xlsx --cell "B2=999" --override

# 保留样式覆盖
excel_tool write data.xlsx --cell "C3=new" --override --keep-style

# 自动序号新建
excel_tool write data.xlsx --cell "A1=test"
# → data (1).xlsx

# 强制引擎
excel_tool read data.xlsx --engine umya
excel_tool write data.xlsx --cell "A1=x" --override --engine xlsxwriter
```

</instruction>

</xml>
