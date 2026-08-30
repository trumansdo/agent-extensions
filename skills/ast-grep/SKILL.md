---
name: ast-grep
description: "按代码语法树(AST)结构搜索代码的工具，不是简单匹配文本关键词，而是真正理解代码的语法结构，按你想要的代码形状去匹配。比如查找'所有调用了某个函数但没有用try-catch包起来的代码'、'所有未处理Promise的async函数'、'所有直接操作DOM的React组件'——普通grep和正则表达式根本做不到，但它可以。支持从简单的模式匹配到复杂的多层嵌套条件组合（如同时满足A条件且不满足B条件的代码块），还能实时查看代码的AST结构来调试匹配规则。Use when: 在大型代码库里精准定位特定写法的代码（不管代码怎么格式化、变量叫什么名字，只要结构对就能找到）；代码重构前统计某种写法的分布情况；代码审查时批量检查是否有人写了不规范的代码模式；需要查找特定API调用但不确定参数形式；想找出所有违反编码规范的代码片段。"
---

<xml role="严格遵守人格角色定义" desc="技能：ast-grep 结构化代码搜索">

<instruction spec="markdown">
此技能使用 `ast-grep` 命令行工具，直接通过 CLI 调用。

命令格式：`ast-grep scan --rule <规则文件> <目标路径>` 或 `ast-grep run --pattern '<模式>' --lang <语言> <路径>`
</instruction>

<overview spec="markdown">
将自然语言查询转换为 ast-grep 规则，用于结构化代码搜索。ast-grep 使用抽象语法树（AST）模式来匹配代码的结构而非纯文本，从而在大型代码库中实现强大而精确的代码搜索。

能解决以下问题：

- 需要使用结构化匹配搜索代码模式（例如：找到所有没有错误处理的异步函数）
- 想要定位特定的语言结构（例如：找到所有带特定参数的函数调用）
- 需要进行理解代码结构而非纯文本的搜索
- 需要搜索具有特定AST特征的代码
- 需要执行传统文本搜索无法处理的复杂代码查询
</overview>

<examples spec="markdown">
### 难度递进：L1 精确文本 → L2 元变量 → L3 结构 → L4 关系 → L5 复合规则 → L6 调试

---

### L1 · 精确文本匹配（查找固定字符串）

```bash
# Java：查找所有 @Service 注解
ast-grep run --pattern '@Service' --lang java src/main/java

# Java：查找所有 @Autowired 注入
ast-grep run --pattern '@Autowired' --lang java src/main/java

# Java：查找所有 @Transactional 事务注解
ast-grep run --pattern '@Transactional' --lang java src/main/java

# Rust：查找所有 Result 类型引用
ast-grep run --pattern 'Result' --lang rust ai_cli/src

# Rust：查找所有 HashMap 使用
ast-grep run --pattern 'HashMap' --lang rust ai_cli/src
```

### L2 · 带元变量的模式（捕获可变部分）

```bash
# Java：查找所有 @PostMapping 注解，捕获路径参数
ast-grep run --pattern '@PostMapping($$$)' --lang java src/main/java

# Java：查找所有 @FeignClient 声明，捕获配置参数
ast-grep run --pattern '@FeignClient($$$)' --lang java src/main/java

# Java：查找所有 public class 声明，捕获类名
ast-grep run --pattern 'public class $NAME' --lang java src/main/java

# Java：查找所有 interface 声明
ast-grep run --pattern 'interface $NAME' --lang java src/main/java

# Rust：查找所有 struct 定义，捕获名称
ast-grep run --pattern 'struct $NAME' --lang rust ai_cli/src

# Rust：查找所有 enum 定义
ast-grep run --pattern 'enum $NAME' --lang rust ai_cli/src

# Rust：查找所有 trait 定义
ast-grep run --pattern 'trait $NAME' --lang rust ai_cli/src

# Rust：查找所有 mod 声明
ast-grep run --pattern 'mod $NAME;' --lang rust ai_cli/src
```

### L3 · 结构匹配（按 AST 节点类型查找）

