/**
 * Particle and large-deformation validation (pure, Electron-free).
 *
 * Evaluates DEM drop/rebound histories (declared restitution vs rebound
 * height, kinetic/potential energy balance, particle loss, wall impulses) and
 * MPM column-collapse histories (material-point mass conservation, particle
 * loss, energy balance, wall impulses, normalized runout convergence across
 * mesh resolutions and optional reference runout). Method-specific assumptions
 * travel with each comparison, and missing values/losses are reported with
 * explicit reasons rather than zero-filled. Nothing is solved or written.
 */
import type { AppTool } from "../chat/appTools";

export interface ParticleTolerancesInput {
  restitutionPercent?: number;
  energyPercent?: number;
  massPercent?: number;
  particleLossPercent?: number;
  runoutDifferencePercent?: number;
}

export interface DemFrameInput {
  time: number;
  height: number;
  velocity: number;
  kineticEnergy?: number;
  potentialEnergy?: number;
  dissipatedEnergy?: number;
  particleCount?: number;
  wallImpulse?: number;
}
export interface DemInput {
  particleMass: number;
  gravity?: number;
  dropHeight: number;
  restitutionCoefficient: number;
  frames: DemFrameInput[];
}
export interface MpmFrameInput {
  time: number;
  kineticEnergy: number;
  potentialEnergy: number;
  materialPointMass?: number;
  particleCount?: number;
  dissipatedEnergy?: number;
  wallImpulse?: number;
}
export interface MpmResolutionInput {
  id?: string;
  meshSize: number;
  initialColumnHeight: number;
  runout: number;
  frames: MpmFrameInput[];
}
export interface MpmInput {
  resolutions: MpmResolutionInput[];
  referenceNormalizedRunout?: number;
}
export interface ParticleValidationOptions {
  dem?: DemInput;
  mpm?: MpmInput;
  tolerances?: ParticleTolerancesInput;
}

interface ParsedDemFrame {
  time: number;
  height: number;
  velocity: number;
  kineticEnergy?: number;
  potentialEnergy?: number;
  dissipatedEnergy: number;
  dissipatedEnergyProvided: boolean;
  particleCount?: number;
  wallImpulse?: number;
}
interface ParsedMpmFrame {
  time: number;
  kineticEnergy: number;
  potentialEnergy: number;
  materialPointMass?: number;
  particleCount?: number;
  dissipatedEnergy: number;
  dissipatedEnergyProvided: boolean;
  wallImpulse?: number;
}

