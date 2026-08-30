<xml role="严格遵守人格角色定义" desc="ast-grep 参考文档：rule_reference">

<instruction spec="markdown">

# ast-grep 规则参考

本文档提供 ast-grep 规则语法的完整文档，涵盖所有规则类型和元变量。

</instruction>

<instruction spec="markdown">

## ast-grep 规则简介

ast-grep 规则是用于匹配和过滤抽象语法树（AST）节点的声明式规范。它们通过定义 AST 节点必须满足的条件来实现结构化的代码搜索和分析。

### 规则分类

ast-grep 规则分为三类：

- **原子规则**：基于内在属性（如代码模式 `pattern`、节点类型 `kind` 或文本内容 `regex`）匹配单个 AST 节点。
- **关系型规则**：基于目标节点的位置或与其他节点的关系来定义条件（例如 `inside`、`has`、`precedes`、`follows`）。
- **复合规则**：使用逻辑运算（AND、OR、NOT）组合其他规则，形成复杂的匹配条件（例如 `all`、`any`、`not`、`matches`）。

</instruction>

<instruction spec="markdown">

## ast-grep 规则对象结构

ast-grep 规则对象是定义 ast-grep 如何识别和过滤 AST 节点的核心配置单元，通常以 YAML 格式编写。

### 通用结构

ast-grep 规则对象中的每个字段都是可选的，但必须至少包含一个"正向"键（如 `kind`、`pattern`）。

如果节点满足该规则对象中定义的所有字段，则匹配该规则，这隐含了逻辑 AND 操作。

对于使用元变量且依赖先前匹配结果的规则，建议使用显式的 `all` 复合规则来保证执行顺序。

### 规则对象属性

| 属性 | 类型 | 分类 | 用途 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| `pattern` | String 或 Object | 原子 | 按代码模式匹配 AST 节点。 | `pattern: console.log($ARG)` |
| `kind` | String | 原子 | 按节点类型名称匹配 AST 节点。 | `kind: call_expression` |
| `regex` | String | 原子 | 通过 Rust 正则表达式匹配节点文本。 | `regex: ^[a-z]+$` |
| `nthChild` | number, string, Object | 原子 | 按节点在父节点子元素中的索引匹配。 | `nthChild: 1` |
| `range` | RangeObject | 原子 | 按基于字符的起始/结束位置匹配节点。 | `range: { start: { line: 0, column: 0 }, end: { line: 0, column: 10 } }` |
| `inside` | Object | 关系型 | 目标节点必须在匹配子规则的节点内部。 | `inside: { pattern: class $C { $$$ }, stopBy: end }` |
| `has` | Object | 关系型 | 目标节点必须有后代节点匹配子规则。 | `has: { pattern: await $EXPR, stopBy: end }` |
| `precedes` | Object | 关系型 | 目标节点必须出现在匹配子规则的节点之前。 | `precedes: { pattern: return $VAL }` |
| `follows` | Object | 关系型 | 目标节点必须出现在匹配子规则的节点之后。 | `follows: { pattern: import $M from '$P' }` |
| `all` | Array<Rule> | 复合 | 所有子规则都匹配时才匹配。 | `all: [ { kind: call_expression }, { pattern: foo($A) } ]` |
| `any` | Array<Rule> | 复合 | 任一子规则匹配即可。 | `any: [ { pattern: foo() }, { pattern: bar() } ]` |
| `not` | Object | 复合 | 子规则不匹配时才匹配。 | `not: { pattern: console.log($ARG) }` |
| `matches` | String | 复合 | 预定义工具规则匹配时才匹配。 | `matches: my-utility-rule-id` |

</instruction>

<instruction spec="markdown">

## 原子规则

原子规则基于内在属性匹配单个 AST 节点。

### pattern：字符串形式和对象形式

`pattern` 规则根据代码模式匹配单个 AST 节点。

