import { describe, expect, it } from "vitest";
import {
  analyzePartitionedCoupling,
  partitionedCouplingTool,
  type CouplingStepInput,
  type PartitionedCouplingOptions,
} from "../app/main/services/workflows/partitionedCoupling";

function exchange(subiteration: number, residual: number, fluidWork = 1, structureWork = 1, fluidTime?: number, structureTime?: number) {
  return {
    subiteration, residual,
    ...(fluidTime !== undefined ? { fluidTime } : {}),
    ...(structureTime !== undefined ? { structureTime } : {}),
    fluidWork, structureWork,
  };
}

function accepted(residuals: number[], work: number[][] = residuals.map(() => [1, 1])) {
  return {
    attempt: 1, outcome: "accepted" as const,
    exchanges: residuals.map((residual, index) => exchange(index + 1, residual, work[index][0], work[index][1])),
  };
}

describe("partitioned coupling convergence", () => {
  it("compares fixed relaxation with acceleration schemes at equal time steps, checks rollback and plots residuals/subiterations/work", () => {
    const fixedSteps: CouplingStepInput[] = [
      {
        timeStep: 0.5, fromTime: 0, toTime: 0.5,
        attempts: [{
          attempt: 1, outcome: "accepted",
          exchanges: [
            exchange(1, 1, 1, 2, 0.5, 0.5), exchange(2, 0.2, 1, 2, 0.5, 0.5), exchange(3, 1e-7, 1, 2, 0.5, 0.5),
          ],
        }],
      },
      {
        timeStep: 0.5, fromTime: 0.5, toTime: 1,
        attempts: [
          {
            attempt: 1, outcome: "rejected", rollback: { fluidTime: 0.5, structureTime: 0.5 },
            exchanges: [exchange(1, 0.05, 1, 1, 0.5, 0.5)],
          },
          {
            attempt: 2, outcome: "accepted",
            exchanges: [exchange(1, 0.02, 1, 2, 1, 1), exchange(2, 5e-7, 1, 2, 1, 1)],
          },
        ],
      },
      {
        timeStep: 0.5, fromTime: 1, toTime: 1.5,
        attempts: [{
          attempt: 1, outcome: "accepted",
          exchanges: [exchange(1, 0.02, 1, 1, 1.5, 1.5), exchange(2, 5e-7, 1, 1, 1.5, 1.5)],
        }],
      },
    ];
    const options: PartitionedCouplingOptions = {
      schemes: [
        { id: "fixed", scheme: "fixed-relaxation", relaxationFactor: 0.5, steps: fixedSteps },
        {
          id: "aitken", scheme: "aitken",
          steps: [
            { timeStep: 0.5, fromTime: 0, toTime: 0.5, attempts: [accepted([1, 1e-7], [[1, 1], [1, 1]])] },
            { timeStep: 0.5, fromTime: 0.5, toTime: 1, attempts: [accepted([0.02, 5e-7], [[1, 1], [1, 1]])] },
            { timeStep: 0.5, fromTime: 1, toTime: 1.5, attempts: [accepted([1e-7], [[1, 1]])] },
          ],
        },
        {
          id: "mvqn", scheme: "mvqn",
          steps: [
            { timeStep: 0.5, fromTime: 0, toTime: 0.5, attempts: [accepted([1, 1e-7], [[1, 1], [1, 1]])] },
            { timeStep: 0.5, fromTime: 0.5, toTime: 1, attempts: [accepted([1e-7], [[1, 1]])] },
            { timeStep: 0.5, fromTime: 1, toTime: 1.5, attempts: [accepted([1e-7], [[1, 1]])] },
          ],
        },
      ],
    };
    const report = analyzePartitionedCoupling(options);
    expect(report.settings).toEqual({ convergenceTolerance: 1e-6, timeTolerance: 1e-9, baseSchemeId: "fixed" });
    expect(report.stepGrid).toEqual({
      baseSchemeId: "fixed", equalTimeSteps: true,
      keys: ["0|0.5|0.5", "0.5|1|0.5", "1|1.5|0.5"], issues: [],
    });
    expect(report.schemes.map(scheme => scheme.id)).toEqual(["fixed", "aitken", "mvqn"]);

    const fixed = report.schemes[0];
    expect(fixed).toMatchObject({
      id: "fixed", scheme: "fixed-relaxation", relaxationFactor: 0.5, acceleration: false,
    });
    const fixedStep1 = fixed.steps[0];
    expect(fixedStep1).toMatchObject({
      key: "0|0.5|0.5", fromTime: 0, toTime: 0.5, timeStep: 0.5, attemptCount: 1,
      acceptedAttempt: 1, acceptedResidual: 1e-7, acceptedSubiterations: 3,
      acceptedConverged: true, rejectedAttempts: 0, divergedAttempts: 0,
      rollbacksChecked: 0, rollbacksVerified: 0, allRollbacksReconciled: true,
      passed: true, inconsistentExchanges: [],
    });
    expect(fixedStep1.attempts[0]).toMatchObject({
      attempt: 1, outcome: "accepted", stopReason: null, converged: true, subiterationCount: 3,
      residualFirst: 1, residualLast: 1e-7, residualMin: 1e-7, residualMax: 1,
      residualTrace: [{ subiteration: 1, residual: 1 }, { subiteration: 2, residual: 0.2 }, { subiteration: 3, residual: 1e-7 }],
      inconsistentExchanges: [], rollbackCheck: null,
    });
    expect(fixedStep1.work).toMatchObject({
      available: true, fluidWork: 3, structureWork: 6, totalWork: 9, imbalanceRatio: 2, relativeImbalance: 0.5,
    });
    expect(fixedStep1.findings.join(" ")).toMatch(/accepted attempt 1 converged at residual 1e-7 in 3 subiteration\(s\)/);

    const fixedStep2 = fixed.steps[1];
    expect(fixedStep2).toMatchObject({
      key: "0.5|1|0.5", attemptCount: 2, acceptedAttempt: 2, acceptedResidual: 5e-7,
      acceptedSubiterations: 2, acceptedConverged: true, rejectedAttempts: 1, divergedAttempts: 0,
      rollbacksChecked: 1, rollbacksVerified: 1, allRollbacksReconciled: true, passed: true,
    });
    expect(fixedStep2.attempts[0]).toMatchObject({
      attempt: 1, outcome: "rejected", converged: false,
      rollbackCheck: {
        schemeId: "fixed", stepKey: "0.5|1|0.5", attempt: 1, outcome: "rejected", required: true,
        rollbackPresent: true, fluidTime: 0.5, structureTime: 0.5, expectedTime: 0.5, verified: true,
      },
    });
    expect(fixedStep2.attempts[1]).toMatchObject({ attempt: 2, outcome: "accepted", converged: true, subiterationCount: 2 });
    expect(fixedStep2.work).toMatchObject({ available: true, fluidWork: 3, structureWork: 5, totalWork: 8 });
    expect(fixedStep2.work.relativeImbalance).toBeCloseTo(2 / 5, 10);

    expect(fixed.summary).toMatchObject({
      totalSteps: 3, acceptedSteps: 3, rejectedAttempts: 1, divergedAttempts: 0, incompleteAttempts: 0,
      totalAttempts: 4, acceptedSubiterations: 7, meanAcceptedSubiterations: expect.closeTo(7 / 3, 8),
      maxAcceptedSubiterations: 3, acceptedExchanges: 7, allStepsPassed: true,
      rollbacksChecked: 1, rollbacksVerified: 1, allRollbacksReconciled: true,
      inconsistentExchanges: [], firstInconsistentExchange: null, retryProposal: null,
    });
    expect(fixed.summary.work).toMatchObject({ available: true, fluidWork: 8, structureWork: 13, totalWork: 21 });
    expect(fixed.summary.work.imbalanceRatio).toBeCloseTo(13 / 8, 8);
    expect(fixed.summary.work.relativeImbalance).toBeCloseTo(5 / 13, 8);

    const aitken = report.schemes[1];
    expect(aitken).toMatchObject({ id: "aitken", scheme: "aitken", relaxationFactor: null, acceleration: true });
    expect(aitken.summary).toMatchObject({
      acceptedSteps: 3, totalAttempts: 3, acceptedSubiterations: 5, acceptedExchanges: 5,
      meanAcceptedSubiterations: expect.closeTo(5 / 3, 8), maxAcceptedSubiterations: 2, allStepsPassed: true,
      rollbacksChecked: 0, allRollbacksReconciled: true,
    });
    expect(aitken.summary.work).toMatchObject({ available: true, fluidWork: 5, structureWork: 5, totalWork: 10, imbalanceRatio: 1, relativeImbalance: 0 });

    expect(report.comparisons).toHaveLength(2);
    const fixedVsAitken = report.comparisons[0];
    expect(fixedVsAitken).toMatchObject({
      baseSchemeId: "fixed", otherSchemeId: "aitken", equalTimeSteps: true,
      matchedStepKeys: ["0|0.5|0.5", "0.5|1|0.5", "1|1.5|0.5"],
      comparedStepKeys: ["0|0.5|0.5", "0.5|1|0.5", "1|1.5|0.5"],
      baseAcceptedSubiterations: 7, otherAcceptedSubiterations: 5,
      baseMeanSubiterations: expect.closeTo(7 / 3, 8), otherMeanSubiterations: expect.closeTo(5 / 3, 8),
      subiterationDifference: -2, subiterationChangePercent: expect.closeTo((-2 / 7) * 100, 8),
      workDifference: -11, workChangePercent: expect.closeTo((-11 / 21) * 100, 8),
      baseAllStepsPassed: true, otherAllStepsPassed: true, fasterScheme: "other",
    });
    expect(fixedVsAitken.baseWork.totalWork).toBe(21);
    expect(fixedVsAitken.otherWork.totalWork).toBe(10);
    const fixedVsMvqn = report.comparisons[1];
    expect(fixedVsMvqn).toMatchObject({
      baseSchemeId: "fixed", otherSchemeId: "mvqn", fasterScheme: "other",
      baseAcceptedSubiterations: 7, otherAcceptedSubiterations: 4,
      subiterationDifference: -3, workDifference: -13,
    });
    expect(fixedVsMvqn.subiterationChangePercent).toBeCloseTo((-3 / 7) * 100, 8);
    expect(fixedVsMvqn.workChangePercent).toBeCloseTo((-13 / 21) * 100, 8);

    expect(report.focusStep).toEqual({ key: "0|0.5|0.5", fromTime: 0, toTime: 0.5, timeStep: 0.5 });
    expect(report.residualTraces.map(trace => ({ schemeId: trace.schemeId, attempt: trace.attempt, outcome: trace.outcome, points: trace.points }))).toEqual([
      { schemeId: "fixed", attempt: 1, outcome: "accepted", points: [{ subiteration: 1, residual: 1 }, { subiteration: 2, residual: 0.2 }, { subiteration: 3, residual: 1e-7 }] },
      { schemeId: "aitken", attempt: 1, outcome: "accepted", points: [{ subiteration: 1, residual: 1 }, { subiteration: 2, residual: 1e-7 }] },
      { schemeId: "mvqn", attempt: 1, outcome: "accepted", points: [{ subiteration: 1, residual: 1 }, { subiteration: 2, residual: 1e-7 }] },
    ]);
    expect(report.firstInconsistentExchange).toBeNull();
    expect(report.retryProposal).toBeNull();
    expect(report.allRollbacksReconciled).toBe(true);
    expect(report.allSchemesPassed).toBe(true);
    expect(report.plotSvg).toContain("<svg");
    expect(report.plotSvg).toContain("<polyline");
    expect(report.plotSvg).toContain("<rect");
    expect(report.plotSvg).toContain("interface residual (log10)");
    expect(report.plotSvg).toContain("subiterations per step");
    expect(report.plotSvg).toContain("work imbalance");
    expect(report.findings.join(" ")).toMatch(/Scheme "fixed" \(fixed-relaxation, ω=0\.5\): 3\/3 steps accepted/);
    expect(report.findings.join(" ")).toMatch(/Comparison base "fixed" vs "aitken" \(aitken\) at equal time steps \(true\): accepted subiterations 7 base vs 5 other/);
    expect(report.formula).toMatch(/rollback verification/);
    expect(report.assumptions.join(" ")).toMatch(/Aitken, IQN-ILS and MVQN/);
    expect(report.exclusions.join(" ")).toMatch(/No partitioned FSI solver/);
  });

  it("identifies the first inconsistent exchange and failed rollback, proposes a reviewed retry and reports unequal grids", () => {
    const report = analyzePartitionedCoupling({
      schemes: [
        {
          id: "fixed", scheme: "fixed-relaxation", relaxationFactor: 0.4,
          steps: [
            {
              timeStep: 0.5, fromTime: 0, toTime: 0.5,
              attempts: [{
                attempt: 1, outcome: "accepted",
                exchanges: [exchange(1, 0.1, 1, 1, 0.5, 0.5), exchange(2, 1e-7, 1, 1, 0.5, 0.5)],
              }],
            },
            {
              timeStep: 0.5, fromTime: 0.5, toTime: 1,
              attempts: [
                {
                  attempt: 1, outcome: "rejected", rollback: { fluidTime: 0.4, structureTime: 0.5 },
                  exchanges: [{ subiteration: 1, residual: 0.2, fluidTime: 0.5, structureTime: 0.5 }],
                },
                {
                  attempt: 2, outcome: "accepted",
                  exchanges: [exchange(1, 0.05, 1, 1, 1, 1), exchange(2, 1e-7, 1, 1, 1, 1)],
                },
              ],
            },
          ],
        },
        {
          id: "aitken", scheme: "aitken",
          steps: [
            {
              timeStep: 0.5, fromTime: 0, toTime: 0.5,
              attempts: [{
                attempt: 1, outcome: "accepted",
                exchanges: [
                  { subiteration: 1, residual: 1, fluidTime: 0.5, structureTime: 0.5, fluidWork: 1, structureWork: 1 },
                  { subiteration: 2, residual: 1e-7, fluidTime: 0.25, structureTime: 0.5, fluidWork: 1, structureWork: 1 },
                ],
              }],
            },
            {
              timeStep: 0.5, fromTime: 0.5, toTime: 1,
              attempts: [{
                attempt: 1, outcome: "accepted",
                exchanges: [
                  { subiteration: 1, residual: 0.1, fluidTime: 1, structureTime: 1, fluidWork: 1 },
                  { subiteration: 2, residual: 1e-7, fluidTime: 1, structureTime: 1, fluidWork: 1 },
                ],
              }],
            },
          ],
        },
      ],
    });
    const [fixed, aitken] = report.schemes;
    expect(fixed.steps[1].attempts[0].rollbackCheck).toEqual({
      schemeId: "fixed", stepKey: "0.5|1|0.5", attempt: 1, outcome: "rejected", required: true,
      rollbackPresent: true, fluidTime: 0.4, structureTime: 0.5, expectedTime: 0.5, verified: false,
      reason: "participants returned to different times (fluid 0.4 vs structure 0.5); accepted time 0.5 was not restored by both participants.",
    });
    expect(fixed.steps[1].attempts[0].findings.join(" ")).toMatch(/Rollback not reconciled at step 0\.5\|1\|0\.5, attempt 1/);
    expect(fixed.steps[1]).toMatchObject({ passed: false, allRollbacksReconciled: false, acceptedAttempt: 2 });
    expect(fixed.steps[0].passed).toBe(true);
    expect(fixed.summary).toMatchObject({
      acceptedSteps: 2, rollbacksChecked: 1, rollbacksVerified: 0, allRollbacksReconciled: false,
      allStepsPassed: false, firstInconsistentExchange: null,
      retryProposal: {
        required: true, schemeId: "fixed", stepKey: "0.5|1|0.5", attempt: 1, subiteration: null,
        fromTime: 0.5, action: "review and retry from last common accepted time",
        reason: "Rollback did not restore both participants to 0.5: participants returned to different times (fluid 0.4 vs structure 0.5); accepted time 0.5 was not restored by both participants.",
      },
    });
    expect(fixed.summary.work.available).toBe(false);
    expect(fixed.summary.work.reason).toMatch(/Work is missing on at least one exchange \(index 0\); both fluidWork and structureWork are required\./);
    expect(fixed.findings.join(" ")).toMatch(/Retry proposal for scheme "fixed": review and retry from last common accepted time at t=0\.5 at step 0\.5\|1\|0\.5, attempt 1 — Rollback did not restore both participants/);

    expect(aitken.steps[0].inconsistentExchanges).toEqual([{
      schemeId: "aitken", stepKey: "0|0.5|0.5", attempt: 1, subiteration: 2, residual: 1e-7,
      fluidTime: 0.25, structureTime: 0.5,
      reason: "Participants report different times during the exchange (fluidTime 0.25 vs structureTime 0.5).",
    }]);
    expect(aitken.summary.firstInconsistentExchange).toEqual(aitken.steps[0].inconsistentExchanges[0]);
    expect(aitken.steps[0].passed).toBe(false);
    expect(aitken.summary.retryProposal).toMatchObject({
      required: true, schemeId: "aitken", stepKey: "0|0.5|0.5", attempt: 1, subiteration: 2, fromTime: 0,
      action: "review and retry from last common accepted time",
      reason: "First inconsistent exchange at subiteration 2: Participants report different times during the exchange (fluidTime 0.25 vs structureTime 0.5).",
    });
    expect(report.firstInconsistentExchange).toEqual(aitken.steps[0].inconsistentExchanges[0]);
    expect(report.retryProposal).toEqual(aitken.summary.retryProposal);
    expect(report.findings.join(" ")).toMatch(/First inconsistent exchange: scheme "aitken", step 0\|0\.5\|0\.5, attempt 1, subiteration 2/);
    expect(report.allRollbacksReconciled).toBe(false);
    expect(report.allSchemesPassed).toBe(false);

    const unequal = analyzePartitionedCoupling({
      schemes: [
        {
          id: "fixed", scheme: "fixed-relaxation", relaxationFactor: 0.5,
          steps: [{ timeStep: 0.5, fromTime: 0, toTime: 0.5, attempts: [accepted([1e-7])] }],
        },
        {
          id: "aitken", scheme: "aitken",
          steps: [
            { timeStep: 0.25, fromTime: 0, toTime: 0.25, attempts: [accepted([1e-7])] },
            { timeStep: 0.25, fromTime: 0.25, toTime: 0.5, attempts: [accepted([1e-7])] },
          ],
        },
      ],
    });
    expect(unequal.stepGrid.equalTimeSteps).toBe(false);
    expect(unequal.stepGrid.issues[0]).toMatch(/Scheme "aitken" time steps differ from base "fixed"/);
    expect(unequal.comparisons[0]).toMatchObject({
      equalTimeSteps: false, matchedStepKeys: [], comparedStepKeys: [],
      baseAcceptedSubiterations: null, otherAcceptedSubiterations: null,
      fasterScheme: null, reason: "No matched time-step keys with accepted attempts on both schemes.",
    });
    expect(unequal.findings.join(" ")).toMatch(/Comparison base "fixed" vs "aitken" unavailable: no matched time-step keys/);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: PartitionedCouplingOptions = {
      schemes: [{
        id: "fixed", scheme: "fixed-relaxation", relaxationFactor: 0.5,
        steps: [{
          timeStep: 0.5, fromTime: 0, toTime: 0.5,
          attempts: [{ attempt: 1, outcome: "accepted", exchanges: [exchange(1, 1)], }],
        }],
      }],
    };
    expect(() => analyzePartitionedCoupling(null as never)).toThrow(/must be an object/);
    expect(() => analyzePartitionedCoupling({ ...valid, convergenceTolerance: 0 })).toThrow(/convergenceTolerance/);
    expect(() => analyzePartitionedCoupling({ ...valid, timeTolerance: -1 })).toThrow(/timeTolerance/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [] })).toThrow(/at least one coupling scheme/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], id: "" }] })).toThrow(/id/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], scheme: "jacobi" as never }] })).toThrow(/scheme must be/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], relaxationFactor: undefined }] })).toThrow(/relaxationFactor is required/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], relaxationFactor: 0 }] })).toThrow(/relaxationFactor/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], scheme: "aitken", relaxationFactor: 0.5 }] })).toThrow(/only valid for fixed-relaxation/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [] }] })).toThrow(/at least one step/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...valid.schemes[0].steps[0], timeStep: 0 }] }] })).toThrow(/timeStep/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...valid.schemes[0].steps[0], fromTime: 0.4, toTime: 0.5, timeStep: 0.5 }] }] })).toThrow(/must equal timeStep/);
    expect(() => analyzePartitionedCoupling({
      ...valid,
      schemes: [{
        ...valid.schemes[0],
        steps: [
          valid.schemes[0].steps[0],
          { timeStep: 0.5, fromTime: 0, toTime: 0.5, attempts: valid.schemes[0].steps[0].attempts },
        ],
      }],
    })).toThrow(/strictly increasing/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...valid.schemes[0].steps[0], attempts: [] }] }] })).toThrow(/at least one attempt/);
    const goodStep = valid.schemes[0].steps[0];
    const goodAttempt = goodStep.attempts[0];
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, attempt: 0 }] }] }] })).toThrow(/attempt/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [goodAttempt, { ...goodAttempt, outcome: "rejected" as const }] }] }] })).toThrow(/repeats attempt/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, outcome: "weird" as never }] }] }] })).toThrow(/outcome/);
    expect(() => analyzePartitionedCoupling({
      ...valid,
      schemes: [{
        ...valid.schemes[0],
        steps: [{ ...goodStep, attempts: [goodAttempt, { ...goodAttempt, attempt: 2, outcome: "accepted" as const }] }],
      }],
    })).toThrow(/more than one accepted attempt/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, stopReason: "" }] }] }] })).toThrow(/stopReason/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, rollback: { fluidTime: 0 } as never }] }] }] })).toThrow(/rollback.structureTime/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, exchanges: [] }] }] }] })).toThrow(/at least one exchange/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, exchanges: [exchange(0, 1)] }] }] }] })).toThrow(/subiteration/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, exchanges: [exchange(2, 1), exchange(1, 0.5)] }] }] }] })).toThrow(/strictly increasing/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, exchanges: [exchange(1, -1)] }] }] }] })).toThrow(/residual/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, exchanges: [{ subiteration: 1, residual: 1, fluidTime: 0.5 }] }] }] }] })).toThrow(/must be provided together/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, exchanges: [{ ...exchange(1, 1), consistent: "yes" as never }] }] }] }] })).toThrow(/consistent/);
    expect(() => analyzePartitionedCoupling({ ...valid, schemes: [{ ...valid.schemes[0], steps: [{ ...goodStep, attempts: [{ ...goodAttempt, exchanges: [{ ...exchange(1, 1), fluidWork: -1 }] }] }] }] })).toThrow(/fluidWork/);

    const tool = partitionedCouplingTool();
    expect(tool.name).toBe("app__run_partitioned_coupling");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { schemes: Array<{ id: string; summary: { acceptedSteps: number } }>; plotSvg: string };
    expect(output.schemes[0].id).toBe("fixed");
    expect(output.schemes[0].summary.acceptedSteps).toBe(1);
    expect(output.plotSvg).toContain("<svg");
  });
});
