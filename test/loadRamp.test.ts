import { describe, expect, it } from "vitest";
import { loadShare, rampChanges } from "../app/main/services/workflows/loadRamp";
import { diagnoseRun } from "../app/main/services/workflows/solverDiagnosis";
import type { Run } from "../app/main/services/workflows/contracts";

const settings = (extra: object = {}, load: unknown = 1750) => ({
  problemtypeId: "structural",
  values: { problem: { solverType: "static", analysisType: "non_linear", startTime: 0, timeStep: 1.1, endTime: 1, lineSearch: false, maxIteration: 15, ...extra } },
  assignments: [
    { conditionId: "displacement", smpPath: "Root", values: { value: [0, 0, 0] } },
    { conditionId: "pointLoad", smpPath: "Tip", values: { modulus: load, direction: [0, -1, 0] } },
  ],
});
const run = (s: object, converged: boolean[]) => ({ id: "r", state: "succeeded", settings: s, evidence: { convergence: { state: "diverged", samples: converged.map((c, i) => ({ iteration: i + 1, time: (i + 1) / 10, converged: c })) } } }) as unknown as Run;
const to = (changes: { path: string; to: unknown }[]) => Object.fromEntries(changes.map(c => [c.path, c.to]));

describe("load steps", () => {
  it("ramps a constant load in ten steps that end at the full load", () => {
    expect(to(rampChanges(settings())!.changes)).toEqual({
      "assignments.1.values.modulus": "1750*t", "values.problem.timeStep": 0.1, "values.problem.endTime": 0.95,
      "values.problem.lineSearch": true, "values.problem.maxIteration": 60,
    });
  });

  it("doubles the steps of a ramp that still failed", () => {
    const changes = to(rampChanges(settings({ timeStep: 0.1, endTime: 0.95, lineSearch: true, maxIteration: 60 }, "1750*t"))!.changes);
    expect(changes).toEqual({ "values.problem.timeStep": 0.05, "values.problem.endTime": 0.975 });
  });

  it("leaves linear or dynamic cases alone and names what it cannot ramp", () => {
    expect(rampChanges(settings({ analysisType: "linear" }))).toBeUndefined();
    expect(rampChanges(settings({ solverType: "dynamic" }))).toBeUndefined();
    expect(rampChanges(settings({}, "5*x"))!.refused).toContain("not a plain number");
  });

  it("says how far a ramped run really got", () => {
    const ramped = settings({ timeStep: 0.1, endTime: 0.95 }, "1750*t");
    const share = (s: object, converged: boolean[]) => loadShare(s, run(s, converged).evidence!.convergence.samples);
    expect(share(ramped, [true, true, true, true, true, true, false, false])).toBeCloseTo(0.6);
    expect(share(ramped, [false])).toBe(0);
    expect(share(ramped, [true, true])).toBeUndefined();
    expect(share(settings(), [false])).toBeUndefined();
    expect(diagnoseRun(run(ramped, [true, true, true, true, true, true, false])).summary).toContain("Only up to 60 % of the load");
  });
});
