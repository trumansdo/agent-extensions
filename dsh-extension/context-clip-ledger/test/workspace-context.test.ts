import { describe, expect, it } from "vitest";
import type { Session } from "@deepseek-ai/dsh-session";
import { ClipLedgerCompactionEngine } from "../ts-dsh/compaction-engine.ts";

describe("CompactionEngine workspace context wiring", () => {
  it("reads services through Cordis ctx.get without requiring inject", async () => {
    const session = {
      id: "s1",
      header: { cwd: "D:\\fallback-root" },
      readEvents: async () => [
        { type: "turn/open", seq: 1, data: {} },
        { type: "workspace/changes", seq: 7, data: { turn: 2 } },
      ],
    } as unknown as Session;
    const calls: Array<{ sessionId: unknown; seq: unknown }> = [];
    const serviceReads: string[] = [];
    const services: Record<string, unknown> = {
      workingDirectory: {
        get: (_session: Session) => "D:\\repo-root",
      },
      workspaceChanges: {
        summary: (sessionId: unknown, seq: unknown) => {
          calls.push({ sessionId, seq });
          return {
            cwd: "D:\\repo-root",
            files: [{ path: "src/core.ts" }, { path: "src/ClipRuleService.java" }],
          };
        },
      },
    };
    const ctx = {
      get: (name: string) => {
        serviceReads.push(name);
        return services[name];
      },
    };
    const method = (
      ClipLedgerCompactionEngine.prototype as unknown as {
        resolveWorkspaceContext(
          session: Session,
        ): Promise<{
          workspaceRoot?: string;
          changedFiles?: readonly string[];
        }>;
      }
    ).resolveWorkspaceContext;
    const result = await method.call({ ctx }, session);
    expect(result.workspaceRoot).toBe("D:\\repo-root");
    expect(result.changedFiles).toEqual(["src/core.ts", "src/ClipRuleService.java"]);
    expect(calls).toEqual([{ sessionId: "s1", seq: 7 }]);
    expect(serviceReads).toEqual(["workingDirectory", "workspaceChanges"]);
  });
});