export interface EnergyBalanceResult {
  initialTotalEnergy: number;
  maxResidual: number;
  maxResidualPercent: number | null;
  withinTolerance: boolean;
  dissipationSupplied: boolean;
  reason?: string;
}
export interface ParticleLossResult {
  available: boolean;
  reason?: string;
  initialCount: number | null;
  finalCount: number | null;
  minimumCount: number | null;
  lostCount: number | null;
  lostFractionPercent: number | null;
  withinTolerance: boolean | null;
}
export interface WallImpulseResult {
  available: boolean;
  partial: boolean;
  reason?: string;
  history: Array<{ time: number; wallImpulse: number }>;
  initial: number | null;
  final: number | null;
  totalChange: number | null;
}
export interface DemFrameResult {
  time: number;
  height: number;
  velocity: number;
  kineticEnergy: number;
  potentialEnergy: number;
  dissipatedEnergy: number;
  totalEnergy: number;
  energyBalanceResidual: number;
  energyBalanceResidualPercent: number | null;
  withinEnergyTolerance: boolean;
  particleCount: number | null;
  wallImpulse: number | null;
}
export interface DemResult {
  available: boolean;
  reason?: string;
  particleMass?: number;
  gravity?: number;
  dropHeight?: number;
  restitutionCoefficient?: number;
  predictedReboundHeight?: number;
  observedReboundHeight?: number | null;
  observedRestitutionCoefficient?: number | null;
  reboundHeightDifference?: number | null;
  reboundHeightDifferencePercent?: number | null;
  restitutionWithinTolerance?: boolean | null;
  restitutionReason?: string;
  impactIndex?: number | null;
  impactTime?: number | null;
  frames?: DemFrameResult[];
  energyBalance?: EnergyBalanceResult;
  particleLoss?: ParticleLossResult;
  wallImpulse?: WallImpulseResult;
  methodAssumptions?: string[];
  findings?: string[];
}
export interface MpmFrameResult {
  time: number;
  kineticEnergy: number;
  potentialEnergy: number;
  dissipatedEnergy: number;
  totalEnergy: number;
  energyBalanceResidual: number;
  energyBalanceResidualPercent: number | null;
  withinEnergyTolerance: boolean;
  wallImpulse: number | null;
}
export interface MpmMassFrameResult {
  time: number;
  materialPointMass: number;
  particleCount: number;
  totalMass: number;
  driftPercent: number | null;
}
export interface MpmMassBalanceResult {
  available: boolean;
  reason?: string;
  initialTotalMass: number | null;
  finalTotalMass: number | null;
  minTotalMass: number | null;
  maxTotalMass: number | null;
  maxDriftPercent: number | null;
  conserved: boolean | null;
  frames: MpmMassFrameResult[];
}
export interface MpmResolutionResult {
  id: string;
  meshSize: number;
  initialColumnHeight: number;
  runout: number;
  normalizedRunout: number;
  frames: MpmFrameResult[];
  energyBalance: EnergyBalanceResult;
  massBalance: MpmMassBalanceResult;
  particleLoss: ParticleLossResult;
  wallImpulse: WallImpulseResult;
  findings: string[];
}
export interface MpmRunoutComparison {
  fromResolutionId: string;
  toResolutionId: string;
  fromMeshSize: number;
  toMeshSize: number;
  fromNormalizedRunout: number;
  toNormalizedRunout: number;
  difference: number;
  relativeChangePercent: number | null;
  withinTolerance: boolean;
  reason?: string;
}
export interface MpmReferenceComparison {
  available: boolean;
  reason?: string;
  referenceNormalizedRunout: number | null;
  rows: Array<{
    resolutionId: string;
    meshSize: number;
    normalizedRunout: number;
    relativeErrorPercent: number | null;
    withinTolerance: boolean | null;
  }>;
  finestResolutionId: string | null;
  finestNormalizedRunout: number | null;
  finestRelativeErrorPercent: number | null;
  finestWithinTolerance: boolean | null;
}
export interface MpmResult {
  available: boolean;
  reason?: string;
  resolutions?: MpmResolutionResult[];
  successiveComparisons?: MpmRunoutComparison[];
  convergence?: {
    assessable: boolean;
    reason?: string;
    converged: boolean;
    finestResolutionId: string | null;
    finestMeshSize: number | null;
    finestNormalizedRunout: number | null;
    maxAbsoluteChangePercent: number | null;
    tolerancePercent: number;
  };
  referenceComparison?: MpmReferenceComparison;
  methodAssumptions?: string[];
  findings?: string[];
}
export interface ParticleValidationReport {
  version: 1;
  dem: DemResult;
  mpm: MpmResult;
  tolerances: {
    restitutionPercent: number;
    energyPercent: number;
    massPercent: number;
    particleLossPercent: number;
    runoutDifferencePercent: number;
  };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;
const integerNonNegative = (value: unknown): value is number => finite(value) && Number.isInteger(value) && value >= 0;

const DEM_ASSUMPTIONS = [
  "DEM drop/rebound is a single-particle drop from dropHeight with declared restitution coefficient e; frames track height and velocity (positive upward) in strictly time order under gravity.",
  "Impact is the earliest frame at minimum height; observed rebound height is the maximum height in frames strictly after impact, and observed restitution is sqrt(reboundHeight / dropHeight). Predicted rebound height = e² × dropHeight; relative difference percent = 100 × (observed − predicted) / predicted (near-zero predicted values use an absolute 1e-9 check).",
  "Frame kinetic energy is 0.5 m v² and potential energy is m g h unless supplied explicitly; dissipatedEnergy is treated as cumulative energy removed by that frame (default 0). Energy balance residual = (KE + PE + dissipated) − initial (KE + PE).",
  "Particle loss requires particleCount on every frame; otherwise it is reported unavailable with the reason. Wall impulses are tracked per supplied frame and marked partial when frames omit them.",
];
const MPM_ASSUMPTIONS = [
  "MPM column-collapse histories are explicit resolution records with meshSize, initialColumnHeight, runout and per-frame kinetic/potential energy; normalized runout is runout / initialColumnHeight.",
  "Material-point mass conservation requires both materialPointMass and particleCount on every frame; totalMass = materialPointMass × particleCount and mass drift is relative to the first frame. Particle loss = initialCount − minimumCount across frames.",
  "Energy balance residual = (KE + PE + dissipated) − initial (KE + PE); dissipatedEnergy is cumulative and defaults to 0. Missing dissipation when a residual exceeds tolerance is reported as unresolved dissipation/material-point loss.",
  "Resolutions are compared coarse→fine by descending meshSize; successive normalized-runout change is 100 × (fine − coarse) / max(|fine|, |coarse|), and the optional referenceNormalizedRunout comparison uses relative error against the declared reference.",
];

function parseTolerances(raw: unknown): Required<{ restitutionPercent: number; energyPercent: number; massPercent: number; particleLossPercent: number; runoutDifferencePercent: number }> {
  if (raw === undefined) {
    return { restitutionPercent: 2, energyPercent: 1, massPercent: 1, particleLossPercent: 0, runoutDifferencePercent: 5 };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("tolerances must be an object when given.");
  const record = raw as Record<string, unknown>;
  const pick = (key: keyof ParticleTolerancesInput, fallback: number): number => {
    if (record[key] === undefined) return fallback;
    if (!nonNegative(record[key])) throw new Error(`tolerances.${key} must be a non-negative finite number.`);
    return record[key] as number;
  };
  return {
    restitutionPercent: pick("restitutionPercent", 2),
    energyPercent: pick("energyPercent", 1),
    massPercent: pick("massPercent", 1),
    particleLossPercent: pick("particleLossPercent", 0),
    runoutDifferencePercent: pick("runoutDifferencePercent", 5),
  };
}

function evaluateDem(rawDem: DemInput, tolerances: ReturnType<typeof parseTolerances>): { result: DemResult; findings: string[] } {
  if (!rawDem || typeof rawDem !== "object" || Array.isArray(rawDem)) throw new Error("dem must be an object when given.");
  const dem = rawDem as unknown as Record<string, unknown>;
  if (!positive(dem.particleMass)) throw new Error("dem.particleMass must be a positive finite number.");
  let gravity = 9.80665;
  if (dem.gravity !== undefined) {
    if (!positive(dem.gravity)) throw new Error("dem.gravity must be a positive finite number when given.");
    gravity = dem.gravity as number;
  }
  if (!positive(dem.dropHeight)) throw new Error("dem.dropHeight must be a positive finite number.");
  if (!finite(dem.restitutionCoefficient) || dem.restitutionCoefficient < 0 || dem.restitutionCoefficient > 1) {
    throw new Error("dem.restitutionCoefficient must satisfy 0 <= e <= 1.");
  }
  const particleMass = dem.particleMass as number;
  const dropHeight = dem.dropHeight as number;
  const restitutionCoefficient = dem.restitutionCoefficient as number;
  if (!Array.isArray(dem.frames) || dem.frames.length < 2) throw new Error("dem.frames needs at least two frames.");
  if (dem.frames.length > 100000) throw new Error("dem.frames is limited to 100000 entries.");
  let previousTime: number | null = null;
  const parsed: ParsedDemFrame[] = dem.frames.map((raw, index) => {
    const path = `dem.frames[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const frame = raw as Record<string, unknown>;
    if (!finite(frame.time)) throw new Error(`${path}.time must be a finite number.`);
    if (!finite(frame.height)) throw new Error(`${path}.height must be a finite number.`);
    if (!finite(frame.velocity)) throw new Error(`${path}.velocity must be a finite number.`);
    const time = frame.time as number;
    if (previousTime !== null && time <= previousTime) throw new Error("dem.frames times must be strictly increasing.");
    previousTime = time;
    const out: ParsedDemFrame = {
      time, height: frame.height as number, velocity: frame.velocity as number,
      dissipatedEnergy: 0, dissipatedEnergyProvided: false,
    };
    if (frame.kineticEnergy !== undefined) {
      if (!finite(frame.kineticEnergy)) throw new Error(`${path}.kineticEnergy must be a finite number when given.`);
      out.kineticEnergy = frame.kineticEnergy as number;
    }
    if (frame.potentialEnergy !== undefined) {
      if (!finite(frame.potentialEnergy)) throw new Error(`${path}.potentialEnergy must be a finite number when given.`);
      out.potentialEnergy = frame.potentialEnergy as number;
    }
    if (frame.dissipatedEnergy !== undefined) {
      if (!nonNegative(frame.dissipatedEnergy)) throw new Error(`${path}.dissipatedEnergy must be a non-negative finite number when given.`);
      out.dissipatedEnergy = frame.dissipatedEnergy as number;
      out.dissipatedEnergyProvided = true;
    }
    if (frame.particleCount !== undefined) {
      if (!integerNonNegative(frame.particleCount)) throw new Error(`${path}.particleCount must be a non-negative integer when given.`);
      out.particleCount = frame.particleCount as number;
    }
    if (frame.wallImpulse !== undefined) {
      if (!finite(frame.wallImpulse)) throw new Error(`${path}.wallImpulse must be a finite number when given.`);
      out.wallImpulse = frame.wallImpulse as number;
    }
    return out;
  });

  const derived = parsed.map(frame => ({
    ...frame,
    kineticEnergy: frame.kineticEnergy ?? 0.5 * particleMass * frame.velocity ** 2,
    potentialEnergy: frame.potentialEnergy ?? particleMass * gravity * frame.height,
  }));
  const initialTotal = derived[0].kineticEnergy + derived[0].potentialEnergy;
  const dissipationSupplied = derived.some(frame => frame.dissipatedEnergyProvided);
  const frames: DemFrameResult[] = [];
  for (const frame of derived) {
    const totalEnergy = frame.kineticEnergy + frame.potentialEnergy;
    const residual = totalEnergy + frame.dissipatedEnergy - initialTotal;
    let residualPercent: number | null = null;
    let within: boolean;
    if (Math.abs(initialTotal) <= 1e-12) {
      within = Math.abs(residual) <= 1e-9;
    } else {
      residualPercent = (Math.abs(residual) / Math.abs(initialTotal)) * 100;
      within = residualPercent <= tolerances.energyPercent;
    }
    frames.push({
      time: round(frame.time), height: round(frame.height), velocity: round(frame.velocity),
      kineticEnergy: round(frame.kineticEnergy), potentialEnergy: round(frame.potentialEnergy),
      dissipatedEnergy: round(frame.dissipatedEnergy), totalEnergy: round(totalEnergy),
      energyBalanceResidual: round(residual),
      energyBalanceResidualPercent: residualPercent === null ? null : round(residualPercent),
      withinEnergyTolerance: within,
      particleCount: frame.particleCount ?? null,
      wallImpulse: frame.wallImpulse ?? null,
    });
  }
  const maxResidual = Math.max(...derived.map(frame => Math.abs(frame.kineticEnergy + frame.potentialEnergy + frame.dissipatedEnergy - initialTotal)));
  const maxResidualPercent = Math.abs(initialTotal) <= 1e-12
    ? null
    : Math.max(...derived.map(frame => (Math.abs(frame.kineticEnergy + frame.potentialEnergy + frame.dissipatedEnergy - initialTotal) / Math.abs(initialTotal)) * 100));
  const energyWithin = frames.every(frame => frame.withinEnergyTolerance);
  let energyReason: string | undefined;
  if (maxResidualPercent === null) energyReason = "Initial total energy is near zero; relative balance residual is undefined; absolute residual is compared with 1e-9.";
  else if (!energyWithin) energyReason = `Maximum energy-balance residual ${round(maxResidualPercent)}% exceeds tolerance ${tolerances.energyPercent}%.`;
  const energyBalance: EnergyBalanceResult = {
    initialTotalEnergy: round(initialTotal), maxResidual: round(maxResidual),
    maxResidualPercent: maxResidualPercent === null ? null : round(maxResidualPercent),
    withinTolerance: energyWithin, dissipationSupplied,
    ...(energyReason ? { reason: energyReason } : {}),
  };

  // Rebound restitution.
  let impactIndex: number | null = null;
  let minHeight = Number.POSITIVE_INFINITY;
  for (let index = 0; index < derived.length; index++) {
    if (derived[index].height < minHeight) { minHeight = derived[index].height; impactIndex = index; }
  }
  const predictedReboundHeight = restitutionCoefficient ** 2 * dropHeight;
  let observedReboundHeight: number | null = null;
  let observedRestitutionCoefficient: number | null = null;
  let reboundHeightDifference: number | null = null;
  let reboundHeightDifferencePercent: number | null = null;
  let restitutionWithinTolerance: boolean | null = null;
  let restitutionReason: string | undefined;
  if (impactIndex !== null && impactIndex < derived.length - 1) {
    const afterImpact = derived.slice(impactIndex + 1).map(frame => frame.height);
    const reboundHeight = Math.max(...afterImpact);
    observedReboundHeight = reboundHeight;
    if (reboundHeight < 0) {
      restitutionReason = "Rebound height after impact is negative; observed restitution is undefined.";
    } else {
      observedRestitutionCoefficient = Math.sqrt(reboundHeight / dropHeight);
      reboundHeightDifference = reboundHeight - predictedReboundHeight;
      if (predictedReboundHeight > 1e-12) {
        reboundHeightDifferencePercent = (reboundHeightDifference / predictedReboundHeight) * 100;
        restitutionWithinTolerance = Math.abs(reboundHeightDifferencePercent) <= tolerances.restitutionPercent;
      } else {
        const within = Math.abs(reboundHeightDifference) <= 1e-9;
        restitutionWithinTolerance = within;
        if (!within) restitutionReason = `Predicted rebound height is zero; absolute difference ${round(reboundHeightDifference)} exceeds 1e-9.`;
      }
      if (restitutionWithinTolerance === false && !restitutionReason) {
        restitutionReason = `Observed rebound height ${round(reboundHeight)} differs from predicted ${round(predictedReboundHeight)} by ${round(reboundHeightDifferencePercent ?? 0)}% (tolerance ${tolerances.restitutionPercent}%).`;
      }
    }
  } else {
    restitutionReason = "No frame after impact; rebound height and restitution comparison are unavailable.";
  }

  // Particle loss.
  const allCounts = derived.every(frame => frame.particleCount !== undefined);
  const missingCountFrames = derived.length - derived.filter(frame => frame.particleCount !== undefined).length;
  const particleCounts = derived.map(frame => frame.particleCount).filter((value): value is number => value !== undefined);
  const initialCount = particleCounts.length > 0 ? particleCounts[0] : null;
  const finalCount = particleCounts.length > 0 ? particleCounts[particleCounts.length - 1] : null;
  const minimumCount = particleCounts.length > 0 ? Math.min(...particleCounts) : null;
  const lostCount = initialCount !== null && minimumCount !== null ? initialCount - minimumCount : null;
  const lostFractionPercent = initialCount !== null && lostCount !== null
    ? (initialCount > 0 ? (lostCount / initialCount) * 100 : null)
    : null;
  let particleLoss: ParticleLossResult;
  if (!allCounts) {
    particleLoss = {
      available: false,
      reason: `particleCount is missing on ${missingCountFrames} frame(s); particle loss is unresolved.`,
      initialCount, finalCount, minimumCount, lostCount, lostFractionPercent, withinTolerance: null,
    };
  } else {
    const within = lostFractionPercent !== null ? lostFractionPercent <= tolerances.particleLossPercent : lostCount === 0;
    particleLoss = {
      available: true, initialCount, finalCount, minimumCount, lostCount, lostFractionPercent: lostFractionPercent === null ? null : round(lostFractionPercent),
      withinTolerance: within,
      ...(lostFractionPercent === null ? { reason: "Initial particle count is zero; relative particle loss is undefined." } : {}),
    };
  }

  // Wall impulses.
  const providedImpulses = derived.filter(frame => frame.wallImpulse !== undefined).map(frame => ({ time: round(frame.time), wallImpulse: round(frame.wallImpulse as number) }));
  const wallImpulse: WallImpulseResult = {
    available: providedImpulses.length > 0, partial: providedImpulses.length > 0 && providedImpulses.length < derived.length,
    history: providedImpulses,
    initial: providedImpulses.length > 0 ? providedImpulses[0].wallImpulse : null,
    final: providedImpulses.length > 0 ? providedImpulses[providedImpulses.length - 1].wallImpulse : null,
    totalChange: providedImpulses.length > 0 ? round(providedImpulses[providedImpulses.length - 1].wallImpulse - providedImpulses[0].wallImpulse) : null,
  };
  if (providedImpulses.length === 0) wallImpulse.reason = "No wallImpulse values were supplied for the DEM frames; wall impulse tracking is unavailable.";
  else if (wallImpulse.partial) wallImpulse.reason = `wallImpulse is missing on ${derived.length - providedImpulses.length} frame(s); tracking covers supplied frames only.`;

  const findings: string[] = [];
  findings.push(`DEM rebound: dropHeight = ${round(dropHeight)} m, particleMass = ${round(particleMass)} kg, gravity = ${round(gravity)} m/s², declared restitution e = ${round(restitutionCoefficient)}; predicted rebound height = ${round(predictedReboundHeight)} m, observed rebound height = ${observedReboundHeight === null ? "n/a" : `${round(observedReboundHeight)} m`}, observed restitution = ${observedRestitutionCoefficient === null ? "n/a" : round(observedRestitutionCoefficient)}.`);
  if (restitutionWithinTolerance === true) {
    findings.push(`DEM restitution comparison passed: rebound height ${round(observedReboundHeight as number)} m is within ${tolerances.restitutionPercent}% of predicted ${round(predictedReboundHeight)} m (difference ${round(reboundHeightDifference ?? 0)} m${reboundHeightDifferencePercent === null ? "" : `, ${round(reboundHeightDifferencePercent)}%`}).`);
  } else if (restitutionWithinTolerance === false) {
    findings.push(`DEM restitution comparison failed: ${restitutionReason}`);
  } else {
    findings.push(`DEM restitution comparison unavailable: ${restitutionReason}`);
  }
  if (energyBalance.withinTolerance) {
    findings.push(`DEM energy balance within tolerance ${tolerances.energyPercent}%: max residual ${round(maxResidual)} (${energyBalance.maxResidualPercent === null ? "relative residual unavailable" : `${round(energyBalance.maxResidualPercent)}%`}).`);
  } else {
    findings.push(`DEM energy balance residual ${round(maxResidual)} (${energyBalance.maxResidualPercent === null ? "relative residual unavailable" : `${round(energyBalance.maxResidualPercent)}%`}) exceeds tolerance ${tolerances.energyPercent}%${energyBalance.dissipationSupplied ? "; check supplied dissipatedEnergy and particle loss." : "; dissipatedEnergy was not supplied, so unresolved collision dissipation or particle loss may explain the gap."}`);
  }
  if (particleLoss.available) {
    findings.push(`DEM particle loss: initial ${initialCount}, minimum ${minimumCount}, final ${finalCount}, lost ${lostCount}${particleLoss.lostFractionPercent === null ? "" : ` (${round(particleLoss.lostFractionPercent)}%)`}${particleLoss.withinTolerance ? "" : ` exceeds particle-loss tolerance ${tolerances.particleLossPercent}%`}.`);
  } else {
    findings.push(`DEM particle loss unresolved: ${particleLoss.reason}`);
  }
  if (wallImpulse.available) {
    if (wallImpulse.partial) findings.push(`DEM wall impulse tracking is partial: ${wallImpulse.reason}`);
    else findings.push(`DEM wall impulse tracked across ${wallImpulse.history.length} frame(s): initial ${round(wallImpulse.initial as number)}, final ${round(wallImpulse.final as number)}, change ${round(wallImpulse.totalChange as number)}.`);
  } else {
    findings.push(`DEM wall impulse unavailable: ${wallImpulse.reason}`);
  }

  return {
    result: {
      available: true,
      particleMass: round(particleMass), gravity: round(gravity), dropHeight: round(dropHeight),
      restitutionCoefficient: round(restitutionCoefficient), predictedReboundHeight: round(predictedReboundHeight),
      observedReboundHeight: observedReboundHeight === null ? null : round(observedReboundHeight),
      observedRestitutionCoefficient: observedRestitutionCoefficient === null ? null : round(observedRestitutionCoefficient),
      reboundHeightDifference: reboundHeightDifference === null ? null : round(reboundHeightDifference),
      reboundHeightDifferencePercent: reboundHeightDifferencePercent === null ? null : round(reboundHeightDifferencePercent),
      restitutionWithinTolerance, ...(restitutionReason ? { restitutionReason } : {}),
      impactIndex, impactTime: impactIndex === null ? null : round(derived[impactIndex].time),
      frames, energyBalance, particleLoss, wallImpulse,
      methodAssumptions: [...DEM_ASSUMPTIONS], findings: [...new Set(findings)],
    },
    findings,
  };
}

function evaluateMpm(rawMpm: MpmInput, tolerances: ReturnType<typeof parseTolerances>): { result: MpmResult; findings: string[] } {
  if (!rawMpm || typeof rawMpm !== "object" || Array.isArray(rawMpm)) throw new Error("mpm must be an object when given.");
  const mpm = rawMpm as unknown as Record<string, unknown>;
  if (!Array.isArray(mpm.resolutions) || mpm.resolutions.length < 1) throw new Error("mpm.resolutions needs at least one resolution.");
  if (mpm.resolutions.length > 50) throw new Error("mpm.resolutions is limited to 50 entries.");
  let referenceNormalizedRunout: number | null = null;
  if (mpm.referenceNormalizedRunout !== undefined) {
    if (!positive(mpm.referenceNormalizedRunout)) throw new Error("mpm.referenceNormalizedRunout must be a positive finite number when given.");
    referenceNormalizedRunout = mpm.referenceNormalizedRunout as number;
  }
  const ids = new Set<string>();
  const meshSizes = new Set<number>();
  const findings: string[] = [];
  const resolutions: MpmResolutionResult[] = [];
  for (let rIndex = 0; rIndex < mpm.resolutions.length; rIndex++) {
    const rawRes = mpm.resolutions[rIndex];
    const path = `mpm.resolutions[${rIndex}]`;
    if (!rawRes || typeof rawRes !== "object" || Array.isArray(rawRes)) throw new Error(`${path} must be an object.`);
    const record = rawRes as Record<string, unknown>;
    const id = record.id === undefined ? `resolution-${rIndex + 1}` : (typeof record.id === "string" && record.id.trim() && record.id.length <= 80 ? record.id.trim() : (() => { throw new Error(`${path}.id must be a non-empty string up to 80 characters when given.`); })());
    if (ids.has(id)) throw new Error(`Duplicate mpm resolution id "${id}".`);
    ids.add(id);
    if (!positive(record.meshSize)) throw new Error(`${path}.meshSize must be a positive finite number.`);
    const meshSize = record.meshSize as number;
    if (meshSizes.has(meshSize)) throw new Error(`mpm.resolutions repeats meshSize ${meshSize}.`);
    meshSizes.add(meshSize);
    if (!positive(record.initialColumnHeight)) throw new Error(`${path}.initialColumnHeight must be a positive finite number.`);
    if (!nonNegative(record.runout)) throw new Error(`${path}.runout must be a non-negative finite number.`);
    const initialColumnHeight = record.initialColumnHeight as number;
    const runout = record.runout as number;
    const normalizedRunout = runout / initialColumnHeight;
    if (!Array.isArray(record.frames) || record.frames.length < 2) throw new Error(`${path}.frames needs at least two frames.`);
    if (record.frames.length > 100000) throw new Error(`${path}.frames is limited to 100000 entries.`);
    let previousTime: number | null = null;
    const parsedFrames: ParsedMpmFrame[] = record.frames.map((raw, index) => {
      const fPath = `${path}.frames[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${fPath} must be an object.`);
      const frame = raw as Record<string, unknown>;
      if (!finite(frame.time)) throw new Error(`${fPath}.time must be a finite number.`);
      const time = frame.time as number;
      if (previousTime !== null && time <= previousTime) throw new Error(`${path}.frames times must be strictly increasing.`);
      previousTime = time;
      if (!nonNegative(frame.kineticEnergy)) throw new Error(`${fPath}.kineticEnergy must be a non-negative finite number.`);
      if (!finite(frame.potentialEnergy)) throw new Error(`${fPath}.potentialEnergy must be a finite number.`);
      const out: ParsedMpmFrame = {
        time, kineticEnergy: frame.kineticEnergy as number, potentialEnergy: frame.potentialEnergy as number,
        dissipatedEnergy: 0, dissipatedEnergyProvided: false,
      };
      if (frame.dissipatedEnergy !== undefined) {
        if (!nonNegative(frame.dissipatedEnergy)) throw new Error(`${fPath}.dissipatedEnergy must be a non-negative finite number when given.`);
        out.dissipatedEnergy = frame.dissipatedEnergy as number;
        out.dissipatedEnergyProvided = true;
      }
      if (frame.materialPointMass !== undefined) {
        if (!positive(frame.materialPointMass)) throw new Error(`${fPath}.materialPointMass must be a positive finite number when given.`);
        out.materialPointMass = frame.materialPointMass as number;
      }
      if (frame.particleCount !== undefined) {
        if (!integerNonNegative(frame.particleCount)) throw new Error(`${fPath}.particleCount must be a non-negative integer when given.`);
        out.particleCount = frame.particleCount as number;
      }
      if (frame.wallImpulse !== undefined) {
        if (!finite(frame.wallImpulse)) throw new Error(`${fPath}.wallImpulse must be a finite number when given.`);
        out.wallImpulse = frame.wallImpulse as number;
      }
      return out;
    });

    const resFindings: string[] = [];
    const initialTotal = parsedFrames[0].kineticEnergy + parsedFrames[0].potentialEnergy;
    const dissipationSupplied = parsedFrames.some(frame => frame.dissipatedEnergyProvided);
    const frameResults: MpmFrameResult[] = [];
    for (const frame of parsedFrames) {
      const totalEnergy = frame.kineticEnergy + frame.potentialEnergy;
      const residual = totalEnergy + frame.dissipatedEnergy - initialTotal;
      let residualPercent: number | null = null;
      let within: boolean;
      if (Math.abs(initialTotal) <= 1e-12) within = Math.abs(residual) <= 1e-9;
      else { residualPercent = (Math.abs(residual) / Math.abs(initialTotal)) * 100; within = residualPercent <= tolerances.energyPercent; }
      frameResults.push({
        time: round(frame.time), kineticEnergy: round(frame.kineticEnergy), potentialEnergy: round(frame.potentialEnergy),
        dissipatedEnergy: round(frame.dissipatedEnergy), totalEnergy: round(totalEnergy),
        energyBalanceResidual: round(residual),
        energyBalanceResidualPercent: residualPercent === null ? null : round(residualPercent),
        withinEnergyTolerance: within,
        wallImpulse: frame.wallImpulse ?? null,
      });
    }
    const maxResidual = Math.max(...parsedFrames.map(frame => Math.abs(frame.kineticEnergy + frame.potentialEnergy + frame.dissipatedEnergy - initialTotal)));
    const maxResidualPercent = Math.abs(initialTotal) <= 1e-12
      ? null
      : Math.max(...parsedFrames.map(frame => (Math.abs(frame.kineticEnergy + frame.potentialEnergy + frame.dissipatedEnergy - initialTotal) / Math.abs(initialTotal)) * 100));
    const energyWithin = frameResults.every(frame => frame.withinEnergyTolerance);
    let energyReason: string | undefined;
    if (maxResidualPercent === null) energyReason = "Initial total energy is near zero; relative balance residual is undefined; absolute residual is compared with 1e-9.";
    else if (!energyWithin) energyReason = `Maximum energy-balance residual ${round(maxResidualPercent)}% exceeds tolerance ${tolerances.energyPercent}%.`;
    const energyBalance: EnergyBalanceResult = {
      initialTotalEnergy: round(initialTotal), maxResidual: round(maxResidual),
      maxResidualPercent: maxResidualPercent === null ? null : round(maxResidualPercent),
      withinTolerance: energyWithin, dissipationSupplied,
      ...(energyReason ? { reason: energyReason } : {}),
    };

    // Material-point mass conservation.
    const massComplete = parsedFrames.every(frame => frame.materialPointMass !== undefined && frame.particleCount !== undefined);
    let massBalance: MpmMassBalanceResult;
    if (!massComplete) {
      const missingMass = parsedFrames.filter(frame => frame.materialPointMass === undefined).length;
      const missingCount = parsedFrames.filter(frame => frame.particleCount === undefined).length;
      const parts: string[] = [];
      if (missingMass > 0) parts.push(`materialPointMass missing on ${missingMass} frame(s)`);
      if (missingCount > 0) parts.push(`particleCount missing on ${missingCount} frame(s)`);
      massBalance = {
        available: false, reason: `${parts.join("; ")}; material-point mass conservation is unresolved.`,
        initialTotalMass: null, finalTotalMass: null, minTotalMass: null, maxTotalMass: null,
        maxDriftPercent: null, conserved: null, frames: [],
      };
    } else {
      const masses = parsedFrames.map(frame => (frame.materialPointMass as number) * (frame.particleCount as number));
      const initialMass = masses[0];
      const finalMass = masses[masses.length - 1];
      const minMass = Math.min(...masses);
      const maxMass = Math.max(...masses);
      const driftPercents = masses.map(mass => initialMass > 0 ? (Math.abs(mass - initialMass) / initialMass) * 100 : null);
      const maxDrift = initialMass > 0 ? Math.max(...driftPercents.map(value => value as number)) : null;
      const conserved = maxDrift !== null ? maxDrift <= tolerances.massPercent : masses.every(mass => Math.abs(mass - initialMass) <= 1e-9);
      massBalance = {
        available: true, initialTotalMass: round(initialMass), finalTotalMass: round(finalMass),
        minTotalMass: round(minMass), maxTotalMass: round(maxMass),
        maxDriftPercent: maxDrift === null ? null : round(maxDrift), conserved,
        ...(initialMass <= 0 ? { reason: "Initial total material-point mass is zero; relative mass drift is undefined." } : {}),
        frames: parsedFrames.map((frame, index) => ({
          time: round(frame.time), materialPointMass: round(frame.materialPointMass as number),
          particleCount: frame.particleCount as number, totalMass: round(masses[index]),
          driftPercent: driftPercents[index] === null ? null : round(driftPercents[index] as number),
        })),
      };
    }

    // Particle loss.
    const countComplete = parsedFrames.every(frame => frame.particleCount !== undefined);
    let particleLoss: ParticleLossResult;
    if (!countComplete) {
      const missingCount = parsedFrames.filter(frame => frame.particleCount === undefined).length;
      particleLoss = {
        available: false, reason: `particleCount is missing on ${missingCount} frame(s); material-point loss is unresolved.`,
        initialCount: null, finalCount: null, minimumCount: null, lostCount: null, lostFractionPercent: null, withinTolerance: null,
      };
    } else {
      const counts = parsedFrames.map(frame => frame.particleCount as number);
      const initialCount = counts[0];
      const finalCount = counts[counts.length - 1];
      const minimumCount = Math.min(...counts);
      const lostCount = initialCount - minimumCount;
      const lostFraction = initialCount > 0 ? (lostCount / initialCount) * 100 : null;
      const within = lostFraction !== null ? lostFraction <= tolerances.particleLossPercent : lostCount === 0;
      particleLoss = {
        available: true, initialCount, finalCount, minimumCount, lostCount,
        lostFractionPercent: lostFraction === null ? null : round(lostFraction), withinTolerance: within,
        ...(initialCount === 0 ? { reason: "Initial particle count is zero; relative material-point loss is undefined." } : {}),
      };
    }

    // Wall impulse.
    const impulseRows = parsedFrames.filter(frame => frame.wallImpulse !== undefined).map(frame => ({ time: round(frame.time), wallImpulse: round(frame.wallImpulse as number) }));
    const wallImpulse: WallImpulseResult = {
      available: impulseRows.length > 0, partial: impulseRows.length > 0 && impulseRows.length < parsedFrames.length,
      history: impulseRows,
      initial: impulseRows.length > 0 ? impulseRows[0].wallImpulse : null,
      final: impulseRows.length > 0 ? impulseRows[impulseRows.length - 1].wallImpulse : null,
      totalChange: impulseRows.length > 0 ? round(impulseRows[impulseRows.length - 1].wallImpulse - impulseRows[0].wallImpulse) : null,
    };
    if (impulseRows.length === 0) wallImpulse.reason = "No wallImpulse values were supplied for the MPM frames; wall impulse tracking is unavailable.";
    else if (wallImpulse.partial) wallImpulse.reason = `wallImpulse is missing on ${parsedFrames.length - impulseRows.length} frame(s); tracking covers supplied frames only.`;

    resFindings.push(`MPM resolution ${id} (meshSize ${round(meshSize)}): initialColumnHeight ${round(initialColumnHeight)}, runout ${round(runout)}, normalized runout ${round(normalizedRunout)}.`);
    if (energyBalance.withinTolerance) resFindings.push(`MPM ${id} energy balance within tolerance ${tolerances.energyPercent}%: max residual ${round(maxResidual)} (${energyBalance.maxResidualPercent === null ? "relative residual unavailable" : `${round(energyBalance.maxResidualPercent)}%`}).`);
    else resFindings.push(`MPM ${id} energy balance residual ${round(maxResidual)} (${energyBalance.maxResidualPercent === null ? "relative residual unavailable" : `${round(energyBalance.maxResidualPercent)}%`}) exceeds tolerance ${tolerances.energyPercent}%${energyBalance.dissipationSupplied ? "; check supplied dissipatedEnergy, wall work and particle loss." : "; dissipatedEnergy was not supplied, so unresolved dissipation or particle loss may explain the gap."}`);
    if (massBalance.available) {
      resFindings.push(`MPM ${id} material-point mass: initial ${round(massBalance.initialTotalMass as number)}, minimum ${round(massBalance.minTotalMass as number)}, maximum ${round(massBalance.maxTotalMass as number)}, final ${round(massBalance.finalTotalMass as number)}; max drift ${massBalance.maxDriftPercent === null ? "n/a" : `${round(massBalance.maxDriftPercent)}%`}${massBalance.conserved ? ` within tolerance ${tolerances.massPercent}%` : ` exceeds tolerance ${tolerances.massPercent}%`}.`);
    } else {
      resFindings.push(`MPM ${id} material-point mass unresolved: ${massBalance.reason}`);
    }
    if (particleLoss.available) {
      resFindings.push(`MPM ${id} particle loss: initial ${particleLoss.initialCount}, minimum ${particleLoss.minimumCount}, final ${particleLoss.finalCount}, lost ${particleLoss.lostCount}${particleLoss.lostFractionPercent === null ? "" : ` (${round(particleLoss.lostFractionPercent)}%)`}${particleLoss.withinTolerance ? "" : ` exceeds particle-loss tolerance ${tolerances.particleLossPercent}%`}.`);
    } else {
      resFindings.push(`MPM ${id} particle loss unresolved: ${particleLoss.reason}`);
    }
    if (wallImpulse.available) {
      if (wallImpulse.partial) resFindings.push(`MPM ${id} wall impulse tracking is partial: ${wallImpulse.reason}`);
      else resFindings.push(`MPM ${id} wall impulse tracked across ${wallImpulse.history.length} frame(s): initial ${round(wallImpulse.initial as number)}, final ${round(wallImpulse.final as number)}, change ${round(wallImpulse.totalChange as number)}.`);
    } else {
      resFindings.push(`MPM ${id} wall impulse unavailable: ${wallImpulse.reason}`);
    }
    resolutions.push({
      id, meshSize: round(meshSize), initialColumnHeight: round(initialColumnHeight), runout: round(runout),
      normalizedRunout: round(normalizedRunout), frames: frameResults, energyBalance, massBalance, particleLoss, wallImpulse,
      findings: [...new Set(resFindings)],
    });
    findings.push(...resFindings);
  }

  const sortedCoarseToFine = [...resolutions].sort((a, b) => b.meshSize - a.meshSize);
  const successiveComparisons: MpmRunoutComparison[] = [];
  for (let index = 1; index < sortedCoarseToFine.length; index++) {
    const from = sortedCoarseToFine[index - 1];
    const to = sortedCoarseToFine[index];
    const difference = to.normalizedRunout - from.normalizedRunout;
    const denom = Math.max(Math.abs(from.normalizedRunout), Math.abs(to.normalizedRunout));
    let relative: number | null = null;
    let within = false;
    let reason: string | undefined;
    if (denom <= 1e-12) {
      reason = "Both normalized runouts are near zero; relative change is undefined.";
    } else {
      relative = (difference / denom) * 100;
      within = Math.abs(relative) <= tolerances.runoutDifferencePercent;
    }
    successiveComparisons.push({
      fromResolutionId: from.id, toResolutionId: to.id,
      fromMeshSize: from.meshSize, toMeshSize: to.meshSize,
      fromNormalizedRunout: from.normalizedRunout, toNormalizedRunout: to.normalizedRunout,
      difference: round(difference),
      relativeChangePercent: relative === null ? null : round(relative),
      withinTolerance: within,
      ...(reason ? { reason } : {}),
    });
    if (within) findings.push(`MPM normalized runout ${from.id} → ${to.id} (meshSize ${from.meshSize} → ${to.meshSize}) changed by ${round(relative as number)}% (${round(difference)}) within tolerance ${tolerances.runoutDifferencePercent}%.`);
    else findings.push(`MPM normalized runout ${from.id} → ${to.id} (meshSize ${from.meshSize} → ${to.meshSize}) changed by ${relative === null ? "n/a" : `${round(relative)}%`} (${round(difference)})${reason ? `: ${reason}` : `, exceeding tolerance ${tolerances.runoutDifferencePercent}%.`}`);
  }
  let convergenceReason: string | undefined;
  let assessable = false;
  if (sortedCoarseToFine.length < 2) convergenceReason = "At least two resolutions are required to assess normalized-runout convergence.";
  else assessable = true;
  const maxAbsoluteChangePercent = successiveComparisons.some(row => row.relativeChangePercent !== null)
    ? Math.max(...successiveComparisons.map(row => Math.abs(row.relativeChangePercent ?? 0)))
    : null;
  const converged = assessable && successiveComparisons.every(row => row.withinTolerance);
  if (!converged && assessable && !successiveComparisons.every(row => row.withinTolerance)) {
    convergenceReason = `Normalized-runout change exceeds tolerance ${tolerances.runoutDifferencePercent}% between successive resolutions.`;
  }
  if (convergenceReason) findings.push(`MPM runout convergence: ${convergenceReason}`);
  else findings.push(`MPM runout convergence: ${sortedCoarseToFine.length} resolution(s), finest ${sortedCoarseToFine[sortedCoarseToFine.length - 1].id} normalized runout ${round(sortedCoarseToFine[sortedCoarseToFine.length - 1].normalizedRunout)}; converged = ${converged}.`);
  const finest = sortedCoarseToFine[sortedCoarseToFine.length - 1] ?? null;
  const convergence = {
    assessable, ...(convergenceReason ? { reason: convergenceReason } : {}), converged,
    finestResolutionId: finest?.id ?? null, finestMeshSize: finest?.meshSize ?? null,
    finestNormalizedRunout: finest?.normalizedRunout ?? null,
    maxAbsoluteChangePercent: maxAbsoluteChangePercent === null ? null : round(maxAbsoluteChangePercent),
    tolerancePercent: tolerances.runoutDifferencePercent,
  };

  let referenceComparison: MpmReferenceComparison;
  if (referenceNormalizedRunout === null) {
    referenceComparison = {
      available: false, reason: "No referenceNormalizedRunout was supplied; reference runout comparison is unavailable.",
      referenceNormalizedRunout: null,
      rows: sortedCoarseToFine.map(row => ({
        resolutionId: row.id, meshSize: row.meshSize, normalizedRunout: row.normalizedRunout,
        relativeErrorPercent: null, withinTolerance: null,
      })),
      finestResolutionId: finest?.id ?? null, finestNormalizedRunout: finest?.normalizedRunout ?? null,
      finestRelativeErrorPercent: null, finestWithinTolerance: null,
    };
    findings.push(referenceComparison.reason as string);
  } else {
    const rows = sortedCoarseToFine.map(row => {
      const relative = ((row.normalizedRunout - referenceNormalizedRunout) / referenceNormalizedRunout) * 100;
      const within = Math.abs(relative) <= tolerances.runoutDifferencePercent;
      return {
        resolutionId: row.id, meshSize: row.meshSize, normalizedRunout: row.normalizedRunout,
        relativeErrorPercent: round(relative), withinTolerance: within,
      };
    });
    const finestRow = rows[rows.length - 1] ?? null;
    referenceComparison = {
      available: true, referenceNormalizedRunout: round(referenceNormalizedRunout), rows,
      finestResolutionId: finest?.id ?? null, finestNormalizedRunout: finest?.normalizedRunout ?? null,
      finestRelativeErrorPercent: finestRow?.relativeErrorPercent ?? null,
      finestWithinTolerance: finestRow?.withinTolerance ?? null,
    };
    for (const row of rows) {
      findings.push(`MPM ${row.resolutionId} normalized runout ${round(row.normalizedRunout)} vs reference ${round(referenceNormalizedRunout)}: ${round(row.relativeErrorPercent as number)}% ${row.withinTolerance ? "within" : "outside"} tolerance ${tolerances.runoutDifferencePercent}%.`);
    }
  }

  return {
    result: {
      available: true, resolutions, successiveComparisons,
      convergence, referenceComparison,
      methodAssumptions: [...MPM_ASSUMPTIONS], findings: [...new Set(findings)],
    },
    findings,
  };
}

export function evaluateParticleValidation(options: ParticleValidationOptions): ParticleValidationReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Particle-validation arguments must be an object.");
  const tolerances = parseTolerances(options.tolerances);
  if (options.dem === undefined && options.mpm === undefined) throw new Error("At least one of dem or mpm must be supplied.");
  const globalFindings: string[] = [];

  let dem: DemResult;
  if (options.dem === undefined) {
    dem = {
      available: false, reason: "No DEM rebound case was supplied; restitution and particle-loss checks are unavailable.",
    };
    globalFindings.push(dem.reason as string);
  } else {
    const evaluated = evaluateDem(options.dem, tolerances);
    dem = evaluated.result;
    globalFindings.push(...evaluated.findings);
    if (!dem.particleLoss?.available) globalFindings.push(`DEM loss accounting is unresolved: ${dem.particleLoss?.reason}`);
  }

  let mpm: MpmResult;
  if (options.mpm === undefined) {
    mpm = {
      available: false, reason: "No MPM column-collapse case was supplied; mass, runout and particle-loss checks are unavailable.",
    };
    globalFindings.push(mpm.reason as string);
  } else {
    const evaluated = evaluateMpm(options.mpm, tolerances);
    mpm = evaluated.result;
    globalFindings.push(...evaluated.findings);
  }

  return {
    version: 1,
    dem, mpm, tolerances,
    findings: [...new Set(globalFindings)],
    formula: "DEM: predicted rebound height h_pred = e_declared² × dropHeight; observed rebound height is the maximum frame height after the earliest minimum-height (impact) frame; observed restitution e_obs = sqrt(h_rebound / dropHeight); relative rebound-height difference = 100 × (h_rebound − h_pred)/h_pred (absolute 1e-9 check when h_pred ≤ 1e-12). Frame KE = 0.5 m v² (or supplied), PE = m g h (or supplied), energy-balance residual = KE + PE + dissipatedEnergy − initialTotalEnergy; residual percent = 100 × |residual|/|initialTotalEnergy|. Particle loss = initialCount − minimumCount with lost fraction = 100 × lostCount/initialCount. MPM: normalized runout = runout / initialColumnHeight; total material-point mass = materialPointMass × particleCount; mass drift percent = 100 × |mass(t) − mass(0)|/mass(0); particle loss as above; energy balance identical with supplied cumulative dissipatedEnergy; successive normalized-runout change = 100 × (fine − coarse)/max(|fine|, |coarse|); reference relative error = 100 × (normalizedRunout − reference)/reference.",
    assumptions: [
      "DEM and MPM benchmarks are explicit histories supplied by the caller: frame heights/velocities/energies, wall impulses, particle counts, material-point masses, resolution meshSizes, runouts and optional reference runout. The tool validates/compares histories rather than running a particle or material-point solver.",
      ...DEM_ASSUMPTIONS,
      ...MPM_ASSUMPTIONS,
    ],
    exclusions: [
      "No DEM contact law, collision detection, MPM constitutive model, grid transfer, contact/friction or time integrator is executed; rebound, energy, mass and runout quantities are derived only from supplied frame records.",
      "DissipatedEnergy is taken as supplied cumulative energy removal; without it, energy-balance residuals are reported as unresolved dissipation/particle-loss gaps rather than assumed to be zero physically.",
      "Particle and material-point loss are only assessable when counts (and materialPointMass for MPM mass) are present on every frame; missing data is reported unavailable with a reason, never inferred or zero-filled.",
      "Wall impulse histories are tracked when supplied and flagged partial/unavailable otherwise; no wall force integration or impulse-momentum balance from velocities is reconstructed.",
      "MPM normalized-runout comparisons require at least two resolutions for convergence and a declared referenceNormalizedRunout for reference error; no reference value is invented, and near-zero denominators leave relative changes null with a reason.",
      "DEM drop/rebound assumes a single particle dropped from dropHeight onto a flat surface with earliest minimum height as impact; multi-particle, oblique-impact, rotating and aerodynamic-drag restitution are outside this check.",
    ],
  };
}

export function particleValidationTool(): AppTool {
  return {
    name: "app__run_particle_validation",
    description:
      "Read-only particle and large-deformation benchmark validation over explicit histories. DEM: compares rebound height/restitution against declared restitution, tracks kinetic/potential energy balance with optional cumulative dissipation, particle loss (unresolved when counts are missing), and wall impulses. MPM column collapse: tracks material-point mass conservation, particle loss, energy balance and wall impulses per frame, compares normalized runout (runout/initialColumnHeight) across successive resolutions coarse→fine and against an optional reference runout, and reports unresolved losses/balance errors. Carries method-specific assumptions with each comparison, returns findings/formula/assumptions/exclusions, never solves, invents losses or writes.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        tolerances: {
          type: "object", additionalProperties: false,
          properties: {
            restitutionPercent: { type: "number", minimum: 0 },
            energyPercent: { type: "number", minimum: 0 },
            massPercent: { type: "number", minimum: 0 },
            particleLossPercent: { type: "number", minimum: 0 },
            runoutDifferencePercent: { type: "number", minimum: 0 },
          },
        },
        dem: {
          type: "object", additionalProperties: false, required: ["particleMass", "dropHeight", "restitutionCoefficient", "frames"],
          properties: {
            particleMass: { type: "number", exclusiveMinimum: 0 },
            gravity: { type: "number", exclusiveMinimum: 0 },
            dropHeight: { type: "number", exclusiveMinimum: 0 },
            restitutionCoefficient: { type: "number", minimum: 0, maximum: 1 },
            frames: {
              type: "array", minItems: 2, maxItems: 100000,
              items: {
                type: "object", additionalProperties: false, required: ["time", "height", "velocity"],
                properties: {
                  time: { type: "number" }, height: { type: "number" }, velocity: { type: "number" },
                  kineticEnergy: { type: "number" }, potentialEnergy: { type: "number" },
                  dissipatedEnergy: { type: "number", minimum: 0 }, particleCount: { type: "integer", minimum: 0 },
                  wallImpulse: { type: "number" },
                },
              },
            },
          },
        },
        mpm: {
          type: "object", additionalProperties: false, required: ["resolutions"],
          properties: {
            referenceNormalizedRunout: { type: "number", exclusiveMinimum: 0 },
            resolutions: {
              type: "array", minItems: 1, maxItems: 50,
              items: {
                type: "object", additionalProperties: false, required: ["meshSize", "initialColumnHeight", "runout", "frames"],
                properties: {
                  id: { type: "string", minLength: 1 },
                  meshSize: { type: "number", exclusiveMinimum: 0 },
                  initialColumnHeight: { type: "number", exclusiveMinimum: 0 },
                  runout: { type: "number", minimum: 0 },
                  frames: {
                    type: "array", minItems: 2, maxItems: 100000,
                    items: {
                      type: "object", additionalProperties: false, required: ["time", "kineticEnergy", "potentialEnergy"],
                      properties: {
                        time: { type: "number" }, kineticEnergy: { type: "number", minimum: 0 },
                        potentialEnergy: { type: "number" }, materialPointMass: { type: "number", exclusiveMinimum: 0 },
                        particleCount: { type: "integer", minimum: 0 }, dissipatedEnergy: { type: "number", minimum: 0 },
                        wallImpulse: { type: "number" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateParticleValidation(args as unknown as ParticleValidationOptions),
  };
}
