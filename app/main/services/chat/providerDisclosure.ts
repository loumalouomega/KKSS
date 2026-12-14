/**
 * Provider send-disclosure and per-turn tool-result character cap.
 * Pure — no Electron, no Node builtins.
 */
import type { ChatEntry } from "./transcript";

export function isLocalEndpoint(provider: string, baseUrl?: string): boolean {
  if (provider !== "openai" || !baseUrl) return false;
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" || host === "0.0.0.0";
  } catch {
    return false;
  }
}

/**
 * Caps total `toolResult` characters on a request copy of `entries` without
 * mutating the stored transcript. Preserves the newest tool results first.
 * `maxChars <= 0` disables the cap.
 */
export function capToolResults(entries: readonly ChatEntry[], maxChars: number): ChatEntry[] {
  if (!Number.isFinite(maxChars) || maxChars <= 0) return [...entries];
  const limit = Math.floor(maxChars);
  let remaining = limit;
  const out = [...entries];
  for (let i = out.length - 1; i >= 0; i--) {
    const entry = out[i];
    if (entry.kind !== "toolResult") continue;
    if (remaining <= 0) {
      out[i] = { ...entry, text: "[omitted: per-turn tool-result character limit reached]" };
    } else if (entry.text.length <= remaining) {
      remaining -= entry.text.length;
    } else {
      const kept = entry.text.slice(0, remaining);
      remaining = 0;
      out[i] = { ...entry, text: `${kept}\n… [truncated to stay within the ${limit}-character tool-result limit]` };
    }
  }
  return out;
}

export interface DisclosureAttachment {
  name?: string;
  kind: string;
  bytes: number;
}

export interface DisclosureToolResult {
  tool: string;
  chars: number;
}

export function buildSendDisclosure(args: {
  providerLabel: string;
  local: boolean;
  contextChars: number;
  attachments: DisclosureAttachment[];
  toolResults: DisclosureToolResult[];
}): string {
  const parts: string[] = [];
  if (args.contextChars > 0) parts.push(`context ${args.contextChars} chars`);
  if (args.attachments.length > 0) {
    const desc = args.attachments
      .map((a) => `${a.name ?? a.kind} (${Math.max(1, Math.round(a.bytes / 1024))} kB)`)
      .join(", ");
    parts.push(`attachments: ${desc}`);
  }
  if (args.toolResults.length > 0) {
    const desc = args.toolResults.map((r) => `${r.tool} (${r.chars} chars)`).join(", ");
    parts.push(`tool results: ${desc}`);
  }
  const summary = parts.length > 0 ? parts.join("; ") : "prompt text only";
  const locality = args.local ? " (stays on this machine)" : "";
  return `Sent to ${args.providerLabel}${locality}: ${summary}`;
}

export function collectDisclosureInputs(
  entries: readonly ChatEntry[],
  turnStartIndex: number
): { attachments: DisclosureAttachment[]; toolResults: DisclosureToolResult[] } {
  const callNames = new Map<string, string>();
  for (const e of entries) {
    if (e.kind === "toolCall") callNames.set(e.callId, `${e.server}__${e.tool}`);
  }
  const attachments: DisclosureAttachment[] = [];
  const toolResults: DisclosureToolResult[] = [];
  for (let i = Math.max(0, turnStartIndex); i < entries.length; i++) {
    const e = entries[i];
    if (e.kind === "user" && e.attachments?.length) {
      for (const a of e.attachments) {
        const b64 = a.dataBase64 ?? "";
        const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
        attachments.push({ name: a.name, kind: a.kind, bytes: Math.max(0, Math.floor((b64.length * 3) / 4) - pad) });
      }
    } else if (e.kind === "toolResult") {
      toolResults.push({ tool: callNames.get(e.callId) ?? e.callId, chars: e.text.length });
    }
  }
  return { attachments, toolResults };
}
