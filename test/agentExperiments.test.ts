import { describe, expect, it } from "vitest";
import {
  evaluateAgentExperiments,
  agentExperimentsTool,
  type AgentExperimentsOptions,
} from "../app/main/services/workflows/agentExperiments";

function baseOptions(): AgentExperimentsOptions {
  return {
    base: {
      revision: "base-abc123",
      tests: [
        { name: "unit-core", status: "passed" },
        { name: "beam-static", status: "failed" },
        { name: "legacy-check", status: "passed" },
        { name: "maybe-skipped", status: "skipped" },
      ],
      quantities: [
        { name: "tip_displacement", value: 2, unit: "mm" },
        { name: "peak_stress", value: 250, unit: "MPa" },
        { name: "zero_metric", value: 0, unit: "1" },
        { name: "legacy_quantity", value: 10, unit: "s" },
        { name: "modulus", value: 210, unit: "GPa" },
      ],
    },
    experiments: [
      {
        id: "agent-a", branch: "agent/a",
        model: { provider: "anthropic", name: "claude-sonnet" },
        toolAllowlist: ["nav", "mesh__case_run", "app__study_open"],
        timeCeilingSeconds: 3600, costCeilingUsd: 5,
        usage: { elapsedSeconds: 1200, costUsd: 1.5 },
        toolCalls: ["nav", "mesh__case_run", "nav"],
        state: "completed",
        tests: [
          { name: "unit-core", status: "passed", durationMs: 120, command: "npm test" },
          { name: "beam-static", status: "passed", durationMs: 50, command: "run beam" },
          { name: "new-test", status: "passed", durationMs: 10 },
          { name: "maybe-skipped", status: "error", durationMs: 5 },
        ],
        quantities: [
          { name: "tip_displacement", value: 3, unit: "mm" },
          { name: "peak_stress", value: 250, unit: "MPa" },
          { name: "zero_metric", value: 5, unit: "1" },
          { name: "modulus", value: 210000, unit: "MPa" },
          { name: "new_quantity", value: 4, unit: "Pa" },
        ],
        changedFiles: ["src/solver.cpp", "docs/notes.md"],
        patchReview: [
          { path: "src/solver.cpp", decision: "accept" },
          { path: "docs/notes.md", decision: "accept" },
        ],
      },
      {
        id: "agent-b", branch: "agent/b", worktreePath: "worktrees/agent-b-custom", outputDir: "outputs/agent-b",
        model: { provider: "openai", name: "gpt-5" },
        toolAllowlist: ["nav"], timeCeilingSeconds: 100, costCeilingUsd: 2,
        usage: { elapsedSeconds: 150, costUsd: 3 },
        toolCalls: ["nav", "slurm-sbatch"],
        state: "running",
        tests: [
          { name: "unit-core", status: "failed" },
          { name: "beam-static", status: "passed" },
        ],
        quantities: [
          { name: "tip_displacement", value: null, unit: "mm" },
          { name: "peak_stress", value: 240, unit: "MPa" },
        ],
        changedFiles: ["src/solver.cpp"],
        patchReview: [{ path: "src/solver.cpp", decision: "accept" }],
      },
      {
        id: "agent-c", branch: "agent/c", model: { provider: "local", name: "llama" },
        toolAllowlist: ["nav"], timeCeilingSeconds: 1000, costCeilingUsd: 100,
        state: "completed",
        changedFiles: ["docs/other.md"],
        patchReview: [{ path: "docs/other.md", decision: "accept" }],
      },
    ],
    actions: { cancel: ["agent-b"], integrate: "agent-a" },
  };
}

