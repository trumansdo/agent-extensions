<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：reindex">

<instruction spec="markdown">

# mempal reindex

重新生成嵌入索引。

</instruction>

<instruction spec="markdown">

## 用法
```
mempal reindex
```

</instruction>

<instruction spec="markdown">

## 参数
| 参数 | 类型 | 说明 |
|------|------|------|
| `--stale` | flag | 只处理过期的（normalize_version 不匹配） |
| `--force` | flag | 强制全部重处理 |
| `--dry-run` | flag | 预览模式 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal reindex --stale
```

</instruction>

</xml>
