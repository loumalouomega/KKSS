/**
 * Portable queue-plan documents for `kkss --headless study plan` /
 * `study enqueue`. Electron-free so tests import it directly.
 *
 * The interactive flow keeps previews in `WorkflowService.previews` (capped at
 * 25, in-process only). Two headless processes cannot share that map, and
 * re-deriving the plan is not a substitute: `buildQueueTasks` mints fresh
 * `randomUUID()`s for every task and run id, and `planRevision()` hashes those
 * ids, so two builds of the same plan never share a revision (and the run
 * directory moves with it). The document below is the portable equivalent of
 * a preview record: `study plan` prints it and writes nothing, `study enqueue`
 * validates it and persists it verbatim through the same `queue.enqueue` the
 * interactive path uses.
 *
 * Approval works like the interactive two-step confirmation: the document
 * carries its own fingerprint (`planRevision`), and `study enqueue --plan`
 * must name it. A second, independent check binds the document to the source
 * study (`studyRevision`, the same
 * `fingerprint({source, mesh, meshing, caseSettings})` the interactive
 * `enqueuePreview` compares), so drift between plan and enqueue is refused
 * with the same "Study inputs changed after preview" wording.
 */
import { fingerprint } from "../services/workflows/project";
import { planRevision } from "../services/workflows/queue";
import { parseGuards, type RunGuards } from "../services/workflows/runGuards";
import type { Json, Study, Task } from "../services/workflows/contracts";

export interface PlanDocument {
  version: 1;
  kind: "queue-plan";
  studyId: string;
  /** The source study's revision when the plan was built; re-checked at enqueue. */
  studyRevision: string;
  /** Approval fingerprint over tasks (+ studies + host); `--plan` must name it. */
  planRevision: string;
  tasks: Task[];
  /** New studies (sweep rows); persisted only when the preview is enqueued. */
  studies?: Study[];
  summary: string[];
  runCount: number;
  reuseMesh: boolean;
  /** The ssh host solves run on, when one was configured; part of the fingerprint. */
  solvesRunOn?: string;
  readiness?: Record<string, string>;
  reevaluate?: unknown;
  rebuilds?: string;
  expansion?: unknown;
  variants?: unknown;
  nothingToDo?: true;
  nothingToRebuild?: true;
  note?: string;
}

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** The revision `enqueuePreview` binds a preview to: the study's live inputs. */
export function studyRevisionOf(study: Study): string {
  return fingerprint({ source: study.source, mesh: study.mesh, meshing: study.meshing, caseSettings: study.caseSettings, parameters: study.parameters ?? null });
}

/** Approval fingerprint: tasks (+ new studies + host). Tasks already carry ids, so fresh ids mean a fresh fingerprint. */
export function planDocumentFingerprint(tasks: Task[], studies: Study[] | undefined, solvesRunOn?: string): string {
  return fingerprint({
    tasks: planRevision(tasks),
    studies: studies?.length ? fingerprint(studies) : null,
    solvesRunOn: solvesRunOn ?? null,
  });
}

export function buildPlanDocument(args: {
  studyId: string;
  studyRevision: string;
  tasks: Task[];
  studies?: Study[];
  summary: string[];
  runCount: number;
  reuseMesh: boolean;
  solvesRunOn?: string;
  readiness?: Record<string, string>;
  reevaluate?: unknown;
  rebuilds?: string;
  expansion?: unknown;
  variants?: unknown;
  nothingToDo?: true;
  nothingToRebuild?: true;
  note?: string;
}): PlanDocument {
  const { studies, solvesRunOn, ...rest } = args;
  const planRevisionValue = planDocumentFingerprint(args.tasks, studies?.length ? studies : undefined, solvesRunOn);
  return {
    version: 1,
    kind: "queue-plan",
    ...rest,
    ...(studies?.length ? { studies } : {}),
    ...(solvesRunOn ? { solvesRunOn } : {}),
    planRevision: planRevisionValue,
  };
}

