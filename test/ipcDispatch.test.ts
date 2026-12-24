import { describe, expect, it } from "vitest";
import {
  dropPathsOf, initialStateOf, runDropFiles, runHomeMessage, runShellMessage, runTabsMessage, toolResultText, workflowResultValue,
  type DropFilesDeps, type HomeMessageDeps, type ShellMessageDeps, type TabsMessageDeps,
} from "../app/main/services/ipcDispatch";

describe("initialStateOf", () => {
  it("assembles mode/theme/orientation/tabsWidth from the supplied reads", () => {
    expect(initialStateOf("mesh", {
      theme: () => "dark",
      flowgraphOrientation: () => "vertical",
      tabsWidth: () => 240,
    })).toEqual({ mode: "mesh", theme: "dark", flowgraphOrientation: "vertical", tabsWidth: 240 });
  });
});

describe("dropPathsOf", () => {
  it("keeps absolute string paths from single or list payloads", () => {
    expect(dropPathsOf("/m/a.stp")).toEqual(["/m/a.stp"]);
    expect(dropPathsOf(["/m/a.stp", "relative.stp", 42, "/m/b.stp", null])).toEqual(["/m/a.stp", "/m/b.stp"]);
    expect(dropPathsOf(undefined)).toEqual([]);
    expect(dropPathsOf([])).toEqual([]);
  });
});

describe("runDropFiles", () => {
  function fakeDropDeps(over: Partial<DropFilesDeps> = {}) {
    const events: string[] = [];
    const deps: DropFilesDeps = {
      openFirst: async (p) => { events.push(`first:${p}`); },
      modeFor: (p) => (p.endsWith(".xyz") ? undefined : "cad"),
      reportUnsupported: (p) => { events.push(`unsupported:${p}`); },
      createTabFor: (m) => { events.push(`newtab:${m}`); return `${m}-9`; },
      openInTab: (m, id, p) => { events.push(`open:${m}:${id}:${p}`); },
      trackStaged: (p) => { events.push(`track:${p}`); },
      recordRecent: (p, m) => { events.push(`recent:${m}:${p}`); },
      syncTabs: (m) => { events.push(`sync:${m}`); },
      ...over,
    };
    return { deps, events };
  }

  it("first file replaces, extras open in new tabs, unroutable extras reported", async () => {
    const { deps, events } = fakeDropDeps();
    await runDropFiles(deps, ["/m/a.stp", "/m/b.stp", "/m/c.xyz"]);
    expect(events).toEqual([
      "first:/m/a.stp",
      "newtab:cad", "open:cad:cad-9:/m/b.stp", "track:/m/b.stp", "recent:cad:/m/b.stp", "sync:cad",
      "unsupported:/m/c.xyz",
    ]);
  });

  it("empty list is a no-op", async () => {
    const { deps, events } = fakeDropDeps();
    await runDropFiles(deps, []);
    expect(events).toEqual([]);
  });
});

interface FakeItem {
  tag: string;
}

function fakeHomeDeps(over: Partial<HomeMessageDeps<FakeItem>> = {}) {
  const events: string[] = [];
  const item: FakeItem = { tag: "item-1" };
  const deps: HomeMessageDeps<FakeItem> = {
    hasMain: () => true,
    replayHomeState: () => { events.push("replay"); },
    listedRecovery: (key) => (key === "k1" ? item : undefined),
    restoreRecovery: (key) => { events.push(`restore:${key}`); },
    showInFolder: (p) => { events.push(`show:${p}`); },
    recoveryListPath: (i) => `/dir/${i.tag}`,
    discardRecovery: async (i) => { events.push(`discard:${i.tag}`); },
    pushRecovery: async () => { events.push("pushRecovery"); },
    checkEnvironment: () => { events.push("env"); },
    setUserPrediction: async (args) => { void args; return { prediction: null }; },
    callAppTool: async (tool) => {
      events.push(`tool:${tool}`);
      return { content: [{ type: "text", text: "{\"ok\":true}" }] };
    },
    sendWorkflowResult: (v) => { events.push(`result:${JSON.stringify(v)}`); },
    sendWorkflowError: (m) => { events.push(`werr:${m}`); },
    pushWorkflows: async () => { events.push("pushWorkflows"); },
    queueTaskOutput: async (id) => ({ taskId: id, tail: "abc" }),
    sendQueueTaskOutput: (v) => { events.push(`queue:${JSON.stringify(v)}`); },
    wizardStart: (kind, id) => { events.push(`wizard:${kind}:${id}`); },
    installKratosSolver: () => { events.push("install"); },
    retrySimulationTools: async () => { events.push("retry"); },
    openRecentEntry: (p, m) => { events.push(`recent:${m}:${p}`); },
    clearRecents: () => { events.push("clearRecents"); },
    chooseProjectRoot: () => { events.push("chooseRoot"); },
    clearProjectRoot: () => { events.push("clearRoot"); },
    setScreen: (s) => { events.push(`screen:${s}`); },
    openEditor: () => { events.push("editor"); },
    openSettings: () => { events.push("settings"); },
    showAbout: () => { events.push("about"); },
    ...over,
  };
  return { deps, events, item };
}

