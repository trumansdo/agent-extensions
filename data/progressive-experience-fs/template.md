---
type: scratch
scene: ""                     # [锚点·不可变] 场景锚点，描述"什么情况下发生的"（如"用户纠正AI行为"）
trigger: ""                   # [锚点·不可变] 触发条件，描述用户说什么时命中（如"用户说'不对'/'错了'"）
importance: 3                 # 重要性 1-5，越大衰减越慢，影响初始和触发后强度
strength: 100.0               # 记忆强度 0-100，由 decay.py 计算维护
last_recalled: YYYY-MM-DD     # 最后提取/命中日期
created: YYYY-MM-DD HH:mm
updated: YYYY-MM-DD HH:mm
tags: []                     # 标签优先中文，如必须用英文（技术专有名词），需同时保留中文翻译（如 'ZeroFlow/零流式编程'），用于跨领域过滤与检索匹配
status: active                # active（strength≥10） | archived（strength<10）
source:                       # 仅 domains/projects，来源 scratch 笔记路径
project:                      # 仅 projects，所属项目名
---
