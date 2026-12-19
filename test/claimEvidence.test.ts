import { describe, expect, it } from "vitest";
import {
  evaluateClaimEvidence,
  claimEvidenceTool,
  type ClaimEvidenceOptions,
} from "../app/main/services/workflows/claimEvidence";

const baseOptions: ClaimEvidenceOptions = {
  materialCurves: [
    { id: "steel-elastic", revision: "v1", currentRevision: "v2" },
    { id: "thermal", revision: "v1", currentRevision: "v1" },
    { id: "old-plastic", revision: "v1", obsolete: true },
  ],
  claims: [
    { id: "C1", statement: "Cylinder drag depends on Reynolds regime" },
    { id: "C2", statement: "Kt near 3" },
    { id: "C3", statement: "Plastic limit" },
    { id: "C4", statement: "Outlet pressure near 150 kPa" },
  ],
  observations: [
    { id: "o1", kind: "simulation", result: { value: 3.1, unit: "1", description: "Kt 3.1" }, validity: { quantity: "Reynolds", min: 100000, max: 1000000, unit: "1" }, source: { kind: "run", reference: "runs/study-a/result" }, materialCurveId: "steel-elastic" },
    { id: "o2", kind: "literature", result: { value: 4.5, unit: "1", description: "Kt 4.5" }, validity: { quantity: "Reynolds", min: 10000000, max: 100000000, unit: "1" }, source: { kind: "passage", reference: "paper §3.2 Table 2" }, materialCurveId: "thermal" },
    { id: "o3", kind: "simulation", result: { value: 3.8, unit: "1" }, validity: { quantity: "Reynolds", min: 500000, max: 2000000, unit: "1" }, source: { kind: "run", reference: "runs/study-b/result" } },
    { id: "o4", kind: "calculation", result: { value: 0.02, unit: "1", description: "inconclusive" }, validity: { quantity: "Reynolds", min: 100000, max: 1000000, unit: "1" }, source: { kind: "passage", reference: "note 4" } },
    { id: "o5", kind: "simulation", result: { value: 3.2, unit: "1" }, validity: { quantity: "Reynolds", min: 100000, max: 1000000, unit: "1" }, source: { kind: "run", reference: "runs/study-c/result" } },
    { id: "o6", kind: "experiment", result: { value: 3.15, unit: "1" }, validity: { quantity: "Reynolds", min: 100000, max: 1000000, unit: "1" }, source: { kind: "passage", reference: "lab A" }, materialCurveId: "thermal" },
    { id: "o7", kind: "simulation", result: { value: 2.9, unit: "1" }, validity: { quantity: "Reynolds", min: 100000, max: 1000000, unit: "1" }, source: { kind: "run", reference: "runs/study-d/result" } },
    { id: "o8", kind: "simulation", result: { value: 150, unit: "kPa" }, validity: { quantity: "pressure", min: 100, max: 200, unit: "kPa" }, source: { kind: "run", reference: "runs/p1/result" } },
    { id: "o9", kind: "literature", result: { value: 180000, unit: "Pa" }, validity: { quantity: "pressure", min: 150000, max: 250000, unit: "Pa" }, source: { kind: "passage", reference: "handbook §5" } },
  ],
  links: [
    { id: "link-1", claimId: "C1", observationId: "o1", stance: "supporting", review: { decision: "accepted", reviewer: "R1" } },
    { id: "link-2", claimId: "C1", observationId: "o2", stance: "conflicting", review: { decision: "accepted" } },
    { id: "link-3", claimId: "C1", observationId: "o3", stance: "conflicting", review: { decision: "accepted" } },
    { id: "link-4", claimId: "C1", observationId: "o4", stance: "inconclusive", review: { decision: "accepted" } },
    { id: "link-5", claimId: "C1", observationId: "o5", stance: "supporting" },
    { id: "link-6", claimId: "C2", observationId: "o6", stance: "supporting", review: { decision: "accepted" } },
    { id: "link-7", claimId: "C3", observationId: "o7", stance: "supporting", review: { decision: "pending" } },
    { id: "link-8", claimId: "C2", observationId: "o5", stance: "conflicting", review: { decision: "rejected", reviewer: "R2", reason: "wrong baseline" } },
    { id: "link-9", claimId: "C4", observationId: "o8", stance: "supporting", review: { decision: "accepted" } },
    { id: "link-10", claimId: "C4", observationId: "o9", stance: "conflicting", review: { decision: "accepted" } },
  ],
  queryObsoleteMaterialCurveId: "steel-elastic",
};

