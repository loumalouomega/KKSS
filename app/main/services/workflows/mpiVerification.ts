/**
 * Live MPI verification audit over explicit runner records (pure, Electron-free;
 * no mpirun/mpiexec/srun, solver, host, rank or network is started).
 *
 * Checks an MPI-enabled environment probe (KratosMultiphysics.mpi, Trilinos,
 * Metis) and native live runs for each required rank count (default 2 and 4) on
 * the published tutorial case: parallel_type "MPI", succeeded receipt with the
 * requested effective rank count, comparison against the threaded baseline,
 * partition cells per rank with >10% imbalance reporting and at-most-four
 * weighted re-partition attempts, plus a real partially-dead rank test that
 * must read uncertain and an explicit single-node-only multi-node scope
 * decision. Nothing is launched and no multi-node launcher is implemented.
 */
import type { AppTool } from "../chat/appTools";

export type MpiRunnerKind = "native" | "stand-in" | "mocked";
export type MpiLauncher = "mpirun" | "mpiexec" | "srun";
export type MpiReceiptStatus = "succeeded" | "failed" | "cancelled";
export type MpiPartialReceiptStatus = "succeeded" | "failed" | "cancelled" | "uncertain";

const RUNNER_KINDS: MpiRunnerKind[] = ["native", "stand-in", "mocked"];
const LAUNCHERS: MpiLauncher[] = ["mpirun", "mpiexec", "srun"];
const RECEIPT_STATUSES: MpiReceiptStatus[] = ["succeeded", "failed", "cancelled"];
const PARTIAL_RECEIPT_STATUSES: MpiPartialReceiptStatus[] = ["succeeded", "failed", "cancelled", "uncertain"];
const REQUIRED_MODULES = ["KratosMultiphysics.mpi", "TrilinosApplication", "MetisApplication"];
const IMBALANCE_THRESHOLD = 1.10;
const MAX_WEIGHTED_ATTEMPTS = 4;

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
const finiteNumber = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} must be a finite number.`);
  return value;
};
const nonNegativeNumber = (value: unknown, path: string): number => {
  const number = finiteNumber(value, path);
  if (number < 0) throw new Error(`${path} must be non-negative.`);
  return number;
};
const positiveInteger = (value: unknown, path: string, minimum = 1): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum) throw new Error(`${path} must be an integer >= ${minimum}.`);
  return value;
};
const nonNegativeInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`${path} must be a non-negative integer.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

interface ParsedTolerance { absolute: number; relativePercent: number; }
interface ParsedPartition { cellsPerRank: number[]; weightedRepartition: { attempts: number; cellsPerRank: number[] } | null; }

function parseTolerance(value: unknown, path: string): ParsedTolerance {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  if (value.absolute === undefined && value.relativePercent === undefined) throw new Error(`${path} requires absolute and/or relativePercent.`);
  return {
    absolute: value.absolute === undefined ? 0 : nonNegativeNumber(value.absolute, `${path}.absolute`),
    relativePercent: value.relativePercent === undefined ? 0 : nonNegativeNumber(value.relativePercent, `${path}.relativePercent`),
  };
}
function parseCells(value: unknown, path: string): number[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 100000) throw new Error(`${path} must be an array of 2 to 100000 non-negative integers.`);
  return value.map((item, index) => nonNegativeInteger(item, `${path}[${index}]`));
}
function partitionMetrics(values: number[]): { totalCells: number; meanCells: number | null; maxCells: number | null; imbalance: number | null } {
  const totalCells = values.reduce((sum, value) => sum + value, 0);
  if (values.length === 0 || totalCells <= 0) return { totalCells, meanCells: null, maxCells: null, imbalance: null };
  const maxCells = Math.max(...values);
  const meanCells = totalCells / values.length;
  return { totalCells, meanCells, maxCells, imbalance: maxCells / meanCells };
}

