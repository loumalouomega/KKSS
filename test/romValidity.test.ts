import { describe, expect, it } from "vitest";
import {
  evaluateRomValidity,
  romValidityTool,
  type RomValidityOptions,
} from "../app/main/services/workflows/romValidity";

const snapshots = [
  {
    id: "s1", trajectoryId: "T1", region: "low", parameters: { p: 0.1, q: 1 },
    fieldNorm: 10, peakResponse: 100, romFieldNorm: 10.2, romPeakResponse: 103,
    loadingRegime: "steady", meshId: "mesh-a",
  },
  {
    id: "s2", trajectoryId: "T2", region: "low", parameters: { p: 0.2, q: 1.5 },
    fieldNorm: 20, peakResponse: 200, romFieldNorm: 19, romPeakResponse: 210,
    loadingRegime: "steady", meshId: "mesh-a",
  },
  {
    id: "s3", trajectoryId: "T3", region: "high", parameters: { p: 0.8, q: 3 },
    fieldNorm: 40, peakResponse: 400, loadingRegime: "steady", meshId: "mesh-a",
  },
  {
    id: "h1", trajectoryId: "H1", region: "high", parameters: { p: 0.9, q: 3.2 },
    fieldNorm: 50, peakResponse: 500, romFieldNorm: 51, romPeakResponse: 490,
    loadingRegime: "steady", meshId: "mesh-a",
  },
];

const baseOptions: RomValidityOptions = {
  snapshots,
  partition: { holdoutTrajectories: ["H1"], trainingTrajectories: ["T1", "T2", "T3"] },
  queries: [
    { id: "inside", parameters: { p: 0.5, q: 2 }, loadingRegime: "steady", meshId: "mesh-a" },
    { id: "param-out", parameters: { p: 0.95, q: 2 }, loadingRegime: "steady", meshId: "mesh-a" },
    { id: "regime-mesh", parameters: { p: 0.5, q: 2 }, loadingRegime: "transient", meshId: "mesh-b" },
    { id: "missing-meta", parameters: { p: 0.5, q: 2 } },
    { id: "param-shape", parameters: { p: 0.5, r: 1 }, loadingRegime: "steady", meshId: "mesh-a" },
  ],
  costs: { offlineSeconds: 100, onlineSecondsPerQuery: 10, fullOrderSecondsPerQuery: 30 },
};

