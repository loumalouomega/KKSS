/**
 * Test explorer, numerical regression detection and bounded bisection planning
 * over explicit suite/revision histories (pure, Electron-free; runs no tests).
 *
 * Groups CTest and Kratos Python tests by application, resolves a selection
 * and a debug command template, tracks compile failures and flaky
 * observations separately from deterministic pass/fail values, finds the first
 * revision crossing an explicit absolute/relative tolerance (or status fail),
 * summarises the good/bad interval including unbuildable midpoints, and plans
 * a bounded confirmation run without executing anything.
 */
import type { AppTool } from "../chat/appTools";

export type TestFramework = "ctest" | "kratos-python";
export type RevisionVerdict = "good" | "bad" | "unbuildable" | "flaky" | "skip";
export interface TestDefinitionInput { name: string; tags?: string[]; description?: string; }
export interface TestSuiteInput { application: string; framework: TestFramework; tests: TestDefinitionInput[]; }
export interface RegressionToleranceInput { absolute?: number; relativePercent?: number; }
export interface RevisionTestResultInput {
  test: string;
  status: "pass" | "fail" | "skip" | "compile-error";
  value?: number | null;
  repeats?: Array<"pass" | "fail">;
  measurements?: number[];
}
export interface RevisionHistoryInput {
  revision: string;
  build: "succeeded" | "failed" | "skipped";
  buildError?: string;
  testResults?: RevisionTestResultInput[];
}
export interface RegressionBlockInput {
  testName: string;
  tolerance: RegressionToleranceInput;
  baselineValue?: number;
  baselineRevision?: string;
  revisions: RevisionHistoryInput[];
}
export interface BisectionObservationInput {
  revision: string;
  verdict: RevisionVerdict;
  value?: number;
  reason?: string;
}
export interface BisectionBlockInput {
  testName: string;
  orderedRevisions: string[];
  observations: BisectionObservationInput[];
  maxRuns?: number;
  runsUsed?: number;
}
export interface RegressionBisectionOptions {
  suites: TestSuiteInput[];
  selection?: { application?: string; framework?: TestFramework; testName?: string; action?: "run" | "debug"; filters?: string[] };
  regression?: RegressionBlockInput;
  bisection?: BisectionBlockInput;
}

export interface RegressionObservationRow {
  revision: string;
  index: number;
  build: "succeeded" | "failed" | "skipped";
  classification: "good" | "bad" | "compile-failure" | "flaky" | "skipped" | "missing";
  regressionKind: "numerical" | "status-failure" | null;
  status: string | null;
  value: number | null;
  deviation: number | null;
  allowedDeviation: number | null;
  withinTolerance: boolean | null;
  reason: string | null;
}
type RegressionReport = NonNullable<RegressionBisectionReport["regression"]>;
type BisectionResult = NonNullable<RegressionBisectionReport["bisection"]>;

export interface RegressionBisectionReport {
  version: 1;
  testExplorer: {
    suites: Array<{ application: string; framework: TestFramework; testCount: number; tags: string[]; tests: Array<{ name: string; tags: string[]; description: string | null }> }>;
    applicationCount: number;
    frameworkCounts: Record<string, number>;
    filters: { application: string | null; framework: TestFramework | null; testName: string | null; action: "run" | "debug"; filters: string[] };
    selectedTestNames: string[];
    selectedCount: number;
    debugPlan: {
      testName: string; application: string; framework: TestFramework; tool: "lldb" | "debugpy";
      commandTemplate: string; requiresUserExecution: true;
    } | null;
  };
  regression: {
    testName: string;
    tolerance: { absolute: number | null; relativePercent: number | null };
    toleranceFormula: string;
    baselineValue: number | null;
    baselineSource: "explicit-value" | "explicit-revision" | "first-passing-value" | "first-buildable-value" | "unavailable";
    baselineRevision: string | null;
    observations: RegressionObservationRow[];
    compileFailures: Array<{ revision: string; message: string; kind: "build-failed" | "build-skipped" | "test-compile-error" }>;
    flakyObservations: Array<{ revision: string; reason: string }>;
    firstRegression: {
      revision: string;
      index: number;
      kind: "numerical" | "status-failure";
      value: number | null;
      baselineValue: number | null;
      deviation: number | null;
      allowedDeviation: number | null;
      withinTolerance: boolean | null;
      reason: string;
      previousGoodRevision: string | null;
      unbuildableBetween: string[];
      flakyBetween: string[];
    } | null;
    interval: {
      available: boolean;
      reason: string | null;
      lastGoodRevision: string | null;
      firstBadRevision: string | null;
      revisionsBetween: string[];
      unbuildableBetween: string[];
      flakyBetween: string[];
      adjacent: boolean;
    };
    summary: {
      revisionCount: number; goodCount: number; badCount: number; compileFailureCount: number;
      flakyCount: number; skippedCount: number; missingCount: number; hasRegression: boolean;
    };
  } | null;
  bisection: {
    testName: string;
    orderedRevisions: string[];
    observations: Array<{ revision: string; index: number; verdict: RevisionVerdict; value: number | null; reason: string | null }>;
    interval: {
      goodRevision: string | null; goodIndex: number | null;
      badRevision: string | null; badIndex: number | null;
      revisionsBetween: string[];
      unobservedBetween: string[];
      unbuildableBetween: string[];
      flakyBetween: string[];
      adjacent: boolean;
    };
    converged: boolean;
    status: "converged" | "next-run-proposed" | "budget-exhausted" | "no-bad-observation" | "unbracketed" | "unresolvable-between";
    statusReason: string;
    nextRevision: string | null;
    proposedRun: {
      revision: string;
      requiresApproval: true;
      executed: false;
      runsRemaining: number;
      reason: string;
    } | null;
    budget: { maxRuns: number; runsUsed: number; runsRemaining: number };
    estimatedRunsToConverge: number | null;
  } | null;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const integer = (value: unknown): value is number => finite(value) && Number.isInteger(value);
const FRAMEWORKS: TestFramework[] = ["ctest", "kratos-python"];
const VERDICTS: RevisionVerdict[] = ["good", "bad", "unbuildable", "flaky", "skip"];

function parseString(value: unknown, path: string, maxLength = 500): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 500): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function parseStringList(value: unknown, path: string, maxItems = 200, maxLength = 200): string[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be an array of strings.`);
  if (value.length > maxItems) throw new Error(`${path} is limited to ${maxItems} entries.`);
  return value.map((item, index) => parseString(item, `${path}[${index}]`, maxLength));
}
function parseTolerance(value: unknown, path: string): { absolute: number | null; relativePercent: number | null; formula: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} must be an object.`);
  const record = value as unknown as Record<string, unknown>;
  let absolute: number | null = null;
  let relativePercent: number | null = null;
  if (record.absolute !== undefined) {
    if (!nonNegative(record.absolute)) throw new Error(`${path}.absolute must be a non-negative finite number.`);
    absolute = record.absolute as number;
  }
  if (record.relativePercent !== undefined) {
    if (!nonNegative(record.relativePercent)) throw new Error(`${path}.relativePercent must be a non-negative finite number.`);
    relativePercent = record.relativePercent as number;
  }
  if (absolute === null && relativePercent === null) throw new Error(`${path} needs absolute and/or relativePercent.`);
  const formula = `allowedDeviation = ${absolute ?? 0}+(${relativePercent ?? 0}/100)×|baselineValue|; pass when |value−baselineValue| <= allowedDeviation`;
  return { absolute, relativePercent, formula };
}
function allowedDeviationFor(baseline: number, tolerance: { absolute: number | null; relativePercent: number | null }): number {
  return round((tolerance.absolute ?? 0) + ((tolerance.relativePercent ?? 0) / 100) * Math.abs(baseline));
}

