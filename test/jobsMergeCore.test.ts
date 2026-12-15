import { describe, expect, it } from "vitest";
import { countActiveRuns, mergeRuns, meshRunsOf, queueRunsOf } from "../app/main/services/jobsMergeCore";

const project = {
  studies: [
    {
      id: "s1", name: "Bracket",
      runs: [
        { id: "run-1", state: "succeeded", startedAt: 100, receipt: { requestId: "req-1" } },
        { id: "run-2", state: "running", startedAt: 200, receipt: { requestId: "req-2" } },
      ],
    },
    { id: "s2", name: "Wing", runs: [] },
  ],
  queue: {
    tasks: [
      { id: "t1", runId: "run-1", kind: "solve", state: "succeeded", studyId: "s1" },
      { id: "t2", runId: "run-2", kind: "solve", state: "running", studyId: "s1" },
      { id: "t3", runId: "run-3", kind: "solve", state: "waiting", studyId: "s2" },
      { id: "t4", runId: "run-9", kind: "mesh", state: "running", studyId: "s1" },
    ],
  },
};

describe("queueRunsOf", () => {
  it("rows recorded runs with study context and dedupe keys", () => {
    const rows = queueRunsOf(project);
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get("run-1")).toMatchObject({ source: "queue", label: "Bracket · run-1", state: "succeeded", active: false, dedupeKey: "req-1", actions: ["review"] });
    expect(byId.get("run-2")).toMatchObject({ active: true, taskId: "t2", actions: ["cancel", "review"] });
  });

  it("adds active solve tasks that have no persisted run record yet", () => {
    const rows = queueRunsOf(project);
    const pending = rows.find((r) => r.id === "run-3");
    expect(pending).toMatchObject({ source: "queue", state: "waiting", active: true, label: "Wing · run-3", taskId: "t3" });
    expect(rows.find((r) => r.id === "run-9")).toBeUndefined();
  });

  it("tolerates missing project shapes", () => {
    expect(queueRunsOf(null)).toEqual([]);
    expect(queueRunsOf({})).toEqual([]);
    expect(queueRunsOf({ studies: "no" })).toEqual([]);
  });
});

describe("meshRunsOf + mergeRuns", () => {
  it("maps RunManager statuses to rows with stop only while active", () => {
    const rows = meshRunsOf([
      { id: "m1", status: "running", stem: "beam", startedAt: 300, requestId: "req-9" },
      { id: "m2", status: "finished", stem: "beam", startedAt: 50 },
      { id: "m3", status: "detached", startedAt: 400 },
    ]);
    expect(rows[0]).toMatchObject({ source: "mesh", active: true, actions: ["stop"], dedupeKey: "req-9" });
    expect(rows[1]).toMatchObject({ active: false, actions: [] });
    expect(rows[2].active).toBe(true);
  });

  it("dedupes by receipt request id, queue row winning, active first", () => {
    const queue = queueRunsOf(project);
    const mesh = meshRunsOf([
      { id: "m1", status: "finished", stem: "beam", startedAt: 150, requestId: "req-1" },
      { id: "m2", status: "running", stem: "wing", startedAt: 250, requestId: "req-other" },
    ]);
    const merged = mergeRuns(queue, mesh);
    expect(merged.filter((r) => r.dedupeKey === "req-1")).toHaveLength(1);
    expect(merged.find((r) => r.dedupeKey === "req-1")!.source).toBe("queue");
    expect(merged[0].active).toBe(true);
    expect(countActiveRuns(merged, 1)).toBe(merged.filter((r) => r.active).length + 1);
  });
});
