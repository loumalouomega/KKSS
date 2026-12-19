import { describe, expect, it } from "vitest";
import {
  evaluateCalibrationValidation,
  calibrationValidationTool,
  type CalibrationOptions,
} from "../app/main/services/workflows/calibrationValidation";

const linearTraining = {
  parameters: [
    { name: "E", feature: "strain", min: 1, max: 1000, initial: 100, unit: "GPa" },
    { name: "H", feature: "plasticStrain", min: 1, max: 100, initial: 5, unit: "GPa" },
  ],
  observations: [
    { id: "t1", split: "training" as const, features: { strain: 0.001, plasticStrain: 0 }, observed: 0.21 },
    { id: "t2", split: "training" as const, features: { strain: 0.002, plasticStrain: 0 }, observed: 0.42 },
    { id: "t3", split: "training" as const, features: { strain: 0, plasticStrain: 0.01 }, observed: 0.1 },
    { id: "t4", split: "training" as const, features: { strain: 0, plasticStrain: 0.02 }, observed: 0.2 },
    { id: "v1", split: "validation" as const, features: { strain: 0.001, plasticStrain: 0.01 }, observed: 0.31 },
    { id: "v2", split: "validation" as const, features: { strain: 0.002, plasticStrain: 0.02 }, observed: 0.62 },
  ],
};

