import { describe, expect, it } from "vitest";
import { diagnoseRun } from "../app/main/services/workflows/solverDiagnosis";

const base = (over: Record<string, unknown>) => ({
  id: "r1", studyId: "s", sourceRevision: "", meshRevision: "", directory: "", artifacts: [], state: "failed",
  settings: { values: { problem: { timeStep: 0.1, maxIteration: 10, lineSearch: false } } }, ...over,
}) as any;
const conv = (samples: any[], state = "diverged") => ({ convergence: { adapter: "a", state, samples } });

describe("solver diagnosis", () => {
  it("separates cancellation from divergence", () => {
    expect(diagnoseRun(base({ state: "cancelled" })).cause).toBe("cancelled");
    expect(diagnoseRun(base({ state: "cancelled" })).retry.suggested).toBe(false);
  });
  it("names a guard stop", () => {
    const d = diagnoseRun(base({ receipt: { guard: { kind: "wallClock", detail: "limit 60 s" } } }));
    expect(d.cause).toBe("guard");
    expect(d.summary).toContain("limit 60 s");
  });
  it("reports divergence with last accepted step, first failed step and a visible retry diff", () => {
    const run = base({ evidence: conv([
      { iteration: 1, converged: true, residual: 1e-6 }, { iteration: 2, converged: true, residual: 1e-5 },
      { iteration: 3, converged: false, residual: 10, criterion: "residual_criterion" }]) });
    const d = diagnoseRun(run, [2, 1]);
    expect(d.cause).toBe("diverged");
    expect(d.lastAccepted?.step).toBe(2);
    expect(d.firstFailed?.step).toBe(3);
    expect(d.restart).toEqual({ labels: [1, 2], latest: 2 });
    expect(d.retry.changes.find(c => c.path === "values.problem.timeStep")).toMatchObject({ from: 0.1, to: 0.05 });
    expect(d.retry.continueFrom).toEqual({ runId: "r1", label: 2 });
    expect(run.settings.values.problem.timeStep).toBe(0.1);
  });
  it("does not guess without evidence", () => {
    const d = diagnoseRun(base({}));
    expect(d.cause).toBe("failed-without-monitor");
    expect(d.retry.changes).toEqual([]);
  });
  it("reports uncertain launches without a retry", () => {
    expect(diagnoseRun(base({ state: "uncertain" })).retry.suggested).toBe(false);
  });
});
