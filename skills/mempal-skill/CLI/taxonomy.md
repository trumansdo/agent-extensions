<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：taxonomy">

<instruction spec="markdown">

# mempal taxonomy

Wing/Room 路由关键词管理。

</instruction>

<instruction spec="markdown">

## 子命令
### list — 列出所有 taxonomy 条目
```
mempal taxonomy list
```

### edit — 编辑关键词
```
mempal taxonomy edit <wing> <room>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `<wing>` | STRING | wing 名称 |
| `<room>` | STRING | room 名称 |
| `--keywords` | STRING | **必填**。逗号分隔的关键词 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal taxonomy list
mempal taxonomy edit mempal default --keywords "memory,project,agent"
```

</instruction>

</xml>
