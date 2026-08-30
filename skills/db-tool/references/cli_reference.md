<xml role="严格遵守人格角色定义" desc="db-tool 参考文档：cli_reference">

<instruction spec="markdown">

# db_tool CLI 完整参考

</instruction>

<instruction spec="markdown">

## 语法

```
db_tool [OPTIONS] <COMMAND>
```

</instruction>

<instruction spec="markdown">

## 全局选项

| 选项 | 简写 | 类型 | 默认值 | 说明 |
|------|------|------|--------|------|
| `--format` | `-f` | `json`/`csv`/`table` | `json` | 输出格式（仅 query 子命令） |

</instruction>

<instruction spec="markdown">

## 子命令

### list — 列出所有数据库

```
db_tool list
```

输出 JSON 数组，每项含 name/desc/db_type/env/user。

### query — 执行 SELECT 查询

```
db_tool query <DB> <SQL>
```

| 参数 | 说明 |
|------|------|
| `DB` | 数据库名称（binconfig.toml 中的 name） |
| `SQL` | SELECT 语句 |

输出格式由 `-f` 控制。超过 `max_rows`（默认200）自动截断并警告。

### execute — 执行 INSERT/UPDATE/DELETE

```
db_tool execute <DB> <SQL>
```

| 参数 | 说明 |
|------|------|
| `DB` | 数据库名称 |
| `SQL` | INSERT/UPDATE/DELETE 语句 |

输出: `{"rows_affected": N}`

> ⚠️ Oracle 默认不自动提交。连接关闭时未提交的 DML 自动回滚。
> 如需持久化，SQL 末尾加 `COMMIT` 或单独执行 `db_tool execute DB "COMMIT"`。

### struct — 查看表结构

```
db_tool struct <DB> <TABLE> [OWNER]
```

| 参数 | 说明 |
|------|------|
| `DB` | 数据库名称 |
| `TABLE` | 表名 |
| `OWNER` | Schema（不指定则用当前用户） |

输出 JSON: table_name, owner, comment, columns[], indexes[]。

### tables — 列出表

```
db_tool tables <DB> [OWNER]
```

输出 JSON 字符串数组。

### init — 生成示例配置

```
db_tool init
```

在 exe 同级目录生成 `binconfig.toml` 模板。

</instruction>

<instruction spec="markdown">

## binconfig.toml 配置

```toml
[default]
output_format = "json"    # json | csv | table

[[databases]]
name = "MY_DB"            # 唯一标识
desc = "描述"             # 可选
type = "oracle"           # oracle | mysql | postgres
env = "dev"               # dev | test | prod
user = "scott"
password = "tiger"
host = "localhost"
port = 1521
service_name = "XEPDB1"
lib_dir = "D:\\oracle\\instantclient_19_22"  # Oracle多版本关键
</instruction>

<instruction spec="markdown">

# url = "custom_connect_string"              # 可选，直接指定连接串
```

</instruction>

<instruction spec="markdown">

## Oracle 多版本策略

```
每个 [[databases]] 可指定独立 lib_dir
  → 连接前注入 PATH
    → 加载对应版本 Oracle Client
      → 创建连接 → 执行 → 关闭
```

不启用连接池，每次操作独立连接，避免不同版本 Client 冲突。

</instruction>

<instruction spec="markdown">

## 环境变量

| 变量 | 说明 |
|------|------|
| `RUST_LOG` | 日志级别，默认 `ai_cli=warn`，调试用 `ai_cli=debug` |

</instruction>

<instruction spec="markdown">

## 使用示例

```bash
</instruction>

<instruction spec="markdown">

# 列出所有数据库
db_tool list

</instruction>

<instruction spec="markdown">

# 查询（JSON）
db_tool query MY_DB "SELECT * FROM users WHERE ROWNUM <= 10"

</instruction>

<instruction spec="markdown">

# 查询（CSV）
db_tool -f csv query MY_DB "SELECT id, name FROM users"

</instruction>

<instruction spec="markdown">

# 查询（表格）
db_tool -f table query MY_DB "SELECT * FROM users WHERE ROWNUM <= 5"

</instruction>

<instruction spec="markdown">

# 更新
db_tool execute MY_DB "UPDATE config SET value='v2' WHERE key='version'"

</instruction>

<instruction spec="markdown">

# 插入
db_tool execute MY_DB "INSERT INTO log(msg) VALUES('deployed')"

</instruction>

<instruction spec="markdown">

# 删除（谨慎！）
db_tool execute MY_DB "DELETE FROM temp WHERE created < SYSDATE-7"

</instruction>

<instruction spec="markdown">

# 提交
db_tool execute MY_DB "COMMIT"

</instruction>

<instruction spec="markdown">

# 查看表结构
db_tool struct MY_DB users

</instruction>

<instruction spec="markdown">

# 列出表
db_tool tables MY_DB
```

</instruction>

</xml>
