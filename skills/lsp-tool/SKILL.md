---
name: lsp-tool
description: "LSP 语言服务器命令行检索工具——让 AI 通过 Language Server Protocol 精确理解代码项目。支持文件符号大纲（比读全文省 ~95% token）、悬停类型/文档、跳转定义、查找引用、代码补全、工作区符号搜索、签名帮助、格式化、代码操作、折叠范围、重命名，并内置 23 项 LSP 能力完整测试套件。覆盖 Java(jdtls/javac-lsp)、Rust(rust-analyzer)、TypeScript、Python(pyright)、C/C++(clangd)、Kotlin。配置走统一 binconfig.toml（exe 同级），所有关键项可被命令行参数覆盖（CLI > config > 默认）。Use when: 需要快速了解陌生文件的类/函数结构、查询某个符号的类型和文档、找方法定义与所有调用点、判断代码是否可安全修改（引用分析）、用结构化方式替代全文读取以节省 token。"
---

<xml role="严格遵守人格角色定义" desc="技能：LSP 代码检索">

<instruction spec="markdown">
此技能使用 `lsp_tool` 命令行工具。

可执行文件位置：`~/.agents/data/bin/lsp_tool.exe`（Windows）或 `~/.agents/data/bin/lsp_tool`（Linux/Mac）。调用时请使用该绝对路径。

安装方式：基于 ai_cli 库，预编译二进制，直接运行。需在 exe 同级目录放置 `binconfig.toml` 配置文件。
</instruction>

<overview spec="markdown">
通过 LSP 协议与语言服务器（jdtls / javac-lsp / rust-analyzer / clangd 等）通信，提供精确的代码检索能力。服务器按需懒启动（每语言单实例）、文件 mtime 缓存（未变更跳过 didOpen）、1-based 行号自动转换（AI 习惯）。

能解决以下问题：

- 需要快速获取文件符号大纲（类/接口/函数/字段树）——比全文读取省 ~95% token
- 需要悬停查看符号的类型签名与文档（AI 理解代码语义）
- 需要跳转定义（找方法/类型/变量的声明位置）
- 需要查找引用（分析修改影响范围、调用关系）
- 需要代码补全（查看可用成员/方法）
- 需要工作区符号搜索（跨文件搜索类/方法名）
- 需要签名帮助（查看方法参数列表）
- 需要格式化/代码操作/折叠范围/重命名
- 需要完整 LSP 能力测试（23 项：hover/symbols/completion/definition/references/hierarchy/rename/诊断等）
- 需要 JSON 结构化输出供程序解析或 AI 精确处理

**Java 双服务器**：`javac-lsp`（默认，轻量快速）和 `jdtls`（功能完整，跨文件引用精确）。`--server auto` 按扩展名选 javac-lsp。
</overview>

<examples spec="markdown">
```
# ====== javac-lsp（默认，启动快 ~3s）======

# 文件符号大纲（最省 token 的理解方式）
~/.agents/data/bin/lsp_tool.exe --classpath "target/classes" --project-dir "D:\code_space\idea\index-service" symbols "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java"

# 悬停（类型签名 + 文档，--line 为 1-based 行号，--char 为 0-based 列号）
~/.agents/data/bin/lsp_tool.exe --classpath "target/classes" --project-dir "D:\code_space\idea\index-service" hover "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java" --line 15 --char 8

# 跳转定义
~/.agents/data/bin/lsp_tool.exe --classpath "target/classes" --project-dir "D:\code_space\idea\index-service" definition "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java" --line 15 --char 8

# 查找引用（含声明）
~/.agents/data/bin/lsp_tool.exe --classpath "target/classes" --project-dir "D:\code_space\idea\index-service" references "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java" --line 15 --char 8

# 查找引用（不含声明）
~/.agents/data/bin/lsp_tool.exe --classpath "target/classes" --project-dir "D:\code_space\idea\index-service" references "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java" --line 15 --char 8 --no-declaration

# 代码补全
~/.agents/data/bin/lsp_tool.exe --classpath "target/classes" --project-dir "D:\code_space\idea\index-service" completion "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java" --line 15 --char 14

# JSON 结构化输出（程序解析/AI 精确处理）
~/.agents/data/bin/lsp_tool.exe --json --classpath "target/classes" --project-dir "D:\code_space\idea\index-service" symbols "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java"

# javac-lsp 从文件读取 classpath
~/.agents/data/bin/lsp_tool.exe --classpath-file "D:\code_space\idea\index-service\target\classpath.txt" --project-dir "D:\code_space\idea\index-service" symbols "..."

# 指定配置文件路径
~/.agents/data/bin/lsp_tool.exe --config "D:\my_config.toml" --classpath "target/classes" --project-dir "D:\code_space\idea\index-service" symbols "..."


# ====== jdtls 专属功能（javac-lsp 不支持）======

# 工作区符号搜索（跨文件搜索类/方法名）
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" workspace-symbols "IpfAtomicResult"

# 签名帮助（查看方法参数列表）
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" signature-help "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\service\impl\IndexServiceImpl.java" --line 42 --char 25

# 格式化文件
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" formatting "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java"

# 代码操作（快速修复/导入整理等）
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" code-action "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java" --line 15 --char 8

# 折叠范围
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" folding "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java"

# 重命名符号
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" rename "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java" --line 15 --char 8 --new-name "IpfAtomicResultVO"

# 构建工作空间（触发全量索引）
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" build

# 清理工作空间缓存（下次启动重建索引）
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" clean

# 跨文件精确引用（jdtls 强项）
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" references "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java" --line 15 --char 8 --no-declaration

# 完整测试套件（23 项 LSP 能力验证）
~/.agents/data/bin/lsp_tool.exe --server jdtls --project-dir "D:\code_space\idea\index-service" test "D:\code_space\idea\index-service\src\main\java\cn\com\gffunds\indexservice\entity\po\compute\IpfAtomicResultPO.java"
```
</examples>

