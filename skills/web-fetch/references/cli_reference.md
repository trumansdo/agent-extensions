<xml role="严格遵守人格角色定义" desc="web-fetch 参考文档：cli_reference">

<instruction spec="markdown">

# web_fetch CLI 完整参考

</instruction>

<instruction spec="markdown">

## 语法

```
web_fetch [OPTIONS] <URL> [URL...]
```

</instruction>

<instruction spec="markdown">

## 参数

| 参数 | 简写 | 类型 | 默认值 | 说明 |
|------|------|------|--------|------|
| `URL` | — | `String` (1..N) | **必填** | 目标网页URL，支持多个并发获取 |

</instruction>

<instruction spec="markdown">

## 选项

| 选项 | 简写 | 类型 | 默认值 | 说明 |
|------|------|------|--------|------|
| `--spa` | `-s` | `bool` | `false` | 强制使用Headless浏览器渲染 |
| `--output` | `-o` | `PATH` | stdout | 输出路径（单URL→文件，多URL→目录） |
| `--format` | `-f` | `md`/`json`/`text` | `md` | 输出格式 |
| `--browser` | — | `PATH` | 自动检测 | 自定义浏览器可执行文件路径 |
| `--timeout` | — | `u64` | `30` | 单个请求超时秒数 |

</instruction>

<instruction spec="markdown">

## 输出格式

### Markdown (`md`) — 默认
适合AI agent消费，保留标题层级、链接、列表等结构。

### JSON (`json`)
包含元数据（URL、状态码、抓取模式等）的结构化输出。

### 纯文本 (`text`)
去除所有标记的纯文本内容。

</instruction>

<instruction spec="markdown">

## 获取策略

```
静态HTTP请求
  ├── 成功 + 非SPA → 直接使用
  ├── 成功 + SPA检测 → 降级到浏览器
  └── 失败 → 降级到浏览器

浏览器渲染
  ├── 成功 → 使用
  └── 失败 → 报错退出
```

使用 `--spa` 标志可跳过静态HTTP阶段。

</instruction>

<instruction spec="markdown">

## 多URL行为

- 每个URL独立执行完整流水线（获取→提取→格式化）
- 通过 `tokio::spawn` 并发执行，互不阻塞
- 结果按输入顺序排序后输出
- 最终打印汇总：`── N/M succeeded ──`
- 任一URL失败则退出码为1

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

# 基础用法
web_fetch https://example.com

</instruction>

<instruction spec="markdown">

# 保存到文件
web_fetch -o page.md https://example.com

</instruction>

<instruction spec="markdown">

# 强制浏览器渲染
web_fetch --spa https://spa.example.com

</instruction>

<instruction spec="markdown">

# 批量并发
web_fetch -o ./pages https://a.com https://b.com https://c.com

</instruction>

<instruction spec="markdown">

# JSON输出
web_fetch -f json https://api.example.com

</instruction>

<instruction spec="markdown">

# 自定义超时
web_fetch --timeout 60 https://slow.example.com

</instruction>

<instruction spec="markdown">

# 指定浏览器
web_fetch --browser "C:\Program Files\Google\Chrome\Application\chrome.exe" https://example.com
```

</instruction>

</xml>