/** Shape-checks an untrusted parsed-JSON document; throws naming the problem. */
export function parsePlanDocument(raw: unknown): PlanDocument {
  if (!record(raw)) throw new Error("The plan document is not an object.");
  if (raw.version !== 1 || raw.kind !== "queue-plan") throw new Error("The plan document is not a version-1 queue plan.");
  if (typeof raw.studyId !== "string" || !raw.studyId) throw new Error("The plan document has no studyId.");
  if (typeof raw.studyRevision !== "string" || !raw.studyRevision) throw new Error("The plan document has no studyRevision.");
  if (typeof raw.planRevision !== "string" || !raw.planRevision) throw new Error("The plan document has no planRevision.");
  if (!Array.isArray(raw.tasks)) throw new Error("The plan document has no tasks.");
  if (raw.studies !== undefined && !Array.isArray(raw.studies)) throw new Error("The plan document's studies are not a list.");
  if (!Array.isArray(raw.summary)) throw new Error("The plan document has no summary.");
  if (typeof raw.runCount !== "number" || typeof raw.reuseMesh !== "boolean") throw new Error("The plan document is missing its run count or mesh-reuse flag.");
  if (raw.solvesRunOn !== undefined && typeof raw.solvesRunOn !== "string") throw new Error("The plan document's solvesRunOn is not a host name.");
  return raw as unknown as PlanDocument;
}

/**
 * The enqueue-time checks, mirroring `enqueuePreview`: the document must be
 * self-consistent (its fingerprint covers the tasks, studies and host it was
 * printed with), `--plan` must name that fingerprint, and the source study
 * must not have changed since the plan was built. A `nothingToDo` /
 * `nothingToRebuild` document carries no work and is never enqueued.
 */
export function assertPlanDocumentForEnqueue(doc: PlanDocument, liveStudyRevision: string, expectedPlan: string): void {
  if (doc.nothingToDo || doc.nothingToRebuild)
    throw new Error("This plan document carries no work to enqueue (the study was already current).");
  if (!doc.tasks.length) throw new Error("This plan document carries no tasks to enqueue.");
  const recomputed = planDocumentFingerprint(doc.tasks, doc.studies?.length ? doc.studies : undefined, doc.solvesRunOn);
  if (recomputed !== doc.planRevision)
    throw new Error("The plan document was edited after it was printed; print a fresh plan instead of editing one.");
  if (doc.planRevision !== expectedPlan)
    throw new Error(`The plan fingerprint is ${doc.planRevision}, not ${expectedPlan}; nothing was persisted.`);
  if (doc.studyRevision !== liveStudyRevision)
    throw new Error("Study inputs changed after preview. Build and approve a new concrete plan.");
}

// ---- Sweep files -----------------------------------------------------------------

export type ParsedSweep =
  | { kind: "parameters"; reuseMesh: boolean; onNotConverged?: "hold"; guards?: RunGuards; parameters: { name: string; values: Json[] }[]; mode: "grid" | "paired" }
  | {
      kind: "parameters-sampled";
      reuseMesh: boolean;
      onNotConverged?: "hold";
      guards?: RunGuards;
      sampled: {
        parameters: { name: string; min: number; max: number }[];
        sampling: "latinHypercube" | "sobol";
        count: number;
        seed?: number;
      };
    }
  | { kind: "geometry"; onNotConverged?: "hold"; guards?: RunGuards; variables: { name: string; values: Json[] }[]; mode: "grid" | "paired" };

const PATH = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)*$/;

function sweepMode(raw: unknown): "grid" | "paired" {
  if (raw === undefined) return "grid";
  if (raw === "grid" || raw === "paired") return raw;
  throw new Error('Sweep mode must be "grid" or "paired".');
}

/** The hold-on-not-converged plan policy for a sweep file: absent and "continue" both mean today's behaviour. */
function parseOnNotConverged(raw: unknown): "hold" | undefined {
  if (raw === undefined || raw === "continue") return undefined;
  if (raw === "hold") return "hold";
  throw new Error('A sweep file\'s onNotConverged must be "hold" or "continue".');
}

/**
 * Reads a `--sweep <file>` JSON document. Two shapes, mirroring the preview
 * tools: `{kind: "parameters", reuseMesh?, onNotConverged?, guards?, parameters: [{path, values}] | parameterPath+values | sampled..., mode?}`
 * or `{kind: "geometry", onNotConverged?, guards?, variables: [{name, values}] | variable+values, mode?}`.
 * Row caps (50) are enforced by the expansion itself, which reports its arithmetic.
 */