<instruction spec="markdown">
如以上示例不能达成目的，使用 **mempal skill** 技能检索记忆系统，用关键词：`lsp_tool`, `LSP`, `jdtls`, `rust-analyzer`, `符号大纲`, `hover`, `definition`, `references`, `completion`, `binconfig.toml`, `语言服务器` 等检索。
</instruction>

<resources spec="markdown">
完整的说明文档在：`references/cli_reference.md`
</resources>

<caveats spec="markdown">
## ⚠️ 使用须知（必读）

### 行号与列号
- `--line` 为 **1-based**（与编辑器显示行号一致，第1行=1）
- `--char` 为 **0-based**（与编辑器列号一致，第1列=0）
- 工具内部自动转换为 LSP 协议要求的 0-based Position

### 光标位置建议
- **光标放在目标 token 中间位置**，避免放在边缘
- 左边缘可能命中前一个 token，右边缘可能超出 token 范围
- 示例：`private String srvCode;` → 光标在 `srvCode` 的 `v` 或 `C` 上 ✅，在首字母 `s` 或尾字母 `e` 上 ⚠️

### Java 双服务器对比

| 功能 | jdtls | javac-lsp | 备注 |
|:--|:--|:--|:--|
| symbols | ✅ | ✅ | 文件符号大纲均正常 |
| hover（调用点/类型/局部变量） | ✅ | ✅ | 方法调用处、类型引用、局部变量 hover 正常 |
| hover（声明处） | ✅ | ❌ | 字段声明/方法声明处 javac-lsp 返回空（上游 FindHoverElement 限制） |
| definition | ✅ | ✅ | 全场景正常（字段/方法/类型/变量） |
| references | ✅ | ⚠️ | javac-lsp 仅已打开文件内引用，跨文件需方案C辅助 |
| completion | ✅ | ⚠️ | javac-lsp 需方案C辅助跨文件补全 |
| workspace-symbols | ✅ | ❌ | |
| signature-help | ✅ | ❌ | |
| formatting | ✅ | ❌ | |
| code-action | ✅ | ❌ | |
| folding | ✅ | ❌ | |
| rename | ✅ | ❌ | |
| build | ✅ | ❌ | |
| clean | ✅ | ❌ | |

### javac-lsp 方案C（自动回退）
- refs/completion 返回空时，自动 grep 项目目录找包含该单词的 .java 文件 → didOpen → 重试
- 回退后仍空则输出 `[warn] javac-lsp 跨文件引用受限，建议换 --server jdtls`
- 仅 javac-lsp 触发，jdtls 不需要

### 推荐用法
- **默认 `--server auto`**：`.java` → javac-lsp（启动快 ~3s）
- **跨文件引用分析**：显式 `--server jdtls`（功能完整，启动 ~15s）
- **javac-lsp 需正确 classpath**：用 `--classpath` 或 `--classpath-file` 指定，否则类型解析失败
</caveats>

</xml>
