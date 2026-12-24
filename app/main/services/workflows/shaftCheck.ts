/**
 * Beam theory for a stepped round shaft, before any mesh: reactions, shear,
 * bending moment, torque and nominal stresses.
 *
 * Pure. Loads are transverse forces in one plane and torques about the axis.
 * The shaft rests on two simple supports or is clamped at one end. No
 * stress-concentration factor is applied, so the result is advice, never a pass.
 */
import type { AppTool } from "../chat/appTools";
import type { Quantity } from "./contracts";

export interface ShaftInput {
  segments: { length: number; diameter: number }[];
  supports: { type: "simple"; positions: [number, number] } | { type: "clamped"; end: "start" | "end" };
  forces?: { position: number; force: number }[];
  torques?: { position: number; torque: number }[];
  /** Where the torques are reacted on a simply supported shaft. */
  torqueReactionAt?: number;
  yieldStress?: number;
}

export interface ShaftStation {
  x: number;
  diameter: number;
  /** Just left (-) or right (+) of x, where a step or load makes them differ. */
  side: "-" | "+";
  shear: number;
  moment: number;
  torque: number;
  bendingStress: number;
  torsionalStress: number;
  vonMises: number;
}

const finite = (v: unknown, what: string): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${what} must be a finite number.`);
  return v;
};
const positive = (v: unknown, what: string): number => {
  const n = finite(v, what);
  if (!(n > 0)) throw new Error(`${what} must be greater than zero.`);
  return n;
};

export function checkShaft(input: ShaftInput) {
  if (!Array.isArray(input.segments) || !input.segments.length || input.segments.length > 50) throw new Error("segments must hold 1 to 50 entries.");
  const bounds = [0];
  for (const [i, s] of input.segments.entries()) bounds.push(bounds.at(-1)! + positive(s?.length, `segments[${i}].length`));
  const diameters = input.segments.map((s, i) => positive(s.diameter, `segments[${i}].diameter`));
  const length = bounds.at(-1)!;
  const eps = length * 1e-9;
  const onShaft = (v: unknown, what: string): number => {
    const x = finite(v, what);
    if (x < -eps || x > length + eps) throw new Error(`${what} = ${x} is beyond the shaft, which runs from 0 to ${length}.`);
    return Math.min(length, Math.max(0, x));
  };
  const forces = (input.forces ?? []).map((f, i) => ({ x: onShaft(f?.position, `forces[${i}].position`), value: finite(f.force, `forces[${i}].force`) }));
  const torques = (input.torques ?? []).map((q, i) => ({ x: onShaft(q?.position, `torques[${i}].position`), value: finite(q.torque, `torques[${i}].torque`) }));
  if (!forces.length && !torques.length) throw new Error("Give at least one force or torque.");

  const totalForce = forces.reduce((a, f) => a + f.value, 0);
  const totalTorque = torques.reduce((a, q) => a + q.value, 0);
  const points = [...forces];
  const moments: { x: number; value: number }[] = [];
  const torqueList = [...torques];
  const reactions: { x: number; force: number; moment?: number; torque?: number }[] = [];
  const support = input.supports;
  if (support?.type === "simple") {
    const [a, b] = [onShaft(support.positions?.[0], "supports.positions[0]"), onShaft(support.positions?.[1], "supports.positions[1]")];
    if (Math.abs(a - b) <= eps) throw new Error("Unstable: the two supports are at the same place.");
    const rb = -forces.reduce((s, f) => s + f.value * (f.x - a), 0) / (b - a);
    const ra = -totalForce - rb;
    points.push({ x: a, value: ra }, { x: b, value: rb });
    reactions.push({ x: a, force: ra }, { x: b, force: rb });
    if (totalTorque !== 0) {
      if (input.torqueReactionAt === undefined) throw new Error("The torques do not sum to zero: give torqueReactionAt, where the rest is held.");
      const at = onShaft(input.torqueReactionAt, "torqueReactionAt");
      torqueList.push({ x: at, value: -totalTorque });
      reactions.push({ x: at, force: 0, torque: -totalTorque });
    }
  } else if (support?.type === "clamped") {
    const at = support.end === "end" ? length : support.end === "start" ? 0 : undefined;
    if (at === undefined) throw new Error('supports.end must be "start" or "end".');
    const force = -totalForce;
    // Couple at the clamp that keeps the shaft from turning about it.
    const couple = -forces.reduce((s, f) => s + f.value * (f.x - at), 0);
    points.push({ x: at, value: force });
    moments.push({ x: at, value: couple });
    if (totalTorque !== 0) torqueList.push({ x: at, value: -totalTorque });
    reactions.push({ x: at, force, moment: couple, ...(totalTorque ? { torque: -totalTorque } : {}) });
  } else {
    throw new Error('Unstable: supports must be {type: "simple", positions} or {type: "clamped", end}.');
  }

  // Section forces at x from everything on the left of the cut.
  const cut = (x: number, side: "-" | "+") => {
    const left = (p: { x: number }) => p.x < x - eps || (side === "+" && Math.abs(p.x - x) <= eps);
    const shear = points.filter(left).reduce((s, p) => s + p.value, 0);
    const moment = points.filter(left).reduce((s, p) => s + p.value * (x - p.x), 0) - moments.filter(left).reduce((s, m) => s + m.value, 0);
    const torque = -torqueList.filter(left).reduce((s, q) => s + q.value, 0);
    return { shear, moment, torque };
  };
  const clean = (v: number, scale: number) => Math.abs(v) <= scale * 1e-12 ? 0 : v;
  const scaleF = Math.max(1, ...points.map(p => Math.abs(p.value)));
  const xs = [...new Set([...bounds, ...points.map(p => p.x), ...torqueList.map(q => q.x)])].sort((a, b) => a - b);
  const stations: ShaftStation[] = [];
  for (const x of xs) {
    for (const side of ["-", "+"] as const) {
      if ((side === "-" && x <= eps) || (side === "+" && x >= length - eps)) continue;
      const segment = Math.min(diameters.length - 1, Math.max(0, bounds.findIndex(b => side === "-" ? b >= x - eps : b > x + eps) - 1));
      const d = diameters[segment]!;
      const raw = cut(x, side);
      const shear = clean(raw.shear, scaleF), moment = clean(raw.moment, scaleF * length), torque = clean(raw.torque, Math.max(1, ...torqueList.map(q => Math.abs(q.value))));
      const bendingStress = 32 * Math.abs(moment) / (Math.PI * d ** 3);
      const torsionalStress = 16 * Math.abs(torque) / (Math.PI * d ** 3);
      stations.push({ x, side, diameter: d, shear, moment, torque, bendingStress, torsionalStress, vonMises: Math.hypot(bendingStress, Math.sqrt(3) * torsionalStress) });
    }
  }
  const worst = stations.reduce((a, b) => b.vonMises > a.vonMises ? b : a);
  const yieldStress = input.yieldStress === undefined ? undefined : positive(input.yieldStress, "yieldStress");
  return {
    version: 1 as const,
    length,
    reactions,
    stations,
    maximum: {
      moment: Math.max(...stations.map(s => Math.abs(s.moment))),
      shear: Math.max(...stations.map(s => Math.abs(s.shear))),
      torque: Math.max(...stations.map(s => Math.abs(s.torque))),
      vonMises: worst.vonMises, at: worst.x, diameter: worst.diameter,
      ...(yieldStress ? { fractionOfYield: worst.vonMises / yieldStress } : {}),
    },
    assumptions: [
      "Euler-Bernoulli statics with nominal stresses: bending 32M/(πd³), torsion 16T/(πd³), combined as von Mises.",
      "No stress-concentration factor at steps, grooves or keyways; the real peak there is higher.",
      "Transverse shear stress, self-weight, fatigue, deflection and critical speed are not included.",
      "Use one consistent unit system; this is advice, never a pass.",
    ],
  };
}

export interface ShaftComparison { beamVonMises: number; solvedVonMises: number | null; ratio: number | null; detail: string }

/** Beam theory beside the largest saved von Mises stress of a run. No unit is converted. */
export function compareShaft(shaft: ShaftInput, quantities: readonly Quantity[]): ShaftComparison {
  const beamVonMises = checkShaft(shaft).maximum.vonMises;
  const solved = quantities.filter(q => q.field === "VON_MISES_STRESS" && q.reduction === "max" && q.value !== null).sort((a, b) => b.time - a.time)[0];
  const n = (v: number) => String(Number(v.toPrecision(5)));
  if (!solved) return { beamVonMises, solvedVonMises: null, ratio: null, detail: `Beam theory gives ${n(beamVonMises)}. Save the maximum VON_MISES_STRESS on this run to compare.` };
  const ratio = beamVonMises === 0 ? null : solved.value! / beamVonMises;
  return { beamVonMises, solvedVonMises: solved.value, ratio, detail: `Beam theory ${n(beamVonMises)}, solved ${n(solved.value!)} ${solved.unit}${ratio === null ? "" : ` (${n(ratio)} times)`}. Assumes one unit system; ${ratio !== null && ratio < 1 ? "a solved value below beam theory usually means the mesh is too coarse at the peak, so refine it" : "steps and supports raise the solved value"}.` };
}

export function shaftCheckTool(): AppTool {
  return {
    name: "app__shaft_check",
    description: "Beam-theory check of a stepped round shaft before meshing: reactions, shear, moment, torque and nominal bending, torsion and von Mises stress at every step and load. Segments from x=0; forces are transverse in one plane (signed), torques act about the axis; supports are {type:\"simple\",positions:[a,b]} or {type:\"clamped\",end:\"start\"|\"end\"}; give torqueReactionAt when torques on a simply supported shaft do not sum to zero. Refuses unstable supports, zero-length segments and loads beyond the shaft. No stress-concentration factor: say so.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["segments", "supports"],
      properties: {
        segments: { type: "array", items: { type: "object", additionalProperties: false, required: ["length", "diameter"], properties: { length: { type: "number" }, diameter: { type: "number" } } } },
        supports: { type: "object", additionalProperties: false, required: ["type"], properties: { type: { type: "string", enum: ["simple", "clamped"] }, positions: { type: "array", items: { type: "number" } }, end: { type: "string", enum: ["start", "end"] } } },
        forces: { type: "array", items: { type: "object", additionalProperties: false, required: ["position", "force"], properties: { position: { type: "number" }, force: { type: "number" } } } },
        torques: { type: "array", items: { type: "object", additionalProperties: false, required: ["position", "torque"], properties: { position: { type: "number" }, torque: { type: "number" } } } },
        torqueReactionAt: { type: "number" },
        yieldStress: { type: "number" },
      },
    },
    invoke: async args => checkShaft(args as unknown as ShaftInput),
  };
}
