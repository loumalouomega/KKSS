import { describe, expect, it } from "vitest";
import { SessionJournal } from "../app/main/services/sessionJournal";
import { CallTicketStore } from "../app/main/services/metaServer/callTickets";
import { buildMetaServer } from "../app/main/services/metaServer/buildServer";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

function makeHub(callImpl: (name: string, args: Record<string, unknown>, signal?: AbortSignal) => Promise<any>) {
  const mgr = {
    tools: () => [
      { name: "cad__inspect", description: "read", inputSchema: { type: "object", properties: {} } },
      { name: "cad__apply_edit_ops", description: "write", inputSchema: { type: "object", properties: {} } },
      { name: "app__session_journal", description: "read", inputSchema: { type: "object", properties: {} } },
    ],
    callToolRaw: callImpl,
    listResources: async () => [],
    readResource: async () => ({ contents: [] }),
    listPrompts: async () => [],
    getPrompt: async () => ({ messages: [] }),
  };
  return { ensureStarted: () => mgr } as never;
}

describe("SessionJournal & meta-server live-session guards (Item 43)", () => {
  it("records bounded content-free user actions and exposes app__session_journal", async () => {
    const journal = new SessionJournal();
    journal.record("open", "bracket.step", 1000);
    journal.record("save", "bracket.step", 2000);
    journal.record("queue", "workflow/queue updated", 3000);
    const tool = journal.tool(() => "a native dialog is open");
    const res = (await tool.invoke({ limit: 2 })) as { busyReason: string | null; entries: Array<{ kind: string; summary: string }> };
    expect(res.busyReason).toBe("a native dialog is open");
    expect(res.entries.map((e) => e.kind)).toEqual(["save", "queue"]);
  });

  it("refuses external write-class calls when busy while still answering read-class calls", async () => {
    let busy: string | undefined = "the chat assistant is waiting for tool approval";
    const calls: string[] = [];
    const hub = makeHub(async (name) => {
      calls.push(name);
      return { content: [{ type: "text", text: `ran:${name}` }] };
    });
    const server = buildMetaServer(
      hub,
      "2.44.0",
      () => ({ access: "all", allowedWrites: new Set() }),
      undefined,
      { busy: () => busy }
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "1.0.0" });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const writeBlocked = await client.callTool({ name: "cad__apply_edit_ops", arguments: {} });
    expect(writeBlocked.isError).toBe(true);
    expect((writeBlocked.content as any)[0].text).toContain("Session is busy: the chat assistant is waiting for tool approval");
    expect(calls).toEqual([]);

    const readAllowed = await client.callTool({ name: "cad__inspect", arguments: {} });
    expect(readAllowed.isError).toBeFalsy();
    expect((readAllowed.content as any)[0].text).toBe("ran:cad__inspect");

    busy = undefined;
    const writeAllowed = await client.callTool({ name: "cad__apply_edit_ops", arguments: {} });
    expect(writeAllowed.isError).toBeFalsy();
    expect((writeAllowed.content as any)[0].text).toBe("ran:cad__apply_edit_ops");

    await client.close();
  });
});

describe("CallTicketStore for long meta-server calls (Item 45)", () => {
  it("hands back a ticket when a call outlives the threshold, scopes to clientKey, and expires results", async () => {
    const tickets = new CallTicketStore(25, 60);
    const hub = makeHub(async (name, _args, signal) => {
      if (name === "cad__inspect") {
        await new Promise((r) => setTimeout(r, 60));
        if (signal?.aborted) return { isError: true, content: [{ type: "text", text: "aborted" }] };
        return { content: [{ type: "text", text: "done-slow" }] };
      }
      return { content: [{ type: "text", text: "fast" }] };
    });

    const serverA = buildMetaServer(hub, "2.44.0", () => ({ access: "all", allowedWrites: new Set() }), undefined, {
      tickets,
      clientKey: "token-A",
    });
    const serverB = buildMetaServer(hub, "2.44.0", () => ({ access: "all", allowedWrites: new Set() }), undefined, {
      tickets,
      clientKey: "token-B",
    });
    const [ctA, stA] = InMemoryTransport.createLinkedPair();
    const [ctB, stB] = InMemoryTransport.createLinkedPair();
    const clientA = new Client({ name: "A", version: "1.0.0" });
    const clientB = new Client({ name: "B", version: "1.0.0" });
    await Promise.all([
      serverA.connect(stA),
      clientA.connect(ctA),
      serverB.connect(stB),
      clientB.connect(ctB),
    ]);

    const listed = await clientA.listTools();
    expect(listed.tools.map((t) => t.name)).toContain("app__call_status");
    expect(listed.tools.map((t) => t.name)).toContain("app__call_cancel");

    const slow = await clientA.callTool({ name: "cad__inspect", arguments: {} });
    const ticket = JSON.parse((slow.content as any)[0].text);
    expect(ticket.running).toBe(true);
    expect(typeof ticket.callId).toBe("string");

    // Another bearer token cannot read or cancel client A's ticket.
    const foreign = await clientB.callTool({ name: "app__call_status", arguments: { callId: ticket.callId } });
    expect(foreign.isError).toBe(true);

    // Wait for slow call to complete.
    await new Promise((r) => setTimeout(r, 60));
    const finished = await clientA.callTool({ name: "app__call_status", arguments: { callId: ticket.callId } });
    expect(finished.isError).toBeFalsy();
    expect((finished.content as any)[0].text).toBe("done-slow");

    // Wait for retention expiry.
    await new Promise((r) => setTimeout(r, 80));
    const expired = await clientA.callTool({ name: "app__call_status", arguments: { callId: ticket.callId } });
    expect(expired.isError).toBe(true);
    expect((expired.content as any)[0].text).toContain("expired");

    tickets.dispose();
    await Promise.all([clientA.close(), clientB.close()]);
  });

  it("cancels a running ticket via app__call_cancel", async () => {
    const tickets = new CallTicketStore(20, 500);
    let aborted = false;
    const hub = makeHub(async (_name, _args, signal) => {
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 200);
        signal?.addEventListener("abort", () => {
          aborted = true;
          clearTimeout(t);
          resolve(undefined);
        });
      });
      return { content: [{ type: "text", text: "never" }] };
    });

    const server = buildMetaServer(hub, "2.44.0", () => ({ access: "all", allowedWrites: new Set() }), undefined, {
      tickets,
      clientKey: "token-A",
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "A", version: "1.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);

    const slow = await client.callTool({ name: "cad__inspect", arguments: {} });
    const { callId } = JSON.parse((slow.content as any)[0].text);
    const cancelled = await client.callTool({ name: "app__call_cancel", arguments: { callId } });
    expect(cancelled.isError).toBeFalsy();
    expect(JSON.parse((cancelled.content as any)[0].text)).toMatchObject({ cancelled: true, callId });
    expect(aborted).toBe(true);

    tickets.dispose();
    await client.close();
  });
});
