/**
 * Model assumptions stated beside a run's results (roadmap item 25, pure).
 *
 * A result is only as good as the assumptions behind it, and a review that
 * never names them invites reading a linear, static, laminar answer as a
 * general one. Derivation is deliberately shallow and factual: each entry
 * comes from a recognizable case setting (solver/analysis type, material
 * law, turbulence model, compressibility) — never from the problemtype id
 * alone, and never a claim the settings do not support. Anything the
 * problemtype cannot know (contact neglected, radiation ignored) is a
 * user-typed assumption stored on the study, appended verbatim.
 */
import type { Json } from "./contracts";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Shallow [key, value] pairs from the settings' values object (plus one
 *  nesting level, where solver_settings-style blocks live). */
function entries(settings: Json): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = [];
  if (!isObj(settings)) return out;
  const roots: unknown[] = [
    settings.values,
    isObj(settings.values) ? settings.values.solver_settings : undefined,
    settings.solver_settings,
    settings,
    // A case keeps its values by section, such as values.problem.solverType.
    ...(isObj(settings.values) ? Object.values(settings.values) : []),
  ];
  const seen = new Set<unknown>();
  for (const root of roots) {
    if (!isObj(root) || seen.has(root)) continue;
    seen.add(root);
    for (const [k, v] of Object.entries(root)) out.push([k, v]);
  }
  return out;
}

/** User-typed assumptions, sanitized the same way everywhere they enter. */
export function sanitizeUserAssumptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const text = item.trim().slice(0, 300);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= 20) break;
  }
  return out;
}

/** Assumptions derived from a run's recorded case settings, plus the user's. */
export function deriveModelAssumptions(settings: Json, userAssumptions: readonly string[] = []): string[] {
  const derived: string[] = [];
  const push = (text: string): void => { if (!derived.includes(text)) derived.push(text); };
  let sawTimeStepping = false;
  for (const [key, value] of entries(settings)) {
    const k = key.toLowerCase();
    if (typeof value === "string") {
      const v = value.trim();
      if (/^(solver_?type|analysis_?type|analysis|scheme)$/.test(k) && v) {
        if (/static/i.test(v)) push("Static analysis (time-independent loads as configured)");
        else if (/transient|dynamic/i.test(v)) push("Transient/dynamic analysis as configured");
        else if (/eigen/i.test(v)) push("Eigenvalue (modal) analysis as configured");
        else if (/^response_spectrum$/i.test(v)) push("Earthquake peaks of a linear structure, without permanent loads, accidental torsion or second-order effects");
        else if (/^buckling$/i.test(v)) push("Buckling of a perfect part: no imperfections or yielding");
        else if (/steady|stationary/i.test(v)) push("Steady-state analysis as configured");
      }
      if (/material_?law|law_?id|constitutive/.test(k) && v) {
        if (/hyperelastic|neo.?hookean|mooney/i.test(v)) push(`Hyperelastic material law (${v})`);
        else if (/plastic/i.test(v)) push(`Elastoplastic material law (${v})`);
        else if (/linear/i.test(v)) push(`Linear material law (${v})`);
        else push(`Material law as configured (${v})`);
      }
      if (/turbulence_?model|turbulence$/.test(k) && v && !/^(none|laminar)$/i.test(v)) {
        push(`Turbulence model: ${v}`);
      } else if (/turbulence_?model|turbulence$/.test(k) && /^(laminar|none)$/i.test(v)) {
        push("Laminar flow model (no turbulence model)");
      }
      if (/^solver_?type$/.test(k) && /laminar/i.test(v)) push("Laminar flow model as configured");
    }
    if (typeof value === "boolean" && /incompressible/.test(k)) {
      push(value ? "Incompressible flow as configured" : "Compressible flow as configured");
    }
    if ((/^(time_?step|dt)$/.test(k) || /^end_?time$/.test(k)) && typeof value === "number") sawTimeStepping = true;
  }
  // Every case has a time step, also one that only looks for modes.
  if (sawTimeStepping && !derived.some((d) => /transient|steady|static|eigenvalue|buckling|earthquake/i.test(d))) {
    push("Transient (time-stepped) analysis as configured");
  }
  for (const text of sanitizeUserAssumptions(userAssumptions)) {
    if (!derived.includes(text)) derived.push(text);
  }
  return derived;
}
