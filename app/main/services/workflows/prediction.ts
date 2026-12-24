/**
 * A prediction written down before the run, shown beside the result (pure,
 * Electron-free). Limits say what is allowed; this records what the user
 * expected, so a surprising result is noticed. It judges nothing and changes
 * no solve.
 */
import type { Quantity } from "./contracts";
import { convertUnit, unitDimension } from "../../../shared/units";

export type PredictionAuthor = "user" | "assistant";

export interface StudyPrediction {
  field: string;
  component: string;
  region?: string;
  reduction?: string;
  low: number;
  high: number;
  unit: string;
  reason: string;
  author: PredictionAuthor;
  writtenAt: number;
  /** True when a result already existed when this was written or changed. */
  writtenAfterResult: boolean;
}

export interface PredictionReview {
  status: "within" | "outside" | "not-assessed";
  field: string;
  component: string;
  region?: string;
  low: number;
  high: number;
  unit: string;
  reason: string;
  author: PredictionAuthor;
  writtenAt: number;
  writtenAfterResult: boolean;
  /** The result in the prediction's unit. */
  value: number | null;
  /** value / middle of the predicted range. */
  ratio: number | null;
  detail: string;
}

function text(value: unknown, label: string, max: number, optional = false): string | undefined {
  if (value === undefined || value === null || value === "") {
    if (optional) return undefined;
    throw new Error(`${label} is required.`);
  }
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a non-empty string.`);
  if (value.trim().length > max) throw new Error(`${label} is longer than ${max} characters.`);
  return value.trim();
}

/** Validates the user's fields. `value` is shorthand for low = high. */
export function parsePrediction(raw: unknown): Omit<StudyPrediction, "author" | "writtenAt" | "writtenAfterResult"> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("prediction must be an object.");
  const r = raw as Record<string, unknown>;
  const single = r.value;
  const low = single !== undefined ? single : r.low;
  const high = single !== undefined ? single : r.high ?? r.low;
  if (typeof low !== "number" || !Number.isFinite(low) || typeof high !== "number" || !Number.isFinite(high)) {
    throw new Error("Give a finite value, or a finite low and high.");
  }
  if (low > high) throw new Error("low must not be above high.");
  const region = text(r.region, "region", 120, true);
  const reduction = text(r.reduction, "reduction", 40, true);
  return {
    field: text(r.field, "field", 80)!,
    component: text(r.component, "component", 80)!,
    ...(region ? { region } : {}),
    ...(reduction ? { reduction } : {}),
    low,
    high,
    unit: text(r.unit, "unit", 40)!,
    reason: text(r.reason, "reason", 600)!,
  };
}

/** The factor of 1000 (or 10⁶, …) that a unit slip leaves behind, if any. */
function unitSlip(ratio: number): number | null {
  if (!Number.isFinite(ratio) || ratio === 0) return null;
  const exponent = Math.log10(Math.abs(ratio));
  const thousands = Math.round(exponent / 3);
  if (thousands === 0 || Math.abs(exponent - thousands * 3) > Math.log10(1.5)) return null;
  return 10 ** (thousands * 3);
}

const format = (value: number): string => String(Number(value.toPrecision(6)));

export function reviewPrediction(prediction: StudyPrediction, quantities: readonly Quantity[]): PredictionReview {
  const base = {
    field: prediction.field, component: prediction.component,
    ...(prediction.region ? { region: prediction.region } : {}),
    low: prediction.low, high: prediction.high, unit: prediction.unit, reason: prediction.reason,
    author: prediction.author, writtenAt: prediction.writtenAt, writtenAfterResult: prediction.writtenAfterResult,
  };
  const none = (detail: string): PredictionReview => ({ status: "not-assessed", ...base, value: null, ratio: null, detail });
  const matching = quantities
    .filter((q) => q.field === prediction.field && q.component === prediction.component
      && (!prediction.region || q.region === prediction.region)
      && (!prediction.reduction || q.reduction === prediction.reduction))
    .sort((a, b) => b.time - a.time);
  if (!matching.length) return none(`No saved quantity matches ${prediction.field}/${prediction.component}${prediction.region ? ` on ${prediction.region}` : ""}; evaluate it on this run.`);
  const q = matching[0];
  if (q.value === null) return none("The matching saved quantity has no value on this run.");

  let value = q.value;
  let converted = "";
  if (q.unit && q.unit !== prediction.unit) {
    const from = unitDimension(q.unit);
    const to = unitDimension(prediction.unit);
    if (!from || !to || from !== to || from === "temperature") {
      return none(`The result is in ${q.unit} and the prediction in ${prediction.unit}; they cannot be compared.`);
    }
    value = convertUnit(q.value, q.unit, prediction.unit).result;
    converted = ` (${format(q.value)} ${q.unit} converted)`;
  }
  const middle = (prediction.low + prediction.high) / 2;
  const ratio = middle === 0 ? null : value / middle;
  const status = value >= prediction.low && value <= prediction.high ? "within" : "outside";
  const range = prediction.low === prediction.high ? format(prediction.low) : `${format(prediction.low)} to ${format(prediction.high)}`;
  const slip = status === "outside" && ratio !== null ? unitSlip(ratio) : null;
  const detail = `Predicted ${range} ${prediction.unit}; result ${format(value)} ${prediction.unit}${converted} at t=${format(q.time)}: ${status === "within" ? "inside the prediction" : "outside the prediction"}${ratio === null ? "" : `, ${format(ratio)} times its middle`}.`
    + (slip ? ` The two differ by about a factor of ${slip >= 1 ? format(slip) : `1/${format(1 / slip)}`}: check the units of the prediction.` : "")
    + (!q.unit ? " The saved quantity has no unit, so this compares the numbers as written." : "");
  return { status, ...base, value, ratio, detail };
}

/** Writes or clears a study's prediction. The assistant may not replace the user's own. */
export function writePrediction(study: { prediction?: StudyPrediction; runs: readonly { state: string }[] }, fields: ReturnType<typeof parsePrediction> | undefined, author: PredictionAuthor): void {
  if (author === "assistant" && study.prediction?.author === "user") {
    throw new Error("This study carries the user's own prediction; the assistant cannot change or remove it.");
  }
  if (fields) study.prediction = { ...fields, author, writtenAt: Date.now(), writtenAfterResult: study.runs.some(r => r.state === "succeeded") };
  else delete study.prediction;
}
