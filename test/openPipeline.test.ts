import { describe, expect, it, vi } from "vitest";
import { documentReplacementQueue } from "../app/main/services/documentReplacement";
import { runConfirmDiscardTab, runExampleRequest, runLaunchFile, runOpenFile, runReportUnsupported, type ExampleRequestDeps, type LaunchFileDeps, type ReportUnsupportedDeps, type RunOpenFileDeps } from "../app/main/services/openPipeline";

interface FakeHost {
  currentFile?: string;
}

function fakeOpenDeps(over: Partial<RunOpenFileDeps<FakeHost>> = {}) {
  const events: string[] = [];
  const host: FakeHost = { currentFile: "/m/old.stp" };
  const deps: RunOpenFileDeps<FakeHost> = {
    hasMain: () => true,
    modeFor: () => "cad",
    reportUnsupported: (p) => { events.push(`unsupported:${p}`); },
    confirmLarge: async () => true,
    activeTab: () => ({ tabId: "cad-1", host }),
    markPending: () => { events.push("mark"); },
    unmarkPending: () => { events.push("unmark"); },
    isWindowAlive: () => true,
    hostStillCurrent: () => true,
    hostFile: (h) => h.currentFile,
    activeTabMatches: () => true,
    replaceDocument: documentReplacementQueue(),
    confirmDiscard: async () => true,
    beginOpen: () => { events.push("begin"); },
    openPath: (_h, p) => { events.push(`open:${p}`); host.currentFile = p; },
    trackIfStaged: () => { events.push("track"); },
    untrackPath: (p) => { events.push(`untrack:${p}`); },
    isOpenAnywhere: () => false,
    recordRecent: (p, m) => { events.push(`recent:${m}:${p}`); },
    logOpened: (m, n) => { events.push(`log:${m}:${n}`); },
    focusTab: (m, id) => { events.push(`focus:${m}:${id}`); },
    setScreen: (m) => { events.push(`screen:${m}`); },
    syncSharedLayers: () => { events.push("sync"); },
    toastError: (m) => { events.push(`error:${m}`); },
    ...over,
  };
  return { deps, events, host };
}

describe("runOpenFile", () => {
  it("happy path: confirm-less replace records, focuses and syncs in order", async () => {
    const { deps, events } = fakeOpenDeps();
    const opened = await runOpenFile(deps, { fsPath: "/m/new.stp" });
    expect(opened).toBe(true);
    expect(events).toEqual([
      "mark", "begin", "open:/m/new.stp", "track", "untrack:/m/old.stp",
      "recent:cad:/m/new.stp", "log:cad:new.stp", "focus:cad:cad-1", "screen:cad", "sync", "unmark",
    ]);
  });

  it("unsupported mode reports and opens nothing; large-file decline stops before tabs", async () => {
    const unsupported = fakeOpenDeps({ modeFor: () => undefined });
    expect(await runOpenFile(unsupported.deps, { fsPath: "/m/x.xyz" })).toBe(false);
    expect(unsupported.events).toEqual(["unsupported:/m/x.xyz"]);

    const declined = fakeOpenDeps({ confirmLarge: async () => false });
    expect(await runOpenFile(declined.deps, { fsPath: "/m/big.stp" })).toBe(false);
    expect(declined.events).toEqual([]);
  });

  it("no main window or no active host refuses", async () => {
    const noMain = fakeOpenDeps({ hasMain: () => false });
    expect(await runOpenFile(noMain.deps, { fsPath: "/m/new.stp" })).toBe(false);
    expect(noMain.events).toEqual([]);

    const noHost = fakeOpenDeps({ activeTab: () => undefined });
    expect(await runOpenFile(noHost.deps, { fsPath: "/m/new.stp" })).toBe(false);
    expect(noHost.events).toEqual([]);
  });

  it("stale host (file changed under the queue) aborts without recording", async () => {
    const { deps, events, host } = fakeOpenDeps({ hostStillCurrent: () => false });
    expect(await runOpenFile(deps, { fsPath: "/m/new.stp" })).toBe(false);
    expect(events).toEqual(["mark", "unmark"]);
    expect(host.currentFile).toBe("/m/old.stp");
  });

  it("discard declined (dirty tab kept) leaves the document and records nothing", async () => {
    const { deps, events, host } = fakeOpenDeps({ confirmDiscard: async () => false });
    expect(await runOpenFile(deps, { fsPath: "/m/new.stp" })).toBe(false);
    expect(events).toEqual(["mark", "unmark"]);
    expect(host.currentFile).toBe("/m/old.stp");
  });

  it("previous file still open elsewhere is not untracked", async () => {
    const { deps, events } = fakeOpenDeps({ isOpenAnywhere: () => true });
    await runOpenFile(deps, { fsPath: "/m/new.stp" });
    expect(events).not.toContain("untrack:/m/old.stp");
  });

  it("forced mode skips the router", async () => {
    const modeFor = vi.fn(() => "mesh" as const);
    const { deps, events } = fakeOpenDeps({ modeFor });
    await runOpenFile(deps, { fsPath: "/m/new.stp", forcedMode: "cad" });
    expect(modeFor).not.toHaveBeenCalled();
    expect(events).toContain("recent:cad:/m/new.stp");
  });
});

