<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：search">

<instruction spec="markdown">

# mempal search

混合检索（BM25 + 向量 + RRF）。默认输出带出处的可读结果。

</instruction>

<instruction spec="markdown">

## 用法
```
mempal search <query>
```

</instruction>

<instruction spec="markdown">

## 参数
| 参数 | 类型 | 说明 |
|------|------|------|
| `<query>` | STRING | 自然语言查询 |
| `--wing` | STRING | wing 过滤 |
| `--room` | STRING | room 过滤 |
| `--memory-kind` | `evidence\|knowledge` | 记忆类型过滤 |
| `--domain` | `project\|agent\|skill\|global` | 领域过滤 |
| `--field` | STRING | bootstrap field 过滤 |
| `--tier` | `qi\|shu\|dao_ren\|dao_tian` | knowledge tier 过滤 |
| `--status` | `candidate\|promoted\|canonical\|demoted\|retired` | 状态过滤 |
| `--anchor-kind` | `global\|repo\|worktree` | anchor 类型过滤 |
| `--top-k` | usize (默认10) | 返回结果数 |
| `--json` | flag | JSON 格式输出 |
| `--with-neighbors` | flag | 同时返回前后邻居 chunk |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal search "why clerk over auth0" --wing myapp
```

</instruction>

</xml>