describe("claims and contradictory evidence", () => {
  it("requires reviewed links, surfaces competing evidence/outside-shared-range disagreements and obsolete-curve dependencies", () => {
    const report = evaluateClaimEvidence(baseOptions);
    expect(report.version).toBe(1);
    expect(report.review).toEqual({
      required: true, acceptedLinks: 7, pendingLinks: 2, rejectedLinks: 1, pendingLinkIds: ["link-5", "link-7"],
    });
    expect(report.pendingReviewLinks).toEqual([
      { linkId: "link-5", claimId: "C1", observationId: "o5", stance: "supporting", requiresReview: true, reason: 'Proposed supporting link from claim "C1" to observation "o5" requires review before it counts.' },
      { linkId: "link-7", claimId: "C3", observationId: "o7", stance: "supporting", requiresReview: true, reason: 'Proposed supporting link from claim "C3" to observation "o7" requires review before it counts.' },
    ]);
    expect(report.links.find(link => link.id === "link-5")).toMatchObject({ accepted: false, requiresReview: true, reviewStatus: "awaiting-review", decision: "pending" });
    expect(report.links.find(link => link.id === "link-8")).toMatchObject({ accepted: false, requiresReview: false, reviewStatus: "rejected", decision: "rejected", reviewer: "R2", reviewReason: "wrong baseline" });
    expect(report.links.find(link => link.id === "link-1")).toMatchObject({ accepted: true, requiresReview: false, reviewStatus: "accepted", decision: "accepted", reviewer: "R1" });

    const c1 = report.claims.find(claim => claim.id === "C1");
    expect(c1).toMatchObject({
      status: "conflicting-evidence",
      assessmentReason: "Accepted links: 1 supporting, 2 conflicting, 1 inconclusive; 1 pending link(s) await review.",
      acceptedCounts: { supporting: 1, conflicting: 2, inconclusive: 1 },
      pendingLinkIds: ["link-5"], rejectedLinkIds: [], pendingReview: true,
      dependsOnObsoleteCurve: true,
      obsoleteCurveDependencies: [{
        linkId: "link-1", observationId: "o1", curveId: "steel-elastic", revision: "v1", currentRevision: "v2",
        reason: 'Material curve "steel-elastic" revision v1 is obsolete (current v2).',
      }],
    });
    expect(c1?.competingEvidence.supporting.map(item => item.observationId)).toEqual(["o1"]);
    expect(c1?.competingEvidence.conflicting.map(item => item.observationId)).toEqual(["o2", "o3"]);
    expect(c1?.competingEvidence.inconclusive.map(item => item.observationId)).toEqual(["o4"]);
    expect(c1?.competingEvidence.supporting[0]).toEqual({
      observationId: "o1", stance: "supporting", kind: "simulation", result: { value: 3.1, unit: "1", description: "Kt 3.1" },
      validity: { quantity: "Reynolds", min: 100000, max: 1000000, unit: "1" },
      source: { kind: "run", reference: "runs/study-a/result" }, materialCurveId: "steel-elastic",
    });
    expect(c1?.disagreements).toHaveLength(2);
    const d1 = c1?.disagreements[0];
    expect(d1).toEqual({
      supportingObservationId: "o1", conflictingObservationId: "o2",
      supportingResult: { value: 3.1, unit: "1", description: "Kt 3.1", source: { kind: "run", reference: "runs/study-a/result" } },
      conflictingResult: { value: 4.5, unit: "1", description: "Kt 4.5", source: { kind: "passage", reference: "paper §3.2 Table 2" } },
      supportingValidity: { quantity: "Reynolds", min: 100000, max: 1000000, unit: "1" },
      conflictingValidity: { quantity: "Reynolds", min: 10000000, max: 100000000, unit: "1" },
      sharedValidity: {
        available: true, quantity: "Reynolds", unit: "1",
        supportingRangeConverted: { min: 100000, max: 1000000 },
        conflictingRangeConverted: { min: 10000000, max: 100000000 },
        overlap: null, overlapExists: false, outsideSharedRange: true,
        interpretation: "No shared Reynolds validity range (supporting [100000, 1000000] 1, conflicting [10000000, 100000000] 1); show both results rather than averaging or discarding one.",
      },
    });
    expect(c1?.disagreements[1].sharedValidity).toEqual({
      available: true, quantity: "Reynolds", unit: "1",
      supportingRangeConverted: { min: 100000, max: 1000000 },
      conflictingRangeConverted: { min: 500000, max: 2000000 },
      overlap: { min: 500000, max: 1000000 }, overlapExists: true, outsideSharedRange: false,
      interpretation: "Both studies overlap on Reynolds [500000, 1000000] 1 and disagree; compare assumptions, geometry, mesh or data quality before drawing a conclusion.",
    });

    const c2 = report.claims.find(claim => claim.id === "C2");
    expect(c2).toMatchObject({
      status: "supported", assessmentReason: "Accepted links: 1 supporting, 0 conflicting, 0 inconclusive.",
      acceptedCounts: { supporting: 1, conflicting: 0, inconclusive: 0 },
      pendingLinkIds: [], rejectedLinkIds: ["link-8"], pendingReview: false, dependsOnObsoleteCurve: false,
    });
    const c3 = report.claims.find(claim => claim.id === "C3");
    expect(c3).toMatchObject({
      status: "awaiting-review", assessmentReason: "No accepted links; 1 pending link(s) require review before assessment.",
      acceptedCounts: { supporting: 0, conflicting: 0, inconclusive: 0 },
      pendingLinkIds: ["link-7"], pendingReview: true, disagreements: [], dependsOnObsoleteCurve: false,
    });
    const c4 = report.claims.find(claim => claim.id === "C4");
    expect(c4).toMatchObject({ status: "conflicting-evidence", acceptedCounts: { supporting: 1, conflicting: 1, inconclusive: 0 } });
    expect(c4?.disagreements[0]).toMatchObject({
      supportingObservationId: "o8", conflictingObservationId: "o9",
      sharedValidity: {
        available: true, quantity: "pressure", unit: "kPa",
        supportingRangeConverted: { min: 100, max: 200 }, conflictingRangeConverted: { min: 150, max: 250 },
        overlap: { min: 150, max: 200 }, overlapExists: true, outsideSharedRange: false,
      },
    });

    expect(report.observations.find(obs => obs.id === "o1")?.obsoleteMaterialCurve).toEqual({
      id: "steel-elastic", reason: 'Material curve "steel-elastic" revision v1 is obsolete (current v2).',
    });
    expect(report.observations.find(obs => obs.id === "o2")?.obsoleteMaterialCurve).toBeNull();
    expect(report.obsoleteMaterialCurves).toEqual([
      { curveId: "steel-elastic", revision: "v1", currentRevision: "v2", obsolete: true, reason: 'Material curve "steel-elastic" revision v1 is obsolete (current v2).', affectedClaimIds: ["C1"], affectedObservationIds: ["o1"], pendingLinkIds: [] },
      { curveId: "thermal", revision: "v1", currentRevision: "v1", obsolete: false, reason: null, affectedClaimIds: ["C1", "C2"], affectedObservationIds: ["o2", "o6"], pendingLinkIds: [] },
      { curveId: "old-plastic", revision: "v1", currentRevision: null, obsolete: true, reason: 'Material curve "old-plastic" is marked obsolete.', affectedClaimIds: [], affectedObservationIds: [], pendingLinkIds: [] },
    ]);
    expect(report.obsoleteCurveQuery).toEqual({
      curveId: "steel-elastic", available: true, obsolete: true, revision: "v1", currentRevision: "v2",
      reason: 'Material curve "steel-elastic" revision v1 is obsolete (current v2).',
      affectedClaimIds: ["C1"], affectedObservationIds: ["o1"],
    });
    expect(report.summary).toEqual({
      claimCount: 4, observationCount: 9, linkCount: 10,
      statusCounts: { supported: 1, contradicted: 0, "conflicting-evidence": 2, inconclusive: 0, "awaiting-review": 1, "no-evidence": 0 },
      conflictingClaimIds: ["C1", "C4"], obsoleteCurveDependentClaimIds: ["C1"],
    });

    expect(report.findings).toContain('Proposed supporting link from claim "C1" to observation "o5" requires review before it counts.');
    expect(report.findings).toContain('Link review required: 2 proposed link(s) (link-5, link-7) do not count until accepted.');
    expect(report.findings.some(finding => finding.startsWith('Claim "C1" disagreement: supporting "o1" (3.1 1; run "runs/study-a/result") vs conflicting "o2" (4.5 1; passage "paper §3.2 Table 2"): No shared Reynolds validity range'))).toBe(true);
    expect(report.findings).toContain('Claim "C1" depends on obsolete material curve(s): steel-elastic.');
    expect(report.findings).toContain('Obsolete material curve "steel-elastic" (Material curve "steel-elastic" revision v1 is obsolete (current v2).): affected claim(s) C1.');
    expect(report.findings).toContain('Query obsolete material curve "steel-elastic": obsolete (Material curve "steel-elastic" revision v1 is obsolete (current v2).); dependent claim(s) C1.');
    expect(report.findings).toContain("Evidence synthesis: 4 claim(s), 9 observation(s), 10 link(s) (7 accepted, 2 pending review, 1 rejected); statuses supported 1, contradicted 0, conflicting-evidence 2, inconclusive 0, awaiting-review 1, no-evidence 0.");
    expect(report.formula).toMatch(/only links with review.decision = 'accepted' count/i);
    expect(report.assumptions.join(" ")).toMatch(/pending links.*require review|missing review or decision pending leaves the link awaiting review/);
    expect(report.exclusions.join(" ")).toMatch(/No literature search, PDF reading/);
  });

  it("handles contradicted/inconclusive/no-evidence claims, pending obsolete-curve links and incompatible validity comparisons", () => {
    const report = evaluateClaimEvidence({
      claims: [
        { id: "C-con", statement: "Contradicted claim" },
        { id: "C-inc", statement: "Inconclusive claim" },
        { id: "C-none", statement: "No evidence claim" },
      ],
      observations: [
        { id: "o-c", kind: "simulation", result: { value: 1 }, validity: { quantity: "Reynolds", min: 1, max: 2, unit: "1" }, source: { kind: "run", reference: "r1" }, materialCurveId: "temp" },
        { id: "o-i", kind: "calculation", result: { value: 2 }, validity: { quantity: "Reynolds", min: 1, max: 2, unit: "1" }, source: { kind: "passage", reference: "p1" } },
      ],
      materialCurves: [{ id: "temp", revision: "Old", currentRevision: "New" }],
      links: [
        { id: "l1", claimId: "C-con", observationId: "o-c", stance: "conflicting", review: { decision: "accepted" } },
        { id: "l2", claimId: "C-con", observationId: "o-c", stance: "conflicting" },
        { id: "l3", claimId: "C-inc", observationId: "o-i", stance: "inconclusive", review: { decision: "accepted" } },
      ],
    });
    expect(report.claims.find(claim => claim.id === "C-con")).toMatchObject({
      status: "contradicted", acceptedCounts: { supporting: 0, conflicting: 1, inconclusive: 0 },
      pendingLinkIds: ["l2"], dependsOnObsoleteCurve: true,
    });
    expect(report.claims.find(claim => claim.id === "C-inc")?.status).toBe("inconclusive");
    expect(report.claims.find(claim => claim.id === "C-none")).toMatchObject({
      status: "no-evidence", assessmentReason: "No evidence links are supplied for this claim.", pendingReview: false,
    });
    expect(report.obsoleteMaterialCurves[0]).toMatchObject({
      curveId: "temp", obsolete: true, affectedClaimIds: ["C-con"], affectedObservationIds: ["o-c"], pendingLinkIds: ["l2"],
    });
    expect(report.summary.statusCounts).toEqual({ supported: 0, contradicted: 1, "conflicting-evidence": 0, inconclusive: 1, "awaiting-review": 0, "no-evidence": 1 });
    expect(report.obsoleteCurveQuery).toBeNull();

    const diffQuantity = evaluateClaimEvidence({
      claims: [{ id: "C-q", statement: "Different quantities" }],
      observations: [
        { id: "s", kind: "simulation", result: { value: 1 }, validity: { quantity: "Mach", min: 0.1, max: 0.2, unit: "1" }, source: { kind: "run", reference: "s" } },
        { id: "c", kind: "simulation", result: { value: 2 }, validity: { quantity: "Reynolds", min: 100000, max: 1000000, unit: "1" }, source: { kind: "run", reference: "c" } },
      ],
      links: [
        { claimId: "C-q", observationId: "s", stance: "supporting", review: { decision: "accepted" } },
        { claimId: "C-q", observationId: "c", stance: "conflicting", review: { decision: "accepted" } },
      ],
    });
    expect(diffQuantity.claims[0].disagreements[0].sharedValidity).toEqual({
      available: false, reason: 'Observations use different validity quantities ("Mach" vs "Reynolds").',
      quantity: null, unit: null, supportingRangeConverted: null, conflictingRangeConverted: null,
      overlap: null, overlapExists: null, outsideSharedRange: null,
      interpretation: "Show both results; validity ranges use different quantities and cannot be compared directly.",
    });

    const badUnits = evaluateClaimEvidence({
      claims: [{ id: "C-u", statement: "Incompatible units" }],
      observations: [
        { id: "s2", kind: "simulation", result: { value: 1 }, validity: { quantity: "Reynolds", min: 1, max: 2, unit: "kPa" }, source: { kind: "run", reference: "s2" } },
        { id: "c2", kind: "simulation", result: { value: 2 }, validity: { quantity: "Reynolds", min: 1, max: 2, unit: "m" }, source: { kind: "run", reference: "c2" } },
      ],
      links: [
        { claimId: "C-u", observationId: "s2", stance: "supporting", review: { decision: "accepted" } },
        { claimId: "C-u", observationId: "c2", stance: "conflicting", review: { decision: "accepted" } },
      ],
    });
    expect(badUnits.claims[0].disagreements[0].sharedValidity).toMatchObject({
      available: false, reason: 'Validity units "kPa" and "m" cannot be converted.',
      interpretation: "Show both results; validity ranges cannot be compared because their units are incompatible.",
    });
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid = baseOptions;
    expect(() => evaluateClaimEvidence(null as never)).toThrow(/must be an object/);
    expect(() => evaluateClaimEvidence({ ...valid, rangeTolerance: -1 })).toThrow(/rangeTolerance/);
    expect(() => evaluateClaimEvidence({ ...valid, claims: [] })).toThrow(/at least one claim/);
    expect(() => evaluateClaimEvidence({ ...valid, claims: [valid.claims[0], valid.claims[0]] })).toThrow(/Duplicate claim id/);
    expect(() => evaluateClaimEvidence({ ...valid, claims: [{ id: "x", statement: "" }] })).toThrow(/statement/);
    expect(() => evaluateClaimEvidence({ ...valid, materialCurves: {} as never })).toThrow(/materialCurves must be an array/);
    expect(() => evaluateClaimEvidence({ ...valid, materialCurves: [valid.materialCurves![0], valid.materialCurves![0]] })).toThrow(/Duplicate material curve id/);
    expect(() => evaluateClaimEvidence({ ...valid, materialCurves: [{ id: "c", revision: "" }] })).toThrow(/revision/);
    expect(() => evaluateClaimEvidence({ ...valid, materialCurves: [{ id: "c", revision: "v1", currentRevision: "" }] })).toThrow(/currentRevision/);
    expect(() => evaluateClaimEvidence({ ...valid, materialCurves: [{ id: "c", revision: "v1", supersededBy: "" }] })).toThrow(/supersededBy/);
    expect(() => evaluateClaimEvidence({ ...valid, materialCurves: [{ id: "c", revision: "v1", obsolete: "yes" as never }] })).toThrow(/obsolete must be a boolean/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [] })).toThrow(/at least one entry/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [valid.observations[0], valid.observations[0]] })).toThrow(/Duplicate observation id/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], kind: "theory" as never }] })).toThrow(/kind must be/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], result: null as never }] })).toThrow(/result must be an object/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], result: { value: Number.NaN } }] })).toThrow(/result.value/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], result: { value: 1, description: "" } }] })).toThrow(/description/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], validity: null as never }] })).toThrow(/validity must be an object/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], validity: { quantity: "R", min: 2, max: 1, unit: "1" } }] })).toThrow(/min <= max/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], validity: { quantity: "", min: 1, max: 2, unit: "1" } }] })).toThrow(/validity.quantity/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], source: null as never }] })).toThrow(/source must be an object/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], source: { kind: "paper" as never, reference: "x" } }] })).toThrow(/source.kind/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], source: { kind: "run", reference: "" } }] })).toThrow(/source.reference/);
    expect(() => evaluateClaimEvidence({ ...valid, observations: [{ ...valid.observations[0], materialCurveId: "missing" }] })).toThrow(/unknown material curve/);
    expect(() => evaluateClaimEvidence({ ...valid, links: {} as never })).toThrow(/links must be an array/);
    expect(() => evaluateClaimEvidence({ ...valid, links: [valid.links![0], { ...valid.links![1], id: "link-1" }] })).toThrow(/Duplicate link id/);
    expect(() => evaluateClaimEvidence({ ...valid, links: [{ ...valid.links![0], claimId: "missing" }] })).toThrow(/unknown claim/);
    expect(() => evaluateClaimEvidence({ ...valid, links: [{ ...valid.links![0], observationId: "missing" }] })).toThrow(/unknown observation/);
    expect(() => evaluateClaimEvidence({ ...valid, links: [{ ...valid.links![0], stance: "neutral" as never }] })).toThrow(/stance must be/);
    expect(() => evaluateClaimEvidence({ ...valid, links: [{ ...valid.links![0], review: null as never }] })).toThrow(/review must be an object/);
    expect(() => evaluateClaimEvidence({ ...valid, links: [{ ...valid.links![0], review: { decision: "maybe" as never } }] })).toThrow(/review.decision/);
    expect(() => evaluateClaimEvidence({ ...valid, links: [{ ...valid.links![0], review: { decision: "accepted", reviewer: "" } }] })).toThrow(/reviewer/);
    expect(() => evaluateClaimEvidence({ ...valid, links: [{ ...valid.links![0], review: { decision: "rejected", reason: "" } }] })).toThrow(/review.reason/);
    expect(() => evaluateClaimEvidence({ ...valid, queryObsoleteMaterialCurveId: "missing" })).toThrow(/unknown material curve/);

    const tool = claimEvidenceTool();
    expect(tool.name).toBe("app__run_claim_evidence");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { claims: Array<{ id: string; status: string }> };
    expect(output.claims.find(claim => claim.id === "C1")?.status).toBe("conflicting-evidence");
  });
});
