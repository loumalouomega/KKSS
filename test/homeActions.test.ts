import { describe, expect, it } from "vitest";
import {
  homeRecentEntries, projectRootPayloadOf, recoveryInfoOf, recoveryKeyOf, runCheckSimulationEnvironment, runChooseProjectRoot, runInstallKratosSolver, runPushRecovery, runRestoreRecovery, runWizardStart,
  type CheckEnvironmentDeps, type ChooseProjectRootDeps, type InstallKratosSolverDeps, type PushRecoveryDeps, type RestoreRecoveryDeps, type WizardStartDeps,
} from "../app/main/services/homeActions";
import type { ListedRecovery } from "../app/main/services/recoveryCore";
import type { HomeToWebview } from "../app/main/ipc";

function fakeWizardDeps(over: Partial<WizardStartDeps> = {}) {
  const events: string[] = [];
  const deps: WizardStartDeps = {
    extractExample: async (id) => { events.push(`extract:${id}`); return "/picked/case.stp"; },
    pickOwnGeometry: async () => { events.push("pick"); return "/picked/own.stp"; },
    createStudy: async (source, name) => {
      events.push(`create:${source}:${name}`);
      return { content: [{ type: "text", text: "{\"id\":\"study-1\"}" }] };
    },
    sendHome: (m) => { events.push(`home:${m.type}:${(m as { studyId?: string }).studyId ?? ""}`); },
    pushWorkflows: async () => { events.push("push"); },
    ...over,
  };
  return { deps, events };
}

describe("runWizardStart", () => {
  it("example: extracts, creates with the stem name, pushes, done with studyId", async () => {
    const { deps, events } = fakeWizardDeps();
    await runWizardStart(deps, { kind: "example", id: "cantilever" });
    expect(events).toEqual(["extract:cantilever", "create:/picked/case.stp:case", "push", "home:wizardDone:study-1"]);
  });

  it("declines and missing ids answer wizardDone without creating", async () => {
    const declined = fakeWizardDeps({ pickOwnGeometry: async () => undefined });
    await runWizardStart(declined.deps, { kind: "own", id: undefined });
    expect(declined.events).toEqual(["home:wizardDone:"]);

    const noId = fakeWizardDeps();
    await runWizardStart(noId.deps, { kind: "example", id: undefined });
    expect(noId.events).toEqual(["home:wizardDone:"]);
  });

  it("tool error answers workflowError; thrown errors too; unparsable success still pushes", async () => {
    const toolErr = fakeWizardDeps({
      createStudy: async () => ({ isError: true, content: [{ type: "text", text: "bad source" }] }),
    });
    await runWizardStart(toolErr.deps, { kind: "own", id: undefined });
    expect(toolErr.events).toContain("home:workflowError:");

    const thrown = fakeWizardDeps({
      extractExample: async () => { throw new Error("zip broke"); },
    });
    await runWizardStart(thrown.deps, { kind: "example", id: "x" });
    expect(thrown.events.some((e) => e.startsWith("home:workflowError"))).toBe(true);

    const unparsable = fakeWizardDeps({
      createStudy: async () => ({ content: [{ type: "text", text: "created" }] }),
    });
    await runWizardStart(unparsable.deps, { kind: "own", id: undefined });
    expect(unparsable.events).toContain("home:wizardDone:");
  });
});

describe("runWizardStart intent suggestion", () => {
  const suggestionDeps = (over: Partial<WizardStartDeps> = {}) => {
    let held: string | undefined;
    return fakeWizardDeps({
      suggestFamily: async (source) => source.includes("own")
        ? { family: "fluid", basis: [{ part: "Inlet", role: "inlet" }] }
        : undefined,
      rememberOwnPick: (source) => { held = source; return "tok-1"; },
      takeOwnPick: (token) => token === "tok-1" ? held : undefined,
      ...over,
    });
  };

  it("own pick with a suggestion holds the path and waits for the confirm", async () => {
    const { deps, events } = suggestionDeps();
    await runWizardStart(deps, { kind: "own", id: undefined });
    expect(events).toEqual(["pick", "home:wizardSuggestion:"]);
    await runWizardStart(deps, { kind: "ownConfirm", id: undefined, token: "tok-1" });
    expect(events).toEqual(["pick", "home:wizardSuggestion:", "create:/picked/own.stp:own", "push", "home:wizardDone:study-1"]);
  });

  it("ownConfirm with an expired token answers wizardDone without creating", async () => {
    const { deps, events } = suggestionDeps();
    await runWizardStart(deps, { kind: "ownConfirm", id: undefined, token: "stale" });
    expect(events).toEqual(["home:wizardDone:"]);
  });

  it("own pick without a suggestion creates immediately, as before", async () => {
    const { deps, events } = suggestionDeps({ suggestFamily: async () => undefined });
    await runWizardStart(deps, { kind: "own", id: undefined });
    expect(events).toEqual(["pick", "create:/picked/own.stp:own", "push", "home:wizardDone:study-1"]);
  });
});

