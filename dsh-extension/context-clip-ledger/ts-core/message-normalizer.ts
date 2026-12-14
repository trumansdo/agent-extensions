// ts-core/message-normalizer.ts —— 消息标准化（多 provider 格式统一）
//
// 不同 provider / 客户端框架的消息格式不同：
//   - DSH: { role, content, toolCalls?, toolResults? }
//   - PI:  { role, content, tool_calls?, tool_result? }
//   - OpenAI: { role, content, tool_calls? }
//   - Anthropic: { role, content: [{ type: "text", text: "..." }] }
//
// 标准化为统一内部格式：{ role, content: string, toolCalls?, toolResult? }

export interface NormalizedMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  toolCalls?: Array<{
    id: string;
    name: string;
    arguments: string;
  }>;
  toolResult?: {
    toolCallId: string;
    content: string;
  };
}

/**
 * 标准化单条消息。
 */
export function normalizeMessage(msg: Record<string, unknown>): NormalizedMessage {
  const role = normalizeRole(msg.role as string);

  // 处理 Anthropic content 数组格式
  let content = "";
  const rawContent = msg.content;
  if (Array.isArray(rawContent)) {
    content = rawContent
      .map((block: Record<string, unknown>) => {
        if (block.type === "text") return block.text as string;
        if (block.type === "tool_use") return `[tool_use: ${block.name}]`;
        if (block.type === "tool_result") return `[tool_result: ${block.content}]`;
        return JSON.stringify(block);
      })
      .join("\n");
  } else if (typeof rawContent === "string") {
    content = rawContent;
  } else if (rawContent !== undefined && rawContent !== null) {
    content = JSON.stringify(rawContent);
  }

  // 处理 tool_calls（OpenAI/PI 格式）
  const toolCalls = normalizeToolCalls(msg.tool_calls ?? msg.toolCalls);

  // 处理 tool_result
  const toolResult = normalizeToolResult(msg);

  return {
    role,
    content,
    name: msg.name as string | undefined,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    toolResult,
  };
}

/**
 * 批量标准化。
 */
export function normalizeMessages(
  messages: Array<Record<string, unknown>>,
): NormalizedMessage[] {
  return messages.map(normalizeMessage);
}

function normalizeRole(role: string | undefined): NormalizedMessage["role"] {
  switch (role) {
    case "system": return "system";
    case "user": return "user";
    case "assistant": return "assistant";
    case "tool":
    case "function":
      return "tool";
    default:
      return "user";
  }
}

function normalizeToolCalls(
  raw: unknown,
): Array<{ id: string; name: string; arguments: string }> {
  if (!Array.isArray(raw)) return [];

  return raw
    .map((tc: Record<string, unknown>) => {
      const id = (tc.id as string) ?? (tc.toolCallId as string) ?? "";
      const name = (tc.name as string) ?? (tc.function as Record<string, unknown>)?.name as string ?? "";
      const args = tc.arguments ?? (tc.function as Record<string, unknown>)?.arguments;
      const argsStr = typeof args === "string" ? args : JSON.stringify(args ?? {});

      if (!id || !name) return null;

      return { id, name, arguments: argsStr };
    })
    .filter((tc): tc is NonNullable<typeof tc> => tc !== null);
}

function normalizeToolResult(msg: Record<string, unknown>): NormalizedMessage["toolResult"] {
  const toolCallId = (msg.tool_call_id as string) ?? (msg.toolCallId as string);
  if (!toolCallId) return undefined;

  const resultContent = msg.content ?? msg.result;
  const content = typeof resultContent === "string"
    ? resultContent
    : JSON.stringify(resultContent ?? "");

  return { toolCallId, content };
}
