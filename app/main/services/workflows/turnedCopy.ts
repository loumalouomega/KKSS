/**
 * Check with a known answer: turning the whole model 90° about Z turns the
 * result with it. Magnitudes and von Mises stay, and x and y trade places.
 *
 * Pure. Only what is known to turn is turned; anything else is refused by name.
 */
import type { Json, Quantity } from "./contracts";
import type { EffectReport, EffectRow } from "./knownEffect";

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Loads given as a modulus along a global direction. */
const DIRECTED = new Set(["pointLoad", "pointMoment", "lineLoad", "surfaceLoad", "selfWeight"]);
const UNDIRECTED = new Set(["parts", "surfacePressure"]);

const negate = (token: string): string => Number(token) === 0 ? token : token.startsWith("-") ? token.slice(1) : `-${token.replace(/^\+/, "")}`;

/** (x, y, z) → (−y, x, z) for every node. Coordinates keep their exact digits. */
export function turnMdpa(text: string): string {
  const lines = text.split("\n");
  let inNodes = false, turned = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    const block = /^Begin\s+(\S+)/.exec(line);
    if (block) {
      if (/Data$/.test(block[1]!)) throw new Error(`The mesh holds a ${block[1]} block, whose values would also need turning.`);
      inNodes = block[1] === "Nodes";
      continue;
    }
    if (/^End\s+Nodes\b/.test(line)) { inNodes = false; continue; }
    if (!inNodes || !line || line.startsWith("//")) continue;
    const [id, x, y, z, ...rest] = line.split(/\s+/);
    if (z === undefined || rest.length || ![x, y, z].every(v => Number.isFinite(Number(v)))) throw new Error(`Unreadable node line ${i + 1}.`);
    lines[i] = `${id} ${negate(y!)} ${x} ${z}`;
    turned++;
  }
  if (!turned) throw new Error("The mesh has no nodes to turn.");
  return lines.join("\n");
}

export function turnSettings(caseSettings: Json): { settings: Json; changes: string[] } {
  if (!record(caseSettings) || caseSettings.problemtypeId !== "structural") throw new Error("Turning is only defined here for structural cases.");
  const settings = structuredClone(caseSettings) as Record<string, unknown>;
  const changes: string[] = [];
  for (const material of (Array.isArray(settings.materials) ? settings.materials : []).filter(record)) {
    if (/ortho|aniso|fiber|fibre|composite/i.test(String(material.lawId))) throw new Error(`Material law "${String(material.lawId)}" has its own directions.`);
  }
  for (const a of (Array.isArray(settings.assignments) ? settings.assignments : []).filter(record)) {
    const id = String(a.conditionId), where = `${id} on ${String(a.smpPath)}`, values = record(a.values) ? a.values : {};
    if (UNDIRECTED.has(id)) continue;
    const key = id === "displacement" ? "value" : DIRECTED.has(id) ? "direction" : undefined;
    const v = key ? values[key] : undefined;
    if (!key || !Array.isArray(v) || v.length !== 3 || !v.every(x => x === null || (typeof x === "number" && Number.isFinite(x)))) throw new Error(`${where}: it is not known how this turns.`);
    const [x, y, z] = v as (number | null)[];
    const next = [y === null ? null : y === 0 ? 0 : -y!, x, z];
    if (JSON.stringify(next) === JSON.stringify(v)) continue;
    changes.push(`${where}: ${key} ${JSON.stringify(v)} → ${JSON.stringify(next)}`);
    values[key] = next;
  }
  return { settings: settings as Json, changes };
}

const key = (q: Quantity, component: string, reduction: string) => [q.field, q.kind, component, q.region, reduction, q.unit, q.time].join("|");
const OPPOSITE: Record<string, string> = { max: "min", min: "max" };
const VECTORS = /^(DISPLACEMENT|ROTATION|REACTION|REACTION_MOMENT)$/;

/** What each saved quantity of the original should read on the turned run. */
export function compareTurned(original: readonly Quantity[], turned: readonly Quantity[], tolerance = 1e-3): EffectReport {
  const after = new Map(turned.map(q => [key(q, q.component, q.reduction), q]));
  const scale = Math.max(0, ...original.map(q => Math.abs(q.value ?? 0)));
  const rows = original.map((q): EffectRow => {
    const quantity = `${q.reduction} ${q.field} ${q.component} on ${q.region} (t=${q.time}${q.unit ? `, ${q.unit}` : ""})`;
    const component = q.component.toLowerCase();
    const scalar = q.field === "VON_MISES_STRESS" || (VECTORS.test(q.field) && (component === "magnitude" || component === "z"));
    let otherComponent = q.component, reduction = q.reduction, sign = 1;
    if (!scalar) {
      if (!VECTORS.test(q.field) || (component !== "x" && component !== "y")) return { quantity, original: q.value, doubled: null, status: "not-judged", detail: `How ${q.field} ${q.component} turns is not checked.` };
      // turned y is the original x; turned x is minus the original y, so its extremes swap.
      const upper = component === q.component;
      otherComponent = component === "x" ? (upper ? "y" : "Y") : (upper ? "x" : "X");
      if (component === "y") { sign = -1; reduction = OPPOSITE[q.reduction] ?? q.reduction; }
    }
    const other = after.get(key(q, otherComponent, reduction));
    const row = { quantity, original: q.value, doubled: other?.value ?? null };
    if (!other) return { ...row, status: "not-judged", detail: `Needs ${reduction} ${q.field} ${otherComponent} saved on the turned run.` };
    if (q.value === null || other.value === null) return { ...row, status: "not-judged", detail: "A value is missing." };
    const expected = sign * q.value;
    const pass = Math.abs(other.value - expected) <= tolerance * Math.max(Math.abs(expected), 1e-6 * scale) + 1e-15;
    return { ...row, status: pass ? "consistent" : "inconsistent", detail: `expected ${otherComponent} ${reduction} = ${expected}, got ${other.value}` };
  });
  const judged = rows.filter(r => r.status !== "not-judged");
  return {
    status: judged.some(r => r.status === "inconsistent") ? "inconsistent" : judged.length ? "consistent" : "not-assessed",
    rows, tolerance,
    note: "Consistent means the two solves agree with a turned model, not that either is correct. `doubled` holds the turned run's value.",
  };
}
