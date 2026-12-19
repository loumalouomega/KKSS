/**
 * Live SLURM/PBS scheduler verification audit over explicit cluster records
 * (pure, Electron-free; no scheduler command, ssh connection, submission,
 * polling, cancellation, download or checkpoint is executed).
 *
 * Checks a native live cluster solve submitted via sbatch/qsub with queued
 * and running state mappings, succeeded terminal state/receipt, downloaded
 * outputs with verified SHA-256 checksums, and a cancelled solve with the
 * cancel marker written before scancel/qdel so run.sh records cancelled; any
 * unrecognised scheduler state spelling must map to uncertain, be recorded and
 * never trigger an automatic retry. Nothing is submitted, polled or cancelled.
 */
import type { AppTool } from "../chat/appTools";

export type SchedulerName = "slurm" | "pbs";
export type SchedulerRunnerKind = "native" | "stand-in" | "mocked";
export type SchedulerRawSource = "squeue" | "sacct" | "qstat";
export type SchedulerMappedState = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "uncertain";

const SCHEDULERS: SchedulerName[] = ["slurm", "pbs"];
const RUNNER_KINDS: SchedulerRunnerKind[] = ["native", "stand-in", "mocked"];
const STATE_SOURCES: SchedulerRawSource[] = ["squeue", "sacct", "qstat"];
const MAPPED_STATES: SchedulerMappedState[] = ["queued", "running", "succeeded", "failed", "cancelled", "uncertain"];
const SHA256_HEX = /^[0-9a-f]{64}$/i;

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const integer = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`${path} must be an integer.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const parseTimestamp = (value: unknown, path: string): string => {
  const text = nonEmpty(value, path, 100);
  if (Number.isNaN(Date.parse(text))) throw new Error(`${path} must be an ISO-8601 timestamp.`);
  return text;
};
function parseSha256(value: unknown, path: string): string {
  const text = nonEmpty(value, path, 80).toLowerCase();
  if (!SHA256_HEX.test(text)) throw new Error(`${path} must be a 64-character hexadecimal SHA-256 digest.`);
  return text;
}

interface ParsedEvent { at: string; source: SchedulerRawSource; rawState: string; observedMapping: SchedulerMappedState; autoRetry: boolean; }
interface ParsedSubmission { at: string; command: "sbatch" | "qsub"; jobId: string; accepted: boolean; }

function expectedMapping(scheduler: SchedulerName, raw: string): { mapping: SchedulerMappedState; recognized: boolean; reason: string } {
  const key = raw.trim().toUpperCase();
  if (scheduler === "slurm") {
    const queued = ["PD", "PENDING", "CF", "CONFIGURING"];
    const running = ["R", "RUNNING", "CG", "COMPLETING"];
    const succeeded = ["COMPLETED"];
    const failed = ["FAILED", "TIMEOUT", "OUT_OF_MEMORY", "NODE_FAIL", "PREEMPTED", "BOOT_FAIL", "DEADLINE"];
    const cancelled = ["CANCELLED", "CA", "CANCELLED+"];
    if (queued.includes(key)) return { mapping: "queued", recognized: true, reason: "Known SLURM queued state." };
    if (running.includes(key)) return { mapping: "running", recognized: true, reason: "Known SLURM running state." };
    if (succeeded.includes(key)) return { mapping: "succeeded", recognized: true, reason: "Known SLURM completed state." };
    if (failed.includes(key)) return { mapping: "failed", recognized: true, reason: "Known SLURM failed state." };
    if (cancelled.includes(key)) return { mapping: "cancelled", recognized: true, reason: "Known SLURM cancelled state." };
    return { mapping: "uncertain", recognized: false, reason: `Unrecognized SLURM state spelling "${raw}".` };
  }
  const queued = ["Q", "H", "W", "T"];
  const running = ["R", "E", "B"];
  if (queued.includes(key)) return { mapping: "queued", recognized: true, reason: "Known PBS queued state." };
  if (running.includes(key)) return { mapping: "running", recognized: true, reason: "Known PBS running state." };
  if (key === "C") return { mapping: "cancelled", recognized: true, reason: "Known PBS cancelled state." };
  const finished = key.match(/^F:(-?\d+)$/);
  if (finished) {
    return Number(finished[1]) === 0
      ? { mapping: "succeeded", recognized: true, reason: "PBS finished state with exit code 0." }
      : { mapping: "failed", recognized: true, reason: `PBS finished state with non-zero exit code ${finished[1]}.` };
  }
  if (key === "F") return { mapping: "uncertain", recognized: false, reason: 'PBS state "F" has no exit-code suffix; map to uncertain rather than guessing success or failure.' };
  return { mapping: "uncertain", recognized: false, reason: `Unrecognized PBS state spelling "${raw}".` };
}

function parseStateEvents(value: unknown, path: string): ParsedEvent[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 1000) throw new Error(`${path} must be an array of 1 to 1000 state events.`);
  return value.map((raw, index) => {
    const eventPath = `${path}[${index}]`;
    if (!isObject(raw)) throw new Error(`${eventPath} must be an object.`);
    if (!STATE_SOURCES.includes(raw.source as SchedulerRawSource)) throw new Error(`${eventPath}.source must be squeue, sacct or qstat.`);
    if (!MAPPED_STATES.includes(raw.observedMapping as SchedulerMappedState)) throw new Error(`${eventPath}.observedMapping must be queued, running, succeeded, failed, cancelled or uncertain.`);
    return {
      at: parseTimestamp(raw.at, `${eventPath}.at`),
      source: raw.source as SchedulerRawSource,
      rawState: nonEmpty(raw.rawState, `${eventPath}.rawState`, 200),
      observedMapping: raw.observedMapping as SchedulerMappedState,
      autoRetry: raw.autoRetry === undefined ? false : boolean(raw.autoRetry, `${eventPath}.autoRetry`),
    };
  });
}
function parseSubmission(value: unknown, path: string): ParsedSubmission {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  if (value.command !== "sbatch" && value.command !== "qsub") throw new Error(`${path}.command must be sbatch or qsub.`);
  return {
    at: parseTimestamp(value.at, `${path}.at`), command: value.command,
    jobId: nonEmpty(value.jobId, `${path}.jobId`, 200), accepted: boolean(value.accepted, `${path}.accepted`),
  };
}

export interface SchedulerVerificationOptions {
  scheduler: SchedulerName;
  cluster: {
    host: string;
    runnerKind: SchedulerRunnerKind;
    live: boolean;
    settings?: { partition?: string | null; account?: string | null; walltime?: string | null; extraDirectives?: string[] };
  };
  solve: {
    id?: string;
    submission: { at: string; command: "sbatch" | "qsub"; jobId: string; accepted: boolean };
    states: Array<{ at: string; source: SchedulerRawSource; rawState: string; observedMapping: SchedulerMappedState; autoRetry?: boolean }>;
    outputs: Array<{ path: string; expectedSha256: string; actualSha256: string; verified: boolean }>;
    finalReceipt: { status: "succeeded" | "failed" | "cancelled" | "uncertain"; exitCode: number | null };
  };
  cancellation: {
    id?: string;
    submission: { at: string; command: "sbatch" | "qsub"; jobId: string; accepted: boolean };
    states: Array<{ at: string; source: SchedulerRawSource; rawState: string; observedMapping: SchedulerMappedState; autoRetry?: boolean }>;
    cancellationCommand: "scancel" | "qdel";
    markerWrittenBeforeSignal: boolean;
    markerObservedByScript: boolean;
    scriptTrapRecordedCancelled: boolean;
    finalReceiptStatus: "cancelled" | "succeeded" | "failed" | "uncertain";
  };
}

export function evaluateSchedulerVerification(options: SchedulerVerificationOptions): Record<string, unknown> {
  if (!isObject(options)) throw new Error("Scheduler verification arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (!SCHEDULERS.includes(opts.scheduler as SchedulerName)) throw new Error("scheduler must be slurm or pbs.");
  const scheduler = opts.scheduler as SchedulerName;
  const expectedSubmit = scheduler === "slurm" ? "sbatch" : "qsub";
  const expectedCancel = scheduler === "slurm" ? "scancel" : "qdel";

  if (!isObject(opts.cluster)) throw new Error("cluster must be an object.");
  const clusterRaw = opts.cluster;
  if (!RUNNER_KINDS.includes(clusterRaw.runnerKind as SchedulerRunnerKind)) throw new Error("cluster.runnerKind must be native, stand-in or mocked.");
  const settingsRaw = clusterRaw.settings === undefined ? {} : clusterRaw.settings;
  if (!isObject(settingsRaw)) throw new Error("cluster.settings must be an object.");
  const extraDirectives = settingsRaw.extraDirectives === undefined ? [] : settingsRaw.extraDirectives;
  if (!Array.isArray(extraDirectives) || extraDirectives.length > 100) throw new Error("cluster.settings.extraDirectives must be an array of up to 100 strings.");
  const settings = {
    partition: optionalString(settingsRaw.partition, "cluster.settings.partition", 300),
    account: optionalString(settingsRaw.account, "cluster.settings.account", 300),
    walltime: optionalString(settingsRaw.walltime, "cluster.settings.walltime", 100),
    extraDirectives: extraDirectives.map((item, index) => nonEmpty(item, `cluster.settings.extraDirectives[${index}]`, 300)),
  };
  const clusterIssues: string[] = [];
  if (clusterRaw.runnerKind !== "native") clusterIssues.push(`Cluster runner kind is "${clusterRaw.runnerKind}", not native.`);
  if (!boolean(clusterRaw.live, "cluster.live")) clusterIssues.push("Cluster solve is not marked live.");
  const cluster = {
    host: nonEmpty(clusterRaw.host, "cluster.host", 300), runnerKind: clusterRaw.runnerKind as SchedulerRunnerKind,
    live: clusterRaw.live as boolean, settings, accepted: clusterIssues.length === 0, issues: clusterIssues,
  };

  const parseOutputs = (value: unknown, path: string): { records: Array<Record<string, unknown>>; issues: string[] } => {
    if (!Array.isArray(value) || value.length > 1000) throw new Error(`${path} must be an array of up to 1000 entries.`);
    const issues: string[] = [];
    const records = value.map((raw, index) => {
      const itemPath = `${path}[${index}]`;
      if (!isObject(raw)) throw new Error(`${itemPath} must be an object.`);
      const filePath = nonEmpty(raw.path, `${itemPath}.path`, 1000);
      const expectedSha256 = parseSha256(raw.expectedSha256, `${itemPath}.expectedSha256`);
      const actualSha256 = parseSha256(raw.actualSha256, `${itemPath}.actualSha256`);
      const verified = boolean(raw.verified, `${itemPath}.verified`);
      const match = expectedSha256 === actualSha256;
      const itemIssues: string[] = [];
      if (!match) itemIssues.push(`Output "${filePath}" checksum mismatch: expected ${expectedSha256}, actual ${actualSha256}.`);
      if (!verified) itemIssues.push(`Output "${filePath}" download was not checksum-verified.`);
      issues.push(...itemIssues);
      return { path: filePath, expectedSha256, actualSha256, match, verified, passed: itemIssues.length === 0, issues: itemIssues };
    });
    if (records.length === 0) issues.push("No downloaded outputs were recorded for checksum verification.");
    return { records, issues };
  };

  interface UnrecognizedState {
    scenario: "solve" | "cancellation"; at: string; source: SchedulerRawSource; rawState: string;
    observedMapping: SchedulerMappedState; autoRetry: boolean;
    handling: "invalid-mapping" | "unsafe-auto-retry" | "recorded-uncertain"; reason: string;
  }
  const analyzeStateEvents = (events: ParsedEvent[], scenario: "solve" | "cancellation") => {
    const issues: string[] = [];
    const unrecognized: UnrecognizedState[] = [];
    const analyzed = events.map(event => {
      const expected = expectedMapping(scheduler, event.rawState);
      const eventIssues: string[] = [];
      if (expected.recognized) {
        if (event.observedMapping !== expected.mapping) {
          eventIssues.push(`State spelling "${event.rawState}" (source ${event.source}, at ${event.at}) maps to "${event.observedMapping}" but expected "${expected.mapping}".`);
        }
      } else {
        const handling: UnrecognizedState["handling"] = event.observedMapping !== "uncertain" ? "invalid-mapping" : event.autoRetry ? "unsafe-auto-retry" : "recorded-uncertain";
        unrecognized.push({
          scenario, at: event.at, source: event.source, rawState: event.rawState,
          observedMapping: event.observedMapping, autoRetry: event.autoRetry, handling, reason: expected.reason,
        });
        if (event.observedMapping !== "uncertain") {
          eventIssues.push(`Unrecognized state spelling "${event.rawState}" (source ${event.source}, at ${event.at}) must map to uncertain, never "${event.observedMapping}".`);
        }
      }
      if (event.observedMapping === "uncertain" && event.autoRetry) {
        eventIssues.push(`Uncertain state at ${event.at} (raw "${event.rawState}") triggered an automatic retry; uncertain jobs must never be retried automatically.`);
      }
      issues.push(...eventIssues);
      return {
        at: event.at, source: event.source, rawState: event.rawState, observedMapping: event.observedMapping,
        expectedMapping: expected.mapping, recognized: expected.recognized, autoRetry: event.autoRetry,
        issues: eventIssues,
      };
    });
    return {
      events: analyzed,
      hasQueued: analyzed.some(event => event.observedMapping === "queued"),
      hasRunning: analyzed.some(event => event.observedMapping === "running"),
      finalMapping: analyzed.length > 0 ? analyzed[analyzed.length - 1].observedMapping : null,
      unrecognized, issues,
    };
  };

  const parseSubmissionChecks = (submission: ParsedSubmission, issues: string[]): void => {
    if (submission.command !== expectedSubmit) issues.push(`Submission command "${submission.command}" is not "${expectedSubmit}" for ${scheduler}.`);
    if (!submission.accepted) issues.push("Submission was not accepted.");
  };

  // Solve trace.
  if (!isObject(opts.solve)) throw new Error("solve must be an object.");
  const solveRaw = opts.solve;
  const solveId = optionalString(solveRaw.id, "solve.id", 200) ?? "solve";
  if (!isObject(solveRaw.finalReceipt)) throw new Error("solve.finalReceipt must be an object.");
  const receiptRaw = solveRaw.finalReceipt;
  if (!["succeeded", "failed", "cancelled", "uncertain"].includes(receiptRaw.status as string)) throw new Error("solve.finalReceipt.status must be succeeded, failed, cancelled or uncertain.");
  const receiptExitCode = receiptRaw.exitCode === null ? null : integer(receiptRaw.exitCode, "solve.finalReceipt.exitCode");
  const solveSubmission = parseSubmission(solveRaw.submission, "solve.submission");
  const solveStates = parseStateEvents(solveRaw.states, "solve.states");
  const solveOutputs = parseOutputs(solveRaw.outputs, "solve.outputs");
  const solveStateAnalysis = analyzeStateEvents(solveStates, "solve");
  const solveIssues: string[] = [];
  const submissionIssues: string[] = [];
  parseSubmissionChecks(solveSubmission, submissionIssues);
  if (!solveStateAnalysis.hasQueued) solveStateAnalysis.issues.push("Solve trace has no queued state event.");
  if (!solveStateAnalysis.hasRunning) solveStateAnalysis.issues.push("Solve trace has no running state event.");
  if (solveStateAnalysis.finalMapping !== "succeeded") solveStateAnalysis.issues.push(`Final mapped state for solve is "${solveStateAnalysis.finalMapping}", not "succeeded".`);
  const receiptIssues: string[] = [];
  if (receiptRaw.status !== "succeeded") receiptIssues.push(`Solve final receipt status is "${receiptRaw.status}", not succeeded.`);
  if (receiptExitCode !== 0) receiptIssues.push(`Solve final receipt exitCode is ${receiptExitCode === null ? "missing" : receiptExitCode}, not 0.`);
  solveIssues.push(...submissionIssues, ...solveStateAnalysis.issues, ...receiptIssues, ...solveOutputs.issues);
  const solveReport = {
    id: solveId, submission: { ...solveSubmission, commandMatches: solveSubmission.command === expectedSubmit, passed: submissionIssues.length === 0, issues: submissionIssues },
    states: solveStateAnalysis.events, queuedSeen: solveStateAnalysis.hasQueued, runningSeen: solveStateAnalysis.hasRunning,
    finalMapping: solveStateAnalysis.finalMapping, finalReceipt: { status: receiptRaw.status, exitCode: receiptExitCode, passed: receiptIssues.length === 0, issues: receiptIssues },
    outputs: { records: solveOutputs.records, count: solveOutputs.records.length, passedCount: solveOutputs.records.filter(record => record.passed === true).length, passed: solveOutputs.issues.length === 0, issues: solveOutputs.issues },
    unrecognizedStates: solveStateAnalysis.unrecognized, issues: solveIssues, passed: solveIssues.length === 0,
  };

  // Cancellation trace.
  if (!isObject(opts.cancellation)) throw new Error("cancellation must be an object.");
  const cancelRaw = opts.cancellation;
  const cancelId = optionalString(cancelRaw.id, "cancellation.id", 200) ?? "cancellation";
  const cancelSubmission = parseSubmission(cancelRaw.submission, "cancellation.submission");
  const cancelStates = parseStateEvents(cancelRaw.states, "cancellation.states");
  if (cancelRaw.cancellationCommand !== "scancel" && cancelRaw.cancellationCommand !== "qdel") throw new Error("cancellation.cancellationCommand must be scancel or qdel.");
  if (!["cancelled", "succeeded", "failed", "uncertain"].includes(cancelRaw.finalReceiptStatus as string)) throw new Error("cancellation.finalReceiptStatus must be cancelled, succeeded, failed or uncertain.");
  const cancelStateAnalysis = analyzeStateEvents(cancelStates, "cancellation");
  const cancelIssues: string[] = [];
  const cancelSubmissionIssues: string[] = [];
  parseSubmissionChecks(cancelSubmission, cancelSubmissionIssues);
  const cancelCommandIssues: string[] = [];
  if (cancelRaw.cancellationCommand !== expectedCancel) cancelCommandIssues.push(`Cancellation command "${cancelRaw.cancellationCommand}" is not "${expectedCancel}" for ${scheduler}.`);
  const markerWrittenBeforeSignal = boolean(cancelRaw.markerWrittenBeforeSignal, "cancellation.markerWrittenBeforeSignal");
  const markerObservedByScript = boolean(cancelRaw.markerObservedByScript, "cancellation.markerObservedByScript");
  const scriptTrapRecordedCancelled = boolean(cancelRaw.scriptTrapRecordedCancelled, "cancellation.scriptTrapRecordedCancelled");
  const markerIssues: string[] = [];
  if (!markerWrittenBeforeSignal) markerIssues.push("Cancellation marker was not written before scancel/qdel; run.sh could record a failed state instead of cancelled.");
  if (!markerObservedByScript) markerIssues.push("run.sh did not observe the cancellation marker.");
  if (!scriptTrapRecordedCancelled) markerIssues.push("run.sh trap did not record cancelled.");
  if (cancelStateAnalysis.finalMapping !== "cancelled") cancelStateAnalysis.issues.push(`Final mapped state for cancellation is "${cancelStateAnalysis.finalMapping}", not "cancelled".`);
  if (!cancelStateAnalysis.hasQueued && !cancelStateAnalysis.hasRunning) cancelStateAnalysis.issues.push("Cancellation trace has no queued or running state event.");
  const cancelReceiptIssues: string[] = [];
  if (cancelRaw.finalReceiptStatus !== "cancelled") cancelReceiptIssues.push(`Cancellation final receipt status is "${cancelRaw.finalReceiptStatus}", not cancelled.`);
  cancelIssues.push(...cancelSubmissionIssues, ...cancelStateAnalysis.issues, ...cancelCommandIssues, ...markerIssues, ...cancelReceiptIssues);
  const cancellationReport = {
    id: cancelId, submission: { ...cancelSubmission, commandMatches: cancelSubmission.command === expectedSubmit, passed: cancelSubmissionIssues.length === 0, issues: cancelSubmissionIssues },
    states: cancelStateAnalysis.events, queuedSeen: cancelStateAnalysis.hasQueued, runningSeen: cancelStateAnalysis.hasRunning,
    finalMapping: cancelStateAnalysis.finalMapping, cancellationCommand: cancelRaw.cancellationCommand,
    commandMatches: cancelRaw.cancellationCommand === expectedCancel,
    markerWrittenBeforeSignal, markerObservedByScript, scriptTrapRecordedCancelled,
    finalReceiptStatus: cancelRaw.finalReceiptStatus,
    issues: cancelIssues, passed: cancelIssues.length === 0,
  };

  const unrecognizedStates: UnrecognizedState[] = [
    ...solveStateAnalysis.unrecognized,
    ...cancelStateAnalysis.unrecognized,
  ];
  const blockers: string[] = [];
  for (const issue of clusterIssues) blockers.push(`Cluster: ${issue}`);
  for (const issue of solveIssues) blockers.push(`Solve: ${issue}`);
  for (const issue of cancelIssues) blockers.push(`Cancellation: ${issue}`);
  const summary = {
    scheduler, clusterAccepted: cluster.accepted, solvePassed: solveReport.passed, cancellationPassed: cancellationReport.passed,
    unrecognizedStateCount: unrecognizedStates.length, blockersCount: blockers.length,
  };
  const status = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Scheduler verification audit (${scheduler}) on cluster "${cluster.host}" (${cluster.runnerKind} live=${cluster.live}, settings partition=${settings.partition ?? "default"}, account=${settings.account ?? "default"}, walltime=${settings.walltime ?? "default"}, extra directives ${settings.extraDirectives.length}): cluster accepted=${cluster.accepted}, solve passed=${solveReport.passed} (${solveReport.states.length} state event(s), ${solveReport.outputs.count} output(s)), cancellation passed=${cancellationReport.passed} (${cancellationReport.states.length} state event(s)), unrecognized states recorded=${unrecognizedStates.length}, blockers ${blockers.length}, status ${status}.`);
  findings.push(`Solve "${solveReport.id}" submission ${solveReport.submission.command} job ${solveReport.submission.jobId} at ${solveReport.submission.at} accepted=${solveReport.submission.accepted} (commandMatches=${solveReport.submission.commandMatches}); states [${solveReport.states.map((event: any) => `${event.rawState}->${event.observedMapping}`).join(", ")}]; final receipt ${solveReport.finalReceipt.status} exitCode=${solveReport.finalReceipt.exitCode ?? "missing"}; outputs ${solveReport.outputs.passedCount}/${solveReport.outputs.count} verified.`);
  for (const output of solveReport.outputs.records as any[]) findings.push(`Output "${output.path}": expected ${output.expectedSha256}, actual ${output.actualSha256}, match=${output.match}, verified=${output.verified}, passed=${output.passed}.${output.issues.length > 0 ? ` Issues: ${output.issues.join(" ")}` : ""}`);
  findings.push(`Cancellation "${cancellationReport.id}" submission ${cancellationReport.submission.command} job ${cancellationReport.submission.jobId} at ${cancellationReport.submission.at} accepted=${cancellationReport.submission.accepted} (commandMatches=${cancellationReport.submission.commandMatches}); command ${cancellationReport.cancellationCommand} (matches=${cancellationReport.commandMatches}), markerBeforeSignal=${markerWrittenBeforeSignal}, markerObserved=${markerObservedByScript}, trapRecordedCancelled=${scriptTrapRecordedCancelled}; states [${cancellationReport.states.map((event: any) => `${event.rawState}->${event.observedMapping}`).join(", ")}]; final receipt ${cancellationReport.finalReceiptStatus}.`);
  for (const state of unrecognizedStates) findings.push(`Unrecognized state recorded (${state.scenario}): raw "${state.rawState}" source ${state.source} at ${state.at} observed "${state.observedMapping}" autoRetry=${state.autoRetry} handling=${state.handling} — ${state.reason}`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no sbatch/qsub/scancel/qdel/squeue/sacct/qstat, ssh connection, job submission, polling, cancel marker/signal, output download, checksum tool or cluster scheduler ran; all states, receipts, checksums and cancellation observations are supplied records (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, scheduler, cluster, solve: solveReport, cancellation: cancellationReport, unrecognizedStates, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `scheduler is slurm or pbs. Expected submission command is sbatch (slurm) or qsub (pbs); expected cancellation command is scancel (slurm) or qdel (pbs). cluster {host, runnerKind native|stand-in|mocked, live, optional settings partition/account/walltime/extraDirectives} must be native and live. State spellings map case-insensitively: SLURM queued [PD,PENDING,CF,CONFIGURING], running [R,RUNNING,CG,COMPLETING], succeeded [COMPLETED], failed [FAILED,TIMEOUT,OUT_OF_MEMORY,NODE_FAIL,PREEMPTED,BOOT_FAIL,DEADLINE], cancelled [CANCELLED,CA,CANCELLED+]; PBS queued [Q,H,W,T], running [R,E,B], cancelled [C], F:0 succeeded, F:<nonzero integer> failed; PBS plain F and any other spelling are unrecognized and expect uncertain. For each state event at/source/rawState/observedMapping/autoRetry: a recognized spelling mapped differently is an issue; an unrecognized spelling is always recorded in unrecognizedStates with scenario/at/source/rawState/observedMapping/autoRetry/handling (recorded-uncertain if uncertain, unsafe-auto-retry if autoRetry, invalid-mapping otherwise), must map to uncertain and never to another state, and an observed uncertain state with autoRetry=true is an issue (uncertain jobs must never retry automatically). solve requires accepted expected submission command, state events with at least one observed queued and one running mapping and final mapping succeeded, downloaded outputs (at least one) each with 64-hex SHA-256 expected/actual equality and verified=true, and finalReceipt status succeeded with integer exitCode 0. cancellation requires accepted expected submission command, at least one observed queued or running state and final mapping cancelled, expected cancellation command, markerWrittenBeforeSignal=true, markerObservedByScript=true, scriptTrapRecordedCancelled=true and finalReceiptStatus cancelled. Cluster, solve and cancellation issues each become blockers prefixed accordingly; status verified only when blockers is empty. While unrecognized states are recorded in the report, they are not blockers on their own when mapped to uncertain without autoRetry. Nothing is submitted, polled, cancelled or downloaded.`,
    assumptions: [
      "Scheduler type, cluster host/runner kind/live flag/settings, solve and cancellation submission records, state events with raw spellings and observed mappings, output expected/actual SHA-256 checksums with verified flags and final receipt records are explicit caller-supplied snapshots; the tool contacts no cluster, runs no scheduler binary, ssh command, state query or download and starts no solve.",
      "Cluster acceptance requires a native runner kind and live flag; stand-in/mocked records are reported as gaps, matching the existing stand-in tests that are not live-cluster evidence. Host and settings fields are echoed and not used to connect or validate partitions/accounts/walltimes/extra directives.",
      "State mapping tables are a fixed documented subset for SLURM and PBS. Raw spellings are trimmed and uppercased only for comparison; any unrecognized spelling always expects mapping uncertain, is recorded in unrecognizedStates, and must not be mapped to queued/running/succeeded/failed/cancelled or auto-retried. PBS plain 'F' is deliberately unrecognized because it lacks an exit-code suffix. The audit does not run scheduler adapters or verify behavior of live scripts beyond the supplied mapping.",
      "Solve success requires accepted submission command (sbatch/qsub), queued and running states observed before the final succeeded mapping, final receipt status succeeded with exit code 0, at least one downloaded output and every supplied output having matching expected/actual SHA-256 and verified=true. Checksum strings are validated as 64-hex and compared as text; lengths/bytes and process identity beyond the supplied receipt are not verified.",
      "Cancellation requires the expected scancel/qdel command, markerWrittenBeforeSignal=true, markerObservedByScript=true, scriptTrapRecordedCancelled=true, final receipt status cancelled and a state trace with a queued or running event ending in cancelled. The audit does not write the marker, signal a process or prove timing beyond these declarations.",
      "recorded state timestamps are validated as ISO-8601 strings and kept in input order; no monotonic ordering, elapsed duration, scheduler query sequence or actual state transitions are simulated beyond presence of queued/running and final mappings.",
      "Unrecognized state observations mapped to uncertain without autoRetry are recorded as informational entries and do not by themselves add blockers; an invalid mapping or automatic retry on uncertainty, plus missing stages, receipt/output/cancellation issues and non-native/offline cluster evidence, adds blockers and sets status gaps.",
    ],
    exclusions: [
      "No sbatch/qsub/scancel/qdel/squeue/sacct/qstat execution, ssh connection, host provisioning, partition/account/walltime discovery, job submission, active polling, state mapping runtime, cancel marker write, signal delivery, trap execution, output download, SHA-256 hashing tool or cluster scheduler API call occurs; all records are supplied.",
      "No scheduler daemon discovery, scheduler version check, shared-filesystem mount, MPI/thread environment setup, configuration file parse or queue-state transition proof is performed; only declared settings/states are checked against the fixed mapping table.",
      "No solver convergence verdict is inferred from job success/exit code 0; the audit confirms only that the recorded solve trace reached succeeded with outputs marked checksum-verified by declaration.",
      "No cancellation signal semantics, process-tree cleanup, marker race timing, trap exit behavior or retry/idempotency backend is simulated beyond declared booleans and receipt statuses.",
      "No unlisted scheduler state spelling is guessed: unknown spellings are always recorded and require uncertain, and only the explicit SLURM/PBS mapping subsets above are recognized.",
    ],
  };
}