export function evaluateRegressionBisection(options: RegressionBisectionOptions): RegressionBisectionReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Regression-bisection arguments must be an object.");
  if (!Array.isArray(options.suites) || options.suites.length < 1) throw new Error("suites needs at least one suite.");
  if (options.suites.length > 200) throw new Error("suites is limited to 200 entries.");
  const testNames = new Set<string>();
  let totalTests = 0;
  const suites = options.suites.map((raw, index) => {
    const path = `suites[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const sr = raw as unknown as Record<string, unknown>;
    const application = parseString(sr.application, `${path}.application`, 200);
    if (!FRAMEWORKS.includes(sr.framework as TestFramework)) throw new Error(`${path}.framework must be ctest or kratos-python.`);
    const framework = sr.framework as TestFramework;
    if (!Array.isArray(sr.tests) || sr.tests.length < 1) throw new Error(`${path}.tests needs at least one test.`);
    if (sr.tests.length > 5000) throw new Error(`${path}.tests is limited to 5000 entries.`);
    const tests = sr.tests.map((rawTest, testIndex) => {
      const tp = `${path}.tests[${testIndex}]`;
      if (!rawTest || typeof rawTest !== "object" || Array.isArray(rawTest)) throw new Error(`${tp} must be an object.`);
      const tr = rawTest as unknown as Record<string, unknown>;
      const name = parseString(tr.name, `${tp}.name`, 300);
      if (testNames.has(name)) throw new Error(`Duplicate test name "${name}" across suites; use unique test names.`);
      testNames.add(name);
      const tags = tr.tags === undefined ? [] : parseStringList(tr.tags, `${tp}.tags`, 100, 100);
      const description = parseOptionalString(tr.description, `${tp}.description`, 500);
      totalTests++;
      return { name, tags, description };
    });
    return { application, framework, tests };
  });
  if (totalTests > 20000) throw new Error("Total tests are limited to 20000 entries.");

  // Selection and test-explorer grouping.
  const selectionRaw = options.selection;
  let applicationFilter: string | null = null;
  let frameworkFilter: TestFramework | null = null;
  let testNameFilter: string | null = null;
  let action: "run" | "debug" = "run";
  let filters: string[] = [];
  if (selectionRaw !== undefined) {
    if (!selectionRaw || typeof selectionRaw !== "object" || Array.isArray(selectionRaw)) throw new Error("selection must be an object when given.");
    const sel = selectionRaw as unknown as Record<string, unknown>;
    applicationFilter = parseOptionalString(sel.application, "selection.application", 200);
    if (sel.framework !== undefined && sel.framework !== null) {
      if (!FRAMEWORKS.includes(sel.framework as TestFramework)) throw new Error("selection.framework must be ctest or kratos-python.");
      frameworkFilter = sel.framework as TestFramework;
    }
    testNameFilter = parseOptionalString(sel.testName, "selection.testName", 300);
    if (sel.action !== undefined && sel.action !== null) {
      if (sel.action !== "run" && sel.action !== "debug") throw new Error("selection.action must be run or debug.");
      action = sel.action as "run" | "debug";
    }
    if (sel.filters !== undefined) filters = parseStringList(sel.filters, "selection.filters", 100, 100);
    if (applicationFilter !== null && !suites.some(suite => suite.application === applicationFilter)) throw new Error(`selection.application references unknown application "${applicationFilter}".`);
    if (testNameFilter !== null && !testNames.has(testNameFilter)) throw new Error(`selection.testName references unknown test "${testNameFilter}".`);
  }
  const suiteGroups = suites.map(suite => {
    const matchingTests = suite.tests.filter(test => {
      if (applicationFilter !== null && suite.application !== applicationFilter) return false;
      if (frameworkFilter !== null && suite.framework !== frameworkFilter) return false;
      if (testNameFilter !== null && test.name !== testNameFilter) return false;
      if (filters.length > 0 && !filters.every(filter => test.tags.includes(filter))) return false;
      return true;
    });
    const allTags = [...new Set(suite.tests.flatMap(test => test.tags))].sort();
    return {
      application: suite.application, framework: suite.framework, testCount: suite.tests.length, tags: allTags,
      tests: suite.tests.map(test => ({ name: test.name, tags: test.tags, description: test.description })),
      matchingTests,
    };
  });
  const selectedTests = suiteGroups.flatMap(group => group.matchingTests.map(test => ({ name: test.name, application: group.application, framework: group.framework })));
  const selectedTestNames = selectedTests.map(test => test.name);
  if (action === "debug") {
    if (selectedTests.length !== 1) throw new Error(`selection.action='debug' requires exactly one selected test; ${selectedTests.length} matched.`);
  }
  const selectedForDebug = action === "debug" ? selectedTests[0] : null;
  const debugPlan = selectedForDebug === null ? null : {
    testName: selectedForDebug.name, application: selectedForDebug.application, framework: selectedForDebug.framework,
    tool: selectedForDebug.framework === "ctest" ? "lldb" as const : "debugpy" as const,
    commandTemplate: selectedForDebug.framework === "ctest"
      ? `ctest --test-dir <build-directory> -R "^${selectedForDebug.name}$" --output-on-failure; attach lldb to the test executable`
      : `python -m debugpy --listen 5678 <driver.py> --test "${selectedForDebug.name}"`,
    requiresUserExecution: true as const,
  };
  const frameworkCounts: Record<string, number> = {};
  for (const suite of suites) frameworkCounts[suite.framework] = (frameworkCounts[suite.framework] ?? 0) + suite.tests.length;

  let regressionReport: RegressionBisectionReport["regression"] = null;
  if (options.regression !== undefined) {
    const raw = options.regression;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("regression must be an object when given.");
    const rr = raw as unknown as Record<string, unknown>;
    const testName = parseString(rr.testName, "regression.testName", 300);
    if (!testNames.has(testName)) throw new Error(`regression.testName references unknown test "${testName}".`);
    const tolerance = parseTolerance(rr.tolerance, "regression.tolerance");
    let explicitBaseline: number | null = null;
    if (rr.baselineValue !== undefined) {
      if (!finite(rr.baselineValue)) throw new Error("regression.baselineValue must be a finite number when given.");
      explicitBaseline = rr.baselineValue as number;
    }
    const explicitBaselineRevision = parseOptionalString(rr.baselineRevision, "regression.baselineRevision", 200);
    if (!Array.isArray(rr.revisions) || rr.revisions.length < 1) throw new Error("regression.revisions needs at least one revision.");
    if (rr.revisions.length > 500) throw new Error("regression.revisions is limited to 500 entries.");
    const revisionSet = new Set<string>();
    const revisions = rr.revisions.map((rawRevision, index) => {
      const path = `regression.revisions[${index}]`;
      if (!rawRevision || typeof rawRevision !== "object" || Array.isArray(rawRevision)) throw new Error(`${path} must be an object.`);
      const rv = rawRevision as unknown as Record<string, unknown>;
      const revision = parseString(rv.revision, `${path}.revision`, 200);
      if (revisionSet.has(revision)) throw new Error(`Duplicate revision "${revision}".`);
      revisionSet.add(revision);
      if (rv.build !== "succeeded" && rv.build !== "failed" && rv.build !== "skipped") throw new Error(`${path}.build must be succeeded, failed or skipped.`);
      const buildError = parseOptionalString(rv.buildError, `${path}.buildError`, 500);
      const rawResults = rv.testResults ?? [];
      if (!Array.isArray(rawResults)) throw new Error(`${path}.testResults must be an array when given.`);
      if (rawResults.length > 1000) throw new Error(`${path}.testResults is limited to 1000 entries.`);
      const resultNames = new Set<string>();
      const testResults = rawResults.map((rawResult, resultIndex) => {
        const rp = `${path}.testResults[${resultIndex}]`;
        if (!rawResult || typeof rawResult !== "object" || Array.isArray(rawResult)) throw new Error(`${rp} must be an object.`);
        const res = rawResult as unknown as Record<string, unknown>;
        const name = parseString(res.test, `${rp}.test`, 300);
        if (resultNames.has(name)) throw new Error(`Duplicate test result for "${name}" in revision "${revision}".`);
        resultNames.add(name);
        if (res.status !== "pass" && res.status !== "fail" && res.status !== "skip" && res.status !== "compile-error") throw new Error(`${rp}.status must be pass, fail, skip or compile-error.`);
        let value: number | null = null;
        if (res.value !== undefined && res.value !== null) {
          if (!finite(res.value)) throw new Error(`${rp}.value must be a finite number or null.`);
          value = res.value as number;
        }
        let repeats: Array<"pass" | "fail"> | undefined;
        if (res.repeats !== undefined) {
          if (!Array.isArray(res.repeats) || res.repeats.length < 1 || res.repeats.length > 100) throw new Error(`${rp}.repeats must list 1-100 pass/fail outcomes.`);
          repeats = res.repeats.map((item, repeatIndex) => {
            if (item !== "pass" && item !== "fail") throw new Error(`${rp}.repeats[${repeatIndex}] must be pass or fail.`);
            return item as "pass" | "fail";
          });
        }
        let measurements: number[] | undefined;
        if (res.measurements !== undefined) {
          if (!Array.isArray(res.measurements) || res.measurements.length < 2 || res.measurements.length > 1000) throw new Error(`${rp}.measurements must contain 2-1000 numbers.`);
          measurements = res.measurements.map((item, measurementIndex) => {
            if (!finite(item)) throw new Error(`${rp}.measurements[${measurementIndex}] must be a finite number.`);
            return item as number;
          });
        }
        return { test: name, status: res.status as "pass" | "fail" | "skip" | "compile-error", value, repeats, measurements };
      });
      return { revision, build: rv.build as "succeeded" | "failed" | "skipped", buildError, testResults };
    });
    if (explicitBaselineRevision !== null && !revisionSet.has(explicitBaselineRevision)) throw new Error(`regression.baselineRevision references unknown revision "${explicitBaselineRevision}".`);

    const targetResultFor = (revision: typeof revisions[number]) => revision.testResults.find(result => result.test === testName) ?? null;
    const baselineRevisionRow = explicitBaselineRevision === null ? null : revisions.find(revision => revision.revision === explicitBaselineRevision) ?? null;
    let baselineValue: number | null = explicitBaseline;
    let baselineSource: RegressionReport["baselineSource"] = "unavailable";
    let baselineRevision: string | null = explicitBaselineRevision;
    if (explicitBaseline !== null) {
      baselineSource = "explicit-value";
    } else if (baselineRevisionRow !== null) {
      const result = targetResultFor(baselineRevisionRow);
      if (baselineRevisionRow.build !== "succeeded" || !result || result.value === null) throw new Error(`regression.baselineRevision "${baselineRevisionRow.revision}" has no finite measurement from a succeeded build.`);
      baselineValue = result.value;
      baselineSource = "explicit-revision";
    } else {
      const firstPass = revisions.find(revision => revision.build === "succeeded" && (() => { const result = targetResultFor(revision); return result !== null && result.status === "pass" && result.value !== null; })());
      if (firstPass) {
        baselineValue = targetResultFor(firstPass)?.value ?? null;
        baselineRevision = firstPass.revision;
        baselineSource = "first-passing-value";
      } else {
        const firstBuildable = revisions.find(revision => revision.build === "succeeded" && targetResultFor(revision)?.value !== null);
        if (firstBuildable) {
          baselineValue = targetResultFor(firstBuildable)?.value ?? null;
          baselineRevision = firstBuildable.revision;
          baselineSource = "first-buildable-value";
        } else {
          baselineValue = null;
          baselineRevision = null;
          baselineSource = "unavailable";
        }
      }
    }

    const observations: RegressionObservationRow[] = [];
    const compileFailures: Array<{ revision: string; message: string; kind: "build-failed" | "build-skipped" | "test-compile-error" }> = [];
    const flakyObservations: Array<{ revision: string; reason: string }> = [];
    let goodCount = 0;
    let badCount = 0;
    let skippedCount = 0;
    let missingCount = 0;
    for (let index = 0; index < revisions.length; index++) {
      const revision = revisions[index];
      if (revision.build === "failed" || revision.build === "skipped") {
        const kind = revision.build === "failed" ? "build-failed" as const : "build-skipped" as const;
        const message = revision.buildError ?? (revision.build === "failed" ? "Build failed." : "Build skipped.");
        if (revision.build === "failed") compileFailures.push({ revision: revision.revision, message, kind: "build-failed" });
        else skippedCount++;
        observations.push({
          revision: revision.revision, index, build: revision.build, classification: revision.build === "failed" ? "compile-failure" : "skipped",
          regressionKind: null, status: null, value: null, deviation: null, allowedDeviation: null, withinTolerance: null, reason: message,
        });
        continue;
      }
      const result = targetResultFor(revision);
      if (!result) {
        missingCount++;
        observations.push({
          revision: revision.revision, index, build: revision.build, classification: "missing", regressionKind: null,
          status: null, value: null, deviation: null, allowedDeviation: null, withinTolerance: null,
          reason: `No result for target test "${testName}" in revision "${revision.revision}".`,
        });
        continue;
      }
      if (result.status === "compile-error") {
        compileFailures.push({ revision: revision.revision, message: `Target test "${testName}" reported a compile-error result.`, kind: "test-compile-error" });
        observations.push({
          revision: revision.revision, index, build: revision.build, classification: "compile-failure", regressionKind: null,
          status: result.status, value: result.value, deviation: null, allowedDeviation: null, withinTolerance: null,
          reason: `Target test "${testName}" reported a compile-error result.`,
        });
        continue;
      }
      if (result.status === "skip") {
        skippedCount++;
        observations.push({
          revision: revision.revision, index, build: revision.build, classification: "skipped", regressionKind: null,
          status: result.status, value: result.value, deviation: null, allowedDeviation: null, withinTolerance: null,
          reason: `Target test "${testName}" was skipped.`,
        });
        continue;
      }
      const allowedDeviation = baselineValue === null ? null : allowedDeviationFor(baselineValue, tolerance);
      const classifyValue = (value: number | null): { within: boolean | null; deviation: number | null } => {
        if (value === null || baselineValue === null || allowedDeviation === null) return { within: null, deviation: null };
        const deviation = round(Math.abs(value - baselineValue));
        return { within: deviation <= allowedDeviation, deviation };
      };
      const valueCheck = classifyValue(result.value);
      let classification: RegressionObservationRow["classification"];
      let regressionKind: RegressionObservationRow["regressionKind"] = null;
      let reason: string | null = null;
      if (result.repeats && result.repeats.includes("pass") && result.repeats.includes("fail")) {
        classification = "flaky"; reason = "Repeated outcomes are mixed (pass/fail).";
      } else if (result.measurements && result.measurements.length >= 2) {
        const withinStatuses = result.measurements.map(measurement => classifyValue(measurement).within);
        if (withinStatuses.some(status => status === true) && withinStatuses.some(status => status === false)) {
          classification = "flaky"; reason = "Repeated measurements cross the declared tolerance (mixed within/outside values).";
        } else if (result.status === "fail") {
          classification = "bad"; regressionKind = withinStatuses.every(status => status === true) ? "status-failure" : "numerical";
          reason = "Target test status is fail.";
        } else if (withinStatuses.every(status => status === false)) {
          classification = "bad"; regressionKind = "numerical"; reason = "All repeated measurements exceed the declared tolerance.";
        } else {
          classification = "good";
        }
      } else if (result.status === "fail") {
        classification = "bad"; regressionKind = valueCheck.within === false ? "numerical" : "status-failure";
        reason = valueCheck.within === false ? "Measured value exceeds the declared tolerance and the target test status is fail." : "Target test status is fail.";
      } else if (valueCheck.within === false) {
        classification = "bad"; regressionKind = "numerical";
        reason = `Measured value ${round(result.value as number)} deviates from baseline ${round(baselineValue as number)} by ${round(valueCheck.deviation as number)} (allowed ${round(allowedDeviation as number)}).`;
      } else {
        classification = "good";
      }
      if (classification === "flaky" && reason !== null) flakyObservations.push({ revision: revision.revision, reason });
      if (classification === "good") goodCount++;
      if (classification === "bad") badCount++;
      observations.push({
        revision: revision.revision, index, build: revision.build, classification, regressionKind,
        status: result.status, value: result.value, deviation: valueCheck.deviation, allowedDeviation,
        withinTolerance: valueCheck.within, reason,
      });
    }

    const firstBad = observations.find(row => row.classification === "bad") ?? null;
    let firstRegression: RegressionReport["firstRegression"] = null;
    let interval: RegressionReport["interval"] = {
      available: false, reason: "No regression was observed.", lastGoodRevision: null, firstBadRevision: null,
      revisionsBetween: [], unbuildableBetween: [], flakyBetween: [], adjacent: false,
    };
    if (firstBad !== null) {
      const previousGood = observations.slice(0, firstBad.index).reverse().find(row => row.classification === "good") ?? null;
      const between = previousGood === null ? [] : observations.slice(previousGood.index + 1, firstBad.index);
      const unbuildableBetween = between.filter(row => row.classification === "compile-failure" || row.classification === "skipped").map(row => row.revision);
      const flakyBetween = between.filter(row => row.classification === "flaky").map(row => row.revision);
      firstRegression = {
        revision: firstBad.revision, index: firstBad.index, kind: firstBad.regressionKind ?? "status-failure",
        value: firstBad.value, baselineValue, deviation: firstBad.deviation, allowedDeviation: firstBad.allowedDeviation,
        withinTolerance: firstBad.withinTolerance, reason: firstBad.reason ?? "Regression detected.",
        previousGoodRevision: previousGood?.revision ?? null, unbuildableBetween, flakyBetween,
      };
      interval = {
        available: true, reason: null,
        lastGoodRevision: previousGood?.revision ?? null, firstBadRevision: firstBad.revision,
        revisionsBetween: between.map(row => row.revision), unbuildableBetween, flakyBetween,
        adjacent: previousGood !== null && firstBad.index === previousGood.index + 1,
      };
    } else {
      interval.reason = "No buildable deterministic observation failed the status check or exceeded the declared tolerance.";
    }
    regressionReport = {
      testName, tolerance: { absolute: tolerance.absolute, relativePercent: tolerance.relativePercent },
      toleranceFormula: tolerance.formula, baselineValue, baselineSource, baselineRevision, observations,
      compileFailures, flakyObservations, firstRegression, interval,
      summary: {
        revisionCount: revisions.length, goodCount, badCount, compileFailureCount: compileFailures.length,
        flakyCount: flakyObservations.length, skippedCount, missingCount, hasRegression: firstRegression !== null,
      },
    };
  }

  let bisectionReport: RegressionBisectionReport["bisection"] = null;
  if (options.bisection !== undefined) {
    const raw = options.bisection;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("bisection must be an object when given.");
    const br = raw as unknown as Record<string, unknown>;
    const testName = parseString(br.testName, "bisection.testName", 300);
    if (!testNames.has(testName)) throw new Error(`bisection.testName references unknown test "${testName}".`);
    if (!Array.isArray(br.orderedRevisions) || br.orderedRevisions.length < 1) throw new Error("bisection.orderedRevisions needs at least one revision.");
    if (br.orderedRevisions.length > 500) throw new Error("bisection.orderedRevisions is limited to 500 entries.");
    const orderedRevisions = br.orderedRevisions.map((item, index) => parseString(item, `bisection.orderedRevisions[${index}]`, 200));
    if (new Set(orderedRevisions).size !== orderedRevisions.length) throw new Error("bisection.orderedRevisions must not contain duplicate revisions.");
    const indexByRevision = new Map(orderedRevisions.map((revision, index) => [revision, index]));
    const rawObservations = br.observations ?? [];
    if (!Array.isArray(rawObservations)) throw new Error("bisection.observations must be an array when given.");
    if (rawObservations.length > 1000) throw new Error("bisection.observations is limited to 1000 entries.");
    const seenObserved = new Set<string>();
    const observations = rawObservations.map((item, index) => {
      const path = `bisection.observations[${index}]`;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${path} must be an object.`);
      const or = item as unknown as Record<string, unknown>;
      const revision = parseString(or.revision, `${path}.revision`, 200);
      if (!indexByRevision.has(revision)) throw new Error(`${path}.revision references unknown ordered revision "${revision}".`);
      if (seenObserved.has(revision)) throw new Error(`Duplicate bisection observation for revision "${revision}".`);
      seenObserved.add(revision);
      if (!VERDICTS.includes(or.verdict as RevisionVerdict)) throw new Error(`${path}.verdict must be good, bad, unbuildable, flaky or skip.`);
      let value: number | null = null;
      if (or.value !== undefined) {
        if (!finite(or.value)) throw new Error(`${path}.value must be a finite number when given.`);
        value = or.value as number;
      }
      const reason = parseOptionalString(or.reason, `${path}.reason`, 500);
      return { revision, index: indexByRevision.get(revision) as number, verdict: or.verdict as RevisionVerdict, value, reason };
    }).sort((a, b) => a.index - b.index);
    const maxRuns = br.maxRuns === undefined ? 5 : (() => { if (!integer(br.maxRuns) || (br.maxRuns as number) < 1 || (br.maxRuns as number) > 100) throw new Error("bisection.maxRuns must be an integer from 1 to 100."); return br.maxRuns as number; })();
    let runsUsed = observations.length;
    if (br.runsUsed !== undefined) {
      if (!integer(br.runsUsed) || (br.runsUsed as number) < 0) throw new Error("bisection.runsUsed must be a non-negative integer.");
      runsUsed = br.runsUsed as number;
    }
    const runsRemaining = Math.max(0, maxRuns - runsUsed);
    const observedByRevision = new Map(observations.map(observation => [observation.revision, observation]));
    const firstBad = observations.find(observation => observation.verdict === "bad") ?? null;
    const goodBeforeBad = firstBad === null ? null : observations.filter(observation => observation.verdict === "good" && observation.index < firstBad.index).slice(-1)[0] ?? null;
    let status: BisectionResult["status"];
    let statusReason: string;
    let converged = false;
    let nextRevision: string | null = null;
    let proposedRun: BisectionResult["proposedRun"] = null;
    let revisionsBetween: string[] = [];
    let unobservedBetween: string[] = [];
    let unbuildableBetween: string[] = [];
    let flakyBetween: string[] = [];
    let estimatedRunsToConverge: number | null = null;
    if (firstBad === null) {
      status = "no-bad-observation";
      statusReason = "No bad observation is supplied yet; a regression has not been observed.";
    } else if (goodBeforeBad === null) {
      status = "unbracketed";
      const goodAfter = observations.some(observation => observation.verdict === "good" && observation.index > firstBad.index);
      statusReason = `No good observation precedes the first bad revision "${firstBad.revision}"${goodAfter ? " (good observations after a bad revision cannot bracket it)" : ""}; supply a known-good earlier revision.`;
    } else {
      const goodIndex = goodBeforeBad.index;
      const badIndex = firstBad.index;
      const betweenIndices: number[] = [];
      for (let index = goodIndex + 1; index < badIndex; index++) betweenIndices.push(index);
      revisionsBetween = betweenIndices.map(index => orderedRevisions[index]);
      unobservedBetween = betweenIndices.filter(index => !observedByRevision.has(orderedRevisions[index])).map(index => orderedRevisions[index]);
      unbuildableBetween = betweensWithVerdict(revisionsBetween, observedByRevision, "unbuildable");
      flakyBetween = betweensWithVerdict(revisionsBetween, observedByRevision, "flaky");
      if (goodIndex + 1 === badIndex) {
        converged = true;
        status = "converged";
        statusReason = `Bracketed regression between adjacent good revision "${goodBeforeBad.revision}" and bad revision "${firstBad.revision}".`;
      } else if (unobservedBetween.length === 0) {
        status = "unresolvable-between";
        statusReason = `All revisions between "${goodBeforeBad.revision}" and "${firstBad.revision}" are already observed as unbuildable/flaky/skip; no unobserved midpoint can be tested to narrow the interval.`;
      } else {
        const midpoint = (goodIndex + badIndex) / 2;
        const bestIndex = betweenIndices
          .filter(index => !observedByRevision.has(orderedRevisions[index]))
          .sort((a, b) => Math.abs(a - midpoint) - Math.abs(b - midpoint) || a - b)[0];
        nextRevision = orderedRevisions[bestIndex];
        estimatedRunsToConverge = Math.ceil(Math.log2(badIndex - goodIndex));
        if (runsRemaining === 0) {
          status = "budget-exhausted";
          statusReason = `Bounded run budget exhausted (${runsUsed}/${maxRuns} runs used); next midpoint "${nextRevision}" is proposed but not run.`;
        } else {
          status = "next-run-proposed";
          statusReason = `Next midpoint "${nextRevision}" lies between good "${goodBeforeBad.revision}" (index ${goodIndex}) and bad "${firstBad.revision}" (index ${badIndex}); run requires approval.`;
          proposedRun = {
            revision: nextRevision, requiresApproval: true, executed: false, runsRemaining,
            reason: `Bounded bisection step to narrow the regression interval between "${goodBeforeBad.revision}" and "${firstBad.revision}".`,
          };
        }
      }
    }
    bisectionReport = {
      testName, orderedRevisions, observations,
      interval: {
        goodRevision: goodBeforeBad?.revision ?? null, goodIndex: goodBeforeBad?.index ?? null,
        badRevision: firstBad?.revision ?? null, badIndex: firstBad?.index ?? null,
        revisionsBetween, unobservedBetween, unbuildableBetween, flakyBetween, adjacent: converged,
      },
      converged, status, statusReason, nextRevision, proposedRun,
      budget: { maxRuns, runsUsed, runsRemaining }, estimatedRunsToConverge,
    };
  }

  // Findings.
  const findings: string[] = [];
  findings.push(`Test explorer: ${suites.length} suite(s), ${totalTests} test(s) across ${new Set(suites.map(suite => suite.application)).size} application(s); selection matched ${selectedTests.length} test(s).`);
  for (const [framework, count] of Object.entries(frameworkCounts)) findings.push(`Framework ${framework}: ${count} test(s).`);
  if (debugPlan) findings.push(`Debug plan for "${debugPlan.testName}" (${debugPlan.framework}, ${debugPlan.application}): ${debugPlan.tool} command template is advisory and requires user execution.`);
  if (regressionReport) {
    findings.push(`Regression check for "${regressionReport.testName}": ${regressionReport.summary.revisionCount} revision(s), baseline ${regressionReport.baselineValue === null ? "unavailable" : round(regressionReport.baselineValue)} (${regressionReport.baselineSource}), good ${regressionReport.summary.goodCount}, bad ${regressionReport.summary.badCount}, compile failures ${regressionReport.summary.compileFailureCount}, flaky ${regressionReport.summary.flakyCount}, skipped ${regressionReport.summary.skippedCount}, missing ${regressionReport.summary.missingCount}.`);
    for (const failure of regressionReport.compileFailures) findings.push(`Compile/unbuildable failure in revision "${failure.revision}" (${failure.kind}): ${failure.message}`);
    for (const flaky of regressionReport.flakyObservations) findings.push(`Flaky observation in revision "${flaky.revision}" kept separate from deterministic regression: ${flaky.reason}`);
    if (regressionReport.firstRegression) {
      const fr = regressionReport.firstRegression;
      findings.push(`First regression at revision "${fr.revision}" (${fr.kind})${fr.previousGoodRevision ? ` after good revision "${fr.previousGoodRevision}"` : " with no preceding good revision"}: ${fr.reason}${fr.unbuildableBetween.length > 0 ? ` Unbuildable/flaky revisions between: ${[...fr.unbuildableBetween, ...fr.flakyBetween].join(", ")}.` : ""}`);
    } else findings.push("No regression detected: every buildable deterministic observation passed its status check and stayed within tolerance.");
  }
  if (bisectionReport) {
    findings.push(`Bisection for "${bisectionReport.testName}": ${bisectionReport.status} — ${bisectionReport.statusReason}`);
    if (bisectionReport.proposedRun) findings.push(`Proposed bounded run for revision "${bisectionReport.proposedRun.revision}" (requires approval, not executed); runs remaining ${bisectionReport.proposedRun.runsRemaining}.`);
  }
  if (regressionReport && regressionReport.baselineValue === null) findings.push("No finite baseline value was available for a numerical tolerance comparison; status pass/fail outcomes were still tracked.");

  return {
    version: 1,
    testExplorer: {
      suites: suiteGroups.map(group => ({ application: group.application, framework: group.framework, testCount: group.testCount, tags: group.tags, tests: group.tests })),
      applicationCount: new Set(suites.map(suite => suite.application)).size,
      frameworkCounts,
      filters: { application: applicationFilter, framework: frameworkFilter, testName: testNameFilter, action, filters },
      selectedTestNames, selectedCount: selectedTests.length, debugPlan,
    },
    regression: regressionReport,
    bisection: bisectionReport,
    executionAllowed: false,
    findings,
    formula: `Test suites group explicit tests by application and framework (ctest or kratos-python); selection filters additionally by application/framework/testName/tag filters, and a debug action requires exactly one selected test. For regression, tolerance allowedDeviation = (absolute ?? 0) + (relativePercent ?? 0)/100 × |baselineValue|; baselineValue comes from explicit baselineValue, else the explicit baselineRevision's finite succeeded-build measurement, else the earliest passed finite measurement, else the earliest finite succeeded-build measurement (status pass/fail still tracked if no numeric baseline). Each revision's target test is checked in oldest-to-newest order: a failed/skipped build or compile-error target result is a compile/unbuildable failure, a skip is skipped, a missing result is missing; mixed pass/fail repeats or repeated measurements with some within and some outside tolerance are flaky and excluded from deterministic regression, otherwise status fail is bad (numerical when deviation exceeds tolerance, else status-failure) and status pass with deviation > allowedDeviation is bad numerical. firstRegression is the earliest bad deterministic observation, with previousGoodRevision and any compile/skipped/flaky revisions strictly between. For bounded bisection, orderedRevisions is indexed oldest-to-newest and observations map each tested revision to good/bad/unbuildable/flaky/skip; firstBad is the earliest bad observation, goodBeforeBad is the latest good before it, unobservedBetween are indices strictly between that are not observed, and nextRevision is the unobserved midpoint nearest (goodIndex+badIndex)/2. Adjacent good/bad converges; no unobserved midpoint yields unresolvable-between; runsRemaining = max(0,maxRuns−runsUsed default observations.length) yields budget-exhausted when zero or a proposedRun (requiresApproval=true, executed=false) when positive.`,
    assumptions: [
      "Suites, tests, revision build results, test outcomes, values/repeats/measurements, tolerances and bisection observations are explicit caller-supplied records; the tool executes no CTest, Kratos Python test, debugger, build or bisection run, reads no checkout and treats revision order as given.",
      "Test names are required unique across supplied suites so a target testName resolves unambiguously. A debug plan is an advisory command template for lldb (ctest) or debugpy (kratos-python) and does not imply a configured build directory, driver or successful attach.",
      "Tolerance combines additive absolute and relative-percent terms against |baselineValue| (allowedDeviation = absolute + relativePercent/100×|baselineValue|); values will be compared by rounding to 12 significant digits. If no baseline value exists, numerical comparisons are unavailable but pass/fail status is still classified.",
      "Repeated outcomes with both pass and fail or repeated measurements straddling the tolerance are flaky and kept separate from deterministic regression detection. Build failed/skipped and compile-error outcomes are unbuildable/compile failures and do not count as good or bad numerical points; missing/skipped target results are reported separately.",
      "Bisection observations are explicit verdicts, not numeric tolerance tests, and unobserved revisions are assumed not to have been tested yet (they may be unbuildable in reality). Budget accounting uses runsUsed (defaulting to observations.length) against maxRuns and never executes a proposed run; unbuildableBetween/flakyBetween list already-observed intervening revisions.",
    ],
    exclusions: [
      "No numerical regression bisection is run automatically over a real repository, no checkout/build/test/debug command is executed, no source revision graph (branches/merges) is resolved and order is assumed linear as supplied.",
      "Regression detection covers one target test and one scalar value/status per revision; it does not collect CTest XML/Kratos logs, aggregate multi-metric tolerances, fit trends, handle missing baseline interpolation or prove that a status failure is caused by code rather than environment/flaky behaviour.",
      "Flakiness detection is limited to explicit mixed repeated outcomes or measurements straddling tolerance and never reruns a test; a single noisy measurement can be misclassified, and compile failures/unbuildable midpoints cannot be skipped over to assert that no hidden regression exists between non-adjacent good and bad revisions.",
      "Bisection status relies on explicit good/bad observations and assumes good later revisions do not precede a bad one in a monotonic regression; it does not test unobserved revisions, retry unbuildable/flaky revisions or automatically choose a different test/fixture or clean up the disposable checkout.",
    ],
  };
}

