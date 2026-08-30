# DSH 扩展开发规范（dsh-extension）

> 适用范围：本目录下所有 DSH 插件。DSH = DeepSeek Harness。
> 源码仓库：`D:/code_space/other/deepseek-harness`（HEAD cd5ef81481, dsh-0.1.2-alpha.1）
> 全局安装：`E:/dev_data/nodejs/v26.5.0/node_global`（0.1.1-rc.2）

---

## 一、Profile 机制

### 1.1 Profile 是什么

- **profile = 独立配置 + 依赖快照**。每个 profile 有自己的 `package.json`（由 `dsh plugin` 维护，勿手写）、`cordis.yml`、`node_modules`。
- 默认位置 `~/.dsh`，`profiles/<名字>` 为各 profile 目录。

### 1.2 启动命令的唯一形态

```bash
dsh --profile <名字>
```

- `dsh web` 仅是**硬编码别名**（`apps/cli/src/args.ts:156`），等价于 `dsh --profile web`。
- 裸 `dsh` 直接报错——**没有默认 profile**。

### 1.3 内置模板

`PROFILE_TEMPLATES`（`packages/boot/app-boot/src/profile.ts:142`）定义五个模板：

| 模板 | 用途 |
|---|---|
| `acp` | ACP 协议接入 |
| `web` | Web UI |
| `headless` | 无头模式 |
| `sdk` | SDK 完整版 |
| `sdk-minimal` | SDK 精简版 |

- 使用**自造名字**（如 `tui`）首次启动会自动初始化，仅含 `dsh-base`（`DEFAULT_PROFILE_BUNDLES`）。

### 1.4 插件如何进入 profile

- **插件装进哪个 profile = 希望哪次启动生效**。每个 profile 的 `dsh.profile.bundles` 列表独立。
- 正式安装：`dsh plugin --profile <名字> add <路径或包名>`。
- 临时叠加（overlay）：`dsh --profile <名字> --patch cordis.yml`——**不落盘、不跨 profile**，适合调试。
- overlay 相对路径官方支持：`./` 或 `../` 开头的路径相对 patch 文件所在目录解析（`packages/boot/app-boot/src/index.ts:309-318` `anchorInsertedPluginNames`）。

### 1.5 本仓库策略

> 学习观察期用 overlay（`--patch`），稳定后再 `dsh plugin add` 进常用 profile。

### 1.6 分发通道：本地 npm 仓库 → `dsh plugin add`

`dsh plugin` 本质是 **pnpm 转发器**（`apps/cli/src/plugin.ts` `runPlugin()`：`spawnSync('pnpm', args...)` 在 profile 目录执行，任意 pnpm 参数原样透传，仅相对路径做锚定改写）。因此 pnpm 能装的源它都能装：

| 安装源 | 命令 | 说明 |
|---|---|---|
| 本地 tarball | `npm pack` 产出 `.tgz` → `dsh plugin --profile web add ./dsh-all-events-logger-0.1.0.tgz` | 零基础设施，publish.md 明文支持 |
| 私有 registry | 本地起 Verdaccio（`npm i -g verdaccio && verdaccio`，默认 localhost:4873）→ `npm publish --registry http://localhost:4873` → `dsh plugin --profile web add dsh-all-events-logger` | pnpm 遵循 `.npmrc` 的 registry 配置链 |
| GitHub | `dsh plugin --profile web add github:you/pkg` | git 装的是源码：作者需 `prepare` 脚本自包含构建，用户需在 profile 的 `pnpm-workspace.yaml` 加 `allowBuilds: {<pkg>: true}`（pnpm ≥10 拦截构建脚本） |
| link（开发热更） | `dsh plugin --profile web add <本地目录>` | 即当前用法，link 语义改码即生效 |

> 注意：tarball/registry 安装的是**发布时快照**，改码后需重新 pack/publish + `dsh plugin update`；开发期仍用 link 或 overlay。

---

## 二、TypeScript 工程选型：esnext + bundler

### 2.1 因果链

DSH 插件的 TS 源码**本身就是入口**（`package.json` 的 `main` 直接指向 `.ts` 文件），零构建。运行时由 **jiti** 转译加载。

代码到运行时之间隔着的是 **loader（jiti）**，不是 tsc 产物 → 按 [官方判据](https://github.com/microsoft/TypeScript/pull/51669) 选 **`module: bundler`**。

### 2.2 官方背书

- [microsoft/TypeScript#51669](https://github.com/microsoft/TypeScript/pull/51669)：`bundler` 模式会**掩盖 npm 库兼容性问题**（不检查 Node 的 exports 解析规则）——这是 pi 选 NodeNext 的原因，但对 DSH 这类"源码即入口、loader 转译"的场景，`bundler` 恰好匹配真实运行时行为。
- TS 5.0 发布说明：`bundler` = CJS 互操作自由 + ESM 品味。

### 2.3 bundler 模式规则速查

| 规则 | 说明 |
|---|---|
| 导入免扩展名 | `import { x } from './logger'` 合法 |
| 目录索引 | `./utils` 自动解析 `./utils/index.ts` |
| 直接导入 `.ts` | `import ... from './logger.ts'` 合法（配 `allowImportingTsExtensions`） |
| 解析条件 | **永远按 `import` 条件解析**，不查 `require` 路径——npm 库若只声明 require 导出会静默失败（隐蔽坑） |

### 2.4 本仓库 tsconfig 模板（DSH 插件）

```jsonc
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "skipLibCheck": true
  },
  "include": ["index.ts", "src/**/*.ts"]
}
```

> 约定：插件入口 `index.ts` 与 `package.json` 同级（所有 agent 客户端扩展统一如此）。

---

## 三、新客户端接入决策流程

1. 问：**代码到运行时前隔着谁？**
   - 隔打包器 / loader（jiti、esbuild、webpack）→ `moduleResolution: bundler`
   - tsc 产物被裸 Node 执行 → `moduleResolution: nodenext`
2. 查该客户端官方插件的 tsconfig / 源码入口形态，验证判断。
3. 在本目录 `docs/` 下新建/追加 `DEVELOPMENT.md` 记录因果链与模板。

---

## 四、参考来源

- [TS 5.0 发布说明 — module: bundler](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html#--moduleresolution-bundler)
- [microsoft/TypeScript#51669](https://github.com/microsoft/TypeScript/pull/51669)
- DSH 源码：`apps/cli/src/args.ts`、`packages/boot/app-boot/src/profile.ts`、`packages/boot/app-boot/src/index.ts`
- 本仓库事件矩阵：`docs/event-producer-consumer.md`（56 事件权威清单）