describe("reduced-order model validity maps", () => {
  it("partitions by region and trajectory, compares held-out metrics, computes offline-inclusive speedup and flags outside/unverified queries", () => {
    const report = evaluateRomValidity(baseOptions);
    expect(report.version).toBe(1);
    expect(report.partition).toEqual({
      leakageFree: true, leakedTrajectories: [],
      regions: [
        {
          region: "high", trainingSnapshotCount: 1, heldOutSnapshotCount: 1,
          trajectories: [
            { trajectoryId: "H1", role: "holdout", snapshotCount: 1, snapshotIds: ["h1"] },
            { trajectoryId: "T3", role: "training", snapshotCount: 1, snapshotIds: ["s3"] },
          ],
        },
        {
          region: "low", trainingSnapshotCount: 2, heldOutSnapshotCount: 0,
          trajectories: [
            { trajectoryId: "T1", role: "training", snapshotCount: 1, snapshotIds: ["s1"] },
            { trajectoryId: "T2", role: "training", snapshotCount: 1, snapshotIds: ["s2"] },
          ],
        },
      ],
      trainingSnapshotIds: ["s1", "s2", "s3"], heldOutSnapshotIds: ["h1"],
      trainingTrajectoryIds: ["T1", "T2", "T3"], heldOutTrajectoryIds: ["H1"],
      trainingSnapshotCount: 3, heldOutSnapshotCount: 1,
      trainingTrajectoryCount: 3, heldOutTrajectoryCount: 1,
    });
    expect(report.coverage).toEqual({
      trainingSnapshotCount: 3, trainingTrajectoryIds: ["T1", "T2", "T3"],
      trainingRegionIds: ["high", "low"],
      parameterEnvelopes: [
        { name: "p", min: 0.1, max: 0.8, trainingSnapshotCount: 3 },
        { name: "q", min: 1, max: 3, trainingSnapshotCount: 3 },
      ],
      loadingRegimes: ["steady"], meshIds: ["mesh-a"],
    });
    expect(report.heldOut).toEqual({
      available: true, rowCount: 1,
      rows: [
        {
          snapshotId: "h1", trajectoryId: "H1", region: "high",
          fullOrder: { fieldNorm: 50, peakResponse: 500 },
          fieldNorm: { rom: 51, relativeErrorPercent: 2, withinTolerance: true },
          peakResponse: { rom: 490, relativeErrorPercent: 2, withinTolerance: true },
          available: true,
        },
      ],
      fieldNorm: {
        available: true, comparedCount: 1, missingCount: 0,
        meanRelativeErrorPercent: 2, maxRelativeErrorPercent: 2, worstSnapshotId: "h1",
        tolerancePercent: 5, allWithinTolerance: true,
      },
      peakResponse: {
        available: true, comparedCount: 1, missingCount: 0,
        meanRelativeErrorPercent: 2, maxRelativeErrorPercent: 2, worstSnapshotId: "h1",
        tolerancePercent: 5, allWithinTolerance: true,
      },
    });

    expect(report.cost).toEqual({
      offlineSeconds: 100, onlineSecondsPerQuery: 10, fullOrderSecondsPerQuery: 30, queryCount: 5,
      romTotalSeconds: 150, fullOrderTotalSeconds: 150, netSavingsSeconds: 0,
      speedupIncludingOffline: 1, onlineOnlySpeedup: 3,
      breakEvenQueryCount: 5, breakEvenWithinPlannedQueries: true,
    });
    expect(report.querySummary).toEqual({
      count: 5, insideEnvelopeCount: 1, outsideEnvelopeCount: 4,
      fullOrderFallbackQueryIds: ["param-out", "regime-mesh", "missing-meta", "param-shape"],
    });

    const inside = report.queries[0];
    expect(inside).toEqual({
      id: "inside", parameters: { p: 0.5, q: 2 }, loadingRegime: "steady", meshId: "mesh-a",
      insideEnvelope: true, status: "in-envelope",
      checks: {
        parameters: {
          status: "inside",
          envelopes: [
            { name: "p", min: 0.1, max: 0.8, value: 0.5, inside: true },
            { name: "q", min: 1, max: 3, value: 2, inside: true },
          ],
          missingParameters: [], unknownParameters: [],
        },
        loadingRegime: { status: "inside", trained: ["steady"], query: "steady" },
        mesh: { status: "inside", trained: ["mesh-a"], query: "mesh-a" },
      },
      outsideReasons: [],
      recommendation: {
        action: "use-rom",
        reason: "Query parameters, loading regime and mesh are within the trained envelope; ROM use is supported.",
        fullOrderFallback: { required: false, confirmed: false, kind: null, suggestedTool: null, reason: null },
      },
    });

    const paramOut = report.queries[1];
    expect(paramOut).toMatchObject({
      insideEnvelope: false, status: "out-of-envelope",
      outsideReasons: ['Parameter "p" value 0.95 is outside trained range [0.1, 0.8].'],
      checks: {
        parameters: {
          status: "outside",
          envelopes: [
            { name: "p", min: 0.1, max: 0.8, value: 0.95, inside: false, reason: 'Parameter "p" value 0.95 is outside trained range [0.1, 0.8].' },
            { name: "q", min: 1, max: 3, value: 2, inside: true },
          ],
          reason: 'Parameter "p" value 0.95 is outside trained range [0.1, 0.8].',
        },
        loadingRegime: { status: "inside", trained: ["steady"], query: "steady" },
        mesh: { status: "inside", trained: ["mesh-a"], query: "mesh-a" },
      },
      recommendation: {
        action: "full-order-fallback",
        reason: 'Query is outside the trained envelope: Parameter "p" value 0.95 is outside trained range [0.1, 0.8]. A full-order solve is recommended.',
        fullOrderFallback: {
          required: true, confirmed: false, kind: "full-order-solve", suggestedTool: "mesh__case_run",
          reason: 'Parameter "p" value 0.95 is outside trained range [0.1, 0.8].',
        },
      },
    });

    const regimeMesh = report.queries[2];
    expect(regimeMesh.checks.loadingRegime).toEqual({
      status: "outside", trained: ["steady"], query: "transient",
      reason: 'Query loading regime "transient" was not sampled in training (trained: steady).',
    });
    expect(regimeMesh.checks.mesh).toEqual({
      status: "outside", trained: ["mesh-a"], query: "mesh-b",
      reason: 'Query mesh "mesh-b" differs from training mesh(es): mesh-a.',
    });
    expect(regimeMesh.outsideReasons).toEqual([
      'Query loading regime "transient" was not sampled in training (trained: steady).',
      'Query mesh "mesh-b" differs from training mesh(es): mesh-a.',
    ]);
    expect(regimeMesh.recommendation.action).toBe("full-order-fallback");
    expect(regimeMesh.recommendation.reason).toBe('Query is outside the trained envelope: Query loading regime "transient" was not sampled in training (trained: steady). Query mesh "mesh-b" differs from training mesh(es): mesh-a. A full-order solve is recommended.');
    expect(regimeMesh.recommendation.fullOrderFallback).toMatchObject({ required: true, confirmed: false, kind: "full-order-solve", suggestedTool: "mesh__case_run" });

    const missingMeta = report.queries[3];
    expect(missingMeta.checks.loadingRegime).toEqual({
      status: "missing", trained: ["steady"], query: null,
      reason: "Query does not declare loadingRegime; trained loading regime(s): steady.",
    });
    expect(missingMeta.checks.mesh).toEqual({
      status: "missing", trained: ["mesh-a"], query: null,
      reason: "Query does not declare meshId; trained mesh(es): mesh-a.",
    });
    expect(missingMeta.outsideReasons).toEqual([
      "Query does not declare loadingRegime; trained loading regime(s): steady.",
      "Query does not declare meshId; trained mesh(es): mesh-a.",
    ]);

    const paramShape = report.queries[4];
    expect(paramShape.checks.parameters).toEqual({
      status: "outside",
      envelopes: [
        { name: "p", min: 0.1, max: 0.8, value: 0.5, inside: true },
        { name: "q", min: 1, max: 3, value: null, inside: false, reason: 'Query is missing trained parameter "q".' },
      ],
      missingParameters: ["q"], unknownParameters: ["r"],
      reason: 'Query is missing trained parameter "q". Parameter "r" is not present in training snapshots.',
    });
    expect(paramShape.outsideReasons).toEqual([
      'Query is missing trained parameter "q".',
      'Parameter "r" is not present in training snapshots.',
    ]);

    expect(report.findings).toContain("Snapshot partition by region and trajectory: training 3 snapshot(s) / 3 trajectory(ies) across region(s) high, low; held-out 1 snapshot(s) / 1 trajectory(ies) across region(s) high; leakageFree = true.");
    expect(report.findings).toContain("Training coverage: parameter envelope(s) p ∈ [0.1, 0.8], q ∈ [1, 3]; loading regime(s) steady; mesh(es) mesh-a.");
    expect(report.findings).toContain("Held-out field norm: 1 of 1 snapshot(s) compared, mean relative error 2%, max 2% (worst h1), all within tolerance 5% = true.");
    expect(report.findings).toContain("Held-out peak response: 1 of 1 snapshot(s) compared, mean relative error 2%, max 2% (worst h1), all within tolerance 5% = true.");
    expect(report.findings).toContain("Query inside is inside the trained envelope; ROM use is supported.");
    expect(report.findings).toContain('Query param-out is outside the trained envelope: Parameter "p" value 0.95 is outside trained range [0.1, 0.8]. Full-order fallback recommended (mesh__case_run) and requires confirmation; not executed.');
    expect(report.findings).toContain("Cost model: offline 100 s, ROM online 10 s/query, full-order 30 s/query; for 5 query(ies) ROM total 150 s vs full-order 150 s, speedup including offline 1 (online-only 3), net savings 0 s; break-even 5 query(ies), planned queries at/after break-even.");
    expect(report.formula).toMatch(/speedup including offline = full-order total \/ ROM total/);
    expect(report.assumptions.join(" ")).toMatch(/holdoutTrajectories take precedence/);
    expect(report.exclusions.join(" ")).toMatch(/No ROM is trained/);
  });

  it("flags training leakage, excludes leaked trajectories from training, handles missing predictions and never-break-even costs", () => {
    const report = evaluateRomValidity({
      snapshots: [
        {
          id: "a", trajectoryId: "T1", region: "r1", parameters: { x: 0 },
          fieldNorm: 10, peakResponse: 100, romFieldNorm: 11, romPeakResponse: 105,
        },
        {
          id: "b", trajectoryId: "T1", region: "r1", parameters: { x: 1 },
          fieldNorm: 20, peakResponse: 200, romPeakResponse: 220,
        },
      ],
      partition: { holdoutTrajectories: ["T1"], trainingTrajectories: ["T1"] },
      queries: [{ id: "q1", parameters: { x: 1 }, loadingRegime: "steady", meshId: "mesh-b" }],
      costs: { offlineSeconds: 120, onlineSecondsPerQuery: 15, fullOrderSecondsPerQuery: 10 },
      fieldNormTolerancePercent: 8,
      peakResponseTolerancePercent: 4,
    });
    expect(report.partition).toEqual({
      leakageFree: false, leakedTrajectories: ["T1"],
      regions: [
        {
          region: "r1", trainingSnapshotCount: 0, heldOutSnapshotCount: 2,
          trajectories: [{ trajectoryId: "T1", role: "holdout", snapshotCount: 2, snapshotIds: ["a", "b"] }],
        },
      ],
      trainingSnapshotIds: [], heldOutSnapshotIds: ["a", "b"],
      trainingTrajectoryIds: [], heldOutTrajectoryIds: ["T1"],
      trainingSnapshotCount: 0, heldOutSnapshotCount: 2,
      trainingTrajectoryCount: 0, heldOutTrajectoryCount: 1,
    });
    expect(report.coverage).toEqual({
      trainingSnapshotCount: 0, trainingTrajectoryIds: [], trainingRegionIds: [],
      parameterEnvelopes: [], loadingRegimes: [], meshIds: [],
    });
    expect(report.heldOut.available).toBe(true);
    expect(report.heldOut.rows).toEqual([
      {
        snapshotId: "a", trajectoryId: "T1", region: "r1",
        fullOrder: { fieldNorm: 10, peakResponse: 100 },
        fieldNorm: { rom: 11, relativeErrorPercent: 10, withinTolerance: false, reason: "Relative error 10% exceeds tolerance 8%." },
        peakResponse: { rom: 105, relativeErrorPercent: 5, withinTolerance: false, reason: "Relative error 5% exceeds tolerance 4%." },
        available: true,
      },
      {
        snapshotId: "b", trajectoryId: "T1", region: "r1",
        fullOrder: { fieldNorm: 20, peakResponse: 200 },
        fieldNorm: { rom: null, relativeErrorPercent: null, withinTolerance: null, reason: 'Held-out snapshot "b" has no romFieldNorm prediction.' },
        peakResponse: { rom: 220, relativeErrorPercent: 10, withinTolerance: false, reason: "Relative error 10% exceeds tolerance 4%." },
        available: false,
      },
    ]);
    expect(report.heldOut.fieldNorm).toEqual({
      available: true, comparedCount: 1, missingCount: 1,
      meanRelativeErrorPercent: 10, maxRelativeErrorPercent: 10, worstSnapshotId: "a",
      tolerancePercent: 8, allWithinTolerance: false,
    });
    expect(report.heldOut.peakResponse).toEqual({
      available: true, comparedCount: 2, missingCount: 0,
      meanRelativeErrorPercent: 7.5, maxRelativeErrorPercent: 10, worstSnapshotId: "b",
      tolerancePercent: 4, allWithinTolerance: false,
    });
    expect(report.cost).toEqual({
      offlineSeconds: 120, onlineSecondsPerQuery: 15, fullOrderSecondsPerQuery: 10, queryCount: 1,
      romTotalSeconds: 135, fullOrderTotalSeconds: 10, netSavingsSeconds: -125,
      speedupIncludingOffline: 0.0740740740741, onlineOnlySpeedup: 0.666666666667,
      breakEvenQueryCount: null,
      breakEvenReason: "Full-order cost per query is not greater than ROM online cost; offline cost is never recovered.",
      breakEvenWithinPlannedQueries: false,
    });
    const q1 = report.queries[0];
    expect(q1.insideEnvelope).toBe(false);
    expect(q1.checks.parameters).toEqual({
      status: "unavailable", envelopes: [], missingParameters: [], unknownParameters: [],
      reason: "No training snapshots are available; parameter envelope is unavailable.",
    });
    expect(q1.checks.loadingRegime).toEqual({
      status: "unavailable", trained: [], query: "steady",
      reason: "No training snapshots are available; loadingRegime coverage is unavailable.",
    });
    expect(q1.checks.mesh).toEqual({
      status: "unavailable", trained: [], query: "mesh-b",
      reason: "No training snapshots are available; meshId coverage is unavailable.",
    });
    expect(q1.outsideReasons).toEqual([
      "No training snapshots are available; parameter envelope is unavailable.",
      "No training snapshots are available; loadingRegime coverage is unavailable.",
      "No training snapshots are available; meshId coverage is unavailable.",
    ]);
    expect(q1.recommendation.action).toBe("full-order-fallback");

    expect(report.findings).toContain("Partition leakage detected: T1 declared both held out and in training; held-out role takes precedence and leaked trajectory data were excluded from training.");
    expect(report.findings).toContain("Training coverage: parameter envelope(s) none; loading regime(s) not recorded; mesh(es) not recorded.");
    expect(report.findings).toContain("Held-out field norm: 1 of 2 snapshot(s) compared (1 missing romFieldNorm prediction(s)), mean relative error 10%, max 10% (worst a), all within tolerance 8% = false.");
    expect(report.findings).toContain("Held-out peak response: 2 of 2 snapshot(s) compared, mean relative error 7.5%, max 10% (worst b), all within tolerance 4% = false.");
    expect(report.findings).toContain("Held-out snapshot(s) missing ROM prediction(s): b (romFieldNorm).");
    expect(report.findings).toContain("Cost model: offline 120 s, ROM online 15 s/query, full-order 10 s/query; for 1 query(ies) ROM total 135 s vs full-order 10 s, speedup including offline 0.0740740740741 (online-only 0.666666666667), net savings -125 s; break-even never (Full-order cost per query is not greater than ROM online cost; offline cost is never recovered.).");
    expect(report.findings).toContain("ROM is slower than full-order at 1 query(ies) because offline cost has not been recovered.");
  });

  it("handles unrecorded metadata conservatively, no held-out snapshots, zero offline cost and explicit queryCount", () => {
    const report = evaluateRomValidity({
      snapshots: [
        { id: "s", trajectoryId: "T", region: "only", parameters: { x: 1 }, fieldNorm: 10, peakResponse: 20 },
      ],
      partition: { holdoutTrajectories: [] },
      queries: [
        { id: "quiet", parameters: { x: 1 } },
        { id: "declared", parameters: { x: 1 }, loadingRegime: "steady", meshId: "m1" },
      ],
      costs: { offlineSeconds: 0, onlineSecondsPerQuery: 1, fullOrderSecondsPerQuery: 10, queryCount: 100 },
    });
    expect(report.partition.leakageFree).toBe(true);
    expect(report.heldOut).toEqual({
      available: false, reason: "No held-out snapshots are available after partitioning; held-out comparison is unavailable.",
      rowCount: 0, rows: [],
      fieldNorm: {
        available: false, reason: "No held-out snapshots are available after partitioning; held-out field norm comparison is unavailable.",
        comparedCount: 0, missingCount: 0, meanRelativeErrorPercent: null, maxRelativeErrorPercent: null,
        worstSnapshotId: null, tolerancePercent: 5, allWithinTolerance: null,
      },
      peakResponse: {
        available: false, reason: "No held-out snapshots are available after partitioning; held-out peak response comparison is unavailable.",
        comparedCount: 0, missingCount: 0, meanRelativeErrorPercent: null, maxRelativeErrorPercent: null,
        worstSnapshotId: null, tolerancePercent: 5, allWithinTolerance: null,
      },
    });
    expect(report.coverage).toEqual({
      trainingSnapshotCount: 1, trainingTrajectoryIds: ["T"], trainingRegionIds: ["only"],
      parameterEnvelopes: [{ name: "x", min: 1, max: 1, trainingSnapshotCount: 1 }],
      loadingRegimes: [], meshIds: [],
    });
    const quiet = report.queries[0];
    expect(quiet.insideEnvelope).toBe(true);
    expect(quiet.checks.loadingRegime).toEqual({ status: "not-recorded", trained: [], query: null });
    expect(quiet.checks.mesh).toEqual({ status: "not-recorded", trained: [], query: null });
    expect(quiet.recommendation.action).toBe("use-rom");
    const declared = report.queries[1];
    expect(declared.insideEnvelope).toBe(false);
    expect(declared.checks.loadingRegime).toEqual({
      status: "outside", trained: [], query: "steady",
      reason: 'Training snapshots do not record loadingRegime; query loading regime "steady" is unverified.',
    });
    expect(declared.checks.mesh).toEqual({
      status: "outside", trained: [], query: "m1",
      reason: 'Training snapshots do not record meshId; query mesh "m1" is unverified.',
    });
    expect(declared.outsideReasons).toEqual([
      'Training snapshots do not record loadingRegime; query loading regime "steady" is unverified.',
      'Training snapshots do not record meshId; query mesh "m1" is unverified.',
    ]);
    expect(report.cost).toEqual({
      offlineSeconds: 0, onlineSecondsPerQuery: 1, fullOrderSecondsPerQuery: 10, queryCount: 100,
      romTotalSeconds: 100, fullOrderTotalSeconds: 1000, netSavingsSeconds: 900,
      speedupIncludingOffline: 10, onlineOnlySpeedup: 10,
      breakEvenQueryCount: 0, breakEvenWithinPlannedQueries: true,
    });
    expect(report.findings).toContain("Held-out comparison unavailable: No held-out snapshots are available after partitioning; held-out comparison is unavailable.");
    expect(report.findings).toContain("Held-out field norm comparison unavailable: No held-out snapshots are available after partitioning; held-out field norm comparison is unavailable.");
    expect(report.findings).toContain("Held-out peak response comparison unavailable: No held-out snapshots are available after partitioning; held-out peak response comparison is unavailable.");
    expect(report.findings).toContain("Cost model: offline 0 s, ROM online 1 s/query, full-order 10 s/query; for 100 query(ies) ROM total 100 s vs full-order 1000 s, speedup including offline 10 (online-only 10), net savings 900 s; break-even 0 query(ies), planned queries at/after break-even.");
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: RomValidityOptions = baseOptions;
    expect(() => evaluateRomValidity(null as never)).toThrow(/must be an object/);
    expect(() => evaluateRomValidity({ ...valid, fieldNormTolerancePercent: -1 })).toThrow(/fieldNormTolerancePercent/);
    expect(() => evaluateRomValidity({ ...valid, peakResponseTolerancePercent: -1 })).toThrow(/peakResponseTolerancePercent/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [] })).toThrow(/at least one entry/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], id: "s1" }, snapshots[0]] })).toThrow(/Duplicate snapshot id/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], trajectoryId: "" }] })).toThrow(/trajectoryId/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], region: "" }] })).toThrow(/region/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], parameters: {} }] })).toThrow(/at least one parameter/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], parameters: { p: Number.NaN } }] })).toThrow(/must be a finite number/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], fieldNorm: 0 }] })).toThrow(/fieldNorm must be a positive/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], peakResponse: 0 }] })).toThrow(/peakResponse must be a positive/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], romFieldNorm: 0 }] })).toThrow(/romFieldNorm must be a positive/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], romPeakResponse: Number.NaN }] })).toThrow(/romPeakResponse must be a positive/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], loadingRegime: "" }] })).toThrow(/loadingRegime/);
    expect(() => evaluateRomValidity({ ...valid, snapshots: [{ ...snapshots[0], meshId: 5 as never }] })).toThrow(/meshId/);
    expect(() => evaluateRomValidity({ ...valid, partition: null as never })).toThrow(/partition must be an object/);
    expect(() => evaluateRomValidity({ ...valid, partition: { holdoutTrajectories: "H1" as never } })).toThrow(/must be an array of trajectory ids/);
    expect(() => evaluateRomValidity({ ...valid, partition: { holdoutTrajectories: ["H1", "H1"] } })).toThrow(/repeats a trajectory id/);
    expect(() => evaluateRomValidity({ ...valid, partition: { holdoutTrajectories: ["missing"] } })).toThrow(/unknown trajectory "missing"/);
    expect(() => evaluateRomValidity({ ...valid, partition: { holdoutTrajectories: ["H1"], trainingTrajectories: ["missing"] } })).toThrow(/unknown trajectory "missing"/);
    expect(() => evaluateRomValidity({ ...valid, partition: { holdoutTrajectories: ["H1"], trainingTrajectories: ["T1"] } })).toThrow(/not listed in partition.trainingTrajectories or holdoutTrajectories/);
    expect(() => evaluateRomValidity({ ...valid, queries: {} as never })).toThrow(/queries must be an array/);
    expect(() => evaluateRomValidity({ ...valid, queries: [{ id: "q", parameters: { p: 1 } }, { id: "q", parameters: { p: 1 } }] })).toThrow(/Duplicate query id/);
    expect(() => evaluateRomValidity({ ...valid, queries: [{ parameters: {} }] })).toThrow(/at least one parameter/);
    expect(() => evaluateRomValidity({ ...valid, queries: [{ parameters: { p: 1 }, loadingRegime: "" }] })).toThrow(/loadingRegime/);
    expect(() => evaluateRomValidity({ ...valid, queries: [{ parameters: { p: 1 }, meshId: "" }] })).toThrow(/meshId/);
    expect(() => evaluateRomValidity({ ...valid, costs: null as never })).toThrow(/costs must be an object/);
    expect(() => evaluateRomValidity({ ...valid, costs: { ...valid.costs, offlineSeconds: -1 } })).toThrow(/offlineSeconds/);
    expect(() => evaluateRomValidity({ ...valid, costs: { ...valid.costs, onlineSecondsPerQuery: 0 } })).toThrow(/onlineSecondsPerQuery/);
    expect(() => evaluateRomValidity({ ...valid, costs: { ...valid.costs, fullOrderSecondsPerQuery: 0 } })).toThrow(/fullOrderSecondsPerQuery/);
    expect(() => evaluateRomValidity({ ...valid, costs: { ...valid.costs, queryCount: 0 } })).toThrow(/queryCount must be a positive integer/);
    expect(() => evaluateRomValidity({ ...valid, costs: { ...valid.costs, queryCount: 1.5 } })).toThrow(/queryCount must be a positive integer/);
    expect(() => evaluateRomValidity({ ...valid, queries: [], costs: { ...valid.costs } })).toThrow(/queryCount must be a positive integer when no queries are supplied/);
    expect(() => evaluateRomValidity({ ...valid, queries: [{ parameters: { p: 0.5 } }] })).not.toThrow();

    const tool = romValidityTool();
    expect(tool.name).toBe("app__run_rom_validity");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { querySummary: { count: number } };
    expect(output.querySummary.count).toBe(5);
  });
});
