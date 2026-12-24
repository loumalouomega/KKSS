/**
 * Why two studies give different answers: apply each changed setting alone to
 * the base case, solve, and see how much each moves a saved quantity. The part
 * only the changes together explain is its own line, never spread over them.
 *
 * Pure.
 */
import { isDeepStrictEqual } from "node:util";
import type { Json, Quantity } from "./contracts";

export interface Change { path: (string | number)[]; label: string; from: Json | undefined; to: Json | undefined }

const object = (v: unknown): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Leaf differences. Lists of different length are one change, since their items cannot be paired. */
export function settingChanges(from: Json, to: Json, path: (string | number)[] = []): Change[] {
  if (isDeepStrictEqual(from, to)) return [];
  if (Array.isArray(from) && Array.isArray(to) && from.length === to.length) return from.flatMap((v, i) => settingChanges(v, to[i]!, [...path, i]));
  if (object(from) && object(to)) return [...new Set([...Object.keys(from), ...Object.keys(to)])].flatMap(k => settingChanges(from[k] as Json, to[k] as Json, [...path, k]));
  return [{ path, label: path.join("."), from, to }];
}

/** The base settings with one change applied. */
export function applyChange(base: Json, change: Change): Json {
  const out = structuredClone(base) as never;
  let node = out as Record<string | number, unknown>;
  for (const key of change.path.slice(0, -1)) node = node[key] as Record<string | number, unknown>;
  const last = change.path.at(-1)!;
  if (["__proto__", "constructor", "prototype"].includes(String(last))) throw new Error("Unsafe setting path.");
  if (change.to === undefined) delete node[last]; else node[last] = structuredClone(change.to);
  return out as Json;
}

export interface Contribution { label: string; value: number | null; percent: number | null; reason?: string }
export interface Breakdown {
  base: number;
  other: number;
  totalPercent: number | null;
  changes: Contribution[];
  /** What the changes do together beyond the sum of each alone; null while any part is missing. */
  combinedPercent: number | null;
  note: string;
}

export function breakdown(base: number, other: number, alone: { label: string; value: number | null; reason?: string }[]): Breakdown {
  const percent = (v: number | null) => v === null || base === 0 ? null : 100 * (v - base) / Math.abs(base);
  const changes = alone.map(a => ({ ...a, percent: percent(a.value) }));
  const total = percent(other);
  const complete = total !== null && changes.every(c => c.percent !== null);
  return {
    base, other, totalPercent: total, changes,
    combinedPercent: complete ? total - changes.reduce((s, c) => s + c.percent!, 0) : null,
    note: base === 0 ? "The base value is zero, so percentages are undefined." : "Percentages are of the base value. The combined line is what the changes do together, beyond each alone.",
  };
}

/** The saved value of one quantity at the latest time. */
export function latestValue(quantities: readonly Quantity[], want: { field: string; component: string; region?: string; reduction?: string; unit?: string }): number | null {
  const match = quantities.filter(q => q.field === want.field && q.component === want.component &&
    (!want.region || q.region === want.region) && (!want.reduction || q.reduction === want.reduction) && (!want.unit || q.unit === want.unit) && q.value !== null);
  if (new Set(match.map(q => `${q.region}|${q.reduction}|${q.unit}`)).size > 1) throw new Error("Several saved quantities match; give region, reduction and unit.");
  return match.sort((a, b) => b.time - a.time)[0]?.value ?? null;
}
