import { describe, expect, it } from "vitest";
import {
  queueTasksOf, runMirrorQueueProgress, runPushWorkflows,
  type MirrorQueueProgressDeps, type PushWorkflowsDeps,
} from "../app/main/services/pushWorkflows";
import type { Notice } from "../app/main/services/osNotifyCore";

describe("queueTasksOf", () => {
  it("reads tasks off the snapshot shape, [] when absent", () => {
    expect(queueTasksOf({ project: { queue: { tasks: [{ id: "t1", state: "running" }] } } }))
      .toEqual([{ id: "t1", state: "running" }]);
    expect(queueTasksOf(null)).toEqual([]);
    expect(queueTasksOf(undefined)).toEqual([]);
    expect(queueTasksOf({})).toEqual([]);
  });
});

describe("runMirrorQueueProgress", () => {
  function fakeMirror(over: Partial<MirrorQueueProgressDeps> = {}) {
    const events: string[] = [];
    let previous = new Map<string, string>([["t1", "running"]]);
    const deps: MirrorQueueProgressDeps = {
      syncProgress: (snap) => { events.push(`sync:${JSON.stringify(snap)}`); },
      previousStates: () => previous,
      rememberStates: (tasks) => { previous = new Map(tasks.map((t) => [t.id, t.state])); events.push("remember"); },
      osNotify: (notice: Notice) => { events.push(`notify:${notice.kind}:${notice.title}`); },
      ...over,
    };
    return { deps, events, previous: () => previous };
  }

  const settled = { project: { queue: { tasks: [{ id: "t1", state: "succeeded" }] } } };

  it("syncs, notices the settled plan once, remembers states", () => {
    const { deps, events, previous } = fakeMirror();
    runMirrorQueueProgress(deps, settled);
    expect(events).toEqual([`sync:${JSON.stringify(settled)}`, "remember", "notify:info:Queue finished"]);
    expect(previous().get("t1")).toBe("succeeded");
  });

  it("still-active plans produce no notice but states are remembered", () => {
    const running = { project: { queue: { tasks: [{ id: "t1", state: "running" }] } } };
    const { deps, events } = fakeMirror();
    runMirrorQueueProgress(deps, running);
    expect(events).toEqual([`sync:${JSON.stringify(running)}`, "remember"]);
  });

  it("idle snapshots (no prior active tasks) never notify", () => {
    const { deps, events } = fakeMirror({
      previousStates: () => new Map(),
    });
    runMirrorQueueProgress(deps, settled);
    expect(events.some((e) => e.startsWith("notify:"))).toBe(false);
  });
});

describe("runPushWorkflows", () => {
  function fakePushDeps(over: Partial<PushWorkflowsDeps> = {}) {
    const events: string[] = [];
    const deps: PushWorkflowsDeps = {
      snapshotWorkflows: async () => { events.push("snapshot"); return { project: {} }; },
      sendHome: (m) => { events.push(`home:${m.type}`); },
      mirrorProgress: () => { events.push("mirror"); },
      refreshRuns: () => { events.push("refreshRuns"); },
      activeNextStep: async () => ({ studyId: "s1", name: "Study", next: { id: "solve", tool: "app__queue_plan_preview" } }),
      setActiveNextStep: (ctx) => { events.push(`ctx:${ctx?.step ?? "none"}`); },
      updateStudyPanel: () => { events.push("panel"); },
      ...over,
    };
    return { deps, events };
  }

  it("happy path: snapshot → home → mirror → refresh → checklist → panel", async () => {
    const { deps, events } = fakePushDeps();
    await runPushWorkflows(deps);
    expect(events).toEqual([
      "snapshot", "home:workflowState", "mirror", "refreshRuns", "ctx:solve", "home:nextStep", "panel",
    ]);
  });

  it("snapshot failure answers on the error channel and still refreshes checklist + panel", async () => {
    const { deps, events } = fakePushDeps({
      snapshotWorkflows: async () => { throw new Error("store gone"); },
    });
    await runPushWorkflows(deps);
    expect(events).toEqual(["home:workflowError", "ctx:solve", "home:nextStep", "panel"]);
  });

  it("checklist failure clears the cached context and sends nothing, panel still updates", async () => {
    const { deps, events } = fakePushDeps({
      activeNextStep: async () => { throw new Error("checklist boom"); },
    });
    await runPushWorkflows(deps);
    expect(events).toEqual([
      "snapshot", "home:workflowState", "mirror", "refreshRuns", "ctx:none", "panel",
    ]);
  });

  it("no checklist (null) clears the context but still sends the null nextStep", async () => {
    const { deps, events } = fakePushDeps({ activeNextStep: async () => null });
    await runPushWorkflows(deps);
    expect(events).toContain("ctx:none");
    expect(events).toContain("home:nextStep");
  });
});
