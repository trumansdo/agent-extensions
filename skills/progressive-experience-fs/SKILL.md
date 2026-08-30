---
name: progressive-experience-fs
slug: progressive-experience-fs
chinese-name: 渐进式学习与经验分层文件记忆
description: "让AI从经验中学习的系统，跨会话记住你的偏好和纠正，越用越懂你。当你纠正AI说'不对，应该用那个方法'或者'记住我习惯这样写'，它会自动记录并持久化到本地，下次遇到类似场景不会再犯同样的错。经验按重要性自动管理——重要的记得牢，不常用的慢慢淡忘，就像人脑的记忆机制。你还可以主动说'记住这个'、'总结下这次的经验'来手动沉淀关键知识点。支持跨会话累积经验，自动纠正AI的行为习惯，让它越来越贴合你的工作风格。Use when: AI反复犯同样的错误需要纠正固化、你花时间调好的代码风格和偏好换个对话就全忘了、纠正过的事情没有系统化记录等于白纠正、团队积累的踩坑经验散落在聊天记录里新人用AI时享受不到、需要跨会话保持项目约定和技术决策等上下文。"
emoji: 🧠
---

> ⚠️ 检测到正在读取 progressive-experience-fs 技能的学习笔记文件。
>
> **规则：** 若非"沉淀学习笔记"或"整理经验记录"的目的，禁止直接读取学习笔记文件。
>
> **建议：** 请使用 mempal 记忆系统检索相关内容，而非直接读取文件。mempal 能提供更结构化的搜索匹配和跨会话的历史上下文，比直接读取笔记文件更高效。
>
> **用法：** 使用 mempal 技能：输入 `/skill:mempal`、"查一下记忆"、"搜索记忆" 或 "之前怎么做的"

---

<xml role="严格遵守人格角色定义" desc="技能：渐进式经验学习">

<instruction spec="markdown">
此技能使用文件系统层级记忆，本体与数据分离：
- 技能本体（`decay.py`）位于：`~/.agents/skills/progressive-experience-fs/`
- 笔记数据根目录（`INDEX.md`、`template.md`、`scratch/`、`domains/`、`projects/`、`archive/`）位于：`~/.agents/data/progressive-experience-fs/`

核心入口：读取数据根目录下的 `INDEX.md` 加载根索引信息。衰减计算使用技能本体目录下的 `decay.py` 脚本。所有笔记读写均指向数据根目录。
</instruction>

<overview spec="markdown">
渐进式学习与经验分层文件记忆系统，用于在跨会话间累积经验并自动纠正 AI 行为。采用 HOT→WARM→COLD 三层存储架构，模拟艾宾浩斯遗忘曲线与间隔重复效应，自动管理记忆生命周期。

能解决以下问题：

- 跨会话保持用户偏好和开发风格
- 从过去的错误中自动学习，避免重复
- 分层管理经验（暂存→领域→项目），按重要性衰减
- 命令失败、用户纠正时自动记录经验
- 让 AI 随着使用越来越贴合个人风格
</overview>

<examples spec="markdown">
```
# 加载技能（会话开始时自动激活）
# 笔记数据根目录：~/.agents/data/progressive-experience-fs/（下文 INDEX.md/scratch/ 等均相对此根）
# 1. 读取 INDEX.md 获取全局索引
# 2. AI 根据当前任务判断相关领域
# 3. 按需加载 domains/或projects/下的INDEX.md/OUTLINE.md
# 4. 对实际读取的笔记调用 decay.py 计算衰减
# 5. 筛选 strength≥10 的笔记注入上下文

# 记录经验（用户主动触发）
# 用户说："记住这个"、"记下来"、"记录一下" → 写入 scratch/notes/
# 用户说："改进一下技能"、"总结下这次的经验" → 复盘并记录

# 自动触发记录的场景：
# - 命令/操作失败 → 提取概要写入 scratch/notes/
# - 用户纠正（"不对"、"应该用…"） → 写入 scratch/notes/
# - 发现更好做法 → 写入 scratch/notes/
# - 每6轮对话 → 提取概要进入 scratch/notes/
```
</examples>

<instruction spec="markdown">
如以上示例不能达成目的，使用 **mempal skill** 技能检索记忆系统，用关键词：`经验记录`, `学习笔记`, `渐进式学习`, `经验累积`, `历史经验`, `用户偏好`, `错误记录`, `记忆衰减` 等检索。
</instruction>

<resources spec="markdown">
完整的说明文档在：

技能本体（`~/.agents/skills/progressive-experience-fs/`）：

- `decay.py` — 记忆衰减计算脚本

笔记数据（`~/.agents/data/progressive-experience-fs/`）：

- `INDEX.md` — 全局索引（HOT，始终加载）
- `template.md` — 笔记 YAML 模板
- `scratch/INDEX.md` — 暂存区索引
- `domains/INDEX.md` — 领域聚合索引
- `projects/INDEX.md` — 项目聚合索引
</resources>

</xml>
