/**
 * ChatService — conversation ownership across an async turn.
 *
 * The agent loop appends to the transcript across many awaits, including in its
 * catch and finally. Once the user can switch or delete conversations mid-turn,
 * "which conversation does this belong to?" stops being obvious, and getting it
 * wrong files the model's tool calls under whatever document the user happened
 * to open next. Everything here pins that binding, plus the persistence the
 * feature exists for: a conversation survives a quit, and New archives rather
 * than destroys.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { WebContents } from "electron";
import type { ChatImage, ChatToWebview } from "../app/main/ipc";
import type { StreamTurnOptions, ToolDef } from "../app/main/services/chat/providers/types";

vi.mock("electron", async () => {
  const { electronStub } = await import("./stubs/electron");
  return { app: electronStub.app, ipcMain: electronStub.ipcMain, safeStorage: electronStub.safeStorage };
});

/** Settings the service reads. Mutable so a case can flip the approval mode;
 *  reset in beforeEach, so an unset key still yields the real default. */
const stateValues: Record<string, unknown> = {};

/** Keys the (mock) environment locks, and the live change listeners. */
const managedKeys = new Set<string>();
const changeListeners = new Set<(key: string, value: unknown) => void>();

vi.mock("../app/main/services/stateStore", () => ({
  stateStore: {
    get: <T,>(key: string, defaultValue?: T) =>
      key in stateValues ? (stateValues[key] as T) : defaultValue,
    // Records the write and notifies, like the real store (a managed key is refused).
    update: async (key: string, value: unknown) => {
      if (managedKeys.has(key)) return;
      if (value === undefined) delete stateValues[key];
      else stateValues[key] = value;
      changeListeners.forEach((listener) => listener(key, value));
    },
    isManaged: (key: string) => managedKeys.has(key),
    onDidChange: (listener: (key: string, value: unknown) => void) => {
      changeListeners.add(listener);
      return { dispose: () => void changeListeners.delete(listener) };
    },
    flush: async () => undefined,
    flushSync: () => undefined,
  },
}));

const { ChatService, evictImages, readLlmSettings, providerLabel, missingKeyMessage } = await import("../app/main/services/chat/chatService");
const { CLEARED_PLACEHOLDER } = await import("../app/main/services/chat/compaction");
const { UserServerStore } = await import("../app/main/services/chat/userServerStore");
const { AssistantDefsStore } = await import("../app/main/services/chat/assistantDefsStore");
const { ProviderError } = await import("../app/main/services/chat/providers/types");
const { TranscriptStore } = await import("../app/main/services/chat/transcriptStore");
const { PREVIEW_CHARS } = await import("../app/main/services/chat/transcript");
const { electronStub, fakeWebContents } = await import("./stubs/electron");
type Service = InstanceType<typeof ChatService>;

// ---- doubles ---------------------------------------------------------------

interface PendingTurn {
  onTextDelta(delta: string): void;
  resolve(result: { text: string; toolCalls: Array<{ id: string; name: string; argsJson: string }> }): void;
  reject(error: unknown): void;
}

interface ToolReq {
  id: string;
  name: string;
  argsJson: string;
}

/** A provider whose turn is resolved by the test, and which rejects on abort
 *  the way the real ones do. */
type FakeUsage = { input: number; output: number; cacheRead: number; cacheWrite: number };

class FakeProvider {
  private pending: PendingTurn | null = null;
  turns = 0;
  /** The entries the last turn was actually sent — where the context suffix
   *  lands, since it rides the newest user message and not the system prompt. */
  lastEntries: any[] = [];
  requests: StreamTurnOptions[] = [];

  streamTurn = (options: any): Promise<any> => {
    this.turns++;
    this.requests.push(options);
    this.lastEntries = options.entries ?? [];
    return new Promise((resolve, reject) => {
      this.pending = { onTextDelta: options.onTextDelta, resolve, reject };
      options.signal.addEventListener("abort", () => reject(new Error("aborted by the user")));
    });
  };

  get waiting(): boolean {
    return !!this.pending;
  }
  emit(delta: string): void {
    this.pending!.onTextDelta(delta);
  }
  /** Fails the turn the way a provider would — the reactive-compaction seam. */
  fail(error: unknown): void {
    const pending = this.pending!;
    this.pending = null;
    pending.reject(error);
  }
  /** Finishes the turn, optionally asking for one tool call — or several, and
   *  optionally reporting usage the way a real provider would. */
  finish(text: string, tool?: ToolReq | ToolReq[], usage?: FakeUsage, quota?: unknown): void {
    const pending = this.pending!;
    this.pending = null;
    pending.resolve({ text, toolCalls: tool ? (Array.isArray(tool) ? tool : [tool]) : [], ...(usage ? { usage } : {}), ...(quota ? { quota } : {}) });
  }
}

type FakeOutcome = { ok: boolean; text: string; images?: ChatImage[] };

/** Records arguments and holds several calls at once: a dry run runs while the
 *  approval it belongs to is still open, so a single pending slot could not
 *  express the case at all. */
class FakeMcp {
  private queue: Array<(outcome: FakeOutcome) => void> = [];
  requests: Array<{ name: string; argsJson: string }> = [];

  get calls(): string[] {
    return this.requests.map((request) => request.name);
  }
  availableTools: ToolDef[] = [];
  chatTools = () => [...this.availableTools];
  toolName = (server: string, tool: string) => `${server}__${tool}`;
  callTool = (name: string, argsJson: string) => {
    this.requests.push({ name, argsJson });
    return new Promise<FakeOutcome>((resolve) => {
      this.queue.push(resolve);
    });
  };
  get waiting(): boolean {
    return this.queue.length > 0;
  }
  get inFlight(): number {
    return this.queue.length;
  }
  /** Resolves the oldest outstanding call. */
  finish(text = "tool output", ok = true, images?: ChatImage[]): void {
    this.queue.shift()!({ ok, text, ...(images ? { images } : {}) });
  }
  /** Resolves one specific outstanding call, oldest-first indexed. */
  finishAt(index: number, text = "tool output", ok = true): void {
    const [resolve] = this.queue.splice(index, 1);
    resolve({ ok, text });
  }
}

// ---- harness ---------------------------------------------------------------

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-chat-"));
  for (const key of Object.keys(stateValues)) delete stateValues[key];
  managedKeys.clear();
  changeListeners.clear();
});

afterEach(async () => {
  await settle();
  electronStub.reset();
  fs.rmSync(dir, { recursive: true, force: true });
});

// Real timers, not fake ones: the service chains real promise turns (provider,
// MCP, disk flushes) rather than anything vitest's fake-timer clock advances.
// The default tick count is deliberately generous — a CI runner under
// contention can stall the process for tens of milliseconds between event
// loop turns, and each tick only needs to be *reached*, not fully used, so a
// bigger budget costs wall-clock, not CPU, when the work finishes early.
const settle = async (ticks = 40) => {
  for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
};

/** switchTo() (newChat/selectConversation/deleteConversation) awaits a real
 *  flush (fsync + rename) of the outgoing conversation before it sends the new
 *  state — under CI disk contention that can outrun settle()'s fixed tick
 *  budget (this is the same race the "switching conversations while a prompt
 *  is open" case below already works around), so poll for the state actually
 *  changing rather than assuming a fixed number of ticks is always enough. */
async function settleAfterSwitch(check: () => void): Promise<void> {
  await vi.waitFor(check, { timeout: 4000, interval: 10 });
}

function makeService(currentFiles?: () => any, extra: Record<string, unknown> = {}) {
  const provider = new FakeProvider();
  const mcp = new FakeMcp();
  const { contents, messages } = fakeWebContents<ChatToWebview>();
  const hub = {
    ensureStarted: () => mcp,
    manager: () => mcp,
    retryKratos: vi.fn(async (_install?: boolean) => {}),
    restartServer: vi.fn(async (_key: string) => {}),
    statuses: () => [],
    onStatus: () => undefined,
    offStatus: () => undefined,
    dispose: () => undefined,
  };
  const service: Service = new ChatService({
    hub: hub as never,
    chatsDir: dir,
    currentFiles: currentFiles ?? (() => ({ cad: [], mesh: [] })),
    openSettings: () => undefined,
    onHide: () => undefined,
    provider: () => provider as never,
    ...extra,
  });
  service.attach(contents as unknown as WebContents);
  const post = (payload: unknown) => electronStub.post("chat:toHost", contents, payload);
  return { service, provider, mcp, messages, post, hub };
}

const lastState = (messages: ChatToWebview[]) =>
  [...messages].reverse().find((m): m is Extract<ChatToWebview, { type: "state" }> => m.type === "state")!;

const stored = (id: string) => new TranscriptStore(dir).load(id);
const listed = () => new TranscriptStore(dir).list().conversations;

/** Sends a message and lets the loop reach the provider. */
async function send(post: (p: unknown) => void, text: string) {
  post({ type: "send", text });
  await settle(4);
}

// ---- cases -----------------------------------------------------------------

describe("Kratos recovery IPC", () => {
  it("accepts only fixed recovery actions from the attached renderer", async () => {
    const { service, post, hub } = makeService();
    post(null);
    post({ type: "installKratosRuntime", command: "untrusted", url: "https://untrusted.invalid" });
    post({ type: "retryKratos" });
    post({ type: "runInstaller", command: "untrusted" });
    const stranger = fakeWebContents<ChatToWebview>().contents;
    electronStub.post("chat:toHost", stranger, { type: "installKratosRuntime" });
    expect(hub.retryKratos.mock.calls).toEqual([[true], []]);
    service.flushSync();
  });
});

describe("per-turn tool snapshot", () => {
  it("keeps tools and system stable through server startup and a context retry, refreshing next turn", async () => {
    const { service, provider, mcp, post } = makeService();
    const inspect: ToolDef = { name: "cad__inspect", inputSchema: { type: "object" } };
    const mesh: ToolDef = { name: "mesh__mesh_info", inputSchema: { type: "object" } };
    mcp.availableTools = [inspect];
    post({ type: "chatReady" });
    await send(post, "inspect the model");
    expect(provider.requests[0].tools).toEqual([inspect]);

    // Another server connects while the first provider request is in flight.
    mcp.availableTools.push(mesh);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("inspecting", { id: "t1", name: inspect.name, argsJson: "{}" });
    await settle(4);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("inspection result");
    await settle(4);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.fail(new ProviderError("context", "prompt too long"));
    await settle(6);
    expect(provider.requests).toHaveLength(3);
    for (const request of provider.requests) {
      expect(request.tools).toEqual([inspect]);
      expect(request.system).toBe(provider.requests[0].system);
    }
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();

    await send(post, "inspect the mesh too");
    expect(provider.requests[3].tools).toEqual([inspect, mesh]);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done again");
    await settle();
    service.flushSync();
  });

  it("starts immediately with no ready tools and discovers them on the next turn", async () => {
    const { service, provider, mcp, post } = makeService();
    await send(post, "hello");
    expect(provider.requests[0].tools).toEqual([]);
    mcp.availableTools = [{ name: "cad__inspect", inputSchema: { type: "object" } }];
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("hello");
    await settle();
    await send(post, "inspect");
    expect(provider.requests[1].tools).toEqual(mcp.availableTools);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    service.flushSync();
  });
});

