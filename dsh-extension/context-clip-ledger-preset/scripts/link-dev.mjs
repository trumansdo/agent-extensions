#!/usr/bin/env node
// Local link-dev helper: make @trumansdo/context-clip-ledger resolvable from this
// companion package without publishing to npm. pnpm does not install dependencies
// declared by a `link:` package, so the preset loader needs this local link.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.resolve(packageRoot, "..", "context-clip-ledger");
const expectedName = "@trumansdo/context-clip-ledger";
const presetPkg = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
const targetPkgPath = path.join(target, "package.json");
if (!fs.existsSync(targetPkgPath)) throw new Error(`sibling plugin package not found: ${target}`);
const targetPkg = JSON.parse(fs.readFileSync(targetPkgPath, "utf8"));
if (targetPkg.name !== expectedName) {
  throw new Error(`unexpected sibling package name: expected ${expectedName}, got ${String(targetPkg.name)}`);
}
const declared = presetPkg.dependencies?.[expectedName];
if (typeof declared === "string" && /^\d/.test(declared) && targetPkg.version !== declared) {
  throw new Error(`sibling plugin version ${targetPkg.version} does not match companion dependency ${declared}`);
}

const link = path.join(packageRoot, "node_modules", "@trumansdo", "context-clip-ledger");
fs.mkdirSync(path.dirname(link), { recursive: true });
try {
  const stat = fs.lstatSync(link);
  if (!stat.isSymbolicLink()) {
    throw new Error(`refusing to replace non-symlink path: ${link}`);
  }
  fs.unlinkSync(link);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
console.log(JSON.stringify({ linked: link, target, version: targetPkg.version }, null, 2));
execFileSync(process.execPath, [path.join(packageRoot, "scripts", "build-client.mjs")], { stdio: "inherit" });