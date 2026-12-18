import { makeReview, reviewHtml, summarizeRunReview } from "../app/main/services/workflows/review";
import { verdictRows } from "../app/renderer/home/findings";
import type { Run, Study } from "../app/main/services/workflows/contracts";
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

describe("saved limit history", () => {
  const values = [q({ time: 0.15, value: 290 }), q({ time: 0, value: 190 }),
    q({ time: 0.1, value: 265 }), q({ time: 0.05, value: 250 }), q({ time: 0.2, value: 290 })];
  it("orders the evidence without modifying it and picks the earliest tied extreme", () => {
    const [v] = computeVerdicts([limit({})], values);
    expect(v.history).toEqual({ indices: [1, 3, 2, 0, 4], worst: 3, worstMargin: -40, firstViolation: 2 });
    expect(v.quantity?.time).toBe(0.15);
    expect(values[0].time).toBe(0.15);
    expect(v.detail).toContain("First recorded violation at t=0.1");
  });
  it("preserves zero positions, signed minimum margins and missing samples", () => {
    const [v] = computeVerdicts([limit({ kind: "min" })], [...values, q({ time: -1, value: null })]);
    expect(v.history).toMatchObject({ firstViolation: 0, worst: 0, worstMargin: -60 });
    const [inside] = computeVerdicts([limit({ limit: 290 })], values);
    expect(inside.history?.worstMargin).toBe(0);
    expect(inside.history).not.toHaveProperty("firstViolation");
  });
  it("rejects mixed units and does not invent a timeline across unrelated measurements", () => {
    expect(computeVerdicts([limit({})], [...values, q({ unit: "MPa" })])[0].status).toBe("not-assessed");
    for (const extra of [q({ time: 0 }), q({ reduction: "mean" }), q({ region: "tip" }),
      q({ source: { ...values[0].source, revision: "different" } }), q({ kind: "Elemental" })]) {
      expect(computeVerdicts([limit({})], [...values, extra])[0].history).toBeUndefined();
    }
  });
});

it("reports the same current samples in Home, the offline report and the assistant", () => {
  const study = { id: "s", name: "Beam", limits: [limit({})] } as Study;
  const run = { id: "r1", state: "succeeded", settings: {}, artifacts: [
    { ownerId: "r1", role: "result", reference: q({}).source },
  ] } as Run;
  const review = makeReview(1, study, run, undefined, undefined, [
    q({ time: 0.15, value: 270 }), q({ time: 0.1 }), q({ time: 0.2, value: 300 }),
    q({ time: 0.01, value: 500, source: { ...q({}).source, revision: "old" } }),
  ]);
  expect(verdictRows(review)?.[0].history?.points).toEqual([
    { time: 0.1, value: 100 }, { time: 0.15, value: 270 }, { time: 0.2, value: 300 },
  ]);
  for (const text of [reviewHtml(review), summarizeRunReview(review)]) {
    expect(text).toContain("Worst margin -50 Pa");
    expect(text).toContain("First recorded violation at t=0.15");
  }
  expect(verdictRows({ ...review, evidence: { quantities: [] } })?.[0].history).toBeUndefined();
});