**字符串模式**：直接使用 ast-grep 的模式语法进行匹配，支持元变量。

```yaml
pattern: console.log($ARG)
```

**对象模式**：对模糊模式或特定上下文提供精细控制。

- `selector`：定位解析模式中的特定部分进行匹配。
  ```yaml
  pattern:
    selector: field_definition
    context: class { $F }
  ```

- `context`：提供周围代码上下文以确保正确解析。

- `strictness`：修改模式的匹配算法（`cst`、`smart`、`ast`、`relaxed`、`signature`）。
  ```yaml
  pattern:
    context: foo($BAR)
    strictness: relaxed
  ```

### kind：按节点类型匹配

`kind` 规则通过 `tree_sitter_node_kind` 名称匹配 AST 节点，该名称源自语言的 Tree-sitter 语法。适用于定位 `call_expression` 或 `function_declaration` 等构造。

```yaml
kind: call_expression
```

### regex：基于文本的节点匹配

`regex` 规则使用 Rust 正则表达式匹配 AST 节点的完整文本内容。它不是"正向"规则，意味着它会匹配文本满足正则表达式的任何节点，无论其结构类型如何。

### nthChild：按位置匹配节点

`nthChild` 规则通过节点在父节点子元素列表中的基于 1 的索引来查找节点，默认仅计数命名节点。

- `number`：匹配确切的第 n 个子节点。示例：`nthChild: 1`
- `string`：使用 An+B 公式匹配位置。示例：`2n+1`
- `Object`：提供精细控制：
  - `position`：数字或 An+B 字符串。
  - `reverse`：`true` 表示从末尾开始计数。
  - `ofRule`：用于在计数前过滤兄弟节点列表的 ast-grep 规则。

### range：基于位置的节点匹配

`range` 规则根据基于字符的起始和结束位置匹配 AST 节点。`RangeObject` 定义 `start` 和 `end` 字段，各包含 0-based 的 `line` 和 `column`。`start` 包含，`end` 不包含。

</instruction>

<instruction spec="markdown">

## 关系型规则

关系型规则根据目标节点相对于其他 AST 节点的位置来过滤目标节点。它们可以包含 `stopBy` 和 `field` 选项。

### inside：在父节点内部匹配

要求目标节点位于匹配 `inside` 子规则的另一个节点内部。

```yaml
inside:
  pattern: class $C { $$$ }
  stopBy: end
```

### has：与后代节点匹配

要求目标节点有一个匹配 `has` 子规则的后代节点。

```yaml
has:
  pattern: await $EXPR
  stopBy: end
```

### precedes 和 follows：顺序节点匹配

- `precedes`：目标节点必须出现在匹配 `precedes` 子规则的节点之前。
- `follows`：目标节点必须出现在匹配 `follows` 子规则的节点之后。

两者都包含 `stopBy` 但不包含 `field`。

### stopBy 和 field：细化关系型搜索

**stopBy**：控制关系型规则的搜索终止方式。

- `"neighbor"`（默认）：如果紧邻的周围节点不匹配则停止。
- `"end"`：搜索到方向终点（`inside` 到根节点，`has` 到叶子节点）。
- `Rule object`：当周围节点匹配提供的规则时停止（包含性）。

**field**：指定目标节点中应匹配关系型规则的子节点。仅用于 `inside` 和 `has`。

**最佳实践**：不确定时，始终使用 `stopBy: end` 确保搜索到达方向终点。

</instruction>

<instruction spec="markdown">

## 复合规则

复合规则使用逻辑运算组合原子规则和关系型规则。

### all：规则的合取（AND）

仅当列表中的所有子规则都匹配时，节点才匹配。保证规则匹配的顺序，这对元变量很重要。

```yaml
all:
  - kind: call_expression
  - pattern: console.log($ARG)
```

### any：规则的析取（OR）

列表中的任一子规则匹配即可。

