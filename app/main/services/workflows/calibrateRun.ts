/** Solves each calibration guess on a copy under .kkss/calibrate and reads the measured points from its result. */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { parseVtk } from "../../../../mesh-host/src/parser/vtkLegacyParser";
import type { Json } from "./contracts";
import { calibrate, withValues, type CalibrationOutcome, type Measurement, type Parameter } from "./calibrate";
import { failureSignature } from "./shrinkCase";
import type { ShrinkRunDeps } from "./shrinkRun";

/** The model part's last result: the series with the largest files, then its highest step. */
export async function finalResult(folder: string): Promise<string> {
  const names = (await fs.readdir(folder).catch(() => [])).filter(n => n.endsWith(".vtk"));
  if (!names.length) throw new Error("The run wrote no VTK result.");
  const sized = await Promise.all(names.map(async name => ({ name, size: (await fs.stat(path.join(folder, name))).size, series: name.replace(/(_\d+)?_[\d.eE+-]+\.vtk$/, "") })));
  const series = sized.reduce((a, b) => b.size > a.size ? b : a).series;
  const step = (name: string) => Number(/_([\d.eE+-]+)\.vtk$/.exec(name)?.[1] ?? 0);
  return path.join(folder, sized.filter(f => f.series === series).sort((a, b) => step(b.name) - step(a.name))[0]!.name);
}

/** Each measurement's value at the nearest node. */
export function readPoints(vtk: string, measurements: readonly Measurement[]): number[] {
  const model = parseVtk(vtk);
  const span = Math.hypot(...[0, 1, 2].map(i => model.bounds.max[i]! - model.bounds.min[i]!)) || 1;
  return measurements.map(m => {
    let nearest = 0, distance = Infinity;
    for (let n = 0; n < model.nodeCount; n++) {
      const d = Math.hypot(model.coords[3 * n]! - m.x, model.coords[3 * n + 1]! - m.y, model.coords[3 * n + 2]! - m.z);
      if (d < distance) { distance = d; nearest = n; }
    }
    if (distance > 0.05 * span) throw new Error(`No node is near ${m.x}, ${m.y}, ${m.z}: the closest is ${distance.toPrecision(3)} away.`);
    const field = model.fields.find(f => f.variable === m.field && f.kind === "Nodal");
    if (!field) throw new Error(`The result holds no nodal ${m.field}.`);
    if (field.components > 1 && !m.component) throw new Error(`${m.field} is a vector: give x, y, z or magnitude.`);
    const row = field.ids.indexOf(model.nodeIds[nearest]!);
    if (row < 0) throw new Error(`${m.field} has no value at the node near ${m.x}, ${m.y}, ${m.z}.`);
    const value = field.values.subarray(row * field.components, (row + 1) * field.components);
    if (field.components === 1) return value[0]!;
    return m.component === "magnitude" ? Math.hypot(...value) : value["xyz".indexOf(m.component!)]!;
  });
}

export async function calibrateStudy(deps: ShrinkRunDeps, input: { directory: string; meshPath: string; caseSettings: Json; parameters: Parameter[]; measurements: Measurement[]; maxRuns: number; secondsPerRun: number }): Promise<CalibrationOutcome> {
  const predict = async (values: number[], run: number): Promise<number[]> => {
    deps.progress?.(`Run ${run} of at most ${input.maxRuns}`);
    const folder = path.join(input.directory, `run-${run}`);
    await fs.mkdir(folder, { recursive: true });
    const meshPath = path.join(folder, "mesh.mdpa");
    await fs.copyFile(input.meshPath, meshPath);
    const state = withValues(input.caseSettings, input.parameters, values);
    const problemtype = (state as { problemtypeId?: string }).problemtypeId;
    await deps.call("mesh__case_write_state", { meshPath, state });
    await deps.call("mesh__case_generate", { meshPath, problemtype, state, casePath: path.join(folder, "mesh.kratoscase.json") });
    await new Promise<void>((resolve, reject) => execFile(deps.python, ["MainKratos.py"], { cwd: folder, env: deps.env, timeout: input.secondsPerRun * 1000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => error ? reject(new Error(error.killed ? "it did not finish within the time limit." : failureSignature(`${stdout}\n${stderr || error.message}`).message)) : resolve()));
    const predicted = readPoints(await fs.readFile(await finalResult(path.join(folder, "vtk_output")), "utf8"), input.measurements);
    // Only the settings are needed to see how the search went.
    await fs.rm(folder, { recursive: true, force: true });
    return predicted;
  };
  try {
    return await calibrate(input.caseSettings, input.parameters, input.measurements, predict, { maxRuns: input.maxRuns, stopped: deps.stopped });
  } finally {
    await fs.rm(input.directory, { recursive: true, force: true });
  }
}
