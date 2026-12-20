# ContextClipLedger 剪报质量评估与交付报告

版本：clip-rules-v11-rust  
日期：2026-12-20  
结论：在零模型、确定性生成、不得用模型生成摘要调用 DSH 的约束下，v11 是我认为当前合理的压缩比与质量平衡点。对代码修改任务，关键约束、决策、工具错误、五语言（Rust/Java/Python/TS/JS）代码入口与结构优先保留；代码块只留结构骨架，不展开函数/方法体；细节通过剪报指针回查档案馆。

## 0. 交付物与约束遵守

- 生成器：Rust 确定性实现（src/clip.rs），不调用任何模型、不使用时间或随机数；相同输入逐字节一致。
- 测试/样例生成方式：直接调用正式原生模块 clip_ledger.win32-x64-msvc.node 的 generateClip；没有用模型生成摘要，也没有调用 DSH 的模型摘要形式。
- 输入输出文本：
  - target/clip-quality-sample.txt：16 条消息（m3–m18）完整输入 + compact/clip/rebase 三场景完整输出与元数据。
  - target/clip-quality-cases.txt：7 类聚焦基准的完整输入消息、压缩输出、元数据、关键事实命中与噪声泄漏检查。
- 复现脚本：
  - scripts/simulations/clip-quality-sample.mjs
  - scripts/simulations/clip-quality-benchmark.mjs
- 本报告同时保存于 target/clip-quality-report.md 与仓库根目录 CLIP_QUALITY_REPORT.md。

## 1. 最终平衡策略

1. 代码块只留够改代码的结构：
   - Rust：use、struct/enum/trait/impl 头、结构体字段、函数/方法签名、单行实现。
   - Java：package/import、class/interface/enum/record/annotation 头、字段、构造器与方法签名。
   - Python：import、装饰器、class 头与类体字段、def/方法签名。
   - TypeScript/JavaScript：import/export、interface/type/class 字段、函数/方法/箭头函数签名。
   - diff：保留 diff --git、---/+++、@@ hunk 头与 +/- 改动行，折叠未变更上下文。
   - 多行函数体/方法体/构造器体一律折叠为简短 〔…〕；纯空行间隙不产生无意义标记。

2. 关键信息优先：
   - 约束/决策/路径/版本/错误/失败等信号加权；非代码片段命中约束或路径额外 +35。
   - 约束句级去重：按换行与句末标点切句，繁简/大小写/标点归一；按原始消息顺序记录归属；全重复标 is_redundant，部分重复降权；近似句 normalized_levenshtein >= 0.88 也视为重复。
   - 工具错误优先：扫描前 200 行、最多 3 条，匹配 error/fail/assertionerror/traceback/panic，候选分下限 640。
   - 纯英文重复 filler 噪声过滤，避免无信息填充挤占预算。
3. 预算与选择：
   - 自适应档位：显式 quality 覆盖；缺省按压缩比与代码密度选择 compact/balanced/detailed。
   - 类别保底：优先尝试保留一个短代码入口、一段关键散文、一条工具错误（按此顺序），仅在可容纳时加入。
   - 完整调阅指引仅在 target >= 512 且指引成本 <= target/4 时使用，小预算用短指引。
   - 贪心选择 + 有上限交换修正 + 裁剪后按真实 token 二次填充；预算上限优先于塞入噪声。

## 2. 质量指标

### 2.1 丰富样例（16 条消息 m3–m18，target/clip-quality-sample.txt）

| 场景 | 档位 | 输入→输出 | 目标 | 压缩比 | 保留片段 | 指针 | 字节一致 |
|---|---|---:|---:|---:|---:|---:|---|
| compact (ratio3) | detailed | 4841→1591 | 1613 | 3.04:1 | 25 | 5 | 是 |
| clip (ratio6) | balanced | 1623→260 | 270 | 6.24:1 | 6 | 1 | 是 |
| rebase (ratio16) | compact | 4841→289 | 302 | 16.75:1 | 3 | 2 | 是 |

- compact：二进制/结构/约束/工具错误/决策/五语言入口全部保留：Rust 结构体字段与 impl、Python def、Java class+构造器+方法签名、TS interface+function、JS function；m4 长函数体折叠为 〔…〕；m5/m9/m15 各 3 条错误/失败摘要；5 个指针。
- clip（6:1）：保留旧任务约束、m13 新约束、Python def 签名、m15 三条错误、页面指针。
- rebase（16:1）：保留 m3 全部核心约束、m5 首条错误、Python def 签名、工具与页面指针；极端预算下仍不是纯空白摘要。

