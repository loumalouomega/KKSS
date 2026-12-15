import { describe, expect, it } from "vitest";
import {
  runCloseTab, runCreateTab, runSelectTab, type CloseTabDeps, type CreateTabDeps,
} from "../app/main/services/tabOrchestration";

interface FakeHost {
  currentFile?: string;
  disposed?: boolean;
}

function fakeCreateDeps(over: Partial<CreateTabDeps<string>> = {}) {
  const events: string[] = [];
  const deps: CreateTabDeps<string> = {
    hasMain: () => true,
    openTabView: (mode) => { events.push(`open:${mode}`); return { id: `${mode}-1`, view: `view:${mode}` }; },
    constructCadHost: (tab) => { events.push(`cad:${tab.id}`); },
    constructMeshHost: (tab) => { events.push(`mesh:${tab.id}`); },
    ensureMeshShared: () => { events.push("shared"); },
    pipeConsole: (mode, view) => { events.push(`console:${mode}:${view}`); },
    setActiveTab: (mode, id) => { events.push(`activate:${mode}:${id}`); },
    syncTabs: (mode) => { events.push(`sync:${mode}`); },
    ...over,
  };
  return { deps, events };
}

describe("runCreateTab", () => {
  it("cad: view + host together, console piped, activated, synced", () => {
    const { deps, events } = fakeCreateDeps();
    const tab = runCreateTab(deps, "cad");
    expect(tab.id).toBe("cad-1");
    expect(events).toEqual(["open:cad", "cad:cad-1", "console:cad:view:cad", "activate:cad:cad-1", "sync:cad"]);
  });

  it("mesh: shared services ensured exactly before host construction", () => {
    const { deps, events } = fakeCreateDeps();
    runCreateTab(deps, "mesh");
    expect(events).toEqual(["open:mesh", "shared", "mesh:mesh-1", "console:mesh:view:mesh", "activate:mesh:mesh-1", "sync:mesh"]);
  });

  it("throws before opening anything when the main window is not ready", () => {
    const { deps, events } = fakeCreateDeps({ hasMain: () => false });
    expect(() => runCreateTab(deps, "cad")).toThrow("main window not ready");
    expect(events).toEqual([]);
  });
});

function fakeCloseDeps(over: Partial<CloseTabDeps<FakeHost>> = {}) {
  const events: string[] = [];
  const host: FakeHost = { currentFile: "/m/case.stp" };
  const state = {
    active: "cad-1" as string | undefined,
    remaining: [{ id: "cad-0" }] as Array<{ id: string }>,
  };
  const deps: CloseTabDeps<FakeHost> = {
    hasMain: () => true,
    hostFor: () => host,
    confirmDiscard: async () => { events.push("confirm"); return true; },
    disposeHost: (h) => { h.disposed = true; events.push("dispose"); },
    forgetHost: (_m, id) => { events.push(`forgetHost:${id}`); },
    forgetPendingCloud: (id) => { events.push(`pending:${id}`); },
    forgetWatcherTab: (id) => { events.push(`watcherForget:${id}`); },
    unwatchTab: (id) => { events.push(`unwatch:${id}`); },
    clearUnresponsive: (m, id) => { events.push(`responsive:${m}:${id}`); },
    closeViewTab: (m, id) => { events.push(`closeView:${m}:${id}`); state.active = undefined; },
    untrackIfOrphaned: (f) => { events.push(`untrack:${f}`); },
    activeTabId: () => state.active,
    remainingTabs: () => state.remaining,
    setActiveTab: (m, id) => { events.push(`activate:${m}:${id}`); state.active = id; },
    syncTabs: (m) => { events.push(`sync:${m}`); },
    ...over,
  };
  return { deps, events, host, state };
}

describe("runCloseTab", () => {
  it("happy path: confirm → dispose → forget registries → close view → untrack → sibling activation → sync", async () => {
    const { deps, events, host } = fakeCloseDeps();
    await runCloseTab(deps, { mode: "cad", tabId: "cad-1" });
    expect(host.disposed).toBe(true);
    expect(events).toEqual([
      "confirm", "dispose", "forgetHost:cad-1", "pending:cad-1", "watcherForget:cad-1",
      "unwatch:cad-1", "responsive:cad:cad-1", "closeView:cad:cad-1", "untrack:/m/case.stp",
      "activate:cad:cad-0", "sync:cad",
    ]);
  });

  it("refused confirmation leaves everything untouched", async () => {
    const { deps, events, host } = fakeCloseDeps({ confirmDiscard: async () => false });
    await runCloseTab(deps, { mode: "cad", tabId: "cad-1" });
    expect(host.disposed).toBeUndefined();
    expect(events).toEqual([]);
  });

  it("no active sibling left: no activation, still synced; file-less host skips untrack", async () => {
    const { deps, events, state } = fakeCloseDeps({
      remainingTabs: () => [],
      hostFor: () => ({}) as FakeHost,
    });
    await runCloseTab(deps, { mode: "mesh", tabId: "mesh-9" });
    expect(events).not.toContain("untrack:/m/case.stp");
    expect(events.some((e) => e.startsWith("activate:"))).toBe(false);
    expect(events).toContain("sync:mesh");
    expect(state.active).toBeUndefined();
  });

  it("no main window: nothing happens", async () => {
    const { deps, events } = fakeCloseDeps({ hasMain: () => false });
    await runCloseTab(deps, { mode: "cad", tabId: "cad-1" });
    expect(events).toEqual([]);
  });
});

describe("runSelectTab", () => {
  it("activates, syncs, then runs the shared-layer sync for the focused tab", () => {
    const events: string[] = [];
    runSelectTab({
      hasMain: () => true,
      setActiveTab: (m, id) => { events.push(`activate:${m}:${id}`); },
      syncTabs: (m) => { events.push(`sync:${m}`); },
      syncSharedLayersFor: (m, id) => { events.push(`layers:${m}:${id}`); },
    }, { mode: "mesh", tabId: "mesh-3" });
    expect(events).toEqual(["activate:mesh:mesh-3", "sync:mesh", "layers:mesh:mesh-3"]);
  });
});
