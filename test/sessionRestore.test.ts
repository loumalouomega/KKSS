import { describe, expect, it } from "vitest";
import { currentSessionOf, runRestoreSession, type CaptureSessionDeps, type RestoreSessionDeps } from "../app/main/services/sessionRestore";
import type { RestorePlan } from "../app/main/services/sessionCore";

interface Ref {
  provider: string;
  name: string;
}

const plan = (over: Partial<RestorePlan> = {}): RestorePlan => ({
  cad: {
    slots: [{ path: "/m/a.stp" }, { path: "/m/b.stp", ref: { provider: "drive", name: "b.stp" } as never }],
    activeFile: "/m/b.stp",
  },
  mesh: { slots: [], activeFile: null },
  screen: "cad",
  terminal: true,
  chat: false,
  jobs: false,
  missing: 2,
  ...over,
});

function fakeRestoreDeps(over: Partial<RestoreSessionDeps<Ref>> = {}) {
  const events: string[] = [];
  let counter = 0;
  const deps: RestoreSessionDeps<Ref> = {
    hasMain: () => true,
    restoreEnabled: () => true,
    loadPlan: () => plan(),
    setRestoring: (v) => { events.push(`restoring:${v}`); },
    starterTabId: () => "cad-starter",
    createTab: (mode) => { const id = `${mode}-new${++counter}`; events.push(`create:${mode}:${id}`); return { id }; },
    hasCloudLayer: () => true,
    rememberPendingCloud: (id, entry) => { events.push(`pending:${id}:${entry.path}:${entry.ref.provider}`); },
    closeTab: (mode, id) => { events.push(`close:${mode}:${id}`); },
    openPathFor: (mode, id, file) => { events.push(`open:${mode}:${id}:${file}`); },
    trackIfStaged: (f) => { events.push(`track:${f}`); },
    setActiveTab: (mode, id) => { events.push(`activate:${mode}:${id}`); },
    syncTabs: (mode) => { events.push(`sync:${mode}`); },
    setScreen: (s) => { events.push(`screen:${s}`); },
    panelVisible: () => false,
    togglePanel: (kind) => { events.push(`toggle:${kind}`); },
    focusActiveTabView: (s) => { events.push(`focus:${s}`); },
    toastMissing: (n) => { events.push(`missing:${n}`); },
    whenShellUp: (run) => { events.push("whenShellUp"); run(); },
    scheduleCloudFills: (fills) => { events.push(`fills:${fills.map((f) => f.tabId).join(",")}`); },
    saveSessionSoon: () => { events.push("saveSoon"); },
    ...over,
  };
  return { deps, events };
}

describe("currentSessionOf", () => {
  const ref = { provider: "drive", accountId: "a", itemId: "i1", name: "b.stp" };

  function fakeCaptureDeps(over: Partial<CaptureSessionDeps> = {}) {
    const files = new Map<string, string | undefined>([
      ["cad-1", "/m/a.stp"],
      ["mesh-1", "/m/c.vtk"],
    ]);
    const deps: CaptureSessionDeps = {
      tabsFor: (mode) => (mode === "cad" ? [{ id: "cad-1" }, { id: "cad-2" }] : [{ id: "mesh-1" }]),
      activeTabId: (mode) => (mode === "cad" ? "cad-2" : "mesh-1"),
      hostFile: (_m, id) => files.get(id),
      pendingCloudFor: () => undefined,
      cloudRefFor: (f) => (f === "/m/b.stp" ? ref : undefined),
      screen: () => "editor",
      terminalVisible: () => true,
      chatVisible: () => false,
      jobsVisible: () => true,
      studyVisible: () => false,
      projectVisible: () => true,
      panelSizes: () => ({ terminalHeight: 300, sidebarWidth: 320 }),
      windowBounds: () => ({ x: 0, y: 0, width: 1280, height: 800, maximized: true }),
      ...over,
    };
    return { deps };
  }

  it("captures files in tab order, degrades editor screen to home, carries panels/window", () => {
    const { deps } = fakeCaptureDeps();
    const state = currentSessionOf(deps);
    expect(state.cad.files).toEqual(["/m/a.stp"]);
    expect(state.cad.activeFile).toBeNull();
    expect(state.mesh.files).toEqual(["/m/c.vtk"]);
    expect(state.mesh.activeFile).toBe("/m/c.vtk");
    expect(state.screen).toBe("home"); // editor degrades at capture time
    expect(state.terminal).toBe(true);
    expect(state.jobs).toBe(true);
    expect(state.project).toBe(true);
    expect(state.window).toMatchObject({ width: 1280, maximized: true });
    expect(state.panels).toMatchObject({ terminalHeight: 300 });
  });

  it("a blank tab awaiting a cloud download keeps its saved path and ref", () => {
    const { deps } = fakeCaptureDeps({
      pendingCloudFor: (tabId) => (tabId === "cad-2" ? { path: "/m/b.stp", ref } : undefined),
      activeTabId: (mode) => (mode === "cad" ? "cad-2" : "mesh-1"),
    });
    const state = currentSessionOf(deps);
    expect(state.cad.files).toEqual(["/m/a.stp", "/m/b.stp"]);
    expect(state.cad.activeFile).toBe("/m/b.stp");
    expect(state.cad.cloud?.["/m/b.stp"]).toMatchObject({ provider: "drive", itemId: "i1" });
  });

  it("staged files carry their cloud origin ref", () => {
    const { deps } = fakeCaptureDeps({
      hostFile: (_m, id) => (id === "cad-1" ? "/m/b.stp" : id === "mesh-1" ? "/m/c.vtk" : undefined),
    });
    const state = currentSessionOf(deps);
    expect(state.cad.cloud?.["/m/b.stp"]).toMatchObject({ provider: "drive" });
    expect(state.mesh.cloud).toBeUndefined();
  });
});