describe("ChatService conversations", () => {
  it("persists a finished turn and replays it in a new process", async () => {
    const first = makeService();
    first.post({ type: "chatReady" });
    await send(first.post, "mesh the bracket");
    await vi.waitFor(() => expect(first.provider.waiting).toBe(true));
    first.provider.finish("meshed it");
    await settle();
    first.service.flushSync();

    const id = lastState(first.messages).conversationId;
    expect(stored(id)?.entries).toMatchObject([
      { kind: "user", text: "mesh the bracket" },
      { kind: "assistant", text: "meshed it" },
    ]);

    // A second service over the same directory is the relaunch.
    const second = makeService();
    second.post({ type: "chatReady" });
    const state = lastState(second.messages);
    expect(state.conversationId).toBe(id);
    expect(state.conversationTitle).toBe("mesh the bracket");
    expect(state.entries).toMatchObject([
      { kind: "user", text: "mesh the bracket" },
      { kind: "assistant", text: "meshed it" },
    ]);
    expect(state.conversations.map((c) => c.id)).toEqual([id]);
  });

  it("stores a tool result in full while the renderer only sees a preview", async () => {
    const { post, provider, mcp, messages, service } = makeService();
    const big = "q".repeat(PREVIEW_CHARS + 3_000);
    post({ type: "chatReady" });
    await send(post, "inspect it");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("checking", { id: "t1", name: "mesh__mesh_info", argsJson: '{"path":"/a.mdpa"}' });
    await settle(4);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish(big);
    await settle(4);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("all good");
    await settle();
    service.flushSync();

    const id = lastState(messages).conversationId;
    const entries = stored(id)!.entries;
    expect(entries[2]).toEqual({ kind: "toolCall", callId: "t1", server: "mesh", tool: "mesh_info", argsJson: '{"path":"/a.mdpa"}' });
    expect(entries[3]).toEqual({ kind: "toolResult", callId: "t1", ok: true, text: big });

    const wire = messages.find((m) => m.type === "entry" && m.entry.kind === "toolResult");
    expect(wire && wire.type === "entry" && wire.entry.kind === "toolResult" && wire.entry.preview.length).toBeLessThan(big.length);
  });

  it("New archives the current conversation instead of destroying it", async () => {
    const { post, provider, messages, service } = makeService();
    post({ type: "chatReady" });
    await send(post, "first conversation");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    const firstId = lastState(messages).conversationId;

    post({ type: "newChat" });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(firstId));
    const state = lastState(messages);
    expect(state.conversationId).not.toBe(firstId);
    expect(state.entries).toEqual([]);
    service.flushSync();

    // The old one is still on disk, still listed, still complete.
    expect(stored(firstId)?.entries).toHaveLength(2);
    expect(listed().map((c) => c.id)).toEqual([firstId]);
  });

  it("New on an untouched conversation does not stack up empties", async () => {
    const { post, messages } = makeService();
    post({ type: "chatReady" });
    const before = lastState(messages).conversationId;
    post({ type: "newChat" });
    await settle();
    expect(lastState(messages).conversationId).toBe(before);
    expect(listed()).toEqual([]);
  });

  it("titles a conversation from its first user message", async () => {
    const { post, provider, messages } = makeService();
    post({ type: "chatReady" });
    await send(post, "remesh the bracket\nand export it");
    const named = messages.find((m) => m.type === "conversations");
    expect(named && named.type === "conversations" && named.conversations[0].title).toBe("remesh the bracket");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("ok");
    await settle();
  });

  it("switching mid-turn aborts it and records the partial text in the conversation it started in", async () => {
    const { post, provider, messages, service } = makeService();
    post({ type: "chatReady" });
    await send(post, "long job");
    provider.emit("working on ");
    provider.emit("it");
    const firstId = lastState(messages).conversationId;

    post({ type: "newChat" });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(firstId));
    service.flushSync();

    const state = lastState(messages);
    expect(state.conversationId).not.toBe(firstId);
    expect(state.entries).toEqual([]); // the new conversation, not the interrupted one
    expect(state.busy).toBe(false);

    expect(stored(firstId)?.entries).toEqual([
      { kind: "user", text: "long job" },
      { kind: "assistant", text: "working on it", stopped: true },
    ]);
  });

  it("nothing from the aborted turn paints after the switch", async () => {
    const { post, provider, messages } = makeService();
    post({ type: "chatReady" });
    await send(post, "long job");
    provider.emit("half a thought");
    const firstId = lastState(messages).conversationId;

    post({ type: "newChat" });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(firstId));

    const stateIndex = messages.lastIndexOf(lastState(messages));
    const after = messages.slice(stateIndex + 1);
    expect(after.filter((m) => m.type === "entry" || m.type === "assistantDone" || m.type === "assistantDelta")).toEqual([]);
  });

  it("does not retro-flag a finished turn when the abort lands on a later one", async () => {
    const { post, provider, mcp, messages, service } = makeService();
    post({ type: "chatReady" });
    await send(post, "two turns");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("first turn, complete", { id: "t1", name: "cad__inspect", argsJson: "{}" });
    await settle(4);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("inspected");
    await settle(4);
    expect(provider.waiting).toBe(true); // iteration 2 is under way
    provider.emit("second turn, interr");

    post({ type: "stop" });
    await settle();
    service.flushSync();

    const entries = stored(lastState(messages).conversationId)!.entries;
    expect(entries[1]).toMatchObject({ kind: "assistant", text: "first turn, complete" });
    expect(entries[4]).toEqual({ kind: "assistant", text: "second turn, interr", stopped: true });
  });

  it("deleting the active conversation mid-turn aborts it and lands on a fresh one", async () => {
    const { post, provider, messages, service } = makeService();
    post({ type: "chatReady" });
    await send(post, "doomed");
    provider.emit("half");
    const doomed = lastState(messages).conversationId;

    post({ type: "deleteConversation", id: doomed });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(doomed));
    service.flushSync();

    expect(fs.existsSync(path.join(dir, `${doomed}.json`))).toBe(false);
    expect(listed()).toEqual([]);
    const state = lastState(messages);
    expect(state.conversationId).not.toBe(doomed);
    expect(state.entries).toEqual([]);
    expect(state.busy).toBe(false);
  });

  it("deleting a background conversation leaves the running turn alone", async () => {
    const { post, provider, messages, service } = makeService();
    post({ type: "chatReady" });
    await send(post, "old one");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    const oldId = lastState(messages).conversationId;

    post({ type: "newChat" });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(oldId));
    await send(post, "current one");
    provider.emit("still going");
    const currentId = lastState(messages).conversationId;

    post({ type: "deleteConversation", id: oldId });
    await settle();

    // The turn survived the deletion and can still finish.
    expect(provider.waiting).toBe(true);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("finished after the delete");
    await settle();
    service.flushSync();

    expect(fs.existsSync(path.join(dir, `${oldId}.json`))).toBe(false);
    expect(stored(currentId)?.entries).toMatchObject([
      { kind: "user", text: "current one" },
      { kind: "assistant", text: "finished after the delete" },
    ]);
  });

  it("selects a stored conversation and replays exactly its transcript", async () => {
    const { post, provider, messages, service } = makeService();
    post({ type: "chatReady" });
    await send(post, "alpha");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("answer to alpha");
    await settle();
    const alpha = lastState(messages).conversationId;

    post({ type: "newChat" });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(alpha));
    await send(post, "beta");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("answer to beta");
    await settle();
    const beta = lastState(messages).conversationId;

    post({ type: "selectConversation", id: alpha });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).toBe(alpha));
    expect(lastState(messages).entries).toMatchObject([
      { kind: "user", text: "alpha" },
      { kind: "assistant", text: "answer to alpha" },
    ]);

    post({ type: "selectConversation", id: beta });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).toBe(beta));
    expect(lastState(messages).conversationTitle).toBe("beta");
    service.flushSync();
  });

  it("renames a conversation in the index and in the header", async () => {
    const { post, provider, messages, service } = makeService();
    post({ type: "chatReady" });
    await send(post, "original");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("ok");
    await settle();
    const id = lastState(messages).conversationId;

    post({ type: "renameConversation", id, title: "  bracket   study  " });
    await settle();
    service.flushSync();

    expect(lastState(messages).conversationTitle).toBe("bracket study");
    expect(listed()[0].title).toBe("bracket study");
    expect(stored(id)?.title).toBe("bracket study");
  });

  it("flushSync during a turn records the interruption and lands it synchronously", async () => {
    const { post, provider, messages, service } = makeService();
    post({ type: "chatReady" });
    await send(post, "quitting mid-turn");
    provider.emit("partial answer");
    const id = lastState(messages).conversationId;

    service.flushSync(); // will-quit cannot await

    expect(stored(id)?.entries).toEqual([
      { kind: "user", text: "quitting mid-turn" },
      { kind: "assistant", text: "partial answer", stopped: true },
    ]);
    post({ type: "stop" });
    await settle();
  });
});

describe("workspace context suffix", () => {
  /** The suffix rides the newest user entry; the system prompt must stay
   *  byte-stable for prompt caching, so nothing here may reach it. */
  const suffixOf = (provider: { lastEntries: any[] }): string => {
    const last = [...provider.lastEntries].reverse().find((e) => e.kind === "user");
    return String(last?.text ?? "");
  };

  it("lists open tabs and marks the focused one", async () => {
    const { provider, post } = makeService(() => ({
      cad: ["/tmp/bull.stp", "/tmp/other.stp"],
      mesh: [],
      activeCad: "/tmp/bull.stp",
      projectRoot: "/tmp/project",
    }));
    post({ type: "send", text: "hello" });
    await settle();
    const text = suffixOf(provider);
    expect(text).toContain("Project root: /tmp/project");
    expect(text).toContain("/tmp/bull.stp (focused)");
    expect(text).toContain("/tmp/other.stp");
  });

  it("carries the active study's next step in the suffix, never the system prompt", async () => {
    const withStep = makeService(() => ({
      cad: [], mesh: [],
      nextStep: { studyId: "s1", name: "Beam", step: "mesh", tool: "app__study_attach_mesh" },
    }));
    withStep.post({ type: "send", text: "hello" });
    await settle();
    const text = suffixOf(withStep.provider);
    expect(text).toContain("Active study next step:");
    expect(text).toContain('"studyId":"s1"');
    expect(text).toContain('"step":"mesh"');
    expect(text).toContain('"tool":"app__study_attach_mesh"');
    const without = makeService();
    without.post({ type: "send", text: "hello" });
    await settle();
    expect(suffixOf(without.provider)).not.toContain("Active study next step");
    expect(withStep.provider.requests[0].system).toBe(without.provider.requests[0].system);
    expect(withStep.provider.requests[0].system).not.toContain("s1");
  });

  it("marks a cloud-backed path and warns that it is not stable", async () => {
    const staged = "/home/u/.config/kkss/cloud-cache/dropbox/ab/bull.stp";
    const { provider, post } = makeService(() => ({
      cad: [staged],
      mesh: [],
      activeCad: staged,
      cloud: { [staged]: { provider: "Dropbox", name: "bull.stp", folder: "/KKSS" } },
    }));
    post({ type: "send", text: "hello" });
    await settle();
    const text = suffixOf(provider);
    expect(text).toContain("(focused, Dropbox staging copy)");
    expect(text).toContain("not stable across sessions");
  });

  it("says nothing about staging when no document is cloud-backed", async () => {
    const { provider, post } = makeService(() => ({ cad: ["/tmp/bull.stp"], mesh: [], cloud: {} }));
    post({ type: "send", text: "hello" });
    await settle();
    const text = suffixOf(provider);
    expect(text).toContain("/tmp/bull.stp");
    expect(text).not.toContain("staging copy");
  });
});

