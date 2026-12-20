/**
 * Mode tracking, modal participation and harmonic response (pure,
 * Electron-free).
 *
 * Pairs modes across design changes by mass-weighted modal assurance
 * (MAC = (φaᵀ W φb)² / ((φaᵀ W φa)(φbᵀ W φb))) over compatible degrees of
 * freedom. Frequency-degenerate mode groups are treated as subspaces with
 * principal cosines and a subspace MAC, so repeated modes may rotate inside
 * their subspace without corrupting individual pairings. Individual pairing is
 * greedy by descending MAC, flags ambiguous pairings (near-tied candidates)
 * and mode crossings (frequency-order inversions), and keeps unmatched modes
 * explicit. Optional influence-vector participation factors and effective
 * modal masses report retained versus total directional mass and flag
 * truncated modal mass. Optional harmonic response evaluates either an
 * analytical damped SDOF oscillator or a modal superposition of the selected
 * model with an explicit displacement/force receptance convention
 * H(ω) = 1/(k − mω² + i cω), frequency in Hz, wrapped vs unwrapped phase and
 * peak rows, plus inline SVG plots. Nothing is solved or written.
 */
import type { AppTool } from "../chat/appTools";
import { macMatrixKernel } from "./kkssCore";

export interface ModeInput {
  id?: string;
  frequencyHz: number;
  shape: number[];
  dampingRatio?: number;
}
export interface ModeModelInput {
  modes: ModeInput[];
  dofs?: string[];
  masses?: number[];
}
export interface OscillatorResponseInput {
  kind: "oscillator";
  mass: number;
  stiffness: number;
  damping?: number;
  dampingRatio?: number;
  forceAmplitude?: number;
  frequenciesHz: number[];
}
export interface ModalResponseInput {
  kind: "modal";
  model?: "reference" | "candidate";
  dof: number;
  forceVector: number[];
  frequenciesHz: number[];
  dampingRatios?: number[];
}
export type HarmonicResponseInput = OscillatorResponseInput | ModalResponseInput;
export interface ModeTrackingOptions {
  reference: ModeModelInput;
  candidate: ModeModelInput;
  matchThreshold?: number;
  ambiguityMargin?: number;
  degeneracyTolerance?: number;
  modalMassCoverage?: number;
  influenceVector?: number[];
  response?: HarmonicResponseInput;
}

interface NormalizedMode {
  id: string;
  sourceIndex: number;
  frequencyHz: number;
  shape: number[];
  dampingRatio: number | null;
}
export interface SubspacePairing {
  referenceModes: string[];
  candidateModes: string[];
  principalCosines: number[];
  subspaceMac: number;
  referenceRank: number;
  candidateRank: number;
  dimensionMismatch: boolean;
  ambiguous: boolean;
  referenceFrequencyRangeHz: [number, number];
  candidateFrequencyRangeHz: [number, number];
  reason?: string;
}
export interface TrackedModePair {
  pairing: "mode" | "subspace";
  referenceModes: string[];
  candidateModes: string[];
  referenceMode: string | null;
  candidateMode: string | null;
  referenceFrequencyHz: number | null;
  candidateFrequencyHz: number | null;
  mac: number | null;
  subspaceMac: number | null;
  principalCosines?: number[];
  ambiguous: boolean;
  frequencyRatio: number | null;
  frequencyShiftPercent: number | null;
  crossed: boolean;
  reason?: string;
}
export interface UnmatchedMode {
  model: "reference" | "candidate";
  mode: string;
  frequencyHz: number;
  reason: string;
}
export interface ModeCrossing {
  referenceModeA: string;
  referenceModeB: string;
  candidateModeA: string;
  candidateModeB: string;
  referenceOrder: [string, string];
  candidateOrder: [string, string];
}
export interface ParticipationRow {
  mode: string;
  frequencyHz: number;
  modalMass: number;
  directionalCoupling: number;
  participationFactor: number;
  effectiveMass: number;
  effectiveMassFraction: number;
  cumulativeEffectiveMassFraction: number;
}
export interface ParticipationSummary {
  available: true;
  totalDirectionalMass: number;
  retainedEffectiveMass: number;
  retainedFraction: number;
  truncated: boolean;
  coverageThreshold: number;
  modes: ParticipationRow[];
  reason?: string;
}
export interface UnavailableParticipation {
  available: false;
  reason: string;
  coverageThreshold: number;
}
export interface HarmonicResponseRow {
  frequencyHz: number;
  angularFrequencyRadPerS: number;
  amplitude: number | null;
  real: number | null;
  imag: number | null;
  phaseRad: number | null;
  phaseDeg: number | null;
  unwrappedPhaseRad: number | null;
  unwrappedPhaseDeg: number | null;
  reason?: string;
}
export interface OscillatorResponse {
  kind: "oscillator";
  frequenciesHz: number[];
  forceAmplitude: number;
  mass: number;
  stiffness: number;
  dampingC: number;
  dampingRatio: number;
  naturalFrequencyHz: number;
  angularNaturalFrequencyRadPerS: number;
  analyticalPeakFrequencyHz: number | null;
  staticCompliance: number;
  resonanceAmplitude: number | null;
  rows: HarmonicResponseRow[];
  peak: { frequencyHz: number; amplitude: number } | null;
  amplitudeConvention: string;
  phaseConvention: string;
  frequencyUnit: "Hz";
  phaseUnit: "degrees";
  phaseUnwrapping: string;
  findings: string[];
}
export interface ModalResponse {
  kind: "modal";
  model: "reference" | "candidate";
  dof: number;
  frequenciesHz: number[];
  rows: HarmonicResponseRow[];
  peak: { frequencyHz: number; amplitude: number } | null;
  amplitudeConvention: string;
  phaseConvention: string;
  frequencyUnit: "Hz";
  phaseUnit: "degrees";
  phaseUnwrapping: string;
  findings: string[];
}
export type HarmonicResponse = OscillatorResponse | ModalResponse;
export interface ModeTrackingReport {
  version: 1;
  settings: {
    matchThreshold: number;
    ambiguityMargin: number;
    degeneracyTolerance: number;
    modalMassCoverage: number;
    dofCount: number;
    dofLabels: string[] | null;
    massWeighting: "reference-diagonal";
    candidateMassesDiffer: boolean;
    influenceVectorProvided: boolean;
  };
  trackedModes: TrackedModePair[];
  subspacePairings: SubspacePairing[];
  unmatched: UnmatchedMode[];
  ambiguousPairings: number;
  crossings: ModeCrossing[];
  crossingCount: number;
  modalMass: {
    available: boolean;
    coverageThreshold: number;
    reference: ParticipationSummary | null;
    candidate: ParticipationSummary | null;
    truncated: boolean | null;
    reason?: string;
  };
  response: HarmonicResponse | null;
  plots: {
    participationSvg: string | null;
    responseSvg: string | null;
  };
  components: {
    reference: Array<{ mode: string; frequencyHz: number; dampingRatio: number | null; degenerateGroup: number | null }>;
    candidate: Array<{ mode: string; frequencyHz: number; dampingRatio: number | null; degenerateGroup: number | null }>;
  };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const escapeXml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

function weightedInner(a: number[], b: number[], weights: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += weights[i] * a[i] * b[i];
  return sum;
}

function validateModel(raw: unknown, name: "reference" | "candidate"): { modes: NormalizedMode[]; dofs: string[] | null; masses: number[] | null } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${name} must be an object {modes, dofs?, masses?}.`);
  const record = raw as unknown as Record<string, unknown>;
  if (!Array.isArray(record.modes) || record.modes.length < 1) throw new Error(`${name}.modes needs at least one mode.`);
  if (record.modes.length > 500) throw new Error(`${name}.modes is limited to 500 modes.`);
  const ids = new Set<string>();
  const modes: NormalizedMode[] = record.modes.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${name}.modes[${index}] must be an object.`);
    const row = item as unknown as Record<string, unknown>;
    if (!nonNegative(row.frequencyHz)) throw new Error(`${name}.modes[${index}].frequencyHz must be a non-negative finite number.`);
    if (!Array.isArray(row.shape) || row.shape.length < 1 || row.shape.length > 2000) throw new Error(`${name}.modes[${index}].shape must be a non-empty array of up to 2000 numbers.`);
    const shape = row.shape.map((value, dof) => {
      if (!finite(value)) throw new Error(`${name}.modes[${index}].shape[${dof}] must be a finite number.`);
      return value as number;
    });
    if (shape.every(value => value === 0)) throw new Error(`${name}.modes[${index}].shape must be non-zero.`);
    if (row.dampingRatio !== undefined && !nonNegative(row.dampingRatio)) throw new Error(`${name}.modes[${index}].dampingRatio must be a non-negative finite number when given.`);
    const rawId = row.id === undefined ? `mode-${index + 1}` : row.id;
    if (typeof rawId !== "string" || !rawId.trim() || rawId.length > 80) throw new Error(`${name}.modes[${index}].id must be a non-empty string up to 80 characters when given.`);
    const id = rawId.trim();
    if (ids.has(id)) throw new Error(`${name}.modes has duplicate id "${id}".`);
    ids.add(id);
    return {
      id, sourceIndex: index, frequencyHz: row.frequencyHz,
      shape, dampingRatio: row.dampingRatio === undefined ? null : row.dampingRatio,
    };
  });
  const dofCount = modes[0].shape.length;
  for (const mode of modes) {
    if (mode.shape.length !== dofCount) throw new Error(`${name}: every mode shape must have the same length (${dofCount} degrees of freedom).`);
  }
  let dofs: string[] | null = null;
  if (record.dofs !== undefined) {
    if (!Array.isArray(record.dofs) || record.dofs.length !== dofCount) throw new Error(`${name}.dofs must be an array of ${dofCount} degree-of-freedom names.`);
    const seen = new Set<string>();
    dofs = record.dofs.map((value, index) => {
      if (typeof value !== "string" || !value.trim() || value.length > 120) throw new Error(`${name}.dofs[${index}] must be a non-empty string up to 120 characters.`);
      const label = value.trim();
      if (seen.has(label)) throw new Error(`${name}.dofs has duplicate label "${label}".`);
      seen.add(label);
      return label;
    });
  }
  let masses: number[] | null = null;
  if (record.masses !== undefined) {
    if (!Array.isArray(record.masses) || record.masses.length !== dofCount) throw new Error(`${name}.masses must be an array of ${dofCount} positive finite numbers.`);
    masses = record.masses.map((value, index) => {
      if (!positive(value)) throw new Error(`${name}.masses[${index}] must be a positive finite number.`);
      return value as number;
    });
  }
  return { modes, dofs, masses };
}

