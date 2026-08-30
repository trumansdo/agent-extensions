---
type: index-outline
role: terminal-hybrid
scope: scratch
contains: tags, keywords (附30字内摘要), 笔记概要
description: 混合型——文件名属 INDEX.md 系列，内容直接列笔记（具 OUTLINE.md 特性）。scratch 扁平无子目录，INDEX.md 兼具索引与大纲双重功能
---

# scratch/ — 暂存区大纲

> 笔记文件统一存放在 `notes/` 子目录下。
> 上次整理: 2026-07-14（融合工程：原24笔记→14笔记，14个旧笔记移至 `archive/`）

## notes/ 笔记列表

### DSH插件开发全流程经验-20260829-1211-026.md
- 类型: scratch
- 标签: DSH/DeepSeek-Harness, Cordis/Cordis框架, 插件开发, Event总线, waterfall事件, bundle机制, profile机制, 源码分析, 学习笔记, 开发参考
- 路径: `notes/DSH插件开发全流程经验-20260829-1211-026.md`
- 状态: active
- 摘要: DSH插件开发全流程：Cordis Service模式(name+apply)+56事件矩阵(emit41/waterfall13/serial1/parallel1)+四种接入方式(dsh plugin add正式安装)+事件版本漂移教训+npm超时移交用户

### 笔记融合工程大整理-20260714-0030-000.md
- 类型: scratch
- 标签: experience/经验, note-fusion/笔记融合, cleanup/清理, workflow/工作流, optimization/优化, progressive-experience-fs/渐进式经验
- 路径: `notes/笔记融合工程大整理-20260714-0030-000.md`
- 状态: active
- 摘要: 全量笔记融合整理：24→14个scratch笔记+5组合并方案+同步INDEX+清理示例模板，含融合规则与关键决策理由

### asymptotic-think框架迭代全记录-20260714-0027-018.md
- 类型: scratch
- 标签: asymptotic-think/渐近式思考, gate/门控, optimization/优化, prompt-engineering/提示词工程, framework-layer/框架分层, six-layer/六层原则, subagent/子代理, lore-glean/lore-glean, workflow/工作流
- 路径: `notes/asymptotic-think框架迭代全记录-20260714-0027-018.md`
- 状态: active
- 摘要: 6次迭代从双层循环到六层门控的完整演进记录，含时间线+核心改动+关键决策汇总

### iced-overlay体系全解析-20260714-0026-019.md
- 类型: scratch
- 标签: iced/iced, Widget/Widget, Overlay/Overlay, API/API, pitfall/踩坑, Rust/Rust, toast/Toast, ztool/ztool, Float/Float, Tooltip/Tooltip, PickList/PickList, ComboBox/ComboBox, Pin/Pin, Menu/Menu, Renderer/Renderer
- 路径: `notes/iced-overlay体系全解析-20260714-0026-019.md`
- 状态: active
- 摘要: API踩坑/Toast模式/源码扫描三合一，含编译7陷阱+运行时4陷阱+5个overlay widget底层接口

### iced-advanced-widget-API体系研究-20260802-1840-025.md
- 类型: scratch
- 标签: iced/iced, advanced/高级接口, Widget/Widget, Overlay/Overlay, Renderer/Renderer, layout/布局, canvas/画布, shader/着色器, wgpu/wgpu, Rust/Rust, research/研究, note-index/笔记索引, ztool/ztool, git-rebase/git变基
- 路径: `notes/iced-advanced-widget-API体系研究-20260802-1840-025.md`
- 状态: active
- 摘要: advanced模块源码验证(转发层~30行)+master与0.14差异(widget独立crate+新增float/pin/sensor/themer/table)+3篇研究资产索引(示例汇总/自定义Widget流程/custom_shader)+git rebase三连拉取经验

### 示例汇总.md（研究资产）
- 类型: research-note
- 标签: iced/iced, research/研究, example-index/示例索引, note-index/笔记索引, Rust/Rust, ztool/ztool
- 路径: `notes/示例汇总.md`
- 状态: active
- 来源: `D:\code_space\rust\iced\examples\示例汇总.md`（原文件保留）
- 摘要: 56个官方示例全量分类：基础Widget(10)/Canvas(11)/自定义Widget(3)/布局(2)/窗口事件(6)/高级渲染(3)/网络异步(3)/综合应用(8)/主题样式(3)/性能优化(2)/其他(4)

