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

## 二点五、分发通道：本地 npm 仓库 → `npm:` 源

pi 内置包管理器（`packages/coding-agent/src/core/package-manager.ts`）：`npm:` 前缀源 → `installNpm()`（:1797）→ `getNpmInstallArgs()`（:1774）调 npm/pnpm/bun，**无硬编码 registry** → 遵循 `.npmrc` 配置链。安装根：`~/.pi/agent/npm/`（本机实证：`pi-extensions` 项目，已装 billion-context-pi、pi-subagents）。

扩展包 manifest 约定（billion-context-pi 实证）：

```jsonc
{
  "name": "my-pi-extension",
  "main": "dist/index.js",
  "pi": { "extensions": ["./dist/index.js"] }  // 声明扩展入口
}
```

| 安装源 | 命令 | 说明 |
|---|---|---|
| 本地 tarball | `npm pack` → pi 内 `/install ./my-pi-extension-0.1.0.tgz`（或 settings.json `packages` 数组写 tarball 路径） | 零基础设施 |
| 私有 registry | Verdaccio publish → pi 内 `/install npm:my-pi-extension` | 遵循 `.npmrc` |
| settings.json | `"packages": ["npm:billion-context-pi"]` | 本机现状即此形态 |

> 注意：pi 扩展包发布的是**构建产物**（`dist/`），与 DSH 的“TS 源码即入口”不同——pi 选 NodeNext 的可移植性优先策略延伸到了分发形态。

### 二点五·一、实战：本地路径直装（wuji-pi-package，2026-08-30）

npm 无 Maven `~/.m2` 式本地仓库（`npm install <名字>` 只查 registry，全局 node_global 不参与解析，404 实证），故采用**本地路径直装**：

```bash
pi install ./pi-agent-extension/wuji-pi-package   # 相对 cwd，settings 存绝对路径
```

- 本地路径**不复制、不跑 npm install**，仅写入 settings.json `packages` 数组；`pi list` 可见
- 包结构遵循官方约定目录：`extensions/`（manifest `"pi": {"extensions": ["./extensions"]}`）
- 类型检查零安装：node_modules junction 链到全局 pi 包（`fs.symlinkSync(..., 'junction')`），tsc 按标准 node_modules 解析
- 端到端验证：`pi --session-dir <dir> -p "..."` 后 grep session 文件中 `[消息时间: ...]` 前缀 → 扩展从 packages 通道加载并生效
- 仓库根 `install.sh` / `install.ps1`：按 package.json 字段（`pi` / `dsh.bundle.patch`）自动路由到对应客户端，幂等

---

## 三、参考来源

- pi 源码：`packages/coding-agent/src/core/extensions/loader.ts`（jiti 加载链）
- [microsoft/TypeScript#51669](https://github.com/microsoft/TypeScript/pull/51669)（bundler 掩盖兼容性问题 → pi 选 NodeNext 的依据）
- [TS 5.0 发布说明 — module: bundler](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html#--moduleresolution-bundler)
