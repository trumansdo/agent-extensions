# Iced 自定义 Shader 3D 渲染实现流程

## 1. 概述

本示例（`examples/custom_shader`）展示了如何使用 Iced 的 `shader` widget 嵌入自定义 wgpu 渲染管线，实现一个可交互的 3D 场景：

- **500 个旋转 3D 立方体**，独立绕 X/Y/Z 轴旋转，支持法线贴图 + 反射/折射天空盒
- **可调参数**：数量(1~500)、大小(0.1~0.25)、光照颜色(R/G/B)
- **深度缓冲可视化**：叠加灰度图用于调试深度测试
- **雾效**：片元着色器内置指数雾

核心数据通路：

```
CPU Scene → shader::Program::draw() → Primitive (GPU图元)
  → shader::Primitive::prepare() (上传) → render() (执行) → GPU 管线
```

---

## 2. 实现的 Iced 接口/Struct

### 2.1 `shader::Program<Message>` trait

**作用**：CPU 端场景与 GPU 端图元之间的桥梁。

| 关联类型 | 值 | 说明 |
|----------|-----|------|
| `State` | `()` | 无内部状态 |
| `Primitive` | `scene::Primitive` | GPU 图元类型 |

**`fn draw(&self, state, cursor, bounds) -> Self::Primitive`**：

| 参数 | 含义 |
|------|------|
| `&self` | Scene 只读引用 |
| `_state: &()` | 状态（未使用） |
| `_cursor` | 鼠标光标（未使用） |
| `bounds: Rectangle` | shader widget 的屏幕矩形区域(逻辑像素)，用于计算投影矩阵宽高比 |

返回值是 `Primitive`，包含 GPU 端立方体实例数组 + uniform 变量。

在渲染管线中的角色：CPU→GPU 转换的**唯一入口**。每次重绘时调用，返回的 Primitive 依次经过 `prepare()`(上传)和 `render()`(执行)。

---

### 2.2 `shader::Primitive` trait

**作用**：管理 GPU 端数据上传与渲染执行。

| 关联类型 | 值 | 说明 |
|----------|-----|------|
| `Pipeline` | `pipeline::Pipeline` | GPU 管线对象 |

#### `fn prepare(&self, pipeline, device, queue, bounds, viewport)`

| 参数 | 含义 |
|------|------|
| `pipeline: &mut Pipeline` | GPU 管线对象的可变引用 |
| `device: &wgpu::Device` | wgpu 设备句柄，创建 GPU 资源 |
| `queue: &wgpu::Queue` | 命令队列，提交数据上传(`write_buffer`) |
| `_bounds: &Rectangle` | widget 区域(逻辑像素，未直接使用) |
| `viewport: &Viewport` | 当前视口，用 `physical_size()` 检测尺寸变化 |

执行：重建深度纹理(如窗口变化) → 写 uniform buffer → 调实例缓冲区 → 刷新实例数据。

#### `fn render(&self, pipeline, encoder, target, clip_bounds)`

| 参数 | 含义 |
|------|------|
| `pipeline: &Pipeline` | GPU 管线对象 |
| `encoder: &mut CommandEncoder` | wgpu 命令编码器，录制 GPU 命令 |
| `target: &TextureView` | 渲染目标纹理(窗口 swap chain) |
| `clip_bounds: &Rectangle<u32>` | 裁剪矩形(像素坐标) |

执行：创建渲染通道 → 颜色附件(Load 保留 UI) + 深度附件(Clear 1.0) set_viewport → set_pipeline → set_bind_group → set_vertex_buffer(0/1) → `draw(0..36, 0..N)` 实例化绘制。

---

### 2.3 `shader::Pipeline` trait

**作用**：一次性创建 GPU 渲染管线对象，此后每帧复用。

**`fn new(device, queue, format) -> Self`**：

| 参数 | 含义 |
|------|------|
| `device: &wgpu::Device` | 创建所有 GPU 资源 |
| `queue: &wgpu::Queue` | 上传纹理像素数据 |
| `format: TextureFormat` | 渲染目标纹理格式，**必须**与 window surface swap chain 一致 |

