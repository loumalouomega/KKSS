import { describe, expect, it } from "vitest";
import {
  evaluateParticleValidation,
  particleValidationTool,
  type ParticleValidationOptions,
} from "../app/main/services/workflows/particleValidation";

const demPass = {
  particleMass: 2,
  gravity: 10,
  dropHeight: 1,
  restitutionCoefficient: 0.5,
  frames: [
    { time: 0, height: 1, velocity: 0, kineticEnergy: 0, potentialEnergy: 20, dissipatedEnergy: 0, particleCount: 10, wallImpulse: 0 },
    { time: 1, height: 0.5, velocity: -Math.sqrt(10), kineticEnergy: 10, potentialEnergy: 10, dissipatedEnergy: 0, particleCount: 10, wallImpulse: 0 },
    { time: 2, height: 0, velocity: -Math.sqrt(20), kineticEnergy: 20, potentialEnergy: 0, dissipatedEnergy: 0, particleCount: 10, wallImpulse: 20 },
    { time: 3, height: 0.25, velocity: 0, kineticEnergy: 0, potentialEnergy: 5, dissipatedEnergy: 15, particleCount: 10, wallImpulse: 20 },
  ],
};

const mpmPass = {
  referenceNormalizedRunout: 1.95,
  resolutions: [
    {
      id: "coarse",
      meshSize: 0.1,
      initialColumnHeight: 1,
      runout: 1.6,
      frames: [
        { time: 0, kineticEnergy: 0, potentialEnergy: 10, materialPointMass: 0.01, particleCount: 1000, wallImpulse: 0 },
        { time: 1, kineticEnergy: 4, potentialEnergy: 6, materialPointMass: 0.01, particleCount: 1000, wallImpulse: 2 },
      ],
    },
    {
      id: "mid",
      meshSize: 0.05,
      initialColumnHeight: 1,
      runout: 1.8,
      frames: [
        { time: 0, kineticEnergy: 0, potentialEnergy: 10, materialPointMass: 0.01, particleCount: 1000, wallImpulse: 0 },
        { time: 1, kineticEnergy: 5, potentialEnergy: 5, materialPointMass: 0.01, particleCount: 1000, wallImpulse: 2 },
      ],
    },
    {
      id: "fine",
      meshSize: 0.025,
      initialColumnHeight: 1,
      runout: 1.9,
      frames: [
        { time: 0, kineticEnergy: 0, potentialEnergy: 10, materialPointMass: 0.01, particleCount: 1000, wallImpulse: 0 },
        { time: 1, kineticEnergy: 5, potentialEnergy: 4, dissipatedEnergy: 1, materialPointMass: 0.01, particleCount: 1000, wallImpulse: 2 },
      ],
    },
  ],
};