describe("calibration with held-out validation", () => {
  it("recovers identifiable material parameters on training while reporting held-out validation residuals and correlations", () => {
    const report = evaluateCalibrationValidation(linearTraining);
    expect(report.version).toBe(1);
    expect(report.splits).toEqual({
      trainingCount: 4, validationCount: 2, validationExcludedFromFit: true,
      trainingObservationIds: ["t1", "t2", "t3", "t4"],
      validationObservationIds: ["v1", "v2"],
    });
    const e = report.parameters.find(param => param.name === "E");
    const h = report.parameters.find(param => param.name === "H");
    expect(e).toMatchObject({ feature: "strain", unit: "GPa", min: 1, max: 1000, activeBound: null, atLowerBound: false, atUpperBound: false });
    expect(h).toMatchObject({ feature: "plasticStrain", unit: "GPa", min: 1, max: 100, activeBound: null });
    expect(e?.fitted).toBeCloseTo(210, 6);
    expect(h?.fitted).toBeCloseTo(10, 6);
    expect(report.convergence.converged).toBe(true);
    expect(report.convergence.maxIterations).toBe(5000);
    expect(report.metrics.training).toMatchObject({ count: 4, weightSum: 4 });
    expect(report.metrics.training.rmse).toBeLessThan(1e-5);
    expect(report.metrics.validation).toMatchObject({ count: 2, weightSum: 2 });
    expect(report.metrics.validation.rmse).toBeLessThan(1e-5);
    expect(report.metrics.validation.rSquared).toBeCloseTo(1, 6);
    expect(report.residuals).toHaveLength(6);
    for (const row of report.residuals) {
      expect(row.absoluteResidual).toBeLessThan(1e-5);
      expect(row.weightedSquaredResidual).toBeLessThan(1e-10);
    }
    expect(report.residuals.find(row => row.id === "v1")).toMatchObject({
      split: "validation", observed: 0.31, weight: 1,
    });
    expect(report.identifiability).toMatchObject({
      identifiable: true, parameterCount: 2, activeParameterCount: 2,
      zeroColumns: [], rank: 2, conditionNumber: 1,
    });
    expect(report.identifiability.eigenvalues).toHaveLength(2);
    expect(report.identifiability.reason).toBeUndefined();
    expect(report.columnCorrelations).toHaveLength(1);
    expect(report.columnCorrelations[0]).toMatchObject({ a: "E", b: "H", available: true, strong: false });
    expect(Math.abs(report.columnCorrelations[0].correlation ?? 1)).toBeLessThan(1e-9);
    expect(report.parameterCorrelations.available).toBe(true);
    expect(report.parameterCorrelations.threshold).toBe(0.95);
    expect(report.parameterCorrelations.pairs).toHaveLength(1);
    expect(Math.abs(report.parameterCorrelations.pairs[0].correlation)).toBeLessThan(1e-9);
    expect(report.parameterCorrelations.strongPairs).toEqual([]);
    expect(report.approval).toEqual({
      presetChangeRequiresApproval: true, applied: false,
      note: "Calibration is read-only. Applying fitted parameter values to a material preset requires a separate reviewed/approved change.",
    });
    expect(report.findings.join(" ")).toMatch(/Calibration fitted 2 parameter\(s\) over 4 training observation\(s\) with 2 validation observation\(s\) held out:/);
    expect(report.findings.join(" ")).toMatch(/training RMSE .*validation RMSE /);
    expect(report.model.form).toBe("predicted = 0 + E * strain + H * plasticStrain");
    expect(report.formula).toMatch(/Validation rows are never used in fitting/);
    expect(report.assumptions.join(" ")).toMatch(/changing a material preset is a separate write requiring explicit user approval/);
    expect(report.exclusions.join(" ")).toMatch(/No finite-element solve/);
  });

  it("enforces bounds, leaves validation strictly out of the fit and handles weighted metrics and zero-variance validation R²", () => {
    const base = evaluateCalibrationValidation({
      parameters: [{ name: "E", feature: "strain", min: 1, max: 100, initial: 50 }],
      observations: [
        { id: "t1", split: "training", features: { strain: 0.001 }, observed: 0.2 },
        { id: "t2", split: "training", features: { strain: 0.002 }, observed: 0.4 },
        { id: "v1", split: "validation", features: { strain: 0.001 }, observed: 0.1 },
        { id: "v2", split: "validation", features: { strain: 0.002 }, observed: 0.2 },
      ],
    });
    expect(base.parameters[0]).toMatchObject({ fitted: 100, activeBound: "upper", atUpperBound: true, atLowerBound: false });
    expect(base.identifiability).toMatchObject({ identifiable: true, rank: 1, parameterCount: 1, conditionNumber: 1 });
    expect(base.parameterCorrelations).toEqual({ available: true, threshold: 0.95, pairs: [], strongPairs: [] });
    expect(base.findings.join(" ")).toMatch(/Parameter "E" is at its upper bound 100; the estimate is bound-limited\./);
    expect(base.metrics.training.rmse).toBeCloseTo(Math.sqrt(0.025), 8);
    expect(base.metrics.validation.rmse).toBe(0);

    const changedValidation = evaluateCalibrationValidation({
      parameters: [{ name: "E", feature: "strain", min: 1, max: 100, initial: 50 }],
      observations: [
        { id: "t1", split: "training", features: { strain: 0.001 }, observed: 0.2 },
        { id: "t2", split: "training", features: { strain: 0.002 }, observed: 0.4 },
        { id: "v1", split: "validation", features: { strain: 0.001 }, observed: 1.0 },
        { id: "v2", split: "validation", features: { strain: 0.002 }, observed: 2.0 },
      ],
    });
    expect(changedValidation.parameters[0].fitted).toBe(base.parameters[0].fitted);
    expect(changedValidation.metrics.training).toEqual(base.metrics.training);
    expect(changedValidation.objective).toEqual(base.objective);
    expect(changedValidation.metrics.validation.rmse).toBeCloseTo(Math.sqrt((0.9 ** 2 + 1.8 ** 2) / 2), 8);

    const weightedOptions = {
      parameters: [{ name: "K", feature: "x", min: 0, max: 100, initial: 1 }],
      observations: [
        { id: "t1", split: "training" as const, features: { x: 1 }, observed: 10, weight: 9 },
        { id: "t2", split: "training" as const, features: { x: 1 }, observed: 20, weight: 1 },
        { id: "v1", split: "validation" as const, features: { x: 1 }, observed: 11 },
      ],
    };
    const weighted = evaluateCalibrationValidation(weightedOptions);
    expect(weighted.parameters[0].fitted).toBeCloseTo(11, 9);
    expect(weighted.metrics.training).toMatchObject({ count: 2, weightSum: 10, weightedSse: 90 });
    expect(weighted.metrics.training.rmse).toBeCloseTo(3, 9);
    expect(weighted.metrics.training.mae).toBeCloseTo(5, 9);
    expect(weighted.metrics.training.maxAbsResidual).toBeCloseTo(9, 9);
    expect(weighted.metrics.training.rSquared).toBeCloseTo(0, 9);
    expect(weighted.metrics.validation).toMatchObject({ count: 1, rmse: 0, rSquared: null, rSquaredReason: "Weighted observed variance is zero; R² is undefined." });

    const offsetWeighted = evaluateCalibrationValidation({
      parameters: [{ name: "K", feature: "x", min: 0, max: 100, initial: 1 }],
      model: { offset: 5 },
      observations: [
        { id: "t1", split: "training", features: { x: 1 }, observed: 15 },
        { id: "t2", split: "training", features: { x: 2 }, observed: 25 },
        { id: "v1", split: "validation", features: { x: 1.5 }, observed: 20 },
      ],
    });
    expect(offsetWeighted.model.offset).toBe(5);
    expect(offsetWeighted.parameters[0].fitted).toBeCloseTo(10, 9);
    expect(offsetWeighted.metrics.validation.rmse).toBeLessThan(1e-9);

    const stopped = evaluateCalibrationValidation({ ...weightedOptions, maxIterations: 1, tolerance: 1e-30 });
    expect(stopped.convergence.converged).toBe(false);
    expect(stopped.findings.join(" ")).toMatch(/Coordinate descent did not converge within 1 iteration\(s\)/);
  });

  it("exposes non-identifiability for indistinguishable parameters and zero feature columns", () => {
    const report = evaluateCalibrationValidation({
      parameters: [
        { name: "E1", feature: "strain", min: 1, max: 1000, initial: 10 },
        { name: "E2", feature: "strain", min: 1, max: 1000, initial: 20 },
      ],
      observations: [
        { id: "t1", split: "training", features: { strain: 0.001 }, observed: 0.1 },
        { id: "t2", split: "training", features: { strain: 0.002 }, observed: 0.2 },
        { id: "v1", split: "validation", features: { strain: 0.001 }, observed: 0.1 },
      ],
    });
    expect(report.identifiability).toMatchObject({
      identifiable: false, parameterCount: 2, activeParameterCount: 2, zeroColumns: [], rank: 1, conditionNumber: null,
    });
    expect(report.identifiability.reason).toBe("Training design is rank-deficient (rank 1 of 2 parameters); parameters are not uniquely identifiable from these observations.");
    expect(report.columnCorrelations).toEqual([
      { a: "E1", b: "E2", correlation: 1, available: true, strong: true },
    ]);
    expect(report.parameterCorrelations).toEqual({
      available: false, threshold: 0.95, pairs: [], strongPairs: [],
      reason: "Training design is rank-deficient (rank 1 of 2 parameters); parameter estimates are not uniquely identifiable.",
    });
    for (const param of report.parameters) {
      expect(param.fitted).toBeGreaterThanOrEqual(param.min);
      expect(param.fitted).toBeLessThanOrEqual(param.max);
    }
    expect(report.findings.join(" ")).toMatch(/Non-identifiability exposed: Training design is rank-deficient/);
    expect(report.findings).toContain("Strong training column correlation (|r| ≥ 0.95): E1/E2 = 1; the observations may not separate these parameters.");
    expect(report.findings.join(" ")).toContain("Parameter correlation unavailable: Training design is rank-deficient (rank 1 of 2 parameters); parameter estimates are not uniquely identifiable.");

    const zeroColumn = evaluateCalibrationValidation({
      parameters: [
        { name: "A", feature: "x", min: 1, max: 10, initial: 5 },
        { name: "B", feature: "unused", min: 1, max: 20, initial: 7 },
      ],
      observations: [
        { id: "t1", split: "training", features: { x: 1, unused: 0 }, observed: 2 },
        { id: "t2", split: "training", features: { x: 2, unused: 0 }, observed: 4 },
        { id: "v1", split: "validation", features: { x: 1, unused: 0 }, observed: 2 },
      ],
    });
    expect(zeroColumn.parameters.find(param => param.name === "A")?.fitted).toBeCloseTo(2, 9);
    expect(zeroColumn.parameters.find(param => param.name === "B")?.fitted).toBe(7);
    expect(zeroColumn.identifiability).toMatchObject({ identifiable: false, zeroColumns: ["B"], rank: 1 });
    expect(zeroColumn.identifiability.reason).toContain("zero feature column(s): B");
    expect(zeroColumn.columnCorrelations[0]).toMatchObject({
      a: "A", b: "B", correlation: null, available: false, strong: false,
      reason: 'At least one of "A" or "B" has a zero feature column in training observations.',
    });
    expect(zeroColumn.findings.join(" ")).toContain("Non-identifiability exposed: Training design is rank-deficient (rank 1 of 2 parameters; zero feature column(s): B); parameters are not uniquely identifiable from these observations.");
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: CalibrationOptions = linearTraining;
    expect(() => evaluateCalibrationValidation(null as never)).toThrow(/must be an object/);
    expect(() => evaluateCalibrationValidation({ ...valid, rankTolerance: -1 })).toThrow(/rankTolerance/);
    expect(() => evaluateCalibrationValidation({ ...valid, correlationThreshold: 0 })).toThrow(/correlationThreshold/);
    expect(() => evaluateCalibrationValidation({ ...valid, correlationThreshold: 1.1 })).toThrow(/correlationThreshold/);
    expect(() => evaluateCalibrationValidation({ ...valid, maxIterations: 0 })).toThrow(/maxIterations/);
    expect(() => evaluateCalibrationValidation({ ...valid, maxIterations: 1.5 })).toThrow(/maxIterations/);
    expect(() => evaluateCalibrationValidation({ ...valid, tolerance: 0 })).toThrow(/tolerance/);
    expect(() => evaluateCalibrationValidation({ ...valid, model: null as never })).toThrow(/model must be an object/);
    expect(() => evaluateCalibrationValidation({ ...valid, model: { offset: Number.NaN } })).toThrow(/offset/);
    expect(() => evaluateCalibrationValidation({ ...valid, parameters: [] })).toThrow(/at least one parameter/);
    expect(() => evaluateCalibrationValidation({ ...valid, parameters: [valid.parameters[0], valid.parameters[0]] })).toThrow(/Duplicate parameter name/);
    expect(() => evaluateCalibrationValidation({ ...valid, parameters: [{ name: "", min: 1, max: 2 }] })).toThrow(/name/);
    expect(() => evaluateCalibrationValidation({ ...valid, parameters: [{ name: "E", feature: "", min: 1, max: 2 }] })).toThrow(/feature/);
    expect(() => evaluateCalibrationValidation({ ...valid, parameters: [{ name: "E", min: 2, max: 1 }] })).toThrow(/min < max/);
    expect(() => evaluateCalibrationValidation({ ...valid, parameters: [{ name: "E", min: 1, max: 2, initial: 3 }] })).toThrow(/initial must be finite and within/);
    expect(() => evaluateCalibrationValidation({ ...valid, parameters: [{ name: "E", min: 1, max: 2, unit: "" }] })).toThrow(/unit/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: [] })).toThrow(/at least one entry/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: null as never })).toThrow(/must be an array/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: [{ id: "x", split: "training", features: { strain: 1, plasticStrain: 0 }, observed: 1 }, { id: "x", split: "validation", features: { strain: 1, plasticStrain: 0 }, observed: 1 }] })).toThrow(/Duplicate observation id/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: [{ split: "holdout" as never, features: { strain: 1, plasticStrain: 0 }, observed: 1 }] })).toThrow(/split must be/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: [{ split: "training", features: {}, observed: 1 }] })).toThrow(/at least one feature/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: [{ split: "training", features: { strain: 1 }, observed: 1 }] })).toThrow(/missing "plasticStrain"/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: [{ split: "training", features: { strain: 1 }, observed: 1, weight: 1 }] })).toThrow(/missing "plasticStrain"/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: [{ split: "training", features: { strain: Number.NaN, plasticStrain: 0 }, observed: 1 }] })).toThrow(/finite number/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: [{ split: "training", features: { strain: 1, plasticStrain: 0 }, observed: Number.NaN }] })).toThrow(/observed must be a finite/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: [{ split: "training", features: { strain: 1, plasticStrain: 0 }, observed: 1, weight: 0 }] })).toThrow(/weight must be a positive/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: valid.observations.filter(o => o.split === "validation") })).toThrow(/at least one training row/);
    expect(() => evaluateCalibrationValidation({ ...valid, observations: valid.observations.filter(o => o.split === "training") })).toThrow(/at least one validation row/);

    const tool = calibrationValidationTool();
    expect(tool.name).toBe("app__run_calibration_validation");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { parameters: Array<{ name: string; fitted: number }> };
    expect(output.parameters.find(p => p.name === "E")?.fitted).toBeCloseTo(210, 6);
  });
});
