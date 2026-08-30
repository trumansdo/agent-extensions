# bash 工具输出 → TUI 折叠/展开（ctrl+o）完整链路

> 检索时间: 2026-07-24
> 源码仓库: pi-main

## 一、架构总览

bash 工具输出在 pi-agent 中有 **两条渲染路径**，折叠/展开机制分别实现：

| 路径 | 场景 | 组件 | 折叠实现 |
|:---|:---|:---|:---|
| **路径1** | 用户手动 `!command` 触发 | `BashExecutionComponent` | 自身内置 `expanded` 状态 + `PREVIEW_LINES=20` |
| **路径2** | Agent 自动调用 bash tool | `ToolExecutionComponent` → bash `renderResult` → `BashResultRenderComponent` | `BASH_PREVIEW_LINES=5` + `truncateToVisualLines` |

两条路径共享同一个 `ctrl+o` 触发入口。

---

## 二、ctrl+o 触发入口

**文件**: `packages/coding-agent/src/core/keybindings.ts:86`

```typescript
"app.tools.expand": { defaultKeys: "ctrl+o", description: "Toggle tool output" },
```

**文件**: `packages/coding-agent/src/modes/interactive/interactive-mode.ts:2570`

```typescript
this.defaultEditor.onAction("app.tools.expand", () => this.toggleToolOutputExpansion());
```

---

## 三、核心调度：`toggleToolOutputExpansion` → `setToolsExpanded`

**文件**: `packages/coding-agent/src/modes/interactive/interactive-mode.ts:3740-3757`

```typescript
private toggleToolOutputExpansion(): void {
    this.setToolsExpanded(!this.toolOutputExpanded);
}

private setToolsExpanded(expanded: boolean): void {
    this.toolOutputExpanded = expanded;
    // 遍历 header
    const activeHeader = this.customHeader ?? this.builtInHeader;
    if (isExpandable(activeHeader)) {
        activeHeader.setExpanded(expanded);
    }
    // 遍历 chatContainer 和 loadedResourcesContainer 的所有子组件
    for (const container of [this.loadedResourcesContainer, this.chatContainer]) {
        for (const child of container.children) {
            if (isExpandable(child)) {
                child.setExpanded(expanded);
            }
        }
    }
    this.ui.requestRender();
}
```

**`Expandable` 接口** (同文件:157-161):

```typescript
interface Expandable {
    setExpanded(expanded: boolean): void;
}

function isExpandable(obj: unknown): obj is Expandable {
    return typeof obj === "object" && obj !== null
        && "setExpanded" in obj && typeof obj.setExpanded === "function";
}
```

---

## 四、路径1：`BashExecutionComponent` 的折叠/展开

**文件**: `packages/coding-agent/src/modes/interactive/components/bash-execution.ts`

**折叠常量** (第22行):
```typescript
const PREVIEW_LINES = 20;  // 折叠时最多显示最后20行
```

**`setExpanded`** (第70-73行):
```typescript
setExpanded(expanded: boolean): void {
    this.expanded = expanded;
    this.updateDisplay();
}
```

**`updateDisplay` 核心逻辑** (第120-180行):

```typescript
private updateDisplay(): void {
    const fullOutput = this.outputLines.join("\n");
    // 先做 LLM 上下文截断
    const contextTruncation = truncateTail(fullOutput, {
        maxLines: DEFAULT_MAX_LINES,  // 2000
        maxBytes: DEFAULT_MAX_BYTES,  // 50000
    });
    const availableLines = contextTruncation.content.split("\n");

    // 折叠时取最后 PREVIEW_LINES=20 行
    const previewLogicalLines = availableLines.slice(-PREVIEW_LINES);
    const hiddenLineCount = availableLines.length - previewLogicalLines.length;

    if (this.expanded) {
        // 展开：显示全部行
        this.contentContainer.addChild(new Text(`\n${displayText}`, 1, 0));
    } else {
        // 折叠：用 truncateToVisualLines 做宽度感知的视觉截断
        this.contentContainer.addChild({
            render: (width: number) => {
                const result = truncateToVisualLines(styledInput, PREVIEW_LINES, width, 1);
                return result.visualLines;
            },
        });
    }

    // 底部状态栏显示折叠提示
    if (hiddenLineCount > 0) {
        if (this.expanded) {
            // "... (ctrl+o to collapse)"
        } else {
            // "... 123 more lines (ctrl+o to expand)"
        }
    }
}
```

---

## 五、路径2：`ToolExecutionComponent` → bash `renderResult` 的折叠/展开

**文件**: `packages/coding-agent/src/core/tools/bash.ts`

