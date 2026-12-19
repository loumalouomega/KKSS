import { describe, expect, it } from "vitest";
import {
  analyzeScalarTransport,
  scalarTransportTool,
  type ScalarTransportOptions,
} from "../app/main/services/workflows/scalarTransport";

function wrapSigned(delta: number, length: number): number {
  let value = ((delta % length) + length) % length;
  if (value > length / 2) value -= length;
  return value;
}

function gaussian(points: number, length: number, center: number, sigma: number, amplitude = 1): number[] {
  const values: number[] = [];
  for (let j = 0; j < points; j++) {
    const x = (j * length) / points;
    const distance = wrapSigned(x - center, length);
    values.push(amplitude * Math.exp(-0.5 * (distance / sigma) ** 2));
  }
  return values;
}

const N = 128;
const L = 1;
const initial = gaussian(N, L, 0.25, 0.05);

describe("scalar transport diagnostics", () => {
  it("tracks periodic mass, phase error and amplitude retention separately at a matched time and Courant number", () => {
    const shifted = gaussian(N, L, 0.5, 0.05);
    const lagged = gaussian(N, L, 0.5625, 0.05, 0.5);
    const report = analyzeScalarTransport({
      domainLength: L,
      velocity: 1,
      initialProfile: initial,
      runs: [
        { id: "exact", discretization: "exact-shift", timeStep: 0.01, profiles: [{ time: 0.25, values: shifted }] },
        { id: "offset", discretization: "half-amplitude-lag", timeStep: 0.01, profiles: [{ time: 0.25, values: lagged }] },
      ],
    });
    expect(report.grid).toMatchObject({ points: N, domainLength: L });
    expect(report.initial.centroid).toBeCloseTo(0.25, 6);
    expect(report.comparisons).toHaveLength(1);
    const group = report.comparisons[0];
    expect(group.time).toBe(0.25);
    expect(group.rows.map(row => row.runId)).toEqual(["exact", "offset"]);
    expect(group.spreads.phaseError).toBeCloseTo(0.0625, 5);
    expect(group.spreads.amplitudeRetention).toBeCloseTo(0.5, 5);

    const exactRun = report.runs.find(run => run.id === "exact")!;
    const exact = exactRun.profiles[0];
    expect(exact.massBudget).toMatchObject({ injected: 0, discharged: 0, withinTolerance: true, tolerancePercent: 1 });
    expect(Math.abs(exact.massBudget.relativeDriftPercent!)).toBeLessThan(1e-9);
    expect(exact.phase.phaseError).toBeCloseTo(0, 6);
    expect(exact.amplitude.retention).toBeCloseTo(1, 10);
    expect(exact.amplitude.loss).toBeCloseTo(0, 10);
    expect(exact.overshoot).toBe(0);
    expect(exact.undershoot).toBe(0);
    expect(exact.frontWidth.available).toBe(true);
    expect(exact.frontWidth.meanFrontWidth!).toBeGreaterThan(0);
    expect(exact.frontWidth.leftWidth!).toBeGreaterThan(0);
    expect(exact.frontWidth.rightWidth!).toBeGreaterThan(0);

    const offset = report.runs.find(run => run.id === "offset")!.profiles[0];
    expect(offset.phase.expectedShift).toBeCloseTo(0.25, 10);
    expect(offset.phase.actualShift).toBeCloseTo(0.3125, 5);
    expect(offset.phase.phaseError).toBeCloseTo(0.0625, 5);
    expect(offset.amplitude.retention).toBeCloseTo(0.5, 6);
    expect(offset.amplitude.loss).toBeCloseTo(0.5, 6);
    expect(offset.massBudget.relativeDriftPercent).toBeCloseTo(-50, 3);
    expect(offset.massBudget.withinTolerance).toBe(false);
    expect(offset.findings.join(" ")).toMatch(/mass drift/);
    expect(report.formula).toMatch(/phaseError/);
    expect(report.assumptions.join(" ")).toMatch(/periodic/);
  });

  it("matches physical times within tolerance and compares only equal Courant numbers", () => {
    const shifted = gaussian(N, L, 0.5, 0.05);
    const closeTime = analyzeScalarTransport({
      domainLength: L, velocity: 1, initialProfile: initial,
      runs: [
        { id: "a", discretization: "scheme-a", timeStep: 0.01, profiles: [{ time: 0.25, values: shifted }] },
        { id: "b", discretization: "scheme-b", timeStep: 0.01, profiles: [{ time: 0.25 + 5e-10, values: shifted }] },
      ],
    });
    expect(closeTime.comparisons).toHaveLength(1);
    expect(closeTime.matchedProfileCount).toBe(2);
    expect(closeTime.unmatchedProfiles).toEqual([]);

    const differentCourant = analyzeScalarTransport({
      domainLength: L, velocity: 1, initialProfile: initial,
      runs: [
        { id: "a", discretization: "scheme-a", timeStep: 0.01, profiles: [{ time: 0.25, values: shifted }] },
        { id: "b", discretization: "scheme-b", timeStep: 0.02, profiles: [{ time: 0.25, values: shifted }] },
      ],
    });
    expect(differentCourant.comparisons).toEqual([]);
    expect(differentCourant.matchedProfileCount).toBe(0);
    expect(differentCourant.unmatchedProfiles).toHaveLength(2);
    expect(differentCourant.runs[0].courant).toBeCloseTo(1.28, 10);
    expect(differentCourant.runs[1].courant).toBeCloseTo(2.56, 10);
    expect(differentCourant.findings.join(" ")).toMatch(/not compared/);

    const farTime = analyzeScalarTransport({
      domainLength: L, velocity: 1, initialProfile: initial,
      runs: [
        { id: "a", discretization: "scheme-a", timeStep: 0.01, profiles: [{ time: 0.25, values: shifted }] },
        { id: "b", discretization: "scheme-b", timeStep: 0.01, profiles: [{ time: 0.251, values: shifted }] },
      ],
    });
    expect(farTime.comparisons).toEqual([]);
    expect(farTime.unmatchedProfiles).toHaveLength(2);
  });

  it("accounts for injected and discharged mass and never divides by a near-zero expected mass", () => {
    const point = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const doubled = [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const report = analyzeScalarTransport({
      domainLength: 16, velocity: 0, initialProfile: point,
      runs: [{ id: "budget", discretization: "check", timeStep: 0.1, profiles: [{ time: 1, values: doubled, injected: 0.5, discharged: 0.25 }] }],
    });
    const profile = report.runs[0].profiles[0];
    expect(report.initial.mass).toBeCloseTo(1, 12);
    expect(profile.massBudget).toMatchObject({
      initialMass: 1, injected: 0.5, discharged: 0.25, expectedMass: 1.25,
      retainedMass: 2, massError: 0.75, withinTolerance: false, tolerancePercent: 1,
    });
    expect(profile.massBudget.relativeDriftPercent).toBeCloseTo(60, 10);
    expect(profile.findings.join(" ")).toMatch(/mass drift 60%/);

    const zeros = new Array(8).fill(0);
    const nearZero = analyzeScalarTransport({
      domainLength: 8, velocity: 0, initialProfile: zeros,
      runs: [{ id: "zero", discretization: "check", timeStep: 0.1, profiles: [{ time: 1, values: zeros, injected: 1, discharged: 1 }] }],
    });
    const zeroProfile = nearZero.runs[0].profiles[0];
    expect(zeroProfile.massBudget.expectedMass).toBe(0);
    expect(zeroProfile.massBudget.relativeDriftPercent).toBeNull();
    expect(zeroProfile.massBudget.relativeDriftReason).toMatch(/near zero/);
    expect(zeroProfile.massBudget.withinTolerance).toBe(true);
    expect(zeroProfile.massBudget.massError).toBe(0);
    expect(Number.isFinite(zeroProfile.massBudget.massError)).toBe(true);
    expect(zeroProfile.amplitude.retention).toBeNull();
    expect(zeroProfile.amplitude.reason).toMatch(/not positive/);
    expect(zeroProfile.frontWidth.available).toBe(false);
    expect(zeroProfile.frontWidth.reason).toMatch(/not positive/);
    expect(nearZero.initial.centroid).toBeNull();
    expect(nearZero.initial.centroidReason).toMatch(/identically zero/);
  });

  it("measures overshoot and undershoot against explicit bounds and computes front widths by linear interpolation", () => {
    const pulse = [0, 1, 0, 0, 0, 0, 0, 0];
    const distorted = [0, 1.2, -0.1, 0, 0, 0, 0, 0];
    const report = analyzeScalarTransport({
      domainLength: 8, velocity: 0, initialProfile: pulse, bounds: { min: 0, max: 1.1 },
      runs: [{ id: "pulse", discretization: "check", timeStep: 0.1, profiles: [{ time: 0.1, values: distorted }] }],
    });
    const profile = report.runs[0].profiles[0];
    expect(profile.bounds).toMatchObject({ min: -0.1, max: 1.2, allowedMin: 0, allowedMax: 1.1 });
    expect(profile.overshoot).toBeCloseTo(0.1, 10);
    expect(profile.undershoot).toBeCloseTo(0.1, 10);
    expect(profile.boundsViolated).toBe(true);
    expect(profile.findings.join(" ")).toMatch(/exceeds the upper bound/);
    expect(profile.findings.join(" ")).toMatch(/falls below the lower bound/);

    const clean = analyzeScalarTransport({
      domainLength: 8, velocity: 0, initialProfile: pulse,
      runs: [{ id: "pulse", discretization: "check", timeStep: 0.1, profiles: [{ time: 0.1, values: pulse }] }],
    }).runs[0].profiles[0];
    expect(clean.frontWidth).toMatchObject({
      available: true, peakIndex: 1, leftWidth: 0.8, rightWidth: 0.8, meanFrontWidth: 0.8,
      pulseWidthAtLow: 1.8, pulseWidthAtHigh: 0.2,
    });
    expect(clean.frontWidth.crossings).toMatchObject({ leftLow: 0.9, leftHigh: 0.1, rightHigh: 0.1, rightLow: 0.9 });
    expect(clean.phase.phaseError).toBeCloseTo(0, 12);
    expect(clean.phase.centroid).toBeCloseTo(1, 12);

    const plateau = analyzeScalarTransport({
      domainLength: 8, velocity: 0, initialProfile: new Array(8).fill(1),
      runs: [{ id: "constant", discretization: "check", timeStep: 0.1, profiles: [{ time: 0.1, values: new Array(8).fill(1) }] }],
    }).runs[0].profiles[0];
    expect(plateau.frontWidth.available).toBe(false);
    expect(plateau.frontWidth.reason).toMatch(/never falls below/);
  });

  it("wraps phase error modulo the domain and flags half-period ambiguity", () => {
    const shifted = gaussian(N, L, 0, 0.05); // 0.25 + 0.75 wraps to 0
    const report = analyzeScalarTransport({
      domainLength: L, velocity: 1, initialProfile: initial,
      runs: [{ id: "wrap", discretization: "exact", timeStep: 0.01, profiles: [{ time: 0.75, values: shifted }] }],
    });
    const profile = report.runs[0].profiles[0];
    expect(profile.phase.expectedShift).toBeCloseTo(-0.25, 10);
    expect(profile.phase.actualShift).toBeCloseTo(-0.25, 6);
    expect(profile.phase.phaseError).toBeCloseTo(0, 6);
    expect(profile.findings.join(" ")).toMatch(/ambiguous/);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: ScalarTransportOptions = {
      domainLength: 8, velocity: 0, initialProfile: [0, 1, 0, 0, 0, 0, 0, 0],
      runs: [{ id: "r", discretization: "check", timeStep: 0.1, profiles: [{ time: 0.1, values: [0, 1, 0, 0, 0, 0, 0, 0] }] }],
    };
    expect(() => analyzeScalarTransport({ ...valid, domainLength: 0 })).toThrow(/domainLength/);
    expect(() => analyzeScalarTransport({ ...valid, initialProfile: [1, 2, 3] })).toThrow(/at least 8/);
    expect(() => analyzeScalarTransport({
      ...valid,
      runs: [{ id: "r", discretization: "check", timeStep: 0, profiles: [{ time: 0.1, values: valid.initialProfile }] }],
    })).toThrow(/timeStep/);
    expect(() => analyzeScalarTransport({
      ...valid,
      runs: [{ id: "r", discretization: "check", timeStep: 0.1, profiles: [{ time: 0.1, values: [1] }] }],
    })).toThrow(/8 finite numbers/);
    expect(() => analyzeScalarTransport({
      ...valid,
      runs: [
        { id: "r", discretization: "a", timeStep: 0.1, profiles: [{ time: 0.1, values: valid.initialProfile }] },
        { id: "r", discretization: "b", timeStep: 0.1, profiles: [{ time: 0.1, values: valid.initialProfile }] },
      ],
    })).toThrow(/Duplicate run id/);
    expect(() => analyzeScalarTransport({
      ...valid,
      runs: [{ id: "r", discretization: "a", timeStep: 0.1, profiles: [{ time: 0.2, values: valid.initialProfile }, { time: 0.1, values: valid.initialProfile }] }],
    })).toThrow(/strictly increasing/);
    expect(() => analyzeScalarTransport({ ...valid, bounds: { min: 1, max: 0 } })).toThrow(/bounds/);
    expect(() => analyzeScalarTransport({ ...valid, thresholds: { lowFraction: 0.9, highFraction: 0.1 } })).toThrow(/highFraction/);
    expect(() => analyzeScalarTransport({
      ...valid,
      runs: [{ id: "r", discretization: "a", timeStep: 0.1, profiles: [{ time: 0.1, values: valid.initialProfile, injected: -1 }] }],
    })).toThrow(/injected/);

    const tool = scalarTransportTool();
    expect(tool.name).toBe("app__run_scalar_transport");
    const result = await tool.invoke(valid as unknown as Record<string, unknown>) as { matchedProfileCount: number };
    expect(result.matchedProfileCount).toBe(0);
  });
});