describe("isolated agent experiments planner", () => {
  it("assigns isolation/worktree/output/model/tools/ceilings, compares tests and quantities with base, cancels one overlapping agent and integrates only the reviewed patch", () => {
    const report = evaluateAgentExperiments(baseOptions());
    expect(report.version).toBe(1);
    expect(report.base).toEqual({ revision: "base-abc123", testCount: 4, quantityCount: 5 });
    expect(report.isolation).toEqual([
      {
        experimentId: "agent-a", state: "completed", branch: "agent/a", worktreePath: "worktrees/agent-a", outputDir: "outputs/agent-a",
        model: { provider: "anthropic", name: "claude-sonnet" },
        toolAllowlist: ["nav", "mesh__case_run", "app__study_open"], timeCeilingSeconds: 3600, costCeilingUsd: 5,
        usage: { elapsedSeconds: 1200, costUsd: 1.5 },
        budget: { timeExceeded: false, costExceeded: false, status: "within" },
        toolCalls: ["nav", "mesh__case_run", "nav"], toolAllowlistViolations: [],
        toolPolicyStatus: "within-allowlist", cancelRequested: false,
      },
      {
        experimentId: "agent-b", state: "running", branch: "agent/b", worktreePath: "worktrees/agent-b-custom", outputDir: "outputs/agent-b",
        model: { provider: "openai", name: "gpt-5" },
        toolAllowlist: ["nav"], timeCeilingSeconds: 100, costCeilingUsd: 2,
        usage: { elapsedSeconds: 150, costUsd: 3 },
        budget: { timeExceeded: true, costExceeded: true, status: "both-exceeded" },
        toolCalls: ["nav", "slurm-sbatch"], toolAllowlistViolations: ["slurm-sbatch"],
        toolPolicyStatus: "violations", cancelRequested: true,
      },
      {
        experimentId: "agent-c", state: "completed", branch: "agent/c", worktreePath: "worktrees/agent-c", outputDir: "outputs/agent-c",
        model: { provider: "local", name: "llama" }, toolAllowlist: ["nav"], timeCeilingSeconds: 1000, costCeilingUsd: 100,
        usage: { elapsedSeconds: null, costUsd: null },
        budget: { timeExceeded: null, costExceeded: null, status: "unknown" },
        toolCalls: [], toolAllowlistViolations: [], toolPolicyStatus: "within-allowlist", cancelRequested: false,
      },
    ]);

    const [compA, compB, compC] = report.comparisons;
    expect(compA).toEqual({
      experimentId: "agent-a", state: "completed",
      tests: [
        { name: "unit-core", experimentStatus: "passed", baseStatus: "passed", classification: "same", durationMs: 120, command: "npm test" },
        { name: "beam-static", experimentStatus: "passed", baseStatus: "failed", classification: "improvement", durationMs: 50, command: "run beam" },
        { name: "new-test", experimentStatus: "passed", baseStatus: null, classification: "new-test", durationMs: 10, command: null },
        { name: "maybe-skipped", experimentStatus: "error", baseStatus: "skipped", classification: "changed", durationMs: 5, command: null },
        { name: "legacy-check", experimentStatus: null, baseStatus: "passed", classification: "missing", durationMs: null, command: null },
      ],
      testSummary: {
        total: 4, baseTotal: 4, passed: 3, failed: 0, error: 1, skipped: 0, timedOut: 0, notRun: 0,
        regressions: 0, improvements: 1, newTests: 1, missingTests: 1,
      },
      quantities: [
        { name: "tip_displacement", baseValue: 2, baseUnit: "mm", value: 3, unit: "mm", delta: 1, absoluteDelta: 1, relativeChangePercent: 50, status: "changed", reason: null },
        { name: "peak_stress", baseValue: 250, baseUnit: "MPa", value: 250, unit: "MPa", delta: 0, absoluteDelta: 0, relativeChangePercent: 0, status: "unchanged", reason: null },
        { name: "zero_metric", baseValue: 0, baseUnit: "1", value: 5, unit: "1", delta: 5, absoluteDelta: 5, relativeChangePercent: null, status: "changed", reason: 'Base value is zero; relative change for "zero_metric" is undefined (delta is reported instead).' },
        { name: "modulus", baseValue: 210, baseUnit: "GPa", value: 210000, unit: "MPa", delta: null, absoluteDelta: null, relativeChangePercent: null, status: "unit-mismatch", reason: 'Unit mismatch for "modulus": base unit "GPa" vs experiment unit "MPa"; no conversion is performed.' },
        { name: "new_quantity", baseValue: null, baseUnit: null, value: 4, unit: "Pa", delta: null, absoluteDelta: null, relativeChangePercent: null, status: "no-base", reason: 'No base-revision quantity named "new_quantity" is recorded; no comparison is inferred.' },
        { name: "legacy_quantity", baseValue: 10, baseUnit: "s", value: null, unit: "s", delta: null, absoluteDelta: null, relativeChangePercent: null, status: "missing-value", reason: 'Experiment did not report base quantity "legacy_quantity"; missing value is preserved as null, not zero.' },
      ],
      quantitySummary: { total: 6, changed: 2, unchanged: 1, noBase: 1, missingValue: 1, unitMismatch: 1 },
      changedFiles: ["src/solver.cpp", "docs/notes.md"],
    });
    expect(compB.experimentId).toBe("agent-b");
    expect(compB.testSummary).toEqual({
      total: 2, baseTotal: 4, passed: 1, failed: 1, error: 0, skipped: 0, timedOut: 0, notRun: 0,
      regressions: 1, improvements: 1, newTests: 0, missingTests: 2,
    });
    expect(compB.tests.map(test => [test.name, test.classification])).toEqual([
      ["unit-core", "regression"], ["beam-static", "improvement"], ["legacy-check", "missing"], ["maybe-skipped", "missing"],
    ]);
    expect(compB.testSummary.regressions).toBe(1);
    expect(compB.quantitySummary).toEqual({ total: 5, changed: 1, unchanged: 0, noBase: 0, missingValue: 4, unitMismatch: 0 });
    expect(compB.quantities[0]).toEqual({
      name: "tip_displacement", baseValue: 2, baseUnit: "mm", value: null, unit: "mm",
      delta: null, absoluteDelta: null, relativeChangePercent: null, status: "missing-value",
      reason: 'Experiment quantity "tip_displacement" has no numeric value; missing values are preserved as null, not zero.',
    });
    expect(compB.quantities[1]).toMatchObject({ name: "peak_stress", value: 240, delta: -10, absoluteDelta: 10, relativeChangePercent: -4, status: "changed" });
    expect(compC.testSummary).toMatchObject({ total: 0, baseTotal: 4, missingTests: 4 });
    expect(compC.quantitySummary).toEqual({ total: 5, changed: 0, unchanged: 0, noBase: 0, missingValue: 5, unitMismatch: 0 });

    expect(report.fileOverlaps).toEqual([{ path: "src/solver.cpp", experimentIds: ["agent-a", "agent-b"] }]);
    expect(report.activeFileOverlaps).toEqual([]);
    expect(report.cancellations).toEqual([{
      experimentId: "agent-b", state: "running", branch: "agent/b", worktreePath: "worktrees/agent-b-custom", outputDir: "outputs/agent-b",
      status: "cancel-requested", terminal: false, requiresConfirmation: true, cancelled: false,
      note: 'Cancel the running task for "agent-b" and keep its isolated worktree/output for review; nothing was cancelled by this planner.',
    }]);
    expect(report.integrationPlan).toEqual({
      experimentId: "agent-a", status: "ready-to-integrate", branch: "agent/a", worktreePath: "worktrees/agent-a",
      targetRevision: "base-abc123",
      files: [
        { path: "src/solver.cpp", decision: "accept", included: true },
        { path: "docs/notes.md", decision: "accept", included: true },
      ],
      includedPaths: ["src/solver.cpp", "docs/notes.md"], excludedPaths: [],
      activeOverlaps: [], cancelledOverlaps: [{ path: "src/solver.cpp", otherExperimentIds: ["agent-b"] }],
      reasons: [],
      requiresConfirmation: true, applied: false, integrated: false, executionAllowed: false,
      note: 'Reviewed patch from "agent-a" is ready for human integration onto base revision "base-abc123"; no branch was merged and no file was written by this planner. Overlap with cancelled experiment(s) agent-b is reported and does not block integration.',
    });
    expect(report.cleanupPlan.perExperiment.map(item => [item.experimentId, item.state, item.category, item.branch, item.worktreePath, item.outputDir, item.cleanupApplied])).toEqual([
      ["agent-a", "completed", "completed", "agent/a", "worktrees/agent-a", "outputs/agent-a", false],
      ["agent-b", "running", "cancelled", "agent/b", "worktrees/agent-b-custom", "outputs/agent-b", false],
      ["agent-c", "completed", "completed", "agent/c", "worktrees/agent-c", "outputs/agent-c", false],
    ]);
    expect(report.cleanupPlan.perExperiment[0].steps[0]).toContain('Keep worktree "worktrees/agent-a" and output directory "outputs/agent-a"');
    expect(report.cleanupPlan.perExperiment[1].steps[0]).toContain('Preserve output directory "outputs/agent-b" for review');
    expect(report.cleanupPlan.note).toContain("Cleanup is advisory only");
    expect(report.status).toBe("review-required");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('Agent experiments against base revision "base-abc123": 3 experiment(s), 1 changed-file overlap(s) (0 active), 1 cancellation request(s); integration plan ready-to-integrate for "agent-a"; status review-required.');
    expect(report.findings).toContain('Isolation "agent-b" (state running, cancel requested): branch "agent/b", worktree "worktrees/agent-b-custom", outputDir "outputs/agent-b", model openai/gpt-5, tools [nav], ceilings 100s / $2, usage elapsed=150s cost=3, budget both-exceeded, toolPolicyStatus violations (violations [slurm-sbatch]).');
    expect(report.findings).toContain('Comparison "agent-a" (state completed): tests 4/4 base (3 passed, 0 failed, 1 error, 0 skipped, 0 timed-out, 0 not-run; 0 regression(s), 1 improvement(s), 1 new, 1 missing); quantities 6 (2 changed, 1 unchanged, 1 no-base, 1 missing-value, 1 unit-mismatch); changed files [src/solver.cpp, docs/notes.md].');
    expect(report.findings).toContain('Test comparison "agent-a" "beam-static": base failed -> experiment passed (improvement), 50ms, command run beam.');
    expect(report.findings).toContain('Quantity comparison "agent-a" "tip_displacement": base 2 mm -> experiment 3 mm; status changed, delta 1, relativeChangePercent 50.');
    expect(report.findings).toContain('Changed-file overlap "src/solver.cpp": experiments [agent-a, agent-b].');
    expect(report.findings).toContain('Cancellation request for "agent-b": status cancel-requested (state running); Cancel the running task for "agent-b" and keep its isolated worktree/output for review; nothing was cancelled by this planner.');
    expect(report.findings).toContain('Integration plan for "agent-a": status ready-to-integrate, branch "agent/a", worktree "worktrees/agent-a", target base revision "base-abc123", included [src/solver.cpp, docs/notes.md], excluded [none], active overlaps [none], cancelled overlaps [src/solver.cpp:agent-b].');
    expect(report.findings).toContain('Integration note: Reviewed patch from "agent-a" is ready for human integration onto base revision "base-abc123"; no branch was merged and no file was written by this planner. Overlap with cancelled experiment(s) agent-b is reported and does not block integration.');
    expect(report.findings).toContain("Read-only plan: isolation, comparisons, cancellation, integration and cleanup outputs require confirmation; nothing was started, cancelled, merged, written, deleted or cleaned up (applied=false, executionAllowed=false, requiresReview=true).");
    expect(report.formula).toMatch(/Each experiment is validated/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied records/);
    expect(report.exclusions.join(" ")).toMatch(/No process\/agent lifecycle management/);
  });

  it("refuses integration on active overlaps, pending/rejected/unreviewed patches, violations, non-completed states or empty changes; handles clean ok status and single-axis budgets", () => {
    // Active overlap without cancellation.
    const active = baseOptions();
    delete active.actions;
    const activeReport = evaluateAgentExperiments({ ...active, actions: { integrate: "agent-a" } });
    expect(activeReport.activeFileOverlaps).toEqual([{ path: "src/solver.cpp", experimentIds: ["agent-a", "agent-b"] }]);
    expect(activeReport.status).toBe("conflict");
    expect(activeReport.blockers).toEqual([
      'Changed file "src/solver.cpp" is modified by active experiments: agent-a, agent-b.',
      'Integration refused: Changed file "src/solver.cpp" overlaps active experiment(s) agent-b; cancel or reconcile them before integration.',
    ]);
    expect(activeReport.integrationPlan).toMatchObject({
      experimentId: "agent-a", status: "refused", includedPaths: [], excludedPaths: ["src/solver.cpp", "docs/notes.md"],
      activeOverlaps: [{ path: "src/solver.cpp", otherExperimentIds: ["agent-b"] }], cancelledOverlaps: [],
      reasons: ['Changed file "src/solver.cpp" overlaps active experiment(s) agent-b; cancel or reconcile them before integration.'],
      files: [
        { path: "src/solver.cpp", decision: "accept", included: false },
        { path: "docs/notes.md", decision: "accept", included: false },
      ],
      requiresConfirmation: true, applied: false, integrated: false, executionAllowed: false,
      note: "Integration is refused until the listed reasons are resolved; nothing was merged or written.",
    });
    expect(activeReport.findings).toContain('Integration refusal for "agent-a": Changed file "src/solver.cpp" overlaps active experiment(s) agent-b; cancel or reconcile them before integration.');
    expect(activeReport.findings).toContain('Blocker: Integration refused: Changed file "src/solver.cpp" overlaps active experiment(s) agent-b; cancel or reconcile them before integration.');

    // Cancelling/integrating the running experiment is refused for cancelled state, violations and active overlap.
    const cancelledIntegrate = baseOptions();
    cancelledIntegrate.actions = { cancel: ["agent-b"], integrate: "agent-b" };
    const cancelledReport = evaluateAgentExperiments(cancelledIntegrate);
    expect(cancelledReport.integrationPlan).toMatchObject({
      experimentId: "agent-b", status: "refused", includedPaths: [], excludedPaths: ["src/solver.cpp"],
      reasons: [
        'Experiment "agent-b" is cancelled or has a cancel request; a cancelled experiment\'s patch cannot be integrated.',
        'Tool allowlist violation(s) [slurm-sbatch] in experiment "agent-b" require review before integration.',
        'Changed file "src/solver.cpp" overlaps active experiment(s) agent-a; cancel or reconcile them before integration.',
      ],
      activeOverlaps: [{ path: "src/solver.cpp", otherExperimentIds: ["agent-a"] }], cancelledOverlaps: [],
    });
    expect(cancelledReport.status).toBe("conflict");

    // Pending and rejected review decisions block integration.
    const pending = baseOptions();
    pending.experiments[0].patchReview = [{ path: "src/solver.cpp", decision: "accept" }];
    const pendingReport = evaluateAgentExperiments(pending);
    expect(pendingReport.integrationPlan).toMatchObject({
      experimentId: "agent-a", status: "refused",
      reasons: ["Unreviewed file(s) [docs/notes.md] still pending; integrate only a fully reviewed patch."],
      files: [
        { path: "src/solver.cpp", decision: "accept", included: false },
        { path: "docs/notes.md", decision: null, included: false },
      ],
    });
    expect(pendingReport.status).toBe("conflict");
    const rejected = baseOptions();
    rejected.experiments[0].patchReview = [
      { path: "src/solver.cpp", decision: "accept" },
      { path: "docs/notes.md", decision: "reject" },
    ];
    const rejectedReport = evaluateAgentExperiments(rejected);
    expect(rejectedReport.integrationPlan?.reasons).toEqual(["Rejected file(s) [docs/notes.md] must be re-planned; integration of the patch is refused."]);
    expect(rejectedReport.status).toBe("conflict");

    // Non-completed state and empty changes refused.
    const running = evaluateAgentExperiments({
      base: { revision: "r0" },
      experiments: [{
        id: "solo", branch: "solo", model: { provider: "p", name: "m" }, toolAllowlist: ["nav"],
        timeCeilingSeconds: 10, costCeilingUsd: 1, state: "running",
      }],
      actions: { integrate: "solo" },
    });
    expect(running.integrationPlan).toMatchObject({
      experimentId: "solo", status: "refused",
      reasons: ['Experiment state is "running"; only completed experiments can integrate.', 'Experiment "solo" changed no files; there is no patch to integrate.'],
    });
    expect(running.blockers).toEqual([
      'Integration refused: Experiment state is "running"; only completed experiments can integrate.',
      'Integration refused: Experiment "solo" changed no files; there is no patch to integrate.',
    ]);
    expect(running.status).toBe("conflict");

    // Clean experiment sets status ok; omitted usage yields unknown budget and within budgets are clean.
    const clean = evaluateAgentExperiments({
      base: { revision: "r1", tests: [{ name: "t", status: "passed" }], quantities: [{ name: "q", value: 1 }] },
      experiments: [{
        id: "clean", branch: "clean", model: { provider: "local", name: "m" }, toolAllowlist: ["nav"],
        timeCeilingSeconds: 100, costCeilingUsd: 2, usage: { elapsedSeconds: 50, costUsd: 1 },
        state: "completed", tests: [{ name: "t", status: "passed" }], quantities: [{ name: "q", value: 1 }],
      }],
    });
    expect(clean.status).toBe("ok");
    expect(clean.blockers).toEqual([]);
    expect(clean.cancellations).toEqual([]);
    expect(clean.integrationPlan).toBeNull();
    expect(clean.isolation[0].budget).toEqual({ timeExceeded: false, costExceeded: false, status: "within" });
    expect(clean.comparisons[0].testSummary).toMatchObject({ regressions: 0, improvements: 0, newTests: 0, missingTests: 0 });
    expect(clean.comparisons[0].quantitySummary).toEqual({ total: 1, changed: 0, unchanged: 1, noBase: 0, missingValue: 0, unitMismatch: 0 });

    const timeOnly = evaluateAgentExperiments({
      base: { revision: "r1" },
      experiments: [{
        id: "slow", branch: "slow", model: { provider: "p", name: "m" }, toolAllowlist: ["nav"],
        timeCeilingSeconds: 100, costCeilingUsd: 2, usage: { elapsedSeconds: 100.5, costUsd: 1 },
      }],
    });
    expect(timeOnly.isolation[0].budget).toEqual({ timeExceeded: true, costExceeded: false, status: "time-exceeded" });
    expect(timeOnly.status).toBe("review-required");
    expect(timeOnly.blockers).toEqual([]);
    const costOnly = evaluateAgentExperiments({
      base: { revision: "r1" },
      experiments: [{
        id: "costly", branch: "costly", model: { provider: "p", name: "m" }, toolAllowlist: ["nav"],
        timeCeilingSeconds: 100, costCeilingUsd: 2, usage: { elapsedSeconds: 10, costUsd: 2.5 },
      }],
    });
    expect(costOnly.isolation[0].budget).toEqual({ timeExceeded: false, costExceeded: true, status: "cost-exceeded" });
    expect(costOnly.status).toBe("review-required");
    const noUsage = evaluateAgentExperiments({
      base: { revision: "r1" },
      experiments: [{
        id: "nou", branch: "nou", model: { provider: "p", name: "m" }, toolAllowlist: ["nav"],
        timeCeilingSeconds: 100, costCeilingUsd: 99,
      }],
    });
    expect(noUsage.isolation[0].budget).toEqual({ timeExceeded: null, costExceeded: null, status: "unknown" });
    expect(noUsage.status).toBe("ok");

    // Already-terminal cancellation request is recorded as already-terminal, not cancel-requested.
    const terminalCancel = evaluateAgentExperiments({
      base: { revision: "r1" },
      experiments: [{
        id: "done", branch: "done", model: { provider: "p", name: "m" }, toolAllowlist: ["nav"],
        timeCeilingSeconds: 100, costCeilingUsd: 99, state: "completed",
      }],
      actions: { cancel: ["done"] },
    });
    expect(terminalCancel.cancellations[0]).toMatchObject({
      experimentId: "done", state: "completed", status: "already-terminal", terminal: true, cancelled: false,
      note: 'Experiment state is "completed"; no running task remains to cancel (planner never cancels processes).',
    });
    expect(terminalCancel.status).toBe("review-required");
  });

  it("validates arguments, base tests/quantities, isolation/uniqueness, usage/toolCalls/tests/quantities/files/reviews, actions and exposes the read-class tool", async () => {
    const valid = (): AgentExperimentsOptions => baseOptions();
    const exp = baseOptions().experiments[0];
    const base = baseOptions().base;
    const withBase = (value: unknown): (() => unknown) => () => evaluateAgentExperiments({ ...valid(), base: value as never });
    const withExp = (value: unknown): (() => unknown) => () => evaluateAgentExperiments({ ...valid(), experiments: [value as never] });
    const withExps = (value: unknown): (() => unknown) => () => evaluateAgentExperiments({ ...valid(), experiments: value as never });
    const withActions = (value: unknown): (() => unknown) => () => evaluateAgentExperiments({ ...valid(), actions: value as never });

    expect(() => evaluateAgentExperiments(null as never)).toThrow(/must be an object/);
    expect(withBase(null)).toThrow(/base must be an object/);
    expect(withBase({ ...base, revision: "" })).toThrow(/base\.revision/);
    expect(withBase({ ...base, tests: "x" })).toThrow(/base\.tests must be an array/);
    expect(withBase({ ...base, tests: Array(1001).fill({ name: "t", status: "passed" }) })).toThrow(/base\.tests must be an array/);
    expect(withBase({ ...base, tests: [null] })).toThrow(/base\.tests\[0\] must be an object/);
    expect(withBase({ ...base, tests: [{ name: "", status: "passed" }] })).toThrow(/base\.tests\[0\]\.name/);
    expect(withBase({ ...base, tests: [{ name: "t", status: "passed" }, { name: "t", status: "failed" }] })).toThrow(/Duplicate base test name/);
    expect(withBase({ ...base, tests: [{ name: "t", status: "bad" }] })).toThrow(/base\.tests\[0\]\.status must be one of/);
    expect(withBase({ ...base, quantities: "x" })).toThrow(/base\.quantities must be an array/);
    expect(withBase({ ...base, quantities: Array(1001).fill({}) })).toThrow(/base\.quantities must be an array/);
    expect(withBase({ ...base, quantities: [null] })).toThrow(/base\.quantities\[0\] must be an object/);
    expect(withBase({ ...base, quantities: [{ name: "", value: 1 }] })).toThrow(/base\.quantities\[0\]\.name/);
    expect(withBase({ ...base, quantities: [{ name: "q", value: 1 }, { name: "q", value: 2 }] })).toThrow(/Duplicate base quantity name/);
    expect(withBase({ ...base, quantities: [{ name: "q", value: Number.NaN }] })).toThrow(/base\.quantities\[0\]\.value must be a finite number/);
    expect(withBase({ ...base, quantities: [{ name: "q", value: 1, unit: "" }] })).toThrow(/base\.quantities\[0\]\.unit/);

    expect(withExps([])).toThrow(/experiments must be an array of 1 to 50 entries/);
    expect(withExps(Array(51).fill({}) as never)).toThrow(/experiments must be an array of 1 to 50 entries/);
    expect(withExps([null])).toThrow(/experiments\[0\] must be an object/);
    expect(withExp({ ...exp, id: "" })).toThrow(/experiments\[0\]\.id/);
    expect(withExps([exp, exp])).toThrow(/Duplicate experiment id/);
    expect(withExp({ ...exp, branch: "" })).toThrow(/experiments\[0\]\.branch/);
    expect(withExps([exp, { ...baseOptions().experiments[1], branch: exp.branch }])).toThrow(/Duplicate experiment branch/);
    expect(withExp({ ...exp, worktreePath: "" })).toThrow(/experiments\[0\]\.worktreePath/);
    expect(withExps([exp, { ...baseOptions().experiments[1], worktreePath: "worktrees/agent-a" }])).toThrow(/Duplicate experiment worktreePath/);
    expect(withExp({ ...exp, outputDir: "" })).toThrow(/experiments\[0\]\.outputDir/);
    expect(withExps([exp, { ...baseOptions().experiments[1], outputDir: "outputs/agent-a" }])).toThrow(/Duplicate experiment outputDir/);
    expect(withExp({ ...exp, model: null })).toThrow(/experiments\[0\]\.model must be an object/);
    expect(withExp({ ...exp, model: { provider: "", name: "m" } })).toThrow(/model\.provider/);
    expect(withExp({ ...exp, model: { provider: "p", name: "" } })).toThrow(/model\.name/);
    expect(withExp({ ...exp, toolAllowlist: "x" })).toThrow(/toolAllowlist must be an array/);
    expect(withExp({ ...exp, toolAllowlist: [] })).toThrow(/toolAllowlist must be an array/);
    expect(withExp({ ...exp, toolAllowlist: Array(201).fill("t") })).toThrow(/toolAllowlist must be an array/);
    expect(withExp({ ...exp, toolAllowlist: [""] })).toThrow(/toolAllowlist\[0\]/);
    expect(withExp({ ...exp, toolAllowlist: ["a", "a"] })).toThrow(/Duplicate tool "a"/);
    expect(withExp({ ...exp, timeCeilingSeconds: 0 })).toThrow(/timeCeilingSeconds must be a positive finite number/);
    expect(withExp({ ...exp, timeCeilingSeconds: Number.POSITIVE_INFINITY })).toThrow(/positive finite number/);
    expect(withExp({ ...exp, costCeilingUsd: -1 })).toThrow(/costCeilingUsd must be a positive finite number/);
    expect(withExp({ ...exp, usage: null })).toThrow(/usage must be an object/);
    expect(withExp({ ...exp, usage: { elapsedSeconds: -1 } })).toThrow(/usage\.elapsedSeconds must be a non-negative finite number/);
    expect(withExp({ ...exp, usage: { costUsd: Number.NaN } })).toThrow(/usage\.costUsd must be a non-negative finite number/);
    expect(withExp({ ...exp, toolCalls: "x" })).toThrow(/toolCalls must be an array/);
    expect(withExp({ ...exp, toolCalls: Array(1001).fill("x") })).toThrow(/toolCalls must be an array/);
    expect(withExp({ ...exp, toolCalls: [null] })).toThrow(/toolCalls\[0\]/);
    expect(withExp({ ...exp, toolCalls: [""] })).toThrow(/toolCalls\[0\]/);
    expect(withExp({ ...exp, state: "bad" })).toThrow(/state must be one of/);
    expect(withExp({ ...exp, tests: "x" })).toThrow(/tests must be an array/);
    expect(withExp({ ...exp, tests: Array(1001).fill({}) })).toThrow(/tests must be an array/);
    expect(withExp({ ...exp, tests: [null] })).toThrow(/tests\[0\] must be an object/);
    expect(withExp({ ...exp, tests: [{ name: "", status: "passed" }] })).toThrow(/tests\[0\]\.name/);
    expect(withExp({ ...exp, tests: [{ name: "a", status: "passed" }, { name: "a", status: "passed" }] })).toThrow(/Duplicate test name/);
    expect(withExp({ ...exp, tests: [{ name: "a", status: "bad" }] })).toThrow(/tests\[0\]\.status must be one of/);
    expect(withExp({ ...exp, tests: [{ name: "a", status: "passed", durationMs: -1 }] })).toThrow(/durationMs must be a non-negative finite number/);
    expect(withExp({ ...exp, tests: [{ name: "a", status: "passed", command: "" }] })).toThrow(/tests\[0\]\.command/);
    expect(withExp({ ...exp, quantities: "x" })).toThrow(/quantities must be an array/);
    expect(withExp({ ...exp, quantities: Array(1001).fill({}) })).toThrow(/quantities must be an array/);
    expect(withExp({ ...exp, quantities: [null] })).toThrow(/quantities\[0\] must be an object/);
    expect(withExp({ ...exp, quantities: [{ name: "", value: 1 }] })).toThrow(/quantities\[0\]\.name/);
    expect(withExp({ ...exp, quantities: [{ name: "q", value: 1 }, { name: "q", value: 2 }] })).toThrow(/Duplicate quantity name/);
    expect(withExp({ ...exp, quantities: [{ name: "q", value: "x" }] })).toThrow(/quantities\[0\]\.value must be a finite number or null/);
    expect(withExp({ ...exp, quantities: [{ name: "q", value: Number.NaN }] })).toThrow(/quantities\[0\]\.value must be a finite number or null/);
    expect(withExp({ ...exp, quantities: [{ name: "q", value: 1, unit: "" }] })).toThrow(/quantities\[0\]\.unit/);
    expect(withExp({ ...exp, changedFiles: "x" })).toThrow(/changedFiles must be an array/);
    expect(withExp({ ...exp, changedFiles: Array(501).fill("a") })).toThrow(/changedFiles must be an array/);
    expect(withExp({ ...exp, changedFiles: [null] })).toThrow(/changedFiles\[0\]/);
    expect(withExp({ ...exp, changedFiles: [""] })).toThrow(/changedFiles\[0\]/);
    expect(withExp({ ...exp, changedFiles: ["a", "a"] })).toThrow(/Duplicate changed file/);
    expect(withExp({ ...exp, patchReview: "x" })).toThrow(/patchReview must be an array/);
    expect(withExp({ ...exp, patchReview: Array(501).fill({}) })).toThrow(/patchReview must be an array/);
    expect(withExp({ ...exp, patchReview: [null] })).toThrow(/patchReview\[0\] must be an object/);
    expect(withExp({ ...exp, patchReview: [{ path: "", decision: "accept" }] })).toThrow(/patchReview\[0\]\.path/);
    expect(withExp({ ...exp, patchReview: [{ path: "not-changed.txt", decision: "accept" }] })).toThrow(/is not listed in experiments\[0\]\.changedFiles/);
    expect(withExp({ ...exp, patchReview: [{ path: "src/solver.cpp", decision: "maybe" }] })).toThrow(/patchReview\[0\]\.decision must be accept, reject or pending/);
    expect(withExp({ ...exp, patchReview: [{ path: "src/solver.cpp", decision: "accept" }, { path: "src/solver.cpp", decision: "reject" }] })).toThrow(/Duplicate patch review decision/);

    expect(withActions(null)).toThrow(/actions must be an object/);
    expect(withActions({ cancel: "x" })).toThrow(/actions\.cancel must be an array/);
    expect(withActions({ cancel: Array(51).fill("agent-a") })).toThrow(/actions\.cancel must be an array/);
    expect(withActions({ cancel: [null] })).toThrow(/actions\.cancel\[0\]/);
    expect(withActions({ cancel: [""] })).toThrow(/actions\.cancel\[0\]/);
    expect(withActions({ cancel: ["missing"] })).toThrow(/actions\.cancel\[0\] references unknown experiment "missing"/);
    expect(withActions({ cancel: ["agent-a", "agent-a"] })).toThrow(/Duplicate cancel id "agent-a"/);
    expect(withActions({ integrate: "" })).toThrow(/actions\.integrate/);
    expect(withActions({ integrate: "missing" })).toThrow(/actions\.integrate references unknown experiment "missing"/);

    const tool = agentExperimentsTool();
    expect(tool.name).toBe("app__run_agent_experiments");
    expect(tool.description).toMatch(/Never starts\/cancels agents, creates worktrees, merges branches, writes files or deletes anything/);
    const output = await tool.invoke({
      base: { revision: "r1" },
      experiments: [{
        id: "clean", branch: "clean", model: { provider: "local", name: "m" }, toolAllowlist: ["nav"],
        timeCeilingSeconds: 100, costCeilingUsd: 2, usage: { elapsedSeconds: 50, costUsd: 1 },
      }],
    } as unknown as Record<string, unknown>) as { status: string; isolation: Array<{ experimentId: string }> };
    expect(output.status).toBe("ok");
    expect(output.isolation[0].experimentId).toBe("clean");
  });
});
