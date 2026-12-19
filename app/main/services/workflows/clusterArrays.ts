/**
 * Cluster array mapping and restart-checkpoint planner over explicit campaign
 * rows and scheduler observations (pure, Electron-free; no scheduler calls,
 * no submissions, no log/checkpoint file reads).
 *
 * Maps ordered campaign rows to SLURM/PBS array indices and per-row log paths,
 * previews exact rows, resource request and scheduler directives, reconciles
 * partially completed arrays after a lost submission response (flagging
 * duplicate-submission risk and scheduler query hints), restarts only failed
 * rows, and validates checkpoint checksums/mesh+solver compatibility before
 * refusing incompatible checkpoints. Nothing is submitted, queried or restarted.
 */
import type { AppTool } from "../chat/appTools";

export type ClusterScheduler = "slurm" | "pbs";
export type ClusterRowState = "not-submitted" | "pending" | "running" | "succeeded" | "failed" | "cancelled" | "unknown";
const SCHEDULERS: ClusterScheduler[] = ["slurm", "pbs"];
const ROW_STATES: ClusterRowState[] = ["not-submitted", "pending", "running", "succeeded", "failed", "cancelled", "unknown"];
const HEX64 = /^[0-9a-f]{64}$/i;

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const positiveInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) throw new Error(`${path} must be a positive integer.`);
  return value;
};
const nonNegativeInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`${path} must be a non-negative integer.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function validateJsonValue(value: unknown, path: string, depth = 0): void {
  if (depth > 20) throw new Error(`${path} exceeds maximum JSON nesting depth 20.`);
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${path} must contain only finite JSON numbers.`);
    return;
  }
  if (Array.isArray(value)) { value.forEach((item, index) => validateJsonValue(item, `${path}[${index}]`, depth + 1)); return; }
  if (isObject(value)) { for (const [key, item] of Object.entries(value)) validateJsonValue(item, `${path}.${key}`, depth + 1); return; }
  throw new Error(`${path} must be a JSON value (null, string, boolean, finite number, array or object).`);
}
function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
function formatWalltime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return [hours, minutes, secs].map(part => String(part).padStart(2, "0")).join(":");
}

export interface ClusterResourcesInput { cpus: number; memoryMb?: number; walltimeSeconds: number; partition?: string; account?: string; }
export interface ClusterCheckpointInput { path: string; checksum: string; meshRevision: string; solverRevision: string; rowId?: string; }
export interface ClusterRowInput {
  id: string;
  parameters?: Record<string, unknown>;
  state?: ClusterRowState;
  exitCode?: number | null;
  logPath?: string;
  logs?: Array<{ path: string; complete?: boolean }>;
  checkpoint?: ClusterCheckpointInput | null;
}
export interface ClusterArrayOptions {
  scheduler: ClusterScheduler;
  campaignId: string;
  rows: ClusterRowInput[];
  indexStart?: number;
  maxConcurrent?: number;
  logPathTemplate?: string;
  resources: ClusterResourcesInput;
  environment: { meshRevision: string; solverRevision: string };
  submission?: { arrayJobId?: string | null; responseLost?: boolean };
}

interface ParsedCheckpoint { path: string; checksum: string; meshRevision: string; solverRevision: string; rowId: string | null; }
interface ParsedRow {
  id: string; index: number; parameters: Record<string, unknown> | null; state: ClusterRowState;
  exitCode: number | null; logPath: string; logs: Array<{ path: string; complete: boolean }>;
  checkpoint: ParsedCheckpoint | null;
}

