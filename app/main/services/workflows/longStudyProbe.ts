/**
 * Is a case ready for a long study? Three extra solves beside the base one: an
 * exact repeat, and the input stepped once and twice. Small changes must not
 * drown in noise, and the answer must follow the input smoothly.
 */
import type { QuantityComparison, VariantRow } from "./comparison";
import type { Json, Study } from "./contracts";

export const PROBE_NAMES = ["ready-repeat", "ready-step", "ready-two-steps"] as const;
/** Noise above this share of one step's effect drowns it. */
const NOISE_SHARE = 0.1;
/** How far the second step may be from twice the first. */
const BEND_SHARE = 0.5;

export interface ProbeRow { quantity: string; verdict: "looks-ready" | "noisy" | "not-smooth" | "no-effect" | "not-judged"; detail: string }

export function judgeProbe(quantity: string, base: number | null, repeat: number | null, one: number | null, two: number | null): ProbeRow {
  if ([base, repeat, one, two].some(v => v === null || !Number.isFinite(v))) return { quantity, verdict: "not-judged", detail: "Needs this quantity saved on the base run and all three probe runs." };
  const [noise, first, second] = [Math.abs(repeat! - base!), one! - base!, two! - base!];
  const said = `repeat differs by ${noise}, one step changes it by ${first}, two steps by ${second}`;
  if (first === 0 && second === 0) return { quantity, verdict: "no-effect", detail: `The input does not move this quantity: ${said}.` };
  if (noise > NOISE_SHARE * Math.abs(first)) return { quantity, verdict: "noisy", detail: `The change is drowned in noise: ${said}. Tighten the solver tolerance or take a larger step.` };
  if (Math.abs(second - 2 * first) > BEND_SHARE * Math.abs(first)) return { quantity, verdict: "not-smooth", detail: `The answer does not follow the input smoothly: ${said}.` };
  return { quantity, verdict: "looks-ready", detail: `With these four solves: ${said}.` };
}

/** Judges every saved quantity of the variant group that holds the probe rows. */
export function judgeProbeGroup(rows: readonly VariantRow[], quantities: readonly QuantityComparison[], baseId: string): ProbeRow[] {
  // A later probe of the same study replaces an earlier one.
  const ids = PROBE_NAMES.map(name => rows.filter(r => r.name.endsWith(name)).at(-1)?.studyId);
  if (ids.some(id => !id)) throw new Error("Plan and solve the probe runs first (app__queue_probe_preview).");
  return quantities.filter(q => q.compatible).map(q => {
    const value = (id: string) => q.values.find(v => v.studyId === id)?.value ?? null;
    const d = q.definition;
    return judgeProbe(`${d.reduction} ${d.field} ${d.component} on ${d.region}`, value(baseId), value(ids[0]!), value(ids[1]!), value(ids[2]!));
  });
}

/** The three probe variants of a study's settings. */
export function probeRows(study: Study, path: string, step: number): { name: string; settings: Json }[] {
  return PROBE_NAMES.map((name, i) => {
    const settings = structuredClone(study.caseSettings) as Record<string, Json> | null;
    const keys = path.split(".");
    let target: Json = settings;
    for (const key of keys.slice(0, -1)) target = target && typeof target === "object" && !Array.isArray(target) ? target[key] ?? null : null;
    const holder = target && typeof target === "object" && !Array.isArray(target) ? target : undefined;
    const last = keys[keys.length - 1]!;
    const value = holder?.[last];
    if (!settings || !holder || typeof value !== "number" || value === 0) throw new Error(`"${path}" is not a non-zero number in the case settings.`);
    // The repeat keeps the value; the others step it once and twice.
    holder[last] = i === 0 ? value : value * (1 + i * step);
    return { name: `${study.name} ${name}`, settings };
  });
}
