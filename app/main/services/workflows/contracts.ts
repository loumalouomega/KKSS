import type { StudyPrediction } from "./prediction";
import type { ShaftInput } from "./shaftCheck";
import type { Refinement } from './refinement';
import type { RecordedResults } from './stability';
import type { StudyParameter } from './studyParameters';
import type { QuantityBinding } from './quantityBindings';
/** Portable workflow contracts. Absolute runtime paths never identify a study. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Reference = { kind: 'project' | 'external'; path: string; revision: string };
export interface Artifact { role: string; reference: Reference; ownerId: string }
import type { FixTarget } from './checklist';
export interface Finding { severity: 'error' | 'warning' | 'unavailable'; message: string; /** `mesh`, `case` or `results`: the `study_open` stage the Home Show action opens. */ target?: string; fix?: FixTarget }
export interface Handoff {
  version: 1; exportId: string; source: Reference; replayRevision: string;
  units: { length: string | null; scale: number }; options: Json; engine: string;
  engineVersion: string; engineVersionSource: string;
  artifacts: Artifact[]; groups: { name: string; id: string; dimension: number; count: number }[];
  boundaryCoverage: {
    state: 'unavailable' | 'checked'; reason: string;
    emptyParts?: string[]; unresolvedParts?: string[];
    unassignedSurfaceCount?: number; unassignedSurfaceTags?: number[];
    overlaps?: { dim: number; entityTag: number; groups: string[] }[];
  };
  findings: Finding[];
}
/** One CAD Part's simulation intent as carried by the handoff manifest:
 *  a picked material (name + density snapshot, g/cm³), a boundary role and
 *  an optional local-axes name. Suggestions only — applying one is a user
 *  action in the mesh sidebar or an approved case-setting tool. */
export interface IntentPart {
  name: string;
  /** Stable CAD Part id (cad 4.3.0 Part rename/delete contract), when the manifest carries one. */
  id?: string;
  /** Previous names of this same Part id, accumulated across re-exports so a later report can tell a rename from a delete+add. */
  formerNames?: string[];
  material?: { name: string; density?: number; projectId?: string };
  role?: string;
  axes?: string;
  /** The condition the CAD source file states for this Part (a FreeCAD support or load), and its analysis when the file holds several. */
  condition?: { kind: string; analysis?: string };
}
/** The intent block stored with a study, revision-bound like the mesh it
 *  came from: `manifest` is the handoff file the parts were read from, so a
 *  later CAD export that changes a Part's role/material stales the case. */
export interface SimulationIntent {
  manifest?: Reference;
  parts: IntentPart[];
  /** Part names deleted between two manifests (id-backed when ids were present), kept so lost references can be reported as orphans rather than rename guesses. */
  deletedParts?: Array<{ id?: string; name: string }>;
}
export interface Quantity {
  field: string; kind: 'Nodal' | 'Elemental' | 'Conditional'; component: string;
  region: string; time: number; reduction: string; unit: string;
  value: number | null; runId: string; source: Reference;
}
/** One figure in a study's saved report definition (reportFigures.ts):
 *  a mesh result rendered through `mesh__view_render`, or the CAD model
 *  through `cad__render_snapshot`. `field`/`component` name the intended
 *  field for the caption; the saved view itself decides what is drawn. */
export interface ReportFigureDef {
  label?: string;
  source: "mesh" | "cad";
  /** mesh: named view template. */
  template?: string;
  /** mesh: series frame, 0-based (default: last). */
  frame?: number;
  field?: string;
  component?: string;
  /** cad: named view passed as `{kind: "named", name}` (e.g. iso, top). */
  view?: string;
}

export interface StudyReportDefinition {
  figures?: ReportFigureDef[];
}

export interface SavedFormula { name: string; formula: string; units: Record<string, string>; constants: Record<string, string> }
/** One term of a conservation balance (verdicts.ts). A quantity term selects
 *  a saved scalar quantity; a setting term reads a numeric dotted
 *  `caseSettings` path from the run. `sign` is the explicit convention (+1
 *  adds, -1 subtracts) and `coefficient` is an optional unit/factor scale. */
export interface ConservationTerm {
  label: string;
  sign: 1 | -1;
  coefficient?: number;
  origin?: string;
  source:
    | { kind: 'quantity'; field: string; component: string; region?: string; unit?: string }
    | { kind: 'setting'; path: string; unit?: string };
}

