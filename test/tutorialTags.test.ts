import { describe, expect, it } from "vitest";
import * as path from "node:path";
import committed from "../app/main/services/tutorialTags.json";
import { buildTags } from "../tools/tutorials/tags.mjs";
import { filterByTerms } from "../app/shared/termFilter";
import { tutorialTags } from "../app/main/services/tutorialTags";
import { tutorials } from "../app/main/services/tutorialDownload";

describe("tutorial tags", () => {
  it("agree with the case files (run node tools/tutorials/tags.mjs after changing a case)", () => {
    expect(committed).toEqual(buildTags(path.resolve(__dirname, "../doc/public/examples/tutorials")));
  });
  const rows = tutorials.map((c) => ({ id: c.id, text: `${c.title} ${c.family} ${tutorialTags(c.id).join(" · ")}` }));
  it("keeps only cases with every term", () => {
    const found = filterByTerms(rows, "static, pressure load", (r) => r.text).items.map((r) => r.id);
    expect(found).toContain("structural");
    expect(found).not.toContain("fluid");
  });
  it("finds the contact benchmarks by material, formulation and load", () => {
    const ids = (query: string) => filterByTerms(rows, query, r => r.text).items.map(r => r.id);
    expect(ids("frictionless, hyperelastic")).toEqual(["double_arch", "shallow_ironing_3D"]);
    expect(ids("nonlinear, torsion")).toEqual(["beam_nonlinear_cantilever3D_bathe"]);
    expect(ids("truss, prescribed displacement")).toEqual(["truss_snap_through"]);
    expect(ids("mortar, surface load")).toEqual(["hertz"]);
    expect(ids("mortar, hyperelastic")).toHaveLength(4);
  });
  it.each([
    ["slab, heat flux", "cooling_wall"],
    ["FSI, MVQN", "flexible_wall"],
    ["CFD, Poiseuille", "pipe_flow"],
    ["CFD, CUDA, RK4", "vectorized_cavity_gpu"],
    ["cavity, CPU, float32", "vectorized_cavity_openmp"],
    ["hydraulics, discharge", "mac_donald_shock"],
    ["hydraulics, reflection", "backward_step"],
    ["compressible, riemann", "compressible_sod_shock_tube"],
    ["injection, pore pressure", "fluid_pumping_2D"],
  ])("finds the flow case for %s", (query, id) => {
    expect(filterByTerms(rows, query, r => r.text).items.map(r => r.id)).toEqual([id]);
  });
  it("names the term that removed the last match", () => {
    expect(filterByTerms(rows, "transient, shell, pressure load", (r) => r.text)).toEqual({ items: [], emptiedBy: "shell" });
  });
});
