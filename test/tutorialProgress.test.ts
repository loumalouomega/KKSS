import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { guessTutorial, tutorialProgress } from "../app/main/services/workflows/tutorialProgress";
import { TUTORIALS } from "../app/main/services/workflows/tutorialSpecs";
// @ts-expect-error plain JavaScript shared with the case generator
import { cases } from "../tools/tutorials/cases.mjs";
import type { Study } from "../app/main/services/workflows/contracts";

const published = () => JSON.parse(fs.readFileSync(path.join(__dirname, "../doc/public/examples/tutorials/structural/mesh.kratoscase.json"), "utf8"));
const study = (caseSettings: unknown, extra: Partial<Study> = {}): Study => ({ id: "s", name: "S", source: { kind: "project", path: "a", revision: "r" }, meshing: {}, caseSettings: caseSettings as never, runs: [], ...extra });
const statuses = (s: Study, regions: string[] | undefined) => Object.fromEntries(tutorialProgress("structural", s, regions, true).map(x => [x.id, x.status]));

describe("tutorial progress", () => {
  it("ticks the published cantilever except the run and the check by eye", () => {
    expect(statuses(study(published()), ["Solid", "Support", "Load"])).toEqual({ geometry: "done", parts: "done", material: "done", displacement: "done", surfacePressure: "done", run: "todo", review: "check-yourself" });
  });
  it("names a load on the wrong face and a wrong value", () => {
    const moved = published(); moved.assignments[2].smpPath = "Support";
    expect(tutorialProgress("structural", study(moved), ["Solid"], true).find(s => s.id === "surfacePressure")).toMatchObject({ status: "wrong", detail: expect.stringContaining('"Support"') });
    const weak = published(); weak.assignments[2].values.value = 5;
    expect(statuses(study(weak), []).surfacePressure).toBe("wrong");
  });
  it("never ticks what it cannot read and refuses other tutorials", () => {
    expect(statuses(study({}, { mesh: { kind: "project", path: "m.med", revision: "r" } }), undefined).parts).toBe("check-yourself");
    expect(statuses(study(null), undefined).parts).toBe("todo");
    expect(() => tutorialProgress("nothing", study(null), [], true)).toThrow(/structural/);
  });
});

describe("every checked tutorial", () => {
  const all = cases as Array<{ id: string; problemtype: string; assignments: Array<{ conditionId: string; smpPath: string; values: object }>; materials?: Array<{ smpPath: string; lawId: string; values: object }> }>;
  it.each(Object.keys(TUTORIALS))("%s asks for what its case does, and the case itself ticks", id => {
    const published = all.find(c => c.id === id)!;
    const spec = TUTORIALS[id]!;
    expect(spec.problemtype).toBe(published.problemtype);
    expect(spec.assignments).toEqual(published.assignments.map(a => [a.conditionId, a.smpPath, a.values]));
    expect(spec.materials).toEqual((published.materials ?? []).map(m => [m.smpPath, m.values]));
    const done = study({ problemtypeId: published.problemtype, assignments: published.assignments, materials: published.materials ?? [] });
    const regions = published.assignments.map(a => a.smpPath);
    const steps = tutorialProgress(id, done, regions, true);
    expect(steps.filter(s => s.status !== "done").map(s => s.id)).toEqual(["run", "review"]);
    expect(new Set(steps.map(s => s.id)).size).toBe(steps.length);
  });
  it("guesses from the problem type and part names", () => {
    expect(guessTutorial(study({ problemtypeId: "fluid" }), undefined)).toBe("fluid");
    expect(guessTutorial(study({ problemtypeId: "convectionDiffusion" }), ["Domain", "ConvectiveEnd", "HotEnd"])).toBe("thermal-convective");
    expect(guessTutorial(study(null), undefined)).toBe("structural");
  });
});
