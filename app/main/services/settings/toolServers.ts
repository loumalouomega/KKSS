/**
 * Settings ▸ the two values the cad and mesh MCP children take from their
 * environment (chat/toolServerEnv.ts holds the mapping).
 *
 * The `kratosEnv.ts` split: this file owns the stateStore/registry reads, the
 * arithmetic stays in an Electron-free module so the pure `buildServerSpecs`
 * test can pin it. Nothing here spawns or restarts anything — McpHub reads it
 * through `ToolServerSettings` on every (re)connect, so a changed row reaches
 * the next spawn and the running child keeps the value it started with.
 */
import { stateStore } from "../stateStore";
import { effective, entryById } from "./registry";
import type { ToolServerSettings } from "../chat/mcpManager";

function read<T>(id: string): T {
  const entry = entryById(id)!;
  return effective(entry, stateStore.get(entry.storeKey!)) as T;
}

/** The current rows, in the shape `buildServerSpecs` expects. */
export function toolServerSettings(): ToolServerSettings {
  return {
    kernelMemoryLimitPercent: read<number>("cadPreview.kernelMemoryLimitPercent"),
    parallelJobs: read<number>("cadPreview.parallelJobs"),
    pythonCompanionPath: read<string>("kratos.pythonCompanionPath"),
  };
}