export interface MpiVerificationOptions {
  environment: { mpiAvailable: boolean; modules: string[] };
  tutorialCaseId: string;
  requiredRankCounts?: number[];
  runs: Array<{
    id: string;
    tutorialCaseId: string;
    ranks: number;
    runnerKind: MpiRunnerKind;
    live: boolean;
    host: string;
    launcher: MpiLauncher;
    problemDataParallelType: string;
    receipt: { status: MpiReceiptStatus; effectiveRanks: number };
    comparison: {
      quantity: string;
      threadedBaseline: { value: number; unit: string };
      mpi: { value: number | null; unit: string };
      tolerance: { absolute?: number; relativePercent?: number };
    };
    partition: { cellsPerRank: number[]; weightedRepartition?: { attempts: number; cellsPerRank: number[] } | null };
  }>;
  partialRank: {
    id: string;
    ranks: number;
    runnerKind: MpiRunnerKind;
    live: boolean;
    host: string;
    launcher: MpiLauncher;
    killedRank: number;
    receipt: { status: MpiPartialReceiptStatus; effectiveRanks: number };
  };
  multiNode: { scope: "single-node-only"; singleNodeVerified: boolean; reason: string };
}

export function evaluateMpiVerification(options: MpiVerificationOptions): Record<string, unknown> {
  if (!isObject(options)) throw new Error("MPI verification arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;

  if (!isObject(opts.environment)) throw new Error("environment must be an object.");
  const environmentRaw = opts.environment;
  const mpiAvailable = boolean(environmentRaw.mpiAvailable, "environment.mpiAvailable");
  if (!Array.isArray(environmentRaw.modules) || environmentRaw.modules.length > 100) throw new Error("environment.modules must be an array of up to 100 strings.");
  const modules = environmentRaw.modules.map((item, index) => nonEmpty(item, `environment.modules[${index}]`, 200));
  const missingModules = REQUIRED_MODULES.filter(required => !modules.includes(required));
  const environmentIssues: string[] = [];
  if (!mpiAvailable) environmentIssues.push("EnvironmentReport.mpi is false; an MPI-enabled Kratos probe is required.");
  if (missingModules.length > 0) environmentIssues.push(`Missing MPI module(s): ${missingModules.join(", ")}.`);

  const tutorialCaseId = nonEmpty(opts.tutorialCaseId, "tutorialCaseId", 200);
  let requiredRankCounts = [2, 4];
  if (opts.requiredRankCounts !== undefined) {
    if (!Array.isArray(opts.requiredRankCounts) || opts.requiredRankCounts.length < 1 || opts.requiredRankCounts.length > 20) throw new Error("requiredRankCounts must be an array of 1 to 20 rank counts.");
    const seen = new Set<number>();
    requiredRankCounts = opts.requiredRankCounts.map((item, index) => {
      const count = positiveInteger(item, `requiredRankCounts[${index}]`, 2);
      if (seen.has(count)) throw new Error(`Duplicate required rank count ${count}.`);
      seen.add(count);
      return count;
    });
  }

  if (!Array.isArray(opts.runs) || opts.runs.length > 100) throw new Error("runs must be an array of up to 100 entries.");
  const runIds = new Set<string>();
  const parsedRuns = opts.runs.map((raw, index) => {
    const path = `runs[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (runIds.has(id)) throw new Error(`Duplicate MPI run id "${id}".`);
    runIds.add(id);
    const runTutorialCaseId = nonEmpty(raw.tutorialCaseId, `${path}.tutorialCaseId`, 200);
    const ranks = positiveInteger(raw.ranks, `${path}.ranks`, 2);
    if (!RUNNER_KINDS.includes(raw.runnerKind as MpiRunnerKind)) throw new Error(`${path}.runnerKind must be native, stand-in or mocked.`);
    if (!LAUNCHERS.includes(raw.launcher as MpiLauncher)) throw new Error(`${path}.launcher must be mpirun, mpiexec or srun.`);
    if (!isObject(raw.receipt)) throw new Error(`${path}.receipt must be an object.`);
    if (!RECEIPT_STATUSES.includes(raw.receipt.status as MpiReceiptStatus)) throw new Error(`${path}.receipt.status must be succeeded, failed or cancelled.`);
    if (!isObject(raw.comparison)) throw new Error(`${path}.comparison must be an object.`);
    const comp = raw.comparison;
    if (!isObject(comp.threadedBaseline)) throw new Error(`${path}.comparison.threadedBaseline must be an object.`);
    if (!isObject(comp.mpi)) throw new Error(`${path}.comparison.mpi must be an object.`);
    const tolerance = parseTolerance(comp.tolerance, `${path}.comparison.tolerance`);
    if (!isObject(raw.partition)) throw new Error(`${path}.partition must be an object.`);
    const partition: ParsedPartition = {
      cellsPerRank: parseCells(raw.partition.cellsPerRank, `${path}.partition.cellsPerRank`),
      weightedRepartition: null,
    };
    if (raw.partition.weightedRepartition !== undefined && raw.partition.weightedRepartition !== null) {
      if (!isObject(raw.partition.weightedRepartition)) throw new Error(`${path}.partition.weightedRepartition must be an object or null.`);
      partition.weightedRepartition = {
        attempts: positiveInteger(raw.partition.weightedRepartition.attempts, `${path}.partition.weightedRepartition.attempts`),
        cellsPerRank: parseCells(raw.partition.weightedRepartition.cellsPerRank, `${path}.partition.weightedRepartition.cellsPerRank`),
      };
    }
    return {
      id, tutorialCaseId: runTutorialCaseId, ranks,
      runnerKind: raw.runnerKind as MpiRunnerKind, live: boolean(raw.live, `${path}.live`),
      host: nonEmpty(raw.host, `${path}.host`, 300), launcher: raw.launcher as MpiLauncher,
      problemDataParallelType: nonEmpty(raw.problemDataParallelType, `${path}.problemDataParallelType`, 100),
      receipt: { status: raw.receipt.status as MpiReceiptStatus, effectiveRanks: nonNegativeInteger(raw.receipt.effectiveRanks, `${path}.receipt.effectiveRanks`) },
      comparison: {
        quantity: nonEmpty(comp.quantity, `${path}.comparison.quantity`, 300),
        threadedBaseline: { value: finiteNumber((comp.threadedBaseline as Record<string, unknown>).value, `${path}.comparison.threadedBaseline.value`), unit: nonEmpty((comp.threadedBaseline as Record<string, unknown>).unit, `${path}.comparison.threadedBaseline.unit`, 100) },
        mpi: { value: comp.mpi.value === null ? null : finiteNumber(comp.mpi.value, `${path}.comparison.mpi.value`), unit: nonEmpty(comp.mpi.unit, `${path}.comparison.mpi.unit`, 100) },
        tolerance,
      },
      partition,
    };
  });

  if (!isObject(opts.partialRank)) throw new Error("partialRank must be an object.");
  const pr = opts.partialRank;
  const prRanks = positiveInteger(pr.ranks, "partialRank.ranks", 2);
  if (!RUNNER_KINDS.includes(pr.runnerKind as MpiRunnerKind)) throw new Error("partialRank.runnerKind must be native, stand-in or mocked.");
  if (!LAUNCHERS.includes(pr.launcher as MpiLauncher)) throw new Error("partialRank.launcher must be mpirun, mpiexec or srun.");
  const killedRank = positiveInteger(pr.killedRank, "partialRank.killedRank");
  if (killedRank > prRanks) throw new Error("partialRank.killedRank must be between 1 and partialRank.ranks.");
  if (!isObject(pr.receipt)) throw new Error("partialRank.receipt must be an object.");
  if (!PARTIAL_RECEIPT_STATUSES.includes(pr.receipt.status as MpiPartialReceiptStatus)) throw new Error("partialRank.receipt.status must be succeeded, failed, cancelled or uncertain.");
  const parsedPartial = {
    id: nonEmpty(pr.id, "partialRank.id", 200), ranks: prRanks, runnerKind: pr.runnerKind as MpiRunnerKind,
    live: boolean(pr.live, "partialRank.live"), host: nonEmpty(pr.host, "partialRank.host", 300),
    launcher: pr.launcher as MpiLauncher, killedRank,
    receipt: { status: pr.receipt.status as MpiPartialReceiptStatus, effectiveRanks: nonNegativeInteger(pr.receipt.effectiveRanks, "partialRank.receipt.effectiveRanks") },
  };

  if (!isObject(opts.multiNode)) throw new Error("multiNode must be an object.");
  if (opts.multiNode.scope !== "single-node-only") throw new Error('multiNode.scope must be "single-node-only".');
  const multiNodeInput = {
    scope: "single-node-only" as const,
    singleNodeVerified: boolean(opts.multiNode.singleNodeVerified, "multiNode.singleNodeVerified"),
    reason: nonEmpty(opts.multiNode.reason, "multiNode.reason", 500),
  };

  const blockers: string[] = [];
  const environment = {
    mpiAvailable, modules, requiredModules: REQUIRED_MODULES.slice(), missingModules,
    accepted: environmentIssues.length === 0, issues: environmentIssues,
  };
  for (const issue of environmentIssues) blockers.push(`Environment: ${issue}`);

  const runReports = parsedRuns.map(run => {
    const issues: string[] = [];
    if (run.tutorialCaseId !== tutorialCaseId) issues.push(`Run targets tutorial case "${run.tutorialCaseId}", not required case "${tutorialCaseId}".`);
    if (run.runnerKind !== "native") issues.push(`Runner kind is "${run.runnerKind}", not a live native runner.`);
    if (!run.live) issues.push("Run is not marked live.");
    const parallelTypeMpi = run.problemDataParallelType === "MPI";
    if (!parallelTypeMpi) issues.push(`ProjectParameters problem_data.parallel_type is "${run.problemDataParallelType}", not "MPI".`);
    const receiptIssues: string[] = [];
    if (run.receipt.status !== "succeeded") receiptIssues.push(`Receipt status is "${run.receipt.status}", not succeeded.`);
    if (run.receipt.effectiveRanks !== run.ranks) receiptIssues.push(`Effective rank count ${run.receipt.effectiveRanks} does not match requested ${run.ranks}.`);
    issues.push(...receiptIssues);

    const comp = run.comparison;
    const compIssues: string[] = [];
    let absoluteDifference: number | null = null;
    let relativePercent: number | null = null;
    let withinTolerance: boolean | null = null;
    let compStatus: "within-tolerance" | "outside-tolerance" | "unavailable" | "unit-mismatch";
    if (comp.threadedBaseline.unit !== comp.mpi.unit) {
      compStatus = "unit-mismatch";
      compIssues.push(`Threaded baseline unit "${comp.threadedBaseline.unit}" differs from MPI unit "${comp.mpi.unit}".`);
    } else if (comp.mpi.value === null) {
      compStatus = "unavailable";
      compIssues.push("MPI result value is missing (null); no comparison was invented.");
    } else {
      absoluteDifference = Math.abs(comp.mpi.value - comp.threadedBaseline.value);
      const scale = Math.max(Math.abs(comp.mpi.value), Math.abs(comp.threadedBaseline.value), 1e-12);
      relativePercent = (absoluteDifference / scale) * 100;
      withinTolerance = absoluteDifference <= comp.tolerance.absolute + (comp.tolerance.relativePercent / 100) * scale;
      compStatus = withinTolerance ? "within-tolerance" : "outside-tolerance";
      if (!withinTolerance) compIssues.push(`MPI value ${comp.mpi.value} differs from threaded baseline ${comp.threadedBaseline.value} by ${absoluteDifference} (${relativePercent}%), outside tolerance.`);
    }
    issues.push(...compIssues);

    const partition = run.partition;
    const partIssues: string[] = [];
    if (partition.cellsPerRank.length !== run.ranks) partIssues.push(`Partition records ${partition.cellsPerRank.length} cells-per-rank entries for ${run.ranks} ranks.`);
    const baseMetrics = partitionMetrics(partition.cellsPerRank);
    if (baseMetrics.imbalance === null) partIssues.push("Partition cells per rank have zero total cells.");
    const aboveTenPercent = baseMetrics.imbalance !== null && baseMetrics.imbalance > IMBALANCE_THRESHOLD;
    let weightedReport: null | Record<string, unknown> = null;
    if (partition.weightedRepartition !== null) {
      const wr = partition.weightedRepartition;
      const wrIssues: string[] = [];
      if (wr.cellsPerRank.length !== run.ranks) wrIssues.push(`Weighted re-partition records ${wr.cellsPerRank.length} entries for ${run.ranks} ranks.`);
      if (wr.attempts > MAX_WEIGHTED_ATTEMPTS) wrIssues.push(`Weighted re-partition attempts ${wr.attempts} exceed maximum ${MAX_WEIGHTED_ATTEMPTS}.`);
      const wrMetrics = partitionMetrics(wr.cellsPerRank);
      if (wrMetrics.imbalance === null) wrIssues.push("Weighted re-partition cells per rank have zero total cells.");
      const reducesImbalance = baseMetrics.imbalance !== null && wrMetrics.imbalance !== null ? wrMetrics.imbalance < baseMetrics.imbalance : null;
      if (reducesImbalance === false) wrIssues.push(`Weighted re-partition imbalance ${wrMetrics.imbalance} does not reduce initial imbalance ${baseMetrics.imbalance}.`);
      const passed = wrIssues.length === 0;
      weightedReport = {
        attempts: wr.attempts, cellsPerRank: wr.cellsPerRank, totalCells: wrMetrics.totalCells,
        meanCells: wrMetrics.meanCells, maxCells: wrMetrics.maxCells, imbalance: wrMetrics.imbalance,
        attemptsAllowed: wr.attempts <= MAX_WEIGHTED_ATTEMPTS, reducesImbalance, passed, issues: wrIssues,
      };
      partIssues.push(...wrIssues);
    }
    const partitionPassed = partIssues.length === 0;
    issues.push(...partIssues);

    for (const issue of issues) blockers.push(`Run "${run.id}": ${issue}`);
    return {
      id: run.id, tutorialCaseId: run.tutorialCaseId, ranks: run.ranks,
      runnerKind: run.runnerKind, live: run.live, host: run.host, launcher: run.launcher,
      problemDataParallelType: run.problemDataParallelType, parallelTypeMpi,
      receipt: { status: run.receipt.status, effectiveRanks: run.receipt.effectiveRanks, ranksMatch: run.receipt.effectiveRanks === run.ranks, issues: receiptIssues },
      comparison: {
        quantity: comp.quantity, threadedBaseline: comp.threadedBaseline, mpi: comp.mpi,
        tolerance: comp.tolerance, absoluteDifference, relativePercent, withinTolerance, status: compStatus, issues: compIssues,
      },
      partition: {
        cellsPerRank: partition.cellsPerRank, totalCells: baseMetrics.totalCells, meanCells: baseMetrics.meanCells,
        maxCells: baseMetrics.maxCells, imbalance: baseMetrics.imbalance, threshold: IMBALANCE_THRESHOLD,
        aboveTenPercent, weightedRepartition: weightedReport, passed: partitionPassed, issues: partIssues,
      },
      issues, passed: issues.length === 0,
    };
  });

  const missingRankCounts = requiredRankCounts.filter(count => !runReports.some(run => run.ranks === count && run.passed));
  for (const count of missingRankCounts) blockers.push(`Required MPI rank count ${count} has no passed native live run.`);

  // Partial-rank test.
  const partialIssues: string[] = [];
  if (parsedPartial.runnerKind !== "native") partialIssues.push(`Partial-rank runner kind is "${parsedPartial.runnerKind}", not native.`);
  if (!parsedPartial.live) partialIssues.push("Partial-rank test is not marked live.");
  if (parsedPartial.receipt.status === "succeeded") partialIssues.push("Partially-dead rank set falsely reports receipt status succeeded.");
  else if (parsedPartial.receipt.status !== "uncertain") partialIssues.push(`Partially-dead rank set receipt status is "${parsedPartial.receipt.status}", not uncertain.`);
  if (parsedPartial.receipt.effectiveRanks >= parsedPartial.ranks) partialIssues.push(`Partially-dead rank set still reports ${parsedPartial.receipt.effectiveRanks} of ${parsedPartial.ranks} ranks effective after killing one rank.`);
  const partialRank = {
    id: parsedPartial.id, ranks: parsedPartial.ranks, runnerKind: parsedPartial.runnerKind, live: parsedPartial.live,
    host: parsedPartial.host, launcher: parsedPartial.launcher, killedRank: parsedPartial.killedRank,
    receipt: parsedPartial.receipt, passed: partialIssues.length === 0, issues: partialIssues,
  };
  for (const issue of partialIssues) blockers.push(`Partial rank: ${issue}`);

  // Multi-node scope decision.
  const multiNodeIssues: string[] = [];
  if (!multiNodeInput.singleNodeVerified) multiNodeIssues.push("Single-node rank verification is not recorded as complete.");
  if (!multiNodeInput.reason) multiNodeIssues.push("Multi-node scope reason is missing.");
  const multiNode = { ...multiNodeInput, passed: multiNodeIssues.length === 0, issues: multiNodeIssues };
  for (const issue of multiNodeIssues) blockers.push(`Multi-node scope: ${issue}`);

  const passedRuns = runReports.filter(run => run.passed).length;
  const summary = {
    requiredRankCounts, runs: runReports.length, passedRuns, failedRuns: runReports.length - passedRuns,
    missingRankCounts, environmentAccepted: environment.accepted, partialRankPassed: partialRank.passed,
    multiNodeScope: multiNodeInput.scope, passed: blockers.length === 0, blockerCount: blockers.length,
  };
  const status = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`MPI verification audit for tutorial case "${tutorialCaseId}": required rank counts [${requiredRankCounts.join(", ")}], ${runReports.length} run(s), ${passedRuns} passed, ${runReports.length - passedRuns} failed, missing rank counts [${missingRankCounts.join(", ")}], environment accepted=${environment.accepted}, partial-rank passed=${partialRank.passed}, multi-node scope ${multiNodeInput.scope}, blockers ${blockers.length}, status ${status}.`);
  findings.push(`Environment: mpiAvailable=${mpiAvailable}, modules [${modules.join(", ")}], required [${REQUIRED_MODULES.join(", ")}], missing [${missingModules.join(", ")}], accepted=${environment.accepted}.`);
  for (const run of runReports) {
    findings.push(`Run "${run.id}" (tutorial "${run.tutorialCaseId}", ranks ${run.ranks}, ${run.runnerKind} live=${run.live}, host "${run.host}", launcher ${run.launcher}): parallel_type "${run.problemDataParallelType}" (MPI=${run.parallelTypeMpi}), receipt ${run.receipt.status} effective ${run.receipt.effectiveRanks}, comparison ${run.comparison.quantity} baseline ${run.comparison.threadedBaseline.value} ${run.comparison.threadedBaseline.unit} vs MPI ${run.comparison.mpi.value ?? "missing"} ${run.comparison.mpi.unit} => ${run.comparison.status}, partition cells [${run.partition.cellsPerRank.join(", ")}] mean ${run.partition.meanCells ?? "n/a"} max ${run.partition.maxCells ?? "n/a"} imbalance ${run.partition.imbalance ?? "n/a"} above10%=${run.partition.aboveTenPercent}${run.partition.weightedRepartition ? `, weighted attempts ${(run.partition.weightedRepartition as Record<string, unknown>).attempts} imbalance ${(run.partition.weightedRepartition as Record<string, unknown>).imbalance}` : ""}, passed=${run.passed}.${run.issues.length > 0 ? ` Issues: ${run.issues.join(" ")}` : ""}`);
  }
  findings.push(`Partial-rank test "${partialRank.id}" (ranks ${partialRank.ranks}, killed rank ${partialRank.killedRank}, ${partialRank.runnerKind} live=${partialRank.live}, host "${partialRank.host}", launcher ${partialRank.launcher}): receipt ${partialRank.receipt.status} effective ${partialRank.receipt.effectiveRanks}, passed=${partialRank.passed}.${partialRank.issues.length > 0 ? ` Issues: ${partialRank.issues.join(" ")}` : ""}`);
  findings.push(`Multi-node scope: ${multiNodeInput.scope}, singleNodeVerified=${multiNodeInput.singleNodeVerified}, reason "${multiNodeInput.reason}", passed=${multiNode.passed}.${multiNode.issues.length > 0 ? ` Issues: ${multiNode.issues.join(" ")}` : ""}`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no MPI launcher, mpirun/mpiexec/srun, solver, host connection, rank process, weighted partition or multi-node launch ran; all runner, receipt, comparison, partition and kill observations are supplied records (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, environment, tutorialCaseId, requiredRankCounts, runs: runReports, missingRankCounts,
    partialRank, multiNode, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `environment.mpiAvailable must be true and environment.modules must include KratosMultiphysics.mpi, TrilinosApplication and MetisApplication. requiredRankCounts defaults to [2,4] (1-20 unique integers >=2). Each run has unique id, tutorialCaseId matching the required case, integer ranks >=2, runnerKind native|stand-in|mocked, live boolean, host, launcher mpirun|mpiexec|srun, problemDataParallelType (must equal "MPI"), receipt {status succeeded|failed|cancelled, effectiveRanks non-negative integer} (status succeeded and effectiveRanks == ranks required), comparison {quantity, threadedBaseline {value finite, unit}, mpi {value finite|null, unit}, tolerance absolute/relativePercent at least one non-negative} and partition {cellsPerRank non-negative integer array 2..100000, optional weightedRepartition {attempts positive integer, cellsPerRank array}}. Comparison: unit strings must match; missing MPI value is unavailable; absoluteDifference = |mpi - baseline|, relativePercent = 100*absoluteDifference/max(|mpi|,|baseline|,1e-12), withinTolerance = absoluteDifference <= absolute + relativePercent/100*scale, status within-tolerance/outside-tolerance/unavailable/unit-mismatch. Partition: mean = sum/len (null when total zero; total zero is an issue), max = max(cells), imbalance = max/mean, threshold 1.10 and aboveTenPercent = imbalance > 1.10; cellsPerRank length must equal ranks. Weighted re-partition may document at most four attempts (attempts >4 issue), length must match ranks, total >0, must reduce initial imbalance (equal or greater is refused) and reports mean/max/imbalance/attemptsAllowed/reducesImbalance/passed. All run issues (case mismatch, non-native runner, not live, non-MPI parallel_type, receipt, comparison, partition) make the run fail and become blockers. Required rank counts need at least one passed run for each count; missing counts are blockers. partialRank requires ranks >=2, killedRank between 1 and ranks, native/live runner, host/launcher, receipt status must be uncertain (succeeded/failed/cancelled are issues) and effectiveRanks < ranks (a killed-rank set still reporting full ranks is refused). multiNode.scope must be "single-node-only" with singleNodeVerified=true and a non-empty reason (the pid-based liveness check covers single-node rank markers only; multi-node launching is out of scope). status is verified only when blockers is empty else gaps. Nothing is launched.`,
    assumptions: [
      "Environment probe, MPI module list, run records (runner kind/live/host/launcher/parallel_type, receipt status/effectiveRanks, threaded-baseline/MPI quantities and tolerances, partition cell counts and weighted re-partition attempts), partial-rank kill observation and single-node scope declaration are explicit caller-supplied values; the tool starts no MPC launcher, solver, host connection, process, partitioner or network activity.",
      "EnvironmentReport.mpi is trusted as a boolean probe declaration; module names must include KratosMultiphysics.mpi, TrilinosApplication and MetisApplication exactly, but no Python import or package installation is performed.",
      "Runner kind 'native' with live=true is required for acceptance; stand-in/mocked runners are reported as gaps, matching the existing stand-in queue tests that are not live MPI evidence. ProblemParameters parallel_type must be exactly 'MPI' string; solver adapters/output behavior are not otherwise inspected.",
      "Threaded-baseline comparison requires equal declared unit strings and compares magnitudes with absolute + relative-percent tolerance using scale max(|mpi|,|baseline|,1e-12); no unit conversion, statistical uncertainty or convergence verdict is inferred — the comparison is numerical agreement with the supplied baseline only.",
      "Partition imbalance is max(cells)/mean(cells) over integer cells per rank; above 10% (imbalance > 1.10) is reported and weightedRepartition is optional evidence of up to four weighted attempts that must reduce the initial imbalance. The audit does not split meshes, compute weights or decide whether the remaining imbalance is worth decomposition cost beyond reporting the measured threshold.",
      "Partial-rank testing relies on a declared killed rank and receipt status/effectiveRanks; a receipt must read uncertain for a partially-dead set, never succeeded/failed/cancelled, and effectiveRanks must be below the requested ranks. No real process is killed or launched.",
      "Multi-node is explicitly scoped as single-node-only: the existing pid-marker liveness check applies to local single-node ranks, and multi-node launching needs a different host-aware launcher outside this audit. The reason and singleNodeVerified declaration are recorded explicitly rather than claiming multi-node coverage.",
    ],
    exclusions: [
      "No mpirun/mpiexec/srun invocation, MPI-enabled Kratos build probe, live solve, rank spawning/killing, host ssh connection, output download/checksum, partition splitting, weighted re-partition trial or multi-node job is executed; all results are supplied declarations.",
      "No ProjectParameters.json file is read or rewritten and no per-problemtype solver/output-process adapter compatibility is tested; parallel_type is checked as a declared string only.",
      "No convergence claim is made from MPIRun receipt status or process exit; the threaded-baseline metric comparison checks only the supplied quantity within tolerance and missing MPI values stay unavailable.",
      "No cell-distribution decomposition, graph partitioner, mesh file read or weighted re-partition cost model is implemented; partition metrics are arithmetic on declared integer arrays and weighted attempts are audited for count/length/reduction only.",
      "No real rank death, partial-start launch signal, scheduler/ssh multi-node orchestration or node-failure liveness test occurs; partial-rank and multi-node fields are audit declarations only.",
    ],
  };
}

export function mpiVerificationTool(): AppTool {
  return {
    name: "app__run_mpi_verification_audit",
    description:
      "Read-only audit of live MPI verification records. Checks the MPI environment probe and modules, required rank-count runs on the published tutorial case (parallel_type MPI, succeeded receipt with matching effectiveRanks, threaded-baseline comparison within tolerance), partition cells-per-rank imbalance with >10% reporting and at-most-four weighted re-partition attempts, a partially-dead rank test that must read uncertain, and an explicit single-node-only multi-node scope decision. Never runs MPI, solves, kills ranks or starts a multi-node job.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["environment", "tutorialCaseId", "runs", "partialRank", "multiNode"],
      properties: {
        environment: {
          type: "object", additionalProperties: false, required: ["mpiAvailable", "modules"],
          properties: { mpiAvailable: { type: "boolean" }, modules: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } } },
        },
        tutorialCaseId: { type: "string", minLength: 1 },
        requiredRankCounts: { type: "array", minItems: 1, maxItems: 20, items: { type: "integer", minimum: 2 } },
        runs: {
          type: "array", maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["id", "tutorialCaseId", "ranks", "runnerKind", "live", "host", "launcher", "problemDataParallelType", "receipt", "comparison", "partition"],
            properties: {
              id: { type: "string", minLength: 1 }, tutorialCaseId: { type: "string", minLength: 1 },
              ranks: { type: "integer", minimum: 2 }, runnerKind: { type: "string", enum: ["native", "stand-in", "mocked"] },
              live: { type: "boolean" }, host: { type: "string", minLength: 1 },
              launcher: { type: "string", enum: ["mpirun", "mpiexec", "srun"] },
              problemDataParallelType: { type: "string", minLength: 1 },
              receipt: {
                type: "object", additionalProperties: false, required: ["status", "effectiveRanks"],
                properties: { status: { type: "string", enum: ["succeeded", "failed", "cancelled"] }, effectiveRanks: { type: "integer", minimum: 0 } },
              },
              comparison: {
                type: "object", additionalProperties: false, required: ["quantity", "threadedBaseline", "mpi", "tolerance"],
                properties: {
                  quantity: { type: "string", minLength: 1 },
                  threadedBaseline: { type: "object", additionalProperties: false, required: ["value", "unit"], properties: { value: { type: "number" }, unit: { type: "string", minLength: 1 } } },
                  mpi: { type: "object", additionalProperties: false, required: ["value", "unit"], properties: { value: { type: ["number", "null"] }, unit: { type: "string", minLength: 1 } } },
                  tolerance: { type: "object", additionalProperties: false, properties: { absolute: { type: "number", minimum: 0 }, relativePercent: { type: "number", minimum: 0 } } },
                },
              },
              partition: {
                type: "object", additionalProperties: false, required: ["cellsPerRank"],
                properties: {
                  cellsPerRank: { type: "array", minItems: 2, maxItems: 100000, items: { type: "integer", minimum: 0 } },
                  weightedRepartition: {
                    type: ["object", "null"], additionalProperties: false, required: ["attempts", "cellsPerRank"],
                    properties: { attempts: { type: "integer", minimum: 1 }, cellsPerRank: { type: "array", minItems: 2, maxItems: 100000, items: { type: "integer", minimum: 0 } } },
                  },
                },
              },
            },
          },
        },
        partialRank: {
          type: "object", additionalProperties: false, required: ["id", "ranks", "runnerKind", "live", "host", "launcher", "killedRank", "receipt"],
          properties: {
            id: { type: "string", minLength: 1 }, ranks: { type: "integer", minimum: 2 },
            runnerKind: { type: "string", enum: ["native", "stand-in", "mocked"] }, live: { type: "boolean" },
            host: { type: "string", minLength: 1 }, launcher: { type: "string", enum: ["mpirun", "mpiexec", "srun"] },
            killedRank: { type: "integer", minimum: 1 },
            receipt: {
              type: "object", additionalProperties: false, required: ["status", "effectiveRanks"],
              properties: { status: { type: "string", enum: ["succeeded", "failed", "cancelled", "uncertain"] }, effectiveRanks: { type: "integer", minimum: 0 } },
            },
          },
        },
        multiNode: {
          type: "object", additionalProperties: false, required: ["scope", "singleNodeVerified", "reason"],
          properties: { scope: { type: "string", enum: ["single-node-only"] }, singleNodeVerified: { type: "boolean" }, reason: { type: "string", minLength: 1 } },
        },
      },
    },
    invoke: async (args) => evaluateMpiVerification(args as unknown as MpiVerificationOptions),
  };
}
