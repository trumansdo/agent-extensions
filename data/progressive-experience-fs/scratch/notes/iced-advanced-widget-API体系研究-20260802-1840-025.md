---
type: scratch
scene: "iced 0.14 advanced API 与 widget 高级 API 体系研究：读取调研聊天记录 + git pull 最新 master + 源码验证 advanced 模块结构 + 融合3篇研究资产笔记"
trigger: "用户指令：将已有研究资产（3篇未跟踪中文笔记）与本次对话全部内容记录到 mempal 和学习笔记"
importance: 4
strength: 100.0
last_recalled: 2026-08-02
created: 2026-08-02 18:40
updated: 2026-08-02 18:40
tags:
  - iced/iced
  - advanced/高级接口
  - Widget/Widget
  - Overlay/Overlay
  - Renderer/Renderer
  - layout/布局
  - canvas/画布
  - shader/着色器
  - wgpu/wgpu
  - Rust/Rust
  - research/研究
  - note-index/笔记索引
  - ztool/ztool
  - git-rebase/git变基
status: active
---

# Iced Advanced & Widget API 体系研究（含研究资产索引）

## 一、研究资产索引（3 篇未跟踪中文笔记）

> 位置：`D:\code_space\rust\iced\examples\` 下，本次已全部纳入 mempal 记忆（wing=ztool）。

| 笔记文件 | 内容概要 |
|---|---|
| `示例汇总.md` | 56 个官方示例全量分类：基础Widget(10)/Canvas(11)/自定义Widget(3)/布局(2)/窗口事件(6)/高级渲染(3)/网络异步(3)/综合应用(8)/主题样式(3)/性能优化(2)/其他(4) |
| `自定义Widget实现流程.md` | Widget trait 9 方法全解 + 7 示例（Circle/Toast/Loupe/Linear/Circular/Rainbow/CustomQuad）逐个分析 + 方法实现难度矩阵 + 6 步开发通用流程 |
| `custom_shader/实现流程.md` | shader::Program→Primitive→Pipeline 三层架构 + 500 立方体实例化渲染 + 深度缓冲可视化 + 雾效 + wgpu 9 步渲染流程 |

## 二、iced::advanced 模块源码验证（本次对话结论）

**最新 master 源码 `src/advanced.rs` 仅 ~30 行，本质是 `iced_core` 内部模块转发层：**

```rust
pub mod subscription { pub use crate::runtime::futures::subscription::{...}; }
pub mod widget { pub use crate::core::widget::*; pub use crate::runtime::task::widget as operate; }
pub use crate::core::clipboard;
pub use crate::core::image;
pub use crate::core::input_method::{self, InputMethod};
pub use crate::core::layout::{self, Layout};
pub use crate::core::mouse;
pub use crate::core::overlay::{self, Overlay};
pub use crate::core::renderer::{self, Renderer};
pub use crate::core::shell::{self, Shell};
pub use crate::core::svg;
pub use crate::core::text::{self, Text};
pub use crate::renderer::graphics;
pub use widget::Widget;
```

**结构与调研聊天记录完全吻合**：
- 顶层 trait：`Widget` / `Overlay` / `Renderer` / `Clipboard`
- 顶层 struct：`Layout` / `Shell` / `Text`
- 顶层 enum：`InputMethod`
- re-export：`graphics`（iced_graphics 后端无关绘图原语）
- 子模块：clipboard / image / input_method / layout / mouse / overlay / renderer / subscription / svg / text / widget（11 个）

**关键结论**：`iced::advanced` 是 `iced::core` 的转发层，真正实现都在 `core/src/` 与 `renderer/`。写自定义 widget 的导入路径统一为 `iced::advanced::*`，无需在多个 crate 间切换。

## 三、master 与 0.14 发布版的关键差异

| 维度 | 0.14 发布版 | 最新 master（2026-08-02） |
|---|---|---|
| widget 位置 | 根 crate `src/widget/` | **独立 workspace crate `widget/`**（已拆出） |
| widget crate 内部 | — | 44 个模块：button/canvas/combo_box/float/grid/keyed/lazy/markdown/mouse_area/overlay/pane_grid/pin/qr_code/responsive/sensor/shader/slider/table/text_editor/themer/transition 等 |
| 新控件 | — | `float`、`pin`、`sensor`、`transition`、`themer`、`table` 为 master 新增 |
| Renderer | `iced::Renderer` | `widget::renderer = iced_renderer`（独立 crate） |
| core/widget | — | 仅 4 项：`id.rs`、`operation/`、`text.rs`、`tree.rs`（Widget trait 实现在 widget crate） |

**注意事项**：master 领先已发布 0.14，部分示例签名（如 `Widget::update` 9 参数、`diff(&self, ...)` 不可变借用）以源码为准，勿以旧版文档为准。

## 四、本次会话操作记录

1. **读取调研聊天记录**：`chat-Iced 0.14 Advanced Features.txt`（3292 行，三轮调研：advanced 作用 → widget 高级 API → examples 对照）
2. **git pull 成功**：`stash → rebase → pop` 三连，本地注释提交（cd9057e4→8b1c08b7）无冲突 rebase 至远程最新（合并 112 commits）
3. **仓库状态确认**：本地 1 提交 + 9 个未暂存文件 + 3 个未跟踪中文笔记，全部保留

**git rebase 拉取经验**：本地有未提交改动时，`git pull --rebase` 会报错 "cannot pull with rebase: You have unstaged changes"；正确姿势为 `git stash push -m "wip"` → `git pull --rebase` → `git stash pop`，未跟踪文件不受 stash 影响可保留。

## 五、与前序 iced 笔记的关联

| 前序笔记 | 关联点 |
|---|---|
| `iced-overlay体系全解析-20260714-0026-019.md` | overlay 体系 API 踩坑 + 5 个 overlay widget，本次 advanced.rs 源码验证其底层扩展接口（Widget/Overlay/Renderer/image/svg/text::Renderer/subscription::Recipe/Operation/Shell/Clipboard） |
| `iced-ui-libs组件示例新增经验-20260713-2200-003.md` | PickList/ComboBox/Float/Pin/PaneGrid 组件经验，与本次 widget crate 44 模块清单相互印证 |
| `iced-wgpu-pyramid-shader-instancing-20260713-2100-017.md` | Program→Primitive→Pipeline 三层架构，与本次 custom_shader 实现流程笔记同一体系 |

**沉淀建议**：若后续继续深入 iced，可考虑将 iced 相关笔记提升至 `domains/rust/` 领域（当前 domains 仅 agent工具/java-dev/opencode 三领域）。
