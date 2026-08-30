<xml role="严格遵守人格角色定义" desc="lsp-tool 参考文档：cli_reference">

<instruction spec="markdown">

# lsp_tool CLI 完整参考

</instruction>

<instruction spec="markdown">

## 语法

```
lsp_tool [全局选项] --project-dir <DIR> <子命令>
```

`--project-dir` 为必填项，指定项目根目录（AI 多项目切换场景）。

</instruction>

<instruction spec="markdown">

## 全局选项

| 选项 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `--project-dir` | Path | **必填** | 项目根目录 |
| `--json` | flag | false | JSON 结构化输出（否则人类可读文本） |
| `--server` | String | `auto` | 服务器 id：`jdtls`/`javac-lsp`/`rust-analyzer`/`pyright`/`typescript-language-server`/`kotlin-language-server`/`clangd` |
| `--command` | String | — | 覆盖服务器启动命令（最高优先级），如 `"python D:\...\jdtls.py"` |
| `--maven-settings` | String | — | Maven settings.xml 路径（注入 `-Djava.configuration.maven.userSettings`） |
| `--data-dir` | String | — | jdtls workspace 根目录（覆盖配置） |
| `--open-delay-ms` | u64 | 200 | didOpen 后缓冲等待 ms |
| `--config` | Path | exe 同级 `binconfig.toml` | 配置文件路径 |
| `--classpath` | String | — | javac-lsp classpath（分号分隔 jar 路径） |
| `--classpath-file` | Path | — | javac-lsp classpath 文件（每行一个 jar） |

</instruction>

<instruction spec="markdown">

## 子命令

### symbols — 文件符号大纲

```
lsp_tool --project-dir <DIR> symbols <FILE>
```

输出类/接口/方法/字段树。比全文读取省 ~95% token。

### hover — 悬停信息

```
lsp_tool --project-dir <DIR> hover <FILE> --line <N> --char <N>
```

| 参数 | 说明 |
|------|------|
| `--line` | 行号（**1-based**，AI 习惯，内部自动转 0-based） |
| `--char` | 列号（0-based 字符偏移） |

输出类型签名 + 文档注释。

### definition — 跳转定义

```
lsp_tool --project-dir <DIR> definition <FILE> --line <N> --char <N>
```

返回定义所在的文件路径 + 行列范围。

### references — 查找引用

```
lsp_tool --project-dir <DIR> references <FILE> --line <N> --char <N> [--no-declaration]
```

| 参数 | 说明 |
|------|------|
| `--no-declaration` | 排除声明位置，仅返回调用点 |

### completion — 代码补全

```
lsp_tool --project-dir <DIR> completion <FILE> --line <N> --char <N>
```

返回当前位置可用的补全项列表（成员/方法/关键字）。

### test — 完整测试套件

```
lsp_tool --project-dir <DIR> test <FILE>
```

运行 23 项 LSP 能力验证：hover/symbols/completion/definition/references/hierarchy/rename/诊断等。输出 PASS/FAIL 汇总。

### clean — 清理工作空间

```
lsp_tool --project-dir <DIR> [--data-dir <DIR>] clean
```

删除 jdtls 工作空间缓存目录（默认 `$TMP/lsp_tool`，可通过 `--data-dir` 指定）。下次 LSP 操作时 jdtls 自动重建索引。纯文件操作，秒级完成。

### build — 构建工作空间

```
lsp_tool --project-dir <DIR> build
```

触发 jdtls `java/buildWorkspace`，强制全量编译索引。仅 jdtls 支持，javac-lsp 无此功能。

### workspace-symbols — 工作区符号搜索

```
lsp_tool --project-dir <DIR> workspace-symbols <QUERY>
```

跨文件搜索类/方法/字段名。仅 jdtls 支持。

### signature-help — 签名帮助

```
lsp_tool --project-dir <DIR> signature-help <FILE> --line <N> --char <N>
```

返回方法参数列表和当前参数位置。仅 jdtls 支持。

### formatting — 格式化文件

```
lsp_tool --project-dir <DIR> formatting <FILE>
```

返回格式化后的全文（含换行/缩进修正）。仅 jdtls 支持。

### code-action — 代码操作

```
lsp_tool --project-dir <DIR> code-action <FILE> --line <N> --char <N>
```

返回可用快速修复（导入整理、异常处理等）。仅 jdtls 支持。

### folding — 折叠范围

```
lsp_tool --project-dir <DIR> folding <FILE>
```

返回可折叠代码块范围（import/方法/注释等）。仅 jdtls 支持。

### rename — 重命名符号

```
lsp_tool --project-dir <DIR> rename <FILE> --line <N> --char <N> --new-name <NAME>
```

| 参数 | 说明 |
|------|------|
| `--new-name` | 新名称 |

返回工作区编辑（所有需要修改的位置）。仅 jdtls 支持。

</instruction>

<instruction spec="markdown">

## binconfig.toml 配置

