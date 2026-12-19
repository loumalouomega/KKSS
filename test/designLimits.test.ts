import { describe, expect, it } from "vitest";
import {
  designLimitsTool,
  evaluateDesignLimits,
  type DesignLimitsOptions,
} from "../app/main/services/workflows/designLimits";

describe("design limits and governing events", () => {
  it("evaluates signed max/min, absMax and band rules with units, margins, crossings and a governing event", () => {
    const report = evaluateDesignLimits({
      units: { stress: "MPa", disp: "mm" },
      cases: [{
        id: "A",
        samples: [
          { time: 0, location: "tip", values: { stress: -50, disp: 2 } },
          { time: 1, location: "root", values: { stress: 60, disp: 4 } },
          { time: 2, location: "tip", values: { stress: 80, disp: 3 } },
          { time: 3, location: "root", values: { stress: -30, disp: 5 } },
        ],
      }],
      rules: [
        { id: "max-stress", type: "max", field: "stress", limit: 100, unit: "MPa" },
        { id: "min-stress", type: "min", field: "stress", limit: -40, unit: "MPa" },
        { id: "abs-disp", type: "absMax", field: "disp", limit: 4.5 },
        { id: "band-disp", type: "band", field: "disp", lower: 1, upper: 4.5 },
      ],
    });
    expect(report.settings).toEqual({ unitDeclarations: { stress: "MPa", disp: "mm" }, ruleCount: 4 });
    expect(report.cases).toEqual([{ id: "A", runComplete: true, savedSampleCount: 4, probeSampleCount: 0, locations: ["root", "tip"] }]);
    expect(report.rules.map(rule => rule.id)).toEqual(["max-stress", "min-stress", "abs-disp", "band-disp"]);
    const maxRule = report.rules[0];
    expect(maxRule).toMatchObject({ type: "max", field: "stress", unit: "MPa", status: "pass", complete: true });
    expect(maxRule.caseResults[0]).toMatchObject({
      status: "pass", complete: true, evaluatedSamples: 4, missingSamples: 0,
      outsideApplicability: 0, violations: 0, firstCrossing: null,
    });
    expect(maxRule.worstSample).toMatchObject({
      sampleRef: "saved:A:tip@2", source: "saved", caseId: "A", location: "tip", time: 2,
      value: 80, unit: "MPa", margin: 20, normalizedMargin: 0.2, violation: false,
    });
    expect(maxRule.worstMargin).toBe(20);
    expect(maxRule.worstNormalizedMargin).toBe(0.2);
    expect(maxRule.firstCrossing).toBeNull();
    expect(maxRule.governing).toEqual({
      caseId: "A", time: 2, location: "tip", source: "saved", field: "stress",
      value: 80, unit: "MPa", margin: 20, normalizedMargin: 0.2, status: "pass", sampleRef: "saved:A:tip@2",
    });

    const minRule = report.rules[1];
    expect(minRule.status).toBe("fail");
    expect(minRule.caseResults[0]).toMatchObject({
      status: "fail", evaluatedSamples: 4, violations: 1, worstMargin: -10, worstNormalizedMargin: -0.2,
    });
    expect(minRule.caseResults[0].violatingSamples).toHaveLength(1);
    expect(minRule.caseResults[0].violatingSamples[0]).toMatchObject({
      sampleRef: "saved:A:tip@0", value: -50, margin: -10, normalizedMargin: -0.2, violation: true, unit: "MPa",
    });
    expect(minRule.firstCrossing).toMatchObject({ sampleRef: "saved:A:tip@0", time: 0, value: -50, margin: -10, normalizedMargin: -0.2 });
    expect(minRule.worstSample).toMatchObject({ time: 0, location: "tip", value: -50, margin: -10, normalizedMargin: -0.2 });
    expect(minRule.caseResults[0].reasons.join(" ")).toMatch(/Rule violated by 1 sampled value/);
    expect(minRule.reasons.join(" ")).toMatch(/Rule min-stress fails in 1 case/);

    const absRule = report.rules[2];
    expect(absRule.status).toBe("fail");
    expect(absRule.unit).toBe("mm");
    expect(absRule.worstSample).toMatchObject({ time: 3, location: "root", value: 5, margin: -0.5, normalizedMargin: -0.1, violation: true });
    expect(absRule.firstCrossing).toMatchObject({ time: 3, location: "root", value: 5, violation: true });
    const bandRule = report.rules[3];
    expect(bandRule.status).toBe("fail");
    expect(bandRule.unit).toBe("mm");
    expect(bandRule.worstSample).toMatchObject({ value: 5, margin: -0.5, normalizedMargin: -0.111111111111, violation: true });
    expect(bandRule.worstNormalizedMargin).toBeCloseTo(-0.5 / 4.5, 10);

    expect(report.summary).toEqual({ status: "fail", pass: 1, fail: 3, indeterminate: 0, notApplicable: 0 });
    expect(report.governing).toMatchObject({
      ruleId: "min-stress", leafRuleId: "min-stress", caseId: "A", time: 0, location: "tip",
      source: "saved", field: "stress", value: -50, unit: "MPa", margin: -10,
      normalizedMargin: -0.2, status: "fail", sampleRef: "saved:A:tip@0",
    });
    expect(report.firstCrossing).toMatchObject({ ruleId: "min-stress", time: 0, location: "tip", value: -50, violation: true });
    expect(report.temporalResolution).toEqual({ probeUsed: false, probeDetectedBeyondSaved: false, affectedRules: [] });
    expect(report.findings.join(" ")).toMatch(/Governing event: rule min-stress/);
    expect(report.findings.join(" ")).toMatch(/First limit crossing: rule min-stress/);
    expect(report.formula).toMatch(/normalizedMargin = margin \/ scale/);
    expect(report.assumptions.join(" ")).toMatch(/Missing field values/);
    expect(report.exclusions.join(" ")).toMatch(/No finite-element solve/);
  });

  it("filters samples by applicability time, location and cases and reports outsideApplicability", () => {
    const report = evaluateDesignLimits({
      cases: [{
        id: "A",
        samples: [
          { time: 0, location: "tip", values: { v: 10 } },
          { time: 1, location: "root", values: { v: 200 } },
          { time: 2, location: "tip", values: { v: 10 } },
        ],
      }],
      rules: [
        {
          id: "tip-window", type: "max", field: "v", limit: 100, unit: "K",
          appliesTo: { startTime: 0, endTime: 2, locations: ["tip"] },
        },
        { id: "late-window", type: "min", field: "v", limit: 0, appliesTo: { startTime: 5 } },
        { id: "other-case", type: "max", field: "v", limit: 100, appliesTo: { cases: ["other"] } },
      ],
    });
    const [tipRule, lateRule, otherRule] = report.rules;
    expect(tipRule.status).toBe("pass");
    expect(tipRule.caseResults[0]).toMatchObject({
      status: "pass", evaluatedSamples: 2, outsideApplicability: 1,
    });
    expect(tipRule.worstSample).toMatchObject({ time: 0, location: "tip", value: 10, normalizedMargin: 0.9 });
    expect(lateRule.status).toBe("not-applicable");
    expect(lateRule.caseResults[0]).toMatchObject({
      status: "not-applicable", evaluatedSamples: 0, outsideApplicability: 3,
      reasons: ["No sample lies inside the rule's time/location applicability range."],
    });
    expect(otherRule.status).toBe("not-applicable");
    expect(otherRule.caseResults[0].reasons[0]).toMatch(/Rule applies only to case\(s\) other/);
    expect(report.summary).toEqual({ status: "pass", pass: 1, fail: 0, indeterminate: 0, notApplicable: 2 });
  });

  it("measures duration excursions and combines child rules conservatively", () => {
    const childRules = (prefix: string): DesignLimitsOptions["rules"] => [
      { id: `${prefix}-stress`, type: "max", field: "stress", limit: 100 },
      { id: `${prefix}-duration`, type: "duration", field: "temp", metric: "above", threshold: 50, maxDurationSeconds: 0.5 },
    ];
    const report = evaluateDesignLimits({
      cases: [{
        id: "A",
        samples: [
          { time: 0, location: "tip", values: { temp: 30, stress: 10 } },
          { time: 0.5, location: "tip", values: { temp: 60, stress: 20 } },
          { time: 1, location: "tip", values: { temp: 70, stress: 30 } },
          { time: 1.5, location: "tip", values: { temp: 70, stress: 20 } },
          { time: 2, location: "tip", values: { temp: 40, stress: 10 } },
        ],
      }],
      rules: [
        { id: "duration-fail", type: "duration", field: "temp", metric: "above", threshold: 50, maxDurationSeconds: 0.5, unit: "C" },
        { id: "duration-pass", type: "duration", field: "temp", metric: "above", threshold: 50, maxDurationSeconds: 1.5, unit: "C" },
        { id: "combined-all", type: "combined", mode: "all", rules: childRules("all") },
        { id: "combined-any", type: "combined", mode: "any", rules: childRules("any") },
      ],
    });
    const [durationFail, durationPass, combinedAll, combinedAny] = report.rules;
    expect(durationFail.status).toBe("fail");
    expect(durationFail.unit).toBe("C");
    expect(durationFail.caseResults[0]).toMatchObject({
      status: "fail", violations: 3, evaluatedSamples: 5, missingSamples: 0,
    });
    expect(durationFail.caseResults[0].duration).toMatchObject({
      metric: "above", threshold: 50, maxDurationSeconds: 0.5,
      maxObservedDurationSeconds: 1, exceeds: true, excursionsTruncated: false,
    });
    expect(durationFail.caseResults[0].duration!.excursions).toEqual([{
      location: "tip", source: "saved", startTime: 0.5, endTime: 1.5, durationSeconds: 1,
      activeSampleCount: 3, exceedsLimit: true,
      sampleRefs: ["saved:A:tip@0.5", "saved:A:tip@1", "saved:A:tip@1.5"],
    }]);
    expect(durationFail.caseResults[0].violatingSamples).toHaveLength(3);
    expect(durationFail.firstCrossing).toMatchObject({ time: 0.5, location: "tip", value: 60, violation: true });
    expect(durationFail.worstSample).toEqual({
      sampleRef: "saved:A:tip@1.5", ruleId: "duration-fail", source: "saved", caseId: "A",
      location: "tip", time: 1.5, field: "temp", value: 70, unit: "C",
      margin: -0.5, normalizedMargin: -0.5, violation: true,
    });
    expect(durationFail.caseResults[0].reasons.join(" ")).toMatch(/3 sample\(s\) lie in an excursion exceeding 0.5 s/);

    expect(durationPass.status).toBe("pass");
    expect(durationPass.caseResults[0].duration).toMatchObject({ maxObservedDurationSeconds: 1, exceeds: false });
    expect(durationPass.firstCrossing).toMatchObject({ time: 0.5, value: 60, violation: false });
    expect(durationPass.worstSample).toMatchObject({ time: 1.5, value: 70, margin: 0.5, normalizedMargin: expect.closeTo(1 / 3, 10), violation: false });
    expect(durationPass.worstNormalizedMargin).toBeCloseTo(1 / 3, 10);

    expect(combinedAll.status).toBe("fail");
    expect(combinedAll.children!.map(child => child.id)).toEqual(["all-stress", "all-duration"]);
    expect(combinedAll.children!.map(child => child.status)).toEqual(["pass", "fail"]);
    expect(combinedAll.caseResults[0]).toMatchObject({
      status: "fail", complete: true, violations: 3,
      worstSample: expect.objectContaining({
        ruleId: "all-duration", sampleRef: "saved:A:tip@1.5", time: 1.5, value: 70,
        margin: -0.5, normalizedMargin: -0.5, unit: null,
      }),
      worstNormalizedMargin: -0.5,
    });
    expect(combinedAll.caseResults[0].reasons[0]).toBe("Combined all: all-stress=pass, all-duration=fail.");
    expect(combinedAll.firstCrossing).toMatchObject({ ruleId: "all-duration", time: 0.5 });

    expect(combinedAny.status).toBe("pass");
    expect(combinedAny.children!.map(child => child.status)).toEqual(["pass", "fail"]);
    expect(combinedAny.caseResults[0]).toMatchObject({
      status: "pass", violations: 0, complete: true,
      worstSample: expect.objectContaining({ ruleId: "any-stress", field: "stress", time: 1, value: 30 }),
      worstNormalizedMargin: 0.7,
    });
    expect(combinedAny.caseResults[0].reasons[0]).toBe("Combined any: any-stress=pass, any-duration=fail.");
    expect(combinedAny.caseResults[0].violatingSamples).toHaveLength(0);
    expect(report.summary).toEqual({ status: "fail", pass: 2, fail: 2, indeterminate: 0, notApplicable: 0 });
  });

  it("detects an exceedance between saved frames with a higher-frequency probe and reports bracketing frames", () => {
    const report = evaluateDesignLimits({
      cases: [{
        id: "transient",
        samples: [
          { time: 0, location: "tip", values: { value: 20 } },
          { time: 0.1, location: "tip", values: { value: 50 } },
          { time: 0.2, location: "tip", values: { value: 50 } },
          { time: 0.3, location: "tip", values: { value: 10 } },
        ],
        probeSamples: [
          { time: 0.05, location: "tip", values: { value: 30 } },
          { time: 0.15, location: "tip", values: { value: 150 } },
          { time: 0.25, location: "tip", values: { value: 45 } },
        ],
      }],
      rules: [{ id: "peak", type: "max", field: "value", limit: 100, unit: "MPa" }],
    });
    const rule = report.rules[0];
    expect(rule.status).toBe("fail");
    const caseResult = rule.caseResults[0];
    expect(caseResult).toMatchObject({
      status: "fail", complete: true, evaluatedSamples: 7, savedSampleCount: 4, probeSampleCount: 3,
      violations: 1, missingSamples: 0,
    });
    expect(caseResult.firstCrossing).toMatchObject({
      sampleRef: "probe:transient:tip@0.15", source: "probe", time: 0.15,
      location: "tip", value: 150, margin: -50, normalizedMargin: expect.closeTo(-1 / 3, 10), violation: true,
    });
    expect(caseResult.violatingSamples).toHaveLength(1);
    expect(caseResult.violatingSamples[0].source).toBe("probe");
    expect(caseResult.worstSample).toMatchObject({ source: "probe", time: 0.15, value: 150, margin: -50, normalizedMargin: expect.closeTo(-1 / 3, 10) });
    expect(caseResult.probeComparison).toMatchObject({
      hasProbe: true, savedStatus: "pass", combinedStatus: "fail",
      detectedBeyondSaved: true,
      savedWorstSample: expect.objectContaining({ source: "saved", time: 0.1, value: 50, normalizedMargin: 0.5 }),
      combinedWorstSample: expect.objectContaining({ source: "probe", time: 0.15, value: 150 }),
      savedFirstCrossing: null,
      combinedFirstCrossing: expect.objectContaining({ source: "probe", time: 0.15 }),
      bracketingSavedFrames: {
        before: { time: 0.1, value: 50, sampleRef: "saved:transient:tip@0.1" },
        after: { time: 0.2, value: 50, sampleRef: "saved:transient:tip@0.2" },
      },
    });
    expect(report.governing).toMatchObject({
      ruleId: "peak", leafRuleId: "peak", caseId: "transient", time: 0.15, location: "tip",
      source: "probe", value: 150, unit: "MPa", margin: -50, normalizedMargin: expect.closeTo(-1 / 3, 10),
      status: "fail", sampleRef: "probe:transient:tip@0.15",
    });
    expect(report.temporalResolution.probeUsed).toBe(true);
    expect(report.temporalResolution.probeDetectedBeyondSaved).toBe(true);
    expect(report.temporalResolution.affectedRules).toEqual([{
      ruleId: "peak", caseId: "transient",
      probeSample: expect.objectContaining({ source: "probe", time: 0.15, value: 150 }),
      bracketingSavedFrames: {
        before: { time: 0.1, value: 50, sampleRef: "saved:transient:tip@0.1" },
        after: { time: 0.2, value: 50, sampleRef: "saved:transient:tip@0.2" },
      },
    }]);
    expect(report.findings.join(" ")).toMatch(/higher-frequency probe detected a more severe event than saved frames \(saved pass → combined fail\)/);
    expect(report.findings.join(" ")).toMatch(/between saved frame t=0\.1 \(50\) and t=0\.2 \(50\)/);
    expect(report.findings.join(" ")).toMatch(/report the probe sample separately from either neighbouring saved frame/);

    const noChange = evaluateDesignLimits({
      cases: [{
        id: "transient",
        samples: [
          { time: 0, location: "tip", values: { value: 20 } },
          { time: 0.1, location: "tip", values: { value: 50 } },
        ],
        probeSamples: [{ time: 0.05, location: "tip", values: { value: 60 } }],
      }],
      rules: [{ id: "peak", type: "max", field: "value", limit: 100 }],
    });
    expect(noChange.rules[0].status).toBe("pass");
    expect(noChange.rules[0].caseResults[0].probeComparison).toMatchObject({
      savedStatus: "pass", combinedStatus: "pass", detectedBeyondSaved: false,
      bracketingSavedFrames: {
        before: expect.objectContaining({ time: 0, value: 20 }),
        after: expect.objectContaining({ time: 0.1, value: 50 }),
      },
    });
    expect(noChange.temporalResolution).toMatchObject({ probeUsed: true, probeDetectedBeyondSaved: false });
    expect(noChange.findings.join(" ")).toMatch(/Higher-frequency probe samples were supplied but did not change any verdict/);
  });

  it("marks missing fields and incomplete runs indeterminate unless a definite violation is sampled", () => {
    const report = evaluateDesignLimits({
      cases: [
        {
          id: "B",
          samples: [
            { time: 0, location: "tip", values: { stress: 10 } },
            { time: 1, location: "tip", values: { stress: null } },
            { time: 2, location: "tip", values: { stress: 15 } },
          ],
        },
        {
          id: "C", complete: false,
          samples: [{ time: 0, location: "root", values: { stress: 5 } }],
        },
      ],
      rules: [{ id: "stress-limit", type: "max", field: "stress", limit: 100, unit: "MPa" }],
    });
    const rule = report.rules[0];
    expect(rule.status).toBe("indeterminate");
    expect(rule.complete).toBe(false);
    const caseB = rule.caseResults[0];
    expect(caseB).toMatchObject({
      status: "indeterminate", complete: false, runComplete: true,
      evaluatedSamples: 2, missingSamples: 1, missingSampleRefs: ["saved:B:tip@1"],
      violations: 0, firstCrossing: null,
    });
    expect(caseB.worstSample).toMatchObject({ time: 2, location: "tip", value: 15, margin: 85, normalizedMargin: 0.85 });
    expect(caseB.reasons.join(" ")).toMatch(/Field "stress" is missing on 1 applicable sample\(s\)/);
    const caseC = rule.caseResults[1];
    expect(caseC).toMatchObject({ status: "indeterminate", complete: false, runComplete: false, missingSamples: 0 });
    expect(caseC.reasons.join(" ")).toMatch(/Case is marked incomplete; acceptance cannot be confirmed/);
    expect(report.summary).toEqual({ status: "indeterminate", pass: 0, fail: 0, indeterminate: 1, notApplicable: 0 });
    expect(report.findings.join(" ")).toMatch(/Rule stress-limit, case B: indeterminate \(1 missing field value\(s\)\)/);
    expect(report.findings.join(" ")).toMatch(/Case C is marked incomplete; rule stress-limit cannot pass on incomplete evidence/);
    expect(report.findings.join(" ")).toMatch(/Overall status is indeterminate/);

    const failWithMissing = evaluateDesignLimits({
      cases: [{
        id: "D",
        samples: [
          { time: 0, location: "tip", values: { stress: 200 } },
          { time: 1, location: "tip", values: { stress: null } },
        ],
      }],
      rules: [{ id: "stress-limit", type: "max", field: "stress", limit: 100 }],
    });
    expect(failWithMissing.rules[0].status).toBe("fail");
    expect(failWithMissing.rules[0].caseResults[0]).toMatchObject({
      status: "fail", complete: false, runComplete: true, evaluatedSamples: 1, missingSamples: 1, violations: 1,
    });
    expect(failWithMissing.rules[0].firstCrossing).toMatchObject({ time: 0, value: 200, margin: -100, normalizedMargin: -0.5 });
    expect(failWithMissing.rules[0].caseResults[0].reasons.join(" ")).toMatch(/Rule violated by 1 sampled value/);
    expect(failWithMissing.findings.join(" ")).toMatch(/Rule stress-limit, case D: fail \(1 missing field value\(s\)\) \(incomplete evidence\)/);

    const combinedMissing = evaluateDesignLimits({
      cases: [{ id: "B", samples: [{ time: 0, values: { a: 1 } }, { time: 1, values: { a: null, b: 2 } }] }],
      rules: [{
        id: "combo", type: "combined", mode: "any",
        rules: [
          { id: "a-rule", type: "max", field: "a", limit: 10 },
          { id: "b-rule", type: "max", field: "b", limit: 10 },
        ],
      }],
    });
    expect(combinedMissing.rules[0].status).toBe("indeterminate");
    expect(combinedMissing.rules[0].caseResults[0].status).toBe("indeterminate");
    expect(combinedMissing.rules[0].caseResults[0].reasons[0]).toBe("Combined any: a-rule=indeterminate, b-rule=indeterminate.");
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: DesignLimitsOptions = {
      cases: [{ id: "A", samples: [{ time: 0, values: { v: 1 } }] }],
      rules: [{ type: "max", field: "v", limit: 2 }],
    };
    expect(() => evaluateDesignLimits(null as never)).toThrow(/must be an object/);
    expect(() => evaluateDesignLimits({ ...valid, cases: [] })).toThrow(/at least one case/);
    expect(() => evaluateDesignLimits({ ...valid, cases: [valid.cases[0], valid.cases[0]] })).toThrow(/Duplicate case id/);
    expect(() => evaluateDesignLimits({ ...valid, cases: [{ id: "A", samples: undefined as never }] })).toThrow(/samples is required/);
    expect(() => evaluateDesignLimits({ ...valid, cases: [{ id: "A", samples: [{ time: Number.NaN, values: {} }] }] })).toThrow(/time/);
    expect(() => evaluateDesignLimits({
      ...valid,
      cases: [{ id: "A", samples: [{ time: 1, values: {} }, { time: 0, values: {} }] }],
    })).toThrow(/strictly increasing/);
    expect(() => evaluateDesignLimits({
      ...valid,
      cases: [{ id: "A", samples: [{ time: 0, values: {} }], probeSamples: [{ time: 0, values: {} }] }],
    })).toThrow(/repeats saved sample time/);
    expect(() => evaluateDesignLimits({ ...valid, cases: [{ id: "A", samples: [{ time: 0, values: [] as never }] }] })).toThrow(/values/);
    expect(() => evaluateDesignLimits({
      ...valid,
      cases: [{ id: "A", samples: [{ time: 0, values: { v: Number.NaN } }] }],
    })).toThrow(/finite number or null/);
    expect(() => evaluateDesignLimits({ ...valid, rules: [] })).toThrow(/non-empty array/);
    expect(() => evaluateDesignLimits({ ...valid, rules: [{ type: "weird", field: "v" } as never] })).toThrow(/type/);
    expect(() => evaluateDesignLimits({ ...valid, rules: [{ ...valid.rules[0], id: "same" }, { ...valid.rules[0], id: "same" }] })).toThrow(/Duplicate rule id/);
    expect(() => evaluateDesignLimits({ ...valid, rules: [{ type: "max", field: "v" } as never] })).toThrow(/limit/);
    expect(() => evaluateDesignLimits({ ...valid, rules: [{ type: "absMax", field: "v", limit: -1 }] })).toThrow(/non-negative/);
    expect(() => evaluateDesignLimits({ ...valid, rules: [{ type: "band", field: "v", lower: 2, upper: 1 }] })).toThrow(/lower must be <= upper/);
    expect(() => evaluateDesignLimits({ ...valid, rules: [{ type: "duration", field: "v", metric: "above", threshold: 1, maxDurationSeconds: 0 }] })).toThrow(/maxDurationSeconds/);
    expect(() => evaluateDesignLimits({ ...valid, rules: [{ type: "duration", field: "v", metric: "sideways" as never, threshold: 1, maxDurationSeconds: 1 }] })).toThrow(/metric/);
    expect(() => evaluateDesignLimits({ ...valid, rules: [{ type: "combined", mode: "xor" as never, rules: [valid.rules[0]] }] })).toThrow(/mode/);
    expect(() => evaluateDesignLimits({
      ...valid, rules: [{ type: "combined", mode: "all", appliesTo: { startTime: 0 }, rules: [valid.rules[0]] }],
    })).toThrow(/combined rules support cases only/);
    expect(() => evaluateDesignLimits({
      ...valid, units: { v: "K" }, rules: [{ type: "max", field: "v", limit: 2, unit: "C" }],
    })).toThrow(/Unit mismatch/);
    expect(() => evaluateDesignLimits({ ...valid, units: { v: "" } })).toThrow(/units\["v"\]/);
    expect(() => evaluateDesignLimits({
      ...valid, units: { v: "K" }, rules: [{ type: "max", field: "v", limit: 2, unit: "K", appliesTo: { startTime: 2, endTime: 1 } }],
    })).toThrow(/endTime must be >= startTime/);

    const tool = designLimitsTool();
    expect(tool.name).toBe("app__run_design_limits");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { rules: Array<{ id: string; status: string }> };
    expect(output.rules[0]).toMatchObject({ id: "rule-1", status: "pass" });

    const autoIds = await tool.invoke({
      cases: [{ id: "A", samples: [{ time: 0, values: { v: 1 } }] }],
      rules: [{
        type: "combined", mode: "all",
        rules: [
          { type: "max", field: "v", limit: 2 },
          { type: "min", field: "v", limit: 0 },
        ],
      }],
    } as unknown as Record<string, unknown>) as { rules: Array<{ id: string; children: Array<{ id: string }> }> };
    expect(autoIds.rules[0].id).toBe("rule-1");
    expect(autoIds.rules[0].children.map(child => child.id)).toEqual(["rule-1.1", "rule-1.2"]);
  });
});