/** One user-entered limit for the review's Verdicts block (verdicts.ts).
 *  `max`/`min` compare a limit against the extreme matching saved quantity;
 *  `band` asks whether any matching quantity falls inside [low, high];
 *  `balance` compares the extreme of the main selector with the latest match
 *  of the `other*` selector; `conservation` (roadmap item *Conservation and
 *  physical checks*) sums signed terms (saved quantities and numeric case
 *  settings) against a tolerance, with an explicit sign convention and a
 *  chosen reference normalization. `margin` is the fraction of the limit (or
 *  of the band width) that counts as the amber zone. */
export interface StudyLimit {
  label: string;
  kind: 'max' | 'min' | 'band' | 'balance' | 'conservation';
  field?: string; component?: string;
  region?: string; unit?: string;
  limit?: number;
  low?: number; high?: number;
  margin?: number;
  otherField?: string; otherComponent?: string; otherRegion?: string; otherUnit?: string;
  tolerancePercent?: number;
  /** Conservation terms; the balance residual is sum(sign * coefficient * value). */
  terms?: ConservationTerm[];
  /** How the imbalance is normalized: max |term contribution| (default),
   *  sum of |term contributions|, or a fixed positive reference. */
  normalization?: 'maxAbsTerm' | 'sumAbsTerms' | 'fixed';
  /** Fixed normalization reference (same unit as the terms); required when
   *  normalization is 'fixed'. */
  reference?: number;
  /** Absolute reference scale at or below which relative imbalance is not
   *  divided by; default 1e-12. */
  nearZeroReference?: number;
  /** Optional absolute residual tolerance used when the reference is near zero. */
  absoluteTolerance?: number;
  /** Human-readable convention for the signs (e.g. "positive is out of the domain"). */
  signConvention?: string;
}
export interface Evidence {
  version: 1; runId: string; findings: Finding[];
  mesh: { nodes?: number; elements?: number; conditions?: number; quality?: Json };
  preparation?: {
    state: 'complete' | 'partial' | 'unavailable'; settingsRevision: string;
    files: { role: string; reference: Reference; state: 'current' | 'missing' | 'changed' }[];
    report?: Json;
    reportUnavailableReason?: string;
  };
  convergence: { adapter: string; state: 'converged' | 'diverged' | 'unavailable'; samples: {
    iteration: number; time?: number; converged: boolean | null; solverStepResult?: boolean | null;
    analysisType?: string; residual?: number; convergenceRatio?: number; nonlinearIteration?: number;
    criterion?: string; criterionParameters?: Json;
    residualDefinition?: string; residualUnavailableReason?: string; runtime?: Json;
  }[] };
  quantities: Quantity[];
  /** Load factors of a buckling run, or the frequencies of a loaded part, from the run's own result files. */
  stability?: RecordedResults['stability'];
  /** Modes, force on the ground and peak movements of an earthquake run. */
  earthquake?: RecordedResults['earthquake'];
  /** Charges, capacitances, energy and the largest field of an electrostatic run. */
  electrostatics?: RecordedResults['electrostatics'];
  /** Currents, resistance, heat and the highest temperature of a run with resistive heating. */
  jouleHeating?: RecordedResults['jouleHeating'];
  /** Contact force, movement and impulse of a structure hit by particles. */
  particleContact?: RecordedResults['particleContact'];
  /** Which nodes still touch each floor of a support that only pushes, and the force there. */
  restsOn?: RecordedResults['restsOn'];
  /** The energies of a dynamic run at every step. */
  energy?: RecordedResults['energy'];
  /** Stress intensity along the front of the study's crack. */
  crack?: import('./crackedPart').CrackResult;
  /** A region around a stress peak against the run of the whole part it was cut from. */
  zoom?: import('./hotSpotZoom').ZoomResult;
}
export type TaskState = 'waiting' | 'held' | 'dispatching' | 'running' | 'uncertain' | 'succeeded' | 'failed' | 'cancelled' | 'blocked';
export interface Resources { requestedThreads: number; effectiveThreads?: number; /** Measured peak resident set of the solver's whole process tree on a local run; remote, Docker and scheduler runs record it as unavailable instead. */ peakRssBytes?: number }
export interface Receipt { resources?: Resources; outputFindings?: string[]; /** Structured producer facts that do not belong in artifacts (an adapt task's element counts and source-result hash). */ detail?: Json; version: 1; requestId: string; ownerId: string; jobId?: string; state: TaskState; artifacts: Artifact[]; message?: string; startedAt?: number; finishedAt?: number; /** Set when a run guard stopped the run; dependents hold instead of blocking. */ guard?: { kind: 'wallClock' | 'divergence' | 'plateau'; detail: string } }
/** How a run's mesh was produced: adaptation of the predecessor run's result. */
export interface AdaptationProvenance {
  studyId: string; runId: string; taskId: string;
  variable: string; mode: 'error' | 'hessian'; hMin: number; hMax: number;
  targetElements?: number; maxElements?: number;
  sourceResultHash?: string;
  elementCounts?: { before: number; after: number; target?: number };
}
export interface Run {
  resources?: Resources;
  outputFindings?: string[];
  /** Comparisons with results other programs produced (referenceCompare.ts). */
  references?: import('./referenceCompare').ReferenceComparison[];
  refinement?: Refinement;
  /** Set on a run whose solve continued from another run's restart files (roadmap item: continue a stopped run). */
  restartedFrom?: { runId: string; label: number | "latest" };
  /** Key of the computer that solved it (local solves only) and the mesh's element count, for run-time estimates. */
  machine?: string;
  meshElements?: number;
  /** Set when this run's mesh came from an adaptive-refinement cycle. */
  adaptedFrom?: AdaptationProvenance;
  id: string; studyId: string; sourceRevision: string; meshRevision: string;
  settings: Json; directory: string; state: TaskState; artifacts: Artifact[];
  receipt?: Receipt; evidence?: Evidence; startedAt?: number; finishedAt?: number;
}
export interface Study {
  id: string; name: string; source: Reference; meshing: Json; mesh?: Reference;
  meshSourceRevision?: string; meshOptionsRevision?: string; caseSettings: Json;
  caseMeshRevision?: string; runs: Run[]; parentId?: string; handoff?: Handoff;
  /** CAD simulation intent (Part materials/roles) from the handoff manifest
   *  of the attached mesh. Fingerprinted like the mesh/source revisions:
   *  changing it stales previews, and a drift against the on-disk manifest
   *  stales the case with the Part named. */
  intent?: SimulationIntent;
  /** Named study parameters bound to CAD variables and case-setting paths. */
  parameters?: StudyParameter[];
  /** Scalar case-setting paths bound to another study's saved quantity. */
  quantityBindings?: QuantityBinding[];
  /** Formulas over result fields, evaluated again on later runs. */
  formulas?: SavedFormula[];
  /** User-typed model assumptions shown in every run review beside the
   *  derived ones (workflows/assumptions.ts). Not fingerprinted: they do not
   *  change any solve, so recording one never stales a run. */
  assumptions?: string[];
  /** User-entered engineering limits assessed against a run's saved
   *  quantities in its review (workflows/verdicts.ts). Not fingerprinted,
   *  like assumptions: a limit judges a result, it never changes one. */
  limits?: StudyLimit[];
  /** What the user (or the assistant, marked so) expected before the run
   *  (workflows/prediction.ts). Not fingerprinted: it judges nothing. */
  prediction?: StudyPrediction;
  /** The stepped shaft this study models, shown in beam theory beside each run (shaftCheck.ts). */
  shaft?: ShaftInput;
  /** The crack its mesh holds, read at every review (crackedPart.ts). Not fingerprinted: it changes no solve. */
  crack?: import('./crackedPart').StudyCrack;
  /** The region of another study's part this one looks at, compared at every review (hotSpotZoom.ts). Not fingerprinted: it changes no solve. */
  zoom?: import('./hotSpotZoom').StudyZoom;
  /** The steady run a transient study was started from (transientStart.ts). */
  startsFrom?: { studyId: string; runId: string; result: Reference };
  /** Sweep rows of this study the user switched off before queuing, by name. */
  leftOutRows?: string[];
  /** An uncertainty study shown in run reports while the inputs are unchanged (studyUncertainty.ts). */
  uncertainty?: { input: Json; studyFingerprint: string };
  /** Saved report definition (roadmap item 22d): the figures exports render
   *  when asked (`workflows/reportFigures.ts`). Not fingerprinted either:
   *  a definition describes presentation of a result, never its inputs. */
  reportDefinition?: StudyReportDefinition;
  /** Set on a geometry-sweep row: the model it was copied from and the variable it overrides. */
  geometry?: { baseSource: Reference; variables: Record<string, string> };
}
export interface Task {
  resources?: { threads: number; verified: boolean };
  id: string; studyId: string; runId: string; kind: 'geometry' | 'mesh' | 'adapt' | 'generate' | 'solve';
  dependencies: string[]; args: { [key: string]: Json }; inputRevision: string;
  requiredArtifacts: string[]; state: TaskState; receipt?: Receipt; error?: string;
  /** The mesh this task made was attached to its study. That happens once, so a later mesh stays attached. */
  attached?: true;
}
export interface Project {
  version: 1; id: string; revision: number; activeStudyId?: string; activeRunId?: string;
  studies: Study[]; queue: { paused: boolean; tasks: Task[]; dispatchScope?: string[] };
}
