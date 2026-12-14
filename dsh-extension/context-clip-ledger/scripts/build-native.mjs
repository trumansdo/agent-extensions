#!/usr/bin/env node
// scripts/build-native.mjs —— 构建 Rust 原生模块并落成 .node
//
// 为什么不用 napi build：
//   本机（Windows + D: 盘）上 @napi-rs/cli 的 filesystem transaction 在
//   rename .napi-rs-filesystem-transaction.swp 时稳定报 EPERM，
//   而 cargo build --release 本身完全正常。本脚本等价完成两步：
//     1) cargo build --release
//     2) 把产物复制成 napi 约定的 clip_ledger.<platform>-<arch>.node
//
// 用法：node scripts/build-native.mjs [--debug]

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const debug = process.argv.includes("--debug");
const profile = debug ? "debug" : "release";

let platformTag;
if (process.platform === "win32") platformTag = "win32-" + process.arch + "-msvc";
else if (process.platform === "darwin") platformTag = "darwin-" + process.arch;
else platformTag = "linux-" + process.arch + "-gnu";

let artifact;
if (process.platform === "win32") artifact = "clip_ledger.dll";
else if (process.platform === "darwin") artifact = "libclip_ledger.dylib";
else artifact = "libclip_ledger.so";

console.log("[build-native] cargo build --" + profile);
execFileSync("cargo", ["build"].concat(debug ? [] : ["--release"]), {
  stdio: "inherit",
});

const src = join("target", profile, artifact);
if (!existsSync(src)) {
  console.error("[build-native] missing artifact: " + src);
  process.exit(1);
}
const dest = "clip_ledger." + platformTag + ".node";
copyFileSync(src, dest);
console.log("[build-native] " + src + " -> " + dest + " (" + statSync(dest).size + " bytes)");
