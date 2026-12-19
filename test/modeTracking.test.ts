import { describe, expect, it } from "vitest";
import {
  analyzeModeTracking,
  modeTrackingTool,
  type ModeTrackingOptions,
} from "../app/main/services/workflows/modeTracking";

describe("mode tracking and harmonic response", () => {
  it("pairs modes by mass-weighted MAC across a frequency-order crossing and reports participation", () => {
    const report = analyzeModeTracking({
      reference: {
        dofs: ["u1", "u2"], masses: [2, 1],
        modes: [
          { id: "A", frequencyHz: 1, shape: [1, 0], dampingRatio: 0.02 },
          { id: "B", frequencyHz: 2, shape: [0, 1], dampingRatio: 0.05 },
        ],
      },
      candidate: {
        dofs: ["u1", "u2"], masses: [2, 1],
        modes: [
          { id: "B-new", frequencyHz: 1.2, shape: [0, 1] },
          { id: "A-new", frequencyHz: 3, shape: [1, 0] },
        ],
      },
      influenceVector: [1, 1],
    });
    expect(report.settings).toMatchObject({
      dofCount: 2, dofLabels: ["u1", "u2"], massWeighting: "reference-diagonal",
      candidateMassesDiffer: false, influenceVectorProvided: true,
    });
    expect(report.trackedModes).toHaveLength(2);
    expect(report.trackedModes[0]).toMatchObject({
      pairing: "mode", referenceMode: "A", candidateMode: "A-new",
      referenceFrequencyHz: 1, candidateFrequencyHz: 3, mac: 1,
      ambiguous: false, frequencyRatio: 3, frequencyShiftPercent: 200, crossed: true,
    });
    expect(report.trackedModes[1]).toMatchObject({
      pairing: "mode", referenceMode: "B", candidateMode: "B-new",
      referenceFrequencyHz: 2, candidateFrequencyHz: 1.2, mac: 1,
      ambiguous: false, frequencyRatio: 0.6, frequencyShiftPercent: -40, crossed: true,
    });
    expect(report.crossingCount).toBe(1);
    expect(report.crossings).toEqual([{
      referenceModeA: "A", referenceModeB: "B",
      candidateModeA: "A-new", candidateModeB: "B-new",
      referenceOrder: ["A", "B"], candidateOrder: ["B-new", "A-new"],
    }]);
    expect(report.findings.join(" ")).toMatch(/Mode crossing detected/);
    expect(report.ambiguousPairings).toBe(0);
    expect(report.unmatched).toEqual([]);
    expect(report.subspacePairings).toEqual([]);

    expect(report.modalMass.available).toBe(true);
    expect(report.modalMass.truncated).toBe(false);
    expect(report.modalMass.reason).toBeUndefined();
    const candidateMass = report.modalMass.candidate!;
    expect(candidateMass.available).toBe(true);
    expect(candidateMass.totalDirectionalMass).toBe(3);
    expect(candidateMass.retainedEffectiveMass).toBe(3);
    expect(candidateMass.retainedFraction).toBe(1);
    expect(candidateMass.modes).toHaveLength(2);
    expect(candidateMass.modes[0]).toMatchObject({
      mode: "A-new", modalMass: 2, directionalCoupling: 2,
      participationFactor: 1, effectiveMass: 2,
      effectiveMassFraction: expect.closeTo(2 / 3, 10),
      cumulativeEffectiveMassFraction: expect.closeTo(2 / 3, 10),
    });
    expect(candidateMass.modes[1]).toMatchObject({
      mode: "B-new", modalMass: 1, directionalCoupling: 1,
      participationFactor: 1, effectiveMass: 1,
      effectiveMassFraction: expect.closeTo(1 / 3, 10),
      cumulativeEffectiveMassFraction: 1,
    });
    expect(report.modalMass.reference!.retainedFraction).toBe(1);
    expect(report.plots.participationSvg).toContain("<svg");
    expect(report.plots.participationSvg).toContain("Effective modal mass fractions");
    expect(report.plots.participationSvg).toContain("A-new");
    expect(report.plots.responseSvg).toBeNull();
    expect(report.response).toBeNull();
    expect(report.components.reference[0]).toMatchObject({ mode: "A", frequencyHz: 1, dampingRatio: 0.02, degenerateGroup: null });
    expect(report.components.candidate.map(item => item.mode)).toEqual(["B-new", "A-new"]);
    expect(report.formula).toMatch(/MAC\(r,c\)/);
    expect(report.assumptions.join(" ")).toMatch(/mode crossing/);
    expect(report.exclusions.join(" ")).toMatch(/No eigen-solver/);
  });

  it("treats frequency-degenerate repeated modes as paired subspaces and reports dimension/rank issues", () => {
    const report = analyzeModeTracking({
      reference: {
        masses: [1, 1],
        modes: [
          { id: "r1", frequencyHz: 10, shape: [1, 0] },
          { id: "r2", frequencyHz: 10, shape: [0, 1] },
        ],
      },
      candidate: {
        masses: [1, 1],
        modes: [
          { id: "c1", frequencyHz: 10, shape: [1, 1] },
          { id: "c2", frequencyHz: 10, shape: [1, -1] },
        ],
      },
    });
    expect(report.subspacePairings).toHaveLength(1);
    expect(report.subspacePairings[0]).toMatchObject({
      referenceModes: ["r1", "r2"], candidateModes: ["c1", "c2"],
      principalCosines: [1, 1], subspaceMac: 1,
      referenceRank: 2, candidateRank: 2, dimensionMismatch: false, ambiguous: false,
      referenceFrequencyRangeHz: [10, 10], candidateFrequencyRangeHz: [10, 10],
    });
    expect(report.trackedModes).toHaveLength(1);
    expect(report.trackedModes[0]).toMatchObject({
      pairing: "subspace", referenceModes: ["r1", "r2"], candidateModes: ["c1", "c2"],
      subspaceMac: 1, principalCosines: [1, 1], ambiguous: false,
    });
    expect(report.unmatched).toEqual([]);
    expect(report.crossings).toEqual([]);
    expect(report.components.reference.map(item => item.degenerateGroup)).toEqual([0, 0]);
    expect(report.components.candidate.map(item => item.degenerateGroup)).toEqual([0, 0]);
    expect(report.findings.join(" ")).toMatch(/Degenerate modes \[r1, r2\]/);
    expect(report.findings.join(" ")).toMatch(/individual mixing inside the subspace is expected/);
    expect(report.modalMass.available).toBe(false);
    expect(report.modalMass.truncated).toBeNull();
    expect(report.modalMass.reason).toMatch(/No influenceVector/);
    expect(report.plots.participationSvg).toBeNull();

    const mismatch = analyzeModeTracking({
      reference: { masses: [1, 1], modes: [{ id: "r1", frequencyHz: 10, shape: [1, 0] }, { id: "r2", frequencyHz: 10, shape: [0, 1] }] },
      candidate: {
        masses: [1, 1],
        modes: [
          { id: "c1", frequencyHz: 10, shape: [1, 0] },
          { id: "c2", frequencyHz: 10, shape: [0, 1] },
          { id: "c3", frequencyHz: 10, shape: [1, 1] },
        ],
      },
    });
    expect(mismatch.subspacePairings[0]).toMatchObject({ referenceRank: 2, candidateRank: 2, dimensionMismatch: true, subspaceMac: 1 });
    expect(mismatch.subspacePairings[0].reason).toMatch(/different dimensions\/ranks/);
    expect(mismatch.findings.join(" ")).toMatch(/dropped 0 linearly dependent reference and 1 candidate/);
  });

  it("flags ambiguous individual pairings, unmatched modes and truncated modal mass", () => {
    const ambiguous = analyzeModeTracking({
      matchThreshold: 0.8, ambiguityMargin: 0.05,
      reference: { modes: [{ id: "A", frequencyHz: 1, shape: [1, 0] }, { id: "B", frequencyHz: 2, shape: [0, 1] }] },
      candidate: {
        modes: [
          { id: "C", frequencyHz: 1.1, shape: [1, 0.1] },
          { id: "D", frequencyHz: 2.1, shape: [1, -0.1] },
        ],
      },
    });
    expect(ambiguous.findings.length).toBeGreaterThan(0);
    expect(ambiguous.ambiguousPairings).toBe(1);
    expect(ambiguous.trackedModes).toHaveLength(1);
    expect(ambiguous.trackedModes[0]).toMatchObject({ referenceMode: "A", candidateMode: "C", ambiguous: true });
    const expectedMac = 1 / (1 * 1.01);
    expect(ambiguous.trackedModes[0].mac).toBeCloseTo(expectedMac, 10);
    expect(ambiguous.trackedModes[0].reason).toMatch(/alternative pairing/);
    expect(ambiguous.findings.join(" ")).toMatch(/Ambiguous mode pairing/);
    expect(ambiguous.unmatched).toEqual([
      { model: "reference", mode: "B", frequencyHz: 2, reason: expect.stringMatching(/below matchThreshold/) },
      { model: "candidate", mode: "D", frequencyHz: 2.1, reason: expect.stringMatching(/No reference mode paired/) },
    ]);
    expect(ambiguous.findings.join(" ")).toMatch(/Reference mode B is untracked/);
    expect(ambiguous.findings.join(" ")).toMatch(/Candidate mode D is unmatched/);

    const truncated = analyzeModeTracking({
      reference: { masses: [1, 1], modes: [{ id: "A", frequencyHz: 1, shape: [1, 0] }, { id: "B", frequencyHz: 2, shape: [0, 1] }] },
      candidate: { masses: [2, 2], modes: [{ id: "A2", frequencyHz: 1.2, shape: [1, 0] }] },
      influenceVector: [1, 1],
      modalMassCoverage: 0.9,
    });
    expect(truncated.settings.candidateMassesDiffer).toBe(true);
    expect(truncated.findings.join(" ")).toMatch(/candidate\.masses differs/);
    expect(truncated.modalMass.available).toBe(true);
    expect(truncated.modalMass.truncated).toBe(true);
    expect(truncated.modalMass.reference!.truncated).toBe(false);
    const candidateSummary = truncated.modalMass.candidate!;
    expect(candidateSummary).toMatchObject({ available: true, truncated: true, coverageThreshold: 0.9 });
    expect(candidateSummary.retainedFraction).toBeCloseTo(0.5, 10);
    expect(candidateSummary.reason).toMatch(/below the 90\.0% coverage threshold/);
    expect(truncated.findings.join(" ")).toMatch(/Truncated modal mass \(candidate\)/);
    expect(truncated.plots.participationSvg).toContain("<svg");
  });

  it("recovers the analytical response of a damped oscillator with wrapped and unwrapped phase", () => {
    const stiffness = 4 * Math.PI * Math.PI;
    const report = analyzeModeTracking({
      reference: { modes: [{ id: "m", frequencyHz: 1, shape: [1] }] },
      candidate: { modes: [{ id: "m", frequencyHz: 1, shape: [1] }] },
      response: { kind: "oscillator", mass: 1, stiffness, dampingRatio: 0.1, forceAmplitude: 2, frequenciesHz: [0, 1, 2] },
    });
    const response = report.response!;
    expect(response.kind).toBe("oscillator");
    if (response.kind !== "oscillator") throw new Error("expected oscillator");
    expect(response.frequencyUnit).toBe("Hz");
    expect(response.phaseUnit).toBe("degrees");
    expect(response.naturalFrequencyHz).toBeCloseTo(1, 12);
    expect(response.angularNaturalFrequencyRadPerS).toBeCloseTo(2 * Math.PI, 12);
    expect(response.dampingRatio).toBeCloseTo(0.1, 12);
    expect(response.dampingC).toBeCloseTo(0.4 * Math.PI, 10);
    expect(response.staticCompliance).toBeCloseTo(2 / stiffness, 12);
    expect(response.analyticalPeakFrequencyHz).toBeCloseTo(Math.sqrt(0.98), 12);
    expect(response.resonanceAmplitude).toBeCloseTo(2 / (0.4 * Math.PI * 2 * Math.PI), 10);
    expect(response.rows).toHaveLength(3);
    expect(response.rows[0]).toMatchObject({
      frequencyHz: 0, amplitude: expect.closeTo(2 / stiffness, 10), phaseRad: 0, phaseDeg: 0,
      unwrappedPhaseRad: 0, unwrappedPhaseDeg: 0,
    });
    expect(response.rows[0].real).toBeCloseTo(2 / stiffness, 10);
    expect(response.rows[0].imag).toBeCloseTo(0, 12);
    expect(response.rows[1].frequencyHz).toBe(1);
    expect(response.rows[1].amplitude).toBeCloseTo(response.resonanceAmplitude!, 10);
    expect(response.rows[1].phaseRad).toBeCloseTo(-Math.PI / 2, 8);
    expect(response.rows[1].phaseDeg).toBeCloseTo(-90, 8);
    expect(response.rows[1].unwrappedPhaseDeg).toBeCloseTo(-90, 8);
    const expectedTwo = 2 / (Math.PI * Math.PI * Math.sqrt(144 + 2.56));
    expect(response.rows[2].amplitude).toBeCloseTo(expectedTwo, 10);
    expect(response.rows[2].phaseDeg).toBeLessThan(-170);
    expect(response.rows[2].unwrappedPhaseDeg).toBeCloseTo(response.rows[2].phaseDeg!, 8);
    expect(response.peak).toEqual({ frequencyHz: 1, amplitude: expect.closeTo(response.rows[1].amplitude!, 10) });
    expect(response.amplitudeConvention).toMatch(/forceAmplitude/);
    expect(response.phaseConvention).toMatch(/\(−π, π\]/);
    expect(response.phaseUnwrapping).toMatch(/smallest delta/);
    expect(report.plots.responseSvg).toContain("<svg");
    expect(report.plots.responseSvg).toContain("<polyline");
    expect(report.plots.responseSvg).toContain("Hz");

    const undamped = analyzeModeTracking({
      reference: { modes: [{ id: "m", frequencyHz: 1, shape: [1] }] },
      candidate: { modes: [{ id: "m", frequencyHz: 1, shape: [1] }] },
      response: { kind: "oscillator", mass: 1, stiffness, frequenciesHz: [0, 1, 2] },
    });
    if (undamped.response!.kind !== "oscillator") throw new Error("expected oscillator");
    expect(undamped.response!.rows[1]).toMatchObject({ frequencyHz: 1, amplitude: null, phaseRad: null, reason: expect.stringMatching(/Undamped resonance/) });
    expect(undamped.response!.rows[0].amplitude).toBeCloseTo(1 / stiffness, 10);
    expect(undamped.findings.join(" ")).toMatch(/unbounded response/);
  });

  it("evaluates a damped modal superposition response and nulls an undamped pole", () => {
    const report = analyzeModeTracking({
      reference: { masses: [2, 1], modes: [{ id: "A", frequencyHz: 1, shape: [1, 0] }] },
      candidate: { masses: [2, 1], modes: [{ id: "A", frequencyHz: 1, shape: [1, 0], dampingRatio: 0.05 }] },
      response: {
        kind: "modal", model: "candidate", dof: 0, forceVector: [5, 0],
        frequenciesHz: [0, 1, 2],
      },
    });
    const response = report.response!;
    expect(response.kind).toBe("modal");
    if (response.kind !== "modal") throw new Error("expected modal");
    expect(response.model).toBe("candidate");
    expect(response.dof).toBe(0);
    const factor = 5 / 2;
    const staticValue = factor / (4 * Math.PI * Math.PI);
    const resonance = factor / (2 * 0.05 * 4 * Math.PI * Math.PI);
    expect(response.rows[0].amplitude).toBeCloseTo(staticValue, 10);
    expect(response.rows[1].amplitude).toBeCloseTo(resonance, 10);
    expect(response.rows[1].phaseDeg).toBeCloseTo(-90, 8);
    expect(response.peak).toEqual({ frequencyHz: 1, amplitude: expect.closeTo(resonance, 10) });
    expect(response.amplitudeConvention).toMatch(/Receptance at response dof/);
    expect(response.phaseConvention).toMatch(/atan2/);
    expect(report.plots.responseSvg).toContain("<polyline");

    const wrapped = analyzeModeTracking({
      reference: { masses: [1, 1], modes: [{ id: "m1", frequencyHz: 1, shape: [1, 0] }, { id: "m2", frequencyHz: 2, shape: [-0.5, 1] }] },
      candidate: { masses: [1, 1], modes: [{ id: "m1", frequencyHz: 1, shape: [1, 0] }, { id: "m2", frequencyHz: 2, shape: [-0.5, 1] }] },
      response: { kind: "modal", model: "candidate", dof: 0, forceVector: [1, 1], dampingRatios: [0.1, 0.1], frequenciesHz: [1.7, 1.8] },
    });
    if (wrapped.response!.kind !== "modal") throw new Error("expected modal");
    const wrappedRows = wrapped.response!.rows;
    expect(wrappedRows[0].phaseDeg).toBeCloseTo(-178.94, 1);
    expect(wrappedRows[1].phaseDeg).toBeCloseTo(173.89, 1);
    expect(wrappedRows[1].phaseDeg! - wrappedRows[0].phaseDeg!).toBeGreaterThan(180);
    expect(wrappedRows[1].unwrappedPhaseDeg!).toBeLessThan(wrappedRows[0].unwrappedPhaseDeg!);
    expect(wrappedRows[1].unwrappedPhaseDeg).toBeCloseTo(-186.11, 1);
    expect(Math.abs(wrappedRows[1].unwrappedPhaseRad! - wrappedRows[0].unwrappedPhaseRad!)).toBeLessThan(Math.PI);

    const undamped = analyzeModeTracking({
      reference: { masses: [2, 1], modes: [{ id: "A", frequencyHz: 1, shape: [1, 0] }] },
      candidate: { masses: [2, 1], modes: [{ id: "A", frequencyHz: 1, shape: [1, 0] }] },
      response: { kind: "modal", dof: 0, forceVector: [5, 0], frequenciesHz: [0, 1, 2] },
    });
    const undampedResponse = undamped.response!;
    if (undampedResponse.kind !== "modal") throw new Error("expected modal");
    expect(undampedResponse.rows[1]).toMatchObject({ amplitude: null, reason: expect.stringMatching(/undamped modal pole/) });
    expect(undampedResponse.rows[0].amplitude).toBeCloseTo(staticValue, 10);
    expect(undamped.findings.join(" ")).toMatch(/modal response row coincides with an undamped pole/);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: ModeTrackingOptions = {
      reference: { masses: [1], modes: [{ id: "A", frequencyHz: 1, shape: [1] }] },
      candidate: { masses: [1], modes: [{ id: "A", frequencyHz: 1.2, shape: [1] }] },
    };
    expect(() => analyzeModeTracking(null as never)).toThrow(/must be an object/);
    expect(() => analyzeModeTracking({ ...valid, reference: { modes: [] } as never })).toThrow(/at least one mode/);
    expect(() => analyzeModeTracking({ ...valid, reference: { modes: [{ id: "A", frequencyHz: 1, shape: [1] }, { id: "A", frequencyHz: 2, shape: [0.5] }] } })).toThrow(/duplicate id/);
    expect(() => analyzeModeTracking({ ...valid, reference: { modes: [{ frequencyHz: -1, shape: [1] }] } })).toThrow(/frequencyHz/);
    expect(() => analyzeModeTracking({ ...valid, reference: { modes: [{ frequencyHz: 1, shape: [0] }] } })).toThrow(/non-zero/);
    expect(() => analyzeModeTracking({ ...valid, reference: { masses: [0], modes: [{ frequencyHz: 1, shape: [1] }] } })).toThrow(/masses\[0\]/);
    expect(() => analyzeModeTracking({ ...valid, reference: { masses: [1, 2], modes: [{ frequencyHz: 1, shape: [1] }] } })).toThrow(/masses must be an array of 1/);
    expect(() => analyzeModeTracking({ ...valid, reference: { dofs: ["u"], masses: [1], modes: [{ frequencyHz: 1, shape: [1] }] }, candidate: { dofs: ["v"], modes: [{ frequencyHz: 1, shape: [1] }] } })).toThrow(/dofs are incompatible/);
    expect(() => analyzeModeTracking({ ...valid, candidate: { modes: [{ frequencyHz: 1, shape: [1, 2] }] } })).toThrow(/compatible degrees of freedom/);
    expect(() => analyzeModeTracking({ ...valid, matchThreshold: 0 })).toThrow(/matchThreshold/);
    expect(() => analyzeModeTracking({ ...valid, ambiguityMargin: -1 })).toThrow(/ambiguityMargin/);
    expect(() => analyzeModeTracking({ ...valid, degeneracyTolerance: -1 })).toThrow(/degeneracyTolerance/);
    expect(() => analyzeModeTracking({ ...valid, modalMassCoverage: 0 })).toThrow(/modalMassCoverage/);
    expect(() => analyzeModeTracking({ ...valid, influenceVector: [1, 2] })).toThrow(/influenceVector/);
    expect(() => analyzeModeTracking({ ...valid, response: { kind: "oscillator", mass: 1, stiffness: 1, damping: 1, dampingRatio: 0.1, frequenciesHz: [1] } })).toThrow(/not both/);
    expect(() => analyzeModeTracking({ ...valid, response: { kind: "oscillator", mass: 1, stiffness: 1, frequenciesHz: [] } })).toThrow(/1 to 4000/);
    expect(() => analyzeModeTracking({ ...valid, response: { kind: "modal", dof: 1, forceVector: [1], frequenciesHz: [1] } })).toThrow(/dof/);
    expect(() => analyzeModeTracking({ ...valid, response: { kind: "modal", dof: 0, forceVector: [1], frequenciesHz: [1], dampingRatios: [] } })).toThrow(/dampingRatios/);
    expect(() => analyzeModeTracking({ ...valid, response: { kind: "weird", frequenciesHz: [1] } as never })).toThrow(/response.kind/);

    const tool = modeTrackingTool();
    expect(tool.name).toBe("app__run_mode_tracking");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { trackedModes: unknown[] };
    expect(output.trackedModes).toHaveLength(1);
  });
});
