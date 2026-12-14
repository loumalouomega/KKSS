/**
 * Per-provider tool profiles: narrows the tool list offered to a provider
 * without ever widening `toolPolicy.ts`'s safety classification or bypassing
 * the approval gate. Pure — no Electron, no Node builtins.
 */
import { classifyTool } from "./toolPolicy";

export type ToolProfile = "full" | "readAndApprovedWrites" | "readOnly" | "servers";

export const TOOL_PROFILES: readonly ToolProfile[] = ["full", "readAndApprovedWrites", "readOnly", "servers"];

export function isToolProfile(value: unknown): value is ToolProfile {
  return value === "full" || value === "readAndApprovedWrites" || value === "readOnly" || value === "servers";
}

export function defaultToolProfile(provider: string): ToolProfile {
  if (provider === "anthropic" || provider === "codex" || provider === "claude-code") return "full";
  return "readAndApprovedWrites";
}

export function parseServerSubset(raw: unknown): Set<string> {
  if (typeof raw !== "string") return new Set();
  return new Set(
    raw
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function toolServerId(toolName: string): string {
  const idx = toolName.indexOf("__");
  return idx >= 0 ? toolName.slice(0, idx) : toolName;
}

export interface ProfileFilterOptions {
  alwaysAllowed?: ReadonlySet<string>;
  servers?: ReadonlySet<string>;
}

/**
 * Filters `tools` according to the active `profile`. Never widens what
 * `toolPolicy.ts` allows: every remaining tool still passes through `gateFor()`.
 */
export function filterToolsByProfile<T extends { name: string }>(
  tools: readonly T[],
  profile: ToolProfile,
  options: ProfileFilterOptions = {}
): T[] {
  if (profile === "full") return [...tools];
  if (profile === "readOnly") return tools.filter((t) => classifyTool(t.name) === "read");
  if (profile === "readAndApprovedWrites") {
    const allowed = options.alwaysAllowed;
    return tools.filter((t) => classifyTool(t.name) === "read" || (allowed?.has(t.name) ?? false));
  }
  const servers = options.servers;
  if (!servers || servers.size === 0) return [];
  return tools.filter((t) => servers.has(toolServerId(t.name)));
}

export function toolProfileContextLine(
  provider: string,
  profile: ToolProfile,
  servers?: ReadonlySet<string>
): string | undefined {
  if (profile === "full") return undefined;
  if (profile === "servers") {
    const list = servers && servers.size > 0 ? [...servers].sort().join(", ") : "none";
    return `Tool profile (${provider}): servers [${list}]`;
  }
  return `Tool profile (${provider}): ${profile}`;
}