### 2.2 七类聚焦基准（target/clip-quality-cases.txt）

| 用例 | 档位 | 输入→输出 | 目标 | 压缩比 | 预算利用 | 保留事实代理 | 噪声泄漏 | 一致 |
|---|---|---:|---:|---:|---:|---:|---:|---|
| Java compact | detailed | 509→162 | 169 | 3.14:1 | 95.9% | 8/8 | 0 | 是 |
| Rust compact | detailed | 632→205 | 210 | 3.08:1 | 97.6% | 7/7 | 0 | 是 |
| Python compact | detailed | 628→206 | 209 | 3.05:1 | 98.6% | 9/9 | 0 | 是 |
| TypeScript + JavaScript compact | detailed | 844→211 | 281 | 4.00:1 | 75.1% | 6/6 | 0 | 是 |
| Diff review compact | detailed | 663→189 | 221 | 3.51:1 | 85.5% | 6/6 | 0 | 是 |
| Tight rebase with old clip | balanced | 867→164 | 173 | 5.29:1 | 94.8% | 3/3 | 0 | 是 |
| Bilingual constraint dedup | balanced | 752→137 | 250 | 5.49:1 | 54.8% | 4/4 | 0 | 是 |

累计手工保留事实代理 43/43（非独立 ground truth；包含输入约束/工具错误保留检查；不代表真实任务成功率），噪声泄漏 0，7/7 字节一致。预算利用低于 100% 的用例是因为不再有足够价值的内容可放，而不是为了填满预算引入 filler。

## 3. 五语言质量评估

- Rust（强）：struct 字段、impl、trait、enum、use、函数/方法签名与单行实现；长函数体折叠。适合代码修改定位与接口核对。
- Java（强，本版新增 tree-sitter-java 0.23.5）：package/import、class/interface/enum/record/annotation、字段、构造器、方法签名；方法体/构造器体折叠。适合 Java 服务类改动。
- Python（强）：import、装饰器、class、类字段、def/方法签名；函数体折叠。适合脚本与验证用例改动。
- TypeScript / JavaScript（良好）：interface/type/class 字段、函数/方法/箭头函数签名与导入导出；长实现折叠。

## 4. 验证

- Rust 单测：59 passed（含五语言入口签名与函数体折叠回归、工具错误优先级、近重复约束句去重、自适应档位、无写入语义切片与中文相邻路径回退等）。
- Vitest：23 files / 108 tests passed。
- TypeScript 类型检查：0 error。
- 正式原生模块：clip_ledger.win32-x64-msvc.node，33,475,584 bytes，SHA-256 59096E8DAE43B95978D1E0A45A4C8E89E5E33BB1C21F4536699ED929CF987638。

## 5. 诚实边界

- 代码块是语法结构级剪报，不是语义级理解：不解析跨文件引用、调用链、类型流或注解语义；复杂逻辑改动必须用 ctx_recall 调原代码。
- 代码骨架有行数上限（compact/balanced/detailed = 20/28/40 行），极大文件的后半声明可能被截断并标记 〔其后代码省略〕。
- 五语言（Rust/Java/Python/TS/JS）走 tree-sitter；其它语言仍是通用按行策略。
- 质量结论来自可复现启发式指标与人工可读样例，不是真实 LLM 任务成功率的在线 A/B 结果。

## 6. 复现

在 context-clip-ledger 目录：
- cargo test --lib
- npm run typecheck
- npx vitest run
- node scripts/simulations/clip-quality-sample.mjs
- node scripts/simulations/clip-quality-benchmark.mjs

重新生成后，输入输出文本位于 target/clip-quality-sample.txt 与 target/clip-quality-cases.txt。

## 7. v11 补充：无索引文件的轻量语义切片（含审查修复）

- 可选输入 workspaceRoot/changedFiles；不提供时不改变原有行为。CompactionEngine 已通过 workingDirectory + 最新 workspace/changes 摘要把二者接入原生 generateClip。
- 纯内存按需只读扫描，不写 SQLite/Tantivy/缓存/索引文件；有界读取（240 文件/200KB/4MB）。
- 提取变更上下文符号与相关引用/测试，输出结构化行而非模型摘要；符号上下文包含定义行号；演示见 target/clip-quality-semantic.txt。
- 无索引文件校验升级：fixture 快照包含目录+文件内容 hash；脚本校验失败非零退出。TS fallback 明确标记为 clip-rules-v1-ts-fallback，原生测试不再静默 skip。
