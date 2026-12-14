/**
 * Bounded, content-free session journal of user actions (opens, saves, edits
 * applied, queue changes) and live-session busy-state check for external agents.
 * Pure — no Electron, no Node builtins.
 */
import type { AppTool } from "./chat/appTools";

export type SessionActionKind = "open" | "save" | "edit" | "queue" | "dialog";

export interface SessionJournalEntry {
  time: number;
  iso: string;
  kind: SessionActionKind;
  summary: string;
}

export const MAX_JOURNAL_ENTRIES = 100;

export class SessionJournal {
  private readonly entries: SessionJournalEntry[] = [];

  record(kind: SessionActionKind, summary: string, now = Date.now()): void {
    this.entries.push({
      time: now,
      iso: new Date(now).toISOString(),
      kind,
      summary,
    });
    if (this.entries.length > MAX_JOURNAL_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_JOURNAL_ENTRIES);
    }
  }

  list(limit = 50): SessionJournalEntry[] {
    const n = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), MAX_JOURNAL_ENTRIES) : 50;
    return this.entries.slice(-n);
  }

  tool(busyReason: () => string | undefined): AppTool {
    return {
      name: "app__session_journal",
      description:
        "Read-only: list the last user actions observed in the app (opens, saves, edits applied, queue changes) with timestamps and no document content, plus whether the session is currently busy.",
      inputSchema: {
        type: "object",
        properties: {
          limit: { type: "integer", description: "Maximum number of recent entries to return (default 50, max 100)." },
        },
        additionalProperties: false,
      },
      invoke: async (args) => {
        const limit = typeof args.limit === "number" ? args.limit : 50;
        return {
          busyReason: busyReason() ?? null,
          entries: this.list(limit),
        };
      },
    };
  }
}
