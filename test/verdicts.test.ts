import { describe, expect, it } from "vitest";
import { computeVerdicts, sanitizeStudyLimits } from "../app/main/services/workflows/verdicts";
import type { Quantity, StudyLimit } from "../app/main/services/workflows/contracts";

const q = (over: Partial<Quantity>): Quantity => ({
  field: "STRESS", kind: "Nodal", component: "vonMises", region: "wall", time: 1,
  reduction: "max", unit: "Pa", value: 100, runId: "r1",
  source: { kind: "project", path: "out.vtu", revision: "sha256:aa" },
  ...over,
});
const limit = (over: Partial<StudyLimit>): StudyLimit => ({
  label: "yield", kind: "max", field: "STRESS", component: "vonMises", limit: 250, ...over,
});

describe("sanitizeStudyLimits", () => {
  it("keeps valid limits and drops invalid ones", () => {
    expect(sanitizeStudyLimits([
      { kind: "max", field: "STRESS", component: "vonMises", limit: 250 },
      { kind: "bogus", field: "X", component: "Y", limit: 1 },
      { kind: "band", field: "X", component: "Y", low: 5, high: 5 },
      { kind: "min", field: "X", component: "Y" },
      { kind: "balance", field: "X", component: "Y" },
      "nope", null,
    ]).map(l => l.kind)).toEqual(["max"]);
  });
  it("defaults the label from the selector and clamps the margin", () => {
    const [l] = sanitizeStudyLimits([{ kind: "max", field: " T ", component: "TEMP", limit: 9, margin: 5 }]);
    expect(l.label).toBe("T/TEMP");
    expect(l.margin).toBe(0.9);
  });
});

describe("computeVerdicts", () => {
  it("passes, marginals and fails a maximum against the user's limit", () => {
    expect(computeVerdicts([limit({})], [q({ value: 200 })])[0].status).toBe("pass");
    // 240 is within 250 but inside the 10% amber zone (225..250).
    expect(computeVerdicts([limit({})], [q({ value: 240 })])[0].status).toBe("marginal");
    expect(computeVerdicts([limit({})], [q({ value: 300 })])[0]).toMatchObject({ status: "fail", value: 300, limit: 250 });
    // The extreme matching quantity is the fact, not the first.
    expect(computeVerdicts([limit({})], [q({ value: 10 }), q({ value: 260, time: 2 })])[0].value).toBe(260);
  });
  it("mirrors for a minimum", () => {
    const l = limit({ kind: "min", limit: 0.02 });
    expect(computeVerdicts([l], [q({ value: 0.05 })])[0].status).toBe("pass");
    expect(computeVerdicts([l], [q({ value: 0.021 })])[0].status).toBe("marginal");
    expect(computeVerdicts([l], [q({ value: 0.01 })])[0].status).toBe("fail");
  });
  it("is not-assessed without a matching quantity or with the wrong unit", () => {
    const none = computeVerdicts([limit({})], [q({ field: "OTHER" })])[0];
    expect(none.status).toBe("not-assessed");
    expect(none.detail).toContain("no saved quantity");
    const wrongUnit = computeVerdicts([limit({ unit: "MPa" })], [q({})])[0];
    expect(wrongUnit.status).toBe("not-assessed");
    expect(wrongUnit.detail).toContain("not MPa");
  });
  it("excludes null quantities instead of treating them as zero", () => {
    expect(computeVerdicts([limit({})], [q({ value: null })])[0].status).toBe("not-assessed");
    expect(computeVerdicts([limit({})], [q({ value: null }), q({ value: 10 })])[0].value).toBe(10);
  });
  it("assesses a band: inside, near an edge, and outside", () => {
    const band = limit({ kind: "band", limit: undefined, low: 40, high: 60 });
    expect(computeVerdicts([band], [q({ value: 50 })])[0].status).toBe("pass");
    expect(computeVerdicts([band], [q({ value: 59 })])[0].status).toBe("marginal");
    const out = computeVerdicts([band], [q({ value: 90 }), q({ value: 70 })])[0];
    expect(out.status).toBe("fail");
    expect(out.value).toBe(70); // nearest to the band
  });
  it("balances two selectors against a tolerance", () => {
    const balance = limit({
      kind: "balance", limit: undefined, field: "FLUX", component: "in", region: undefined,
      otherField: "FLUX", otherComponent: "out", tolerancePercent: 5,
    });
    const flux = (component: string, value: number) => q({ field: "FLUX", component, value });
    expect(computeVerdicts([balance], [flux("in", 100), flux("out", 98)])[0]).toMatchObject({ status: "pass", value: 2 });
    expect(computeVerdicts([balance], [flux("in", 100), flux("out", 90)])[0].status).toBe("fail");
    expect(computeVerdicts([balance], [flux("in", 100)])[0].status).toBe("not-assessed");
  });
  it("names the fact quantity so the review can Show it", () => {
    const v = computeVerdicts([limit({})], [q({ value: 120 })])[0];
    expect(v.quantity).toEqual({ field: "STRESS", component: "vonMises", region: "wall", time: 1, unit: "Pa" });
    expect(v.target).toBe("results");
  });
});
