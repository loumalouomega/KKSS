import { describe, expect, it } from "vitest";
import {
  compareSolvers,
  solverComparisonTool,
  type SolverCandidate,
  type SolverComparisonOptions,
} from "../app/main/services/workflows/solverComparison";

const system = { id: "constrained-diffusion", size: 100000, symmetry: "symmetric" as const, constrained: true, rhsNorm: 10 };
const accurate: SolverCandidate = {
  id: "cholesky", solver: "Cholesky", method: "direct", matrixSize: 100000, symmetryAssumption: "symmetric", constrained: true,
  setupMs: 300, solveMs: 1700, memoryBytes: 2_000_000_000, finalTrueResidual: 1e-12,
};
const fastInaccurate: SolverCandidate = {
  id: "cg-jacobi", solver: "CG", preconditioner: "Jacobi", method: "iterative", matrixSize: 100000, symmetryAssumption: "symmetric", constrained: true,
  setupMs: 5, solveMs: 45, iterations: 12, memoryBytes: 50_000_000, finalTrueResidual: 0.5,
};
const baseLimits = { relativeResidual: 1e-6, maxTotalMs: 5000 };

describe("linear solver comparison", () => {
  it("ranks an accurate direct solve above a fast but inaccurate iterative solve", () => {
    const report = compareSolvers({ system, candidates: [fastInaccurate, accurate], limits: baseLimits });
    const direct = report.candidates.find(c => c.id === "cholesky")!;
    const iterative = report.candidates.find(c => c.id === "cg-jacobi")!;
    expect(direct.status).toBe("ranked");
    expect(direct.rank).toBe(1);
    expect(direct.totalMs).toBe(2000);
    expect(direct.relativeResidual).toBeCloseTo(1e-13, 15);
    expect(iterative.status).toBe("failed");
    expect(iterative.rank).toBeNull();
    expect(iterative.totalMs).toBe(50);
    expect(iterative.relativeResidual).toBeCloseTo(0.05, 12);
    expect(iterative.checks.accuracy.pass).toBe(false);
    expect(iterative.reasons.join(" ")).toMatch(/exceeds limit/);
    expect(report.ranking.map(row => row.id)).toEqual(["cholesky"]);
    expect(report.best).toBe("cholesky");
    expect(report.formula).toMatch(/totalMs = setupMs \+ solveMs/);
    expect(report.assumptions.join(" ")).toMatch(/true residual/);
  });

  it("requires matching matrix size, symmetry and constraint assumptions", () => {
    const wrongSize = { ...accurate, id: "small", matrixSize: 99999 };
    const wrongSymmetry = { ...accurate, id: "nonsym", symmetryAssumption: "nonsymmetric" as const };
    const wrongConstraint = { ...accurate, id: "free", constrained: false };
    const report = compareSolvers({ system, candidates: [wrongSize, wrongSymmetry, wrongConstraint, accurate], limits: baseLimits });
    for (const id of ["small", "nonsym", "free"]) {
      const candidate = report.candidates.find(c => c.id === id)!;
      expect(candidate.status).toBe("failed");
      expect(candidate.checks.assumptions.ok).toBe(false);
    }
    expect(report.candidates.find(c => c.id === "small")!.reasons.join(" ")).toMatch(/matrix size/);
    expect(report.candidates.find(c => c.id === "nonsym")!.reasons.join(" ")).toMatch(/symmetry assumption/);
    expect(report.candidates.find(c => c.id === "free")!.reasons.join(" ")).toMatch(/constraint assumption/);
    expect(report.ranking.map(row => row.id)).toEqual(["cholesky"]);
  });

  it("checks a physical observable with matching units and an explicit tolerance", () => {
    const observed = { name: "tip displacement", reference: 1, unit: "mm" };
    const good = { ...accurate, id: "good", physicalObservable: { value: 1.02, unit: "mm" } };
    const bad = { ...accurate, id: "bad", physicalObservable: { value: 1.2, unit: "mm" } };
    const wrongUnit = { ...accurate, id: "unit", physicalObservable: { value: 1, unit: "m" } };
    const missing = { ...accurate, id: "missing" };
    const report = compareSolvers({
      system: { ...system, physicalObservable: observed },
      candidates: [good, bad, wrongUnit, missing],
      limits: { ...baseLimits, physicalObservableTolerancePercent: 5 },
    });
    expect(report.candidates.find(c => c.id === "good")!.status).toBe("ranked");
    expect(report.candidates.find(c => c.id === "good")!.checks.observable.relativeErrorPercent).toBeCloseTo(2, 10);
    expect(report.candidates.find(c => c.id === "bad")!.status).toBe("failed");
    expect(report.candidates.find(c => c.id === "bad")!.checks.observable.pass).toBe(false);
    expect(report.candidates.find(c => c.id === "unit")!.status).toBe("failed");
    expect(report.candidates.find(c => c.id === "unit")!.reasons.join(" ")).toMatch(/unit/);
    expect(report.candidates.find(c => c.id === "missing")!.status).toBe("failed");
    expect(report.candidates.find(c => c.id === "missing")!.reasons.join(" ")).toMatch(/not reported/);
    expect(report.best).toBe("good");
  });

  it("handles a zero right-hand side without dividing by zero", () => {
    const zero = { ...system, rhsNorm: 0 };
    const candidate: SolverCandidate = { ...accurate, id: "zero-direct", finalTrueResidual: 1e-12 };
    const pass = compareSolvers({ system: zero, candidates: [candidate], limits: { relativeResidual: 1e-6, absoluteResidual: 1e-10 } });
    const result = pass.candidates[0];
    expect(result.relativeResidual).toBeNull();
    expect(result.relativeResidualReason).toMatch(/Zero right-hand side/);
    expect(result.checks.accuracy.assessed).toBe(true);
    expect(result.checks.accuracy.pass).toBe(true);
    expect(result.status).toBe("ranked");
    expect(pass.findings.join(" ")).toMatch(/zero right-hand side/i);

    const withheld = compareSolvers({ system: zero, candidates: [{ ...candidate, id: "only-relative" }], limits: baseLimits });
    expect(withheld.candidates[0].status).toBe("unranked");
    expect(withheld.candidates[0].relativeResidual).toBeNull();
    expect(withheld.candidates[0].reasons.join(" ")).toMatch(/absoluteResidual/);
    expect(withheld.ranking).toEqual([]);

    const failed = compareSolvers({ system: zero, candidates: [candidate], limits: { absoluteResidual: 1e-13 } });
    expect(failed.candidates[0].status).toBe("failed");
    expect(failed.candidates[0].checks.accuracy.assessed).toBe(true);
  });

  it("withholds ranking on a declared singular system and flags detected singularity", () => {
    const singular = { ...system, singular: true };
    const flagged = { ...accurate, id: "flagged", singularDetected: true };
    const report = compareSolvers({ system: singular, candidates: [accurate, flagged], limits: baseLimits });
    expect(report.system.singular).toBe(true);
    expect(report.ranking).toEqual([]);
    expect(report.best).toBeNull();
    expect(report.rankingWithheldReason).toMatch(/singular/i);
    expect(report.findings.join(" ")).toMatch(/declared singular/i);
    const fine = report.candidates.find(c => c.id === "cholesky")!;
    expect(fine.status).toBe("unranked");
    expect(fine.reasons.join(" ")).toMatch(/ranking is withheld/);
    const bad = report.candidates.find(c => c.id === "flagged")!;
    expect(bad.status).toBe("failed");
    expect(bad.checks.convergence.reason).toMatch(/singular matrix/);
  });

  it("keeps missing metrics visible and enforces explicit resource limits", () => {
    const { memoryBytes: _memory, ...withoutMemory } = accurate;
    const noMemory = { ...withoutMemory, id: "no-memory" };
    const withLimit = compareSolvers({ system, candidates: [noMemory], limits: { ...baseLimits, maxMemoryBytes: 1e9 } });
    expect(withLimit.candidates[0].status).toBe("unranked");
    expect(withLimit.candidates[0].memoryBytes).toBeNull();
    expect(withLimit.candidates[0].checks.resources.memory.assessed).toBe(false);
    expect(withLimit.candidates[0].reasons.join(" ")).toMatch(/did not report memoryBytes/);
    expect(withLimit.ranking).toEqual([]);

    const withoutLimit = compareSolvers({ system, candidates: [noMemory], limits: baseLimits });
    expect(withoutLimit.candidates[0].status).toBe("ranked");
    expect(withoutLimit.candidates[0].memoryBytes).toBeNull();
    expect(withoutLimit.findings.join(" ")).toMatch(/memoryBytes/);

    const overMemory = { ...accurate, id: "large", memoryBytes: 3e9 };
    const overTime = { ...accurate, id: "slow", solveMs: 6000 };
    const resourceReport = compareSolvers({
      system,
      candidates: [overMemory, overTime, accurate],
      limits: { ...baseLimits, maxMemoryBytes: 2.5e9, maxTotalMs: 5000 },
    });
    expect(resourceReport.candidates.find(c => c.id === "large")!.status).toBe("failed");
    expect(resourceReport.candidates.find(c => c.id === "large")!.reasons.join(" ")).toMatch(/memory/);
    expect(resourceReport.candidates.find(c => c.id === "slow")!.status).toBe("failed");
    expect(resourceReport.candidates.find(c => c.id === "slow")!.reasons.join(" ")).toMatch(/total time/);
    expect(resourceReport.best).toBe("cholesky");
  });

  it("notes missing iteration counts for iterative solvers and validates inputs", () => {
    const { iterations: _iterations, ...withoutIterations } = fastInaccurate;
    const iterNoCount = { ...withoutIterations, id: "iter-no-count", finalTrueResidual: 1e-10 };
    const report = compareSolvers({ system, candidates: [iterNoCount], limits: baseLimits });
    expect(report.candidates[0].iterations).toBeNull();
    expect(report.findings.join(" ")).toMatch(/Iteration counts are missing/);

    expect(() => compareSolvers({ system, candidates: [], limits: baseLimits })).toThrow(/at least one/);
    expect(() => compareSolvers({ system, candidates: [accurate, accurate], limits: baseLimits })).toThrow(/Duplicate candidate/);
    expect(() => compareSolvers({ system, candidates: [accurate], limits: {} as never })).toThrow(/accuracy limit/);
    expect(() => compareSolvers({ system: { ...system, rhsNorm: -1 }, candidates: [accurate], limits: baseLimits })).toThrow(/rhsNorm/);
    expect(() => compareSolvers({
      system: { ...system, physicalObservable: { name: "x", reference: 1 } },
      candidates: [accurate], limits: baseLimits,
    })).toThrow(/physicalObservableTolerancePercent/);
    expect(() => compareSolvers({ system, candidates: [{ ...accurate, solveMs: -1 }], limits: baseLimits })).toThrow(/solveMs/);
  });

  it("exposes the read-class tool and invokes the comparator", async () => {
    const tool = solverComparisonTool();
    expect(tool.name).toBe("app__run_solver_comparison");
    const result = await tool.invoke({
      system, candidates: [accurate, fastInaccurate], limits: baseLimits,
    }) as { best: string; ranking: { id: string }[] };
    expect(result.best).toBe("cholesky");
    expect(result.ranking).toHaveLength(1);
  });
});