```toml
[lsp]
open_delay_ms = 200                    # didOpen 后缓冲(ms)

[lsp.jdtls]
disabled = false                        # 默认 true（禁用），需显式 false 启用
data_dir = "D:/code_space/jdtls-ws"  # workspace 根目录; 子目录按 sha1(project_dir) 隔离
command = [                               # 完整启动命令（支持 ${var} 变量替换）
    "${java}",
    "-Xmx2G",
    "-Declipse.application=org.eclipse.jdt.ls.core.id1",
    "-Dosgi.sharedConfiguration.area=${configuration}",
    "-Djava.configuration.maven.userSettings=${maven_settings}",
    "-jar", "${launcher}",
]

[lsp.jdtls.vars]                         # 变量定义，command 中 ${key} 自动替换
java = "D:\\program\\Java\\jdk-21.0.10\\bin\\java.exe"
launcher = "D:\\program\\jdtls\\...\\plugins\\org.eclipse.equinox.launcher_*.jar"
configuration = "D:\\program\\jdtls\\...\\config_win"
maven_settings = "D:\\program\\apache-maven\\conf\\settings.xml"

[lsp.javac-lsp]
disabled = false
command = [
    "${java}",
    "--add-exports", "jdk.compiler/com.sun.tools.javac.api=ALL-UNNAMED",
    "--add-exports", "jdk.compiler/com.sun.tools.javac.code=ALL-UNNAMED",
    "--add-exports", "jdk.compiler/com.sun.tools.javac.comp=ALL-UNNAMED",
    "--add-exports", "jdk.compiler/com.sun.tools.javac.main=ALL-UNNAMED",
    "--add-exports", "jdk.compiler/com.sun.tools.javac.tree=ALL-UNNAMED",
    "--add-exports", "jdk.compiler/com.sun.tools.javac.model=ALL-UNNAMED",
    "--add-exports", "jdk.compiler/com.sun.tools.javac.util=ALL-UNNAMED",
    "--add-opens", "jdk.compiler/com.sun.tools.javac.api=ALL-UNNAMED",
    "-classpath", "${classpath}",
    "org.javacs.Main",
]

[lsp.javac-lsp.vars]
java = "D:\\program\\Java\\jdk-25.0.4\\bin\\java.exe"
classpath = "D:\\...\\gson.jar;D:\\...\\java-language-server.jar"
```

优先级：**命令行参数 > 配置文件 > 内置默认**。

**disabled 字段**：默认 `true`（安全策略），每个服务器必须显式 `disabled = false` 才启用。

</instruction>

<instruction spec="markdown">

## 语言服务器注册表

| id | 语言 | 扩展名 | 默认命令 | 备注 |
|:--|:--|:--|:--|:--|
| `jdtls` | Java | `.java` | `jdtls`（需配置覆盖） | 功能完整，跨文件引用精确 |
| `javac-lsp` | Java | `.java` | `java ... org.javacs.Main` | 轻量快速，跨文件引用受限 |
| `rust-analyzer` | Rust | `.rs` | `rust-analyzer` | |
| `pyright` | Python | `.py` | `pyright-langserver --stdio` | |
| `typescript-language-server` | TypeScript | `.ts/.tsx/.js/.jsx` | `typescript-language-server --stdio` | |
| `kotlin-language-server` | Kotlin | `.kt/.kts` | `kotlin-language-server` | |
| `clangd` | C/C++ | `.c/.h/.cpp/.hpp` | `clangd` | |

`--server auto`（默认）按文件扩展名自动检测，`.java` → `javac-lsp`。

</instruction>

<instruction spec="markdown">

## 注意事项

- **行号**：`--line` 为 1-based（与编辑器行号一致），`--char` 为 0-based（与编辑器列号一致），内部自动转 LSP 0-based Position
- **光标位置**：放在目标 token **中间**，避免边缘误命中相邻 token
- **jdtls workspace** 不能放项目目录内（Eclipse 报 overlaps）→ `data_dir` 放项目外，子目录按 sha1 自动隔离
- **rust-analyzer 首次慢**（~15s）：hover/definition 返回 null 时调大 `--open-delay-ms 15000`
- **Rust 依赖未下载**时语义功能不可用 → 先 `cargo fetch` 预热
- **Windows spawn** 需真实可执行文件（.bat 不可行）→ 配置中用绝对路径 exe
- **-data 注入**：仅对含 `-jar` 的命令（equinox launcher）注入，rust-analyzer/clangd 等不受影响

### javac-lsp 专项

- **声明处 hover 不工作**：字段声明/方法声明处 hover 返回空（上游 `FindHoverElement` 限制），调用点/类型引用/局部变量 hover 正常
- **跨文件引用受限**：`FileStore.all()` 仅含已 didOpen 文件，首次 refs 可能只有当前文件结果
- **方案C自动回退**：refs/completion 空结果时自动 grep → didOpen 关联文件 → 重试；仍空则提示换 jdtls
- **classpath 必须正确**：javac-lsp 依赖 classpath 解析类型，用 `--classpath` 或 `--classpath-file` 指定
- **仅支持 symbols/definition/hover/refs/completion**，其他命令（formatting/rename 等）不可用

### jdtls 专项

- **全功能支持**：所有 LSP 命令均可用，跨文件引用精确
- **启动较慢**：首次 ~15s（需构建工作空间索引），后续复用进程
- **默认禁用**：binconfig.toml 中 `disabled = true`，需显式 `disabled = false` 启用

</instruction>

<instruction spec="markdown">

## 环境变量

| 变量 | 说明 |
|------|------|
| `RUST_LOG` | 日志级别，默认 `ai_cli=warn`，调试用 `ai_cli=debug` |

</instruction>

</xml>
