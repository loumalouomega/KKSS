import { describe, expect, it } from "vitest";
import {
  evaluateLoadCombinations,
  loadCombinationsTool,
  type LoadCombinationsOptions,
} from "../app/main/services/workflows/loadCombinations";

describe("load cases, combinations and envelopes", () => {
  it("superposes compatible linear responses, applies factors/sign rules/exclusivity, retains governing extremes and compares direct solves", () => {
    const options: LoadCombinationsOptions = {
      units: { disp: "mm", stress: "MPa" },
      signRules: { Q2: "negative" },
      exclusivityGroups: { variablePrimary: ["Q1", "Q2"] },
      cases: [
        {
          id: "G", actionType: "permanent", label: "self weight", stiffnessRevision: "rev-A",
          responses: [{ id: "disp", value: 10 }, { id: "stress", value: 100 }],
        },
        {
          id: "Q1", actionType: "variable", stiffnessRevision: "rev-A",
          responses: [{ id: "disp", value: 4 }, { id: "stress", value: 20 }],
        },
        {
          id: "Q2", actionType: "variable", stiffnessRevision: "rev-A",
          responses: [{ id: "disp", value: -2 }, { id: "stress", value: 50 }],
        },
      ],
      combinations: [
        { id: "c1", label: "G + 1.5 Q1", factors: { G: 1, Q1: 1.5 } },
        { id: "c2", label: "G - Q2", factors: { G: 1, Q2: -1 } },
        { id: "c3", label: "sign violation", factors: { G: 1, Q2: 1 } },
        { id: "c4", label: "exclusive pair", factors: { G: 1, Q1: 1, Q2: -1 } },
      ],
      directSolves: [
        {
          combinationId: "c1", stiffnessRevision: "rev-A",
          responses: [{ id: "disp", value: 16 }, { id: "stress", value: 130 }],
        },
        {
          combinationId: "c2", stiffnessRevision: "rev-B",
          responses: [{ id: "disp", value: 12 }, { id: "stress", value: 50 }],
        },
      ],
    };
    const report = evaluateLoadCombinations(options);
    expect(report.actionSummary).toEqual({ permanent: ["G"], variable: ["Q1", "Q2"], accidental: [] });
    expect(report.settings).toMatchObject({
      comparisonTolerancePercent: 1e-5, signRules: { Q2: "negative" },
      exclusivityGroups: { variablePrimary: ["Q1", "Q2"] },
      responseIds: ["disp", "stress"], responseUnits: { disp: "mm", stress: "MPa" },
    });
    expect(report.findings.join(" ")).toMatch(/Load cases: 1 permanent, 2 variable, 0 accidental/);
    expect(report.cases[0]).toMatchObject({ id: "G", actionType: "permanent", signRule: "either", requiresDedicatedSolve: false });
    expect(report.solveCounts).toEqual({
      combinations: 4, excluded: 2, linearCombinations: 2, dedicatedSolveCombinations: 0,
      dedicatedSolvesProvided: 0, dedicatedSolvesMissing: 0,
      directSolveComparisons: 1, rejectedDirectSolveComparisons: 1,
    });
    expect(report.findings.join(" ")).toMatch(/Combination preview: 4 combinations, 2 excluded, 2 linear, 0 requiring dedicated solves/);

    const [c1, c2, c3, c4] = report.combinations;
    expect(c1).toMatchObject({
      id: "c1", label: "G + 1.5 Q1", status: "available", compatible: true, stiffnessRevision: "rev-A",
      requiresDedicatedSolve: false, excludedReasons: [],
    });
    expect(c1.factors).toEqual({ G: 1, Q1: 1.5, Q2: 0 });
    expect(c1.activeCases).toEqual([
      { caseId: "G", actionType: "permanent", label: "self weight", factor: 1, signRule: "either", stiffnessRevision: "rev-A" },
      { caseId: "Q1", actionType: "variable", label: null, factor: 1.5, signRule: "either", stiffnessRevision: "rev-A" },
    ]);
    expect(c1.responses).toEqual([
      { id: "disp", value: 16, unit: "mm", status: "available", source: "linear-superposition" },
      { id: "stress", value: 130, unit: "MPa", status: "available", source: "linear-superposition" },
    ]);
    expect(c1.linearSuperposition).toMatchObject({ available: true, responses: c1.responses });
    expect(c1.directSolve).toMatchObject({
      status: "compared", withinTolerance: true,
      directStiffnessRevision: "rev-A", expectedStiffnessRevision: "rev-A",
      reasons: ["Direct solve agrees with the linear superposition within the declared tolerance."],
    });
    expect(c1.directSolve.responses).toEqual([
      { id: "disp", linearValue: 16, directValue: 16, unit: "mm", absoluteDifference: 0, relativeDifferencePercent: 0, withinTolerance: true },
      { id: "stress", linearValue: 130, directValue: 130, unit: "MPa", absoluteDifference: 0, relativeDifferencePercent: 0, withinTolerance: true },
    ]);

    expect(c2.status).toBe("available");
    expect(c2.factors).toEqual({ G: 1, Q1: 0, Q2: -1 });
    expect(c2.responses.map(response => response.value)).toEqual([12, 50]);
    expect(c2.factorRules).toEqual({ signRuleViolations: [], exclusivityViolations: [] });
    expect(c2.directSolve).toMatchObject({
      status: "rejected-stiffness-mismatch", withinTolerance: null,
      directStiffnessRevision: "rev-B", expectedStiffnessRevision: "rev-A",
    });
    expect(c2.directSolve.reasons[0]).toMatch(/does not match combination stiffness revision "rev-A"/);
    expect(c2.findings.join(" ")).toMatch(/Direct solve rejected: stiffness revision "rev-B"/);
    expect(report.findings.join(" ")).toMatch(/Combination c2: Direct solve \(rejected-stiffness-mismatch\)/);

    expect(c3.status).toBe("excluded");
    expect(c3.factorRules.signRuleViolations).toEqual([{ caseId: "Q2", factor: 1, signRule: "negative" }]);
    expect(c3.excludedReasons).toEqual(['Case "Q2" factor 1 violates its negative sign rule.']);
    expect(c3.linearSuperposition.available).toBe(false);
    expect(c3.responses.every(response => response.value === null && response.status === "unavailable")).toBe(true);
    expect(c4.status).toBe("excluded");
    expect(c4.factorRules.exclusivityViolations).toEqual([{ group: "variablePrimary", activeCaseIds: ["Q1", "Q2"] }]);
    expect(c4.excludedReasons).toEqual(['Exclusivity group "variablePrimary" has multiple active cases: Q1, Q2.']);

    expect(report.envelopes).toEqual([
      {
        responseId: "disp", unit: "mm", available: true,
        min: {
          value: 12, combinationId: "c2", combinationStatus: "available", source: "linear-superposition",
          factors: { G: 1, Q1: 0, Q2: -1 }, factorSigns: { G: 1, Q2: -1 },
        },
        max: {
          value: 16, combinationId: "c1", combinationStatus: "available", source: "linear-superposition",
          factors: { G: 1, Q1: 1.5, Q2: 0 }, factorSigns: { G: 1, Q1: 1 },
        },
        usableCombinations: ["c1", "c2"], indeterminateCombinations: [],
      },
      {
        responseId: "stress", unit: "MPa", available: true,
        min: {
          value: 50, combinationId: "c2", combinationStatus: "available", source: "linear-superposition",
          factors: { G: 1, Q1: 0, Q2: -1 }, factorSigns: { G: 1, Q2: -1 },
        },
        max: {
          value: 130, combinationId: "c1", combinationStatus: "available", source: "linear-superposition",
          factors: { G: 1, Q1: 1.5, Q2: 0 }, factorSigns: { G: 1, Q1: 1 },
        },
        usableCombinations: ["c1", "c2"], indeterminateCombinations: [],
      },
    ]);
    expect(report.table).toEqual([
      { combinationId: "c1", label: "G + 1.5 Q1", status: "available", factors: { G: 1, Q1: 1.5, Q2: 0 }, linearAvailable: true, requiresDedicatedSolve: false, directSolveStatus: "compared", responses: { disp: 16, stress: 130 } },
      { combinationId: "c2", label: "G - Q2", status: "available", factors: { G: 1, Q1: 0, Q2: -1 }, linearAvailable: true, requiresDedicatedSolve: false, directSolveStatus: "rejected-stiffness-mismatch", responses: { disp: 12, stress: 50 } },
      { combinationId: "c3", label: "sign violation", status: "excluded", factors: { G: 1, Q1: 0, Q2: 1 }, linearAvailable: false, requiresDedicatedSolve: false, directSolveStatus: "not-provided", responses: { disp: null, stress: null } },
      { combinationId: "c4", label: "exclusive pair", status: "excluded", factors: { G: 1, Q1: 1, Q2: -1 }, linearAvailable: false, requiresDedicatedSolve: false, directSolveStatus: "not-provided", responses: { disp: null, stress: null } },
    ]);
    expect(report.findings.join(" ")).toMatch(/Combination c1: Direct solve comparison: Direct solve agrees/);
    expect(report.findings.join(" ")).toMatch(/Envelope disp: min 12 \(c2\), max 16 \(c1\)/);
    expect(report.formula).toMatch(/R_comb = Σ_c f_c R_c/);
    expect(report.assumptions.join(" ")).toMatch(/negative factor reverses/);
    expect(report.exclusions.join(" ")).toMatch(/No structural solver/);
  });

  it("requires dedicated solves for contact/plasticity/geometric nonlinearity and rejects mismatches or conflicting revisions", () => {
    const report = evaluateLoadCombinations({
      cases: [
        { id: "L", actionType: "permanent", stiffnessRevision: "rev1", responses: [{ id: "disp", value: 5, unit: "mm" }] },
        { id: "N", actionType: "variable", stiffnessRevision: "rev1", changeContact: true, responses: [{ id: "disp", value: 7, unit: "mm" }] },
        { id: "P", actionType: "variable", stiffnessRevision: "rev1", plasticity: true, geometricNonlinearity: true, responses: [{ id: "disp", value: 2, unit: "mm" }] },
        { id: "K", actionType: "permanent", stiffnessRevision: "rev2", responses: [{ id: "disp", value: 3, unit: "mm" }] },
      ],
      combinations: [
        { id: "nl-missing", factors: { N: 1 } },
        { id: "nl-provided", factors: { N: 1 } },
        { id: "nl-mismatch", factors: { P: 1.5 } },
        { id: "linear", factors: { L: 2 } },
        { id: "mixed-revisions", factors: { L: 1, K: 1 } },
      ],
      directSolves: [
        { combinationId: "nl-provided", stiffnessRevision: "rev1", responses: [{ id: "disp", value: 7.3, unit: "mm" }] },
        { combinationId: "nl-mismatch", stiffnessRevision: "rev0", responses: [{ id: "disp", value: 3, unit: "mm" }] },
      ],
    });
    expect(report.solveCounts).toEqual({
      combinations: 5, excluded: 0, linearCombinations: 1, dedicatedSolveCombinations: 3,
      dedicatedSolvesProvided: 1, dedicatedSolvesMissing: 2,
      directSolveComparisons: 0, rejectedDirectSolveComparisons: 1,
    });
    expect(report.findings.join(" ")).toMatch(/Combination preview: 5 combinations, 0 excluded, 1 linear, 3 requiring dedicated solves \(1 provided, 2 missing\)/);
    const [nlMissing, nlProvided, nlMismatch, linear, mixed] = report.combinations;
    expect(nlMissing).toMatchObject({
      status: "requires-dedicated-solve", requiresDedicatedSolve: true,
      nonlinearReasons: ['case "N": contact state changes'],
      compatible: true, stiffnessRevision: "rev1",
    });
    expect(nlMissing.linearSuperposition.available).toBe(false);
    expect(nlMissing.linearSuperposition.reason).toMatch(/Dedicated nonlinear solve required/);
    expect(nlMissing.responses[0]).toMatchObject({ value: null, status: "unavailable" });
    expect(nlMissing.directSolve).toMatchObject({ status: "not-provided", withinTolerance: null });

    expect(nlProvided.status).toBe("available");
    expect(nlProvided.responses).toEqual([
      { id: "disp", value: 7.3, unit: "mm", status: "available", source: "direct-solve" },
    ]);
    expect(nlProvided.directSolve).toMatchObject({
      status: "dedicated-solve", withinTolerance: null,
      directStiffnessRevision: "rev1", expectedStiffnessRevision: "rev1",
      reasons: ["Combination requires a dedicated solve; the matching-revision direct solve is accepted without linear-superposition comparison."],
    });

    expect(nlMismatch.status).toBe("requires-dedicated-solve");
    expect(nlMismatch.nonlinearReasons).toEqual([
      'case "P": plasticity/irreversible material response',
      'case "P": geometric nonlinearity',
    ]);
    expect(nlMismatch.responses[0].value).toBeNull();
    expect(nlMismatch.directSolve.status).toBe("rejected-stiffness-mismatch");
    expect(nlMismatch.directSolve.reasons[0]).toMatch(/stiffness revision "rev0" does not match combination stiffness revision "rev1"/);
    expect(report.findings.join(" ")).toMatch(/Combination nl-provided: Direct solve \(dedicated-solve\): Combination requires a dedicated solve/);

    expect(linear).toMatchObject({ status: "available", linearSuperposition: { available: true } });
    expect(linear.responses[0].value).toBe(10);
    expect(linear.directSolve.status).toBe("not-provided");

    expect(mixed).toMatchObject({ status: "incompatible-stiffness", compatible: false, stiffnessRevision: null });
    expect(mixed.linearSuperposition.reason).toMatch(/Active cases use different stiffness revisions \(rev1, rev2\)/);
    expect(mixed.responses[0].value).toBeNull();

    expect(report.envelopes).toEqual([{
      responseId: "disp", unit: "mm", available: true,
      min: {
        value: 7.3, combinationId: "nl-provided", combinationStatus: "available", source: "direct-solve",
        factors: { L: 0, N: 1, P: 0, K: 0 }, factorSigns: { N: 1 },
      },
      max: {
        value: 10, combinationId: "linear", combinationStatus: "available", source: "linear-superposition",
        factors: { L: 2, N: 0, P: 0, K: 0 }, factorSigns: { L: 1 },
      },
      usableCombinations: ["nl-provided", "linear"],
      indeterminateCombinations: ["nl-missing", "nl-mismatch"],
    }]);
  });

  it("keeps missing/null responses, partial units and unit mismatches null with reasons and detects inconsistent direct solves", () => {
    const report = evaluateLoadCombinations({
      comparisonTolerancePercent: 1,
      cases: [
        {
          id: "A", actionType: "permanent", stiffnessRevision: "r1",
          responses: [
            { id: "u", value: null, unit: "mm" },
            { id: "w", value: 2, unit: "kN" },
            { id: "z", value: 10, unit: "mm" },
            { id: "partial", value: 1, unit: "mm" },
          ],
        },
        {
          id: "B", actionType: "variable", stiffnessRevision: "r1",
          responses: [
            { id: "u", value: 4, unit: "mm" },
            { id: "w", value: 3, unit: "N" },
            { id: "partial", value: 5 },
          ],
        },
      ],
      combinations: [
        { id: "AB", factors: { A: 1, B: 2 } },
        { id: "A-only", factors: { A: 1 } },
      ],
      directSolves: [
        {
          combinationId: "AB", stiffnessRevision: "r1",
          responses: [{ id: "z", value: 10, unit: "mm" }, { id: "partial", value: 1, unit: "mm" }],
        },
      ],
    });
    const [ab, aOnly] = report.combinations;
    const findResponse = (combo: typeof ab, id: string) => combo.responses.find(item => item.id === id)!;
    expect(findResponse(ab, "u")).toMatchObject({ value: null, status: "unavailable", reason: 'case "A" response "u" is null/missing' });
    expect(findResponse(ab, "w")).toMatchObject({ value: null, unit: null, status: "unavailable", reason: 'Unit mismatch for response "w" among active cases: kN vs N.' });
    expect(findResponse(ab, "z")).toMatchObject({ value: null, status: "unavailable", reason: 'case "B" has no response "z"' });
    expect(findResponse(ab, "partial")).toMatchObject({ value: null, unit: null, status: "unavailable", reason: 'Unit is not declared on every active case response "partial".' });
    expect(ab.responses.every(item => item.status === "unavailable")).toBe(true);
    expect(ab.directSolve.status).toBe("incomplete");
    expect(ab.directSolve.withinTolerance).toBeNull();
    expect(ab.directSolve.reasons[0]).toMatch(/Direct solve comparison is incomplete/);
    expect(ab.directSolve.responses.find(item => item.id === "z")).toMatchObject({
      withinTolerance: null, reason: 'case "B" has no response "z"',
    });
    expect(aOnly.status).toBe("available");
    expect(findResponse(aOnly, "w")).toMatchObject({ value: 2, unit: "kN", status: "available" });
    expect(findResponse(aOnly, "z")).toMatchObject({ value: 10, unit: "mm", status: "available" });
    expect(findResponse(aOnly, "u")).toMatchObject({ status: "unavailable" });
    expect(report.envelopes.find(env => env.responseId === "z")).toMatchObject({ unit: "mm", available: true });
    expect(report.envelopes.find(env => env.responseId === "z")!.min!.combinationId).toBe("A-only");
    expect(report.envelopes.find(env => env.responseId === "u")).toMatchObject({ available: false, min: null, max: null });

    const inconsistent = evaluateLoadCombinations({
      comparisonTolerancePercent: 1,
      cases: [
        { id: "X", actionType: "permanent", stiffnessRevision: "r1", responses: [{ id: "d", value: 10 }, { id: "zero", value: 0 }] },
      ],
      combinations: [{ id: "X1", factors: { X: 1 } }],
      directSolves: [{
        combinationId: "X1", stiffnessRevision: "r1",
        responses: [{ id: "d", value: 10.5 }, { id: "zero", value: 1e-13 }],
      }],
    });
    const comparison = inconsistent.combinations[0].directSolve;
    expect(comparison.status).toBe("compared");
    expect(comparison.withinTolerance).toBe(false);
    expect(comparison.responses).toEqual([
      {
        id: "d", linearValue: 10, directValue: 10.5, unit: null, absoluteDifference: 0.5,
        relativeDifferencePercent: expect.closeTo(4.7619047619, 7), withinTolerance: false,
      },
      {
        id: "zero", linearValue: 0, directValue: 1e-13, unit: null, absoluteDifference: 1e-13,
        relativeDifferencePercent: null, withinTolerance: true,
      },
    ]);
    expect(comparison.reasons[0]).toMatch(/Direct solve differs from linear superposition beyond 1%/);
    expect(inconsistent.findings.join(" ")).not.toMatch(/response zero unavailable/);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: LoadCombinationsOptions = {
      cases: [{ id: "G", actionType: "permanent", stiffnessRevision: "r1", responses: [{ id: "u", value: 1 }] }],
      combinations: [{ factors: { G: 1 } }],
    };
    expect(() => evaluateLoadCombinations(null as never)).toThrow(/must be an object/);
    expect(() => evaluateLoadCombinations({ ...valid, cases: [] })).toThrow(/at least one load case/);
    expect(() => evaluateLoadCombinations({ ...valid, cases: [valid.cases[0], valid.cases[0]] })).toThrow(/Duplicate case id/);
    expect(() => evaluateLoadCombinations({ ...valid, cases: [{ ...valid.cases[0], actionType: "wind" as never }] })).toThrow(/actionType/);
    expect(() => evaluateLoadCombinations({ ...valid, cases: [{ ...valid.cases[0], stiffnessRevision: "" }] })).toThrow(/stiffnessRevision/);
    expect(() => evaluateLoadCombinations({ ...valid, cases: [{ ...valid.cases[0], changeContact: "yes" as never }] })).toThrow(/changeContact/);
    expect(() => evaluateLoadCombinations({ ...valid, cases: [{ ...valid.cases[0], responses: [] }] })).toThrow(/at least one response/);
    expect(() => evaluateLoadCombinations({ ...valid, cases: [{ ...valid.cases[0], responses: [{ id: "u", value: 1 }, { id: "u", value: 2 }] }] })).toThrow(/repeats id/);
    expect(() => evaluateLoadCombinations({ ...valid, cases: [{ ...valid.cases[0], responses: [{ id: "u", value: Number.NaN }] }] })).toThrow(/finite number or null/);
    expect(() => evaluateLoadCombinations({ ...valid, units: { u: "" } })).toThrow(/units\["u"\]/);
    expect(() => evaluateLoadCombinations({ ...valid, units: { u: "mm" }, cases: [{ ...valid.cases[0], responses: [{ id: "u", value: 1, unit: "m" }] }] })).toThrow(/disagrees with units/);
    expect(() => evaluateLoadCombinations({ ...valid, combinations: [] })).toThrow(/at least one combination/);
    expect(() => evaluateLoadCombinations({ ...valid, combinations: [{ id: "c", factors: { X: 1 } }] })).toThrow(/unknown case "X"/);
    expect(() => evaluateLoadCombinations({ ...valid, combinations: [{ factors: { G: Number.NaN } }] })).toThrow(/finite number/);
    expect(() => evaluateLoadCombinations({ ...valid, combinations: [{ factors: { G: 0 } }] })).toThrow(/at least one non-zero factor/);
    expect(() => evaluateLoadCombinations({ ...valid, combinations: [{ id: "c", factors: { G: 1 } }, { id: "c", factors: { G: 2 } }] })).toThrow(/Duplicate combination id/);
    expect(() => evaluateLoadCombinations({ ...valid, signRules: { G: "sideways" as never } })).toThrow(/signRules\["G"\]/);
    expect(() => evaluateLoadCombinations({ ...valid, signRules: { X: "positive" } })).toThrow(/signRules references unknown case/);
    expect(() => evaluateLoadCombinations({ ...valid, exclusivityGroups: { g: [] } })).toThrow(/non-empty array/);
    expect(() => evaluateLoadCombinations({ ...valid, exclusivityGroups: { g: ["X"] } })).toThrow(/references unknown case/);
    expect(() => evaluateLoadCombinations({ ...valid, comparisonTolerancePercent: -1 })).toThrow(/comparisonTolerancePercent/);
    expect(() => evaluateLoadCombinations({ ...valid, directSolves: [{ combinationId: "missing", stiffnessRevision: "r1", responses: [{ id: "u", value: 1 }] }] })).toThrow(/unknown combination/);
    expect(() => evaluateLoadCombinations({ ...valid, directSolves: [{ combinationId: "combo-1", stiffnessRevision: "r1", responses: [] }] })).toThrow(/at least one response/);
    expect(() => evaluateLoadCombinations({ ...valid, directSolves: [{ combinationId: "combo-1", stiffnessRevision: "r1", responses: [{ id: "u", value: 1 }] }, { combinationId: "combo-1", stiffnessRevision: "r1", responses: [{ id: "u", value: 1 }] }] })).toThrow(/repeats combinationId/);

    const tool = loadCombinationsTool();
    expect(tool.name).toBe("app__run_load_combinations");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { combinations: Array<{ id: string; status: string; responses: Array<{ value: number }> }>; envelopes: Array<{ min: { value: number } }> };
    expect(output.combinations[0].id).toBe("combo-1");
    expect(output.combinations[0].status).toBe("available");
    expect(output.combinations[0].responses[0].value).toBe(1);
    expect(output.envelopes[0].min.value).toBe(1);
  });
});
