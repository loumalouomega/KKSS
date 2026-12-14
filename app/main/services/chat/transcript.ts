/**
 * Neutral chat transcript model + converters to the two provider wire
 * formats. Pure module (no electron/node imports) so the vitest glue tests
 * can exercise the conversion rules directly.
 *
 * Conversion rules that matter:
 *  - Anthropic requires every tool_use in an assistant turn to be answered
 *    by tool_result blocks in the single following user message; tool calls
 *    left dangling by an aborted run are dropped from requests.
 *  - Consecutive same-role messages are merged (tool_result blocks first).
 *  - The first message must be a user message that does NOT open with a
 *    tool_result — see the trim at the end of toAnthropicMessages.
 *
 * `toWire`/`PREVIEW_CHARS` below is the only place anything is shortened for
 * the *sidebar*. Since compaction.ts there is a second, separate reshaping —
 * of the *request* — so the transcript the model reads and the one the user
 * reads can now legitimately differ. Neither touches the stored conversation.
 */
import type { ChatAttachment, ChatErrorKind, ChatToolApproval, ChatToolHook, ChatWireEntry } from "../../ipc";

export type ChatEntry =
  | { kind: "user"; text: string; attachments?: ChatAttachment[]; attachmentsEvicted?: number }
  | { kind: "assistant"; text: string; stopped?: boolean; disclosure?: string }
  // Kept field-identical to ChatWireEntry's toolCall: toWire() passes this kind
  // through by identity, and that is only sound while the two agree. (The user
  // kind is NOT passed through: its attachments carry bytes, which toWire strips.)
  | {
      kind: "toolCall";
      callId: string;
      server: string;
      tool: string;
      argsJson: string;
      approval?: ChatToolApproval;
      hook?: ChatToolHook;
    }
  | { kind: "toolResult"; callId: string; ok: boolean; text: string }
  | { kind: "error"; message: string; errorKind: ChatErrorKind };