describe("runConfirmDiscardTab", () => {
  const texts = () => ({
    saveChanges: "Save changes to {0}?",
    detail: "Edits stay beside {0}.",
    save: "Save",
    dontSave: "Don't Save",
    cancel: "Cancel",
    thisDocument: "this document",
  });

  function fakeDiscardDeps(over: Record<string, unknown> = {}) {
    const events: string[] = [];
    const base = {
      hasMain: () => true,
      isDirty: () => true,
      isCad: () => true,
      texts,
      showDialog: async (a: { message: string; detail?: string; buttons: [string, string, string] }) => {
        events.push(`dialog:${a.message}|${a.detail ?? "-"}|${a.buttons.join("/")}`);
        return 2;
      },
      flushSidecars: async () => { events.push("flush"); },
      saveDocument: async () => { events.push("save"); },
      toastError: (m: string) => { events.push(`error:${m}`); },
      ...over,
    };
    return { base, events };
  }

  const cadHost = { currentFile: "/m/case.stp" };

  it("clean tab or no window proceeds silently", async () => {
    const clean = fakeDiscardDeps({ isDirty: () => false });
    expect(await runConfirmDiscardTab(clean.base as never, cadHost)).toBe(true);
    expect(clean.events).toEqual([]);

    const noMain = fakeDiscardDeps({ hasMain: () => false });
    expect(await runConfirmDiscardTab(noMain.base as never, cadHost)).toBe(true);
    expect(noMain.events).toEqual([]);
  });

  it("Cancel keeps the tab; dialog names the file with the CAD detail", async () => {
    const { base, events } = fakeDiscardDeps();
    expect(await runConfirmDiscardTab(base as never, cadHost)).toBe(false);
    expect(events).toEqual(["dialog:Save changes to case.stp?|Edits stay beside case.stp.|Save/Don't Save/Cancel"]);
  });

  it("Don't Save flushes CAD sidecars first; mesh hosts skip the flush and the detail", async () => {
    const cad = fakeDiscardDeps({ showDialog: async () => 1 });
    expect(await runConfirmDiscardTab(cad.base as never, cadHost)).toBe(true);
    expect(cad.events).toEqual(["flush"]);

    const mesh = fakeDiscardDeps({ isCad: () => false, showDialog: async (a: { detail?: string }) => a.detail === undefined ? 1 : 9 });
    expect(await runConfirmDiscardTab(mesh.base as never, cadHost)).toBe(true);
    expect(mesh.events).toEqual([]);
  });

  it("Save: declined confirmation and write failure both keep the tab", async () => {
    const declined = fakeDiscardDeps({ showDialog: async () => 0, saveDocument: async () => false });
    expect(await runConfirmDiscardTab(declined.base as never, cadHost)).toBe(false);

    const failed = fakeDiscardDeps({
      showDialog: async () => 0,
      saveDocument: async () => { throw new Error("disk full"); },
    });
    expect(await runConfirmDiscardTab(failed.base as never, cadHost)).toBe(false);
    expect(failed.events).toEqual(["error:disk full"]);

    const saved = fakeDiscardDeps({ showDialog: async () => 0, saveDocument: async () => true });
    expect(await runConfirmDiscardTab(saved.base as never, cadHost)).toBe(true);
  });

  it("unnamed document falls back to the 'this document' text", async () => {
    const { base, events } = fakeDiscardDeps();
    await runConfirmDiscardTab(base as never, {});
    expect(events[0]).toContain("Save changes to this document?");
  });
});

