// test/helpers/engine.ts —— 测试直接用真实 native 引擎
//
// 项目只有一份实现（Rust + napi）。测试也跑它，不再有"同契约的 TS 假实现"。
import { loadNativeEngine } from "../../ts-core/native.ts";
import { buildEngineConfigJson } from "../../ts-core/config.ts";

type Engine = ReturnType<typeof loadNativeEngine>;
let cached: Engine | undefined;

export function testEngine(): Engine {
  cached ??= loadNativeEngine(buildEngineConfigJson());
  return cached;
}

