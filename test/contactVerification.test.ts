import { describe, expect, it } from "vitest";
import {
  evaluateContactVerification,
  contactVerificationTool,
  type ContactVerificationOptions,
} from "../app/main/services/workflows/contactVerification";

const MU = Math.tan(Math.PI / 6);
const MG = 10 * 9.81;

function fricPlaneObs(angleDegrees: number, state: "stick" | "slip", offsetN = 0, offsetT = 0) {
  const theta = angleDegrees * Math.PI / 180;
  const driving = MG * Math.sin(theta);
  const normal = MG * Math.cos(theta);
  const limit = MU * normal;
  const tangential = state === "stick" ? driving : limit;
  const pressure = normal / 0.01;
  return {
    angleDegrees, state,
    normalReaction: normal + offsetN,
    tangentialReaction: tangential + offsetT,
    contactPressure: pressure,
    penetration: 0.0001,
    frictionDissipationIncrement: state === "slip" ? 0.5 : 0,
  };
}

function cleanOptions(): ContactVerificationOptions {
  const fricCoarse = [25, 30, 35].map(angle => fricPlaneObs(angle, angle > 31 ? "slip" : "stick", 1e-5, 2e-5));
  const fricFine = [25, 30, 35].map(angle => fricPlaneObs(angle, angle > 31 ? "slip" : "stick", 0, 0));
  const freeObs = (angle: number) => {
    const theta = angle * Math.PI / 180;
    return {
      angleDegrees: angle, state: (angle === 0 ? "stick" : "slip") as "stick" | "slip",
      normalReaction: 5 * 9.81 * Math.cos(theta),
      tangentialReaction: 0,
      frictionDissipationIncrement: 0,
    };
  };
  const tiedObs = (angle: number) => {
    const theta = angle * Math.PI / 180;
    return {
      angleDegrees: angle, state: "tied" as const,
      normalReaction: 2 * 9.81 * Math.cos(theta),
      tangentialReaction: 2 * 9.81 * Math.sin(theta),
      penetration: 0,
      frictionDissipationIncrement: 0,
    };
  };
  const cohesiveObs = (mass: number, gravity: number, angle: number, mu: number, cohesion: number, area: number) => {
    const theta = angle * Math.PI / 180;
    const driving = mass * gravity * Math.sin(theta);
    const normal = mass * gravity * Math.cos(theta);
    return {
      angleDegrees: angle, state: "stick" as const,
      normalReaction: normal,
      tangentialReaction: driving,
      penetration: 0,
      frictionDissipationIncrement: 0,
    };
  };
  return {
    tolerance: { absolute: 1e-6, relativePercent: 0.5 },
    interfaces: [
      { id: "tied-1", kind: "tied" },
      { id: "frictionless-1", kind: "frictionless" },
      { id: "friction-1", kind: "frictional", frictionCoefficient: 0.3, cohesion: 0 },
    ],
    contactPairs: [
      { id: "pair-tied", interfaceId: "tied-1", area: 0.01, initialGap: 0.002 },
      { id: "pair-free", interfaceId: "frictionless-1", area: 0.02, initialGap: 0 },
      { id: "pair-fric", interfaceId: "friction-1", area: 0.01, initialGap: 0.001 },
    ],
    loadSteps: [
      {
        id: "step-1", label: "Contact closure", loadFactor: 0.5,
        appliedNormalLoad: 200, appliedTangentialLoad: 30,
        observations: [
          { pairId: "pair-tied", penetration: 0.0002, contactPressure: 10000, normalReaction: 100, tangentialReaction: 20, state: "tied", frictionDissipationIncrement: 0 },
          { pairId: "pair-free", penetration: 0.0005, contactPressure: 2500, normalReaction: 50, tangentialReaction: 0, state: "stick", frictionDissipationIncrement: 0 },
          { pairId: "pair-fric", penetration: 0.0001, contactPressure: 5000, normalReaction: 50, tangentialReaction: 10, state: "stick", frictionDissipationIncrement: 0 },
        ],
      },
      {
        id: "step-2", label: "Slip at limit", loadFactor: 1.0,
        appliedNormalLoad: 300, appliedTangentialLoad: 80,
        observations: [
          { pairId: "pair-tied", penetration: 0.0004, contactPressure: 12000, normalReaction: 120, tangentialReaction: 44, state: "tied", frictionDissipationIncrement: 0 },
          { pairId: "pair-free", penetration: 0.0003, contactPressure: 3000, normalReaction: 60, tangentialReaction: 0, state: "slip", frictionDissipationIncrement: 0 },
          { pairId: "pair-fric", penetration: 0.0002, contactPressure: 12000, normalReaction: 120, tangentialReaction: 36, state: "slip", frictionDissipationIncrement: 5 },
        ],
      },
    ],
    inclinedPlaneStudies: [
      {
        id: "plane-friction", kind: "frictional", frictionCoefficient: MU, cohesion: 0,
        massKg: 10, gravity: 9.81, interfaceArea: 0.01,
        levels: [
          { id: "coarse", interfaceElements: 20, observations: fricCoarse },
          { id: "fine", interfaceElements: 40, observations: fricFine },
        ],
      },
      {
        id: "plane-frictionless", kind: "frictionless", massKg: 5, gravity: 9.81, interfaceArea: 0.02,
        levels: [
          { id: "coarse", interfaceElements: 10, observations: [freeObs(0), freeObs(15)] },
          { id: "fine", interfaceElements: 20, observations: [freeObs(0), freeObs(15)] },
        ],
      },
      {
        id: "plane-tied", kind: "tied", massKg: 2, gravity: 9.81, interfaceArea: 0.01,
        levels: [
          { id: "coarse", interfaceElements: 5, observations: [tiedObs(10), tiedObs(20)] },
          { id: "fine", interfaceElements: 10, observations: [tiedObs(10), tiedObs(20)] },
        ],
      },
      {
        id: "plane-cohesion", kind: "frictional", frictionCoefficient: 0.2, cohesion: 20,
        massKg: 1, gravity: 10, interfaceArea: 1,
        levels: [
          { id: "coarse", interfaceElements: 4, observations: [cohesiveObs(1, 10, 0, 0.2, 20, 1), cohesiveObs(1, 10, 10, 0.2, 20, 1)] },
          { id: "fine", interfaceElements: 8, observations: [cohesiveObs(1, 10, 0, 0.2, 20, 1), cohesiveObs(1, 10, 10, 0.2, 20, 1)] },
        ],
      },
    ],
  };
}

