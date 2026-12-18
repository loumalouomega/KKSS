import { makeReview, reviewHtml, summarizeRunReview } from "../app/main/services/workflows/review";
import { verdictRows } from "../app/renderer/home/findings";
import type { Run, Study } from "../app/main/services/workflows/contracts";
import { describe, expect, it } from "vitest";
import { computeVerdicts, sanitizeStudyLimits } from "../app/main/services/workflows/verdicts";
import type { Json, Quantity, StudyLimit } from "../app/main/services/workflows/contracts";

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

describe("conservation and physical checks", () => {
  const conservation = (over: Partial<StudyLimit> = {}): StudyLimit => ({
    label: "load balance", kind: "conservation",
    normalization: "maxAbsTerm", tolerancePercent: 5, signConvention: "Applied load positive toward -x; support reaction opposes it.",
    terms: [
      { label: "reaction", sign: 1, origin: "saved reaction", source: { kind: "quantity", field: "REACTION", component: "x", region: "Fixed", unit: "N" } },
      { label: "applied", sign: -1, origin: "case load table", source: { kind: "setting", path: "assignments.0.values.load", unit: "N" } },
    ],
    ...over,
  });
  const settings: Json = { assignments: [{ values: { load: 100 } }] };
  const reaction = (value: number | null, over: Partial<Quantity> = {}) =>
    q({ field: "REACTION", component: "x", region: "Fixed", kind: "Nodal", reduction: "sum", unit: "N", value, ...over });

  it("sums explicit signed terms from saved quantities and recorded settings, showing every origin", () => {
    const [pass] = computeVerdicts([conservation()], [reaction(101)], settings);
    expect(pass).toMatchObject({ status: "pass", residual: 1, reference: 101, unit: "%" });
    expect(pass.imbalancePercent).toBeCloseTo(0.990099, 4);
    expect(pass.terms).toEqual([
      expect.objectContaining({ label: "reaction", sign: 1, value: 101, contribution: 101, unit: "N", time: 1, origin: "saved reaction" }),
      expect.objectContaining({ label: "applied", sign: -1, value: 100, contribution: -100, unit: "N", origin: "case load table" }),
    ]);
    expect(pass.detail).toContain("reaction = +101 N");
    expect(pass.detail).toContain("applied = −100 N");
    expect(pass.detail).toContain("case load table");
    expect(pass.detail).toContain("Sign convention: Applied load positive");
    expect(computeVerdicts([conservation({ tolerancePercent: 0.5 })], [reaction(101)], settings)[0].status).toBe("fail");
    expect(computeVerdicts([conservation({ tolerancePercent: 0.7 })], [reaction(101)], settings)[0].status).toBe("marginal");
    const scaled = computeVerdicts([conservation()].map(l => ({ ...l, terms: l.terms!.map(t => t.label === "applied" ? { ...t, coefficient: 1.02 } : t) })), [reaction(101)], settings)[0];
    expect(scaled.residual).toBe(-1);
    expect(scaled.reference).toBe(102);
  });

  it("balances heat flux and mass accumulation across multiple terms, including a coefficient", () => {
    const heat: StudyLimit = conservation({
      label: "slab energy", tolerancePercent: 3,
      terms: [
        { label: "outlet", sign: -1, source: { kind: "quantity", field: "HEAT_FLUX", component: "scalar", region: "Right" } },
        { label: "inlet", sign: 1, source: { kind: "quantity", field: "HEAT_FLUX", component: "scalar", region: "Left" } },
        { label: "generation", sign: 1, source: { kind: "quantity", field: "GENERATION", component: "scalar", region: "global" } },
      ],
    });
    const quantities = [
      q({ field: "HEAT_FLUX", component: "scalar", region: "Right", reduction: "sum", unit: "W", value: -49.5 }),
      q({ field: "HEAT_FLUX", component: "scalar", region: "Left", reduction: "sum", unit: "W", value: -50 }),
      q({ field: "GENERATION", component: "scalar", region: "global", reduction: "sum", unit: "W", value: 1.5 }),
    ];
    const [energy] = computeVerdicts([heat], quantities);
    expect(energy).toMatchObject({ status: "pass", residual: 1, reference: 50, imbalancePercent: 2 });
    expect(energy.detail).toContain("outlet = +49.5 W");
    // Transient control volume: inflow − outflow = rate of accumulation.
    const mass = conservation({
      label: "transient mass", normalization: "sumAbsTerms",
      terms: [
        { label: "inflow", sign: 1, coefficient: 1, source: { kind: "quantity", field: "FLUX", component: "scalar", region: "Inlet", unit: "kg/s" } },
        { label: "outflow", sign: -1, source: { kind: "quantity", field: "FLUX", component: "scalar", region: "Outlet", unit: "kg/s" } },
        { label: "accumulation", sign: -1, source: { kind: "quantity", field: "ACCUMULATION", component: "scalar", region: "Fluid", unit: "kg/s" } },
      ],
    });
    const flux = (region: string, value: number, field = "FLUX") => q({ field, component: "scalar", region, reduction: "sum", unit: "kg/s", value });
    expect(computeVerdicts([mass], [flux("Inlet", 10), flux("Outlet", 7), flux("Fluid", 3, "ACCUMULATION")])[0]).toMatchObject({ status: "pass", residual: 0, reference: 20 });
  });

  it("detects a missing boundary or null value and never invents a zero", () => {
    const balance = conservation();
    const missing = computeVerdicts([balance], [reaction(100)], {})[0];
    expect(missing.status).toBe("not-assessed");
    expect(missing.missing).toEqual(["applied: case setting assignments.0.values.load is absent or not a finite number"]);
    expect(missing.terms?.map(t => [t.label, t.value, t.missing])).toEqual([
      ["reaction", 100, undefined],
      ["applied", null, expect.stringContaining("absent")],
    ]);
    expect(missing.detail).toContain("missing");
    const boundary = computeVerdicts([conservation({
      terms: [
        { label: "inlet", sign: 1, source: { kind: "quantity", field: "FLUX", component: "scalar", region: "Inlet", unit: "kg/s" } },
        { label: "outlet", sign: -1, source: { kind: "quantity", field: "FLUX", component: "scalar", region: "Outlet", unit: "kg/s" } },
      ],
    })], [q({ field: "FLUX", component: "scalar", region: "Inlet", reduction: "sum", unit: "kg/s", value: 2 })])[0];
    expect(boundary.status).toBe("not-assessed");
    expect(boundary.missing?.join(" ")).toContain("Outlet");
    const nullValue = computeVerdicts([conservation({
      terms: [
        { label: "reaction", sign: 1, source: { kind: "quantity", field: "REACTION", component: "x", region: "Fixed" } },
        { label: "applied", sign: -1, source: { kind: "setting", path: "assignments.0.values.load", unit: "N" } },
      ],
    })], [reaction(null)], settings)[0];
    expect(nullValue.status).toBe("not-assessed");
    expect(nullValue.missing?.[0]).toContain("null value");
  });

  it("handles near-zero references without dividing by zero and checks an absolute tolerance", () => {
    const zero = conservation({ terms: [
      { label: "reaction", sign: 1, source: { kind: "quantity", field: "REACTION", component: "x", region: "Fixed", unit: "N" } },
      { label: "applied", sign: -1, source: { kind: "setting", path: "assignments.0.values.load", unit: "N" } },
    ] });
    const [indeterminate] = computeVerdicts([zero], [reaction(0)], { assignments: [{ values: { load: 0 } }] });
    expect(indeterminate.status).toBe("not-assessed");
    expect(indeterminate.imbalancePercent).toBeNull();
    expect(indeterminate.detail).toContain("near-zero");
    expect(Number.isFinite(indeterminate.residual!)).toBe(true);
    expect(Number.isFinite(indeterminate.reference!)).toBe(true);
    {
      const tol = conservation({
        normalization: "fixed", reference: 1e-15, absoluteTolerance: 0.15,
        terms: [
          { label: "reaction", sign: 1, source: { kind: "quantity", field: "REACTION", component: "x", region: "Fixed", unit: "N" } },
          { label: "applied", sign: -1, source: { kind: "setting", path: "assignments.0.values.load", unit: "N" } },
        ],
      });
      const absolute = computeVerdicts([tol], [reaction(0.2)], { assignments: [{ values: { load: 0.08 } }] })[0];
      expect(absolute).toMatchObject({ status: "pass", unit: "N", limit: 0.15, imbalancePercent: null });
      expect(absolute.value).toBeCloseTo(0.12, 12);
      expect(computeVerdicts([tol], [reaction(0.4)], { assignments: [{ values: { load: 0.08 } }] })[0].status).toBe("fail");
    }
    // A genuinely small but non-zero reference still normalizes normally.
    expect(computeVerdicts([zero], [reaction(1e-10)], { assignments: [{ values: { load: 1e-10 } }] })[0].status).toBe("pass");
  });

  it("captures normalization choices, mixed units and sanitizer rules", () => {
    const fixed = conservation({ normalization: "fixed", reference: 200 });
    expect(computeVerdicts([fixed], [reaction(101)], settings)[0]).toMatchObject({ status: "pass", reference: 200, imbalancePercent: 0.5 });
    const sum = conservation({ normalization: "sumAbsTerms" });
    expect(computeVerdicts([sum], [reaction(101)], settings)[0].reference).toBe(201);
    const noUnitFilter = conservation({ terms: [
      { label: "reaction", sign: 1, source: { kind: "quantity", field: "REACTION", component: "x", region: "Fixed" } },
      { label: "applied", sign: -1, source: { kind: "setting", path: "assignments.0.values.load", unit: "N" } },
    ] });
    const mixed = computeVerdicts([noUnitFilter], [reaction(101, { unit: "kN" })], settings)[0];
    expect(mixed.status).toBe("not-assessed");
    expect(mixed.detail).toContain("different or undeclared units");
    const clean = sanitizeStudyLimits([
      conservation(),
      conservation({ terms: [{ label: "only one", sign: 1, source: { kind: "setting", path: "a", unit: "N" } }] }),
      conservation({ normalization: "fixed" }),
      conservation({ terms: [
        { label: "bad sign", sign: 2 as 1, source: { kind: "setting", path: "a", unit: "N" } },
        { label: "no unit", sign: 1, source: { kind: "setting", path: "b" } },
      ] }),
      { kind: "max", field: "X", component: "Y", limit: 1 },
    ]);
    expect(clean.map(l => l.kind)).toEqual(["conservation", "max"]);
    expect(clean[0].terms).toHaveLength(2);
    expect(clean[0].normalization).toBe("maxAbsTerm");
  });

  it("reports on every conservation term and origin in review HTML, summary and JSON", () => {
    const study = { id: "s", name: "Bracket", limits: [conservation()] } as Study;
    const run = { id: "r1", state: "succeeded", settings, artifacts: [{ ownerId: "r1", role: "result", reference: q({}).source }] } as Run;
    const review = makeReview(1, study, run, undefined, undefined, [reaction(101)]);
    expect(review.verdicts?.[0].terms?.map(t => t.origin)).toEqual(["saved reaction", "case load table"]);
    for (const text of [reviewHtml(review), summarizeRunReview(review)]) {
      expect(text).toContain("saved reaction");
      expect(text).toContain("case load table");
      expect(text).toContain("imbalance");
    }
    expect(verdictRows(review)?.[0].detail).toContain("case load table");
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