describe("runCheckSimulationEnvironment", () => {
  function fakeEnvDeps(over: Partial<CheckEnvironmentDeps> = {}) {
    const events: string[] = [];
    const deps: CheckEnvironmentDeps = {
      goHome: () => { events.push("home"); },
      sendHome: (m) => { events.push(`send:${m.type}:${JSON.stringify((m as { busy?: boolean }).busy ?? "")}`); },
      environment: async () => ({ ok: true }),
      requestCapabilityRefresh: (force) => { events.push(`refresh:${force}`); },
      ...over,
    };
    return { deps, events };
  }

  it("goes home, busy on/off around report + refresh", async () => {
    const { deps, events } = fakeEnvDeps();
    await runCheckSimulationEnvironment(deps);
    expect(events).toEqual(["home", "send:workflowBusy:true", "send:environmentReport:\"\"", "refresh:true", "send:workflowBusy:false"]);
  });

  it("failure answers workflowError and still clears busy", async () => {
    const { deps, events } = fakeEnvDeps({
      environment: async () => { throw new Error("no python"); },
    });
    await runCheckSimulationEnvironment(deps);
    expect(events).toEqual(["home", "send:workflowBusy:true", "send:workflowError:\"\"", "send:workflowBusy:false"]);
  });
});

describe("runInstallKratosSolver", () => {
  function fakeInstallDeps(over: Partial<InstallKratosSolverDeps> = {}) {
    const events: string[] = [];
    let running: AbortController | undefined;
    const deps: InstallKratosSolverDeps = {
      alreadyRunning: () => !!running,
      toastAlreadyRunning: () => { events.push("already"); },
      confirmInstall: async () => { events.push("confirm"); return true; },
      newAbortController: () => new AbortController(),
      setRunning: (a) => { running = a; events.push(a ? "running" : "cleared"); },
      progressToast: () => ({
        onCancel: (run) => { events.push("onCancel"); (deps as { cancel?: () => void }).cancel = run; },
        done: () => { events.push("done"); },
      }),
      findUv: async (signal) => { events.push(`uv:${signal.aborted}`); return "/uv/bin/uvx"; },
      uvMissingText: () => "uv is not installed.",
      install: async (uv, signal) => {
        events.push(`install:${uv}:${signal.aborted}`);
        return { python: "/rt/bin/python", directory: "/rt", note: "pinned" };
      },
      currentPythonPath: () => "",
      confirmAdopt: async () => { events.push("adopt?"); return true; },
      adoptPython: async (p) => { events.push(`adopt:${p}`); },
      toastReady: (adopt, dir) => { events.push(`ready:${adopt}:${dir}`); },
      toastFailure: (aborted, msg) => { events.push(`fail:${aborted}:${msg}`); },
      refreshEnvironment: async () => { events.push("refresh"); },
      ...over,
    };
    return { deps, events, running: () => running };
  }

  it("happy path without a configured interpreter: adopt silently, ready, refresh", async () => {
    const { deps, events } = fakeInstallDeps();
    await runInstallKratosSolver(deps);
    expect(events).toEqual([
      "confirm", "running", "onCancel", "uv:false", "install:/uv/bin/uvx:false",
      "adopt:/rt/bin/python", "ready:true:/rt", "refresh", "done", "cleared",
    ]);
  });

  it("already running and declined confirm both stop early", async () => {
    const busy = fakeInstallDeps({ alreadyRunning: () => true });
    await runInstallKratosSolver(busy.deps);
    expect(busy.events).toEqual(["already"]);

    const declined = fakeInstallDeps({ confirmInstall: async () => false });
    await runInstallKratosSolver(declined.deps);
    expect(declined.events).toEqual([]);
  });

  it("existing different interpreter asks; keeping it leaves the setting alone", async () => {
    const keep = fakeInstallDeps({
      currentPythonPath: () => "/opt/system/python",
      confirmAdopt: async (cur, py) => { keep.events.push(`ask:${cur}->${py}`); return false; },
    });
    await runInstallKratosSolver(keep.deps);
    expect(keep.events).toContain("ask:/opt/system/python->/rt/bin/python");
    expect(keep.events.some((e) => e.startsWith("adopt:"))).toBe(false);
    expect(keep.events).toContain("ready:false:/rt");
  });

  it("missing uv fails with its sentence; abort during install reports cancelled", async () => {
    const noUv = fakeInstallDeps({ findUv: async () => undefined });
    await runInstallKratosSolver(noUv.deps);
    expect(noUv.events).toContain("fail:false:uv is not installed.");
    expect(noUv.events.slice(-2)).toEqual(["done", "cleared"]);

    const cancel = fakeInstallDeps({
      install: async (_uv, signal) => {
        (cancel.deps as { cancel?: () => void }).cancel?.();
        if (signal.aborted) throw new Error("aborted");
        return { python: "/rt/bin/python", directory: "/rt", note: "" };
      },
    });
    await runInstallKratosSolver(cancel.deps);
    expect(cancel.events).toContain("fail:true:");
  });
});

