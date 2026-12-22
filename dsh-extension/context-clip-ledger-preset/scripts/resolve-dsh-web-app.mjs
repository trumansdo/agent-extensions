// Shared resolver for the shipped DSH web-app package used to copy its standard preset.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

export function resolveDshWebAppPackage({ packageRoot, mainPluginRoot }) {
  const explicit = process.env.DSH_WEB_APP_PACKAGE;
  if (explicit !== undefined && explicit.trim() !== "") {
    const resolved = path.resolve(explicit.trim());
    const manifest = resolved.endsWith(".json") ? resolved : path.join(resolved, "package.json");
    if (!fs.existsSync(manifest)) {
      throw new Error(`DSH_WEB_APP_PACKAGE does not point at a package.json: ${manifest}`);
    }
    return manifest;
  }
  const bases = [
    path.join(mainPluginRoot, "package.json"),
    path.join(packageRoot, "package.json"),
    path.join(process.cwd(), "package.json"),
  ];
  for (const base of bases) {
    try {
      return createRequire(base).resolve("@deepseek-ai/dsh-web-app/package.json");
    } catch {
      // try the next resolution base
    }
  }
  throw new Error(
    "cannot resolve @deepseek-ai/dsh-web-app/package.json; install the DSH dependencies, or set DSH_WEB_APP_PACKAGE to the @deepseek-ai/dsh-web-app package.json",
  );
}