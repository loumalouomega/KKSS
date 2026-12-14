import { describe, expect, it } from "vitest";
import { makeReview, summarizeRunReview } from "../app/main/services/workflows/review";
import type { Run, Study } from "../app/main/services/workflows/contracts";

const baseStudy: Study = {
  id: "study-1",
  name: "Bracket static",
  source: { kind: "project", path: "bracket.step", revision: "src-rev-1" },
  mesh: { kind: "project", path: "bracket.mdpa", revision: "mesh-rev-1" },
  meshing: {},
  caseSettings: {},
  runs: [],
};

function makeRun(overrides: Partial<Run> = {}): Run {
  return {
    id: "run-1",
    studyId: "study-1",
    directory: "runs/run-1",
    state: "succeeded",
    sourceRevision: "src-rev-1",
    meshRevision: "mesh-rev-1",
    settings: { problemtypeId: "structural" },
    artifacts: [{ role: "result", ownerId: "run-1", reference: { kind: "project", path: "runs/run-1/res.vtk", revision: "res-rev-1" } }],
    ...overrides,
  };
}

describe("summarizeRunReview", () => {
  it("reports convergence, mesh stats, quantities with units, and caveats with field citations", () => {
    const conv = [
      JSON.stringify({ adapter: "kkss.structural-convergence", version: 2, event: "step", iteration: 1, time: 0.5, converged: true, residual: 1e-9 }),
      JSON.stringify({ adapter: "kkss.structural-convergence", version: 2, event: "end", completed: true }),
    ].join("\n");
    const run = makeRun({
      resources: { requestedThreads: 4, effectiveThreads: 4, peakRssBytes: 128 * 1024 * 1024 },
      restartedFrom: { runId: "run-0", label: 5 },
    });
    const quantities = [
      {
        id: "q1",
        runId: "run-1",
        field: "DISPLACEMENT",
        kind: "Nodal" as const,
        component: "magnitude" as const,
        region: "Structure",
        time: 0.5,
        reduction: "max" as const,
        unit: "m",
        value: 0.0025,
        source: { kind: "project" as const, path: "runs/run-1/res.vtk", revision: "res-rev-1" },
      },
    ];
    const review = makeReview(1, baseStudy, run, undefined, conv, quantities, 0, {
      meshCounts: { nodes: 120, elements: 450, conditions: 30 },
    });
    const summary = summarizeRunReview(review);
    expect(summary).toContain("Convergence: converged");
    expect(summary).toContain("[evidence.convergence.state");
    expect(summary).toContain("DISPLACEMENT/magnitude on Structure at t=0.5 (max): 0.0025 m [evidence.quantities]");
    expect(summary).toContain("120 nodes, 450 elements, 30 conditions. [evidence.mesh]");
    expect(summary).toContain("continued from run run-0 (label 5)");
    expect(summary).toContain("[resources.peakRssBytes]");
    expect(summary).toContain("[evidence.findings]");
  });

  it("explicitly distinguishes process exit from unestablished convergence", () => {
    const run = makeRun({ state: "succeeded" });
    const review = makeReview(1, baseStudy, run);
    const summary = summarizeRunReview(review);
    expect(summary).toContain("Convergence: not established");
    expect(summary).toContain("process state succeeded does not establish convergence");
    expect(summary).toContain("Saved quantities: none. [evidence.quantities]");
  });

  it("reports diverged runs without claiming convergence", () => {
    const conv = [
      JSON.stringify({ adapter: "kkss.structural-convergence", version: 2, event: "step", iteration: 1, time: 0.5, converged: false }),
      JSON.stringify({ adapter: "kkss.structural-convergence", version: 2, event: "end", completed: true }),
    ].join("\n");
    const run = makeRun({ state: "succeeded" });
    const review = makeReview(1, baseStudy, run, undefined, conv);
    const summary = summarizeRunReview(review);
    expect(summary).toContain("Convergence: did not converge");
    expect(summary).toContain("process state succeeded does not establish convergence");
  });
});