describe("tool-call approval", () => {
  const READ = { id: "t1", name: "cad__inspect", argsJson: "{}" };
  const WRITE = { id: "t1", name: "mesh__mesh_transform", argsJson: '{"path":"/a.mdpa"}' };
  const UNKNOWN = { id: "t1", name: "kratos__not_in_the_pinned_server", argsJson: "{}" };

  const requests = (messages: ChatToWebview[]) =>
    messages.filter((m): m is Extract<ChatToWebview, { type: "approvalRequest" }> => m.type === "approvalRequest");

  /** Drives a turn to the point of the first tool call. `chatReady` first, so
   *  a `state` message exists for the conversation-id lookups below. */
  const upToTool = async (
    tool: ToolReq | ToolReq[],
    post: ReturnType<typeof makeService>["post"],
    provider: FakeProvider
  ) => {
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("working", tool);
    // Long enough for a write tool's earlier file contents to be kept first.
    await settle();
  };

  it("offers to undo the files a turn wrote, and restores them", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "undo-chat-"));
    const model = path.join(dir, "a.step"), parts = `${model}.parts.json`;
    fs.writeFileSync(parts, "before");
    const { provider, mcp, messages, post } = makeService();
    await upToTool({ id: "w1", name: "cad__set_part", argsJson: JSON.stringify({ path: model }) }, post, provider);
    post({ type: "approveTool", callId: "w1", decision: "allow" });
    // The write tool is only called once the earlier contents are kept.
    await vi.waitFor(() => expect(mcp.waiting).toBe(true), { timeout: 5000 });
    fs.writeFileSync(parts, "after");
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("ok");
    await vi.waitFor(() => expect(provider.turns).toBe(2), { timeout: 5000 });
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    const last = () => messages.filter((m: any) => m.type === "turnChanges").at(-1) as any;
    await vi.waitFor(() => expect(last()?.changes).toBeTruthy(), { timeout: 5000 });
    expect(last().changes).toMatchObject({ state: "undo", files: [parts] });
    post({ type: "undoTurn" });
    await vi.waitFor(() => expect(last().changes.state).toBe("redo"), { timeout: 5000 });
    expect(fs.readFileSync(parts, "utf8")).toBe("before");
  });

  it("asks once more when a reply loops in its own words, then stops", async () => {
    const { service, provider, messages, post } = makeService();
    const loop = "I will check the boundary conditions of this case once more now. ".repeat(80);
    post({ type: "chatReady" });
    await settle();
    post({ type: "send", text: "hello" });
    await settle();
    provider.emit(loop);
    await settle();
    expect(provider.turns).toBe(2);
    expect(provider.lastEntries.at(-1).text).toContain("repeated the same text");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("A short answer.");
    await settle();
    service.flushSync();
    expect(stored(lastState(messages).conversationId)!.entries.at(-1)).toMatchObject({ kind: "assistant", text: expect.stringContaining("cut off and asked again") });
    expect(stored(lastState(messages).conversationId)!.entries).toHaveLength(2);

    post({ type: "send", text: "again" });
    await settle();
    provider.emit(loop);
    await settle();
    provider.emit(loop);
    await settle();
    expect(provider.turns).toBe(4);
    service.flushSync();
    expect(stored(lastState(messages).conversationId)!.entries.at(-1)).toMatchObject({ kind: "error", errorKind: "repeat" });
  });

  it("stops a turn at the third identical call and result, and Continue anyway carries on", async () => {
    const { service, provider, mcp, messages, post } = makeService();
    await upToTool(READ, post, provider);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("same");
    await settle();
    for (let i = 2; i <= 3; i++) {
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("again", { ...READ, id: `t${i}` });
      await settle();
      await vi.waitFor(() => expect(mcp.waiting).toBe(true));
      mcp.finish("same");
      await settle();
    }
    expect(mcp.calls).toHaveLength(3);
    expect(provider.waiting).toBe(false);
    service.flushSync();
    const last = stored(lastState(messages).conversationId)!.entries.at(-1)!;
    expect(last).toMatchObject({ kind: "error", errorKind: "repeat" });

    post({ type: "continueRepeat" });
    await settle();
    for (let i = 4; i <= 7; i++) {
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("again", { ...READ, id: `t${i}` });
      await settle();
      await vi.waitFor(() => expect(mcp.waiting).toBe(true));
      mcp.finish("same");
      await settle();
    }
    expect(mcp.calls).toHaveLength(7);
    expect(provider.waiting).toBe(true);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
  });

  it("runs a read-only tool without asking", async () => {
    const { provider, mcp, messages, post } = makeService();
    await upToTool(READ, post, provider);
    expect(requests(messages)).toHaveLength(0);
    expect(mcp.calls).toEqual(["cad__inspect"]);
  });

  it("asks before a write tool, and a denied call never reaches the MCP layer", async () => {
    const { provider, mcp, messages, post } = makeService();
    await upToTool(WRITE, post, provider);

    const asked = requests(messages);
    expect(asked).toHaveLength(1);
    expect(asked[0].pending).toMatchObject({ callId: "t1", server: "mesh", tool: "mesh_transform", access: "write" });
    // The arguments must reach the prompt — approving something you cannot read
    // is not approval.
    expect(asked[0].pending.argsJson).toBe('{"path":"/a.mdpa"}');
    expect(mcp.calls).toEqual([]);

    post({ type: "approveTool", callId: "t1", decision: "deny" });
    await settle();
    // The whole point: the tool never ran.
    expect(mcp.calls).toEqual([]);
  });

  it("reports a denial back to the model instead of dropping the call", async () => {
    const { service, provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    post({ type: "approveTool", callId: "t1", decision: "deny" });
    await settle();
    // Entry writes are debounced; flushSync lands them, as the tool-result
    // case above already does.
    service.flushSync();

    const entries = stored(lastState(messages).conversationId)!.entries;
    const call = entries.find((e) => e.kind === "toolCall")!;
    const result = entries.find((e) => e.kind === "toolResult")!;
    expect(call).toMatchObject({ callId: "t1", approval: "denied" });
    // Without a result, transcript.ts drops the call and the model re-emits it.
    expect(result).toMatchObject({ callId: "t1", ok: false });
    expect((result as { text: string }).text).toMatch(/Denied by the user/);

    // ...and it is genuinely in the next request the provider receives.
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("I'll explain instead.");
    await settle();
    expect(JSON.stringify(provider.lastEntries)).toContain("Denied by the user");
  });

  it("runs the tool when approved, and records the decision", async () => {
    const { service, mcp, provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    post({ type: "approveTool", callId: "t1", decision: "allow" });
    await settle();
    expect(mcp.calls).toEqual(["mesh__mesh_transform"]);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("transformed");
    await settle();
    service.flushSync();
    const call = stored(lastState(messages).conversationId)!.entries.find((e) => e.kind === "toolCall");
    expect(call).toMatchObject({ approval: "allowed" });
  });

  it("always-allow suppresses the next prompt for that tool but not another", async () => {
    const { mcp, provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    post({ type: "approveTool", callId: "t1", decision: "allowAlways" });
    await settle();
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("done");
    await settle();

    // Same tool again: runs straight through.
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("again", { ...WRITE, id: "t2" });
    await settle();
    expect(requests(messages)).toHaveLength(1);
    expect(mcp.calls).toEqual(["mesh__mesh_transform", "mesh__mesh_transform"]);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("done");
    await settle();

    // A different write tool is still gated — the grant is per tool, not a
    // blanket "this conversation is trusted".
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("now export", { id: "t3", name: "mesh__mesh_convert", argsJson: "{}" });
    await settle();
    expect(requests(messages)).toHaveLength(2);
    expect(mcp.calls).toHaveLength(2);
  });

  describe("project-folder grant", () => {
    const withRoot = (root: string | undefined) => makeService(() => ({ cad: [], mesh: [], projectRoot: root }));
    const scopedWrite = (id: string, file: string) => ({ id, name: "mesh__mesh_transform", argsJson: JSON.stringify({ path: file }) });
    let root: string;
    beforeEach(() => {
      root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kkss-scope-")));
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it("offers the grant only for an in-root call, and later in-root writes run unasked", async () => {
      const { mcp, provider, messages, post } = withRoot(root);
      await upToTool(scopedWrite("t1", path.join(root, "a.mdpa")), post, provider);
      expect(requests(messages)[0].pending).toMatchObject({ scopable: true, scopeRoot: root });
      post({ type: "approveTool", callId: "t1", decision: "allowScoped" });
      await settle();
      await vi.waitFor(() => expect(mcp.waiting).toBe(true));
      mcp.finish("done");
      await settle();

      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("again", scopedWrite("t2", path.join(root, "sub", "b.mdpa")));
      await settle();
      expect(requests(messages)).toHaveLength(1); // not asked again
      expect(mcp.calls).toEqual(["mesh__mesh_transform", "mesh__mesh_transform"]);
      await vi.waitFor(() => expect(mcp.waiting).toBe(true));
      mcp.finish("done");
      await settle();

      // Outside the folder: the same tool asks again, and does not offer the grant.
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("elsewhere", scopedWrite("t3", path.join(os.tmpdir(), "elsewhere.mdpa")));
      await settle();
      expect(requests(messages)).toHaveLength(2);
      expect(requests(messages)[1].pending.scopable).toBeUndefined();
      expect(mcp.calls).toHaveLength(2);
    });

    it("does not offer the grant without an explicit project folder", async () => {
      const { messages, provider, post } = withRoot(undefined);
      await upToTool(scopedWrite("t1", path.join(root, "a.mdpa")), post, provider);
      expect(requests(messages)[0].pending.scopable).toBeUndefined();
    });

    it("degrades a scoped decision on an unscopable call to a one-off allow", async () => {
      const { mcp, provider, messages, post } = withRoot(root);
      // Relative path: cannot be checked, so the button was never offered.
      await upToTool({ id: "t1", name: "mesh__mesh_transform", argsJson: '{"path":"a.mdpa"}' }, post, provider);
      expect(requests(messages)[0].pending.scopable).toBeUndefined();
      post({ type: "approveTool", callId: "t1", decision: "allowScoped" });
      await settle();
      await vi.waitFor(() => expect(mcp.waiting).toBe(true));
      mcp.finish("done");
      await settle();
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("again", scopedWrite("t2", path.join(root, "b.mdpa")));
      await settle();
      expect(requests(messages)).toHaveLength(2); // no grant was recorded
    });
  });

  it("asks about a tool it has no policy for", async () => {
    // A tool the pinned kratos-mcp-server (or a newer one) advertises that the
    // table was never reviewed against.
    const { provider, mcp, messages, post } = makeService();
    await upToTool(UNKNOWN, post, provider);
    expect(requests(messages)[0].pending.access).toBe("unknown");
    expect(mcp.calls).toEqual([]);
  });

  it("gates each call of a batch independently", async () => {
    const { mcp, provider, messages, post } = makeService();
    await upToTool([WRITE, { id: "t2", name: "cad__inspect", argsJson: "{}" }], post, provider);
    expect(requests(messages)).toHaveLength(1);
    post({ type: "approveTool", callId: "t1", decision: "deny" });
    await settle();
    // The denial does not poison the read-only call that followed it.
    expect(mcp.calls).toEqual(["cad__inspect"]);
  });

  it("Stop while a prompt is open unwinds the turn and leaves the service usable", async () => {
    const { mcp, provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    post({ type: "stop" });
    await settle();

    expect(mcp.calls).toEqual([]);
    expect(messages.filter((m) => m.type === "busy" && !m.busy)).not.toHaveLength(0);
    // Not wedged: a fresh turn still starts.
    post({ type: "send", text: "again" });
    await settle();
    expect(provider.waiting).toBe(true);
  });

  it("switching conversations while a prompt is open does not deadlock", async () => {
    // The canary. settleTurn() AWAITS the turn, so an approval promise that
    // never settles hangs this test (and the app's New/Select/Delete) rather
    // than failing it — hence the explicit timeout.
    const { provider, mcp, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    const before = lastState(messages).conversationId;
    post({ type: "newChat" });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(before));
    expect(mcp.calls).toEqual([]);
  }, 5000);

  it("deleting the active conversation while a prompt is open unwinds it", async () => {
    const { mcp, provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    const id = lastState(messages).conversationId;
    post({ type: "deleteConversation", id });
    await settle();
    expect(stored(id)).toBeUndefined();
    expect(mcp.calls).toEqual([]);
  }, 5000);

  it("flushSync while a prompt is open denies it and records the interruption", async () => {
    const { service, provider, mcp, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    service.flushSync();
    await settle();
    expect(mcp.calls).toEqual([]);
    const entries = stored(lastState(messages).conversationId)!.entries;
    expect(entries[entries.length - 1]).toMatchObject({ kind: "assistant", stopped: true });
  }, 5000);

  it("ignores a decision that arrives after the turn was aborted", async () => {
    const { mcp, provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    post({ type: "stop" });
    await settle();
    const seen = messages.length;
    post({ type: "approveTool", callId: "t1", decision: "allow" });
    await settle();
    expect(mcp.calls).toEqual([]);
    expect(messages).toHaveLength(seen);
  });

  it("ignores a decision for a call that is not the one waiting", async () => {
    const { mcp, provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    post({ type: "approveTool", callId: "some-other-call", decision: "allow" });
    await settle();
    // Still waiting on the real one.
    expect(mcp.calls).toEqual([]);
    post({ type: "approveTool", callId: "t1", decision: "allow" });
    await settle();
    expect(mcp.calls).toEqual(["mesh__mesh_transform"]);
  });

  it("replays a pending prompt on chatReady, so a reload resumes the turn", async () => {
    const { provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    post({ type: "chatReady" });
    await settle();
    expect(lastState(messages).pendingApproval).toMatchObject({ callId: "t1", tool: "mesh_transform" });
  });

  it("runs a write tool unprompted when approval is turned off", async () => {
    stateValues.llmToolApproval = "never";
    const { mcp, provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    expect(requests(messages)).toHaveLength(0);
    expect(mcp.calls).toEqual(["mesh__mesh_transform"]);
  });

  it("asks about a read-only tool in askAlways", async () => {
    stateValues.llmToolApproval = "askAlways";
    const { mcp, provider, messages, post } = makeService();
    await upToTool(READ, post, provider);
    expect(requests(messages)).toHaveLength(1);
    expect(mcp.calls).toEqual([]);
  });

  it("falls back to the default for a nonsense stored mode", async () => {
    stateValues.llmToolApproval = "off";
    const { mcp, provider, messages, post } = makeService();
    await upToTool(WRITE, post, provider);
    // Degrades to askOnWrite, never to "never".
    expect(requests(messages)).toHaveLength(1);
    expect(mcp.calls).toEqual([]);
  });
});

describe("tool-result images", () => {
  const SNAP = { id: "t1", name: "cad__render_snapshot", argsJson: "{}" };
  const IMAGES: ChatImage[] = [
    { mimeType: "image/png", dataBase64: "AAAA" },
    { mimeType: "image/png", dataBase64: "BBBB" },
  ];

  const imageMsgs = (messages: ChatToWebview[]) =>
    messages.filter((m): m is Extract<ChatToWebview, { type: "toolImages" }> => m.type === "toolImages");

  const upToResult = async (post: ReturnType<typeof makeService>["post"], provider: FakeProvider, mcp: FakeMcp) => {
    post({ type: "chatReady" });
    await send(post, "render it");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("looking", SNAP);
    await settle(4);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("rendered", true, IMAGES);
    await settle(4);
  };

  it("paints a live result's images and expands the chip", async () => {
    const { provider, mcp, messages, post } = makeService();
    await upToResult(post, provider, mcp);
    const painted = imageMsgs(messages);
    expect(painted).toHaveLength(1);
    expect(painted[0]).toMatchObject({ callId: "t1", live: true });
    expect(painted[0].images).toEqual(IMAGES);
  });

  it("keeps images out of the stored transcript entirely", async () => {
    const { service, provider, mcp, messages, post } = makeService();
    await upToResult(post, provider, mcp);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    service.flushSync();
    const entries = stored(lastState(messages).conversationId)!.entries;
    const result = entries.find((e) => e.kind === "toolResult")!;
    // The model was given the text, and only the text; the picture is UI.
    expect(result).toEqual({ kind: "toolResult", callId: "t1", ok: true, text: "rendered" });
  });

  it("replays images after a reload, collapsed rather than expanded", async () => {
    const { provider, mcp, messages, post } = makeService();
    await upToResult(post, provider, mcp);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    messages.length = 0;
    post({ type: "chatReady" });
    await settle();
    const replayed = imageMsgs(messages);
    expect(replayed).toHaveLength(1);
    expect(replayed[0]).toMatchObject({ callId: "t1", live: false });
    // After the transcript, so the chip it attaches to already exists.
    expect(messages.findIndex((m) => m.type === "state")).toBeLessThan(messages.indexOf(replayed[0]));
  });

  it("forgets them when the conversation changes", async () => {
    const { provider, mcp, messages, post } = makeService();
    await upToResult(post, provider, mcp);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    const before = lastState(messages).conversationId;
    post({ type: "newChat" });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(before));
    messages.length = 0;
    post({ type: "chatReady" });
    await settle();
    expect(imageMsgs(messages)).toHaveLength(0);
  });

  it("evicts oldest-first once the budget is exceeded", () => {
    const image = (bytes: number): ChatImage[] => [{ mimeType: "image/png", dataBase64: "A".repeat(bytes) }];
    const map = new Map([
      ["oldest", image(60)],
      ["middle", image(60)],
      ["newest", image(60)],
    ]);
    evictImages(map, 150);
    expect([...map.keys()]).toEqual(["middle", "newest"]);
  });

  it("leaves a map that is already within budget alone", () => {
    const map = new Map([["a", [{ mimeType: "image/png", dataBase64: "AAAA" }]]]);
    evictImages(map, 1000);
    expect([...map.keys()]).toEqual(["a"]);
  });
});

describe("dry-run validation", () => {
  const DRY = { id: "t1", name: "cad__apply_edit_ops", argsJson: '{"path":"/a.stp","ops":[]}' };
  const PLAIN = { id: "t1", name: "mesh__mesh_transform", argsJson: '{"path":"/a.mdpa"}' };

  const reports = (messages: ChatToWebview[]) =>
    messages.filter((m): m is Extract<ChatToWebview, { type: "dryRunResult" }> => m.type === "dryRunResult");

  const upToPrompt = async (
    tool: ToolReq,
    post: ReturnType<typeof makeService>["post"],
    provider: FakeProvider
  ) => {
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("working", tool);
    // Long enough for a write tool's earlier file contents to be kept first.
    await settle();
  };

  const asked = (messages: ChatToWebview[]) =>
    messages.filter((m): m is Extract<ChatToWebview, { type: "approvalRequest" }> => m.type === "approvalRequest");

  it("offers validation only for a tool that declares the parameter", async () => {
    const dry = makeService();
    await upToPrompt(DRY, dry.post, dry.provider);
    expect(asked(dry.messages)[0].pending).toMatchObject({ dryRunnable: true });

    const plain = makeService();
    await upToPrompt(PLAIN, plain.post, plain.provider);
    expect(asked(plain.messages)[0].pending).toMatchObject({ dryRunnable: false });
  });

  it("runs the call with dryRun set, then still runs it unmodified on approval", async () => {
    const { provider, mcp, messages, post } = makeService();
    await upToPrompt(DRY, post, provider);

    post({ type: "dryRunTool", callId: "t1" });
    await settle();
    expect(mcp.requests).toEqual([{ name: "cad__apply_edit_ops", argsJson: '{"path":"/a.stp","ops":[],"dryRun":true}' }]);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("2 ops accepted");
    await settle();
    expect(reports(messages)).toMatchObject([{ callId: "t1", ok: true, text: "2 ops accepted" }]);

    // The gate is still open — validating is not deciding.
    post({ type: "chatReady" });
    await settle();
    expect(lastState(messages).pendingApproval).toMatchObject({ callId: "t1" });

    post({ type: "approveTool", callId: "t1", decision: "allow" });
    await settle();
    // The real call carries the arguments the user approved, not the rewrite.
    expect(mcp.requests[1]).toEqual({ name: "cad__apply_edit_ops", argsJson: '{"path":"/a.stp","ops":[]}' });
  });

  it("never lets the report reach the transcript or the model", async () => {
    const { service, provider, mcp, messages, post } = makeService();
    await upToPrompt(DRY, post, provider);
    post({ type: "dryRunTool", callId: "t1" });
    await settle();
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("would apply 2 ops");
    await settle();
    post({ type: "approveTool", callId: "t1", decision: "allow" });
    await settle();
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("applied");
    await settle();
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    service.flushSync();

    const entries = stored(lastState(messages).conversationId)!.entries;
    const results = entries.filter((e) => e.kind === "toolResult");
    // Exactly one result for exactly one call: the model is never handed a
    // result for a call that did not happen.
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ text: "applied" });
    expect(JSON.stringify(entries)).not.toContain("would apply 2 ops");
  });

  it("replays a completed report with the prompt, so a reload keeps it", async () => {
    const { provider, mcp, messages, post } = makeService();
    await upToPrompt(DRY, post, provider);
    post({ type: "dryRunTool", callId: "t1" });
    await settle();
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("1 op rejected", false);
    await settle();
    post({ type: "chatReady" });
    await settle();
    expect(lastState(messages).pendingApproval).toMatchObject({
      callId: "t1",
      dryRunPreview: { ok: false, text: "1 op rejected" },
    });
  });

  it("drops a report that lands after the turn was stopped", async () => {
    const { provider, mcp, messages, post } = makeService();
    await upToPrompt(DRY, post, provider);
    post({ type: "dryRunTool", callId: "t1" });
    await settle();
    post({ type: "stop" });
    await settle();
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("too late");
    await settle();
    expect(reports(messages)).toHaveLength(0);
  });

  it("drops a report after the conversation it belonged to was deleted", async () => {
    const { provider, mcp, messages, post } = makeService();
    await upToPrompt(DRY, post, provider);
    const id = lastState(messages).conversationId;
    post({ type: "dryRunTool", callId: "t1" });
    await settle();
    post({ type: "deleteConversation", id });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(id));
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("too late");
    await settle();
    expect(reports(messages)).toHaveLength(0);
  });

  it("ignores a second request while one is already running", async () => {
    const { provider, mcp, post } = makeService();
    await upToPrompt(DRY, post, provider);
    post({ type: "dryRunTool", callId: "t1" });
    post({ type: "dryRunTool", callId: "t1" });
    await settle();
    expect(mcp.inFlight).toBe(1);
  });

  it("ignores a request for a call that is not the one waiting", async () => {
    const { provider, mcp, post } = makeService();
    await upToPrompt(DRY, post, provider);
    post({ type: "dryRunTool", callId: "some-other-call" });
    await settle();
    expect(mcp.calls).toEqual([]);
  });

  it("ignores a request for a tool that cannot be dry-run", async () => {
    const { provider, mcp, post } = makeService();
    await upToPrompt(PLAIN, post, provider);
    post({ type: "dryRunTool", callId: "t1" });
    await settle();
    expect(mcp.calls).toEqual([]);
  });

  it("stays closable with a validation still in flight", async () => {
    const { service, provider, mcp, messages, post } = makeService();
    await upToPrompt(DRY, post, provider);
    post({ type: "dryRunTool", callId: "t1" });
    await settle();
    // will-quit cannot await: the gate must already have been settled by the
    // time this returns, dry run outstanding or not.
    service.flushSync();
    await settle();
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("too late");
    await settle();
    expect(reports(messages)).toHaveLength(0);
    const entries = stored(lastState(messages).conversationId)!.entries;
    expect(entries[entries.length - 1]).toMatchObject({ kind: "assistant", stopped: true });
  }, 5000);
});

describe("token, cost and context accounting", () => {
  const usage = (input: number, output: number, cacheRead = 0, cacheWrite = 0): FakeUsage => ({ input, output, cacheRead, cacheWrite });

  const usageMsgs = (messages: ChatToWebview[]) =>
    messages.filter((m): m is Extract<ChatToWebview, { type: "usage" }> => m.type === "usage");
  const latestUsage = (messages: ChatToWebview[]) => {
    const seen = usageMsgs(messages);
    return seen[seen.length - 1].usage;
  };

  it("reports nothing until a turn actually costs something", async () => {
    const { messages, post } = makeService();
    post({ type: "chatReady" });
    await settle();
    expect(lastState(messages).usage).toBeUndefined();
  });

  it("accumulates across the iterations of a single turn", async () => {
    // Every tool round trip is a separate billed request, so a turn that used
    // three iterations must report all three — not just the last.
    const { provider, mcp, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("calling", { id: "t1", name: "cad__inspect", argsJson: "{}" }, usage(100, 10));
    await settle(4);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("tool output");
    await settle(4);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(250, 20));
    await settle();

    const latest = latestUsage(messages);
    expect(latest).toMatchObject({ input: 350, output: 30 });
    // lastInput is the most recent request alone — the context question, not
    // the cost question.
    expect(latest.lastInput).toBe(250);
  });

  it("prices a known model and reports its context window", async () => {
    stateValues.llmModelAnthropic = "claude-opus-4-8";
    const { provider, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(1_000_000, 0));
    await settle();
    const latest = latestUsage(messages);
    expect(latest.contextWindow).toBe(1_000_000);
    expect(latest.costUsd).toBeCloseTo(5, 6);
    expect(latest.model).toBe("claude-opus-4-8");
  });

  it("reports tokens but no price or window for a model it has no figures for", async () => {
    // An Ollama or OpenRouter id: counts are real, a price would be invented.
    stateValues.llmProvider = "openai";
    stateValues.llmModelOpenai = "llama3.1:70b";
    const { provider, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(500, 50));
    await settle();
    const latest = latestUsage(messages);
    expect(latest).toMatchObject({ input: 500, output: 50 });
    expect(latest.costUsd).toBeUndefined();
    expect(latest.contextWindow).toBeUndefined();
  });

  it("prices an unlisted model from user-entered figures and says so", async () => {
    stateValues.llmProvider = "openai";
    stateValues.llmModelOpenai = "llama3.1:70b";
    stateValues.llmCustomInputPrice = 2;
    stateValues.llmCustomOutputPrice = 8;
    stateValues.llmCustomContextWindow = 128_000;
    const { provider, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(1_000_000, 500_000));
    await settle();
    const latest = latestUsage(messages);
    expect(latest.costUsd).toBeCloseTo(6, 6); // $2 in + $4 out
    expect(latest.contextWindow).toBe(128_000);
    expect(latest.userSupplied).toBe(true);
  });

  it("does not flag a reviewed model as user-supplied, even with custom values set", async () => {
    stateValues.llmModelAnthropic = "claude-opus-4-8";
    stateValues.llmCustomInputPrice = 99;
    stateValues.llmCustomOutputPrice = 99;
    const { provider, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(1_000_000, 0));
    await settle();
    const latest = latestUsage(messages);
    expect(latest.costUsd).toBeCloseTo(5, 6);
    expect(latest.userSupplied).toBeUndefined();
  });

  describe("composer strip (model picker + thinking level)", () => {
    const composers = (messages: ChatToWebview[]) =>
      messages.filter((m): m is Extract<ChatToWebview, { type: "composer" }> => m.type === "composer").map((m) => m.composer);
    const lastComposer = (messages: ChatToWebview[]) => {
      const all = composers(messages);
      return all[all.length - 1];
    };

    it("describes the active provider on chatReady", () => {
      stateValues.llmModelAnthropic = "claude-sonnet-4-6";
      const { messages, post } = makeService();
      post({ type: "chatReady" });
      expect(lastComposer(messages)).toMatchObject({
        provider: "anthropic",
        model: "claude-sonnet-4-6",
        defaultModel: "claude-opus-4-8",
        modelManaged: false,
        thinking: "auto",
        thinkingSupported: true,
      });
      expect(lastComposer(messages).choices).toContain("claude-haiku-4-5");
      expect(lastComposer(messages).choices.every((id) => id.startsWith("claude-"))).toBe(true);
    });

    it("offers no suggestions for an OpenAI-compatible gateway, and locks thinking for runtimes", () => {
      stateValues.llmProvider = "openai";
      const first = makeService();
      first.post({ type: "chatReady" });
      expect(lastComposer(first.messages)).toMatchObject({ provider: "openai", choices: [], defaultModel: "gpt-4o" });

      stateValues.llmProvider = "claude-code";
      const second = makeService();
      second.post({ type: "chatReady" });
      expect(lastComposer(second.messages)).toMatchObject({ provider: "claude-code", thinkingSupported: false, defaultModel: "" });
    });

    it("setModel writes the active provider's own key and repaints", async () => {
      stateValues.llmProvider = "opencode-go";
      const { messages, post } = makeService();
      post({ type: "chatReady" });
      post({ type: "setModel", model: "  kimi-k2.6  " });
      await settle();
      expect(stateValues.llmModelGo).toBe("kimi-k2.6");
      expect(stateValues.llmModelAnthropic).toBeUndefined();
      expect(lastComposer(messages).model).toBe("kimi-k2.6");
    });

    it("setModel with an empty value clears back to the default", async () => {
      stateValues.llmModelAnthropic = "claude-haiku-4-5";
      const { messages, post } = makeService();
      post({ type: "chatReady" });
      post({ type: "setModel", model: "   " });
      await settle();
      expect("llmModelAnthropic" in stateValues).toBe(false);
      expect(lastComposer(messages).model).toBe("claude-opus-4-8");
    });

    it("refuses a managed model, an oversized id and a non-string", async () => {
      managedKeys.add("llmModelAnthropic");
      stateValues.llmModelAnthropic = "claude-opus-4-8";
      const { messages, post } = makeService();
      post({ type: "chatReady" });
      expect(lastComposer(messages).modelManaged).toBe(true);
      post({ type: "setModel", model: "claude-haiku-4-5" });
      await settle();
      expect(stateValues.llmModelAnthropic).toBe("claude-opus-4-8");

      managedKeys.clear();
      post({ type: "setModel", model: "x".repeat(201) });
      post({ type: "setModel", model: 42 });
      await settle();
      expect(stateValues.llmModelAnthropic).toBe("claude-opus-4-8");
    });

    it("strips control characters from a typed model id", async () => {
      const { post } = makeService();
      post({ type: "chatReady" });
      post({ type: "setModel", model: "my-model\n\u0000x" });
      await settle();
      expect(stateValues.llmModelAnthropic).toBe("my-modelx");
    });

    it("setThinking stores a valid level, clears on auto, ignores junk", async () => {
      const { messages, post } = makeService();
      post({ type: "chatReady" });
      post({ type: "setThinking", level: "high" });
      await settle();
      expect(stateValues.llmThinking).toBe("high");
      expect(lastComposer(messages).thinking).toBe("high");
      post({ type: "setThinking", level: "turbo" });
      await settle();
      expect(stateValues.llmThinking).toBe("high");
      post({ type: "setThinking", level: "auto" });
      await settle();
      expect("llmThinking" in stateValues).toBe(false);
    });

    it("repaints when a setting changes elsewhere (Settings page, menu)", async () => {
      const { messages, post } = makeService();
      post({ type: "chatReady" });
      const before = composers(messages).length;
      stateValues.llmModelAnthropic = "claude-haiku-4-5";
      const { stateStore } = await import("../app/main/services/stateStore");
      await stateStore.update("llmModelAnthropic", "claude-haiku-4-5");
      expect(composers(messages).length).toBeGreaterThan(before);
      expect(lastComposer(messages).model).toBe("claude-haiku-4-5");
      // Unrelated keys do not cause traffic.
      const count = composers(messages).length;
      await stateStore.update("uiZoom", 1.2);
      expect(composers(messages).length).toBe(count);
    });

    it("passes the chosen thinking level and output cap to the provider", async () => {
      stateValues.llmThinking = "low";
      stateValues.llmMaxOutputTokens = 4000;
      const { provider, post } = makeService();
      post({ type: "chatReady" });
      await send(post, "go");
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("done");
      await settle();
      expect(provider.requests[0]).toMatchObject({ thinking: "low", maxOutputTokens: 4000 });
    });

    it("leaves both undefined by default, and ignores an out-of-range cap", async () => {
      stateValues.llmMaxOutputTokens = 5; // below the floor
      const { provider, post } = makeService();
      post({ type: "chatReady" });
      await send(post, "go");
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("done");
      await settle();
      expect(provider.requests[0].thinking).toBeUndefined();
      expect(provider.requests[0].maxOutputTokens).toBeUndefined();
    });
  });

  it("leaves the total untouched when a provider reports nothing", async () => {
    const { provider, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    expect(usageMsgs(messages)).toHaveLength(0);
    expect(lastState(messages).usage).toBeUndefined();
  });

  it("survives a quit and comes back with the conversation", async () => {
    // A lifetime cost that silently reset on restart would be worse than none.
    const { service, provider, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(120, 30, 900, 40));
    await settle();
    const id = lastState(messages).conversationId;
    service.flushSync();

    expect(stored(id)!.usage).toEqual({ input: 120, output: 30, cacheRead: 900, cacheWrite: 40, lastInput: 1060 });
  });

  it("keeps each conversation's total to itself", async () => {
    const { provider, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(400, 40));
    await settle();
    const before = lastState(messages).conversationId;

    post({ type: "newChat" });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(before));
    expect(lastState(messages).usage).toBeUndefined();
  });

  it("replays the total on reload", async () => {
    const { provider, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(70, 7));
    await settle();
    post({ type: "chatReady" });
    await settle();
    expect(lastState(messages).usage).toMatchObject({ input: 70, output: 7 });
  });

  it("records per-turn latency, tool time, model and provider-reported quota, and keeps missing quota unavailable", async () => {
    stateValues.llmProvider = "anthropic";
    stateValues.llmModelAnthropic = "claude-opus-4-8";
    const { service, provider, mcp, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "top secret prompt");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("working", { id: "t1", name: "cad__inspect", argsJson: "{}" }, usage(1_000_000, 0));
    await settle(4);
    expect(mcp.inFlight).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 15));
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("classified tool output");
    await settle(4);
    const quota = { available: true, observedAt: 1234, windows: [{ name: "requests", limit: 10, remaining: 9, resetAt: 9999 }] };
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(250, 20), quota);
    await settle();
    const latest = latestUsage(messages);
    expect(latest.quota).toEqual(quota);
    expect(latest.metrics).toMatchObject({
      turns: 1, toolCalls: 1,
      models: [{ provider: "anthropic", model: "claude-opus-4-8", turns: 1 }],
      mixedProviders: false, mixedModels: false,
    });
    expect(latest.metrics!.lastLatencyMs).toBeGreaterThan(0);
    expect(latest.metrics!.totalToolMs).toBeGreaterThanOrEqual(5);
    const id = lastState(messages).conversationId;
    service.flushSync();
    const saved = stored(id)!;
    expect(saved.metrics?.quota).toEqual(quota);
    expect(saved.metrics?.turns[0]).toMatchObject({
      provider: "anthropic", model: "claude-opus-4-8", toolCalls: 1, billingMode: "api",
      quota,
    });
    expect(saved.metrics?.turns[0].latencyMs).toBeGreaterThan(0);
    expect(saved.metrics?.turns[0].toolMs).toBeGreaterThanOrEqual(5);
    const snapshot = service.sessionUsage();
    expect(snapshot).toMatchObject({
      conversationId: id,
      quota: { available: true, windows: quota.windows },
      notes: { cost: expect.stringMatching(/Estimated cost/) },
    });
    expect(snapshot.usage?.costUsd).toBeCloseTo(5.00175, 6);
    const record = service.sessionRecord();
    const serialized = JSON.stringify(record.record);
    expect(serialized).not.toContain("top secret prompt");
    expect(serialized).not.toContain("classified tool output");
    expect(serialized).not.toContain("working");
    expect(record.digest).toHaveLength(64);
    expect(record.record.actions).toEqual([expect.objectContaining({ server: "cad", tool: "inspect", decision: "not-required", result: { ok: true, chars: "classified tool output".length } })]);

    // A later turn whose provider reports no quota replaces the old windows with an explicit unavailable state.
    await send(post, "second message");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("second reply", undefined, usage(50, 5));
    await settle();
    const second = latestUsage(messages);
    expect(second.quota).toMatchObject({ available: false, windows: [], reason: expect.stringMatching(/Provider did not report/) });
    expect(second.metrics?.turns).toBe(2);
    expect(second.metrics?.models).toEqual([{ provider: "anthropic", model: "claude-opus-4-8", turns: 2 }]);
    service.flushSync();
    const storedAfter = stored(id)!;
    expect(storedAfter.metrics?.turns).toHaveLength(2);
    expect(storedAfter.metrics?.turns[1].quota).toMatchObject({ available: false, windows: [] });
    expect(storedAfter.metrics?.quota).toMatchObject({ available: false, windows: [] });
  });

  it("keeps per-turn models and unavailable cost after a provider change mid-session", async () => {
    stateValues.llmProvider = "codex";
    const { service, provider, messages, post } = makeService();
    (service as any).deps.agent = () => ({ run: async (options: any) => { options.onUsage({ input: 10, output: 2, cacheRead: 0, cacheWrite: 0 }); } });
    post({ type: "send", text: "first" });
    await settle();
    stateValues.llmProvider = "anthropic";
    stateValues.llmModelAnthropic = "claude-sonnet-4-6";
    post({ type: "send", text: "second" });
    await settle();
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("reply", undefined, { input: 10, output: 2, cacheRead: 0, cacheWrite: 0 });
    await settle();
    const latest = latestUsage(messages);
    expect(latest.billingMode).toBe("mixed");
    expect(latest.costUsd).toBeUndefined();
    expect(latest.metrics?.models).toEqual([
      { provider: "codex", model: "", turns: 1 },
      { provider: "anthropic", model: "claude-sonnet-4-6", turns: 1 },
    ]);
    expect(latest.metrics?.mixedProviders).toBe(true);
    const snapshot = service.sessionUsage();
    expect(snapshot.notes.cost).toMatch(/Cost unavailable|Mixed/);
    expect(snapshot.quota.available).toBe(false);
    service.flushSync();
    service.dispose();
  });
});

describe("OpenCode providers", () => {
  it("reads the shared key with preset endpoints and free defaults", async () => {
    const { DEFAULT_ZEN_BASE_URL, DEFAULT_GO_BASE_URL } = await import("../app/main/services/chat/providers/openaiCompat");
    stateValues.llmProvider = "opencode-zen";
    stateValues.llmKeyOpencode = { plain: "opencode-key" };
    expect(readLlmSettings()).toMatchObject({ provider: "opencode-zen", baseUrl: DEFAULT_ZEN_BASE_URL, apiKey: "opencode-key" });
    expect(readLlmSettings().model).toBe("glm-5.3-flash");
    stateValues.llmProvider = "opencode-go";
    stateValues.llmModelGo = "glm-5.3-flash";
    expect(readLlmSettings()).toMatchObject({ provider: "opencode-go", baseUrl: DEFAULT_GO_BASE_URL, model: "glm-5.3-flash" });
  });

  it("labels providers and guides a missing OpenCode key", () => {
    expect(providerLabel({ provider: "opencode-zen", model: "m", baseUrl: "b" })).toBe("OpenCode Zen · m");
    expect(providerLabel({ provider: "opencode-go", model: "m", baseUrl: "b" })).toBe("OpenCode Go · m");
    expect(providerLabel({ provider: "openai", model: "m", baseUrl: "b" })).toBe("b · m");
    expect(missingKeyMessage("opencode-zen")).toContain("https://opencode.ai/auth");
    expect(missingKeyMessage("opencode-go")).toContain("both Zen and Go");
    expect(missingKeyMessage("anthropic")).toContain("Anthropic API key");
  });

  it("degrades an unknown provider to Anthropic rather than failing", () => {
    stateValues.llmProvider = "opencode-quantum";
    expect(readLlmSettings().provider).toBe("anthropic");
  });
});

describe("transcript compaction", () => {
  const usage = (input: number): FakeUsage => ({ input, output: 10, cacheRead: 0, cacheWrite: 0 });
  const overflow = () => new ProviderError("context", "prompt is too long: 1051277 tokens > 1000000 maximum");

  const compactionMsgs = (messages: ChatToWebview[]) =>
    messages.filter((m): m is Extract<ChatToWebview, { type: "compaction" }> => m.type === "compaction");
  const resultTexts = (entries: any[]) => entries.filter((e) => e.kind === "toolResult").map((e) => e.text);

  /** Drives a turn to completion with one tool round trip, so the conversation
   *  holds a clearable result. */
  const withOneToolResult = async (
    post: ReturnType<typeof makeService>["post"],
    provider: FakeProvider,
    mcp: FakeMcp
  ) => {
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("calling", { id: "t1", name: "cad__inspect", argsJson: "{}" });
    await settle(4);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("a very long tool result");
    await settle(4);
  };

  it("recovers from a context overflow by clearing older results and retrying once", async () => {
    const { provider, mcp, messages, post } = makeService();
    await withOneToolResult(post, provider, mcp);

    const before = provider.turns;
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.fail(overflow());
    await settle(6);

    expect(provider.turns).toBe(before + 1); // retried exactly once
    expect(compactionMsgs(messages)).toMatchObject([{ count: 1 }]);
    // The retry was sent a smaller transcript than the attempt that overflowed.
    expect(resultTexts(provider.lastEntries)).toEqual([CLEARED_PLACEHOLDER]);

    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
  });

  it("emits one assistantStart for the iteration, not one per attempt", async () => {
    // The renderer opens a fresh assistant bubble on each of these, so the retry
    // must not emit a second one or it strands an empty bubble in the
    // transcript. This is why the retry wraps the streamTurn call alone rather
    // than re-entering the loop body.
    const { provider, mcp, messages, post } = makeService();
    await withOneToolResult(post, provider, mcp);
    const beforeRetry = messages.filter((m) => m.type === "assistantStart").length;
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.fail(overflow());
    await settle(6);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    expect(messages.filter((m) => m.type === "assistantStart").length).toBe(beforeRetry);
  });

  it("gives up and shows the banner when there is nothing left to clear", async () => {
    const { provider, mcp, messages, post } = makeService();
    await withOneToolResult(post, provider, mcp);

    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.fail(overflow());
    await settle(6);
    const afterFirst = provider.turns;
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.fail(overflow()); // the retry overflows too, and now nothing is left
    await settle(6);

    // Bounded: no third attempt, no loop.
    expect(provider.turns).toBe(afterFirst);
    const errors = messages.filter((m) => m.type === "entry" && (m as any).entry.kind === "error");
    expect(errors).toHaveLength(1);
    expect((errors[0] as any).entry.errorKind).toBe("context");
  });

  it("leaves the stored transcript and the sidebar showing the full result", async () => {
    // Compaction shapes the request only — this is the whole point.
    const { service, provider, mcp, messages, post } = makeService();
    await withOneToolResult(post, provider, mcp);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.fail(overflow());
    await settle(6);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    service.flushSync();

    const id = lastState(messages).conversationId;
    expect(resultTexts(stored(id)!.entries)).toEqual(["a very long tool result"]);
    const wire = messages.filter((m) => m.type === "entry" && (m as any).entry.kind === "toolResult");
    expect((wire[0] as any).entry.preview).toBe("a very long tool result");
  });

  it("clears proactively once a known window is filling up", async () => {
    stateValues.llmModelAnthropic = "claude-haiku-4-5"; // 200k window
    const { provider, mcp, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("calling", { id: "t1", name: "cad__inspect", argsJson: "{}" }, usage(150_000));
    await settle(4);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("output");
    await settle(4);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(180_000)); // past 70% of 200k
    await settle();
    expect(compactionMsgs(messages).length).toBeGreaterThan(0);
  });

  it("does not compact proactively for a model whose window is unknown", async () => {
    stateValues.llmProvider = "openai";
    stateValues.llmModelOpenai = "llama3.1:70b";
    const { provider, mcp, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("calling", { id: "t1", name: "cad__inspect", argsJson: "{}" }, usage(999_999));
    await settle(4);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("output");
    await settle(4);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(999_999));
    await settle();
    expect(compactionMsgs(messages)).toHaveLength(0);
  });

  it("compacts proactively against a user-entered window", async () => {
    stateValues.llmProvider = "openai";
    stateValues.llmModelOpenai = "llama3.1:70b";
    stateValues.llmCustomContextWindow = 100_000;
    const { provider, mcp, messages, post } = makeService();
    post({ type: "chatReady" });
    await send(post, "go");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("calling", { id: "t1", name: "cad__inspect", argsJson: "{}" }, usage(50_000));
    await settle(4);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("output");
    await settle(4);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done", undefined, usage(90_000)); // past 70% of 100k
    await settle();
    expect(compactionMsgs(messages).length).toBeGreaterThan(0);
  });

  it("keeps the boundary across a conversation switch away and back", async () => {
    const { provider, mcp, messages, post } = makeService();
    await withOneToolResult(post, provider, mcp);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.fail(overflow());
    await settle(6);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("done");
    await settle();
    const id = lastState(messages).conversationId;

    post({ type: "newChat" });
    await settleAfterSwitch(() => expect(lastState(messages).conversationId).not.toBe(id));
    post({ type: "selectConversation", id });
    // Poll for both: switchTo() awaits a real flush (fsync + rename) of the
    // outgoing conversation, which under CI disk contention can outrun a fixed
    // tick budget — and the reloaded state must carry the persisted boundary,
    // not just the right id.
    await settleAfterSwitch(() => {
      expect(lastState(messages).conversationId).toBe(id);
      expect(lastState(messages).compactedResults).toBe(1);
    });
  });
});

describe('subscription sessions in the sidebar', () => {
  it('routes subscription tool calls through the existing denial gate', async () => {
    stateValues.llmProvider = 'codex';
    const h = makeService();
    let received: any;
    (h.service as any).deps.agent = () => ({ run: async (options: any) => {
      options.onSession({ provider: 'codex', id: 'thread', model: '', toolSignature: '[]' });
      options.onTextDelta('Checking'); options.onTextDone();
      received = await options.executeTool({ id: 'subscription-call', name: 'cad__save_model', argsJson: '{}' });
      options.onUsage({ input: 10, output: 5, cacheRead: 0, cacheWrite: 0 });
    } });
    h.post({ type: 'send', text: 'Save this' });
    await settle();
    expect(h.mcp.calls).toEqual([]);
    const prompt = h.messages.find((m: any) => m.type === 'approvalRequest') as any;
    expect(prompt).toBeDefined();
    h.post({ type: 'approveTool', callId: 'subscription-call', decision: 'deny' });
    await settle();
    expect(received.ok).toBe(false);
    expect(h.mcp.calls).toEqual([]);
    const usage = h.messages.find((m: any) => m.type === 'usage') as any;
    expect(usage.usage.billingMode).toBe('subscription');
    expect(usage.usage.costUsd).toBeUndefined();
    h.service.dispose(); h.service.flushSync();
  });
});

it('cancels a subscription session waiting for tool approval', async () => {
  stateValues.llmProvider = 'codex';
  const h = makeService();
  let aborted = false;
  (h.service as any).deps.agent = () => ({ run: async (options: any) => {
    options.onSession({ provider: 'codex', id: 'thread', model: '', toolSignature: '[]' });
    options.signal.addEventListener('abort', () => { aborted = true; });
    await options.executeTool({ id: 'cancel-call', name: 'cad__save_model', argsJson: '{}' });
  } });
  h.post({ type: 'send', text: 'Save' }); await settle();
  h.post({ type: 'stop' }); await settle();
  expect(aborted).toBe(true); expect(h.mcp.calls).toEqual([]);
  expect(h.messages.filter((m: any) => m.type === 'busy').pop()).toMatchObject({ busy: false });
  h.service.flushSync(); h.service.dispose();
});

it('does not apply API pricing to mixed subscription and API usage', async () => {
  stateValues.llmProvider = 'codex';
  const h = makeService();
  (h.service as any).deps.agent = () => ({ run: async (options: any) => { options.onUsage({ input: 10, output: 2, cacheRead: 0, cacheWrite: 0 }); } });
  h.post({ type: 'send', text: 'Hello' }); await settle();
  stateValues.llmProvider = 'anthropic'; stateValues.llmModelAnthropic = 'claude-sonnet-4-6';
  h.post({ type: 'send', text: 'Hello again' }); await settle();
  await vi.waitFor(() => expect(h.provider.waiting).toBe(true));
  h.provider.finish('Hello', undefined, { input: 10, output: 2, cacheRead: 0, cacheWrite: 0 }); await settle();
  const usage = h.messages.filter((m: any) => m.type === 'usage').pop() as any;
  expect(usage.usage.billingMode).toBe('mixed'); expect(usage.usage.costUsd).toBeUndefined();
  h.service.flushSync(); h.service.dispose();
});

describe("user attachments", () => {
  const PNG = "iVBORw0KGgo=";
  const PDF = Buffer.from("%PDF-1.4\n%%EOF").toString("base64");
  const image = { mimeType: "image/png", dataBase64: PNG };
  const doc = { mimeType: "application/pdf", dataBase64: PDF, name: "spec.pdf" };
  const msgs = <T extends ChatToWebview["type"]>(messages: ChatToWebview[], type: T) =>
    messages.filter((m): m is Extract<ChatToWebview, { type: T }> => m.type === type);

  it("stores the files, keeps bytes off the wire entry, and sends them to the provider", async () => {
    const { provider, messages, post, service } = makeService();
    post({ type: "chatReady" });
    post({ type: "send", text: "what is this?", attachments: [image, doc] });
    await settle(8);
    const entry = msgs(messages, "entry").find((m) => m.entry.kind === "user")!.entry as any;
    expect(entry.attachments).toHaveLength(2);
    expect(JSON.stringify(entry)).not.toContain(PNG);
    const painted = msgs(messages, "userImages");
    expect(painted).toHaveLength(1);
    expect(painted[0].images).toEqual([{ id: entry.attachments[0].id, ...image }]);
    expect(provider.lastEntries[0].attachments).toHaveLength(2);
    // The read-back note rides the request copy only.
    expect(provider.lastEntries[0].text).toContain("write down what you read");
    expect(entry.text).toBe("what is this?");
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("a mesh");
    await settle(4);
    service.flushSync();
    const saved = stored(lastState(messages).conversationId)!;
    expect((saved.entries[0] as any).attachments).toHaveLength(2);
    // A reload repaints the images from the stored entries, not from a session cache.
    messages.length = 0;
    post({ type: "chatReady" });
    expect(msgs(messages, "userImages")[0].images).toHaveLength(1);
  });

  it("sends an attachment-only message", async () => {
    const { provider, post } = makeService();
    post({ type: "send", text: "", attachments: [image] });
    await settle(8);
    expect(provider.turns).toBe(1);
  });

  it("refuses images for a gateway until the setting is on, before appending anything", async () => {
    stateValues.llmProvider = "openai";
    const { provider, messages, post } = makeService();
    post({ type: "send", text: "look", attachments: [image] });
    await settle(8);
    expect(msgs(messages, "sendRefused")).toEqual([{ type: "sendRefused", reason: "gatewayOptIn", text: "look" }]);
    expect(msgs(messages, "entry")).toHaveLength(0);
    expect(provider.turns).toBe(0);

    stateValues.llmImageInput = true;
    post({ type: "send", text: "look", attachments: [image] });
    await settle(8);
    expect(provider.turns).toBe(1);
  });

  it("refuses a PDF on a gateway (it points at the PDF tools) and anything on a subscription runtime", async () => {
    stateValues.llmProvider = "openai";
    stateValues.llmImageInput = true;
    const first = makeService();
    first.post({ type: "send", text: "read", attachments: [doc] });
    await settle(8);
    expect(msgs(first.messages, "sendRefused")[0]).toMatchObject({ reason: "pdfNeedsMcp" });

    stateValues.llmProvider = "codex";
    const second = makeService();
    second.post({ type: "send", text: "read", attachments: [image] });
    await settle(8);
    expect(msgs(second.messages, "sendRefused")[0]).toMatchObject({ reason: "subscription" });
  });

  it("refuses malformed attachments from a hostile renderer", async () => {
    const { provider, messages, post } = makeService();
    post({ type: "send", text: "x", attachments: [{ mimeType: "image/svg+xml", dataBase64: PNG }] });
    post({ type: "send", text: 42, attachments: "nope" });
    await settle(8);
    expect(msgs(messages, "sendRefused").map((m) => m.reason)).toEqual(["invalid"]);
    expect(provider.turns).toBe(0);
  });

  it("strips files from the request when the provider can no longer take them", async () => {
    const { provider, post } = makeService();
    post({ type: "send", text: "look", attachments: [image] });
    await settle(8);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("ok");
    await settle(6);
    stateValues.llmProvider = "openai"; // gateway, image input off
    post({ type: "send", text: "and now?" });
    await settle(8);
    const sent = provider.lastEntries.filter((e: any) => e.kind === "user");
    expect(sent[0].attachments).toBeUndefined();
    expect(sent[0].text).toContain("1 image attached here was left out");
  });

  it("reports what the composer may attach", async () => {
    const { messages, post } = makeService();
    post({ type: "chatReady" });
    const composer = () => msgs(messages, "composer").pop()!.composer;
    expect(composer().attach).toEqual({ image: null, pdf: null });
    stateValues.llmProvider = "openai";
    changeListeners.forEach((l) => l("llmProvider", "openai"));
    await settle(4);
    expect(composer().attach).toEqual({ image: "gatewayOptIn", pdf: "pdfNeedsMcp" });
    stateValues.llmImageInput = true;
    changeListeners.forEach((l) => l("llmImageInput", true));
    await settle(4);
    expect(composer().attach).toEqual({ image: null, pdf: "pdfNeedsMcp" });
  });
});

describe("user-configured MCP servers", () => {
  /** A store over in-memory state/secrets (the service sees only its public surface). */
  function makeStore(rootDir?: string, locked = false) {
    const state = new Map<string, unknown>();
    const secrets = new Map<string, string>();
    return new UserServerStore({
      get: (key) => state.get(key) as never,
      update: async (key, value) => { if (value === undefined) state.delete(key); else state.set(key, JSON.parse(JSON.stringify(value))); },
      isManaged: () => locked,
      getSecret: (key) => secrets.get(key),
      setSecret: async (key, value) => { if (value) secrets.set(key, value); else secrets.delete(key); },
      explicitRoot: () => rootDir,
      env: () => ({}),
      now: () => 1,
    });
  }
  const requests = (messages: ChatToWebview[]) =>
    messages.filter((m): m is Extract<ChatToWebview, { type: "approvalRequest" }> => m.type === "approvalRequest");
  const CALL = { id: "u1", name: "acme__lookup", argsJson: "{}" };

  async function upToCall(userServers: InstanceType<typeof UserServerStore>) {
    const made = makeService(undefined, { userServers });
    made.post({ type: "chatReady" });
    await settle(4);
    made.post({ type: "send", text: "go" });
    await settle(8);
    await vi.waitFor(() => expect(made.provider.waiting).toBe(true));
    made.provider.finish("calling", CALL);
    await settle(8);
    return made;
  }

  it("asks about an unmarked user tool, which is not a scopable write", async () => {
    const store = makeStore("/some/project");
    await store.save({ id: "acme", transport: "stdio", command: "node" });
    const { messages, mcp } = await upToCall(store);
    expect(requests(messages)).toHaveLength(1);
    expect(requests(messages)[0].pending).toMatchObject({ server: "acme", tool: "lookup", access: "unknown" });
    expect(requests(messages)[0].pending.scopable).toBeUndefined();
    expect(mcp.calls).toEqual([]);
  });

  it("runs a tool the user marked read without asking, but still asks for one marked write", async () => {
    const store = makeStore();
    await store.save({ id: "acme", transport: "stdio", command: "node" });
    await store.setMark("acme", "lookup", "read");
    const { messages, mcp } = await upToCall(store);
    expect(requests(messages)).toHaveLength(0);
    expect(mcp.calls).toEqual(["acme__lookup"]);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("done");

    const writeStore = makeStore();
    await writeStore.save({ id: "acme", transport: "stdio", command: "node" });
    await writeStore.setMark("acme", "lookup", "write");
    const second = await upToCall(writeStore);
    expect(requests(second.messages)[0].pending.access).toBe("write");
    expect(second.mcp.calls).toEqual([]);
  });

  it("a mark does not touch the built-in table", async () => {
    const store = makeStore();
    await store.save({ id: "acme", transport: "stdio", command: "node" });
    await store.setMark("acme", "set_layer", "read");
    const made = makeService(undefined, { userServers: store });
    made.post({ type: "chatReady" });
    await settle(4);
    made.post({ type: "send", text: "go" });
    await settle(8);
    await vi.waitFor(() => expect(made.provider.waiting).toBe(true));
    made.provider.finish("calling", { id: "w1", name: "cad__set_layer", argsJson: "{}" });
    await settle(8);
    expect(requests(made.messages)[0].pending.access).toBe("write");
  });

  it("answers the manager with rows that carry no secret, and replays them on chatReady", async () => {
    const store = makeStore();
    await store.save({ id: "acme", transport: "stdio", command: "node", env: [{ name: "API_KEY", value: "s3cret" }] });
    const { messages, post } = makeService(undefined, { userServers: store });
    post({ type: "chatReady" });
    await settle(4);
    const manager = [...messages].reverse().find((m) => m.type === "mcpManager") as Extract<ChatToWebview, { type: "mcpManager" }>;
    expect(manager.rows.map((r) => r.id)).toEqual(["acme"]);
    expect(manager.managed).toBe(false);
    expect(JSON.stringify(messages)).not.toContain("s3cret");
  });

  it("applies a valid manager request and reports an invalid or reserved one", async () => {
    const store = makeStore();
    const { messages, post } = makeService(undefined, { userServers: store });
    post({ type: "mcpSaveServer", server: { id: "acme", transport: "stdio", command: "node" } });
    await settle(4);
    expect(store.userServers().map((s) => s.id)).toEqual(["acme"]);
    post({ type: "mcpSaveServer", server: { id: "cad", transport: "stdio", command: "node" } });
    post({ type: "mcpSaveServer", server: null });
    post({ type: "mcpSetMark", id: "acme", tool: "t", mark: "maybe" });
    await settle(8);
    expect(messages.filter((m) => m.type === "mcpError").map((m) => (m as any).code).sort()).toEqual(["invalid", "invalid", "reserved"]);
    expect(store.userServers()).toHaveLength(1);
    expect(store.markOf("acme", "t")).toBe("unknown");
  });

  it("refuses edits on a managed store", async () => {
    const store = makeStore(undefined, true);
    const { messages, post } = makeService(undefined, { userServers: store });
    post({ type: "mcpSaveServer", server: { id: "acme", transport: "stdio", command: "node" } });
    await settle(4);
    expect(messages.some((m) => m.type === "mcpError" && m.code === "managed")).toBe(true);
    expect(store.userServers()).toEqual([]);
  });

  it("ignores manager messages from anyone but the attached renderer", async () => {
    const store = makeStore();
    makeService(undefined, { userServers: store });
    const stranger = fakeWebContents<ChatToWebview>().contents;
    electronStub.post("chat:toHost", stranger, { type: "mcpSaveServer", server: { id: "acme", transport: "stdio", command: "node" } });
    await settle(4);
    expect(store.userServers()).toEqual([]);
  });

  it("restarts only a server that exists", async () => {
    const store = makeStore();
    const made = makeService(undefined, { userServers: store });
    made.hub.statuses = () => [{ key: "acme", name: "acme", state: "ready" }] as never;
    made.post({ type: "mcpRestart", id: "acme" });
    made.post({ type: "mcpRestart", id: "ghost" });
    made.post({ type: "mcpRestart", id: 5 });
    await settle(4);
    expect((made.hub as any).restartServer.mock.calls).toEqual([["acme"]]);
  });

  it("works without any store (built-ins only)", async () => {
    const { messages, post } = makeService();
    post({ type: "mcpSaveServer", server: { id: "acme", transport: "stdio", command: "node" } });
    post({ type: "mcpRefresh" });
    await settle(4);
    expect(messages.some((m) => m.type === "mcpManager" || m.type === "mcpError")).toBe(false);
  });
});

describe("standing instructions, skills and prompt templates", () => {
  function makeDefs(files: Record<string, string>, on = true) {
    const userDir = path.join(dir, "assistant");
    for (const [rel, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(userDir, rel)), { recursive: true });
      fs.writeFileSync(path.join(userDir, rel), text);
    }
    return new AssistantDefsStore({ userDir, enabled: () => on, trustedProjectFiles: () => ({}), onProjectChange: () => undefined });
  }
  const FILES = {
    "instructions.md": "Always use SI units.",
    "skills/checklist/SKILL.md": "---\ndescription: Pre-solve checklist\n---\nCheck the mesh first.",
    "prompts/review.md": "Review $ARGUMENTS for problems.",
  };
  const lastUser = (provider: FakeProvider) => [...provider.lastEntries].reverse().find((e: any) => e.kind === "user").text as string;

  it("rides the newest user message as context, never the system prompt", async () => {
    const { provider, post } = makeService(undefined, { assistantDefs: makeDefs(FILES) });
    post({ type: "send", text: "hello" });
    await settle(8);
    expect(lastUser(provider)).toContain("Always use SI units.");
    expect(lastUser(provider)).toContain("checklist — Pre-solve checklist");
    // The skill body is fetched on demand, not carried every turn.
    expect(lastUser(provider)).not.toContain("Check the mesh first.");
    expect(provider.requests[0].system).not.toContain("Always use SI units.");
  });

  it("does not accumulate in the stored conversation across turns", async () => {
    const { provider, post, messages } = makeService(undefined, { assistantDefs: makeDefs(FILES) });
    post({ type: "chatReady" });
    await settle(4);
    post({ type: "send", text: "first" });
    await settle(8);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("one");
    await settle(8);
    post({ type: "send", text: "second" });
    await settle(8);
    const users = provider.lastEntries.filter((e: any) => e.kind === "user").map((e: any) => e.text as string);
    expect(users[0]).toBe("first");
    expect(users[1]).toContain("Always use SI units.");
    expect((users[1].match(/Standing instructions/g) ?? []).length).toBe(1);
    const id = lastState(messages).conversationId;
    // The store write is a real fsync + rename; wait for it rather than a fixed tick count.
    await vi.waitFor(() => expect(stored(id)).toBeTruthy(), { timeout: 4000, interval: 10 });
    expect((stored(id)!.entries.filter((e: any) => e.kind === "user") as any[]).every((e) => !e.text.includes("Standing instructions"))).toBe(true);
  });

  it("sends nothing when the setting is off", async () => {
    const { provider, post } = makeService(undefined, { assistantDefs: makeDefs(FILES, false) });
    post({ type: "send", text: "hello" });
    await settle(8);
    expect(lastUser(provider)).toBe("hello");
  });

  it("expands /name before the message is stored, so the transcript keeps what the model saw", async () => {
    const { provider, post, messages } = makeService(undefined, { assistantDefs: makeDefs(FILES) });
    post({ type: "chatReady" });
    await settle(4);
    post({ type: "send", text: "/review beam.stl" });
    await settle(8);
    expect(lastUser(provider)).toContain("Review beam.stl for problems.");
    const entry = messages.find((m) => m.type === "entry" && m.entry.kind === "user") as any;
    expect(entry.entry.text).toBe("Review beam.stl for problems.");
    await settle(30);
    const id = lastState(messages).conversationId;
    // The blob is an fsync + rename queued beside its index row, so on a loaded
    // runner it can land after any fixed tick budget. Wait for the file itself:
    // reading through the store while the blob is still missing can also drop
    // the conversation's index row (TranscriptStore.load does that), which is
    // why the poll does not call stored() until the file exists.
    const blob = path.join(dir, `${id}.json`);
    await vi.waitFor(() => {
      expect(fs.existsSync(blob)).toBe(true);
      expect((stored(id)!.entries[0] as any).text).toBe("Review beam.stl for problems.");
    }, { timeout: 4000, interval: 10 });
  });

  it("leaves paths, unknown names and escaped slashes exactly as typed", async () => {
    const { provider, post } = makeService(undefined, { assistantDefs: makeDefs(FILES) });
    for (const [typed, expected] of [["/tmp/model.stl", "/tmp/model.stl"], ["/nope", "/nope"], ["//review x", "/review x"]] as const) {
      post({ type: "send", text: typed });
      await settle(8);
      expect(lastUser(provider).startsWith(expected)).toBe(true);
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("ok");
      await settle(10);
    }
  });

  it("refuses an expansion that would be enormous and hands the draft back", async () => {
    const defs = makeDefs({ "prompts/big.md": "x".repeat(8000) });
    const { provider, post, messages } = makeService(undefined, { assistantDefs: defs });
    post({ type: "send", text: `/big ${"y".repeat(25_000)}` });
    await settle(8);
    expect(messages.some((m) => m.type === "sendRefused" && m.reason === "invalid")).toBe(true);
    expect(provider.turns).toBe(0);
  });

  it("answers the composer's hint request and replays the summary", async () => {
    const { post, messages } = makeService(undefined, { assistantDefs: makeDefs(FILES) });
    post({ type: "chatReady" });
    post({ type: "templateHints", typed: "/re" });
    post({ type: "templateHints", typed: "x".repeat(200) });
    await settle(6);
    expect(messages.filter((m) => m.type === "templateHints")).toEqual([{ type: "templateHints", typed: "/re", names: ["review"] }]);
    const defs = messages.filter((m) => m.type === "assistantDefs").pop() as any;
    expect(defs.defs).toMatchObject({ enabled: true, instructions: [{ source: "user" }], skills: [{ name: "checklist" }], templates: [{ name: "explain-run", source: "builtin" }, { name: "review", source: "user" }] });
    expect(defs.defs.estimatedTokens).toBeGreaterThan(0);
  });

  it("reaches a subscription runtime through the same context path", async () => {
    stateValues.llmProvider = "claude-code";
    const seen: any[] = [];
    const agent = { run: async (options: any) => { seen.push(options); } };
    const { post } = makeService(undefined, { assistantDefs: makeDefs(FILES), agent: () => agent });
    post({ type: "send", text: "hello" });
    await settle(10);
    const entries = seen[0].entries as any[];
    expect(entries[entries.length - 1].text).toContain("Always use SI units.");
    expect(seen[0].system).not.toContain("Always use SI units.");
  });

  it("the system prompt names the capability once, byte-stably", async () => {
    const a = makeService(undefined, { assistantDefs: makeDefs(FILES) });
    a.post({ type: "send", text: "hi" });
    await settle(6);
    const b = makeService(undefined, { assistantDefs: makeDefs({}) });
    b.post({ type: "send", text: "hi" });
    await settle(6);
    expect(a.provider.requests[0].system).toBe(b.provider.requests[0].system);
    expect(a.provider.requests[0].system).toContain("app__skill_load");
  });
});

describe("lifecycle hooks", () => {
  const READ = { id: "t1", name: "cad__inspect", argsJson: '{"path":"/a.step"}' };
  const WRITE = { id: "t1", name: "mesh__mesh_transform", argsJson: '{"path":"/a.mdpa"}' };
  type HookCall = { event: string; ctx: any; signal?: AbortSignal };

  /** A stand-in for HookEngine: `script` decides each event, `calls` records them. */
  function fakeHooks(script: (event: string, ctx: any, signal?: AbortSignal) => any = () => ({ verdict: "none", notes: [] }), events: string[] = ["PreToolUse", "PostToolUse", "UserPromptSubmit", "TurnEnd"]) {
    const calls: HookCall[] = [];
    return {
      calls,
      killAll: vi.fn(),
      has: (event: string) => events.includes(event),
      run: vi.fn(async (event: string, ctx: any, signal?: AbortSignal) => {
        calls.push({ event, ctx, signal });
        return script(event, ctx, signal);
      }),
      summary: () => ({ enabled: true, hooks: [{ name: "gate", event: "PreToolUse", source: "user", command: "node gate.js" }], errors: [] }),
      onChange: () => undefined,
    };
  }
  const NONE = { verdict: "none", notes: [] };
  const deny = (reason = "not in the study folder") => ({ verdict: "deny", hook: "gate", reason, notes: [] });
  const ask = (reason?: string) => ({ verdict: "ask", hook: "gate", ...(reason ? { reason } : {}), notes: [] });
  const requests = (messages: ChatToWebview[]) => messages.filter((m): m is Extract<ChatToWebview, { type: "approvalRequest" }> => m.type === "approvalRequest");

  async function toTool(hooks: ReturnType<typeof fakeHooks>, tool: ToolReq) {
    const h = makeService(undefined, { hooks });
    h.post({ type: "chatReady" });
    await send(h.post, "go");
    await vi.waitFor(() => expect(h.provider.waiting).toBe(true));
    h.provider.finish("working", tool);
    await settle(6);
    return h;
  }

  it("a PreToolUse deny stops a call that needed no approval, and the model is told it is final", async () => {
    const hooks = fakeHooks((event) => (event === "PreToolUse" ? deny() : NONE));
    const { service, mcp, provider, messages } = await toTool(hooks, READ);
    expect(mcp.calls).toEqual([]);
    expect(requests(messages)).toHaveLength(0);
    expect(messages.find((m) => m.type === "hookNote")).toMatchObject({ callId: "t1", hook: { name: "gate", decision: "denied", reason: "not in the study folder" } });
    service.flushSync();
    const entries = stored(lastState(messages).conversationId)!.entries;
    expect(entries.find((e) => e.kind === "toolCall")).toMatchObject({ hook: { name: "gate", decision: "denied" } });
    // A denial still produces the result transcript.ts needs, or the call would vanish and be re-emitted.
    const result = entries.find((e) => e.kind === "toolResult") as { ok: boolean; text: string };
    expect(result.ok).toBe(false);
    expect(result.text).toMatch(/Blocked by the user's hook "gate": not in the study folder/);
    expect(result.text).toMatch(/Do not retry/);
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("understood");
    await settle();
    expect(JSON.stringify(provider.lastEntries)).toContain("Blocked by the user's hook");
  });

  it("is told the tool, its parsed arguments, the conversation and the open files", async () => {
    const hooks = fakeHooks();
    const h = makeService(() => ({ cad: ["/a.step"], mesh: [], activeCad: "/a.step", projectRoot: "/proj" }), { hooks });
    h.post({ type: "chatReady" });
    await send(h.post, "go");
    await vi.waitFor(() => expect(h.provider.waiting).toBe(true));
    h.provider.finish("working", READ);
    await settle(6);
    const pre = hooks.calls.find((c) => c.event === "PreToolUse")!;
    expect(pre.ctx).toMatchObject({
      source: "chat", tool: "cad__inspect", callId: "t1", args: { path: "/a.step" },
      files: { projectRoot: "/proj", cad: ["/a.step"], activeCad: "/a.step" },
    });
    expect(pre.ctx.conversationId).toEqual(expect.any(String));
    h.service.flushSync();
  });

  it("no opinion never approves: a write tool still asks", async () => {
    const hooks = fakeHooks();
    const { mcp, messages } = await toTool(hooks, WRITE);
    expect(requests(messages)).toHaveLength(1);
    expect(requests(messages)[0].pending).toMatchObject({ access: "write" });
    expect(requests(messages)[0].pending.hook).toBeUndefined();
    expect(mcp.calls).toEqual([]);
  });

  it("a hook can make a read tool ask, and the prompt says why", async () => {
    const hooks = fakeHooks((event) => (event === "PreToolUse" ? ask("confirm the path") : NONE));
    const { mcp, messages, post, service } = await toTool(hooks, READ);
    const asked = requests(messages);
    expect(asked).toHaveLength(1);
    expect(asked[0].pending).toMatchObject({ access: "hook", hook: { name: "gate", reason: "confirm the path" } });
    expect(mcp.calls).toEqual([]);
    expect(messages.find((m) => m.type === "hookNote")).toMatchObject({ hook: { decision: "ask" } });
    post({ type: "approveTool", callId: "t1", decision: "allow" });
    await settle();
    expect(mcp.calls).toEqual(["cad__inspect"]);
    service.flushSync();
  });

  it("an always-allow grant does not silence a hook that asks", async () => {
    const hooks = fakeHooks((event) => (event === "PreToolUse" ? ask() : NONE));
    const { mcp, provider, messages, post } = await toTool(hooks, READ);
    post({ type: "approveTool", callId: "t1", decision: "allowAlways" });
    await settle();
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("done");
    await settle();
    await vi.waitFor(() => expect(provider.waiting).toBe(true));
    provider.finish("again", { ...READ, id: "t2" });
    await settle(6);
    expect(requests(messages)).toHaveLength(2);
    expect(mcp.calls).toEqual(["cad__inspect"]);
  });

  it("a denied-by-user call after a hook ask is still reported as denied", async () => {
    const hooks = fakeHooks((event) => (event === "PreToolUse" ? ask() : NONE));
    const { mcp, post } = await toTool(hooks, READ);
    post({ type: "approveTool", callId: "t1", decision: "deny" });
    await settle();
    expect(mcp.calls).toEqual([]);
  });

  it("PostToolUse sees the result, and an opted-in note is labelled and reaches the model", async () => {
    const hooks = fakeHooks((event) => (event === "PostToolUse" ? { verdict: "none", notes: [{ hook: "audit", text: "logged" }] } : NONE));
    const { service, mcp, provider, messages } = await toTool(hooks, READ);
    await vi.waitFor(() => expect(mcp.waiting).toBe(true));
    mcp.finish("2 layers");
    await settle(6);
    const post = hooks.calls.find((c) => c.event === "PostToolUse")!;
    expect(post.ctx).toMatchObject({ tool: "cad__inspect", result: { ok: true, text: "2 layers" } });
    service.flushSync();
    const result = stored(lastState(messages).conversationId)!.entries.find((e) => e.kind === "toolResult") as { text: string };
    expect(result.text).toBe("2 layers\n\n[Hook output: audit]\nlogged");
    expect(JSON.stringify(provider.lastEntries)).toContain("[Hook output: audit]");
  });

  it("a hook runs for a subscription runtime's tool call too", async () => {
    stateValues.llmProvider = "codex";
    const hooks = fakeHooks((event) => (event === "PreToolUse" ? deny("policy") : NONE));
    const h = makeService(undefined, { hooks });
    let received: any;
    (h.service as any).deps.agent = () => ({ run: async (options: any) => {
      received = await options.executeTool({ id: "sub-1", name: "cad__inspect", argsJson: "{}" });
    } });
    h.post({ type: "send", text: "inspect" });
    await settle(8);
    expect(received).toMatchObject({ ok: false });
    expect(received.text).toMatch(/Blocked by the user's hook "gate": policy/);
    expect(h.mcp.calls).toEqual([]);
    h.service.flushSync(); h.service.dispose();
  });

  it("stopping a turn that is inside a PreToolUse hook unwinds it", async () => {
    let seen: AbortSignal | undefined;
    const hooks = fakeHooks((event, _ctx, signal) => {
      if (event !== "PreToolUse") return NONE;
      seen = signal;
      return new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));
    });
    const { post, messages, mcp } = await toTool(hooks, READ);
    post({ type: "stop" });
    await settle(8);
    expect(seen?.aborted).toBe(true);
    expect(mcp.calls).toEqual([]);
    expect(messages.filter((m) => m.type === "busy").pop()).toMatchObject({ busy: false });
  });

  it("flushSync and dispose stop every hook child", async () => {
    const hooks = fakeHooks();
    const { service } = makeService(undefined, { hooks });
    service.flushSync();
    expect(hooks.killAll).toHaveBeenCalledTimes(1);
    service.dispose();
    expect(hooks.killAll).toHaveBeenCalledTimes(2);
  });

  describe("UserPromptSubmit", () => {
    it("a refusal hands the draft back, appends nothing and never reaches the model", async () => {
      const hooks = fakeHooks((event) => (event === "UserPromptSubmit" ? deny("no secrets in prompts") : NONE));
      const { service, provider, messages, post } = makeService(undefined, { hooks });
      post({ type: "chatReady" });
      post({ type: "send", text: "my password is hunter2" });
      await settle(6);
      expect(provider.turns).toBe(0);
      expect(messages.find((m) => m.type === "sendRefused")).toMatchObject({ reason: "hook", text: "my password is hunter2", detail: "gate: no secrets in prompts" });
      expect(messages.some((m) => m.type === "entry")).toBe(false);
      // The sidebar shows the message as in flight while the hook runs, and idle again after the refusal.
      const busy = messages.filter((m) => m.type === "busy");
      expect(busy[0]).toMatchObject({ busy: true });
      expect(busy[busy.length - 1]).toMatchObject({ busy: false });
      // Not stuck: the next message goes through once the hook stops objecting.
      hooks.run.mockImplementation(async () => NONE);
      post({ type: "send", text: "hello" });
      await settle(6);
      expect(provider.turns).toBe(1);
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("hi");
      await settle();
      service.flushSync();
    });

    it("hooks see the expanded message, and a second send during the hook is ignored", async () => {
      let release!: () => void;
      const hooks = fakeHooks((event) => (event === "UserPromptSubmit" ? new Promise((resolve) => { release = () => resolve(NONE); }) : NONE));
      const { service, provider, post } = makeService(undefined, { hooks });
      post({ type: "send", text: "first" });
      await settle(4);
      post({ type: "send", text: "second" });
      await settle(4);
      release();
      await settle(6);
      expect(provider.turns).toBe(1);
      expect(hooks.calls.filter((c) => c.event === "UserPromptSubmit").map((c) => c.ctx.message)).toEqual(["first"]);
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("ok");
      await settle();
      service.flushSync();
    });

    it("Stop during the hook cancels it and gives the draft back", async () => {
      const hooks = fakeHooks((event, _ctx, signal) => (event === "UserPromptSubmit"
        ? new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)))
        : NONE));
      const { service, provider, messages, post } = makeService(undefined, { hooks });
      post({ type: "send", text: "slow one" });
      await settle(4);
      post({ type: "stop" });
      await settle(8);
      expect(provider.turns).toBe(0);
      expect(messages.find((m) => m.type === "sendRefused")).toMatchObject({ reason: "hook", text: "slow one", detail: "cancelled" });
      service.flushSync();
    });
  });

  describe("TurnEnd", () => {
    it("observes a finished turn without being awaited", async () => {
      let started = false;
      const hooks = fakeHooks((event) => {
        if (event === "TurnEnd") { started = true; return new Promise(() => undefined); }
        return NONE;
      });
      const { service, provider, messages, post } = makeService(undefined, { hooks });
      post({ type: "send", text: "hello" });
      await settle(4);
      await vi.waitFor(() => expect(provider.waiting).toBe(true));
      provider.finish("hi");
      await settle(6);
      expect(started).toBe(true);
      expect(hooks.calls.find((c) => c.event === "TurnEnd")!.ctx.outcome).toBe("done");
      // A never-finishing observer must not keep the turn busy.
      expect(messages.filter((m) => m.type === "busy").pop()).toMatchObject({ busy: false });
      service.flushSync();
    });

    it("reports a stopped turn as stopped", async () => {
      const hooks = fakeHooks();
      const { service, provider, post } = makeService(undefined, { hooks });
      post({ type: "send", text: "hello" });
      await settle(4);
      expect(provider.waiting).toBe(true);
      post({ type: "stop" });
      await settle(8);
      expect(hooks.calls.find((c) => c.event === "TurnEnd")!.ctx.outcome).toBe("stopped");
      service.flushSync();
    });
  });

  it("the system prompt tells the model what a hook block means, and is unchanged by having hooks", async () => {
    const a = makeService(undefined, { hooks: fakeHooks() });
    a.post({ type: "send", text: "hi" });
    await settle(6);
    const b = makeService();
    b.post({ type: "send", text: "hi" });
    await settle(6);
    expect(a.provider.requests[0].system).toBe(b.provider.requests[0].system);
    expect(a.provider.requests[0].system).toMatch(/blocked by the user's hook/);
  });

  it("sends the hook list to the extensions panel", async () => {
    const { messages, post } = makeService(undefined, { hooks: fakeHooks() });
    post({ type: "mcpRefresh" });
    await settle(4);
    const defs = messages.filter((m) => m.type === "assistantDefs").pop() as any;
    expect(defs.defs).toMatchObject({ hooksEnabled: true, hooks: [{ name: "gate", event: "PreToolUse" }], hookErrors: [] });
  });
});