function clusterDegenerate(modes: NormalizedMode[], tolerance: number): { groups: number[][]; member: Map<string, number> } {
  const sorted = [...modes].sort((a, b) => a.frequencyHz - b.frequencyHz || a.sourceIndex - b.sourceIndex);
  const groups: number[][] = [];
  const member = new Map<string, number>();
  let current: number[] = [];
  for (const mode of sorted) {
    if (current.length === 0) {
      current = [mode.sourceIndex];
      continue;
    }
    const anchor = modes[current[0]].frequencyHz;
    const previous = modes[current[current.length - 1]].frequencyHz;
    const scale = Math.max(1, Math.abs(anchor));
    if (Math.abs(mode.frequencyHz - previous) <= tolerance * scale) {
      current.push(mode.sourceIndex);
    } else {
      if (current.length > 1) groups.push(current);
      current = [mode.sourceIndex];
    }
  }
  if (current.length > 1) groups.push(current);
  groups.forEach((group, index) => {
    for (const sourceIndex of group) member.set(modes[sourceIndex].id, index);
  });
  return { groups, member };
}

function gramSchmidtM(vectors: number[][], weights: number[]): { basis: number[][]; dropped: number } {
  const basis: number[][] = [];
  let dropped = 0;
  for (const vector of vectors) {
    const candidate = [...vector];
    for (let pass = 0; pass < 2; pass++) {
      for (const existing of basis) {
        const projection = weightedInner(candidate, existing, weights);
        for (let i = 0; i < candidate.length; i++) candidate[i] -= projection * existing[i];
      }
    }
    const norm = Math.sqrt(weightedInner(candidate, candidate, weights));
    if (!(norm > 1e-12)) {
      dropped++;
      continue;
    }
    basis.push(candidate.map(value => value / norm));
  }
  return { basis, dropped };
}

function jacobiEigenvalues(matrix: number[][]): number[] {
  const n = matrix.length;
  const a = matrix.map(row => [...row]);
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] * a[p][q];
    if (off <= 1e-24) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) <= 1e-18) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p], akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k], aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
      }
    }
  }
  return a.map((row, index) => row[index]);
}

function principalCosines(aBasis: number[][], bBasis: number[][], weights: number[]): { cosines: number[]; subspaceMac: number } {
  if (aBasis.length === 0 || bBasis.length === 0) return { cosines: [], subspaceMac: 0 };
  const cross = aBasis.map(a => bBasis.map(b => weightedInner(a, b, weights)));
  let sumSquares = 0;
  for (const row of cross) for (const value of row) sumSquares += value * value;
  const gramRows = aBasis.length;
  const gram: number[][] = Array.from({ length: gramRows }, (_, i) =>
    Array.from({ length: gramRows }, (_, j) => cross[i].reduce((sum, value, k) => sum + value * cross[j][k], 0)));
  const eigenvalues = jacobiEigenvalues(gram).map(value => Math.sqrt(Math.max(0, value))).sort((x, y) => y - x);
  const cosines = eigenvalues.map(value => round(Math.min(1, Math.max(0, value))));
  const subspaceMac = Math.min(1, sumSquares / Math.max(aBasis.length, bBasis.length));
  return { cosines, subspaceMac: round(subspaceMac) };
}

function buildParticipation(
  model: NormalizedMode[],
  weights: number[],
  influence: number[],
  coverage: number,
): ParticipationSummary {
  const total = weightedInner(influence, influence, weights);
  const raw = model.map(mode => {
    const modalMass = weightedInner(mode.shape, mode.shape, weights);
    const coupling = weightedInner(mode.shape, influence, weights);
    const participationFactor = coupling / modalMass;
    const effectiveMass = coupling > 0 || coupling < 0 ? (coupling * coupling) / modalMass : 0;
    return { mode, modalMass, coupling, participationFactor, effectiveMass };
  }).sort((a, b) => b.effectiveMass - a.effectiveMass || a.mode.sourceIndex - b.mode.sourceIndex);
  let cumulative = 0;
  const rows: ParticipationRow[] = raw.map(entry => {
    const fraction = total > 0 ? entry.effectiveMass / total : 0;
    cumulative += fraction;
    return {
      mode: entry.mode.id, frequencyHz: round(entry.mode.frequencyHz),
      modalMass: round(entry.modalMass), directionalCoupling: round(entry.coupling),
      participationFactor: round(entry.participationFactor), effectiveMass: round(entry.effectiveMass),
      effectiveMassFraction: round(fraction), cumulativeEffectiveMassFraction: round(cumulative),
    };
  });
  const retained = rows.reduce((sum, row) => sum + row.effectiveMass, 0);
  const retainedFraction = total > 0 ? Math.min(1, retained / total) : 0;
  const truncated = retainedFraction < coverage - 1e-12;
  return {
    available: true, totalDirectionalMass: round(total), retainedEffectiveMass: round(retained),
    retainedFraction: round(retainedFraction), truncated, coverageThreshold: coverage, modes: rows,
    ...(truncated ? { reason: `Retained effective modal mass ${(retainedFraction * 100).toFixed(3)}% is below the ${(coverage * 100).toFixed(1)}% coverage threshold (truncated modal basis).` } : {}),
  };
}

