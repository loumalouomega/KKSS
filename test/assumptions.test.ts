import { describe, expect, it } from "vitest";
import { deriveModelAssumptions, sanitizeUserAssumptions } from "../app/main/services/workflows/assumptions";
import { makeReview, reviewHtml, summarizeRunReview } from "../app/main/services/workflows/review";
import { defaultCaseState } from "../mesh-host/src/problemtype/api";
import { BUILTIN_PROBLEMTYPES } from "../mesh-host/src/problemtype/builtins";
import type { Run, Study } from "../app/main/services/workflows/contracts";

const settings = (values: Record<string, unknown>, problemtypeId = "structural") => ({
  problemtypeId,
  values,
}) as never;

describe("deriveModelAssumptions", () => {
  it("names the static/linear case from settings alone", () => {
    expect(deriveModelAssumptions(settings({ solver_type: "static", materialLaw: "LinearElastic2D" }))).toEqual([
      "Static analysis (time-independent loads as configured)",
      "Linear material law (LinearElastic2D)",
    ]);
  });

  it("names transient, turbulence and compressibility from their settings", () => {
    expect(deriveModelAssumptions(settings({
      solverType: "transient",
      turbulenceModel: "k-epsilon",
      incompressible: true,
    }, "fluid"))).toEqual([
      "Transient/dynamic analysis as configured",
      "Turbulence model: k-epsilon",
      "Incompressible flow as configured",
    ]);
    expect(deriveModelAssumptions(settings({ turbulenceModel: "laminar" }, "fluid"))).toEqual([
      "Laminar flow model (no turbulence model)",
    ]);
  });

  it("reads the sections of a real case", () => {
    const real = (id: string, problem: Record<string, unknown> = {}) => {
      const state = defaultCaseState(BUILTIN_PROBLEMTYPES.find((p) => p.decl.id === id)!.decl);
      Object.assign(state.values.problem, problem);
      return deriveModelAssumptions(state as never);
    };
    expect(real("structural")).toEqual(["Static analysis (time-independent loads as configured)"]);
    expect(real("structural", { solverType: "eigen_value" })).toEqual(["Eigenvalue (modal) analysis as configured"]);
    expect(real("structural", { solverType: "buckling" })).toEqual(["Buckling of a perfect part: no imperfections or yielding"]);
    expect(real("convectionDiffusion", { solverType: "stationary" })).toEqual(["Steady-state analysis as configured"]);
    expect(real("rans")).toEqual(["Turbulence model: k_epsilon", "Steady-state analysis as configured"]);
    expect(real("fluid")).toEqual(["Transient (time-stepped) analysis as configured"]);
  });

  it("falls back to time-stepped only when no solver type speaks", () => {
    expect(deriveModelAssumptions(settings({ timeStep: 0.1, endTime: 2 }))).toEqual([
      "Transient (time-stepped) analysis as configured",
    ]);
    expect(deriveModelAssumptions(settings({ solver_type: "steady", timeStep: 0.1 }))).toEqual([
      "Steady-state analysis as configured",
    ]);
  });

  it("claims nothing from the problemtype id or unknown settings alone", () => {
    expect(deriveModelAssumptions(settings({ someUnknownKey: "x" }, "structural"))).toEqual([]);
    expect(deriveModelAssumptions(null as never)).toEqual([]);
    expect(deriveModelAssumptions(settings({}, "structural"))).toEqual([]);
  });

  it("appends sanitized user assumptions verbatim, de-duplicated", () => {
    expect(sanitizeUserAssumptions(["  contact neglected ", "", 42, "contact neglected", "x".repeat(400)])).toEqual([
      "contact neglected",
      "x".repeat(300),
    ]);
    const derived = deriveModelAssumptions(
      settings({ solver_type: "static" }),
      ["Contact neglected", "Static analysis (time-independent loads as configured)"]
    );
    expect(derived).toEqual([
      "Static analysis (time-independent loads as configured)",
      "Contact neglected",
    ]);
  });
});

describe("review assumptions", () => {
  const study = {
    id: "s1", name: "Bracket", source: { kind: "file", path: "m.step", revision: "r0" },
    meshing: {}, caseSettings: null, runs: [], assumptions: ["Contact neglected"],
  } as unknown as Study;
  const run = {
    id: "run1", studyId: "s1", state: "succeeded", directory: ".kkss/runs/run1",
    sourceRevision: "r0", meshRevision: "r1",
    settings: settings({ solver_type: "static", materialLaw: "LinearElastic2D" }),
    artifacts: [],
  } as unknown as Run;

  it("carries derived + user assumptions on the review, its HTML and its summary", () => {
    const review = makeReview(1, study, run, "Begin Nodes\n1 0 0 0\nEnd Nodes");
    expect(review.assumptions).toEqual([
      "Static analysis (time-independent loads as configured)",
      "Linear material law (LinearElastic2D)",
      "Contact neglected",
    ]);
    expect(reviewHtml(review)).toContain("Model assumptions");
    expect(reviewHtml(review)).toContain("Contact neglected");
    expect(summarizeRunReview(review)).toContain("Model assumptions (3):");
    expect(summarizeRunReview(review)).toContain("- Contact neglected [assumptions]");
  });

  it("omits the field entirely when nothing is derived or typed", () => {
    const bare = { ...study, assumptions: undefined } as unknown as Study;
    const bareRun = { ...run, settings: settings({}, "structural") } as unknown as Run;
    const review = makeReview(1, bare, bareRun);
    expect(review.assumptions).toBeUndefined();
    expect(reviewHtml(review)).not.toContain("Model assumptions");
  });
});