### 自定义Widget实现流程.md（研究资产）
- 类型: research-note
- 标签: iced/iced, research/研究, Widget/Widget, layout/布局, Renderer/Renderer, canvas/画布, shader/着色器, Rust/Rust, ztool/ztool
- 路径: `notes/自定义Widget实现流程.md`
- 状态: active
- 来源: `D:\code_space\rust\iced\examples\自定义Widget实现流程.md`（原文件保留）
- 摘要: Widget trait 9方法全解 + 7示例(Circle/Toast/Loupe/Linear/Circular/Rainbow/CustomQuad)逐个分析 + 方法实现难度矩阵 + 6步开发通用流程

### custom_shader实现流程.md（研究资产）
- 类型: research-note
- 标签: iced/iced, research/研究, shader/着色器, wgpu/wgpu, WGSL/WGSL, instancing/实例化渲染, 3D/3D渲染, Rust/Rust, ztool/ztool
- 路径: `notes/custom_shader实现流程.md`
- 状态: active
- 来源: `D:\code_space\rust\iced\examples\custom_shader\实现流程.md`（原文件保留）
- 摘要: shader::Program→Primitive→Pipeline三层架构 + 500立方体实例化渲染 + 深度缓冲可视化 + 雾效 + wgpu 9步渲染流程

### AI工作流执行规范总结-20260714-0026-020.md
- 类型: scratch
- 标签: workflow/工作流, activation/激活, self-improving/自我改进, rule/规则
- 路径: `notes/AI工作流执行规范总结-20260714-0026-020.md`
- 状态: active
- 摘要: AI工作流全链路规范：会话激活→完整执行→收尾沉淀

### lore-glean子代理完整设计-20260714-0026-021.md
- 类型: decision
- 标签: subagent/子代理, lore-glean/lore-glean, context-pollution/上下文污染, cache-optimization/缓存优化, DeepSeek/DeepSeek, retrieval/检索, websearch/网络搜索, context7/文档查询, webfetch/页面抓取, opencode-config/opencode配置
- 路径: `notes/lore-glean子代理完整设计-20260714-0026-021.md`
- 状态: active
- 摘要: 融合创建与集成阶段，含创建动机/技术决策/输出格式/集成websearch+context7+webfetch/最终能力全景

### 渐进式交互框架agent-rules三层改造-20260711-2030-012.md
- 类型: scratch
- 标签: file-editing/文件编辑, framework/框架, agent/代理, rules/规则, progressive/渐进式, designer-tf/方案层, executor-tf/执行层, workflow/工作流
- 路径: `notes/渐进式交互框架agent-rules三层改造-20260711-2030-012.md`
- 状态: active
- 摘要: 创建渐进式交互框架：新建渐近式思考.md + 重写system.txt/user.txt，互动协议三层协同

