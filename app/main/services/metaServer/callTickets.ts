/**
 * Ticket store for long-running HTTP meta-server tool calls.
 *
 * When a call outlives `thresholdMs`, it returns `{ running: true, callId }`
 * immediately and keeps executing in the background. `app__call_status` and
 * `app__call_cancel` are scoped to the caller's `clientKey` (derived from the
 * bearer token) so one client cannot read or stop another's call. Terminal
 * results are retained for `retentionMs` and then dropped with an explicit
 * expired status.
 */
import { randomUUID } from "node:crypto";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

export const DEFAULT_CALL_TICKET_THRESHOLD_MS = 15_000;
export const DEFAULT_CALL_TICKET_RETENTION_MS = 10 * 60 * 1000;

interface Ticket {
  callId: string;
  clientKey: string;
  tool: string;
  state: "running" | "done" | "cancelled" | "expired";
  controller: AbortController;
  startedAt: number;
  result?: CallToolResult;
  expiryTimer?: ReturnType<typeof setTimeout>;
}

export class CallTicketStore {
  private readonly tickets = new Map<string, Ticket>();

  constructor(
    private readonly thresholdMs = DEFAULT_CALL_TICKET_THRESHOLD_MS,
    private readonly retentionMs = DEFAULT_CALL_TICKET_RETENTION_MS
  ) {}

  async runWithTicket(
    clientKey: string,
    tool: string,
    exec: (signal: AbortSignal) => Promise<CallToolResult>
  ): Promise<CallToolResult> {
    const controller = new AbortController();
    let settled = false;
    let ticket: Ticket | null = null;
    const work = exec(controller.signal);

    const scheduleExpiry = (t: Ticket) => {
      if (t.expiryTimer) clearTimeout(t.expiryTimer);
      t.expiryTimer = setTimeout(() => {
        t.state = "expired";
        t.result = undefined;
      }, this.retentionMs);
      t.expiryTimer.unref?.();
    };

    return new Promise<CallToolResult>((resolve) => {
      const timer = setTimeout(() => {
        if (settled) return;
        const callId = randomUUID();
        ticket = {
          callId,
          clientKey,
          tool,
          state: "running",
          controller,
          startedAt: Date.now(),
        };
        this.tickets.set(callId, ticket);
        const payload = { running: true, callId, tool };
        resolve({
          content: [{ type: "text", text: JSON.stringify(payload) }],
          structuredContent: payload,
        });
      }, this.thresholdMs);
      timer.unref?.();

      work.then(
        (res) => {
          settled = true;
          clearTimeout(timer);
          if (!ticket) {
            resolve(res);
          } else if (ticket.state === "running") {
            ticket.state = "done";
            ticket.result = res;
            scheduleExpiry(ticket);
          }
        },
        (err) => {
          settled = true;
          clearTimeout(timer);
          const errorRes: CallToolResult = {
            isError: true,
            content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
          };
          if (!ticket) {
            resolve(errorRes);
          } else if (ticket.state === "running") {
            ticket.state = "done";
            ticket.result = errorRes;
            scheduleExpiry(ticket);
          }
        }
      );
    });
  }

  status(clientKey: string, callId: string): CallToolResult {
    const ticket = this.tickets.get(callId);
    if (!ticket || ticket.clientKey !== clientKey) {
      return {
        isError: true,
        content: [{ type: "text", text: `Unknown callId "${callId}" for this client.` }],
      };
    }
    if (ticket.state === "running") {
      const payload = { running: true, callId: ticket.callId, tool: ticket.tool };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    }
    if (ticket.state === "cancelled") {
      return {
        isError: true,
        content: [{ type: "text", text: `Call ${ticket.callId} (${ticket.tool}) was cancelled.` }],
      };
    }
    if (ticket.state === "expired") {
      return {
        isError: true,
        content: [{ type: "text", text: `Result for call ${ticket.callId} (${ticket.tool}) expired after the retention window.` }],
      };
    }
    return ticket.result ?? { isError: true, content: [{ type: "text", text: "Result unavailable." }] };
  }

  cancel(clientKey: string, callId: string): CallToolResult {
    const ticket = this.tickets.get(callId);
    if (!ticket || ticket.clientKey !== clientKey) {
      return {
        isError: true,
        content: [{ type: "text", text: `Unknown callId "${callId}" for this client.` }],
      };
    }
    if (ticket.state === "running") {
      ticket.state = "cancelled";
      ticket.controller.abort();
      if (ticket.expiryTimer) clearTimeout(ticket.expiryTimer);
      ticket.expiryTimer = setTimeout(() => {
        ticket.state = "expired";
        ticket.result = undefined;
      }, this.retentionMs);
      ticket.expiryTimer.unref?.();
    }
    const payload = { cancelled: ticket.state === "cancelled", callId: ticket.callId, state: ticket.state };
    return {
      content: [{ type: "text", text: JSON.stringify(payload) }],
      structuredContent: payload,
    };
  }

  dispose(): void {
    for (const t of this.tickets.values()) {
      if (t.expiryTimer) clearTimeout(t.expiryTimer);
      if (t.state === "running") {
        t.state = "cancelled";
        t.controller.abort();
      }
    }
    this.tickets.clear();
  }
}