function betweensWithVerdict(revisionsBetween: string[], observedByRevision: Map<string, { verdict: RevisionVerdict }>, verdict: RevisionVerdict): string[] {
  return revisionsBetween.filter(revision => observedByRevision.get(revision)?.verdict === verdict);
}
export function regressionBisectionTool(): AppTool {
  return {
    name: "app__run_regression_bisection",
    description:
      "Read-only test-explorer grouping, numerical regression detection and bounded bisection planner. Groups explicit CTest/Kratos-Python suites by application, resolves test selections and advisory lldb/debugpy debug command templates, scans oldest-to-newest revision histories for the first tolerance-crossing or status-failing deterministic observation, tracks compile/unbuildable failures and flaky mixed outcomes separately, reports the good/bad interval (including unbuildable/flaky midpoints), and summarises remaining interval/unobserved midpoints with a confirmation-only bounded run within maxRuns. Never runs tests, builds or debuggers.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["suites"],
      properties: {
        suites: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["application", "framework", "tests"],
            properties: {
              application: { type: "string", minLength: 1 },
              framework: { type: "string", enum: ["ctest", "kratos-python"] },
              tests: {
                type: "array", minItems: 1, maxItems: 5000,
                items: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1 }, tags: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } }, description: { type: "string", minLength: 1 } } },
              },
            },
          },
        },
        selection: {
          type: "object", additionalProperties: false,
          properties: {
            application: { type: "string", minLength: 1 }, framework: { type: "string", enum: ["ctest", "kratos-python"] },
            testName: { type: "string", minLength: 1 }, action: { type: "string", enum: ["run", "debug"] },
            filters: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
          },
        },
        regression: {
          type: "object", additionalProperties: false, required: ["testName", "tolerance", "revisions"],
          properties: {
            testName: { type: "string", minLength: 1 },
            tolerance: { type: "object", additionalProperties: false, properties: { absolute: { type: "number", minimum: 0 }, relativePercent: { type: "number", minimum: 0 } } },
            baselineValue: { type: "number" }, baselineRevision: { type: "string", minLength: 1 },
            revisions: {
              type: "array", minItems: 1, maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["revision", "build"],
                properties: {
                  revision: { type: "string", minLength: 1 }, build: { type: "string", enum: ["succeeded", "failed", "skipped"] },
                  buildError: { type: "string", minLength: 1 },
                  testResults: {
                    type: "array", maxItems: 1000,
                    items: {
                      type: "object", additionalProperties: false, required: ["test", "status"],
                      properties: {
                        test: { type: "string", minLength: 1 }, status: { type: "string", enum: ["pass", "fail", "skip", "compile-error"] },
                        value: { type: ["number", "null"] }, repeats: { type: "array", minItems: 1, maxItems: 100, items: { type: "string", enum: ["pass", "fail"] } },
                        measurements: { type: "array", minItems: 2, maxItems: 1000, items: { type: "number" } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        bisection: {
          type: "object", additionalProperties: false, required: ["testName", "orderedRevisions"],
          properties: {
            testName: { type: "string", minLength: 1 },
            orderedRevisions: { type: "array", minItems: 1, maxItems: 500, items: { type: "string", minLength: 1 } },
            observations: {
              type: "array", maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["revision", "verdict"],
                properties: { revision: { type: "string", minLength: 1 }, verdict: { type: "string", enum: ["good", "bad", "unbuildable", "flaky", "skip"] }, value: { type: "number" }, reason: { type: "string", minLength: 1 } },
              },
            },
            maxRuns: { type: "integer", minimum: 1, maximum: 100 }, runsUsed: { type: "integer", minimum: 0 },
          },
        },
      },
    },
    invoke: async (args) => evaluateRegressionBisection(args as unknown as RegressionBisectionOptions),
  };
}
