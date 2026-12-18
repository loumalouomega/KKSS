/**
 * Dimensional audit across a case declaration (pure, Electron-free).
 *
 * Reconciles explicitly declared case inputs (geometry, mesh coordinates,
 * material tables, time functions, gravity, boundary data, ...) against one
 * declared consistent unit system: m-N-s or mm-N-s. Each input is converted
 * with an explicit factor to the declared system and to SI base units,
 * untagged inputs are flagged (assumed in the declared system, never silently
 * converted), and optional ratio checks catch geometry/mesh length-scale
 * mismatches such as a thousandfold unit error. Nothing is written or applied.
 */
import type { AppTool } from "../chat/appTools";

export type DimensionalSystem = "m-N-s" | "mm-N-s";
export type Dimension =
  | "length"
  | "area"
  | "volume"
  | "time"
  | "mass"
  | "force"
  | "stress"
  | "density"
  | "acceleration"
  | "velocity";

export interface DimensionalInput {
  path: string;
  dimension: Dimension;
  value: number;
  unit?: string;
}

export interface ScaleCheck {
  name: string;
  leftPath: string;
  rightPath: string;
  expectedRatio?: number;
  tolerance?: number;
  note?: string;
}

export interface DimensionalAuditOptions {
  system: DimensionalSystem;
  inputs: DimensionalInput[];
  scaleChecks?: ScaleCheck[];
}

export interface DimensionalInputResult {
  path: string;
  dimension: Dimension;
  inputUnit: string | null;
  inputValue: number;
  expectedUnit: string;
  conversionFactor: number;
  status: "consistent" | "converted" | "untagged";
  convertedValue: number;
  convertedUnit: string;
  siValue: number;
  siUnit: string;
  note?: string;
}

export interface ScaleCheckResult {
  name: string;
  leftPath: string;
  rightPath: string;
  leftValue: number;
  rightValue: number;
  ratio: number | null;
  expectedRatio: number;
  relativeError: number | null;
  tolerance: number;
  ok: boolean;
  note?: string;
  reason?: string;
}

