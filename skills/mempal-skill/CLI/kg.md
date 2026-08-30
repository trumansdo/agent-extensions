<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：kg">

<instruction spec="markdown">

# mempal kg

知识图谱三元组管理。

</instruction>

<instruction spec="markdown">

## 子命令

### add — 添加三元组
```
mempal kg add <subject> <predicate> <object>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--source-drawer` | STRING | 来源 drawer ID |

### query — 查询三元组
```
mempal kg query
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--subject` | STRING | 主语过滤 |
| `--predicate` | STRING | 谓词过滤 |
| `--object` | STRING | 宾语过滤 |
| `--all` | flag | 返回所有（含过期） |

### timeline — 实体时间线
```
mempal kg timeline <entity>
```

### stats — KG 统计
```
mempal kg stats
```

### list — 列出所有三元组
```
mempal kg list
```

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal kg add "Rust" "uses" "sqlite-vec"
mempal kg query --subject Rust
```

</instruction>

</xml>
