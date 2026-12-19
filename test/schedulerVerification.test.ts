import { describe, expect, it } from "vitest";
import { evaluateSchedulerVerification, schedulerVerificationTool, type SchedulerVerificationOptions } from "../app/main/services/workflows/schedulerVerification";

const SHA = "a".repeat(64);

function baseOptions(): SchedulerVerificationOptions {
  return {
    scheduler: "slurm",
    cluster: { host: "cluster.lab", runnerKind: "native", live: true, settings: { partition: "compute", account: "proj", walltime: "00:10:00", extraDirectives: ["--reservation=test"] } },
    solve: {
      id: "slurm-solve",
      submission: { at: "2026-12-19T10:00:00Z", command: "sbatch", jobId: "1001", accepted: true },
      states: [
        { at: "2026-12-19T10:00:10Z", source: "squeue", rawState: "PD", observedMapping: "queued", autoRetry: false },
        { at: "2026-12-19T10:00:20Z", source: "squeue", rawState: "R", observedMapping: "running" },
        { at: "2026-12-19T10:00:30Z", source: "squeue", rawState: "REQUEUE_HOLD", observedMapping: "uncertain", autoRetry: false },
        { at: "2026-12-19T10:01:00Z", source: "sacct", rawState: "COMPLETED", observedMapping: "succeeded" },
      ],
      outputs: [{ path: "results/field.vtu", expectedSha256: SHA, actualSha256: SHA, verified: true }],
      finalReceipt: { status: "succeeded", exitCode: 0 },
    },
    cancellation: {
      id: "slurm-cancel",
      submission: { at: "2026-12-19T10:05:00Z", command: "sbatch", jobId: "1002", accepted: true },
      states: [
        { at: "2026-12-19T10:05:10Z", source: "squeue", rawState: "PD", observedMapping: "queued" },
        { at: "2026-12-19T10:05:20Z", source: "squeue", rawState: "R", observedMapping: "running" },
        { at: "2026-12-19T10:05:30Z", source: "sacct", rawState: "CANCELLED", observedMapping: "cancelled" },
      ],
      cancellationCommand: "scancel", markerWrittenBeforeSignal: true, markerObservedByScript: true,
      scriptTrapRecordedCancelled: true, finalReceiptStatus: "cancelled",
    },
  };
}