describe("runHomeMessage", () => {
  it("ignores foreign senders and a missing main window", () => {
    const foreign = fakeHomeDeps();
    runHomeMessage(foreign.deps, true, false, { type: "homeReady" });
    expect(foreign.events).toEqual([]);

    const noMain = fakeHomeDeps();
    runHomeMessage(noMain.deps, false, true, { type: "homeReady" });
    expect(noMain.events).toEqual([]);
  });

  it("homeReady replays home state", () => {
    const { deps, events } = fakeHomeDeps();
    runHomeMessage(deps, true, true, { type: "homeReady" });
    expect(events).toEqual(["replay"]);
  });

  it("recovery actions resolve only listed keys", async () => {
    const { deps, events } = fakeHomeDeps();
    runHomeMessage(deps, true, true, { type: "recoveryRestore", key: "k1" });
    runHomeMessage(deps, true, true, { type: "recoveryShow", key: "k1" });
    runHomeMessage(deps, true, true, { type: "recoveryDiscard", key: "k1" });
    runHomeMessage(deps, true, true, { type: "recoveryRestore", key: "gone" });
    runHomeMessage(deps, true, true, { type: "recoveryRestore", key: 42 });
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual(["restore:k1", "show:/dir/item-1", "discard:item-1", "pushRecovery"]);
  });

  it("workflow answers parsed-or-raw and refreshes workflows; errors answer on the error channel", async () => {
    const { deps, events } = fakeHomeDeps();
    runHomeMessage(deps, true, true, { type: "workflow", tool: "app__x", args: {} });
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual(["tool:app__x", 'result:{"ok":true}', "pushWorkflows"]);

    const failing = fakeHomeDeps({
      callAppTool: async () => { throw new Error("boom"); },
    });
    runHomeMessage(failing.deps, true, true, { type: "workflow", tool: "app__x", args: {} });
    await new Promise((r) => setTimeout(r, 0));
    expect(failing.events).toEqual(["werr:Error: boom"]);
  });

  it("queueTaskOutput forwards values and shapes errors with the task id", async () => {
    const { deps, events } = fakeHomeDeps();
    runHomeMessage(deps, true, true, { type: "queueTaskOutput", taskId: "t1", offset: 12 });
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual(['queue:{"taskId":"t1","tail":"abc"}']);

    const failing = fakeHomeDeps({
      queueTaskOutput: async () => { throw new Error("nope"); },
    });
    runHomeMessage(failing.deps, true, true, { type: "queueTaskOutput", taskId: "t2" });
    await new Promise((r) => setTimeout(r, 0));
    expect(failing.events).toEqual(['queue:{"taskId":"t2","error":"Error: nope"}']);

    const blank = fakeHomeDeps();
    runHomeMessage(blank.deps, true, true, { type: "queueTaskOutput", taskId: "" });
    expect(blank.events).toEqual([]);
  });

  it("simple routes and action switch", () => {
    const { deps, events } = fakeHomeDeps();
    runHomeMessage(deps, true, true, { type: "checkEnvironment" });
    runHomeMessage(deps, true, true, { type: "installKratosSolver" });
    runHomeMessage(deps, true, true, { type: "openRecent", path: "/m/a.stp", mode: "cad" });
    runHomeMessage(deps, true, true, { type: "clearRecents" });
    runHomeMessage(deps, true, true, { type: "chooseProjectRoot" });
    runHomeMessage(deps, true, true, { type: "clearProjectRoot" });
    runHomeMessage(deps, true, true, { type: "wizardStart", kind: "example", id: "ex1" });
    runHomeMessage(deps, true, true, { type: "wizardStart", kind: "bogus", id: "x" });
    runHomeMessage(deps, true, true, { type: "action", action: "preprocessing" });
    runHomeMessage(deps, true, true, { type: "action", action: "editor" });
    runHomeMessage(deps, true, true, { type: "action", action: "settings" });
    runHomeMessage(deps, true, true, { type: "bogus" });
    expect(events).toEqual([
      "env", "install", "recent:cad:/m/a.stp", "clearRecents", "chooseRoot", "clearRoot",
      "wizard:example:ex1", "screen:cad", "editor", "settings",
    ]);
  });

  function fakeShellDeps(over: Partial<ShellMessageDeps> = {}) {
    const events: string[] = [];
    const deps: ShellMessageDeps = {
      hasWindow: () => true,
      publishJobs: () => { events.push("publishJobs"); },
      pushPanels: () => { events.push("pushPanels"); },
      markShellUp: () => { events.push("shellUp"); },
      flushShellUpCallbacks: () => { events.push("flushCallbacks"); },
      currentScreen: () => "cad",
      currentZoom: () => 1.25,
      sendScreen: (s) => { events.push(`screen:${s}`); },
      sendZoom: (f) => { events.push(`zoom:${f}`); },
      pushProjectRoot: () => { events.push("pushRoot"); },
      takeDeferredToast: () => ({ kind: "warning", text: "deferred!" }),
      toast: (kind, text) => { events.push(`toast:${kind}:${text}`); },
      setScreen: (s) => { events.push(`screen:${s}`); },
      toggleTerminal: () => { events.push("toggleTerminal"); },
      toggleJobs: () => { events.push("toggleJobs"); },
      stopRuns: () => { events.push("stopRuns"); },
      toggleStudy: () => { events.push("toggleStudy"); },
      toggleProject: () => { events.push("toggleProject"); },
      markBellSeen: () => { events.push("bellSeen"); },
      resetBellThrottle: () => { events.push("bellReset"); },
      terminalVisible: () => false,
      showWarnings: () => { events.push("showWarnings"); },
      toggleChat: () => { events.push("toggleChat"); },
      activeHostFile: () => undefined,
      openEditorPath: (p) => { events.push(`openEditor:${p}`); },
      toastNoFileOpen: () => { events.push("noFileToast"); },
      openFileForCurrentMode: () => { events.push("openFile"); },
      setUiZoom: (f) => { events.push(`zoomSet:${f}`); },
      handleToastButton: (id, b) => { events.push(`toastButton:${id}:${b}`); },
      chooseProjectRoot: () => { events.push("chooseRoot"); },
      ...over,
    };
    return { deps, events };
  }

  function fakeTabsDeps(over: Partial<TabsMessageDeps> = {}) {
    const events: string[] = [];
    const deps: TabsMessageDeps = {
      hasWindow: () => true,
      currentScreen: () => "home",
      sendScreen: (s) => { events.push(`screen:${s}`); },
      syncTabs: (m) => { events.push(`sync:${m}`); },
      newTab: (m) => { events.push(`new:${m}`); },
      closeTab: (m, id) => { events.push(`close:${m}:${id}`); },
      selectTab: (m, id) => { events.push(`select:${m}:${id}`); },
      reorderTab: (m, id, to) => { events.push(`reorder:${m}:${id}:${to}`); },
      toggleSplit: (m, id) => { events.push(`split:${m}:${id}`); },
      showTabContextMenu: (m, id) => { events.push(`menu:${m}:${id}`); },
      recordTabsWidth: (w) => { events.push(`width:${w}`); },
      ...over,
    };
    return { deps, events };
  }

  it("shellReady replays panels/screen/zoom/root and any deferred toast", () => {
    const { deps, events } = fakeShellDeps();
    runShellMessage(deps, true, { type: "shellReady" });
    expect(events).toEqual([
      "publishJobs", "pushPanels", "shellUp", "flushCallbacks", "screen:cad", "zoom:1.25",
      "pushRoot", "toast:warning:deferred!",
    ]);
  });

  it("sender-gated shell cases honour fromShell; bell reveals the terminal only when hidden", () => {
    const foreign = fakeShellDeps();
    runShellMessage(foreign.deps, false, { type: "toggleJobs" });
    runShellMessage(foreign.deps, false, { type: "bellOpened" });
    expect(foreign.events).toEqual([]);

    const own = fakeShellDeps();
    runShellMessage(own.deps, true, { type: "toggleJobs" });
    runShellMessage(own.deps, true, { type: "bellOpened" });
    expect(own.events).toEqual(["toggleJobs", "bellSeen", "bellReset", "toggleTerminal", "showWarnings", "pushPanels"]);

    const visible = fakeShellDeps({ terminalVisible: () => true });
    runShellMessage(visible.deps, true, { type: "bellOpened" });
    expect(visible.events).not.toContain("toggleTerminal");
  });

  it("unguarded shell cases route one-to-one; editCurrentFile warns without a file", () => {
    const { deps, events } = fakeShellDeps();
    runShellMessage(deps, false, { type: "setMode", mode: "mesh" });
    runShellMessage(deps, false, { type: "goHome" });
    runShellMessage(deps, false, { type: "toggleTerminal" });
    runShellMessage(deps, false, { type: "setZoom", factor: 1.5 });
    runShellMessage(deps, false, { type: "toastButton", id: 7, button: "Show" });
    runShellMessage(deps, false, { type: "editCurrentFile" });
    expect(events).toEqual(["screen:mesh", "screen:home", "toggleTerminal", "zoomSet:1.5", "toastButton:7:Show", "noFileToast"]);
  });

  it("no window: shell and tabs messages are dropped", () => {
    const shell = fakeShellDeps({ hasWindow: () => false });
    runShellMessage(shell.deps, true, { type: "toggleTerminal" });
    expect(shell.events).toEqual([]);

    const tabs = fakeTabsDeps({ hasWindow: () => false });
    runTabsMessage(tabs.deps, true, { type: "newTab", mode: "cad" });
    expect(tabs.events).toEqual([]);
  });

  it("reorderTab and toggleSplit route with validation", () => {
    const { deps, events } = fakeTabsDeps();
    runTabsMessage(deps, true, { type: "reorderTab", mode: "cad", tabId: "cad-2", toIndex: 0 });
    runTabsMessage(deps, true, { type: "reorderTab", mode: "cad", tabId: "cad-2", toIndex: "left" });
    runTabsMessage(deps, true, { type: "toggleSplit", mode: "mesh", tabId: "mesh-1" });
    runTabsMessage(deps, true, { type: "toggleSplit", mode: "mesh", tabId: 42 });
    expect(events).toEqual(["reorder:cad:cad-2:0", "split:mesh:mesh-1"]);
  });

  it("tabsReady replays screen + both strips; foreign tab-strip senders are ignored", () => {
    const { deps, events } = fakeTabsDeps();
    runTabsMessage(deps, true, { type: "tabsReady" });
    runTabsMessage(deps, true, { type: "closeTab", mode: "mesh", tabId: "mesh-2" });
    runTabsMessage(deps, true, { type: "tabsWidth", width: 180 });
    expect(events).toEqual(["screen:home", "sync:cad", "sync:mesh", "close:mesh:mesh-2", "width:180"]);

    const foreign = fakeTabsDeps();
    runTabsMessage(foreign.deps, false, { type: "newTab", mode: "cad" });
    expect(foreign.events).toEqual([]);
  });

  it("workflow result helpers join text and parse-or-raw", () => {
    const content = [{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }];
    expect(toolResultText(content)).toBe("a\nb");
    expect(workflowResultValue([{ type: "text", text: "{\"n\":1}" }])).toEqual({ n: 1 });
    expect(workflowResultValue([{ type: "text", text: "plain" }])).toBe("plain");
  });
});
