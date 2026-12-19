/**
 * Isolated agent-experiment planner over explicit task records (pure,
 * Electron-free; no processes started, no worktrees created, no cancellation or
 * integration executed).
 *
 * Gives each task a branch/worktree path, output directory, model, tool
 * allowlist and time/cost ceilings; checks usage against ceilings and tool-call
 * allowlist; compares test results and numeric quantities with a base revision;
 * detects multiple experiments editing the same file; records cancellation
 * requests; gates integration to a completed, fully reviewed, non-cancelled
 * patch with no active file overlap (cancelled experiments' overlaps are
 * reported and do not block); and provides advisory cleanup/undo-free steps.
 * Nothing is run, cancelled, merged or deleted.
 */
import type { AppTool } from "../chat/appTools";

export type ExperimentState = "running" | "completed" | "cancelled" | "failed" | "timed-out" | "budget-exceeded";
export type ExperimentTestStatus = "passed" | "failed" | "error" | "skipped" | "timed-out" | "not-run";
export type PatchFileDecision = "accept" | "reject" | "pending";
export type ExperimentTestClassification = "same" | "changed" | "regression" | "improvement" | "new-test" | "missing";
export type QuantityComparisonStatus = "changed" | "unchanged" | "no-base" | "missing-value" | "unit-mismatch";

