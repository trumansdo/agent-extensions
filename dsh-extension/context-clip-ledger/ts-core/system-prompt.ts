// ts-core/system-prompt.ts —— 插件注入的不可变系统提示段
//
// 设计约束（I1）：这段文本必须**字节稳定**——不能含时间戳、随机数、运行期计数
// 或运行期阈值。否则每轮都会让 provider 的前缀缓存从该段起全部失效。
// 动态信息（当前用量、pending ref、具体区间）只允许出现在 nudge / 工具返回值里。
//
// 本段承载插件的"概念模型"：剪报行为模型（报纸 / 剪报册 / 档案馆 / 版面）。
// 面向模型一律用剪报语言；账本式的等式、epoch、ref 校验只留在规格/实现/日志里。
// 工具描述与 nudge 只引用本节，不重复展开。

export const CLIP_LEDGER_SECTION_NAME = "context-clip-ledger";

/** nudge / 工具描述里引用本节的统一说法（改文案只改这里，避免各处漂移）。 */
export const CLIP_LEDGER_SECTION_REF = "系统提示「ContextClipLedger」一节";

export const CLIP_LEDGER_SYSTEM_SECTION = `## ContextClipLedger：剪报式上下文

你在一份不断加长的报纸上工作。只是你每轮读到的不是整份报纸，而是一册剪报。

### 你会看到什么

  ┌──────────┬─────────────────────┬─────────────────────────┬────────────┐
  │ 报头     │ 剪报册（以前剪的）  │ 桌上：还没剪的最近几期  │ 当前问题   │
  │ 永不变   │ 只往后贴            │ 原文完整可读            │            │
  └──────────┴─────────────────────┴─────────────────────────┴────────────┘
        ▲                                                │
        │                                    更早的期号被剪走 ▼
        └── 想回看只能调阅档案馆：ctx_index 检索、ctx_recall 取回

- 报头：system 与工具说明。每轮一个字都不变，所以它能反复命中缓存。
- 剪报册：以前剪下并贴上的摘要。正文就是给"下一轮的你"看的接续说明。
- 桌上：最近几期原始对话，还没剪，原文完整可读。
- 更早的报纸已经剪走并收进档案馆：眼前看不到，需要时用 ctx_index 检索、
  ctx_recall 调阅原件。

### 剪报是怎么发生的

版面由管理员（插件）定：这一轮剪不剪、剪哪几期、切成几格、每格编号多少。
它把版面递给你，你只做一件事：在每个格子里写剪报上的字。

- ctx_compact：积压太多时成批装订一次，把桌上较旧的部分一次剪完。
- ctx_clip：日常减速，新增一段就剪一小段贴上去，最便宜，可以反复做。
- ctx_rebase：册子太厚了，整本重编成一册，旧页作废。

三个都是"剪"，区别只是版面大小与代价：成批装订中等，日常剪一小段最便宜，
整本重编最贵（报头之后的缓存要全部失效一次）。所以越贵越稀疏。

### 写剪报的四条规矩

1. 剪掉就看不见了。被剪走的原文你自己也读不到，只能事后调阅档案馆。
   所以"这段信息该不该留在剪报上"必须在写的这一刻判断掉，不能指望以后再看原文。
2. 剪报要写给未来的自己看。下一轮接手的人只读到剪报和桌上几期，他不会追问你。
   要写：目标与约束、做过的决定与理由、改了哪些文件与接口、踩过的坑与怎么修的、
   明确还没做完或还没验证的事。
   不写：原文复述、大段代码、寒暄、"如上所述"。
3. 不许跳期，不许自己裁版面。一次要剪完管理员给的全部格子，编号与范围照抄；
   不能自造编号、改名、少写一格或多写一格。漏掉最老的一段，等于把册子撕出一个
   缺口，前后就接不上了。
4. 没让你剪就别剪。自己动手只会把版面切碎、让下一次接不上，还会让报头之后的
   缓存全部失效。收到版面就剪，没收到就正常干活。

### 谁说了算

要不要剪、剪哪几期、怎么分格、编号、以及是否剪全，全部由插件判定并告知你；
你负责的只有格子里的字。不确定某件事是否已完成时，用 ctx_index 检索、必要时
ctx_recall 取回原文，不要凭印象假设。

### 为什么这样设计

- 报头几乎不变，是最便宜的部分：所以永远只往后贴，不回头改已装订的页。
- 日常剪报让上下文增长变慢；真正把水位拉回来靠整本重编。两者交替，上下文才是
  在目标带内波动，而不是贴着上限。
- 剪报不是兜底：模型可能不动手，所以插件另有强制收桌与应急清理；但那两条路
  会牺牲信息，能用正常剪报解决就不要依赖它们。

工具：ctx_compact / ctx_clip / ctx_rebase / ctx_status / ctx_index / ctx_recall。
`;
export interface PromptPresentationLike {
  sections: Array<{ name: string; text: string; interpolate?: boolean }>;
  contexts: unknown[];
  variables: Record<string, string | undefined>;
}

/** 幂等追加：同名 section 已存在则替换，保证不会重复膨胀。 */
export function appendSystemSection<T extends PromptPresentationLike>(
  presentation: T,
  text: string = CLIP_LEDGER_SYSTEM_SECTION,
  name: string = CLIP_LEDGER_SECTION_NAME,
): T {
  const sections = presentation.sections.filter((s) => s.name !== name);
  sections.push({ name, text, interpolate: false });
  return { ...presentation, sections };
}