### 框架渐进式优化三文件修改-20260711-1645-011.md
- 类型: scratch
- 标签: file-editing/文件编辑, framework/框架, optimization/优化, progressive/渐进式, domain-adaptations/领域适配, designer-tf/方案层, reflector-tf/沉淀层, workflow/工作流
- 路径: `notes/框架渐进式优化三文件修改-20260711-1645-011.md`
- 状态: active
- 摘要: 基于思考框架纲领优化rules/*.txt和agents/*tf.md，三文件修改全流程复盘

### 子代理标签重排与prompt添加-20260711-1900-010.md
- 类型: scratch
- 标签: file-editing/文件编辑, agent/代理, workflow/工作流, XML-tag/XML标签, executor-tf/执行层
- 路径: `notes/子代理标签重排与prompt添加-20260711-1900-010.md`
- 状态: active
- 摘要: 执行6个子代理文件的标签顺序重排（role→prompt→context）与定制prompt添加

### DeepSeekV4提示词优化检索-20260711-1420-009.md
- 类型: scratch
- 标签: DeepSeek/DeepSeek, prompt-engineering/提示词工程, V4/V4, LLM/大模型, best-practice/最佳实践, retrieval/检索
- 路径: `notes/DeepSeekV4提示词优化检索-20260711-1420-009.md`
- 状态: active
- 摘要: 狂暴模式检索DeepSeek V4提示词优化(10+源交叉验证)：V4架构/双模型分流/Temperature/CRISPE+CO-STAR+TCCOV/思考模式/JSON模式铁律/缓存策略(98%折扣)/话术技巧/5不原则

### think子代理创建-20260704-0000-008.md
- 类型: decision
- 标签: think-agent/思考子代理, agent/代理, workflow/工作流, AGENTS.md/AGENTS.md, customize-opencode/自定义opencode, decision/决策
- 路径: `notes/think子代理创建-20260704-0000-008.md`
- 状态: active
- 摘要: 用户设计9步通用思考框架，创建为think子代理（docs/thinkings/general-thinking.md），含大纲-检索-丰富-迭代-待办-执行-复核全流程

### 注释偏好行上格式-20260704-0007-007.md
- 类型: style
- 标签: style/风格, comment-style/注释风格, Rust/Rust, inline-comment/行内注释, correction/纠正
- 路径: `notes/注释偏好行上格式-20260704-0007-007.md`
- 状态: active
- 摘要: 用户纠正——Rust参数注释须使用行上格式（参数上方//），非行尾格式；方法定义参数也须注释

### opencode-plugin-agent-scope查询-20260715-1400-022.md
- 类型: config
- 标签: opencode/opencode, plugin/插件, agent/代理, activation/激活, permission/权限, config/配置
- 路径: `notes/opencode-plugin-agent-scope查询-20260715-1400-022.md`
- 状态: active
- 摘要: 查询证实 opencode plugin/MCP 自身无 agent 级别激活字段，仅能通过 permission/tools 系统间接控制工具可见性

### opencode插件全事件订阅模式-20260716-1600-023.md
- 类型: scratch
- 标签: opencode-plugin/opencode插件, event-system/事件系统, coding-pattern/编码模式, dev/开发经验
- 路径: `notes/opencode插件全事件订阅模式-20260716-1600-023.md`
- 状态: active
- 摘要: 创建 all-events-logger 插件的关键决策：(api.event as any).subscribe 批量订阅全部事件 + client.app.log 输出 + 2文件最小变更

### mempal同步经验笔记-20260524-1330-003.md
- 类型: scratch
- 标签: workflow/工作流, mempal/mempal, sync/同步, taxonomy/分类, experience/经验
- 路径: `notes/mempal同步经验笔记-20260524-1330-003.md`
- 状态: active
- 摘要: 经验笔记新增/更新后须同步mempal并丰富taxonomy关键词

### Listary导致HOME错误-20260523-1500-002.md
- 类型: scratch
- 标签: Windows/Windows, env-var/环境变量, HOME/HOME, Listary/Listary, PowerShell/PowerShell
- 路径: `notes/Listary导致HOME错误-20260523-1500-002.md`
- 状态: active
- 摘要: Listary 导致 PowerShell HOME 环境变量错误（显示为 SYSTEM 路径）

### iced-ui-libs组件示例新增经验-20260713-2200-003.md
- 类型: decision
- 标签: iced/iced, UI-Component/UI组件, PickList/PickList, ComboBox/ComboBox, Float/Float, Tooltip/Tooltip, Pin/Pin, PaneGrid/PaneGrid, Rust/Rust, ztool/ztool
- 路径: `notes/iced-ui-libs组件示例新增经验-20260713-2200-003.md`
- 状态: active
- 摘要: 在ui_libs新增7个iced内置组件示例。关键发现：ComboBox/PaneGrid new()接受 &State<T>、PickList 3参(T:Display)、Pin顶级struct、Table不存在于0.14.2

### iced-wgpu-pyramid-shader-instancing-20260713-2100-017.md
- 类型: decision
- 标签: iced/iced, wgpu/wgpu, shader/着色器, instancing/实例化渲染, Rust/Rust, WGSL/WGSL, pipeline/渲染管线
- 路径: `notes/iced-wgpu-pyramid-shader-instancing-20260713-2100-017.md`
- 状态: active
- 摘要: iced wgpu Program→Primitive→Pipeline三层架构 + 实例化渲染24个金字塔 + WGSL着色器高度渐变 + 漫反射光照

### opencode事件与钩子系统研究报告完整版-20260718-2225-001.md
- 类型: scratch
- 标签: opencode-plugin/opencode插件, event-system/事件系统, hook-system/钩子系统, research-report/研究报告, dev/开发经验
- 路径: `notes/opencode事件与钩子系统研究报告完整版-20260718-2225-001.md`
- 状态: active
- 摘要: opencode事件与钩子系统完整研究报告（614行），含三层架构/事件vs钩子本质区别/V1+V2 Hooks/日志逐事件解读/关联关系/设计哲学

### 思考框架纲领-20260718-2225-002.md
- 类型: scratch
- 标签: asymptotic-think/渐近式思考, framework/框架, meta-framework/元框架, gate/门控, workflow/工作流
- 路径: `notes/思考框架纲领-20260718-2225-002.md`
- 状态: active
- 摘要: 思考框架元指令——定义所有领域框架共享的5层结构（理解→检索→方案→执行→验证）+八荣八耻审核标准+领域约束注入机制
