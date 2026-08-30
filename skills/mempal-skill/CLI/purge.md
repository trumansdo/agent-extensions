<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：purge">

<instruction spec="markdown">

# mempal purge

永久清理已软删除的 drawers。

</instruction>

<instruction spec="markdown">

## 用法
```
mempal purge
```

</instruction>

<instruction spec="markdown">

## 参数
| 参数 | 类型 | 说明 |
|------|------|------|
| `--before` | ISO timestamp | 只清理在此时间之前删除的 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal purge --before 2026-01-01T00:00:00Z
```

</instruction>

</xml>
