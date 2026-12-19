import { describe, expect, it } from "vitest";
import {
  changeReviewTool,
  reviewEngineeringChange,
  type EngineeringChangeReviewOptions,
  type RevisionBundleInput,
} from "../app/main/services/workflows/changeReview";

function baseBundle(id: string): RevisionBundleInput {
  return {
    id,
    studyId: "study-1",
    studyName: "Cantilever",
    savedAt: 100,
    settings: {
      solver: { linear_solver: "cg", tolerance: 1e-6 },
      time: { end: 1, step: 0.1 },
    },
    materials: { steel: { density: 7850, E: 210e9 } },
    geometryDigest: "geo-a",
    meshDigest: "mesh-a",
    regionCounts: { solid: 10, support: 2 },
    supports: [{ region: "clamp", dofs: ["x", "y", "z"], value: 0 }],
    solverRevision: "kratos-10.4.3",
    runId: `run-${id}`,
    runState: "succeeded",
    quantities: [
      { field: "DISPLACEMENT", kind: "Nodal", component: "magnitude", region: "tip", time: 1, reduction: "max", value: 1, unit: "mm", runId: `run-${id}` },
      { field: "REACTION", kind: "Nodal", component: "z", region: "base", reduction: "sum", value: 100, unit: "N", runId: `run-${id}` },
      { field: "TEMP", component: "scalar", region: "mid", reduction: "mean", value: null, unit: "K", runId: `run-${id}` },
      { field: "STRESS", kind: "Elemental", component: "vonMises", region: "root", reduction: "max", value: 50, unit: "MPa", runId: `run-${id}` },
    ],
  };
}

