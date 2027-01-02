/** The two searches that solve many copies of a study's case: shrinking a failure and calibrating values. */
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { progress } from "../outputBus";
import { describeCalibration, parseMeasurements, parseParameters, type Measurement, type Parameter } from "./calibrate";
import { calibrateStudy } from "./calibrateRun";
import { parseReadings, type Reading } from "./assimilate";
import { assimilate } from "./assimilateRun";
import type { AppTool } from "../chat/appTools";
import { describeShrink, shrinkStudy, type ShrinkRunDeps } from "./shrinkRun";
import { withFullSourcePaths } from "./fieldSources";
import { readiness, resolveReference } from "./project";
import type { Study } from "./contracts";

export interface CopyRunHost {
  root: string;
  study: Study;
  call: ShrinkRunDeps["call"];
  environment: { python: string; env: NodeJS.ProcessEnv; extraEnv?: Record<string, string> };
}

const limit = (value: unknown, fallback: number, low: number, high: number) => Math.min(high, Math.max(low, Math.floor(Number(value) || fallback)));

async function onCopies<T>(host: CopyRunHost, label: string, folder: string, work: (deps: ShrinkRunDeps, input: { directory: string; meshPath: string; caseSettings: Study["caseSettings"] & object }) => Promise<T>): Promise<T> {
  const { study, root, environment } = host;
  if (study.caseSettings === null) throw new Error("This study has no case settings.");
  if (!study.mesh || path.extname(study.mesh.path).toLowerCase() !== ".mdpa" || (await readiness(root, study)).mesh !== "ready") throw new Error("The study needs a current MDPA mesh.");
  let stopped = false;
  const item = progress.begin({ source: "kratos", label, cancel: () => { stopped = true; } });
  try {
    return await work({ call: host.call, python: environment.python, env: { ...environment.env, ...environment.extraEnv }, stopped: () => stopped, progress: text => progress.update(item, { label: `${label}: ${text}` }) },
      { directory: path.join(root, ".kkss", folder, randomUUID().slice(0, 8)), meshPath: resolveReference(root, study.mesh), caseSettings: withFullSourcePaths(root, study.caseSettings) as Study["caseSettings"] & object });
  } finally { progress.finish(item, stopped ? "cancelled" : "done"); }
}

export async function shrinkFailure(host: CopyRunHost, args: Record<string, unknown>): Promise<unknown> {
  const outcome = await onCopies(host, `Shrinking "${host.study.name}"`, "shrink", (deps, input) =>
    shrinkStudy(deps, { ...input, maxRuns: limit(args.maxRuns, 60, 3, 200), secondsPerRun: limit(args.secondsPerRun, 120, 10, 3600) }));
  return { studyId: host.study.id, ...outcome, shrink: true, summary: describeShrink(outcome) };
}

export async function calibrateValues(host: CopyRunHost, args: Record<string, unknown>): Promise<unknown> {
  // Home sends the two lists as text, the assistant as arrays.
  const parameters = typeof args.parameters === "string" ? parseParameters(args.parameters) : args.parameters as Parameter[];
  const measurements = typeof args.measurements === "string" ? parseMeasurements(args.measurements) : args.measurements as Measurement[];
  if (!Array.isArray(parameters) || !Array.isArray(measurements)) throw new Error("Give the values to find and the measurements.");
  const outcome = await onCopies(host, `Calibrating "${host.study.name}"`, "calibrate", (deps, input) =>
    calibrateStudy(deps, { ...input, parameters, measurements, maxRuns: limit(args.maxRuns, 15, 3, 100), secondsPerRun: limit(args.secondsPerRun, 300, 10, 3600) }));
  return { studyId: host.study.id, ...outcome, calibration: true, summary: describeCalibration(outcome) };
}

export async function correctWithMeasurements(host: CopyRunHost, args: Record<string, unknown>, open: (file: string) => Promise<void>): Promise<unknown> {
  const readings = typeof args.readings === "string" ? parseReadings(args.readings) : args.readings as Reading[];
  if (!Array.isArray(readings)) throw new Error("Give the readings.");
  const given = (v: unknown) => v === undefined || v === "" ? undefined : Number(v);
  const file = path.join(host.root, ".kkss", "estimates", `${host.study.id}-temperature.vtk`);
  const { corrected: _c, uncorrected: _u, spread: _s, ...outcome } = await onCopies(host, `Correcting "${host.study.name}"`, "assimilate", (deps, input) =>
    assimilate(deps, { ...input, readings, initial: Number(args.initial), spread: Number(args.spread), noise: Number(args.noise), members: limit(args.members, 10, 4, 40), seed: limit(args.seed, 1, 1, 1e9), secondsPerRun: limit(args.secondsPerRun, 300, 10, 3600), min: given(args.min), max: given(args.max) }, file));
  await open(file);
  const show = (v: number) => v.toPrecision(3);
  return {
    studyId: host.study.id, ...outcome, assimilation: true,
    summary: [`Estimated temperature at time ${outcome.time}, from ${readings.length} readings and ${outcome.runs} solver runs. This is an estimate, not a simulation result; the study is unchanged.`,
      ...outcome.windows.map(w => `Time ${w.time}: readings minus model ${show(w.meanMisfit)} before the correction, ${show(w.misfitAfter)} after.`),
      ...(outcome.stopped ? [outcome.stopped] : []), ...(outcome.bias ? [outcome.bias] : []),
      "Fields in the opened file: TEMPERATURE_estimate, TEMPERATURE_uncorrected and TEMPERATURE_spread (how much the members still differ)."].join("\n"),
  };
}

export function assimilationTools(host: (args: Record<string, unknown>) => Promise<CopyRunHost>, open: (file: string) => Promise<void>): AppTool[] {
  const str = { type: "string" }, number = { type: "number" };
  return [{
    name: "app__study_assimilate",
    description: "Estimate the temperature of a transient heat study from measurements, with an ensemble Kalman filter: runs `members` solver copies between measurement times (members × (times + 1) runs) and corrects them with the readings. initial and spread describe the uncertain starting temperature, noise the standard deviation of a reading. min/max stop the run if the corrected field leaves them. The output is a labelled estimate; the study and its results are not changed.",
    inputSchema: { type: "object", additionalProperties: false, required: ["studyId", "readings", "initial", "spread", "noise"], properties: {
      studyId: str, readings: { type: "array", items: { type: "object", additionalProperties: false, required: ["time", "x", "y", "z", "value"], properties: { time: number, x: number, y: number, z: number, value: number } } },
      initial: number, spread: number, noise: number, members: { type: "integer" }, seed: { type: "integer" }, secondsPerRun: number, min: number, max: number,
    } },
    invoke: async args => correctWithMeasurements(await host(args), args, open),
  }];
}