```bash
# Java：查找所有 try-catch 块（结构匹配，非文本）
ast-grep run --pattern 'try { $$$ } catch ($EX $VAR) { $$$ }' --lang java src/main/java

# Java：查找所有 return 语句
ast-grep run --pattern 'return $EXPR;' --lang java src/main/java

# Java：查找所有 new 对象实例化
ast-grep run --pattern 'new $CLASS($$$)' --lang java src/main/java

# Java：查找所有 List<...> 泛型使用
ast-grep run --pattern 'List<$TYPE>' --lang java src/main/java

# Rust：查找所有 pub struct（公开结构体，含字段）
ast-grep run --pattern 'pub struct $NAME { $$$ }' --lang rust ai_cli/src

# Rust：查找所有 #[derive(...)] 属性宏
ast-grep run --pattern '#[derive($$$)]' --lang rust ai_cli/src

# Rust：查找所有 impl Trait for Type 实现块
ast-grep run --pattern 'impl $TRAIT for $TYPE' --lang rust ai_cli/src

# Rust：查找所有 impl Type（不含 trait 的固有实现）
ast-grep run --pattern 'impl $TYPE' --lang rust ai_cli/src

# Rust：查找所有 let mut 可变绑定
ast-grep run --pattern 'let mut $VAR = $EXPR' --lang rust ai_cli/src

# Rust：查找所有 use 导入语句
ast-grep run --pattern 'use $PATH;' --lang rust ai_cli/src

# Rust：查找 trait 中的方法签名
ast-grep run --pattern 'fn $NAME(&self, $$$) -> $RET;' --lang rust ai_cli/src
```

### L4 · 关系匹配（追踪"谁在用谁"）

```bash
# Java：查找所有调用 RestException.cast(...) 的位置（追踪异常抛出点）
ast-grep run --pattern 'RestException.cast($$$)' --lang java src/main/java

# Java：查找所有 log.info(...) 调用（追踪日志输出点）
ast-grep run --pattern 'log.info($$$)' --lang java src/main/java

# Java：查找所有 @GetMapping 注解
ast-grep run --pattern '@GetMapping($$$)' --lang java src/main/java

# Java：查找所有 @RequestMapping 注解
ast-grep run --pattern '@RequestMapping($$$)' --lang java src/main/java

# Java：查找所有 @Resource 注入
ast-grep run --pattern '@Resource' --lang java src/main/java

# Rust：查找所有 pub fn 公开函数
ast-grep run --pattern 'pub fn $NAME' --lang rust ai_cli/src

# Rust：查找所有 async fn 异步函数
ast-grep run --pattern 'async fn $NAME' --lang rust ai_cli/src

# Rust：查找所有 pub(crate) 可见性函数
ast-grep run --pattern 'pub(crate) fn $NAME' --lang rust ai_cli/src
```

### L5 · 复合规则（scan + inline-rules）

```bash
# 内联规则：查找 @Service 注解（等价于 L1，展示规则文件格式）
ast-grep scan --inline-rules "id: service-class
language: java
rule:
  pattern: '@Service'" src/main/java

# 内联规则：查找 Result 类型使用（Rust）
ast-grep scan --inline-rules "id: result-usage
language: rust
rule:
  pattern: 'Result'" ai_cli/src
```

### L6 · 调试（查看 AST 结构）

```bash
# 查看 Java 代码的 AST 节点类型（理解 pattern 为何匹配/不匹配）
echo 'public class Foo { private String name; }' | ast-grep run --pattern 'private String $FIELD' --lang java --stdin --debug-query
```
</examples>

<instruction spec="markdown">
如以上示例不能达成目的，使用 **mempal skill** 技能检索记忆系统，用关键词：`ast-grep`, `AST搜索`, `结构化搜索`, `代码模式匹配`, `代码搜索`, `代码查询` 等检索。
</instruction>

<resources spec="markdown">
完整的说明文档在：

- `references/rule_reference.md` — 规则完整参考（原子/关系/复合规则+元变量）
- `references/cli_commands.md` — CLI命令参考与内联规则转义
- `references/recipes.md` — 常见用例
</resources>

</xml>