function evaluateResponse(options: {
  input: HarmonicResponseInput;
  reference: NormalizedMode[];
  candidate: NormalizedMode[];
  weights: number[];
}): HarmonicResponse {
  const { input, reference, candidate, weights } = options;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("response must be an object when given.");
  const raw = input as unknown as Record<string, unknown>;
  if (raw.kind !== "oscillator" && raw.kind !== "modal") throw new Error("response.kind must be \"oscillator\" or \"modal\".");
  if (!Array.isArray(raw.frequenciesHz) || raw.frequenciesHz.length < 1 || raw.frequenciesHz.length > 4000) throw new Error("response.frequenciesHz must contain 1 to 4000 frequencies.");
  let previousFrequency = -Infinity;
  const frequenciesHz = raw.frequenciesHz.map((value, index) => {
    if (!nonNegative(value)) throw new Error(`response.frequenciesHz[${index}] must be a non-negative finite number.`);
    if (!(value > previousFrequency)) throw new Error("response.frequenciesHz must be strictly increasing.");
    previousFrequency = value as number;
    return value as number;
  });
  const findings: string[] = [];
  if (raw.kind === "oscillator") {
    if (!positive(raw.mass)) throw new Error("response.mass must be a positive finite number.");
    if (!positive(raw.stiffness)) throw new Error("response.stiffness must be a positive finite number.");
    if (raw.damping !== undefined && raw.dampingRatio !== undefined) throw new Error("response accepts damping or dampingRatio, not both.");
    if (raw.damping !== undefined && !nonNegative(raw.damping)) throw new Error("response.damping must be a non-negative finite number when given.");
    if (raw.dampingRatio !== undefined && !nonNegative(raw.dampingRatio)) throw new Error("response.dampingRatio must be a non-negative finite number when given.");
    const forceAmplitude = raw.forceAmplitude === undefined ? 1 : raw.forceAmplitude;
    if (!finite(forceAmplitude)) throw new Error("response.forceAmplitude must be a finite number when given.");
    const mass = raw.mass as number, stiffness = raw.stiffness as number;
    const omegaN = Math.sqrt(stiffness / mass);
    const critical = 2 * Math.sqrt(stiffness * mass);
    const dampingC = raw.damping !== undefined ? (raw.damping as number) : (raw.dampingRatio === undefined ? 0 : (raw.dampingRatio as number) * critical);
    const dampingRatio = dampingC / critical;
    if (dampingRatio > 1) findings.push(`Damping ratio ${round(dampingRatio)} exceeds 1 (overdamped); the damped natural frequency is not used for an analytical resonance peak.`);
    const analyticalPeak = dampingRatio < Math.SQRT1_2 ? (omegaN / (2 * Math.PI)) * Math.sqrt(1 - 2 * dampingRatio * dampingRatio) : null;
    const rows: HarmonicResponseRow[] = [];
    let previousWrapped: number | null = null;
    let previousUnwrapped = 0;
    let peak: { frequencyHz: number; amplitude: number } | null = null;
    let unresolvedResonance = false;
    for (const frequencyHz of frequenciesHz) {
      const omega = 2 * Math.PI * frequencyHz;
      const real = stiffness - mass * omega * omega;
      const imag = dampingC * omega;
      const scale = Math.max(stiffness, mass * omega * omega, dampingC * omega, Number.MIN_VALUE);
      if (Math.abs(real) <= 1e-12 * scale && Math.abs(imag) <= 1e-12 * scale) {
        unresolvedResonance = true;
        rows.push({
          frequencyHz: round(frequencyHz), angularFrequencyRadPerS: round(omega),
          amplitude: null, real: null, imag: null, phaseRad: null, phaseDeg: null,
          unwrappedPhaseRad: null, unwrappedPhaseDeg: null,
          reason: "Undamped resonance: the analytical steady-state amplitude is unbounded without damping.",
        });
        continue;
      }
      const denominator = real * real + imag * imag;
      const hReal = forceAmplitude * real / denominator;
      const hImag = -forceAmplitude * imag / denominator;
      const amplitude = Math.sqrt(hReal * hReal + hImag * hImag);
      const wrapped = Math.atan2(hImag, hReal);
      let unwrapped: number;
      if (previousWrapped === null) {
        unwrapped = wrapped;
      } else {
        let delta = wrapped - previousWrapped;
        while (delta > Math.PI) delta -= 2 * Math.PI;
        while (delta <= -Math.PI) delta += 2 * Math.PI;
        unwrapped = previousUnwrapped + delta;
      }
      previousWrapped = wrapped;
      previousUnwrapped = unwrapped;
      if (!peak || amplitude > peak.amplitude) peak = { frequencyHz: round(frequencyHz), amplitude: round(amplitude) };
      rows.push({
        frequencyHz: round(frequencyHz), angularFrequencyRadPerS: round(omega),
        amplitude: round(amplitude), real: round(hReal), imag: round(hImag),
        phaseRad: round(wrapped), phaseDeg: round(wrapped * 180 / Math.PI),
        unwrappedPhaseRad: round(unwrapped), unwrappedPhaseDeg: round(unwrapped * 180 / Math.PI),
      });
    }
    if (unresolvedResonance) findings.push("An undamped resonance frequency row has unbounded response and is left null with an explicit reason; add damping for a finite value.");
    const resonanceAmplitude = dampingRatio > 0 ? 1 / (dampingC * omegaN) : null;
    return {
      kind: "oscillator", frequenciesHz, forceAmplitude,
      mass: round(mass), stiffness: round(stiffness), dampingC: round(dampingC),
      dampingRatio: round(dampingRatio), naturalFrequencyHz: round(omegaN / (2 * Math.PI)),
      angularNaturalFrequencyRadPerS: round(omegaN),
      analyticalPeakFrequencyHz: analyticalPeak === null ? null : round(analyticalPeak),
      staticCompliance: round(forceAmplitude / stiffness),
      resonanceAmplitude: resonanceAmplitude === null ? null : round(forceAmplitude * resonanceAmplitude),
      rows, peak,
      amplitudeConvention: "Displacement per unit force (receptance) |X/F| = forceAmplitude / sqrt((k − mω²)² + (cω)²), with ω = 2πf.",
      phaseConvention: "arg(H) = atan2(−cω, k − mω²) of H = 1/(k − mω² + i cω); negative phase means displacement lags force. phaseRad is wrapped to (−π, π], phaseDeg = phaseRad × 180/π.",
      frequencyUnit: "Hz", phaseUnit: "degrees",
      phaseUnwrapping: "Adjacent wrapped phases are stepped by the smallest delta in (−π, π] and added to the previous unwrapped value, so no 2π jump is introduced between samples.",
      findings,
    };
  }
  const modelName = raw.model === undefined ? "candidate" : raw.model;
  if (modelName !== "reference" && modelName !== "candidate") throw new Error("response.model must be \"reference\" or \"candidate\".");
  const modes = modelName === "reference" ? reference : candidate;
  const dof = raw.dof;
  if (!finite(dof) || !Number.isInteger(dof) || dof < 0 || dof >= weights.length) throw new Error(`response.dof must be an integer index in [0, ${weights.length - 1}].`);
  if (!Array.isArray(raw.forceVector) || raw.forceVector.length !== weights.length) throw new Error(`response.forceVector must be an array of ${weights.length} finite numbers.`);
  const forceVector = raw.forceVector.map((value, index) => {
    if (!finite(value)) throw new Error(`response.forceVector[${index}] must be a finite number.`);
    return value as number;
  });
  let dampingRatios: number[] | null = null;
  if (raw.dampingRatios !== undefined) {
    if (!Array.isArray(raw.dampingRatios) || raw.dampingRatios.length !== modes.length) throw new Error(`response.dampingRatios must be an array of ${modes.length} non-negative numbers.`);
    dampingRatios = raw.dampingRatios.map((value, index) => {
      if (!nonNegative(value)) throw new Error(`response.dampingRatios[${index}] must be a non-negative finite number.`);
      return value as number;
    });
  }
  const rows: HarmonicResponseRow[] = [];
  let previousWrapped: number | null = null;
  let previousUnwrapped = 0;
  let peak: { frequencyHz: number; amplitude: number } | null = null;
  let singular = false;
  const modalTerms = modes.map((mode, index) => {
    const modalMass = weightedInner(mode.shape, mode.shape, weights);
    const omegaN = 2 * Math.PI * mode.frequencyHz;
    const zeta = dampingRatios ? dampingRatios[index] : (mode.dampingRatio ?? 0);
    const generalizedForce = mode.shape.reduce((sum, value, dofIndex) => sum + value * forceVector[dofIndex], 0);
    const participation = (mode.shape[dof as number] * generalizedForce) / modalMass;
    return { participation, omegaN, zeta };
  });
  for (const frequencyHz of frequenciesHz) {
    const omega = 2 * Math.PI * frequencyHz;
    let totalReal = 0, totalImag = 0;
    let nearZero = false;
    for (const term of modalTerms) {
      const realDen = term.omegaN * term.omegaN - omega * omega;
      const imagDen = 2 * term.zeta * term.omegaN * omega;
      if (Math.abs(realDen) <= 1e-12 * Math.max(term.omegaN * term.omegaN, omega * omega, Number.MIN_VALUE) && Math.abs(imagDen) <= 1e-12) {
        nearZero = true;
        break;
      }
      const denominator = realDen * realDen + imagDen * imagDen;
      totalReal += term.participation * realDen / denominator;
      totalImag += -term.participation * imagDen / denominator;
    }
    if (nearZero) {
      singular = true;
      rows.push({
        frequencyHz: round(frequencyHz), angularFrequencyRadPerS: round(omega),
        amplitude: null, real: null, imag: null, phaseRad: null, phaseDeg: null,
        unwrappedPhaseRad: null, unwrappedPhaseDeg: null,
        reason: "An undamped modal pole coincides with this frequency; response is unbounded, so the row is left null.",
      });
      continue;
    }
    const amplitude = Math.sqrt(totalReal * totalReal + totalImag * totalImag);
    const wrapped = Math.atan2(totalImag, totalReal);
    let unwrapped: number;
    if (previousWrapped === null) unwrapped = wrapped;
    else {
      let delta = wrapped - previousWrapped;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta <= -Math.PI) delta += 2 * Math.PI;
      unwrapped = previousUnwrapped + delta;
    }
    previousWrapped = wrapped;
    previousUnwrapped = unwrapped;
    if (!peak || amplitude > peak.amplitude) peak = { frequencyHz: round(frequencyHz), amplitude: round(amplitude) };
    rows.push({
      frequencyHz: round(frequencyHz), angularFrequencyRadPerS: round(omega),
      amplitude: round(amplitude), real: round(totalReal), imag: round(totalImag),
      phaseRad: round(wrapped), phaseDeg: round(wrapped * 180 / Math.PI),
      unwrappedPhaseRad: round(unwrapped), unwrappedPhaseDeg: round(unwrapped * 180 / Math.PI),
    });
  }
  if (singular) findings.push("A modal response row coincides with an undamped pole and is reported null with a reason.");
  return {
    kind: "modal", model: modelName, dof, frequenciesHz, rows, peak,
    amplitudeConvention: "Receptance at response dof: sum_r φ_r[dof] · (φ_rᵀf) / [m_r (ω_r² − ω² + 2 i ζ_r ω_r ω)], m_r = φ_rᵀWφ_r, ω_r = 2π f_r.",
    phaseConvention: "arg(H) = atan2(Im H, Re H); negative phase means displacement lags force. phaseRad is wrapped to (−π, π], phaseDeg = phaseRad × 180/π.",
    frequencyUnit: "Hz", phaseUnit: "degrees",
    phaseUnwrapping: "Adjacent wrapped phases are stepped by the smallest delta in (−π, π] and added to the previous unwrapped value, so no 2π jump is introduced between samples.",
    findings,
  };
}

