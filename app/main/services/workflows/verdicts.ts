/**
 * Engineering verdicts in run review (roadmap item 24, pure).
 *
 * A review states convergence, quantities and findings; this module adds the
 * one question a designer asks first — "is it within the limit" — answered
 * only against limits the user entered on the study and facts the run
 * already has (its saved scalar quantities). No default allowable is ever
 * assumed: a limit with no matching quantity, or one whose unit does not
 * match the quantity's, reads `not-assessed` with the reason, and nothing
 * here claims a design is safe. A value is never invented: null quantities
 * are excluded, and the fact a verdict names is a quantity the review
 * already lists (its region rides along so Home can Show it).
 */
import type { Quantity, StudyLimit } from "./contracts";

export type VerdictStatus = "pass" | "marginal" | "fail" | "not-assessed";

export interface Verdict {
  label: string;
  kind: StudyLimit["kind"];
  status: VerdictStatus;
  /** What was compared, against what — or why it could not be. */
  detail: string;
  /** The fact quantity the number came from, when there is one. */
  quantity?: { field: string; component: string; region: string; time: number; unit: string };
  value?: number;
  unit?: string;
  limit?: number;
  low?: number;
  high?: number;
  target?: "results";
  /** Chronological indices into review.evidence.quantities. Event positions
   * index this ordered list, including position zero. */
  history?: { indices: number[]; firstViolation?: number; worst: number; worstMargin: number };
}

const KINDS = new Set(["max", "min", "band", "balance"]);
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const str = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const text = v.trim().slice(0, max);
  return text || undefined;
};

/** Limits as stored, sanitized the same way everywhere they enter. Invalid
 *  entries (unknown kind, missing selector, non-finite numbers, an empty or
 *  inverted band) are dropped, never stored half-valid. */
export function sanitizeStudyLimits(raw: unknown): StudyLimit[] {
  if (!Array.isArray(raw)) return [];
  const out: StudyLimit[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const kind = typeof r.kind === "string" && KINDS.has(r.kind) ? (r.kind as StudyLimit["kind"]) : undefined;
    const field = str(r.field, 80), component = str(r.component, 80);
    if (!kind || !field || !component) continue;
    const limit: StudyLimit = {
      label: str(r.label, 80) ?? `${field}/${component}`,
      kind, field, component,
      ...(str(r.region, 120) ? { region: str(r.region, 120) } : {}),
      ...(str(r.unit, 40) ? { unit: str(r.unit, 40) } : {}),
    };
    const margin = num(r.margin);
    if (margin !== undefined) limit.margin = Math.min(0.9, Math.max(0, margin));
    if (kind === "max" || kind === "min") {
      const value = num(r.limit);
      if (value === undefined) continue;
      limit.limit = value;
    } else if (kind === "band") {
      const low = num(r.low), high = num(r.high);
      if (low === undefined || high === undefined || !(low < high)) continue;
      limit.low = low; limit.high = high;
    } else {
      const otherField = str(r.otherField, 80), otherComponent = str(r.otherComponent, 80);
      if (!otherField || !otherComponent) continue;
      limit.otherField = otherField; limit.otherComponent = otherComponent;
      if (str(r.otherRegion, 120)) limit.otherRegion = str(r.otherRegion, 120);
      if (str(r.otherUnit, 40)) limit.otherUnit = str(r.otherUnit, 40);
      const tolerance = num(r.tolerancePercent);
      limit.tolerancePercent = tolerance !== undefined && tolerance > 0 ? Math.min(1000, tolerance) : 5;
    }
    out.push(limit);
    if (out.length >= 20) break;
  }
  return out;
}

interface Selector { field: string; component: string; region?: string; unit?: string }

function matches(quantities: readonly Quantity[], sel: Selector): Quantity[] {
  const eq = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return quantities.filter(q => q.value !== null && Number.isFinite(q.value)
    && eq(q.field, sel.field) && eq(q.component, sel.component)
    && (sel.region === undefined || q.region === sel.region)
    && (sel.unit === undefined || q.unit === sel.unit));
}

