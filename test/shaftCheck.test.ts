import { describe, expect, it } from "vitest";
import { checkShaft, compareShaft, type ShaftInput } from "../app/main/services/workflows/shaftCheck";

const d = 0.05, L = 1, F = 1000;
const simple: ShaftInput = { segments: [{ length: L, diameter: d }], supports: { type: "simple", positions: [0, L] }, forces: [{ position: L / 2, force: -F }] };

describe("stepped shaft", () => {
  it("gives FL/4 and the matching bending stress for a central force", () => {
    const result = checkShaft(simple);
    expect(result.reactions.map(r => r.force)).toEqual([F / 2, F / 2]);
    expect(result.maximum.moment).toBeCloseTo(F * L / 4, 9);
    expect(result.maximum.vonMises).toBeCloseTo(32 * (F * L / 4) / (Math.PI * d ** 3), 3);
    expect(result.stations.at(-1)).toMatchObject({ moment: 0 });
  });
  it("combines torsion with bending", () => {
    const T = 200;
    const result = checkShaft({ ...simple, torques: [{ position: 0, torque: T }, { position: L, torque: -T }], yieldStress: 2.5e8 });
    const sigma = 32 * (F * L / 4) / (Math.PI * d ** 3), tau = 16 * T / (Math.PI * d ** 3);
    expect(result.maximum.vonMises).toBeCloseTo(Math.sqrt(sigma ** 2 + 3 * tau ** 2), 3);
    expect(result.maximum.fractionOfYield).toBeGreaterThan(0);
  });
  it("handles a clamped stepped cantilever, the step carrying the thinner diameter", () => {
    const result = checkShaft({ segments: [{ length: 1, diameter: 0.1 }, { length: 1, diameter: 0.05 }], supports: { type: "clamped", end: "start" }, forces: [{ position: 2, force: -100 }] });
    expect(result.reactions[0]).toMatchObject({ force: 100 });
    expect(result.maximum.moment).toBeCloseTo(200, 9);
    const step = result.stations.find(s => s.x === 1 && s.side === "+")!;
    expect([Math.abs(step.moment), step.diameter]).toEqual([100, 0.05]);
    expect(result.stations.at(-1)!.moment).toBe(0);
  });
  it("refuses unstable supports, empty segments and loads off the shaft", () => {
    expect(() => checkShaft({ ...simple, supports: { type: "simple", positions: [0.2, 0.2] } })).toThrow(/Unstable/);
    expect(() => checkShaft({ ...simple, segments: [{ length: 0, diameter: d }] })).toThrow(/greater than zero/);
    expect(() => checkShaft({ ...simple, forces: [{ position: 2, force: 1 }] })).toThrow(/beyond the shaft/);
    expect(() => checkShaft({ ...simple, torques: [{ position: 0, torque: 1 }] })).toThrow(/torqueReactionAt/);
  });
});

describe("shaft beside a run", () => {
  it("compares the saved maximum, and says so when there is none", () => {
    const beam = checkShaft(simple).maximum.vonMises;
    const quantity = { field: "VON_MISES_STRESS", kind: "Nodal" as const, component: "magnitude", region: "global", time: 1, reduction: "max", unit: "Pa", value: 2 * beam, runId: "r", source: { kind: "project" as const, path: "a", revision: "b" } };
    expect(compareShaft(simple, [quantity]).ratio).toBeCloseTo(2, 9);
    expect(compareShaft(simple, [])).toMatchObject({ solvedVonMises: null, ratio: null });
  });
});
