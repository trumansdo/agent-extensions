---
type: decision
scene: 解读 gui_tool toast.rs 实现并探讨 Iced Overlay 扩展用途
trigger: 用户询问 toast.rs 实现精髓和 Iced Overlay 用途
importance: 3
strength: 100
last_recalled: 2026-07-13
created: 2026-07-13 22:00
updated: 2026-07-13 22:00
tags:
  - iced/iced
  - Overlay/Overlay
  - Widget/Widget
  - toast/Toast
  - Rust/Rust
  - ztool/ztool
status: active
source: gui_tool/src/ui/widgets/toast.rs
---

# toast.rs 实现要点 — Iced Overlay 使用模式

## 方案摘要

toast.rs 基于 iced 0.14 的 `overlay::Overlay` trait 实现了浮动 Toast 通知组件。核心设计为"透明包装"——Manager 作为 Widget 包装宿主 UI，所有 Widget 方法透传给 content，仅 `overlay()` 返回自定义浮动层。

### 7 个核心模式

1. **透明委托**：Manager 所有 Widget 方法透传 content，零侵入包装宿主 UI
2. **Overlay 浮动**：脱离文档流，`overlay::Group::with_children()` 合并宿主的 overlay + toast overlay
3. **预构建 Element 树**：`new()` 中一次将 Toast 数据转为完整 Element 树（container→row→text+button）
4. **无外部依赖定时器**：监听 `Event::Window(RedrawRequested(now))`，`request_redraw_at` 精确调度
5. **局部 Shell 隔离**：`Shell::new(&mut local_messages)` 隔离子 widget 事件，检测关闭点击后取消定时器
6. **Tree diff 生命周期同步**：`diff()` 同步 instants 列表与 toast 列表长度
7. **两路堆叠布局**：TopRight 从上往下 / BottomRight 从下往上

## Overlay 扩展用途

| 场景 | 说明 |
|------|------|
| 下拉菜单 Menu | 从按钮 trigger_bounds 下方展开选项列表，键盘导航+点击外部关闭 |
| 上下文菜单 Context Menu | 右键位置弹出自定义菜单，同 Menu 模式 |
| 工具提示 Tooltip | hover 触发浮动提示（iced 内置） |
| 下拉选择框 ComboBox/Picklist | 展开选项列表（iced 内置） |
| 弹出面板 Popover | 点击触发小信息面板 |
| 模态对话框 Modal | 全屏遮罩+对话框（iced_aw 有实现） |
| 日期选择器 DatePicker | 日历弹窗 |
| 自动补全 Autocomplete | 输入框下方建议列表 |
| 拖拽预览 Drag Preview | 浮动的拖拽预览元素 |

Menu 与 Toast 实现模式高度一致：自定义 struct 实现 `overlay::Overlay` trait → Widget 的 `overlay()` 方法返回 `overlay::Element`。差异仅在于定位锚点（按钮边缘 vs 视口角落）、事件处理（键盘导航+外部点击关闭 vs 定时器超时）、生命周期（单次 vs 多堆叠）。

## 关键决策理由

1. **透明委托**：零侵入包装宿主 UI，不改变宿主布局行为
2. **Overlay 浮动**：脱离文档流，不占用宿主布局空间
3. **RedrawRequested 定时器**：不依赖 tokio/threading，融入 iced 帧循环
4. **局部 Shell**：防止子 widget 直接污染父 Shell，允许 overlay 层拦截事件
5. **pre-building 预构建**：在 new() 完成 Element 构建，避免每帧重复
