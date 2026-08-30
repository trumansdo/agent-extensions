<xml role="严格遵守人格角色定义" desc="mempal CLI 命令：ingest">

<instruction spec="markdown">

# mempal ingest

导入文件/目录到记忆库。自动检测格式、分块、生成嵌入。

</instruction>

<instruction spec="markdown">

## 用法
```
mempal ingest <dir>
```

</instruction>

<instruction spec="markdown">

## 参数
| 参数 | 类型 | 说明 |
|------|------|------|
| `<dir>` | PATH | 文件或目录路径 |
| `--wing` | STRING | **必填**。记忆翼名称（如项目名） |
| `--room` | STRING | 可选。房间名称 |
| `--format` | STRING | 可选。支持 `convos` |
| `--dry-run` | flag | 预览模式，不实际写入 |
| `--no-strip-noise` | flag | 关闭噪声文本清理 |
| `--diary-rollup` | flag | 合并到当天 agent-diary drawer |

</instruction>

<instruction spec="markdown">

## 示例
```bash
mempal ingest ./project-docs --wing myapp --room decisions
```

</instruction>

</xml>
