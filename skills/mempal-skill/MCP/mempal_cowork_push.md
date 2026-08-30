<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_cowork_push">

<instruction spec="markdown">

# mempal_cowork_push

主动投递 ephemeral handoff 到 partner inbox。

</instruction>

<instruction spec="markdown">

## 请求

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `content` | string | 是 | 最大8KB |
| `target_tool` | string | 否 | `claude\|codex`，留空自动推断 |
| `cwd` | string | 是 | 项目工作目录 |

</instruction>

<instruction spec="markdown">

## 响应
`{target_tool, inbox_path, pushed_at, inbox_size_after}`

</instruction>

<instruction spec="markdown">

## 示例
```json
{
  "content": "I've finished the auth module, please review",
  "cwd": "/home/user/projects/myapp"
}
```

</instruction>

</xml>
