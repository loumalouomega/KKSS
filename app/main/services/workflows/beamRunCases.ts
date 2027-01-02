/**
 * Load cases read from solved beam runs: the responses of app__run_load_combinations
 * come from `beam-results.jsonl` instead of typed numbers.
 *
 * A response names one place of the model, so it means the same in every run:
 * a displacement of a node, or a section force at a fraction of an element.
 * Runs of different models get different stiffness revisions, which the
 * evaluator refuses to combine.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extend } from "../../../../mesh-host/src/sections/memberTable";
import { readRun, stations, type Frame } from "../../../../mesh-host/src/sections/results";
import type { LoadCombinationsOptions } from "./loadCombinations";

type Run = ReturnType<typeof readRun>;
export interface RunReference { path: string; frame?: number | "last" }
export interface BeamResponse {
  id: string;
  label?: string;
  node?: number;
  displacement?: "x" | "y" | "z";
  element?: number;
  force?: string;
  /** Place along the element, 0 at its first node and 1 at its second (default 0.5). */
  at?: number;
}
type WithRun = Record<string, unknown> & { run?: RunReference; responses?: unknown };
export interface RunCombinationsOptions extends Omit<LoadCombinationsOptions, "cases" | "directSolves"> {
  cases: unknown[];
  directSolves?: unknown[];
  responses?: BeamResponse[];
}

/** Two runs of one model agree in this: sections, elements, node positions and axes. Loads do not enter. */
function modelRevision(run: Run, frame: Frame): string {
  const members = frame.members.map((m) => [m.element, m.property, m.nodes.map((n) => [n.id, n.x]), m.axis2 ?? null, m.releasedAxes ?? null]);
  return `beam-run-${createHash("sha256").update(JSON.stringify([run.header.form, run.header.sections, members])).digest("hex").slice(0, 12)}`;
}

/** The step of `run` a case asks for: a number from 1, a load case of the run by name, or the last one. */
function frameOf(run: Run, { path, frame = "last" }: RunReference): Frame {
  if (frame === "last") return run.frames[run.frames.length - 1];
  const found = run.frames[frame - 1];
  if (!found) throw new Error(`${path}: step ${frame} does not exist; the run has ${run.frames.length}.`);
  return found;
}

function valueOf(run: Run, frame: Frame, r: BeamResponse, path: string): { id: string; value: number; unit: string; label?: string } {
  const place = `${path}, response "${r.id}"`, out = { id: r.id, ...(r.label ? { label: r.label } : {}) };
  if (r.node !== undefined) {
    const axis = ["x", "y", "z"].indexOf(r.displacement ?? "");
    if (axis < 0 || r.element !== undefined || r.force !== undefined) throw new Error(`${place}: a node takes displacement "x", "y" or "z".`);
    for (const m of frame.members) for (const n of m.nodes) if (n.id === r.node) return { ...out, value: n.u[axis], unit: "m" };
    throw new Error(`${place}: node ${r.node} is not on a beam of this run.`);
  }
  const force = run.labels.indexOf(r.force ?? ""), at = r.at ?? 0.5;
  if (r.element === undefined || force < 0 || r.displacement !== undefined) throw new Error(`${place}: give node and displacement, or element and force (${run.labels.join(", ")}).`);
  if (!(at >= 0 && at <= 1)) throw new Error(`${place}: at must lie between 0 and 1.`);
  const member = frame.members.find((m) => m.element === r.element);
  if (!member) throw new Error(`${place}: element ${r.element} is not a beam of this run.`);
  const value = extend(stations([member]).map((s) => ({ t: s.t, values: s.values })), at)[force];
  return { ...out, value, unit: run.labels[force] === "N" || run.labels[force].startsWith("V") ? "N" : "N·m" };
}

/** Replaces every `run` of the cases and direct solves by the responses read from it. */
export async function resolveBeamRuns(options: RunCombinationsOptions): Promise<LoadCombinationsOptions> {
  const { responses, ...rest } = options ?? {};
  const entries = [options?.cases, options?.directSolves].flatMap((list) => (Array.isArray(list) ? list : [])) as WithRun[];
  if (!entries.some((e) => e?.run !== undefined)) {
    if (responses !== undefined) throw new Error("responses names values to read from a run, but no case has a run.");
    return options as LoadCombinationsOptions;
  }
  if (!Array.isArray(responses) || responses.length < 1) throw new Error("Cases with a run need responses: what to read from each run, for example [{ id: \"roof\", node: 12, displacement: \"y\" }].");
  const runs = new Map<string, Promise<Run>>();
  const open = (path: string): Promise<Run> => {
    let run = runs.get(path);
    if (!run) runs.set(path, run = readFile(path, "utf8").then(readRun).catch((e) => { throw new Error(`${path}: ${e instanceof Error ? e.message : String(e)}`); }));
    return run;
  };
  const resolve = async (entry: WithRun, isCase: boolean): Promise<WithRun> => {
    if (entry?.run === undefined) return entry;
    const { run: reference, ...own } = entry;
    if (own.responses !== undefined) throw new Error("A case takes either a run or typed responses, not both.");
    const run = await open(reference.path), frame = frameOf(run, reference);
    return {
      stiffnessRevision: modelRevision(run, frame),
      // The elements of these runs are linear unless their name says otherwise.
      ...(isCase && run.header.form.startsWith("NonLinear") ? { geometricNonlinearity: true } : {}),
      ...own,
      responses: responses.map((r) => valueOf(run, frame, r, reference.path)),
    };
  };
  return {
    ...rest,
    cases: await Promise.all((options.cases as WithRun[]).map((c) => resolve(c, true))),
    ...(options.directSolves ? { directSolves: await Promise.all((options.directSolves as WithRun[]).map((d) => resolve(d, false))) } : {}),
  } as unknown as LoadCombinationsOptions;
}
