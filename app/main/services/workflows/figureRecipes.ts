/**
 * Figure and table recipe audit/recreation planner over explicit records
 * (pure, Electron-free; no files are read, written, rendered, rasterized,
 * uploaded or opened).
 *
 * Saves/validates source run digests, measurement definitions, ordered value
 * transformations, axis labels/units/limits/scales, accessible color palettes
 * and annotations; renders deterministic inline SVG vector plot markup, a
 * machine-readable JSON/CSV table and a print-resolution raster export plan;
 * and recreates a recipe from a relocated project's raw series to compare
 * plotted values and units against the saved figure. Nothing is exported to
 * disk or executed.
 */
import type { AppTool } from "../chat/appTools";

export type FigureScale = "linear" | "log";
export type FigureTransformOp =
  | "convert-unit" | "scale" | "offset" | "normalize" | "absolute" | "negate" | "filter" | "sort-x" | "moving-average";
export type FigureReduction = "value" | "mean" | "max" | "min" | "integral" | "magnitude";

const SCALES: FigureScale[] = ["linear", "log"];
const TRANSFORM_OPS: FigureTransformOp[] = [
  "convert-unit", "scale", "offset", "normalize", "absolute", "negate", "filter", "sort-x", "moving-average",
];
const REDUCTIONS: FigureReduction[] = ["value", "mean", "max", "min", "integral", "magnitude"];
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const SHA256_HEX = /^[0-9a-fA-F]{64}$/;
const MIN_CONTRAST = 3;
const MIN_DELTA_E = 10;
const COLOR_VISION_KEYS = ["normal", "deuteranopia", "protanopia", "tritanopia"] as const;

