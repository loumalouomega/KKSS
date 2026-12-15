import { describe, expect, it } from "vitest";
import {
  dropPathsOf, runDropFiles, runHomeMessage, toolResultText, workflowResultValue,
  type DropFilesDeps, type HomeMessageDeps,
} from "../app/main/services/ipcDispatch";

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

  it("workflow result helpers join text and parse-or-raw", () => {
    const content = [{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }];
    expect(toolResultText(content)).toBe("a\nb");
    expect(workflowResultValue([{ type: "text", text: "{\"n\":1}" }])).toEqual({ n: 1 });
    expect(workflowResultValue([{ type: "text", text: "plain" }])).toBe("plain");
  });
});
