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
import type { ConservationTerm, Json, Quantity, StudyLimit } from "./contracts";

export type VerdictStatus = "pass" | "marginal" | "fail" | "not-assessed";

export interface ConservationTermResult {
  label: string;
  origin: string;
  sign: 1 | -1;
  coefficient: number;
  source: ConservationTerm["source"];
  value: number | null;
  contribution: number | null;
  unit?: string;
  time?: number;
  /** Why this term could not contribute (missing selector, null value, missing setting); absent when resolved. */
  missing?: string;
}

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
  /** Conservation terms with their origins, resolved values and signed contributions. */
  terms?: ConservationTermResult[];
  residual?: number;
  reference?: number;
  imbalancePercent?: number | null;
  normalization?: StudyLimit["normalization"];
  signConvention?: string;
  tolerancePercent?: number;
  absoluteTolerance?: number;
  missing?: string[];
}

const KINDS = new Set(["max", "min", "band", "balance", "conservation"]);
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const str = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const text = v.trim().slice(0, max);
  return text || undefined;
};

function parseConservationTerm(raw: unknown): ConservationTerm | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const label = str(r.label, 80);
  if (!label) return undefined;
  if (r.sign !== 1 && r.sign !== -1) return undefined;
  const coefficient = r.coefficient === undefined ? 1 : num(r.coefficient);
  if (coefficient === undefined || coefficient === 0) return undefined;
  if (!r.source || typeof r.source !== "object" || Array.isArray(r.source)) return undefined;
  const s = r.source as Record<string, unknown>;
  let source: ConservationTerm["source"];
  if (s.kind === "quantity") {
    const field = str(s.field, 80), component = str(s.component, 80);
    if (!field || !component) return undefined;
    source = {
      kind: "quantity", field, component,
      ...(str(s.region, 120) ? { region: str(s.region, 120) } : {}),
      ...(str(s.unit, 40) ? { unit: str(s.unit, 40) } : {}),
    };
  } else if (s.kind === "setting") {
    const path = str(s.path, 200);
    const unit = str(s.unit, 40);
    if (!path || !unit) return undefined;
    source = { kind: "setting", path, unit };
  } else return undefined;
  const origin = str(r.origin, 200);
  return { label, sign: r.sign, coefficient, ...(origin ? { origin } : {}), source };
}

/** Limits as stored, sanitized the same way everywhere they enter. Invalid
 *  entries (unknown kind, missing selector, non-finite numbers, an empty or
 *  inverted band, a conservation term without a numeric sign or source) are
 *  dropped, never stored half-valid. */