describe("particle and large-deformation validation", () => {
  it("validates DEM rebound/energy/mass/loss/impulses and MPM mass/runout convergence/reference", () => {
    const options: ParticleValidationOptions = {
      dem: demPass,
      mpm: mpmPass,
      tolerances: { restitutionPercent: 2, energyPercent: 1, massPercent: 0.5, particleLossPercent: 0, runoutDifferencePercent: 15 },
    };
    const report = evaluateParticleValidation(options);
    expect(report.version).toBe(1);
    expect(report.tolerances).toEqual({
      restitutionPercent: 2, energyPercent: 1, massPercent: 0.5, particleLossPercent: 0, runoutDifferencePercent: 15,
    });

    const dem = report.dem;
    expect(dem.available).toBe(true);
    expect(dem).toMatchObject({
      particleMass: 2, gravity: 10, dropHeight: 1, restitutionCoefficient: 0.5,
      predictedReboundHeight: 0.25, observedReboundHeight: 0.25,
      observedRestitutionCoefficient: 0.5, reboundHeightDifference: 0,
      reboundHeightDifferencePercent: 0, restitutionWithinTolerance: true,
      impactIndex: 2, impactTime: 2,
    });
    expect(dem.restitutionReason).toBeUndefined();
    expect(dem.frames).toHaveLength(4);
    for (const frame of dem.frames ?? []) {
      expect(frame.withinEnergyTolerance).toBe(true);
      expect(frame.particleCount).toBe(10);
    }
    expect(dem.frames?.[0]).toMatchObject({ time: 0, height: 1, velocity: 0, kineticEnergy: 0, potentialEnergy: 20, dissipatedEnergy: 0, totalEnergy: 20, energyBalanceResidual: 0, energyBalanceResidualPercent: 0 });
    expect(dem.frames?.[1]).toMatchObject({ time: 1, height: 0.5, kineticEnergy: 10, potentialEnergy: 10, totalEnergy: 20, energyBalanceResidual: 0, energyBalanceResidualPercent: 0 });
    expect(dem.frames?.[2]).toMatchObject({ time: 2, height: 0, kineticEnergy: 20, potentialEnergy: 0, totalEnergy: 20, energyBalanceResidual: 0 });
    expect(dem.frames?.[3]).toMatchObject({ time: 3, height: 0.25, kineticEnergy: 0, potentialEnergy: 5, dissipatedEnergy: 15, totalEnergy: 5, energyBalanceResidual: 0, energyBalanceResidualPercent: 0 });
    expect(dem.energyBalance).toEqual({
      initialTotalEnergy: 20, maxResidual: 0, maxResidualPercent: 0, withinTolerance: true, dissipationSupplied: true,
    });
    expect(dem.particleLoss).toEqual({
      available: true, initialCount: 10, finalCount: 10, minimumCount: 10, lostCount: 0, lostFractionPercent: 0, withinTolerance: true,
    });
    expect(dem.wallImpulse).toEqual({
      available: true, partial: false, history: [
        { time: 0, wallImpulse: 0 }, { time: 1, wallImpulse: 0 },
        { time: 2, wallImpulse: 20 }, { time: 3, wallImpulse: 20 },
      ],
      initial: 0, final: 20, totalChange: 20,
    });
    expect(dem.methodAssumptions?.join(" ")).toMatch(/DEM drop\/rebound is a single-particle drop/);
    expect(dem.findings).toContain("DEM rebound: dropHeight = 1 m, particleMass = 2 kg, gravity = 10 m/s², declared restitution e = 0.5; predicted rebound height = 0.25 m, observed rebound height = 0.25 m, observed restitution = 0.5.");
    expect(dem.findings).toContain("DEM restitution comparison passed: rebound height 0.25 m is within 2% of predicted 0.25 m (difference 0 m, 0%).");
    expect(dem.findings).toContain("DEM energy balance within tolerance 1%: max residual 0 (0%).");
    expect(dem.findings).toContain("DEM particle loss: initial 10, minimum 10, final 10, lost 0 (0%).");
    expect(dem.findings).toContain("DEM wall impulse tracked across 4 frame(s): initial 0, final 20, change 20.");

    const mpm = report.mpm;
    expect(mpm.available).toBe(true);
    expect(mpm.resolutions).toHaveLength(3);
    expect(mpm.resolutions?.map(row => row.id)).toEqual(["coarse", "mid", "fine"]);
    const coarse = mpm.resolutions?.[0] as NonNullable<typeof mpm.resolutions>[number];
    const micro = mpm.resolutions?.[2] as NonNullable<typeof mpm.resolutions>[number];
    expect(coarse).toMatchObject({
      meshSize: 0.1, initialColumnHeight: 1, runout: 1.6, normalizedRunout: 1.6,
    });
    expect(coarse.energyBalance).toEqual({
      initialTotalEnergy: 10, maxResidual: 0, maxResidualPercent: 0, withinTolerance: true, dissipationSupplied: false,
    });
    expect(coarse.massBalance).toEqual({
      available: true, initialTotalMass: 10, finalTotalMass: 10, minTotalMass: 10, maxTotalMass: 10,
      maxDriftPercent: 0, conserved: true, frames: [
        { time: 0, materialPointMass: 0.01, particleCount: 1000, totalMass: 10, driftPercent: 0 },
        { time: 1, materialPointMass: 0.01, particleCount: 1000, totalMass: 10, driftPercent: 0 },
      ],
    });
    expect(coarse.particleLoss).toEqual({
      available: true, initialCount: 1000, finalCount: 1000, minimumCount: 1000, lostCount: 0, lostFractionPercent: 0, withinTolerance: true,
    });
    expect(coarse.wallImpulse).toEqual({
      available: true, partial: false, history: [{ time: 0, wallImpulse: 0 }, { time: 1, wallImpulse: 2 }],
      initial: 0, final: 2, totalChange: 2,
    });
    expect(coarse.findings).toContain("MPM resolution coarse (meshSize 0.1): initialColumnHeight 1, runout 1.6, normalized runout 1.6.");
    expect(micro.frames[1]).toMatchObject({ time: 1, kineticEnergy: 5, potentialEnergy: 4, dissipatedEnergy: 1, totalEnergy: 9, energyBalanceResidual: 0, withinEnergyTolerance: true });
    expect(micro.energyBalance).toMatchObject({ withinTolerance: true, dissipationSupplied: true, maxResidual: 0 });
    expect(mpm.successiveComparisons).toEqual([
      {
        fromResolutionId: "coarse", toResolutionId: "mid", fromMeshSize: 0.1, toMeshSize: 0.05,
        fromNormalizedRunout: 1.6, toNormalizedRunout: 1.8, difference: 0.2,
        relativeChangePercent: 11.1111111111, withinTolerance: true,
      },
      {
        fromResolutionId: "mid", toResolutionId: "fine", fromMeshSize: 0.05, toMeshSize: 0.025,
        fromNormalizedRunout: 1.8, toNormalizedRunout: 1.9, difference: 0.1,
        relativeChangePercent: 5.26315789474, withinTolerance: true,
      },
    ]);
    expect(mpm.convergence).toEqual({
      assessable: true, converged: true, finestResolutionId: "fine", finestMeshSize: 0.025,
      finestNormalizedRunout: 1.9, maxAbsoluteChangePercent: 11.1111111111, tolerancePercent: 15,
    });
    expect(mpm.referenceComparison).toEqual({
      available: true, referenceNormalizedRunout: 1.95,
      rows: [
        { resolutionId: "coarse", meshSize: 0.1, normalizedRunout: 1.6, relativeErrorPercent: -17.9487179487, withinTolerance: false },
        { resolutionId: "mid", meshSize: 0.05, normalizedRunout: 1.8, relativeErrorPercent: -7.69230769231, withinTolerance: true },
        { resolutionId: "fine", meshSize: 0.025, normalizedRunout: 1.9, relativeErrorPercent: -2.5641025641, withinTolerance: true },
      ],
      finestResolutionId: "fine", finestNormalizedRunout: 1.9,
      finestRelativeErrorPercent: -2.5641025641, finestWithinTolerance: true,
    });
    expect(mpm.findings).toContain("MPM normalized runout coarse → mid (meshSize 0.1 → 0.05) changed by 11.1111111111% (0.2) within tolerance 15%.");
    expect(mpm.findings).toContain("MPM normalized runout mid → fine (meshSize 0.05 → 0.025) changed by 5.26315789474% (0.1) within tolerance 15%.");
    expect(mpm.findings).toContain("MPM runout convergence: 3 resolution(s), finest fine normalized runout 1.9; converged = true.");
    expect(mpm.findings).toContain("MPM coarse normalized runout 1.6 vs reference 1.95: -17.9487179487% outside tolerance 15%.");
    expect(mpm.methodAssumptions?.join(" ")).toMatch(/MPM column-collapse histories are explicit resolution records/);
    expect(report.findings).toContain("DEM rebound: dropHeight = 1 m, particleMass = 2 kg, gravity = 10 m/s², declared restitution e = 0.5; predicted rebound height = 0.25 m, observed rebound height = 0.25 m, observed restitution = 0.5.");
    expect(report.formula).toMatch(/predicted rebound height h_pred = e_declared² × dropHeight/);
    expect(report.assumptions.join(" ")).toMatch(/DEM drop\/rebound is a single-particle drop/);
    expect(report.assumptions.join(" ")).toMatch(/MPM column-collapse histories are explicit resolution records/);
    expect(report.exclusions.join(" ")).toMatch(/No DEM contact law, collision detection, MPM constitutive model/);
  });

  it("reports DEM restitution/energy failures, unresolved losses and unavailable/partial wall impulses", () => {
    const failed = evaluateParticleValidation({
      dem: {
        particleMass: 1,
        gravity: 10,
        dropHeight: 1,
        restitutionCoefficient: 0.5,
        frames: [
          { time: 0, height: 1, velocity: 0, particleCount: 10 },
          { time: 1, height: 0, velocity: -Math.sqrt(20) },
          { time: 2, height: 0.16, velocity: 0, particleCount: 8 },
        ],
      },
    });
    expect(failed.mpm).toEqual({
      available: false, reason: "No MPM column-collapse case was supplied; mass, runout and particle-loss checks are unavailable.",
    });
    const dem = failed.dem;
    expect(dem).toMatchObject({
      observedReboundHeight: 0.16, observedRestitutionCoefficient: 0.4,
      reboundHeightDifference: -0.09, reboundHeightDifferencePercent: -36,
      restitutionWithinTolerance: false,
      restitutionReason: "Observed rebound height 0.16 differs from predicted 0.25 by -36% (tolerance 2%).",
      impactIndex: 1, impactTime: 1,
    });
    expect(dem.energyBalance).toMatchObject({
      initialTotalEnergy: 10, withinTolerance: false, dissipationSupplied: false, maxResidualPercent: 84,
      reason: "Maximum energy-balance residual 84% exceeds tolerance 1%.",
    });
    expect(dem.energyBalance?.maxResidual).toBeCloseTo(8.4, 10);
    expect(dem.findings).toContain("DEM restitution comparison failed: Observed rebound height 0.16 differs from predicted 0.25 by -36% (tolerance 2%).");
    expect(dem.findings?.join(" ")).toMatch(/dissipatedEnergy was not supplied, so unresolved collision dissipation or particle loss may explain the gap/);
    expect(dem.particleLoss).toEqual({
      available: false, initialCount: 10, finalCount: 8, minimumCount: 8, lostCount: 2, lostFractionPercent: 20,
      withinTolerance: null, reason: "particleCount is missing on 1 frame(s); particle loss is unresolved.",
    });
    expect(dem.findings).toContain("DEM particle loss unresolved: particleCount is missing on 1 frame(s); particle loss is unresolved.");
    expect(failed.findings).toContain("DEM loss accounting is unresolved: particleCount is missing on 1 frame(s); particle loss is unresolved.");
    expect(dem.wallImpulse).toEqual({
      available: false, partial: false, history: [], initial: null, final: null, totalChange: null,
      reason: "No wallImpulse values were supplied for the DEM frames; wall impulse tracking is unavailable.",
    });

    const noRebound = evaluateParticleValidation({
      dem: {
        particleMass: 1,
        gravity: 10,
        dropHeight: 1,
        restitutionCoefficient: 0.4,
        frames: [
          { time: 0, height: 1, velocity: 0, particleCount: 5, wallImpulse: 1 },
          { time: 1, height: 0, velocity: 0, dissipatedEnergy: 10, particleCount: 5 },
        ],
      },
    });
    expect(noRebound.dem).toMatchObject({
      predictedReboundHeight: 0.16, observedReboundHeight: null, observedRestitutionCoefficient: null,
      reboundHeightDifference: null, reboundHeightDifferencePercent: null, restitutionWithinTolerance: null,
      restitutionReason: "No frame after impact; rebound height and restitution comparison are unavailable.",
      impactIndex: 1, impactTime: 1,
    });
    expect(noRebound.dem.findings).toContain("DEM restitution comparison unavailable: No frame after impact; rebound height and restitution comparison are unavailable.");
    expect(noRebound.dem.energyBalance).toMatchObject({ withinTolerance: true, dissipationSupplied: true, maxResidual: 0 });
    expect(noRebound.dem.wallImpulse).toEqual({
      available: true, partial: true, history: [{ time: 0, wallImpulse: 1 }], initial: 1, final: 1, totalChange: 0,
      reason: "wallImpulse is missing on 1 frame(s); tracking covers supplied frames only.",
    });
    expect(noRebound.dem.findings).toContain("DEM wall impulse tracking is partial: wallImpulse is missing on 1 frame(s); tracking covers supplied frames only.");

    const zeroRestitution = evaluateParticleValidation({
      dem: {
        particleMass: 1,
        gravity: 10,
        dropHeight: 1,
        restitutionCoefficient: 0,
        frames: [
          { time: 0, height: 1, velocity: 0, particleCount: 1 },
          { time: 1, height: 0, velocity: 0, particleCount: 1 },
          { time: 2, height: 0, velocity: 0, particleCount: 1 },
        ],
      },
    });
    expect(zeroRestitution.dem.restitutionReason).toBeUndefined();
    expect(zeroRestitution.dem.restitutionWithinTolerance).toBe(true);
    expect(zeroRestitution.dem.reboundHeightDifferencePercent).toBeNull();
    expect(zeroRestitution.dem.restitutionReason).toBeUndefined();
    expect(zeroRestitution.dem.findings?.join(" ")).toMatch(/within 2% of predicted 0 m \(difference 0 m\)/);
  });

  it("reports MPM mass/particle-loss drift, unresolved material-point mass, partial impulses and near-zero/failing runout comparisons", () => {
    const failed = evaluateParticleValidation({
      mpm: {
        referenceNormalizedRunout: 0.8,
        resolutions: [
          {
            id: "r1",
            meshSize: 0.2,
            initialColumnHeight: 1,
            runout: 0,
            frames: [
              { time: 0, kineticEnergy: 0, potentialEnergy: 10, materialPointMass: 0.01, particleCount: 10, wallImpulse: 1 },
              { time: 1, kineticEnergy: 0, potentialEnergy: 10, materialPointMass: 0.01, particleCount: 8, wallImpulse: 3 },
            ],
          },
          {
            id: "r2",
            meshSize: 0.1,
            initialColumnHeight: 1,
            runout: 0,
            frames: [
              { time: 0, kineticEnergy: 0, potentialEnergy: 10, materialPointMass: 0.01, particleCount: 10, wallImpulse: 0 },
              { time: 1, kineticEnergy: 0, potentialEnergy: 10, materialPointMass: 0.01, particleCount: 10 },
            ],
          },
        ],
      },
    });
    expect(failed.dem).toEqual({
      available: false, reason: "No DEM rebound case was supplied; restitution and particle-loss checks are unavailable.",
    });
    const mpm = failed.mpm;
    expect(mpm.resolutions?.[0].massBalance).toMatchObject({
      available: true, initialTotalMass: 0.1, finalTotalMass: 0.08,
      minTotalMass: 0.08, maxTotalMass: 0.1, maxDriftPercent: 20, conserved: false,
    });
    expect(mpm.resolutions?.[0].massBalance.frames[1]).toEqual({
      time: 1, materialPointMass: 0.01, particleCount: 8, totalMass: 0.08, driftPercent: 20,
    });
    expect(mpm.resolutions?.[0].findings?.join(" ")).toMatch(/material-point mass: initial 0\.1, minimum 0\.08, maximum 0\.1, final 0\.08; max drift 20% exceeds tolerance 1%\./);
    expect(mpm.resolutions?.[0].particleLoss).toEqual({
      available: true, initialCount: 10, finalCount: 8, minimumCount: 8, lostCount: 2,
      lostFractionPercent: 20, withinTolerance: false,
    });
    expect(mpm.resolutions?.[0].findings?.join(" ")).toMatch(/particle loss: initial 10, minimum 8, final 8, lost 2 \(20%\) exceeds particle-loss tolerance 0%\./);
    expect(mpm.resolutions?.[0].wallImpulse).toEqual({
      available: true, partial: false, history: [{ time: 0, wallImpulse: 1 }, { time: 1, wallImpulse: 3 }],
      initial: 1, final: 3, totalChange: 2,
    });
    expect(mpm.resolutions?.[1].wallImpulse).toEqual({
      available: true, partial: true, history: [{ time: 0, wallImpulse: 0 }], initial: 0, final: 0, totalChange: 0,
      reason: "wallImpulse is missing on 1 frame(s); tracking covers supplied frames only.",
    });
    expect(mpm.resolutions?.[1].findings?.join(" ")).toMatch(/MPM r2 wall impulse tracking is partial: wallImpulse is missing on 1 frame\(s\); tracking covers supplied frames only\./);
    expect(mpm.successiveComparisons).toEqual([
      {
        fromResolutionId: "r1", toResolutionId: "r2", fromMeshSize: 0.2, toMeshSize: 0.1,
        fromNormalizedRunout: 0, toNormalizedRunout: 0, difference: 0,
        relativeChangePercent: null, withinTolerance: false,
        reason: "Both normalized runouts are near zero; relative change is undefined.",
      },
    ]);
    expect(mpm.findings?.join(" ")).toMatch(/MPM normalized runout r1 → r2 \(meshSize 0\.2 → 0\.1\) changed by n\/a \(0\): Both normalized runouts are near zero; relative change is undefined\./);
    expect(mpm.convergence).toEqual({
      assessable: true, converged: false, reason: "Normalized-runout change exceeds tolerance 5% between successive resolutions.",
      finestResolutionId: "r2", finestMeshSize: 0.1, finestNormalizedRunout: 0,
      maxAbsoluteChangePercent: null, tolerancePercent: 5,
    });
    expect(mpm.findings).toContain("MPM runout convergence: Normalized-runout change exceeds tolerance 5% between successive resolutions.");
    expect(mpm.referenceComparison).toEqual({
      available: true, referenceNormalizedRunout: 0.8,
      rows: [
        { resolutionId: "r1", meshSize: 0.2, normalizedRunout: 0, relativeErrorPercent: -100, withinTolerance: false },
        { resolutionId: "r2", meshSize: 0.1, normalizedRunout: 0, relativeErrorPercent: -100, withinTolerance: false },
      ],
      finestResolutionId: "r2", finestNormalizedRunout: 0,
      finestRelativeErrorPercent: -100, finestWithinTolerance: false,
    });
    expect(mpm.findings).toContain("MPM r2 normalized runout 0 vs reference 0.8: -100% outside tolerance 5%.");

    const unresolved = evaluateParticleValidation({
      mpm: {
        resolutions: [
          {
            id: "only",
            meshSize: 0.3,
            initialColumnHeight: 2,
            runout: 1,
            frames: [
              { time: 0, kineticEnergy: 0, potentialEnergy: 10, materialPointMass: 0.01, particleCount: 10 },
              { time: 1, kineticEnergy: 0, potentialEnergy: 5, particleCount: 8 },
            ],
          },
        ],
      },
    });
    expect(unresolved.mpm.convergence).toEqual({
      assessable: false, reason: "At least two resolutions are required to assess normalized-runout convergence.",
      converged: false, finestResolutionId: "only", finestMeshSize: 0.3, finestNormalizedRunout: 0.5,
      maxAbsoluteChangePercent: null, tolerancePercent: 5,
    });
    expect(unresolved.mpm.findings).toContain("MPM runout convergence: At least two resolutions are required to assess normalized-runout convergence.");
    expect(unresolved.mpm.referenceComparison).toEqual({
      available: false, reason: "No referenceNormalizedRunout was supplied; reference runout comparison is unavailable.",
      referenceNormalizedRunout: null,
      rows: [{ resolutionId: "only", meshSize: 0.3, normalizedRunout: 0.5, relativeErrorPercent: null, withinTolerance: null }],
      finestResolutionId: "only", finestNormalizedRunout: 0.5, finestRelativeErrorPercent: null, finestWithinTolerance: null,
    });
    expect(unresolved.mpm.findings).toContain("No referenceNormalizedRunout was supplied; reference runout comparison is unavailable.");
    const only = unresolved.mpm.resolutions?.[0];
    expect(only?.massBalance).toEqual({
      available: false, reason: "materialPointMass missing on 1 frame(s); material-point mass conservation is unresolved.",
      initialTotalMass: null, finalTotalMass: null, minTotalMass: null, maxTotalMass: null,
      maxDriftPercent: null, conserved: null, frames: [],
    });
    expect(only?.findings).toContain("MPM only material-point mass unresolved: materialPointMass missing on 1 frame(s); material-point mass conservation is unresolved.");
    expect(only?.energyBalance).toMatchObject({ withinTolerance: false, dissipationSupplied: false, maxResidualPercent: 50 });
    expect(only?.findings?.join(" ")).toMatch(/MPM only energy balance residual 5 \(50%\) exceeds tolerance 1%; dissipatedEnergy was not supplied, so unresolved dissipation or particle loss may explain the gap\./);
    expect(only?.particleLoss).toEqual({
      available: true, initialCount: 10, finalCount: 8, minimumCount: 8, lostCount: 2,
      lostFractionPercent: 20, withinTolerance: false,
    });
    expect(only?.wallImpulse).toEqual({
      available: false, partial: false, history: [], initial: null, final: null, totalChange: null,
      reason: "No wallImpulse values were supplied for the MPM frames; wall impulse tracking is unavailable.",
    });
  });

  it("validates inputs and exposes the read-class tool", async () => {
    expect(() => evaluateParticleValidation(null as never)).toThrow(/must be an object/);
    expect(() => evaluateParticleValidation({})).toThrow(/At least one of dem or mpm/);
    expect(() => evaluateParticleValidation({ dem: demPass, tolerances: [] as never })).toThrow(/tolerances must be an object/);
    for (const key of ["restitutionPercent", "energyPercent", "massPercent", "particleLossPercent", "runoutDifferencePercent"] as const) {
      expect(() => evaluateParticleValidation({ dem: demPass, tolerances: { [key]: -1 } as never })).toThrow(new RegExp(`tolerances\\.${key}`));
    }
    expect(() => evaluateParticleValidation({ dem: null as never })).toThrow(/dem must be an object/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, particleMass: 0 } })).toThrow(/particleMass must be a positive/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, gravity: 0 } })).toThrow(/gravity must be a positive/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, dropHeight: 0 } })).toThrow(/dropHeight must be a positive/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, restitutionCoefficient: 1.1 } })).toThrow(/restitutionCoefficient must satisfy/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, frames: [demPass.frames[0]] } })).toThrow(/at least two frames/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, frames: [{ ...demPass.frames[0], time: 1 }, { ...demPass.frames[1], time: 1 }] } })).toThrow(/strictly increasing/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, frames: [{ ...demPass.frames[0], kineticEnergy: Number.NaN }, demPass.frames[1]] } })).toThrow(/kineticEnergy must be a finite number/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, frames: [{ ...demPass.frames[0], potentialEnergy: Number.NaN }, demPass.frames[1]] } })).toThrow(/potentialEnergy must be a finite number/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, frames: [{ ...demPass.frames[0], dissipatedEnergy: -1 }, demPass.frames[1]] } })).toThrow(/dissipatedEnergy must be a non-negative/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, frames: [{ ...demPass.frames[0], particleCount: 1.5 }, demPass.frames[1]] } })).toThrow(/particleCount must be a non-negative integer/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, frames: [{ ...demPass.frames[0], wallImpulse: Number.NaN }, demPass.frames[1]] } })).toThrow(/wallImpulse must be a finite number/);
    expect(() => evaluateParticleValidation({ dem: { ...demPass, frames: [{ ...demPass.frames[0], height: "x" as never }, demPass.frames[1]] } })).toThrow(/height must be a finite number/);

    expect(() => evaluateParticleValidation({ mpm: null as never })).toThrow(/mpm must be an object/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [] } })).toThrow(/at least one resolution/);
    expect(() => evaluateParticleValidation({ mpm: { referenceNormalizedRunout: 0, resolutions: mpmPass.resolutions } })).toThrow(/referenceNormalizedRunout must be a positive/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], meshSize: 0 }] } })).toThrow(/meshSize must be a positive/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [mpmPass.resolutions[0], { ...mpmPass.resolutions[1], meshSize: 0.1 }] } })).toThrow(/repeats meshSize/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [mpmPass.resolutions[0], { ...mpmPass.resolutions[1], id: "coarse" }] } })).toThrow(/Duplicate mpm resolution id/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], initialColumnHeight: 0 }] } })).toThrow(/initialColumnHeight must be a positive/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], runout: -1 }] } })).toThrow(/runout must be a non-negative/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], frames: [mpmPass.resolutions[0].frames[0]] }] } })).toThrow(/at least two frames/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], frames: [{ ...mpmPass.resolutions[0].frames[0], time: 1 }, mpmPass.resolutions[0].frames[1]] }] } })).toThrow(/strictly increasing/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], frames: [{ ...mpmPass.resolutions[0].frames[0], kineticEnergy: -1 }, mpmPass.resolutions[0].frames[1]] }] } })).toThrow(/kineticEnergy must be a non-negative/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], frames: [{ ...mpmPass.resolutions[0].frames[0], potentialEnergy: Number.NaN }, mpmPass.resolutions[0].frames[1]] }] } })).toThrow(/potentialEnergy must be a finite number/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], frames: [{ ...mpmPass.resolutions[0].frames[0], dissipatedEnergy: -1 }, mpmPass.resolutions[0].frames[1]] }] } })).toThrow(/dissipatedEnergy must be a non-negative/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], frames: [{ ...mpmPass.resolutions[0].frames[0], materialPointMass: 0 }, mpmPass.resolutions[0].frames[1]] }] } })).toThrow(/materialPointMass must be a positive/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], frames: [{ ...mpmPass.resolutions[0].frames[0], particleCount: 1.2 }, mpmPass.resolutions[0].frames[1]] }] } })).toThrow(/particleCount must be a non-negative integer/);
    expect(() => evaluateParticleValidation({ mpm: { resolutions: [{ ...mpmPass.resolutions[0], frames: [{ ...mpmPass.resolutions[0].frames[0], wallImpulse: Number.NaN }, mpmPass.resolutions[0].frames[1]] }] } })).toThrow(/wallImpulse must be a finite number/);

    const tool = particleValidationTool();
    expect(tool.name).toBe("app__run_particle_validation");
    const valid: ParticleValidationOptions = {
      tolerances: { restitutionPercent: 2, energyPercent: 1, massPercent: 0.5, particleLossPercent: 0, runoutDifferencePercent: 15 },
      dem: demPass, mpm: mpmPass,
    };
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { dem: { available: boolean }; mpm: { available: boolean } };
    expect(output.dem.available).toBe(true);
    expect(output.mpm.available).toBe(true);
  });
});
