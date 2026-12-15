import { describe, expect, it } from "vitest";
import {
  homeRecentEntries, runCheckSimulationEnvironment, runInstallKratosSolver, runWizardStart,
  type CheckEnvironmentDeps, type InstallKratosSolverDeps, type WizardStartDeps,
} from "../app/main/services/homeActions";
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
