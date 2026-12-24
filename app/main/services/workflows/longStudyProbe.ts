/**
 * Is a case ready for a long study? Three extra solves beside the base one: the
 * same input under tighter solver settings, and the input stepped once and
 * twice. Small changes must not drown in solver noise, and the answer must
 * follow the input smoothly. An exact repeat would show nothing: a solver gives
 * the same unconverged answer twice.
 */
import { settingSlot } from "./settingPath";
import type { QuantityComparison, VariantRow } from "./comparison";
import type { Json, Study } from "./contracts";

export const PROBE_NAMES = ["ready-tighter", "ready-step", "ready-two-steps"] as const;
/** Noise above this share of one step's effect drowns it. */
const NOISE_SHARE = 0.1;
/** How far the second step may be from twice the first. */
const BEND_SHARE = 0.5;

export interface ProbeRow { quantity: string; verdict: "looks-ready" | "noisy" | "not-smooth" | "no-effect" | "not-judged"; detail: string }

/** Tolerances a hundred times smaller and ten times the iterations. */
function tighten(settings: Record<string, Json>): void {
  const values = settings.values, problem = values && typeof values === "object" && !Array.isArray(values) ? values.problem : undefined;
  if (!problem || typeof problem !== "object" || Array.isArray(problem)) return;
  for (const [key, v] of Object.entries(problem)) {
    if (typeof v !== "number") continue;
    if (/Tol(erance)?$/.test(key)) problem[key] = v / 100;
    else if (/^(linear)?[mM]axIteration$/.test(key)) problem[key] = v * 10;
  }
}

export function judgeProbe(quantity: string, base: number | null, tighter: number | null, one: number | null, two: number | null): ProbeRow {
  if ([base, tighter, one, two].some(v => v === null || !Number.isFinite(v))) return { quantity, verdict: "not-judged", detail: "Needs this quantity saved on the base run and all three probe runs." };
  const [noise, first, second] = [Math.abs(tighter! - base!), one! - base!, two! - base!];
  const said = `tighter solver settings change it by ${noise}, one step changes it by ${first}, two steps by ${second}`;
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
    const slot = settingSlot(settings, path);
    const holder = slot?.holder, last = slot?.key ?? "";
    const value = holder?.[last];
    if (!settings || !holder || typeof value !== "number" || value === 0) throw new Error(`"${path}" is not a non-zero number in the case settings.`);
    // The first keeps the value and solves harder; the others step it once and twice.
    if (i === 0) tighten(settings);
    else holder[last] = value * (1 + i * step);
    return { name: `${study.name} ${name}`, settings };
  });
}