describe("runLaunchFile + runExampleRequest", () => {
  function fakeLaunchDeps(over: Partial<LaunchFileDeps> = {}) {
    const events: string[] = [];
    const deps: LaunchFileDeps = {
      modeFor: (f) => (f.endsWith(".xyz") ? undefined : "mesh"),
      hostBusy: () => false,
      createTab: (m) => { events.push(`tab:${m}`); },
      openExternal: (f, m) => { events.push(`open:${m}:${f}`); },
      ...over,
    };
    return { deps, events };
  }

  it("busy focused tab gets a fresh tab first; idle host opens in place; unroutable dropped", () => {
    const busy = fakeLaunchDeps({ hostBusy: () => true });
    runLaunchFile(busy.deps, "/m/a.vtk");
    expect(busy.events).toEqual(["tab:mesh", "open:mesh:/m/a.vtk"]);

    const idle = fakeLaunchDeps();
    runLaunchFile(idle.deps, "/m/a.vtk");
    expect(idle.events).toEqual(["open:mesh:/m/a.vtk"]);

    const unroutable = fakeLaunchDeps();
    runLaunchFile(unroutable.deps, "/m/a.xyz");
    expect(unroutable.events).toEqual([]);
  });

  function fakeExampleDeps(over: Partial<ExampleRequestDeps> = {}) {
    const events: string[] = [];
    const deps: ExampleRequestDeps = {
      isExampleId: (id) => id.startsWith("known"),
      knownIdsText: () => "known-a, known-b",
      logUnknown: (id, known) => { events.push(`log:${id}:${known}`); },
      toastUnknown: (id, known) => { events.push(`toast:${id}:${known}`); },
      freshRoot: (id) => `/docs/fresh/${id}`,
      openExample: (id, into) => { events.push(`open:${id}:${into ?? "-"}`); },
      ...over,
    };
    return { deps, events };
  }

  it("unknown ids refuse by name with the known list, nothing opens", () => {
    const { deps, events } = fakeExampleDeps();
    runExampleRequest(deps, { id: "bogus", source: "cli" });
    expect(events).toEqual(["log:bogus:known-a, known-b", "toast:bogus:known-a, known-b"]);
  });

  it("link launches leave into undefined (the picker decides); cli launches get a fresh root", () => {
    const { deps, events } = fakeExampleDeps();
    runExampleRequest(deps, { id: "known-a", source: "link" });
    runExampleRequest(deps, { id: "known-b", source: "cli" });
    runExampleRequest(deps, { id: "known-a", source: "cli", into: "/chosen" });
    expect(events).toEqual(["open:known-a:-", "open:known-b:/docs/fresh/known-b", "open:known-a:/chosen"]);
  });
});

describe("runReportUnsupported", () => {
  function fakeUnsupportedDeps() {
    const events: string[] = [];
    let guideRun: (() => void) | undefined;
    const deps: ReportUnsupportedDeps = {
      toastWarning: (text, label, run) => { events.push(`toast:${text}|${label}`); guideRun = run; },
      texts: () => ({
        withSuffix: (name, suffix) => `Can't open ${name}: no "${suffix}" files.`,
        noExtension: (name) => `Can't open ${name}: no extension.`,
        alsoSkipped: (n) => `${n} other files were also skipped.`,
        supportedFormats: "Supported formats",
      }),
      openFormatsGuide: () => { events.push("guide"); },
    };
    return { deps, events, clickGuide: () => guideRun?.() };
  }

  it("names the first file with its longest suffix and counts the rest", () => {
    const { deps, events, clickGuide } = fakeUnsupportedDeps();
    runReportUnsupported(deps, ["/m/case.post.xyz", "/m/other.abc", undefined]);
    expect(events).toEqual(['toast:Can\'t open case.post.xyz: no ".xyz" files. 1 other files were also skipped.|Supported formats']);
    clickGuide();
    expect(events).toContain("guide");
  });

  it("extensionless files get the no-extension sentence; empty lists are silent", () => {
    const { deps, events } = fakeUnsupportedDeps();
    runReportUnsupported(deps, ["/m/README"]);
    expect(events).toEqual(["toast:Can't open README: no extension.|Supported formats"]);

    const empty = fakeUnsupportedDeps();
    runReportUnsupported(empty.deps, [undefined, undefined]);
    expect(empty.events).toEqual([]);
  });
});
