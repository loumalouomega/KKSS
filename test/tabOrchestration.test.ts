import { describe, expect, it } from "vitest";
import {
  meshExportSyncPlan, runCloseTab, runContextLostOffer, runCreateTab, runMeshExportSync, runOpenLatestResults, runSelectTab, runSyncTabs, runWindowClose, screenStateOf,
  type CloseTabDeps, type ContextLostOfferDeps, type CreateTabDeps, type MeshExportSyncDeps, type OpenLatestResultsDeps, type SyncTabsDeps, type WindowCloseDeps,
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

describe("runSyncTabs + screenStateOf", () => {
  function fakeSyncDeps(over: Partial<SyncTabsDeps<FakeHost>> = {}) {
    const events: string[] = [];
    const hosts = new Map<string, FakeHost>([
      ["cad-1", { currentFile: "/m/a.stp" }],
      ["cad-2", { currentFile: "/m/b.stp" }],
    ]);
    const watcher = new Map<string, string>();
    const deps: SyncTabsDeps<FakeHost> = {
      hasWindow: () => true,
      activeTabId: () => "cad-1",
      hostFor: (_m, id) => hosts.get(id),
      hostFile: (h) => h.currentFile,
      hostDirty: () => false,
      setWindowTitle: (t) => { events.push(`title:${t}`); },
      defaultTitle: "KKSS — Keep Kratos Simple Stupid",
      tabsFor: () => [{ id: "cad-1" }, { id: "cad-2" }],
      watcherPathFor: (id) => watcher.get(id),
      rememberWatcherPath: (id, resolved) => { watcher.set(id, resolved); },
      watchTab: (id, m, resolved) => { events.push(`watch:${m}:${id}:${resolved}`); },
      describeOrigin: () => undefined,
      sendTabsState: (s) => { events.push(`send:${s.mode}:${s.tabs.map((t) => t.id).join(",")}:${s.activeTabId}`); },
      saveSessionSoon: () => { events.push("saveSession"); },
      ...over,
    };
    return { deps, events, watcher };
  }

  it("syncs title, arms watchers once per resolved path, sends state, saves session", () => {
    const { deps, events, watcher } = fakeSyncDeps();
    runSyncTabs(deps, "cad");
    expect(events).toEqual([
      "title:a.stp — KKSS",
      "watch:cad:cad-1:/m/a.stp",
      "watch:cad:cad-2:/m/b.stp",
      "send:cad:cad-1,cad-2:cad-1",
      "saveSession",
    ]);
    events.length = 0;
    runSyncTabs(deps, "cad");
    expect(events.filter((e) => e.startsWith("watch:"))).toEqual([]);
    expect(watcher.get("cad-1")).toBe("/m/a.stp");
  });

  it("no window: nothing happens", () => {
    const { deps, events } = fakeSyncDeps({ hasWindow: () => false });
    runSyncTabs(deps, "cad");
    expect(events).toEqual([]);
  });

  it("screenStateOf defaults home/hidden without a window and reads probes with one", () => {
    const base = {
      screen: () => "mesh",
      activeTabId: (m: "cad" | "mesh") => (m === "mesh" ? "mesh-2" : undefined),
      terminalVisible: () => true,
      chatVisible: () => false,
      studyVisible: () => false,
      jobsVisible: () => true,
      projectVisible: () => false,
    };
    const none = screenStateOf({ ...base, hasMain: () => false });
    expect(none.screen).toBe("home");
    expect(none.visible).toEqual({ terminal: false, chat: false, study: false, jobs: false });
    expect(none.activeTabId("mesh")).toBeUndefined();

    const live = screenStateOf({ ...base, hasMain: () => true });
    expect(live.screen).toBe("mesh");
    expect(live.visible).toEqual({ terminal: true, chat: false, study: false, jobs: true, project: false });
    expect(live.activeTabId("mesh")).toBe("mesh-2");
  });
});

describe("runWindowClose", () => {
  function fakeCloseDeps(over: Partial<WindowCloseDeps<string>> = {}) {
    const events: string[] = [];
    const deps: WindowCloseDeps<string> = {
      isHeadlessStopping: () => false,
      dirtyHosts: () => ["h1", "h2"],
      closeMayPrompt: () => true,
      confirmDiscard: async (h) => { events.push(`confirm:${h}`); return true; },
      editorDirty: () => false,
      editorConfirmClose: () => { events.push("editorClose"); },
      destroyWindow: () => { events.push("destroy"); },
      ...over,
    };
    return { deps, events };
  }
  const ev = () => ({ preventDefault: () => {} });

  it("confirms each dirty tab in order, then destroys", async () => {
    const { deps, events } = fakeCloseDeps();
    let prevented = false;
    await runWindowClose(deps, { preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(true);
    expect(events).toEqual(["confirm:h1", "confirm:h2", "destroy"]);
  });

  it("a refused tab aborts before the editor is asked and before destroy", async () => {
    const { deps, events } = fakeCloseDeps({
      confirmDiscard: async (h) => { events.push(`confirm:${h}`); return h !== "h2"; },
    });
    await runWindowClose(deps, ev());
    expect(events).toEqual(["confirm:h1", "confirm:h2"]);
  });

  it("dirty editor takes over the destroy via its own confirmClose", async () => {
    const { deps, events } = fakeCloseDeps({ editorDirty: () => true });
    await runWindowClose(deps, ev());
    expect(events).toEqual(["confirm:h1", "confirm:h2", "editorClose"]);
  });

  it("headless stop and a spent prompt both let the close through untouched", async () => {
    const stopping = fakeCloseDeps({ isHeadlessStopping: () => true });
    let prevented = false;
    await runWindowClose(stopping.deps, { preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(false);
    expect(stopping.events).toEqual([]);

    const spent = fakeCloseDeps({ closeMayPrompt: () => false });
    await runWindowClose(spent.deps, { preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(false);
    expect(spent.events).toEqual([]);
  });
});

describe("meshExportSyncPlan + runMeshExportSync", () => {
  const tabs = [
    { id: "mesh-1", file: "/m/other.vtk", dirty: false },
    { id: "mesh-2", file: "/m/case.vtk", dirty: true },
    { id: "mesh-3", file: "/m/./case.vtk", dirty: false },
  ];

  it("refreshes the first clean tab already showing the resolved path", () => {
    expect(meshExportSyncPlan(tabs, "/m/case.vtk", true)).toEqual({ action: "refresh", tabId: "mesh-3" });
  });

  it("opens a new tab when only a dirty tab matches, and declines unroutable exports", () => {
    expect(meshExportSyncPlan(tabs.slice(0, 2), "/m/case.vtk", true)).toEqual({ action: "open-new" });
    expect(meshExportSyncPlan(tabs, "/m/case.vtk", false)).toEqual({ action: "none" });
    expect(meshExportSyncPlan([], "/m/case.vtk", true)).toEqual({ action: "open-new" });
  });

  function fakeMeshSyncDeps(over: Partial<MeshExportSyncDeps> = {}) {
    const events: string[] = [];
    const deps: MeshExportSyncDeps = {
      hasMain: () => true,
      routableToMesh: () => true,
      existingMeshTabs: () => tabs,
      refreshTab: (id, resolved) => { events.push(`refresh:${id}:${resolved}`); },
      focusMeshTab: (id) => { events.push(`focus:${id}`); },
      openNewMeshTab: (resolved) => { events.push(`new:${resolved}`); },
      syncLayers: (source, resolved) => { events.push(`layers:${source}->${resolved}`); },
      ...over,
    };
    return { deps, events };
  }

  it("refresh path: refresh + focus + layer sync, in order", () => {
    const { deps, events } = fakeMeshSyncDeps();
    runMeshExportSync(deps, { fsPath: "/m/case.vtk", sourcePath: "/m/case.stp" });
    expect(events).toEqual(["refresh:mesh-3:/m/case.vtk", "focus:mesh-3", "layers:/m/case.stp->/m/case.vtk"]);
  });

  it("new-tab path and unroutable/no-window declines", () => {
    const fresh = fakeMeshSyncDeps({ existingMeshTabs: () => [] });
    runMeshExportSync(fresh.deps, { fsPath: "/m/case.vtk", sourcePath: "/m/case.stp" });
    expect(fresh.events).toEqual(["new:/m/case.vtk", "layers:/m/case.stp->/m/case.vtk"]);

    const unroutable = fakeMeshSyncDeps({ routableToMesh: () => false });
    runMeshExportSync(unroutable.deps, { fsPath: "/m/case.vtk", sourcePath: "/m/case.stp" });
    expect(unroutable.events).toEqual([]);

    const noMain = fakeMeshSyncDeps({ hasMain: () => false });
    runMeshExportSync(noMain.deps, { fsPath: "/m/case.vtk", sourcePath: "/m/case.stp" });
    expect(noMain.events).toEqual([]);
  });
});

describe("runContextLostOffer", () => {
  function fakeOfferDeps(over: Partial<ContextLostOfferDeps> = {}) {
    const events: string[] = [];
    let restoreRun: (() => void) | undefined;
    const deps: ContextLostOfferDeps = {
      hasHost: () => true,
      logEvent: (label, file) => { events.push(`log:${label}:${file ?? "-"}`); },
      toastWarning: (text, actionLabel, run) => { events.push(`toast:${text}|${actionLabel}`); restoreRun = run; },
      texts: () => ({ message: "Graphics lost", restoreLabel: "Restore view" }),
      markRestored: () => { events.push("markRestored"); },
      recover: () => { events.push("recover"); },
      ...over,
    };
    return { deps, events, clickRestore: () => restoreRun?.() };
  }

  it("logs, offers, and the click marks restored before recovering", () => {
    const { deps, events, clickRestore } = fakeOfferDeps();
    runContextLostOffer(deps, { label: "CAD viewer", file: "/m/a.stp" });
    expect(events).toEqual(["log:CAD viewer:/m/a.stp", "toast:Graphics lost|Restore view"]);
    clickRestore();
    expect(events.slice(2)).toEqual(["markRestored", "recover"]);
  });

  it("a closed tab offers nothing", () => {
    const { deps, events } = fakeOfferDeps({ hasHost: () => false });
    runContextLostOffer(deps, { label: "Mesh viewer", file: undefined });
    expect(events).toEqual([]);
  });
});

describe("runOpenLatestResults", () => {
  const series = ["case_0_0.vtk", "case_0_1.vtk", "case_0_2.vtk"];

  function fakeLatestDeps(over: Partial<OpenLatestResultsDeps> = {}) {
    const events: string[] = [];
    const deps: OpenLatestResultsDeps = {
      listDir: (dir) => { events.push(`list:${dir}`); return series; },
      existingMeshTabs: () => [],
      openNewMeshTab: (p) => { events.push(`new:${p}`); },
      toastNoResults: (folder) => { events.push(`none:${folder}`); },
      ...over,
    };
    return { deps, events };
  }

  it("no tab showing the series: opens the newest step in a new tab", () => {
    const { deps, events } = fakeLatestDeps();
    runOpenLatestResults(deps, { caseDir: "/case" });
    expect(events).toEqual(["list:/case/vtk_output", "new:/case/vtk_output/case_0_2.vtk"]);
  });

  it("excludeNewest picks the previous step (unfinished run)", () => {
    const { deps, events } = fakeLatestDeps();
    runOpenLatestResults(deps, { caseDir: "/case", excludeNewest: true });
    expect(events).toContain("new:/case/vtk_output/case_0_1.vtk");
  });

  it("a tab already showing the series jumps to the newest frame instead", () => {
    const revealed: string[] = [];
    const { deps, events } = fakeLatestDeps({
      existingMeshTabs: () => [{
        openPanelPaths: () => ["/case/vtk_output/case_0_1.vtk", "/elsewhere/other_0.vtk"],
        revealLatestFrame: (p) => { revealed.push(p); return true; },
      }],
    });
    runOpenLatestResults(deps, { caseDir: "/case" });
    expect(revealed).toEqual(["/case/vtk_output/case_0_1.vtk"]);
    expect(events.some((e) => e.startsWith("new:"))).toBe(false);
  });

  it("reveal declining falls through to a new tab; empty output toasts by folder name", () => {
    const declining = fakeLatestDeps({
      existingMeshTabs: () => [{
        openPanelPaths: () => ["/case/vtk_output/case_0_1.vtk"],
        revealLatestFrame: () => false,
      }],
    });
    runOpenLatestResults(declining.deps, { caseDir: "/case" });
    expect(declining.events).toContain("new:/case/vtk_output/case_0_2.vtk");

    const empty = fakeLatestDeps({ listDir: () => { throw new Error("ENOENT"); } });
    runOpenLatestResults(empty.deps, { caseDir: "/case", outputFolder: "design_fields" });
    expect(empty.events).toEqual(["none:design_fields"]); // overridden listDir throws before recording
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
