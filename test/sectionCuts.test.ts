import { describe, expect, it } from "vitest";
import {
  evaluateSectionCuts,
  sectionCutsTool,
  type SectionCutInput,
  type SectionCutsOptions,
  type StressFacetInput,
} from "../app/main/services/workflows/sectionCuts";

function cantileverFacets(x: number, length: number, load: number): StressFacetInput[] {
  const bending = load * (length - x);
  const shear = -load / 4;
  const top: StressFacetInput = {
    nodes: [[x, 0, -1], [x, 1, -1], [x, 1, 1], [x, 0, 1]],
    stress: [0.5 * bending, 0, 0, shear, 0, 0],
    label: "top",
  };
  const bottom: StressFacetInput = {
    nodes: [[x, -1, -1], [x, 0, -1], [x, 0, 1], [x, -1, 1]],
    stress: [-0.5 * bending, 0, 0, shear, 0, 0],
    label: "bottom",
  };
  return [top, bottom];
}

function cantileverCut(x: number, length = 2, load = 10): SectionCutInput {
  return {
    id: `station-${x}`,
    normal: [1, 0, 0],
    referencePoint: [x, 0, 0],
    localFrame: { x: [1, 0, 0], y: [0, 1, 0] },
    stressFacets: cantileverFacets(x, length, load),
    externalTerms: [{ kind: "reaction", point: [0, 0, 0], force: [0, load, 0], moment: [0, 0, length * load], label: "fixed support" }],
  };
}