const STATES: ExperimentState[] = ["running", "completed", "cancelled", "failed", "timed-out", "budget-exceeded"];
const TEST_STATUSES: ExperimentTestStatus[] = ["passed", "failed", "error", "skipped", "timed-out", "not-run"];
const DECISIONS: PatchFileDecision[] = ["accept", "reject", "pending"];

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const positiveFinite = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) throw new Error(`${path} must be a positive finite number.`);
  return value;
};
const nonNegativeFinite = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error(`${path} must be a non-negative finite number.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export interface AgentExperimentInput {
  id: string;
  branch: string;
  worktreePath?: string;
  outputDir?: string;
  model: { provider: string; name: string };
  toolAllowlist: string[];
  timeCeilingSeconds: number;
  costCeilingUsd: number;
  usage?: { elapsedSeconds?: number; costUsd?: number };
  toolCalls?: string[];
  state?: ExperimentState;
  tests?: Array<{ name: string; status: ExperimentTestStatus; durationMs?: number; command?: string }>;
  quantities?: Array<{ name: string; value: number | null; unit?: string }>;
  changedFiles?: string[];
  patchReview?: Array<{ path: string; decision: PatchFileDecision }>;
}
export interface AgentExperimentsOptions {
  base: {
    revision: string;
    tests?: Array<{ name: string; status: ExperimentTestStatus }>;
    quantities?: Array<{ name: string; value: number; unit?: string }>;
  };
  experiments: AgentExperimentInput[];
  actions?: { cancel?: string[]; integrate?: string };
}

interface ParsedTest { name: string; status: ExperimentTestStatus; durationMs: number | null; command: string | null; }
interface ParsedQuantity { name: string; value: number | null; unit: string | null; }
interface ParsedExperiment {
  id: string; branch: string; worktreePath: string; outputDir: string;
  model: { provider: string; name: string };
  toolAllowlist: string[]; timeCeilingSeconds: number; costCeilingUsd: number;
  elapsedSeconds: number | null; costUsd: number | null;
  toolCalls: string[]; state: ExperimentState;
  tests: ParsedTest[]; quantities: ParsedQuantity[];
  changedFiles: string[]; patchReview: Map<string, PatchFileDecision>;
}

export interface AgentExperimentReport {
  version: 1;
  base: { revision: string; testCount: number; quantityCount: number };
  isolation: Array<{
    experimentId: string; state: ExperimentState; branch: string; worktreePath: string; outputDir: string;
    model: { provider: string; name: string };
    toolAllowlist: string[]; timeCeilingSeconds: number; costCeilingUsd: number;
    usage: { elapsedSeconds: number | null; costUsd: number | null };
    budget: { timeExceeded: boolean | null; costExceeded: boolean | null; status: "within" | "time-exceeded" | "cost-exceeded" | "both-exceeded" | "unknown" };
    toolCalls: string[]; toolAllowlistViolations: string[];
    toolPolicyStatus: "within-allowlist" | "violations";
    cancelRequested: boolean;
  }>;
  comparisons: Array<{
    experimentId: string; state: ExperimentState;
    tests: Array<{
      name: string; experimentStatus: ExperimentTestStatus | null; baseStatus: ExperimentTestStatus | null;
      classification: ExperimentTestClassification; durationMs: number | null; command: string | null;
    }>;
    testSummary: {
      total: number; baseTotal: number; passed: number; failed: number; error: number; skipped: number;
      timedOut: number; notRun: number; regressions: number; improvements: number; newTests: number; missingTests: number;
    };
    quantities: Array<{
      name: string; baseValue: number | null; baseUnit: string | null; value: number | null; unit: string | null;
      delta: number | null; absoluteDelta: number | null; relativeChangePercent: number | null;
      status: QuantityComparisonStatus; reason: string | null;
    }>;
    quantitySummary: { total: number; changed: number; unchanged: number; noBase: number; missingValue: number; unitMismatch: number };
    changedFiles: string[];
  }>;
  fileOverlaps: Array<{ path: string; experimentIds: string[] }>;
  activeFileOverlaps: Array<{ path: string; experimentIds: string[] }>;
  cancellations: Array<{
    experimentId: string; state: ExperimentState; branch: string; worktreePath: string; outputDir: string;
    status: "cancel-requested" | "already-terminal"; terminal: boolean;
    requiresConfirmation: true; cancelled: false; note: string;
  }>;
  integrationPlan: {
    experimentId: string; status: "ready-to-integrate" | "refused"; branch: string; worktreePath: string;
    targetRevision: string;
    files: Array<{ path: string; decision: PatchFileDecision | null; included: boolean }>;
    includedPaths: string[]; excludedPaths: string[];
    activeOverlaps: Array<{ path: string; otherExperimentIds: string[] }>;
    cancelledOverlaps: Array<{ path: string; otherExperimentIds: string[] }>;
    reasons: string[];
    requiresConfirmation: true; applied: false; integrated: false; executionAllowed: false;
    note: string;
  } | null;
  cleanupPlan: {
    perExperiment: Array<{
      experimentId: string; state: ExperimentState; category: "cancelled" | ExperimentState;
      branch: string; worktreePath: string; outputDir: string;
      steps: string[]; cleanupApplied: false;
    }>;
    note: string;
  };
  status: "ok" | "review-required" | "conflict";
  blockers: string[];
  requiresReview: true; applied: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateAgentExperiments(options: AgentExperimentsOptions): AgentExperimentReport {
  if (!isObject(options)) throw new Error("Agent-experiment arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (!isObject(opts.base)) throw new Error("base must be an object.");
  const baseRevision = nonEmpty(opts.base.revision, "base.revision", 300);

  const baseTests = new Map<string, ExperimentTestStatus>();
  if (opts.base.tests !== undefined) {
    if (!Array.isArray(opts.base.tests) || opts.base.tests.length > 1000) throw new Error("base.tests must be an array of up to 1000 entries.");
    for (let index = 0; index < opts.base.tests.length; index++) {
      const raw = opts.base.tests[index];
      const path = `base.tests[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const name = nonEmpty(raw.name, `${path}.name`, 500);
      if (baseTests.has(name)) throw new Error(`Duplicate base test name "${name}".`);
      if (!TEST_STATUSES.includes(raw.status as ExperimentTestStatus)) throw new Error(`${path}.status must be one of passed, failed, error, skipped, timed-out, not-run.`);
      baseTests.set(name, raw.status as ExperimentTestStatus);
    }
  }
  const baseQuantities = new Map<string, { value: number; unit: string | null }>();
  if (opts.base.quantities !== undefined) {
    if (!Array.isArray(opts.base.quantities) || opts.base.quantities.length > 1000) throw new Error("base.quantities must be an array of up to 1000 entries.");
    for (let index = 0; index < opts.base.quantities.length; index++) {
      const raw = opts.base.quantities[index];
      const path = `base.quantities[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const name = nonEmpty(raw.name, `${path}.name`, 300);
      if (baseQuantities.has(name)) throw new Error(`Duplicate base quantity name "${name}".`);
      if (typeof raw.value !== "number" || !Number.isFinite(raw.value)) throw new Error(`${path}.value must be a finite number.`);
      baseQuantities.set(name, { value: raw.value, unit: optionalString(raw.unit, `${path}.unit`, 100) });
    }
  }

  if (!Array.isArray(opts.experiments) || opts.experiments.length < 1 || opts.experiments.length > 50) throw new Error("experiments must be an array of 1 to 50 entries.");
  const experiments: ParsedExperiment[] = [];
  const experimentById = new Map<string, ParsedExperiment>();
  const branches = new Set<string>();
  const worktrees = new Set<string>();
  const outputDirs = new Set<string>();
  for (let index = 0; index < opts.experiments.length; index++) {
    const raw = opts.experiments[index];
    const path = `experiments[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (experimentById.has(id)) throw new Error(`Duplicate experiment id "${id}".`);
    const branch = nonEmpty(raw.branch, `${path}.branch`, 300);
    if (branches.has(branch)) throw new Error(`Duplicate experiment branch "${branch}".`);
    branches.add(branch);
    const worktreePath = optionalString(raw.worktreePath, `${path}.worktreePath`, 1000) ?? `worktrees/${id}`;
    if (worktrees.has(worktreePath)) throw new Error(`Duplicate experiment worktreePath "${worktreePath}".`);
    worktrees.add(worktreePath);
    const outputDir = optionalString(raw.outputDir, `${path}.outputDir`, 1000) ?? `outputs/${id}`;
    if (outputDirs.has(outputDir)) throw new Error(`Duplicate experiment outputDir "${outputDir}".`);
    outputDirs.add(outputDir);
    if (!isObject(raw.model)) throw new Error(`${path}.model must be an object.`);
    const model = {
      provider: nonEmpty(raw.model.provider, `${path}.model.provider`, 200),
      name: nonEmpty(raw.model.name, `${path}.model.name`, 300),
    };
    if (!Array.isArray(raw.toolAllowlist) || raw.toolAllowlist.length < 1 || raw.toolAllowlist.length > 200) throw new Error(`${path}.toolAllowlist must be an array of 1 to 200 tool names.`);
    const toolAllowlist: string[] = [];
    const seenTools = new Set<string>();
    for (let toolIndex = 0; toolIndex < raw.toolAllowlist.length; toolIndex++) {
      const tool = nonEmpty(raw.toolAllowlist[toolIndex], `${path}.toolAllowlist[${toolIndex}]`, 200);
      if (seenTools.has(tool)) throw new Error(`Duplicate tool "${tool}" in ${path}.toolAllowlist.`);
      seenTools.add(tool);
      toolAllowlist.push(tool);
    }
    const timeCeilingSeconds = positiveFinite(raw.timeCeilingSeconds, `${path}.timeCeilingSeconds`);
    const costCeilingUsd = positiveFinite(raw.costCeilingUsd, `${path}.costCeilingUsd`);
    let elapsedSeconds: number | null = null;
    let costUsd: number | null = null;
    if (raw.usage !== undefined) {
      if (!isObject(raw.usage)) throw new Error(`${path}.usage must be an object.`);
      if (raw.usage.elapsedSeconds !== undefined) elapsedSeconds = nonNegativeFinite(raw.usage.elapsedSeconds, `${path}.usage.elapsedSeconds`);
      if (raw.usage.costUsd !== undefined) costUsd = nonNegativeFinite(raw.usage.costUsd, `${path}.usage.costUsd`);
    }
    const toolCalls: string[] = [];
    if (raw.toolCalls !== undefined) {
      if (!Array.isArray(raw.toolCalls) || raw.toolCalls.length > 1000) throw new Error(`${path}.toolCalls must be an array of up to 1000 tool names.`);
      raw.toolCalls.forEach((call, callIndex) => toolCalls.push(nonEmpty(call, `${path}.toolCalls[${callIndex}]`, 200)));
    }
    const state = raw.state === undefined ? "completed" : raw.state;
    if (!STATES.includes(state as ExperimentState)) throw new Error(`${path}.state must be one of running, completed, cancelled, failed, timed-out, budget-exceeded.`);
    const tests: ParsedTest[] = [];
    const testNames = new Set<string>();
    if (raw.tests !== undefined) {
      if (!Array.isArray(raw.tests) || raw.tests.length > 1000) throw new Error(`${path}.tests must be an array of up to 1000 entries.`);
      for (let testIndex = 0; testIndex < raw.tests.length; testIndex++) {
        const rawTest = raw.tests[testIndex];
        const testPath = `${path}.tests[${testIndex}]`;
        if (!isObject(rawTest)) throw new Error(`${testPath} must be an object.`);
        const name = nonEmpty(rawTest.name, `${testPath}.name`, 500);
        if (testNames.has(name)) throw new Error(`Duplicate test name "${name}" in ${path}.tests.`);
        testNames.add(name);
        if (!TEST_STATUSES.includes(rawTest.status as ExperimentTestStatus)) throw new Error(`${testPath}.status must be one of passed, failed, error, skipped, timed-out, not-run.`);
        const durationMs = rawTest.durationMs === undefined ? null : nonNegativeFinite(rawTest.durationMs, `${testPath}.durationMs`);
        const command = optionalString(rawTest.command, `${testPath}.command`, 1000);
        tests.push({ name, status: rawTest.status as ExperimentTestStatus, durationMs, command });
      }
    }
    const quantities: ParsedQuantity[] = [];
    const quantityNames = new Set<string>();
    if (raw.quantities !== undefined) {
      if (!Array.isArray(raw.quantities) || raw.quantities.length > 1000) throw new Error(`${path}.quantities must be an array of up to 1000 entries.`);
      for (let qIndex = 0; qIndex < raw.quantities.length; qIndex++) {
        const rawQuantity = raw.quantities[qIndex];
        const qPath = `${path}.quantities[${qIndex}]`;
        if (!isObject(rawQuantity)) throw new Error(`${qPath} must be an object.`);
        const name = nonEmpty(rawQuantity.name, `${qPath}.name`, 300);
        if (quantityNames.has(name)) throw new Error(`Duplicate quantity name "${name}" in ${path}.quantities.`);
        quantityNames.add(name);
        let value: number | null;
        if (rawQuantity.value === null) value = null;
        else if (typeof rawQuantity.value === "number" && Number.isFinite(rawQuantity.value)) value = rawQuantity.value;
        else throw new Error(`${qPath}.value must be a finite number or null.`);
        quantities.push({ name, value, unit: optionalString(rawQuantity.unit, `${qPath}.unit`, 100) });
      }
    }
    const changedFiles: string[] = [];
    if (raw.changedFiles !== undefined) {
      if (!Array.isArray(raw.changedFiles) || raw.changedFiles.length > 500) throw new Error(`${path}.changedFiles must be an array of up to 500 paths.`);
      const seenFiles = new Set<string>();
      raw.changedFiles.forEach((file, fileIndex) => {
        const filePath = nonEmpty(file, `${path}.changedFiles[${fileIndex}]`, 1000);
        if (seenFiles.has(filePath)) throw new Error(`Duplicate changed file "${filePath}" in ${path}.changedFiles.`);
        seenFiles.add(filePath);
        changedFiles.push(filePath);
      });
    }
    const patchReview = new Map<string, PatchFileDecision>();
    if (raw.patchReview !== undefined) {
      if (!Array.isArray(raw.patchReview) || raw.patchReview.length > 500) throw new Error(`${path}.patchReview must be an array of up to 500 entries.`);
      for (let reviewIndex = 0; reviewIndex < raw.patchReview.length; reviewIndex++) {
        const rawReview = raw.patchReview[reviewIndex];
        const reviewPath = `${path}.patchReview[${reviewIndex}]`;
        if (!isObject(rawReview)) throw new Error(`${reviewPath} must be an object.`);
        const filePath = nonEmpty(rawReview.path, `${reviewPath}.path`, 1000);
        if (!changedFiles.includes(filePath)) throw new Error(`${reviewPath}.path "${filePath}" is not listed in ${path}.changedFiles.`);
        if (patchReview.has(filePath)) throw new Error(`Duplicate patch review decision for "${filePath}" in ${path}.patchReview.`);
        if (!DECISIONS.includes(rawReview.decision as PatchFileDecision)) throw new Error(`${reviewPath}.decision must be accept, reject or pending.`);
        patchReview.set(filePath, rawReview.decision as PatchFileDecision);
      }
    }
    const experiment: ParsedExperiment = {
      id, branch, worktreePath, outputDir, model, toolAllowlist, timeCeilingSeconds, costCeilingUsd,
      elapsedSeconds, costUsd, toolCalls, state: state as ExperimentState, tests, quantities, changedFiles, patchReview,
    };
    experiments.push(experiment);
    experimentById.set(id, experiment);
  }

  let actionsInput: { cancel: string[]; integrateId: string | null } | null = null;
  if (opts.actions !== undefined) {
    if (!isObject(opts.actions)) throw new Error("actions must be an object.");
    const cancel: string[] = [];
    if (opts.actions.cancel !== undefined) {
      if (!Array.isArray(opts.actions.cancel) || opts.actions.cancel.length > 50) throw new Error("actions.cancel must be an array of up to 50 experiment ids.");
      const seen = new Set<string>();
      for (let index = 0; index < opts.actions.cancel.length; index++) {
        const id = nonEmpty(opts.actions.cancel[index], `actions.cancel[${index}]`, 200);
        if (!experimentById.has(id)) throw new Error(`actions.cancel[${index}] references unknown experiment "${id}".`);
        if (seen.has(id)) throw new Error(`Duplicate cancel id "${id}".`);
        seen.add(id);
        cancel.push(id);
      }
    }
    let integrateId: string | null = null;
    if (opts.actions.integrate !== undefined) {
      integrateId = nonEmpty(opts.actions.integrate, "actions.integrate", 200);
      if (!experimentById.has(integrateId)) throw new Error(`actions.integrate references unknown experiment "${integrateId}".`);
    }
    actionsInput = { cancel, integrateId };
  }
  const cancelSet = new Set(actionsInput?.cancel ?? []);
  const effectivelyCancelled = (experiment: ParsedExperiment): boolean => experiment.state === "cancelled" || cancelSet.has(experiment.id);

  const isolation: AgentExperimentReport["isolation"] = experiments.map(experiment => {
    const timeExceeded = experiment.elapsedSeconds === null ? null : experiment.elapsedSeconds > experiment.timeCeilingSeconds;
    const costExceeded = experiment.costUsd === null ? null : experiment.costUsd > experiment.costCeilingUsd;
    let budgetStatus: AgentExperimentReport["isolation"][number]["budget"]["status"];
    if (timeExceeded === null && costExceeded === null) budgetStatus = "unknown";
    else if (timeExceeded === true && costExceeded === true) budgetStatus = "both-exceeded";
    else if (timeExceeded === true) budgetStatus = "time-exceeded";
    else if (costExceeded === true) budgetStatus = "cost-exceeded";
    else budgetStatus = "within";
    const violations = Array.from(new Set(experiment.toolCalls.filter(call => !experiment.toolAllowlist.includes(call))));
    return {
      experimentId: experiment.id, state: experiment.state, branch: experiment.branch,
      worktreePath: experiment.worktreePath, outputDir: experiment.outputDir, model: experiment.model,
      toolAllowlist: experiment.toolAllowlist, timeCeilingSeconds: experiment.timeCeilingSeconds, costCeilingUsd: experiment.costCeilingUsd,
      usage: { elapsedSeconds: experiment.elapsedSeconds, costUsd: experiment.costUsd },
      budget: { timeExceeded, costExceeded, status: budgetStatus },
      toolCalls: experiment.toolCalls, toolAllowlistViolations: violations,
      toolPolicyStatus: violations.length > 0 ? "violations" : "within-allowlist",
      cancelRequested: cancelSet.has(experiment.id),
    };
  });

  // Test and quantity comparisons against base revision.
  const comparisons: AgentExperimentReport["comparisons"] = experiments.map(experiment => {
    const experimentTestMap = new Map(experiment.tests.map(test => [test.name, test]));
    const testRows: AgentExperimentReport["comparisons"][number]["tests"] = [];
    for (const test of experiment.tests) {
      const baseStatus = baseTests.get(test.name) ?? null;
      let classification: ExperimentTestClassification;
      if (baseStatus === null) classification = "new-test";
      else if (baseStatus === test.status) classification = "same";
      else if (baseStatus === "passed") classification = "regression";
      else if (test.status === "passed") classification = "improvement";
      else classification = "changed";
      testRows.push({
        name: test.name, experimentStatus: test.status, baseStatus, classification,
        durationMs: test.durationMs, command: test.command,
      });
    }
    for (const [baseName, baseStatus] of baseTests) {
      if (experimentTestMap.has(baseName)) continue;
      testRows.push({ name: baseName, experimentStatus: null, baseStatus, classification: "missing", durationMs: null, command: null });
    }
    const counts = { passed: 0, failed: 0, error: 0, skipped: 0, timedOut: 0, notRun: 0 };
    for (const test of experiment.tests) {
      if (test.status === "timed-out") counts.timedOut++;
      else if (test.status === "not-run") counts.notRun++;
      else counts[test.status]++;
    }
    const testSummary = {
      total: experiment.tests.length, baseTotal: baseTests.size,
      passed: counts.passed, failed: counts.failed, error: counts.error, skipped: counts.skipped, timedOut: counts.timedOut, notRun: counts.notRun,
      regressions: testRows.filter(row => row.classification === "regression").length,
      improvements: testRows.filter(row => row.classification === "improvement").length,
      newTests: testRows.filter(row => row.classification === "new-test").length,
      missingTests: testRows.filter(row => row.classification === "missing").length,
    };

    const quantityRows: AgentExperimentReport["comparisons"][number]["quantities"] = [];
    const seenQuantities = new Set<string>();
    for (const quantity of experiment.quantities) {
      seenQuantities.add(quantity.name);
      const base = baseQuantities.get(quantity.name) ?? null;
      if (base === null) {
        quantityRows.push({
          name: quantity.name, baseValue: null, baseUnit: null, value: quantity.value, unit: quantity.unit,
          delta: null, absoluteDelta: null, relativeChangePercent: null, status: "no-base",
          reason: `No base-revision quantity named "${quantity.name}" is recorded; no comparison is inferred.`,
        });
        continue;
      }
      if (quantity.value === null) {
        quantityRows.push({
          name: quantity.name, baseValue: base.value, baseUnit: base.unit, value: null, unit: quantity.unit,
          delta: null, absoluteDelta: null, relativeChangePercent: null, status: "missing-value",
          reason: `Experiment quantity "${quantity.name}" has no numeric value; missing values are preserved as null, not zero.`,
        });
        continue;
      }
      if (base.unit !== quantity.unit) {
        quantityRows.push({
          name: quantity.name, baseValue: base.value, baseUnit: base.unit, value: quantity.value, unit: quantity.unit,
          delta: null, absoluteDelta: null, relativeChangePercent: null, status: "unit-mismatch",
          reason: `Unit mismatch for "${quantity.name}": base unit ${base.unit === null ? "(none)" : `"${base.unit}"`} vs experiment unit ${quantity.unit === null ? "(none)" : `"${quantity.unit}"`}; no conversion is performed.`,
        });
        continue;
      }
      const delta = quantity.value - base.value;
      const absoluteDelta = Math.abs(delta);
      let relativeChangePercent: number | null = null;
      let reason: string | null = null;
      if (base.value !== 0) relativeChangePercent = (delta / Math.abs(base.value)) * 100;
      else reason = `Base value is zero; relative change for "${quantity.name}" is undefined (delta is reported instead).`;
      const status: QuantityComparisonStatus = delta === 0 ? "unchanged" : "changed";
      quantityRows.push({
        name: quantity.name, baseValue: base.value, baseUnit: base.unit, value: quantity.value, unit: quantity.unit,
        delta, absoluteDelta, relativeChangePercent, status, reason,
      });
    }
    for (const [baseName, base] of baseQuantities) {
      if (seenQuantities.has(baseName)) continue;
      quantityRows.push({
        name: baseName, baseValue: base.value, baseUnit: base.unit, value: null, unit: base.unit,
        delta: null, absoluteDelta: null, relativeChangePercent: null, status: "missing-value",
        reason: `Experiment did not report base quantity "${baseName}"; missing value is preserved as null, not zero.`,
      });
    }
    const quantitySummary = {
      total: quantityRows.length,
      changed: quantityRows.filter(row => row.status === "changed").length,
      unchanged: quantityRows.filter(row => row.status === "unchanged").length,
      noBase: quantityRows.filter(row => row.status === "no-base").length,
      missingValue: quantityRows.filter(row => row.status === "missing-value").length,
      unitMismatch: quantityRows.filter(row => row.status === "unit-mismatch").length,
    };
    return {
      experimentId: experiment.id, state: experiment.state, tests: testRows, testSummary, quantities: quantityRows, quantitySummary,
      changedFiles: experiment.changedFiles,
    };
  });

  // File overlaps.
  const fileToExperimentIds = new Map<string, string[]>();
  for (const experiment of experiments) {
    for (const file of experiment.changedFiles) {
      const ids = fileToExperimentIds.get(file) ?? [];
      if (!ids.includes(experiment.id)) ids.push(experiment.id);
      fileToExperimentIds.set(file, ids);
    }
  }
  const fileOverlaps: AgentExperimentReport["fileOverlaps"] = [];
  const activeFileOverlaps: AgentExperimentReport["activeFileOverlaps"] = [];
  for (const [path, ids] of fileToExperimentIds) {
    if (ids.length < 2) continue;
    fileOverlaps.push({ path, experimentIds: ids });
    const activeIds = ids.filter(id => !effectivelyCancelled(experimentById.get(id)!));
    if (activeIds.length >= 2) activeFileOverlaps.push({ path, experimentIds: activeIds });
  }

  // Cancellations.
  const cancellations: AgentExperimentReport["cancellations"] = (actionsInput?.cancel ?? []).map(id => {
    const experiment = experimentById.get(id)!;
    const terminal = experiment.state !== "running";
    return {
      experimentId: id, state: experiment.state, branch: experiment.branch, worktreePath: experiment.worktreePath, outputDir: experiment.outputDir,
      status: terminal ? "already-terminal" : "cancel-requested", terminal,
      requiresConfirmation: true, cancelled: false,
      note: terminal
        ? `Experiment state is "${experiment.state}"; no running task remains to cancel (planner never cancels processes).`
        : `Cancel the running task for "${id}" and keep its isolated worktree/output for review; nothing was cancelled by this planner.`,
    };
  });

  // Integration plan.
  let integrationPlan: AgentExperimentReport["integrationPlan"] = null;
  if (actionsInput?.integrateId !== null && actionsInput?.integrateId !== undefined) {
    const candidate = experimentById.get(actionsInput.integrateId)!;
    const reasons: string[] = [];
    if (effectivelyCancelled(candidate)) {
      reasons.push(`Experiment "${candidate.id}" is cancelled or has a cancel request; a cancelled experiment's patch cannot be integrated.`);
    } else if (candidate.state !== "completed") {
      reasons.push(`Experiment state is "${candidate.state}"; only completed experiments can integrate.`);
    }
    if (candidate.changedFiles.length === 0) reasons.push(`Experiment "${candidate.id}" changed no files; there is no patch to integrate.`);
    const candidateIsolation = isolation.find(item => item.experimentId === candidate.id)!;
    if (candidateIsolation.toolAllowlistViolations.length > 0) {
      reasons.push(`Tool allowlist violation(s) [${candidateIsolation.toolAllowlistViolations.join(", ")}] in experiment "${candidate.id}" require review before integration.`);
    }
    const pendingFiles = candidate.changedFiles.filter(file => {
      const decision = candidate.patchReview.get(file);
      return decision === undefined || decision === "pending";
    });
    const rejectedFiles = candidate.changedFiles.filter(file => candidate.patchReview.get(file) === "reject");
    const acceptedFiles = candidate.changedFiles.filter(file => candidate.patchReview.get(file) === "accept");
    if (pendingFiles.length > 0) reasons.push(`Unreviewed file(s) [${pendingFiles.join(", ")}] still pending; integrate only a fully reviewed patch.`);
    if (rejectedFiles.length > 0) reasons.push(`Rejected file(s) [${rejectedFiles.join(", ")}] must be re-planned; integration of the patch is refused.`);
    const activeOverlaps: Array<{ path: string; otherExperimentIds: string[] }> = [];
    const cancelledOverlaps: Array<{ path: string; otherExperimentIds: string[] }> = [];
    for (const file of candidate.changedFiles) {
      const others = (fileToExperimentIds.get(file) ?? []).filter(id => id !== candidate.id);
      if (others.length === 0) continue;
      const active = others.filter(id => !effectivelyCancelled(experimentById.get(id)!));
      const cancelled = others.filter(id => effectivelyCancelled(experimentById.get(id)!));
      if (active.length > 0) {
        activeOverlaps.push({ path: file, otherExperimentIds: active });
        reasons.push(`Changed file "${file}" overlaps active experiment(s) ${active.join(", ")}; cancel or reconcile them before integration.`);
      }
      if (cancelled.length > 0) cancelledOverlaps.push({ path: file, otherExperimentIds: cancelled });
    }
    const ready = reasons.length === 0;
    const includedPaths = ready ? acceptedFiles : [];
    const excludedPaths = candidate.changedFiles.filter(file => !includedPaths.includes(file));
    integrationPlan = {
      experimentId: candidate.id, status: ready ? "ready-to-integrate" : "refused",
      branch: candidate.branch, worktreePath: candidate.worktreePath, targetRevision: baseRevision,
      files: candidate.changedFiles.map(path => ({
        path, decision: candidate.patchReview.get(path) ?? null, included: includedPaths.includes(path),
      })),
      includedPaths, excludedPaths, activeOverlaps, cancelledOverlaps, reasons,
      requiresConfirmation: true, applied: false, integrated: false, executionAllowed: false,
      note: ready
        ? `Reviewed patch from "${candidate.id}" is ready for human integration onto base revision "${baseRevision}"; no branch was merged and no file was written by this planner.${cancelledOverlaps.length > 0 ? ` Overlap with cancelled experiment(s) ${cancelledOverlaps.map(overlap => overlap.otherExperimentIds.join("+")).join(", ")} is reported and does not block integration.` : ""}`
        : "Integration is refused until the listed reasons are resolved; nothing was merged or written.",
    };
  }

  // Cleanup plan.
  const cleanupPlan: AgentExperimentReport["cleanupPlan"] = {
    perExperiment: experiments.map(experiment => {
      const cancelled = effectivelyCancelled(experiment);
      const category: "cancelled" | ExperimentState = cancelled ? "cancelled" : experiment.state;
      const steps: string[] = [];
      if (cancelled) {
        steps.push(`Preserve output directory "${experiment.outputDir}" for review, then remove isolated worktree "${experiment.worktreePath}" and delete branch "${experiment.branch}" only after confirming no unintegrated patch is needed.`);
        steps.push(`Confirm no other agent task is writing to worktree "${experiment.worktreePath}" or branch "${experiment.branch}" before cleanup.`);
      } else if (experiment.state === "failed" || experiment.state === "timed-out" || experiment.state === "budget-exceeded") {
        steps.push(`Keep output directory "${experiment.outputDir}" for post-mortem review; remove worktree "${experiment.worktreePath}" and branch "${experiment.branch}" after extracting any useful diagnostics.`);
      } else {
        steps.push(`Keep worktree "${experiment.worktreePath}" and output directory "${experiment.outputDir}" until the reviewed patch from "${experiment.id}" is integrated or abandoned; then remove the worktree and delete branch "${experiment.branch}" after human confirmation.`);
      }
      return {
        experimentId: experiment.id, state: experiment.state, category, branch: experiment.branch,
        worktreePath: experiment.worktreePath, outputDir: experiment.outputDir, steps, cleanupApplied: false,
      };
    }),
    note: "Cleanup is advisory only: no worktree, branch, output directory or file is removed or archived; a human decides what to preserve, and cleanup is never automatic.",
  };

  const blockers: string[] = [];
  for (const overlap of activeFileOverlaps) {
    blockers.push(`Changed file "${overlap.path}" is modified by active experiments: ${overlap.experimentIds.join(", ")}.`);
  }
  if (integrationPlan?.status === "refused") {
    for (const reason of integrationPlan.reasons) blockers.push(`Integration refused: ${reason}`);
  }

  const anyBudgetExceeded = isolation.some(item => item.budget.timeExceeded === true || item.budget.costExceeded === true);
  const anyToolViolation = isolation.some(item => item.toolAllowlistViolations.length > 0);
  const anyRegression = comparisons.some(item => item.testSummary.regressions > 0);
  const reviewSignals = anyBudgetExceeded || anyToolViolation || anyRegression || cancellations.length > 0 || integrationPlan !== null;
  const status: AgentExperimentReport["status"] = activeFileOverlaps.length > 0 || integrationPlan?.status === "refused"
    ? "conflict"
    : reviewSignals ? "review-required" : "ok";

  const findings: string[] = [];
  findings.push(`Agent experiments against base revision "${baseRevision}": ${experiments.length} experiment(s), ${fileOverlaps.length} changed-file overlap(s) (${activeFileOverlaps.length} active), ${cancellations.length} cancellation request(s); integration plan ${integrationPlan ? `${integrationPlan.status}${integrationPlan.experimentId ? ` for "${integrationPlan.experimentId}"` : ""}` : "none"}; status ${status}.`);
  for (const item of isolation) {
    findings.push(`Isolation "${item.experimentId}" (state ${item.state}${item.cancelRequested ? ", cancel requested" : ""}): branch "${item.branch}", worktree "${item.worktreePath}", outputDir "${item.outputDir}", model ${item.model.provider}/${item.model.name}, tools [${item.toolAllowlist.join(", ")}], ceilings ${item.timeCeilingSeconds}s / $${item.costCeilingUsd}, usage elapsed=${item.usage.elapsedSeconds ?? "unknown"}s cost=${item.usage.costUsd ?? "unknown"}, budget ${item.budget.status}, toolPolicyStatus ${item.toolPolicyStatus}${item.toolAllowlistViolations.length > 0 ? ` (violations [${item.toolAllowlistViolations.join(", ")}])` : ""}.`);
  }
  for (const comparison of comparisons) {
    findings.push(`Comparison "${comparison.experimentId}" (state ${comparison.state}): tests ${comparison.testSummary.total}/${comparison.testSummary.baseTotal} base (${comparison.testSummary.passed} passed, ${comparison.testSummary.failed} failed, ${comparison.testSummary.error} error, ${comparison.testSummary.skipped} skipped, ${comparison.testSummary.timedOut} timed-out, ${comparison.testSummary.notRun} not-run; ${comparison.testSummary.regressions} regression(s), ${comparison.testSummary.improvements} improvement(s), ${comparison.testSummary.newTests} new, ${comparison.testSummary.missingTests} missing); quantities ${comparison.quantitySummary.total} (${comparison.quantitySummary.changed} changed, ${comparison.quantitySummary.unchanged} unchanged, ${comparison.quantitySummary.noBase} no-base, ${comparison.quantitySummary.missingValue} missing-value, ${comparison.quantitySummary.unitMismatch} unit-mismatch); changed files [${comparison.changedFiles.join(", ") || "none"}].`);
    for (const test of comparison.tests) {
      if (test.classification !== "same") findings.push(`Test comparison "${comparison.experimentId}" "${test.name}": base ${test.baseStatus ?? "none"} -> experiment ${test.experimentStatus ?? "missing"} (${test.classification})${test.durationMs !== null ? `, ${test.durationMs}ms` : ""}${test.command ? `, command ${test.command}` : ""}.`);
    }
    for (const quantity of comparison.quantities) {
      findings.push(`Quantity comparison "${comparison.experimentId}" "${quantity.name}": base ${quantity.baseValue ?? "none"}${quantity.baseUnit ? ` ${quantity.baseUnit}` : ""} -> experiment ${quantity.value ?? "missing"}${quantity.unit ? ` ${quantity.unit}` : ""}; status ${quantity.status}, delta ${quantity.delta ?? "n/a"}, relativeChangePercent ${quantity.relativeChangePercent ?? "n/a"}${quantity.reason ? `; ${quantity.reason}` : ""}.`);
    }
  }
  for (const overlap of fileOverlaps) findings.push(`Changed-file overlap "${overlap.path}": experiments [${overlap.experimentIds.join(", ")}]${effectivelyCancelled(experimentById.get(overlap.experimentIds[0])!) && overlap.experimentIds.every(id => effectivelyCancelled(experimentById.get(id)!)) ? " (all cancelled/cancel-requested)" : ""}.`);
  for (const cancel of cancellations) findings.push(`Cancellation request for "${cancel.experimentId}": status ${cancel.status} (state ${cancel.state}); ${cancel.note}`);
  if (integrationPlan) {
    findings.push(`Integration plan for "${integrationPlan.experimentId}": status ${integrationPlan.status}, branch "${integrationPlan.branch}", worktree "${integrationPlan.worktreePath}", target base revision "${integrationPlan.targetRevision}", included [${integrationPlan.includedPaths.join(", ") || "none"}], excluded [${integrationPlan.excludedPaths.join(", ") || "none"}], active overlaps [${integrationPlan.activeOverlaps.map(overlap => `${overlap.path}:${overlap.otherExperimentIds.join("+")}`).join(", ") || "none"}], cancelled overlaps [${integrationPlan.cancelledOverlaps.map(overlap => `${overlap.path}:${overlap.otherExperimentIds.join("+")}`).join(", ") || "none"}].`);
    for (const reason of integrationPlan.reasons) findings.push(`Integration refusal for "${integrationPlan.experimentId}": ${reason}`);
    findings.push(`Integration note: ${integrationPlan.note}`);
  }
  for (const item of cleanupPlan.perExperiment) {
    findings.push(`Cleanup plan "${item.experimentId}" (state ${item.state}${item.category !== item.state ? `, category ${item.category}` : ""}): ${item.steps.join(" ")}`);
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only plan: isolation, comparisons, cancellation, integration and cleanup outputs require confirmation; nothing was started, cancelled, merged, written, deleted or cleaned up (applied=false, executionAllowed=false, requiresReview=true).");

  return {
    version: 1,
    base: { revision: baseRevision, testCount: baseTests.size, quantityCount: baseQuantities.size },
    isolation, comparisons, fileOverlaps, activeFileOverlaps, cancellations, integrationPlan, cleanupPlan,
    status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `Each experiment is validated and assigned isolation metadata: unique id, unique branch (defaulting none), worktreePath (default "worktrees/<id>", unique), outputDir (default "outputs/<id>", unique), model {provider,name}, non-empty unique toolAllowlist, positive timeCeilingSeconds and costCeilingUsd; optional usage {elapsedSeconds?, costUsd?} yields timeExceeded = elapsedSeconds > timeCeilingSeconds (null when not supplied), costExceeded = costUsd > costCeilingUsd (null when not supplied) and budget.status unknown (both null), both-exceeded (both true), time-exceeded, cost-exceeded or within. Duplicate toolCalls are allowed; toolAllowlistViolations = unique toolCalls not in toolAllowlist, toolPolicyStatus violations vs within-allowlist. State defaults completed and must be running/completed/cancelled/failed/timed-out/budget-exceeded. Test comparison maps base.tests by name and experiment tests by name: missing base test => classification new-test; same status => same; base passed and experiment not passed => regression; base not passed and experiment passed => improvement; otherwise changed. Base tests absent from experiment are appended as missing with experimentStatus=null. testSummary totals experiment tests (total), base tests (baseTotal), status counts and classification counts. Quantity comparison matches base.quantities by name: unknown experiment name => no-base; missing experiment value => missing-value; base/experiment units (null when omitted) differing => unit-mismatch with no conversion; otherwise delta = value - baseValue, absoluteDelta = |delta|, relativeChangePercent = delta / |baseValue| * 100 (null with zero-base reason when baseValue == 0), status unchanged when delta == 0 else changed. Unreported base quantities are appended as missing-value with value null; missing values are never zero. Changed-file overlaps group experiments by path; active overlays keep overlaps with >=2 experiments not effectively cancelled (state cancelled or id in actions.cancel). Cancellations require actions.cancel ids; status already-terminal when state != running else cancel-requested, terminal flag, requiresConfirmation=true, cancelled=false. Integration requested by actions.integrate id: refused if candidate is effectively cancelled, state != completed, changedFiles empty, tool allowlist violations exist, any changed file lacks patchReview or is pending, any is rejected, or any changed file overlaps another active (non-effectively-cancelled) experiment; cancelled overlaps are reported separately and do not block. When no reasons remain status is ready-to-integrate with all accepted changedFiles included and empty excluded; otherwise refused with included empty and all changedFiles excluded. Cleanup steps are advisory per experiment with category cancelled if effectively cancelled else state; cleanupApplied=false. blockers list active file overlaps and integration refusals. Top status conflict when active file overlaps exist or integrationPlan refused; else review-required when any budget ceiling exceeded, tool allowlist violation, test regression, cancellation request or integration plan exists; else ok. Nothing is executed.`,
    assumptions: [
      "Base revision/tests/quantities, experiments (id, branch, optional worktree/output paths, model, tool allowlist, ceilings, optional usage/toolCalls/state/tests/quantities/changedFiles/patchReview) and optional cancellation/integration action requests are explicit caller-supplied records; the tool launches no agent, creates no worktree, invokes no tools, cancels no process, merges no branch and deletes nothing.",
      "Worktree/output paths are assigned defaults worktrees/<id> and outputs/<id> unless supplied, and uniqueness is enforced across experiments for branch, worktreePath and outputDir; filesystem existence/ownership, git worktree validity and branch state are not checked.",
      "Budget checks only compare supplied usage values against positive ceilings (strictly greater exceeds); omitted usage yields null comparisons and budget status unknown rather than assuming zero cost/time. Tool allowlist is checked syntactically against supplied toolCalls names; no tool calls are executed or authorized by this planner.",
      "Test comparison assumes test names are the stable identity between base and experiment, and statuses are literal values; missing tests are listed rather than treated as passed or failed, and status categories (timed-out, not-run) are mapped distinctly from failed. Base statuses other than passed count as non-passing for regression/improvement classification.",
      "Quantity comparison matches names exactly and compares numbers only when units are identical (both omitted counts as identical); no unit conversion, interpolation, tolerance or statistical significance is computed. Values null/omitted remain missing-value and relative change with zero base is undefined rather than infinite.",
      "File overlaps are literal path matches between changedFiles entries; cancellation removes an experiment's overlap constraint only when its state is cancelled or it appears in actions.cancel (which is an explicit request, not an applied cancellation). Integration is gated on a fully reviewed accepted patch of changedFiles and completed, non-cancelled state; patchReview decisions are trusted as declared and no file content/diff validation is performed.",
      "Cleanup steps and cancellation/integration notes are advisory text for humans; no cleanup, cancellation, merge, worktree removal, branch deletion or output archival is executed, and nothing records persistence beyond the supplied plan inputs.",
    ],
    exclusions: [
      "No process/agent lifecycle management, worktree/git command execution, branch/merge/conflict resolution, file content diffing, test runner, tool execution or sandbox enforcement occurs; isolation paths/tools/ceilings are planning metadata and runtime enforcement is external.",
      "No real-time cancellation, process signaling, child cleanup, race-free task supervision or duplicate-agent prevention occurs; actions.cancel only produces a cancel-requested plan for running state and marks already-terminal states, and planner never cancels processes.",
      "No automatic integration or partial patch application: accepted files are not written, rejected/pending files are never integrated, active overlaps block only the requested integration plan, and merge conflicts/large file storage are not handled.",
      "No automatic cleanup/archival of worktrees, branches or outputs occurs even for cancelled/failed/timed-out/budget-exceeded experiments; steps are advisory and preserve outputs for human review. No undo journal is written.",
      "No cost/model estimation, token accounting, wall-clock measurement, test flakiness detection, numeric tolerance comparison or cross-experiment statistical ranking is performed; supplied tests, quantities, usage and tool calls are trusted records.",
    ],
  };
}

export function agentExperimentsTool(): AppTool {
  return {
    name: "app__run_agent_experiments",
    description:
      "Read-only isolated agent-experiment planner over explicit task records. Assigns each experiment an isolated worktree/branch, output directory, model, tool allowlist and time/cost ceiling; checks usage and allowlist violations; compares test results and numeric quantities with a base revision (missing values preserved as null, unit mismatches refused); detects overlapping changed files; records cancellation requests; gates integration to a completed, fully reviewed, non-cancelled patch with no active overlap (reporting cancelled overlaps); and returns advisory cleanup steps. Never starts/cancels agents, creates worktrees, merges branches, writes files or deletes anything.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["base", "experiments"],
      properties: {
        base: {
          type: "object", additionalProperties: false, required: ["revision"],
          properties: {
            revision: { type: "string", minLength: 1 },
            tests: {
              type: "array", maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["name", "status"],
                properties: { name: { type: "string", minLength: 1 }, status: { type: "string", enum: ["passed", "failed", "error", "skipped", "timed-out", "not-run"] } },
              },
            },
            quantities: {
              type: "array", maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["name", "value"],
                properties: { name: { type: "string", minLength: 1 }, value: { type: "number" }, unit: { type: "string", minLength: 1 } },
              },
            },
          },
        },
        experiments: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["id", "branch", "model", "toolAllowlist", "timeCeilingSeconds", "costCeilingUsd"],
            properties: {
              id: { type: "string", minLength: 1 }, branch: { type: "string", minLength: 1 },
              worktreePath: { type: "string", minLength: 1 }, outputDir: { type: "string", minLength: 1 },
              model: {
                type: "object", additionalProperties: false, required: ["provider", "name"],
                properties: { provider: { type: "string", minLength: 1 }, name: { type: "string", minLength: 1 } },
              },
              toolAllowlist: { type: "array", minItems: 1, maxItems: 200, items: { type: "string", minLength: 1 } },
              timeCeilingSeconds: { type: "number", exclusiveMinimum: 0 }, costCeilingUsd: { type: "number", exclusiveMinimum: 0 },
              usage: {
                type: "object", additionalProperties: false,
                properties: { elapsedSeconds: { type: "number", minimum: 0 }, costUsd: { type: "number", minimum: 0 } },
              },
              toolCalls: { type: "array", maxItems: 1000, items: { type: "string", minLength: 1 } },
              state: { type: "string", enum: ["running", "completed", "cancelled", "failed", "timed-out", "budget-exceeded"] },
              tests: {
                type: "array", maxItems: 1000,
                items: {
                  type: "object", additionalProperties: false, required: ["name", "status"],
                  properties: {
                    name: { type: "string", minLength: 1 },
                    status: { type: "string", enum: ["passed", "failed", "error", "skipped", "timed-out", "not-run"] },
                    durationMs: { type: "number", minimum: 0 }, command: { type: "string", minLength: 1 },
                  },
                },
              },
              quantities: {
                type: "array", maxItems: 1000,
                items: {
                  type: "object", additionalProperties: false, required: ["name", "value"],
                  properties: {
                    name: { type: "string", minLength: 1 }, value: { type: ["number", "null"] }, unit: { type: "string", minLength: 1 },
                  },
                },
              },
              changedFiles: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
              patchReview: {
                type: "array", maxItems: 500,
                items: {
                  type: "object", additionalProperties: false, required: ["path", "decision"],
                  properties: { path: { type: "string", minLength: 1 }, decision: { type: "string", enum: ["accept", "reject", "pending"] } },
                },
              },
            },
          },
        },
        actions: {
          type: "object", additionalProperties: false,
          properties: {
            cancel: { type: "array", maxItems: 50, items: { type: "string", minLength: 1 } },
            integrate: { type: "string", minLength: 1 },
          },
        },
      },
    },
    invoke: async (args) => evaluateAgentExperiments(args as unknown as AgentExperimentsOptions),
  };
}
