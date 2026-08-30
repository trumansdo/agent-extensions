# qoder 扩展开发规范（qoder-extension）

> 适用范围：本目录下所有 qoder 客户端扩展。
> 状态：**占位**——尚未调研 qoder 的扩展机制与 TS 工程形态。

---

## 一、TypeScript 工程选型（待定）

按统一判据决策：

> **问：代码到运行时前隔着谁？**
> - 隔打包器 / loader（jiti、esbuild、webpack）→ `moduleResolution: bundler`
> - tsc 产物被裸 Node 执行 → `moduleResolution: nodenext`

### 待调研项

- [ ] qoder 扩展的入口形态（TS 源码直载 or 构建产物）
- [ ] 官方/社区示例插件的 tsconfig
- [ ] 扩展 API 形态（事件/hook/命令注册方式）
- [ ] 加载器类型（jiti / esbuild / 原生 require）
- [ ] 分发通道：是否有官方 install 命令？支持 npm registry / tarball / git 源吗？

调研完成后按 `../../dsh-extension/docs/DEVELOPMENT.md` 与 `../../pi-agent-extension/docs/DEVELOPMENT.md` 的格式补全：因果链 → 规则速查 → tsconfig 模板 → 扩展写法 → 参考来源。
