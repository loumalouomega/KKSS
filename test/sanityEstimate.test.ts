import { describe, expect, it } from "vitest";
import type { Quantity, Run, Study } from "../app/main/services/workflows/contracts";
import { makeReview, summarizeRunReview } from "../app/main/services/workflows/review";
import { computeSanityEstimates } from "../app/main/services/workflows/sanityEstimate";

describe("computeSanityEstimates", () => {
  it("computes Euler-Bernoulli cantilever tip deflection and warns on order-of-magnitude mismatch", () => {
    const settings = {
      problemtypeId: "structural",
      values: { L: 2, b: 0.1, h: 0.2, youngModulus: 2e11, tipLoad: 1000 },
    };
    // I = 0.1 * 0.008 / 12 = 6.6667e-5
    // delta = 1000 * 8 / (3 * 2e11 * 6.6667e-5) = 2e-4 m
    const closeQty: Quantity = {
      field: "DISPLACEMENT",
      kind: "Nodal",
      component: "magnitude",
      region: "Tip",
      time: 1,
      reduction: "max",
      unit: "m",
      value: 2.05e-4,
      runId: "r1",
      source: { kind: "project", path: "r.vtu", revision: "rev" },
    };
    const ok = computeSanityEstimates(settings, [closeQty]);
    expect(ok.estimates).toHaveLength(1);
    expect(ok.estimates[0]?.label).toBe("estimate");
    expect(ok.estimates[0]?.value).toBeCloseTo(2e-4, 6);
    expect(ok.estimates[0]?.ratio).toBeCloseTo(1.025, 2);
    expect(ok.findings).toEqual([]);

    const badQty: Quantity = { ...closeQty, value: 0.2 };
    const bad = computeSanityEstimates(settings, [badQty]);
    expect(bad.findings).toHaveLength(1);
    expect(bad.findings[0]?.severity).toBe("warning");
    expect(bad.findings[0]?.message).toContain("check units, loads and supports");
  });

  it("computes 1D thermal slab, Hagen-Poiseuille pipe, and cantilever first mode", () => {
    const slab = computeSanityEstimates({
      problemtypeId: "thermal",
      values: { L: 0.1, conductivity: 50, T0: 300, T1: 400 },
    });
    expect(slab.estimates[0]?.kind).toBe("thermal-1d-slab");
    expect(slab.estimates[0]?.value).toBeCloseTo(50000, 3);

    const pipe = computeSanityEstimates({
      problemtypeId: "fluid",
      values: { L: 1, viscosity: 1e-3, meanVelocity: 0.5, diameter: 0.02 },
    });
    expect(pipe.estimates[0]?.kind).toBe("pipe-poiseuille");
    expect(pipe.estimates[0]?.value).toBeCloseTo(40, 6);

    const eigen = computeSanityEstimates({
      problemtypeId: "structural-eigen",
      values: { L: 1, b: 0.05, h: 0.02, youngModulus: 2.1e11, density: 7850 },
    });
    expect(eigen.estimates[0]?.kind).toBe("cantilever-first-mode");
    expect(eigen.estimates[0]?.unit).toBe("Hz");
    expect(eigen.estimates[0]?.value).toBeGreaterThan(10);
  });

  it("returns empty for unrecognised setups without forcing a comparison", () => {
    const res = computeSanityEstimates({ problemtypeId: "structural", values: { foo: 42 } });
    expect(res.estimates).toEqual([]);
    expect(res.findings).toEqual([]);
  });

  it("attaches sanityEstimates to Review and cites them in summarizeRunReview", () => {
    const study: Study = {
      id: "s1",
      name: "Beam",
      source: { kind: "project", path: "beam.step", revision: "r1" },
      meshing: {},
      caseSettings: {},
      runs: [],
    };
    const run: Run = {
      id: "run-1",
      studyId: "s1",
      sourceRevision: "r1",
      meshRevision: "m1",
      settings: { problemtypeId: "structural", values: { L: 2, b: 0.1, h: 0.2, youngModulus: 2e11, tipLoad: 1000 } },
      directory: ".kkss/runs/run-1",
      state: "succeeded",
      artifacts: [],
    };
    const review = makeReview(1, study, run);
    expect(review.sanityEstimates).toHaveLength(1);
    const summary = summarizeRunReview(review);
    expect(summary).toContain("[sanityEstimates]");
    expect(summary).toContain("labelled estimate");
  });
});
