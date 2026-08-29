# pi 扩展开发规范（pi-agent-extension）

> 适用范围：本目录下所有 pi 客户端扩展。
> pi 源码：https://github.com/earendil-works/pi（npm 包 `@earendil-works/pi-coding-agent`）

---

## 一、TypeScript 工程选型：NodeNext

### 1.1 因果链

pi 的扩展由 **jiti loader** 转译加载（`packages/coding-agent/src/core/extensions/loader.ts:498` `createJiti`、`:510` `jiti.import`），但 pi 官方仍选 **`module: nodenext`**，理由是**可移植性优先**：

- 扩展源码应能被裸 Node（`node --experimental-strip-types`）直接运行——不绑定 pi 的 loader。
- `nodenext` 强制按 Node 真实解析规则检查 imports，**在类型检查阶段就暴露 npm 库兼容性问题**（`bundler` 模式会掩盖它们，见 [microsoft/TypeScript#51669](https://github.com/microsoft/TypeScript/pull/51669)）。

### 1.2 关键配置

| 配置 | 值 | 原因 |
|---|---|---|
| `module` / `moduleResolution` | `nodenext` | 强制扩展名 + 严格 exports 解析 |
| `erasableSyntaxOnly` | `true` | 只用可擦除语法（无 enum/namespace/参数属性），保证裸 Node strip-types 可跑 |
| 导入风格 | **全 `.ts` 扩展名** | `import { x } from './util.ts'`——NodeNext 下相对导入必须带扩展名 |

### 1.3 nodenext 模式规则速查

| 规则 | 说明 |
|---|---|
| 强制扩展名 | 相对导入必须写全 `./util.ts`（或编译后 `.js`） |
| 严格 exports | 严格按 npm 包 `exports` 字段解析，`require`/`import` 条件分开查 |
| 可移植性 | 源码可被裸 Node / 任意 bundler 消费，不依赖特定 loader |

### 1.4 tsconfig 模板（pi 扩展）

```jsonc
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "erasableSyntaxOnly": true,
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": ["index.ts", "src/**/*.ts"]
}
```

> 约定：扩展入口 `index.ts` 与 `package.json` 同级（所有 agent 客户端扩展统一如此）。

---

## 二、扩展写法

```ts
// index.ts —— pi 扩展入口
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

export default function (pi: ExtensionAPI) {
  // pi.on(...) / pi.registerXxx(...)
}
```

加载方式：

```bash
pi -e ./xxx.ts
```

---

## 三、参考来源

- pi 源码：`packages/coding-agent/src/core/extensions/loader.ts`（jiti 加载链）
- [microsoft/TypeScript#51669](https://github.com/microsoft/TypeScript/pull/51669)（bundler 掩盖兼容性问题 → pi 选 NodeNext 的依据）
- [TS 5.0 发布说明 — module: bundler](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html#--moduleresolution-bundler)