/** Max characters of a tool result shown in the sidebar UI. */
export const PREVIEW_CHARS = 2000;

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… [truncated, ${text.length - max} more characters]`;
}

/** Wire form of an entry (tool results carry a preview, not the full text). */
export function toWire(entry: ChatEntry): ChatWireEntry {
  if (entry.kind === "toolResult") {
    return { kind: "toolResult", callId: entry.callId, ok: entry.ok, preview: truncate(entry.text, PREVIEW_CHARS) };
  }
  if (entry.kind === "user" && (entry.attachments || entry.attachmentsEvicted)) {
    const { attachments, ...rest } = entry;
    return {
      ...rest,
      ...(attachments?.length
        ? { attachments: attachments.map((a) => ({ id: a.id, kind: a.kind, mimeType: a.mimeType, ...(a.name ? { name: a.name } : {}) })) }
        : {}),
    };
  }
  return entry;
}

interface UserPart {
  text: string;
  attachments?: ChatAttachment[];
}
interface UserTurn {
  role: "user";
  parts: UserPart[];
}
interface AssistantTurn {
  role: "assistant";
  text: string;
  calls: Array<{ callId: string; name: string; argsJson: string }>;
  results: Map<string, { ok: boolean; text: string }>;
}
type Turn = UserTurn | AssistantTurn;

/**
 * Groups entries into alternating user/assistant turns, attaching tool calls
 * and their results to the owning assistant turn. `toolName` maps a call's
 * (server, tool) to the provider-facing namespaced tool name.
 */
function groupTurns(entries: ChatEntry[], toolName: (server: string, tool: string) => string): Turn[] {
  const turns: Turn[] = [];
  const last = () => turns[turns.length - 1];
  for (const entry of entries) {
    switch (entry.kind) {
      case "user": {
        const turn = last();
        const part: UserPart = entry.attachments?.length ? { text: entry.text, attachments: entry.attachments } : { text: entry.text };
        if (turn && turn.role === "user") turn.parts.push(part);
        else turns.push({ role: "user", parts: [part] });
        break;
      }
      case "assistant":
        turns.push({ role: "assistant", text: entry.text, calls: [], results: new Map() });
        break;
      case "toolCall": {
        let turn = last();
        if (!turn || turn.role !== "assistant") {
          turn = { role: "assistant", text: "", calls: [], results: new Map() };
          turns.push(turn);
        }
        turn.calls.push({ callId: entry.callId, name: toolName(entry.server, entry.tool), argsJson: entry.argsJson });
        break;
      }
      case "toolResult": {
        for (let i = turns.length - 1; i >= 0; i--) {
          const turn = turns[i];
          if (turn.role === "assistant" && turn.calls.some((c) => c.callId === entry.callId)) {
            turn.results.set(entry.callId, { ok: entry.ok, text: entry.text });
            break;
          }
        }
        break;
      }
      case "error":
        break; // never sent to the model
    }
  }
  return turns;
}

function parseArgs(argsJson: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(argsJson) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  return {};
}

// ---- Anthropic Messages API ------------------------------------------------

type AnthropicBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; data: string } }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string }; title?: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };

export interface AnthropicMessage {
  role: "user" | "assistant";
  content: AnthropicBlock[];
}

export function toAnthropicMessages(
  entries: ChatEntry[],
  toolName: (server: string, tool: string) => string
): AnthropicMessage[] {
  const messages: AnthropicMessage[] = [];
  const push = (role: "user" | "assistant", blocks: AnthropicBlock[]) => {
    if (!blocks.length) return;
    const prev = messages[messages.length - 1];
    if (prev && prev.role === role) {
      // Merge consecutive same-role messages; tool_result blocks must lead.
      if (role === "user" && blocks.some((b) => b.type === "tool_result")) {
        prev.content = [...blocks.filter((b) => b.type === "tool_result"), ...prev.content, ...blocks.filter((b) => b.type !== "tool_result")];
      } else {
        prev.content.push(...blocks);
      }
      return;
    }
    messages.push({ role, content: blocks });
  };

  for (const turn of groupTurns(entries, toolName)) {
    if (turn.role === "user") {
      const blocks: AnthropicBlock[] = [];
      for (const part of turn.parts) {
        // Files lead their message's text, the order the API's own guidance uses.
        for (const a of part.attachments ?? []) {
          blocks.push(
            a.kind === "pdf"
              ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: a.dataBase64 }, ...(a.name ? { title: a.name } : {}) }
              : { type: "image", source: { type: "base64", media_type: a.mimeType as "image/png" | "image/jpeg" | "image/webp" | "image/gif", data: a.dataBase64 } }
          );
        }
        // Anthropic rejects an empty text block — an attachment-only message has one.
        if (part.text) blocks.push({ type: "text", text: part.text });
      }
      push("user", blocks);
      continue;
    }
    // Drop tool calls that never got a result (aborted run) — Anthropic
    // rejects a tool_use with no matching tool_result in the next message.
    const answered = turn.calls.filter((c) => turn.results.has(c.callId));
    const blocks: AnthropicBlock[] = [];
    if (turn.text.trim()) blocks.push({ type: "text", text: turn.text });
    for (const call of answered) {
      blocks.push({ type: "tool_use", id: call.callId, name: call.name, input: parseArgs(call.argsJson) });
    }
    push("assistant", blocks);
    push(
      "user",
      answered.map((call) => {
        const result = turn.results.get(call.callId)!;
        return { type: "tool_result" as const, tool_use_id: call.callId, content: result.text, ...(result.ok ? {} : { is_error: true }) };
      })
    );
  }

  // The API requires the first message to be a user message, and one that does
  // not lead with a tool_result — the sharper half of the rule. Dropping a
  // leading assistant message strands the tool_result that answered its
  // tool_use blocks, and that orphan is rejected outright. Reachable whenever
  // the entry list starts mid-tool-turn, which capEntries can produce by
  // trimming the front of a long conversation.
  //
  // The orphans are stripped rather than the message dropped: consecutive
  // same-role messages are merged above, so the first user message routinely
  // carries both the orphaned tool_result *and* the first real thing the user
  // said. Dropping it wholesale would throw that away.
  for (;;) {
    const first = messages[0];
    if (!first) break;
    if (first.role !== "user") {
      messages.shift();
      continue;
    }
    const kept = first.content.filter((block) => block.type !== "tool_result");
    if (kept.length === first.content.length) break; // no orphans; done
    if (kept.length) {
      first.content = kept;
      break;
    }
    messages.shift(); // nothing but orphans
  }
  return messages;
}

// ---- OpenAI-compatible chat/completions ------------------------------------

export type OpenAiContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type OpenAiMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | OpenAiContentPart[] }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
    }
  | { role: "tool"; tool_call_id: string; content: string };

export function toOpenAiMessages(
  entries: ChatEntry[],
  toolName: (server: string, tool: string) => string
): OpenAiMessage[] {
  const messages: OpenAiMessage[] = [];
  for (const turn of groupTurns(entries, toolName)) {
    if (turn.role === "user") {
      if (!turn.parts.some((p) => p.attachments?.some((a) => a.kind === "image"))) {
        // Text-only requests stay byte-identical to before attachments existed.
        messages.push({ role: "user", content: turn.parts.map((p) => p.text).join("\n\n") });
        continue;
      }
      // chat/completions has no portable PDF form: PDFs never get this far (the
      // provider gate strips them), so only images are emitted here.
      const content: OpenAiContentPart[] = [];
      for (const part of turn.parts) {
        for (const a of part.attachments ?? []) {
          if (a.kind === "image") content.push({ type: "image_url", image_url: { url: `data:${a.mimeType};base64,${a.dataBase64}` } });
        }
        if (part.text) content.push({ type: "text", text: part.text });
      }
      messages.push({ role: "user", content });
      continue;
    }
    const answered = turn.calls.filter((c) => turn.results.has(c.callId));
    if (!turn.text.trim() && !answered.length) continue;
    messages.push({
      role: "assistant",
      content: turn.text.trim() ? turn.text : null,
      ...(answered.length
        ? {
            tool_calls: answered.map((call) => ({
              id: call.callId,
              type: "function" as const,
              function: { name: call.name, arguments: call.argsJson },
            })),
          }
        : {}),
    });
    for (const call of answered) {
      const result = turn.results.get(call.callId)!;
      messages.push({ role: "tool", tool_call_id: call.callId, content: result.text });
    }
  }
  return messages;
}
