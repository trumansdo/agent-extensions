<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：bench">

<instruction spec="markdown">

# mempal bench

基准测试。

</instruction>

<instruction spec="markdown">

## 子命令

### longmemeval — LongMemEval 测试
```
mempal bench longmemeval <data_file>
```
| 参数 | 类型 | 说明 |
|------|------|------|
| `<data_file>` | PATH | 测试数据文件 |
| `--mode` | `raw\|aaak\|rooms` | 模式（BenchMode 枚举） |
| `--granularity` | `session\|turn` | 粒度（LongMemEvalGranularity 枚举） |
| `--limit` | usize (默认0=不限制) | 限制条目数 |
| `--skip` | usize (默认0) | 跳过前 N 条 |
| `--top-k` | usize (默认由测试决定) | top_k 参数 |
| `--out` | PATH | 输出文件 |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal bench longmemeval ./data.json --mode raw --limit 100 --top-k 5
```

</instruction>

</xml>
