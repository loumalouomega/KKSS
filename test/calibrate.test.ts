import { describe, expect, it } from "vitest";
import { calibrate, describeCalibration, parseMeasurements, parseParameters } from "../app/main/services/workflows/calibrate";
import { readPoints } from "../app/main/services/workflows/calibrateRun";
import type { Json } from "../app/main/services/workflows/contracts";

// A cantilever by hand: deflection = load / (stiffness × thickness³), at two stations.
const settings = { materials: [{ values: { E: 147e9 } }], load: { F: 1000, t: 0.1 } } as unknown as Json;
const truth = 210e9;
const at = (x: number, E: number, F = 1000, t = 0.1) => F * x * x / (E * t ** 3);
const measured = (holdout = true) => [1, 2].map((x, i) => ({ x, y: 0, z: 0, field: "DISPLACEMENT", component: "z" as const, value: at(x, truth), ...(i === 1 && holdout ? { holdout: true } : {}) }));
const E = { path: "materials.0.values.E", min: 50e9, max: 500e9 };

describe("calibration", () => {
  it("recovers a stiffness 30% off within 1% in at most ten runs, and checks a held-back point", async () => {
    const out = await calibrate(settings, [E], measured(), async ([e]) => [at(1, e!), at(2, e!)], { maxRuns: 10 });
    expect(out.status).toBe("fitted");
    expect(out.runs).toBeLessThanOrEqual(10);
    expect(Math.abs(out.best!.values[E.path]! / truth - 1)).toBeLessThan(0.01);
    expect(Math.abs(out.heldBack[0]!.errorPercent!)).toBeLessThan(1);
    expect(describeCalibration(out)).toContain("The study was not changed.");
  });

  it("says when two values cannot be told apart, or do nothing", async () => {
    const F = { path: "load.F", min: 100, max: 5000 };
    const both = await calibrate(settings, [E, F], [...measured(false), ...measured(true)], async ([e, f]) => [at(1, e!, f), at(2, e!, f), at(1, e!, f), at(2, e!, f)], { maxRuns: 20 });
    expect(both.status).toBe("not-identifiable");
    expect(both.reason).toContain("materials.0.values.E and load.F apart");
    expect(describeCalibration(both)).toContain("not a confirmed answer");
    const none = await calibrate(settings, [{ path: "load.t", min: 0.05, max: 0.2 }], measured(), async () => [1, 1], { maxRuns: 5 });
    expect(none.reason).toContain("do not change with load.t");
  });

  it("stops at a failed run keeping the best so far, and reports a limit it ran into", async () => {
    let n = 0;
    const failed = await calibrate(settings, [E], measured(), async ([e]) => { if (++n > 2) throw new Error("diverged"); return [at(1, e!), at(2, e!)]; }, { maxRuns: 10 });
    expect(failed.status).toBe("failed");
    expect(failed.reason).toContain("diverged");
    expect(failed.best).toBeDefined();
    const bound = await calibrate(settings, [{ ...E, max: 180e9 }], measured(), async ([e]) => [at(1, e!), at(2, e!)], { maxRuns: 10 });
    expect(bound.status).toBe("not converged");
    expect(bound.atBound).toEqual([E.path]);
  });

  it("refuses a problem it cannot check, and reads the two text forms", async () => {
    const run = (parameters = [E], measurements = measured()) => calibrate(settings, parameters, measurements, async () => [0, 0], { maxRuns: 3 });
    await expect(run([E], measured(false))).rejects.toThrow(/Hold back/);
    await expect(run([{ path: "materials.0.values.nu", min: 0, max: 1 }])).rejects.toThrow(/not a number/);
    expect(parseParameters("materials.0.values.E, 1e9, 5e11, 2e11")).toEqual([{ path: "materials.0.values.E", min: 1e9, max: 5e11, start: 2e11 }]);
    expect(parseMeasurements("x,y,z,field,component,value,use\n1,0,0,DISPLACEMENT,z,-0.5,check\n2,0,0,TEMPERATURE,,300,fit")).toEqual([
      { x: 1, y: 0, z: 0, field: "DISPLACEMENT", component: "z", value: -0.5, holdout: true }, { x: 2, y: 0, z: 0, field: "TEMPERATURE", value: 300 }]);
    expect(() => parseMeasurements("1,0,0,T")).toThrow(/line 1/);
  });

  it("reads a value at the nearest node of a result", () => {
    const vtk = "# vtk DataFile Version 3.0\nt\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS 2 float\n0 0 0\n1 0 0\nCELLS 1 3\n2 0 1\nCELL_TYPES 1\n3\nPOINT_DATA 2\nVECTORS DISPLACEMENT float\n0 0 0\n0 3 4\n";
    const point = { x: 0.98, y: 0, z: 0, field: "DISPLACEMENT", value: 0 };
    expect(readPoints(vtk, [{ ...point, component: "magnitude" }, { ...point, component: "z" }])).toEqual([5, 4]);
    expect(() => readPoints(vtk, [{ ...point, x: 9, component: "z" }])).toThrow(/No node is near/);
    expect(() => readPoints(vtk, [point])).toThrow(/is a vector/);
  });
});
