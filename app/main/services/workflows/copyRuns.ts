/** The two searches that solve many copies of a study's case: shrinking a failure and calibrating values. */
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { progress } from "../outputBus";
import { describeCalibration, parseMeasurements, parseParameters, type Measurement, type Parameter } from "./calibrate";
import { calibrateStudy } from "./calibrateRun";
import { describeShrink, shrinkStudy, type ShrinkRunDeps } from "./shrinkRun";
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
      { directory: path.join(root, ".kkss", folder, randomUUID().slice(0, 8)), meshPath: resolveReference(root, study.mesh), caseSettings: study.caseSettings as Study["caseSettings"] & object });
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
