<xml role="严格遵守人格角色定义" desc="mempal MCP 工具：mempal_status">

<instruction spec="markdown">

# mempal_status

展示 palace 概览 + MEMORY_PROTOCOL + AAAK spec。

</instruction>

<instruction spec="markdown">

## 请求
无参数。

</instruction>

<instruction spec="markdown">

## 响应
`StatusResponse`: schema_version, normalize_version_current, stale_drawer_count, drawer_count, taxonomy_count, db_size_bytes, diary_rollup_days, scopes[], aaak_spec, memory_protocol

</instruction>

<instruction spec="markdown">

## 示例
```json
// agent 调用：mempal_status
// 返回
{
  "schema_version": 9,
  "drawer_count": 128,
  "taxonomy_count": 5
}
```

</instruction>

</xml>