describe("section cuts and free-body equilibrium", () => {
  it("recovers constant shear and linear bending moment along a cantilever from stress facets", () => {
    const stations = [0.5, 1, 1.5];
    const report = evaluateSectionCuts({ cuts: stations.map(x => cantileverCut(x)) });
    expect(report.summary).toEqual({ cutCount: 3, balanced: 3, unbalanced: 0, indeterminate: 0 });
    expect(report.settings).toEqual({ relativeTolerance: 1e-6, absoluteTolerance: 1e-9 });
    expect(report.cuts.map(cut => cut.id)).toEqual(["station-0.5", "station-1", "station-1.5"]);
    report.cuts.forEach((cut, index) => {
      const x = stations[index];
      expect(cut.unitNormal).toEqual([1, 0, 0]);
      expect(cut.inputNormalNorm).toBe(1);
      expect(cut.referencePoint).toEqual([x, 0, 0]);
      expect(cut.localAxes).toEqual({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
      expect(cut.stressFacetCount).toBe(2);
      expect(cut.totalCutArea).toBe(4);
      expect(cut.degenerateFacetsSkipped).toBe(0);
      expect(cut.resultant.forceGlobal).toEqual([0, -10, 0]);
      expect(cut.resultant.momentGlobal).toEqual([0, 0, -10 * (2 - x)]);
      expect(cut.resultant.forceLocal).toEqual([0, -10, 0]);
      expect(cut.resultant.momentLocal).toEqual([0, 0, -10 * (2 - x)]);
      expect(cut.resultant.components).toEqual({
        axial: 0, shearY: -10, shearZ: 0,
        torque: 0, bendingY: 0, bendingZ: -10 * (2 - x),
      });
      expect(cut.external.provided).toBe(true);
      expect(cut.external.reaction.count).toBe(1);
      expect(cut.external.reaction.forceGlobal).toEqual([0, 10, 0]);
      expect(cut.external.reaction.momentGlobal).toEqual([0, 0, 10 * (2 - x)]);
      expect(cut.external.reaction.forceLocal).toEqual([0, 10, 0]);
      expect(cut.external.total.forceLocal).toEqual([0, 10, 0]);
      expect(cut.external.total.momentLocal).toEqual([0, 0, 10 * (2 - x)]);
      expect(cut.external.total.count).toBe(1);
      expect(cut.balance).toMatchObject({
        status: "balanced", includedStatus: "balanced",
        forceResidualGlobal: [0, 0, 0], momentResidualGlobal: [0, 0, 0],
        forceResidualLocal: [0, 0, 0], momentResidualLocal: [0, 0, 0],
        relativeForceResidual: 0, relativeMomentResidual: 0,
        forceBalanced: true, momentBalanced: true,
        tolerances: { relative: 1e-6, absolute: 1e-9 },
      });
      expect(cut.balance.forceScale).toBe(20);
      expect(cut.balance.momentScale).toBe(20 * (2 - x));
      expect(cut.balance.reasons.join(" ")).toMatch(/Included terms leave force residual 0/);
      expect(cut.terms).toHaveLength(3);
      expect(cut.terms.map(term => term.id)).toEqual(["facet-1", "facet-2", "external-1"]);
      expect(cut.terms.map(term => term.category)).toEqual(["cut-stress-facet", "cut-stress-facet", "reaction"]);
      expect(cut.terms[0]).toMatchObject({
        id: "facet-1", label: "top", included: true, unresolved: false, kind: null,
        point: [x, 0.5, 0], force: [10 * (2 - x), -5, 0], freeMoment: [0, 0, 0],
      });
      expect(cut.terms[2]).toMatchObject({
        id: "external-1", category: "reaction", kind: "reaction", label: "fixed support",
        included: true, unresolved: false, point: [0, 0, 0], force: [0, 10, 0],
        freeMoment: [0, 0, 20], momentAboutReference: [0, 0, 10 * (2 - x)],
      });
      expect(cut.unresolvedTerms).toEqual([]);
      expect(cut.findings.join(" ")).toMatch(/cut resultant 0,-10,0 balances included isolated-side terms 0,10,0/);
      expect(cut.findings.join(" ")).toMatch(/included 3 term\(s\) and listed 0 unresolved contribution\(s\)/);
    });
    // Shear is constant; bending moment varies linearly along the station.
    expect(report.cuts.map(cut => cut.resultant.components.shearY)).toEqual([-10, -10, -10]);
    expect(report.cuts.map(cut => cut.resultant.components.bendingZ)).toEqual([-15, -10, -5]);
    expect(report.formula).toMatch(/axial = F_local_x/);
    expect(report.assumptions.join(" ")).toMatch(/outward normal of the isolated side/);
    expect(report.exclusions.join(" ")).toMatch(/No finite-element integration/);
  });

  it("reverses every cut resultant sign when the cut normal flips and balances the opposite isolated side", () => {
    const left = cantileverCut(1);
    const right: SectionCutInput = {
      id: "right-side",
      normal: [-1, 0, 0],
      referencePoint: [1, 0, 0],
      localFrame: { x: [1, 0, 0], y: [0, 1, 0] },
      stressFacets: cantileverFacets(1, 2, 10),
      externalTerms: [{ kind: "applied", point: [2, 0, 0], force: [0, -10, 0], label: "tip load" }],
    };
    const report = evaluateSectionCuts({ cuts: [left, right] });
    const [leftResult, rightResult] = report.cuts;
    expect(leftResult.resultant.forceGlobal).toEqual([0, -10, 0]);
    expect(rightResult.resultant.forceGlobal).toEqual([0, 10, 0]);
    expect(leftResult.resultant.momentGlobal).toEqual([0, 0, -10]);
    expect(rightResult.resultant.momentGlobal).toEqual([0, 0, 10]);
    expect(rightResult.unitNormal).toEqual([-1, 0, 0]);
    expect(rightResult.resultant.components).toEqual({
      axial: 0, shearY: 10, shearZ: 0, torque: 0, bendingY: 0, bendingZ: 10,
    });
    expect(leftResult.resultant.components.shearY + rightResult.resultant.components.shearY).toBe(0);
    expect(leftResult.resultant.components.bendingZ + rightResult.resultant.components.bendingZ).toBe(0);
    expect(rightResult.external.applied).toMatchObject({
      count: 1, forceGlobal: [0, -10, 0], forceLocal: [0, -10, 0],
      momentGlobal: [0, 0, -10], momentLocal: [0, 0, -10],
    });
    expect(rightResult.balance).toMatchObject({
      status: "balanced", includedStatus: "balanced",
      forceResidualGlobal: [0, 0, 0], momentResidualGlobal: [0, 0, 0],
      forceBalanced: true, momentBalanced: true,
    });
    expect(report.summary).toEqual({ cutCount: 2, balanced: 2, unbalanced: 0, indeterminate: 0 });
  });

  it("transforms resultants into right-handed local axes and reports unbalanced residuals and components", () => {
    const report = evaluateSectionCuts({
      cuts: [{
        id: "rotated",
        normal: [3, 0, 0],
        localFrame: { x: [0, 1, 0], y: [-1, 0, 0] },
        internalForces: [{ point: [0, 0, 0], force: [3, 4, 0], moment: [0, 0, 2] }],
        externalTerms: [],
      }],
    });
    const cut = report.cuts[0];
    expect(cut.inputNormalNorm).toBe(3);
    expect(cut.unitNormal).toEqual([1, 0, 0]);
    expect(cut.findings.join(" ")).toMatch(/input normal length 3 was normalized/);
    expect(cut.localAxes).toEqual({ x: [0, 1, 0], y: [-1, 0, 0], z: [0, 0, 1] });
    expect(cut.resultant.forceGlobal).toEqual([3, 4, 0]);
    expect(cut.resultant.forceLocal).toEqual([4, -3, 0]);
    expect(cut.resultant.momentGlobal).toEqual([0, 0, 2]);
    expect(cut.resultant.momentLocal).toEqual([0, 0, 2]);
    expect(cut.resultant.components).toEqual({
      axial: 4, shearY: -3, shearZ: 0, torque: 0, bendingY: 0, bendingZ: 2,
    });
    expect(cut.external.provided).toBe(true);
    expect(cut.external.total.count).toBe(0);
    expect(cut.balance).toMatchObject({
      status: "unbalanced", includedStatus: "unbalanced",
      forceResidualGlobal: [3, 4, 0], momentResidualGlobal: [0, 0, 2],
      forceResidualLocal: [4, -3, 0], momentResidualLocal: [0, 0, 2],
      forceBalanced: false, momentBalanced: false,
      relativeForceResidual: 1, relativeMomentResidual: 1,
    });
    expect(cut.balance.forceScale).toBe(5);
    expect(cut.balance.momentScale).toBe(2);
    expect(cut.balance.reasons.join(" ")).toMatch(/Included terms are unbalanced/);
    expect(cut.findings.join(" ")).toMatch(/included balance is unbalanced/);
    expect(cut.terms).toHaveLength(1);
    expect(cut.terms[0]).toMatchObject({
      id: "internal-1", category: "cut-internal-force", kind: null,
      included: true, unresolved: false, point: [0, 0, 0], force: [3, 4, 0],
      freeMoment: [0, 0, 2], momentAboutReference: [0, 0, 2],
    });
    expect(report.summary).toEqual({ cutCount: 1, balanced: 0, unbalanced: 1, indeterminate: 0 });
  });

  it("lists unresolved contributions, keeps them out of sums and marks equilibrium indeterminate", () => {
    const report = evaluateSectionCuts({
      cuts: [
        {
          id: "partial",
          normal: [1, 0, 0],
          internalForces: [{ point: [0, 0, 0], force: [0, 10, 0], label: "cut resultant" }],
          externalTerms: [
            { kind: "applied", point: [0, 0, 0], force: [0, -4, 0], label: "dead load" },
            { kind: "inertia", point: [0, 0, 0], force: [0, -6, 0], label: "inertial load" },
            { kind: "reaction", label: "support reaction", unresolved: true, reason: "Reaction probe not available" },
          ],
        },
        {
          id: "omitted",
          normal: [1, 0, 0],
          internalForces: [{ point: [0, 0, 0], force: [5, 0, 0] }],
        },
      ],
    });
    const partial = report.cuts[0];
    expect(partial.external.provided).toBe(true);
    expect(partial.external.applied).toMatchObject({ count: 1, forceGlobal: [0, -4, 0] });
    expect(partial.external.inertia).toMatchObject({ count: 1, forceGlobal: [0, -6, 0] });
    expect(partial.external.reaction).toMatchObject({ count: 0, forceGlobal: [0, 0, 0], momentGlobal: [0, 0, 0] });
    expect(partial.external.total).toMatchObject({ count: 2, forceGlobal: [0, -10, 0], momentGlobal: [0, 0, 0] });
    expect(partial.unresolvedTerms).toEqual([{
      id: "external-3", category: "reaction", kind: "reaction", label: "support reaction",
      point: null, force: null, moment: null, reason: "Reaction probe not available",
    }]);
    expect(partial.terms).toHaveLength(4);
    expect(partial.terms.map(term => ({ id: term.id, included: term.included, unresolved: term.unresolved }))).toEqual([
      { id: "internal-1", included: true, unresolved: false },
      { id: "external-1", included: true, unresolved: false },
      { id: "external-2", included: true, unresolved: false },
      { id: "external-3", included: false, unresolved: true },
    ]);
    expect(partial.terms[3]).toMatchObject({
      id: "external-3", category: "reaction", kind: "reaction", label: "support reaction",
      included: false, unresolved: true, point: null, force: null, freeMoment: null,
      momentAboutReference: null, reason: "Reaction probe not available",
    });
    expect(partial.balance).toMatchObject({
      status: "indeterminate", includedStatus: "balanced",
      forceResidualGlobal: [0, 0, 0], momentResidualGlobal: [0, 0, 0],
      forceBalanced: true, momentBalanced: true,
    });
    expect(partial.balance.reasons.join(" ")).toMatch(/1 unresolved contribution\(s\) were excluded from the included balance; equilibrium is indeterminate/);
    expect(partial.findings.join(" ")).toMatch(/unresolved reaction contribution external-3 \(support reaction\) excluded/);
    expect(partial.findings.join(" ")).toMatch(/excluded from the included balance: Reaction probe not available/);
    expect(partial.findings.join(" ")).toMatch(/included 3 term\(s\) and listed 1 unresolved contribution\(s\)/);

    const omitted = report.cuts[1];
    expect(omitted.external.provided).toBe(false);
    expect(omitted.external.total.count).toBe(0);
    expect(omitted.external.reaction.count).toBe(0);
    expect(omitted.balance).toMatchObject({
      status: "indeterminate", includedStatus: "unbalanced",
      forceResidualGlobal: [5, 0, 0], forceScale: 5, relativeForceResidual: 1,
      forceBalanced: false, momentBalanced: true,
    });
    expect(omitted.balance.reasons.join(" ")).toMatch(/No externalTerms array was supplied/);
    expect(omitted.findings.join(" ")).toMatch(/equilibrium is indeterminate/);
    expect(report.summary).toEqual({ cutCount: 2, balanced: 0, unbalanced: 0, indeterminate: 2 });
  });

  it("skips degenerate stress facets and notes the skipped area", () => {
    const report = evaluateSectionCuts({
      cuts: [{
        id: "degenerate",
        normal: [0, 0, 1],
        stressFacets: [
          { nodes: [[0, 0, 0], [1, 0, 0], [2, 0, 0]], stress: [0, 0, 0, 0, 0, 0], label: "collinear" },
          { nodes: [[0, 0, 0], [2, 0, 0], [0, 2, 0]], stress: [0, 0, 10, 0, 0, 0], label: "valid" },
        ],
        externalTerms: [{ kind: "applied", point: [2 / 3, 2 / 3, 0], force: [0, 0, -20], label: "opposing load" }],
      }],
    });
    const cut = report.cuts[0];
    expect(cut.stressFacetCount).toBe(2);
    expect(cut.degenerateFacetsSkipped).toBe(1);
    expect(cut.totalCutArea).toBe(2);
    expect(cut.terms.map(term => term.id)).toEqual(["facet-2", "external-1"]);
    expect(cut.resultant.forceGlobal).toEqual([0, 0, 20]);
    expect(cut.findings.join(" ")).toMatch(/stress facet 1 \(collinear\) is degenerate \(zero area\) and was skipped/);
    expect(cut.balance.status).toBe("balanced");
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: SectionCutsOptions = {
      cuts: [{
        normal: [1, 0, 0],
        internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }],
        externalTerms: [{ kind: "applied", point: [0, 0, 0], force: [-1, 0, 0] }],
      }],
    };
    expect(() => evaluateSectionCuts(null as never)).toThrow(/must be an object/);
    expect(() => evaluateSectionCuts({ ...valid, cuts: [] })).toThrow(/at least one cut/);
    expect(() => evaluateSectionCuts({ ...valid, cuts: [{ ...valid.cuts[0], id: "same" }, { ...valid.cuts[0], id: "same" }] })).toThrow(/Duplicate cut id/);
    expect(() => evaluateSectionCuts({ ...valid, cuts: [{ id: "x", normal: [0, 0, 0] } as never] })).toThrow(/non-zero vector/);
    expect(() => evaluateSectionCuts({ ...valid, cuts: [{ id: "x", normal: [1, 0, Number.NaN] } as never] })).toThrow(/finite/);
    expect(() => evaluateSectionCuts({ ...valid, cuts: [{ id: "x", normal: [1, 0, 0], referencePoint: [1, 2] as never, internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }] }] })).toThrow(/referencePoint/);
    expect(() => evaluateSectionCuts({ ...valid, cuts: [{ id: "x", normal: [1, 0, 0] } as never] })).toThrow(/needs at least one stress facet or internal force/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{ id: "x", normal: [1, 0, 0], localFrame: { x: [2, 0, 0], y: [0, 1, 0] }, internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }] }],
    })).toThrow(/unit vector/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{ id: "x", normal: [1, 0, 0], localFrame: { x: [1, 0, 0], y: [1, 1, 0] }, internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }] }],
    })).toThrow(/unit vector/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{ id: "x", normal: [1, 0, 0], localFrame: { x: [1, 0, 0], y: [0, 1, 0] }, internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }] }],
    })).not.toThrow();
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{ id: "x", normal: [1, 0, 0], localFrame: { x: [1, 0, 0], y: [0, 0, 1] }, internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }] }],
    })).not.toThrow();
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{
        id: "x", normal: [1, 0, 0], localFrame: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] },
        internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }],
      }],
    })).toThrow(/right-handed/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{
        id: "x", normal: [1, 0, 0],
        stressFacets: [{ nodes: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], stress: [1, 2, 3, 4, 5] }],
      }],
    })).toThrow(/6-component Voigt/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{
        id: "x", normal: [1, 0, 0],
        stressFacets: [{ nodes: [[0, 0, 0], [1, 0, 0]], stress: [1, 2, 3, 4, 5, 6] }],
      }],
    })).toThrow(/3 to 8 points/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{
        id: "x", normal: [1, 0, 0],
        stressFacets: [{ nodes: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], stress: [1, 2, 3, 4, 5, Number.NaN] }],
      }],
    })).toThrow(/stress\[5\]/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{ id: "x", normal: [1, 0, 0], internalForces: [{ point: [0, 0, 0], force: [1, 0] as never }] }],
    })).toThrow(/force/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{ id: "x", normal: [1, 0, 0], internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }], externalTerms: [{ kind: "gravity" as never }] }],
    })).toThrow(/kind must be applied, reaction or inertia/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{ id: "x", normal: [1, 0, 0], internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }], externalTerms: [{ kind: "applied", force: [1, 0, 0] }] }],
    })).toThrow(/point is required/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{ id: "x", normal: [1, 0, 0], internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }], externalTerms: [{ kind: "applied", point: [0, 0, 0] }] }],
    })).toThrow(/must provide force or moment/);
    expect(() => evaluateSectionCuts({
      ...valid,
      cuts: [{ id: "x", normal: [1, 0, 0], internalForces: [{ point: [0, 0, 0], force: [1, 0, 0] }], externalTerms: [{ kind: "applied", unresolved: true, reason: "" }] }],
    })).toThrow(/reason/);
    expect(() => evaluateSectionCuts({ ...valid, relativeTolerance: -1 })).toThrow(/relativeTolerance/);
    expect(() => evaluateSectionCuts({ ...valid, absoluteTolerance: -1 })).toThrow(/absoluteTolerance/);

    const tool = sectionCutsTool();
    expect(tool.name).toBe("app__run_section_cuts");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { cuts: Array<{ balance: { status: string }; id: string }> };
    expect(output.cuts[0].id).toBe("cut-1");
    expect(output.cuts[0].balance.status).toBe("balanced");
  });
});
