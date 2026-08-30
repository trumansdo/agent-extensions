<xml role="严格遵守人格角色定义" desc="ast-grep 参考文档：cli_commands">

<instruction spec="markdown">

# ast-grep CLI 命令参考

</instruction>

<instruction spec="markdown">

## CLI命令程序

在window中cmd/powershell，可能需要尝试ast-grep.exe或者sg.exe两种。所以以下的命令ast-grep，也可能需要用sg替换尝试

</instruction>

<instruction spec="markdown">

## 检查代码结构（--debug-query）

转储 AST 结构以理解代码的解析方式：

```bash
ast-grep run --pattern 'async function example() { await fetch(); }' \
  --lang javascript \
  --debug-query=cst
```

**可用格式：**
- `cst`: 具体语法树（显示所有节点，包括标点符号）
- `ast`: 抽象语法树（仅显示命名节点）
- `pattern`: 显示 ast-grep 如何解释你的模式

**用途：**
- 查找节点的正确 `kind` 值
- 理解想要匹配的代码结构
- 调试为什么模式没有匹配

**示例：**
```bash
</instruction>

<instruction spec="markdown">

# 查看目标代码的结构
ast-grep run --pattern 'class User { constructor() {} }' \
  --lang javascript \
  --debug-query=cst

</instruction>

<instruction spec="markdown">

# 查看 ast-grep 如何解释你的模式
ast-grep run --pattern 'class $NAME { $$$BODY }' \
  --lang javascript \
  --debug-query=pattern
```

</instruction>

<instruction spec="markdown">

## 测试规则（scan with --stdin）

在不创建文件的情况下测试规则对代码片段的匹配：

```bash
echo "const x = await fetch();" | ast-grep scan --inline-rules "id: test
language: javascript
rule:
  pattern: await \$EXPR" --stdin
```

**添加 --json 获取结构化输出：**
```bash
echo "const x = await fetch();" | ast-grep scan --inline-rules "..." --stdin --json
```

</instruction>

<instruction spec="markdown">

## 模式搜索（run）

基于模式的简单搜索，匹配单个 AST 节点：

```bash
</instruction>

<instruction spec="markdown">

# 基本模式搜索
ast-grep run --pattern 'console.log($ARG)' --lang javascript .

</instruction>

<instruction spec="markdown">

# 搜索特定文件
ast-grep run --pattern 'class $NAME' --lang python /path/to/project

</instruction>

<instruction spec="markdown">

# JSON 输出用于程序化使用
ast-grep run --pattern 'function $NAME($$$)' --lang javascript --json .
```

**何时使用：**
- 简单、单节点匹配
- 无需复杂逻辑的快速搜索
- 不需要关系型规则（inside/has）时

</instruction>

<instruction spec="markdown">

## 规则搜索（scan）

基于 YAML 规则的复杂结构化查询搜索：

```bash
</instruction>

<instruction spec="markdown">

# 规则文件
ast-grep scan --rule my_rule.yml /path/to/project

</instruction>

<instruction spec="markdown">

# 内联规则
ast-grep scan --inline-rules "id: find-async
language: javascript
rule:
  kind: function_declaration
  has:
    pattern: await \$EXPR
    stopBy: end" /path/to/project

</instruction>

<instruction spec="markdown">

# JSON 输出
ast-grep scan --rule my_rule.yml --json /path/to/project
```

**何时使用：**
- 复杂的结构化搜索
- 关系型规则（inside, has, precedes, follows）
- 复合逻辑（all, any, not）
- 需要完整 YAML 规则能力时

**提示：** 关系型规则（inside/has）始终添加 `stopBy: end` 确保完整遍历。

</instruction>

<instruction spec="markdown">

## 内联规则中的转义

在 shell 命令中使用 `--inline-rules` 时，对元变量进行转义：
- 使用 `\$VAR` 替代 `$VAR`（shell 会将 `$` 解释为变量）
- 或者在大多数 shell 中使用单引号：`'$VAR'`

**示例：**
```bash
</instruction>

<instruction spec="markdown">

# 正确：转义 $
ast-grep scan --inline-rules "rule: {pattern: 'console.log(\$ARG)'}" .

</instruction>

<instruction spec="markdown">

# 或者使用单引号
ast-grep scan --inline-rules 'rule: {pattern: "console.log($ARG)"}' .
```

</instruction>

</xml>
