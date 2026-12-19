import { describe, expect, it } from "vitest";
import {
  evaluateStagedLoading,
  stagedLoadingTool,
  type StagedLoadingOptions,
} from "../app/main/services/workflows/stagedLoading";

const stages: StagedLoadingOptions["stages"] = [
  { id: "gravity", kind: "gravity", label: "self weight" },
  { id: "preload", kind: "preload", label: "bolt preload" },
  { id: "unloading", kind: "unloading" },
  { id: "service", kind: "service" },
];

describe("staged loading and prestress", () => {
  it("previews activation/expiry, validates supported continue/restart transitions, matches split elastic path and retains plastic strain", () => {
    const options: StagedLoadingOptions = {
      stages,
      restraints: [
        { id: "support", label: "fixed base", startStage: "gravity", endStage: "unloading" },
        { id: "guide", startStage: "preload", endStage: "service" },
      ],
      loads: [
        { id: "gravityLoad", startStage: "gravity", endStage: "unloading" },
        { id: "preload", startStage: "preload", endStage: "service" },
        { id: "serviceLoad", startStage: "service" },
      ],
      states: [
        {
          stageId: "gravity", meshRevision: "m1", solverRevision: "s1", stateSource: "initial",
          deformation: { ux: 0, uy: 0 }, stress: { sy: 0 }, historyVariables: {},
        },
        {
          stageId: "preload", meshRevision: "m1", solverRevision: "s1", stateSource: "continue",
          deformation: { ux: 0.02, uy: 0.01 }, stress: { sy: 50 }, historyVariables: { plasticStrain: 0.0005 },
        },
        {
          stageId: "unloading", meshRevision: "m1", solverRevision: "s1", stateSource: "restart",
          checkpoint: "restart-preload.chk", transferredVariables: ["plasticStrain"],
          deformation: { ux: 0.02, uy: 0.015 }, stress: { sy: 0 }, historyVariables: { plasticStrain: 0.0005 },
        },
        {
          stageId: "service", meshRevision: "m1", solverRevision: "s1", stateSource: "continue",
          deformation: { ux: 0.02, uy: 0.015 }, stress: { sy: 5 }, historyVariables: { plasticStrain: 0.0005 },
        },
      ],
      elasticPath: {
        tolerancePercent: 1e-5,
        continuous: [{ id: "disp", value: 10, unit: "mm" }, { id: "reaction", value: 25, unit: "kN" }],
        splitStages: [
          { stageId: "gravity", increments: [{ id: "disp", value: 4, unit: "mm" }, { id: "reaction", value: 10, unit: "kN" }] },
          { stageId: "preload", increments: [{ id: "disp", value: 4, unit: "mm" }, { id: "reaction", value: 10, unit: "kN" }] },
          { stageId: "unloading", increments: [{ id: "disp", value: 2, unit: "mm" }, { id: "reaction", value: 5, unit: "kN" }] },
        ],
      },
      plasticCoupon: {
        tolerance: 1e-9,
        records: [
          { stageId: "gravity", strain: 0, stress: 0, plasticStrain: 0 },
          { stageId: "preload", strain: 0.0015, stress: 100, plasticStrain: 0.001 },
          { stageId: "unloading", strain: 0.0005, stress: 0, plasticStrain: 0.001 },
          { stageId: "service", strain: 0.0005, stress: 5, plasticStrain: 0.001 },
        ],
      },
    };
    const report = evaluateStagedLoading(options);
    expect(report.stageTimeline).toEqual([
      {
        stageId: "gravity", kind: "gravity", label: "self weight",
        activeRestraints: ["support"], activeLoads: ["gravityLoad"],
        activatedRestraints: ["support"], expiredRestraints: [],
        activatedLoads: ["gravityLoad"], expiredLoads: [],
      },
      {
        stageId: "preload", kind: "preload", label: "bolt preload",
        activeRestraints: ["support", "guide"], activeLoads: ["gravityLoad", "preload"],
        activatedRestraints: ["guide"], expiredRestraints: [],
        activatedLoads: ["preload"], expiredLoads: [],
      },
      {
        stageId: "unloading", kind: "unloading", label: null,
        activeRestraints: ["guide"], activeLoads: ["preload"],
        activatedRestraints: [], expiredRestraints: ["support"],
        activatedLoads: [], expiredLoads: ["gravityLoad"],
      },
      {
        stageId: "service", kind: "service", label: null,
        activeRestraints: [], activeLoads: ["serviceLoad"],
        activatedRestraints: [], expiredRestraints: ["guide"],
        activatedLoads: ["serviceLoad"], expiredLoads: ["preload"],
      },
    ]);
    expect(report.activationEvents.map(event => event.stageId)).toEqual(["gravity", "preload", "unloading", "service"]);
    expect(report.findings).toContain("Stage preload: activated restraints guide; activated loads preload.");
    expect(report.findings).toContain("Stage unloading: expired restraints support; expired loads gravityLoad.");
    expect(report.findings).toContain("Stage service: expired restraints guide; activated loads serviceLoad; expired loads preload.");
    expect(report.stages).toEqual([
      {
        id: "gravity", kind: "gravity", label: "self weight", meshRevision: "m1", solverRevision: "s1",
        stateSource: "initial", checkpoint: null, transferredVariables: [],
        deformationFields: ["ux", "uy"], stressFields: ["sy"], historyVariables: {},
      },
      {
        id: "preload", kind: "preload", label: "bolt preload", meshRevision: "m1", solverRevision: "s1",
        stateSource: "continue", checkpoint: null, transferredVariables: [],
        deformationFields: ["ux", "uy"], stressFields: ["sy"], historyVariables: { plasticStrain: 0.0005 },
      },
      {
        id: "unloading", kind: "unloading", label: null, meshRevision: "m1", solverRevision: "s1",
        stateSource: "restart", checkpoint: "restart-preload.chk", transferredVariables: ["plasticStrain"],
        deformationFields: ["ux", "uy"], stressFields: ["sy"], historyVariables: { plasticStrain: 0.0005 },
      },
      {
        id: "service", kind: "service", label: null, meshRevision: "m1", solverRevision: "s1",
        stateSource: "continue", checkpoint: null, transferredVariables: [],
        deformationFields: ["ux", "uy"], stressFields: ["sy"], historyVariables: { plasticStrain: 0.0005 },
      },
    ]);
    expect(report.transitions).toHaveLength(3);
    expect(report.transitions[0]).toMatchObject({
      fromStageId: "gravity", toStageId: "preload", stateSource: "continue", checkpointPresent: true,
      meshRevisionBefore: "m1", meshRevisionAfter: "m1", solverRevisionBefore: "s1", solverRevisionAfter: "s1",
      revisionsMatch: true, previousHistoryKeys: [], currentHistoryKeys: ["plasticStrain"], declaredTransferredVariables: [],
      missingTransferredVariables: [], missingHistoryVariables: [], missingDeformationFields: [], missingStressFields: [],
      carriedVariables: [], supported: true, reasons: [],
    });
    expect(report.transitions[1]).toMatchObject({
      fromStageId: "preload", toStageId: "unloading", stateSource: "restart", checkpoint: "restart-preload.chk",
      checkpointPresent: true, revisionsMatch: true, previousHistoryKeys: ["plasticStrain"],
      currentHistoryKeys: ["plasticStrain"], declaredTransferredVariables: ["plasticStrain"],
      missingTransferredVariables: [], missingHistoryVariables: [], missingDeformationFields: [], missingStressFields: [],
      carriedVariables: ["plasticStrain"], supported: true, reasons: [],
    });
    expect(report.transitions[2]).toMatchObject({
      fromStageId: "unloading", toStageId: "service", stateSource: "continue",
      previousHistoryKeys: ["plasticStrain"], currentHistoryKeys: ["plasticStrain"],
      carriedVariables: ["plasticStrain"], supported: true,
    });
    expect(report.allTransfersSupported).toBe(true);
    expect(report.unsupportedTransfers).toEqual([]);
    expect(report.findings).toContain('Transition preload → unloading (restart) supported using checkpoint "restart-preload.chk"; carried history variables: plasticStrain.');

    expect(report.elasticPath).toMatchObject({
      available: true, tolerancePercent: 1e-5, passed: true,
      cumulativeByStage: [
        { stageId: "gravity", responses: { disp: 4, reaction: 10 } },
        { stageId: "preload", responses: { disp: 8, reaction: 20 } },
        { stageId: "unloading", responses: { disp: 10, reaction: 25 } },
      ],
    });
    expect(report.elasticPath.responses).toEqual([
      { id: "disp", unit: "mm", continuous: 10, splitSum: 10, difference: 0, relativeDifferencePercent: 0, withinTolerance: true },
      { id: "reaction", unit: "kN", continuous: 25, splitSum: 25, difference: 0, relativeDifferencePercent: 0, withinTolerance: true },
    ]);
    expect(report.findings).toContain("Elastic split loading path matches the continuous solve for 2 response(s) within 0.00001%.");

    expect(report.plasticCoupon).toEqual({
      available: true, tolerance: 1e-9, peakStageId: "preload", peakPlasticStrain: 0.001, peakStress: 100,
      unloadStageId: "unloading", unloadPlasticStrain: 0.001, unloadStress: 0,
      plasticStrainDifference: 0, plasticStrainRetained: true, stressReduced: true, passed: true,
      findings: [
        "Plastic coupon: peak plastic strain 0.001 at preload is retained after unloading at unloading (plastic strain 0.001, difference 0).",
        "Plastic coupon stress magnitude reduced from peak 100 to 0 at unloading.",
      ],
    });
    expect(report.formula).toMatch(/retained = same sign/);
    expect(report.assumptions.join(" ")).toMatch(/first stateSource is initial/);
    expect(report.exclusions.join(" ")).toMatch(/No solver stage loop/);
  });

  it("lists unsupported state transfers and restart gaps with reasons", () => {
    const report = evaluateStagedLoading({
      stages: stages.slice(0, 3),
      restraints: [{ id: "support", startStage: "gravity" }],
      states: [
        {
          stageId: "gravity", meshRevision: "m1", solverRevision: "s1", stateSource: "initial",
          deformation: { uy: 0 }, stress: { sy: 0 }, historyVariables: { plasticStrain: 0.002 },
        },
        {
          stageId: "preload", meshRevision: "m2", solverRevision: "s2", stateSource: "restart",
          transferredVariables: [],
          deformation: { uy: 1 }, stress: { sy: 1 }, historyVariables: { plasticStrain: 0.001 },
        },
        {
          stageId: "unloading", meshRevision: "m2", solverRevision: "s2", stateSource: "continue",
          deformation: {}, stress: {}, historyVariables: {},
        },
      ],
    });
    expect(report.transitions).toHaveLength(2);
    expect(report.transitions[0]).toMatchObject({
      fromStageId: "gravity", toStageId: "preload", checkpointPresent: false, revisionsMatch: false,
      missingTransferredVariables: ["plasticStrain"], missingHistoryVariables: [], missingDeformationFields: [],
      missingStressFields: [], carriedVariables: [], supported: false,
    });
    expect(report.transitions[0].reasons).toEqual([
      'Restart from gravity to preload has no checkpoint reference.',
      'Mesh revision changed between gravity (m1) and preload (m2); history transfer is unsupported.',
      'Solver revision changed between gravity (s1) and preload (s2); restart state transfer is unsupported.',
      'Restart into preload does not declare transfer of history variable(s): plasticStrain.',
    ]);
    expect(report.transitions[1]).toMatchObject({
      fromStageId: "preload", toStageId: "unloading", stateSource: "continue",
      previousHistoryKeys: ["plasticStrain"], currentHistoryKeys: [], carriedVariables: [],
      missingHistoryVariables: ["plasticStrain"], missingDeformationFields: ["uy"], missingStressFields: ["sy"],
      supported: false,
    });
    expect(report.transitions[1].reasons).toEqual([
      'History variable(s) from preload are missing in unloading: plasticStrain.',
      'Deformation field(s) from preload are missing in unloading: uy.',
      'Stress field(s) from preload are missing in unloading: sy.',
    ]);
    expect(report.allTransfersSupported).toBe(false);
    expect(report.unsupportedTransfers).toEqual([
      { fromStageId: "gravity", toStageId: "preload", reasons: report.transitions[0].reasons },
      { fromStageId: "preload", toStageId: "unloading", reasons: report.transitions[1].reasons },
    ]);
    expect(report.findings.join(" ")).toMatch(/Unsupported state transfer gravity → preload: Restart from gravity to preload has no checkpoint reference/);
    expect(report.findings.join(" ")).toMatch(/Unsupported state transfer preload → unloading: History variable\(s\) from preload are missing/);
    expect(report.elasticPath).toMatchObject({ available: false, passed: false, reason: "No elasticPath was supplied; split-versus-continuous comparison is unavailable." });
    expect(report.plasticCoupon).toMatchObject({ available: false, passed: null, reason: "No plasticCoupon was supplied; irreversible-strain survival is unavailable." });
  });

  it("reports failed elastic split comparisons, unit/missing issues, non-zero near values and plastic strain reset", () => {
    const report = evaluateStagedLoading({
      stages: stages.slice(0, 3),
      states: [
        { stageId: "gravity", meshRevision: "m", solverRevision: "s", stateSource: "initial" },
        { stageId: "preload", meshRevision: "m", solverRevision: "s", stateSource: "continue" },
        { stageId: "unloading", meshRevision: "m", solverRevision: "s", stateSource: "continue" },
      ],
      elasticPath: {
        tolerancePercent: 0.1,
        continuous: [
          { id: "disp", value: 10, unit: "mm" },
          { id: "stress", value: 20, unit: "MPa" },
          { id: "missing", value: 3, unit: "mm" },
          { id: "unitConflict", value: 1, unit: "mm" },
          { id: "unitPartial", value: 2, unit: "mm" },
          { id: "unitOnlyContinuous", value: 4, unit: "mm" },
          { id: "zeroNear", value: 0 },
        ],
        splitStages: [
          {
            stageId: "gravity",
            increments: [
              { id: "disp", value: 4, unit: "mm" }, { id: "stress", value: 8, unit: "MPa" },
              { id: "unitConflict", value: 1, unit: "m" }, { id: "unitPartial", value: 2, unit: "mm" },
              { id: "unitOnlyContinuous", value: 4 }, { id: "zeroNear", value: 1e-13 },
            ],
          },
          {
            stageId: "preload",
            increments: [
              { id: "disp", value: 4, unit: "mm" }, { id: "stress", value: 8, unit: "MPa" },
              { id: "unitConflict", value: 1, unit: "mm" }, { id: "unitPartial", value: 1 },
            ],
          },
          {
            stageId: "unloading",
            increments: [
              { id: "disp", value: 1, unit: "mm" }, { id: "stress", value: 3, unit: "MPa" },
            ],
          },
        ],
      },
      plasticCoupon: {
        records: [
          { stageId: "gravity", strain: 0, stress: 0, plasticStrain: 0 },
          { stageId: "preload", strain: 0.002, stress: 100, plasticStrain: 0.001 },
          { stageId: "unloading", strain: 0, stress: 0, plasticStrain: 0 },
        ],
      },
    });
    expect(report.elasticPath.available).toBe(true);
    expect(report.elasticPath.passed).toBe(false);
    const byId = Object.fromEntries(report.elasticPath.responses.map(row => [row.id, row]));
    expect(byId.disp).toMatchObject({
      continuous: 10, splitSum: 9, difference: -1, relativeDifferencePercent: -10, withinTolerance: false,
      reason: "Split sum differs from continuous solve by -10% (tolerance 0.1%).",
    });
    expect(byId.stress).toMatchObject({ splitSum: 19, difference: -1, relativeDifferencePercent: expect.closeTo(-5, 8), withinTolerance: false });
    expect(byId.missing).toMatchObject({ continuous: 3, splitSum: 0, difference: -3, relativeDifferencePercent: null, withinTolerance: false, reason: 'Split path has no incremental contribution for response "missing".' });
    expect(byId.unitConflict).toMatchObject({ withinTolerance: false, unit: null, relativeDifferencePercent: null, reason: 'Unit mismatch across split increments/continuous response "unitConflict": m vs mm.' });
    expect(byId.unitPartial).toMatchObject({ unit: null, withinTolerance: false, relativeDifferencePercent: null, reason: 'Unit mismatch across split increments/continuous response "unitPartial": unit declared on some increments only (mm vs undeclared).' });
    expect(byId.unitOnlyContinuous).toMatchObject({ withinTolerance: false, relativeDifferencePercent: null, reason: 'Unit is declared on the continuous response but not on split increments for "unitOnlyContinuous".' });
    expect(byId.zeroNear).toMatchObject({ continuous: 0, splitSum: 1e-13, difference: 1e-13, relativeDifferencePercent: null, withinTolerance: true });
    expect(report.elasticPath.reason).toMatch(/Split path comparison failed for response\(s\): disp, stress, missing, unitConflict, unitPartial, unitOnlyContinuous\./);
    expect(report.elasticPath.cumulativeByStage).toEqual([
      { stageId: "gravity", responses: { disp: 4, stress: 8, unitConflict: 1, unitPartial: 2, unitOnlyContinuous: 4, zeroNear: 1e-13 } },
      { stageId: "preload", responses: { disp: 8, stress: 16, unitConflict: 2, unitPartial: 3, unitOnlyContinuous: 4, zeroNear: 1e-13 } },
      { stageId: "unloading", responses: { disp: 9, stress: 19, unitConflict: 2, unitPartial: 3, unitOnlyContinuous: 4, zeroNear: 1e-13 } },
    ]);
    expect(report.plasticCoupon).toMatchObject({
      available: true, peakStageId: "preload", peakPlasticStrain: 0.001, peakStress: 100,
      unloadStageId: "unloading", unloadPlasticStrain: 0, unloadStress: 0,
      plasticStrainDifference: 0.001, plasticStrainRetained: false, stressReduced: true, passed: false,
    });
    expect(report.plasticCoupon.findings.join(" ")).toMatch(/Plastic coupon failed irreversible-strain check: Plastic strain was reset to zero during unloading\./);
    expect(report.findings.join(" ")).toMatch(/Elastic split path mismatch:/);

    const wrongUnitContinuous = evaluateStagedLoading({
      stages: stages.slice(0, 2),
      states: [
        { stageId: "gravity", meshRevision: "m", solverRevision: "s", stateSource: "initial" },
        { stageId: "preload", meshRevision: "m", solverRevision: "s", stateSource: "continue" },
      ],
      elasticPath: {
        continuous: [{ id: "disp", value: 2, unit: "mm" }],
        splitStages: [{ stageId: "gravity", increments: [{ id: "disp", value: 2, unit: "m" }] }],
      },
    });
    expect(wrongUnitContinuous.elasticPath.responses[0]).toMatchObject({
      withinTolerance: false, unit: null, reason: 'Unit mismatch: continuous "mm" vs split "m".',
    });
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: StagedLoadingOptions = {
      stages: [{ id: "g", kind: "gravity" }, { id: "p", kind: "preload" }],
      states: [
        { stageId: "g", meshRevision: "m", solverRevision: "s", stateSource: "initial" },
        { stageId: "p", meshRevision: "m", solverRevision: "s", stateSource: "continue" },
      ],
    };
    expect(() => evaluateStagedLoading(null as never)).toThrow(/must be an object/);
    expect(() => evaluateStagedLoading({ ...valid, stages: [] })).toThrow(/at least one stage/);
    expect(() => evaluateStagedLoading({ ...valid, stages: [{ id: "g", kind: "gravity" }, { id: "g", kind: "preload" }], states: valid.states })).toThrow(/Duplicate stage id/);
    expect(() => evaluateStagedLoading({ ...valid, stages: [{ id: "g", kind: "hold" as never }], states: [] })).toThrow(/kind must be/);
    expect(() => evaluateStagedLoading({ ...valid, restraints: [{ id: "r", startStage: "missing" }] })).toThrow(/unknown stage/);
    expect(() => evaluateStagedLoading({ ...valid, restraints: [{ id: "r", startStage: "g", endStage: "g" }] })).toThrow(/endStage must differ/);
    expect(() => evaluateStagedLoading({ ...valid, loads: [{ id: "l", startStage: "p", endStage: "g" }] })).toThrow(/endStage must come after/);
    expect(() => evaluateStagedLoading({ ...valid, restraints: [{ id: "r", startStage: "g" }, { id: "r", startStage: "g" }] })).toThrow(/repeats id/);
    expect(() => evaluateStagedLoading({ ...valid, states: [valid.states[0]] })).toThrow(/exactly 2 entries/);
    expect(() => evaluateStagedLoading({ ...valid, states: [{ ...valid.states[0], stageId: "p" }, valid.states[1]] })).toThrow(/must match stages\[0\]\.id/);
    expect(() => evaluateStagedLoading({ ...valid, states: [{ ...valid.states[0], meshRevision: "" }, valid.states[1]] })).toThrow(/meshRevision/);
    expect(() => evaluateStagedLoading({ ...valid, states: [{ ...valid.states[0], stateSource: "continue" }, valid.states[1]] })).toThrow(/first stage stateSource must be initial/);
    expect(() => evaluateStagedLoading({ ...valid, states: [valid.states[0], { ...valid.states[1], stateSource: "initial" }] })).toThrow(/only the first stage may use stateSource initial/);
    expect(() => evaluateStagedLoading({ ...valid, states: [valid.states[0], { ...valid.states[1], checkpoint: "" }] })).toThrow(/checkpoint/);
    expect(() => evaluateStagedLoading({ ...valid, states: [valid.states[0], { ...valid.states[1], transferredVariables: ["a", "a"] }] })).toThrow(/repeats a value/);
    expect(() => evaluateStagedLoading({ ...valid, states: [valid.states[0], { ...valid.states[1], historyVariables: { a: Number.NaN } }] })).toThrow(/finite number/);
    expect(() => evaluateStagedLoading({ ...valid, elasticPath: { continuous: [], splitStages: [] } })).toThrow(/continuous needs at least one response/);
    expect(() => evaluateStagedLoading({ ...valid, elasticPath: { continuous: [{ id: "u", value: 1 }], splitStages: [] } })).toThrow(/splitStages needs at least one/);
    expect(() => evaluateStagedLoading({ ...valid, elasticPath: { continuous: [{ id: "u", value: 1 }], splitStages: [{ stageId: "missing", increments: [{ id: "u", value: 1 }] }] } })).toThrow(/unknown stage/);
    expect(() => evaluateStagedLoading({ ...valid, elasticPath: { continuous: [{ id: "u", value: 1 }], splitStages: [{ stageId: "g", increments: [{ id: "u", value: 1 }] }, { stageId: "p", increments: [{ id: "u", value: 1 }] }] } })).not.toThrow();
    expect(() => evaluateStagedLoading({ ...valid, elasticPath: { continuous: [{ id: "u", value: 1 }], splitStages: [{ stageId: "p", increments: [{ id: "u", value: 1 }] }, { stageId: "g", increments: [{ id: "u", value: 1 }] }] } })).toThrow(/must follow the stage chain order/);
    expect(() => evaluateStagedLoading({ ...valid, elasticPath: { tolerancePercent: -1, continuous: [{ id: "u", value: 1 }], splitStages: [{ stageId: "g", increments: [{ id: "u", value: 1 }] }] } })).toThrow(/tolerancePercent/);
    expect(() => evaluateStagedLoading({ ...valid, plasticCoupon: { records: [{ stageId: "g", strain: 0, stress: 0, plasticStrain: 0 }] } })).toThrow(/at least two stage records/);
    expect(() => evaluateStagedLoading({ ...valid, plasticCoupon: { records: [{ stageId: "missing", strain: 0, stress: 0, plasticStrain: 0 }, { stageId: "p", strain: 0, stress: 0, plasticStrain: 0 }] } })).toThrow(/unknown stage/);
    expect(() => evaluateStagedLoading({ ...valid, plasticCoupon: { records: [{ stageId: "p", strain: 0, stress: 0, plasticStrain: 0 }, { stageId: "g", strain: 0, stress: 0, plasticStrain: 0 }] } })).toThrow(/stage-chain order/);
    expect(() => evaluateStagedLoading({ ...valid, plasticCoupon: { tolerance: -1, records: [{ stageId: "g", strain: 0, stress: 0, plasticStrain: 0 }, { stageId: "p", strain: 0, stress: 0, plasticStrain: 0 }] } })).toThrow(/tolerance/);
    expect(() => evaluateStagedLoading({ ...valid, plasticCoupon: { records: [{ stageId: "g", strain: 0, stress: Number.NaN, plasticStrain: 0 }, { stageId: "p", strain: 0, stress: 0, plasticStrain: 0 }] } })).toThrow(/stress/);
    expect(() => evaluateStagedLoading({ ...valid, elasticPath: { continuous: [{ id: "u", value: 1 }, { id: "u", value: 2 }], splitStages: [{ stageId: "g", increments: [{ id: "u", value: 1 }] }] } })).toThrow(/repeats response id/);
    expect(() => evaluateStagedLoading({ ...valid, elasticPath: { continuous: [{ id: "u", value: 1 }], splitStages: [{ stageId: "g", increments: [{ id: "u", value: 1, unit: "" }] }] } })).toThrow(/unit/);

    const tool = stagedLoadingTool();
    expect(tool.name).toBe("app__run_staged_loading");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { stages: Array<{ id: string }>; allTransfersSupported: boolean };
    expect(output.stages.map(stage => stage.id)).toEqual(["g", "p"]);
    expect(output.allTransfersSupported).toBe(true);
  });
});