const fmt = (v: number): string => Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(6)));
const factOf = (q: Quantity): Verdict["quantity"] => ({ field: q.field, component: q.component, region: q.region, time: q.time, unit: q.unit });
const selectorName = (sel: Selector): string => `${sel.field}/${sel.component}${sel.region ? ` on ${sel.region}` : ""}`;

/** A broad selector may match several regions, reductions or files.
 * Never draw these as consecutive samples of a single measurement. */
function sampleHistory(quantities: readonly Quantity[], found: Quantity[], fact: Quantity,
  reserve: (q: Quantity) => number): Verdict["history"] {
  if (found.length < 2 || !found.every(q => Number.isFinite(q.time) && Number.isFinite(reserve(q))
    && q.runId === fact.runId && q.kind === fact.kind && q.region === fact.region && q.reduction === fact.reduction
    && q.field === fact.field && q.component === fact.component && q.source.kind === fact.source.kind
    && q.source.path === fact.source.path && q.source.revision === fact.source.revision)) return;
  const ordered = [...found].sort((a, b) => a.time - b.time);
  if (ordered.some((q, i) => i > 0 && q.time === ordered[i - 1].time)) return;
  const positions = new Map(quantities.map((q, i) => [q, i]));
  const first = ordered.findIndex(q => reserve(q) < 0);
  return {
    indices: ordered.map(q => positions.get(q)!),
    worst: ordered.indexOf(fact),
    worstMargin: reserve(fact),
    ...(first >= 0 ? { firstViolation: first } : {}),
  };
}

/** The Verdicts block for one run: one tile per stored limit, in order. */
export function computeVerdicts(limits: readonly StudyLimit[], quantities: readonly Quantity[]): Verdict[] {
  return limits.map(limit => assess(limit, quantities));
}

