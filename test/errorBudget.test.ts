import { describe, expect, it } from "vitest";
import {
  errorBudgetTool,
  evaluateErrorBudget,
  type ErrorBudgetOptions,
  type ErrorBudgetRun,
} from "../app/main/services/workflows/errorBudget";

function valueAt(time: number, meshSize: number, timeStep: number, tolerance: number, options: { iterativeCoefficient?: number; interactionK?: number } = {}): number {
  const exact = 1 + time;
  const iterativeCoefficient = options.iterativeCoefficient ?? 0;
  const interactionK = options.interactionK ?? 0;
  const spatialCoefficient = 0.1 * (1 + interactionK * timeStep * timeStep);
  return exact + spatialCoefficient * meshSize * meshSize + 0.05 * timeStep * timeStep + iterativeCoefficient * tolerance;
}

function run(
  id: string,
  meshSize: number,
  timeStep: number,
  tolerance: number,
  options: { iterativeCoefficient?: number; interactionK?: number; wallMs?: number } = {}
): ErrorBudgetRun {
  return {
    id, meshSize, timeStep, iterativeTolerance: tolerance,
    ...(options.wallMs !== undefined ? { cost: { wallMs: options.wallMs } } : {}),
    samples: [0.5, 1].map(time => ({
      time, value: valueAt(time, meshSize, timeStep, tolerance, options),
    })),
  };
}

function standardRuns(options: { iterativeCoefficient?: number; interactionK?: number; costs?: boolean } = {}): ErrorBudgetRun[] {
  const iterativeCoefficient = options.iterativeCoefficient ?? 5;
  const interactionK = options.interactionK ?? 0;
  const shared = { iterativeCoefficient, interactionK };
  const cost = (wallMs: number | undefined) => (options.costs && wallMs !== undefined ? { wallMs } : {});
  const runs: ErrorBudgetRun[] = [
    // Spatial sequence at dt=0.1, tol=1e-3 (finest h=0.1 is the shared base run).
    run("s-coarse", 0.4, 0.1, 1e-3, { ...shared, ...cost(100) }),
    run("s-medium", 0.2, 0.1, 1e-3, { ...shared, ...cost(400) }),
    // Shared base configuration (h=0.1, dt=0.1, tol=1e-3).
    run("base", 0.1, 0.1, 1e-3, { ...shared, ...cost(1600) }),
    // Temporal sequence at h=0.1, tol=1e-3.
    run("t-coarse", 0.1, 0.4, 1e-3, { ...shared, ...cost(100) }),
    run("t-medium", 0.1, 0.2, 1e-3, { ...shared, ...cost(250) }),
    // Iterative sequence at h=0.1, dt=0.1 (base tolerance 1e-3, tighter references).
    run("i-medium", 0.1, 0.1, 1e-4, { ...shared, ...cost(1900) }),
    run("i-tight", 0.1, 0.1, 1e-6, { ...shared, ...cost(4000) }),
  ];
  return runs;
}

