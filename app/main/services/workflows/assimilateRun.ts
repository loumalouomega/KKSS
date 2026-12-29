/** Runs the members of an ensemble correction on copies under .kkss/assimilate and writes the estimate. */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { parseMdpa } from "../../../../mesh-host/src/parser/mdpaParser";
import { parseVtk } from "../../../../mesh-host/src/parser/vtkLegacyParser";
import { writeVtkLegacyTs } from "../../../../mesh-host/src/parser/writers/vtkLegacyWriter";
import type { MdpaModel } from "../../../../mesh-host/src/parser/types";
import { writeFileAtomic } from "../atomicWrite";
import { biasNote, mean, normals, spreadOf, startingMembers, update, windows, type Reading } from "./assimilate";
import { failureSignature } from "./shrinkCase";
import { finalResult } from "./calibrateRun";
import type { ShrinkRunDeps } from "./shrinkRun";

type State = { problemtypeId?: string; values: { problem: Record<string, unknown> }; assignments: { conditionId: string; smpPath: string; values: Record<string, unknown> }[]; output: Record<string, unknown> };

export interface AssimilateInput {
  directory: string; meshPath: string; caseSettings: object; readings: Reading[];
  initial: number; spread: number; noise: number; members: number; seed: number; secondsPerRun: number; min?: number; max?: number;
}

const FIELD = "TEMPERATURE";

export async function assimilate(deps: ShrinkRunDeps, input: AssimilateInput, estimate: string) {
  const state = input.caseSettings as State;
  if (state.problemtypeId !== "convectionDiffusion" || state.values.problem.solverType !== "transient") throw new Error("Correction with measurements is only offered for transient heat (convection-diffusion) studies.");
  if (!(input.spread > 0) || !(input.noise > 0) || !Number.isFinite(input.initial)) throw new Error("Give a starting temperature, and a positive spread and measurement noise.");
  const model = parseMdpa(await fs.readFile(input.meshPath, "utf8"));
  const start = Number(state.values.problem.startTime ?? 0);
  const steps = windows(input.readings, start);
  const parts = state.assignments.filter(a => a.conditionId === "parts").map(a => a.smpPath);
  const span = Math.hypot(...[0, 1, 2].map(i => model.bounds.max[i]! - model.bounds.min[i]!)) || 1;
  const sensorNode = (r: Reading) => {
    let nearest = 0, best = Infinity;
    for (let n = 0; n < model.nodeCount; n++) {
      const d = Math.hypot(model.coords[3 * n]! - r.x, model.coords[3 * n + 1]! - r.y, model.coords[3 * n + 2]! - r.z);
      if (d < best) { best = d; nearest = n; }
    }
    if (best > 0.05 * span) throw new Error(`No node is near ${r.x}, ${r.y}, ${r.z}.`);
    return nearest;
  };
  const sensors = steps.map(s => s.readings.map(sensorNode));
  const total = input.members * (steps.length + 1);
  let done = 0;

  const field = (values: readonly number[], name = FIELD): MdpaModel["fields"][number] => ({ kind: "Nodal", variable: name, components: 1, ids: model.nodeIds, values: Float64Array.from(values) });
  const run = async (from: number, to: number, temperatures: readonly number[]): Promise<number[]> => {
    if (deps.stopped?.()) throw new Error("Stopped before the correction finished.");
    deps.progress?.(`Run ${++done} of ${total}`);
    const folder = path.join(input.directory, `run-${done}`);
    await fs.mkdir(folder, { recursive: true });
    const meshPath = path.join(folder, "mesh.mdpa");
    await fs.copyFile(input.meshPath, meshPath);
    await fs.writeFile(path.join(folder, "start.vtk"), writeVtkLegacyTs({ ...model, fields: [field(temperatures)] }));
    const next = structuredClone(state);
    Object.assign(next.values.problem, { startTime: from, endTime: to });
    next.output = { ...next.output, nodalVariables: [FIELD] };
    next.assignments = [...next.assignments.filter(a => a.conditionId !== "initialTemperature"),
      ...parts.map(smpPath => ({ conditionId: "initialTemperature", smpPath, values: { value: { fieldSource: { file: "start.vtk", field: FIELD, match: "same" } } } }))];
    await deps.call("mesh__case_write_state", { meshPath, state: next });
    await deps.call("mesh__case_generate", { meshPath, problemtype: next.problemtypeId, state: next, casePath: path.join(folder, "mesh.kratoscase.json") });
    await new Promise<void>((resolve, reject) => execFile(deps.python, ["MainKratos.py"], { cwd: folder, env: deps.env, timeout: input.secondsPerRun * 1000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => error ? reject(new Error(error.killed ? "A run did not finish within the time limit." : failureSignature(`${stdout}\n${stderr || error.message}`).message)) : resolve()));
    const result = parseVtk(await fs.readFile(await finalResult(path.join(folder, "vtk_output")), "utf8"));
    const out = result.fields.find(f => f.variable === FIELD && f.kind === "Nodal");
    if (!out || result.nodeCount !== model.nodeCount) throw new Error("A run's result does not match the study mesh.");
    const at = new Map(Array.from(result.nodeIds, (id, i) => [id, i]));
    const values = new Array<number>(model.nodeCount).fill(Number.NaN);
    out.ids.forEach((id, row) => { values[at.get(id)!] = out.values[row]!; });
    if (values.some(v => !Number.isFinite(v))) throw new Error("A run's result has nodes without a temperature.");
    await fs.rm(folder, { recursive: true, force: true });
    return values;
  };

  const random = normals(input.seed);
  const first = startingMembers(model.coords, input.members, input.initial, input.spread, random);
  try {
    const plain: number[][] = [];
    for (const member of first) plain.push(await run(start, steps.at(-1)!.time, member));
    let members = first, from = start, stopped = "";
    const log: { time: number; readings: number; meanMisfit: number; misfitAfter: number }[] = [];
    for (const [k, step] of steps.entries()) {
      const forecast: number[][] = [];
      for (const member of members) forecast.push(await run(from, step.time, member));
      const observed = step.readings.map(r => r.value);
      const misfit = (ensemble: number[][]) => { const m = mean(ensemble); return observed.reduce((s, v, j) => s + v - m[sensors[k]![j]!]!, 0) / observed.length; };
      members = update(forecast, forecast.map(m => sensors[k]!.map(n => m[n]!)), observed, input.noise, random);
      log.push({ time: step.time, readings: observed.length, meanMisfit: misfit(forecast), misfitAfter: misfit(members) });
      from = step.time;
      const broken = members.some(m => m.some(v => (input.min !== undefined && v < input.min) || (input.max !== undefined && v > input.max)));
      if (broken) { stopped = `Stopped at time ${step.time}: the corrected temperature left the limits given (${input.min ?? "no minimum"} to ${input.max ?? "no maximum"}).`; break; }
    }
    const corrected = mean(members), uncorrected = mean(plain), uncertainty = spreadOf(members);
    await writeFileAtomic(estimate, writeVtkLegacyTs({ ...model, fields: [field(corrected, "TEMPERATURE_estimate"), field(uncorrected, "TEMPERATURE_uncorrected"), field(uncertainty, "TEMPERATURE_spread")] }));
    const bias = biasNote(log.map(l => l.meanMisfit), input.noise);
    return { estimate, stopped: stopped || undefined, bias: bias || undefined, runs: done, time: from, windows: log, corrected, uncorrected, spread: uncertainty };
  } finally {
    await fs.rm(input.directory, { recursive: true, force: true });
  }
}
