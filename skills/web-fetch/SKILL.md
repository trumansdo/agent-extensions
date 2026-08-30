---
name: web-fetch
description: "抓取网页内容并转为干净文本、Markdown或JSON格式的命令行工具。不管是普通静态HTML页面还是用React、Vue、Angular写的现代SPA单页应用都能搞定——遇到JS动态渲染的页面会自动启动无头浏览器来渲染后再提取内容，确保拿到的不是空壳HTML，而是用户实际看到的完整正文。支持一次批量抓取多个URL，自动去除广告、导航栏等噪音内容，输出格式可选纯文本、Markdown或结构化JSON（方便后续程序处理和分析）。Use when: 需要获取网页内容、阅读在线文档和API参考、抓取JS渲染的动态页面、批量提取网页信息做汇总分析、获取最新网页内容作为决策依据。"
---

<xml role="严格遵守人格角色定义" desc="技能：网页内容抓取">

<instruction spec="markdown">
此技能使用 `web_fetch` 命令行工具。

可执行文件位置：`~/.agents/data/bin/web_fetch.exe`（Windows）或 `~/.agents/data/bin/web_fetch`（Linux/Mac）。调用时请使用该绝对路径。

安装方式：基于 ai_cli 库，预编译二进制，直接运行。
</instruction>

<overview spec="markdown">
并发获取网页内容，支持静态 HTTP 请求和 Headless 浏览器渲染两种模式，自动检测 SPA（单页应用）页面并在需要时降级到浏览器渲染。支持多个 URL 并发获取，输出格式可选 Markdown、JSON 或纯文本。单 URL 输出到文件或 stdout，多 URL 输出到目录。

能解决以下问题：

- 需要获取网页的正文内容（非原始HTML）
- 目标页面是JS渲染的SPA应用，静态HTTP无法获取内容
- 需要同时获取多个网页，且希望并发执行以提高效率
- 需要将网页内容转换为Markdown格式供AI处理
- 需要批量归档网页内容到本地文件
</overview>

<examples spec="markdown">
```
# 获取单个网页到stdout
~/.agents/data/bin/web_fetch.exe https://example.com

# 获取单个网页保存为Markdown文件
~/.agents/data/bin/web_fetch.exe -o result.md https://example.com

# 强制浏览器渲染SPA页面
~/.agents/data/bin/web_fetch.exe --spa https://react-app.example.com

# 并发获取多个URL到目录
~/.agents/data/bin/web_fetch.exe -o ./output https://a.com https://b.com https://c.com

# JSON格式输出
~/.agents/data/bin/web_fetch.exe -f json https://example.com

# 自定义超时和浏览器
~/.agents/data/bin/web_fetch.exe --timeout 60 --browser "C:\Program Files\Google\Chrome\Application\chrome.exe" https://example.com
```
</examples>

<instruction spec="markdown">
如以上示例不能达成目的，使用 **mempal skill** 技能检索记忆系统，用关键词：`web_fetch`, `网页抓取`, `网页获取`, `SPA渲染`, `Headless浏览器`, `批量下载` 等检索。
</instruction>

<resources spec="markdown">
完整的说明文档在：`references/cli_reference.md`
</resources>

</xml>
