/**
 * Checks with a known answer: turning the whole model 90° about Z, or
 * mirroring it in the x = 0 plane, does the same to the result. Magnitudes and
 * von Mises stay; components move or change sign.
 *
 * Pure. Only what is known to turn is turned; anything else is refused by name.
 */
import type { Json, Quantity } from "./contracts";
import type { EffectReport, EffectRow } from "./knownEffect";
import { compareMillimetres, millimetreMdpa, millimetreSettings } from "./unitCopy";

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Loads given as a modulus along a global direction. */
const DIRECTED = new Set(["pointLoad", "pointMoment", "lineLoad", "surfaceLoad", "selfWeight"]);
const UNDIRECTED = new Set(["parts", "surfacePressure"]);

const negate = (token: string): string => Number(token) === 0 ? token : token.startsWith("-") ? token.slice(1) : `-${token.replace(/^\+/, "")}`;

export type Transform = "turn" | "mirror";
export type Copy = Transform | "millimetres";

/** Node order that keeps an element's orientation right in the mirrored model. */
function mirroredOrder(kind: string, name: string): number[] {
  const shape = /([23])D(\d+)N$/.exec(name), dimension = shape?.[1], count = Number(shape?.[2]);
  const flat = kind === "Conditions" || /Shell|Membrane/.test(name);
  if (count === 1) return [0];
  if (count === 2) return [1, 0];
  if (count === 3) return [1, 0, 2];
  if (count === 4) return dimension === "3" && !flat ? [1, 0, 2, 3] : [0, 3, 2, 1];
  if (count === 8 && dimension === "3") return [0, 3, 2, 1, 4, 7, 6, 5];
  throw new Error(`Mirroring ${name} is not supported: its node order is not known.`);
}

/** Moves every node; coordinates keep their exact digits. Mirroring also reorders connectivity. */
export function turnMdpa(text: string, transform: Transform = "turn"): string {
  const lines = text.split("\n");
  let inNodes = false, turned = 0;
  let order: number[] | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    const block = /^Begin\s+(\S+)/.exec(line);
    if (block) {
      if (/Data$/.test(block[1]!)) throw new Error(`The mesh holds a ${block[1]} block, whose values would also need turning.`);
      inNodes = block[1] === "Nodes";
      if (transform === "mirror" && (block[1] === "Elements" || block[1] === "Conditions")) order = mirroredOrder(block[1], line.split(/\s+/)[2] ?? "");
      continue;
    }
    if (/^End\s+Nodes\b/.test(line)) { inNodes = false; continue; }
    if (/^End\s+(Elements|Conditions)\b/.test(line)) { order = undefined; continue; }
    if (order && line && !line.startsWith("//")) {
      const [id, property, ...nodes] = line.split(/\s+/);
      if (nodes.length !== order.length) throw new Error(`Unreadable connectivity line ${i + 1}.`);
      lines[i] = [id, property, ...order.map(n => nodes[n])].join(" ");
      continue;
    }
    if (!inNodes || !line || line.startsWith("//")) continue;
    const [id, x, y, z, ...rest] = line.split(/\s+/);
    if (z === undefined || rest.length || ![x, y, z].every(v => Number.isFinite(Number(v)))) throw new Error(`Unreadable node line ${i + 1}.`);
    lines[i] = transform === "turn" ? `${id} ${negate(y!)} ${x} ${z}` : `${id} ${negate(x!)} ${y} ${z}`;
    turned++;
  }
  if (!turned) throw new Error("The mesh has no nodes to turn.");
  return lines.join("\n");
}

export function turnSettings(caseSettings: Json, transform: Transform = "turn"): { settings: Json; changes: string[] } {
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
    const minus = (n: number | null | undefined) => n === null || n === undefined ? null : n === 0 ? 0 : -n;
    // A moment turns like a vector but mirrors the other way round.
    const next = transform === "turn" ? [minus(y), x, z] : id === "pointMoment" ? [x, minus(y), minus(z)] : [minus(x), y, z];
    if (JSON.stringify(next) !== JSON.stringify(v)) {
      changes.push(`${where}: ${key} ${JSON.stringify(v)} → ${JSON.stringify(next)}`);
      values[key] = next;
    }
    // A support held in one direction is held in the turned one.
    const held = values.constrained;
    if (transform === "turn" && Array.isArray(held) && held.length === 3 && held[0] !== held[1]) {
      values.constrained = [held[1]!, held[0]!, held[2]!];
      changes.push(`${where}: constrained ${JSON.stringify(held)} → ${JSON.stringify(values.constrained)}`);
    }
  }
  return { settings: settings as Json, changes };
}

const key = (q: Quantity, component: string, reduction: string) => [q.field, q.kind, component, q.region, reduction, q.unit, q.time].join("|");
const OPPOSITE: Record<string, string> = { max: "min", min: "max" };
const VECTORS = /^(DISPLACEMENT|ROTATION|REACTION|REACTION_MOMENT)$/;

/** What each saved quantity of the original should read on the turned run. */
export function compareTurned(original: readonly Quantity[], turned: readonly Quantity[], tolerance = 1e-3, transform: Transform = "turn"): EffectReport {
  const after = new Map(turned.map(q => [key(q, q.component, q.reduction), q]));
  const scale = Math.max(0, ...original.map(q => Math.abs(q.value ?? 0)));
  const rows = original.map((q): EffectRow => {
    const quantity = `${q.reduction} ${q.field} ${q.component} on ${q.region} (t=${q.time}${q.unit ? `, ${q.unit}` : ""})`;
    const component = q.component.toLowerCase();
    const rotation = q.field === "ROTATION" || q.field === "REACTION_MOMENT";
    // Mirroring a rotation or moment flips y and z instead of x.
    const flips = transform === "mirror" && VECTORS.test(q.field) && (rotation ? component === "y" || component === "z" : component === "x");
    const scalar = q.field === "VON_MISES_STRESS" || (VECTORS.test(q.field) && (component === "magnitude" || (transform === "turn" ? component === "z" : !flips && /^[xyz]$/.test(component))));
    let otherComponent = q.component, reduction = q.reduction, sign = 1;
    if (flips) { sign = -1; reduction = OPPOSITE[q.reduction] ?? q.reduction; }
    else if (!scalar) {
      if (transform === "mirror" || !VECTORS.test(q.field) || (component !== "x" && component !== "y")) return { quantity, original: q.value, doubled: null, status: "not-judged", detail: `How ${q.field} ${q.component} changes is not checked.` };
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
    note: "Consistent means the two solves agree with a turned or mirrored model, not that either is correct. `doubled` holds the copy's value.",
  };
}

/** The three restatements of a case that have a known answer. */
export const copyMdpa = (text: string, copy: Copy): string => copy === "millimetres" ? millimetreMdpa(text) : turnMdpa(text, copy);
export const copySettings = (settings: Json, copy: Copy) => copy === "millimetres" ? millimetreSettings(settings) : turnSettings(settings, copy);
export const compareCopy = (original: readonly Quantity[], copied: readonly Quantity[], copy: Copy): EffectReport =>
  copy === "millimetres" ? compareMillimetres(original, copied) : compareTurned(original, copied, undefined, copy);
