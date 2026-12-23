import { describe, expect, it } from "vitest";
import { studyMap } from "../app/main/services/workflows/studyMap";
import type { Study } from "../app/main/services/workflows/contracts";

const ref = (path: string, revision: string) => ({ kind: "project" as const, path, revision });
const study: Study = {
  id: "s", name: "S", source: ref("a.stp", "g1"), meshing: {}, mesh: ref("m.mdpa", "m1"), caseSettings: {},
  runs: [{ id: "run-one-1234", studyId: "s", sourceRevision: "g1", meshRevision: "m1", settings: {}, directory: "", state: "succeeded", artifacts: [] }],
};
const copy = { ...study, id: "c", name: "Copy", parentId: "s", runs: [] };
const states = (r: Record<string, string>) => Object.fromEntries(studyMap(study, r, [study, copy]).map(n => [n.id, n.state]));

describe("study map", () => {
  it("is current when everything is", () => {
    expect(states({ geometry: "ready", mesh: "ready", case: "ready" })).toEqual({ geometry: "current", mesh: "current", case: "current", "run:run-one-1234": "current", "study:c": "unknown" });
  });
  it("marks everything built on changed geometry, with reasons and fixes", () => {
    const nodes = studyMap(study, { geometry: "stale", mesh: "stale", case: "stale" }, [study]);
    expect(nodes.map(n => n.state)).toEqual(["out-of-date", "out-of-date", "out-of-date", "out-of-date"]);
    expect(nodes.every(n => n.reason)).toBe(true);
    expect(nodes[1]!.fix).toBe("app__queue_plan_preview");
  });
  it("never calls anything up to date on a file it cannot read", () => {
    const nodes = studyMap(study, { geometry: "missing", mesh: "ready", case: "ready" }, [study]);
    expect(nodes.map(n => n.state)).toEqual(["missing", "unknown", "unknown", "unknown"]);
  });
});
