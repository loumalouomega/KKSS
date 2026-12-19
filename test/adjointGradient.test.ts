import { describe, expect, it } from "vitest";
import {
  adjointGradientTool,
  verifyAdjointGradient,
  type AdjointGradientOptions,
} from "../app/main/services/workflows/adjointGradient";

function smoothStep(h: number, topologyChanged = false, contactStateChanged = false) {
  return {
    h, forward: Math.pow(1 + h, 4), backward: Math.pow(1 - h, 4),
    topologyChanged, contactStateChanged,
    meshQuality: "preserved" as const,
    convergence: { converged: true, iterations: 4, residual: 1e-9 },
  };
}

const evidence = { convergence: { converged: true, iterations: 12, residual: 1e-10 }, meshQuality: "preserved" as const };

function defaults(): AdjointGradientOptions {
  return {
    objective: "compliance", unit: "N m",
    designVariable: { name: "thickness", value: 1, scale: 100 },
    adjoint: { derivative: 4, ...evidence },
    finiteDifferences: [smoothStep(0.1), smoothStep(0.05), smoothStep(0.02)],
    tolerance: { relative: 1e-3 },
  };
}

describe("adjoint gradient verification", () => {
  it("recovers the expected second-order truncation trend on a smooth compliance response", () => {
    const report = verifyAdjointGradient(defaults());
    expect(report.objective).toBe("compliance");
    expect(report.unit).toBe("N m");
    expect(report.designVariable).toEqual({ name: "thickness", value: 1, scale: 100 });
    expect(report.adjoint).toMatchObject({
      derivative: 4, scaledDerivative: 400, scale: 100,
      meshQuality: "preserved", evidenceComplete: true, issues: [],
    });
    expect(report.steps).toHaveLength(3);
    const smallest = report.steps.find(step => step.h === 0.02)!;
    expect(smallest).toMatchObject({
      h: 0.02, relativeStep: 0.0002, meshQuality: "preserved", evidenceComplete: true, usable: true, suspect: false,
    });
    expect(smallest.centralDerivative).toBeCloseTo(4.0016, 10);
    expect(smallest.centralDerivativeScaled).toBeCloseTo(400.16, 8);
    expect(smallest.errorAbsolute).toBeCloseTo(0.0016, 10);
    expect(smallest.errorRelative).toBeCloseTo(0.0004, 10);
    expect(report.bestStep).toMatchObject({ h: 0.02, errorAbsolute: expect.closeTo(0.0016, 10) });
    expect(report.bestStep!.centralDerivativeScaled).toBeCloseTo(400.16, 8);
    expect(report.verification).toMatchObject({ assessed: true, passed: true, evidenceComplete: true });
    expect(report.trend.smoothTrend).toBe(true);
    expect(report.trend.cancellationsSuspected).toBe(false);
    expect(report.trend.nonSmoothOrWrongOrder).toBe(false);
    expect(report.trend.observedOrders.map(entry => entry.observedOrder)).toEqual([expect.closeTo(2, 5), expect.closeTo(2, 5)]);
    expect(report.trend.observedOrders.every(entry => entry.consistentWithExpected)).toBe(true);
    expect(report.suspectSteps).toEqual([]);
    expect(report.findings).toEqual([]);
    expect(report.formula).toMatch(/Central finite difference/);
    expect(report.assumptions.join(" ")).toMatch(/topology or contact state/);
  });

  it("flags suspect perturbations that change topology or contact state and excludes them from best-step selection", () => {
    const options = defaults();
    options.finiteDifferences = [
      smoothStep(0.1, true, false),
      { ...smoothStep(0.05), forward: 4 * 0.05, backward: 0, contactStateChanged: true },
      smoothStep(0.02),
    ];
    const report = verifyAdjointGradient(options);
    expect(report.suspectSteps.map(step => step.h)).toEqual([0.1, 0.05]);
    expect(report.suspectSteps[0].reasons.join(" ")).toMatch(/changes topology/);
    expect(report.suspectSteps[1].reasons.join(" ")).toMatch(/changes contact state/);
    expect(report.steps.find(step => step.h === 0.1)).toMatchObject({ suspect: true, usable: false, topologyChanged: true });
    expect(report.steps.find(step => step.h === 0.05)).toMatchObject({ suspect: true, usable: false, contactStateChanged: true });
    expect(report.bestStep!.h).toBe(0.02);
    expect(report.verification).toMatchObject({ assessed: true, passed: true });
    expect(report.findings.join(" ")).toMatch(/Suspect perturbation at h=0\.1: changes topology/);
    expect(report.findings.join(" ")).toMatch(/contact state/);

    const allSuspect = verifyAdjointGradient({
      ...defaults(),
      finiteDifferences: [
        { ...smoothStep(0.1), topologyChanged: true },
        { ...smoothStep(0.05), contactStateChanged: true },
      ],
    });
    expect(allSuspect.verification.assessed).toBe(false);
    expect(allSuspect.verification.reason).toMatch(/No usable finite-difference perturbation/);
    expect(allSuspect.bestStep).toBeNull();
    expect(allSuspect.findings.join(" ")).toMatch(/No usable/);
  });

  it("detects cancellation when the error grows at the smallest step and non-asymptotic order otherwise", () => {
    const cancellation = verifyAdjointGradient({
      ...defaults(),
      finiteDifferences: [
        { h: 0.2, forward: (4 + 0.16) * 0.4, backward: 0, meshQuality: "preserved", convergence: { converged: true } },
        { h: 0.1, forward: (4 + 0.04) * 0.2, backward: 0, meshQuality: "preserved", convergence: { converged: true } },
        { h: 0.01, forward: (4 + 0.1) * 0.02, backward: 0, meshQuality: "preserved", convergence: { converged: true } },
      ],
      tolerance: { relative: 0.1 },
    });
    expect(cancellation.trend.cancellationsSuspected).toBe(true);
    expect(cancellation.trend.smoothTrend).toBe(false);
    expect(cancellation.trend.reason).toMatch(/round-off\/cancellation/);
    expect(cancellation.findings.join(" ")).toMatch(/Error increases|round-off\/cancellation/);

    const wrongOrder = verifyAdjointGradient({
      ...defaults(),
      finiteDifferences: [
        { h: 0.2, forward: (4 + 0.16) * 0.4, backward: 0, meshQuality: "preserved", convergence: { converged: true } },
        { h: 0.1, forward: (4 + 0.04) * 0.2, backward: 0, meshQuality: "preserved", convergence: { converged: true } },
        { h: 0.01, forward: (4 + 0.004) * 0.02, backward: 0, meshQuality: "preserved", convergence: { converged: true } },
      ],
      tolerance: { relative: 0.1 },
    });
    expect(wrongOrder.trend.cancellationsSuspected).toBe(false);
    expect(wrongOrder.trend.nonSmoothOrWrongOrder).toBe(true);
    expect(wrongOrder.trend.smoothTrend).toBe(false);
    expect(wrongOrder.findings.join(" ")).toMatch(/deviates from expected order/);
  });

  it("preserves mesh-quality and convergence evidence and refuses assessments when the adjoint evidence is invalid", () => {
    const withBadSteps = verifyAdjointGradient({
      ...defaults(),
      finiteDifferences: [
        { ...smoothStep(0.1), meshQuality: "degraded", convergence: { converged: true } },
        { ...smoothStep(0.05), meshQuality: "preserved", convergence: { converged: false } },
        smoothStep(0.02),
      ],
    });
    expect(withBadSteps.steps.find(step => step.h === 0.1)).toMatchObject({ usable: false, meshQuality: "degraded" });
    expect(withBadSteps.steps.find(step => step.h === 0.05)).toMatchObject({ usable: false });
    expect(withBadSteps.bestStep!.h).toBe(0.02);
    expect(withBadSteps.verification).toMatchObject({ assessed: true, passed: true, evidenceComplete: true });
    expect(withBadSteps.findings.join(" ")).toMatch(/degrades mesh quality/);
    expect(withBadSteps.findings.join(" ")).toMatch(/did not converge/);

    const missingEvidence = verifyAdjointGradient({
      ...defaults(),
      adjoint: { derivative: 4 },
      finiteDifferences: [
        { h: 0.1, forward: Math.pow(1.1, 4), backward: Math.pow(0.9, 4) },
        { h: 0.05, forward: Math.pow(1.05, 4), backward: Math.pow(0.95, 4) },
      ],
    });
    expect(missingEvidence.adjoint.evidenceComplete).toBe(false);
    expect(missingEvidence.adjoint.issues.join(" ")).toMatch(/convergence evidence was not reported/);
    expect(missingEvidence.verification.assessed).toBe(true);
    expect(missingEvidence.verification.evidenceComplete).toBe(false);
    expect(missingEvidence.findings.join(" ")).toMatch(/does not report mesh-quality evidence/);
    expect(missingEvidence.findings.join(" ")).toMatch(/lacks complete mesh-quality and convergence evidence/);

    const badAdjointConvergence = verifyAdjointGradient({
      ...defaults(),
      adjoint: { derivative: 4, convergence: { converged: false }, meshQuality: "preserved" },
    });
    expect(badAdjointConvergence.verification.assessed).toBe(false);
    expect(badAdjointConvergence.verification.reason).toMatch(/Adjoint solve did not converge/);
    expect(badAdjointConvergence.findings.join(" ")).toMatch(/Adjoint solve did not converge/);

    const degradedAdjoint = verifyAdjointGradient({
      ...defaults(),
      adjoint: { derivative: 4, convergence: { converged: true }, meshQuality: "degraded" },
    });
    expect(degradedAdjoint.verification.assessed).toBe(false);
    expect(degradedAdjoint.verification.reason).toMatch(/Adjoint mesh quality was degraded/);
  });

  it("handles near-zero adjoint derivatives and absolute/relative tolerances without dividing by zero", () => {
    const zeroAdjoint = verifyAdjointGradient({
      ...defaults(),
      adjoint: { derivative: 0, ...evidence },
      finiteDifferences: [
        { h: 0.1, forward: 1e-6, backward: -1e-6, meshQuality: "preserved", convergence: { converged: true } },
        { h: 0.05, forward: 2e-7, backward: -2e-7, meshQuality: "preserved", convergence: { converged: true } },
      ],
      tolerance: { relative: 1e-3 },
    });
    expect(zeroAdjoint.steps[0].errorRelative).toBeNull();
    expect(zeroAdjoint.steps[0].errorRelativeReason).toMatch(/near zero/);
    expect(zeroAdjoint.verification.assessed).toBe(false);
    expect(zeroAdjoint.verification.reason).toMatch(/near zero/);
    expect(zeroAdjoint.verification.passed).toBe(false);

    const zeroAdjointAbsolute = verifyAdjointGradient({
      ...defaults(),
      adjoint: { derivative: 0, ...evidence },
      finiteDifferences: [
        { h: 0.1, forward: 1e-6, backward: -1e-6, meshQuality: "preserved", convergence: { converged: true } },
        { h: 0.05, forward: 2e-7, backward: -2e-7, meshQuality: "preserved", convergence: { converged: true } },
      ],
      tolerance: { absolute: 1e-5 },
    });
    expect(zeroAdjointAbsolute.verification.assessed).toBe(true);
    expect(zeroAdjointAbsolute.verification.passed).toBe(true);

    const failing = verifyAdjointGradient({
      ...defaults(),
      tolerance: { absolute: 1e-6, relative: 1e-6 },
    });
    expect(failing.verification.assessed).toBe(true);
    expect(failing.verification.passed).toBe(false);
    expect(failing.verification.reason).toMatch(/exceeds the declared tolerance/);
    expect(failing.findings.join(" ")).toMatch(/Best-step derivative difference/);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid = defaults();
    expect(() => verifyAdjointGradient({ ...valid, designVariable: { name: "" } })).toThrow(/designVariable\.name/);
    expect(() => verifyAdjointGradient({ ...valid, designVariable: { name: "x", scale: 0 } })).toThrow(/scale/);
    expect(() => verifyAdjointGradient({ ...valid, adjoint: { derivative: Number.NaN } })).toThrow(/derivative/);
    expect(() => verifyAdjointGradient({ ...valid, adjoint: { derivative: 4, meshQuality: "bad" as never } })).toThrow(/meshQuality/);
    expect(() => verifyAdjointGradient({ ...valid, tolerance: {} })).toThrow(/absolute or relative/);
    expect(() => verifyAdjointGradient({ ...valid, expectedOrder: 0 })).toThrow(/expectedOrder/);
    expect(() => verifyAdjointGradient({ ...valid, orderTolerance: -1 })).toThrow(/orderTolerance/);
    expect(() => verifyAdjointGradient({ ...valid, finiteDifferences: [] })).toThrow(/at least one perturbation/);
    expect(() => verifyAdjointGradient({
      ...valid,
      finiteDifferences: [smoothStep(0.1), smoothStep(0.1)],
    })).toThrow(/repeats perturbation size/);
    expect(() => verifyAdjointGradient({
      ...valid,
      finiteDifferences: [{ h: 0, forward: 1, backward: 1 }],
    })).toThrow(/\.h/);
    expect(() => verifyAdjointGradient({
      ...valid,
      finiteDifferences: [{ h: 0.1, forward: Number.NaN, backward: 1 }],
    })).toThrow(/forward and backward/);
    expect(() => verifyAdjointGradient({
      ...valid,
      finiteDifferences: [{ h: 0.1, forward: 1, backward: 1, convergence: { converged: "yes" as never } }],
    })).toThrow(/converged must be a boolean/);

    const tool = adjointGradientTool();
    expect(tool.name).toBe("app__run_adjoint_gradient");
    const result = await tool.invoke(valid as unknown as Record<string, unknown>) as { verification: { passed: boolean } };
    expect(result.verification.passed).toBe(true);
  });
});
