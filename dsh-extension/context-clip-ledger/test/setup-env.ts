// test/setup-env.ts —— 测试隔离：清掉开发/真机回归遗留的 CLIP_LEDGER_* 环境变量
//
// 真机 E2E 会临时压低阈值；若残留在持久 shell 里，会污染闸门与规划器测试。
for (const key of Object.keys(process.env)) {
  if (key.startsWith("CLIP_LEDGER_")) delete process.env[key];
}
