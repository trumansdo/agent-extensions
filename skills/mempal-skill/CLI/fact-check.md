<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：fact-check">

<instruction spec="markdown">

# mempal fact-check

离线矛盾检测（基于 KG triples + 已知 entity）。

</instruction>

<instruction spec="markdown">

## 用法
```
mempal fact-check [path]
```

</instruction>

<instruction spec="markdown">

## 参数
| 参数 | 类型 | 说明 |
|------|------|------|
| `<path>` | PATH | 文件路径或 `-` 表示 stdin |
| `--wing` | STRING | wing 过滤 |
| `--room` | STRING | room 过滤 |
| `--now` | RFC3339 | 当前时间用于 stale-fact 检测 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal fact-check ./doc.md --wing myapp
echo "some text" | mempal fact-check -
```

</instruction>

</xml>
