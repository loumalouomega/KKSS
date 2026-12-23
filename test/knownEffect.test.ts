import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { compareDoubled, doubleLoads, isDoubledCopy } from "../app/main/services/workflows/knownEffect";
import type { Quantity } from "../app/main/services/workflows/contracts";

const published = () => JSON.parse(fs.readFileSync(path.join(__dirname, "../doc/public/examples/tutorials/structural/mesh.kratoscase.json"), "utf8"));
const linear = () => { const s = published(); s.values.problem.analysisType = "linear"; return s; };
const q = (value: number | null, field = "DISPLACEMENT"): Quantity => ({ field, kind: "Nodal", component: "Y", region: "Load", time: 1, reduction: "max", unit: "m", value, runId: "r", source: { kind: "project", path: "a", revision: "b" } });

describe("doubled loads", () => {
  it("doubles the pressure of the published cantilever and leaves the fixed support", () => {
    const before = linear();
    const { settings, changes } = doubleLoads(before);
    expect(changes).toEqual(["surfacePressure on Load: value 100000 → 200000"]);
    expect(isDoubledCopy(before, settings)).toBe(true);
    expect(isDoubledCopy(before, before)).toBe(false);
  });
  it("refuses when proportionality cannot be expected", () => {
    expect(() => doubleLoads(published())).toThrow(/linear static/);
    const law = linear(); law.materials[0].lawId = "plasticity_3d";
    expect(() => doubleLoads(law)).toThrow(/not linear elastic/);
    const spin = linear(); spin.assignments.push({ conditionId: "centrifugal", smpPath: "Solid", values: {} });
    expect(() => doubleLoads(spin)).toThrow(/not known/);
    const none = linear(); none.assignments = none.assignments.filter((a: { conditionId: string }) => a.conditionId !== "surfacePressure");
    expect(() => doubleLoads(none)).toThrow(/no load/);
  });
  it("judges proportional fields only and never calls a result correct", () => {
    const report = compareDoubled([q(1), q(5, "STRAIN_ENERGY")], [q(2), q(20, "STRAIN_ENERGY")]);
    expect(report.status).toBe("consistent");
    expect(report.rows[1]!.status).toBe("not-judged");
    expect(report.note).toContain("not that the result is correct");
    expect(compareDoubled([q(1)], [q(1.5)]).status).toBe("inconsistent");
    expect(compareDoubled([q(1)], []).status).toBe("not-assessed");
    expect(compareDoubled([q(null)], [q(2)]).status).toBe("not-assessed");
  });
});
