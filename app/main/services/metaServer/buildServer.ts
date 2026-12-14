/**
 * Wires one aggregated McpManager (via the shared McpHub) behind a low-level MCP
 * `Server`. The low-level Server (not the high-level McpServer) is used because
 * McpManager already holds tools as raw JSON Schema — we forward ListTools /
 * CallTool verbatim (preserving structured content verbatim, where the chat
 * path flattens to text and forwards image blocks separately for display) and
 * re-expose resources & prompts natively.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import type { McpHub } from "../chat/mcpHub";
import { metaDenialText, metaToolAllowed, type MetaAccessPolicy } from "./accessPolicy";
import { classifyTool } from "../chat/toolPolicy";
import { hookDenialText, withHookNotes, type HookContext, type HookEvent, type HookOutcome } from "../chat/hooks";
import type { CallTicketStore } from "./callTickets";

/** The slice of `HookEngine` the endpoint needs (a test double satisfies it). */
export interface MetaHooks {
  run(event: HookEvent, ctx: HookContext): Promise<HookOutcome>;
}

export interface BuildMetaOptions {
  /** Returns a human-readable reason when the live app session cannot accept external writes. */
  busy?: () => string | undefined;
  /** Ticket store for long-running calls. */
  tickets?: CallTicketStore;
  /** Stable identifier for the authenticated caller (scopes tickets). */
  clientKey?: string;
}

const TICKET_TOOLS: Tool[] = [
  {
    name: "app__call_status",
    description: "Check the status or retrieve the result of a long-running meta-server tool call by callId (scoped to your bearer token).",
    inputSchema: {
      type: "object",
      properties: { callId: { type: "string" } },
      required: ["callId"],
      additionalProperties: false,
    },
  },
  {
    name: "app__call_cancel",
    description: "Cancel a running long-running meta-server tool call by callId (scoped to your bearer token).",
    inputSchema: {
      type: "object",
      properties: { callId: { type: "string" } },
      required: ["callId"],
      additionalProperties: false,
    },
  },
];

/** `policy` is read per request, so a Settings change applies to live sessions. */
export function buildMetaServer(
  hub: McpHub,
  version: string,
  policy: () => MetaAccessPolicy,
  hooks?: MetaHooks,
  options: BuildMetaOptions = {}
): Server {
  const server = new Server(
    { name: "kkss", version },
    { capabilities: { tools: { listChanged: true }, resources: { listChanged: true }, prompts: { listChanged: true } } }
  );

  const clientKey = options.clientKey ?? "default";

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const mgr = hub.ensureStarted();
    const listed: Tool[] = mgr.tools().filter((t) => metaToolAllowed(t.name, policy())).map((t) => ({
      name: t.name,
      description: t.description,
      // inputSchema always originates from a real MCP tool (type: "object").
      inputSchema: t.inputSchema as Tool["inputSchema"],
    }));
    if (options.tickets) listed.push(...TICKET_TOOLS);
    return { tools: listed };
  });

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const args = (req.params.arguments ?? {}) as Record<string, unknown>;
    if (options.tickets && req.params.name === "app__call_status") {
      return options.tickets.status(clientKey, typeof args.callId === "string" ? args.callId : "");
    }
    if (options.tickets && req.params.name === "app__call_cancel") {
      return options.tickets.cancel(clientKey, typeof args.callId === "string" ? args.callId : "");
    }

    // Refused here, before the call reaches McpManager: an external client has no
    // user to prompt, so the setting is the only gate. An MCP error result, not
    // a silent no-op, so the client can tell the user why.
    const current = policy();
    if (!metaToolAllowed(req.params.name, current)) {
      return { isError: true, content: [{ type: "text", text: metaDenialText(req.params.name, current.access) }] };
    }

    // Live-session guard: refuse external write-class calls while a native modal
    // dialog, a pending chat approval, or a replace-in-place open is active.
    if (classifyTool(req.params.name) !== "read") {
      const busyReason = options.busy?.();
      if (busyReason) {
        return {
          isError: true,
          content: [{ type: "text", text: `Session is busy: ${busyReason}. Read-only tools remain available; retry once it finishes.` }],
        };
      }
    }

    const mgr = hub.ensureStarted();
    const exec = async (signal?: AbortSignal) => {
      if (!hooks) return mgr.callToolRaw(req.params.name, args, signal);
      // PreToolUse after the access setting and before the call. An external client
      // has nobody to prompt, so a hook that would make a call ask refuses it here:
      // "ask" can never become "allowed" on this path.
      const base = { source: "meta" as const, conversationId: null, tool: req.params.name, args };
      const before = await hooks.run("PreToolUse", base);
      if (before.verdict !== "none") {
        const reason = before.verdict === "ask" ? `${before.reason ?? "it needs the user's confirmation"} (no one to ask on this endpoint)` : before.reason;
        return { isError: true, content: [{ type: "text", text: hookDenialText(before.hook ?? "hook", reason) }] };
      }
      const result = await mgr.callToolRaw(req.params.name, args, signal);
      const text = Array.isArray(result.content)
        ? result.content.map((c) => (c && typeof c === "object" && "text" in c && typeof c.text === "string" ? c.text : "")).join("\n")
        : "";
      const after = await hooks.run("PostToolUse", { ...base, result: { ok: !result.isError, text } });
      if (!after.notes.length || !Array.isArray(result.content)) return result;
      return { ...result, content: [...result.content, { type: "text" as const, text: withHookNotes("", after.notes).trim() }] };
    };

    return options.tickets ? options.tickets.runWithTicket(clientKey, req.params.name, exec as never) : exec();
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    const mgr = hub.ensureStarted();
    return { resources: await mgr.listResources() };
  });

  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const mgr = hub.ensureStarted();
    return mgr.readResource(req.params.uri);
  });

  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    const mgr = hub.ensureStarted();
    return { prompts: await mgr.listPrompts() };
  });

  server.setRequestHandler(GetPromptRequestSchema, async (req) => {
    const mgr = hub.ensureStarted();
    return mgr.getPrompt(req.params.name, (req.params.arguments as Record<string, string>) ?? {});
  });

  return server;
}
