import { describe, expect, it } from "vitest";
import {
  refinementStudyTool,
  studyRefinement,
  type RefinementStudyOptions,
  type RefinementStudyRun,
} from "../app/main/services/workflows/refinementStudy";

function sampleRun(id: string, meshRevision: string | undefined, timeStep: number, samples: Array<{ time: number; value: number | null }>, extra: Partial<RefinementStudyRun> = {}): RefinementStudyRun {
  return { id, timeStep, samples, ...(meshRevision ? { meshRevision } : {}), ...extra };
}

const diffusion = [
  { time: 0.5, value: 0.608 },
  { time: 1, value: 0.708 },
];
const diffusionMedium = [
  { time: 0.5, value: 0.602 },
  { time: 1, value: 0.702 },
];
const diffusionFine = [
  { time: 0.5, value: 0.6005 },
  { time: 1, value: 0.7005 },
];

describe("independent space and time refinement", () => {
  it("recovers the known second-order temporal trend of a transient diffusion quantity at matched sampling times", () => {
    const report = studyRefinement({
      quantity: "interface temperature", unit: "K",
      runs: [
        sampleRun("coarse", "mesh-a", 0.4, diffusion),
        sampleRun("medium", "mesh-a", 0.2, diffusionMedium),
        sampleRun("fine", "mesh-a", 0.1, diffusionFine),
      ],
    });
    expect(report.quantity).toBe("interface temperature");
    expect(report.unit).toBe("K");
    expect(report.temporalSequences).toHaveLength(1);
    const sequence = report.temporalSequences[0];
    expect(sequence.kind).toBe("temporal");
    expect(sequence.qualified).toBe(true);
    expect(sequence.fixed).toEqual({ meshRevision: "mesh-a" });
    expect(sequence.matchedTimes).toEqual([0.5, 1]);
    expect(sequence.unmatchedSamples).toEqual([]);
    expect(sequence.estimates).toHaveLength(2);
    for (const estimate of sequence.estimates) {
      expect(estimate.status).toBe("estimated");
      expect(estimate.observedOrder).toBeCloseTo(2, 6);
      expect(estimate.levels.map(level => level.runId)).toEqual(["fine", "medium", "coarse"]);
      expect(estimate.levels.map(level => level.h)).toEqual([0.1, 0.2, 0.4]);
      expect(estimate.gciPercent).toBeGreaterThan(0);
      expect(estimate.triples).toHaveLength(1);
      expect(estimate.triples[0].ratios).toEqual([2, 2]);
    }
    const first = sequence.estimates.find(estimate => estimate.samplingTime === 0.5)!;
    expect(first.extrapolatedValue).toBeCloseTo(0.6, 10);
    expect(first.gciPercent).toBeCloseTo((125 * 0.0005) / 0.6005, 8);
    const second = sequence.estimates.find(estimate => estimate.samplingTime === 1)!;
    expect(second.extrapolatedValue).toBeCloseTo(0.7, 10);
    expect(report.qualifiedRunIds).toEqual(["coarse", "medium", "fine"]);
    expect(report.unqualifiedRuns).toEqual([]);
    expect(report.formula).toMatch(/r21/);
    expect(report.assumptions.join(" ")).toMatch(/asymptotic/);
  });

  it("accepts four consistent levels and withholds non-asymptotic consecutive orders", () => {
    const consistent = studyRefinement({
      runs: [
        sampleRun("h8", "mesh", 0.8, [{ time: 1, value: 1.64 }]),
        sampleRun("h4", "mesh", 0.4, [{ time: 1, value: 1.16 }]),
        sampleRun("h2", "mesh", 0.2, [{ time: 1, value: 1.04 }]),
        sampleRun("h1", "mesh", 0.1, [{ time: 1, value: 1.01 }]),
      ],
    });
    const sequence = consistent.temporalSequences[0];
    expect(sequence.qualified).toBe(true);
    const estimate = sequence.estimates[0];
    expect(estimate.status).toBe("estimated");
    expect(estimate.observedOrder).toBeCloseTo(2, 6);
    expect(estimate.extrapolatedValue).toBeCloseTo(1, 8);
    expect(estimate.triples).toHaveLength(2);
    expect(estimate.triples.every(triple => triple.observedOrder !== null)).toBe(true);

    const nonAsymptotic = studyRefinement({
      runs: [
        sampleRun("a", "mesh", 0.8, [{ time: 1, value: 23 }]),
        sampleRun("b", "mesh", 0.4, [{ time: 1, value: 15 }]),
        sampleRun("c", "mesh", 0.2, [{ time: 1, value: 11 }]),
        sampleRun("d", "mesh", 0.1, [{ time: 1, value: 10 }]),
      ],
    });
    const bad = nonAsymptotic.temporalSequences[0];
    expect(bad.qualified).toBe(true);
    const withheld = bad.estimates[0];
    expect(withheld.status).toBe("non-asymptotic");
    expect(withheld.reason).toMatch(/Consecutive observed orders differ/);
    expect(withheld.observedOrder).toBeNull();
    expect(withheld.extrapolatedValue).toBeNull();
    expect(withheld.gciPercent).toBeNull();
    expect(withheld.triples.every(triple => triple.observedOrder === null && triple.extrapolatedValue === null && triple.gciPercent === null)).toBe(true);
    expect(nonAsymptotic.findings.join(" ")).toMatch(/withheld/);
  });

  it("withholds oscillatory or degenerate triples with a reason", () => {
    const report = studyRefinement({
      runs: [
        sampleRun("a", "mesh", 0.4, [{ time: 1, value: 1.5 }]),
        sampleRun("b", "mesh", 0.2, [{ time: 1, value: 1.6 }]),
        sampleRun("c", "mesh", 0.1, [{ time: 1, value: 1.5 }]),
      ],
    });
    const estimate = report.temporalSequences[0].estimates[0];
    expect(estimate.status).toBe("oscillatory");
    expect(estimate.reason).toMatch(/oscillatory or degenerate/);
    expect(estimate.observedOrder).toBeNull();
    expect(estimate.extrapolatedValue).toBeNull();
    expect(estimate.triples[0].reason).toMatch(/oscillatory/);
    expect(report.findings.join(" ")).toMatch(/withheld/);
  });

  it("forms spatial sequences at a fixed time step and flags a coarse time step", () => {
    const base: RefinementStudyOptions = {
      runs: [
        sampleRun("m-fine", "mesh-1", 0.05, [{ time: 0.5, value: 0.6005 }], { meshSize: 0.1 }),
        sampleRun("m-med", "mesh-2", 0.05, [{ time: 0.5, value: 0.602 }], { meshSize: 0.2 }),
        sampleRun("m-coarse", "mesh-3", 0.05, [{ time: 0.5, value: 0.608 }], { meshSize: 0.4 }),
      ],
    };
    const report = studyRefinement(base);
    expect(report.spatialSequences).toHaveLength(1);
    const spatial = report.spatialSequences[0];
    expect(spatial.kind).toBe("spatial");
    expect(spatial.fixed).toEqual({ timeStep: 0.05 });
    expect(spatial.qualified).toBe(true);
    expect(spatial.sufficientTimeStep).toBeNull();
    expect(spatial.estimates[0].status).toBe("estimated");
    expect(spatial.estimates[0].observedOrder).toBeCloseTo(2, 6);
    expect(spatial.estimates[0].extrapolatedValue).toBeCloseTo(0.6, 10);
    expect(spatial.estimates[0].levels.map(level => level.meshSize)).toEqual([0.1, 0.2, 0.4]);
    expect(spatial.estimates[0].levels[0]).toMatchObject({ runId: "m-fine", h: 0.1, meshRevision: "mesh-1", meshSize: 0.1 });

    const coarseStep = studyRefinement({
      runs: [
        ...base.runs!.map(run => ({ ...run, timeStep: 0.2 })),
        sampleRun("t-coarse", "mesh-1", 0.4, [{ time: 0.5, value: 0.61 }]),
        sampleRun("t-med", "mesh-1", 0.2, [{ time: 0.5, value: 0.602 }]),
        sampleRun("t-fine", "mesh-1", 0.1, [{ time: 0.5, value: 0.6005 }]),
      ],
      maxSpatialTimeStep: 0.15,
    });
    const flagged = coarseStep.spatialSequences.find(seq => seq.qualified && (seq.fixed as { timeStep: number }).timeStep === 0.2)!;
    expect(flagged.sufficientTimeStep).toBe(false);
    expect(flagged.timeStepReason).toMatch(/maxSpatialTimeStep/);
    expect(flagged.findings.join(" ")).toMatch(/may include temporal error/);

    const finer = studyRefinement({
      runs: [
        ...base.runs!,
        sampleRun("t-a", "mesh-1", 0.4, [{ time: 0.5, value: 0.61 }]),
        sampleRun("t-b", "mesh-1", 0.2, [{ time: 0.5, value: 0.602 }]),
        sampleRun("t-c", "mesh-1", 0.1, [{ time: 0.5, value: 0.6005 }]),
      ],
    });
    const spatialFiner = finer.spatialSequences.find(seq => seq.qualified)!;
    expect(spatialFiner.sufficientTimeStep).toBe(true);
  });

  it("names excluded runs, unmatched sampling times and unqualified sequences", () => {
    const report = studyRefinement({
      runs: [
        sampleRun("fine", "mesh-a", 0.1, [{ time: 0.5, value: 0.6005 }, { time: 1, value: 0.7005 }]),
        sampleRun("medium", "mesh-a", 0.2, [{ time: 0.5, value: 0.602 }]),
        sampleRun("coarse", "mesh-a", 0.4, [{ time: 0.5, value: 0.608 }, { time: 1, value: null }]),
        sampleRun("failed-run", "mesh-a", 0.05, [{ time: 0.5, value: 0.6 }], { state: "failed" }),
        sampleRun("incompatible-run", "mesh-a", 0.025, [{ time: 0.5, value: 0.6 }], { compatible: false }),
      ],
    });
    const sequence = report.temporalSequences[0];
    expect(sequence.qualified).toBe(true);
    expect(sequence.matchedTimes).toEqual([0.5]);
    expect(sequence.estimates).toHaveLength(1);
    expect(sequence.unmatchedSamples.map(entry => entry.runId).sort()).toEqual(["coarse", "fine"]);
    expect(sequence.unmatchedSamples.every(entry => entry.time === 1)).toBe(true);
    expect(sequence.unmatchedSamples[0].reason).toMatch(/no sample|missing or non-finite/);
    expect(sequence.findings.join(" ")).toMatch(/excluded 2 unmatched sample/);
    expect(sequence.runs.find(run => run.id === "failed-run")!.usable).toBe(false);
    expect(sequence.runs.find(run => run.id === "failed-run")!.reasons.join(" ")).toMatch(/not succeeded/);
    expect(sequence.runs.find(run => run.id === "incompatible-run")!.reasons.join(" ")).toMatch(/incompatible/);
    expect(report.unqualifiedRuns.map(run => run.id).sort()).toEqual(["failed-run", "incompatible-run"]);
    expect(report.findings.join(" ")).toMatch(/Run "failed-run" is excluded/);

    const tooFew = studyRefinement({
      runs: [
        sampleRun("a", "mesh-a", 0.1, [{ time: 0, value: 1 }]),
        sampleRun("b", "mesh-a", 0.2, [{ time: 0, value: 2 }]),
      ],
    });
    expect(tooFew.temporalSequences[0].qualified).toBe(false);
    expect(tooFew.temporalSequences[0].reasons.join(" ")).toMatch(/at least three usable runs/);
    expect(tooFew.temporalSequences[0].estimates).toEqual([]);
    expect(tooFew.findings.join(" ")).toMatch(/unqualified/);

    const duplicate = studyRefinement({
      runs: [
        sampleRun("a", "mesh-a", 0.1, [{ time: 0, value: 1 }]),
        sampleRun("b", "mesh-a", 0.1, [{ time: 0, value: 2 }]),
        sampleRun("c", "mesh-a", 0.2, [{ time: 0, value: 3 }]),
        sampleRun("d", "mesh-a", 0.4, [{ time: 0, value: 4 }]),
      ],
    });
    expect(duplicate.temporalSequences[0].qualified).toBe(false);
    expect(duplicate.temporalSequences[0].reasons.join(" ")).toMatch(/repeats time steps/);

    const noMeshSizes = studyRefinement({
      runs: [
        sampleRun("a", undefined, 0.1, [{ time: 0, value: 1 }]),
        sampleRun("b", undefined, 0.1, [{ time: 0, value: 2 }]),
        sampleRun("c", undefined, 0.1, [{ time: 0, value: 3 }]),
      ],
    });
    const spatial = noMeshSizes.spatialSequences[0];
    expect(spatial.qualified).toBe(false);
    expect(spatial.reasons.join(" ")).toMatch(/distinct meshSize/);
    expect(spatial.runs.every(run => run.usable === false && run.reasons.join(" ").includes("meshSize"))).toBe(true);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: RefinementStudyOptions = {
      runs: [
        sampleRun("a", "mesh", 0.4, [{ time: 0.5, value: 1.5 }]),
        sampleRun("b", "mesh", 0.2, [{ time: 0.5, value: 1.25 }]),
        sampleRun("c", "mesh", 0.1, [{ time: 0.5, value: 1.125 }]),
      ],
    };
    expect(() => studyRefinement({ runs: [] })).toThrow(/at least one run/);
    expect(() => studyRefinement({
      runs: [valid.runs![0], valid.runs![0]],
    })).toThrow(/Duplicate run id/);
    expect(() => studyRefinement({ runs: [{ id: "x", timeStep: 0, samples: [{ time: 0, value: 1 }] }] })).toThrow(/timeStep/);
    expect(() => studyRefinement({ runs: [{ id: "x", timeStep: 1, meshSize: 0, samples: [{ time: 0, value: 1 }] }] })).toThrow(/meshSize/);
    expect(() => studyRefinement({ runs: [{ id: "x", timeStep: 1, samples: [{ time: 1, value: 1 }, { time: 0, value: 2 }] }] })).toThrow(/strictly increasing/);
    expect(() => studyRefinement({ runs: [{ id: "x", timeStep: 1, samples: [{ time: 0, value: "one" as never }] }] })).toThrow(/finite number or null/);
    expect(() => studyRefinement({ runs: [{ id: "x", timeStep: 1, state: "cancelled" as never, samples: [{ time: 0, value: 1 }] }] })).toThrow(/state/);
    expect(() => studyRefinement({ ...valid, timeTolerance: -1 })).toThrow(/timeTolerance/);
    expect(() => studyRefinement({ ...valid, orderTolerance: 0 })).toThrow(/orderTolerance/);
    expect(() => studyRefinement({ ...valid, maxSpatialTimeStep: 0 })).toThrow(/maxSpatialTimeStep/);

    const tool = refinementStudyTool();
    expect(tool.name).toBe("app__run_refinement_study");
    const result = await tool.invoke(valid as unknown as Record<string, unknown>) as { temporalSequences: Array<{ qualified: boolean }> };
    expect(result.temporalSequences[0].qualified).toBe(true);
  });
});