describe("runRestoreSession", () => {
  it("restores slots per mode, closes starters, focuses the active file, schedules fills", () => {
    const { deps, events } = fakeRestoreDeps();
    expect(runRestoreSession(deps, { hasLaunchFile: false })).toBe(true);
    expect(events).toEqual([
      "restoring:true",
      "create:cad:cad-new1", "open:cad:cad-new1:/m/a.stp", "track:/m/a.stp",
      "create:cad:cad-new2", "pending:cad-new2:/m/b.stp:drive",
      "close:cad:cad-starter", "activate:cad:cad-new2", "sync:cad",
      "screen:cad", "toggle:terminal", "focus:cad",
      "restoring:false", "missing:2", "whenShellUp", "fills:cad-new2", "saveSoon",
    ]);
  });

  it("launch file wins the screen and the refocus; panels stay toggle-guarded", () => {
    const { deps, events } = fakeRestoreDeps({ panelVisible: () => true });
    runRestoreSession(deps, { hasLaunchFile: true });
    expect(events).not.toContain("screen:cad");
    expect(events).not.toContain("focus:cad");
    expect(events.some((e) => e.startsWith("toggle:"))).toBe(false);
  });

  it("cloud slots without a cloud layer are dropped like missing files", () => {
    const { deps, events } = fakeRestoreDeps({ hasCloudLayer: () => false });
    runRestoreSession(deps, { hasLaunchFile: false });
    expect(events).toContain("close:cad:cad-new2");
    expect(events.some((e) => e.startsWith("pending:"))).toBe(false);
    expect(events.some((e) => e.startsWith("fills:"))).toBe(false);
  });

  it("no main, disabled setting, or empty plan refuses without side effects", () => {
    const noMain = fakeRestoreDeps({ hasMain: () => false });
    expect(runRestoreSession(noMain.deps, { hasLaunchFile: false })).toBe(false);
    expect(noMain.events).toEqual([]);

    const disabled = fakeRestoreDeps({ restoreEnabled: () => false });
    expect(runRestoreSession(disabled.deps, { hasLaunchFile: false })).toBe(false);
    expect(disabled.events).toEqual([]);

    const empty = fakeRestoreDeps({ loadPlan: () => undefined });
    expect(runRestoreSession(empty.deps, { hasLaunchFile: false })).toBe(false);
    expect(empty.events).toEqual([]);
  });

  it("modes with no slots are skipped entirely (no starter close, no sync)", () => {
    const { deps, events } = fakeRestoreDeps({
      loadPlan: () => plan({ cad: { slots: [], activeFile: null }, mesh: { slots: [], activeFile: null }, missing: 0 }),
    });
    runRestoreSession(deps, { hasLaunchFile: false });
    expect(events).toEqual([
      "restoring:true", "screen:cad", "toggle:terminal", "focus:cad", "restoring:false", "saveSoon",
    ]);
  });
});
