// test/setup-env.ts —— 测试隔离：清掉开发/真机回归遗留的 CLIP_LEDGER_* 环境变量
//
// 真机 E2E 会临时压低阈值；若残留在持久 shell 里，会污染闸门与规划器测试。
// 清理后再指向 dist 下新构建的 .dev.node（当 DSH 进程锁住正式 .node 时，测试仍可验证新 Rust 代码）。
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

for (const key of Object.keys(process.env)) {
  if (key.startsWith("CLIP_LEDGER_")) delete process.env[key];
}

const platform = process.platform;
const arch = process.arch;
const tag =
  platform === "win32"
    ? `win32-${arch}-msvc`
    : platform === "darwin"
      ? `darwin-${arch}`
      : `linux-${arch}-gnu`;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = join(root, "dist");
const rootBinary = join(dist, `clip_ledger.${tag}.node`);
const devBinary = join(dist, `clip_ledger.${tag}.dev.node`);
if (
  existsSync(devBinary) &&
  (!existsSync(rootBinary) || statSync(devBinary).mtimeMs > statSync(rootBinary).mtimeMs)
) {
  process.env.CLIP_LEDGER_NATIVE_PATH = devBinary;
}