describe("live scheduler verification audit", () => {
  it("verifies a native live SLURM solve, checksum-verified outputs, cancel marker/trap ordering and records an unrecognized state mapped to uncertain", () => {
    const report = evaluateSchedulerVerification(baseOptions()) as any;
    expect(report.version).toBe(1);
    expect(report.scheduler).toBe("slurm");
    expect(report.cluster).toEqual({
      host: "cluster.lab", runnerKind: "native", live: true,
      settings: { partition: "compute", account: "proj", walltime: "00:10:00", extraDirectives: ["--reservation=test"] },
      accepted: true, issues: [],
    });
    expect(report.solve).toMatchObject({
      id: "slurm-solve", passed: true, issues: [], queuedSeen: true, runningSeen: true, finalMapping: "succeeded",
      submission: { at: "2026-12-19T10:00:00Z", command: "sbatch", jobId: "1001", accepted: true, commandMatches: true, passed: true, issues: [] },
      finalReceipt: { status: "succeeded", exitCode: 0, passed: true, issues: [] },
    });
    expect(report.solve.states).toHaveLength(4);
    expect(report.solve.states[2]).toMatchObject({ rawState: "REQUEUE_HOLD", observedMapping: "uncertain", expectedMapping: "uncertain", recognized: false, autoRetry: false, issues: [] });
    expect(report.solve.outputs).toMatchObject({
      count: 1, passedCount: 1, passed: true, issues: [],
      records: [{ path: "results/field.vtu", expectedSha256: SHA, actualSha256: SHA, match: true, verified: true, passed: true, issues: [] }],
    });
    expect(report.cancellation).toMatchObject({
      id: "slurm-cancel", passed: true, issues: [], queuedSeen: true, runningSeen: true, finalMapping: "cancelled",
      submission: { at: "2026-12-19T10:05:00Z", command: "sbatch", jobId: "1002", accepted: true, commandMatches: true, passed: true, issues: [] },
      cancellationCommand: "scancel", commandMatches: true, markerWrittenBeforeSignal: true, markerObservedByScript: true,
      scriptTrapRecordedCancelled: true, finalReceiptStatus: "cancelled",
    });
    expect(report.unrecognizedStates).toEqual([
      { scenario: "solve", at: "2026-12-19T10:00:30Z", source: "squeue", rawState: "REQUEUE_HOLD", observedMapping: "uncertain", autoRetry: false, handling: "recorded-uncertain", reason: 'Unrecognized SLURM state spelling "REQUEUE_HOLD".' },
    ]);
    expect(report.summary).toEqual({ scheduler: "slurm", clusterAccepted: true, solvePassed: true, cancellationPassed: true, unrecognizedStateCount: 1, blockersCount: 0 });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('Scheduler verification audit (slurm) on cluster "cluster.lab" (native live=true, settings partition=compute, account=proj, walltime=00:10:00, extra directives 1): cluster accepted=true, solve passed=true (4 state event(s), 1 output(s)), cancellation passed=true (3 state event(s)), unrecognized states recorded=1, blockers 0, status verified.');
    expect(report.findings).toContain('Solve "slurm-solve" submission sbatch job 1001 at 2026-12-19T10:00:00Z accepted=true (commandMatches=true); states [PD->queued, R->running, REQUEUE_HOLD->uncertain, COMPLETED->succeeded]; final receipt succeeded exitCode=0; outputs 1/1 verified.');
    expect(report.findings).toContain('Unrecognized state recorded (solve): raw "REQUEUE_HOLD" source squeue at 2026-12-19T10:00:30Z observed "uncertain" autoRetry=false handling=recorded-uncertain — Unrecognized SLURM state spelling "REQUEUE_HOLD".');
    expect(report.findings).toContain("Read-only audit: no sbatch/qsub/scancel/qdel/squeue/sacct/qstat, ssh connection, job submission, polling, cancel marker/signal, output download, checksum tool or cluster scheduler ran; all states, receipts, checksums and cancellation observations are supplied records (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/scheduler is slurm or pbs/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied snapshots/);
    expect(report.exclusions.join(" ")).toMatch(/No sbatch\/qsub\/scancel/);
  });

  it("flags mocked/offline clusters, wrong submission/cancel commands, mapping mismatches, unrecognized/auto-retried states, missing stages, bad checksums, bad receipts and cancel marker/trap failures", () => {
    const options: SchedulerVerificationOptions = {
      scheduler: "pbs",
      cluster: { host: "pbs.lab", runnerKind: "stand-in", live: false },
      solve: {
        id: "pbs-bad",
        submission: { at: "2026-12-19T10:00:00Z", command: "sbatch", jobId: "42", accepted: false },
        states: [
          { at: "2026-12-19T10:00:10Z", source: "qstat", rawState: "Q", observedMapping: "queued" },
          { at: "2026-12-19T10:00:20Z", source: "qstat", rawState: "R", observedMapping: "queued" },
          { at: "2026-12-19T10:00:30Z", source: "qstat", rawState: "F", observedMapping: "succeeded" },
          { at: "2026-12-19T10:00:40Z", source: "qstat", rawState: "WEIRD", observedMapping: "uncertain", autoRetry: true },
        ],
        outputs: [{ path: "out.vtu", expectedSha256: SHA, actualSha256: "b".repeat(64), verified: false }],
        finalReceipt: { status: "failed", exitCode: 1 },
      },
      cancellation: {
        id: "pbs-cancel-bad",
        submission: { at: "2026-12-19T10:05:00Z", command: "qsub", jobId: "43", accepted: true },
        states: [
          { at: "2026-12-19T10:05:10Z", source: "qstat", rawState: "Q", observedMapping: "queued" },
          { at: "2026-12-19T10:05:20Z", source: "qstat", rawState: "R", observedMapping: "running" },
          { at: "2026-12-19T10:05:30Z", source: "qstat", rawState: "C", observedMapping: "cancelled" },
        ],
        cancellationCommand: "scancel", markerWrittenBeforeSignal: false, markerObservedByScript: false,
        scriptTrapRecordedCancelled: false, finalReceiptStatus: "failed",
      },
    };
    const report = evaluateSchedulerVerification(options) as any;
    expect(report.status).toBe("gaps");
    expect(report.cluster.issues).toEqual(['Cluster runner kind is "stand-in", not native.', "Cluster solve is not marked live."]);
    expect(report.solve.issues).toEqual(expect.arrayContaining([
      'Submission command "sbatch" is not "qsub" for pbs.',
      "Submission was not accepted.",
      'State spelling "R" (source qstat, at 2026-12-19T10:00:20Z) maps to "queued" but expected "running".',
      'Unrecognized state spelling "F" (source qstat, at 2026-12-19T10:00:30Z) must map to uncertain, never "succeeded".',
      'Uncertain state at 2026-12-19T10:00:40Z (raw "WEIRD") triggered an automatic retry; uncertain jobs must never be retried automatically.',
      'Final mapped state for solve is "uncertain", not "succeeded".',
      `Output "out.vtu" checksum mismatch: expected ${SHA}, actual ${"b".repeat(64)}.`,
      'Output "out.vtu" download was not checksum-verified.',
      'Solve final receipt status is "failed", not succeeded.',
      "Solve final receipt exitCode is 1, not 0.",
    ]));
    expect(report.unrecognizedStates).toEqual([
      expect.objectContaining({ scenario: "solve", rawState: "F", handling: "invalid-mapping", observedMapping: "succeeded", reason: 'PBS state "F" has no exit-code suffix; map to uncertain rather than guessing success or failure.' }),
      expect.objectContaining({ scenario: "solve", rawState: "WEIRD", handling: "unsafe-auto-retry", autoRetry: true, observedMapping: "uncertain" }),
    ]);
    expect(report.cancellation.issues).toEqual([
      'Cancellation command "scancel" is not "qdel" for pbs.',
      "Cancellation marker was not written before scancel/qdel; run.sh could record a failed state instead of cancelled.",
      "run.sh did not observe the cancellation marker.",
      "run.sh trap did not record cancelled.",
      'Cancellation final receipt status is "failed", not cancelled.',
    ]);
    expect(report.blockers).toContain('Cluster: Cluster runner kind is "stand-in", not native.');
    expect(report.blockers).toContain('Solve: Submission command "sbatch" is not "qsub" for pbs.');
    expect(report.blockers).toContain('Cancellation: run.sh trap did not record cancelled.');
    expect(report.summary).toMatchObject({ scheduler: "pbs", clusterAccepted: false, solvePassed: false, cancellationPassed: false, unrecognizedStateCount: 2 });
    expect(report.summary.blockersCount).toBe(report.blockers.length);
  });

  it("validates arguments and exposes the read-class tool", async () => {
    const valid = (): SchedulerVerificationOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateSchedulerVerification({ ...valid(), ...patch } as never);
    const baseCluster = valid().cluster;
    const baseSolve = valid().solve;
    const baseState = baseSolve.states[0];
    const baseSub = baseSolve.submission;
    const baseOutput = baseSolve.outputs[0];
    const baseCancel = valid().cancellation;
    const withCluster = (patch: Record<string, unknown>): (() => unknown) => () => evaluateSchedulerVerification({ ...valid(), cluster: { ...baseCluster, ...patch } } as never);
    const withSolve = (patch: Record<string, unknown>): (() => unknown) => () => evaluateSchedulerVerification({ ...valid(), solve: { ...baseSolve, ...patch } } as never);
    const withCancel = (patch: Record<string, unknown>): (() => unknown) => () => evaluateSchedulerVerification({ ...valid(), cancellation: { ...baseCancel, ...patch } } as never);
    const withState = (entry: unknown): (() => unknown) => () => evaluateSchedulerVerification({ ...valid(), solve: { ...baseSolve, states: [entry] } } as never);
    const withCancelState = (entry: unknown): (() => unknown) => () => evaluateSchedulerVerification({ ...valid(), cancellation: { ...baseCancel, states: [entry] } } as never);

    expect(() => evaluateSchedulerVerification(null as never)).toThrow(/must be an object/);
    expect(withOpt({ scheduler: "lsf" })).toThrow(/scheduler must be slurm or pbs/);
    expect(withOpt({ cluster: null })).toThrow(/cluster must be an object/);
    expect(withCluster({ host: "" })).toThrow(/cluster\.host/);
    expect(withCluster({ runnerKind: "bad" })).toThrow(/runnerKind must be native, stand-in or mocked/);
    expect(withCluster({ live: "yes" })).toThrow(/cluster\.live must be a boolean/);
    expect(withCluster({ settings: null })).toThrow(/cluster\.settings must be an object/);
    expect(withCluster({ settings: { partition: "" } })).toThrow(/settings\.partition/);
    expect(withCluster({ settings: { extraDirectives: "x" } })).toThrow(/extraDirectives must be an array of up to 100/);
    expect(withCluster({ settings: { extraDirectives: [""] } })).toThrow(/extraDirectives\[0\]/);
    expect(withOpt({ solve: null })).toThrow(/solve must be an object/);
    expect(withSolve({ id: "" })).toThrow(/solve\.id/);
    expect(withSolve({ submission: null })).toThrow(/solve\.submission must be an object/);
    expect(withSolve({ submission: { ...baseSub, at: "bad" } })).toThrow(/submission\.at must be an ISO-8601 timestamp/);
    expect(withSolve({ submission: { ...baseSub, command: "scancel" } })).toThrow(/submission\.command must be sbatch or qsub/);
    expect(withSolve({ submission: { ...baseSub, jobId: "" } })).toThrow(/submission\.jobId/);
    expect(withSolve({ submission: { ...baseSub, accepted: "yes" } })).toThrow(/submission\.accepted must be a boolean/);
    expect(withSolve({ states: "x" })).toThrow(/solve\.states must be an array of 1 to 1000/);
    expect(withState(null)).toThrow(/solve\.states\[0\] must be an object/);
    expect(withState({ ...baseState, at: "bad" })).toThrow(/states\[0\]\.at must be an ISO-8601 timestamp/);
    expect(withState({ ...baseState, source: "bad" })).toThrow(/source must be squeue, sacct or qstat/);
    expect(withState({ ...baseState, rawState: "" })).toThrow(/rawState/);
    expect(withState({ ...baseState, observedMapping: "bad" })).toThrow(/observedMapping must be queued, running, succeeded, failed, cancelled or uncertain/);
    expect(withState({ ...baseState, autoRetry: "no" })).toThrow(/autoRetry must be a boolean/);
    expect(withSolve({ outputs: "x" })).toThrow(/solve\.outputs must be an array of up to 1000/);
    expect(withSolve({ outputs: [null] })).toThrow(/solve\.outputs\[0\] must be an object/);
    expect(withSolve({ outputs: [{ ...baseOutput, path: "" }] })).toThrow(/outputs\[0\]\.path/);
    expect(withSolve({ outputs: [{ ...baseOutput, expectedSha256: "abc" }] })).toThrow(/expectedSha256 must be a 64-character hexadecimal SHA-256 digest/);
    expect(withSolve({ outputs: [{ ...baseOutput, actualSha256: "abc" }] })).toThrow(/actualSha256 must be a 64-character hexadecimal SHA-256 digest/);
    expect(withSolve({ outputs: [{ ...baseOutput, verified: "yes" }] })).toThrow(/verified must be a boolean/);
    expect(withSolve({ finalReceipt: null })).toThrow(/solve\.finalReceipt must be an object/);
    expect(withSolve({ finalReceipt: { status: "ok", exitCode: 0 } })).toThrow(/finalReceipt\.status must be succeeded, failed, cancelled or uncertain/);
    expect(withSolve({ finalReceipt: { status: "succeeded", exitCode: 1.5 } })).toThrow(/finalReceipt\.exitCode must be an integer/);
    expect(withOpt({ cancellation: null })).toThrow(/cancellation must be an object/);
    expect(withCancel({ id: "" })).toThrow(/cancellation\.id/);
    expect(withCancel({ submission: { ...baseCancel.submission, command: "scancel" } })).toThrow(/command must be sbatch or qsub/);
    expect(withCancel({ states: "x" })).toThrow(/cancellation\.states must be an array of 1 to 1000/);
    expect(withCancelState(null)).toThrow(/cancellation\.states\[0\] must be an object/);
    expect(withCancel({ cancellationCommand: "kill" })).toThrow(/cancellationCommand must be scancel or qdel/);
    expect(withCancel({ markerWrittenBeforeSignal: "yes" })).toThrow(/markerWrittenBeforeSignal must be a boolean/);
    expect(withCancel({ markerObservedByScript: "yes" })).toThrow(/markerObservedByScript must be a boolean/);
    expect(withCancel({ scriptTrapRecordedCancelled: "yes" })).toThrow(/scriptTrapRecordedCancelled must be a boolean/);
    expect(withCancel({ finalReceiptStatus: "ok" })).toThrow(/finalReceiptStatus must be cancelled, succeeded, failed or uncertain/);

    const tool = schedulerVerificationTool();
    expect(tool.name).toBe("app__run_scheduler_verification_audit");
    expect(tool.description).toMatch(/Never contacts a cluster, submits, polls, cancels, downloads or executes scheduler commands/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { scheduler: string } };
    expect(output.status).toBe("verified");
    expect(output.summary.scheduler).toBe("slurm");
  });
});
