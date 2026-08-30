---
type: scratch
scene: "用户要求将prompts/asymptotic-think.txt中的websearch/context7/webfetch全部强制改为走lore-glean子代理，同时lore-glean子代理加上这三种检索方式并在输入协议中列出可用方法及主代理指定方式"
trigger: "用户说'prompts/asymptotic-think.txt里面用websearch/context7/webfetch三个的也改成强制调用用 task 创建 lore-glean 子代理'"
importance: 3
strength: 100.0
last_recalled: 2026-07-12
created: 2026-07-12 19:30
updated: 2026-07-12 19:30
tags:
  - lore-glean/lore-glean
  - asymptotic-think/渐近式思考
  - websearch/网络搜索
  - context7/文档查询
  - webfetch/页面抓取
  - retrieval/检索
  - subagent/子代理
  - opencode-config/opencode配置
status: active
---
# lore-glean 集成 websearch+context7+webfetch

## 背景

原来 `prompts/asymptotic-think.txt` 中的 gate 门控和 principle 直接将 websearch/context7/webfetch 列为主代理可选的外部检索方式。但这造成了两个问题：
1. 主代理直接调这些工具会污染 DeepSeek prefix 缓存
2. 违反了 lore-glean 子代理的隔离设计原则

## 修改内容

### 文件1: `prompts/asymptotic-think.txt`（4处改动）

| 位置 | 旧内容 | 新内容 |
|:--|:--|:--|
| Principle 1 | `task创建lore-glean综合检索(scope=web/...)` | `task创建lore-glean子代理...lore-glean内置websearch/context7/webfetch全部外部检索能力，主代理不得直接调用这些工具` |
| Gate Q2 | `是否先lore-glean综合检索后外部(websearch/context7)获取信息？` | `外部检索(websearch/context7/webfetch)是否通过task创建lore-glean子代理完成（而非主代理直接调用）？` |
| Gate Q4 | `外部检索：是否仅在本地不足时才发起 websearch/context7/webfetch？` | `外部检索：是否仅在本地不足时才通过task创建lore-glean子代理发起websearch/context7/webfetch？` |
| Self-check Q3 | `本地检索是否用task创建lore-glean子代理` | `检索是否用task创建lore-glean子代理（禁止主代理直接调websearch/context7/webfetch）` |
| Self-check Q8 | `检索是否通过lore-glean子代理执行（而非直接skill/bash）` | `检索是否通过lore-glean子代理执行（而非直接skill/bash或websearch/context7/webfetch）` |

### 文件2: `prompts/lore-glean.txt`（5处改动）

1. **输入协议**：新增 `<required_methods>` 字段，主代理指定需要的检索方式
2. **可用方法列表**：新增 "lore-glean 可用检索方式" 表格（websearch/context7/webfetch）
3. **scope=web**：新增 context7 检索方式说明
4. **工具权限**：新增 context7 行（✅ 允许）
5. **context 段**：新增 `<required_methods>` 字段说明

### 文件3: `opencode.jsonc`

- lore-glean 权限段新增 `"context7": "allow"`

## 协作流程

改造后：
```
主代理 ──task(lore-glean)──→ lore-glean
                                 ├── websearch (通用网络搜索)
                                 ├── context7   (库/框架文档)
                                 └── webfetch   (指定URL内容)
主代理不再直接调 websearch/context7/webfetch
```

## 输入协议设计要点

- 主代理通过 `<required_methods>` 指定需要的检索方式
- 默认 `all` 表示全部并行
- lore-glean 在协议区列出可用检索方式，主代理据此选择