function renderParticipationSvg(summary: ParticipationSummary): string {
  const rows = summary.modes.slice(0, 12);
  const width = 480, left = 78, right = 120, rowHeight = 22, top = 26, height = top + Math.max(rows.length, 1) * rowHeight + 20;
  const max = Math.max(1e-12, ...rows.map(row => row.effectiveMassFraction));
  const bars = rows.map((row, index) => {
    const y = top + index * rowHeight;
    const barWidth = Math.max(1, (row.effectiveMassFraction / max) * (width - left - right));
    return `<text x="4" y="${y + 13}" font-family="sans-serif" font-size="11" fill="#333">${escapeXml(row.mode)} @ ${round(row.frequencyHz)} Hz</text>`
      + `<rect x="${left}" y="${y + 2}" width="${barWidth.toFixed(2)}" height="12" fill="#1f6feb"/>`
      + `<text x="${left + barWidth + 4}" y="${y + 13}" font-family="sans-serif" font-size="11" fill="#333">${(row.effectiveMassFraction * 100).toFixed(2)}%</text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Modal participation and effective mass">`
    + `<text x="4" y="16" font-family="sans-serif" font-size="12" fill="#111">Effective modal mass fractions (retained ${(summary.retainedFraction * 100).toFixed(2)}%)</text>${bars}</svg>`;
}

function renderResponseSvg(response: HarmonicResponse): string {
  const usable = response.rows.filter(row => row.amplitude !== null && row.unwrappedPhaseDeg !== null);
  if (usable.length === 0) return "";
  const width = 520, height = 230, padLeft = 48, padRight = 16, padTop = 22, padBottom = 28;
  const frequencies = response.rows.map(row => row.frequencyHz);
  const minF = Math.min(...frequencies), maxF = Math.max(...frequencies);
  const maxAmp = Math.max(1e-12, ...usable.map(row => row.amplitude!));
  const fSpan = Math.max(1e-12, maxF - minF);
  const xOf = (f: number): number => padLeft + ((f - minF) / fSpan) * (width - padLeft - padRight);
  const ampY = (amp: number): number => padTop + (1 - amp / maxAmp) * (height - padTop - padBottom);
  const ampPoints = usable.map(row => `${xOf(row.frequencyHz).toFixed(2)},${ampY(row.amplitude!).toFixed(2)}`).join(" ");
  const phases = usable.map(row => row.unwrappedPhaseDeg!);
  const minP = Math.min(...phases), maxP = Math.max(...phases);
  const pSpan = Math.max(1e-9, maxP - minP);
  const phaseY = (phase: number): number => padTop + (1 - (phase - minP) / pSpan) * (height - padTop - padBottom);
  const phasePoints = usable.map(row => `${xOf(row.frequencyHz).toFixed(2)},${phaseY(row.unwrappedPhaseDeg!).toFixed(2)}`).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Complex frequency response">`
    + `<rect width="${width}" height="${height}" fill="#fff"/><line x1="${padLeft}" y1="${padTop}" x2="${padLeft}" y2="${height - padBottom}" stroke="#999"/>`
    + `<line x1="${padLeft}" y1="${height - padBottom}" x2="${width - padRight}" y2="${height - padBottom}" stroke="#999"/>`
    + `<polyline points="${ampPoints}" fill="none" stroke="#1f6feb" stroke-width="2"/>`
    + `<polyline points="${phasePoints}" fill="none" stroke="#d1242f" stroke-width="1.5" stroke-dasharray="4 3"/>`
    + `<text x="${padLeft}" y="14" font-family="sans-serif" font-size="11" fill="#1f6feb">|H| [0 … ${round(maxAmp)}]</text>`
    + `<text x="${width - 220}" y="14" font-family="sans-serif" font-size="11" fill="#d1242f">unwrapped phase [${round(minP)}° … ${round(maxP)}°]</text>`
    + `<text x="${padLeft}" y="${height - 8}" font-family="sans-serif" font-size="11" fill="#555">frequency [${round(minF)} … ${round(maxF)}] Hz</text></svg>`;
}

/** TypeScript oracle/fallback for the mass-weighted MAC matrix. */
export function macMatrixTs(refShapes: number[][], candShapes: number[][], weights: number[]): number[][] {
  return refShapes.map(refShape => {
    const refNorm = weightedInner(refShape, refShape, weights);
    return candShapes.map(candShape => {
      const candNorm = weightedInner(candShape, candShape, weights);
      const dot = weightedInner(refShape, candShape, weights);
      return Math.min(1, Math.max(0, (dot * dot) / (refNorm * candNorm)));
    });
  });
}

function macMatrixWasm(refShapes: number[][], candShapes: number[][], weights: number[]): number[][] | undefined {
  const nr = refShapes.length, nc = candShapes.length;
  const out = macMatrixKernel(weights, refShapes, candShapes);
  if (!out || out.length !== nr * nc) return undefined;
  const matrix: number[][] = [];
  for (let r = 0; r < nr; r++) matrix.push(Array.from(out.subarray(r * nc, (r + 1) * nc)));
  return matrix;
}

function macMatrix(refShapes: number[][], candShapes: number[][], weights: number[]): number[][] {
  return macMatrixWasm(refShapes, candShapes, weights) ?? macMatrixTs(refShapes, candShapes, weights);
}

function analyzeModeTrackingWith(
  options: ModeTrackingOptions,
  matrixFn: (refShapes: number[][], candShapes: number[][], weights: number[]) => number[][],
): ModeTrackingReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Mode tracking arguments must be an object.");
  const matchThreshold = options.matchThreshold === undefined ? 0.8 : options.matchThreshold;
  const ambiguityMargin = options.ambiguityMargin === undefined ? 0.05 : options.ambiguityMargin;
  const degeneracyTolerance = options.degeneracyTolerance === undefined ? 1e-4 : options.degeneracyTolerance;
  const modalMassCoverage = options.modalMassCoverage === undefined ? 0.9 : options.modalMassCoverage;
  if (!finite(matchThreshold) || !(matchThreshold > 0 && matchThreshold <= 1)) throw new Error("matchThreshold must be in (0, 1].");
  if (!nonNegative(ambiguityMargin)) throw new Error("ambiguityMargin must be a non-negative finite number.");
  if (!nonNegative(degeneracyTolerance)) throw new Error("degeneracyTolerance must be a non-negative finite number.");
  if (!finite(modalMassCoverage) || !(modalMassCoverage > 0 && modalMassCoverage <= 1)) throw new Error("modalMassCoverage must be in (0, 1].");
  const referenceModel = validateModel(options.reference, "reference");
  const candidateModel = validateModel(options.candidate, "candidate");
  const dofCount = referenceModel.modes[0].shape.length;
  if (candidateModel.modes[0].shape.length !== dofCount) {
    throw new Error(`reference and candidate mode shapes must have compatible degrees of freedom (${dofCount} vs ${candidateModel.modes[0].shape.length}).`);
  }
  if (referenceModel.dofs && candidateModel.dofs) {
    const mismatch = referenceModel.dofs.findIndex((label, index) => label !== candidateModel.dofs![index]);
    if (mismatch >= 0) throw new Error(`reference and candidate dofs are incompatible at index ${mismatch} ("${referenceModel.dofs[mismatch]}" vs "${candidateModel.dofs[mismatch]}").`);
  }
  const findings: string[] = [];
  const dofLabels = referenceModel.dofs ?? candidateModel.dofs ?? null;
  if ((referenceModel.dofs && !candidateModel.dofs) || (!referenceModel.dofs && candidateModel.dofs)) {
    findings.push("Degree-of-freedom labels were declared on only one model; shapes are compared by position using the shared DOF count.");
  }
  const weights = referenceModel.masses ?? new Array<number>(dofCount).fill(1);
  if (!referenceModel.masses) findings.push("reference.masses was omitted; unit diagonal masses are used for MAC and participation sums.");
  let candidateMassesDiffer = false;
  if (candidateModel.masses) {
    candidateMassesDiffer = candidateModel.masses.some((value, index) => Math.abs(value - weights[index]) > 1e-12 * Math.max(1, Math.abs(weights[index])));
    if (candidateMassesDiffer) findings.push("candidate.masses differs from reference.masses; mass-weighted MAC and modal quantities use the reference diagonal mass vector.");
  }
  let influence: number[] | null = null;
  if (options.influenceVector !== undefined) {
    if (!Array.isArray(options.influenceVector) || options.influenceVector.length !== dofCount) throw new Error(`influenceVector must contain ${dofCount} finite numbers.`);
    influence = options.influenceVector.map((value, index) => {
      if (!finite(value)) throw new Error(`influenceVector[${index}] must be a finite number.`);
      return value as number;
    });
  }

  const reference = referenceModel.modes;
  const candidate = candidateModel.modes;
  const refClusters = clusterDegenerate(reference, degeneracyTolerance);
  const candClusters = clusterDegenerate(candidate, degeneracyTolerance);
  const refDegenerateGroups = refClusters.groups.filter(group => group.length > 1);
  const candDegenerateGroups = candClusters.groups.filter(group => group.length > 1);

  const subspacePairings: SubspacePairing[] = [];
  const trackedModes: TrackedModePair[] = [];
  const unmatched: UnmatchedMode[] = [];
  const usedRef = new Set<number>();
  const usedCand = new Set<number>();
  const matchedSubspaceRefGroup = new Set<number>();

  // Pair repeated-mode groups as subspaces by descending subspace MAC.
  const subspaceCandidates: Array<{ refGroupIndex: number; candGroupIndex: number; mac: number; cosines: number[]; refRank: number; candRank: number; ambiguous: boolean; refDropped: number; candDropped: number }> = [];
  for (let refGroupIndex = 0; refGroupIndex < refDegenerateGroups.length; refGroupIndex++) {
    const refGroup = refDegenerateGroups[refGroupIndex];
    const refVectors = refGroup.map(index => reference[index].shape);
    const refOrtho = gramSchmidtM(refVectors, weights);
    for (let candGroupIndex = 0; candGroupIndex < candDegenerateGroups.length; candGroupIndex++) {
      const candGroup = candDegenerateGroups[candGroupIndex];
      const candVectors = candGroup.map(index => candidate[index].shape);
      const candOrtho = gramSchmidtM(candVectors, weights);
      const { cosines, subspaceMac } = principalCosines(refOrtho.basis, candOrtho.basis, weights);
      if (subspaceMac < matchThreshold) continue;
      subspaceCandidates.push({
        refGroupIndex, candGroupIndex, mac: subspaceMac, cosines,
        refRank: refOrtho.basis.length, candRank: candOrtho.basis.length,
        ambiguous: false, refDropped: refOrtho.dropped, candDropped: candOrtho.dropped,
      });
    }
  }
  subspaceCandidates.sort((a, b) => b.mac - a.mac || a.refGroupIndex - b.refGroupIndex || a.candGroupIndex - b.candGroupIndex);
  const pairedRefGroups = new Set<number>();
  const pairedCandGroups = new Set<number>();
  for (const candidatePairing of subspaceCandidates) {
    if (pairedRefGroups.has(candidatePairing.refGroupIndex) || pairedCandGroups.has(candidatePairing.candGroupIndex)) continue;
    pairedRefGroups.add(candidatePairing.refGroupIndex);
    pairedCandGroups.add(candidatePairing.candGroupIndex);
    const refGroup = refDegenerateGroups[candidatePairing.refGroupIndex];
    const candGroup = candDegenerateGroups[candidatePairing.candGroupIndex];
    for (const idx of refGroup) usedRef.add(idx);
    for (const idx of candGroup) usedCand.add(idx);
    matchedSubspaceRefGroup.add(candidatePairing.refGroupIndex);
    const refIds = refGroup.map(index => reference[index].id);
    const candIds = candGroup.map(index => candidate[index].id);
    const refFreqs = refGroup.map(index => reference[index].frequencyHz);
    const candFreqs = candGroup.map(index => candidate[index].frequencyHz);
    const dimensionMismatch = refGroup.length !== candGroup.length || candidatePairing.refRank !== candidatePairing.candRank;
    const reason = dimensionMismatch
      ? `Degenerate subspaces have different dimensions/ranks (${refGroup.length}/${candidatePairing.refRank} vs ${candGroup.length}/${candidatePairing.candRank}); tracked as a subspace with a dimension mismatch.`
      : undefined;
    const ambiguous = false;
    const entry: SubspacePairing = {
      referenceModes: refIds, candidateModes: candIds,
      principalCosines: candidatePairing.cosines,
      subspaceMac: round(candidatePairing.mac),
      referenceRank: candidatePairing.refRank, candidateRank: candidatePairing.candRank,
      dimensionMismatch, ambiguous,
      referenceFrequencyRangeHz: [round(Math.min(...refFreqs)), round(Math.max(...refFreqs))],
      candidateFrequencyRangeHz: [round(Math.min(...candFreqs)), round(Math.max(...candFreqs))],
      ...(reason ? { reason } : {}),
    };
    subspacePairings.push(entry);
    trackedModes.push({
      pairing: "subspace", referenceModes: refIds, candidateModes: candIds,
      referenceMode: null, candidateMode: null, referenceFrequencyHz: null, candidateFrequencyHz: null,
      mac: null, subspaceMac: round(candidatePairing.mac), principalCosines: candidatePairing.cosines,
      ambiguous: false, frequencyRatio: null, frequencyShiftPercent: null, crossed: false,
      ...(reason ? { reason } : {}),
    });
    findings.push(`Degenerate modes [${refIds.join(", ")}] at ${round(Math.min(...refFreqs))}–${round(Math.max(...refFreqs))} Hz pair with subspace [${candIds.join(", ")}] at ${round(Math.min(...candFreqs))}–${round(Math.max(...candFreqs))} Hz (subspace MAC ${round(candidatePairing.mac)}${dimensionMismatch ? ", dimension mismatch" : ""}); individual mixing inside the subspace is expected.`);
    if (candidatePairing.refDropped > 0 || candidatePairing.candDropped > 0) {
      findings.push(`Degenerate subspace pairing dropped ${candidatePairing.refDropped} linearly dependent reference and ${candidatePairing.candDropped} candidate shape(s) during mass-weighted orthonormalization.`);
    }
  }
  // Unmatched degenerate groups stay explicit and are not split into individual modes.
  for (let refGroupIndex = 0; refGroupIndex < refDegenerateGroups.length; refGroupIndex++) {
    if (matchedSubspaceRefGroup.has(refGroupIndex)) continue;
    const group = refDegenerateGroups[refGroupIndex];
    const reason = `Degenerate reference group has no matching candidate subspace above matchThreshold ${matchThreshold}.`;
    for (const index of group) {
      usedRef.add(index);
      unmatched.push({ model: "reference", mode: reference[index].id, frequencyHz: round(reference[index].frequencyHz), reason });
    }
    findings.push(`Degenerate reference modes [${group.map(index => reference[index].id).join(", ")}] have no matching candidate subspace above MAC threshold ${matchThreshold}; they remain unmatched.`);
  }
  // Reserve every degenerate-group member from individual pairing; only matched groups pair as subspaces.
  for (const group of candDegenerateGroups) for (const index of group) usedCand.add(index);
  for (const group of refDegenerateGroups) for (const index of group) usedRef.add(index);
  for (let candGroupIndex = 0; candGroupIndex < candDegenerateGroups.length; candGroupIndex++) {
    if (pairedCandGroups.has(candGroupIndex)) continue;
    const group = candDegenerateGroups[candGroupIndex];
    const reason = `Degenerate candidate group has no matching reference subspace above matchThreshold ${matchThreshold}.`;
    for (const index of group) {
      usedCand.add(index);
      unmatched.push({ model: "candidate", mode: candidate[index].id, frequencyHz: round(candidate[index].frequencyHz), reason });
    }
    findings.push(`Degenerate candidate modes [${group.map(index => candidate[index].id).join(", ")}] have no matching reference subspace above MAC threshold ${matchThreshold}; they remain unmatched.`);
  }

  const refSingletons = reference.map((mode, index) => ({ mode, index })).filter(entry => !usedRef.has(entry.index));
  const candSingletons = candidate.map((mode, index) => ({ mode, index })).filter(entry => !usedCand.has(entry.index));
  const macMatrix: number[][] = matrixFn(
    refSingletons.map(entry => entry.mode.shape),
    candSingletons.map(entry => entry.mode.shape),
    weights,
  );
  const pairCandidates: Array<{ refPos: number; candPos: number; mac: number }> = [];
  for (let refPos = 0; refPos < refSingletons.length; refPos++) {
    for (let candPos = 0; candPos < candSingletons.length; candPos++) {
      const mac = macMatrix[refPos][candPos];
      if (mac >= matchThreshold) pairCandidates.push({ refPos, candPos, mac });
    }
  }
  pairCandidates.sort((a, b) => b.mac - a.mac || a.refPos - b.refPos || a.candPos - b.candPos);
  const pairedRef = new Set<number>();
  const pairedCand = new Set<number>();
  const pairOfRef = new Map<number, number>();
  const ambiguousPairs = new Map<number, string>();
  for (const item of pairCandidates) {
    if (pairedRef.has(item.refPos) || pairedCand.has(item.candPos)) continue;
    const refEntry = refSingletons[item.refPos], candEntry = candSingletons[item.candPos];
    const refScores = macMatrix[item.refPos].slice().sort((a, b) => b - a);
    const candScores = macMatrix.map(row => row[item.candPos]).sort((a, b) => b - a);
    const refGap = refScores.length > 1 ? refScores[0] - refScores[1] : 1;
    const candGap = candScores.length > 1 ? candScores[0] - candScores[1] : 1;
    const ambiguous = (refScores.length > 1 && refGap < ambiguityMargin) || (candScores.length > 1 && candGap < ambiguityMargin);
    if (ambiguous) {
      const reason = `MAC ${round(item.mac)} is close to an alternative pairing (reference gap ${round(refGap)}, candidate gap ${round(candGap)} < ambiguityMargin ${ambiguityMargin}); verify the mode shapes.`;
      ambiguousPairs.set(item.refPos, reason);
      findings.push(`Ambiguous mode pairing: reference ${refEntry.mode.id} → candidate ${candEntry.mode.id} (MAC ${round(item.mac)}): ${reason}`);
    }
    pairedRef.add(item.refPos);
    pairedCand.add(item.candPos);
    pairOfRef.set(item.refPos, item.candPos);
    trackedModes.push({
      pairing: "mode", referenceModes: [refEntry.mode.id], candidateModes: [candEntry.mode.id],
      referenceMode: refEntry.mode.id, candidateMode: candEntry.mode.id,
      referenceFrequencyHz: round(refEntry.mode.frequencyHz), candidateFrequencyHz: round(candEntry.mode.frequencyHz),
      mac: round(item.mac), subspaceMac: null,
      ambiguous, frequencyRatio: refEntry.mode.frequencyHz > 0 ? round(candEntry.mode.frequencyHz / refEntry.mode.frequencyHz) : null,
      frequencyShiftPercent: refEntry.mode.frequencyHz > 0 ? round(((candEntry.mode.frequencyHz - refEntry.mode.frequencyHz) / refEntry.mode.frequencyHz) * 100) : null,
      crossed: false,
      ...(ambiguous ? { reason: ambiguousPairs.get(item.refPos)! } : {}),
    });
  }
  for (const entry of refSingletons) {
    const refPos = refSingletons.indexOf(entry);
    if (pairedRef.has(refPos)) continue;
    const best = macMatrix[refPos] && macMatrix[refPos].length ? Math.max(...macMatrix[refPos]) : null;
    const reason = best === null
      ? "No candidate mode remains available for pairing."
      : `Best candidate MAC ${round(best)} is below matchThreshold ${matchThreshold}.`;
    unmatched.push({ model: "reference", mode: entry.mode.id, frequencyHz: round(entry.mode.frequencyHz), reason });
    findings.push(`Reference mode ${entry.mode.id} is untracked: ${reason}`);
  }
  for (const entry of candSingletons) {
    const candPos = candSingletons.indexOf(entry);
    if (pairedCand.has(candPos)) continue;
    const reason = "No reference mode paired above matchThreshold.";
    unmatched.push({ model: "candidate", mode: entry.mode.id, frequencyHz: round(entry.mode.frequencyHz), reason });
    findings.push(`Candidate mode ${entry.mode.id} is unmatched: ${reason}`);
  }

  // Detect mode crossings among tracked individual pairs: compare frequency order.
  const crossings: ModeCrossing[] = [];
  const trackedPairs = trackedModes.filter(pair => pair.pairing === "mode");
  for (let i = 0; i < trackedPairs.length; i++) {
    for (let j = i + 1; j < trackedPairs.length; j++) {
      const a = trackedPairs[i], b = trackedPairs[j];
      const refA = a.referenceFrequencyHz!, refB = b.referenceFrequencyHz!;
      const candA = a.candidateFrequencyHz!, candB = b.candidateFrequencyHz!;
      if (refA === refB || candA === candB) continue;
      const refOrder = refA < refB ? -1 : 1;
      const candOrder = candA < candB ? -1 : 1;
      if (refOrder !== candOrder) {
        a.crossed = true;
        b.crossed = true;
        const crossing: ModeCrossing = {
          referenceModeA: a.referenceMode!, referenceModeB: b.referenceMode!,
          candidateModeA: a.candidateMode!, candidateModeB: b.candidateMode!,
          referenceOrder: refOrder < 0 ? [a.referenceMode!, b.referenceMode!] : [b.referenceMode!, a.referenceMode!],
          candidateOrder: candOrder < 0 ? [a.candidateMode!, b.candidateMode!] : [b.candidateMode!, a.candidateMode!],
        };
        crossings.push(crossing);
        findings.push(`Mode crossing detected between ${a.referenceMode} (${a.referenceFrequencyHz} → ${a.candidateFrequencyHz} Hz) and ${b.referenceMode} (${b.referenceFrequencyHz} → ${b.candidateFrequencyHz} Hz); pairing followed the shapes, not the frequency order.`);
      }
    }
  }
  const ambiguousPairings = trackedModes.filter(pair => pair.ambiguous).length;

  let modalMass: ModeTrackingReport["modalMass"];
  if (influence === null) {
    modalMass = {
      available: false, coverageThreshold: modalMassCoverage, reference: null, candidate: null, truncated: null,
      reason: "No influenceVector was supplied; participation factors and effective modal mass are unavailable.",
    };
    findings.push("Participation factors and effective modal mass were not computed: influenceVector is missing.");
  } else {
    const referenceSummary = buildParticipation(reference, weights, influence, modalMassCoverage);
    const candidateSummary = buildParticipation(candidate, weights, influence, modalMassCoverage);
    const truncated = referenceSummary.truncated || candidateSummary.truncated;
    modalMass = {
      available: true, coverageThreshold: modalMassCoverage,
      reference: referenceSummary, candidate: candidateSummary, truncated,
    };
    if (referenceSummary.truncated) findings.push(`Truncated modal mass (reference): ${referenceSummary.reason}`);
    if (candidateSummary.truncated) findings.push(`Truncated modal mass (candidate): ${candidateSummary.reason}`);
  }

  const response = options.response === undefined ? null : evaluateResponse({
    input: options.response, reference, candidate, weights,
  });
  if (response) findings.push(...(response.kind === "oscillator" ? response.findings : response.findings).map(item => `Harmonic response: ${item}`));

  const components = (model: NormalizedMode[], member: Map<string, number>) => model.map(mode => ({
    mode: mode.id, frequencyHz: round(mode.frequencyHz), dampingRatio: mode.dampingRatio === null ? null : round(mode.dampingRatio),
    degenerateGroup: member.has(mode.id) ? member.get(mode.id)! : null,
  }));
  const participationSvg = modalMass.available && modalMass.candidate ? renderParticipationSvg(modalMass.candidate) : null;
  const responseSvg = response ? (renderResponseSvg(response) || null) : null;

  return {
    version: 1,
    settings: {
      matchThreshold, ambiguityMargin, degeneracyTolerance, modalMassCoverage,
      dofCount, dofLabels, massWeighting: "reference-diagonal",
      candidateMassesDiffer, influenceVectorProvided: influence !== null,
    },
    trackedModes, subspacePairings, unmatched, ambiguousPairings,
    crossings, crossingCount: crossings.length, modalMass, response,
    plots: { participationSvg, responseSvg },
    components: {
      reference: components(reference, refClusters.member),
      candidate: components(candidate, candClusters.member),
    },
    findings: [...new Set(findings)],
    formula: "Weighted inner product <a,b>_W = Σ_i w_i a_i b_i with reference diagonal masses w_i. Individual MAC(r,c) = <φr,φc>² / (<φr,φr><φc,φc>) ∈ [0,1]. Consecutive frequencies within degeneracyTolerance × max(1, |f|) form repeated-mode subspaces; each subspace's mass-weighted orthonormal basis has cross-Gram G = AᵀWB, principal cosines σ_i from singular values of G, and subspace MAC = Σσ_i² / max(rankA, rankB). Individual pairings are greedy descending MAC, accepted at or above matchThreshold, with ambiguity flagged when the top-two gap on either side is below ambiguityMargin. Crossing is a frequency-order inversion between two tracked pairs. Participation Γ_r = <φr,ι>_W / <φr,φr>_W; effective mass m_eff,r = <φr,ι>_W² / <φr,φr>_W; retained fraction = Σ m_eff / <ι,ι>_W; truncated when retained fraction < modalMassCoverage. Harmonic response uses H(ω) = 1/(k − mω² + i cω) in rad/s with ω = 2πf for frequency f in Hz; amplitude is |H|, phase arg(H) = atan2(−cω, k − mω²) wrapped to (−π, π] and unwrapped by stepping the smallest delta in (−π, π].",
    assumptions: [
      "Mac pairs modes by mass-weighted shape correlation, not by frequency proximity; a frequency-order inversion between tracked pairs is reported as a mode crossing and the shapes still decide the pairing.",
      "reference.masses is the diagonal mass weighting for every MAC, subspace pairing and participation sum; when omitted, unit masses are used with a note, and differing candidate masses are reported without silently switching weighting.",
      "Degrees of freedom are compatible when shape lengths match and, if both models declare dofs, the labels agree element by element; a single declared dof list is informational only.",
      "Repeated modes are grouped when consecutive sorted frequencies lie within degeneracyTolerance × max(1, |frequency|); groups with more than one mode are paired only as subspaces via mass-weighted Gram-Schmidt bases, principal cosines and subspace MAC, never as individual modes.",
      "Individual pairings use greedy descending MAC with matchThreshold acceptance; ambiguity is flagged when top-two MAC scores on the reference or candidate side differ by less than ambiguityMargin, and unmatched/untracked modes stay explicit with reasons.",
      "Influence-vector participation sums use Γ_r = (φᵀWι)/(φᵀWφ), m_eff = (φᵀWι)²/(φᵀWφ) and compare retained Σ m_eff against total mass ιᵀWι; coverage below modalMassCoverage is flagged as truncated modal mass, and without influenceVector participation/mass stays unavailable with a reason.",
      "Harmonic oscillator response is displacement/force receptance H(ω) = 1/(k − mω² + i cω) with forceAmplitude scaling, ω = 2π f and f in Hz; damping may be given as c or ζ (not both), natural frequency is √(k/m)/(2π), and undamped resonance rows are null with a reason rather than infinite.",
      "Modal response sums φ_r[dof] (φ_rᵀ f) / [m_r(ω_r² − ω² + 2i ζ_r ω_r ω)] over the chosen model's modes; damping ratios come from response.dampingRatios or each mode's dampingRatio, defaulting to zero, and any undamped pole coincidence is null with a reason.",
      "Wrapped phase is atan2(Im H, Re H) in (−π, π] (negative meaning displacement lags force) and unwrapped phase adds the smallest step in (−π, π] between successive frequencies; frequency unit is Hz and phases are reported in radians and degrees.",
    ],
    exclusions: [
      "No eigen-solver, modal extraction, finite-element assembly, mass-matrix factorization beyond diagonal weights or steady-state transient integration is performed; modes, masses, dofs and frequencies are caller-supplied.",
      "Full (non-diagonal) consistent mass matrices, complex non-proportional damping, gyroscopic/rotating-frame effects, rigid-body/zero-frequency handling and normalization conventions beyond arbitrary shape scaling are not modeled.",
      "Subspace MAC uses equal dimension weighting via max(rankA, rankB) and is descriptive of the supplied shapes and weights; it does not establish physical mode identity or validate experimental measurement quality.",
      "Ambiguity and crossing flags are warnings derived from MAC gaps and frequency ordering; the tool never merges, reorders or discards supplied modes, and manual review is required for flagged pairings.",
      "Effective modal mass is marked truncated below a user-declared coverage fraction relative to a single influence direction; mass-normalized residual/static-correction terms and multiple simultaneous influence directions are not estimated.",
      "Harmonic response magnitudes are linear steady-state receptances at the supplied frequencies; logarithmic peaks between samples, nonlinear damping, transient response and phase unwrapping through null resonance rows are not interpolated or extrapolated.",
    ],
  };
}

export function analyzeModeTracking(options: ModeTrackingOptions): ModeTrackingReport {
  return analyzeModeTrackingWith(options, macMatrix);
}

/** Oracle/fallback path using only the TypeScript numeric core. */
export function analyzeModeTrackingTs(options: ModeTrackingOptions): ModeTrackingReport {
  return analyzeModeTrackingWith(options, macMatrixTs);
}

export function modeTrackingTool(): AppTool {
  return {
    name: "app__run_mode_tracking",
    description:
      "Read-only mode tracking and harmonic response over two explicit mode sets {modes:[{id?, frequencyHz, shape[], dampingRatio?}], dofs?, masses?}. Pairs modes across design changes by mass-weighted MAC on compatible DOFs using reference diagonal masses, treats frequency-degenerate repeated mode groups as subspaces (Gram-Schmidt basis, principal cosines, subspace MAC, dimension mismatch), reports frequency-order mode crossings, flags ambiguous pairings and unmatched modes, and returns inline participation/response SVG plots. With influenceVector computes participation factors, effective modal mass, retained fraction and flags truncated modal mass. Optional response evaluates an analytical damped SDOF oscillator {kind:'oscillator', mass, stiffness, damping?|dampingRatio?, forceAmplitude?, frequenciesHz[]} or modal superposition {kind:'modal', model?, dof, forceVector[], frequenciesHz[], dampingRatios?} with displacement/force receptance convention, Hz frequencies, wrapped/unwrapped phase and peak rows. Never solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["reference", "candidate"],
      properties: {
        matchThreshold: { type: "number", exclusiveMinimum: 0, maximum: 1 },
        ambiguityMargin: { type: "number", minimum: 0 },
        degeneracyTolerance: { type: "number", minimum: 0 },
        modalMassCoverage: { type: "number", exclusiveMinimum: 0, maximum: 1 },
        influenceVector: { type: "array", items: { type: "number" } },
        reference: {
          type: "object", additionalProperties: false, required: ["modes"],
          properties: {
            dofs: { type: "array", items: { type: "string", minLength: 1 } },
            masses: { type: "array", items: { type: "number", exclusiveMinimum: 0 } },
            modes: {
              type: "array", minItems: 1, maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["frequencyHz", "shape"],
                properties: {
                  id: { type: "string", minLength: 1 },
                  frequencyHz: { type: "number", minimum: 0 },
                  shape: { type: "array", minItems: 1, maxItems: 2000, items: { type: "number" } },
                  dampingRatio: { type: "number", minimum: 0 },
                },
              },
            },
          },
        },
        candidate: {
          type: "object", additionalProperties: false, required: ["modes"],
          properties: {
            dofs: { type: "array", items: { type: "string", minLength: 1 } },
            masses: { type: "array", items: { type: "number", exclusiveMinimum: 0 } },
            modes: {
              type: "array", minItems: 1, maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["frequencyHz", "shape"],
                properties: {
                  id: { type: "string", minLength: 1 },
                  frequencyHz: { type: "number", minimum: 0 },
                  shape: { type: "array", minItems: 1, maxItems: 2000, items: { type: "number" } },
                  dampingRatio: { type: "number", minimum: 0 },
                },
              },
            },
          },
        },
        response: {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["oscillator", "modal"] },
            mass: { type: "number", exclusiveMinimum: 0 },
            stiffness: { type: "number", exclusiveMinimum: 0 },
            damping: { type: "number", minimum: 0 },
            dampingRatio: { type: "number", minimum: 0 },
            forceAmplitude: { type: "number" },
            model: { type: "string", enum: ["reference", "candidate"] },
            dof: { type: "integer", minimum: 0 },
            forceVector: { type: "array", items: { type: "number" } },
            dampingRatios: { type: "array", items: { type: "number", minimum: 0 } },
            frequenciesHz: { type: "array", minItems: 1, maxItems: 4000, items: { type: "number", minimum: 0 } },
          },
        },
      },
    },
    invoke: async (args) => analyzeModeTracking(args as unknown as ModeTrackingOptions),
  };
}
