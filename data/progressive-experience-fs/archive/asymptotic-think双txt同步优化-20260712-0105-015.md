---
type: scratch
scene: "用户要求优化 rules/asymptotic-think/system.txt 和 user.txt — 两个文件内容保持一致，按与 prompts/asymptotic-think.txt 同样目标优化"
trigger: "用户说'优化 rules/asymptotic-think 目录下两个 txt，目标同上，两个保持一致'"
importance: 3
strength: 100.0
last_recalled: 2026-07-12
created: 2026-07-12 01:05
updated: 2026-07-12 01:05
tags:
  - prompt-engineering/提示词工程
  - optimization/优化
  - asymptotic-think/渐近式思考
  - gate/门控
  - commandments/八荣八耻
  - token-efficiency/Token效率
  - V4-Flash/V4-Flash
status: active
---

# asymptotic-think system.txt + user.txt 同步优化

## 改动

两个文件（原完全相同，67行，~1800 chars）优化后：1207 chars（↓约33%）

### 具体改动

1. **commandments 表头精简**："荣（必须做到）/耻（绝对禁止）" → "必须做到/绝对禁止"
2. **gate 门控大幅压缩**：去掉"本文件注入在 prompt 末尾，优先级高于..."等散文，5个检查项去括号压缩
3. **commandments_final Sandwich结尾**：不再重复完整8行表格，改为一行引用确认"以上八荣八耻为不可违反底线，输出前必须逐条确认"
4. **wrong_right** → **constraints表格**：英文Wrong/Right格式改为中文"禁止/必须"双列表格

### 设计理由

- Sandwich 模式保留但结尾用简写 — 去掉了10行重复表格，只保留引用确认，减少 Flash 阅读"中间稀释"的风险同时保持约束效力
- 门控压缩为5条直接编号指令 — 去掉"逐项自问"、"判定"等冗余词
- 约束表格化 — Flash 对表格中逐条匹配的响应优于散文列表
