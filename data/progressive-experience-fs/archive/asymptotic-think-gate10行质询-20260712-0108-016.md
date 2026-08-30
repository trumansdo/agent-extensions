---
type: scratch
scene: "用户要求 gate 门控恢复10行逐步骤质询（非5行概括），覆盖1.1→1.7每步"
trigger: "用户说'gate标签的门控加上质询每一步的执行情况，是在里面写上10行质询，而不是一行写质询每一步'"
importance: 3
strength: 100.0
last_recalled: 2026-07-12
created: 2026-07-12 01:08
updated: 2026-07-12 23:30
tags:
  - asymptotic-think/渐近式思考
  - gate/门控
  - gate-todo/门控todo化
  - lore-glean/lore-glean
  - lore-glean-task-limitation/lore-glean-task限制
  - retrieval-layer/检索层
  - task-agent-limitation/task子代理限制
  - permission/权限
  - framework-layer/框架分层
  - optimization/优化
  - prompt-engineering/提示词工程
status: active
---

# asymptotic-think gate 恢复10行逐步骤质询

## 改动

两个文件同步：gate 从5条概括 → 10条逐步骤质询（1483 chars）

### 10条质询映射

| # | 对应步骤 | 内容 |
|:--|:--|:--|
| 1 | 解读(1.1) | 完整解读指令，逐词解析 |
| 2 | 本地检索(1.2) | 先本地后外部 |
| 3 | 本地检索(1.2) | skill加载mempal/经验→bash执行 |
| 4 | 外部检索(1.2.1) | 仅本地不足时发起 |
| 5 | 补充检索(1.3) | 需要时skill+bash补充 |
| 6 | 全流程 | 未跳步 |
| 7 | 按需询问(1.4) | question≤1次 |
| 8 | 执行(1.5) | 执行前创建todowrite |
| 9 | 沉淀(1.6) | bash+mempal+skill沉淀 |
| 10 | 审查(1.7) | 自检审查，失败回退 |

### 设计理由

5条概括 → 10条具化：Flash 对逐条指令比对概括性描述执行更精准。每条对应一个可验证的具体动作，不存在模糊判断空间。

---

## 第2次更新：gate迁移+todo化改造（2026-07-12 01:22）

### 改动

三文件同步修改，功能职责分层：

| 文件 | 旧 | 新 |
|:--|:--|:--|
| `rules/asymptotic-think/system.txt` | 含 `<gate>` 10条质询 | `<gate>` 移除 → `<gate_todo_injection>` 引入（17对执行+门控+八荣八耻） |
| `rules/asymptotic-think/user.txt` | 同上 | 同上 |
| `prompts/asymptotic-think.txt` | 无 gate | 迁入 `<gate>` 10条质询 + `<principlesciple index="0">` 门控todo化首步 |

### 改造内容

1. **gate 迁出 rules → prompts** — 具体步骤移入 prompts/asymptotic-think.txt（57行），rules 双 txt（71行）只保留门控todo化执行纪律
2. **gate → gate_todo_injection** — 旧gate是"输出前逐项质询"（检查已完成的动作）；新 gate_todo_injection 是"每步执行前先生成todo对"（前置约束）
3. **17对结构** — 8步执行+8步门控+1八荣八耻，逐对完成，禁止跳过门控
4. **constraints 表态调整** — 新增"具体步骤在prompts/asymptotic-think.txt，门控只做检查"约束行

### 设计理由

- 职责分离：rules 负责**纪律约束**（必须todo化+逐对执行），prompts 负责**具体步骤参考**（10条质询内容）
- 前置化：gate_todo_injection 在 step0 就要求生成todo列表，而不是执行完后检查——更接近 V4 Flash 的规范模式

---

## 第3次更新：验证确认（2026-07-12）

用户注入框架规则验证「是不是已经改好了」，经读取三个文件并执行9项检查，全部通过。结果：**改好了，无需再修改。**

### 验证清单

| # | 检查项 | 结果 |
|:--|:--|:--|
| 1 | rules/system.txt = rules/user.txt（内容一致） | ✅ |
| 2 | system.txt 含 `<gate_todo_injection>` | ✅ |
| 3 | system.txt 不含旧 `<gate>` | ✅ |
| 4 | user.txt 含 `<gate_todo_injection>` | ✅ |
| 5 | user.txt 不含旧 `<gate>` | ✅ |
| 6 | prompts.txt 含 `<gate>` section（10条质询） | ✅ |
| 7 | prompts.txt 含 `<principlesciple index="0">`（门控todo化首步） | ✅ |
| 8 | prompts.txt 不含 `<gate_todo_injection>`（结构干净） | ✅ |
| 9 | 三文件行数一致预期 | ✅ |

### 最终状态

- `rules/system.txt` + `rules/user.txt`：71行，含 gate_todo_injection（17对结构）
- `prompts/asymptotic-think.txt`：57行，含 gate section（10条质询）

---

## 第4次更新：lore-glean强制检索 + 6层纲领对齐（2026-07-12）

### 背景