describe("recovery listing + restore + project root", () => {
  const listed = (over: Partial<ListedRecovery> = {}): ListedRecovery => ({
    directory: "/ud/recovery/4242-1700000000",
    files: ["mesh.recipe.json"],
    entry: {
      id: "e1", kind: "mesh", originalPath: "/m/case.mdpa", savedAt: 123,
      sourceMtimeMs: 100, sourceSize: 50, ...({} as object),
    } as never,
    ...over,
  });

  it("keys and infos: opaque key, verdict from the live stat", () => {
    const item = listed();
    expect(recoveryKeyOf(item)).toBe("4242-1700000000/e1");
    expect(recoveryInfoOf(item, { mtimeMs: 100, size: 50 })).toMatchObject({
      key: "4242-1700000000/e1", name: "case.mdpa", path: "/m/case.mdpa", verdict: "restorable",
    });
    expect(recoveryInfoOf(item, null).verdict).toBe("sourceMissing");
    expect(recoveryInfoOf(item, { mtimeMs: 999, size: 50 }).verdict).toBe("sourceChanged");
  });

  function fakePushDeps(over: Partial<PushRecoveryDeps> = {}) {
    const events: string[] = [];
    const remembered = new Map<string, ListedRecovery>();
    const deps: PushRecoveryDeps = {
      hasRecovery: () => true,
      hasMain: () => true,
      list: async () => [listed()],
      clearListed: () => { remembered.clear(); events.push("clear"); },
      rememberListed: (k, item) => { remembered.set(k, item); events.push(`remember:${k}`); },
      statOf: async () => ({ mtimeMs: 100, size: 50 }),
      sendHome: (m) => { events.push(`home:${m.type}:${JSON.stringify(m).length}`); },
      ...over,
    };
    return { deps, events, remembered };
  }

  it("pushRecovery lists, remembers and sends; guards refuse silently", async () => {
    const { deps, events, remembered } = fakePushDeps();
    await runPushRecovery(deps);
    expect(events).toEqual(["clear", "remember:4242-1700000000/e1", expect.stringMatching(/^home:recovery:/)]);
    expect(remembered.has("4242-1700000000/e1")).toBe(true);

    const noMain = fakePushDeps({ hasMain: () => false });
    await runPushRecovery(noMain.deps);
    expect(noMain.events).toEqual([]);
  });

  function fakeRestoreDeps(over: Partial<RestoreRecoveryDeps> = {}) {
    const events: string[] = [];
    const item = listed();
    const deps: RestoreRecoveryDeps = {
      listed: (k) => (k === "4242-1700000000/e1" ? item : undefined),
      hasRecovery: () => true,
      hasMain: () => true,
      statOf: async () => ({ mtimeMs: 100, size: 50 }),
      toastChanged: (n) => { events.push(`changed:${n}`); },
      recipeFileOf: () => "/ud/recovery/4242-1700000000/mesh.recipe.json",
      recipeExists: () => true,
      toastMissingRecipe: () => { events.push("noRecipe"); },
      openRecoveredMesh: (_e, recipe, done) => { events.push(`openMesh:${recipe}`); done(); },
      focusMeshScreen: () => { events.push("focusMesh"); },
      editorAvailable: () => true,
      editorDirty: () => false,
      toastEditorBusy: () => { events.push("editorBusy"); },
      openRecoveredEditor: (p) => { events.push(`openEditor:${p}`); },
      settleOnClose: (i) => { events.push(`settleOnClose:${i.entry.id}`); },
      checkpointEditor: async () => { events.push("checkpoint"); return true; },
      discardAndRepush: () => { events.push("discard"); },
      ...over,
    };
    return { deps, events };
  }

  it("mesh restore: opens recovered, focuses, discards via done()", async () => {
    const { deps, events } = fakeRestoreDeps();
    await runRestoreRecovery(deps, "4242-1700000000/e1");
    expect(events).toEqual(["openMesh:/ud/recovery/4242-1700000000/mesh.recipe.json", "discard", "focusMesh"]);
  });

  it("changed source and missing recipe refuse with named toasts; unknown keys are silent", async () => {
    const changed = fakeRestoreDeps({ statOf: async () => ({ mtimeMs: 999, size: 50 }) });
    await runRestoreRecovery(changed.deps, "4242-1700000000/e1");
    expect(changed.events).toEqual(["changed:case.mdpa"]);

    const noRecipe = fakeRestoreDeps({ recipeFileOf: () => undefined });
    await runRestoreRecovery(noRecipe.deps, "4242-1700000000/e1");
    expect(noRecipe.events).toEqual(["noRecipe"]);

    const unknown = fakeRestoreDeps();
    await runRestoreRecovery(unknown.deps, "nope");
    expect(unknown.events).toEqual([]);
  });

  it("editor restore: busy editor refuses; clean editor opens and checkpoints before discard", async () => {
    const editorItem = listed({
      entry: { id: "e2", kind: "editor", originalPath: "/m/notes.md", savedAt: 5, sourceMtimeMs: null, sourceSize: null, content: "draft" } as never,
    });
    const busy = fakeRestoreDeps({ listed: () => editorItem, editorDirty: () => true });
    await runRestoreRecovery(busy.deps, "4242-1700000000/e2");
    expect(busy.events).toEqual(["editorBusy"]);

    const clean = fakeRestoreDeps({ listed: () => editorItem });
    await runRestoreRecovery(clean.deps, "4242-1700000000/e2");
    await new Promise((r) => setTimeout(r, 0));
    expect(clean.events).toEqual(["openEditor:/m/notes.md", "settleOnClose:e2", "checkpoint", "discard"]);
  });

  it("projectRootPayloadOf shows only an explicit root", () => {
    expect(projectRootPayloadOf(undefined, "/home/u")).toEqual({ type: "projectRoot", path: null, label: null, display: null });
    expect(projectRootPayloadOf("/home/u/proj", "/home/u")).toMatchObject({ path: "/home/u/proj", label: "proj" });
  });
});

