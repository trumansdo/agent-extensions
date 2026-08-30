---
type: scratch
scene: "实现基于iced+wgpu的金字塔3D自定义着色器"
trigger: "任务涉及iced自定义shader、wgpu管线创建、GPU instancing、WGSL着色器编写"
importance: 3
strength: 100.0
last_recalled: 2026-07-13
created: 2026-07-13 21:00
updated: 2026-07-13 21:00
tags:
  - iced/iced
  - wgpu/wgpu
  - custom-shader/自定义着色器
  - instancing/实例化渲染
  - WGSL/WGSL
  - gradient/渐变
  - pipeline/渲染管线
  - Rust/Rust
  - ztool/ztool
status: active
---

# Iced + wgpu 金字塔3D自定义着色器实现

## 方案摘要

参考 iced custom_shader 官方案例，为 ztool 项目实现了完整的 3D 金字塔渲染模块。

### 三层架构（Program → Primitive → Pipeline）

沿用 iced 的三层 trait 架构：
1. **`shader::Program<Message>`** (`Scene`)：CPU 端场景，`draw()` 方法将场景数据打包为 Primitive
2. **`shader::Primitive`** (`PyramidPrimitive`)：GPU 端图元，`prepare()` 上传数据 → `render()` 提交 draw call
3. **`shader::Pipeline`** (`PyramidPipeline`)：GPU 管线，`new()` 一次性创建 wgpu 资源

### 关键技术决策

| 决策 | 方案 | 理由 |
|------|------|------|
| 颜色存储 | 实例数据中（非顶点） | 实例数据 = 变换矩阵(64B) + 颜色(16B)，每个实例独立配色 |
| 渐变实现 | 着色器中基于顶点高度 mix 计算 | 无需纹理，纯 GPU 计算，所有实例共享同一顶点 buffer |
| 法线 | 每个三角面独立计算的归一化法线 | 平直着色(flat shading)，叉积法线用于漫反射光照 |
| 实例化 | 18 共享顶点 × N 实例 | 标准 instancing，`draw(0..18, 0..N)` |
| 深度测试 | Depth32Float，Clear(1.0) + Less | 标准 Z-buffer，解决前后遮挡 |

### WGSL 着色器核心逻辑

```
顶点：model_matrix * position → world_pos → clip_pos (MVP)
       传递 height (vertex.y: -0.5~0.5), world_normal, instance_color
  
片元：t = height + 0.5  →  gradient_color = instance_color * mix(0.4, 1.3, t)
        diffuse = max(dot(normal, light_dir), 0.0)
        lighting = ambiance + (1 - ambiance) * diffuse
        final = gradient_color * lighting
```

### 文件修改清单

- **新建**: `mod.rs`、`pyramid.wgsl`
- **重写**: `pipeline.rs`（完整 9 步管线创建+update+render）、`pyramid_shape.rs`（Vertex 改为 pos+normal、PyramidRaw 扩展）、`vertex.rs`（color→normal）
- **修改**: `scene.rs`（Vec\<PyramidShape\> 多实例）、`primitive.rs`（对接新 API）、`update.rs`（Tick 动画）、`buffer.rs`（Debug）
- **删除**: `pyramid_3d.rs`（旧模块根，被 mod.rs 替代）
- **移动**: `pyramid.wgsl`（从 `scene/pipeline/` → `scene/`）

### 编译器错误经验

wgpu API 版本差异导致的主要事项：
- `bind_group_layouts` 接受 `&[&BindGroupLayout]` 而非 `&[Option<&BindGroupLayout>]`
- `PipelineLayoutDescriptor` 用 `push_constant_ranges` 而非 `immediate_size`
- `DepthStencilState` 中 `depth_write_enabled`/`depth_compare` 是裸值非 Option
- `RenderPipelineDescriptor` 用 `multiview` 而非 `multiview_mask`
- `RenderPassDescriptor` 无 `multiview_mask` 字段
- `include_str!` 路径相对于源文件所在目录

### 领域标记

- 领域: Rust/iced-ui wgpu/custom-shader
- 项目: ztool