**调用时机**：shader widget **首次创建时**调用一次。

---

### 2.4 辅助 Struct

#### `Scene` — CPU 端场景状态

| 字段 | 类型 | 含义 |
|------|------|------|
| `size` | `f32` | 立方体边长缩放因子(默认0.2) |
| `cubes` | `Vec<Cube>` | 所有立方体(最多500) |
| `camera` | `Camera` | 观察相机 |
| `show_depth_buffer` | `bool` | 深度可视化开关 |
| `light_color` | `Color` | 光照颜色(默认白色) |

#### `Primitive` — GPU 端图元数据

| 字段 | 类型 | 含义 |
|------|------|------|
| `cubes` | `Vec<cube::Raw>` | GPU 端实例数据(4×4变换矩阵 + 3×3法线矩阵) |
| `uniforms` | `Uniforms` | 相机投影 + 光照参数 |
| `show_depth_buffer` | `bool` | 深度可视化 |

#### `Camera` — 相机

| 字段 | 含义 |
|------|------|
| `eye: Vec3` | 相机世界位置，默认 `(0,2,3)` |
| `target: Vec3` | 看向的目标点，默认原点 |
| `up: Vec3` | 上方向向量，`(0,1,0)` Y轴 |
| `fov_y: f32` | 垂直视场角(弧度)，默认45° |
| `near: f32` | 近裁剪面，默认0.1 |
| `far: f32` | 远裁剪面，默认100.0 |

关键方法 `build_view_proj_matrix(bounds)` 构建：
```
OPENGL_TO_WGPU_MATRIX × perspective_rh × look_at_rh
```

#### `Uniforms` — 着色器统一变量

| 字段 | 类型 | WGSL 对应 | 含义 |
|------|------|-----------|------|
| `camera_proj` | `Mat4` | `projection: mat4x4<f32>` | 视图×投影矩阵(V×P) |
| `camera_pos` | `Vec4` | `camera_pos: vec4<f32>` | 相机世界坐标 |
| `light_color` | `Vec4` | `light_color: vec4<f32>` | 光源颜色(线性空间) |

#### `Vertex` — 顶点结构

| 字段 | 类型 | WGSL location | 含义 |
|------|------|---------------|------|
| `pos` | `Vec3` | `@location(0)` | 局部坐标(±0.5) |
| `normal` | `Vec3` | `@location(1)` | 表面法线方向 |
| `tangent` | `Vec3` | `@location(2)` | 切线向量(TBN矩阵) |
| `uv` | `Vec2` | `@location(3)` | 纹理坐标[0,1] |

`desc()`: `array_stride = 44字节`(3+3+3+2个f32×4), `step_mode = Vertex`

#### `Cube` vs `cube::Raw`

**CPU 端 `Cube`**：

| 字段 | 含义 |
|------|------|
| `: Quat` | 四元数旋转(防万向节死锁) |
| `position: Vec3` | 世界位置 |
| `size: f32` | 边长 |
| `rotation_dir: f32` | ±1 旋转方向 |
| `rotation_axis: Vec3` | X/Y/Z 随机旋转轴 |

**GPU 端 `cube::Raw`**(`#[repr(C)]`, bytemuck)：

| 字段 | WGSL location | 含义 |
|------|---------------|------|
| `transformation: Mat4` | `@location(4~7)` | 模型矩阵=Scale×Rot×Trans |
| `normal: Mat3` | `@location(8~10)` | 法线旋转矩阵(仅旋转) |
| `_padding: [f32; 3]` | — | 16字节边界对齐填充 |

`desc()`: `step_mode = Instance`(实例化绘制关键)

#### `Pipeline` — wgpu 主管线

| 字段 | 含义 |
|------|------|
| `pipeline` | wgpu 渲染管线对象 |
| `vertices` | 36 顶点的顶点缓冲区(所有实例共享) |
| `cubes` | 动态实例数据缓冲区 |
| `uniforms` | Uniform 缓冲区(相机+光照) |
| `uniform_bind_group` | 绑定组(uniform+纹理+采样器) |
| `depth_texture_size` / `depth_view` | 深度纹理 |
| `depth_pipeline` | 深度可视化子管线 |