function assess(limit: StudyLimit, quantities: readonly Quantity[]): Verdict {
  const base: Pick<Verdict, "label" | "kind"> = { label: limit.label, kind: limit.kind };
  const sel: Selector = { field: limit.field, component: limit.component, region: limit.region, unit: limit.unit };
  const found = matches(quantities, sel);
  if (found.length === 0) {
    const unfiltered = matches(quantities, { field: sel.field, component: sel.component, region: sel.region });
    const reason = sel.unit && unfiltered.length > 0
      ? `saved quantities for ${selectorName(sel)} carry unit ${[...new Set(unfiltered.map(q => q.unit))].join(", ")}, not ${sel.unit}`
      : `no saved quantity for ${selectorName(sel)}`;
    return { ...base, status: "not-assessed", detail: `Not assessed: ${reason}.` };
  }
  const margin = limit.margin ?? 0.1;

  if (limit.kind === "max" || limit.kind === "min") {
    const lim = limit.limit as number;
    if (found.some(q => q.unit !== found[0].unit)) {
      return { ...base, status: "not-assessed", detail: `Mixed units for ${selectorName(sel)}. Specify a unit on the limit.` };
    }
    const reserve = (q: Quantity) => limit.kind === "max" ? lim - q.value! : q.value! - lim;
    const worse = (a: Quantity, b: Quantity) => limit.kind === "max" ? b.value! > a.value! : b.value! < a.value!;
    const fact = found.reduce((a, b) => worse(a, b) || (a.value === b.value && b.time < a.time) ? b : a);
    const history = sampleHistory(quantities, found, fact, reserve);
    let note = "";
    if (history) {
      note = ` Worst margin ${fmt(history.worstMargin)} ${fact.unit} across ${found.length} saved samples.`;
      if (history.firstViolation !== undefined) {
        const first = quantities[history.indices[history.firstViolation]];
        note += ` First recorded violation at t=${first.time} (${fmt(first.value!)} ${fact.unit}).`;
      }
    }
    const value = fact.value as number;
    const zone = margin * (Math.abs(lim) || 1);
    const over = limit.kind === "max" ? value > lim : value < lim;
    const near = limit.kind === "max" ? value > lim - zone : value < lim + zone;
    const status: VerdictStatus = over ? "fail" : near ? "marginal" : "pass";
    const relation = limit.kind === "max" ? "maximum" : "minimum";
    return {
      ...base, status, quantity: factOf(fact), value, unit: fact.unit, limit: lim, target: "results",
      ...(history ? { history } : {}),
      detail: `${relation} ${fmt(value)} ${fact.unit} vs limit ${fmt(lim)} ${fact.unit} (${selectorName(sel)}, t=${fact.time}).` + note,
    };
  }

  if (limit.kind === "band") {
    const low = limit.low as number, high = limit.high as number;
    const zone = margin * (high - low);
    const inside = found.filter(q => (q.value as number) >= low && (q.value as number) <= high);
    if (inside.length === 0) {
      const nearest = found.reduce((a, b) => {
        const da = Math.min(Math.abs((a.value as number) - low), Math.abs((a.value as number) - high));
        const db = Math.min(Math.abs((b.value as number) - low), Math.abs((b.value as number) - high));
        return db < da ? b : a;
      });
      return {
        ...base, status: "fail", quantity: factOf(nearest), value: nearest.value as number, unit: nearest.unit, low, high, target: "results",
        detail: `No ${selectorName(sel)} value inside [${fmt(low)}, ${fmt(high)}]; nearest is ${fmt(nearest.value as number)} ${nearest.unit} (t=${nearest.time}).`,
      };
    }
    const core = inside.filter(q => (q.value as number) >= low + zone && (q.value as number) <= high - zone);
    const fact = (core.length ? core : inside)[0];
    return {
      ...base, status: core.length ? "pass" : "marginal", quantity: factOf(fact), value: fact.value as number, unit: fact.unit, low, high, target: "results",
      detail: `${fmt(fact.value as number)} ${fact.unit} is inside [${fmt(low)}, ${fmt(high)}] (${selectorName(sel)}, t=${fact.time})${core.length ? "" : ", within the margin of an edge"}.`,
    };
  }

  // balance: latest-time match on each side.
  const latest = (list: Quantity[]): Quantity => list.reduce((a, b) => (b.time > a.time ? b : a));
  const a = latest(found);
  const otherSel: Selector = { field: limit.otherField as string, component: limit.otherComponent as string, region: limit.otherRegion, unit: limit.otherUnit };
  const other = matches(quantities, otherSel);
  const tolerance = limit.tolerancePercent ?? 5;
  if (other.length === 0) {
    return {
      ...base, status: "not-assessed", quantity: factOf(a), value: a.value as number, unit: a.unit,
      detail: `Not assessed: no saved quantity for the other side (${selectorName(otherSel)}).`,
    };
  }
  const b = latest(other);
  if (a.unit !== b.unit) {
    return {
      ...base, status: "not-assessed", quantity: factOf(a), value: a.value as number, unit: a.unit,
      detail: `Not assessed: the two sides carry different units (${a.unit} vs ${b.unit}).`,
    };
  }
  const va = a.value as number, vb = b.value as number;
  const scale = Math.max(Math.abs(va), Math.abs(vb));
  const imbalance = scale === 0 ? 0 : (Math.abs(va - vb) / scale) * 100;
  const status: VerdictStatus = imbalance <= tolerance ? "pass" : imbalance <= tolerance * 1.5 ? "marginal" : "fail";
  return {
    ...base, status, quantity: factOf(a), value: imbalance, unit: "%", limit: tolerance, target: "results",
    detail: `Balance: ${fmt(va)} vs ${fmt(vb)} ${a.unit} — imbalance ${fmt(imbalance)}% against a ${fmt(tolerance)}% tolerance (${selectorName(sel)} vs ${selectorName(otherSel)}).`,
  };
}