describe("engineering change review", () => {
  it("compares settings, materials, digests, region counts, supports and quantities while keeping missing values null", () => {
    const before = baseBundle("a");
    const after: RevisionBundleInput = {
      ...baseBundle("b"),
      settings: {
        solver: { linear_solver: "cg", tolerance: 1e-8 },
        time: { end: 1, step: 0.05 },
      },
      materials: { steel: { density: 7800, E: 210e9 } },
      geometryDigest: "geo-b",
      meshDigest: "mesh-a",
      regionCounts: { solid: 12, support: 2, load: 1 },
      supports: [{ region: "clamp", dofs: ["x", "y", "z"], value: 0 }, { region: "roller", dofs: ["z"], value: 0 }],
      quantities: [
        { field: "DISPLACEMENT", kind: "Nodal", component: "magnitude", region: "tip", time: 1, reduction: "max", value: 1.2, unit: "mm", runId: "run-b" },
        { field: "REACTION", kind: "Nodal", component: "z", region: "base", reduction: "sum", value: 0.1, unit: "kN", runId: "run-b" },
        { field: "TEMP", component: "scalar", region: "mid", reduction: "mean", value: 300, unit: "K", runId: "run-b" },
        { field: "ENERGY", component: "scalar", region: "solid", reduction: "sum", value: 5, unit: "J", runId: "run-b" },
      ],
    };
    const review = reviewEngineeringChange({
      before, after,
      comments: [
        { id: "c1", author: "Alice", text: "Check the tighter tolerance", target: { kind: "parameter", path: "solver.tolerance" } },
        { id: "c2", text: "Mention density change", target: { kind: "parameter", path: "materials.steel" } },
        { id: "c3", text: "Linear solver unchanged?", target: { kind: "parameter", path: "solver.linear_solver" } },
        { id: "c4", text: "Unknown target", target: { kind: "parameter", path: "solver.missing" } },
        { id: "c5", text: "Review new run", target: { kind: "run", runId: "run-b" } },
        { id: "c6", text: "Stale run", target: { kind: "run", runId: "run-z" } },
      ],
    });

    expect(review.revisions.before).toMatchObject({ id: "a", studyName: "Cantilever", runId: "run-a", runState: "succeeded" });
    expect(review.revisions.after.id).toBe("b");
    expect(review.digests.geometry).toEqual({ before: "geo-a", after: "geo-b", changed: true });
    expect(review.digests.mesh).toEqual({ before: "mesh-a", after: "mesh-a", changed: false });
    expect(review.solverRevision).toEqual({ before: "kratos-10.4.3", after: "kratos-10.4.3", changed: false });

    const inputPaths = review.inputs.map(entry => entry.path);
    expect(inputPaths).toEqual(expect.arrayContaining([
      "solver.tolerance", "time.step", "materials.steel.density", "geometryDigest",
      "regionCounts.solid", "regionCounts.load", "supports.1.region",
    ]));
    expect(inputPaths).not.toContain("solver.linear_solver");
    expect(inputPaths).not.toContain("materials.steel.E");
    expect(inputPaths).not.toContain("meshDigest");
    expect(review.inputs.find(entry => entry.path === "solver.tolerance")).toMatchObject({
      category: "case-setting", before: 1e-6, after: 1e-8, beforePresent: true, afterPresent: true,
      classification: "input", supportRelated: false,
    });
    expect(review.inputs.find(entry => entry.path === "materials.steel.density")).toMatchObject({
      category: "material", before: 7850, after: 7800,
    });
    expect(review.inputs.find(entry => entry.path === "geometryDigest")).toMatchObject({
      category: "geometry-digest", before: "geo-a", after: "geo-b",
    });
    expect(review.inputs.find(entry => entry.path === "regionCounts.load")).toMatchObject({
      category: "region-count", before: null, after: 1, beforePresent: false, afterPresent: true,
    });
    expect(review.supportChanges.map(entry => entry.path)).toEqual(expect.arrayContaining(["supports.1.region", "supports.1.dofs.0", "supports.1.value"]));
    expect(review.supportChanges.every(entry => entry.category === "support" || entry.supportRelated)).toBe(true);
    expect(review.findings.join(" ")).toMatch(/both solves succeeded/);
    expect(review.draftReview).toMatch(/Both solves succeeded, but a support condition changed/);

    const quantityByPath = new Map(review.quantityChanges.map(change => [`${change.definition.field}/${change.definition.component}`, change]));
    const displacement = quantityByPath.get("DISPLACEMENT/magnitude")!;
    expect(displacement.before).toMatchObject({ present: true, value: 1, unit: "mm", runId: "run-a" });
    expect(displacement.after).toMatchObject({ present: true, value: 1.2, unit: "mm", runId: "run-b" });
    expect(displacement.valueDelta).toBeCloseTo(0.2, 12);
    expect(displacement.relativeChangePercent).toBeCloseTo(20, 10);
    expect(displacement.reason).toBeUndefined();

    const reaction = quantityByPath.get("REACTION/z")!;
    expect(reaction.valueDelta).toBeNull();
    expect(reaction.relativeChangePercent).toBeNull();
    expect(reaction.reason).toMatch(/units differ/);

    const temp = quantityByPath.get("TEMP/scalar")!;
    expect(temp.before.value).toBeNull();
    expect(temp.after.value).toBe(300);
    expect(temp.valueDelta).toBeNull();
    expect(temp.reason).toMatch(/missing \(null\)/);

    const stress = quantityByPath.get("STRESS/vonMises")!;
    expect(stress.before.present).toBe(true);
    expect(stress.after.present).toBe(false);
    expect(stress.reason).toMatch(/missing from the after/);

    const energy = quantityByPath.get("ENERGY/scalar")!;
    expect(energy.before.present).toBe(false);
    expect(energy.reason).toMatch(/missing from the before/);
    expect(review.outputs).toHaveLength(5);
    expect(review.outputs.every(entry => entry.classification === "output" && entry.category === "quantity")).toBe(true);

    expect(review.comments.find(comment => comment.id === "c1")).toMatchObject({
      linked: true, author: "Alice", target: { kind: "parameter", path: "solver.tolerance" },
    });
    expect(review.comments.find(comment => comment.id === "c1")!.matchedChanges.map(entry => entry.path)).toEqual(["solver.tolerance"]);
    expect(review.comments.find(comment => comment.id === "c2")!.matchedChanges.map(entry => entry.path)).toContain("materials.steel.density");
    expect(review.comments.find(comment => comment.id === "c3")).toMatchObject({ linked: true, note: expect.stringMatching(/did not change/) });
    expect(review.comments.find(comment => comment.id === "c3")!.matchedChanges).toEqual([]);
    expect(review.comments.find(comment => comment.id === "c4")).toMatchObject({ linked: false, reason: expect.stringMatching(/No matching/) });
    const runComment = review.comments.find(comment => comment.id === "c5")!;
    expect(runComment.linked).toBe(true);
    expect(runComment.matchedRuns).toEqual([{ revision: "after", runId: "run-b", state: "succeeded", quantityPaths: expect.arrayContaining(["quantity.DISPLACEMENT.magnitude.tip.max.t1"]) }]);
    expect(review.comments.find(comment => comment.id === "c6")).toMatchObject({ linked: false, reason: expect.stringMatching(/No run "run-z"/) });
    expect(review.summary).toMatchObject({
      inputChangeCount: review.inputs.length,
      outputChangeCount: 5,
      quantityChangeCount: 5,
      commentCount: 6,
      linkedCommentCount: 4,
    });

    expect(review.attribution).toMatchObject({ solverRevisionChanged: false, inputsChanged: true, outputsChanged: true, classification: "inputs-changed" });
    expect(review.draftReview).toContain("# Engineering change review: Cantilever (a) → Cantilever (b)");
    expect(review.draftReview).toContain("## Changed inputs");
    expect(review.draftReview).toContain("## Changed outputs");
    expect(review.draftReview).toContain("## Support conditions");
    expect(review.draftReview).toContain("Check the tighter tolerance");
    expect(review.draftReview).toContain("unlinked");
    expect(review.assumptions.join(" ")).toMatch(/missing values stay null/);
  });

  it("separates changed inputs from changed outputs when the solver revision differs", () => {
    const before = baseBundle("a");
    const after: RevisionBundleInput = {
      ...baseBundle("b"),
      solverRevision: "kratos-10.4.4",
      settings: { ...baseBundle("b").settings, solver: { linear_solver: "cg", tolerance: 1e-8 } },
      quantities: baseBundle("b").quantities!.map(quantity =>
        quantity.field === "DISPLACEMENT" ? { ...quantity, value: 1.5, runId: "run-b" } : { ...quantity, runId: "run-b" }
      ),
    };
    const review = reviewEngineeringChange({ before, after });
    expect(review.solverRevision).toEqual({ before: "kratos-10.4.3", after: "kratos-10.4.4", changed: true });
    expect(review.context).toHaveLength(1);
    expect(review.context[0]).toMatchObject({ category: "solver-revision", path: "solverRevision", classification: "context" });
    expect(review.inputs.map(entry => entry.path)).toEqual(["solver.tolerance"]);
    expect(review.outputs.map(entry => entry.path)).toContain("quantity.DISPLACEMENT.magnitude.tip.max.t1");
    expect(review.outputs.every(entry => entry.classification === "output")).toBe(true);
    expect(review.attribution.classification).toBe("solver-revision-changed");
    expect(review.attribution.note).toMatch(/cannot be attributed to the inputs alone/);
    expect(review.findings.join(" ")).toMatch(/Solver revision changed from kratos-10\.4\.3 to kratos-10\.4\.4/);
    expect(review.draftReview).toMatch(/## Solver revision and output attribution/);
    expect(review.draftReview).toMatch(/cannot be attributed to the inputs alone/);

    const outputOnly = reviewEngineeringChange({
      before,
      after: {
        ...baseBundle("b"),
        solverRevision: "kratos-10.4.4",
        quantities: baseBundle("b").quantities!.map(quantity =>
          quantity.field === "DISPLACEMENT" ? { ...quantity, value: 2, runId: "run-b" } : { ...quantity, runId: "run-b" }
        ),
      },
    });
    expect(outputOnly.attribution.classification).toBe("solver-revision-changed");
    expect(outputOnly.attribution.note).toMatch(/not attributable to inputs/);
    expect(outputOnly.inputs).toEqual([]);
    expect(outputOnly.outputs).toHaveLength(1);
  });

  it("flags output-only changes without a solver change and supports a no-change review", () => {
    const before = baseBundle("a");
    const changed = reviewEngineeringChange({
      before,
      after: {
        ...baseBundle("b"),
        quantities: baseBundle("b").quantities!.map(quantity =>
          quantity.field === "DISPLACEMENT" ? { ...quantity, value: 2, runId: "run-b" } : { ...quantity, runId: "run-b" }
        ),
      },
    });
    expect(changed.attribution).toMatchObject({ solverRevisionChanged: false, inputsChanged: false, outputsChanged: true, classification: "outputs-changed-without-input-change" });
    expect(changed.findings.join(" ")).toMatch(/outputs|Reference quantities changed/);

    const same = reviewEngineeringChange({ before, after: { ...before, id: "a-copy" } });
    expect(same.inputs).toEqual([]);
    expect(same.outputs).toEqual([]);
    expect(same.attribution.classification).toBe("no-changes");
    expect(same.draftReview).toContain("No recorded input changes.");
    expect(same.draftReview).toContain("No findings.");

    const supportOnly = reviewEngineeringChange({
      before: { ...baseBundle("a"), settings: { ...baseBundle("a").settings, boundary: { fixed_displacement: 0 } } },
      after: { ...baseBundle("b"), settings: { ...baseBundle("b").settings, boundary: { fixed_displacement: 0.1 } } },
    });
    expect(supportOnly.supportChanges.map(entry => entry.path)).toEqual(["boundary.fixed_displacement"]);
    expect(supportOnly.inputs[0].supportRelated).toBe(true);
    expect(supportOnly.findings.join(" ")).toMatch(/both solves succeeded/);
  });

  it("withholds deltas for zero references and matches quantities by their full definition", () => {
    const before = baseBundle("a");
    const after: RevisionBundleInput = {
      ...baseBundle("b"),
      quantities: [
        { field: "DISPLACEMENT", kind: "Nodal", component: "magnitude", region: "tip", time: 1, reduction: "max", value: 1, unit: "mm" },
        { field: "DISPLACEMENT", kind: "Nodal", component: "magnitude", region: "tip", time: 2, reduction: "max", value: 2, unit: "mm" },
        { field: "PRESSURE", component: "scalar", region: "inlet", reduction: "mean", value: 10, unit: "Pa" },
      ],
    };
    const beforeWithZero: RevisionBundleInput = {
      ...before,
      quantities: [
        { field: "DISPLACEMENT", kind: "Nodal", component: "magnitude", region: "tip", time: 1, reduction: "max", value: 0, unit: "mm" },
        { field: "DISPLACEMENT", kind: "Nodal", component: "magnitude", region: "tip", time: 2, reduction: "max", value: 1, unit: "mm" },
      ],
    };
    const review = reviewEngineeringChange({ before: beforeWithZero, after });
    const t1 = review.quantityChanges.find(change => change.path.endsWith(".t1"))!;
    expect(t1.valueDelta).toBe(1);
    expect(t1.relativeChangePercent).toBeNull();
    expect(t1.reason).toMatch(/before value is near zero/);
    const t2 = review.quantityChanges.find(change => change.path.endsWith(".t2"))!;
    expect(t2.valueDelta).toBe(1);
    expect(t2.relativeChangePercent).toBeCloseTo(100, 12);
    const pressure = review.quantityChanges.find(change => change.path.includes("PRESSURE"))!;
    expect(pressure.before.present).toBe(false);
    expect(pressure.reason).toMatch(/missing from the before/);
    expect(review.quantityChanges).toHaveLength(3);

    expect(() => reviewEngineeringChange({
      before: { ...beforeWithZero, quantities: [beforeWithZero.quantities![0], beforeWithZero.quantities![0]] },
      after,
    })).toThrow(/repeats definition/);
    expect(reviewEngineeringChange({
      before,
      after: { ...baseBundle("b"), quantities: baseBundle("b").quantities!.map(quantity => ({ ...quantity, runId: "run-b" })) },
    }).quantityChanges).toEqual([]);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const before = baseBundle("a");
    const valid: EngineeringChangeReviewOptions = { before, after: { ...baseBundle("b"), settings: { ...baseBundle("b").settings, time: { end: 2, step: 0.1 } } } };
    expect(() => reviewEngineeringChange({ ...valid, before: { ...before, id: "" } })).toThrow(/before\.id/);
    expect(() => reviewEngineeringChange({ ...valid, before: { ...before, settings: [] as never } })).toThrow(/settings must be a JSON object/);
    expect(() => reviewEngineeringChange({
      ...valid,
      before: { ...before, settings: { bad: Number.NaN as never } },
    })).toThrow(/non-finite/);
    expect(() => reviewEngineeringChange({
      ...valid,
      before: { ...before, regionCounts: { solid: -1 } },
    })).toThrow(/non-negative integer/);
    expect(() => reviewEngineeringChange({
      ...valid,
      before: { ...before, quantities: [{ field: "X", component: "y", value: Number.NaN }] },
    })).toThrow(/finite number or null/);
    expect(() => reviewEngineeringChange({
      ...valid,
      comments: [{ text: "", target: { kind: "run", runId: "r" } }],
    })).toThrow(/text/);
    expect(() => reviewEngineeringChange({
      ...valid,
      comments: [{ text: "bad", target: { kind: "unknown", path: "x" } as never }],
    })).toThrow(/target\.kind/);
    expect(() => reviewEngineeringChange({
      ...valid,
      comments: [{ text: "missing path", target: { kind: "parameter" } as never }],
    })).toThrow(/target\.path/);

    const tool = changeReviewTool();
    expect(tool.name).toBe("app__run_change_review");
    const result = await tool.invoke(valid as unknown as Record<string, unknown>) as { inputs: Array<{ path: string }>; draftReview: string };
    expect(result.inputs.map(entry => entry.path)).toEqual(["time.end"]);
    expect(result.draftReview).toContain("time.end");
  });
});