const UNITS: Record<string, { dimension: string; factor: number }> = {
  "1": { dimension: "dimensionless", factor: 1 }, "-": { dimension: "dimensionless", factor: 1 }, "%": { dimension: "dimensionless", factor: 0.01 },
  m: { dimension: "length", factor: 1 }, cm: { dimension: "length", factor: 0.01 }, mm: { dimension: "length", factor: 0.001 }, km: { dimension: "length", factor: 1000 },
  s: { dimension: "time", factor: 1 }, ms: { dimension: "time", factor: 0.001 }, min: { dimension: "time", factor: 60 }, h: { dimension: "time", factor: 3600 },
  N: { dimension: "force", factor: 1 }, kN: { dimension: "force", factor: 1000 }, MN: { dimension: "force", factor: 1e6 },
  Pa: { dimension: "stress", factor: 1 }, kPa: { dimension: "stress", factor: 1e3 }, MPa: { dimension: "stress", factor: 1e6 }, GPa: { dimension: "stress", factor: 1e9 },
  "N/m2": { dimension: "stress", factor: 1 }, "N/mm2": { dimension: "stress", factor: 1e6 }, bar: { dimension: "stress", factor: 1e5 },
  kg: { dimension: "mass", factor: 1 }, g: { dimension: "mass", factor: 0.001 }, tonne: { dimension: "mass", factor: 1000 },
  "m/s": { dimension: "velocity", factor: 1 }, "mm/s": { dimension: "velocity", factor: 0.001 },
  "m/s2": { dimension: "acceleration", factor: 1 }, "mm/s2": { dimension: "acceleration", factor: 0.001 },
  m2: { dimension: "area", factor: 1 }, cm2: { dimension: "area", factor: 1e-4 }, mm2: { dimension: "area", factor: 1e-6 },
  m3: { dimension: "volume", factor: 1 }, cm3: { dimension: "volume", factor: 1e-6 }, mm3: { dimension: "volume", factor: 1e-9 },
  J: { dimension: "energy", factor: 1 }, kJ: { dimension: "energy", factor: 1000 },
  W: { dimension: "power", factor: 1 }, kW: { dimension: "power", factor: 1000 },
  Hz: { dimension: "frequency", factor: 1 }, kHz: { dimension: "frequency", factor: 1000 },
  "kg/m3": { dimension: "density", factor: 1 }, "g/cm3": { dimension: "density", factor: 1000 }, "tonne/mm3": { dimension: "density", factor: 1e12 },
};

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const finiteNumber = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} must be a finite number.`);
  return value;
};
const optionalFinite = (value: unknown, path: string): number | null => {
  if (value === undefined || value === null) return null;
  return finiteNumber(value, path);
};
const positiveNumber = (value: unknown, path: string): number => {
  const number = finiteNumber(value, path);
  if (number <= 0) throw new Error(`${path} must be positive.`);
  return number;
};
const nonNegativeNumber = (value: unknown, path: string): number => {
  const number = finiteNumber(value, path);
  if (number < 0) throw new Error(`${path} must be non-negative.`);
  return number;
};
const positiveInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) throw new Error(`${path} must be a positive integer.`);
  return value;
};
const parseHex = (value: unknown, path: string): string => {
  const text = nonEmpty(value, path, 20);
  if (!HEX_COLOR.test(text)) throw new Error(`${path} must be a #RRGGBB color.`);
  return text.toLowerCase();
};
const parseDigest = (value: unknown, path: string): string => {
  const text = nonEmpty(value, path, 80);
  if (!SHA256_HEX.test(text)) throw new Error(`${path} must be a 64-character hexadecimal SHA-256 digest.`);
  return text.toLowerCase();
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function formatSvgNumber(value: number): string {
  if (Object.is(value, -0)) return "0";
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}
function formatLabelNumber(value: number): string {
  if (Object.is(value, -0)) return "0";
  if (Math.abs(value) >= 1e6 || (Math.abs(value) > 0 && Math.abs(value) < 1e-3)) return value.toExponential(3);
  return String(Number(value.toPrecision(10)));
}
function csvCell(value: string | number | null): string {
  if (value === null) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
function hexToRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linearToSrgb(channel: number): number {
  const c = Math.max(0, Math.min(1, channel));
  return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
}
function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function linearRgbToLab(linear: [number, number, number]): [number, number, number] {
  const [r, g, b] = linear;
  const x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
  const z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x / 0.95047);
  const fy = f(y / 1);
  const fz = f(z / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function simulateLinear(channels: [number, number, number], mode: typeof COLOR_VISION_KEYS[number]): [number, number, number] {
  const [r, g, b] = channels;
  if (mode === "normal") return [r, g, b];
  if (mode === "protanopia") return [0.567 * r + 0.433 * g, 0.558 * r + 0.442 * g, 0.242 * g + 0.758 * b];
  if (mode === "deuteranopia") return [0.625 * r + 0.375 * g, 0.7 * r + 0.3 * g, 0.3 * g + 0.7 * b];
  return [0.95 * r + 0.05 * g, 0.433 * g + 0.567 * b, 0.475 * g + 0.525 * b];
}
function deltaEFor(rgbA: [number, number, number], rgbB: [number, number, number], mode: typeof COLOR_VISION_KEYS[number]): number {
  const a = simulateLinear([srgbToLinear(rgbA[0]), srgbToLinear(rgbA[1]), srgbToLinear(rgbA[2])], mode);
  const b = simulateLinear([srgbToLinear(rgbB[0]), srgbToLinear(rgbB[1]), srgbToLinear(rgbB[2])], mode);
  const labA = linearRgbToLab(a);
  const labB = linearRgbToLab(b);
  return Math.sqrt((labA[0] - labB[0]) ** 2 + (labA[1] - labB[1]) ** 2 + (labA[2] - labB[2]) ** 2);
}

interface Axis { label: string; unit: string; min: number | null; max: number | null; scale: FigureScale; }
interface ParsedSample { x: number; y: number | null; }
interface ParsedSeries {
  id: string; label: string; color: string;
  measurement: { field: string; component: string | null; region: string | null; time: number | null; reduction: FigureReduction; unit: string };
  samples: ParsedSample[];
}
type ParsedTransformation =
  | { id: string; seriesId: string | null; op: "convert-unit"; toUnit: string; description: string }
  | { id: string; seriesId: string | null; op: "scale"; factor: number; description: string }
  | { id: string; seriesId: string | null; op: "offset"; value: number; description: string }
  | { id: string; seriesId: string | null; op: "normalize"; mode: "maxAbs" | "max" | "minMax"; description: string }
  | { id: string; seriesId: string | null; op: "absolute" | "negate" | "sort-x"; description: string }
  | { id: string; seriesId: string | null; op: "filter"; minX: number | null; maxX: number | null; minY: number | null; maxY: number | null; description: string }
  | { id: string; seriesId: string | null; op: "moving-average"; window: number; description: string };
interface ParsedAnnotation {
  id: string; text: string; kind: "point" | "note"; x: number | null; y: number | null;
  seriesId: string | null; color: string;
}
interface PaletteAccessibility {
  accessible: boolean;
  contrastThreshold: number;
  minContrast: number;
  contrastRows: Array<{ color: string; ratio: number; passes: boolean }>;
  deltaEThreshold: number;
  minDeltaE: Record<typeof COLOR_VISION_KEYS[number], number | null>;
  colorBlindSafe: boolean;
  issues: string[];
}
interface ParsedRelocation {
  runId: string; runDigest: string; projectPath: string; xUnit: string | null;
  series: Array<{ seriesId: string; unit: string; samples: ParsedSample[] }>;
}

function describeTransformation(parsed: { id: string; seriesId: string | null; op: FigureTransformOp; detail: string }): string {
  const scope = parsed.seriesId === null ? "all series" : `series "${parsed.seriesId}"`;
  return `${parsed.id} (${scope}): ${parsed.op} ${parsed.detail}`.trim();
}
function convertUnitFactor(fromUnit: string, toUnit: string): { factor: number } | { error: string } {
  const from = UNITS[fromUnit];
  const to = UNITS[toUnit];
  if (!from) return { error: `Cannot convert from unknown unit "${fromUnit}".` };
  if (!to) return { error: `Cannot convert to unknown unit "${toUnit}".` };
  if (from.dimension !== to.dimension) return { error: `Cannot convert unit "${fromUnit}" (${from.dimension}) to "${toUnit}" (${to.dimension}).` };
  return { factor: from.factor / to.factor };
}
interface AppliedTransformation {
  id: string;
  seriesId: string | null;
  op: FigureTransformOp;
  description: string;
  beforeUnit: string;
  afterUnit: string;
  sampleCountBefore: number;
  sampleCountAfter: number;
  error: string | null;
}
function applyTransformations(initialSamples: ParsedSample[], initialUnit: string, transforms: ParsedTransformation[]): {
  samples: ParsedSample[]; unit: string; applied: AppliedTransformation[]; errors: string[];
} {
  let samples = initialSamples.map(sample => ({ ...sample }));
  let unit = initialUnit;
  const applied: AppliedTransformation[] = [];
  const errors: string[] = [];
  for (const transform of transforms) {
    const beforeUnit = unit;
    const beforeCount = samples.length;
    const detail = transform.op === "convert-unit" ? `to "${transform.toUnit}"`
      : transform.op === "scale" ? `factor ${transform.factor}`
        : transform.op === "offset" ? `offset ${transform.value}`
          : transform.op === "normalize" ? `mode ${transform.mode}`
            : transform.op === "filter" ? `bounds ${JSON.stringify({ minX: transform.minX, maxX: transform.maxX, minY: transform.minY, maxY: transform.maxY })}`
              : transform.op === "moving-average" ? `window ${transform.window}` : "";
    const description = describeTransformation({ id: transform.id, seriesId: transform.seriesId, op: transform.op, detail });
    let error: string | null = null;
    if (transform.op === "convert-unit") {
      const converted = convertUnitFactor(unit, transform.toUnit);
      if ("error" in converted) {
        error = converted.error;
      } else {
        samples = samples.map(sample => ({ x: sample.x, y: sample.y === null ? null : sample.y * converted.factor }));
        unit = transform.toUnit;
      }
    } else if (transform.op === "scale") {
      samples = samples.map(sample => ({ x: sample.x, y: sample.y === null ? null : sample.y * transform.factor }));
    } else if (transform.op === "offset") {
      samples = samples.map(sample => ({ x: sample.x, y: sample.y === null ? null : sample.y + transform.value }));
    } else if (transform.op === "absolute") {
      samples = samples.map(sample => ({ x: sample.x, y: sample.y === null ? null : Math.abs(sample.y) }));
    } else if (transform.op === "negate") {
      samples = samples.map(sample => ({ x: sample.x, y: sample.y === null ? null : -sample.y }));
    } else if (transform.op === "sort-x") {
      samples = samples
        .map((sample, index) => ({ sample, index }))
        .sort((a, b) => a.sample.x - b.sample.x || a.index - b.index)
        .map(entry => entry.sample);
    } else if (transform.op === "filter") {
      samples = samples.filter(sample =>
        (transform.minX === null || sample.x >= transform.minX)
        && (transform.maxX === null || sample.x <= transform.maxX)
        && (sample.y === null || ((transform.minY === null || sample.y >= transform.minY) && (transform.maxY === null || sample.y <= transform.maxY))));
    } else if (transform.op === "normalize") {
      const finiteValues = samples.map(sample => sample.y).filter((value): value is number => value !== null);
      if (transform.mode === "minMax") {
        if (finiteValues.length > 0) {
          const min = Math.min(...finiteValues);
          const max = Math.max(...finiteValues);
          samples = samples.map(sample => ({ x: sample.x, y: sample.y === null ? null : max === min ? 0 : (sample.y - min) / (max - min) }));
        }
        unit = "1";
      } else {
        const basis = transform.mode === "maxAbs"
          ? Math.max(0, ...finiteValues.map(value => Math.abs(value)))
          : (finiteValues.length > 0 ? Math.max(...finiteValues) : 0);
        const factor = basis !== 0 ? 1 / basis : 1;
        samples = samples.map(sample => ({ x: sample.x, y: sample.y === null ? null : sample.y * factor }));
        unit = "1";
      }
    } else if (transform.op === "moving-average") {
      const smoothed: ParsedSample[] = [];
      const recent: number[] = [];
      for (const sample of samples) {
        if (sample.y === null) {
          smoothed.push({ x: sample.x, y: null });
          continue;
        }
        recent.push(sample.y);
        while (recent.length > transform.window) recent.shift();
        const mean = recent.reduce((sum, value) => sum + value, 0) / recent.length;
        smoothed.push({ x: sample.x, y: mean });
      }
      samples = smoothed;
    }
    if (error !== null) errors.push(`${transform.id}: ${error}`);
    applied.push({
      id: transform.id, seriesId: transform.seriesId, op: transform.op, description,
      beforeUnit, afterUnit: unit, sampleCountBefore: beforeCount, sampleCountAfter: samples.length, error,
    });
    if (error !== null) break;
  }
  return { samples, unit, applied, errors };
}
function evaluatePalette(backgroundHex: string, colors: string[]): PaletteAccessibility {
  const backgroundRgb = hexToRgb(backgroundHex);
  const rgbList = colors.map(hexToRgb);
  const issues: string[] = [];
  const contrastRows = colors.map((color, index) => {
    const ratio = contrastRatio(rgbList[index], backgroundRgb);
    const passes = ratio >= MIN_CONTRAST;
    if (!passes) issues.push(`Color "${color}" contrast ratio ${Number(ratio.toFixed(3))} against background "${backgroundHex}" is below ${MIN_CONTRAST}.`);
    return { color, ratio: Number(ratio.toFixed(3)), passes };
  });
  const minDeltaE: Record<typeof COLOR_VISION_KEYS[number], number | null> = {
    normal: null, deuteranopia: null, protanopia: null, tritanopia: null,
  };
  for (const mode of COLOR_VISION_KEYS) {
    let min: number | null = null;
    for (let i = 0; i < rgbList.length; i++) {
      for (let j = i + 1; j < rgbList.length; j++) {
        const delta = deltaEFor(rgbList[i], rgbList[j], mode);
        min = min === null ? delta : Math.min(min, delta);
      }
    }
    minDeltaE[mode] = min === null ? null : Number(min.toFixed(3));
    if (min !== null && min < MIN_DELTA_E) {
      issues.push(`Palette colors are not distinguishable for ${mode} vision (minimum DeltaE ${Number(min.toFixed(3))} < ${MIN_DELTA_E}).`);
    }
  }
  const contrastPass = contrastRows.every(row => row.passes);
  const colorBlindSafe = COLOR_VISION_KEYS.every(mode => minDeltaE[mode] === null || minDeltaE[mode] as number >= MIN_DELTA_E);
  return {
    accessible: contrastPass && colorBlindSafe, contrastThreshold: MIN_CONTRAST,
    minContrast: contrastRows.length > 0 ? Math.min(...contrastRows.map(row => row.ratio)) : 0,
    contrastRows, deltaEThreshold: MIN_DELTA_E, minDeltaE, colorBlindSafe, issues,
  };
}

export interface FigureRecipeOptions {
  recipes: Array<{
    id: string;
    title: string;
    source: { runId: string; runDigest: string; projectPath?: string | null; resultFile?: string | null };
    axes: {
      x: { label: string; unit: string; min?: number | null; max?: number | null; scale?: FigureScale };
      y: { label: string; unit: string; min?: number | null; max?: number | null; scale?: FigureScale };
    };
    style: {
      columns: 1 | 2;
      widthInches: number;
      heightInches: number;
      dpi?: number;
      palette: { name?: string | null; background?: string; colors: string[] };
    };
    series: Array<{
      id: string; label: string; color?: string;
      measurement: {
        field: string; component?: string | null; region?: string | null;
        time?: number | null; reduction: FigureReduction; unit: string;
      };
      samples: Array<{ x: number; y: number | null }>;
    }>;
    transformations?: Array<{
      id?: string; seriesId?: string | null; op: FigureTransformOp;
      toUnit?: string; factor?: number; value?: number; mode?: "maxAbs" | "max" | "minMax";
      minX?: number | null; maxX?: number | null; minY?: number | null; maxY?: number | null;
      window?: number;
    }>;
    annotations?: Array<{
      id?: string; text: string; kind?: "point" | "note"; x?: number | null; y?: number | null;
      seriesId?: string | null; color?: string;
    }>;
    comparisonTolerance?: { absolute?: number; relativePercent?: number };
    relocation?: {
      runId: string; runDigest: string; projectPath: string; xUnit?: string | null;
      series: Array<{ seriesId: string; unit: string; samples: Array<{ x: number; y: number | null }> }>;
    };
  }>;
}

export interface ParsedAxisReport { label: string; unit: string; min: number | null; max: number | null; scale: FigureScale; }
export interface FigureAnnotationReport {
  id: string; text: string; kind: "point" | "note"; x: number | null; y: number | null;
  seriesId: string | null; color: string; inAxisLimits: boolean | null;
}
export interface FigureTransformationDefinition {
  id: string; seriesId: string | null; op: FigureTransformOp; parameters: Record<string, unknown>; description: string;
}
export interface FigureSeriesReport {
  id: string; label: string; color: string;
  measurement: ParsedSeries["measurement"];
  sampleCount: number;
  unit: string;
  unitMatchesAxis: boolean;
  appliedTransformations: AppliedTransformation[];
  samples: ParsedSample[];
  plottedSampleCount: number;
  clippedSampleCount: number;
  nullSampleCount: number;
  issues: string[];
}
export interface FigureTable {
  columns: ["seriesId", "seriesLabel", "sampleIndex", "x", "y", "xUnit", "yUnit"];
  rows: Array<{ seriesId: string; seriesLabel: string; sampleIndex: number; x: number; y: number | null; xUnit: string; yUnit: string }>;
  rowCount: number;
  csv: string;
}
export interface FigureSeriesComparison {
  seriesId: string;
  present: boolean;
  originalUnit: string | null;
  relocatedUnit: string | null;
  unitMatch: boolean;
  originalSampleCount: number;
  relocatedSampleCount: number;
  countMatch: boolean;
  maxXDeviation: number | null;
  maxYDeviation: number | null;
  withinTolerance: boolean;
  mismatches: Array<{
    sampleIndex: number; xOriginal: number; xRelocated: number;
    yOriginal: number | null; yRelocated: number | null;
    xWithinTolerance: boolean; yWithinTolerance: boolean; reasons: string[];
  }>;
}
export interface FigureRelocationReport {
  provided: true;
  runId: string;
  runDigest: string;
  sourceRunDigest: string;
  digestMatches: boolean;
  projectPath: string;
  sourceProjectPath: string | null;
  pathChanged: boolean;
  xUnitOriginal: string;
  xUnitRelocated: string;
  xUnitMatches: boolean;
  unitMatches: boolean;
  valuesMatch: boolean;
  withinTolerance: boolean;
  series: FigureSeriesComparison[];
  missingSeriesIds: string[];
  extraSeriesIds: string[];
  issues: string[];
}
export interface FigureRecipeReport {
  id: string;
  title: string;
  source: { runId: string; runDigest: string; projectPath: string | null; resultFile: string | null };
  status: "verified" | "gaps";
  issues: string[];
  axes: { x: ParsedAxisReport; y: ParsedAxisReport };
  effectiveLimits: {
    x: { min: number | null; max: number | null };
    y: { min: number | null; max: number | null };
  };
  style: { columns: 1 | 2; widthInches: number; heightInches: number; dpi: number; printResolution: boolean };
  palette: {
    name: string | null; background: string; colors: string[]; accessibility: PaletteAccessibility;
  };
  annotations: FigureAnnotationReport[];
  transformations: FigureTransformationDefinition[];
  series: FigureSeriesReport[];
  vector: { format: "svg"; svg: string; widthInches: number; heightInches: number; executed: false };
  raster: {
    format: "png"; dpi: number; widthPixels: number; heightPixels: number;
    printResolution: boolean; executed: false;
  };
  table: FigureTable;
  exportChoices: {
    formats: ["svg", "png", "csv"];
    vectorPathHint: string; rasterPathHint: string; tablePathHint: string;
    previewOnly: true; executed: false; note: string;
  };
  comparisonTolerance: { absolute: number; relativePercent: number };
  relocation: FigureRelocationReport | null;
}
export interface FigureRecipesReport {
  version: 1;
  recipes: FigureRecipeReport[];
  summary: {
    recipes: number; verified: number; gaps: number; series: number; samples: number;
    vectorExports: number; rasterExports: number; tableExports: number; printResolutionRecipes: number;
    accessiblePalettes: number; relocations: number; relocationsWithinTolerance: number;
    blockerCount: number;
  };
  status: "verified" | "gaps";
  blockers: string[];
  requiresReview: true; applied: false; executed: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateFigureRecipes(options: FigureRecipeOptions): FigureRecipesReport {
  if (!isObject(options)) throw new Error("Figure recipe arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (!Array.isArray(opts.recipes) || opts.recipes.length < 1 || opts.recipes.length > 30) throw new Error("recipes must be an array of 1 to 30 entries.");
  const recipeIds = new Set<string>();
  const blockers: string[] = [];
  const recipeReports: FigureRecipeReport[] = [];
  let totalSeries = 0;
  let totalSamples = 0;
  let printResolutionRecipes = 0;
  let accessiblePalettes = 0;
  let relocations = 0;
  let relocationsWithinTolerance = 0;

  for (let recipeIndex = 0; recipeIndex < opts.recipes.length; recipeIndex++) {
    const rawRecipe = opts.recipes[recipeIndex];
    const recipePath = `recipes[${recipeIndex}]`;
    if (!isObject(rawRecipe)) throw new Error(`${recipePath} must be an object.`);
    const id = nonEmpty(rawRecipe.id, `${recipePath}.id`, 200);
    if (recipeIds.has(id)) throw new Error(`Duplicate figure recipe id "${id}".`);
    recipeIds.add(id);
    const title = nonEmpty(rawRecipe.title, `${recipePath}.title`, 500);
    if (!isObject(rawRecipe.source)) throw new Error(`${recipePath}.source must be an object.`);
    const source = {
      runId: nonEmpty(rawRecipe.source.runId, `${recipePath}.source.runId`, 200),
      runDigest: parseDigest(rawRecipe.source.runDigest, `${recipePath}.source.runDigest`),
      projectPath: optionalString(rawRecipe.source.projectPath, `${recipePath}.source.projectPath`, 1000),
      resultFile: optionalString(rawRecipe.source.resultFile, `${recipePath}.source.resultFile`, 1000),
    };
    if (!isObject(rawRecipe.axes)) throw new Error(`${recipePath}.axes must be an object.`);
    const parseAxis = (rawAxis: unknown, axisPath: string): Axis => {
      if (!isObject(rawAxis)) throw new Error(`${axisPath} must be an object.`);
      const label = nonEmpty(rawAxis.label, `${axisPath}.label`, 300);
      const unit = nonEmpty(rawAxis.unit, `${axisPath}.unit`, 100);
      const min = optionalFinite(rawAxis.min, `${axisPath}.min`);
      const max = optionalFinite(rawAxis.max, `${axisPath}.max`);
      if (min !== null && max !== null && min >= max) throw new Error(`${axisPath}.min must be less than max.`);
      const scale = rawAxis.scale === undefined ? "linear" : rawAxis.scale;
      if (!SCALES.includes(scale as FigureScale)) throw new Error(`${axisPath}.scale must be linear or log.`);
      const parsedScale = scale as FigureScale;
      if (parsedScale === "log") {
        if (min !== null && min <= 0) throw new Error(`${axisPath}.min must be positive for a log scale.`);
        if (max !== null && max <= 0) throw new Error(`${axisPath}.max must be positive for a log scale.`);
      }
      return { label, unit, min, max, scale: parsedScale };
    };
    const xAxis = parseAxis(rawRecipe.axes.x, `${recipePath}.axes.x`);
    const yAxis = parseAxis(rawRecipe.axes.y, `${recipePath}.axes.y`);
    if (!isObject(rawRecipe.style)) throw new Error(`${recipePath}.style must be an object.`);
    const styleRaw = rawRecipe.style;
    if (styleRaw.columns !== 1 && styleRaw.columns !== 2) throw new Error(`${recipePath}.style.columns must be 1 or 2.`);
    const columns = styleRaw.columns as 1 | 2;
    const widthInches = positiveNumber(styleRaw.widthInches, `${recipePath}.style.widthInches`);
    if (widthInches < 1 || widthInches > 20) throw new Error(`${recipePath}.style.widthInches must be between 1 and 20.`);
    const heightInches = positiveNumber(styleRaw.heightInches, `${recipePath}.style.heightInches`);
    if (heightInches < 1 || heightInches > 20) throw new Error(`${recipePath}.style.heightInches must be between 1 and 20.`);
    const dpi = styleRaw.dpi === undefined ? 300 : positiveInteger(styleRaw.dpi, `${recipePath}.style.dpi`);
    if (dpi < 72 || dpi > 1200) throw new Error(`${recipePath}.style.dpi must be between 72 and 1200.`);
    if (!isObject(styleRaw.palette)) throw new Error(`${recipePath}.style.palette must be an object.`);
    const paletteRaw = styleRaw.palette;
    const paletteName = optionalString(paletteRaw.name, `${recipePath}.style.palette.name`, 200);
    const background = paletteRaw.background === undefined ? "#ffffff" : parseHex(paletteRaw.background, `${recipePath}.style.palette.background`);
    if (!Array.isArray(paletteRaw.colors) || paletteRaw.colors.length < 1 || paletteRaw.colors.length > 12) throw new Error(`${recipePath}.style.palette.colors must be an array of 1 to 12 #RRGGBB colors.`);
    const paletteColors = paletteRaw.colors.map((color, colorIndex) => parseHex(color, `${recipePath}.style.palette.colors[${colorIndex}]`));

    if (!Array.isArray(rawRecipe.series) || rawRecipe.series.length < 1 || rawRecipe.series.length > 12) throw new Error(`${recipePath}.series must be an array of 1 to 12 entries.`);
    if (paletteColors.length < rawRecipe.series.length) throw new Error(`${recipePath}.style.palette.colors must provide at least one color per series (${rawRecipe.series.length} needed).`);
    const seriesIds = new Set<string>();
    const parsedSeries: ParsedSeries[] = [];
    for (let seriesIndex = 0; seriesIndex < rawRecipe.series.length; seriesIndex++) {
      const rawSeries = rawRecipe.series[seriesIndex];
      const path = `${recipePath}.series[${seriesIndex}]`;
      if (!isObject(rawSeries)) throw new Error(`${path} must be an object.`);
      const seriesId = nonEmpty(rawSeries.id, `${path}.id`, 200);
      if (seriesIds.has(seriesId)) throw new Error(`Duplicate series id "${seriesId}" in recipe "${id}".`);
      seriesIds.add(seriesId);
      if (!isObject(rawSeries.measurement)) throw new Error(`${path}.measurement must be an object.`);
      const mr = rawSeries.measurement;
      if (!REDUCTIONS.includes(mr.reduction as FigureReduction)) throw new Error(`${path}.measurement.reduction must be value, mean, max, min, integral or magnitude.`);
      const measurement = {
        field: nonEmpty(mr.field, `${path}.measurement.field`, 300),
        component: optionalString(mr.component, `${path}.measurement.component`, 200),
        region: optionalString(mr.region, `${path}.measurement.region`, 300),
        time: optionalFinite(mr.time, `${path}.measurement.time`),
        reduction: mr.reduction as FigureReduction,
        unit: nonEmpty(mr.unit, `${path}.measurement.unit`, 100),
      };
      if (!Array.isArray(rawSeries.samples) || rawSeries.samples.length < 1 || rawSeries.samples.length > 10000) throw new Error(`${path}.samples must be an array of 1 to 10000 entries.`);
      const samples = rawSeries.samples.map((rawSample, sampleIndex) => {
        const samplePath = `${path}.samples[${sampleIndex}]`;
        if (!isObject(rawSample)) throw new Error(`${samplePath} must be an object.`);
        const x = finiteNumber(rawSample.x, `${samplePath}.x`);
        const y = rawSample.y === null ? null : finiteNumber(rawSample.y, `${samplePath}.y`);
        return { x, y };
      });
      const color = rawSeries.color === undefined ? paletteColors[seriesIndex] : parseHex(rawSeries.color, `${path}.color`);
      parsedSeries.push({
        id: seriesId, label: nonEmpty(rawSeries.label, `${path}.label`, 300), color, measurement, samples,
      });
    }

    // Transformations.
    const transformations: ParsedTransformation[] = [];
    const transformIds = new Set<string>();
    if (rawRecipe.transformations !== undefined) {
      if (!Array.isArray(rawRecipe.transformations) || rawRecipe.transformations.length > 100) throw new Error(`${recipePath}.transformations must be an array of up to 100 entries.`);
      for (let transformIndex = 0; transformIndex < rawRecipe.transformations.length; transformIndex++) {
        const raw = rawRecipe.transformations[transformIndex];
        const path = `${recipePath}.transformations[${transformIndex}]`;
        if (!isObject(raw)) throw new Error(`${path} must be an object.`);
        const transformId = optionalString(raw.id, `${path}.id`, 200) ?? `transform-${transformIndex + 1}`;
        if (transformIds.has(transformId)) throw new Error(`Duplicate transformation id "${transformId}" in recipe "${id}".`);
        transformIds.add(transformId);
        const seriesId = optionalString(raw.seriesId, `${path}.seriesId`, 200);
        if (seriesId !== null && !seriesIds.has(seriesId)) throw new Error(`${path}.seriesId references unknown series "${seriesId}".`);
        if (!TRANSFORM_OPS.includes(raw.op as FigureTransformOp)) throw new Error(`${path}.op must be ${TRANSFORM_OPS.join(", ")}.`);
        const op = raw.op as FigureTransformOp;
        if (op === "convert-unit") {
          const toUnit = nonEmpty(raw.toUnit, `${path}.toUnit`, 100);
          transformations.push({ id: transformId, seriesId, op, toUnit, description: describeTransformation({ id: transformId, seriesId, op, detail: `to "${toUnit}"` }) });
        } else if (op === "scale") {
          const factor = finiteNumber(raw.factor, `${path}.factor`);
          transformations.push({ id: transformId, seriesId, op, factor, description: describeTransformation({ id: transformId, seriesId, op, detail: `factor ${factor}` }) });
        } else if (op === "offset") {
          const value = finiteNumber(raw.value, `${path}.value`);
          transformations.push({ id: transformId, seriesId, op, value, description: describeTransformation({ id: transformId, seriesId, op, detail: `${value}` }) });
        } else if (op === "normalize") {
          const mode = raw.mode ?? "maxAbs";
          if (mode !== "maxAbs" && mode !== "max" && mode !== "minMax") throw new Error(`${path}.mode must be maxAbs, max or minMax.`);
          transformations.push({ id: transformId, seriesId, op, mode, description: describeTransformation({ id: transformId, seriesId, op, detail: `mode ${mode}` }) });
        } else if (op === "filter") {
          const minX = optionalFinite(raw.minX, `${path}.minX`);
          const maxX = optionalFinite(raw.maxX, `${path}.maxX`);
          const minY = optionalFinite(raw.minY, `${path}.minY`);
          const maxY = optionalFinite(raw.maxY, `${path}.maxY`);
          if (minX === null && maxX === null && minY === null && maxY === null) throw new Error(`${path}.filter requires at least one of minX, maxX, minY or maxY.`);
          if (minX !== null && maxX !== null && minX > maxX) throw new Error(`${path}.minX must not exceed maxX.`);
          if (minY !== null && maxY !== null && minY > maxY) throw new Error(`${path}.minY must not exceed maxY.`);
          transformations.push({
            id: transformId, seriesId, op, minX, maxX, minY, maxY,
            description: describeTransformation({ id: transformId, seriesId, op, detail: `bounds ${JSON.stringify({ minX, maxX, minY, maxY })}` }),
          });
        } else if (op === "moving-average") {
          const window = positiveInteger(raw.window, `${path}.window`);
          if (window > 1000) throw new Error(`${path}.window must be at most 1000.`);
          transformations.push({ id: transformId, seriesId, op, window, description: describeTransformation({ id: transformId, seriesId, op, detail: `window ${window}` }) });
        } else {
          transformations.push({ id: transformId, seriesId, op, description: describeTransformation({ id: transformId, seriesId, op, detail: "" }) });
        }
      }
    }

    // Annotations.
    const annotationIds = new Set<string>();
    const annotationsRaw: ParsedAnnotation[] = [];
    if (rawRecipe.annotations !== undefined) {
      if (!Array.isArray(rawRecipe.annotations) || rawRecipe.annotations.length > 100) throw new Error(`${recipePath}.annotations must be an array of up to 100 entries.`);
      for (let annotationIndex = 0; annotationIndex < rawRecipe.annotations.length; annotationIndex++) {
        const raw = rawRecipe.annotations[annotationIndex];
        const path = `${recipePath}.annotations[${annotationIndex}]`;
        if (!isObject(raw)) throw new Error(`${path} must be an object.`);
        const annotationId = optionalString(raw.id, `${path}.id`, 200) ?? `annotation-${annotationIndex + 1}`;
        if (annotationIds.has(annotationId)) throw new Error(`Duplicate annotation id "${annotationId}" in recipe "${id}".`);
        annotationIds.add(annotationId);
        const text = nonEmpty(raw.text, `${path}.text`, 500);
        const rawKind = raw.kind === undefined ? (raw.x !== undefined && raw.x !== null && raw.y !== undefined && raw.y !== null ? "point" : "note") : raw.kind;
        if (rawKind !== "point" && rawKind !== "note") throw new Error(`${path}.kind must be point or note.`);
        const x = optionalFinite(raw.x, `${path}.x`);
        const y = optionalFinite(raw.y, `${path}.y`);
        if (rawKind === "point" && (x === null || y === null)) throw new Error(`${path}.point annotation requires x and y.`);
        const seriesId = optionalString(raw.seriesId, `${path}.seriesId`, 200);
        if (seriesId !== null && !seriesIds.has(seriesId)) throw new Error(`${path}.seriesId references unknown series "${seriesId}".`);
        const color = raw.color === undefined ? "#222222" : parseHex(raw.color, `${path}.color`);
        annotationsRaw.push({ id: annotationId, text, kind: rawKind, x, y, seriesId, color });
      }
    }

    // Comparison tolerance.
    let comparisonTolerance = { absolute: 1e-9, relativePercent: 0 };
    if (rawRecipe.comparisonTolerance !== undefined) {
      if (!isObject(rawRecipe.comparisonTolerance)) throw new Error(`${recipePath}.comparisonTolerance must be an object.`);
      const ct = rawRecipe.comparisonTolerance;
      if (ct.absolute === undefined && ct.relativePercent === undefined) throw new Error(`${recipePath}.comparisonTolerance requires absolute and/or relativePercent.`);
      comparisonTolerance = {
        absolute: ct.absolute === undefined ? 0 : nonNegativeNumber(ct.absolute, `${recipePath}.comparisonTolerance.absolute`),
        relativePercent: ct.relativePercent === undefined ? 0 : nonNegativeNumber(ct.relativePercent, `${recipePath}.comparisonTolerance.relativePercent`),
      };
    }

    // Relocation.
    let parsedRelocation: ParsedRelocation | null = null;
    if (rawRecipe.relocation !== undefined) {
      if (!isObject(rawRecipe.relocation)) throw new Error(`${recipePath}.relocation must be an object.`);
      const rr = rawRecipe.relocation;
      const relocationRunId = nonEmpty(rr.runId, `${recipePath}.relocation.runId`, 200);
      const relocationDigest = parseDigest(rr.runDigest, `${recipePath}.relocation.runDigest`);
      const relocationProjectPath = nonEmpty(rr.projectPath, `${recipePath}.relocation.projectPath`, 1000);
      const relocationXUnit = optionalString(rr.xUnit, `${recipePath}.relocation.xUnit`, 100);
      if (!Array.isArray(rr.series) || rr.series.length > 12) throw new Error(`${recipePath}.relocation.series must be an array of up to 12 entries.`);
      const seenRelocationSeries = new Set<string>();
      const relocationSeries = rr.series.map((rawSeries, seriesIndex) => {
        const seriesPath = `${recipePath}.relocation.series[${seriesIndex}]`;
        if (!isObject(rawSeries)) throw new Error(`${seriesPath} must be an object.`);
        const seriesId = nonEmpty(rawSeries.seriesId, `${seriesPath}.seriesId`, 200);
        if (seenRelocationSeries.has(seriesId)) throw new Error(`Duplicate relocation series id "${seriesId}".`);
        seenRelocationSeries.add(seriesId);
        const unit = nonEmpty(rawSeries.unit, `${seriesPath}.unit`, 100);
        if (!Array.isArray(rawSeries.samples) || rawSeries.samples.length > 10000) throw new Error(`${seriesPath}.samples must be an array of up to 10000 entries.`);
        const samples = rawSeries.samples.map((rawSample, sampleIndex) => {
          const samplePath = `${seriesPath}.samples[${sampleIndex}]`;
          if (!isObject(rawSample)) throw new Error(`${samplePath} must be an object.`);
          return {
            x: finiteNumber(rawSample.x, `${samplePath}.x`),
            y: rawSample.y === null ? null : finiteNumber(rawSample.y, `${samplePath}.y`),
          };
        });
        return { seriesId, unit, samples };
      });
      parsedRelocation = {
        runId: relocationRunId, runDigest: relocationDigest, projectPath: relocationProjectPath,
        xUnit: relocationXUnit, series: relocationSeries,
      };
    }

    // Evaluate transformations for each series.
    const recipeIssues: string[] = [];
    const seriesReports: FigureSeriesReport[] = [];
    const appliedBySeries = new Map<string, { unit: string; samples: ParsedSample[]; errors: string[]; applied: AppliedTransformation[] }>();
    for (const series of parsedSeries) {
      const applicable = transformations.filter(transform => transform.seriesId === null || transform.seriesId === series.id);
      const result = applyTransformations(series.samples, series.measurement.unit, applicable);
      for (const error of result.errors) recipeIssues.push(`Series "${series.id}" transformation failed: ${error}`);
      const unitMatchesAxis = result.unit === yAxis.unit;
      if (!unitMatchesAxis) recipeIssues.push(`Series "${series.id}" final unit "${result.unit}" does not match y-axis unit "${yAxis.unit}".`);
      const finiteCount = result.samples.filter(sample => sample.y !== null).length;
      if (finiteCount === 0) recipeIssues.push(`Series "${series.id}" has no finite y values to plot.`);
      const seriesIssues: string[] = [];
      for (const error of result.errors) seriesIssues.push(`Transformation failed: ${error}`);
      if (!unitMatchesAxis) seriesIssues.push(`Final unit "${result.unit}" does not match y-axis unit "${yAxis.unit}".`);
      if (finiteCount === 0) seriesIssues.push("No finite y values to plot.");
      appliedBySeries.set(series.id, { unit: result.unit, samples: result.samples, errors: result.errors, applied: result.applied });
      seriesReports.push({
        id: series.id, label: series.label, color: series.color, measurement: series.measurement,
        sampleCount: series.samples.length, unit: result.unit, unitMatchesAxis,
        appliedTransformations: result.applied, samples: result.samples,
        plottedSampleCount: 0, clippedSampleCount: 0, nullSampleCount: result.samples.filter(sample => sample.y === null).length,
        issues: seriesIssues,
      });
    }

    // Effective limits.
    const allSamples = Array.from(appliedBySeries.values()).flatMap(entry => entry.samples);
    const finiteX = allSamples.map(sample => sample.x);
    const finiteY = allSamples.map(sample => sample.y).filter((value): value is number => value !== null);
    let dataXMin: number | null = null;
    let dataXMax: number | null = null;
    for (const value of finiteX) {
      if (dataXMin === null || value < dataXMin) dataXMin = value;
      if (dataXMax === null || value > dataXMax) dataXMax = value;
    }
    let dataYMin: number | null = null;
    let dataYMax: number | null = null;
    for (const value of finiteY) {
      if (dataYMin === null || value < dataYMin) dataYMin = value;
      if (dataYMax === null || value > dataYMax) dataYMax = value;
    }
    const effectiveXMin = xAxis.min ?? dataXMin;
    const effectiveXMax = xAxis.max ?? dataXMax;
    const effectiveYMin = yAxis.min ?? dataYMin;
    const effectiveYMax = yAxis.max ?? dataYMax;
    const effectiveLimits = {
      x: { min: effectiveXMin, max: effectiveXMax },
      y: { min: effectiveYMin, max: effectiveYMax },
    };
    // Log-axis positivity checks and sample clipping counts.
    for (const report of seriesReports) {
      for (const sample of report.samples) {
        if (xAxis.scale === "log" && sample.x <= 0) {
          recipeIssues.push(`Series "${report.id}" has non-positive x value ${sample.x} on a log x-axis.`);
          break;
        }
      }
      if (yAxis.scale === "log" && report.samples.some(sample => sample.y !== null && sample.y <= 0)) {
        recipeIssues.push(`Series "${report.id}" has non-positive y value on a log y-axis.`);
      }
      let plotted = 0;
      let clipped = 0;
      for (const sample of report.samples) {
        if (sample.y === null) continue;
        if (xAxis.scale === "log" && sample.x <= 0) { clipped++; continue; }
        if (yAxis.scale === "log" && sample.y <= 0) { clipped++; continue; }
        const insideX = (effectiveXMin === null || sample.x >= effectiveXMin) && (effectiveXMax === null || sample.x <= effectiveXMax);
        const insideY = (effectiveYMin === null || sample.y >= effectiveYMin) && (effectiveYMax === null || sample.y <= effectiveYMax);
        if (insideX && insideY) plotted++;
        else clipped++;
      }
      report.plottedSampleCount = plotted;
      report.clippedSampleCount = clipped;
      if (plotted === 0) recipeIssues.push(`Series "${report.id}" has no plotted samples inside the axis limits.`);
      if (clipped > 0) report.issues.push(`${clipped} finite sample(s) fall outside the axis limits and are clipped from the plot.`);
      report.issues = report.issues.filter((issue, index, list) => list.indexOf(issue) === index);
    }

    // Palette accessibility.
    const accessibility = evaluatePalette(background, paletteColors);
    if (!accessibility.accessible) {
      for (const issue of accessibility.issues) recipeIssues.push(`Palette is not accessible: ${issue}`);
    }

    // Annotations report with in-limit flag.
    const annotations: FigureAnnotationReport[] = annotationsRaw.map(annotation => {
      let inAxisLimits: boolean | null = null;
      if (annotation.kind === "point" && annotation.x !== null && annotation.y !== null) {
        inAxisLimits = (effectiveXMin === null || annotation.x >= effectiveXMin) && (effectiveXMax === null || annotation.x <= effectiveXMax)
          && (effectiveYMin === null || annotation.y >= effectiveYMin) && (effectiveYMax === null || annotation.y <= effectiveYMax)
          && !(xAxis.scale === "log" && annotation.x <= 0) && !(yAxis.scale === "log" && annotation.y <= 0);
      }
      return {
        id: annotation.id, text: annotation.text, kind: annotation.kind, x: annotation.x, y: annotation.y,
        seriesId: annotation.seriesId, color: annotation.color, inAxisLimits,
      };
    });

    // Machine-readable table.
    const tableRows: FigureTable["rows"] = [];
    for (const report of seriesReports) {
      report.samples.forEach((sample, sampleIndex) => {
        tableRows.push({
          seriesId: report.id, seriesLabel: report.label, sampleIndex,
          x: sample.x, y: sample.y, xUnit: xAxis.unit, yUnit: report.unit,
        });
      });
    }
    const tableColumns: FigureTable["columns"] = ["seriesId", "seriesLabel", "sampleIndex", "x", "y", "xUnit", "yUnit"];
    const csvLines = [tableColumns.join(",")];
    for (const row of tableRows) {
      csvLines.push([
        csvCell(row.seriesId), csvCell(row.seriesLabel), csvCell(row.sampleIndex),
        csvCell(row.x), csvCell(row.y), csvCell(row.xUnit), csvCell(row.yUnit),
      ].join(","));
    }
    const table: FigureTable = {
      columns: tableColumns, rows: tableRows, rowCount: tableRows.length, csv: csvLines.join("\n"),
    };

    // Vector SVG rendering.
    const widthView = Math.round(widthInches * 100);
    const heightView = Math.round(heightInches * 100);
    const left = 64;
    const right = 20;
    const top = 46;
    const bottom = 46;
    const plotLeft = left;
    const plotRight = Math.max(left + 10, widthView - right);
    const plotTop = top;
    const plotBottom = Math.max(top + 10, heightView - bottom);
    const plotWidth = plotRight - plotLeft;
    const plotHeight = plotBottom - plotTop;
    const xRange = (effectiveXMin !== null && effectiveXMax !== null && effectiveXMax > effectiveXMin) ? [effectiveXMin, effectiveXMax] : null;
    const yRange = (effectiveYMin !== null && effectiveYMax !== null && effectiveYMax > effectiveYMin) ? [effectiveYMin, effectiveYMax] : null;
    const mapX = (value: number): number | null => {
      if (effectiveXMin === null || effectiveXMax === null) return null;
      if (xAxis.scale === "log") {
        if (value <= 0 || effectiveXMin <= 0 || effectiveXMax <= 0) return null;
        const lv = Math.log10(value), lmin = Math.log10(effectiveXMin), lmax = Math.log10(effectiveXMax);
        if (lmax === lmin) return plotLeft + plotWidth / 2;
        return plotLeft + ((lv - lmin) / (lmax - lmin)) * plotWidth;
      }
      if (!xRange) return plotLeft + plotWidth / 2;
      return plotLeft + ((value - effectiveXMin) / (effectiveXMax - effectiveXMin)) * plotWidth;
    };
    const mapY = (value: number): number | null => {
      if (effectiveYMin === null || effectiveYMax === null) return null;
      if (yAxis.scale === "log") {
        if (value <= 0 || effectiveYMin <= 0 || effectiveYMax <= 0) return null;
        const lv = Math.log10(value), lmin = Math.log10(effectiveYMin), lmax = Math.log10(effectiveYMax);
        if (lmax === lmin) return plotTop + plotHeight / 2;
        return plotBottom - ((lv - lmin) / (lmax - lmin)) * plotHeight;
      }
      if (!yRange) return plotTop + plotHeight / 2;
      return plotBottom - ((value - effectiveYMin) / (effectiveYMax - effectiveYMin)) * plotHeight;
    };
    const svgParts: string[] = [];
    svgParts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${widthInches}in" height="${heightInches}in" viewBox="0 0 ${widthView} ${heightView}" role="img">`);
    svgParts.push(`<rect x="0" y="0" width="${widthView}" height="${heightView}" fill="${background}"/>`);
    svgParts.push(`<text x="${plotLeft}" y="22" font-family="sans-serif" font-size="13" font-weight="bold" fill="#111111">${escapeXml(title)}</text>`);
    // Legend at top right.
    let legendY = 16;
    for (const report of seriesReports) {
      svgParts.push(`<line x1="${plotRight - 120}" y1="${legendY - 4}" x2="${plotRight - 104}" y2="${legendY - 4}" stroke="${report.color}" stroke-width="2"/>`);
      svgParts.push(`<text x="${plotRight - 98}" y="${legendY}" font-family="sans-serif" font-size="9" fill="#111111">${escapeXml(report.label)}</text>`);
      legendY += 12;
    }
    // Axes and tick labels.
    svgParts.push(`<line x1="${plotLeft}" y1="${plotBottom}" x2="${plotRight}" y2="${plotBottom}" stroke="#333333" stroke-width="1"/>`);
    svgParts.push(`<line x1="${plotLeft}" y1="${plotTop}" x2="${plotLeft}" y2="${plotBottom}" stroke="#333333" stroke-width="1"/>`);
    const xLabelText = `${xAxis.label} (${xAxis.unit})${xAxis.scale === "log" ? " [log]" : ""}`;
    const yLabelText = `${yAxis.label} (${yAxis.unit})${yAxis.scale === "log" ? " [log]" : ""}`;
    svgParts.push(`<text x="${plotLeft + plotWidth / 2}" y="${heightView - 12}" font-family="sans-serif" font-size="10" text-anchor="middle" fill="#111111">${escapeXml(xLabelText)}</text>`);
    svgParts.push(`<text x="14" y="${plotTop + plotHeight / 2}" font-family="sans-serif" font-size="10" text-anchor="middle" fill="#111111" transform="rotate(-90 14 ${plotTop + plotHeight / 2})">${escapeXml(yLabelText)}</text>`);
    if (effectiveXMin !== null && effectiveXMax !== null) {
      svgParts.push(`<text x="${plotLeft}" y="${plotBottom + 14}" font-family="sans-serif" font-size="8" fill="#333333">${escapeXml(formatLabelNumber(effectiveXMin))}</text>`);
      svgParts.push(`<text x="${plotRight}" y="${plotBottom + 14}" font-family="sans-serif" font-size="8" text-anchor="end" fill="#333333">${escapeXml(formatLabelNumber(effectiveXMax))}</text>`);
    }
    if (effectiveYMin !== null && effectiveYMax !== null) {
      svgParts.push(`<text x="${plotLeft - 6}" y="${plotBottom + 3}" font-family="sans-serif" font-size="8" text-anchor="end" fill="#333333">${escapeXml(formatLabelNumber(effectiveYMin))}</text>`);
      svgParts.push(`<text x="${plotLeft - 6}" y="${plotTop + 3}" font-family="sans-serif" font-size="8" text-anchor="end" fill="#333333">${escapeXml(formatLabelNumber(effectiveYMax))}</text>`);
    }
    // Series polylines and markers (contiguous mapped segments).
    for (const report of seriesReports) {
      let segment: Array<{ px: number; py: number }> = [];
      const flushSegment = () => {
        if (segment.length >= 2) {
          svgParts.push(`<polyline fill="none" stroke="${report.color}" stroke-width="1.5" points="${segment.map(point => `${formatSvgNumber(point.px)},${formatSvgNumber(point.py)}`).join(" ")}"/>`);
        }
        segment = [];
      };
      for (const sample of report.samples) {
        if (sample.y === null) { flushSegment(); continue; }
        const px = mapX(sample.x);
        const py = mapY(sample.y);
        const inside = px !== null && py !== null
          && px >= plotLeft - 1e-6 && px <= plotRight + 1e-6 && py >= plotTop - 1e-6 && py <= plotBottom + 1e-6;
        if (!inside || px === null || py === null) { flushSegment(); continue; }
        segment.push({ px, py });
        svgParts.push(`<circle cx="${formatSvgNumber(px)}" cy="${formatSvgNumber(py)}" r="2.2" fill="${report.color}"/>`);
      }
      flushSegment();
    }
    // Annotations: point annotations inside limits get a marker+text; others become notes.
    let noteY = plotTop + 16;
    for (let index = 0; index < annotations.length; index++) {
      const annotation = annotations[index];
      let placedAsPoint = false;
      if (annotation.kind === "point" && annotation.x !== null && annotation.y !== null && annotation.inAxisLimits === true) {
        const px = mapX(annotation.x);
        const py = mapY(annotation.y);
        if (px !== null && py !== null && px >= plotLeft && px <= plotRight && py >= plotTop && py <= plotBottom) {
          const color = annotation.seriesId !== null
            ? (seriesReports.find(report => report.id === annotation.seriesId)?.color ?? annotation.color)
            : annotation.color;
          svgParts.push(`<circle cx="${formatSvgNumber(px)}" cy="${formatSvgNumber(py)}" r="3.5" fill="none" stroke="${color}" stroke-width="1.5"/>`);
          svgParts.push(`<text x="${formatSvgNumber(px + 6)}" y="${formatSvgNumber(py - 6)}" font-family="sans-serif" font-size="9" fill="${annotation.color}">${escapeXml(annotation.text)}</text>`);
          placedAsPoint = true;
        }
      }
      if (!placedAsPoint) {
        svgParts.push(`<text x="${plotLeft + 6}" y="${noteY}" font-family="sans-serif" font-size="9" fill="${annotation.color}">${escapeXml(annotation.text)}</text>`);
        noteY += 12;
      }
    }
    svgParts.push("</svg>");
    const svg = svgParts.join("");

    // Raster and export choices.
    const widthPixels = Math.round(widthInches * dpi);
    const heightPixels = Math.round(heightInches * dpi);
    const printResolution = dpi >= 300;
    if (printResolution) printResolutionRecipes++;
    if (accessibility.accessible) accessiblePalettes++;
    const raster = { format: "png" as const, dpi, widthPixels, heightPixels, printResolution, executed: false as const };
    const exportChoices = {
      formats: ["svg", "png", "csv"] as ["svg", "png", "csv"],
      vectorPathHint: `${id}.svg`, rasterPathHint: `${id}.png`, tablePathHint: `${id}.csv`,
      previewOnly: true as const, executed: false as const,
      note: `Preview only: vector SVG ${widthInches}x${heightInches} in; raster PNG ${widthPixels}x${heightPixels} px at ${dpi} dpi (${printResolution ? "print resolution" : "below 300 dpi print threshold"}); table CSV ${table.rowCount} row(s). Nothing was written or rasterized.`,
    };

    // Relocation recreation/comparison.
    let relocation: FigureRelocationReport | null = null;
    if (parsedRelocation !== null) {
      const relocationIssues: string[] = [];
      const digestMatches = parsedRelocation.runDigest === source.runDigest;
      if (!digestMatches) relocationIssues.push(`Relocated run digest "${parsedRelocation.runDigest}" differs from saved source run digest "${source.runDigest}".`);
      const sourceProjectPath = source.projectPath;
      const pathChanged = sourceProjectPath === null ? parsedRelocation.projectPath !== null : sourceProjectPath !== parsedRelocation.projectPath;
      const xUnitOriginal = xAxis.unit;
      const xUnitRelocated = parsedRelocation.xUnit ?? xAxis.unit;
      const xUnitMatches = xUnitRelocated === xUnitOriginal;
      if (!xUnitMatches) relocationIssues.push(`Relocated x unit "${xUnitRelocated}" differs from recipe x-axis unit "${xUnitOriginal}".`);
      const relocationSeriesMap = new Map(parsedRelocation.series.map(entry => [entry.seriesId, entry]));
      const missingSeriesIds = parsedSeries.filter(series => !relocationSeriesMap.has(series.id)).map(series => series.id);
      for (const missing of missingSeriesIds) relocationIssues.push(`Relocated project is missing series "${missing}".`);
      const extraSeriesIds = parsedRelocation.series.filter(series => !seriesIds.has(series.seriesId)).map(series => series.seriesId);
      for (const extra of extraSeriesIds) relocationIssues.push(`Relocated project has extra series "${extra}" not in the recipe.`);
      const comparisons: FigureSeriesComparison[] = [];
      let allUnits = xUnitMatches;
      let allValues = missingSeriesIds.length === 0 && extraSeriesIds.length === 0;
      for (const original of parsedSeries) {
        const origResult = appliedBySeries.get(original.id) as { unit: string; samples: ParsedSample[]; errors: string[]; applied: AppliedTransformation[] };
        const relEntry = relocationSeriesMap.get(original.id);
        if (!relEntry) {
          comparisons.push({
            seriesId: original.id, present: false, originalUnit: origResult.unit, relocatedUnit: null, unitMatch: false,
            originalSampleCount: origResult.samples.length, relocatedSampleCount: 0, countMatch: false,
            maxXDeviation: null, maxYDeviation: null, withinTolerance: false, mismatches: [],
          });
          allUnits = false;
          allValues = false;
          continue;
        }
        const applicable = transformations.filter(transform => transform.seriesId === null || transform.seriesId === original.id);
        const relResult = applyTransformations(relEntry.samples, relEntry.unit, applicable);
        for (const error of relResult.errors) relocationIssues.push(`Relocated series "${original.id}" transformation failed: ${error}`);
        const unitMatch = relResult.errors.length === 0 && origResult.errors.length === 0 && origResult.unit === relResult.unit;
        if (!unitMatch && relResult.errors.length === 0 && origResult.errors.length === 0) {
          relocationIssues.push(`Relocated series "${original.id}" unit "${relResult.unit}" differs from original unit "${origResult.unit}".`);
        }
        if (!unitMatch) allUnits = false;
        const originalSamples = origResult.samples;
        const relocatedSamples = relResult.samples;
        const countMatch = origResult.errors.length === 0 && relResult.errors.length === 0 && originalSamples.length === relocatedSamples.length;
        if (!countMatch && relResult.errors.length === 0 && origResult.errors.length === 0) {
          relocationIssues.push(`Relocated series "${original.id}" has ${relocatedSamples.length} sample(s), original has ${originalSamples.length}.`);
        }
        let maxXDeviation: number | null = null;
        let maxYDeviation: number | null = null;
        const mismatches: FigureSeriesComparison["mismatches"] = [];
        let valuesMatch = unitMatch && countMatch;
        if (countMatch) {
          const absTol = comparisonTolerance.absolute;
          const relTol = comparisonTolerance.relativePercent / 100;
          const within = (a: number, b: number): boolean => Math.abs(a - b) <= absTol + relTol * Math.max(Math.abs(a), Math.abs(b));
          let maxX = 0;
          let maxY = 0;
          for (let sampleIndex = 0; sampleIndex < originalSamples.length; sampleIndex++) {
            const o = originalSamples[sampleIndex];
            const r = relocatedSamples[sampleIndex];
            const xWithin = within(o.x, r.x);
            let yWithin: boolean;
            const reasons: string[] = [];
            if (!xWithin) reasons.push("x");
            if (o.y === null || r.y === null) {
              yWithin = o.y === null && r.y === null;
              if (!yWithin) reasons.push("y-null");
            } else {
              yWithin = within(o.y, r.y);
              if (!yWithin) reasons.push("y");
            }
            const xDiff = Math.abs(o.x - r.x);
            maxX = Math.max(maxX, xDiff);
            if (o.y !== null && r.y !== null) maxY = Math.max(maxY, Math.abs(o.y - r.y));
            if (!xWithin || !yWithin) {
              if (mismatches.length < 20) {
                mismatches.push({
                  sampleIndex, xOriginal: o.x, xRelocated: r.x, yOriginal: o.y, yRelocated: r.y,
                  xWithinTolerance: xWithin, yWithinTolerance: yWithin, reasons,
                });
              }
            }
          }
          maxXDeviation = maxX;
          maxYDeviation = maxY;
          valuesMatch = valuesMatch && mismatches.length === 0 && unitMatch;
          if (mismatches.length > 0) {
            relocationIssues.push(`Relocated series "${original.id}" differs from the original at ${mismatches.length}${mismatches.length === 20 ? "+" : ""} sample(s) beyond tolerance.`);
          }
        } else {
          valuesMatch = false;
        }
        if (!valuesMatch) allValues = false;
        comparisons.push({
          seriesId: original.id, present: true, originalUnit: origResult.unit, relocatedUnit: relResult.unit, unitMatch,
          originalSampleCount: originalSamples.length, relocatedSampleCount: relocatedSamples.length, countMatch,
          maxXDeviation, maxYDeviation, withinTolerance: unitMatch && countMatch && mismatches.length === 0, mismatches,
        });
      }
      const withinTolerance = digestMatches && allUnits && allValues;
      if (parsedRelocation.series.length === 0 && parsedSeries.length > 0) allValues = false;
      relocation = {
        provided: true,
        runId: parsedRelocation.runId, runDigest: parsedRelocation.runDigest, sourceRunDigest: source.runDigest,
        digestMatches, projectPath: parsedRelocation.projectPath, sourceProjectPath, pathChanged,
        xUnitOriginal, xUnitRelocated, xUnitMatches, unitMatches: allUnits, valuesMatch: allValues,
        withinTolerance, series: comparisons, missingSeriesIds, extraSeriesIds, issues: relocationIssues,
      };
      relocations++;
      if (withinTolerance) relocationsWithinTolerance++;
      for (const issue of relocationIssues) recipeIssues.push(`Relocation: ${issue}`);
    }

    for (const issue of recipeIssues) blockers.push(`Recipe "${id}": ${issue}`);
    const recipeStatus: FigureRecipeReport["status"] = recipeIssues.length === 0 ? "verified" : "gaps";
    const definitionTransformations: FigureTransformationDefinition[] = transformations.map(transform => {
      const parameters: Record<string, unknown> = {};
      if (transform.op === "convert-unit") parameters.toUnit = transform.toUnit;
      else if (transform.op === "scale") parameters.factor = transform.factor;
      else if (transform.op === "offset") parameters.value = transform.value;
      else if (transform.op === "normalize") parameters.mode = transform.mode;
      else if (transform.op === "filter") {
        parameters.minX = transform.minX; parameters.maxX = transform.maxX;
        parameters.minY = transform.minY; parameters.maxY = transform.maxY;
      } else if (transform.op === "moving-average") parameters.window = transform.window;
      return { id: transform.id, seriesId: transform.seriesId, op: transform.op, parameters, description: transform.description };
    });

    totalSeries += seriesReports.length;
    totalSamples += seriesReports.reduce((sum, series) => sum + series.sampleCount, 0);
    recipeReports.push({
      id, title, source, status: recipeStatus, issues: recipeIssues,
      axes: {
        x: { label: xAxis.label, unit: xAxis.unit, min: xAxis.min, max: xAxis.max, scale: xAxis.scale },
        y: { label: yAxis.label, unit: yAxis.unit, min: yAxis.min, max: yAxis.max, scale: yAxis.scale },
      },
      effectiveLimits,
      style: { columns, widthInches, heightInches, dpi, printResolution },
      palette: { name: paletteName, background, colors: paletteColors, accessibility },
      annotations, transformations: definitionTransformations, series: seriesReports,
      vector: { format: "svg", svg, widthInches, heightInches, executed: false },
      raster, table, exportChoices, comparisonTolerance, relocation,
    });
  }

  const summary = {
    recipes: recipeReports.length,
    verified: recipeReports.filter(recipe => recipe.status === "verified").length,
    gaps: recipeReports.filter(recipe => recipe.status === "gaps").length,
    series: totalSeries, samples: totalSamples,
    vectorExports: recipeReports.length, rasterExports: recipeReports.length, tableExports: recipeReports.length,
    printResolutionRecipes, accessiblePalettes, relocations, relocationsWithinTolerance,
    blockerCount: blockers.length,
  };
  const status: FigureRecipesReport["status"] = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Figure and table recipe audit: ${summary.recipes} recipe(s) (${summary.verified} verified, ${summary.gaps} gaps), ${summary.series} series, ${summary.samples} sample(s), ${summary.printResolutionRecipes} print-resolution raster plan(s), ${summary.accessiblePalettes} accessible palette(s), ${summary.relocations} relocation check(s) (${summary.relocationsWithinTolerance} within tolerance), blockers ${summary.blockerCount}, status ${status}.`);
  for (const recipe of recipeReports) {
    findings.push(`Recipe "${recipe.id}" (${recipe.title}) from run "${recipe.source.runId}" digest ${recipe.source.runDigest}${recipe.source.resultFile ? ` file "${recipe.source.resultFile}"` : ""}${recipe.source.projectPath ? ` project "${recipe.source.projectPath}"` : ""}: status ${recipe.status}; ${recipe.series.length} series; columns=${recipe.style.columns}, figure ${recipe.style.widthInches}x${recipe.style.heightInches} in, dpi ${recipe.style.dpi} (printResolution=${recipe.style.printResolution}); axes x "${recipe.axes.x.label}" (${recipe.axes.x.unit}, ${recipe.axes.x.scale}, limits ${recipe.axes.x.min ?? "auto"}..${recipe.axes.x.max ?? "auto"}), y "${recipe.axes.y.label}" (${recipe.axes.y.unit}, ${recipe.axes.y.scale}, limits ${recipe.axes.y.min ?? "auto"}..${recipe.axes.y.max ?? "auto"}); effective limits x ${recipe.effectiveLimits.x.min ?? "n/a"}..${recipe.effectiveLimits.x.max ?? "n/a"}, y ${recipe.effectiveLimits.y.min ?? "n/a"}..${recipe.effectiveLimits.y.max ?? "n/a"}.`);
    findings.push(`Palette "${recipe.palette.name ?? "unnamed"}" on "${recipe.palette.background}" colors [${recipe.palette.colors.join(", ")}]: accessible=${recipe.palette.accessibility.accessible}, minContrast=${recipe.palette.accessibility.minContrast} (threshold ${recipe.palette.accessibility.contrastThreshold}), colorBlindSafe=${recipe.palette.accessibility.colorBlindSafe}, minDeltaE normal=${recipe.palette.accessibility.minDeltaE.normal ?? "n/a"} deuteranopia=${recipe.palette.accessibility.minDeltaE.deuteranopia ?? "n/a"} protanopia=${recipe.palette.accessibility.minDeltaE.protanopia ?? "n/a"} tritanopia=${recipe.palette.accessibility.minDeltaE.tritanopia ?? "n/a"} (threshold ${recipe.palette.accessibility.deltaEThreshold}).`);
    if (recipe.transformations.length === 0) {
      findings.push(`Transformations for "${recipe.id}": none; plotted values use each measurement's raw units.`);
    } else {
      findings.push(`Transformations for "${recipe.id}" (${recipe.transformations.length}): ${recipe.transformations.map(transform => transform.description).join("; ")}.`);
    }
    for (const series of recipe.series) {
      findings.push(`Series "${series.id}" (${series.label}, color ${series.color}): measurement field "${series.measurement.field}"${series.measurement.component ? ` component "${series.measurement.component}"` : ""}${series.measurement.region ? ` region "${series.measurement.region}"` : ""}${series.measurement.time !== null ? ` time ${series.measurement.time}` : ""} reduction ${series.measurement.reduction} source unit "${series.measurement.unit}"; final unit "${series.unit}" (matches axis=${series.unitMatchesAxis}); ${series.sampleCount} sample(s), plotted=${series.plottedSampleCount}, clipped=${series.clippedSampleCount}, null=${series.nullSampleCount}; applied [${series.appliedTransformations.map(item => `${item.id}:${item.op} ${item.beforeUnit}->${item.afterUnit}${item.error ? ` ERROR ${item.error}` : ""}`).join(", ") || "none"}].${series.issues.length > 0 ? ` Issues: ${series.issues.join(" ")}` : ""}`);
    }
    for (const annotation of recipe.annotations) {
      findings.push(`Annotation "${annotation.id}" (${annotation.kind})${annotation.seriesId ? ` on series "${annotation.seriesId}"` : ""}: "${annotation.text}"${annotation.x !== null || annotation.y !== null ? ` at (${annotation.x ?? "auto"}, ${annotation.y ?? "auto"})` : ""}, color ${annotation.color}, inAxisLimits=${annotation.inAxisLimits ?? "n/a"}.`);
    }
    findings.push(`Export choices for "${recipe.id}": SVG vector inline (${recipe.vector.format}, ${recipe.vector.widthInches}x${recipe.vector.heightInches} in, ${recipe.vector.svg.length} character(s)), PNG raster plan (${recipe.raster.widthPixels}x${recipe.raster.heightPixels} px at ${recipe.raster.dpi} dpi, printResolution=${recipe.raster.printResolution}, bytes not produced), CSV table (${recipe.table.rowCount} row(s), columns [${recipe.table.columns.join(", ")}]); path hints "${recipe.exportChoices.vectorPathHint}", "${recipe.exportChoices.rasterPathHint}", "${recipe.exportChoices.tablePathHint}"; ${recipe.exportChoices.note}`);
    if (recipe.relocation !== null) {
      findings.push(`Relocation recreation for "${recipe.id}": run "${recipe.relocation.runId}" digest ${recipe.relocation.runDigest} (matches saved source digest=${recipe.relocation.digestMatches}), project "${recipe.relocation.projectPath}"${recipe.relocation.sourceProjectPath ? ` (source project "${recipe.relocation.sourceProjectPath}", changed=${recipe.relocation.pathChanged})` : ` (no source project path saved, changed=${recipe.relocation.pathChanged})`}, x unit "${recipe.relocation.xUnitOriginal}" vs "${recipe.relocation.xUnitRelocated}" (matches=${recipe.relocation.xUnitMatches}), unitMatches=${recipe.relocation.unitMatches}, valuesMatch=${recipe.relocation.valuesMatch}, withinTolerance=${recipe.relocation.withinTolerance}, missing series [${recipe.relocation.missingSeriesIds.join(", ")}], extra series [${recipe.relocation.extraSeriesIds.join(", ")}].`);
      for (const comparison of recipe.relocation.series) {
        findings.push(`Relocation series "${comparison.seriesId}": present=${comparison.present}, units ${comparison.originalUnit ?? "n/a"} vs ${comparison.relocatedUnit ?? "n/a"} (match=${comparison.unitMatch}), samples ${comparison.originalSampleCount} vs ${comparison.relocatedSampleCount} (match=${comparison.countMatch}), max x deviation ${comparison.maxXDeviation ?? "n/a"}, max y deviation ${comparison.maxYDeviation ?? "n/a"}, withinTolerance=${comparison.withinTolerance}, mismatches=${comparison.mismatches.length}.`);
        for (const mismatch of comparison.mismatches) {
          findings.push(`Relocation mismatch in "${comparison.seriesId}" sample ${mismatch.sampleIndex}: original (${mismatch.xOriginal}, ${mismatch.yOriginal ?? "null"}) vs relocated (${mismatch.xRelocated}, ${mismatch.yRelocated ?? "null"}), reasons [${mismatch.reasons.join(", ")}].`);
        }
      }
      for (const issue of recipe.relocation.issues) findings.push(`Relocation issue for "${recipe.id}": ${issue}`);
    } else {
      findings.push(`Relocation recreation for "${recipe.id}": not provided.`);
    }
    for (const issue of recipe.issues) findings.push(`Recipe issue "${recipe.id}": ${issue}`);
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only plan: no project file, SVG, PNG raster, CSV/JSON table, image viewer or journal submission was read, written, rasterized, opened or uploaded; vector markup, table data and raster dimensions are previews computed from supplied samples (requiresReview=true, applied=false, executed=false, executionAllowed=false).");

  return {
    version: 1, recipes: recipeReports, summary, status, blockers,
    requiresReview: true, applied: false, executed: false, executionAllowed: false,
    findings,
    formula: `recipes is 1-30 entries with unique ids, non-empty titles, source {runId, runDigest (64 hex SHA-256), optional projectPath/resultFile}, axes x/y {label, unit, optional min/max with min<max (positive for log scale), scale linear|log default linear}, style {columns 1|2, widthInches/heightInches 1-20, dpi 72-1200 default 300, palette {optional name, background #RRGGBB default #ffffff, 1-12 unique-required color count >= series count}}, series 1-12 unique ids {label, optional color #RRGGBB default positional palette color, measurement {field, optional component/region/time, reduction value|mean|max|min|integral|magnitude, unit}, samples 1-10000 {x finite, y finite or null}}}, optional transformations, annotations, comparisonTolerance {absolute default 1e-9, relativePercent default 0; at least one required when object given}, optional relocation. Transformations (ids default transform-N, unique, optional seriesId scoping to one series or all; applied in declared order per series) support convert-unit (toUnit; linear unit table dimensions factor to SI; unknown/incompatible units fail that series), scale factor, offset value, normalize mode maxAbs (divide by max abs finite y; factor 1 if zero) | max (divide by max finite y; factor 1 if zero) | minMax ((y-min)/(max-min) or 0 if equal), setting unit to "1"; absolute, negate, sort-x (stable ascending by x), filter inclusive minX/maxX/minY/maxY (null y survives x filters and is kept for y filters; at least one bound), moving-average trailing window 1-1000 over finite y (null y kept and does not enter window; x unchanged); a failed transformation stops further transforms for that series. Series final unit must equal axes.y.unit; zero finite y is an issue; effective limits are explicit axis min/max else min/max of transformed samples; plotted sample count = finite y with non-positive log-axis values excluded and x/y inside effective limits, clipped = finite y excluded by limits/log checks, null = null y; zero plotted samples is an issue. Palette accessibility: WCAG contrast ratio >= 3 for every color against background (sRGB relative luminance), pairwise CIE76 DeltaE >= 10 in Lab after linear-RGB simulation for normal, deuteranopia, protanopia and tritanopia; failures add recipe issues. Annotations default kind point when x&y supplied else note; point requires x and y; optional seriesId must exist; color default #222222; point inAxisLimits checks effective limits and log positivity. Vector SVG is deterministic inline markup with width/height in inches and viewBox widthInches*100 x heightInches*100, escaped text, title/legend/axis labels/units/scales/tick values, contiguous polylines and circles for in-limit samples, point annotations inside limits or note text otherwise, no scripts or external assets. Table columns [seriesId, seriesLabel, sampleIndex, x, y, xUnit, yUnit] over transformed samples including null y, with CSV quoting (null empty). Raster plan: PNG widthPixels=round(widthInches*dpi), heightPixels=round(heightInches*dpi), printResolution=dpi>=300, no bytes produced. Relocation: declared runId/runDigest/projectPath/optional xUnit and raw series {seriesId, unit, samples} are run through the same series-scoped transformations; digestMatches compares relocated runDigest with source.runDigest; x unit defaults recipe x unit; pathChanged reports project path difference; missing/extra series are issues; each present series compares final units exact equality, sample count equality, and sample-by-sample x/y within tolerance where within(a,b) = |a-b| <= absolute + relativePercent/100 * max(|a|,|b|) (null equals null; null vs value is y-null mismatch); mismatches list up to 20 entries with reasons x/y/y-null; withinTolerance requires digestMatches, all units match, all counts match, no missing/extra and no mismatches. Any recipe issue or relocation issue adds blockers; status verified only when blockers empty. Nothing is read, written, rasterized or executed.`,
    assumptions: [
      "Recipe metadata (source run id/digest/paths, measurement definitions, series samples, transformations, axis labels/units/limits/scales, layout size/columns/dpi, palette colors/background, annotations, tolerance and relocated project raw series) are explicit caller-supplied values; the tool reads no project file or saved recipe sidecar, writes no SVG/PNG/CSV file, opens no viewer and runs no rasterizer.",
      "Source run digests are declared SHA-256 hex strings; the tool checks their format and compares relocated vs saved digest equality only, without hashing run files, resolving project paths or proving the relocated folder corresponds to the saved project beyond supplied path/digest/values.",
      "Linear unit conversion uses a fixed table of dimensionless/length/time/force/stress/mass/velocity/acceleration/area/volume/energy/power/frequency/density factors to SI and permits arbitrary same-string units otherwise; there are no temperature-offset conversions, no custom units and no automatic conversion of axis limits or annotation coordinates. Measurement definitions are metadata labels only (field/component/region/time/reduction/unit) and no solver result is extracted or recomputed.",
      "Transformations are deterministic value operations on supplied finite-or-null y samples in declared order with series scoping; moving-average is a trailing finite-y window, normalize modes set unit to dimensionless \"1\", filter keeps null y unless values fail present x bounds, sort-x is stable, and convert-unit requires both units in the table with equal dimensions. No resampling, interpolation, curve fitting, uncertainty propagation or statistical outlier detection occurs.",
      "Axis limits are explicit bounds or auto-computed from transformed samples; clipping counts report finite values outside effective limits or non-positive log-scale values, and those values remain in the machine-readable table (tables report transformed values, not only clipped-to-view points). Log axis mapping uses log10 only for positive limits/values.",
      "Palette accessibility approximates color-vision checks with fixed linear-RGB simulation matrices and CIE76 Lab distance plus WCAG contrast against the declared background; it does not replace a full colorimeter, CVD simulation, print-proof or journal-specific accessibility review. Series colors default positionally to palette colors; supplied series colors must be #RRGGBB but are not required to come from the palette list.",
      "Vector SVG is a minimal deterministic line-and-marker rendering with escaped labels, axes, ticks, legend and annotations computed at 100 viewBox units per inch; it is markup output, not a pixel-perfect journal figure engine (no fonts embedding, subpixel layout, line joins, error bars or log minor ticks). Raster export is only a dimension/DPI plan (round inches*dpi; printResolution at dpi>=300) with no PNG bytes or font rasterization rendered by this tool.",
      "Machine-readable table rows contain transformed plotted values in sequence with x unit and final series unit; null y is preserved as null in JSON and as an empty CSV cell. CSV is RFC-4180-style quoted for commas/quotes/newlines and has no BOM or metadata footer.",
      "Relocated comparison applies the same transformations starting from each relocated raw unit, compares final units as exact strings, requires digest equality and identical sample counts/order, and evaluates x and y differences with absolute + relative-percent tolerance; missing/extra series and mismatches are reported without inventing values or reordering samples.",
    ],
    exclusions: [
      "No filesystem reads/writes, recipe sidecar persistence, project relocation on disk, archive extraction, or run-file hashing occurs; saved recipes and relocated raw samples are supplied inline and nothing is exported as an actual file.",
      "No actual PNG rasterization, font resolution, DPI-aware text layout, CMYK conversion, print proofing, journal template pagination, two-column page placement or submission packaging runs; the raster plan and SVG markup are previews with executed=false.",
      "No measurement extraction from solver results, field sampling, time interpolation, weighted spatial reduction, mesh/region resolution, convergence check or unit-context validation occurs; measurement definitions are descriptive metadata and raw samples are taken as given.",
      "No temperature offset/affine unit conversion, logarithmic unit transforms, custom unit dictionaries, uncertainty bands, curve smoothing beyond the trailing moving average, spline interpolation or statistical fitting is performed.",
      "No real colorimeter, ICC/ICC-profile-aware contrast, grayscale print check, color-vision-deficiency clinical standard (e.g. Okabe-Ito certification) or journal accessibility audit occurs beyond the fixed contrast/DeltaE computations.",
      "No chart interaction, annotations editing, legend collision avoidance, automatic label placement, error bars, dual axes, log-scale minor ticks, vector font embedding or export path creation is performed; legend/annotation placement is a fixed simple template.",
      "No comparison against original digitized figure pixels, only supplied plotted values/units/digest/path metadata; relocated sample interpolation and tolerance selection beyond the declared comparisonTolerance are not performed.",
    ],
  };
}

const unitOrString = { type: "string", minLength: 1 };

export function figureRecipesTool(): AppTool {
  return {
    name: "app__run_figure_recipes",
    description:
      "Read-only figure and table recipe audit and recreation planner. Validates saved source run digests, measurement definitions, ordered value transformations, axis limits/scales, accessible color palettes and annotations; produces deterministic inline SVG vector markup, a machine-readable JSON/CSV table and a print-resolution raster export plan (dimensions/DPI, no bytes); and recreates a recipe from a relocated project's raw series to compare plotted values, units, path and run digest. Never reads/writes files, rasterizes or executes exports.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["recipes"],
      properties: {
        recipes: {
          type: "array", minItems: 1, maxItems: 30,
          items: {
            type: "object", additionalProperties: false, required: ["id", "title", "source", "axes", "style", "series"],
            properties: {
              id: { type: "string", minLength: 1 }, title: { type: "string", minLength: 1 },
              source: {
                type: "object", additionalProperties: false, required: ["runId", "runDigest"],
                properties: {
                  runId: { type: "string", minLength: 1 }, runDigest: { type: "string", minLength: 1 },
                  projectPath: { type: ["string", "null"], minLength: 1 }, resultFile: { type: ["string", "null"], minLength: 1 },
                },
              },
              axes: {
                type: "object", additionalProperties: false, required: ["x", "y"],
                properties: {
                  x: {
                    type: "object", additionalProperties: false, required: ["label", "unit"],
                    properties: {
                      label: { type: "string", minLength: 1 }, unit: unitOrString,
                      min: { type: ["number", "null"] }, max: { type: ["number", "null"] }, scale: { type: "string", enum: ["linear", "log"] },
                    },
                  },
                  y: {
                    type: "object", additionalProperties: false, required: ["label", "unit"],
                    properties: {
                      label: { type: "string", minLength: 1 }, unit: unitOrString,
                      min: { type: ["number", "null"] }, max: { type: ["number", "null"] }, scale: { type: "string", enum: ["linear", "log"] },
                    },
                  },
                },
              },
              style: {
                type: "object", additionalProperties: false, required: ["columns", "widthInches", "heightInches", "palette"],
                properties: {
                  columns: { type: "integer", enum: [1, 2] }, widthInches: { type: "number", minimum: 1, maximum: 20 },
                  heightInches: { type: "number", minimum: 1, maximum: 20 }, dpi: { type: "integer", minimum: 72, maximum: 1200 },
                  palette: {
                    type: "object", additionalProperties: false, required: ["colors"],
                    properties: {
                      name: { type: ["string", "null"], minLength: 1 }, background: { type: "string", minLength: 4 },
                      colors: { type: "array", minItems: 1, maxItems: 12, items: { type: "string", minLength: 4 } },
                    },
                  },
                },
              },
              series: {
                type: "array", minItems: 1, maxItems: 12,
                items: {
                  type: "object", additionalProperties: false, required: ["id", "label", "measurement", "samples"],
                  properties: {
                    id: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 }, color: { type: "string", minLength: 4 },
                    measurement: {
                      type: "object", additionalProperties: false, required: ["field", "reduction", "unit"],
                      properties: {
                        field: { type: "string", minLength: 1 }, component: { type: ["string", "null"], minLength: 1 },
                        region: { type: ["string", "null"], minLength: 1 }, time: { type: ["number", "null"] },
                        reduction: { type: "string", enum: ["value", "mean", "max", "min", "integral", "magnitude"] },
                        unit: unitOrString,
                      },
                    },
                    samples: {
                      type: "array", minItems: 1, maxItems: 10000,
                      items: {
                        type: "object", additionalProperties: false, required: ["x", "y"],
                        properties: { x: { type: "number" }, y: { type: ["number", "null"] } },
                      },
                    },
                  },
                },
              },
              transformations: {
                type: "array", maxItems: 100,
                items: {
                  type: "object", additionalProperties: false, required: ["op"],
                  properties: {
                    id: { type: "string", minLength: 1 }, seriesId: { type: ["string", "null"], minLength: 1 },
                    op: { type: "string", enum: ["convert-unit", "scale", "offset", "normalize", "absolute", "negate", "filter", "sort-x", "moving-average"] },
                    toUnit: unitOrString, factor: { type: "number" }, value: { type: "number" },
                    mode: { type: "string", enum: ["maxAbs", "max", "minMax"] },
                    minX: { type: ["number", "null"] }, maxX: { type: ["number", "null"] },
                    minY: { type: ["number", "null"] }, maxY: { type: ["number", "null"] },
                    window: { type: "integer", minimum: 1, maximum: 1000 },
                  },
                },
              },
              annotations: {
                type: "array", maxItems: 100,
                items: {
                  type: "object", additionalProperties: false, required: ["text"],
                  properties: {
                    id: { type: "string", minLength: 1 }, text: { type: "string", minLength: 1, maxLength: 500 },
                    kind: { type: "string", enum: ["point", "note"] }, x: { type: ["number", "null"] }, y: { type: ["number", "null"] },
                    seriesId: { type: ["string", "null"], minLength: 1 }, color: { type: "string", minLength: 4 },
                  },
                },
              },
              comparisonTolerance: {
                type: "object", additionalProperties: false,
                properties: { absolute: { type: "number", minimum: 0 }, relativePercent: { type: "number", minimum: 0 } },
              },
              relocation: {
                type: "object", additionalProperties: false, required: ["runId", "runDigest", "projectPath", "series"],
                properties: {
                  runId: { type: "string", minLength: 1 }, runDigest: { type: "string", minLength: 1 },
                  projectPath: { type: "string", minLength: 1 }, xUnit: { type: ["string", "null"], minLength: 1 },
                  series: {
                    type: "array", maxItems: 12,
                    items: {
                      type: "object", additionalProperties: false, required: ["seriesId", "unit", "samples"],
                      properties: {
                        seriesId: { type: "string", minLength: 1 }, unit: unitOrString,
                        samples: {
                          type: "array", maxItems: 10000,
                          items: {
                            type: "object", additionalProperties: false, required: ["x", "y"],
                            properties: { x: { type: "number" }, y: { type: ["number", "null"] } },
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
      },
    },
    invoke: async (args) => evaluateFigureRecipes(args as unknown as FigureRecipeOptions),
  };
}
