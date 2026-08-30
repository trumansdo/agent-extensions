<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：tunnels">

<instruction spec="markdown">

# mempal tunnels

显式跨 Wing 链接管理。

> 不指定子命令时默认触发被动隧道发现。

</instruction>

<instruction spec="markdown">

## 子命令
### add — 添加隧道
```
mempal tunnels add
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--left` | STRING | 左端点 wing |
| `--right` | STRING | 右端点 wing |
| `--label` | STRING | 标签 |

### list — 列出隧道
```
mempal tunnels list
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--wing` | STRING | wing 过滤 |
| `--kind` | `passive\|explicit\|all` (默认 `all`) | 类型过滤 |

### delete — 删除隧道
```
mempal tunnels delete <tunnel_id>
```

### follow — 跟随隧道
```
mempal tunnels follow
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `--from` | STRING | 起点 wing |
| `--hops` | u8 (默认1) | 跳数 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal tunnels add --left mempal --right myapp --label "project memory"
mempal tunnels follow --from mempal --hops 1
```

</instruction>

</xml>