describe("spatial and temporal error budget", () => {
  it("recovers known spatial and temporal orders and recommends tightening a dominant loose linear tolerance", () => {
    const report = evaluateErrorBudget({
      quantity: "tip displacement", unit: "mm",
      runs: standardRuns({ iterativeCoefficient: 5, costs: true }),
      targetTolerance: { value: 0.004, kind: "absolute" },
    });
    expect(report.base).toEqual({ meshSize: 0.1, timeStep: 0.1, iterativeTolerance: 1e-3 });
    expect(report.sequences.spatial.filter(sequence => sequence.qualified)).toHaveLength(1);
    expect(report.sequences.temporal.filter(sequence => sequence.qualified)).toHaveLength(1);
    expect(report.sequences.iterative.filter(sequence => sequence.qualified)).toHaveLength(1);
    const spatial = report.sequences.spatial.find(sequence => sequence.qualified)!;
    const temporal = report.sequences.temporal.find(sequence => sequence.qualified)!;
    expect(spatial.qualified).toBe(true);
    expect(temporal.qualified).toBe(true);
    expect(spatial.matchedTimes).toEqual([0.5, 1]);
    expect(temporal.matchedTimes).toEqual([0.5, 1]);
    for (const estimate of spatial.estimates) {
      expect(estimate.status).toBe("estimated");
      expect(estimate.observedOrder).toBeCloseTo(2, 5);
      expect(estimate.errorEstimate).toBeCloseTo(0.001, 8);
      expect(estimate.conservativeError).toBeCloseTo(0.00125, 8);
      expect(estimate.cost).toMatchObject({ finestCostMs: 1600, previousCostMs: 400, costGrowthFactor: 4 });
    }
    for (const estimate of temporal.estimates) {
      expect(estimate.status).toBe("estimated");
      expect(estimate.observedOrder).toBeCloseTo(2, 5);
      expect(estimate.errorEstimate).toBeCloseTo(0.0005, 8);
      expect(estimate.conservativeError).toBeCloseTo(0.000625, 8);
      expect(estimate.cost.costGrowthFactor).toBeCloseTo(6.4, 10);
    }
    const iterative = report.sequences.iterative.find(sequence => sequence.qualified)!;
    expect(iterative.qualified).toBe(true);
    const iterativeEstimate = iterative.estimates[0];
    expect(iterativeEstimate.referenceTolerance).toBe(1e-6);
    expect(iterativeEstimate.errors.map(error => error.errorEstimate)).toEqual([expect.closeTo(0.000495, 9), expect.closeTo(0.004995, 9)]);
    expect(iterativeEstimate.cost.costGrowthFactor).toBeCloseTo(4000 / 1600, 8);

    expect(report.budgets).toHaveLength(2);
    const budget = report.budgets.find(entry => entry.samplingTime === 0.5)!;
    expect(budget.complete).toBe(true);
    expect(budget.status).toBe("refine");
    expect(budget.withinTolerance).toBe(false);
    expect(budget.base).toEqual({ meshSize: 0.1, timeStep: 0.1, iterativeTolerance: 1e-3 });
    expect(budget.contributions.find(c => c.axis === "spatial")).toMatchObject({
      available: true, errorEstimate: 0.00125, meetsTarget: true,
      detail: { observedOrder: expect.closeTo(2, 5) },
    });
    expect(budget.contributions.find(c => c.axis === "temporal")).toMatchObject({ available: true, errorEstimate: 0.000625, meetsTarget: true });
    expect(budget.contributions.find(c => c.axis === "iterative")).toMatchObject({ available: true, errorEstimate: 0.004995, meetsTarget: false });
    expect(budget.combinedErrorEstimate).toBeCloseTo(0.00125 + 0.000625 + 0.004995, 8);
    expect(budget.dominantAxis).toBe("iterative");
    expect(budget.dominantSharePercent).toBeGreaterThan(70);
    expect(budget.recommendation).toMatchObject({
      axis: "iterative", action: "tighten-linear-tolerance",
      currentError: 0.004995,
      predictedNextError: expect.closeTo(0.004 - 0.00125 - 0.000625, 8),
      currentCostMs: 1600,
      costGrowthFactor: 2.5,
      predictedNextCostMs: 4000,
    });
    expect(budget.recommendation!.suggestedIterativeTolerance).toBeCloseTo(1e-3 * (0.004 - 0.00125 - 0.000625) / 0.004995, 9);
    expect(report.formula).toMatch(/Richardson/);
    expect(report.assumptions.join(" ")).toMatch(/Manufactured transient fields/);
  });

  it("stops when the combined linear budget meets the target", () => {
    const report = evaluateErrorBudget({
      runs: standardRuns({ iterativeCoefficient: 5 }),
      targetTolerance: { value: 0.01, kind: "absolute" },
    });
    expect(report.budgets).toHaveLength(2);
    for (const budget of report.budgets) {
      expect(budget.complete).toBe(true);
      expect(budget.withinTolerance).toBe(true);
      expect(budget.status).toBe("within-tolerance");
      expect(budget.recommendation).toBeNull();
      expect(budget.reason).toMatch(/stop refining/);
    }
  });

  it("recommends refining the mesh when spatial error dominates and projects measured cost", () => {
    const clean = standardRuns({ iterativeCoefficient: 0, costs: true });
    const report = evaluateErrorBudget({
      runs: clean,
      targetTolerance: { value: 0.001, kind: "absolute" },
    });
    const budget = report.budgets.find(entry => entry.samplingTime === 0.5)!;
    expect(budget.dominantAxis).toBe("spatial");
    expect(budget.contributions.find(c => c.axis === "iterative")!.errorEstimate).toBe(0);
    expect(budget.recommendation).toMatchObject({
      axis: "spatial", action: "refine-mesh",
      currentError: 0.00125,
      predictedNextError: expect.closeTo(0.00125 / 4, 9),
      observedOrder: expect.closeTo(2, 5),
      refinementRatio: 2,
      currentCostMs: 1600,
      costGrowthFactor: 4,
      predictedNextCostMs: 6400,
    });
    expect(budget.recommendation!.basis).toMatch(/observed order/);
  });

  it("filters out withheld components and never passes an incomplete budget", () => {
    // Iterative sequence has two levels but the base tolerance is the tightest supplied: no tighter reference.
    const noTighter = [
      ...standardRuns({ iterativeCoefficient: 5 }).filter(item => !item.id.startsWith("i-")),
      run("i-loose", 0.1, 0.1, 1e-2, { iterativeCoefficient: 5 }),
    ];
    const report = evaluateErrorBudget({
      runs: noTighter,
      base: { meshSize: 0.1, timeStep: 0.1, iterativeTolerance: 1e-3 },
      targetTolerance: { value: 0.004, kind: "absolute" },
    });
    const budget = report.budgets.find(entry => entry.samplingTime === 0.5)!;
    expect(budget.complete).toBe(false);
    expect(budget.withinTolerance).toBeNull();
    expect(budget.status).toBe("incomplete");
    expect(budget.combinedErrorEstimate).toBeNull();
    expect(budget.recommendation).toBeNull();
    const iterative = budget.contributions.find(c => c.axis === "iterative")!;
    expect(iterative.available).toBe(false);
    expect(iterative.reason).toMatch(/tightest supplied tolerance/);
    expect(report.findings.join(" ")).toMatch(/incomplete/);

    const oscillatory = evaluateErrorBudget({
      runs: [
        run("a", 0.4, 0.1, 1e-3), run("b", 0.2, 0.1, 1e-3), run("c", 0.1, 0.1, 1e-3),
      ].map((item, index) => ({ ...item, samples: [{ time: 0.5, value: [1.5, 1.6, 1.5][index] }] })),
      targetTolerance: { value: 0.001, kind: "absolute" },
    });
    const noBase = evaluateErrorBudget({
      runs: [run("a", 0.4, 0.1, 1e-3), run("b", 0.2, 0.1, 1e-3), run("c", 0.1, 0.1, 1e-3)],
      targetTolerance: { value: 0.001, kind: "absolute" },
    });
    expect(noBase.base).toBeNull();
    expect(noBase.baseSelectionReason).toMatch(/No common base configuration/);
    expect(oscillatory.sequences.spatial[0].qualified).toBe(true);
  });

  it("flags strong spatial-temporal interactions across time steps", () => {
    const shared = { iterativeCoefficient: 5, interactionK: 200 };
    const runs: ErrorBudgetRun[] = [
      ...standardRuns({ iterativeCoefficient: 5, interactionK: 200 }),
      // Second spatial sequence at a coarser time step (dt=0.2, tol=1e-3); h=0.1 is the shared t-medium run.
      run("s2-coarse", 0.4, 0.2, 1e-3, shared),
      run("s2-medium", 0.2, 0.2, 1e-3, shared),
    ];
    const report = evaluateErrorBudget({
      runs,
      targetTolerance: { value: 0.5, kind: "absolute" },
    });
    expect(report.sequences.spatial.filter(sequence => sequence.qualified)).toHaveLength(2);
    const strong = report.interactions.find(interaction => interaction.strong);
    expect(strong).toBeDefined();
    expect(strong!.kind).toBe("spatial-across-time-steps");
    expect(strong!.levels).toHaveLength(2);
    expect(strong!.ratio).toBeGreaterThan(2);
    expect(strong!.note).toMatch(/Strong interaction/);
    expect(report.findings.join(" ")).toMatch(/Strong interaction/);
    const budget = report.budgets.find(entry => entry.samplingTime === 0.5);
    if (budget) expect(budget.interactionFlagged).toBe(true);
  });

  it("handles relative-percent targets, missing cost and input validation", () => {
    const report = evaluateErrorBudget({
      runs: standardRuns({ iterativeCoefficient: 5 }),
      targetTolerance: { value: 0.2, kind: "relativePercent" },
    });
    const budget = report.budgets.find(entry => entry.samplingTime === 0.5)!;
    expect(budget.combinedErrorUnit).toBe("relativePercent");
    expect(budget.complete).toBe(true);
    expect(budget.contributions.find(c => c.axis === "spatial")!.relativeErrorPercent).toBeCloseTo((0.00125 / 1.5065) * 100, 8);
    expect(budget.status).toBe("refine");
    const recommendation = report.budgets.find(entry => entry.samplingTime === 0.5)!.recommendation!;
    expect(recommendation.currentCostMs).toBeNull();
    expect(recommendation.predictedNextCostMs).toBeNull();
    expect(recommendation.costReason).toMatch(/Measured cost is missing/);

    expect(() => evaluateErrorBudget({ runs: [], targetTolerance: { value: 1, kind: "absolute" } })).toThrow(/at least one run/);
    expect(() => evaluateErrorBudget({ runs: standardRuns(), targetTolerance: { value: 0, kind: "absolute" } })).toThrow(/targetTolerance.value/);
    expect(() => evaluateErrorBudget({ runs: standardRuns(), targetTolerance: { value: 1, kind: "bad" as never } })).toThrow(/targetTolerance.kind/);
    expect(() => evaluateErrorBudget({
      runs: [{ ...standardRuns()[0], meshSize: 0 }],
      targetTolerance: { value: 1, kind: "absolute" },
    })).toThrow(/meshSize/);
    expect(() => evaluateErrorBudget({
      runs: [{ ...standardRuns()[0], id: "x" }, { ...standardRuns()[0], id: "x" }],
      targetTolerance: { value: 1, kind: "absolute" },
    })).toThrow(/Duplicate run id/);
    expect(() => evaluateErrorBudget({
      runs: standardRuns(),
      targetTolerance: { value: 1, kind: "absolute" },
      base: { meshSize: 0, timeStep: 0.1, iterativeTolerance: 1e-3 },
    })).toThrow(/base\.meshSize/);
    expect(() => evaluateErrorBudget({
      runs: standardRuns(),
      targetTolerance: { value: 1, kind: "absolute" },
      interactionRatio: 0.5,
    })).toThrow(/interactionRatio/);

    const tool = errorBudgetTool();
    expect(tool.name).toBe("app__run_error_budget");
  });

  it("exposes an invokable tool", async () => {
    const tool = errorBudgetTool();
    const result = await tool.invoke({
      runs: standardRuns({ iterativeCoefficient: 5 }),
      targetTolerance: { value: 0.004, kind: "absolute" },
    }) as { budgets: Array<{ status: string }> };
    expect(result.budgets[0].status).toBe("refine");
  });
});
