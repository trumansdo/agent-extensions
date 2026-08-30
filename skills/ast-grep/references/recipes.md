<xml role="严格遵守人格角色定义" desc="ast-grep 参考文档：recipes">

<instruction spec="markdown">

# ast-grep 常见用例

</instruction>

<instruction spec="markdown">

## 查找包含特定内容的函数

查找使用了 await 的异步函数：
```bash
ast-grep scan --inline-rules "id: async-await
language: javascript
rule:
  all:
    - kind: function_declaration
    - has:
        pattern: await \$EXPR
        stopBy: end" /path/to/project
```

</instruction>

<instruction spec="markdown">

## 查找特定上下文中的代码

查找类方法中的 console.log：
```bash
ast-grep scan --inline-rules "id: console-in-class
language: javascript
rule:
  pattern: console.log(\$\$\$)
  inside:
    kind: method_definition
    stopBy: end" /path/to/project
```

</instruction>

<instruction spec="markdown">

## 查找缺少预期模式的代码

查找没有 try-catch 的异步函数：
```bash
ast-grep scan --inline-rules "id: async-no-trycatch
language: javascript
rule:
  all:
    - kind: function_declaration
    - has:
        pattern: await \$EXPR
        stopBy: end
    - not:
        has:
          pattern: try { \$\$\$ } catch (\$E) { \$\$\$ }
          stopBy: end" /path/to/project
```

</instruction>

</xml>