**折叠常量** (第174行):
```typescript
const BASH_PREVIEW_LINES = 5;  // 折叠时最多显示5行
```

**`ToolExecutionComponent.setExpanded`** (`tool-execution.ts:201-204`):
```typescript
setExpanded(expanded: boolean): void {
    this.expanded = expanded;
    this.updateDisplay();  // 触发重新渲染，将 expanded 传入 renderContext
}
```

**bash `renderResult`** (bash.ts:440-460) 接收 `options.expanded`，传给 `rebuildBashResultRenderComponent`:

```typescript
renderResult(result, options, _theme, context) {
    const component = (context.lastComponent as BashResultRenderComponent | undefined)
        ?? new BashResultRenderComponent();
    rebuildBashResultRenderComponent(component, result, options, ...);
    return component;
}
```

**`rebuildBashResultRenderComponent` 核心逻辑** (bash.ts:209-280):

```typescript
function rebuildBashResultRenderComponent(component, result, options, ...) {
    if (options.expanded) {
        // 展开：直接显示全部 styledOutput
        component.addChild(new Text(`\n${styledOutput}`, 0, 0));
    } else {
        // 折叠：用 truncateToVisualLines 截断到 BASH_PREVIEW_LINES=5 行
        component.addChild({
            render: (width: number) => {
                const preview = truncateToVisualLines(styledOutput, BASH_PREVIEW_LINES, width);
                // 显示 "... (N earlier lines, ctrl+o to expand)" 提示
                const hint = `... (${skippedCount} earlier lines, ctrl+o to expand)`;
                return [hint, ...preview.visualLines];
            },
        });
    }
}
```

---

## 六、视觉截断工具：`truncateToVisualLines`

**文件**: `packages/coding-agent/src/modes/interactive/components/visual-truncate.ts`

```typescript
export function truncateToVisualLines(
    text: string,
    maxVisualLines: number,
    width: number,
    paddingX: number = 0,
): VisualTruncateResult {
    // 创建临时 Text 组件渲染，获取实际视觉行数（含自动换行）
    const tempText = new Text(text, paddingX, 0);
    const allVisualLines = tempText.render(width);

    if (allVisualLines.length <= maxVisualLines) {
        return { visualLines: allVisualLines, skippedCount: 0 };
    }
    // 取最后 N 行
    return {
        visualLines: allVisualLines.slice(-maxVisualLines),
        skippedCount: allVisualLines.length - maxVisualLines,
    };
}
```

关键设计：不是简单按 `\n` 截断，而是通过 `Text.render(width)` 先算出实际渲染后的视觉行数（含终端宽度导致的自动换行），再截断。这保证了折叠时不会出现半行截断。

---

## 七、完整调用链总结

```
用户按 ctrl+o
  → keybindings.ts: "app.tools.expand" = "ctrl+o"
  → interactive-mode.ts: onAction("app.tools.expand") → toggleToolOutputExpansion()
  → setToolsExpanded(!toolOutputExpanded)
  → 遍历 chatContainer.children，对每个 isExpandable(child) 调用 child.setExpanded(expanded)
      ├── BashExecutionComponent.setExpanded()
      │     → updateDisplay() → expanded ? 全量 : slice(-20) + truncateToVisualLines
      └── ToolExecutionComponent.setExpanded()
            → updateDisplay() → renderContext.expanded = true
            → bash renderResult → rebuildBashResultRenderComponent
            → expanded ? Text(全量) : truncateToVisualLines(..., 5)
```

---

## 涉及文件清单

| 文件 | 角色 |
|:---|:---|
| `packages/coding-agent/src/core/keybindings.ts` | 定义 `ctrl+o` → `app.tools.expand` |
| `packages/coding-agent/src/modes/interactive/interactive-mode.ts` | `Expandable` 接口、`toggleToolOutputExpansion`、`setToolsExpanded` 调度 |
| `packages/coding-agent/src/modes/interactive/components/bash-execution.ts` | 路径1：`BashExecutionComponent`，`PREVIEW_LINES=20` |
| `packages/coding-agent/src/modes/interactive/components/tool-execution.ts` | 路径2：`ToolExecutionComponent`，透传 `expanded` 到 renderContext |
| `packages/coding-agent/src/core/tools/bash.ts` | 路径2：`BashResultRenderComponent`，`BASH_PREVIEW_LINES=5` |
| `packages/coding-agent/src/modes/interactive/components/visual-truncate.ts` | `truncateToVisualLines` 宽度感知视觉截断 |
| `packages/coding-agent/src/modes/interactive/components/keybinding-hints.ts` | `keyHint` 格式化 `ctrl+o to expand` 提示文本 |