export function schedulerVerificationTool(): AppTool {
  return {
    name: "app__run_scheduler_verification_audit",
    description:
      "Read-only audit of live SLURM/PBS scheduler verification records. Checks a native live cluster solve (expected sbatch/qsub submission, queued/running state mappings, succeeded final state/receipt, checksum-verified downloaded outputs), a cancelled solve (expected scancel/qdel with marker written before signal, trap recorded cancelled and final cancelled receipt), and records every unrecognized state spelling requiring uncertain mapping without automatic retry. Never contacts a cluster, submits, polls, cancels, downloads or executes scheduler commands.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["scheduler", "cluster", "solve", "cancellation"],
      properties: {
        scheduler: { type: "string", enum: ["slurm", "pbs"] },
        cluster: {
          type: "object", additionalProperties: false, required: ["host", "runnerKind", "live"],
          properties: {
            host: { type: "string", minLength: 1 }, runnerKind: { type: "string", enum: ["native", "stand-in", "mocked"] },
            live: { type: "boolean" },
            settings: {
              type: "object", additionalProperties: false,
              properties: {
                partition: { type: ["string", "null"], minLength: 1 }, account: { type: ["string", "null"], minLength: 1 },
                walltime: { type: ["string", "null"], minLength: 1 },
                extraDirectives: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
              },
            },
          },
        },
        solve: {
          type: "object", additionalProperties: false, required: ["submission", "states", "outputs", "finalReceipt"],
          properties: {
            id: { type: "string", minLength: 1 },
            submission: {
              type: "object", additionalProperties: false, required: ["at", "command", "jobId", "accepted"],
              properties: { at: { type: "string", minLength: 1 }, command: { type: "string", enum: ["sbatch", "qsub"] }, jobId: { type: "string", minLength: 1 }, accepted: { type: "boolean" } },
            },
            states: {
              type: "array", minItems: 1, maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["at", "source", "rawState", "observedMapping"],
                properties: {
                  at: { type: "string", minLength: 1 }, source: { type: "string", enum: ["squeue", "sacct", "qstat"] },
                  rawState: { type: "string", minLength: 1 }, observedMapping: { type: "string", enum: ["queued", "running", "succeeded", "failed", "cancelled", "uncertain"] },
                  autoRetry: { type: "boolean" },
                },
              },
            },
            outputs: {
              type: "array", maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["path", "expectedSha256", "actualSha256", "verified"],
                properties: {
                  path: { type: "string", minLength: 1 }, expectedSha256: { type: "string", minLength: 1 },
                  actualSha256: { type: "string", minLength: 1 }, verified: { type: "boolean" },
                },
              },
            },
            finalReceipt: {
              type: "object", additionalProperties: false, required: ["status", "exitCode"],
              properties: { status: { type: "string", enum: ["succeeded", "failed", "cancelled", "uncertain"] }, exitCode: { type: ["integer", "null"] } },
            },
          },
        },
        cancellation: {
          type: "object", additionalProperties: false, required: ["submission", "states", "cancellationCommand", "markerWrittenBeforeSignal", "markerObservedByScript", "scriptTrapRecordedCancelled", "finalReceiptStatus"],
          properties: {
            id: { type: "string", minLength: 1 },
            submission: {
              type: "object", additionalProperties: false, required: ["at", "command", "jobId", "accepted"],
              properties: { at: { type: "string", minLength: 1 }, command: { type: "string", enum: ["sbatch", "qsub"] }, jobId: { type: "string", minLength: 1 }, accepted: { type: "boolean" } },
            },
            states: {
              type: "array", minItems: 1, maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["at", "source", "rawState", "observedMapping"],
                properties: {
                  at: { type: "string", minLength: 1 }, source: { type: "string", enum: ["squeue", "sacct", "qstat"] },
                  rawState: { type: "string", minLength: 1 }, observedMapping: { type: "string", enum: ["queued", "running", "succeeded", "failed", "cancelled", "uncertain"] },
                  autoRetry: { type: "boolean" },
                },
              },
            },
            cancellationCommand: { type: "string", enum: ["scancel", "qdel"] },
            markerWrittenBeforeSignal: { type: "boolean" }, markerObservedByScript: { type: "boolean" },
            scriptTrapRecordedCancelled: { type: "boolean" },
            finalReceiptStatus: { type: "string", enum: ["cancelled", "succeeded", "failed", "uncertain"] },
          },
        },
      },
    },
    invoke: async (args) => evaluateSchedulerVerification(args as unknown as SchedulerVerificationOptions),
  };
}