#### `DepthPipeline` — 深度可视化

| 字段 | 含义 |
|------|------|
| `pipeline` | 独立渲染管线 |
| `sampler` | `NonFiltering` 最近邻采样器 |
| `depth_view` | 主管线深度纹理的只读视图 |

---

## 3. 完整渲染流程

### 步骤 1：应用启动
`IcedCubes::new()` → 记录 `start = Instant::now()` → `Scene::new()` → `change_amount(500)` 生成 500 立方体(随机分布: X[-4,4], Y[-4,4], Z[-4,2])

### 步骤 2：每帧循环
`window::frames()` → `Message::Tick(time)` → `Scene::update(time - start)` → 每立方体 `from_axis_angle(axis, time/2 * dir)` 更新旋转

### 步骤 3：UI 构建
`view()` 中 `shader(&self.scene).width(Fill).height(Fill)` 嵌入 shader widget，下方排列滑块控件

### 步骤 4：CPU→GPU 转换
`Scene::draw()` → `Primitive::new()`:
- CPU Cube → GPU cube::Raw：`from_scale_rotation_translation(size, rotation, position)` + 法线矩阵
- Camera + bounds → Uniforms：`build_view_proj_matrix(bounds)` + `light_color.into_linear()`

### 步骤 5：数据上传
`Primitive::prepare()` → `Pipeline::update()`:
1. `update_depth_texture()` — 窗口变化时重建 `Depth32Float` 纹理
2. `queue.write_buffer(&self.uniforms, ...)` — 更新 uniform
3. `self.cubes.resize(device, new_size)` — 调实例缓冲区(只扩不缩)
4. `queue.write_buffer(&self.cubes.raw, ...)` — 刷新实例数据

### 步骤 6：管线创建(仅首次)
`Pipeline::new()` 13 步骤: 顶点缓冲 → 实例缓冲 → uniform 缓冲 → 深度纹理 → 法线贴图(1024×1024 RGBA8) → 天空盒(128×128×6 RGBA8) → 采样器(ClampToEdge+Linear) → 绑定组布局(4 binding) → 绑定组 → 管线布局 → 着色器模块(cubes.wgsl) → 主管线(深度Less+Alpha混合) → DepthPipeline

### 步骤 7：GPU 渲染
`Primitive::render()` → `Pipeline::render()`:
- 通道 1: `begin_render_pass`(颜色Load+深度Clear1.0) → `set_viewport` → `set_pipeline` → `set_bind_group(0)` → `set_vertex_buffer(0/1)` → `draw(0..36, 0..N)`(36顶点×N实例)
- 顶点着色器: 模型矩阵变换 → TBN矩阵 → 世界坐标
- 片元着色器: 法线贴图采样 → 漫反射+镜面反射+反射/折射+雾效

### 步骤 8：深度可视化(可选)
`show_depth=true` 时渲染通道2: `draw(0..6, 0..1)` 全屏四边形 → 采样深度纹理 → 输出 `1.0-depth` 灰度图

### 步骤 9：纹理加载
- `load_skybox_data()`: 6面JPEG → RGBA8拼接(编译时`include_bytes!`)
- `load_normal_map_data()`: PNG → RGBA8

---

## 4. 关键 wgpu 概念

### 实例化绘制
1次 `draw(0..36, 0..N)` 替代 N 次 draw call。顶点缓冲区(slot0, Vertex step)共享，实例缓冲区(slot1, Instance step)每实例不同变换矩阵。

### 深度测试
`CompareFunction::Less`: new_depth < old_depth 才通过，实现近物遮挡远物。

### Alpha 混合
`SrcAlpha + OneMinusSrcAlpha, Add`: 预乘 Alpha 混合，立方体半透明叠加。

### 立方体贴图
`depth_or_array_layers: 6` 6层面数据，视图维度 `Cube`，通过 3D 方向向量采样。

### NDC 修正
`OPENGL_TO_WGPU_MATRIX`: z ∈ [-1,1] → z ∈ [0,1]，`z_new = z_old × 0.5 + 0.5`

---

> 文档基于 `examples/custom_shader` 目录源文件，含完整中文注释。
