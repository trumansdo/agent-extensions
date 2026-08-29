# Agent 客户端扩展开发的 TS 项目结构总结

> 本仓库各客户端扩展的 TypeScript 工程配置差异与原因。所有结论均来自对各家仓库源码的实地抓取（2026-08-29），非道听途说。

## 一句话判据

> **"我的代码到运行时手里之前，中间隔着谁？"**
>
> - 隔着**打包器/loader**（Vite、webpack、jiti、esbuild…）→ `moduleResolution: "bundler"`
> - 什么都不隔，**tsc 产物被裸 Node 直接执行** → `moduleResolution: "nodenext"`

`moduleResolution` 只决定一件事：**tsc 用谁的模块解析算法来做类型检查**。它不参与运行——真正的加载由运行时/打包器/loader 完成。选错不会立刻报错，但会让 tsc 用错误的规则"替运行时把关"：要么误报（运行时明明能解析），要么漏报（发布后用户跑不起来）。

## 各客户端实测对比

| 维度 | pi agent | DeepSeek Harness (DSH) |
|---|---|---|
| 仓库 | github.com/earendil-works/pi | github.com/deepseek-ai/deepseek-harness |
| 扩展运行时 loader | **jiti**（`loader.ts:498` `createJiti` → `:510` `jiti.import`） | **jiti**（Cordis loader，同款机制） |
| tsconfig `module` | `NodeNext`（base 为 `Node16`） | `esnext` |
| tsconfig `moduleResolution` | `NodeNext` | `bundler` |
| 相对导入风格 | **全扩展名** `from "./foo.ts"` | 免扩展名 `from "./foo"` |
| 关键纪律开关 | `erasableSyntaxOnly` + `rewriteRelativeImportExtensions` | `allowImportingTsExtensions` + `noEmit` |
| 本体发布形态 | npm 包，`main: ./dist/index.js`（tsc 编译产物） | npx 运行，插件 TS 源码即入口（`main: ./src/index.ts`） |
| 设计取向 | **可移植优先**：源码随时可被裸 Node 原生 type-stripping 直接跑 | **书写便利优先**：源码为 loader 而写，永不编译 |

**注意**：两者的扩展运行时是同一个 loader（jiti），jiti 对全扩展名/免扩展名通吃——所以两种 tsconfig 在运行时都能跑。差异不在"能不能跑"，在 **tsc 用什么规则做静态把关**。

## pi 为什么用 NodeNext

证据链（pi 仓库实地抓取）：

1. **根 `tsconfig.json`**：`"module": "NodeNext", "moduleResolution": "NodeNext"`。
2. **`tsconfig.base.json` 三件套暴露意图**：
   ```jsonc
   {
     "moduleResolution": "Node16",
     "allowImportingTsExtensions": true,        // 允许写 from "./foo.ts"
     "rewriteRelativeImportExtensions": true,   // 编译时 .ts → .js
     "erasableSyntaxOnly": true                 // 禁 enum/namespace —— Node --experimental-strip-types 兼容形态
   }
   ```
3. **源码风格**：全仓库统一 `from "../slash-commands.ts"` 全扩展名导入。
4. **本体是发布 npm 的编译库**：`packages/coding-agent/package.json` 的 `main`/`exports` 全指向 `dist/*.js`，被裸 Node 执行。

**因果**：pi 的产物会被裸 Node 直接执行 → 按判据必须用 NodeNext 让 tsc 模拟真实 Node 解析（强制扩展名、严格 `exports` 校验）。同时 `erasableSyntaxOnly` + 全扩展名导入让**同一份扩展源码 jiti 能跑、裸 Node 原生 type-stripping 也能跑**——不锁死在 jiti 上。给 pi 写扩展时照抄这套纪律即可。

## DSH 为什么用 esnext + bundler

证据链（DSH 仓库实地抓取）：

1. **官方插件模板/仓库自身** `tsconfig.base.json`：`"module": "esnext", "moduleResolution": "bundler"`（`rootDir: src, outDir: lib/types`）。
2. **插件约定"TS 源码即入口"**：`package.json` 直接 `main: "./src/index.ts"`，由 Cordis loader（jiti）现场转译，**tsc 永不产出可执行物**（`noEmit: true`）。
3. **免扩展名导入**是 bundler 模式的默认便利。

> **本仓库约定（覆盖官方模板）**：入口 `index.ts` 放在插件根目录与 `package.json` 同级（`main: ./index.ts`），业务模块留在 `src/`。适用于本仓库所有 agent 客户端扩展。