describe("runChooseProjectRoot", () => {
  function fakeChooseDeps(over: Partial<ChooseProjectRootDeps> = {}) {
    const events: string[] = [];
    const deps: ChooseProjectRootDeps = {
      pickFolder: async () => { events.push("pick"); return "/proj"; },
      setRoot: (p) => { events.push(`set:${p}`); },
      terminalVisible: () => false,
      toastNextShell: () => { events.push("toast"); },
      ...over,
    };
    return { deps, events };
  }

  it("sets the picked root; toasts only when the terminal is showing", async () => {
    const hidden = fakeChooseDeps();
    await runChooseProjectRoot(hidden.deps);
    expect(hidden.events).toEqual(["pick", "set:/proj"]);

    const shown = fakeChooseDeps({ terminalVisible: () => true });
    await runChooseProjectRoot(shown.deps);
    expect(shown.events).toEqual(["pick", "set:/proj", "toast"]);
  });

  it("declined pick changes nothing", async () => {
    const { deps, events } = fakeChooseDeps({ pickFolder: async () => undefined });
    await runChooseProjectRoot(deps);
    expect(events).toEqual([]);
  });
});

describe("homeRecentEntries", () => {
  it("caps the list, cloud entries name themselves, locals go through the formatters", () => {
    const entries = [
      { path: "/m/a.stp", mode: "cad" },
      { path: "/cache/x/b.stp", mode: "cad", cloud: { name: "b.stp", provider: "drive", folder: "-models" } },
      { path: "/m/c.stp", mode: "mesh" },
    ] as const;
    const out = homeRecentEntries(entries, {
      limit: 2,
      labelOf: (e) => `label:${e.path}`,
      descriptionOf: (e) => (e.cloud ? `cloud:${e.cloud.provider}:${e.cloud.folder}` : `local:${e.path}`),
    });
    expect(out).toEqual([
      { path: "/m/a.stp", mode: "cad", label: "label:/m/a.stp", description: "local:/m/a.stp" },
      { path: "/cache/x/b.stp", mode: "cad", label: "b.stp", description: "cloud:drive:-models" },
    ]);
  });
});
