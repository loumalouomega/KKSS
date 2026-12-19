import { describe, expect, it } from "vitest";
import {
  evaluateExperimentSelection,
  experimentSelectionTool,
  type ExperimentSelectionOptions,
} from "../app/main/services/workflows/experimentSelection";

const baseOptions: ExperimentSelectionOptions = {
  objectives: [
    { name: "mass", direction: "minimize", unit: "kg" },
    { name: "peakStress", direction: "minimize", unit: "MPa" },
  ],
  constraints: [{ name: "thickness", op: "ge", limit: 1 }],
  batchSize: 2,
  budget: { maxSolves: 3, solvesUsed: 0 },
  candidates: [
    { id: "a", parameters: { t: 1 }, predictions: { mass: 1, peakStress: 5 }, errors: { mass: 0.1, peakStress: 0.2 }, constraints: { thickness: 1.2 }, constraintErrors: { thickness: 0.05 } },
    { id: "b", parameters: { t: 2 }, predictions: { mass: 2, peakStress: 4 }, errors: { mass: 0.2, peakStress: 0.1 }, constraints: { thickness: 1.2 } },
    { id: "c", parameters: { t: 3 }, predictions: { mass: 2, peakStress: 5 }, errors: { mass: 0.1, peakStress: 0.1 }, constraints: { thickness: 1.2 } },
    { id: "too-thin", parameters: { t: 0.5 }, predictions: { mass: 0.5, peakStress: 3 }, errors: { mass: 0.01, peakStress: 0.01 }, constraints: { thickness: 0.5 } },
    { id: "robust-fail", parameters: { t: 1 }, predictions: { mass: 0.8, peakStress: 5 }, errors: { mass: 0.1, peakStress: 0.5 }, constraints: { thickness: 1.05 }, constraintErrors: { thickness: 0.1 } },
  ],
};