export function sanitizeStudyLimits(raw: unknown): StudyLimit[] {
  if (!Array.isArray(raw)) return [];
  const out: StudyLimit[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const kind = typeof r.kind === "string" && KINDS.has(r.kind) ? (r.kind as StudyLimit["kind"]) : undefined;
    if (!kind) continue;
    if (kind === "conservation") {
      if (!Array.isArray(r.terms)) continue;
      const terms: ConservationTerm[] = [];
      const labels = new Set<string>();
      for (const itemTerm of r.terms) {
        const term = parseConservationTerm(itemTerm);
        if (!term || labels.has(term.label)) continue;
        labels.add(term.label);
        terms.push(term);
        if (terms.length >= 12) break;
      }
      if (terms.length < 2) continue;
      const normalization = r.normalization === undefined ? "maxAbsTerm"
        : r.normalization === "maxAbsTerm" || r.normalization === "sumAbsTerms" || r.normalization === "fixed"
          ? r.normalization : undefined;
      if (!normalization) continue;
      let reference: number | undefined;
      if (normalization === "fixed") {
        reference = num(r.reference);
        if (reference === undefined || reference <= 0) continue;
      }
      const nearZero = num(r.nearZeroReference);
      const absoluteTolerance = num(r.absoluteTolerance);
      if (r.nearZeroReference !== undefined && (nearZero === undefined || nearZero < 0)) continue;
      if (r.absoluteTolerance !== undefined && (absoluteTolerance === undefined || absoluteTolerance < 0)) continue;
      const tolerance = num(r.tolerancePercent);
      const limit: StudyLimit = {
        label: str(r.label, 80) ?? "conservation",
        kind, terms, normalization,
        ...(reference !== undefined ? { reference } : {}),
        ...(nearZero !== undefined ? { nearZeroReference: nearZero } : {}),
        ...(absoluteTolerance !== undefined ? { absoluteTolerance } : {}),
        tolerancePercent: tolerance !== undefined && tolerance > 0 ? Math.min(1000, tolerance) : 5,
        ...(str(r.signConvention, 240) ? { signConvention: str(r.signConvention, 240) } : {}),
      };
      out.push(limit);
      if (out.length >= 20) break;
      continue;
    }
    const field = str(r.field, 80), component = str(r.component, 80);
    if (!field || !component) continue;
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

/** The Verdicts block for one run: one tile per stored limit, in order.
 *  `settings` is the run's recorded case settings, used only by conservation
 *  terms that read numeric inputs; omitting it leaves those terms missing. */
export function computeVerdicts(limits: readonly StudyLimit[], quantities: readonly Quantity[], settings?: Json): Verdict[] {
  return limits.map(limit => assess(limit, quantities, settings));
}

function settingAt(settings: Json | undefined, dottedPath: string): number | undefined {
  if (settings === undefined) return undefined;
  let current: unknown = settings;
  for (const part of dottedPath.split(".")) {
    if (!current || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, part)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "number" && Number.isFinite(current) ? current : undefined;
}

function assessConservation(limit: StudyLimit, quantities: readonly Quantity[], settings?: Json): Verdict {
  const base: Pick<Verdict, "label" | "kind"> = { label: limit.label, kind: limit.kind };
  const definitions = limit.terms ?? [];
  const tolerance = limit.tolerancePercent ?? 5;
  const normalization = limit.normalization ?? "maxAbsTerm";
  const convention = limit.signConvention ?? "Each term's sign is explicit; the residual is the signed sum.";
  const terms: ConservationTermResult[] = [];
  for (const term of definitions) {
    const coefficient = term.coefficient ?? 1;
    if (term.source.kind === "quantity") {
      const sel: Selector = {
        field: term.source.field, component: term.source.component,
        region: term.source.region, unit: term.source.unit,
      };
      const found = matches(quantities, sel);
      if (!found.length) {
        const unfiltered = matches(quantities, { field: sel.field, component: sel.component, region: sel.region });
        const reason = sel.unit && unfiltered.length > 0
          ? `saved quantities for ${selectorName(sel)} carry unit ${[...new Set(unfiltered.map(q => q.unit))].join(", ")}, not ${sel.unit}`
          : `no current saved quantity for ${selectorName(sel)}`;
        const rawRegion = quantities.some(q => q.field.toLowerCase() === sel.field.toLowerCase()
          && q.component.toLowerCase() === sel.component.toLowerCase()
          && q.region === sel.region && q.value === null);
        terms.push({
          label: term.label, sign: term.sign, coefficient, source: term.source,
          origin: term.origin ?? `saved quantity ${selectorName(sel)}${sel.unit ? ` [${sel.unit}]` : ""}`,
          value: null, contribution: null, missing: rawRegion ? `${selectorName(sel)} has a null value (no finite samples)` : reason,
        });
        continue;
      }
      const latest = found.reduce((a, b) => (b.time > a.time ? b : a));
      const value = latest.value as number;
      terms.push({
        label: term.label, sign: term.sign, coefficient, source: term.source,
        origin: term.origin ?? `saved quantity ${selectorName(sel)} at t=${latest.time}`,
        value, contribution: term.sign * coefficient * value,
        unit: latest.unit, time: latest.time,
      });
    } else {
      const unit = term.source.unit;
      const value = settingAt(settings, term.source.path);
      if (value === undefined) {
        terms.push({
          label: term.label, sign: term.sign, coefficient, source: term.source,
          origin: term.origin ?? `case setting ${term.source.path}`,
          value: null, contribution: null, ...(unit ? { unit } : {}),
          missing: !unit
            ? `case setting ${term.source.path} carries no declared unit`
            : `case setting ${term.source.path} is absent or not a finite number`,
        });
        continue;
      }
      terms.push({
        label: term.label, sign: term.sign, coefficient, source: term.source,
        origin: term.origin ?? `case setting ${term.source.path}`,
        value, contribution: term.sign * coefficient * value,
        ...(unit ? { unit } : {}),
      });
    }
  }
  const missing = terms.filter(term => term.missing).map(term => `${term.label}: ${term.missing}`);
  const termText = terms.map(term => {
    const signed = term.value === null ? "missing" : `${term.contribution! >= 0 ? "+" : "−"}${fmt(Math.abs(term.contribution!))} ${term.unit ?? ""}`.trim();
    const where = term.origin ? ` [${term.origin}]` : "";
    const detail = term.value !== null && term.coefficient !== 1 ? ` (${term.sign === 1 ? "+" : "−"}${fmt(term.coefficient)} × ${fmt(term.value)}${term.time !== undefined ? ` at t=${term.time}` : ""})` : term.time !== undefined ? ` (t=${term.time})` : "";
    return `${term.label} = ${signed}${detail}${where}${term.missing ? ` — ${term.missing}` : ""}`;
  }).join("; ");
  const sharedUnit = terms.every(term => term.unit === terms[0]?.unit) ? terms[0]?.unit : undefined;
  if (missing.length > 0) {
    return {
      ...base, status: "not-assessed", terms, missing, normalization, signConvention: convention,
      tolerancePercent: tolerance, ...(sharedUnit ? { unit: sharedUnit } : {}),
      detail: `Not assessed: ${missing.join("; ")}. Terms: ${termText}. Sign convention: ${convention}`,
    };
  }
  if (!sharedUnit || terms.some(term => !term.unit)) {
    const units = [...new Set(terms.map(term => term.unit ?? "undeclared"))];
    return {
      ...base, status: "not-assessed", terms, normalization, signConvention: convention, tolerancePercent: tolerance,
      detail: `Not assessed: the terms carry different or undeclared units (${units.join(", ")}). Terms: ${termText}.`,
    };
  }
  const contributions = terms.map(term => term.contribution as number);
  const residual = contributions.reduce((sum, value) => sum + value, 0);
  let reference: number;
  if (normalization === "fixed") reference = limit.reference as number;
  else if (normalization === "sumAbsTerms") reference = contributions.reduce((sum, value) => sum + Math.abs(value), 0);
  else reference = Math.max(...contributions.map(Math.abs));
  const nearZero = limit.nearZeroReference ?? 1e-12;
  const termSummary = `Terms: ${termText}. Sign convention: ${convention}`;
  if (!Number.isFinite(reference) || reference <= nearZero) {
    const absoluteTolerance = limit.absoluteTolerance;
    if (absoluteTolerance !== undefined) {
      const magnitude = Math.abs(residual);
      const status: VerdictStatus = magnitude <= absoluteTolerance ? "pass" : magnitude <= absoluteTolerance * 1.5 ? "marginal" : "fail";
      return {
        ...base, status, value: magnitude, unit: sharedUnit, limit: absoluteTolerance,
        terms, residual, reference, imbalancePercent: null, normalization, signConvention: convention,
        tolerancePercent: tolerance, absoluteTolerance,
        detail: `Conservation: ${termSummary} Residual ${fmt(residual)} ${sharedUnit}; reference ${fmt(reference)} ${sharedUnit} is near zero (threshold ${fmt(nearZero)}), so the absolute residual is checked against ${fmt(absoluteTolerance)} ${sharedUnit}.`,
      };
    }
    return {
      ...base, status: "not-assessed", terms, residual, reference, imbalancePercent: null,
      normalization, signConvention: convention, tolerancePercent: tolerance,
      detail: `Not assessed: reference ${fmt(reference)} ${sharedUnit} is at or below the near-zero threshold ${fmt(nearZero)}, so relative imbalance is undefined. Residual ${fmt(residual)} ${sharedUnit}. ${termSummary}. Set absoluteTolerance for an absolute check.`,
    };
  }
  const imbalance = (Math.abs(residual) / reference) * 100;
  const status: VerdictStatus = imbalance <= tolerance ? "pass" : imbalance <= tolerance * 1.5 ? "marginal" : "fail";
  return {
    ...base, status, value: imbalance, unit: "%", limit: tolerance,
    terms, residual, reference, imbalancePercent: imbalance,
    normalization, signConvention: convention, tolerancePercent: tolerance,
    detail: `Conservation: ${termSummary} Residual ${fmt(residual)} ${sharedUnit}; reference ${fmt(reference)} ${sharedUnit} (${normalization}); imbalance ${fmt(imbalance)}% against a ${fmt(tolerance)}% tolerance.`,
  };
}

function assess(limit: StudyLimit, quantities: readonly Quantity[], settings?: Json): Verdict {
  const base: Pick<Verdict, "label" | "kind"> = { label: limit.label, kind: limit.kind };
  if (limit.kind === "conservation") return assessConservation(limit, quantities, settings);
  const sel: Selector = { field: limit.field as string, component: limit.component as string, region: limit.region, unit: limit.unit };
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