```yaml
any:
  - pattern: console.log($ARG)
  - pattern: console.warn($ARG)
  - pattern: console.error($ARG)
```

### not：规则的否定（NOT）

单个子规则不匹配时才匹配。

```yaml
not:
  pattern: console.log($ARG)
```

### matches：规则复用和工具规则

接受一个规则 ID 字符串，如果引用的工具规则匹配则匹配。支持规则复用和递归规则。

</instruction>

<instruction spec="markdown">

## 元变量

元变量是模式中的占位符，用于匹配 AST 中的动态内容。

### $VAR：单个命名节点捕获

捕获 AST 中的单个命名节点。

- **有效**：`$META`、`$META_VAR`、`$_`
- **无效**：`$invalid`、`$123`、`$KEBAB-CASE`
- **示例**：`console.log($GREETING)` 匹配 `console.log('Hello World')`。
- **复用**：`$A == $A` 匹配 `a == a` 但不匹配 `a == b`。

### $$VAR：单个未命名节点捕获

捕获单个未命名节点（例如运算符、标点符号）。

**示例**：匹配 `a + b` 中的运算符，使用 `$$OP`。

```yaml
rule:
  kind: binary_expression
  has:
    field: operator
    pattern: $$OP
```

### $$$MULTI_META_VARIABLE：多节点捕获

匹配零个或多个 AST 节点（非贪婪）。适用于可变数量的参数或语句。

- **示例**：`console.log($$$)` 匹配 `console.log()`、`console.log('hello')` 和 `console.log('debug:', key, value)`。
- **示例**：`function $FUNC($$$ARGS) { $$$ }` 匹配具有不同参数/语句的函数。

### 非捕获元变量（_VAR）

以下划线（`_`）开头的元变量不会被捕获。即使命名相同，它们也可以匹配不同的内容，从而优化性能。

- **示例**：`$_FUNC($_FUNC)` 匹配 `test(a)` 和 `testFunc(1 + 1)`。

### 元变量检测的重要注意事项

- **语法匹配**：仅识别精确的元变量语法（例如 `$A`、`$$B`、`$$$C`）。
- **独占内容**：元变量文本必须是 AST 节点中的唯一文本。
- **无效用法**：`obj.on$EVENT`、`"Hello $WORLD"`、`a $OP b`、`$jq`。

ast-grep playground 对于调试模式和可视化元变量非常有用。

</instruction>

<instruction spec="markdown">

## 常见模式与示例

### 查找包含特定内容的函数

查找包含 await 表达式的函数：

```yaml
rule:
  kind: function_declaration
  has:
    pattern: await $EXPR
    stopBy: end
```

### 查找特定上下文中的代码

查找类方法中的 console.log 调用：

```yaml
rule:
  pattern: console.log($$$)
  inside:
    kind: method_definition
    stopBy: end
```

### 组合多个条件

查找使用 await 但没有 try-catch 的异步函数：

```yaml
rule:
  all:
    - kind: function_declaration
    - has:
        pattern: await $EXPR
        stopBy: end
    - not:
        has:
          pattern: try { $$$ } catch ($E) { $$$ }
          stopBy: end
```

### 匹配多个备选项

查找任意类型的 console 方法调用：

```yaml
rule:
  any:
    - pattern: console.log($$$)
    - pattern: console.warn($$$)
    - pattern: console.error($$$)
    - pattern: console.debug($$$)
```

</instruction>

<instruction spec="markdown">

## 故障排除技巧

1. **规则不匹配**：使用 `dump_syntax_tree` 查看实际 AST 结构
2. **关系型规则问题**：确保为深层搜索设置了 `stopBy: end`
3. **节点类型错误**：查看语言的 Tree-sitter 语法以获取正确的类型名称
4. **元变量不工作**：确保它是其 AST 节点中的唯一内容
5. **模式过于复杂**：使用 `all` 将其分解为更简单的子规则

</instruction>

</xml>
