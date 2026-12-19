import { describe, expect, it } from "vitest";
import {
  inspectNonlinearIterations,
  nonlinearIterationTool,
  type NonlinearIterationOptions,
} from "../app/main/services/workflows/nonlinearIteration";

function attempt(step: number, n: number, outcome: string, residuals: number[]) {
  return {
    step, attempt: n, outcome: outcome as never,
    ...(outcome === "rejected" ? { timeStep: 0.1 } : {}),
    iterations: residuals.map((residual, index) => ({
      iteration: index + 1, residual,
      ...(step === 1 && n === 1 ? {
        incrementNorm: 1 / (index + 1),
        lineSearchFactor: index === 1 ? 0.5 : 1,
        tangentRebuilt: index % 2 === 0,
        activeContactCount: Math.max(0, 2 - Math.floor(index / 2)),
      } : {}),
    })),
  };
}

describe("nonlinear iteration inspector", () => {
  it("aligns fields, classifies traces, replays cutbacks and preserves failed attempts", () => {
    const options: NonlinearIterationOptions = {
      attempts: [
        attempt(1, 1, "rejected", [1, 0.5, 0.8, 0.45, 0.75, 0.4]),
        attempt(1, 2, "converged", [0.8, 0.4, 0.2, 0.1, 0.05]),
        attempt(2, 1, "rejected", [1, 0.5, 0.25, 0.245, 0.244, 0.243]),
        attempt(2, 2, "diverged", [1, 2, 5, 12, 30]),
        attempt(2, 3, "converged", [0.5, 0.2, 0.05, 0.01]),
      ],
    };
    const report = inspectNonlinearIterations(options);
    expect(report.attempts.map(item => `${item.step}:${item.attempt}`)).toEqual(["1:1", "1:2", "2:1", "2:2", "2:3"]);
    const oscillating = report.attempts[0];
    expect(oscillating.outcome).toBe("rejected");
    expect(oscillating.preserved).toBe(true);
    expect(oscillating.diagnostics).toMatchObject({
      tracePattern: "oscillating", residualFirst: 1, residualLast: 0.4,
      residualMin: 0.4, residualMax: 1, residualLastOverFirst: 0.4,
      significantReversals: 4, tangentRebuildCount: 3,
      lineSearchMin: 0.5, lineSearchMax: 1, activeContactMin: 0, activeContactMax: 2,
    });
    expect(oscillating.diagnostics.reason).toMatch(/reversed 4 times/);
    expect(oscillating.iterations[1]).toMatchObject({
      iteration: 2, residual: 0.5, incrementNorm: 0.5,
      lineSearchFactor: 0.5, tangentRebuilt: false, activeContactCount: 2,
    });
    expect(oscillating.availableFields).toEqual({
      residual: true, incrementNorm: true, lineSearchFactor: true, tangentRebuilt: true, activeContactCount: true,
    });
    expect(oscillating.unavailableFields).toEqual([]);
    expect(oscillating.findings.join(" ")).toMatch(/oscillates/);

    const firstConverged = report.attempts[1];
    expect(firstConverged.diagnostics.tracePattern).toBe("decreasing");
    expect(firstConverged.availableFields).toEqual({
      residual: true, incrementNorm: false, lineSearchFactor: false, tangentRebuilt: false, activeContactCount: false,
    });
    expect(firstConverged.unavailableFields).toEqual(["incrementNorm", "lineSearchFactor", "tangentRebuilt", "activeContactCount"]);
    expect(firstConverged.iterations[0]).toMatchObject({
      residual: 0.8, incrementNorm: null, lineSearchFactor: null, tangentRebuilt: null, activeContactCount: null,
    });
    expect(firstConverged.diagnostics.tangentRebuildCount).toBeNull();

    const stagnating = report.attempts[2];
    expect(stagnating.diagnostics.tracePattern).toBe("stagnating");
    expect(stagnating.diagnostics.lastWindowRelativeChange).toBeCloseTo((0.245 - 0.243) / 0.245, 10);
    expect(stagnating.findings.join(" ")).toMatch(/stagnates/);
    const diverging = report.attempts[3];
    expect(diverging.diagnostics.tracePattern).toBe("diverging");
    expect(diverging.findings.join(" ")).toMatch(/diverged/);
    expect(report.attempts[4].diagnostics.tracePattern).toBe("decreasing");

    expect(report.steps).toEqual([
      { step: 1, attempts: [1, 2], outcomes: ["rejected", "converged"], acceptedAttempt: 2, hasCutback: true, allAttemptsPreserved: true },
      { step: 2, attempts: [1, 2, 3], outcomes: ["rejected", "diverged", "converged"], acceptedAttempt: 3, hasCutback: true, allAttemptsPreserved: true },
    ]);
    expect(report.cutbacks).toMatchObject([
      { step: 1, fromAttempt: 1, toAttempt: 2, fromOutcome: "rejected", toOutcome: "converged", recovered: true, failedAttemptPreserved: true, fromTracePattern: "oscillating", toTracePattern: "decreasing" },
      { step: 2, fromAttempt: 1, toAttempt: 2, fromOutcome: "rejected", toOutcome: "diverged", recovered: false, failedAttemptPreserved: true, fromTracePattern: "stagnating", toTracePattern: "diverging" },
      { step: 2, fromAttempt: 2, toAttempt: 3, fromOutcome: "diverged", toOutcome: "converged", recovered: true, failedAttemptPreserved: true, fromTracePattern: "diverging", toTracePattern: "decreasing" },
    ]);
    expect(report.replay.map(entry => `${entry.step}:${entry.attempt}:${entry.cutback}:${entry.preserved}`)).toEqual([
      "1:1:false:true", "1:2:true:true", "2:1:false:true", "2:2:true:true", "2:3:true:true",
    ]);
    expect(report.replay[1]).toMatchObject({ previousAttemptOutcome: "rejected", outcome: "converged" });
    expect(report.replay[2]).toMatchObject({ cutback: false, previousAttemptOutcome: null });
    expect(report.preservationCheck).toEqual({ rejectedAttemptCount: 3, rejectedAttemptsPreserved: true, acceptedAfterCutback: true });
    expect(report.findings.join(" ")).toMatch(/remain preserved/);
    expect(report.findings.join(" ")).toMatch(/cutback recovered/);
    expect(report.formula).toMatch(/relative change/);
    expect(report.assumptions.join(" ")).toMatch(/never discarded/);
  });

  it("keeps missing fields null and records unavailable traces and partial-field findings", () => {
    const report = inspectNonlinearIterations({
      attempts: [
        {
          step: 1, attempt: 1, outcome: "rejected",
          iterations: [{ iteration: 1, incrementNorm: 1 }, { iteration: 2, incrementNorm: 0.5 }],
        },
        {
          step: 1, attempt: 2, outcome: "rejected",
          iterations: [{ iteration: 1, residual: 2 }],
        },
        {
          step: 1, attempt: 3, outcome: "unknown",
          iterations: [
            { iteration: 1, residual: 4, incrementNorm: 1 },
            { iteration: 2, incrementNorm: 0.5 },
            { iteration: 3, residual: 1 },
          ],
        },
      ],
    });
    const noResidual = report.attempts[0];
    expect(noResidual.diagnostics).toMatchObject({
      tracePattern: "unavailable", residualFirst: null, residualLast: null,
      tangentRebuildCount: null, lineSearchMin: null,
    });
    expect(noResidual.diagnostics.reason).toMatch(/No residual values/);
    expect(noResidual.availableFields.residual).toBe(false);
    expect(noResidual.unavailableFields).toContain("residual");
    expect(noResidual.iterations[0]).toMatchObject({ residual: null, incrementNorm: 1, lineSearchFactor: null });
    expect(noResidual.findings.join(" ")).toMatch(/No residual values/);

    const singleResidual = report.attempts[1];
    expect(singleResidual.diagnostics.tracePattern).toBe("unavailable");
    expect(singleResidual.diagnostics.reason).toMatch(/Fewer than two residual values/);
    expect(singleResidual.diagnostics.residualFirst).toBe(2);
    expect(singleResidual.diagnostics.residualLast).toBe(2);

    const partial = report.attempts[2];
    expect(partial.iterations.map(row => row.residual)).toEqual([4, null, 1]);
    expect(partial.diagnostics.tracePattern).toBe("decreasing");
    expect(partial.findings.join(" ")).toMatch(/missing residual,? .*values in some iterations/);
    expect(report.preservationCheck).toEqual({ rejectedAttemptCount: 2, rejectedAttemptsPreserved: true, acceptedAfterCutback: false });
    expect(report.steps[0].acceptedAttempt).toBeNull();
    expect(report.steps[0].hasCutback).toBe(true);
  });

  it("uses explicit tolerances for divergence, stagnation and oscillation thresholds", () => {
    const increasing = inspectNonlinearIterations({
      attempts: [{ step: 1, attempt: 1, outcome: "unknown", iterations: [1, 1.5, 3].map((residual, index) => ({ iteration: index + 1, residual })) }],
    });
    expect(increasing.attempts[0].diagnostics.tracePattern).toBe("increasing");

    const diverging = inspectNonlinearIterations({
      divergenceFactor: 2,
      attempts: [{ step: 1, attempt: 1, outcome: "unknown", iterations: [1, 1.5, 3].map((residual, index) => ({ iteration: index + 1, residual })) }],
    });
    expect(diverging.attempts[0].diagnostics.tracePattern).toBe("diverging");

    const oscillating = inspectNonlinearIterations({
      oscillationTolerance: 0.01,
      attempts: [{ step: 1, attempt: 1, outcome: "unknown", iterations: [1, 0.9, 1.0, 0.89, 0.99].map((residual, index) => ({ iteration: index + 1, residual })) }],
    });
    expect(oscillating.attempts[0].diagnostics.tracePattern).toBe("oscillating");

    const looseStagnation = inspectNonlinearIterations({
      stagnationWindow: 2,
      stagnationTolerance: 0.5,
      attempts: [{ step: 1, attempt: 1, outcome: "unknown", iterations: [1, 0.9].map((residual, index) => ({ iteration: index + 1, residual })) }],
    });
    expect(looseStagnation.attempts[0].diagnostics.tracePattern).toBe("stagnating");
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: NonlinearIterationOptions = {
      attempts: [{ step: 1, attempt: 1, outcome: "converged", iterations: [{ iteration: 1, residual: 2 }, { iteration: 2, residual: 1 }] }],
    };
    expect(() => inspectNonlinearIterations({ attempts: [] })).toThrow(/at least one attempt/);
    expect(() => inspectNonlinearIterations({
      attempts: [valid.attempts[0], valid.attempts[0]],
    })).toThrow(/Duplicate attempt/);
    expect(() => inspectNonlinearIterations({ attempts: [{ ...valid.attempts[0], step: 0 }] })).toThrow(/step/);
    expect(() => inspectNonlinearIterations({ attempts: [{ ...valid.attempts[0], outcome: "weird" as never }] })).toThrow(/outcome/);
    expect(() => inspectNonlinearIterations({ attempts: [{ ...valid.attempts[0], iterations: [] }] })).toThrow(/at least one iteration/);
    expect(() => inspectNonlinearIterations({
      attempts: [{ step: 1, attempt: 1, iterations: [{ iteration: 2, residual: 1 }, { iteration: 1, residual: 0.5 }] }],
    })).toThrow(/strictly increasing/);
    expect(() => inspectNonlinearIterations({
      attempts: [{ step: 1, attempt: 1, iterations: [{ iteration: 1, residual: -1 }] }],
    })).toThrow(/residual/);
    expect(() => inspectNonlinearIterations({
      attempts: [{ step: 1, attempt: 1, iterations: [{ iteration: 1, lineSearchFactor: 0 }] }],
    })).toThrow(/lineSearchFactor/);
    expect(() => inspectNonlinearIterations({
      attempts: [{ step: 1, attempt: 1, iterations: [{ iteration: 1, activeContactCount: 1.5 }] }],
    })).toThrow(/activeContactCount/);
    expect(() => inspectNonlinearIterations({ ...valid, stagnationWindow: 1 })).toThrow(/stagnationWindow/);
    expect(() => inspectNonlinearIterations({ ...valid, stagnationTolerance: 1 })).toThrow(/stagnationTolerance/);
    expect(() => inspectNonlinearIterations({ ...valid, oscillationTolerance: 1 })).toThrow(/oscillationTolerance/);
    expect(() => inspectNonlinearIterations({ ...valid, divergenceFactor: 1 })).toThrow(/divergenceFactor/);

    const tool = nonlinearIterationTool();
    expect(tool.name).toBe("app__run_nonlinear_iteration_inspector");
    const result = await tool.invoke(valid as unknown as Record<string, unknown>) as { attempts: Array<{ diagnostics: { tracePattern: string } }> };
    expect(result.attempts[0].diagnostics.tracePattern).toBe("decreasing");
  });
});