export interface DimensionalAudit {
  version: 1;
  system: DimensionalSystem;
  declaredUnits: Record<Dimension, string>;
  inputs: DimensionalInputResult[];
  scaleChecks: ScaleCheckResult[];
  reviewRequired: boolean;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const DIMENSIONS: Dimension[] = ["length", "area", "volume", "time", "mass", "force", "stress", "density", "acceleration", "velocity"];

interface UnitDefinition { dimension: Dimension; factor: number }

const normalizeUnit = (unit: string): string => unit.trim().replace(/^µ/g, "u").replace(/²/g, "2").replace(/³/g, "3").replace(/\^/g, "").replace(/\s+/g, "");

const UNIT_TABLE: Record<string, UnitDefinition> = {
  m: { dimension: "length", factor: 1 },
  cm: { dimension: "length", factor: 0.01 },
  mm: { dimension: "length", factor: 0.001 },
  m2: { dimension: "area", factor: 1 },
  cm2: { dimension: "area", factor: 0.0001 },
  mm2: { dimension: "area", factor: 0.000001 },
  m3: { dimension: "volume", factor: 1 },
  cm3: { dimension: "volume", factor: 0.000001 },
  mm3: { dimension: "volume", factor: 0.000000001 },
  s: { dimension: "time", factor: 1 },
  ms: { dimension: "time", factor: 0.001 },
  min: { dimension: "time", factor: 60 },
  h: { dimension: "time", factor: 3600 },
  kg: { dimension: "mass", factor: 1 },
  g: { dimension: "mass", factor: 0.001 },
  t: { dimension: "mass", factor: 1000 },
  tonne: { dimension: "mass", factor: 1000 },
  N: { dimension: "force", factor: 1 },
  kN: { dimension: "force", factor: 1000 },
  MN: { dimension: "force", factor: 1_000_000 },
  Pa: { dimension: "stress", factor: 1 },
  kPa: { dimension: "stress", factor: 1000 },
  MPa: { dimension: "stress", factor: 1_000_000 },
  GPa: { dimension: "stress", factor: 1_000_000_000 },
  "N/m2": { dimension: "stress", factor: 1 },
  "kN/m2": { dimension: "stress", factor: 1000 },
  "N/mm2": { dimension: "stress", factor: 1_000_000 },
  "kg/m3": { dimension: "density", factor: 1 },
  "g/cm3": { dimension: "density", factor: 1000 },
  "t/mm3": { dimension: "density", factor: 1_000_000_000_000 },
  "tonne/mm3": { dimension: "density", factor: 1_000_000_000_000 },
  "kg/mm3": { dimension: "density", factor: 1_000_000_000 },
  "m/s2": { dimension: "acceleration", factor: 1 },
  "mm/s2": { dimension: "acceleration", factor: 0.001 },
  "cm/s2": { dimension: "acceleration", factor: 0.01 },
  "m/s": { dimension: "velocity", factor: 1 },
  "mm/s": { dimension: "velocity", factor: 0.001 },
  "cm/s": { dimension: "velocity", factor: 0.01 },
};

const SYSTEM_UNITS: Record<DimensionalSystem, Record<Dimension, { unit: string; factor: number; display: string }>> = {
  "m-N-s": {
    length: { unit: "m", factor: 1, display: "m" },
    area: { unit: "m2", factor: 1, display: "m^2" },
    volume: { unit: "m3", factor: 1, display: "m^3" },
    time: { unit: "s", factor: 1, display: "s" },
    mass: { unit: "kg", factor: 1, display: "kg" },
    force: { unit: "N", factor: 1, display: "N" },
    stress: { unit: "Pa", factor: 1, display: "Pa" },
    density: { unit: "kg/m3", factor: 1, display: "kg/m^3" },
    acceleration: { unit: "m/s2", factor: 1, display: "m/s^2" },
    velocity: { unit: "m/s", factor: 1, display: "m/s" },
  },
  "mm-N-s": {
    length: { unit: "mm", factor: 0.001, display: "mm" },
    area: { unit: "mm2", factor: 0.000001, display: "mm^2" },
    volume: { unit: "mm3", factor: 0.000000001, display: "mm^3" },
    time: { unit: "s", factor: 1, display: "s" },
    mass: { unit: "tonne", factor: 1000, display: "tonne" },
    force: { unit: "N", factor: 1, display: "N" },
    stress: { unit: "MPa", factor: 1_000_000, display: "MPa (N/mm^2)" },
    density: { unit: "tonne/mm3", factor: 1_000_000_000_000, display: "tonne/mm^3" },
    acceleration: { unit: "mm/s2", factor: 0.001, display: "mm/s^2" },
    velocity: { unit: "mm/s", factor: 0.001, display: "mm/s" },
  },
};

const SI_UNITS: Record<Dimension, string> = {
  length: "m", area: "m^2", volume: "m^3", time: "s", mass: "kg", force: "N", stress: "Pa",
  density: "kg/m^3", acceleration: "m/s^2", velocity: "m/s",
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const rounded = (value: number): number => Number(value.toPrecision(12));

function parseInputs(raw: unknown): DimensionalInput[] {
  if (!Array.isArray(raw)) throw new Error("inputs must be an array.");
  if (raw.length < 1) throw new Error("inputs needs at least one declaration.");
  if (raw.length > 500) throw new Error("inputs is limited to 500 declarations.");
  const seen = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`inputs[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (typeof row.path !== "string" || !row.path.trim() || row.path.length > 200) throw new Error(`inputs[${index}].path must be a non-empty string of at most 200 characters.`);
    const key = row.path.trim();
    if (seen.has(key)) throw new Error(`Duplicate input path "${key}".`);
    seen.add(key);
    if (typeof row.dimension !== "string" || !DIMENSIONS.includes(row.dimension as Dimension)) throw new Error(`inputs[${index}].dimension must be one of ${DIMENSIONS.join(", ")}.`);
    if (!finite(row.value)) throw new Error(`inputs[${index}].value must be a finite number.`);
    if (row.unit !== undefined && typeof row.unit !== "string") throw new Error(`inputs[${index}].unit must be a string when given.`);
    const unit = typeof row.unit === "string" && row.unit.trim() ? row.unit.trim() : undefined;
    return { path: key, dimension: row.dimension as Dimension, value: row.value, ...(unit !== undefined ? { unit } : {}) };
  });
}

export function convertDimension(value: number, dimension: Dimension, fromUnit: string): { factor: number; siValue: number; canonicalUnit: string } {
  if (!finite(value)) throw new Error("Value must be finite.");
  const key = normalizeUnit(fromUnit);
  const def = UNIT_TABLE[key];
  if (!def) throw new Error(`Unknown unit "${fromUnit}"; supported units are ${Object.entries(UNIT_TABLE).filter(([, info]) => info.dimension === dimension).map(([name]) => name).join(", ")}.`);
  if (def.dimension !== dimension) throw new Error(`Unit "${fromUnit}" is a ${def.dimension} unit, not a ${dimension} unit.`);
  return { factor: def.factor, siValue: value * def.factor, canonicalUnit: key };
}

function expectedUnitInfo(system: DimensionalSystem, dimension: Dimension): { unit: string; factor: number; display: string } {
  const info = SYSTEM_UNITS[system][dimension];
  if (!info) throw new Error(`Unsupported dimension ${dimension}.`);
  return info;
}

export function assessDimensionalAudit(options: DimensionalAuditOptions): DimensionalAudit {
  if (!options || typeof options !== "object") throw new Error("options must be an object.");
  if (options.system !== "m-N-s" && options.system !== "mm-N-s") throw new Error("system must be m-N-s or mm-N-s.");
  const rawInputs = parseInputs(options.inputs);
  const findings: string[] = [];
  let reviewRequired = false;

  const inputs: DimensionalInputResult[] = rawInputs.map(input => {
    const target = expectedUnitInfo(options.system, input.dimension);
    if (input.unit === undefined) {
      reviewRequired = true;
      const converted = input.value;
      const siValue = converted * target.factor;
      findings.push(`Untagged input "${input.path}" (${input.dimension}): assumed ${target.display} under declared ${options.system}; confirm the unit before applying any conversion or using the numeric value.`);
      return {
        path: input.path, dimension: input.dimension, inputUnit: null, inputValue: input.value,
        expectedUnit: target.display, conversionFactor: 1, status: "untagged",
        convertedValue: rounded(converted), convertedUnit: target.display,
        siValue: rounded(siValue), siUnit: SI_UNITS[input.dimension],
        note: `No unit declared; treated as ${target.display}.`,
      };
    }
    const source = convertDimension(input.value, input.dimension, input.unit);
    const conversionFactor = source.factor / target.factor;
    const converted = input.value * conversionFactor;
    const siValue = converted * target.factor;
    const normalizedInput = normalizeUnit(input.unit);
    const consistent = normalizedInput === target.unit;
    if (!consistent) {
      reviewRequired = true;
      findings.push(`Converted "${input.path}": ${input.value} ${input.unit} = ${rounded(converted)} ${target.display} (factor ${rounded(conversionFactor)}); review before changing case inputs.`);
    }
    return {
      path: input.path, dimension: input.dimension, inputUnit: input.unit, inputValue: input.value,
      expectedUnit: target.display, conversionFactor: rounded(conversionFactor),
      status: consistent ? "consistent" : "converted",
      convertedValue: rounded(converted), convertedUnit: target.display,
      siValue: rounded(siValue), siUnit: SI_UNITS[input.dimension],
    };
  });

  const checksRaw = options.scaleChecks ?? [];
  if (!Array.isArray(checksRaw)) throw new Error("scaleChecks must be an array when given.");
  if (checksRaw.length > 100) throw new Error("scaleChecks is limited to 100 checks.");
  const byPath = new Map(inputs.map(input => [input.path, input]));
  const seenChecks = new Set<string>();
  const scaleChecks: ScaleCheckResult[] = checksRaw.map((claim, index) => {
    if (!claim || typeof claim !== "object" || Array.isArray(claim)) throw new Error(`scaleChecks[${index}] must be an object.`);
    const raw = claim as unknown as Record<string, unknown>;
    if (typeof raw.name !== "string" || !raw.name.trim() || raw.name.length > 120) throw new Error(`scaleChecks[${index}].name must be a non-empty string of at most 120 characters.`);
    const name = raw.name.trim();
    if (seenChecks.has(name)) throw new Error(`Duplicate scale check name "${name}".`);
    seenChecks.add(name);
    if (typeof raw.leftPath !== "string" || typeof raw.rightPath !== "string") throw new Error(`scaleChecks[${index}] needs leftPath and rightPath.`);
    const left = byPath.get(raw.leftPath.trim()), right = byPath.get(raw.rightPath.trim());
    if (!left || !right) throw new Error(`scaleChecks[${index}] references an unknown input path.`);
    const expectedRatio = raw.expectedRatio === undefined ? 1 : raw.expectedRatio;
    if (!finite(expectedRatio) || expectedRatio <= 0) throw new Error(`scaleChecks[${index}].expectedRatio must be a positive finite number.`);
    const tolerance = raw.tolerance === undefined ? 1e-6 : raw.tolerance;
    if (!finite(tolerance) || tolerance < 0) throw new Error(`scaleChecks[${index}].tolerance must be a non-negative finite number.`);
    if (raw.note !== undefined && (typeof raw.note !== "string" || raw.note.length > 240)) throw new Error(`scaleChecks[${index}].note must be at most 240 characters.`);
    if (right.convertedValue === 0) {
      reviewRequired = true;
      const result: ScaleCheckResult = {
        name, leftPath: left.path, rightPath: right.path, leftValue: left.convertedValue, rightValue: 0,
        ratio: null, expectedRatio: expectedRatio, relativeError: null, tolerance, ok: false,
        ...(raw.note ? { note: raw.note } : {}), reason: "Right-hand converted value is zero; ratio is undefined.",
      };
      findings.push(`Scale check "${name}" cannot be evaluated: "${right.path}" is zero.`);
      return result;
    }
    const ratio = left.convertedValue / right.convertedValue;
    const relativeError = Math.abs(ratio - expectedRatio) / expectedRatio;
    const ok = Number.isFinite(ratio) && relativeError <= tolerance;
    if (!ok || !Number.isFinite(ratio)) {
      reviewRequired = true;
      const mismatchFactor = ok || !Number.isFinite(ratio) ? 1 : Math.abs(expectedRatio / ratio);
      findings.push(`Scale check "${name}" failed: "${left.path}" / "${right.path}" = ${Number.isFinite(ratio) ? rounded(ratio) : "undefined"} (expected ${rounded(expectedRatio)}, relative error ${Number.isFinite(relativeError) ? relativeError.toPrecision(4) : "infinite"} > tolerance ${tolerance}); the values differ by a factor of ${rounded(mismatchFactor)} — check for a unit or length-scale mismatch (for example a 1000x millimetre/metre error).`);
    }
    return {
      name, leftPath: left.path, rightPath: right.path,
      leftValue: left.convertedValue, rightValue: right.convertedValue,
      ratio: Number.isFinite(ratio) ? rounded(ratio) : null, expectedRatio, relativeError: Number.isFinite(relativeError) ? rounded(relativeError) : null,
      tolerance, ok, ...(raw.note ? { note: raw.note } : {}),
      ...(!ok ? { reason: `Observed ratio ${Number.isFinite(ratio) ? rounded(ratio) : "undefined"} differs from expected ${rounded(expectedRatio)}; mismatch factor ${Number.isFinite(ratio) ? rounded(Math.abs(expectedRatio / ratio)) : "undefined"}.` } : {}),
    };
  });

  return {
    version: 1,
    system: options.system,
    declaredUnits: Object.fromEntries(DIMENSIONS.map(dimension => [dimension, expectedUnitInfo(options.system, dimension).display])) as Record<Dimension, string>,
    inputs,
    scaleChecks,
    reviewRequired,
    findings,
    formula: "convertedValue(declared) = inputValue * (unitFactorToSI(inputUnit) / unitFactorToSI(expectedUnit)); siValue = convertedValue * unitFactorToSI(expectedUnit); consistent unit systems are m-N-s (m, s, kg, N, Pa, kg/m^3, m/s^2, m/s) and mm-N-s (mm, s, tonne, N, MPa = N/mm^2, tonne/mm^3, mm/s^2, mm/s); scale-check ratio = left.convertedValue / right.convertedValue with relativeError = |ratio - expectedRatio| / expectedRatio and pass when relativeError <= tolerance.",
    assumptions: [
      "Inputs are declared scalars; time functions, boundary tables and material tables are represented by their scalar values or characteristic quantities supplied in inputs.",
      "A missing unit is interpreted in the declared system only to preview the number; it is always flagged untagged and marked for review.",
      "The mm-N-s system uses newton, millimetre and second with the derived consistent mass unit tonne (1000 kg), density tonne/mm^3 and stress MPa (N/mm^2).",
      "Scale checks compare already-converted values; an expectedRatio defaults to 1 and a generous tolerance must be chosen explicitly when geometry and mesh extents are only approximately equal.",
    ],
    exclusions: [
      "No input is written, converted in place or applied to a case; every conversion is a preview.",
      "Unknown units, incompatible dimensions and unit labels not in the explicit table are rejected rather than guessed.",
      "Scale checks do not inspect mesh coordinates or files automatically; they evaluate only the declared input paths.",
    ],
  };
}

export function dimensionalAuditTool(): AppTool {
  return {
    name: "app__run_dimensional_audit",
    description:
      "Read-only dimensional audit of an explicit case declaration against a consistent unit system (m-N-s: m, s, kg, N, Pa, kg/m^3, m/s^2, m/s; mm-N-s: mm, s, tonne, N, MPa=N/mm^2, tonne/mm^3, mm/s^2, mm/s). Converts each {path, dimension, value, unit?} input to the declared system and SI with explicit factors, flags untagged inputs as assumed in the declared system and requires review, rejects unknown/incompatible units, and evaluates optional scaleChecks {name, leftPath, rightPath, expectedRatio?, tolerance?, note?} to expose length-scale errors such as a thousandfold millimetre/metre mismatch. Never writes or applies changed inputs. Returns formula, assumptions, exclusions, findings and reviewRequired.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["system", "inputs"],
      properties: {
        system: { type: "string", enum: ["m-N-s", "mm-N-s"] },
        inputs: {
          type: "array", minItems: 1, maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["path", "dimension", "value"],
            properties: {
              path: { type: "string", minLength: 1 },
              dimension: { type: "string", enum: DIMENSIONS },
              value: { type: "number" },
              unit: { type: "string", description: "Declared unit (m, cm, mm, m^2, ..., s, ms, kg, t/tonne, N, kN, Pa, MPa, GPa, kg/m^3, g/cm^3, tonne/mm^3, m/s^2, ...); omit to flag untagged." },
            },
          },
        },
        scaleChecks: {
          type: "array", maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["name", "leftPath", "rightPath"],
            properties: {
              name: { type: "string", minLength: 1 },
              leftPath: { type: "string", minLength: 1 },
              rightPath: { type: "string", minLength: 1 },
              expectedRatio: { type: "number", exclusiveMinimum: 0 },
              tolerance: { type: "number", minimum: 0 },
              note: { type: "string" },
            },
          },
        },
      },
    },
    invoke: async (args) => assessDimensionalAudit(args as unknown as DimensionalAuditOptions),
  };
}
