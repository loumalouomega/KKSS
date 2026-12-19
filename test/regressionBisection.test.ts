import { describe, expect, it } from "vitest";
import {
  evaluateRegressionBisection,
  regressionBisectionTool,
  type RegressionBisectionOptions,
  type TestSuiteInput,
} from "../app/main/services/workflows/regressionBisection";

const suites: TestSuiteInput[] = [
  {
    application: "KratosCore", framework: "ctest",
    tests: [
      { name: "beam_test", tags: ["structural", "unit"], description: "Cantilever regression" },
      { name: "thermal_test", tags: ["thermal"] },
    ],
  },
  {
    application: "KratosFluid", framework: "kratos-python",
    tests: [{ name: "channel_test", tags: ["fluid", "regression"] }],
  },
];

describe("test explorer and numerical regression bisection", () => {
  it("groups CTest/Kratos-Python suites by application, filters selections and builds an advisory debug plan", () => {
    const report = evaluateRegressionBisection({
      suites,
      selection: { application: "KratosCore", framework: "ctest", testName: "beam_test", action: "debug", filters: ["structural"] },
    });
    expect(report.version).toBe(1);
    expect(report.testExplorer).toMatchObject({
      applicationCount: 2,
      frameworkCounts: { ctest: 2, "kratos-python": 1 },
      filters: { application: "KratosCore", framework: "ctest", testName: "beam_test", action: "debug", filters: ["structural"] },
      selectedTestNames: ["beam_test"], selectedCount: 1,
    });
    expect(report.testExplorer.suites.map(group => [group.application, group.framework, group.testCount, group.tags])).toEqual([
      ["KratosCore", "ctest", 2, ["structural", "thermal", "unit"]],
      ["KratosFluid", "kratos-python", 1, ["fluid", "regression"]],
    ]);
    expect(report.testExplorer.suites[0].tests).toContainEqual({ name: "beam_test", tags: ["structural", "unit"], description: "Cantilever regression" });
    expect(report.testExplorer.debugPlan).toEqual({
      testName: "beam_test", application: "KratosCore", framework: "ctest", tool: "lldb",
      commandTemplate: 'ctest --test-dir <build-directory> -R "^beam_test$" --output-on-failure; attach lldb to the test executable',
      requiresUserExecution: true,
    });
    expect(report.regression).toBeNull();
    expect(report.bisection).toBeNull();
    expect(report.executionAllowed).toBe(false);
    expect(report.findings).toContain("Test explorer: 2 suite(s), 3 test(s) across 2 application(s); selection matched 1 test(s).");
    expect(report.findings).toContain("Framework ctest: 2 test(s).");
    expect(report.findings).toContain('Debug plan for "beam_test" (ctest, KratosCore): lldb command template is advisory and requires user execution.');
    expect(report.formula).toMatch(/Test suites group explicit tests by application and framework/);
    expect(report.assumptions.join(" ")).toMatch(/Test names are required unique across supplied suites/);
    expect(report.exclusions.join(" ")).toMatch(/No numerical regression bisection is run automatically/);

    const pythonDebug = evaluateRegressionBisection({
      suites, selection: { testName: "channel_test", action: "debug" },
    });
    expect(pythonDebug.testExplorer.debugPlan).toMatchObject({ framework: "kratos-python", tool: "debugpy", application: "KratosFluid" });
    expect(pythonDebug.testExplorer.debugPlan?.commandTemplate).toContain('python -m debugpy --listen 5678 <driver.py> --test "channel_test"');
    expect(pythonDebug.testExplorer.selectedTestNames).toEqual(["channel_test"]);
  });

  it("detects the first tolerance/status regression while tracking compile failures and flaky observations separately", () => {
    const options: RegressionBisectionOptions = {
      suites,
      regression: {
        testName: "beam_test",
        tolerance: { absolute: 0.005, relativePercent: 1 },
        revisions: [
          { revision: "r1", build: "succeeded", testResults: [{ test: "beam_test", status: "pass", value: 100 }] },
          { revision: "r2", build: "failed", buildError: "fatal error: missing header" },
          { revision: "r3", build: "succeeded", testResults: [{ test: "beam_test", status: "pass", value: 100.2, repeats: ["pass", "fail"] }] },
          { revision: "r4", build: "succeeded", testResults: [{ test: "beam_test", status: "pass", value: 102, measurements: [100.1, 104.5] }] },
          { revision: "r5", build: "succeeded", testResults: [{ test: "beam_test", status: "pass", value: 103.5 }] },
          { revision: "r6", build: "succeeded", testResults: [{ test: "thermal_test", status: "pass", value: 10 }] },
          { revision: "r7", build: "skipped", buildError: "skipped on CI" },
        ],
      },
    };
    const report = evaluateRegressionBisection(options);
    const regression = report.regression!;
    expect(regression.testName).toBe("beam_test");
    expect(regression.tolerance).toEqual({ absolute: 0.005, relativePercent: 1 });
    expect(regression.toleranceFormula).toBe("allowedDeviation = 0.005+(1/100)×|baselineValue|; pass when |value−baselineValue| <= allowedDeviation");
    expect(regression.baselineValue).toBe(100);
    expect(regression.baselineSource).toBe("first-passing-value");
    expect(regression.baselineRevision).toBe("r1");
    expect(regression.observations.map(row => [row.revision, row.classification, row.regressionKind, row.withinTolerance])).toEqual([
      ["r1", "good", null, true],
      ["r2", "compile-failure", null, null],
      ["r3", "flaky", null, true],
      ["r4", "flaky", null, false],
      ["r5", "bad", "numerical", false],
      ["r6", "missing", null, null],
      ["r7", "skipped", null, null],
    ]);
    expect(regression.observations[4]).toMatchObject({
      revision: "r5", build: "succeeded", status: "pass", value: 103.5, deviation: 3.5,
      allowedDeviation: 1.005, withinTolerance: false,
      reason: "Measured value 103.5 deviates from baseline 100 by 3.5 (allowed 1.005).",
    });
    expect(regression.compileFailures).toEqual([
      { revision: "r2", message: "fatal error: missing header", kind: "build-failed" },
    ]);
    expect(regression.flakyObservations).toEqual([
      { revision: "r3", reason: "Repeated outcomes are mixed (pass/fail)." },
      { revision: "r4", reason: "Repeated measurements cross the declared tolerance (mixed within/outside values)." },
    ]);
    expect(regression.firstRegression).toEqual({
      revision: "r5", index: 4, kind: "numerical", value: 103.5, baselineValue: 100,
      deviation: 3.5, allowedDeviation: 1.005, withinTolerance: false,
      reason: "Measured value 103.5 deviates from baseline 100 by 3.5 (allowed 1.005).",
      previousGoodRevision: "r1", unbuildableBetween: ["r2"], flakyBetween: ["r3", "r4"],
    });
    expect(regression.interval).toEqual({
      available: true, reason: null, lastGoodRevision: "r1", firstBadRevision: "r5",
      revisionsBetween: ["r2", "r3", "r4"], unbuildableBetween: ["r2"], flakyBetween: ["r3", "r4"], adjacent: false,
    });
    expect(regression.summary).toEqual({
      revisionCount: 7, goodCount: 1, badCount: 1, compileFailureCount: 1, flakyCount: 2,
      skippedCount: 1, missingCount: 1, hasRegression: true,
    });
    expect(report.findings).toContain('Compile/unbuildable failure in revision "r2" (build-failed): fatal error: missing header');
    expect(report.findings).toContain('Flaky observation in revision "r3" kept separate from deterministic regression: Repeated outcomes are mixed (pass/fail).');
    expect(report.findings.some(finding => finding.startsWith('First regression at revision "r5" (numerical) after good revision "r1": Measured value 103.5') && finding.includes("Unbuildable/flaky revisions between: r2, r3, r4."))).toBe(true);

    const explicitBaseline = evaluateRegressionBisection({
      ...options,
      regression: {
        testName: "beam_test",
        tolerance: { absolute: 1 },
        baselineRevision: "r1",
        revisions: [
          { revision: "r1", build: "succeeded", testResults: [{ test: "beam_test", status: "pass", value: 50 }] },
          { revision: "r2", build: "succeeded", testResults: [{ test: "beam_test", status: "fail", value: 50.5 }] },
        ],
      },
    });
    expect(explicitBaseline.regression).toMatchObject({
      baselineValue: 50, baselineSource: "explicit-revision", baselineRevision: "r1",
    });
    expect(explicitBaseline.regression!.firstRegression).toEqual({
      revision: "r2", index: 1, kind: "status-failure", value: 50.5, baselineValue: 50,
      deviation: 0.5, allowedDeviation: 1, withinTolerance: true, reason: "Target test status is fail.",
      previousGoodRevision: "r1", unbuildableBetween: [], flakyBetween: [],
    });
    expect(explicitBaseline.regression!.interval).toMatchObject({ available: true, adjacent: true, revisionsBetween: [] });

    const noRegression = evaluateRegressionBisection({
      suites,
      regression: {
        testName: "beam_test", tolerance: { absolute: 0.5 },
        revisions: [
          { revision: "r1", build: "succeeded", testResults: [{ test: "beam_test", status: "pass", value: 10 }] },
          { revision: "r2", build: "succeeded", testResults: [{ test: "beam_test", status: "pass", value: 10.2 }] },
        ],
      },
    });
    expect(noRegression.regression!.firstRegression).toBeNull();
    expect(noRegression.regression!.interval).toMatchObject({ available: false, reason: "No buildable deterministic observation failed the status check or exceeded the declared tolerance." });
    expect(noRegression.findings).toContain("No regression detected: every buildable deterministic observation passed its status check and stayed within tolerance.");
  });

  it("plans bounded bisection runs over sparse observations, handles unbuildable midpoints, budget exhaustion and convergence", () => {
    const base: RegressionBisectionOptions = {
      suites,
      bisection: {
        testName: "beam_test", orderedRevisions: ["r0", "r1", "r2", "r3", "r4", "r5"], maxRuns: 5,
        observations: [
          { revision: "r0", verdict: "good" },
          { revision: "r2", verdict: "unbuildable", reason: "does not compile" },
          { revision: "r5", verdict: "bad", reason: "quantity tolerance exceeded" },
        ],
      },
    };
    const proposed = evaluateRegressionBisection(base);
    expect(proposed.bisection).toEqual({
      testName: "beam_test",
      orderedRevisions: ["r0", "r1", "r2", "r3", "r4", "r5"],
      observations: [
        { revision: "r0", index: 0, verdict: "good", value: null, reason: null },
        { revision: "r2", index: 2, verdict: "unbuildable", value: null, reason: "does not compile" },
        { revision: "r5", index: 5, verdict: "bad", value: null, reason: "quantity tolerance exceeded" },
      ],
      interval: {
        goodRevision: "r0", goodIndex: 0, badRevision: "r5", badIndex: 5,
        revisionsBetween: ["r1", "r2", "r3", "r4"], unobservedBetween: ["r1", "r3", "r4"],
        unbuildableBetween: ["r2"], flakyBetween: [], adjacent: false,
      },
      converged: false, status: "next-run-proposed",
      statusReason: 'Next midpoint "r3" lies between good "r0" (index 0) and bad "r5" (index 5); run requires approval.',
      nextRevision: "r3",
      proposedRun: {
        revision: "r3", requiresApproval: true, executed: false, runsRemaining: 2,
        reason: 'Bounded bisection step to narrow the regression interval between "r0" and "r5".',
      },
      budget: { maxRuns: 5, runsUsed: 3, runsRemaining: 2 },
      estimatedRunsToConverge: 3,
    });
    expect(proposed.findings).toContain('Bisection for "beam_test": next-run-proposed — Next midpoint "r3" lies between good "r0" (index 0) and bad "r5" (index 5); run requires approval.');
    expect(proposed.findings).toContain('Proposed bounded run for revision "r3" (requires approval, not executed); runs remaining 2.');

    const budgetExhausted = evaluateRegressionBisection({ ...base, bisection: { ...base.bisection!, maxRuns: 3 } });
    expect(budgetExhausted.bisection).toMatchObject({
      status: "budget-exhausted", converged: false, nextRevision: "r3", proposedRun: null,
      budget: { maxRuns: 3, runsUsed: 3, runsRemaining: 0 },
      statusReason: 'Bounded run budget exhausted (3/3 runs used); next midpoint "r3" is proposed but not run.',
    });

    const converged = evaluateRegressionBisection({
      suites,
      bisection: {
        testName: "beam_test", orderedRevisions: ["r0", "r1", "r2"],
        observations: [{ revision: "r0", verdict: "good" }, { revision: "r1", verdict: "bad" }],
      },
    });
    expect(converged.bisection).toMatchObject({
      converged: true, status: "converged", nextRevision: null, proposedRun: null,
      statusReason: 'Bracketed regression between adjacent good revision "r0" and bad revision "r1".',
      interval: { goodRevision: "r0", goodIndex: 0, badRevision: "r1", badIndex: 1, revisionsBetween: [], adjacent: true },
      estimatedRunsToConverge: null,
    });

    const unresolvable = evaluateRegressionBisection({
      suites,
      bisection: {
        testName: "beam_test", orderedRevisions: ["r0", "r1", "r2"],
        observations: [
          { revision: "r0", verdict: "good" }, { revision: "r1", verdict: "unbuildable" }, { revision: "r2", verdict: "bad" },
        ],
      },
    });
    expect(unresolvable.bisection).toMatchObject({
      status: "unresolvable-between", converged: false, nextRevision: null, proposedRun: null,
      statusReason: 'All revisions between "r0" and "r2" are already observed as unbuildable/flaky/skip; no unobserved midpoint can be tested to narrow the interval.',
      interval: { unobservedBetween: [], unbuildableBetween: ["r1"], flakyBetween: [] },
    });

    const unbracketed = evaluateRegressionBisection({
      suites,
      bisection: {
        testName: "beam_test", orderedRevisions: ["r0", "r1"],
        observations: [{ revision: "r0", verdict: "bad" }, { revision: "r1", verdict: "good" }],
      },
    });
    expect(unbracketed.bisection).toMatchObject({
      status: "unbracketed",
      statusReason: 'No good observation precedes the first bad revision "r0" (good observations after a bad revision cannot bracket it); supply a known-good earlier revision.',
      interval: { goodRevision: null, goodIndex: null, badRevision: "r0", badIndex: 0 },
    });

    const noBad = evaluateRegressionBisection({
      suites,
      bisection: { testName: "beam_test", orderedRevisions: ["r0"], observations: [{ revision: "r0", verdict: "good" }] },
    });
    expect(noBad.bisection).toMatchObject({
      status: "no-bad-observation",
      statusReason: "No bad observation is supplied yet; a regression has not been observed.",
      nextRevision: null, proposedRun: null,
    });
  });

  it("validates suites, selections, regression histories, bisection inputs and exposes the read-class tool", async () => {
    const valid = (): RegressionBisectionOptions => ({ suites });
    expect(() => evaluateRegressionBisection(null as never)).toThrow(/must be an object/);
    expect(() => evaluateRegressionBisection({ suites: [] })).toThrow(/at least one suite/);
    const suite = suites[0];
    expect(() => evaluateRegressionBisection({ suites: [null as never] })).toThrow(/must be an object/);
    expect(() => evaluateRegressionBisection({ suites: [{ ...suite, application: "" }] })).toThrow(/application/);
    expect(() => evaluateRegressionBisection({ suites: [{ ...suite, framework: "pytest" as never }] })).toThrow(/framework must be/);
    expect(() => evaluateRegressionBisection({ suites: [{ ...suite, tests: [] }] })).toThrow(/at least one test/);
    expect(() => evaluateRegressionBisection({ suites: [{ ...suite, tests: [null as never] }] })).toThrow(/must be an object/);
    expect(() => evaluateRegressionBisection({ suites: [{ ...suite, tests: [{ name: "" }] }] })).toThrow(/name/);
    expect(() => evaluateRegressionBisection({ suites: [{ ...suite, tests: [{ name: "x", tags: {} as never }] }] })).toThrow(/tags must be an array/);
    expect(() => evaluateRegressionBisection({ suites: [{ ...suite, tests: [{ name: "x", tags: [""] }] }] })).toThrow(/tags\[0\]/);
    expect(() => evaluateRegressionBisection({ suites: [suite, suite] })).toThrow(/Duplicate test name/);
    expect(() => evaluateRegressionBisection({ ...valid(), selection: null as never })).toThrow(/selection must be an object/);
    expect(() => evaluateRegressionBisection({ ...valid(), selection: { application: "ghost" } })).toThrow(/unknown application/);
    expect(() => evaluateRegressionBisection({ ...valid(), selection: { framework: "pytest" as never } })).toThrow(/framework must be/);
    expect(() => evaluateRegressionBisection({ ...valid(), selection: { testName: "ghost" } })).toThrow(/unknown test/);
    expect(() => evaluateRegressionBisection({ ...valid(), selection: { action: "attach" as never } })).toThrow(/action must be run or debug/);
    expect(() => evaluateRegressionBisection({ ...valid(), selection: { filters: "x" as never } })).toThrow(/filters must be an array/);
    expect(() => evaluateRegressionBisection({ ...valid(), selection: { action: "debug" } })).toThrow(/requires exactly one selected test/);
    expect(() => evaluateRegressionBisection({ ...valid(), selection: { action: "debug", application: "KratosCore" } })).toThrow(/requires exactly one selected test/);

    const regressionBase = (): NonNullable<RegressionBisectionOptions["regression"]> => ({
      testName: "beam_test", tolerance: { absolute: 1 },
      revisions: [{ revision: "r1", build: "succeeded", testResults: [{ test: "beam_test", status: "pass", value: 10 }] }],
    });
    expect(() => evaluateRegressionBisection({ ...valid(), regression: null as never })).toThrow(/regression must be an object/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), testName: "ghost" } })).toThrow(/unknown test/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), tolerance: null as never } })).toThrow(/tolerance must be an object/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), tolerance: {} } })).toThrow(/needs absolute and\/or relativePercent/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), tolerance: { absolute: -1 } } })).toThrow(/absolute/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), tolerance: { relativePercent: -1 } } })).toThrow(/relativePercent/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), baselineValue: Number.NaN } })).toThrow(/baselineValue/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), baselineRevision: "" } })).toThrow(/baselineRevision/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [] } })).toThrow(/at least one revision/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [regressionBase().revisions[0], regressionBase().revisions[0]] } })).toThrow(/Duplicate revision/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [null as never] } })).toThrow(/must be an object/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ revision: "r1", build: "cancelled" as never }] } })).toThrow(/build must be/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], buildError: "" }] } })).toThrow(/buildError/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: {} as never }] } })).toThrow(/testResults must be an array/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: [null as never] }] } })).toThrow(/must be an object/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: [{ test: "", status: "pass" }] }] } })).toThrow(/test must be/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: [{ test: "beam_test", status: "ok" as never }] }] } })).toThrow(/status must be/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: [{ test: "beam_test", status: "pass", value: Number.NaN }] }] } })).toThrow(/value must be a finite number or null/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: [{ test: "beam_test", status: "pass", repeats: "pass" as never }] }] } })).toThrow(/repeats must list/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: [{ test: "beam_test", status: "pass", repeats: ["maybe" as never] }] }] } })).toThrow(/repeats\[0\]/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: [{ test: "beam_test", status: "pass", measurements: [1] }] }] } })).toThrow(/2-1000 numbers/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: [{ test: "beam_test", status: "pass", measurements: [1, Number.NaN] }] }] } })).toThrow(/measurements\[1\]/);
    expect(() => evaluateRegressionBisection({ ...valid(), regression: { ...regressionBase(), revisions: [{ ...regressionBase().revisions[0], testResults: [{ test: "beam_test", status: "pass" }, { test: "beam_test", status: "fail" }] }] } })).toThrow(/Duplicate test result/);

    const bisectionBase = (): NonNullable<RegressionBisectionOptions["bisection"]> => ({
      testName: "beam_test", orderedRevisions: ["r0", "r1"], observations: [{ revision: "r0", verdict: "good" }],
    });
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: null as never })).toThrow(/bisection must be an object/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), testName: "ghost" } })).toThrow(/unknown test/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), orderedRevisions: [] } })).toThrow(/at least one revision/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), orderedRevisions: ["r0", "r0"] } })).toThrow(/duplicate revisions/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), observations: {} as never } })).toThrow(/observations must be an array/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), observations: [null as never] } })).toThrow(/must be an object/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), observations: [{ revision: "ghost", verdict: "good" }] } })).toThrow(/unknown ordered revision/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), observations: [{ revision: "r0", verdict: "good" }, { revision: "r0", verdict: "bad" }] } })).toThrow(/Duplicate bisection observation/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), observations: [{ revision: "r0", verdict: "maybe" as never }] } })).toThrow(/verdict must be/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), observations: [{ revision: "r0", verdict: "good", value: Number.NaN }] } })).toThrow(/value must be a finite number/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), observations: [{ revision: "r0", verdict: "good", reason: "" }] } })).toThrow(/reason/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), maxRuns: 0 } })).toThrow(/maxRuns must be an integer/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), maxRuns: 101 } })).toThrow(/maxRuns must be an integer/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), maxRuns: 2.5 } })).toThrow(/maxRuns must be an integer/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), runsUsed: -1 } })).toThrow(/runsUsed must be a non-negative integer/);
    expect(() => evaluateRegressionBisection({ ...valid(), bisection: { ...bisectionBase(), runsUsed: 1.5 } })).toThrow(/runsUsed must be a non-negative integer/);

    const tool = regressionBisectionTool();
    expect(tool.name).toBe("app__run_regression_bisection");
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { testExplorer: { selectedCount: number }; executionAllowed: boolean };
    expect(output.executionAllowed).toBe(false);
    expect(output.testExplorer.selectedCount).toBe(3);
  });
});