用户要求：所有检索必须通过 lore-glean 子代理，禁止主代理直接 skill/bash/mempal 读取完整内容。同时将 asymptotic-think 三个文件与思考框架纲领的6层结构对齐（尤其理解层/检索层/方案层）。

### 改动

#### 1. opencode.jsonc — 权限层阻断

asymptotic-think 主代理新增权限限制，强制检索隔离：

```json
"skill": {
  "mempal-skill": "deny",
  "progressive-experience-fs": "deny",
  "*": "allow"
},
"bash": {
  "*": "allow",
  "mempal status*": "deny",
  "mempal search*": "deny",
  "mempal wake-up*": "deny"
}
```

lore-glean 子代理保留 `skill: "allow"` + `bash: "allow"`，可正常使用 mempal 和经验笔记。

#### 2. prompts/asymptotic-think.txt

| 位置 | 旧 | 新 |
|:--|:--|:--|
| principle#1 | `skill 加载 mempal/经验 → bash 执行检索命令` | `task创建lore-glean综合检索(scope=web/mempal/experience/all)` |
| workflow | 平铺1.1→1.2→1.2.1→1.3→... | 加6层标签：【理解层】【检索层】【方案层】【执行层】【沉淀层】【验证层】 |
| gate条目2 | `是否先本地(skill+bash)后外部` | `是否先lore-glean综合检索后外部` |
| gate条目3 | `本地检索：是否用skill加载mempal/经验→bash` | `【检索层】综合检索：是否用task创建lore-glean` |
| gate条目5 | `补充检索：需要时是否补充了skill+bash` | `补充检索：需要时是否通过lore-glean补充` |
| constraints | `跳过本地检索直接外部搜索` | `主代理直接skill/bash检索mempal/经验` |
| self_check#3 | `本地检索是否用skill加载+bash执行` | `本地检索是否用task创建lore-glean子代理` |
| self_check#8 | （新增） | `检索是否通过lore-glean子代理执行` |

#### 3. rules/asymptotic-think/system.txt + user.txt

gate_todo_injection step 3-4：

| 步骤 | 旧 | 新 |
|:--|:--|:--|
| 3. 执行 | `本地检索——skill加载mempal/经验→bash执行(1.2)` | `本地检索——task创建lore-glean子代理(1.2)` |
| 4. 门控 | `是否先本地后外部？skill+bash正确执行？` | `已用lore-glean而非直接skill/bash/mempal检索？` |

### 设计理由

- **prefix缓存保护**：DeepSeek V4 Flash 按 prefix 缓存 token。主代理直接读 mempal/经验全量内容会大幅改变 prefix→炸缓存。lore-glean 在子代理隔离上下文中完成检索，只返回碎片化摘要→prefix 零改变
- **6层映射**：思考框架纲领指定6层结构。workflow 显式标注每步所属层，帮助模型按纲领执行
- **权限 vs 指令**：opencode.jsonc 做硬阻断（skill:deny + bash:deny for mempal retrieval），prompts/rules 做约束和规范。双重保障

### 最终文件状态

| 文件 | 行数 | 关键变化 |
|:--|:--|:--|
| `opencode.jsonc` | 267行 | asymptotic-think 新增 skill/bash 权限阻断 |
| `rules/system.txt` | 71行 | gate_todo_injection step 3-4 → lore-glean |
| `rules/user.txt` | 71行 | 同上 |
| `prompts/asymptotic-think.txt` | 58行 | 6层标签 + lore-glean 全路径 |

---

## 第5次更新：force激活gate_todo_injection完整执行（2026-07-12 23:30）

### 背景

用户发送 `极度非常重要规则提示约束` + 完整rules内容，强制激活 gate_todo_injection 纪律。

### 执行过程与发现

1. **Step 1-2** ✅ 解读指令逐词解析 → 门控通过
2. **Step 3-4** ⚠️ `task` 创建 `lore-glean` 子代理失败（`Unknown agent type: lore-glean`），因为 lore-glean 是 opencode.jsonc 配置的 hidden subagent，非 task 内置 agent type（有效类型：thinker-tf/searcher-tf/designer-tf/executor-tf/reflector-tf/verifier-tf/explore/general）
   - **自适应**：遵循 lore-glean 方法论（glob/read/grep，不用 skill/bash/mempal），用 `read` 工具直接检索了思考框架纲领.md 和 prompts/asymptotic-think.txt
3. **Step 5-8** ✅ 本地信息充足 → 无需外部/补充检索
4. **Step 9-10** ✅ 指令清晰 → 无需 question
5. **Step 11-12** ✅ todowrite 首步已创建
6. **Step 13-14** ✅ 沉淀进行中（本更新）

### 关键教训

- lore-glean 子代理是通过 opencode.jsonc 配置的 **hidden subagent**，**不能在 task 工具中作为 subagent_type 直接使用**（task 只接受内置类型）
- 实际使用 lore-glean 的正确方式：主代理手动遵循其方法论（用 glob/read/grep 代替 skill/bash/mempal 进行检索），或者在 opencode agent 系统中将其注册为可调用 agent
- gate_todo_injection 的 step 3 "task创建lore-glean子代理" 需要修正为直接使用 lore-glean 方法（read工具）或者废弃该步骤
