import { describe, expect, it } from "vitest";
import {
  evaluateClusterArrays,
  clusterArraysTool,
  type ClusterArrayOptions,
} from "../app/main/services/workflows/clusterArrays";

function baseOptions(): ClusterArrayOptions {
  return {
    scheduler: "slurm",
    campaignId: "mesh-study",
    rows: [
      { id: "row-1", parameters: { meshSize: 0.1 }, state: "not-submitted" },
      { id: "row-2", parameters: { meshSize: 0.05 }, state: "not-submitted" },
      { id: "row-3", parameters: { meshSize: 0.025 }, state: "not-submitted" },
    ],
    indexStart: 10,
    maxConcurrent: 2,
    logPathTemplate: "logs/{campaign}/{row}-{index}.log",
    resources: { cpus: 4, memoryMb: 8000, walltimeSeconds: 3661, partition: "compute", account: "proj" },
    environment: { meshRevision: "mesh-r1", solverRevision: "solver-r1" },
    submission: { responseLost: false },
  };
}

describe("cluster array and restart-checkpoint planner", () => {
  it("maps rows to SLURM indices, per-row logs, directives, resource preview and fresh reconciliation preview", () => {
    const report = evaluateClusterArrays(baseOptions());
    expect(report.version).toBe(1);
    expect(report.campaign).toEqual({
      scheduler: "slurm", campaignId: "mesh-study", rowCount: 3, indexStart: 10, indexEnd: 12, maxConcurrent: 2,
    });
    expect(report.environment).toEqual({ meshRevision: "mesh-r1", solverRevision: "solver-r1" });
    expect(report.resources).toEqual({
      cpus: 4, memoryMb: 8000, walltimeSeconds: 3661, walltime: "01:01:01", partition: "compute", account: "proj",
    });
    const directives = [
      "#SBATCH --job-name=mesh-study",
      "#SBATCH --array=10-12%2",
      "#SBATCH --cpus-per-task=4",
      "#SBATCH --mem=8000M",
      "#SBATCH --time=01:01:01",
      "#SBATCH --partition=compute",
      "#SBATCH --account=proj",
    ];
    expect(report.arrayRequest).toEqual({
      scheduler: "slurm", arraySpec: "--array=10-12%2", directiveLines: directives,
      logPathTemplate: "logs/{campaign}/{row}-{index}.log",
      scriptPreview: [
        "#!/bin/bash", ...directives,
        "# Per-row log path template: logs/{campaign}/{row}-{index}.log",
        "# Campaign: mesh-study (3 row(s), indices 10-12)",
        "# Exact row mapping is in preview.rows; submission requires confirmation and is not performed by this planner.",
        "",
      ].join("\n"),
    });
    expect(report.rows.map(row => [row.rowId, row.index, row.logPath, row.expectedLog])).toEqual([
      ["row-1", 10, "logs/mesh-study/row-1-10.log", { path: "logs/mesh-study/row-1-10.log", found: false, complete: false }],
      ["row-2", 11, "logs/mesh-study/row-2-11.log", { path: "logs/mesh-study/row-2-11.log", found: false, complete: false }],
      ["row-3", 12, "logs/mesh-study/row-3-12.log", { path: "logs/mesh-study/row-3-12.log", found: false, complete: false }],
    ]);
    expect(report.rows[0]).toMatchObject({
      rowId: "row-1", index: 10, parameters: { meshSize: 0.1 }, state: "not-submitted", exitCode: null,
      logs: [], checkpoint: null,
      restart: { action: "none", fromCheckpoint: false, checkpointCompatible: null, reasons: ['Only failed rows are restarted; row state is "not-submitted".'] },
    });
    expect(report.logPlan).toEqual([
      { rowId: "row-1", index: 10, logPath: "logs/mesh-study/row-1-10.log" },
      { rowId: "row-2", index: 11, logPath: "logs/mesh-study/row-2-11.log" },
      { rowId: "row-3", index: 12, logPath: "logs/mesh-study/row-3-12.log" },
    ]);
    expect(report.checkpointChecks).toEqual([]);
    expect(report.restartPlan).toEqual({
      environment: { meshRevision: "mesh-r1", solverRevision: "solver-r1" },
      onlyFailedRowsRestarted: true,
      failedRowIds: [], restartRowIds: [], restartRows: [], refusedCheckpointRowIds: [], checkpointRefusals: [],
      skippedNonFailedRowIds: ["row-1", "row-2", "row-3"],
      note: "Only failed rows are proposed for restart; compatible checkpoints restart from the recorded checkpoint, missing checkpoints restart fresh, and incompatible checkpoints are refused (the failed row restarts fresh without them). Nothing is submitted or restarted by this planner.",
    });
    expect(report.reconciliation).toEqual({
      responseLost: false, arrayJobId: null, arrayJobName: "mesh-study", status: "not-submitted",
      counts: { "not-submitted": 3, pending: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0, unknown: 0 },
      observedCount: 0, unobservedIndices: [10, 11, 12], partialObservation: false, partialCompletion: false,
      duplicateSubmissionRisk: false, doNotResubmitWholeArray: false,
      rowDispositions: [
        { index: 10, rowId: "row-1", state: "not-submitted", disposition: "not-submitted", action: "none" },
        { index: 11, rowId: "row-2", state: "not-submitted", disposition: "not-submitted", action: "none" },
        { index: 12, rowId: "row-3", state: "not-submitted", disposition: "not-submitted", action: "none" },
      ],
      queryHints: [
        'squeue --name=mesh-study -o "%i %T %j"',
        "sacct -n -X --name=mesh-study -o JobID,State,ExitCode,NodeList",
      ],
    });
    expect(report.preview).toEqual({
      requiresConfirmation: true, submitted: false, scheduler: "slurm", campaignId: "mesh-study",
      arraySpec: "--array=10-12%2", directiveLines: directives,
      resourceRequest: report.resources,
      rows: [
        { index: 10, rowId: "row-1", parameters: { meshSize: 0.1 }, logPath: "logs/mesh-study/row-1-10.log", state: "not-submitted", restartAction: "none" },
        { index: 11, rowId: "row-2", parameters: { meshSize: 0.05 }, logPath: "logs/mesh-study/row-2-11.log", state: "not-submitted", restartAction: "none" },
        { index: 12, rowId: "row-3", parameters: { meshSize: 0.025 }, logPath: "logs/mesh-study/row-3-12.log", state: "not-submitted", restartAction: "none" },
      ],
    });
    expect(report.status).toBe("preview-ready");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.submitted).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('Cluster array SLURM campaign "mesh-study": 3 row(s), indices 10-12, array spec --array=10-12%2, cpus 4, memory 8000MB, walltime 01:01:01, maxConcurrent 2; status preview-ready; failed rows [none], restart rows [none], refused checkpoints [none].');
    expect(report.findings).toContain("Directive: #SBATCH --array=10-12%2");
    expect(report.findings).toContain('Row "row-1" index 10: state not-submitted, parameters {"meshSize":0.1}, logPath "logs/mesh-study/row-1-10.log" (expected log found=false, complete=false), checkpoint none, restart none (Only failed rows are restarted; row state is "not-submitted".).');
    expect(report.findings).toContain('Reconciliation (not-submitted): responseLost=false, arrayJobId=unknown, counts not-submitted 3, pending 0, running 0, succeeded 0, failed 0, cancelled 0, unknown 0; observed 0/3, unobserved indices [10, 11, 12], partialObservation=false, partialCompletion=false, duplicateSubmissionRisk=false, doNotResubmitWholeArray=false.');
    expect(report.findings).toContain('Scheduler query hint: squeue --name=mesh-study -o "%i %T %j"');
    expect(report.findings).toContain("Preview only: exact rows, resource request, directives and restart plan require confirmation before submission; nothing was submitted, queried, restarted or written (requiresReview=true, applied=false, submitted=false, executionAllowed=false).");
    expect(report.formula).toMatch(/Rows are ordered as supplied/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied values/);
    expect(report.exclusions.join(" ")).toMatch(/No scheduler submission/);
  });

  it("handles PBS directives, checkpoint compatibility refusals, restart-only-failed rows and observed partial completion", () => {
    const report = evaluateClusterArrays({
      scheduler: "pbs",
      campaignId: "campaign-pbs",
      indexStart: 1,
      logPathTemplate: "logs/{campaign}/{index}/{row}.log",
      resources: { cpus: 2, walltimeSeconds: 90, partition: "workq" },
      environment: { meshRevision: "mesh-r2", solverRevision: "solver-r2" },
      submission: { arrayJobId: "12345", responseLost: false },
      rows: [
        {
          id: "row-ok", state: "succeeded", exitCode: 0, logs: [{ path: "logs/campaign-pbs/1/row-ok.log", complete: true }],
          checkpoint: { path: "cp/ok.chk", checksum: "a".repeat(64), meshRevision: "mesh-r2", solverRevision: "solver-r2", rowId: "row-ok" },
        },
        {
          id: "row-fail-resume", state: "failed", exitCode: 1, logs: [{ path: "logs/campaign-pbs/2/row-fail-resume.log", complete: false }],
          checkpoint: { path: "cp/resume.chk", checksum: "b".repeat(64), meshRevision: "mesh-r2", solverRevision: "solver-r2" },
        },
        { id: "row-fail-fresh", state: "failed", exitCode: 2 },
        {
          id: "row-fail-badmesh", state: "failed", exitCode: 137,
          checkpoint: { path: "cp/badmesh.chk", checksum: "c".repeat(64), meshRevision: "mesh-old", solverRevision: "solver-r2" },
        },
        {
          id: "row-fail-badsolver", state: "failed", exitCode: 1,
          checkpoint: { path: "cp/badsolver.chk", checksum: "d".repeat(64), meshRevision: "mesh-r2", solverRevision: "solver-old", rowId: "other-row" },
        },
        { id: "row-running", state: "running" },
        { id: "row-cancelled", state: "cancelled" },
      ],
    });
    expect(report.campaign).toEqual({ scheduler: "pbs", campaignId: "campaign-pbs", rowCount: 7, indexStart: 1, indexEnd: 7, maxConcurrent: null });
    expect(report.resources).toEqual({
      cpus: 2, memoryMb: null, walltimeSeconds: 90, walltime: "00:01:30", partition: "workq", account: null,
    });
    const directives = [
      "#PBS -N campaign-pbs",
      "#PBS -J 1-7",
      "#PBS -l select=1:ncpus=2",
      "#PBS -l walltime=00:01:30",
      "#PBS -q workq",
    ];
    expect(report.arrayRequest.arraySpec).toBe("-J 1-7");
    expect(report.arrayRequest.directiveLines).toEqual(directives);
    expect(report.arrayRequest.scriptPreview).toContain(directives.join("\n"));
    const rowBy = Object.fromEntries(report.rows.map(row => [row.rowId, row]));
    expect(rowBy["row-ok"]).toMatchObject({
      index: 1, state: "succeeded", exitCode: 0, logPath: "logs/campaign-pbs/1/row-ok.log",
      expectedLog: { path: "logs/campaign-pbs/1/row-ok.log", found: true, complete: true },
      restart: { action: "none", fromCheckpoint: false, checkpointCompatible: true, reasons: ['Only failed rows are restarted; row state is "succeeded".'] },
    });
    expect(rowBy["row-fail-resume"]).toMatchObject({
      index: 2, state: "failed", exitCode: 1,
      expectedLog: { path: "logs/campaign-pbs/2/row-fail-resume.log", found: true, complete: false },
      restart: { action: "restart-from-checkpoint", fromCheckpoint: true, checkpointCompatible: true, reasons: [] },
    });
    expect(rowBy["row-fail-fresh"]).toMatchObject({
      index: 3, restart: { action: "restart-fresh", fromCheckpoint: false, checkpointCompatible: null, reasons: [] },
    });
    expect(rowBy["row-fail-badmesh"]).toMatchObject({
      index: 4, restart: {
        action: "checkpoint-refused-restart-fresh", fromCheckpoint: false, checkpointCompatible: false,
        reasons: ['Checkpoint meshRevision "mesh-old" does not match required "mesh-r2".'],
      },
    });
    expect(rowBy["row-fail-badsolver"]).toMatchObject({
      index: 5, restart: {
        action: "checkpoint-refused-restart-fresh", fromCheckpoint: false, checkpointCompatible: false,
        reasons: [
          'Checkpoint belongs to row "other-row", not "row-fail-badsolver".',
          'Checkpoint solverRevision "solver-old" does not match required "solver-r2".',
        ],
      },
    });
    expect(rowBy["row-running"].restart).toEqual({
      action: "none", fromCheckpoint: false, checkpointCompatible: null,
      reasons: ['Only failed rows are restarted; row state is "running".'],
    });
    expect(rowBy["row-cancelled"].restart.reasons).toEqual(['Only failed rows are restarted; row state is "cancelled".']);

    expect(report.checkpointChecks).toEqual([
      { rowId: "row-ok", index: 1, checkpointPath: "cp/ok.chk", checksum: "a".repeat(64), compatible: true, reasons: [] },
      { rowId: "row-fail-resume", index: 2, checkpointPath: "cp/resume.chk", checksum: "b".repeat(64), compatible: true, reasons: [] },
      {
        rowId: "row-fail-badmesh", index: 4, checkpointPath: "cp/badmesh.chk", checksum: "c".repeat(64), compatible: false,
        reasons: ['Checkpoint meshRevision "mesh-old" does not match required "mesh-r2".'],
      },
      {
        rowId: "row-fail-badsolver", index: 5, checkpointPath: "cp/badsolver.chk", checksum: "d".repeat(64), compatible: false,
        reasons: [
          'Checkpoint belongs to row "other-row", not "row-fail-badsolver".',
          'Checkpoint solverRevision "solver-old" does not match required "solver-r2".',
        ],
      },
    ]);
    expect(report.restartPlan).toMatchObject({
      environment: { meshRevision: "mesh-r2", solverRevision: "solver-r2" },
      onlyFailedRowsRestarted: true,
      failedRowIds: ["row-fail-resume", "row-fail-fresh", "row-fail-badmesh", "row-fail-badsolver"],
      restartRowIds: ["row-fail-resume", "row-fail-fresh", "row-fail-badmesh", "row-fail-badsolver"],
      refusedCheckpointRowIds: ["row-fail-badmesh", "row-fail-badsolver"],
      skippedNonFailedRowIds: ["row-ok", "row-running", "row-cancelled"],
    });
    expect(report.restartPlan.restartRows.map(row => [row.rowId, row.action, row.fromCheckpoint, row.checkpointPath, row.checkpointChecksum, row.checkpointCompatible])).toEqual([
      ["row-fail-resume", "restart-from-checkpoint", true, "cp/resume.chk", "b".repeat(64), true],
      ["row-fail-fresh", "restart-fresh", false, null, null, null],
      ["row-fail-badmesh", "checkpoint-refused-restart-fresh", false, "cp/badmesh.chk", "c".repeat(64), false],
      ["row-fail-badsolver", "checkpoint-refused-restart-fresh", false, "cp/badsolver.chk", "d".repeat(64), false],
    ]);
    expect(report.restartPlan.checkpointRefusals).toEqual([
      {
        rowId: "row-fail-badmesh", index: 4, checkpointPath: "cp/badmesh.chk", checksum: "c".repeat(64),
        reasons: ['Checkpoint meshRevision "mesh-old" does not match required "mesh-r2".'],
      },
      {
        rowId: "row-fail-badsolver", index: 5, checkpointPath: "cp/badsolver.chk", checksum: "d".repeat(64),
        reasons: [
          'Checkpoint belongs to row "other-row", not "row-fail-badsolver".',
          'Checkpoint solverRevision "solver-old" does not match required "solver-r2".',
        ],
      },
    ]);
    expect(report.reconciliation).toMatchObject({
      responseLost: false, arrayJobId: "12345", arrayJobName: "campaign-pbs", status: "all-observed",
      counts: { "not-submitted": 0, pending: 0, running: 1, succeeded: 1, failed: 4, cancelled: 1, unknown: 0 },
      observedCount: 7, unobservedIndices: [], partialObservation: false, partialCompletion: true,
      duplicateSubmissionRisk: false, doNotResubmitWholeArray: false,
      queryHints: [
        "qstat -f -J campaign-pbs[] -o job_state,exit_status",
        "qstat -f campaign-pbs[] -o job_state,exit_status; qstat -f 12345[]",
      ],
    });
    expect(report.reconciliation!.rowDispositions).toEqual([
      { index: 1, rowId: "row-ok", state: "succeeded", disposition: "completed", action: "none" },
      { index: 2, rowId: "row-fail-resume", state: "failed", disposition: "failed", action: "restart-row" },
      { index: 3, rowId: "row-fail-fresh", state: "failed", disposition: "failed", action: "restart-row" },
      { index: 4, rowId: "row-fail-badmesh", state: "failed", disposition: "failed", action: "restart-row" },
      { index: 5, rowId: "row-fail-badsolver", state: "failed", disposition: "failed", action: "restart-row" },
      { index: 6, rowId: "row-running", state: "running", disposition: "active", action: "wait" },
      { index: 7, rowId: "row-cancelled", state: "cancelled", disposition: "cancelled", action: "none" },
    ]);
    expect(report.status).toBe("restart-ready");
    expect(report.blockers).toEqual([]);
    expect(report.preview.rows[2]).toMatchObject({ index: 3, rowId: "row-fail-fresh", restartAction: "restart-fresh" });
    expect(report.findings[0]).toBe('Cluster array PBS campaign "campaign-pbs": 7 row(s), indices 1-7, array spec -J 1-7, cpus 2, walltime 00:01:30, maxConcurrent unlimited; status restart-ready; failed rows [row-fail-resume, row-fail-fresh, row-fail-badmesh, row-fail-badsolver], restart rows [row-fail-resume:restart-from-checkpoint, row-fail-fresh:restart-fresh, row-fail-badmesh:checkpoint-refused-restart-fresh, row-fail-badsolver:checkpoint-refused-restart-fresh], refused checkpoints [row-fail-badmesh, row-fail-badsolver].');
    expect(report.findings).toContain('Checkpoint refused for row "row-fail-badmesh": Checkpoint meshRevision "mesh-old" does not match required "mesh-r2". The failed row may restart fresh without using this checkpoint.');
    expect(report.findings.some(finding => finding.startsWith('Checkpoint check row "row-fail-badsolver" index 5 path "cp/badsolver.chk" checksum ' + "d".repeat(64) + ': compatible=false; reasons: Checkpoint belongs to row "other-row", not "row-fail-badsolver". Checkpoint solverRevision "solver-old" does not match required "solver-r2".'))).toBe(true);
  });

  it("reconciles partially completed arrays after a lost submission response and flags duplicate-submission risk without resubmitting", () => {
    const rows: ClusterArrayOptions["rows"] = [
      { id: "r0", state: "succeeded", exitCode: 0, logPath: "slurm-0.out", logs: [{ path: "slurm-0.out", complete: true }] },
      { id: "r1", state: "running", logPath: "slurm-1.out", logs: [{ path: "slurm-1.out", complete: false }] },
      { id: "r2", state: "not-submitted" },
    ];
    const base: ClusterArrayOptions = {
      scheduler: "slurm", campaignId: "lost-array", rows,
      indexStart: 0,
      logPathTemplate: "slurm-{index}.out",
      resources: { cpus: 1, walltimeSeconds: 60 },
      environment: { meshRevision: "m1", solverRevision: "s1" },
    };
    const lost = evaluateClusterArrays({ ...base, submission: { responseLost: true } });
    expect(lost.reconciliation).toEqual({
      responseLost: true, arrayJobId: null, arrayJobName: "lost-array", status: "partially-completed",
      counts: { "not-submitted": 1, pending: 0, running: 1, succeeded: 1, failed: 0, cancelled: 0, unknown: 0 },
      observedCount: 2, unobservedIndices: [2], partialObservation: true, partialCompletion: true,
      duplicateSubmissionRisk: true, doNotResubmitWholeArray: true,
      rowDispositions: [
        { index: 0, rowId: "r0", state: "succeeded", disposition: "completed", action: "none" },
        { index: 1, rowId: "r1", state: "running", disposition: "active", action: "wait" },
        { index: 2, rowId: "r2", state: "not-submitted", disposition: "not-submitted", action: "query-scheduler" },
      ],
      queryHints: [
        'squeue --name=lost-array -o "%i %T %j"',
        "sacct -n -X --name=lost-array -o JobID,State,ExitCode,NodeList",
      ],
    });
    expect(lost.status).toBe("reconciliation-required");
    expect(lost.blockers).toEqual([
      'Submission response for campaign "lost-array" was lost (arrayJobId unknown): do not resubmit the whole array; query the scheduler with the recorded hints before any retry.',
    ]);
    expect(lost.rows[0].expectedLog).toEqual({ path: "slurm-0.out", found: true, complete: true });
    expect(lost.rows[1].expectedLog).toEqual({ path: "slurm-1.out", found: true, complete: false });
    expect(lost.rows[2].expectedLog).toEqual({ path: "slurm-2.out", found: false, complete: false });
    expect(lost.rows.every(row => row.restart.action === "none")).toBe(true);
    expect(lost.findings).toContain('Reconciliation (partially-completed): responseLost=true, arrayJobId=unknown, counts not-submitted 1, pending 0, running 1, succeeded 1, failed 0, cancelled 0, unknown 0; observed 2/3, unobserved indices [2], partialObservation=true, partialCompletion=true, duplicateSubmissionRisk=true, doNotResubmitWholeArray=true.');
    expect(lost.findings).toContain('Reconciliation row "r2" index 2: state not-submitted, disposition not-submitted, action query-scheduler.');
    expect(lost.findings).toContain("Blocker: Submission response for campaign \"lost-array\" was lost (arrayJobId unknown): do not resubmit the whole array; query the scheduler with the recorded hints before any retry.");

    // Partial observation without a lost response is still flagged for reconciliation.
    const partial = evaluateClusterArrays({ ...base, submission: { responseLost: false, arrayJobId: "999" } });
    expect(partial.reconciliation).toMatchObject({
      responseLost: false, arrayJobId: "999", status: "partially-observed",
      duplicateSubmissionRisk: true, doNotResubmitWholeArray: true,
      queryHints: [
        'squeue --name=lost-array -o "%i %T %j"',
        "sacct -n -X --name=lost-array -o JobID,State,ExitCode,NodeList; sacct -n -X -j 999 -o JobID,State,ExitCode,NodeList",
      ],
    });
    expect(partial.status).toBe("reconciliation-required");
    expect(partial.blockers).toEqual([
      'Campaign "lost-array" has partially observed rows (2/3 observed): reconcile outstanding indices before deciding whether to submit or restart anything.',
    ]);

    // Without submission, no reconciliation block and fresh preview-ready is reported.
    const fresh = evaluateClusterArrays({ ...base, rows: [{ id: "r0" }, { id: "r1" }, { id: "r2" }] });
    expect(fresh.reconciliation).toBeNull();
    expect(fresh.status).toBe("preview-ready");
    expect(fresh.findings).toContain("No submission reconciliation was requested (submission omitted); the preview covers exact rows, logs, resources and directives without any scheduler query.");

    // All succeeded/cancelled rows report complete status.
    const done = evaluateClusterArrays({
      ...base,
      rows: [{ id: "r0", state: "succeeded" }, { id: "r1", state: "cancelled" }],
    });
    expect(done.status).toBe("complete");
    expect(done.blockers).toEqual([]);
  });

  it("validates arguments, rows/parameters/states/logs/checkpoints, resources, environment, submission and exposes the read-class tool", async () => {
    const valid = (): ClusterArrayOptions => baseOptions();
    const row = baseOptions().rows[0];
    const checkpoint = { path: "cp/chk", checksum: "a".repeat(64), meshRevision: "mesh-r1", solverRevision: "solver-r1" };
    const withRow = (value: unknown): (() => unknown) => () => evaluateClusterArrays({ ...valid(), rows: [value as never] });
    const withRes = (value: unknown): (() => unknown) => () => evaluateClusterArrays({ ...valid(), resources: value as never });
    const withEnv = (value: unknown): (() => unknown) => () => evaluateClusterArrays({ ...valid(), environment: value as never });
    const withSub = (value: unknown): (() => unknown) => () => evaluateClusterArrays({ ...valid(), submission: value as never });

    expect(() => evaluateClusterArrays(null as never)).toThrow(/must be an object/);
    expect(() => evaluateClusterArrays({ ...valid(), scheduler: "pbsx" as never })).toThrow(/scheduler must be slurm or pbs/);
    expect(() => evaluateClusterArrays({ ...valid(), campaignId: "" })).toThrow(/campaignId must be a non-empty string/);
    expect(() => evaluateClusterArrays({ ...valid(), campaignId: "bad id" })).toThrow(/campaignId must start with an alphanumeric/);
    expect(() => evaluateClusterArrays({ ...valid(), rows: [] })).toThrow(/rows must be an array of 1 to 10000/);
    expect(() => evaluateClusterArrays({ ...valid(), rows: Array(10001).fill({ id: "x" }) as never })).toThrow(/rows must be an array of 1 to 10000/);
    expect(withRow(null)).toThrow(/rows\[0\] must be an object/);
    expect(withRow({ ...row, id: "" })).toThrow(/rows\[0\]\.id/);
    expect(withRow({ ...row, id: "bad id" })).toThrow(/rows\[0\]\.id must start with an alphanumeric/);
    expect(() => evaluateClusterArrays({ ...valid(), rows: [row, row] })).toThrow(/Duplicate row id/);
    expect(withRow({ ...row, parameters: [] })).toThrow(/parameters must be a JSON object/);
    expect(withRow({ ...row, parameters: { a: Number.NaN } })).toThrow(/finite JSON numbers/);
    expect(withRow({ ...row, parameters: { a: () => 1 } })).toThrow(/must be a JSON value/);
    expect(withRow({ ...row, state: "bad" })).toThrow(/state must be one of/);
    expect(withRow({ ...row, exitCode: 1.5 })).toThrow(/exitCode must be an integer or null/);
    expect(withRow({ ...row, exitCode: "1" })).toThrow(/exitCode must be an integer or null/);
    expect(withRow({ ...row, logPath: "" })).toThrow(/logPath/);
    expect(withRow({ ...row, logs: "x" })).toThrow(/logs must be an array/);
    expect(withRow({ ...row, logs: Array(201).fill({ path: "a" }) })).toThrow(/logs must be an array/);
    expect(withRow({ ...row, logs: [null] })).toThrow(/logs\[0\] must be an object/);
    expect(withRow({ ...row, logs: [{ path: "" }] })).toThrow(/logs\[0\]\.path/);
    expect(withRow({ ...row, logs: [{ path: "a" }, { path: "a" }] })).toThrow(/Duplicate log path/);
    expect(withRow({ ...row, logs: [{ path: "a", complete: "yes" }] })).toThrow(/logs\[0\]\.complete must be a boolean/);
    expect(withRow({ ...row, checkpoint: "x" })).toThrow(/checkpoint must be an object or null/);
    expect(withRow({ ...row, checkpoint: { ...checkpoint, checksum: "short" } })).toThrow(/64-character hexadecimal SHA-256 checksum/);
    expect(withRow({ ...row, checkpoint: { ...checkpoint, path: "" } })).toThrow(/checkpoint\.path/);
    expect(withRow({ ...row, checkpoint: { ...checkpoint, meshRevision: "" } })).toThrow(/checkpoint\.meshRevision/);
    expect(withRow({ ...row, checkpoint: { ...checkpoint, solverRevision: "" } })).toThrow(/checkpoint\.solverRevision/);
    expect(withRow({ ...row, checkpoint: { ...checkpoint, rowId: "" } })).toThrow(/checkpoint\.rowId/);
    expect(withRow({ ...row, checkpoint: null })).not.toThrow();

    expect(() => evaluateClusterArrays({ ...valid(), indexStart: -1 })).toThrow(/indexStart must be a non-negative integer/);
    expect(() => evaluateClusterArrays({ ...valid(), indexStart: 1.5 })).toThrow(/indexStart must be a non-negative integer/);
    expect(() => evaluateClusterArrays({ ...valid(), indexStart: 1_000_001 })).toThrow(/indexStart is limited/);
    expect(() => evaluateClusterArrays({ ...valid(), maxConcurrent: 0 })).toThrow(/maxConcurrent must be a positive integer/);
    expect(() => evaluateClusterArrays({ ...valid(), maxConcurrent: 100_001 })).toThrow(/maxConcurrent is limited/);
    expect(() => evaluateClusterArrays({ ...valid(), logPathTemplate: "" })).toThrow(/logPathTemplate/);
    expect(() => evaluateClusterArrays({ ...valid(), maxConcurrent: undefined })).not.toThrow();
    expect(withRes(null)).toThrow(/resources must be an object/);
    expect(withRes({ ...valid().resources, cpus: 0 })).toThrow(/resources\.cpus must be a positive integer/);
    expect(withRes({ ...valid().resources, memoryMb: 0 })).toThrow(/resources\.memoryMb must be a positive integer/);
    expect(withRes({ ...valid().resources, walltimeSeconds: 0 })).toThrow(/resources\.walltimeSeconds must be a positive integer/);
    expect(withRes({ ...valid().resources, partition: "" })).toThrow(/resources\.partition/);
    expect(withRes({ ...valid().resources, account: "" })).toThrow(/resources\.account/);
    expect(withEnv(null)).toThrow(/environment must be an object/);
    expect(withEnv({ meshRevision: "", solverRevision: "s" })).toThrow(/environment\.meshRevision/);
    expect(withEnv({ meshRevision: "m", solverRevision: "" })).toThrow(/environment\.solverRevision/);
    expect(withSub(null)).toThrow(/submission must be an object/);
    expect(withSub({ arrayJobId: "" })).toThrow(/submission\.arrayJobId/);
    expect(withSub({ responseLost: "yes" })).toThrow(/submission\.responseLost must be a boolean/);
    expect(withSub({ responseLost: true, arrayJobId: "123" })).toThrow(/submission\.arrayJobId must be null or omitted when submission\.responseLost is true/);
    expect(withSub({ responseLost: true, arrayJobId: null })).not.toThrow();
    expect(withSub({ responseLost: false, arrayJobId: "123" })).not.toThrow();

    const tool = clusterArraysTool();
    expect(tool.name).toBe("app__plan_cluster_arrays");
    expect(tool.description).toMatch(/Never submits, queries the scheduler, reads logs\/checkpoints or restarts anything/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; campaign: { arraySpec?: string }; preview: { rows: unknown[] } };
    expect(output.status).toBe("preview-ready");
    expect(output.preview.rows).toHaveLength(3);
  });
});
