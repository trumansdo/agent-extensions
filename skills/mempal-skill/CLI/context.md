<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：context">

<instruction spec="markdown">

# mempal context

组装 mind-model runtime context pack。按 `dao_tian → dao_ren → shu → qi` 层级注入。

</instruction>

<instruction spec="markdown">

## 用法
```
mempal context <query>
```

</instruction>

<instruction spec="markdown">

## 参数
| 参数 | 类型 | 说明 |
|------|------|------|
| `<query>` | STRING | 查询上下文 |
| `--field` | STRING (默认 `general`) | field 过滤 |
| `--domain` | `project\|agent\|skill\|global` (默认 `project`) | 领域 |
| `--cwd` | PATH | 当前工作目录 |
| `--format` | `plain\|json` (默认 `plain`) | 输出格式 |
| `--include-evidence` | flag | 包含 evidence 层 |
| `--include-cards` | flag | 包含 knowledge cards |
| `--no-include-cards` | flag | 强制不包含 cards |
| `--max-items` | usize (默认12) | 最大条目数 |
| `--dao-tian-limit` | usize (默认1) | dao_tian 最大条数 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal context "当前任务" --domain project --include-cards
```

</instruction>

</xml>