**因果**：插件的 tsc 产物不存在（noEmit），"产物被裸 Node 执行"的前提不成立 → bundler 是对 jiti 解析行为的诚实模拟。用 NodeNext 反而强迫所有相对导入写 `.js` 后缀，纯属自找麻烦。

## 官方背书：TS 团队 PR #51669（bundler 模式的实现 PR）

**Who should use `bundler`：**

- ✅ 用打包器处理 TS/JS 后才被运行时消费的**应用作者**（Vite/esbuild/swc/Webpack/Parcel）
- ✅ 直接跑在 Bun 上的应用
- ✅ 用打包器发 UMD bundle 的库作者
- 🚫 想让 tsc 产物**不经打包直接在 Node/浏览器/Deno 里跑**的人

官方对 🚫 的解释：*"如果你在写要发布到 npm 的库，用 `bundler` 会掩盖兼容性问题——你的用户可能没用打包器。"*（pi 正是这条 🚫 的反例示范：所以它选 NodeNext。）

## 规则差异速查表

| 能力 | nodenext | bundler |
|---|---|---|
| `node_modules` 包解析 | ✅ | ✅ |
| **免扩展名导入** | ❌（Node ESM 强制扩展名） | ✅ |
| 目录索引（`./dir` → `./dir/index`） | ❌ ESM | ✅ |
| 直接导入 `*.ts` 文件 | ❌ | ✅ |
| package.json `exports` | ✅ 严格按 import/require 条件切换 | ✅ 但**永远按 `import` 条件解析** |
| `require()` 调用解析 | ✅ | ❌ 禁止 `import mod = require("foo")` |

**隐蔽坑**：bundler 模式下 tsc 永远按 `import` 条件解析包导出，从不检查 `require` 路径——无法发现"发布后被 CJS 用户 require 但包没提供 require 导出"的问题。这就是"掩盖兼容性问题"的具体形态。

## 本仓库实践

### dsh-extension/all-events-logger（DSH 插件，bundler 阵营）

```jsonc
// tsconfig.json 关键项
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "esnext",
    "moduleResolution": "bundler",      // jiti loader 的诚实模拟
    "noEmit": true,                     // 只查不产出，转译交给 DSH loader
    "allowImportingTsExtensions": true, // 允许 .ts 后缀导入（需 noEmit）
    "types": ["node"],
    "strict": true
  }
}
```

```jsonc
// package.json 关键项
{
  "type": "module",
  "main": "./index.ts",                 // 入口与 package.json 同级（本仓库约定），零构建
  "dsh.bundle.patch": "./cordis.patch.yml" // DSH bundle 发现声明
}
```

### pi-agent-extension（pi 扩展，NodeNext 阵营，待实践）

给 pi 写扩展时应遵循：

```jsonc
// tsconfig.json 关键项
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "erasableSyntaxOnly": true,              // 禁 enum/namespace，保持 strip-types 兼容
    "rewriteRelativeImportExtensions": true, // 编译时 .ts → .js
    "allowImportingTsExtensions": true,
    "noEmit": true                           // 扩展由 pi 的 jiti 加载，无需产出
  }
}
```

- 相对导入**必须写全扩展名**：`from "./utils.ts"`（NodeNext 强制，也是 pi 源码风格）。
- 扩展入口：`export default function (pi: ExtensionAPI)`，由 `pi -e ./xxx.ts` 加载。
- 不用 enum/namespace（用 `as const` 对象或 union type 替代）。

### qoder-extension（预留）

待 Qoder 扩展机制调研后按同一判据补充：先确认**扩展由谁加载**（打包器/loader/裸 Node），再定 `moduleResolution`。

## 新客户端接入决策流程

1. **查扩展加载机制**：读客户端源码找 loader（搜 `jiti`/`createJiti`/`import()`/`tsx`/`esbuild`）。
2. **查官方扩展示例的 tsconfig**：有模板照抄模板；没模板按判据推。
3. **套判据**：tsc 产物被裸 Node 执行 → `nodenext`；loader/打包器接管 → `bundler`。
4. **验证**：`tsc --noEmit` 通过 + 扩展能被客户端实际加载（本仓库惯例：静态验证，不启动客户端）。

## 参考来源

- TypeScript 5.0 发布说明 `--moduleResolution bundler` 章节：typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html
- TS 官方实现 PR：github.com/microsoft/TypeScript/pull/51669（含 Who should use 清单与完整对比表）
- pi 仓库：`tsconfig.json`、`tsconfig.base.json`、`packages/coding-agent/src/core/extensions/loader.ts`（jiti 证据）
- DSH 仓库：`tsconfig.base.json`、`docs/user/develop/basic/index.md`（插件开发官方文档）
