# Iced 自定义 Widget 实现流程

> 涵盖 7 个示例：Circle、Toast Manager、Loupe、Linear、Circular、Rainbow、CustomQuad

## 目录

- [第1部分：Widget trait 公共接口详解](#第1部分widget-trait-公共接口详解)
- [第2部分：各示例逐个分析](#第2部分各示例逐个分析)
- [第3部分：方法实现难度矩阵](#第3部分方法实现难度矩阵)
- [第4部分：开发通用步骤](#第4部分开发通用步骤)

---

## 第1部分：Widget trait 公共接口详解

`Widget<Message, Theme, Renderer>` trait 位于 `iced::advanced::widget` 模块。

泛型参数：`Message`(产生消息), `Theme`(主题样式), `Renderer`(底层绘制原语)

---

### 1. `fn size(&self) -> Size<Length>`

**作用**：声明尺寸偏好（非最终尺寸，父容器结合 constraints 决定）。
- `Length::Shrink`：按内容自适应（Circle）
- `Length::Fill`：占满可用空间（Rainbow）
- `Length::Fixed(px)`：固定像素（Circular 40px）

### 2. `fn layout(&mut self, tree, renderer, limits) -> layout::Node`

**作用**：根据父容器约束计算布局节点（位置+大小）。

| 参数 | 含义 |
|------|------|
| `&mut self` | widget 可变引用 |
| `tree: &mut widget::Tree` | 状态树节点，读写缓存数据 |
| `renderer: &Renderer` | 渲染器引用，计算文本尺寸 |
| `limits: &layout::Limits` | 父容器约束(最小/最大尺寸) |

实现方式：委托型(Loupe)、固定尺寸型(Circle)、`layout::atomic()`自动解析型(Linear/Circular)

### 3. `fn draw(&self, tree, renderer, theme, style, layout, cursor, viewport)`

**作用**：绘制内容——向 `renderer` 积累图元（保留模式渲染）。Iced 的 draw 不直接输出像素，所有 widget 的 `draw()` 调用完成后统一提交到 GPU。

| 参数 | 含义 |
|------|------|
| `&self` | widget 只读引用 |
| `tree: &widget::Tree` | 状态树(只读)，访问 `tree.children[n]` 和 `tree.state.downcast_ref::<T>()` |
| `renderer: &mut Renderer` | **渲染器(可变)**——所有绘制命令(`fill_quad`, `draw_mesh`, `with_layer`, `with_transformation`)均通过此对象发出 |
| `theme: &Theme` | 当前主题，获取颜色/字号 |
| `style: &renderer::Style` | 渲染样式上下文 |
| `layout: Layout<'_>` | `layout()` 结果，**`layout.bounds()`** 是屏幕实际位置和大小——所有绘制坐标的基准原点 |
| `cursor: mouse::Cursor` | 鼠标位置（Loupe 以此定位缩放中心，通过 `cursor.position_in(bounds)` 获取局部坐标） |
| `viewport: &Rectangle` | 可视区域，用于视口裁剪优化——超界图元被自动丢弃 |

实现方式：`fill_quad`(Circle/CustomQuad/Linear)、委托(Loupe/Manager)、`draw_mesh`(Rainbow)、canvas::Cache(Circular)

### 4. `fn tag(&self) -> widget::tree::Tag`

**作用**：返回类型标签，供 `tree.state` 中安全地下沉转换(`downcast_ref`/`downcast_mut`)自定义状态。

```rust
fn tag(&self) -> widget::tree::Tag {
    struct Marker;
    widget::tree::Tag::of::<Marker>()
}
```

### 5. `fn state(&self) -> widget::tree::State`

**作用**：创建运行时初始状态。在 `update()`/`draw()` 中通过 `tree.state.downcast_ref::<T>()` 读取。

典型状态用途：动画状态机(Linear `State::Expanding/Contracting`)、超时时间戳(Toast `Vec<Option<Instant>>`)

### 6. `fn diff(&self, tree: &mut widget::Tree)`

**作用**：子元素数量变化时同步 widget 树结构（类似 React diffing）。

典型实现(Toast)：清理已移除状态 → 截断/扩展数组 → `tree.diff_children(&mut list)`

### 7. `fn update(&mut self, tree, event, layout, cursor, renderer, shell, viewport) -> event::Status`

**作用**：处理事件——响应用户输入、驱动动画、交互逻辑。

| 参数 | 含义 |
|------|------|
| `event: &Event` | 触发事件：`Mouse::CursorMoved`, `Window::RedrawRequested(now)`(动画关键) |
| `shell: &mut Shell<'_, Message>` | 运行时通信：`shell.request_redraw()`(驱动帧循环), `shell.publish(message)`(异步消息) |

返回值：`Captured`(已消费，停止冒泡) / `Ignored`(未处理)

### 8. `fn mouse_interaction(&self, tree, layout, cursor, viewport, renderer) -> mouse::Interaction`

**作用**：返回光标样式。`None`(无)/`Pointer`(手型)/`ZoomIn`(放大镜)/`Text`(I-beam)

### 9. `fn overlay(&mut self, tree, layout, renderer, translation) -> Option<Element>`

**作用**：返回浮动叠加层 widget，在普通绘制层之上渲染。用于 Toast/下拉菜单/tooltip。

`translation` 从 widget 局部坐标到窗口绝对坐标的平移向量，叠加层通过 `layout.bounds().position() + translation` 计算绝对位置。

---

## 第2部分：各示例逐个分析

### 2.1 Circle — 自定义圆形

**文件**：`custom_widget/src/main.rs`  
**实现的 Widget**：`Circle { radius: f32 }`  
**方法**：`size()` + `layout()` + `draw()` (最简子集)  
**额外**：`From<Circle> for Element`

**核心逻辑**：
1. `size()` → `Length::Shrink`
2. `layout()` → `Node::new(Size(radius*2, radius*2))`
3. `draw()` → 一次 `fill_quad`：
   - `bounds: layout.bounds()`
   - `border: border::rounded(self.radius)` — 圆角半径=圆半径，四个直角被完全替换为1/4圆弧 → 视觉上呈现圆形
   - `Color::BLACK`

**原理**：圆角半径 ≥ 边长一半时四边形变为圆形。

---

### 2.2 Toast Manager — Toast 通知叠加层

**文件**：`toast/src/main.rs`  
**实现的 Widget**：`Manager<'a, Message>`  
**方法**：`size()` + `layout()` + `tag()` + `state()` + `diff()` + `update()` + `draw()` + `mouse_interaction()` + `overlay()`

**额外接口**：
- `Toast`：数据模型(title + body + status)
- `Status`：Primary/Secondary/Success/Danger/Warning
- `Overlay<'a, 'b, Message>`：实现 `overlay::Overlay` trait

**核心逻辑**：
1. `Manager::new(content, toasts, on_close)` 将每个 Toast 构建为独立 Element
2. `state()` → `Vec<Option<Instant>>` 记录创建时刻
3. `diff()` → 同步状态数组与 toast 列表
4. `draw()` → 只绘制主体内容；toast 在 overlay 中渲染
5. `overlay()` → 创建 `Overlay`，封装 toast 列表、状态树、超时

**Overlay 实现**：
- `layout()`：`flex::resolve` 垂直排列，右下角对齐，间距10px → `.translate(position)`
- `update()`：超时检测(RedrawRequested → elapsed≥timeout → on_close) + 事件分发
- `draw()`：遍历所有 toast 逐一 draw()
- **Toast 卡片渲染流程(6步)**：背景填充(`fill_quad`) → 边框(`draw_border`) → 阴影(`draw_shadow`) → 文字(`fill_text`) → 分隔线(`fill_quad` 1px) → 关闭按钮

---

### 2.3 Loupe — 鼠标放大镜

**文件**：`loupe/src/main.rs`  
**实现的 Widget**：`Loupe<'a, Message> { zoom, content }`  
**方法**：`tag()` + `state()` + `diff()` + `size()` + `layout()` + `update()` + `draw()` + `mouse_interaction()`

**核心逻辑(draw)**：
- 鼠标在区域内时进入放大模式，否则普通模式

**放大模式变换**（从右到左依次应用）：
1. `translate(-bounds.x, -bounds.y)` → 平移到原点
2. `scale(self.zoom)` → 以原点为中心缩放
3. `translate(bounds.x + position.x*(1-zoom), bounds.y + position.y*(1-zoom))` → 补偿平移

**公式推导**：鼠标世界坐标 = `(bounds.x + position.x, bounds.y + position.y)` → scale 后变为 `(position.x*zoom, position.y*zoom)` → 要回到原位置需补偿 `bounds.x + position.x - position.x*zoom = bounds.x + position.x*(1-zoom)`

**Cursor::Unavailable**：子内容缩放后屏幕坐标与逻辑坐标不一致，设为 Unavailable 后子 widget 跳过鼠标检测

**渲染调用**：
- `renderer.with_layer(bounds, |r| ...)` → 独立渲染层(隔离状态+自动裁剪+离屏缓存)
- `renderer.with_transformation(transform, |r| ...)` → 应用仿射变换

---

### 2.4 Linear — 线性进度条

**文件**：`loading_spinners/src/linear.rs`  
**实现的 Widget**：`Linear<'a, Theme> { width, height, style, easing, cycle_duration }`  
**方法**：`tag()` + `state()` + `size()` + `layout()` + `update()` + `draw()`

**额外**：
- `State`：`Expanding { start, progress }` / `Contracting { start, progress }`
- `Appearance`：`{ track_color, bar_color }`
- `StyleSheet` trait：自定义配色

**动画状态机**：
- Expanding(progress: 0→1) → 超时 → Contracting(progress: 0→1) → 超时 → Expanding ...
- `timed_transition(duration, now)`：elapsed > duration 则 `next(now)` 切换；否则 `with_elapsed()` → progress = elapsed/duration

**draw() 三次 fill_quad**：
1. 轨道背景：满宽 × `track_color`
2. Expanding 进度条：`width = easing.y_at_x(progress) * bounds.width`，从左向右
3. Contracting 进度条：`x = bounds.x + eased * bounds.width`，`width = (1-eased) * bounds.width`，从左收缩

**缓动**：`easing.y_at_x(progress)` 将线性时间比例映射为非线性视觉比例。STANDARD easing(控制点 0.2,0→0,1)：progress=0.5 时 y≈0.7(先快后慢)

---

### 2.5 Circular — 环形加载动画

**文件**：`loading_spinners/src/circular.rs`  
**实现的 Widget**：`Circular<'a, Theme> { size, bar_height, style, easing, cycle_duration, rotation_duration }`  
**方法**：`tag()` + `state()` + `size()` + `layout()` + `update()` + `draw()`

**额外**：
- `State { animation: Animation, cache: CanvasCache }`
- `Animation`：`Expanding { start, progress, rotation, last }` / `Contracting {...}` — rotation 用 `u32::MAX` 编码 0~2π
- 常量：`MIN_ANGLE = π/8`(最小可见), `WRAP_ANGLE = 2π-π/4`(最大展开)

**draw() 核心**：
1. `state.cache.draw(renderer, size, |frame| { ... })` — 缓存命中跳过重建
2. 轨道：`frame.stroke(Path::circle(center, track_radius), stroke.with_color(track_color))`
3. 弧线：
   - **Expanding**：起点固定=`start`，终点=`start + MIN_ANGLE + WRAP_ANGLE*easing`(尾端顺时针延伸)
   - **Contracting**：起点=`start + WRAP_ANGLE*easing`，终点固定=`start + MIN_ANGLE + WRAP_ANGLE`(头端追赶尾端)
4. `renderer.with_translation(Vector(bounds.x, bounds.y), |r| r.draw_geometry(geo))` — 平移到屏幕坐标

---

### 2.6 Rainbow — Mesh2D 彩虹三角形网格

**文件**：`geometry/src/main.rs`  
**实现的 Widget**：`Rainbow`  
**方法**：`size()` + `layout()` + `update()` + `draw()`

**draw() 核心**：
1. **9 顶点**：中心(0, 鼠标位置或中心，白色) + 外围8个(四角+四边中点，彩虹七色)
2. **Mesh::Solid { vertices, indices }**：
   - `SolidVertex2D { position: [f32;2] (局部坐标), color: packed_u32 }`
   - indices：24个u32，8个三角形(三角形扇)，每个 = `[0, i, i+1]`
3. `renderer.with_translation(bounds, |r| r.draw_mesh(mesh))` — 平移到屏幕 + 提交GPU

**GPU 处理**：顶点着色器(变换) → 光栅化(三角形内双线性颜色插值) → 像素着色器(直接输出)

---

### 2.7 CustomQuad — 带阴影圆角四边形

**文件**：`custom_quad/src/main.rs`  
**实现的 Widget**：`CustomQuad { size, radius, border_width, shadow, snap }`  
**方法**：`size()` + `layout()` + `draw()` (最简集)

**draw() 一次 fill_quad，Quad 完整字段**：

| 字段 | 含义 | 默认值 |
|------|------|--------|
| `bounds` | 位置大小(`layout.bounds()`) | 由布局决定 |
| `border.radius` | 四角独立圆角半径 | `radius(50)` |
| `border.width` | 边框描边宽度 | 0(可调) |
| `border.color` | 边框颜色 | 红色 |
| `shadow.color` | 阴影颜色(含alpha) | 80%黑 |
| `shadow.offset` | 偏移向量(x,y) | (0,8)下方 |
| `shadow.blur_radius` | 高斯模糊半径 | 16(柔和) |
| `snap` | 像素对齐 | false |

**GPU 管线**：阴影通道(offset+blur) → 填充通道(圆角裁剪) → 边框通道(描边) → 像素对齐(snap)

---

## 第3部分：方法实现难度矩阵

| 方法 | Circle | Toast | Loupe | Linear | Circular | Rainbow | CustomQuad |
|------|:------:|:-----:|:-----:|:------:|:--------:|:-------:|:----------:|
| `size()` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `layout()` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `draw()` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `tag()` | — | ✓ | ✓ | ✓ | ✓ | — | — |
| `state()` | — | ✓ | ✓ | ✓ | ✓ | — | — |
| `diff()` | — | ✓ | ✓ | — | — | — | — |
| `update()` | — | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `mouse_interaction()` | — | ✓ | ✓ | — | — | — | — |
| `overlay()` | — | ✓ | — | — | — | — | — |

**最小三个**：`size` + `layout` + `draw` 是所有 widget 必须实现的。`update` 是动画入口(4个实现)。

---

## 第4部分：开发通用步骤

### 步骤1：定义数据结构
```
struct MyWidget { width, height, color, content? }
```

### 步骤2：实现 Widget trait 最小子集
- `size()`：Shrink/Fill/Fixed
- `layout()`：delegate / fixed / `atomic()`
- `draw()`：原语选型—
  - 纯色 → `fill_quad(Quad, color)`
  - 边框+阴影 → `fill_quad(Quad{border,shadow,..}, color)`
  - 几何 → `draw_mesh(Mesh2D)`
  - Canvas → `canvas::Cache` + `frame.stroke()/fill()`

### 步骤3：`From<T> for Element`
使 widget 能在 `column![]` 和 `row![]` 中使用

### 步骤4：按需实现其他方法
- 自定义状态 → `tag()` + `state()`
- 动态子元素 → `diff()`
- 交互/动画 → `update()`
- 光标样式 → `mouse_interaction()`
- 浮动 UI → `overlay()`

### 步骤5：动画模式
1. 定义 `State`/`Animation` 结构体
2. `tag()` + `state()` 注册/初始化
3. `update()` 响应 `RedrawRequested` → 推进状态 → `shell.request_redraw()`
4. `draw()` 读取状态计算参数
5. 可选：`canvas::Cache` 缓存

### 步骤6：自定义样式模式
1. 定义 `Appearance` 结构体(颜色等)
2. 定义 `StyleSheet` trait → `type Style: Default` + `fn appearance(&self, &Style) -> Appearance`
3. 为 `iced::Theme` 实现 `StyleSheet`
4. `draw()` 中 `theme.appearance(&self.style)` 获取颜色

---

> 文档基于 Iced `examples/` 目录下 7 个自定义 Widget 示例的实际源码。