export function parseSweepFile(raw: unknown): ParsedSweep {
  if (!record(raw)) throw new Error("The sweep file is not an object (expected JSON with kind, parameters or variables).");
  const onNotConverged = parseOnNotConverged(raw.onNotConverged);
  const guards = raw.guards === undefined ? undefined : parseGuards(raw.guards);
  if (raw.kind === "geometry") {
    const mode = sweepMode(raw.mode);
    let variables: { name: string; values: Json[] }[];
    if (Array.isArray(raw.variables)) {
      variables = raw.variables.map((entry) => {
        if (!record(entry) || typeof entry.name !== "string" || !Array.isArray(entry.values))
          throw new Error('Each sweep variable needs a name and a values array.');
        return { name: entry.name, values: entry.values as Json[] };
      });
    } else if (typeof raw.variable === "string" && Array.isArray(raw.values)) {
      variables = [{ name: raw.variable, values: raw.values as Json[] }];
    } else {
      throw new Error('A geometry sweep needs variables: [{name, values}] (or variable + values).');
    }
    if (!variables.length) throw new Error("Provide at least one sweep variable.");
    return { kind: "geometry", variables, mode, ...(onNotConverged ? { onNotConverged } : {}), ...(guards ? { guards } : {}) };
  }
  if (raw.kind === "parameters" || raw.kind === undefined) {
    const reuseMesh = raw.reuseMesh === undefined ? true : raw.reuseMesh;
    if (typeof reuseMesh !== "boolean") throw new Error("A parameter sweep's reuseMesh must be a boolean.");
    if (raw.sampling !== undefined) {
      const sampling = raw.sampling;
      if (sampling !== "latinHypercube" && sampling !== "sobol")
        throw new Error('Sampling must be "latinHypercube" or "sobol".');
      if (raw.mode !== undefined) throw new Error("Give either mode or sampling, not both.");
      if (!Array.isArray(raw.parameters)) throw new Error('Space-filling sampling requires parameters: [{path, min, max}].');
      if (typeof raw.count !== "number" || !Number.isInteger(raw.count))
        throw new Error("Space-filling sampling requires an integer count (1–50).");
      if (raw.seed !== undefined && (typeof raw.seed !== "number" || !Number.isInteger(raw.seed)))
        throw new Error("seed must be an integer.");
      const parameters = raw.parameters.map((entry: unknown) => {
        if (!record(entry) || typeof entry.path !== "string" || typeof entry.min !== "number" || typeof entry.max !== "number")
          throw new Error("Each sampled parameter needs path, min, and max.");
        if (entry.values !== undefined) throw new Error("Sampled parameters take min and max, not values.");
        return { name: entry.path, min: entry.min, max: entry.max };
      });
      return { kind: "parameters-sampled", reuseMesh, sampled: { parameters, sampling, count: raw.count, ...(typeof raw.seed === "number" ? { seed: raw.seed } : {}) }, ...(onNotConverged ? { onNotConverged } : {}), ...(guards ? { guards } : {}) };
    }
    const mode = sweepMode(raw.mode);
    if (raw.parameters !== undefined && (raw.parameterPath !== undefined || raw.values !== undefined))
      throw new Error("Give either parameters or parameterPath + values, not both.");
    let parameters: { name: string; values: Json[] }[];
    if (Array.isArray(raw.parameters)) {
      parameters = raw.parameters.map((entry: unknown) => {
        if (!record(entry) || typeof entry.path !== "string" || !Array.isArray(entry.values))
          throw new Error("Each parameter needs a path and a values array.");
        if (!PATH.test(entry.path)) throw new Error('Parameter path must use dotted object keys.');
        return { name: entry.path, values: entry.values as Json[] };
      });
    } else if (typeof raw.parameterPath === "string" && Array.isArray(raw.values)) {
      if (!PATH.test(raw.parameterPath)) throw new Error('Parameter path must use dotted object keys.');
      parameters = [{ name: raw.parameterPath, values: raw.values as Json[] }];
    } else {
      throw new Error("A parameter sweep needs parameters: [{path, values}] (or parameterPath + values).");
    }
    if (!parameters.length) throw new Error("Provide at least one sweep parameter.");
    return { kind: "parameters", reuseMesh, parameters, mode, ...(onNotConverged ? { onNotConverged } : {}), ...(guards ? { guards } : {}) };
  }
  throw new Error('The sweep file needs kind "parameters" or "geometry".');
}