describe("contact, friction and joint verification", () => {
  it("verifies tied/frictionless/frictional histories, gap/penetration/pressure/state/dissipation tracking, balanced resultants and inclined-plane Coulomb thresholds across refined interfaces", () => {
    const report = evaluateContactVerification(cleanOptions());
    expect(report.version).toBe(1);
    expect(report.tolerance).toEqual({ absolute: 1e-6, relativePercent: 0.5 });
    expect(report.interfaces).toEqual([
      { id: "tied-1", kind: "tied", frictionCoefficient: null, cohesion: null },
      { id: "frictionless-1", kind: "frictionless", frictionCoefficient: null, cohesion: null },
      { id: "friction-1", kind: "frictional", frictionCoefficient: 0.3, cohesion: 0 },
    ]);
    expect(report.contactPairs).toHaveLength(3);
    const [paired1, paired2, paired3] = report.contactPairs;
    expect(paired1).toMatchObject({
      id: "pair-tied", interfaceId: "tied-1", kind: "tied", area: 0.01, initialGap: 0.002,
      observedSteps: 2, statesObserved: ["tied"], stickSteps: 0, slipSteps: 0, openSteps: 0, tiedSteps: 2,
      maxPenetration: 0.0004, finalPenetration: 0.0004, finalNetGap: 0.0016,
      maxContactPressure: 12000, maxNormalReaction: 120, maxTangentialReaction: 44,
      accumulatedFrictionDissipation: 0, failed: false, issues: [],
    });
    expect(paired1.history).toEqual([
      {
        stepId: "step-1", loadFactor: 0.5, penetration: 0.0002, netGap: 0.0018, contactPressure: 10000,
        normalReaction: 100, tangentialReaction: 20, state: "tied", frictionDissipationIncrement: 0,
        cumulativeFrictionDissipation: 0, coulombLimit: null, tangentialUtilization: null,
        pressureReactionResidual: 0, pressureWithinTolerance: true, issues: [],
      },
      {
        stepId: "step-2", loadFactor: 1, penetration: 0.0004, netGap: 0.0016, contactPressure: 12000,
        normalReaction: 120, tangentialReaction: 44, state: "tied", frictionDissipationIncrement: 0,
        cumulativeFrictionDissipation: 0, coulombLimit: null, tangentialUtilization: null,
        pressureReactionResidual: 0, pressureWithinTolerance: true, issues: [],
      },
    ]);
    expect(paired2).toMatchObject({
      id: "pair-free", interfaceId: "frictionless-1", kind: "frictionless", area: 0.02, initialGap: 0,
      observedSteps: 2, statesObserved: ["stick", "slip"], stickSteps: 1, slipSteps: 1, openSteps: 0, tiedSteps: 0,
      maxPenetration: 0.0005, finalPenetration: 0.0003, finalNetGap: -0.0003,
      maxContactPressure: 3000, maxNormalReaction: 60, maxTangentialReaction: 0,
      accumulatedFrictionDissipation: 0, failed: false, issues: [],
    });
    expect(paired2.history[0]).toMatchObject({ stepId: "step-1", netGap: -0.0005, state: "stick", coulombLimit: 0, tangentialUtilization: null, pressureReactionResidual: 0, pressureWithinTolerance: true, issues: [] });
    expect(paired2.history[1]).toMatchObject({ stepId: "step-2", netGap: -0.0003, state: "slip", coulombLimit: 0, tangentialUtilization: null, issues: [] });
    expect(paired3).toMatchObject({
      id: "pair-fric", interfaceId: "friction-1", kind: "frictional", area: 0.01, initialGap: 0.001,
      observedSteps: 2, statesObserved: ["stick", "slip"], stickSteps: 1, slipSteps: 1, openSteps: 0, tiedSteps: 0,
      maxPenetration: 0.0002, finalPenetration: 0.0002, finalNetGap: 0.0008,
      maxContactPressure: 12000, maxNormalReaction: 120, maxTangentialReaction: 36,
      accumulatedFrictionDissipation: 5, failed: false, issues: [],
    });
    expect(paired3.history[0]).toMatchObject({
      stepId: "step-1", penetration: 0.0001, netGap: 0.0009, normalReaction: 50, tangentialReaction: 10, state: "stick",
      frictionDissipationIncrement: 0, cumulativeFrictionDissipation: 0, coulombLimit: 15, tangentialUtilization: 10 / 15, pressureWithinTolerance: true, issues: [],
    });
    expect(paired3.history[1]).toMatchObject({
      stepId: "step-2", normalReaction: 120, tangentialReaction: 36, state: "slip",
      frictionDissipationIncrement: 5, cumulativeFrictionDissipation: 5, coulombLimit: 36, tangentialUtilization: 1, pressureWithinTolerance: true, issues: [],
    });
    expect(report.loadSteps).toEqual([
      {
        id: "step-1", label: "Contact closure", loadFactor: 0.5, appliedNormalLoad: 200, appliedTangentialLoad: 30,
        sumNormalReaction: 200, sumTangentialReaction: 30, normalResidual: 0, tangentialResidual: 0,
        normalRelativeErrorPercent: 0, tangentialRelativeErrorPercent: 0,
        normalWithinTolerance: true, tangentialWithinTolerance: true, balanced: true,
        observedPairIds: ["pair-tied", "pair-free", "pair-fric"], unobservedPairIds: [], issues: [],
      },
      {
        id: "step-2", label: "Slip at limit", loadFactor: 1, appliedNormalLoad: 300, appliedTangentialLoad: 80,
        sumNormalReaction: 300, sumTangentialReaction: 80, normalResidual: 0, tangentialResidual: 0,
        normalRelativeErrorPercent: 0, tangentialRelativeErrorPercent: 0,
        normalWithinTolerance: true, tangentialWithinTolerance: true, balanced: true,
        observedPairIds: ["pair-tied", "pair-free", "pair-fric"], unobservedPairIds: [], issues: [],
      },
    ]);
    expect(report.affectedContactPairs).toEqual([]);
    expect(report.inclinedPlaneStudies).toHaveLength(4);
    const [frictionPlane, frictionlessPlane, tiedPlane, cohesionPlane] = report.inclinedPlaneStudies;
    expect(frictionPlane).toMatchObject({
      id: "plane-friction", kind: "frictional", frictionCoefficient: MU, cohesion: 0,
      massKg: 10, gravity: 9.81, interfaceArea: 0.01, converged: true, passed: true, issues: [],
    });
    expect(frictionPlane.slipThresholdDegrees).toBeCloseTo(30, 10);
    expect(frictionPlane.thresholdNote).toMatch(/^Coulomb slip threshold theta_c = atan\(mu\) \+ asin\(\(c\*A\)\/\(m\*g\*sqrt\(1\+mu\^2\)\)\) = 29\.999/);
    expect(frictionPlane.levels.map(level => [level.id, level.interfaceElements, level.passed, level.unexpectedStateObservations])).toEqual([
      ["coarse", 20, true, 0],
      ["fine", 40, true, 0],
    ]);
    expect(frictionPlane.levels[0].maxNormalReactionError).toBeCloseTo(1e-5, 10);
    expect(frictionPlane.levels[0].maxTangentialReactionError).toBeCloseTo(2e-5, 10);
    expect(frictionPlane.levels[1].maxNormalReactionError).toBe(0);
    expect(frictionPlane.levels[1].maxTangentialReactionError).toBe(0);
    expect(frictionPlane.levels[0].observations.map(obs => [obs.angleDegrees, obs.thresholdRegion, obs.recordedState, obs.reactionMode])).toEqual([
      [25, "below-threshold", "stick", "stick-driving"],
      [30, "at-threshold", "stick", "stick-driving"],
      [35, "above-threshold", "slip", "slip-limit"],
    ]);
    expect(frictionPlane.levels[0].observations[0].coulombLimit).toBeCloseTo(MU * MG * Math.cos(25 * Math.PI / 180), 10);
    expect(frictionPlane.levels[0].observations[2]).toMatchObject({
      thresholdRegion: "above-threshold", reactionMode: "slip-limit",
      recordedTangentialReaction: MU * MG * Math.cos(35 * Math.PI / 180) + 2e-5,
      pressureWithinTolerance: true, issues: [],
    });
    expect(frictionPlane.refinementSteps).toEqual([
      {
        fromLevelId: "coarse", toLevelId: "fine", interfaceElementsFrom: 20, interfaceElementsTo: 40, refinementFactor: 2,
        maxNormalReactionChange: expect.closeTo(1e-5, 10), maxTangentialReactionChange: expect.closeTo(2e-5, 10),
        stateChanges: 0, changesWithinTolerance: true, normalErrorReduced: true, tangentialErrorReduced: true,
      },
    ]);
    expect(frictionPlane.levels[0].observations[0].contactPressure).toBeCloseTo(MG * Math.cos(25 * Math.PI / 180) / 0.01, 8);
    expect(frictionPlane.levels[0].observations[0].pressureWithinTolerance).toBe(true);
    expect(frictionlessPlane).toMatchObject({
      id: "plane-frictionless", kind: "frictionless", frictionCoefficient: null, cohesion: 0,
      slipThresholdDegrees: 0, converged: true, passed: true, issues: [],
      thresholdNote: "Frictionless interface has zero tangential resistance; slip threshold is 0 deg.",
    });
    expect(frictionlessPlane.levels[0].observations).toMatchObject([
      { angleDegrees: 0, thresholdRegion: "at-threshold", recordedState: "stick", reactionMode: "frictionless-zero", expectedTangentialReaction: 0, issues: [] },
      { angleDegrees: 15, thresholdRegion: "above-threshold", recordedState: "slip", reactionMode: "frictionless-zero", expectedTangentialReaction: 0, issues: [] },
    ]);
    expect(frictionlessPlane.refinementSteps[0]).toMatchObject({ maxNormalReactionChange: 0, maxTangentialReactionChange: 0, changesWithinTolerance: true, normalErrorReduced: true, tangentialErrorReduced: true });
    expect(tiedPlane).toMatchObject({
      id: "plane-tied", kind: "tied", frictionCoefficient: null, cohesion: 0, slipThresholdDegrees: null,
      converged: true, passed: true, issues: [],
      thresholdNote: "Tied interface remains bonded; no Coulomb slip threshold applies.",
    });
    expect(tiedPlane.levels[0].observations[0]).toMatchObject({ angleDegrees: 10, thresholdRegion: "bonded", recordedState: "tied", reactionMode: "bond", issues: [] });
    expect(tiedPlane.levels[0].observations[0].expectedTangentialReaction).toBeCloseTo(2 * 9.81 * Math.sin(10 * Math.PI / 180), 10);
    expect(cohesionPlane).toMatchObject({
      id: "plane-cohesion", kind: "frictional", frictionCoefficient: 0.2, cohesion: 20, massKg: 1, gravity: 10, interfaceArea: 1,
      slipThresholdDegrees: null, converged: true, passed: true, issues: [],
      thresholdNote: "Cohesion is large enough that no Coulomb slip threshold exists in 0..90 deg.",
    });
    expect(cohesionPlane.levels[0].observations[0]).toMatchObject({ angleDegrees: 0, thresholdRegion: "below-threshold", recordedState: "stick", reactionMode: "stick-driving", issues: [] });
    expect(cohesionPlane.levels[0].observations[1].coulombLimit).toBeCloseTo(0.2 * 10 * Math.cos(10 * Math.PI / 180) + 20, 10);
    expect(report.summary).toEqual({
      interfaces: 3, tiedInterfaces: 1, frictionlessInterfaces: 1, frictionalInterfaces: 1,
      contactPairs: 3, loadSteps: 2, observations: 6, balancedSteps: 2, unbalancedSteps: 0,
      totalFrictionDissipation: 5, affectedContactPairs: 0,
      inclinedStudies: 4, inclinedLevels: 8, inclinedObservations: 18,
      inclinedPassedStudies: 4, inclinedFailedStudies: 0, convergedStudies: 4, blockerCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe("Contact, friction and joint verification: 3 interface(s) (1 tied, 1 frictionless, 1 frictional), 3 contact pair(s), 2 load step(s) (2 balanced, 0 unbalanced), 6 observation(s), total frictional dissipation 5, affected contact pairs [], 4 inclined-plane study(ies) (8 refinement level(s), 4 passed, 4 converged), blockers 0, status verified.");
    expect(report.findings).toContain('Interface "friction-1": kind frictional, frictionCoefficient=0.3, cohesion=0.');
    expect(report.findings).toContain('Contact pair "pair-fric" (interface "friction-1", frictional, area 0.01, initialGap 0.001): 2 step(s), states [stick, slip] (stick=1, slip=1, open=0, tied=0), maxPenetration=0.0002, finalPenetration=0.0002, finalNetGap=0.0008, maxContactPressure=12000, maxNormalReaction=120, maxTangentialReaction=36, accumulatedFrictionDissipation=5, failed=false.');
    expect(report.findings).toContain('Load step "step-1" (Contact closure) loadFactor=0.5: applied normal=200 tangential=30; summed reactions normal=200 tangential=30; residuals normal=0, tangential=0; relative errors normal=0%, tangential=0%; normalWithinTolerance=true, tangentialWithinTolerance=true, balanced=true; observed pairs [pair-tied, pair-free, pair-fric], unobserved pairs [].');
    expect(report.findings).toContain('Inclined plane study "plane-friction" (frictional, frictionCoefficient=' + MU + ', cohesion=0, massKg=10, gravity=9.81, area=0.01): slipThresholdDegrees=' + frictionPlane.slipThresholdDegrees + ', note "' + frictionPlane.thresholdNote + '", levels=2, refinementSteps=1, converged=true, passed=true.');
    expect(report.findings.some(line => line.startsWith('Inclined level "coarse" interfaceElements=20: passed=true, maxNormalReactionError=0.0000100') && line.includes('maxTangentialReactionError=0.000019999') && line.endsWith('unexpectedStateObservations=0, observations=3.'))).toBe(true);
    expect(report.findings).toContain('Read-only verification: no solver, contact kernel, mesh refinement, solver export, file or archive was run, modified or written; every reaction, gap, pressure, state and dissipation value is supplied by the caller and checked against equilibrium/Coulomb relations (requiresReview=true, applied=false, executionAllowed=false).');
    expect(report.formula).toMatch(/tolerance defaults to/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied records/);
    expect(report.exclusions.join(" ")).toMatch(/No finite element or contact solver run/);
  });

  it("flags negative quantities, tied/frictionless violations, Coulomb stick/slip limit breaches, open-contact leakage, pressure mismatch, load balance residuals, affected pairs, threshold states, non-converged refinement and single-level studies", () => {
    const options: ContactVerificationOptions = {
      tolerance: { absolute: 1e-6, relativePercent: 0 },
      interfaces: [
        { id: "tied-1", kind: "tied" },
        { id: "frictionless-1", kind: "frictionless" },
        { id: "friction-1", kind: "frictional", frictionCoefficient: 0.3 },
      ],
      contactPairs: [
        { id: "pair-tied", interfaceId: "tied-1", area: 0.01, initialGap: 0.002 },
        { id: "pair-free", interfaceId: "frictionless-1", area: 0.02, initialGap: 0 },
        { id: "pair-fric", interfaceId: "friction-1", area: 0.01, initialGap: 0.001 },
        { id: "pair-open", interfaceId: "frictionless-1", area: 0.01, initialGap: 0.003 },
      ],
      loadSteps: [
        {
          id: "step-bad-1", loadFactor: 0.5, appliedNormalLoad: 100, appliedTangentialLoad: 30,
          observations: [
            { pairId: "pair-tied", penetration: -0.01, contactPressure: 1000, normalReaction: 10, tangentialReaction: 0, state: "stick", frictionDissipationIncrement: 0.5 },
            { pairId: "pair-free", penetration: 0.0002, contactPressure: 500, normalReaction: 10, tangentialReaction: 2, state: "tied", frictionDissipationIncrement: 0.2 },
            { pairId: "pair-fric", penetration: 0.0001, contactPressure: 6000, normalReaction: 60, tangentialReaction: 20, state: "stick", frictionDissipationIncrement: 0.5 },
            { pairId: "pair-open", penetration: 0, contactPressure: 500, normalReaction: 5, tangentialReaction: 0, state: "open", frictionDissipationIncrement: 0 },
          ],
        },
        {
          id: "step-bad-2", loadFactor: 1, appliedNormalLoad: 50, appliedTangentialLoad: 50,
          observations: [
            { pairId: "pair-tied", penetration: 0.0001, contactPressure: 1000, normalReaction: 10, tangentialReaction: 0, state: "tied", frictionDissipationIncrement: 0 },
            { pairId: "pair-free", penetration: 0, contactPressure: 0, normalReaction: 0, tangentialReaction: 0, state: "open", frictionDissipationIncrement: 0 },
            { pairId: "pair-fric", penetration: 0.0001, contactPressure: 3000, normalReaction: 30, tangentialReaction: 7, state: "slip", frictionDissipationIncrement: 0.2 },
            { pairId: "pair-open", penetration: 0.0001, contactPressure: 2000, normalReaction: 20, tangentialReaction: 0, state: "stick", frictionDissipationIncrement: 0 },
          ],
        },
      ],
      inclinedPlaneStudies: [
        {
          id: "plane-threshold-fail", kind: "frictional", frictionCoefficient: 0.3, cohesion: 0,
          massKg: 10, gravity: 10, interfaceArea: 0.01,
          levels: [
            {
              id: "coarse", interfaceElements: 10,
              observations: [
                (() => { const t = 10 * Math.PI / 180; const n = 100 * Math.cos(t); return { angleDegrees: 10, state: "slip" as const, normalReaction: n, tangentialReaction: 0.3 * n }; })(),
                (() => { const t = 20 * Math.PI / 180; const driving = 100 * Math.sin(t); return { angleDegrees: 20, state: "stick" as const, normalReaction: 100 * Math.cos(t), tangentialReaction: driving }; })(),
              ],
            },
            {
              id: "fine", interfaceElements: 20,
              observations: [
                (() => { const t = 10 * Math.PI / 180; const n = 100 * Math.cos(t); return { angleDegrees: 10, state: "slip" as const, normalReaction: n, tangentialReaction: 0.3 * n }; })(),
                (() => { const t = 20 * Math.PI / 180; const driving = 100 * Math.sin(t); return { angleDegrees: 20, state: "stick" as const, normalReaction: 100 * Math.cos(t), tangentialReaction: driving }; })(),
              ],
            },
          ],
        },
        {
          id: "plane-refine-fail", kind: "frictional", frictionCoefficient: 0.3, cohesion: 0,
          massKg: 10, gravity: 10, interfaceArea: 0.01,
          levels: [
            {
              id: "coarse", interfaceElements: 10,
              observations: [
                (() => { const t = 10 * Math.PI / 180; const driving = 100 * Math.sin(t); return { angleDegrees: 10, state: "stick" as const, normalReaction: 100 * Math.cos(t), tangentialReaction: driving + 2 }; })(),
              ],
            },
            {
              id: "fine", interfaceElements: 40,
              observations: [
                (() => { const t = 10 * Math.PI / 180; const driving = 100 * Math.sin(t); return { angleDegrees: 10, state: "stick" as const, normalReaction: 100 * Math.cos(t), tangentialReaction: driving + 1 }; })(),
              ],
            },
          ],
        },
        {
          id: "plane-one-level", kind: "frictionless", massKg: 5, gravity: 10, interfaceArea: 1,
          levels: [
            {
              id: "only", interfaceElements: 10,
              observations: [
                (() => { const t = 10 * Math.PI / 180; return { angleDegrees: 10, state: "slip" as const, normalReaction: 50 * Math.cos(t), tangentialReaction: 0 }; })(),
              ],
            },
          ],
        },
      ],
    };
    const report = evaluateContactVerification(options);
    expect(report.status).toBe("gaps");
    const pair = (id: string) => report.contactPairs.find(item => item.id === id)!;
    expect(pair("pair-tied")).toMatchObject({
      failed: true, accumulatedFrictionDissipation: 0.5, observedSteps: 2, statesObserved: ["stick", "tied"],
      stickSteps: 1, tiedSteps: 1, maxPenetration: 0.0001, finalPenetration: 0.0001, finalNetGap: 0.0019,
      issues: [
        "Negative penetration -0.01.",
        'Tied interface "tied-1" requires state "tied" but recorded "stick".',
        'Tied interface "tied-1" recorded frictional dissipation 0.5.',
      ],
    });
    expect(pair("pair-tied").history[0]).toMatchObject({ stepId: "step-bad-1", netGap: 0.012, issues: pair("pair-tied").issues });
    expect(pair("pair-tied").history[1]).toMatchObject({ stepId: "step-bad-2", netGap: 0.0019, issues: [] });
    expect(pair("pair-free")).toMatchObject({
      failed: true, accumulatedFrictionDissipation: 0.2, statesObserved: ["tied", "open"], tiedSteps: 1, openSteps: 1,
      issues: [
        'Frictionless interface "frictionless-1" cannot record state "tied".',
        'Frictionless interface "frictionless-1" transmits tangential reaction 2 (expected 0).',
        'Frictionless interface "frictionless-1" recorded frictional dissipation 0.2.',
      ],
    });
    expect(pair("pair-free").history[0]).toMatchObject({ stepId: "step-bad-1", pressureWithinTolerance: true, issues: pair("pair-free").issues });
    expect(pair("pair-free").history[1].issues).toEqual([]);
    expect(pair("pair-fric")).toMatchObject({
      failed: true, accumulatedFrictionDissipation: 0.7, statesObserved: ["stick", "slip"], stickSteps: 1, slipSteps: 1,
      maxPenetration: 0.0001, finalPenetration: 0.0001, finalNetGap: 0.0009, maxContactPressure: 6000,
      maxNormalReaction: 60, maxTangentialReaction: 20,
      issues: [
        "Stick state exceeds Coulomb limit: |tangentialReaction| 20 > 18.",
        "Frictional dissipation 0.5 recorded while sticking.",
        "Slip state below Coulomb limit: |tangentialReaction| 7 < 9.",
      ],
    });
    expect(pair("pair-fric").history[0]).toMatchObject({ stepId: "step-bad-1", coulombLimit: 18, tangentialUtilization: 20 / 18, cumulativeFrictionDissipation: 0.5, pressureWithinTolerance: true, issues: pair("pair-fric").issues.slice(0, 2) });
    expect(pair("pair-fric").history[1]).toMatchObject({ stepId: "step-bad-2", coulombLimit: 9, tangentialUtilization: 7 / 9, cumulativeFrictionDissipation: 0.7, pressureWithinTolerance: true, issues: [pair("pair-fric").issues[2]] });
    expect(pair("pair-open")).toMatchObject({
      failed: true, accumulatedFrictionDissipation: 0, statesObserved: ["open", "stick"], openSteps: 1, stickSteps: 1,
      issues: ["Open contact must have zero pressure, reactions and dissipation; non-zero: contactPressure=500, normalReaction=5."],
    });
    expect(pair("pair-open").history[0].issues).toEqual(pair("pair-open").issues);
    expect(pair("pair-open").history[1].issues).toEqual([]);
    expect(report.affectedContactPairs).toEqual(["pair-tied", "pair-free", "pair-fric", "pair-open"]);
    expect(report.loadSteps[0]).toMatchObject({
      id: "step-bad-1", sumNormalReaction: 85, sumTangentialReaction: 22, normalResidual: -15, tangentialResidual: -8,
      normalRelativeErrorPercent: -15, tangentialRelativeErrorPercent: -8 / 30 * 100,
      normalWithinTolerance: false, tangentialWithinTolerance: false, balanced: false,
      issues: [
        "Load balance error: normal residual -15 (sum reactions 85 vs applied 100).",
        "Load balance error: tangential residual -8 (sum reactions 22 vs applied 30).",
      ],
    });
    expect(report.loadSteps[1]).toMatchObject({
      id: "step-bad-2", sumNormalReaction: 60, sumTangentialReaction: 7, normalResidual: 10, tangentialResidual: -43,
      normalRelativeErrorPercent: 10 / 60 * 100, tangentialRelativeErrorPercent: -43 / 50 * 100,
      balanced: false,
      issues: [
        "Load balance error: normal residual 10 (sum reactions 60 vs applied 50).",
        "Load balance error: tangential residual -43 (sum reactions 7 vs applied 50).",
      ],
    });
    const study = (id: string) => report.inclinedPlaneStudies.find(item => item.id === id)!;
    const thresholdFail = study("plane-threshold-fail");
    expect(thresholdFail).toMatchObject({ converged: true, passed: false });
    expect(thresholdFail.slipThresholdDegrees).toBeCloseTo(Math.atan(0.3) * 180 / Math.PI, 10);
    expect(thresholdFail.levels.every(level => !level.passed)).toBe(true);
    expect(thresholdFail.levels[0].observations[0].issues[0]).toMatch(/^At 10 deg, slip recorded below the Coulomb slip threshold \(driving .* < limit .*\)\.$/);
    expect(thresholdFail.levels[0].observations[1].issues[0]).toMatch(/^At 20 deg, stick recorded above the Coulomb slip threshold \(driving .* > limit .*\)\.$/);
    expect(thresholdFail.issues.filter(issue => issue.includes("slip recorded below"))).toHaveLength(2);
    expect(thresholdFail.issues.filter(issue => issue.includes("stick recorded above"))).toHaveLength(2);

    const refineFail = study("plane-refine-fail");
    expect(refineFail.converged).toBe(false);
    expect(refineFail.passed).toBe(false);
    expect(refineFail.levels[0]).toMatchObject({ passed: false, maxNormalReactionError: 0 });
    expect(refineFail.levels[0].maxTangentialReactionError).toBeCloseTo(2, 10);
    expect(refineFail.levels[1].maxTangentialReactionError).toBeCloseTo(1, 10);
    expect(refineFail.levels[0].observations[0].issues[0]).toMatch(/^At 10 deg, tangential reaction .* differs from expected stick-driving reaction .*\.$/);
    expect(refineFail.refinementSteps[0]).toMatchObject({
      fromLevelId: "coarse", toLevelId: "fine", interfaceElementsFrom: 10, interfaceElementsTo: 40, refinementFactor: 4,
      stateChanges: 0, changesWithinTolerance: false, normalErrorReduced: true, tangentialErrorReduced: true,
    });
    expect(refineFail.refinementSteps[0].maxNormalReactionChange).toBe(0);
    expect(refineFail.refinementSteps[0].maxTangentialReactionChange).toBeCloseTo(1, 10);
    expect(refineFail.issues).toContain('Interface refinement between levels "coarse" and "fine" changes beyond tolerance (max normal delta 0, max tangential delta 1).');

    const oneLevel = study("plane-one-level");
    expect(oneLevel).toMatchObject({ converged: null, passed: false, issues: ["At least two interface refinement levels are required to compare convergence."] });
    expect(oneLevel.levels[0].passed).toBe(true);

    expect(report.summary).toMatchObject({
      interfaces: 3, tiedInterfaces: 1, frictionlessInterfaces: 1, frictionalInterfaces: 1,
      contactPairs: 4, loadSteps: 2, observations: 8, balancedSteps: 0, unbalancedSteps: 2, affectedContactPairs: 4,
      inclinedStudies: 3, inclinedLevels: 5, inclinedObservations: 7,
      inclinedPassedStudies: 0, inclinedFailedStudies: 3, convergedStudies: 1,
    });
    expect(report.summary.totalFrictionDissipation).toBeCloseTo(1.4, 10);
    expect(report.summary.blockerCount).toBe(report.blockers.length);
    const expectedBlockers = [
      'Pair "pair-tied" step "step-bad-1": Negative penetration -0.01.',
      'Pair "pair-tied" step "step-bad-1": Tied interface "tied-1" requires state "tied" but recorded "stick".',
      'Pair "pair-tied" step "step-bad-1": Tied interface "tied-1" recorded frictional dissipation 0.5.',
      'Pair "pair-free" step "step-bad-1": Frictionless interface "frictionless-1" cannot record state "tied".',
      'Pair "pair-free" step "step-bad-1": Frictionless interface "frictionless-1" transmits tangential reaction 2 (expected 0).',
      'Pair "pair-free" step "step-bad-1": Frictionless interface "frictionless-1" recorded frictional dissipation 0.2.',
      'Pair "pair-fric" step "step-bad-1": Stick state exceeds Coulomb limit: |tangentialReaction| 20 > 18.',
      'Pair "pair-fric" step "step-bad-1": Frictional dissipation 0.5 recorded while sticking.',
      'Pair "pair-fric" step "step-bad-2": Slip state below Coulomb limit: |tangentialReaction| 7 < 9.',
      'Pair "pair-open" step "step-bad-1": Open contact must have zero pressure, reactions and dissipation; non-zero: contactPressure=500, normalReaction=5.',
      'Step "step-bad-1": Load balance error: normal residual -15 (sum reactions 85 vs applied 100).',
      'Step "step-bad-1": Load balance error: tangential residual -8 (sum reactions 22 vs applied 30).',
      'Step "step-bad-2": Load balance error: normal residual 10 (sum reactions 60 vs applied 50).',
      'Step "step-bad-2": Load balance error: tangential residual -43 (sum reactions 7 vs applied 50).',
    ];
    for (const blocker of expectedBlockers) expect(report.blockers).toContain(blocker);
    expect(report.blockers.some(blocker => blocker.startsWith('Inclined plane "plane-threshold-fail": Level "coarse": At 10 deg, slip recorded below'))).toBe(true);
    expect(report.blockers).toContain('Inclined plane "plane-refine-fail": Interface refinement between levels "coarse" and "fine" changes beyond tolerance (max normal delta 0, max tangential delta 1).');
    expect(report.blockers).toContain('Inclined plane "plane-one-level": At least two interface refinement levels are required to compare convergence.');
    // No contact pressure mismatch occurred in the generic steps (pressure*area matched reactions), but check the helper path exists in findings.
    expect(report.findings.some(line => line.includes('Contact pair "pair-open"') && line.includes('failed=true'))).toBe(true);
    expect(report.findings.some(line => line.includes('Load step "step-bad-1"') && line.includes('balanced=false'))).toBe(true);
    expect(report.findings.some(line => line.includes('Inclined refinement "plane-refine-fail"') && line.includes('changesWithinTolerance=false'))).toBe(true);
  });

  it("validates tolerance, interfaces, pairs, load steps, observations, inclined studies and exposes the read-class tool", async () => {
    const valid = (): ContactVerificationOptions => cleanOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateContactVerification({ ...valid(), ...patch } as never);
    const withInterface = (entry: unknown): (() => unknown) => () => evaluateContactVerification({ ...valid(), interfaces: [entry] } as never);
    const withPair = (entry: unknown): (() => unknown) => () => evaluateContactVerification({ ...valid(), contactPairs: [entry] } as never);
    const withStep = (patch: Record<string, unknown>): (() => unknown) => () => evaluateContactVerification({
      ...valid(), loadSteps: [{ ...valid().loadSteps[0], ...patch }],
    } as never);
    const withObs = (entry: unknown): (() => unknown) => () => evaluateContactVerification({
      ...valid(), loadSteps: [{ ...valid().loadSteps[0], observations: [entry] }],
    } as never);
    const withStudy = (entry: unknown): (() => unknown) => () => evaluateContactVerification({
      ...valid(), inclinedPlaneStudies: [entry],
    } as never);
    const baseInterface = valid().interfaces[0];
    const basePair = valid().contactPairs[0];
    const baseStep = valid().loadSteps[0];
    const baseObs = baseStep.observations[0];
    const baseStudy = valid().inclinedPlaneStudies![0];
    const baseLevel = baseStudy.levels[0];
    const basePlaneObs = baseLevel.observations[0];
    const withPlaneObs = (entry: unknown): (() => unknown) => () => evaluateContactVerification({
      ...valid(), inclinedPlaneStudies: [{ ...baseStudy, levels: [{ ...baseLevel, observations: [entry] }] }],
    } as never);

    expect(() => evaluateContactVerification(null as never)).toThrow(/must be an object/);
    expect(withOpt({ tolerance: null })).toThrow(/tolerance must be an object/);
    expect(withOpt({ tolerance: {} })).toThrow(/tolerance requires absolute and\/or relativePercent/);
    expect(withOpt({ tolerance: { absolute: -1 } })).toThrow(/must be non-negative/);
    expect(withOpt({ tolerance: { relativePercent: -1 } })).toThrow(/must be non-negative/);
    expect(withOpt({ interfaces: "x" })).toThrow(/interfaces must be an array of 1 to 50/);
    expect(withOpt({ interfaces: [] })).toThrow(/interfaces must be an array of 1 to 50/);
    expect(withOpt({ interfaces: Array(51).fill(baseInterface) })).toThrow(/interfaces must be an array of 1 to 50/);
    expect(withInterface(null)).toThrow(/interfaces\[0\] must be an object/);
    expect(withInterface({ id: "", kind: "tied" })).toThrow(/interfaces\[0\]\.id/);
    expect(() => evaluateContactVerification({ ...valid(), interfaces: [baseInterface, baseInterface] })).toThrow(/Duplicate interface id "tied-1"/);
    expect(withInterface({ id: "x", kind: "glued" })).toThrow(/kind must be tied, frictionless or frictional/);
    expect(withInterface({ id: "x", kind: "frictional" })).toThrow(/frictionCoefficient must be a finite number/);
    expect(withInterface({ id: "x", kind: "frictional", frictionCoefficient: -1 })).toThrow(/frictionCoefficient must be non-negative/);
    expect(withInterface({ id: "x", kind: "frictional", frictionCoefficient: 0.2, cohesion: -1 })).toThrow(/cohesion must be non-negative/);
    expect(withInterface({ id: "x", kind: "tied", frictionCoefficient: 0.2 })).toThrow(/frictionCoefficient is only valid for frictional interfaces/);
    expect(withInterface({ id: "x", kind: "frictionless", cohesion: 1 })).toThrow(/cohesion is only valid for frictional interfaces/);
    expect(withOpt({ contactPairs: "x" })).toThrow(/contactPairs must be an array of 1 to 200/);
    expect(withOpt({ contactPairs: [] })).toThrow(/contactPairs must be an array of 1 to 200/);
    expect(withPair(null)).toThrow(/contactPairs\[0\] must be an object/);
    expect(withPair({ id: "", interfaceId: "tied-1", area: 1, initialGap: 0 })).toThrow(/contactPairs\[0\]\.id/);
    expect(() => evaluateContactVerification({ ...valid(), contactPairs: [basePair, basePair] })).toThrow(/Duplicate contact pair id "pair-tied"/);
    expect(withPair({ id: "p", interfaceId: "", area: 1, initialGap: 0 })).toThrow(/interfaceId/);
    expect(withPair({ id: "p", interfaceId: "nope", area: 1, initialGap: 0 })).toThrow(/references unknown interface "nope"/);
    expect(withPair({ id: "p", interfaceId: "tied-1", area: 0, initialGap: 0 })).toThrow(/area must be positive/);
    expect(withPair({ id: "p", interfaceId: "tied-1", area: 1, initialGap: -1 })).toThrow(/initialGap must be non-negative/);
    expect(withPair({ id: "p", interfaceId: "tied-1", area: 1, initialGap: "x" })).toThrow(/initialGap must be a finite number/);
    expect(withOpt({ loadSteps: "x" })).toThrow(/loadSteps must be an array of 1 to 500/);
    expect(withOpt({ loadSteps: [] })).toThrow(/loadSteps must be an array of 1 to 500/);
    expect(withOpt({ loadSteps: Array(501).fill(baseStep) })).toThrow(/loadSteps must be an array of 1 to 500/);
    expect(withOpt({ loadSteps: [null] })).toThrow(/loadSteps\[0\] must be an object/);
    expect(withStep({ id: "" })).toThrow(/loadSteps\[0\]\.id/);
    expect(() => evaluateContactVerification({ ...valid(), loadSteps: [baseStep, baseStep] })).toThrow(/Duplicate load step id "step-1"/);
    expect(withStep({ label: "" })).toThrow(/loadSteps\[0\]\.label/);
    expect(withStep({ loadFactor: -1 })).toThrow(/loadFactor must be non-negative/);
    expect(withStep({ appliedNormalLoad: -1 })).toThrow(/appliedNormalLoad must be non-negative/);
    expect(withStep({ appliedTangentialLoad: -1 })).toThrow(/appliedTangentialLoad must be non-negative/);
    expect(withStep({ observations: "x" })).toThrow(/observations must be an array of 1 to 500/);
    expect(withStep({ observations: [] })).toThrow(/observations must be an array of 1 to 500/);
    expect(withStep({ observations: Array(501).fill(baseObs) })).toThrow(/observations must be an array of 1 to 500/);
    expect(withObs(null)).toThrow(/loadSteps\[0\]\.observations\[0\] must be an object/);
    expect(withObs({ ...baseObs, pairId: "" })).toThrow(/pairId/);
    expect(withObs({ ...baseObs, pairId: "nope" })).toThrow(/references unknown contact pair "nope"/);
    expect(() => evaluateContactVerification({ ...valid(), loadSteps: [{ ...baseStep, observations: [baseObs, baseObs] }] })).toThrow(/Duplicate observation for contact pair "pair-tied" in load step "step-1"/);
    expect(withObs({ ...baseObs, state: "slide" })).toThrow(/state must be tied, stick, slip or open/);
    expect(withObs({ ...baseObs, penetration: "x" })).toThrow(/penetration must be a finite number/);
    expect(withObs({ ...baseObs, contactPressure: "x" })).toThrow(/contactPressure must be a finite number/);
    expect(withObs({ ...baseObs, normalReaction: "x" })).toThrow(/normalReaction must be a finite number/);
    expect(withObs({ ...baseObs, tangentialReaction: "x" })).toThrow(/tangentialReaction must be a finite number/);
    expect(withObs({ ...baseObs, frictionDissipationIncrement: "x" })).toThrow(/frictionDissipationIncrement must be a finite number/);
    expect(withOpt({ inclinedPlaneStudies: "x" })).toThrow(/inclinedPlaneStudies must be an array of up to 20/);
    expect(withOpt({ inclinedPlaneStudies: Array(21).fill(baseStudy) })).toThrow(/inclinedPlaneStudies must be an array of up to 20/);
    expect(withStudy(null)).toThrow(/inclinedPlaneStudies\[0\] must be an object/);
    expect(withStudy({ ...baseStudy, id: "" })).toThrow(/inclinedPlaneStudies\[0\]\.id/);
    expect(() => evaluateContactVerification({ ...valid(), inclinedPlaneStudies: [baseStudy, baseStudy] })).toThrow(/Duplicate inclined plane study id "plane-friction"/);
    expect(withStudy({ ...baseStudy, kind: "glued" })).toThrow(/kind must be tied, frictionless or frictional/);
    expect(withStudy({ ...baseStudy, kind: "frictional", frictionCoefficient: undefined })).toThrow(/frictionCoefficient must be a finite number/);
    expect(withStudy({ ...baseStudy, kind: "frictional", frictionCoefficient: 0.2, cohesion: -1 })).toThrow(/cohesion must be non-negative/);
    expect(withStudy({ ...baseStudy, kind: "tied", frictionCoefficient: 0.2 })).toThrow(/frictionCoefficient is only valid for frictional interfaces/);
    expect(withStudy({ ...baseStudy, kind: "frictionless", frictionCoefficient: undefined, cohesion: 1 })).toThrow(/cohesion is only valid for frictional interfaces/);
    expect(withStudy({ ...baseStudy, massKg: 0 })).toThrow(/massKg must be positive/);
    expect(withStudy({ ...baseStudy, gravity: 0 })).toThrow(/gravity must be positive/);
    expect(withStudy({ ...baseStudy, interfaceArea: 0 })).toThrow(/interfaceArea must be positive/);
    expect(withStudy({ ...baseStudy, levels: "x" })).toThrow(/levels must be an array of 1 to 10/);
    expect(withStudy({ ...baseStudy, levels: [] })).toThrow(/levels must be an array of 1 to 10/);
    expect(withStudy({ ...baseStudy, levels: Array(11).fill(baseLevel) })).toThrow(/levels must be an array of 1 to 10/);
    expect(withStudy({ ...baseStudy, levels: [null] })).toThrow(/levels\[0\] must be an object/);
    expect(withStudy({ ...baseStudy, levels: [{ ...baseLevel, id: "" }] })).toThrow(/levels\[0\]\.id/);
    expect(withStudy({ ...baseStudy, levels: [baseLevel, baseLevel] })).toThrow(/Duplicate inclined plane level id "coarse"/);
    expect(withStudy({ ...baseStudy, levels: [{ ...baseLevel, interfaceElements: 0 }] })).toThrow(/interfaceElements must be a positive integer/);
    expect(withStudy({ ...baseStudy, levels: [baseLevel, { ...baseLevel, id: "other" }] })).toThrow(/Duplicate interfaceElements 20/);
    expect(withStudy({ ...baseStudy, levels: [{ ...baseLevel, observations: "x" }] })).toThrow(/observations must be an array of 1 to 100/);
    expect(withStudy({ ...baseStudy, levels: [{ ...baseLevel, observations: [] }] })).toThrow(/observations must be an array of 1 to 100/);
    expect(withStudy({ ...baseStudy, levels: [{ ...baseLevel, observations: Array(101).fill(basePlaneObs) }] })).toThrow(/observations must be an array of 1 to 100/);
    expect(withPlaneObs(null)).toThrow(/observations\[0\] must be an object/);
    expect(withPlaneObs({ ...basePlaneObs, angleDegrees: -1 })).toThrow(/angleDegrees must be between 0 and 90/);
    expect(withPlaneObs({ ...basePlaneObs, angleDegrees: 91 })).toThrow(/angleDegrees must be between 0 and 90/);
    expect(withStudy({ ...baseStudy, levels: [{ ...baseLevel, observations: [basePlaneObs, basePlaneObs] }] })).toThrow(/Duplicate angle 25 in inclined plane level "coarse"/);
    expect(withPlaneObs({ ...basePlaneObs, state: "slide" })).toThrow(/state must be tied, stick, slip or open/);
    expect(withPlaneObs({ ...basePlaneObs, normalReaction: "x" })).toThrow(/normalReaction must be a finite number/);
    expect(withPlaneObs({ ...basePlaneObs, tangentialReaction: "x" })).toThrow(/tangentialReaction must be a finite number/);
    expect(withPlaneObs({ ...basePlaneObs, contactPressure: "x" })).toThrow(/contactPressure must be a finite number/);
    expect(withPlaneObs({ ...basePlaneObs, penetration: "x" })).toThrow(/penetration must be a finite number/);
    expect(withPlaneObs({ ...basePlaneObs, frictionDissipationIncrement: "x" })).toThrow(/frictionDissipationIncrement must be a finite number/);
    expect(withStudy({
      ...baseStudy,
      levels: [
        { id: "a", interfaceElements: 10, observations: [basePlaneObs] },
        { id: "b", interfaceElements: 20, observations: [{ ...basePlaneObs, angleDegrees: 26 }] },
      ],
    })).toThrow(/Inclined plane study "plane-friction" levels must share the same angle set/);

    const noInclined = evaluateContactVerification({ ...valid(), inclinedPlaneStudies: undefined });
    expect(noInclined.status).toBe("verified");
    expect(noInclined.summary).toMatchObject({ inclinedStudies: 0, inclinedLevels: 0, inclinedObservations: 0 });
    expect(noInclined.inclinedPlaneStudies).toEqual([]);

    const tool = contactVerificationTool();
    expect(tool.name).toBe("app__run_contact_verification");
    expect(tool.description).toMatch(/Never runs a solver, meshes, refines or writes files/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { contactPairs: number } };
    expect(output.status).toBe("verified");
    expect(output.summary.contactPairs).toBe(3);
  });
});