describe("adaptive experiment selection", () => {
  it("evaluates constraints/Pareto front, scores Pareto candidates and proposes a confirmation-only batch", () => {
    const report = evaluateExperimentSelection(baseOptions);
    expect(report.version).toBe(1);
    expect(report.objectives).toEqual([
      { name: "mass", direction: "minimize", unit: "kg" },
      { name: "peakStress", direction: "minimize", unit: "MPa" },
    ]);
    expect(report.constraints).toEqual([{ name: "thickness", op: "ge", limit: 1 }]);
    const byId = Object.fromEntries(report.candidates.map(row => [row.id, row]));

    expect(byId.a.feasibility).toMatchObject({ feasible: true, unresolvedConstraints: [], reasons: [] });
    expect(byId.a.feasibility.constraints[0]).toEqual({
      name: "thickness", op: "ge", limit: 1, value: 1.2, error: 0.05,
      margin: 0.2, robustMargin: 0.15, robustFeasible: true,
    });
    expect(byId.a.objectiveMetrics).toEqual([
      { name: "mass", direction: "minimize", unit: "kg", value: 1, error: 0.1, normalizedError: 0.5, performanceLoss: 0 },
      { name: "peakStress", direction: "minimize", unit: "MPa", value: 5, error: 0.2, normalizedError: 1, performanceLoss: 1 },
    ]);
    expect(byId.a).toMatchObject({
      meanPerformanceLoss: 0.5, meanNormalizedError: 0.75, acquisitionScore: 0.625,
      dominatedBy: [], paretoOptimal: true, alreadySolved: false, selected: true, selectionRank: 1,
      requiresConfirmation: true, confirmed: false,
    });
    expect(byId.b).toMatchObject({
      meanPerformanceLoss: 0.5, meanNormalizedError: 0.75, acquisitionScore: 0.625,
      dominatedBy: [], paretoOptimal: true, selected: true, selectionRank: 2,
      requiresConfirmation: true, confirmed: false,
    });
    expect(byId.c).toMatchObject({
      meanPerformanceLoss: 1, meanNormalizedError: 0.5, acquisitionScore: 0.25,
      dominatedBy: ["a", "b"], paretoOptimal: false, selected: false, selectionRank: null,
      selectionReason: null, requiresConfirmation: false, confirmed: false,
    });
    expect(byId.c.objectiveMetrics[0]).toMatchObject({ normalizedError: 0.5, performanceLoss: 1 });
    expect(byId.c.objectiveMetrics[1]).toMatchObject({ normalizedError: 0.5, performanceLoss: 1 });
    expect(byId["too-thin"].feasibility.feasible).toBe(false);
    expect(byId["too-thin"].feasibility.reasons).toEqual([
      'Constraint "thickness" requires value >= 1; value 0.5 is below limit with margin -0.5.',
    ]);
    expect(byId["too-thin"].feasibility.constraints[0]).toMatchObject({
      value: 0.5, error: 0, margin: -0.5, robustMargin: -0.5, robustFeasible: false,
      reason: 'Constraint "thickness" requires value >= 1; value 0.5 is below limit with margin -0.5.',
    });
    expect(byId["robust-fail"].feasibility.reasons).toEqual([
      'Constraint "thickness" requires value - error = 0.95 >= 1; fails with robust margin -0.05.',
    ]);
    for (const id of ["too-thin", "robust-fail"]) {
      expect(byId[id]).toMatchObject({ acquisitionScore: null, dominatedBy: [], paretoOptimal: false, selected: false });
    }
    expect(report.infeasible).toEqual([
      { candidateId: "too-thin", reasons: ['Constraint "thickness" requires value >= 1; value 0.5 is below limit with margin -0.5.'] },
      { candidateId: "robust-fail", reasons: ['Constraint "thickness" requires value - error = 0.95 >= 1; fails with robust margin -0.05.'] },
    ]);
    expect(report.paretoFront).toEqual(["a", "b"]);
    expect(report.batch).toEqual({
      status: "proposed", requestedBatchSize: 2, selectedCount: 2,
      selected: [
        {
          candidateId: "a", parameters: { t: 1 }, predictions: { mass: 1, peakStress: 5 }, errors: { mass: 0.1, peakStress: 0.2 },
          acquisitionScore: 0.625,
          selectionReason: "Pareto-optimal feasible candidate ranked by acquisition score 0.625 = 0.5 × (1 − mean performance loss 0.5) + 0.5 × mean normalized error 0.75; confirmation solve required before execution.",
          confirmation: {
            required: true, confirmed: false, status: "awaiting-confirmation",
            reason: 'Confirmation solve required for selected Pareto candidate "a" before execution; no solve has been started.',
          },
        },
        {
          candidateId: "b", parameters: { t: 2 }, predictions: { mass: 2, peakStress: 4 }, errors: { mass: 0.2, peakStress: 0.1 },
          acquisitionScore: 0.625,
          selectionReason: "Pareto-optimal feasible candidate ranked by acquisition score 0.625 = 0.5 × (1 − mean performance loss 0.5) + 0.5 × mean normalized error 0.75; confirmation solve required before execution.",
          confirmation: {
            required: true, confirmed: false, status: "awaiting-confirmation",
            reason: 'Confirmation solve required for selected Pareto candidate "b" before execution; no solve has been started.',
          },
        },
      ],
    });
    expect(report.budget).toEqual({
      maxSolves: 3, solvesUsed: 0, remainingBefore: 3, remainingAfter: 1,
      hardStop: false, batchUsesFinalBudget: false,
    });
    expect(report.approval).toEqual({
      required: true, confirmed: false,
      note: "Each selected Pareto candidate requires a confirmation solve before execution; this tool has not started or approved any solve.",
    });
    expect(report.findings).toContain('Infeasible or unresolved candidate(s) (2): too-thin (Constraint "thickness" requires value >= 1; value 0.5 is below limit with margin -0.5.); robust-fail (Constraint "thickness" requires value - error = 0.95 >= 1; fails with robust margin -0.05.).');
    expect(report.findings).toContain("Pareto front (2 feasible non-dominated candidate(s)): a, b.");
    expect(report.findings).toContain("Proposed batch of 2 candidate(s) (requested 2, remaining budget before 3, after 1): a [acquisition 0.625; performance loss 0.5; normalized error 0.75], b [acquisition 0.625; performance loss 0.5; normalized error 0.75]. Each selected Pareto candidate requires a confirmation solve before execution; none was started.");
    expect(report.formula).toMatch(/Acquisition score = 0\.5 × \(1 − meanPerformanceLoss\) \+ 0\.5 × meanNormalizedError/);
    expect(report.assumptions.join(" ")).toMatch(/Every selected Pareto candidate carries requiresConfirmation: true and confirmed: false/);
    expect(report.exclusions.join(" ")).toMatch(/No surrogate fit/);
  });

  it("enforces hard budget stops, truncation, solved-candidate exclusion, maximize direction and no-feasible outcomes", () => {
    const exhausted = evaluateExperimentSelection({ ...baseOptions, budget: { maxSolves: 2, solvesUsed: 2 } });
    expect(exhausted.batch).toEqual({
      status: "budget-exhausted", requestedBatchSize: 2, selectedCount: 0, selected: [],
      statusReason: "Hard budget stop: 0 solve(s) remain of maxSolves 2 (solvesUsed 2); no batch is proposed.",
    });
    expect(exhausted.budget).toEqual({ maxSolves: 2, solvesUsed: 2, remainingBefore: 0, remainingAfter: 0, hardStop: true, batchUsesFinalBudget: false });
    expect(exhausted.approval).toEqual({ required: false, confirmed: false, note: "No batch confirmation is requested because no candidate was selected." });
    expect(exhausted.paretoFront).toEqual(["a", "b"]);
    expect(exhausted.findings).toContain("Hard budget stop: 0 solve(s) remain of maxSolves 2 (solvesUsed 2); no batch is proposed.");

    const truncated = evaluateExperimentSelection({ ...baseOptions, batchSize: 3, budget: { maxSolves: 3, solvesUsed: 2 } });
    expect(truncated.batch).toMatchObject({
      status: "truncated-by-budget", statusReason: "Remaining budget allows only 1 of 3 requested candidate(s).",
      requestedBatchSize: 3, selectedCount: 1,
    });
    expect(truncated.batch.selected.map(item => item.candidateId)).toEqual(["a"]);
    expect(truncated.budget).toEqual({ maxSolves: 3, solvesUsed: 2, remainingBefore: 1, remainingAfter: 0, hardStop: false, batchUsesFinalBudget: true });
    expect(truncated.findings).toContain("Remaining budget allows only 1 of 3 requested candidate(s).");

    const solvedA = evaluateExperimentSelection({ ...baseOptions, solvedCandidateIds: ["a"] });
    expect(solvedA.candidates.find(row => row.id === "a")?.alreadySolved).toBe(true);
    expect(solvedA.candidates.find(row => row.id === "a")?.selected).toBe(false);
    expect(solvedA.batch).toMatchObject({
      status: "truncated-by-eligibility",
      statusReason: "Only 1 unsolved Pareto-optimal candidate(s) are available for a batch of 2.",
      selectedCount: 1,
    });
    expect(solvedA.batch.selected.map(item => item.candidateId)).toEqual(["b"]);

    const maximize = evaluateExperimentSelection({
      objectives: [{ name: "efficiency", direction: "maximize", unit: "%" }],
      candidates: [
        { id: "low", predictions: { efficiency: 1 }, errors: { efficiency: 0.2 } },
        { id: "high", predictions: { efficiency: 3 }, errors: { efficiency: 0.1 } },
      ],
      budget: { maxSolves: 1 },
    });
    expect(maximize.paretoFront).toEqual(["high"]);
    const high = maximize.candidates.find(row => row.id === "high");
    const low = maximize.candidates.find(row => row.id === "low");
    expect(high).toMatchObject({ paretoOptimal: true, acquisitionScore: 0.75, selected: true });
    expect(high?.objectiveMetrics[0]).toEqual({
      name: "efficiency", direction: "maximize", unit: "%", value: 3, error: 0.1,
      normalizedError: 0.5, performanceLoss: 0,
    });
    expect(low).toMatchObject({ dominatedBy: ["high"], paretoOptimal: false, acquisitionScore: 0.5, selected: false });
    expect(low?.objectiveMetrics[0]).toMatchObject({ normalizedError: 1, performanceLoss: 1 });

    const none = evaluateExperimentSelection({
      objectives: [{ name: "mass", direction: "minimize" }],
      constraints: [{ name: "ok", op: "ge", limit: 1 }],
      candidates: [
        { id: "fails", predictions: { mass: 1 }, errors: { mass: 0 }, constraints: { ok: 0 } },
        { id: "missing", predictions: { mass: 2 }, errors: { mass: 0 } },
      ],
      budget: { maxSolves: 1 },
    });
    expect(none.batch).toEqual({
      status: "no-feasible-candidates", requestedBatchSize: 1, selectedCount: 0, selected: [],
      statusReason: "No feasible candidates exist under the declared constraints; no batch is proposed.",
    });
    expect(none.candidates.find(row => row.id === "missing")?.feasibility).toMatchObject({
      feasible: false, unresolvedConstraints: ["ok"], reasons: ['Constraint "ok" has no candidate value; feasibility is unresolved.'],
    });
    expect(none.candidates.find(row => row.id === "missing")?.feasibility.constraints[0]).toMatchObject({
      value: null, margin: null, robustMargin: null, robustFeasible: null,
      reason: 'Constraint "ok" has no candidate value; feasibility is unresolved.',
    });
    expect(none.approval.required).toBe(false);
    expect(none.findings).toContain("No feasible candidates exist under the declared constraints; no batch is proposed.");
    expect(none.paretoFront).toEqual([]);
  });

  it("hits the final budget exactly and handles zero-error/zero-range objectives", () => {
    const report = evaluateExperimentSelection({
      objectives: [{ name: "mass", direction: "minimize" }],
      candidates: [
        { id: "x", predictions: { mass: 5 }, errors: { mass: 0 } },
        { id: "y", predictions: { mass: 5 }, errors: { mass: 0 } },
      ],
      budget: { maxSolves: 2, solvesUsed: 1 },
      batchSize: 2,
    });
    expect(report.paretoFront).toEqual(["x", "y"]);
    for (const row of report.candidates) {
      expect(row.objectiveMetrics[0]).toMatchObject({ normalizedError: 0, performanceLoss: 0 });
      expect(row.acquisitionScore).toBe(0.5);
    }
    expect(report.batch).toMatchObject({
      status: "truncated-by-budget", selectedCount: 1, selected: [{ candidateId: "x" }],
    });
    expect(report.budget).toEqual({ maxSolves: 2, solvesUsed: 1, remainingBefore: 1, remainingAfter: 0, hardStop: false, batchUsesFinalBudget: true });
    expect(report.findings).toContain("Remaining budget allows only 1 of 2 requested candidate(s).");
    expect(report.findings.join(" ")).toMatch(/Proposed batch of 1 candidate\(s\).*Each selected Pareto candidate requires a confirmation solve before execution; none was started\./);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid = baseOptions;
    expect(() => evaluateExperimentSelection(null as never)).toThrow(/must be an object/);
    expect(() => evaluateExperimentSelection({ ...valid, objectives: [] })).toThrow(/at least one objective/);
    expect(() => evaluateExperimentSelection({ ...valid, objectives: [{ name: "a", direction: "minimize" }, { name: "a", direction: "maximize" }] })).toThrow(/Duplicate objective name/);
    expect(() => evaluateExperimentSelection({ ...valid, objectives: [{ name: "a", direction: "up" as never }] })).toThrow(/direction must be minimize or maximize/);
    expect(() => evaluateExperimentSelection({ ...valid, objectives: [{ name: "a", direction: "minimize", unit: "" }] })).toThrow(/unit/);
    expect(() => evaluateExperimentSelection({ ...valid, constraints: {} as never })).toThrow(/constraints must be an array/);
    expect(() => evaluateExperimentSelection({ ...valid, constraints: [{ name: "c", op: "le", limit: 1 }, { name: "c", op: "ge", limit: 2 }] })).toThrow(/Duplicate constraint name/);
    expect(() => evaluateExperimentSelection({ ...valid, constraints: [{ name: "c", op: "eq" as never, limit: 1 }] })).toThrow(/op must be le or ge/);
    expect(() => evaluateExperimentSelection({ ...valid, constraints: [{ name: "c", op: "le", limit: Number.NaN }] })).toThrow(/limit must be a finite number/);
    expect(() => evaluateExperimentSelection({ ...valid, budget: null as never })).toThrow(/budget must be an object/);
    expect(() => evaluateExperimentSelection({ ...valid, budget: { maxSolves: 0 } })).toThrow(/maxSolves must be a positive integer/);
    expect(() => evaluateExperimentSelection({ ...valid, budget: { maxSolves: 2, solvesUsed: -1 } })).toThrow(/solvesUsed must be a non-negative integer/);
    expect(() => evaluateExperimentSelection({ ...valid, batchSize: 0 })).toThrow(/batchSize/);
    expect(() => evaluateExperimentSelection({ ...valid, batchSize: 51 })).toThrow(/batchSize/);
    expect(() => evaluateExperimentSelection({ ...valid, candidates: [] })).toThrow(/at least one entry/);
    expect(() => evaluateExperimentSelection({ ...valid, candidates: [{ predictions: { mass: 1, peakStress: 1 }, errors: { mass: 0, peakStress: 0 } }, { id: "candidate-1", predictions: { mass: 1, peakStress: 1 }, errors: { mass: 0, peakStress: 0 } }] })).toThrow(/Duplicate candidate id/);
    expect(() => evaluateExperimentSelection({ ...valid, candidates: [{ id: "x", parameters: { t: Number.NaN }, predictions: { mass: 1, peakStress: 1 }, errors: { mass: 0, peakStress: 0 } }] })).toThrow(/parameters.*finite number/);
    expect(() => evaluateExperimentSelection({ ...valid, candidates: [{ id: "x", predictions: { mass: 1 }, errors: { mass: 0, peakStress: 0 } }] })).toThrow(/predictions\["peakStress"\]/);
    expect(() => evaluateExperimentSelection({ ...valid, candidates: [{ id: "x", predictions: { mass: 1, peakStress: 1, extra: 2 }, errors: { mass: 0, peakStress: 0 } }] })).toThrow(/undeclared objective/);
    expect(() => evaluateExperimentSelection({ ...valid, candidates: [{ id: "x", predictions: { mass: 1, peakStress: 1 }, errors: { mass: 0 } }] })).toThrow(/errors\["peakStress"\]/);
    expect(() => evaluateExperimentSelection({ ...valid, candidates: [{ id: "x", predictions: { mass: 1, peakStress: 1 }, errors: { mass: -1, peakStress: 0 } }] })).toThrow(/errors\["mass"\]/);
    expect(() => evaluateExperimentSelection({ ...valid, candidates: [{ id: "x", predictions: { mass: 1, peakStress: 1 }, errors: { mass: 0, peakStress: 0 }, constraints: { unknown: 1 } }] })).toThrow(/unknown constraint/);
    expect(() => evaluateExperimentSelection({ ...valid, candidates: [{ id: "x", predictions: { mass: 1, peakStress: 1 }, errors: { mass: 0, peakStress: 0 }, constraintErrors: { thickness: -1 } }] })).toThrow(/must be non-negative/);
    expect(() => evaluateExperimentSelection({ ...valid, solvedCandidateIds: {} as never })).toThrow(/solvedCandidateIds must be an array/);
    expect(() => evaluateExperimentSelection({ ...valid, solvedCandidateIds: ["missing"] })).toThrow(/unknown candidate "missing"/);
    expect(() => evaluateExperimentSelection({ ...valid, solvedCandidateIds: ["a", "a"] })).toThrow(/repeats "a"/);

    const tool = experimentSelectionTool();
    expect(tool.name).toBe("app__run_experiment_selection");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { batch: { selectedCount: number } };
    expect(output.batch.selectedCount).toBe(2);
  });
});