export interface ClusterArrayReport {
  version: 1;
  campaign: {
    scheduler: ClusterScheduler; campaignId: string; rowCount: number;
    indexStart: number; indexEnd: number; maxConcurrent: number | null;
  };
  environment: { meshRevision: string; solverRevision: string };
  resources: {
    cpus: number; memoryMb: number | null; walltimeSeconds: number; walltime: string;
    partition: string | null; account: string | null;
  };
  arrayRequest: {
    scheduler: ClusterScheduler; arraySpec: string; directiveLines: string[];
    scriptPreview: string; logPathTemplate: string;
  };
  rows: Array<{
    rowId: string; index: number; parameters: Record<string, unknown> | null;
    state: ClusterRowState; exitCode: number | null;
    logPath: string; logs: Array<{ path: string; complete: boolean }>;
    expectedLog: { path: string; found: boolean; complete: boolean };
    checkpoint: ParsedCheckpoint | null;
    restart: {
      action: "none" | "restart-from-checkpoint" | "restart-fresh" | "checkpoint-refused-restart-fresh";
      fromCheckpoint: boolean; checkpointCompatible: boolean | null; reasons: string[];
    };
  }>;
  logPlan: Array<{ rowId: string; index: number; logPath: string }>;
  checkpointChecks: Array<{
    rowId: string; index: number; checkpointPath: string; checksum: string;
    compatible: boolean; reasons: string[];
  }>;
  restartPlan: {
    environment: { meshRevision: string; solverRevision: string };
    onlyFailedRowsRestarted: true;
    failedRowIds: string[];
    restartRowIds: string[];
    restartRows: Array<{
      rowId: string; index: number; action: string; fromCheckpoint: boolean;
      checkpointPath: string | null; checkpointChecksum: string | null; checkpointCompatible: boolean | null; reasons: string[];
    }>;
    refusedCheckpointRowIds: string[];
    checkpointRefusals: Array<{ rowId: string; index: number; checkpointPath: string; checksum: string; reasons: string[] }>;
    skippedNonFailedRowIds: string[];
    note: string;
  };
  reconciliation: {
    responseLost: boolean; arrayJobId: string | null; arrayJobName: string;
    status: "submission-unknown" | "partially-completed" | "partially-observed" | "all-observed" | "not-submitted";
    counts: Record<ClusterRowState, number>;
    observedCount: number; unobservedIndices: number[];
    partialObservation: boolean; partialCompletion: boolean;
    duplicateSubmissionRisk: boolean; doNotResubmitWholeArray: boolean;
    rowDispositions: Array<{
      index: number; rowId: string; state: ClusterRowState;
      disposition: "completed" | "failed" | "active" | "cancelled" | "unknown" | "not-submitted";
      action: "none" | "wait" | "restart-row" | "query-scheduler" | "review-unknown";
    }>;
    queryHints: string[];
  } | null;
  preview: {
    requiresConfirmation: true; submitted: false; scheduler: ClusterScheduler; campaignId: string;
    arraySpec: string; directiveLines: string[];
    resourceRequest: { cpus: number; memoryMb: number | null; walltimeSeconds: number; walltime: string; partition: string | null; account: string | null };
    rows: Array<{ index: number; rowId: string; parameters: Record<string, unknown> | null; logPath: string; state: ClusterRowState; restartAction: string }>;
  };
  status: "preview-ready" | "reconciliation-required" | "restart-ready" | "active" | "complete";
  blockers: string[];
  requiresReview: true; applied: false; submitted: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateClusterArrays(options: ClusterArrayOptions): ClusterArrayReport {
  if (!isObject(options)) throw new Error("Cluster-array arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (!SCHEDULERS.includes(opts.scheduler as ClusterScheduler)) throw new Error("scheduler must be slurm or pbs.");
  const scheduler = opts.scheduler as ClusterScheduler;
  const campaignId = nonEmpty(opts.campaignId, "campaignId", 200);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(campaignId)) throw new Error("campaignId must start with an alphanumeric character and contain only letters, digits, '.', '_' or '-'.");
  if (!Array.isArray(opts.rows) || opts.rows.length < 1 || opts.rows.length > 10000) throw new Error("rows must be an array of 1 to 10000 entries.");
  const indexStart = opts.indexStart === undefined ? 0 : nonNegativeInteger(opts.indexStart, "indexStart");
  if (indexStart > 1_000_000) throw new Error("indexStart is limited to 1000000.");
  const maxConcurrent = opts.maxConcurrent === undefined ? null : positiveInteger(opts.maxConcurrent, "maxConcurrent");
  if (maxConcurrent !== null && maxConcurrent > 100000) throw new Error("maxConcurrent is limited to 100000.");
  const logPathTemplate = opts.logPathTemplate === undefined ? "logs/{campaign}/{row}-{index}.log" : nonEmpty(opts.logPathTemplate, "logPathTemplate", 500);

  if (!isObject(opts.resources)) throw new Error("resources must be an object.");
  const rr = opts.resources;
  const cpus = positiveInteger(rr.cpus, "resources.cpus");
  const memoryMb = rr.memoryMb === undefined || rr.memoryMb === null ? null : positiveInteger(rr.memoryMb, "resources.memoryMb");
  const walltimeSeconds = positiveInteger(rr.walltimeSeconds, "resources.walltimeSeconds");
  const partition = optionalString(rr.partition, "resources.partition", 200);
  const account = optionalString(rr.account, "resources.account", 200);
  const resources = { cpus, memoryMb, walltimeSeconds, walltime: formatWalltime(walltimeSeconds), partition, account };

  if (!isObject(opts.environment)) throw new Error("environment must be an object.");
  const environment = {
    meshRevision: nonEmpty(opts.environment.meshRevision, "environment.meshRevision", 300),
    solverRevision: nonEmpty(opts.environment.solverRevision, "environment.solverRevision", 300),
  };

  let submissionInput: { arrayJobId: string | null; responseLost: boolean } | null = null;
  if (opts.submission !== undefined) {
    if (!isObject(opts.submission)) throw new Error("submission must be an object.");
    const arrayJobId = optionalString(opts.submission.arrayJobId, "submission.arrayJobId", 300);
    const responseLost = opts.submission.responseLost === undefined ? false : opts.submission.responseLost;
    if (typeof responseLost !== "boolean") throw new Error("submission.responseLost must be a boolean.");
    if (responseLost && arrayJobId !== null) throw new Error("submission.arrayJobId must be null or omitted when submission.responseLost is true (the lost response did not report a job id).");
    submissionInput = { arrayJobId, responseLost };
  }

  const renderedTemplate = (rowId: string, index: number): string => logPathTemplate
    .replace(/\{campaign\}/g, campaignId)
    .replace(/\{row\}/g, rowId)
    .replace(/\{index\}/g, String(index));

  const rows: ParsedRow[] = [];
  const rowIds = new Set<string>();
  for (let rowIndex = 0; rowIndex < opts.rows.length; rowIndex++) {
    const raw = opts.rows[rowIndex];
    const path = `rows[${rowIndex}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) throw new Error(`${path}.id must start with an alphanumeric character and contain only letters, digits, '.', '_' or '-'.`);
    if (rowIds.has(id)) throw new Error(`Duplicate row id "${id}".`);
    rowIds.add(id);
    const index = indexStart + rowIndex;
    let parameters: Record<string, unknown> | null = null;
    if (raw.parameters !== undefined) {
      if (!isObject(raw.parameters)) throw new Error(`${path}.parameters must be a JSON object.`);
      validateJsonValue(raw.parameters, `${path}.parameters`);
      parameters = cloneJson(raw.parameters);
    }
    const state = raw.state === undefined ? "not-submitted" : raw.state;
    if (!ROW_STATES.includes(state as ClusterRowState)) throw new Error(`${path}.state must be one of not-submitted, pending, running, succeeded, failed, cancelled, unknown.`);
    let exitCode: number | null = null;
    if (raw.exitCode !== undefined && raw.exitCode !== null) {
      if (typeof raw.exitCode !== "number" || !Number.isInteger(raw.exitCode)) throw new Error(`${path}.exitCode must be an integer or null.`);
      exitCode = raw.exitCode;
    }
    const logPath = optionalString(raw.logPath, `${path}.logPath`, 1000) ?? renderedTemplate(id, index);
    const logs: Array<{ path: string; complete: boolean }> = [];
    if (raw.logs !== undefined) {
      if (!Array.isArray(raw.logs) || raw.logs.length > 200) throw new Error(`${path}.logs must be an array of up to 200 entries.`);
      const seenLogPaths = new Set<string>();
      for (let logIndex = 0; logIndex < raw.logs.length; logIndex++) {
        const rawLog = raw.logs[logIndex];
        const logPathField = `${path}.logs[${logIndex}]`;
        if (!isObject(rawLog)) throw new Error(`${logPathField} must be an object.`);
        const logFile = nonEmpty(rawLog.path, `${logPathField}.path`, 1000);
        if (seenLogPaths.has(logFile)) throw new Error(`Duplicate log path "${logFile}" in ${path}.logs.`);
        seenLogPaths.add(logFile);
        if (rawLog.complete !== undefined && typeof rawLog.complete !== "boolean") throw new Error(`${logPathField}.complete must be a boolean.`);
        logs.push({ path: logFile, complete: rawLog.complete === true });
      }
    }
    let checkpoint: ParsedCheckpoint | null = null;
    if (raw.checkpoint !== undefined && raw.checkpoint !== null) {
      if (!isObject(raw.checkpoint)) throw new Error(`${path}.checkpoint must be an object or null.`);
      const cp = raw.checkpoint;
      const checksum = nonEmpty(cp.checksum, `${path}.checkpoint.checksum`, 128);
      if (!HEX64.test(checksum)) throw new Error(`${path}.checkpoint.checksum must be a 64-character hexadecimal SHA-256 checksum.`);
      checkpoint = {
        path: nonEmpty(cp.path, `${path}.checkpoint.path`, 1000),
        checksum,
        meshRevision: nonEmpty(cp.meshRevision, `${path}.checkpoint.meshRevision`, 300),
        solverRevision: nonEmpty(cp.solverRevision, `${path}.checkpoint.solverRevision`, 300),
        rowId: optionalString(cp.rowId, `${path}.checkpoint.rowId`, 200),
      };
    }
    rows.push({ id, index, parameters, state: state as ClusterRowState, exitCode, logPath, logs, checkpoint });
  }

  const indexEnd = indexStart + rows.length - 1;
  const arrayRange = maxConcurrent !== null ? `${indexStart}-${indexEnd}%${maxConcurrent}` : `${indexStart}-${indexEnd}`;
  const arraySpec = scheduler === "slurm" ? `--array=${arrayRange}` : `-J ${arrayRange}`;
  const directiveLines: string[] = [];
  if (scheduler === "slurm") {
    directiveLines.push(`#SBATCH --job-name=${campaignId}`);
    directiveLines.push(`#SBATCH ${arraySpec}`);
    directiveLines.push(`#SBATCH --cpus-per-task=${cpus}`);
    if (memoryMb !== null) directiveLines.push(`#SBATCH --mem=${memoryMb}M`);
    directiveLines.push(`#SBATCH --time=${resources.walltime}`);
    if (partition !== null) directiveLines.push(`#SBATCH --partition=${partition}`);
    if (account !== null) directiveLines.push(`#SBATCH --account=${account}`);
  } else {
    directiveLines.push(`#PBS -N ${campaignId}`);
    directiveLines.push(`#PBS ${arraySpec}`);
    directiveLines.push(`#PBS -l select=1:ncpus=${cpus}${memoryMb !== null ? `:mem=${memoryMb}mb` : ""}`);
    directiveLines.push(`#PBS -l walltime=${resources.walltime}`);
    if (partition !== null) directiveLines.push(`#PBS -q ${partition}`);
    if (account !== null) directiveLines.push(`#PBS -A ${account}`);
  }
  const scriptPreview = [
    "#!/bin/bash",
    ...directiveLines,
    `# Per-row log path template: ${logPathTemplate}`,
    `# Campaign: ${campaignId} (${rows.length} row(s), indices ${indexStart}-${indexEnd})`,
    "# Exact row mapping is in preview.rows; submission requires confirmation and is not performed by this planner.",
  ].join("\n") + "\n";

  const checkpointChecks: ClusterArrayReport["checkpointChecks"] = [];
  const rowReports: ClusterArrayReport["rows"] = [];
  const restartRows: ClusterArrayReport["restartPlan"]["restartRows"] = [];
  const checkpointRefusals: ClusterArrayReport["restartPlan"]["checkpointRefusals"] = [];
  for (const row of rows) {
    let mismatchReasons: string[] = [];
    if (row.checkpoint) {
      if (row.checkpoint.rowId !== null && row.checkpoint.rowId !== row.id) {
        mismatchReasons.push(`Checkpoint belongs to row "${row.checkpoint.rowId}", not "${row.id}".`);
      }
      if (row.checkpoint.meshRevision !== environment.meshRevision) {
        mismatchReasons.push(`Checkpoint meshRevision "${row.checkpoint.meshRevision}" does not match required "${environment.meshRevision}".`);
      }
      if (row.checkpoint.solverRevision !== environment.solverRevision) {
        mismatchReasons.push(`Checkpoint solverRevision "${row.checkpoint.solverRevision}" does not match required "${environment.solverRevision}".`);
      }
      const compatible = mismatchReasons.length === 0;
      checkpointChecks.push({
        rowId: row.id, index: row.index, checkpointPath: row.checkpoint.path, checksum: row.checkpoint.checksum,
        compatible, reasons: [...mismatchReasons],
      });
      if (!compatible) {
        checkpointRefusals.push({
          rowId: row.id, index: row.index, checkpointPath: row.checkpoint.path, checksum: row.checkpoint.checksum,
          reasons: [...mismatchReasons],
        });
      }
    }
    const checkpointCompatible = row.checkpoint ? mismatchReasons.length === 0 : null;
    let restartAction: ClusterArrayReport["rows"][number]["restart"]["action"] = "none";
    let fromCheckpoint = false;
    let restartReasons: string[] = [];
    if (row.state === "failed") {
      if (row.checkpoint === null) {
        restartAction = "restart-fresh";
        restartReasons = [];
      } else if (checkpointCompatible === true) {
        restartAction = "restart-from-checkpoint";
        fromCheckpoint = true;
        restartReasons = [];
      } else {
        restartAction = "checkpoint-refused-restart-fresh";
        fromCheckpoint = false;
        restartReasons = [...mismatchReasons];
      }
    } else {
      restartAction = "none";
      restartReasons = [`Only failed rows are restarted; row state is "${row.state}".`];
    }
    const expectedLogEntry = row.logs.find(log => log.path === row.logPath) ?? null;
    const expectedLog = {
      path: row.logPath,
      found: expectedLogEntry !== null,
      complete: expectedLogEntry?.complete === true,
    };
    const restart = { action: restartAction, fromCheckpoint, checkpointCompatible, reasons: restartReasons };
    rowReports.push({
      rowId: row.id, index: row.index, parameters: row.parameters, state: row.state, exitCode: row.exitCode,
      logPath: row.logPath, logs: row.logs, expectedLog, checkpoint: row.checkpoint, restart,
    });
    if (restartAction !== "none") {
      restartRows.push({
        rowId: row.id, index: row.index, action: restartAction, fromCheckpoint,
        checkpointPath: row.checkpoint?.path ?? null, checkpointChecksum: row.checkpoint?.checksum ?? null,
        checkpointCompatible, reasons: [...restartReasons],
      });
    }
  }

  const failedRowIds = rows.filter(row => row.state === "failed").map(row => row.id);
  const skippedNonFailedRowIds = rows.filter(row => row.state !== "failed").map(row => row.id);
  const restartPlan: ClusterArrayReport["restartPlan"] = {
    environment,
    onlyFailedRowsRestarted: true,
    failedRowIds,
    restartRowIds: restartRows.map(row => row.rowId),
    restartRows,
    refusedCheckpointRowIds: restartRows.filter(row => row.action === "checkpoint-refused-restart-fresh").map(row => row.rowId),
    checkpointRefusals,
    skippedNonFailedRowIds,
    note: "Only failed rows are proposed for restart; compatible checkpoints restart from the recorded checkpoint, missing checkpoints restart fresh, and incompatible checkpoints are refused (the failed row restarts fresh without them). Nothing is submitted or restarted by this planner.",
  };

  const counts: Record<ClusterRowState, number> = {
    "not-submitted": 0, pending: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0, unknown: 0,
  };
  for (const row of rows) counts[row.state]++;
  const observedCount = rows.length - counts["not-submitted"];
  const unobservedIndices = rows.filter(row => row.state === "not-submitted").map(row => row.index);
  const partialObservation = observedCount > 0 && unobservedIndices.length > 0;

  let reconciliation: ClusterArrayReport["reconciliation"] = null;
  if (submissionInput !== null) {
    const { responseLost, arrayJobId } = submissionInput;
    const status: NonNullable<ClusterArrayReport["reconciliation"]>["status"] = responseLost
      ? (observedCount === 0 ? "submission-unknown" : unobservedIndices.length > 0 ? "partially-completed" : "all-observed")
      : (observedCount === 0 ? "not-submitted" : unobservedIndices.length > 0 ? "partially-observed" : "all-observed");
    const duplicateSubmissionRisk = responseLost || (partialObservation && observedCount > 0 && observedCount < rows.length && rows.some(row => row.state === "not-submitted"));
    const doNotResubmitWholeArray = responseLost || partialObservation;
    const partialCompletion = (counts.succeeded + counts.failed > 0)
      && (counts["not-submitted"] + counts.pending + counts.running > 0);
    const rowDispositions: NonNullable<ClusterArrayReport["reconciliation"]>["rowDispositions"] = rows.map(row => {
      let disposition: "completed" | "failed" | "active" | "cancelled" | "unknown" | "not-submitted";
      let action: "none" | "wait" | "restart-row" | "query-scheduler" | "review-unknown";
      if (row.state === "succeeded") { disposition = "completed"; action = "none"; }
      else if (row.state === "failed") { disposition = "failed"; action = "restart-row"; }
      else if (row.state === "running" || row.state === "pending") { disposition = "active"; action = "wait"; }
      else if (row.state === "cancelled") { disposition = "cancelled"; action = "none"; }
      else if (row.state === "unknown") { disposition = "unknown"; action = "review-unknown"; }
      else {
        disposition = "not-submitted";
        action = responseLost ? "query-scheduler" : "none";
      }
      return { index: row.index, rowId: row.id, state: row.state, disposition, action };
    });
    const queryHints: string[] = [];
    if (scheduler === "slurm") {
      queryHints.push(`squeue --name=${campaignId} -o "%i %T %j"`);
      queryHints.push(`sacct -n -X --name=${campaignId} -o JobID,State,ExitCode,NodeList${arrayJobId !== null ? `; sacct -n -X -j ${arrayJobId} -o JobID,State,ExitCode,NodeList` : ""}`);
    } else {
      queryHints.push(`qstat -f -J ${campaignId}[] -o job_state,exit_status`);
      queryHints.push(`qstat -f ${campaignId}[] -o job_state,exit_status${arrayJobId !== null ? `; qstat -f ${arrayJobId}[]` : ""}`);
    }
    reconciliation = {
      responseLost, arrayJobId, arrayJobName: campaignId, status, counts,
      observedCount, unobservedIndices, partialObservation, partialCompletion,
      duplicateSubmissionRisk, doNotResubmitWholeArray, rowDispositions, queryHints,
    };
  }

  const blockers: string[] = [];
  if (reconciliation?.responseLost) {
    blockers.push(`Submission response for campaign "${campaignId}" was lost (arrayJobId unknown): do not resubmit the whole array; query the scheduler with the recorded hints before any retry.`);
  }
  if (reconciliation?.partialObservation && !reconciliation.responseLost) {
    blockers.push(`Campaign "${campaignId}" has partially observed rows (${observedCount}/${rows.length} observed): reconcile outstanding indices before deciding whether to submit or restart anything.`);
  }
  let status: ClusterArrayReport["status"];
  if (submissionInput?.responseLost || reconciliation?.status === "partially-completed" || reconciliation?.status === "partially-observed" || rows.some(row => row.state === "unknown")) {
    status = "reconciliation-required";
  } else if (failedRowIds.length > 0) {
    status = "restart-ready";
  } else if (rows.every(row => row.state === "succeeded" || row.state === "cancelled")) {
    status = "complete";
  } else if (rows.some(row => row.state === "pending" || row.state === "running")) {
    status = "active";
  } else {
    status = "preview-ready";
  }

  const preview: ClusterArrayReport["preview"] = {
    requiresConfirmation: true, submitted: false, scheduler, campaignId, arraySpec, directiveLines,
    resourceRequest: resources,
    rows: rows.map(row => ({
      index: row.index, rowId: row.id, parameters: row.parameters, logPath: row.logPath, state: row.state,
      restartAction: rowReports.find(report => report.rowId === row.id)!.restart.action,
    })),
  };

  const findings: string[] = [];
  findings.push(`Cluster array ${scheduler.toUpperCase()} campaign "${campaignId}": ${rows.length} row(s), indices ${indexStart}-${indexEnd}, array spec ${arraySpec}, cpus ${cpus}${memoryMb !== null ? `, memory ${memoryMb}MB` : ""}, walltime ${resources.walltime}, maxConcurrent ${maxConcurrent ?? "unlimited"}; status ${status}; failed rows [${failedRowIds.join(", ") || "none"}], restart rows [${restartRows.map(row => `${row.rowId}:${row.action}`).join(", ") || "none"}], refused checkpoints [${restartPlan.refusedCheckpointRowIds.join(", ") || "none"}].`);
  for (const line of directiveLines) findings.push(`Directive: ${line}`);
  for (const row of rowReports) {
    findings.push(`Row "${row.rowId}" index ${row.index}: state ${row.state}${row.exitCode !== null ? ` exitCode ${row.exitCode}` : ""}, parameters ${row.parameters ? JSON.stringify(row.parameters) : "none"}, logPath "${row.logPath}" (expected log found=${row.expectedLog.found}, complete=${row.expectedLog.complete}), checkpoint ${row.checkpoint ? `"${row.checkpoint.path}" checksum ${row.checkpoint.checksum} mesh=${row.checkpoint.meshRevision} solver=${row.checkpoint.solverRevision}` : "none"}, restart ${row.restart.action}${row.restart.reasons.length > 0 ? ` (${row.restart.reasons.join(" ")})` : ""}.`);
  }
  for (const check of checkpointChecks) {
    findings.push(`Checkpoint check row "${check.rowId}" index ${check.index} path "${check.checkpointPath}" checksum ${check.checksum}: compatible=${check.compatible}${check.reasons.length > 0 ? `; reasons: ${check.reasons.join(" ")}` : ""}.`);
  }
  for (const refusal of checkpointRefusals) {
    findings.push(`Checkpoint refused for row "${refusal.rowId}": ${refusal.reasons.join(" ")} The failed row may restart fresh without using this checkpoint.`);
  }
  if (reconciliation) {
    findings.push(`Reconciliation (${reconciliation.status}): responseLost=${reconciliation.responseLost}, arrayJobId=${reconciliation.arrayJobId ?? "unknown"}, counts not-submitted ${reconciliation.counts["not-submitted"]}, pending ${reconciliation.counts.pending}, running ${reconciliation.counts.running}, succeeded ${reconciliation.counts.succeeded}, failed ${reconciliation.counts.failed}, cancelled ${reconciliation.counts.cancelled}, unknown ${reconciliation.counts.unknown}; observed ${observedCount}/${rows.length}, unobserved indices [${reconciliation.unobservedIndices.join(", ") || "none"}], partialObservation=${reconciliation.partialObservation}, partialCompletion=${reconciliation.partialCompletion}, duplicateSubmissionRisk=${reconciliation.duplicateSubmissionRisk}, doNotResubmitWholeArray=${reconciliation.doNotResubmitWholeArray}.`);
    for (const disposition of reconciliation.rowDispositions) findings.push(`Reconciliation row "${disposition.rowId}" index ${disposition.index}: state ${disposition.state}, disposition ${disposition.disposition}, action ${disposition.action}.`);
    for (const hint of reconciliation.queryHints) findings.push(`Scheduler query hint: ${hint}`);
  } else {
    findings.push("No submission reconciliation was requested (submission omitted); the preview covers exact rows, logs, resources and directives without any scheduler query.");
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Preview only: exact rows, resource request, directives and restart plan require confirmation before submission; nothing was submitted, queried, restarted or written (requiresReview=true, applied=false, submitted=false, executionAllowed=false).");

  return {
    version: 1,
    campaign: { scheduler, campaignId, rowCount: rows.length, indexStart, indexEnd, maxConcurrent },
    environment, resources, arrayRequest: { scheduler, arraySpec, directiveLines, scriptPreview, logPathTemplate },
    rows: rowReports, logPlan: rows.map(row => ({ rowId: row.id, index: row.index, logPath: row.logPath })),
    checkpointChecks, restartPlan, reconciliation, preview, status, blockers,
    requiresReview: true, applied: false, submitted: false, executionAllowed: false,
    findings,
    formula: `Rows are ordered as supplied and mapped to consecutive array indices indexStart..indexStart+rowCount-1 (indexStart default 0); row i gets index = indexStart + i (unique row ids matching ^[A-Za-z0-9][A-Za-z0-9._-]*$). The scheduler array spec is SLURM "--array=<start>-<end>[%<maxConcurrent>]" or PBS "-J <start>-<end>[%<maxConcurrent>]", and directiveLines are generated from process resources {cpus, memoryMb?, walltimeSeconds -> HH:MM:SS, partition?, account?} plus logPathTemplate (default "logs/{campaign}/{row}-{index}.log", {campaign},{row},{index} placeholders replaced per row; row.logPath overrides). Per-row log status checks whether row.logs contains an entry with path == row.logPath and marks complete only if complete=true. Checkpoint compatibility checks a row checkpoint against environment: optional checkpoint.rowId must equal row.id, checkpoint.meshRevision must equal environment.meshRevision and checkpoint.solverRevision must equal environment.solverRevision; any mismatch yields incompatible + reasons and a refusal entry. Restart policy: only rows with state "failed" receive a restart action: no checkpoint => restart-fresh; compatible checkpoint => restart-from-checkpoint; incompatible checkpoint => checkpoint-refused-restart-fresh (checkpoint never used); every non-failed row gets action none with a skipped reason. Submission reconciliation runs only when submission is supplied: counts rows by state, observedCount = rows with state != not-submitted, unobservedIndices = indices of not-submitted rows, partialObservation = observedCount>0 and unobservedIndices nonempty; status is submission-unknown (responseLost, observed 0), partially-completed (responseLost, observed + unobserved), partially-observed (not lost, observed + unobserved), all-observed (observed all), or not-submitted (observed 0, not lost); responseLost requires arrayJobId null/omitted; duplicateSubmissionRisk=true when responseLost or partial observation mix (never resubmit the whole array), doNotResubmitWholeArray=responseLost || partialObservation; row dispositions map succeeded->completed/none, failed->failed/restart-row, pending/running->active/wait, cancelled->cancelled/none, unknown->unknown/review-unknown, not-submitted->not-submitted/query-scheduler; scheduler query hints are generated for the scheduler. Blockers are emitted for lost responses and partial observations without a lost response. Top status: reconciliation-required when responseLost or reconciliation status partially-completed/partially-observed or any row unknown; else restart-ready when failed rows exist; else complete when every row is succeeded/cancelled; else active when pending/running rows exist; else preview-ready. Preview exposes exact rows (index,rowId,parameters,logPath,state,restartAction), resourceRequest, arraySpec and directives with submitted=false and requiresConfirmation=true. Nothing is submitted, queried or restarted.`,
    assumptions: [
      "Scheduler, campaign id, ordered rows with optional JSON parameters/state/exitCode/logPath/logs/checkpoint, indexStart, maxConcurrent, logPathTemplate, resources, environment revisions and optional submission record are explicit caller-supplied values; the tool invokes no sbatch/qsub/squeue/sacct/qstat/scontrol, reads/writes no logs or checkpoints, hashes nothing and submits nothing.",
      "Row order defines array index mapping consecutively from indexStart; no row skipping/dense remapping is inferred. maxConcurrent is rendered as the scheduler percentage form (%N) for either SLURM --array or PBS -J; actual scheduler support/semantics for PBS concurrency limits and variable expansion are assumed to match the target cluster.",
      "Per-row log paths come from logPathTemplate placeholder substitution ({campaign},{row},{index}) or row.logPath override; observed logs are declarative entries in row.logs and path existence/completeness is not verified on disk. Expected log found/complete only checks exact path equality against supplied row.logs.",
      "Checkpoint checksums are validated as 64-hex strings syntactically only; no checkpoint file is read, hashed or compared. Mesh and solver compatibility is exact string equality against environment.meshRevision/solverRevision plus optional checkpoint.rowId == row.id; revision strings are opaque and no compatibility relation beyond equality is inferred.",
      "Restart planning is deterministic over row.state: only rows explicitly marked failed are restarted; successful/pending/running/cancelled/unknown/not-submitted rows are never included. Incompatible checkpoints are refused and never passed to a restart, but a failed row with an incompatible checkpoint still receives a fresh restart fallback; if fresh restart is unwanted, do not schedule that row.",
      "Reconciliation states, exit codes, logs and submission responseLost/arrayJobId are snapshots as declared by the caller; responseLost=true forbids an arrayJobId because the lost response carried none. Duplicate-submission risk is inferred conservatively: do not resubmit the whole array when a response was lost or observation is partial; query hints are illustrative command lines for the scheduler and are not executed.",
      "Resource values are rendered into directives as given (walltimeSeconds -> HH:MM:SS, memoryMb -> MB); partition/account are optional strings. Preview/submission confirmation is not performed by this tool; all restart and reconciliation actions are advisory plan output.",
    ],
    exclusions: [
      "No scheduler submission, job query, cancellation, job-id inference, array resubmission, log coordination or distributed locking is performed; there is no duplicate-submission prevention mechanism other than explicit preview/blockers and caller discipline.",
      "No log file reading/aggregation, checkpoint decoding/integrity verification, mesh/solver revision computation, restart execution, file transfer or per-row environment setup is performed; row states/exit codes/checkpoints/logs are taken as supplied records.",
      "No scheduler-specific full directive semantics (dependencies, qos, reservations, exclusive nodes, array throttling variants, PBS job arrays requiring scheduler configuration, heterogeneous jobs, mail options) are generated or validated beyond the documented basic directives.",
      "Partial-array reconciliation does not automatically decide which unobserved rows to query/restart or submit missing rows; it reports dispositions, blockers, duplicate risk and query hints, and restart only considers rows explicitly marked failed.",
      "No workflow orchestration/retry loop, campaign-wide concurrency accounting across arrays, checkpoint retention/cleanup, resource-budget enforcement or billing is implemented; maxConcurrent is only rendered into the scheduler array spec.",
    ],
  };
}

export function clusterArraysTool(): AppTool {
  return {
    name: "app__plan_cluster_arrays",
    description:
      "Read-only cluster array and restart-checkpoint planner over explicit campaign rows and scheduler observations. Maps ordered rows to SLURM/PBS array indices with per-row log paths; previews exact rows, resource request, array spec and script directives before submission; reconciles partially completed arrays after a lost submission response (blocking whole-array resubmission and providing scheduler query hints); restarts only failed rows; and checks checkpoint checksums plus mesh/solver/row compatibility, refusing incompatible checkpoints. Never submits, queries the scheduler, reads logs/checkpoints or restarts anything.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["scheduler", "campaignId", "rows", "resources", "environment"],
      properties: {
        scheduler: { type: "string", enum: ["slurm", "pbs"] },
        campaignId: { type: "string", minLength: 1 },
        rows: {
          type: "array", minItems: 1, maxItems: 10000,
          items: {
            type: "object", additionalProperties: false, required: ["id"],
            properties: {
              id: { type: "string", minLength: 1 }, parameters: { type: "object" },
              state: { type: "string", enum: ["not-submitted", "pending", "running", "succeeded", "failed", "cancelled", "unknown"] },
              exitCode: { type: ["integer", "null"] }, logPath: { type: "string", minLength: 1 },
              logs: {
                type: "array", maxItems: 200,
                items: { type: "object", additionalProperties: false, required: ["path"], properties: { path: { type: "string", minLength: 1 }, complete: { type: "boolean" } } },
              },
              checkpoint: {
                type: ["object", "null"], additionalProperties: false, required: ["path", "checksum", "meshRevision", "solverRevision"],
                properties: {
                  path: { type: "string", minLength: 1 }, checksum: { type: "string", minLength: 64, maxLength: 64 },
                  meshRevision: { type: "string", minLength: 1 }, solverRevision: { type: "string", minLength: 1 }, rowId: { type: "string", minLength: 1 },
                },
              },
            },
          },
        },
        indexStart: { type: "integer", minimum: 0 },
        maxConcurrent: { type: "integer", minimum: 1 },
        logPathTemplate: { type: "string", minLength: 1 },
        resources: {
          type: "object", additionalProperties: false, required: ["cpus", "walltimeSeconds"],
          properties: {
            cpus: { type: "integer", minimum: 1 }, memoryMb: { type: "integer", minimum: 1 },
            walltimeSeconds: { type: "integer", minimum: 1 }, partition: { type: "string", minLength: 1 }, account: { type: "string", minLength: 1 },
          },
        },
        environment: {
          type: "object", additionalProperties: false, required: ["meshRevision", "solverRevision"],
          properties: { meshRevision: { type: "string", minLength: 1 }, solverRevision: { type: "string", minLength: 1 } },
        },
        submission: {
          type: "object", additionalProperties: false,
          properties: { arrayJobId: { type: ["string", "null"] }, responseLost: { type: "boolean" } },
        },
      },
    },
    invoke: async (args) => evaluateClusterArrays(args as unknown as ClusterArrayOptions),
  };
}
