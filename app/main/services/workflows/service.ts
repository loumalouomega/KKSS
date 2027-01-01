import { validateRefinement, type Refinement } from './refinement';
import { discoverOutputs, resultCompanions } from '../../../../mesh-host/src/problemtype/outputDiscovery';
import { listRestartLabels } from '../../../../mesh-host/src/problemtype/restartFile';
import { supportsRestart } from '../../../../mesh-host/src/problemtype/restart';
import { availableParallelism, homedir } from 'node:os';
import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import { constants as fsConstants } from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { writeFileAtomic } from '../atomicWrite';
import { buildChecklist, type ChecklistStep } from './checklist';
import { nextIterate, type SeekSpec, type Iterate } from './goalSeek';
import { collectRights, rightsReport } from './rights';
import { buildArchive, collectProjectReferences, packagedProject, planUnpack, readZip, unresolvedExternal, safeRelative, referencesForRole } from './projectArchive';
import type { AppTool } from '../chat/appTools';
import { checkEnvironment, checkRemoteEnvironment, resolveThreads, type EnvironmentReport } from './environment';
import { openSample, contourSchema, type FrameDeps } from './sampleOpen';
import { ProjectStore, staleQuantities, fileRevision, fingerprint, readiness, reference, resolveReference, duplicateStudy, previewVariants, studyInputFingerprint, checklistForStudy, intentFromManifest, readAdjacentIntent } from './project';
import { listMaterials, presetArchiveFiles, DEFAULT_MATERIAL_LIBRARY_PATHS } from './materialsList';
import type { AdaptationProvenance, Evidence, Handoff, IntentPart, Json, Project, Quantity, Run, Study } from './contracts';
import type { KratosRuntime } from '../chat/kratosRuntime';
import { ExecutionQueue, planRevision, unattachedMeshes } from './queue';
import type { Runner } from './queue';
import { RemoteRunner, type RemoteSolveSpec } from './remoteRunner';
import { SchedulerRunner, type SchedulerConfig } from './schedulerRunner';
import { MpiRunner, runLocalSh, type MpiSolveSpec } from './mpiRunner';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mpiPlanArgs, mpiResources, type MpiLauncher } from './mpiReceipt';
import { capUtf8Tail, MAX_RUN_OUTPUT_BYTES, parseConvergenceHistory, liveSamples, monitorSeries, parsePsTree, parseWindowsProcessTree, PS_TREE_COMMAND, WIN_TREE_SCRIPT, type LiveConvergenceSummary, type LiveProcessResources, type TaskRunOutput } from './runOutputCore';
import {
  budgetRefusal,
  budgetSummary,
  budgetWarning,
  countFrames,
  estimateDisk,
  formatRssBytes,
  frameBytesFromMesh,
  frameBytesFromRun,
  mergePeakResources,
  type DiskEstimate,
} from './runBudgets';
import { parseRemoteTailOutput, readReceiptCommand, remoteTailCommand } from '../cloud/providerCore/sshCore';
import type { SshRunner } from '../cloud/providers/ssh';
import type { Receipt, Task, TaskState } from './contracts';
import { BUILTIN_PROBLEMTYPES } from '../../../../mesh-host/src/problemtype/builtins';
import { defaultCaseState } from '../../../../mesh-host/src/problemtype/api';
import { parseCaseJson, caseFilePath, runFilePath } from '../../../../mesh-host/src/problemtype/caseFile';
import { parseRunJson, reconcileStatus } from '../../../../mesh-host/src/problemtype/runFile';
import { isPidAlive } from '../../../../mesh-host/src/problemtype/runProcess';
import { latestResultFile } from '../../../../mesh-host/src/problemtype/runCore';
import { meshStem } from '../../../../mesh-host/src/parser/meshFormats';
import { PREPARATION_FILE, parsePreparationReport } from '../../../../mesh-host/src/problemtype/preparation';
import { compareRuns } from '../../../../mesh-host/src/problemtype/runCompare';
import { CONVERGENCE_ADAPTERS } from '../../../../mesh-host/src/problemtype/mainKratosTemplate';
import { renderRunComparisonMarkdown } from '../../../../mesh-host/src/problemtype/runComparisonReport';
import { makeReview, monitorVerdict, readRunMonitor, type StructuralMonitor, reviewHtml, summarizeRunReview } from './review';
import { mdpaCountsStreaming, readMdpaRegions } from './meshCounts';
import { DivergenceMonitor } from './divergenceMonitor';
import { parseGuards, plateauFired, PLATEAU_EVAL_MIN_MS, wallClockFired, type RunGuards } from './runGuards';
import { compareVariants, comparisonHtml } from './comparison';
import { GEOMETRY_ROW_CAP, geometryDestination, overrideVariable, sidecarCandidates, variableExpressions, addSweepRanges } from './geometrySweep';
import { parameterTables } from './parameterTable';
import { computeSensitivity, type SensitivityResult } from './sensitivity';
import { computeResponseSurface, type ResponseSurfaceResult } from './responseSurface';
import { expandSampledSweep, expandSweep, parseSweepMode, parseSweepSampling, type SweepBoundParameter, type SweepMode, type SweepSampling } from './sweepExpansion';
import { renameRegions } from "./renameRegions";
import { carryOverReport, collectReferences, collectAuxiliaryReferences, listHandoffManifestRegions, listMeshInfoRegions, type CarryOverReport, type RegionReference } from './regionReferences';
import { appliedForce, appliedHeat, balance } from './loadBalance';
import { applyChange, breakdown, latestValue, settingChanges } from './differenceBreakdown';
import { studyMap } from './studyMap';
import { SETTING_PATH, settingSlot } from './settingPath';
import { meshChange, type MeshChange, type MeshLevel } from './meshChange';
import { rebuildField } from './fieldRebuild';
import { writeVtkLegacyTs } from '../../../../mesh-host/src/parser/writers/vtkLegacyWriter';
import { placeSensors } from './sensorPlacement';
import { groupRuns, writeSensorMarks } from './sensorMarks'; import { loadHighlightTools } from './loadHighlight'; import { formulaTools } from './formulaQuantity';
import { compareScaleTools, type CompareDeps } from './compareScale';
import { parseVtkFile } from '../../../../mesh-host/src/parser/vtkLegacyParser';
import { crackTools, readCrack } from './crackedPart';
import { readZoom, zoomTools } from './hotSpotZoom'; import { sourcePath, withFullSourcePaths } from './fieldSources';
import { checkShaft, type ShaftInput } from './shaftCheck';
import { buildBundle } from './verificationBundle';
import { compareCopy, copyMdpa, copySettings, type Copy } from './turnedCopy';
import { CHECKED_TUTORIALS, guessTutorial, tutorialProgress } from './tutorialProgress';
import { TUTORIALS } from './tutorialSpecs';
import { parseMdpaGeometry, preflightLines } from './preflight';
import { brokenRowMesh, readPreflightMesh } from './preflightMesh';
import { compareDoubled, doubleLoads, isDoubledCopy } from './knownEffect';
import { studyMissedCopies, studyPlantedMistakes, studyPreflight, studyRegionSummary } from './preflightMesh';
import { noticedByReview } from './plantedMistakes';
import { flowChange, settledNote, startFields, startsInMesh, transientFromSteady } from './transientStart'; import { attachStartingMesh } from './transientMesh';
import { assimilationTools, calibrateValues, shrinkFailure, type CopyRunHost } from './copyRuns';
import { progress } from '../outputBus';
import { compareWithReference, describeReference, type ReferenceComparison } from './referenceCompare';
import { recordUncertainty } from './studyUncertainty';
import { judgeProbeGroup, probeRows } from './longStudyProbe';
import { noteLeftOut, recordLeftOut, withoutRows } from './sweepRows';
import { elementCount, planAdvice, preflightRows, rowEstimatesFor, withPreflight } from './planAdvice';
import { machineKey } from './machineKey';
import { diagnoseRun, withEvidence } from './solverDiagnosis';
import { readRecordedResults, RECORDED_RESULTS, recordedResultRole } from './stability';
import { carryIntentIdentities, intentHistoryEvents, parseIntentManifest } from './simulationIntent';
import { parsePartsFile } from '../../../../cad/src/partsSidecar';
import { assertPlanDocumentForEnqueue, buildPlanDocument, parsePlanDocument, studyRevisionOf, type ParsedSweep, type PlanDocument } from '../../headless/studyPlanCore';
import { buildStudyJournal, expectedPlanKinds, parseStudyJournal, type JournalStep, type JournalStepReport, type StudyJournal } from './studyJournal';
import { CAD_SIDECAR, CAD_SIDECAR_SUFFIXES } from '../sidecarSuffixes';
import {
  cadVariableNamesFromSidecar,
  parametersFingerprint,
  parseStudyParameters,
  previewParameters,
  resolveParameterValues,
  studyBindsCadVariables,
  type ParameterDocs,
  type StudyParameter,
} from './studyParameters';
import {
  applyStudyTemplate,
  extractStudyTemplate,
  listTemplateFiles,
  saveTemplateFile,
  type StudyTemplate,
} from './templates';
import {
  createStudySnapshot,
  listStudySnapshots,
  loadSnapshotPayload,
  previewSnapshotDiff,
} from './snapshots';
import {
  bindingStaleness,
  detectBindingCycle,
  resolveQuantityBinding,
  validateNumericSettingsPath,
  type QuantityBinding,
} from './quantityBindings';
import { deriveModelAssumptions, sanitizeUserAssumptions } from './assumptions';
import { sanitizeStudyLimits } from './verdicts';
import { parsePrediction, writePrediction, type PredictionAuthor } from './prediction';
import { figureCaption, sanitizeReportDefinition, type RenderedFigure } from './reportFigures';
import { filterPresentationCommands } from '../viewCommands';
import { buildProjectTree, PROJECT_TREE_SKIP_DIRS, PROJECT_TREE_MAX_FILES } from '../projectTreeCore';
import { modeForFile } from '../../router';
import { modelFormChoices, valueAtPath } from './modelForm';
export interface WorkflowDeps extends FrameDeps, CompareDeps {
  root(): string | undefined;
  activeMesh(): string | undefined;
  runtime: Pick<KratosRuntime, 'discover'>;
  environment(): { threads?: number; mpiRanks?: number; python: string; env: NodeJS.ProcessEnv; bundledPython?: string; installPath?: string; extraEnv?: Record<string, string> };
  open(file: string): Promise<void>;
  /** Capture the focused CAD/mesh view (`app__view_snapshot`, roadmap item
   *  32). Absent (headless, tests) the tool says so instead of guessing. */
  captureView?(): Promise<{ data: string; mimeType: string; mode: "cad" | "mesh"; file?: string }>;
  /** The focused viewer's embedder command catalogue, unfiltered
   *  (`app__view_commands`/`app__view_command`, roadmap item 33); the
   *  presentation filter is services/viewCommands.ts, applied in the tools. */
  viewCatalogue?(): Promise<{ mode: "cad" | "mesh"; entries: import("../viewCommands").ViewCommandEntry[] }>;
  invokeViewCommand?(id: string, args?: Record<string, unknown>): Promise<{ ok?: boolean; reason?: string; sent?: boolean }>;
  /** Render an export's HTML to PDF bytes (`format: "pdf"` on the review and
   *  comparison exports, roadmap item 22). Absent (headless, tests without a
   *  window), a pdf request is refused with the reason. */
  printHtmlToPdf?(html: string): Promise<Uint8Array>;
  changed(): void;
  templatesDir?(): string;
  callMcpTool?(name: string, args: Record<string, unknown>): Promise<{ isError?: boolean; structuredContent?: unknown; content?: { type?: string; text?: string }[] }>;
  toolReady?(key: 'cad' | 'mesh'): boolean;
  prepareQueue?(): Promise<void>;
  /** Material library folders (`kratos.materials.extraPaths`, effective
   *  value incl. the registry default) for `app__materials_list` and archive
   *  carriage. Absent (headless/tests) the mesh default folder is used. */
  materialLibraryPaths?(): string[];
  /** The merged Runs surface rows (queue + mesh owners), for app__runs_list. */
  mergedRuns?(): Promise<import('../jobsMergeCore').MergedRun[]>;
  /** Set while `remote.kratosHost` is configured: solves then run on that host over ssh. */
  remote?(): { host: string; ssh: SshRunner } | undefined;
  /** Scheduler submission settings (Settings ▸ Remote): when a kind is chosen
   *  and the host probes it, remote solves go through sbatch/qsub instead of
   *  a direct nohup launch (roadmap item *Scheduler submission on the ssh host*). */
  scheduler?(): SchedulerConfig | undefined;
}
interface QueuePreview { projectRevision: number; studyRevision: string; studyId: string; tasks: Task[]; summary: string[]; studies?: Study[] }
const text = (args: Record<string, unknown>, key: string): string => {
  if (typeof args[key] !== 'string' || !args[key].trim()) throw new Error(`${key} is required.`);
  return args[key];
};
/** The hold-on-not-converged plan policy: absent and "continue" both mean today's behaviour. */
const onNotConvergedPolicy = (args: Record<string, unknown>): 'hold' | undefined => {
  if (args.onNotConverged === undefined || args.onNotConverged === 'continue') return undefined;
  if (args.onNotConverged === 'hold') return 'hold';
  throw new Error(`onNotConverged must be "hold" or "continue", not ${JSON.stringify(args.onNotConverged)}.`);
};
/** Tool-schema fragment for the policy; the fingerprint binds it like the thread count. */
const onNotConvergedSchema = { enum: ['hold', 'continue'] };
/** Tool-schema fragment for run guards; frozen into solve args, so the fingerprint binds it like the thread count. */
const guardsSchema = {
  type: 'object',
  properties: {
    wallClockSeconds: { type: 'number' },
    divergence: { type: 'object', properties: { factor: { type: 'number' }, windowSteps: { type: 'integer' } }, required: ['factor', 'windowSteps'], additionalProperties: false },
    plateau: { type: 'object', properties: { tolerance: { type: 'number' }, windowFrames: { type: 'integer' } }, required: ['tolerance', 'windowFrames'], additionalProperties: false },
  },
  additionalProperties: false,
};
/** Frozen quantity-tolerance stop for adaptive cycles: evaluate this scalar
 *  on each cycle's result and stop when it changes by less than `tolerance`
 *  (absolute) or `relativeTolerance` (fraction of the previous value). */
interface AdaptiveStopSpec {
  field: string; kind: 'Nodal' | 'Elemental' | 'Conditional'; component: string;
  region: string; reduction: string; unit: string;
  time?: number; timeStep?: number;
  tolerance?: number; relativeTolerance?: number;
}
const ADAPT_STOP_REDUCTIONS = ['min', 'max', 'minAbs', 'maxAbs', 'mean', 'std', 'median', 'sum', 'count', 'q1', 'q3', 'iqr'];
const ADAPT_STOP_COMPONENTS = ['scalar', 'x', 'y', 'z', 'magnitude'];
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
class WorkflowToolError extends Error { constructor(message: string, readonly uncertain: boolean) { super(message); } }
const relativeOutput = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || !value || path.isAbsolute(value) || value.split(/[\\/]/).includes('..')) throw new Error(`${what} must be a safe project-relative path.`);
  return value;
};
const appReceiptState = (value: unknown): TaskState => {
  if (value === 'succeeded' || value === 'failed' || value === 'cancelled' || value === 'running' || value === 'dispatching' || value === 'uncertain') return value;
  return 'uncertain';
};
function changedJsonPaths(before: unknown, after: unknown, prefix = ''): string[] {
  if (fingerprint(before) === fingerprint(after)) return [];
  if (object(before) && object(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    return keys.flatMap(key => changedJsonPaths(before[key], after[key], prefix ? `${prefix}.${key}` : key));
  }
  return [prefix || '(root)'];
}
/** What a queue preview freezes about the runtime; `mpiRanks` joins only when set, so threaded plans keep their revision. */
const runtimeFingerprint = (e: { python: string; installPath?: string; extraEnv?: Record<string, string>; threads?: number; mpiRanks?: number }): string =>
  fingerprint({ python: e.python, installPath: e.installPath ?? '', extraEnv: e.extraEnv ?? {}, threads: e.threads ?? 0, ...(e.mpiRanks ? { mpiRanks: e.mpiRanks } : {}) });
/** The predecessor a case state's `restart.from` names, when it points at a
 *  queue run's solve directory (the shape a continue plan writes). */
const restartOrigin = (caseState: Json): { runId: string; label: number | "latest" } | undefined => {
  const restart = object(caseState) ? (caseState as Record<string, unknown>).restart : undefined;
  const from = object(restart) ? restart.from : undefined;
  if (!object(from) || typeof from.runDirectory !== 'string') return undefined;
  if (typeof from.label !== 'number' && from.label !== undefined) return undefined;
  const match = /^\.\.\/\.\.\/([^/]+)\/solve$/.exec(from.runDirectory);
  // No label: the generator resolves the predecessor's latest restart file at
  // generation time (warm-start sweep rows chain exactly this way).
  return match ? { runId: match[1], label: from.label ?? 'latest' } : undefined;
};
const guardSummary = (guards: unknown): string => {
  if (!guards || typeof guards !== 'object' || Array.isArray(guards)) return '';
  const parts: string[] = [];
  const g = guards as Record<string, unknown>;
  if (typeof g.wallClockSeconds === 'number') parts.push(`wall clock ${g.wallClockSeconds}s`);
  const divergence = g.divergence as { factor?: unknown; windowSteps?: unknown } | undefined;
  if (divergence && typeof divergence.factor === 'number' && typeof divergence.windowSteps === 'number')
    parts.push(`divergence ×${divergence.factor}/${divergence.windowSteps} steps`);
  const plateau = g.plateau as { tolerance?: unknown; windowFrames?: unknown } | undefined;
  if (plateau && typeof plateau.tolerance === 'number' && typeof plateau.windowFrames === 'number')
    parts.push(`plateau Δ${plateau.tolerance}/${plateau.windowFrames} frames`);
  return parts.length ? `guards (${parts.join(', ')})` : '';
};
const solveSummary = (task?: Task): string => (typeof task?.args.mpiRanks === 'number'
  ? `MPI: ${task.args.mpiRanks} ranks × ${task.args.mpiThreadsPerRank} threads (${task.args.mpiLauncher}, one node)`
  : `Solver threads: ${task?.args.threads}`)
  + (task?.args.onNotConverged === 'hold' ? ' · hold dependents when not converged' : '')
  + (task?.args.guards && guardSummary(task.args.guards) ? ` · ${guardSummary(task.args.guards)}` : '');
export class WorkflowService {
  private stores = new Map<string, ProjectStore>();
  private report?: { key: string; baseKey: string; value: EnvironmentReport };
  private readonly environmentCache = new Map<string, EnvironmentReport>();
  private selected?: { projectId: string; studyId?: string; runId?: string };
  private queue: ExecutionQueue;
  private previews = new Map<string, QueuePreview>();
  private queueTimer?: ReturnType<typeof setInterval>;
  private queueContext: unknown[] = [];
  constructor(private readonly deps: WorkflowDeps) {
    this.queue = new ExecutionQueue({
      validate: (task, store) => this.validateQueuedTask(task, store),
      dispatch: (task, store) => this.solveRunner(task, store)?.dispatch(task, store) ?? this.dispatchQueuedTask(task, store),
      lookup: (task, store) => this.solveRunner(task, store)?.lookup(task, store) ?? this.lookupQueuedTask(task, store),
      cancel: (task, store) => this.solveRunner(task, store)?.cancel(task, store) ?? this.cancelQueuedTask(task, store),
      notConvergedHold: (task, dependencies, store) => this.checkNotConvergedHold(task, dependencies, store),
      guardCheck: (task, store) => this.checkRunGuards(task, store),
    } satisfies Runner, () => this.deps.remote?.() ? (RemoteRunner.lastCpuCount ?? 1) : availableParallelism());
  }
  private readonly divergenceMonitor = new DivergenceMonitor();
  /** Last plateau evaluation per solve task: the MCP extraction runs at most this often. */
  private readonly guardEvalAt = new Map<string, number>();
  /**
   * The ssh runner for a solve task while a remote Kratos host is set, else
   * undefined (local MCP path). Solves run `python3 MainKratos.py` from the
   * uploaded `<run>/input` in `kkss-runs/<study>-<run>` under the login dir;
   * outputs are downloaded into the run directory with checksums once the remote receipt is terminal.
   */
  private remoteSpec(task: Task, store: ProjectStore): RemoteSolveSpec {
    const threads = typeof task.args.threads === 'number' ? String(task.args.threads) : undefined;
    return {
      inputDir: path.dirname(resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.mesh, 'Mesh path'), revision: '' })),
      localDir: resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.runDirectory, 'Run directory'), revision: '' }),
      root: store.root,
      remoteDir: `kkss-runs/${task.studyId}-${task.runId}`,
      argv: ['python3', 'MainKratos.py'],
      env: { ...(this.deps.environment().extraEnv ?? {}), ...(threads ? { OMP_NUM_THREADS: threads } : {}) },
    };
  }
  private remoteSolver(task: Task, store: ProjectStore): RemoteRunner | undefined {
    const remote = task.kind === 'solve' && typeof task.args.mpiRanks !== 'number' ? this.deps.remote?.() : undefined;
    if (!remote) return undefined;
    return new RemoteRunner(remote.host, remote.ssh, (t, s) => this.remoteSpec(t, s));
  }
  /** A solve on a scheduler host: same upload/receipt flow as the direct
   *  remote runner, launched and polled through sbatch/qsub instead. */
  private schedulerSolver(task: Task, store: ProjectStore): SchedulerRunner | undefined {
    if (task.kind !== 'solve' || typeof task.args.mpiRanks === 'number') return undefined;
    const remote = this.deps.remote?.();
    const scheduler = this.deps.scheduler?.();
    if (!remote || !scheduler) return undefined;
    return new SchedulerRunner(remote.host, remote.ssh, scheduler, (t, s) => this.remoteSpec(t, s));
  }
  /** A solve frozen with an MPI rank count runs as one launcher, here or on the ssh host; undefined otherwise. */
  private mpiSolver(task: Task, store: ProjectStore): MpiRunner | undefined {
    if (task.kind !== 'solve' || typeof task.args.mpiRanks !== 'number') return undefined;
    const remote = this.deps.remote?.();
    return new MpiRunner(remote?.host ?? '', remote?.ssh ?? runLocalSh, (t, s): MpiSolveSpec => {
      const environment = this.deps.environment();
      const delta = Object.fromEntries(Object.entries(environment.env).filter(([k, v]) => typeof v === 'string' && process.env[k] !== v && /^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) as [string, string][]);
      return {
        inputDir: path.dirname(resolveReference(s.root, { kind: 'project', path: relativeOutput(t.args.mesh, 'Mesh path'), revision: '' })),
        localDir: resolveReference(s.root, { kind: 'project', path: relativeOutput(t.args.runDirectory, 'Run directory'), revision: '' }),
        root: s.root,
        remoteDir: remote ? `kkss-runs/${t.studyId}-${t.runId}` : path.join(s.root, '.kkss', 'runs', t.runId, 'mpi'),
        argv: [remote ? 'python3' : environment.python, 'MainKratos.py'],
        env: remote ? { ...(environment.extraEnv ?? {}) } : { ...delta, ...(environment.extraEnv ?? {}) },
        intent: { ranks: t.args.mpiRanks as number, threadsPerRank: t.args.mpiThreadsPerRank as number, launcher: t.args.mpiLauncher as MpiLauncher },
      };
    });
  }
  private solveRunner(task: Task, store: ProjectStore): Pick<Runner, 'dispatch' | 'lookup' | 'cancel'> | undefined {
    return this.mpiSolver(task, store) ?? this.schedulerSolver(task, store) ?? this.remoteSolver(task, store);
  }
  /**
   * The queue's hold check: a `succeeded` solve dependency carrying
   * `onNotConverged: "hold"` holds its dependents when its versioned monitor
   * reads `diverged`. `unavailable` never holds (only `diverged` does), and a
   * run that ended `uncertain` never reaches this check. The monitor is read
   * from the run's own directory — solver output no other run writes — so the
   * check works before the run record is persisted.
   */
  private async checkNotConvergedHold(task: Task, dependencies: Task[], store: ProjectStore): Promise<string | undefined> {
    for (const dependency of dependencies) {
      if (dependency.kind !== 'solve' || dependency.state !== 'succeeded' || dependency.args.onNotConverged !== 'hold') continue;
      const problemtype = typeof dependency.args.problemtype === 'string' ? dependency.args.problemtype : 'structural';
      const text = await this.solveMonitorText(dependency, store);
      const verdict = monitorVerdict(text, problemtype, true);
      if (verdict.state !== 'diverged') continue;
      const step = verdict.step !== undefined ? `step ${verdict.step}` : 'a recorded step';
      const criterion = verdict.criterion ? ` (${verdict.criterion})` : '';
      return `Held: run ${dependency.runId.slice(0, 8)} did not converge (${step}${criterion}). Resume re-checks the verdict, so cancel these tasks or approve a new plan.`;
    }
    return undefined;
  }
  /** The versioned monitor of a succeeded solve, local or remote; undefined when there is nothing to judge. */
  private async solveMonitorText(task: Task, store: ProjectStore, live = false): Promise<string | undefined> {
    const names = ['kkss-convergence-v2.jsonl', 'kkss-convergence-v1.jsonl'];
    const remote = this.deps.remote?.();
    const runsRemote = !!remote && (!!this.schedulerSolver(task, store) || !!this.remoteSolver(task, store) || typeof task.args.mpiRanks === 'number');
    if (runsRemote && remote) {
      // The solver runs remotely, so the monitor is read over ssh, whole and
      // bounded: a file bigger than the cap cannot be judged in full, which
      // reads `unavailable` rather than a partial verdict.
      const remoteDir = `kkss-runs/${task.studyId}-${task.runId}`;
      for (const name of names) {
        try {
          const res = await remote.ssh(remote.host, remoteTailCommand(`${remoteDir}/input/${name}`, 0, 1_000_000));
          if (res.code !== 0) continue;
          const parsed = parseRemoteTailOutput(res.stdout);
          if (!parsed?.chunk || parsed.totalBytes > 1_000_000) continue;
          return parsed.chunk;
        } catch { /* Unreadable monitor is unavailable evidence, not a hold. */ }
      }
      return undefined;
    }
    const runDir = resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.runDirectory, 'Run directory'), revision: '' });
    const mpiDir = typeof task.args.mpiRanks === 'number' ? path.join(store.root, '.kkss', 'runs', task.runId, 'mpi') : undefined;
    const dirs = [...(mpiDir ? [path.join(mpiDir, 'input')] : []), runDir];
    return this.divergenceMonitor.localMonitorText(dirs, names, live);
  }
  /**
   * The queue's guard pass for an active solve: each frozen guard is evaluated
   * against the solver's own records, and the first one that fires stops the
   * run through the normal cancel path (cooperative stop first, then the
   * existing escalation). A guard without its data source never fires.
   */
  private async checkRunGuards(task: Task, store: ProjectStore): Promise<Receipt | undefined> {
    let guards: RunGuards;
    try { guards = parseGuards(task.args.guards); }
    catch { return undefined; }
    const problemtype = typeof task.args.problemtype === 'string' ? task.args.problemtype : 'structural';
    if (guards.wallClockSeconds !== undefined) {
      const started = await this.solveStartMs(task, store);
      if (started !== undefined && wallClockFired(started, Date.now(), guards.wallClockSeconds)) {
        return this.stopForGuard(task, store, { kind: 'wallClock', detail: `exceeded the ${guards.wallClockSeconds} s wall-clock limit` });
      }
    }
    if (guards.divergence) {
      const spec = guards.divergence;
      const adapter = CONVERGENCE_ADAPTERS[problemtype];
      const text = adapter ? await this.solveMonitorText(task, store, true) : undefined;
      const fire = text === undefined ? undefined : this.divergenceMonitor.check(task.id, text, adapter, spec);
      if (fire) return this.stopForGuard(task, store, fire);
    }
    if (guards.plateau) {
      const spec = guards.plateau;
      const now = Date.now();
      if (now - (this.guardEvalAt.get(task.id) ?? 0) >= PLATEAU_EVAL_MIN_MS) {
        this.guardEvalAt.set(task.id, now);
        const series = await this.plateauSeries(task, store);
        if (series && plateauFired(series, spec)) {
          return this.stopForGuard(task, store, { kind: 'plateau', detail: `all ${series.length} saved monitor${series.length === 1 ? '' : 's'} changed by less than ${spec.tolerance} over the last ${spec.windowFrames} frames` });
        }
      }
    }
    return undefined;
  }
  /** The solver's start time in ms: the reconciled receipt first, then the runner's own records. */
  private async solveStartMs(task: Task, store: ProjectStore): Promise<number | undefined> {
    if (typeof task.receipt?.startedAt === 'number') return task.receipt.startedAt;
    const remote = this.deps.remote?.();
    if (remote) {
      try {
        const res = await remote.ssh(remote.host, readReceiptCommand(`kkss-runs/${task.studyId}-${task.runId}`));
        if (res.code === 0) {
          const startedAt = (JSON.parse(res.stdout) as { startedAt?: unknown }).startedAt;
          if (typeof startedAt === 'number') return startedAt;
        }
      } catch { /* No recorded start: the wall clock cannot be evaluated. */ }
      return undefined;
    }
    try {
      const receipt = JSON.parse(await fs.readFile(path.join(store.root, '.kkss', 'runs', task.runId, 'mpi', 'receipt.json'), 'utf8')) as { startedAt?: unknown };
      if (typeof receipt.startedAt === 'number') return receipt.startedAt;
    } catch { /* No recorded start: the wall clock cannot be evaluated. */ }
    return undefined;
  }
  /**
   * The study's saved monitors evaluated over the run's accumulating frames:
   * the study's sidecar is copied beside the run's input mesh (run workspace,
   * never user data) and read through the same extraction the review uses.
   * Returns undefined when there is nothing to judge.
   */
  private async plateauSeries(task: Task, store: ProjectStore): Promise<(number | null)[][] | undefined> {
    if (this.deps.remote?.()) return undefined;
    const project = await store.read();
    const study = project?.studies.find(s => s.id === task.studyId);
    if (!study?.mesh) return undefined;
    let sidecar: string;
    try {
      const meshFile = resolveReference(store.root, study.mesh);
      sidecar = path.join(path.dirname(meshFile), `${meshStem(meshFile)}.kratosmonitors.json`);
      const raw: unknown = JSON.parse(await fs.readFile(sidecar, 'utf8'));
      if (!object(raw) || !Array.isArray(raw.monitors) || !raw.monitors.length) return undefined;
    } catch { return undefined; }
    let runMesh: string;
    try {
      runMesh = resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.mesh, 'Mesh path'), revision: '' });
      await fs.mkdir(path.dirname(runMesh), { recursive: true });
      await fs.copyFile(sidecar, path.join(path.dirname(runMesh), `${meshStem(runMesh)}.kratosmonitors.json`));
    } catch { return undefined; }
    const report = await this.queuedTool(task, 'mesh__case_monitors', { meshPath: runMesh, action: 'evaluate', limit: 10000 }).catch(() => undefined);
    if (!object(report) || report.available !== true || !Array.isArray(report.monitors)) return undefined;
    const series = (report.monitors as unknown[]).map(entry => {
      if (!object(entry) || !Array.isArray(entry.rows)) return [];
      return (entry.rows as unknown[]).flatMap(row => {
        if (!object(row) || !Array.isArray(row.values)) return [];
        return (row.values as unknown[]).map(v => typeof v === 'number' && Number.isFinite(v) ? v : null);
      });
    });
    return series.length ? series : undefined;
  }
  /** The solver-live monitor hook is generated only when the monitor file sits beside the run's mesh. */
  private async copyMonitors(task: Task, meshPath: string, root: string): Promise<void> {
    const study = (await this.store().read())?.studies.find(s => s.id === task.studyId);
    if (!study?.mesh) return;
    const source = resolveReference(root, study.mesh);
    const target = path.join(path.dirname(meshPath), `${meshStem(meshPath)}.kratosmonitors.json`);
    await fs.copyFile(path.join(path.dirname(source), `${meshStem(source)}.kratosmonitors.json`), target).catch(() => undefined);
  }
  /** Stops a run for a fired guard through the normal cancel path and records the guard on the receipt. */
  private async stopForGuard(task: Task, store: ProjectStore, guard: { kind: 'wallClock' | 'divergence' | 'plateau'; detail: string }): Promise<Receipt> {
    const fresh = (await store.read())?.queue.tasks.find(t => t.id === task.id);
    if (!fresh || (fresh.state !== 'dispatching' && fresh.state !== 'running')) return { version: 1, requestId: task.id, ownerId: task.studyId, state: 'uncertain', artifacts: [], message: 'The run settled before its guard could stop it.' };
    const stopped = await (this.solveRunner(task, store)?.cancel(task, store) ?? this.cancelQueuedTask(task, store)).catch(() => undefined);
    const base = stopped ?? { version: 1 as const, requestId: task.id, ownerId: task.studyId, state: 'uncertain' as const, artifacts: [] };
    const message = `Stopped by guard (${guard.kind}): ${guard.detail} The last frame was finalized first; dependents stay held until the run is re-planned.`;
    return { ...base, guard, message };
  }
  store(): ProjectStore {
    const root = this.deps.root();
    if (!root) throw new Error('Choose a project folder on Home first.');
    let store = this.stores.get(root);
    if (!store) { store = new ProjectStore(root); this.stores.set(root, store); }
    return store;
  }
  context(): string {
    const baseKey = fingerprint({ ...this.deps.environment(), root: this.deps.root(), mesh: this.deps.activeMesh(), host: this.deps.remote?.()?.host });
    const report = this.report?.baseKey === baseKey ? this.report.value : undefined;
    return JSON.stringify({ ...this.selected, ...(this.deps.remote?.() ? { solvesRunOn: this.deps.remote()!.host } : {}), runtime: report ? { manual: report.manual.available, tools: report.tools.available, checkedAt: report.checkedAt } : 'not checked or settings changed', queue: this.queueContext });
  }
  async environment(force = false): Promise<EnvironmentReport> {
    let problemtype: string | undefined;
    const mesh = this.deps.activeMesh();
    if (this.deps.root()) {
      const project = await this.store().read();
      const study = project?.studies.find(s => s.id === project.activeStudyId);
      if (object(study?.caseSettings)) problemtype = typeof study.caseSettings.problemtypeId === 'string' ? study.caseSettings.problemtypeId : undefined;
    }
    if (!problemtype && mesh) {
      try { problemtype = parseCaseJson(await fs.readFile(caseFilePath(mesh), 'utf8')).state?.problemtypeId; } catch { /* No selected case. */ }
    }
    const baseKey = fingerprint({ ...this.deps.environment(), root: this.deps.root(), mesh, host: this.deps.remote?.()?.host });
    const key = fingerprint({ baseKey, problemtype });
    if (!force && this.report?.key === key) return this.report.value;
    const value = await this.environmentFor(problemtype, this.deps.root() ?? (mesh ? path.dirname(mesh) : process.cwd()));
    this.report = { key, baseKey, value };
    this.deps.changed();
    return value;
  }
  async environmentForMesh(meshPath: string, selectedProblemtype?: string, force = false): Promise<EnvironmentReport> {
    let problemtype = selectedProblemtype;
    if (!problemtype) {
      try { problemtype = parseCaseJson(await fs.readFile(caseFilePath(meshPath), 'utf8')).state?.problemtypeId; }
      catch { /* Report incomplete requirements for an unknown or missing case. */ }
    }
    const runtime = this.deps.environment();
    const key = fingerprint({ runtime, meshPath: path.resolve(meshPath), problemtype, host: this.deps.remote?.()?.host });
    const cached = force ? undefined : this.environmentCache.get(key);
    if (cached) return cached;
    const report = await this.environmentFor(problemtype, path.dirname(meshPath));
    this.environmentCache.set(key, report);
    while (this.environmentCache.size > 32) this.environmentCache.delete(this.environmentCache.keys().next().value!);
    return report;
  }
  private async environmentFor(problemtype: string | undefined, directory: string): Promise<EnvironmentReport> {
    const config = this.deps.environment();
    const stage = BUILTIN_PROBLEMTYPES.find(pt => pt.decl.id === problemtype)?.decl.analysisStage;
    const application = stage?.match(/^(KratosMultiphysics\.[A-Za-z_][A-Za-z0-9_]*Application)\./)?.[1];
    const remote = this.deps.remote?.();
    if (remote) {
      const report = await checkRemoteEnvironment({ host: remote.host, ssh: remote.ssh, applications: application ? [application] : [], requirementsComplete: !!application });
      if (report.cpuCount) RemoteRunner.lastCpuCount = report.cpuCount;
      return report;
    }
    return checkEnvironment({ ...config, directory, applications: application ? [application] : [], requirementsComplete: !!application, runtime: this.deps.runtime });
  }
  async snapshot(): Promise<unknown> {
    if (!this.deps.root()) { this.selected = undefined; return { project: null }; }
    const store = this.store();
    await this.queue.register(store);
    this.startQueuePolling();
    const project = await store.read();
    this.selected = project && {
      projectId: project.id,
      studyId: project.activeStudyId,
      runId: project.activeRunId,
      ...(project.studies.find(s => s.id === project.activeStudyId)?.quantityBindings?.length
        ? {
            bindings: project.studies.find(s => s.id === project.activeStudyId)!.quantityBindings!.map(b => ({
              targetPath: b.targetPath,
              sourceStudyId: b.sourceStudyId,
              quantity: `${b.quantity.field}/${b.quantity.component} (${b.quantity.region})`,
              status: resolveQuantityBinding(project.studies, b),
            })),
          }
        : {}),
    };
    const activeStudy = project?.studies.find(s => s.id === project.activeStudyId);
    let problemtypeId = object(activeStudy?.caseSettings) && typeof activeStudy.caseSettings.problemtypeId === 'string' ? activeStudy.caseSettings.problemtypeId : undefined;
    if (!problemtypeId && this.deps.activeMesh()) {
      try { problemtypeId = parseCaseJson(await fs.readFile(caseFilePath(this.deps.activeMesh()!), 'utf8')).state?.problemtypeId; } catch { /* No case sidecar. */ }
    }
    const reportKey = fingerprint({ baseKey: fingerprint({ ...this.deps.environment(), root: this.deps.root(), mesh: this.deps.activeMesh(), host: this.deps.remote?.()?.host }), problemtype: problemtypeId });
    if (this.report && this.report.key !== reportKey) this.report = undefined;
    this.queueContext = project?.queue.tasks.filter(t => ['dispatching', 'running', 'uncertain'].includes(t.state)).map(t => ({ id: t.id, studyId: t.studyId, runId: t.runId, kind: t.kind, state: t.state })) ?? [];
    // Runs a Continue plan can build on: terminal, restart files present, a
    // problemtype with restart support, and the study's current mesh still the
    // one the run used (a restart needs the mesh byte for byte). Home renders
    // the action from this map; the plan re-checks everything with reasons.
    const continueable: Record<string, { labels: number[] }> = {};
    for (const study of project?.studies ?? []) {
      const problemtypeId = object(study.caseSettings) && typeof study.caseSettings.problemtypeId === 'string' ? study.caseSettings.problemtypeId : 'structural';
      if (!supportsRestart(problemtypeId) || !study.mesh) continue;
      for (const run of study.runs) {
        if (!['succeeded', 'failed', 'cancelled'].includes(run.state) || run.meshRevision !== study.mesh.revision) continue;
        try {
          const labels = listRestartLabels(path.resolve(store.root, run.directory, 'solve'));
          if (labels.length) continueable[run.id] = { labels };
        } catch { /* An unreadable run directory offers no continue. */ }
      }
    }
    const monitors: Record<string, { id: string; name: string }[]> = {};
    for (const study of project?.studies ?? []) {
      const saved = await this.savedMonitors(store, study);
      if (saved.length) monitors[study.id] = saved.map(m => ({ id: String(m.id), name: typeof m.name === 'string' && m.name ? m.name : String(m.id) }));
    }
    // Declared model-form choices for the active study's problemtype, each
    // with the value its case settings currently hold (roadmap item 26).
    const activeChoices = activeStudy
      ? modelFormChoices(object(activeStudy.caseSettings) && typeof activeStudy.caseSettings.problemtypeId === 'string' ? activeStudy.caseSettings.problemtypeId : 'structural')
        .map(choice => ({ ...choice, options: [...choice.options], current: valueAtPath(activeStudy.caseSettings, choice.path) }))
      : [];
    return { project: project ?? null, queuePlanRevision: project ? planRevision(project.queue.tasks) : undefined,
      readiness: Object.fromEntries(await Promise.all((project?.studies ?? []).map(async s => [s.id, await readiness(store.root, s, project?.studies)]))),
      ...(Object.keys(continueable).length ? { continueable } : {}),
      ...(Object.keys(monitors).length ? { monitors } : {}),
      ...(activeChoices.length ? { modelFormChoices: activeChoices } : {}), environment: this.report?.value };
  }
  private async checklistFor(store: ProjectStore, study: Study, state: Record<string, string>) {
    return checklistForStudy(store.root, study, state, (await store.read())?.studies);
  }

  /** The active study's checklist (the `study_next_step` shape), or null with no project/study. Read-only. */
  async activeNextStep(): Promise<{ studyId: string; name: string; readiness: Record<string, string>; steps: ChecklistStep[]; next?: ChecklistStep; intent?: { pending: number; parts: string[] } } | null> {
    if (!this.deps.root()) return null;
    const store = this.store(), project = await store.read();
    const study = project?.studies.find(s => s.id === project.activeStudyId);
    if (!project || !study) return null;
    const state = await readiness(store.root, study, project.studies);
    const bStale = bindingStaleness(project.studies, study);
    const bindings = (study.quantityBindings ?? []).map(b => ({
      targetPath: b.targetPath,
      sourceStudyId: b.sourceStudyId,
      quantity: b.quantity,
      unitFactor: b.unitFactor,
      status: resolveQuantityBinding(project.studies, b),
    }));
    return {
      studyId: study.id,
      name: study.name,
      readiness: state,
      ...(await this.checklistFor(store, study, state)),
      ...(bindings.length > 0 ? { bindings } : {}),
      ...(bStale.stale ? { bindingStaleReasons: bStale.reasons } : {}),
    };
  }
  private startQueuePolling(): void {
    if (this.queueTimer) return;
    this.queueTimer = setInterval(() => {
      void (async () => {
        await this.queue.tick();
        for (const store of this.stores.values()) await this.trackPeakRss(store).catch(() => undefined);
        for (const store of this.stores.values()) await this.persistTerminalQueueRuns(store);
        await this.snapshot();
        this.deps.changed();
      })().catch(error => console.error('[workflow queue]', error));
    }, 3000);
    this.queueTimer.unref?.();
  }
  private async change<T>(fn: (project: Project, store: ProjectStore) => T | Promise<T>): Promise<T> {
    const store = this.store();
    const result = await store.update(p => fn(p, store));
    this.report = undefined;
    await this.snapshot(); this.deps.changed();
    return result;
  }
  private study(project: Project, id: string): Study {
    const study = project.studies.find(s => s.id === id);
    if (!study) throw new Error('Unknown study.');
    return study;
  }
  /** Region paths of a mesh: MDPA text fast path, adjacent CAD handoff Part
   *  list, or mesh__mesh_info for other formats (never a guess). */
  private async meshRegions(file: string): Promise<{ regions?: string[]; reason?: string }> {
    if (path.extname(file).toLowerCase() === '.mdpa') {
      try { return { regions: await readMdpaRegions(file) }; }
      catch (error) { return { reason: `Cannot read the mesh: ${error instanceof Error ? error.message : String(error)}` }; }
    }
    try {
      const raw: unknown = JSON.parse(await fs.readFile(`${file}.handoff.json`, 'utf8'));
      const manifestRegions = listHandoffManifestRegions(raw);
      if (manifestRegions) return { regions: manifestRegions };
    } catch { /* no adjacent handoff manifest */ }
    if (this.deps.callMcpTool && (!this.deps.toolReady || this.deps.toolReady('mesh'))) {
      try {
        const report = await this.invokeMcp('mesh__mesh_info', { path: file });
        const regions = listMeshInfoRegions(report);
        if (regions) return { regions };
      } catch (error) {
        return { reason: `Region listing unavailable for this mesh: ${error instanceof Error ? error.message : String(error)}` };
      }
    }
    return { reason: 'Region listing is only available for MDPA meshes, mesh that is not MDPAes with an adjacent CAD handoff manifest, or with the mesh MCP server connected.' };
  }
  /** References held outside caseSettings: monitors/view layers beside the mesh,
   *  saved quantities of earlier runs. */
  private async studyAuxiliaryReferences(store: ProjectStore, study: Study): Promise<RegionReference[]> {
    let monitors: unknown;
    let viewLayers: unknown;
    if (study.mesh) {
      try {
        const meshFile = resolveReference(store.root, study.mesh);
        const dir = path.dirname(meshFile), stem = meshStem(meshFile);
        try {
          const raw: unknown = JSON.parse(await fs.readFile(path.join(dir, `${stem}.kratosmonitors.json`), 'utf8'));
          if (object(raw)) monitors = raw.monitors;
        } catch { /* no monitors sidecar */ }
        try {
          const raw: unknown = JSON.parse(await fs.readFile(path.join(dir, `${stem}.kratosview.json`), 'utf8'));
          if (object(raw)) viewLayers = raw.layers;
        } catch { /* no view sidecar */ }
      } catch { /* unresolvable mesh reference: no sidecar refs */ }
    }
    const quantities = study.runs.flatMap(run => run.evidence?.quantities ?? []);
    return collectAuxiliaryReferences({ monitors, quantities, viewLayers });
  }
  /** Sweep/plan references: child variant studies of a parent and pending
   *  queued case states frozen for this study. */
  private sweepReferences(project: Project | undefined, study: Study): Array<{ label: string; caseSettings?: Json }> {
    if (!project) return [];
    const entries: Array<{ label: string; caseSettings?: Json }> = [];
    for (const child of project.studies) {
      if (child.id !== study.id && child.parentId === study.id) entries.push({ label: `variant "${child.name}"`, caseSettings: child.caseSettings });
    }
    for (const task of project.queue.tasks) {
      if (task.studyId !== study.id) continue;
      if (!['waiting', 'held', 'dispatching', 'running', 'uncertain'].includes(task.state)) continue;
      const state = task.args.caseState;
      if (state !== undefined && state !== null) entries.push({ label: `queued ${task.kind} ${task.id.slice(0, 8)}`, caseSettings: state as Json });
    }
    return entries;
  }
  private async studyReferences(store: ProjectStore, study: Study, project?: Project): Promise<RegionReference[]> {
    return [
      ...collectReferences(study.caseSettings),
      ...await this.studyAuxiliaryReferences(store, study),
      ...collectAuxiliaryReferences({ sweep: this.sweepReferences(project, study) }),
    ];
  }
  /**
   * Predictive carry-over for a plan that will export a new mesh from the CAD
   * source and replace the study's attached mesh: the current CAD Parts sidecar
   * supplies the predicted region names, and stable Part ids decide renames vs
   * deletes before the export runs. Advisory — never blocks the preview.
   */
  private async previewRegionCarryOver(store: ProjectStore, study: Study): Promise<CarryOverReport | undefined> {
    if (!study.mesh) return undefined;
    const unavailable = (unavailableReason: string): CarryOverReport => ({
      available: false, unavailableReason, basis: 'name-only', regions: [], newRegions: [], lost: 0, predicted: true,
    });
    let previousIntent = study.intent ? structuredClone(study.intent) : undefined;
    if (!previousIntent?.parts?.length) {
      try {
        const raw: unknown = JSON.parse(await fs.readFile(`${resolveReference(store.root, study.mesh)}.handoff.json`, 'utf8'));
        const parts = parseIntentManifest(raw);
        if (parts) previousIntent = { parts };
      } catch { /* no previous manifest snapshot */ }
    }
    const sourceFile = resolveReference(store.root, study.source);
    let text: string;
    try { text = await fs.readFile(`${sourceFile}${CAD_SIDECAR.parts}`, 'utf8'); }
    catch {
      return unavailable('No Parts sidecar beside the CAD source yet, so the exported region names cannot be predicted before export; check app__study_region_references after the export.');
    }
    let parsedParts: ReturnType<typeof parsePartsFile>;
    try {
      JSON.parse(text);
      parsedParts = parsePartsFile(text);
    } catch (error) {
      return unavailable(`The CAD Parts sidecar could not be read: ${error instanceof Error ? error.message : String(error)}`);
    }
    const currentParts: IntentPart[] = parsedParts.parts.map(part => ({ ...(part.id ? { id: part.id } : {}), name: part.name }));
    const carried = carryIntentIdentities(previousIntent, { parts: currentParts });
    const project = await store.read();
    const references = await this.studyReferences(store, study, project);
    const events = carried.events;
    const report = carryOverReport(references, currentParts.map(part => part.name), undefined, {
      basis: carried.basis,
      ...(events.renamed.length || events.deleted.length || events.added.length ? { partEvents: events } : {}),
    });
    return { ...report, predicted: true };
  }
  /** Studies whose case settings/sidecars reference any of `partNames` from a
   *  CAD source about to lose Parts (interactive delete guard). Read-only. */
  async referencedPartsForSource(sourcePath: string, partNames: string[]): Promise<Array<{ studyId: string; studyName: string; references: RegionReference[] }>> {
    const names = partNames.filter(name => typeof name === 'string' && name.length > 0);
    if (!names.length) return [];
    const store = this.store();
    let project: Project | undefined;
    try { project = await store.read(); } catch { return []; }
    if (!project) return [];
    const target = path.resolve(sourcePath);
    const out: Array<{ studyId: string; studyName: string; references: RegionReference[] }> = [];
    for (const study of project.studies) {
      let source: string;
      try { source = path.resolve(resolveReference(store.root, study.source)); } catch { continue; }
      if (source !== target) continue;
      const references = (await this.studyReferences(store, study, project)).filter(ref =>
        names.some(name => ref.path === name || ref.path.startsWith(`${name}/`)));
      if (references.length) out.push({ studyId: study.id, studyName: study.name, references });
    }
    return out;
  }
  private async regionReferences(args: Record<string, unknown>): Promise<unknown> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const study = this.study(project, text(args, 'studyId'));
    if (!study.mesh) throw new Error('This study has no attached mesh.');
    const meshFile = resolveReference(store.root, study.mesh);
    const before = await fileRevision(meshFile);
    const { regions, reason } = await this.meshRegions(meshFile);
    // The listing is only trustworthy if the mesh did not change while it was read.
    if (regions && await fileRevision(meshFile) !== before) throw new Error('The mesh changed while its regions were read. Try again.');
    const references = await this.studyReferences(store, study, project);
    const history = intentHistoryEvents(study.intent);
    const events = history.events;
    const hasEvents = events.renamed.length > 0 || events.deleted.length > 0 || events.added.length > 0;
    return {
      studyId: study.id, meshRevision: before, settingsRevision: fingerprint(study.caseSettings),
      report: carryOverReport(references, regions, reason, { basis: history.basis, ...(hasEvents ? { partEvents: events } : {}) }),
    };
  }
  private async renameRegions(args: Record<string, unknown>): Promise<unknown> {
    const result = await renameRegions(this.store(), args);
    if (result.applied) {
      this.report = undefined;
      await this.snapshot();
      this.deps.changed();
    }
    return result;
  }
  private async attachMesh(args: Record<string, unknown>): Promise<unknown> {
    const file = path.resolve(text(args, 'meshPath')), revision = await fileRevision(file);
    const listing = await this.meshRegions(file);
    if (await fileRevision(file) !== revision) throw new Error('The mesh changed while it was read. Try again.');
    let caseState: Json | undefined;
    try {
      const parsed = parseCaseJson(await fs.readFile(caseFilePath(file), 'utf8'));
      if (parsed.state) caseState = JSON.parse(JSON.stringify(parsed.state)) as Json;
    } catch { /* The mesh can be attached before case setup. */ }
    // CAD intent rides the manifest beside the mesh; absence clears any
    // previous intent — this attach's mesh is the truth.
    return this.change(async (p, store) => {
      const study = this.study(p, text(args, 'studyId'));
      const previousIntent = study.intent ? structuredClone(study.intent) : undefined;
      const freshIntent = await readAdjacentIntent(store.root, file);
      const carried = carryIntentIdentities(previousIntent, freshIntent);
      const previousAux = await this.studyAuxiliaryReferences(store, study);
      const sweepAux = collectAuxiliaryReferences({ sweep: this.sweepReferences(p, study) });
      const previousSettings = study.caseSettings;
      study.mesh = reference(store.root, file, revision);
      study.meshSourceRevision = study.source.revision;
      study.meshOptionsRevision = fingerprint(study.meshing);
      if (carried.intent) study.intent = carried.intent; else delete study.intent;
      study.caseSettings = caseState ?? null;
      study.caseMeshRevision = caseState ? revision : undefined;
      p.activeStudyId = study.id; delete p.activeRunId;
      // Reported, never acted on: the attach above is unchanged. `discarded` covers
      // the settings this attach replaced, which is where a rename would be noticed.
      // CAD Part events (id-matched when both manifests carry ids) distinguish a
      // rename from a delete+add; old sidecar references are reported too.
      const events = carried.events;
      const hasEvents = events.renamed.length > 0 || events.deleted.length > 0 || events.added.length > 0;
      const options = { basis: carried.basis, ...(hasEvents ? { partEvents: events } : {}) };
      const currentRefs = [...collectReferences(study.caseSettings), ...previousAux, ...sweepAux];
      const regionCarryOver: { basis: 'name-only' | 'part-id'; current: CarryOverReport; discarded?: CarryOverReport } = {
        basis: carried.basis, current: carryOverReport(currentRefs, listing.regions, listing.reason, options),
      };
      if (previousSettings !== null && fingerprint(previousSettings) !== fingerprint(study.caseSettings)) {
        regionCarryOver.discarded = carryOverReport([...collectReferences(previousSettings), ...previousAux, ...sweepAux], listing.regions, listing.reason, options);
      }
      return { mesh: study.mesh, caseAvailable: !!caseState, regionCarryOver };
    });
  }
  private async importHandoff(args: Record<string, unknown>): Promise<Study> {
    const store = this.store();
    let raw: unknown;
    try { raw = JSON.parse(await fs.readFile(path.resolve(text(args, 'manifestPath')), 'utf8')); }
    catch (error) { throw new Error(`Cannot read handoff manifest: ${error instanceof Error ? error.message : String(error)}`); }
    if (!object(raw)) throw new Error('Handoff manifest must be a JSON object.');
    if (raw.version !== 1) throw new Error(`Unsupported CAD handoff schema version ${String(raw.version)}. The project was not modified.`);
    const validReference = (value: unknown): value is { kind: 'project' | 'external'; path: string; revision: string } => object(value) &&
      (value.kind === 'project' || value.kind === 'external') && typeof value.path === 'string' && typeof value.revision === 'string' && /^[a-f0-9]{64}$/i.test(value.revision);
    if (typeof raw.exportId !== 'string' || !raw.exportId || !validReference(raw.source) || typeof raw.replayRevision !== 'string' ||
        !/^[a-f0-9]{64}$/i.test(raw.replayRevision) || !object(raw.units) || typeof raw.units.scale !== 'number' ||
        !object(raw.options) || typeof raw.engine !== 'string' || typeof raw.engineVersion !== 'string' ||
        typeof raw.engineVersionSource !== 'string' || !Array.isArray(raw.artifacts) || !Array.isArray(raw.groups) ||
        !object(raw.boundaryCoverage) || typeof raw.boundaryCoverage.state !== 'string' || typeof raw.boundaryCoverage.reason !== 'string' || !Array.isArray(raw.findings)) {
      throw new Error('Handoff manifest is missing required version-1 fields. The project was not modified.');
    }
    const meshArtifact = raw.artifacts.find((entry: unknown) => object(entry) && entry.role === 'mesh' && entry.ownerId === raw.exportId && validReference(entry.reference));
    if (!object(meshArtifact) || !validReference(meshArtifact.reference)) throw new Error('Handoff has no owned mesh artifact. The project was not modified.');
    const sourceFile = resolveReference(store.root, raw.source);
    const meshFile = resolveReference(store.root, meshArtifact.reference);
    const [sourceRevision, meshRevision] = await Promise.all([fileRevision(sourceFile), fileRevision(meshFile)]);
    if (sourceRevision !== raw.source.revision) throw new Error('Handoff source is missing or changed. Relink the geometry and export a fresh handoff.');
    if (meshRevision !== meshArtifact.reference.revision) throw new Error('Handoff mesh is missing or changed. Export a fresh handoff before attaching it.');
    const source = reference(store.root, sourceFile, raw.source.revision);
    const mesh = reference(store.root, meshFile, meshArtifact.reference.revision);
    const handoff: Handoff = {
      version: 1,
      exportId: raw.exportId,
      source,
      replayRevision: raw.replayRevision,
      units: { length: typeof raw.units.length === 'string' ? raw.units.length : null, scale: raw.units.scale },
      options: JSON.parse(JSON.stringify(raw.options)) as Json,
      engine: raw.engine,
      engineVersion: raw.engineVersion,
      engineVersionSource: raw.engineVersionSource,
      artifacts: raw.artifacts.filter((entry: unknown) => object(entry) && typeof entry.role === 'string' && typeof entry.ownerId === 'string' && validReference(entry.reference))
        .map((entry: Record<string, unknown>) => {
          const artifactReference = entry.reference as Handoff['source'];
          return { role: entry.role as string, ownerId: entry.ownerId as string, reference: reference(store.root, resolveReference(store.root, artifactReference), artifactReference.revision) };
        }),
      groups: raw.groups.filter((group: unknown) => object(group) && typeof group.name === 'string' && typeof group.id === 'string' && Number.isInteger(group.dimension) && typeof group.count === 'number') as Handoff['groups'],
      boundaryCoverage: {
        state: raw.boundaryCoverage.state === 'checked' ? 'checked' : 'unavailable',
        reason: raw.boundaryCoverage.reason,
        ...(Array.isArray(raw.boundaryCoverage.emptyParts) ? { emptyParts: raw.boundaryCoverage.emptyParts.filter((name): name is string => typeof name === 'string') } : {}),
        ...(Array.isArray(raw.boundaryCoverage.unresolvedParts) ? { unresolvedParts: raw.boundaryCoverage.unresolvedParts.filter((name): name is string => typeof name === 'string') } : {}),
        ...(Number.isInteger(raw.boundaryCoverage.unassignedSurfaceCount) ? { unassignedSurfaceCount: Number(raw.boundaryCoverage.unassignedSurfaceCount) } : {}),
        ...(Array.isArray(raw.boundaryCoverage.unassignedSurfaceTags) ? { unassignedSurfaceTags: raw.boundaryCoverage.unassignedSurfaceTags.filter((tag): tag is number => typeof tag === 'number' && Number.isInteger(tag)) } : {}),
        ...(Array.isArray(raw.boundaryCoverage.overlaps) ? { overlaps: raw.boundaryCoverage.overlaps.filter((entry): entry is { dim: number; entityTag: number; groups: string[] } =>
          object(entry) && Number.isInteger(entry.dim) && Number.isInteger(entry.entityTag) && Array.isArray(entry.groups) && entry.groups.every(group => typeof group === 'string')) } : {}),
      },
      findings: raw.findings.filter((finding: unknown) => object(finding) && ['error', 'warning', 'unavailable'].includes(String(finding.severity)) && typeof finding.message === 'string') as Handoff['findings'],
    };
    const meshing = JSON.parse(JSON.stringify(raw.options)) as Json;
    const intent = await intentFromManifest(store.root, path.resolve(text(args, 'manifestPath')), raw);
    const study: Study = { id: randomUUID(), name: text(args, 'name'), source, mesh, meshing, meshSourceRevision: source.revision,
      meshOptionsRevision: fingerprint(meshing), caseSettings: null, runs: [], handoff, ...(intent ? { intent } : {}) };
    return this.change(p => { p.studies.push(study); p.activeStudyId = study.id; delete p.activeRunId; return study; });
  }
  private setStudySettings(project: Project, studyId: string, args: Record<string, unknown>): unknown {
    const study = this.study(project, studyId);
    if (args.meshing !== undefined) {
      if (!object(args.meshing)) throw new Error('Meshing settings must be a JSON object.');
      study.meshing = JSON.parse(JSON.stringify(args.meshing)) as Json;
    }
    if (args.caseSettings !== undefined) {
      if (args.caseSettings !== null && !object(args.caseSettings)) throw new Error('Case settings must be a JSON object or null.');
      study.caseSettings = JSON.parse(JSON.stringify(args.caseSettings)) as Json;
      study.caseMeshRevision = study.mesh?.revision;
    }
    return { studyId: study.id, meshOptionsRevision: fingerprint(study.meshing), caseMeshRevision: study.caseMeshRevision };
  }
  private async importRun(args: Record<string, unknown>): Promise<Run> {
    const store = this.store();
    const project = await store.read(); if (!project) throw new Error('No project.');
    const study = this.study(project, text(args, 'studyId'));
    if (!study.mesh) throw new Error('Attach the study mesh first.');
    const meshPath = resolveReference(store.root, study.mesh);
    const parsedRun = parseRunJson(await fs.readFile(runFilePath(meshPath), 'utf8'));
    if (!parsedRun.sidecar) throw new Error(`No usable run record: ${parsedRun.warnings.join(' ')}`);
    const resolved = reconcileStatus(parsedRun.sidecar, parsedRun.sidecar.pid === undefined ? undefined : isPidAlive(parsedRun.sidecar.pid));
    if (!['finished', 'failed', 'cancelled'].includes(resolved.status)) throw new Error(`Cannot import a ${resolved.status} run. Wait for a terminal state or repair the source run record.`);
    const parsedCase = parseCaseJson(await fs.readFile(caseFilePath(meshPath), 'utf8'));
    if (!parsedCase.state) throw new Error(`No usable case snapshot: ${parsedCase.warnings.join(' ')}`);
    const id = randomUUID(), directory = `.kkss/runs/${id}`, inputDir = path.join(store.root, directory, 'input');
    await fs.mkdir(inputDir, { recursive: true });
    const savedMesh = path.join(inputDir, path.basename(meshPath));
    await fs.copyFile(meshPath, savedMesh);
    const copied = [savedMesh];
    const stem = meshStem(meshPath);
    const names = new Set([path.basename(caseFilePath(meshPath)), 'ProjectParameters.json', 'MainKratos.py', 'kkss-convergence-v1.jsonl', 'kkss-convergence-v2.jsonl', ...RECORDED_RESULTS, 'kkss-resources.json', PREPARATION_FILE, `${stem}_case.mdpa`]);
    const materials = BUILTIN_PROBLEMTYPES.find(pt => pt.decl.id === parsedCase.state!.problemtypeId)?.decl.materialsFileName;
    if (materials) names.add(materials);
    try { for (const name of await fs.readdir(path.dirname(meshPath))) if (/materials.*\.json$/i.test(name)) names.add(name); } catch { /* Snapshot omissions stay explicit. */ }
    for (const name of names) {
      const from = path.join(path.dirname(meshPath), name);
      try {
        const stat = await fs.stat(from);
        if (stat.isFile() && stat.size <= 25_000_000) { const to = path.join(inputDir, name); await fs.copyFile(from, to); copied.push(to); }
      } catch { /* Missing input files remain visible as omitted review evidence. */ }
    }
    const runState = resolved.status === 'finished' ? 'succeeded' : resolved.status === 'failed' ? 'failed' : 'cancelled';
    const artifacts = await Promise.all(copied.map(async file => ({ role: path.resolve(file) === path.resolve(savedMesh) ? 'mesh' : /^kkss-convergence-v[12]\.jsonl$/.test(path.basename(file)) ? 'convergence' : recordedResultRole(path.basename(file)) ?? 'input', ownerId: id, reference: reference(store.root, file, await fileRevision(file)) })));
    const outputs = discoverOutputs(path.dirname(meshPath));
    const run: Run = { id, studyId: study.id, sourceRevision: study.source.revision, meshRevision: study.mesh.revision,
      settings: JSON.parse(JSON.stringify(parsedCase.state)) as Json, directory, state: runState, artifacts,
      outputFindings: outputs.findings,
      startedAt: parsedRun.sidecar.startedAt,
      ...(parsedRun.sidecar.endedAt !== undefined ? { finishedAt: parsedRun.sidecar.endedAt } : {}) };
    try {
      const value = JSON.parse(await fs.readFile(path.join(path.dirname(savedMesh), 'kkss-resources.json'), 'utf8'));
      if (value.version === 1 && Number.isSafeInteger(value.requestedThreads) && value.requestedThreads > 0 && value.effectiveThreads === value.requestedThreads) run.resources = { requestedThreads: value.requestedThreads, effectiveThreads: value.effectiveThreads };
    } catch { /* Legacy imported runs have no resource evidence. */ }
    for (const [role, files] of [['result', outputs.results], ['result-companion', outputs.companions]] as const) {
      for (const file of files) run.artifacts.push({ role, ownerId: id, reference: reference(store.root, file, await fileRevision(file)) });
    }
    await store.update(p => { this.study(p, study.id).runs.push(run); p.activeStudyId = study.id; p.activeRunId = id; });
    await this.snapshot(); this.deps.changed(); return run;
  }
  /**
   * mesh 5.17.0's in-editor run comparison, on study runs: resolves each run
   * to its solve task's run directory and renders the shared compareRuns core
   * as Markdown. A run with no solve task (an import without one) or without
   * an isolated execution receipt renders its problems instead of throwing —
   * compareRuns never throws, so neither does this.
   */
  private async compareStudyRuns(studyId: string, leftRunId: string, rightRunId: string): Promise<string> {
    const store = this.store(), project = await store.read(); if (!project) throw new Error('No project.');
    this.study(project, studyId);
    if (leftRunId === rightRunId) throw new Error('Pick two different runs to compare.');
    const dirOf = (runId: string): string => {
      const task = project.queue.tasks.find(t => t.studyId === studyId && t.runId === runId && t.kind === 'solve');
      if (!task) throw new Error(`Run ${runId} has no solve task in this study, so there is no run directory to compare.`);
      return path.resolve(store.root, relativeOutput(task.args.runDirectory, 'Run directory'));
    };
    return renderRunComparisonMarkdown(compareRuns(dirOf(leftRunId), dirOf(rightRunId)));
  }

  /** The study's saved monitor definitions from the `<stem>.kratosmonitors.json`
   *  sidecar beside its attached mesh — the same file the plateau guard and
   *  the review's monitor evidence read. */
  private async savedMonitors(store: ProjectStore, study: Study): Promise<Array<Record<string, unknown>>> {
    if (!study.mesh) return [];
    try {
      const meshFile = resolveReference(store.root, study.mesh);
      const raw: unknown = JSON.parse(await fs.readFile(path.join(path.dirname(meshFile), `${meshStem(meshFile)}.kratosmonitors.json`), 'utf8'));
      if (!object(raw) || !Array.isArray(raw.monitors)) return [];
      return raw.monitors.filter((m): m is Record<string, unknown> => object(m) && typeof m.id === 'string');
    } catch { return []; }
  }

  /**
   * Quantity across runs (roadmap item 37c): one saved monitor evaluated once
   * per run of the study through mesh's case_run_quantity — one row per run
   * with the case settings that differ between runs as columns. Read-only:
   * no outputPath is passed, nothing is written, and runs the mesh tool
   * cannot evaluate come back as rows with their reason and no value.
   */
  private async runQuantityTable(studyId: string, monitorId: string | undefined): Promise<string> {
    const store = this.store(), project = await store.read(); if (!project) throw new Error('No project.');
    const study = this.study(project, studyId);
    const monitors = await this.savedMonitors(store, study);
    if (!monitors.length) throw new Error('This study has no saved monitors beside its mesh. Save one in Post-Processing (Advanced ▸ Monitors…) first.');
    const monitor = monitorId
      ? monitors.find(m => m.id === monitorId)
      : monitors.length === 1 ? monitors[0] : undefined;
    if (!monitor) throw new Error(`Pick a saved monitor: ${monitors.map(m => String(m.id)).join(', ')}.`);
    if (!study.runs.length) throw new Error('This study has no runs yet.');
    const dirs = study.runs.map(run => {
      const task = project.queue.tasks.find(t => t.studyId === studyId && t.runId === run.id && t.kind === 'solve');
      return task ? path.resolve(store.root, relativeOutput(task.args.runDirectory, 'Run directory')) : path.resolve(store.root, run.directory);
    });
    const raw = await this.invokeMcp('mesh__case_run_quantity', { runs: dirs, monitor });
    if (!Array.isArray(raw.rows)) throw new Error('The mesh quantity tool returned no rows.');
    const rows = raw.rows.filter(object);
    const valueColumns = Array.isArray(raw.columns) ? raw.columns.filter((c): c is string => typeof c === 'string') : [];
    const paramColumns = Array.isArray(raw.parameterColumns) ? raw.parameterColumns.filter((c): c is string => typeof c === 'string') : [];
    const cell = (v: unknown): string => v === null || v === undefined ? '—' : typeof v === 'number' ? String(v) : String(v).replace(/\|/g, '\\|');
    const header = ['Run', 'State', 'Time', ...valueColumns, ...paramColumns, 'Reason'];
    const lines = [
      `# Quantity across runs — monitor "${String(monitor.id)}"`,
      '',
      `| ${header.join(' | ')} |`,
      `| ${header.map(() => '---').join(' | ')} |`,
      ...rows.map(row => {
        const params = object(row.parameters) ? row.parameters : {};
        const values = Array.isArray(row.values) ? row.values : [];
        return `| ${[
          cell(typeof row.runId === 'string' ? row.runId.slice(0, 8) : path.basename(String(row.runDirectory ?? ''))),
          cell(row.state),
          cell(row.time),
          ...valueColumns.map((_, i) => cell(values[i])),
          ...paramColumns.map(c => cell(params[c])),
          cell(row.reason),
        ].join(' | ')} |`;
      }),
      '',
      'Each value is the monitor\'s last evaluated frame of a terminal run; a run still going, or without a receipt, has a row with a reason and no value.',
    ];
    return lines.join('\n');
  }
  private async buildRunReview(studyId: string, runId: string) {    const store = this.store(), project = await store.read(); if (!project) throw new Error('No project.');
    const study = this.study(project, studyId), run = study.runs.find(r => r.id === runId);
    if (!run || run.studyId !== study.id) throw new Error('Run does not belong to this study.');
    const mesh = run.artifacts.find(a => a.role === 'mesh' && a.ownerId === run.id);
    const convergenceArtifact = run.artifacts.find(a => a.role === 'convergence' && a.ownerId === run.id && a.reference.path.endsWith('v2.jsonl')) ?? run.artifacts.find(a => a.role === 'convergence' && a.ownerId === run.id);
    const resultArtifacts = run.artifacts.filter(a => a.role === 'result' && a.ownerId === run.id);
    let meshText: string | undefined, meshFile: string | undefined;
    let meshCounts: { nodes: number; elements: number; conditions: number } | undefined, meshStatisticsUnavailableReason: string | undefined;
    let meshQuality: Json | undefined, meshQualityUnavailableReason: string | undefined;
    let monitor: StructuralMonitor | undefined;
    const currentResultReferences = new Set<string>();
    let staleResults = 0;
    if (mesh) {
      try {
        const file = resolveReference(store.root, mesh.reference);
        if (await fileRevision(file) !== mesh.reference.revision) meshQualityUnavailableReason = 'the owned mesh differs from its recorded content revision.';
        else {
          meshFile = file;
          if (path.extname(file).toLowerCase() === '.mdpa') {
            // mesh's Rust scanner streams the file (no whole-file string, no per-line
            // regexes on the main process); the text path below stays the oracle and
            // the fallback when the scan cannot answer.
            const streamed = await mdpaCountsStreaming(file);
            if (streamed && await fileRevision(file) === mesh.reference.revision) meshCounts = streamed;
            else meshText = await fs.readFile(file, 'utf8');
          }
        }
      } catch { meshQualityUnavailableReason = 'the owned mesh artifact is missing.'; }
    } else {
      meshQualityUnavailableReason = 'no owned mesh artifact is attached to this run.';
    }
    if (meshFile && !meshText && !meshCounts) {
      try {
        const report = await this.invokeMcp('mesh__mesh_info', { path: meshFile });
        const counts = [report.nodeCount, report.elementCount, report.conditionCount];
        if (counts.some(v => !Number.isSafeInteger(v) || Number(v) < 0)) throw new Error('Mesh statistics returned incomplete counts.');
        if (await fileRevision(meshFile) !== mesh!.reference.revision) throw new Error('Mesh changed during statistics inspection.');
        meshCounts = { nodes: Number(counts[0]), elements: Number(counts[1]), conditions: Number(counts[2]) };
      } catch (error) { meshStatisticsUnavailableReason = String(error); }
    }
    if (meshFile) {
      try {
        const report = await this.invokeMcp('mesh__mesh_quality', { path: meshFile });
        if (report.overallOk === undefined || typeof report.elementCount !== 'number' || !Array.isArray(report.metrics)) {
          throw new Error('Mesh runner returned no structured quality report.');
        }
        if (await fileRevision(meshFile) !== mesh!.reference.revision) { meshCounts = undefined; meshText = undefined; throw new Error('Mesh changed during quality inspection.'); }
        meshQuality = JSON.parse(JSON.stringify(report)) as Json;
      } catch (error) {
        meshQualityUnavailableReason = error instanceof Error ? error.message : String(error);
      }
    }
    if (convergenceArtifact) {
      try {
        const file = resolveReference(store.root, convergenceArtifact.reference);
        monitor = await readRunMonitor(file, convergenceArtifact.reference.revision, run);
      } catch { /* Missing monitor is unavailable evidence, not a failed review. */ }
    }
    for (const artifact of resultArtifacts) {
      try {
        const file = resolveReference(store.root, artifact.reference);
        if (await fileRevision(file) === artifact.reference.revision) {
          for (const companion of resultCompanions(file)) {
            const owned = run.artifacts.find(a => a.role === 'result-companion' && a.ownerId === run.id && resolveReference(store.root, a.reference) === companion);
            if (!owned || await fileRevision(companion) !== owned.reference.revision) throw new Error('Unverified result companion.');
          }
          currentResultReferences.add(fingerprint(artifact.reference));
        }
        else staleResults++;
      } catch { staleResults++; }
    }
    const companions = run.artifacts.filter(a => a.role === 'result-companion' && a.ownerId === run.id);
    for (const artifact of companions) {
      try { if (await fileRevision(resolveReference(store.root, artifact.reference)) !== artifact.reference.revision) throw new Error('changed'); }
      catch { staleResults++; currentResultReferences.clear(); }
    }
    const savedQuantities = run.evidence?.quantities ?? [];
    const currentQuantities = savedQuantities.filter(quantity => quantity.runId === run.id && currentResultReferences.has(fingerprint(quantity.source)));
    const staleQuantities = savedQuantities.length - currentQuantities.length;
    const preparationFiles = await Promise.all(run.artifacts.filter(artifact => ['case', 'input'].includes(artifact.role) && artifact.ownerId === run.id)
      .map(async artifact => {
        try {
          const current = await fileRevision(resolveReference(store.root, artifact.reference));
          return { role: artifact.role, reference: artifact.reference, state: current === artifact.reference.revision ? 'current' as const : 'changed' as const };
        } catch { return { role: artifact.role, reference: artifact.reference, state: 'missing' as const }; }
      }));
    const preparationState = preparationFiles.length === 0 ? 'unavailable' : preparationFiles.every(file => file.state === 'current') ? 'complete' : 'partial';
    const preparation: NonNullable<Evidence['preparation']> = { state: preparationState, settingsRevision: fingerprint(run.settings), files: preparationFiles };
    const reportArtifact = [...run.artifacts].reverse().find(a => a.ownerId === run.id && path.basename(a.reference.path) === PREPARATION_FILE);
    preparation.reportUnavailableReason = 'No owned upstream preparation report is attached.';
    if (reportArtifact) {
      try {
        const file = resolveReference(store.root, reportArtifact.reference);
        if (await fileRevision(file) !== reportArtifact.reference.revision) throw new Error('Preparation report changed after capture.');
        const report = parsePreparationReport(await fs.readFile(file, 'utf8'));
        if (fingerprint(report.settings) !== fingerprint(run.settings)) throw new Error('Preparation settings do not match this run.');
        for (const entry of [...report.inputs, report.sourceMesh, report.solverMesh]) {
          const input = path.join(path.dirname(file), entry.name);
          if (!run.artifacts.some(a => a.ownerId === run.id && resolveReference(store.root, a.reference) === input && a.reference.revision === entry.revision) ||
              await fileRevision(input) !== entry.revision) throw new Error(`Preparation input ${entry.name} is missing, changed or not owned by this run.`);
        }
        preparation.report = JSON.parse(JSON.stringify(report)) as Json;
        delete preparation.reportUnavailableReason;
      } catch (error) { preparation.reportUnavailableReason = String(error); }
    }
    const review = makeReview(project.revision, study, run, meshText, undefined, currentQuantities, staleQuantities, {
      monitor, ...await readRecordedResults(store.root, run),
      crack: await readCrack(store.root, study, run, (name, args) => this.invokeMcp(name, args)),
      zoom: await readZoom(store.root, study, run, (name, args) => this.invokeMcp(name, args)),
      meshCounts, meshStatisticsUnavailableReason,
      meshQuality, meshQualityUnavailableReason, preparation,
    }); review.rights = await collectRights(store.root, [study]);
    if (!resultArtifacts.length) review.evidence.findings.push({ severity: 'unavailable', message: 'No result artifact is attached to this run.' });
    if (staleResults) review.evidence.findings.push({ severity: 'unavailable', message: `${staleResults} result artifact(s) are missing or differ from their recorded content revision.` });
    const ownSolve = project.queue.tasks.find(t => t.runId === run.id && t.kind === 'solve');
    const nextAdapt = ownSolve ? project.queue.tasks.find(t => t.kind === 'adapt' && t.args.solveTaskId === ownSolve.id) : undefined;
    if (nextAdapt && ['failed', 'cancelled', 'blocked', 'uncertain'].includes(nextAdapt.state)) {
      review.evidence.findings.push({
        severity: nextAdapt.state === 'failed' ? 'warning' : 'unavailable',
        message: `Adaptive loop stopped after this run: ${nextAdapt.error ?? nextAdapt.receipt?.message ?? nextAdapt.state}`,
        target: 'results',
      });
    }
    return { store, study, run, review };
  }
  private async evaluateRunQuantity(args: Record<string, unknown>) {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project.');
    const study = this.study(project, text(args, 'studyId'));
    const run = study.runs.find(row => row.id === text(args, 'runId'));
    if (!run || run.studyId !== study.id) throw new Error('Run does not belong to this study.');
    const verifyCompanions = async () => {
      for (const artifact of run.artifacts.filter(a => a.role === 'result-companion' && a.ownerId === run.id)) {
        if (await fileRevision(resolveReference(store.root, artifact.reference)) !== artifact.reference.revision) throw new Error('Result companion changed; review the run before evaluating quantities.');
      }
    };
    await verifyCompanions();
    const field = text(args, 'field'), kind = text(args, 'kind'), component = text(args, 'component');
    const reduction = text(args, 'reduction'), unit = text(args, 'unit'), region = typeof args.region === 'string' && args.region.trim() ? args.region.trim() : 'global';
    if (!['Nodal', 'Elemental', 'Conditional'].includes(kind)) throw new Error('Choose Nodal, Elemental or Conditional field data.');
    if (!['scalar', 'x', 'y', 'z', 'magnitude'].includes(component)) throw new Error('Choose scalar, x, y, z or magnitude.');
    const supportedReductions = ['min', 'max', 'minAbs', 'maxAbs', 'mean', 'std', 'median', 'sum', 'count', 'q1', 'q3', 'iqr'];
    if (!supportedReductions.includes(reduction)) throw new Error('Unsupported scalar reduction.');
    if (!unit.trim()) throw new Error('Declare the quantity unit explicitly.');
    const existing = run.artifacts.find(artifact => artifact.role === 'result' && artifact.ownerId === run.id);
    let resultPath: string, resultRevision: string, resultReference: ReturnType<typeof reference>;
    if (typeof args.resultPath === 'string' && args.resultPath.trim()) {
      resultPath = path.resolve(args.resultPath);
      const knownArtifact = run.artifacts.find(artifact => artifact.role === 'result' && artifact.ownerId === run.id && resolveReference(store.root, artifact.reference) === resultPath);
      const knownPath = !!knownArtifact;
      if (!knownPath) {
        const runDirectory = path.resolve(store.root, run.directory), relative = path.relative(runDirectory, resultPath);
        if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('An explicit result file must be owned by this run directory.');
      }
      const stat = await fs.stat(resultPath);
      if (!stat.isFile()) throw new Error('Choose one concrete result file.');
      resultRevision = await fileRevision(resultPath);
      if (knownArtifact && resultRevision !== knownArtifact.reference.revision) throw new Error('The attached result changed after import. Preserve it and attach a new run before evaluating.');
      resultReference = knownArtifact?.reference ?? reference(store.root, resultPath, resultRevision);
    } else {
      if (!existing) throw new Error('This run has no attached result. Choose a result file inside its isolated run directory.');
      resultPath = resolveReference(store.root, existing.reference);
      resultRevision = await fileRevision(resultPath);
      if (resultRevision !== existing.reference.revision) throw new Error('The attached result is stale. Import or attach the correct run result before evaluating.');
      resultReference = existing.reference;
    }
    const companionReferences = await Promise.all(resultCompanions(resultPath).map(async file => {
      const owned = run.artifacts.find(a => a.role === 'result-companion' && a.ownerId === run.id && resolveReference(store.root, a.reference) === file);
      const revision = await fileRevision(file);
      if (owned ? revision !== owned.reference.revision : run.artifacts.some(a => a.role === 'result' && resolveReference(store.root, a.reference) === resultPath)) throw new Error('Result companion is stale or has no owned revision; import the run again.');
      const relative = path.relative(path.resolve(store.root, run.directory), file);
      if (!owned && (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))) throw new Error('A new result companion must be inside the run directory.');
      return owned?.reference ?? reference(store.root, file, revision);
    }));
    const timeStep = typeof args.timeStep === 'number' && Number.isInteger(args.timeStep) ? args.timeStep : undefined;
    if (args.time !== undefined && (typeof args.time !== 'number' || !Number.isFinite(args.time))) throw new Error('Choose a finite physical time coordinate.');
    if (args.time !== undefined && timeStep !== undefined) throw new Error('Choose either a physical time coordinate or a time-series step index.');
    const raw = await this.invokeMcp('mesh__case_evaluate_quantity', {
      path: resultPath, runId: run.id, field, kind, component, region, reduction, unit: unit.trim(),
      ...(timeStep !== undefined ? { timeStep } : {}), ...(typeof args.time === 'number' ? { time: args.time } : {}),
    });
    if (raw.version !== 1 || raw.runId !== run.id || !object(raw.source) || path.resolve(String(raw.source.path ?? '')) !== resultPath || String(raw.source.revision ?? '').replace(/^sha256:/, '') !== resultRevision || !object(raw.evaluation) || !object(raw.quantity)) {
      throw new Error('Mesh returned a quantity record that does not match the selected run and result revision.');
    }
    await verifyCompanions();
    for (const ref of companionReferences) if (await fileRevision(resolveReference(store.root, ref)) !== ref.revision) throw new Error('Result companion changed during evaluation.');
    const measured = raw.quantity;
    const evaluated = raw.evaluation;
    if (measured.runId !== run.id || measured.field !== field || measured.kind !== kind || measured.component !== component || measured.region !== region || measured.reduction !== reduction || measured.unit !== unit.trim() || !Number.isFinite(evaluated.time)) {
      throw new Error('Mesh returned a quantity record with a different evaluation definition.');
    }
    const quantity: Quantity = {
      field, kind: kind as Quantity['kind'], component, region, time: Number(evaluated.time), reduction,
      unit: unit.trim(), value: typeof measured.value === 'number' && Number.isFinite(measured.value) ? measured.value : null,
      runId: run.id, source: resultReference,
    };
    await store.update(p => {
      const currentStudy = this.study(p, study.id), currentRun = currentStudy.runs.find(row => row.id === run.id);
      if (!currentRun || currentRun.studyId !== currentStudy.id) throw new Error('Run ownership changed during evaluation.');
      const currentResult = currentRun.artifacts.find(artifact => artifact.role === 'result' && artifact.ownerId === currentRun.id && resolveReference(store.root, artifact.reference) === resultPath);
      if (currentResult && currentResult.reference.revision !== resultRevision) throw new Error('Result revision changed during evaluation.');
      if (!currentResult) currentRun.artifacts.push({ role: 'result', ownerId: currentRun.id, reference: resultReference });
      for (const ref of companionReferences) if (!currentRun.artifacts.some(a => a.role === 'result-companion' && fingerprint(a.reference) === fingerprint(ref))) currentRun.artifacts.push({ role: 'result-companion', ownerId: currentRun.id, reference: ref });
      const evidence = currentRun.evidence ?? makeReview(p.revision, currentStudy, currentRun).evidence;
      const duplicate = evidence.quantities.findIndex(value => value.field === quantity.field && value.kind === quantity.kind && value.component === quantity.component && value.region === quantity.region && value.time === quantity.time && value.reduction === quantity.reduction && value.unit === quantity.unit && fingerprint(value.source) === fingerprint(quantity.source));
      if (duplicate >= 0) evidence.quantities[duplicate] = quantity; else evidence.quantities.push(quantity);
      evidence.findings = evidence.findings.filter(finding => !finding.message.startsWith('No current scalar quantity evaluation'));
      if (quantity.value === null) evidence.findings.push({ severity: 'unavailable', message: `The selected ${field} reduction had no finite values in region ${region} at time ${quantity.time}.` });
      currentRun.evidence = evidence;
      p.activeStudyId = currentStudy.id; p.activeRunId = currentRun.id;
    });
    this.deps.changed();
    return { quantity, runId: run.id, sourceRevision: resultRevision,
      ...(run.restartedFrom ? { restartedFrom: { ...run.restartedFrom }, note: `This run continues run ${run.restartedFrom.runId.slice(0, 8)} from ${run.restartedFrom.label === 'latest' ? 'its latest restart file' : `restart label ${run.restartedFrom.label}`}; the value covers only the steps after that restart.` } : {}) };
  }
  private async buildVariantComparison(studyId: string) {
    const store = this.store(), project = await store.read(); if (!project) throw new Error('No project.');
    const selected = this.study(project, studyId), parent = selected.parentId ? project.studies.find(s => s.id === selected.parentId) : selected;
    if (!parent) throw new Error('The parent study is missing; relink the variant group before comparison.');
    const studies = [parent, ...project.studies.filter(s => s.parentId === parent.id)];
    const candidates = await Promise.all(studies.map(async study => {
      const run = study.runs[study.runs.length - 1];
      const evidence = run ? (await this.buildRunReview(study.id, run.id)).review.evidence : undefined;
      return { study, ...(run ? { run } : {}), ...(evidence ? { evidence } : {}) };
    }));
    const comparison = compareVariants(parent, candidates);
    noteLeftOut(comparison, parent);
    const tables = parameterTables(comparison, studies);
    if (tables.some(table => table.parameters.length)) {
      comparison.parameterTables = tables;
      const sensitivity = tables.map(table => computeSensitivity(table));
      if (sensitivity.some(s => s.available || s.validRows > 0)) comparison.sensitivity = sensitivity;
      const responseSurfaces = tables.map(table => computeResponseSurface(table));
      if (responseSurfaces.some(rs => rs.available)) comparison.responseSurfaces = responseSurfaces;
    }
    return { store, parent, comparison };
  }
  private async invokeMcp(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.deps.callMcpTool) throw new WorkflowToolError('MCP execution is not connected.', true);
    const result = await this.deps.callMcpTool(name, args);
    const content = result.content?.filter(row => row.type === 'text' && typeof row.text === 'string').map(row => row.text!) ?? [];
    const message = content.join('\n');
    if (result.isError) throw new WorkflowToolError(message || `${name} failed.`, /unavailable|Tool call failed|timeout|timed out|connection|closed/i.test(message));
    if (object(result.structuredContent)) return result.structuredContent;
    if (message) {
      try { const value: unknown = JSON.parse(message); if (object(value)) return value; }
      catch { /* Some read tools return plain text. */ }
    }
    return message ? { text: message } : {};
  }
  private async buildQueueTasks(store: ProjectStore, study: Study, reuseMesh: boolean, caseState: Json, geometry?: { variables: Record<string, string> }, restart?: { sourceRunId: string; label?: number }, onNotConverged?: 'hold' | 'continue', guards?: RunGuards, adaptedMesh?: { runId: string; path: string; taskId: string }): Promise<{ runId: string; tasks: Task[]; problemtypeId: string; runtime: string; caseState: Json; restartedFrom?: { runId: string; label: number | "latest" }; holdNote?: string; guardNote?: string }> {
    if (geometry && reuseMesh) throw new Error('A geometry sweep always re-meshes; mesh reuse is not possible.');
    if (adaptedMesh && (geometry || reuseMesh || restart)) throw new Error('An adapted mesh cannot also reuse a mesh, copy geometry or continue a restart.');
    if (reuseMesh && !study.mesh) throw new Error('This study has no mesh to reuse.');
    if (reuseMesh && (await readiness(store.root, study)).mesh !== 'ready') throw new Error('The study mesh is stale or missing; regenerate it or repair the study before reuse.');
    const problemtypeId = object(caseState) && typeof caseState.problemtypeId === 'string' ? caseState.problemtypeId : 'structural';
    const problemtype = BUILTIN_PROBLEMTYPES.find(pt => pt.decl.id === problemtypeId);
    if (!problemtype) throw new Error(`Problemtype "${problemtypeId}" has no declared environment requirements or supported queue adapter.`);
    const runId = adaptedMesh?.runId ?? randomUUID();
    const runRoot = `.kkss/runs/${runId}`;
    // A continue plan's case starts from the source run's restart files. The
    // mesh generator resolves the source against the NEW case directory, so the
    // reference is relative to it (`.kkss/runs/<new>/input` →
    // `.kkss/runs/<source>/solve`), and the label is frozen here so the plan
    // shows the exact restart it will load. Injected before every fingerprint
    // that involves the case state, so the study's settings and the tasks agree.
    let restartedFrom: { runId: string; label: number | "latest" } | undefined;
    if (restart) {
      restartedFrom = { runId: restart.sourceRunId, label: restart.label ?? "latest" };
      caseState = { ...object(caseState) ? caseState as Record<string, unknown> : {}, restart: { ...(object(caseState) && object((caseState as Record<string, unknown>).restart) ? (caseState as Record<string, unknown>).restart as Record<string, unknown> : {}), from: { runDirectory: `../../${restart.sourceRunId}/solve`, ...(restart.label !== undefined ? { label: restart.label } : {}) } } } as Json;
      study.caseSettings = caseState; // the generate task's caseSettingsRevision and the enqueued study must agree
    } else {
      // A continued study keeps `restart.from` in its settings, so every later
      // plan (re-run, duplicate, sweep row) starts from that restart too and
      // must record it.
      restartedFrom = restartOrigin(caseState);
    }
    // A geometry row meshes a private copy of the model. The copy has the base file's exact bytes, so it
    // keeps the base content revision; only its copied sidecar differs (the swept variable).
    const geometryTaskId = geometry ? randomUUID() : undefined;
    let geometryTask: Task | undefined;
    if (geometry) {
      const baseSource = structuredClone(study.source);
      if (await fileRevision(resolveReference(store.root, baseSource)) !== baseSource.revision) throw new Error('Study geometry changed. Refresh or relink it before planning.');
      const destination = geometryDestination(runRoot, baseSource.path);
      const sidecars: Record<string, string> = {};
      for (const file of sidecarCandidates(resolveReference(store.root, baseSource))) {
        try { sidecars[path.basename(file)] = await fileRevision(file); } catch { /* absent sidecar: nothing to copy */ }
      }
      study.source = { kind: 'project', path: destination, revision: baseSource.revision };
      study.geometry = { baseSource, variables: { ...geometry.variables } };
      geometryTask = { id: geometryTaskId!, studyId: study.id, runId, kind: 'geometry', resources: { threads: 1, verified: true }, dependencies: [],
        args: { baseSource: baseSource as unknown as Json, destination, variables: { ...geometry.variables }, sidecarRevisions: sidecars },
        inputRevision: fingerprint({ baseRevision: baseSource.revision, variables: geometry.variables, sidecars }),
        requiredArtifacts: [destination], state: 'waiting' };
    }
    const meshName = reuseMesh ? path.basename(study.mesh!.path) : path.basename(study.source.path).replace(/\.[^.]+$/, '.mdpa');
    const meshPath = adaptedMesh?.path ?? `${runRoot}/input/${meshName}`;
    if (adaptedMesh && (path.posix.dirname(meshPath) !== `${runRoot}/input` || !meshPath.toLowerCase().endsWith('.mdpa'))) throw new Error('An adapted mesh must be an MDPA inside its run input directory.');
    const meshTaskId = reuseMesh || adaptedMesh ? undefined : randomUUID();
    const generateTaskId = randomUUID(), solveTaskId = randomUUID();
    const caseStem = meshStem(meshPath);
    const casePath = `${path.posix.dirname(meshPath)}/${caseStem}.kratoscase.json`;
    const sourceRevision = geometry ? study.source.revision : await fileRevision(resolveReference(store.root, study.source));
    if (sourceRevision !== study.source.revision) throw new Error('Study geometry changed. Refresh or relink it before planning.');
    const environment = this.deps.environment();
    const runtimeRevision = runtimeFingerprint(environment);
    let threads = resolveThreads(environment.threads, availableParallelism());
    let solveResources: NonNullable<Task['resources']> = { threads, verified: true };
    let mpiArgs: { [key: string]: Json } = {};
    if ((environment.mpiRanks ?? 0) > 0) {
      const report = await this.environmentFor(problemtypeId, store.root);
      const capability = report.manual.capabilities;
      if (!capability.mpi || !capability.mpiLauncher) throw new Error(`MPI ranks are configured (kratos.mpiRanks) but MPI is unavailable: ${capability.mpiReason ?? 'not verified'}. Set kratos.mpiRanks to 0 for a threaded run.`);
      threads = environment.threads || 1;
      const intent = { ranks: environment.mpiRanks!, threadsPerRank: threads, launcher: capability.mpiLauncher };
      if (intent.ranks * threads > report.cpuCount) throw new Error(`${intent.ranks} ranks × ${threads} threads exceed the ${report.cpuCount} available CPUs.`);
      mpiArgs = mpiPlanArgs(intent); solveResources = mpiResources(intent);
    }
    const meshOptions = object(study.meshing) ? JSON.parse(JSON.stringify(study.meshing)) as Json : {};
    const tasks: Task[] = [];
    if (geometryTask) tasks.push(geometryTask);
    if (meshTaskId) tasks.push({ id: meshTaskId, studyId: study.id, runId, kind: 'mesh', resources: { threads: 1, verified: true }, dependencies: geometryTaskId ? [geometryTaskId] : [],
      args: { source: study.source as unknown as Json, output: `${runRoot}/input/${caseStem}.mdpa`, handoff: `${runRoot}/handoff.json`, options: meshOptions, sourceRevision },
      inputRevision: fingerprint({ sourceRevision, meshing: meshOptions, ...(geometry ? { geometry } : {}) }), requiredArtifacts: [`${runRoot}/input/${caseStem}.mdpa`, `${runRoot}/handoff.json`], state: 'waiting' });
    const generationRevision = fingerprint({ mesh: adaptedMesh ? adaptedMesh.taskId : reuseMesh ? study.mesh!.revision : meshTaskId, caseState });
    tasks.push({ id: generateTaskId, studyId: study.id, runId, kind: 'generate', resources: { threads: 1, verified: meshPath.toLowerCase().endsWith('.mdpa') }, dependencies: adaptedMesh ? [adaptedMesh.taskId] : meshTaskId ? [meshTaskId] : [],
      args: { mesh: meshPath, casePath, caseState, problemtype: problemtypeId,
        caseSettingsRevision: fingerprint(study.caseSettings), sourceRevision: study.source.revision,
        ...(adaptedMesh ? { meshProducedBy: 'adapt', adaptTaskId: adaptedMesh.taskId } : {}),
        ...(reuseMesh ? { meshSource: study.mesh as unknown as Json, meshRevision: study.mesh!.revision } : {}) },
      inputRevision: generationRevision, requiredArtifacts: [casePath, `${runRoot}/input/ProjectParameters.json`, `${runRoot}/input/MainKratos.py`], state: 'waiting' });
    tasks.push({ id: solveTaskId, studyId: study.id, runId, kind: 'solve', resources: solveResources, dependencies: [generateTaskId],
      args: { mesh: meshPath, casePath, caseState, problemtype: problemtypeId, runDirectory: `${runRoot}/solve`, runtimeRevision, threads, ...mpiArgs,
        caseSettingsRevision: fingerprint(study.caseSettings), sourceRevision: study.source.revision,
        ...(restartedFrom ? { restartedFrom } : {}),
        ...(adaptedMesh ? { meshProducedBy: 'adapt', adaptTaskId: adaptedMesh.taskId } : {}),
        ...(onNotConverged === 'hold' ? { onNotConverged: 'hold' } : {}),
        ...(guards ? { guards: guards as Json } : {}),
        ...(reuseMesh ? { meshSource: study.mesh as unknown as Json, meshRevision: study.mesh!.revision } : {}) },
      inputRevision: fingerprint({ generationRevision, runtimeRevision }), requiredArtifacts: [], state: 'waiting' });
    // `continue` is the default and stays absent, so existing plans keep their fingerprint.
    const holdNote = onNotConverged === 'hold' && !CONVERGENCE_ADAPTERS[problemtypeId]
      ? `Hold on non-convergence cannot be evaluated for problemtype "${problemtypeId}" (no monitor adapter); dependents will continue.` : undefined;
    // A guard that cannot be evaluated never fires; the preview says so before anything runs.
    let guardNote: string | undefined;
    if (guards && (guards.divergence || guards.plateau)) {
      const unevaluated: string[] = [];
      if (guards.divergence && !CONVERGENCE_ADAPTERS[problemtypeId])
        unevaluated.push(`the divergence guard cannot be evaluated for problemtype "${problemtypeId}" (no monitor adapter)`);
      if (guards.plateau) {
        let monitors = 0;
        try {
          if (study.mesh) {
            const meshFile = resolveReference(store.root, study.mesh);
            const raw: unknown = JSON.parse(await fs.readFile(path.join(path.dirname(meshFile), `${meshStem(meshFile)}.kratosmonitors.json`), 'utf8'));
            if (object(raw) && Array.isArray(raw.monitors)) monitors = raw.monitors.length;
          }
        } catch { /* Previewed as unevaluable below. */ }
        if (!monitors) unevaluated.push('the plateau guard needs saved monitors beside the study mesh; add them before the run');
      }
      if (unevaluated.length) guardNote = `Run guards requested but ${unevaluated.join(' and ')}; those guards will not fire.`;
    }
    return { runId, tasks, problemtypeId, runtime: environment.python, caseState, ...(restartedFrom ? { restartedFrom } : {}), ...(holdNote ? { holdNote } : {}), ...(guardNote ? { guardNote } : {}) };
  }
  /**
   * The documents a study's parameter table resolves against. CAD variable
   * names come from the `.edits.json` sidecar beside the source (an optional
   * override text, so a journal replay validates against the recorded
   * sidecars before they are copied). Absent or broken means none — a
   * binding that names a variable then reports, never guesses.
   */
  private async parameterDocs(store: ProjectStore, study: Study, sidecarText?: string): Promise<ParameterDocs> {
    let text = sidecarText;
    if (text === undefined) {
      try { text = await fs.readFile(`${resolveReference(store.root, study.source)}${CAD_SIDECAR.edits}`, 'utf8'); }
      catch { text = undefined; }
    }
    return { caseSettings: study.caseSettings, meshing: study.meshing, cadVariables: cadVariableNamesFromSidecar(text) };
  }
  /**
   * The single-study plan path every preview shares: resolves the study's
   * parameter table, then builds. Case/meshing targets are already ordinary
   * settings by the time the queue sees them; CAD-variable bindings turn the
   * plan into a geometry row (a private copy with the values set, then mesh →
   * generate → solve), so mesh reuse is refused rather than silently dropped.
   */
  private async buildPlanWithParameters(store: ProjectStore, study: Study, reuseMesh: boolean, baseCaseState: Json, onNotConverged?: 'hold' | 'continue', guards?: RunGuards, sidecarText?: string): Promise<{ built: { runId: string; tasks: Task[]; problemtypeId: string; runtime: string; caseState: Json; holdNote?: string; guardNote?: string }; parameterNote?: string; reuseMesh: boolean }> {
    const params = study.parameters ?? [];
    if (!params.length) {
      return { built: await this.buildQueueTasks(store, study, reuseMesh, baseCaseState, undefined, undefined, onNotConverged, guards), reuseMesh };
    }
    if (study.caseSettings === null || !object(study.caseSettings)) {
      throw new Error('This study has no case settings; set them before planning with parameters.');
    }
    const preview = previewParameters(params, await this.parameterDocs(store, study, sidecarText));
    if (preview.findings.length) {
      throw new Error(`Study parameters cannot be resolved: ${preview.findings.map(f => f.message).join(' ')}`);
    }
    if (Object.keys(preview.variables).length) {
      if (reuseMesh) {
        const names = [...new Set(params.flatMap(p => p.targets).filter(t => t.kind === 'cadVariable').map(t => (t as { name: string }).name))];
        throw new Error(`This study binds CAD document variable(s) ${names.join(', ')} through study parameters; the mesh cannot be reused — regenerate it.`);
      }
      const planStudy = { ...study, meshing: preview.meshing, caseSettings: preview.settings };
      const names = Object.keys(preview.variables);
      return {
        built: await this.buildQueueTasks(store, planStudy, false, preview.settings, { variables: preview.variables }, undefined, onNotConverged, guards),
        parameterNote: `Study parameters bind CAD variable(s) ${names.join(', ')}: the model is copied with those values before meshing.`,
        reuseMesh: false,
      };
    }
    const planStudy = { ...study, meshing: preview.meshing, caseSettings: preview.settings };
    return { built: await this.buildQueueTasks(store, planStudy, reuseMesh, preview.settings, undefined, undefined, onNotConverged, guards), reuseMesh };
  }
  /** The revision a parameter preview and apply are bound to: the proposed table. */
  private parametersRevisionOf(study: Study): string {
    return parametersFingerprint(study.parameters ?? []);
  }
  /**
   * Free bytes on the filesystem holding `dir`. `fs.statfs` first (Node ≥ 18.15,
   * all platforms); a POSIX `df -P` fallback; `undefined` when neither answers,
   * which the estimate records as its own unavailability. Instance field so the
   * budget tests can pin the number instead of the machine's disk.
   */
  private freeDisk: (dir: string) => Promise<number | undefined> = async (dir: string): Promise<number | undefined> => {
    try {
      const stats = await fs.statfs(dir);
      const free = Number(stats.bavail) * Number(stats.bsize);
      return Number.isFinite(free) && free >= 0 ? free : undefined;
    } catch { /* fall through to df */ }
    if (process.platform === 'win32') return undefined;
    try {
      const { stdout } = await promisify(execFile)('df', ['-Pk', dir], { timeout: 5_000 });
      const line = stdout.trim().split(/\r?\n/).pop();
      if (!line) return undefined;
      const cols = line.split(/\s+/);
      if (cols.length < 4) return undefined;
      const freeKiB = Number(cols[3]);
      return Number.isFinite(freeKiB) && freeKiB >= 0 ? freeKiB * 1024 : undefined;
    } catch { return undefined; }
  };
  /** The per-frame measurement for a study's plan: the latest run's result files, else the attached mesh. */
  private async measureFrameBytes(store: ProjectStore, study: Study, plannedFrames: number): Promise<ReturnType<typeof frameBytesFromRun> | ReturnType<typeof frameBytesFromMesh>> {
    const latest = [...study.runs].reverse().find(run => run.artifacts.some(a => a.role === 'result' && a.ownerId === run.id));
    if (latest) {
      let total = 0, counted = 0, missing = 0;
      for (const artifact of latest.artifacts.filter(a => a.role === 'result' && a.ownerId === latest.id)) {
        try {
          const file = resolveReference(store.root, artifact.reference);
          const stat = await fs.stat(file);
          total += stat.size;
          counted++;
        } catch { missing++; }
      }
      if (total > 0) {
        const measured = frameBytesFromRun(total, plannedFrames);
        if (measured) return { ...measured, note: `${measured.note}${missing ? ` (${missing} result file(s) unreadable and skipped)` : ''}` };
      }
    }
    if (study.mesh) {
      try {
        const stat = await fs.stat(resolveReference(store.root, study.mesh));
        return frameBytesFromMesh(stat.size);
      } catch { /* fall through to unavailable */ }
    }
    return undefined;
  }
  /** The plan preview's disk estimate: frames, measured frame size, measured free space. */
  private async outputEstimateFor(store: ProjectStore, study: Study, caseState: Json): Promise<DiskEstimate> {
    const frames = countFrames(caseState);
    const bytes = 'unavailable' in frames ? undefined : await this.measureFrameBytes(store, study, frames.frames);
    const free = await this.freeDisk(store.root);
    return estimateDisk(frames, bytes, free);
  }
  /** Applies one estimate to a preview: refusal above nine tenths, summary plus warning otherwise. */
  private applyBudget(estimate: DiskEstimate, rowNote?: string): string[] {
    if (estimate.available) {
      const refusal = budgetRefusal(estimate);
      if (refusal) throw new Error(rowNote ? `${rowNote} ${refusal}` : refusal);
    }
    const lines = [budgetSummary(estimate)];
    if (estimate.available) {
      const warning = budgetWarning(estimate);
      if (warning) lines.push(warning);
    }
    return lines;
  }
  private async studyParametersRead(studyId: string): Promise<unknown> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const study = this.study(project, studyId);
    const params = parseStudyParameters(study.parameters ?? []);
    const preview = previewParameters(params, await this.parameterDocs(store, study));
    return { studyId: study.id, parameters: params, values: preview.values, rows: preview.rows, findings: preview.findings, parametersRevision: this.parametersRevisionOf(study) };
  }
  /**
   * Previewed parameter edits: without `apply` this shows old → new for every
   * bound target and the first mismatch; with `apply` and the
   * `expectedParametersRevision` from the preview it lands as one
   * revision-bound store write (case settings, meshing, and the table
   * itself — CAD variables are never written to the model, only consumed at
   * plan time). A finding blocks applying; nothing is partially applied.
   */
  private async setStudyParameters(args: Record<string, unknown>): Promise<unknown> {
    const proposed = parseStudyParameters(args.parameters);
    const apply = args.apply === true;
    if (apply && typeof args.expectedParametersRevision !== 'string') {
      throw new Error('expectedParametersRevision (from app__study_parameters) is required to apply.');
    }
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const study = this.study(project, text(args, 'studyId'));
    const preview = previewParameters(proposed, await this.parameterDocs(store, study));
    if (!apply) {
      return { applied: false, rows: preview.rows, findings: preview.findings,
        wouldChange: preview.rows.filter(r => r.status === 'applied').length,
        proposedRevision: parametersFingerprint(proposed),
        note: 'Nothing was written. Re-call with apply=true and expectedParametersRevision to apply.' };
    }
    if (parametersFingerprint(proposed) !== args.expectedParametersRevision) {
      throw new Error('The parameter table changed since it was previewed. Read it again before applying.');
    }
    if (preview.findings.length) {
      throw new Error(`Study parameters cannot be applied: ${preview.findings.map(f => f.message).join(' ')}`);
    }
    return this.change(p => {
      const current = this.study(p, text(args, 'studyId'));
      if (parametersFingerprint(current.parameters ?? []) === parametersFingerprint(proposed) &&
          fingerprint(current.caseSettings) === fingerprint(preview.settings) &&
          fingerprint(current.meshing) === fingerprint(preview.meshing)) {
        return { applied: true, rows: preview.rows, parametersRevision: parametersFingerprint(proposed), note: 'The table already held these values; nothing changed.' };
      }
      current.parameters = structuredClone(proposed);
      current.caseSettings = JSON.parse(JSON.stringify(preview.settings)) as Json;
      current.meshing = JSON.parse(JSON.stringify(preview.meshing)) as Json;
      return { applied: true, rows: preview.rows, parametersRevision: parametersFingerprint(proposed) };
    });
  }
  /** Adds the pre-solve check to a preview built over a study's own settings. */
  private async advised(studyId: string, preview: Promise<Record<string, unknown>>): Promise<Record<string, unknown>> {
    const [result, project] = await Promise.all([preview, this.store().read()]);
    const study = project?.studies.find(s => s.id === studyId);
    return study ? withPreflight(this.store().root, study, Promise.resolve(result)) : result;
  }
  private async previewQueuePlan(studyId: string, reuseMesh: boolean, onNotConverged?: 'hold' | 'continue', guards?: RunGuards): Promise<Record<string, unknown>> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('Create a study before planning a run.');
    const study = this.study(project, studyId);
    const problemtypeId = object(study.caseSettings) && typeof study.caseSettings.problemtypeId === 'string' ? study.caseSettings.problemtypeId : 'structural';
    const problemtype = BUILTIN_PROBLEMTYPES.find(pt => pt.decl.id === problemtypeId);
    if (!problemtype) throw new Error(`Problemtype "${problemtypeId}" has no declared environment requirements or supported queue adapter.`);
    const caseState = study.caseSettings && object(study.caseSettings) ? JSON.parse(JSON.stringify(study.caseSettings)) as Json : JSON.parse(JSON.stringify(defaultCaseState(problemtype.decl))) as Json;
    const bindingNotes: string[] = [];
    const extraGenerateDeps: string[] = [];
    for (const b of study.quantityBindings ?? []) {
      const resolved = resolveQuantityBinding(project.studies, b);
      const pendingSourceSolve = project.queue.tasks.find(
        t => t.studyId === b.sourceStudyId && t.kind === 'solve' && !['succeeded', 'failed', 'cancelled', 'blocked'].includes(t.state)
      );
      if (resolved.state === 'missing') {
        if (!pendingSourceSolve) throw new Error(`Study binding blocked: ${resolved.reason}`);
        extraGenerateDeps.push(pendingSourceSolve.id);
        bindingNotes.push(`Bound ${b.targetPath} waits for study "${b.sourceStudyId}" solve task ${pendingSourceSolve.id}`);
      } else {
        // Apply resolved value into caseState copy for the plan without mutating stored study.caseSettings.
        const slot = settingSlot(caseState, b.targetPath);
        if (slot) slot.holder[slot.key] = resolved.value;
        if (pendingSourceSolve) extraGenerateDeps.push(pendingSourceSolve.id);
        bindingNotes.push(`Bound ${b.targetPath} = ${resolved.value} (from study "${resolved.sourceStudyName}")`);
      }
    }
    const plan = await this.buildPlanWithParameters(store, study, reuseMesh, caseState, onNotConverged, guards);
    const built = plan.built;
    if (extraGenerateDeps.length > 0) {
      const genTask = built.tasks.find(t => t.kind === 'generate');
      if (genTask) {
        for (const dep of extraGenerateDeps) {
          if (!genTask.dependencies.includes(dep)) genTask.dependencies.push(dep);
        }
      }
    }
    const estimate = await this.outputEstimateFor(store, study, built.caseState);
    const estimateLines = this.applyBudget(estimate);
    const regionCarryOver = !plan.reuseMesh && built.tasks.some(t => t.kind === 'mesh')
      ? await this.previewRegionCarryOver(store, study)
      : undefined;
    const renameCandidates = regionCarryOver?.regions.filter(row => row.possibleRename).length ?? 0;
    const carryNote = regionCarryOver?.available && regionCarryOver.lost > 0
      ? `Region carry-over before export: ${regionCarryOver.lost} referenced region(s) missing from the predicted CAD export${renameCandidates ? ` (${renameCandidates} rename candidate(s) — review before applying)` : ''}; check app__study_region_references after the export.`
      : undefined;
    const advice = await planAdvice(store.root, project.studies.flatMap(s => s.runs), study, built.caseState, built.tasks.find(t => t.kind === 'solve')?.args.threads, plan.reuseMesh);
    const previewId = randomUUID();
    const studyRevision = studyInputFingerprint(study);
    const summary = [...advice.before, `${built.tasks.length} tasks: ${built.tasks.map(t => t.kind).join(' → ')}`, `Run directory: .kkss/runs/${built.runId}`, `Problemtype: ${built.problemtypeId}`, `Python: ${built.runtime}`, solveSummary(built.tasks.find(t => t.kind === 'solve')), ...(plan.parameterNote ? [plan.parameterNote] : []), ...bindingNotes, ...(built.holdNote ? [built.holdNote] : []), ...(built.guardNote ? [built.guardNote] : []), ...(carryNote ? [carryNote] : []), ...estimateLines, advice.after, 'One solve and one preparation task may overlap within the CPU budget.'];
    this.previews.set(previewId, { projectRevision: project.revision, studyRevision, studyId, tasks: built.tasks, summary });
    while (this.previews.size > 25) this.previews.delete(this.previews.keys().next().value!);
    return { previewId, studyId, runId: built.runId, tasks: built.tasks, summary, runCount: 1, reuseMesh: plan.reuseMesh, outputEstimate: estimate, runtimeEstimate: advice.runtimeEstimate, ...(advice.preflight ? { preflight: advice.preflight } : {}), ...(regionCarryOver ? { regionCarryOver } : {}) };
  }
  /**
   * Continue a stopped or finished run from its restart files (roadmap item:
   * continue a stopped run from Home). The continue is an ordinary previewed
   * plan over a NEW study — a duplicate of the source study whose case settings
   * carry `restart.from` (the mesh generator resolves it against the new case
   * directory and refuses with its own reasons at generation time: mesh hash,
   * run receipt, restart files). The plan is refused here, with the reason,
   * when the obvious preconditions already fail: mesh reuse (a restart needs
   * the source run's mesh byte for byte), a problemtype without restart
   * support, a source run that is not terminal, no restart files, a label the
   * source did not write, or a mesh revision that differs from the study's.
   * The new study is persisted only when the preview is enqueued (the sweep
   * precedent), and its solve task carries the frozen predecessor identity.
   */
  private async previewContinueQueue(studyId: string, from: { runId: string; label?: number }, onNotConverged?: 'hold' | 'continue', guards?: RunGuards): Promise<Record<string, unknown>> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('Create a study before planning a run.');
    const source = this.study(project, studyId);
    const problemtypeId = object(source.caseSettings) && typeof source.caseSettings.problemtypeId === 'string' ? source.caseSettings.problemtypeId : 'structural';
    if (!supportsRestart(problemtypeId)) throw new Error(`Restart is not available for the "${problemtypeId}" problemtype (supported: structural, fluid, convectionDiffusion).`);
    const run = source.runs.find(row => row.id === from.runId);
    if (!run) throw new Error('Pick one of this study\'s runs to continue.');
    if (!['succeeded', 'failed', 'cancelled'].includes(run.state)) throw new Error(`The source run is ${run.state}; only a run that has ended can be continued.`);
    const runDir = path.resolve(store.root, run.directory, 'solve');
    const labels = listRestartLabels(runDir);
    if (!labels.length) throw new Error(`Run ${from.runId.slice(0, 8)} wrote no restart files. Run the source with restart saving turned on, then continue from it.`);
    const label = from.label ?? labels[labels.length - 1];
    if (!labels.includes(label)) throw new Error(`The source run has no restart label ${label} (it wrote: ${labels.join(', ')}).`);
    if (source.mesh && run.meshRevision !== source.mesh.revision) {
      throw new Error('The source run used a different mesh than this study\'s current one (node and element order must match for a restart). Re-meshing cannot continue a run.');
    }
    if (studyBindsCadVariables(source.parameters)) {
      throw new Error('This study binds CAD document variables through study parameters; a restart needs the source run\'s mesh byte for byte. Remove the bindings to continue this run.');
    }
    if ((source.parameters ?? []).length) {
      const continuedPreview = previewParameters(source.parameters ?? [], await this.parameterDocs(store, source));
      if (continuedPreview.findings.length) {
        throw new Error(`Study parameters cannot be resolved: ${continuedPreview.findings.map(f => f.message).join(' ')}`);
      }
    }
    const continued = duplicateStudy(source, `${source.name} continued`, true);
    const built = await this.buildQueueTasks(store, continued, true, continued.caseSettings, undefined, { sourceRunId: run.id, label }, onNotConverged, guards);
    const previewId = randomUUID();
    // The preview record anchors on the SOURCE study (which exists) so the
    // enqueue-time revision check validates it; the new study rides `studies`
    // and is persisted only when the preview is enqueued (the sweep precedent).
    const studyRevision = studyInputFingerprint(source);
    const summary = [
      `Continues run ${run.id.slice(0, 8)} from restart label ${label} into a new study "${continued.name}".`,
      `${built.tasks.length} tasks: ${built.tasks.map(t => t.kind).join(' → ')}`,
      `Run directory: .kkss/runs/${built.runId}`,
      ...(built.holdNote ? [built.holdNote] : []),
      ...(built.guardNote ? [built.guardNote] : []),
      ...this.applyBudget(await this.outputEstimateFor(store, source, built.caseState)),
      'The mesh generator re-checks the restart source against the new case (mesh hash, run receipt, restart files) at generation time and refuses with its reason.',
    ];
    this.previews.set(previewId, { projectRevision: project.revision, studyRevision, studyId: source.id, tasks: built.tasks, summary, studies: [continued] });
    while (this.previews.size > 25) this.previews.delete(this.previews.keys().next().value!);
    return { previewId, studyId: continued.id, sourceStudyId: source.id, runId: built.runId, tasks: built.tasks, summary, runCount: 1, reuseMesh: true, restartedFrom: built.restartedFrom };
  }
  /** Derived retry: a NEW study over the source's mesh whose case settings carry the diagnosis' reviewed diff; previewed only, the original run and study are untouched. */
  private async previewDerivedRetry(studyId: string, runId: string, changes?: { path: string; to: unknown }[]): Promise<Record<string, unknown>> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('Create a study before planning a run.');
    const source = this.study(project, studyId);
    const run = source.runs.find(r => r.id === runId);
    if (!run) throw new Error('Pick one of this study\'s runs to retry.');
    const diagnosis = diagnoseRun(withEvidence(run, (await this.buildRunReview(studyId, runId)).review.evidence));
    const edits = (changes ?? diagnosis.retry.changes.map(c => ({ path: c.path, to: c.to })));
    if (!edits.length) throw new Error(`No settings change is proposed for this run (${diagnosis.cause}); nothing to derive.`);
    const settings = structuredClone(source.caseSettings) as Record<string, any>;
    const diff: string[] = [];
    for (const edit of edits) {
      const keys = edit.path.split('.');
      if (keys.some(k => ['__proto__', 'constructor', 'prototype'].includes(k))) throw new Error(`Unsafe setting path "${edit.path}".`);
      let node: any = settings;
      for (const k of keys.slice(0, -1)) { node = node?.[k]; }
      const last = keys[keys.length - 1];
      if (!node || typeof node !== 'object' || !(last in node)) throw new Error(`The study has no setting "${edit.path}" to change.`);
      diff.push(`${edit.path}: ${JSON.stringify(node[last])} → ${JSON.stringify(edit.to)}`);
      node[last] = edit.to;
    }
    const derived = duplicateStudy(source, `${source.name} retry`, true, settings);
    const built = await this.buildQueueTasks(store, derived, true, derived.caseSettings);
    const previewId = randomUUID();
    const summary = [`Derived retry of run ${run.id.slice(0, 8)} (${diagnosis.cause}) into a new study "${derived.name}"; the original run and study are unchanged.`, ...diff,
      `${built.tasks.length} tasks: ${built.tasks.map(t => t.kind).join(' → ')}`, `Run directory: .kkss/runs/${built.runId}`];
    this.previews.set(previewId, { projectRevision: project.revision, studyRevision: studyInputFingerprint(source), studyId: source.id, tasks: built.tasks, summary, studies: [derived] });
    while (this.previews.size > 25) this.previews.delete(this.previews.keys().next().value!);
    return { previewId, studyId: derived.id, sourceStudyId: source.id, runId: built.runId, tasks: built.tasks, summary, runCount: 1, reuseMesh: true, diagnosis: { cause: diagnosis.cause, summary: diagnosis.summary } };
  }
  private differencePair(project: Project, studyId: string, otherId: string) {
    const base = this.study(project, studyId), other = this.study(project, otherId);
    if (!base.mesh || base.mesh.revision !== other.mesh?.revision) throw new Error('Both studies need the same attached mesh, so that a setting change can be applied alone.');
    const changes = settingChanges(base.caseSettings, other.caseSettings);
    if (!changes.length) throw new Error('The two studies have the same case settings.');
    if (changes.length > 49) throw new Error(`${changes.length} settings differ; at most 49 can be tried one at a time.`);
    return { base, other, changes };
  }
  /** One solve per changed setting, each applied alone (differenceBreakdown.ts). */
  private async previewDifference(studyId: string, otherId: string): Promise<Record<string, unknown>> {
    const project = await this.store().read();
    if (!project) throw new Error('No project studies.');
    const { base, changes } = this.differencePair(project, studyId, otherId);
    if (changes.length < 2) throw new Error('Only one setting differs, so it explains the whole difference.');
    const preview = await this.previewVariantQueue(base.id, true, changes.map(c => ({ name: `${base.name} only ${c.label}`, settings: applyChange(base.caseSettings, c) })));
    (preview.summary as string[]).unshift(`${changes.length} solves, one for each changed setting alone:`, ...changes.map(c => `${c.label}: ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`));
    return preview;
  }
  private async explainDifference(args: Record<string, unknown>): Promise<unknown> {
    const project = await this.store().read();
    if (!project) throw new Error('No project studies.');
    const { base, other, changes } = this.differencePair(project, text(args, 'studyId'), text(args, 'otherStudyId'));
    const want = { field: text(args, 'field'), component: text(args, 'component'), ...Object.fromEntries(['region', 'reduction', 'unit'].filter(k => typeof args[k] === 'string').map(k => [k, args[k] as string])) };
    const valueOf = async (study: Study): Promise<{ value: number | null; reason?: string }> => {
      const run = [...study.runs].reverse().find(r => r.state === 'succeeded');
      if (!run) return { value: null, reason: 'No succeeded run.' };
      const value = latestValue((await this.buildRunReview(study.id, run.id)).review.evidence.quantities ?? [], want);
      return value === null ? { value, reason: 'The quantity is not saved on its run.' } : { value };
    };
    const [from, to] = [await valueOf(base), await valueOf(other)];
    if (from.value === null || to.value === null) throw new Error('Save the quantity on a succeeded run of both studies first.');
    const alone = [];
    for (const change of changes) {
      const settings = applyChange(base.caseSettings, change);
      const variant = project.studies.find(s => s.parentId === base.id && s.id !== other.id && fingerprint(s.caseSettings) === fingerprint(settings));
      alone.push({ label: change.label, ...(changes.length === 1 ? { value: to.value } : variant ? await valueOf(variant) : { value: null, reason: 'No study applies this change alone.' }) });
    }
    return { studyId: base.id, otherStudyId: other.id, quantity: want, ...breakdown(from.value, to.value, alone) };
  }
  /** Applied load against the reactions of a finished run (loadBalance.ts). Read-only. */
  private async checkRun(studyId: string, runId: string): Promise<unknown> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const study = this.study(project, studyId), run = study.runs.find(r => r.id === runId);
    if (!run || run.state !== 'succeeded') throw new Error('Pick a succeeded run of this study.');
    const done = async (load: Record<string, unknown>) => ({ studyId, runId, checks: [{ id: 'load-balance', ...load }, await this.checkMeshChange(study, run)] });
    const skipped = (reason: string) => done({ status: 'could-not-check', reason });
    try {
      if (!study.mesh || study.mesh.revision !== run.meshRevision) throw new Error('The mesh this run used is no longer the attached one.');
      const mesh = await readPreflightMesh(resolveReference(store.root, study.mesh));
      if (mesh.mdpaText === undefined) throw new Error(mesh.meshUnavailableReason);
      const geometry = parseMdpaGeometry(mesh.mdpaText);
      const thermal = object(run.settings) && run.settings.problemtypeId === 'convectionDiffusion';
      const heat = thermal ? appliedHeat(run.settings, geometry) : undefined;
      const applied = heat ? { force: [heat.power, 0, 0] as [number, number, number], sources: heat.sources } : appliedForce(run.settings, geometry);
      const results = run.artifacts.filter(a => a.role === 'result' && a.ownerId === run.id).sort((a, b) => a.reference.path.localeCompare(b.reference.path, undefined, { numeric: true }));
      const last = results.at(-1);
      if (!last) throw new Error('The run has no result file.');
      const file = resolveReference(store.root, last.reference);
      if (await fileRevision(file) !== last.reference.revision) throw new Error('The result file changed after the run.');
      const sum = async (field: string, component: string, unit: string) => {
        const raw = await this.invokeMcp('mesh__case_evaluate_quantity', { path: file, runId: run.id, field, kind: 'Nodal', component, region: 'global', reduction: 'sum', unit, time: 0 });
        const value = object(raw.quantity) ? raw.quantity.value : null;
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`The result holds no ${field} values; add ${field} to the output variables.`);
        return value;
      };
      const reactions: number[] = thermal ? [await sum('REACTION_FLUX', 'scalar', 'W'), 0, 0] : [await sum('REACTION', 'x', 'N'), await sum('REACTION', 'y', 'N'), await sum('REACTION', 'z', 'N')];
      return await done({ ...balance(applied.force, reactions as [number, number, number]), ...(thermal ? { heat: true, unit: 'W' } : {}), loads: applied.sources, resultFile: last.reference.path, resultRevision: last.reference.revision, region: 'global' });
    } catch (error) { return skipped(error instanceof Error ? error.message : String(error)); }
  }
  private async checkMeshChange(study: Study, run: Run): Promise<MeshChange> {
    const same = fingerprint(run.settings);
    const comparable = [run, ...[...study.runs].reverse().filter(r => r.id !== run.id && r.state === 'succeeded' && r.meshElements && fingerprint(r.settings) === same)].slice(0, 8);
    const levels: MeshLevel[] = [];
    for (const r of run.meshElements ? comparable : []) {
      const quantities = (await this.buildRunReview(study.id, r.id)).review.evidence.quantities ?? [];
      levels.push({ runId: r.id, meshRevision: r.meshRevision, elements: r.meshElements!, quantities });
    }
    if (!levels.length) return { id: 'mesh-change', status: 'could-not-check', reason: 'The run does not record its element count.' };
    const meshing = object(study.meshing) ? study.meshing : {};
    return meshChange(levels, meshing.dimension === 2 ? 2 : 3);
  }
  /** A NEW study over the same mesh with every load doubled (knownEffect.ts). */
  private async previewDoubledLoads(studyId: string): Promise<Record<string, unknown>> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('Create a study before planning a run.');
    const source = this.study(project, studyId);
    const doubled = doubleLoads(source.caseSettings);
    const derived = duplicateStudy(source, `${source.name} doubled loads`, true, doubled.settings as Record<string, any>);
    const built = await this.buildQueueTasks(store, derived, true, derived.caseSettings);
    const previewId = randomUUID();
    const summary = ['A copy with every load and prescribed movement doubled; the original is unchanged.', ...doubled.changes,
      'Expected: displacements, reactions and stresses double. Evaluate the same quantities on both runs, then check the copy.',
      `${built.tasks.length} tasks: ${built.tasks.map(t => t.kind).join(' → ')}`, `Run directory: .kkss/runs/${built.runId}`];
    this.previews.set(previewId, { projectRevision: project.revision, studyRevision: studyInputFingerprint(source), studyId: source.id, tasks: built.tasks, summary, studies: [derived] });
    while (this.previews.size > 25) this.previews.delete(this.previews.keys().next().value!);
    return { previewId, studyId: derived.id, sourceStudyId: source.id, runId: built.runId, tasks: built.tasks, summary, runCount: 1, reuseMesh: true };
  }
  /** A new study on a copy of the mesh turned 90° about Z, with the loads turned too (turnedCopy.ts). */
  private async createTurnedCopy(studyId: string, transform: Copy = 'turn'): Promise<unknown> {
    return this.change(async (p, store) => {
      const source = this.study(p, studyId);
      if (!source.mesh || (await readiness(store.root, source)).mesh !== 'ready') throw new Error('The study needs a current mesh.');
      const file = resolveReference(store.root, source.mesh);
      if (!file.toLowerCase().endsWith('.mdpa')) throw new Error('Only MDPA meshes can be turned here.');
      const turned = copySettings(source.caseSettings, transform);
      const how = { turn: ['turned 90°', 'Every node: (x, y, z) → (−y, x, z).'], mirror: ['mirrored', 'Every node: (x, y, z) → (−x, y, z); element node order reversed.'], millimetres: ['in millimetres', 'Every node coordinate × 1000 (mm, N, t, s; stress in MPa).'] }[transform];
      const copy = duplicateStudy(source, `${source.name} ${how[0]}`, true, turned.settings as Record<string, any>);
      const target = path.join(store.root, '.kkss', 'sources', `${copy.id}-turned.mdpa`);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await writeFileAtomic(target, copyMdpa(await fs.readFile(file, 'utf8'), transform));
      copy.mesh = reference(store.root, target, await fileRevision(target));
      copy.caseMeshRevision = copy.mesh.revision;
      delete copy.handoff; delete copy.intent;
      p.studies.push(copy);
      return { studyId: copy.id, name: copy.name, changes: [how[1], ...turned.changes], note: 'Run it, save the same quantities (both x and y for a component), then use the turned check. Re-meshing this copy from its geometry would undo the turn.' };
    });
  }
  private async checkTurned(studyId: string, runId: string): Promise<unknown> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const copy = this.study(project, studyId), run = copy.runs.find(r => r.id === runId);
    const parent = project.studies.find(s => s.id === copy.parentId);
    if (!run || run.state !== 'succeeded' || !parent?.mesh || !copy.mesh) throw new Error('Pick a succeeded run of a turned copy.');
    const read = (ref: Study['source']) => fs.readFile(resolveReference(store.root, ref), 'utf8');
    const [original, changed] = [await read(parent.mesh), await read(copy.mesh)];
    const transform = (['turn', 'mirror', 'millimetres'] as const).find(kind => {
      try { return copyMdpa(original, kind) === changed; } catch { return false; }
    });
    const meshIsTurned = run.meshRevision === copy.mesh.revision && !!transform;
    const source = !transform ? undefined : [...parent.runs].reverse().find(r => r.state === 'succeeded' && r.meshRevision === parent.mesh!.revision && fingerprint(copySettings(r.settings, transform!).settings) === fingerprint(run.settings));
    if (!meshIsTurned || !source) throw new Error('This run is not the turned twin of a succeeded run of its original.');
    const quantities = async (s: string, r: string) => (await this.buildRunReview(s, r)).review.evidence.quantities ?? [];
    return { studyId, runId, originalStudyId: parent.id, originalRunId: source.id, ...compareCopy(await quantities(parent.id, source.id), await quantities(studyId, runId), transform!) };
  }
  private async compareReference(args: Record<string, unknown>): Promise<unknown> {
    const studyId = text(args, 'studyId'), runId = text(args, 'runId');
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project.');
    const run = this.study(project, studyId).runs.find(r => r.id === runId);
    if (run?.state !== 'succeeded') throw new Error('Pick a succeeded run of this study.');
    const result = run.artifacts.filter(a => a.role === 'result' && a.reference.path.endsWith('.vtk'))
      .sort((a, b) => a.reference.path.localeCompare(b.reference.path, undefined, { numeric: true })).at(-1)?.reference;
    if (!result) throw new Error('That run has no VTK result to compare.');
    const resultPath = resolveReference(store.root, result), referencePath = path.resolve(store.root, text(args, 'referencePath'));
    if (await fileRevision(resultPath) !== result.revision) throw new Error('The result file has changed since the run.');
    const revision = await fileRevision(referencePath).catch(() => { throw new Error(`Cannot read ${referencePath}.`); });
    const call = (name: string, input: Record<string, unknown>) => this.invokeMcp(name, input);
    const outputPath = path.join(store.root, '.kkss', 'runs', runId, 'compare', `${text(args, 'field').replace(/[^A-Za-z0-9_]/g, '_')}-${revision.slice(0, 8)}.vtk`);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    const compared = await compareWithReference(call, { outputPath, resultPath, referencePath, field: text(args, 'field'), referenceField: text(args, 'referenceField'), unit: text(args, 'unit'), referenceUnit: text(args, 'referenceUnit') });
    if (await fileRevision(referencePath) !== revision) throw new Error('The reference file changed while it was read. Try again.');
    const comparison: ReferenceComparison = { comparedAt: Date.now(), result: structuredClone(result), reference: reference(store.root, referencePath, revision), ...compared,
      ...(compared.differenceFile ? { differenceFile: path.relative(store.root, compared.differenceFile).split(path.sep).join('/') } : {}) };
    await this.change(p => {
      const target = this.study(p, studyId).runs.find(r => r.id === runId);
      if (!target) throw new Error('The run is gone.');
      target.references = [...(target.references ?? []).filter(c => c.reference.path !== comparison.reference.path || c.field !== comparison.field), comparison].slice(-10);
    });
    return { studyId, runId, comparison, summary: describeReference(comparison) };
  }
  private async copyRunHost(args: Record<string, unknown>): Promise<CopyRunHost> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project.');
    return { root: store.root, study: this.study(project, text(args, 'studyId')), call: (name, input) => this.invokeMcp(name, input), environment: this.deps.environment() };
  }
  /** A new transient study that starts from a solved steady one (transientStart.ts). */
  private async transientStudy(studyId: string, runId: string, timeStep: number, endTime: number): Promise<unknown> {
    const { review } = await this.buildRunReview(studyId, runId);
    if (review.evidence.convergence.state === 'diverged') throw new Error('That run did not converge, so nothing was created.');
    return this.change(async (p, store) => {
      const source = this.study(p, studyId), run = source.runs.find(r => r.id === runId);
      if (run?.state !== 'succeeded') throw new Error('Pick a succeeded run of this study.');
      if (!source.mesh || run.meshRevision !== source.mesh.revision) throw new Error('The study mesh has changed since that run; solve the study again.');
      const results = run.artifacts.filter(a => a.role === 'result' && a.reference.path.endsWith('.vtk'))
        .sort((a, b) => a.reference.path.localeCompare(b.reference.path, undefined, { numeric: true }));
      const result = results.at(-1), previous = results.at(-2);
      if (!result) throw new Error('That run has no VTK result to start from.');
      const file = resolveReference(store.root, result.reference);
      if (await fileRevision(file) !== result.reference.revision) throw new Error('The result file has changed since the run.');
      const header = await fs.readFile(file, 'latin1');
      for (const field of startFields(run.settings)) if (!new RegExp(`(^|\\s)${field} `, 'm').test(header)) throw new Error(`The result has no ${field} field. Add it to the output of this study and solve again.`);
      const settled = !startFields(run.settings).includes('VELOCITY') ? ''
        : settledNote(previous && flowChange(await fs.readFile(resolveReference(store.root, previous.reference), 'latin1'), header));
      const settings = transientFromSteady(run.settings, sourcePath(store.root, file), timeStep, endTime);
      const copy = duplicateStudy(source, `${source.name} then transient`, true, settings as Record<string, any>);
      if (startsInMesh(run.settings)) await attachStartingMesh(store.root, copy, file);
      copy.startsFrom = { studyId, runId, result: structuredClone(result.reference) };
      p.studies.push(copy);
      return { studyId: copy.id, name: copy.name, startsFrom: { studyId, runId, result: result.reference.path, revision: result.reference.revision },
        convergence: review.evidence.convergence.state, note: 'Loads and supports are the same (a load that ramps up with time ramps up again); change them on the new study, then plan and run it. The mesh is the same, so no value is interpolated.' + (startsInMesh(run.settings) ? ' The starting displacements are stored in the new study’s mesh; meshing it again from the geometry would drop them. It starts at rest: with unchanged loads nothing moves, so change a load to make it swing.' : '') + settled };
    });
  }
  /** One solve per planted mistake that the pre-solve check misses, on fresh copies. */
  private async previewPlanted(studyId: string): Promise<Record<string, unknown>> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('Create a study before planning a run.');
    const source = this.study(project, studyId);
    const missed = await studyMissedCopies(store.root, source);
    if (!missed.length) return { studyId, runCount: 0, note: 'The pre-solve check notices every planted mistake, so there is nothing to solve.' };
    const studies: Study[] = [], tasks: Task[] = [], variants: { studyId: string; runId: string }[] = [];
    for (const mistake of missed) {
      const copy = duplicateStudy(source, `${source.name} planted: ${mistake.id}`, true, mistake.settings as Record<string, any>);
      if (source.limits) copy.limits = structuredClone(source.limits);
      const built = await this.buildQueueTasks(store, copy, true, copy.caseSettings);
      tasks.push(...built.tasks);
      variants.push({ studyId: copy.id, runId: built.runId });
      studies.push(copy);
    }
    const previewId = randomUUID();
    const summary = ['Copies of the study, each with one mistake the pre-solve check does not notice; the original is unchanged.',
      ...missed.map(m => `· ${m.description}`), `${missed.length} solves. Then score them against the original run.`];
    this.previews.set(previewId, { projectRevision: project.revision, studyRevision: studyInputFingerprint(source), studyId: source.id, tasks, summary, studies });
    while (this.previews.size > 25) this.previews.delete(this.previews.keys().next().value!);
    return { previewId, studyId: source.id, tasks, summary, variants, runCount: missed.length, reuseMesh: true };
  }
  /** Did the run review of each broken copy say something the original's did not? */
  private async scorePlanted(studyId: string): Promise<unknown> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const source = this.study(project, studyId);
    const missed = await studyMissedCopies(store.root, source);
    const original = [...source.runs].reverse().find(r => r.state === 'succeeded' && fingerprint(r.settings) === fingerprint(source.caseSettings));
    if (!original) throw new Error('Solve the study as it is first, and save the quantities its limits use.');
    const saved = original.evidence?.quantities ?? [];
    const mistakes = [];
    for (const mistake of missed) {
      const copy = [...project.studies].reverse().find(s => s.parentId === source.id && fingerprint(s.caseSettings) === fingerprint(mistake.settings));
      const run = copy?.runs.at(-1);
      const row = { id: mistake.id, description: mistake.description };
      if (!copy || !run || run.state !== 'succeeded') {
        mistakes.push({ ...row, outcome: run && (run.state === 'failed' || run.state === 'cancelled') ? 'solve-failed' : 'not-run', noticed: [] });
        continue;
      }
      const have = new Set((run.evidence?.quantities ?? []).map(q => fingerprint([q.field, q.component, q.region, q.reduction, q.time])));
      for (const q of saved.filter(q => !have.has(fingerprint([q.field, q.component, q.region, q.reduction, q.time])))) {
        try { await this.evaluateRunQuantity({ studyId: copy.id, runId: run.id, field: q.field, kind: q.kind, component: q.component, region: q.region, reduction: q.reduction, unit: q.unit, time: q.time }); }
        catch { /* A quantity that cannot be evaluated leaves its limit not assessed. */ }
      }
      const noticed = noticedByReview((await this.buildRunReview(source.id, original.id)).review, (await this.buildRunReview(copy.id, run.id)).review);
      mistakes.push({ ...row, outcome: noticed.length ? 'noticed' : 'missed', noticed });
    }
    return { studyId, originalRunId: original.id, mistakes, limits: source.limits?.length ?? 0,
      note: source.limits?.length ? 'Noticed means a limit read worse or the review raised a new warning. It does not mean the review would have told you the cause.' : 'The study has no limits, so the review has little to notice a wrong value with. Add limits and score again.' };
  }
  /** Compares a doubled-loads run with the parent run it was doubled from. */
  private async checkDoubledLoads(studyId: string, runId: string): Promise<unknown> {
    const project = await this.store().read();
    if (!project) throw new Error('No project studies.');
    const copy = this.study(project, studyId), run = copy.runs.find(r => r.id === runId);
    const parent = project.studies.find(s => s.id === copy.parentId);
    const source = run && [...(parent?.runs ?? [])].reverse().find(r => r.state === 'succeeded' && r.meshRevision === run.meshRevision && isDoubledCopy(r.settings, run.settings));
    if (!run || run.state !== 'succeeded' || !parent || !source) throw new Error('Pick a succeeded run of a doubled-loads copy whose original has a succeeded run on the same mesh.');
    const quantities = async (s: string, r: string) => (await this.buildRunReview(s, r)).review.evidence.quantities ?? [];
    return { studyId, runId, originalStudyId: parent.id, originalRunId: source.id, ...compareDoubled(await quantities(parent.id, source.id), await quantities(studyId, runId)) };
  }
  /**
   * Adaptive-refinement loop (roadmap item: adaptive-refinement study): the
   * first cycle is the source study's ordinary plan; every later cycle is a
   * fresh study whose mesh is produced by an `adapt` preparation task reading
   * the predecessor solve's result artifact. The chain is ordinary queue
   * dependencies (adapt depends on the predecessor solve; generate depends on
   * adapt), so a failed or uncertain cycle blocks the rest instead of feeding
   * forward. Nothing is persisted until the preview is enqueued.
   */
  private async previewAdaptiveQueue(studyId: string, reuseMesh: boolean, cycles: number, adapt: { variable: string; mode?: 'error' | 'hessian'; hMin: number; hMax: number; targetElements?: number; maxElements?: number }, onNotConverged?: 'hold' | 'continue', guards?: RunGuards, stop?: AdaptiveStopSpec): Promise<Record<string, unknown>> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('Create a study before planning an adaptive loop.');
    if (!Number.isInteger(cycles) || cycles < 1 || cycles > 10) throw new Error('cycles must be an integer from 1 to 10 (the maximum number of solves).');
    if (!adapt.variable?.trim()) throw new Error('adapt.variable must name the Nodal result field to adapt to.');
    if (adapt.mode !== undefined && adapt.mode !== 'error' && adapt.mode !== 'hessian') throw new Error('adapt.mode must be "error" or "hessian".');
    if (!Number.isFinite(adapt.hMin) || adapt.hMin <= 0) throw new Error('adapt.hMin must be a finite positive number.');
    if (!Number.isFinite(adapt.hMax) || adapt.hMax < adapt.hMin) throw new Error('adapt.hMax must be finite and at least hMin.');
    if (adapt.targetElements !== undefined && (!Number.isInteger(adapt.targetElements) || adapt.targetElements < 1)) throw new Error('adapt.targetElements must be a positive integer.');
    if (adapt.maxElements !== undefined && (!Number.isInteger(adapt.maxElements) || adapt.maxElements < 1)) throw new Error('adapt.maxElements must be a positive integer.');
    if (adapt.targetElements !== undefined && adapt.maxElements !== undefined && adapt.targetElements > adapt.maxElements) throw new Error('adapt.targetElements cannot exceed adapt.maxElements.');
    let frozenStop: AdaptiveStopSpec | undefined;
    if (stop) {
      if (!stop.field?.trim()) throw new Error('stopQuantity.field must name the result field to evaluate between cycles.');
      if (!['Nodal', 'Elemental', 'Conditional'].includes(stop.kind)) throw new Error('stopQuantity.kind must be Nodal, Elemental or Conditional.');
      if (!ADAPT_STOP_COMPONENTS.includes(stop.component)) throw new Error(`stopQuantity.component must be one of ${ADAPT_STOP_COMPONENTS.join(', ')}.`);
      if (!ADAPT_STOP_REDUCTIONS.includes(stop.reduction)) throw new Error(`stopQuantity.reduction must be one of ${ADAPT_STOP_REDUCTIONS.join(', ')}.`);
      if (!stop.unit?.trim()) throw new Error('stopQuantity.unit must declare the quantity unit explicitly.');
      if (stop.time !== undefined && (typeof stop.time !== 'number' || !Number.isFinite(stop.time))) throw new Error('stopQuantity.time must be a finite number when given.');
      if (stop.timeStep !== undefined && (!Number.isInteger(stop.timeStep) || stop.timeStep < 0)) throw new Error('stopQuantity.timeStep must be a non-negative integer when given.');
      if (stop.time !== undefined && stop.timeStep !== undefined) throw new Error('Give either stopQuantity.time or stopQuantity.timeStep, not both.');
      const hasAbs = stop.tolerance !== undefined, hasRel = stop.relativeTolerance !== undefined;
      if (hasAbs === hasRel) throw new Error('Give exactly one of tolerance (absolute change) or relativeTolerance (fraction of the previous value).');
      if (hasAbs && (!Number.isFinite(stop.tolerance) || stop.tolerance! < 0)) throw new Error('tolerance must be a finite number >= 0.');
      if (hasRel && (!Number.isFinite(stop.relativeTolerance) || stop.relativeTolerance! < 0)) throw new Error('relativeTolerance must be a finite number >= 0.');
      frozenStop = {
        field: stop.field.trim(), kind: stop.kind, component: stop.component,
        region: stop.region?.trim() ? stop.region.trim() : 'global',
        reduction: stop.reduction, unit: stop.unit.trim(),
        ...(stop.time !== undefined ? { time: stop.time } : {}),
        ...(stop.timeStep !== undefined ? { timeStep: stop.timeStep } : {}),
        ...(stop.tolerance !== undefined ? { tolerance: stop.tolerance } : {}),
        ...(stop.relativeTolerance !== undefined ? { relativeTolerance: stop.relativeTolerance } : {}),
      };
    }
    const source = this.study(project, studyId);
    if (studyBindsCadVariables(source.parameters)) {
      throw new Error('This study binds CAD document variables through study parameters; an adaptive loop needs the adapted mesh, so remove the bindings or plan the geometry sweep separately.');
    }
    const problemtypeId = object(source.caseSettings) && typeof source.caseSettings.problemtypeId === 'string' ? source.caseSettings.problemtypeId : 'structural';
    const decl = BUILTIN_PROBLEMTYPES.find(pt => pt.decl.id === problemtypeId)?.decl;
    if (!decl) throw new Error(`Problemtype "${problemtypeId}" has no declared case schema.`);
    const baseCaseState: Json = source.caseSettings && object(source.caseSettings) ? JSON.parse(JSON.stringify(source.caseSettings)) as Json : JSON.parse(JSON.stringify(defaultCaseState(decl))) as Json;
    const first = await this.buildPlanWithParameters(store, source, reuseMesh, baseCaseState, onNotConverged, guards);
    const tasks: Task[] = [...first.built.tasks];
    const studies: Study[] = [];
    const chain: { study: Study; runId: string; solveTaskId: string }[] = [];
    const firstSolve = first.built.tasks.find(t => t.kind === 'solve')!;
    chain.push({ study: source, runId: first.built.runId, solveTaskId: firstSolve.id });
    const stem = meshStem(String(firstSolve.args.mesh));
    const frozenAdapt = {
      variable: adapt.variable.trim(),
      mode: adapt.mode ?? 'error',
      hMin: adapt.hMin,
      hMax: adapt.hMax,
      ...(adapt.targetElements !== undefined ? { targetElements: adapt.targetElements } : {}),
      ...(adapt.maxElements !== undefined ? { maxElements: adapt.maxElements } : {}),
    };
    for (let cycle = 2; cycle <= cycles; cycle++) {
      const prev = chain[chain.length - 1];
      const nextStudy = duplicateStudy(prev.study, `${source.name} adaptive ${cycle}`, false, first.built.caseState);
      const nextRunId = randomUUID(), adaptTaskId = randomUUID();
      const output = `.kkss/runs/${nextRunId}/input/${stem}.mdpa`;
      const adaptTask: Task = {
        id: adaptTaskId, studyId: nextStudy.id, runId: nextRunId, kind: 'adapt',
        resources: { threads: 1, verified: true }, dependencies: [prev.solveTaskId],
        args: {
          output,
          sourceRevision: source.source.revision,
          sourceStudyId: prev.study.id, sourceRunId: prev.runId, solveTaskId: prev.solveTaskId,
          caseSettingsRevision: fingerprint(nextStudy.caseSettings),
          ...frozenAdapt,
          ...(frozenStop ? { stopQuantity: frozenStop as unknown as Json } : {}),
        } as unknown as Task['args'],
        inputRevision: fingerprint({ solveTaskId: prev.solveTaskId, output, ...frozenAdapt, ...(frozenStop ? { stopQuantity: frozenStop } : {}) }),
        requiredArtifacts: [output], state: 'waiting',
      };
      const built = await this.buildQueueTasks(store, nextStudy, false, first.built.caseState, undefined, undefined, onNotConverged, guards, { runId: nextRunId, path: output, taskId: adaptTaskId });
      const solve = built.tasks.find(t => t.kind === 'solve')!;
      tasks.push(adaptTask, ...built.tasks);
      studies.push(nextStudy);
      chain.push({ study: nextStudy, runId: nextRunId, solveTaskId: solve.id });
    }
    // One combined disk estimate: the per-cycle frame plan times the maximum
    // number of solves, refused before anything is persisted when it cannot fit.
    const single = await this.outputEstimateFor(store, source, first.built.caseState);
    const combined: DiskEstimate = !single.available
      ? single
      : {
          ...single,
          frames: single.frames * cycles,
          totalBytes: Math.ceil(single.bytesPerFrame * single.frames * cycles),
          fraction: single.freeBytes > 0 ? Math.ceil(single.bytesPerFrame * single.frames * cycles) / single.freeBytes : Number.POSITIVE_INFINITY,
          notes: [`summed over ${cycles} adaptive cycle(s)`, ...single.notes],
        };
    const estimateLines = this.applyBudget(combined, `The ${cycles}-cycle adaptive loop's combined output:`);
    const previewId = randomUUID();
    const studyRevision = studyInputFingerprint(source);
    const holdNote = first.built.holdNote;
    const guardNote = first.built.guardNote;
    const summary = [
      `Adaptive refinement: up to ${cycles} solve cycle(s). Cycle 1: ${first.built.tasks.map(t => t.kind).join(' → ')}.`,
      ...(cycles > 1 ? [`Later cycles: solve → adapt (${frozenAdapt.mode} on "${frozenAdapt.variable}", size [${frozenAdapt.hMin}, ${frozenAdapt.hMax}]${frozenAdapt.targetElements ? `, target ${frozenAdapt.targetElements} elements` : ''}) → generate → solve, each on a fresh study with its adapted mesh.`] : []),
      ...(adapt.maxElements ? [`Element budget: an adaptation producing more than ${adapt.maxElements} elements fails that cycle and stops the loop before the next solve.`] : []),
      ...(frozenStop ? [`Quantity stop: ${frozenStop.field}/${frozenStop.component} (${frozenStop.reduction} in ${frozenStop.region}, ${frozenStop.unit}) is evaluated on each cycle's result; when its change from the previous cycle is within ${frozenStop.tolerance !== undefined ? `${frozenStop.tolerance} ${frozenStop.unit}` : `${frozenStop.relativeTolerance} (relative)`}, that adapt task fails with the reason recorded and no further cycle starts. The first comparison is at cycle 3 (two results to compare).`] : []),
      'A cycle that fails or is uncertain blocks the next one; an adapted mesh that lost a region the case references (matched by name only) is refused before its solve.',
      ...(first.parameterNote ? [first.parameterNote] : []),
      ...(holdNote ? [holdNote] : []),
      ...(guardNote ? [guardNote] : []),
      ...estimateLines,
      ...chain.map((row, i) => `Cycle ${i + 1}: ${row.study.name} → .kkss/runs/${row.runId}`),
    ];
    this.previews.set(previewId, { projectRevision: project.revision, studyRevision, studyId: source.id, tasks, summary, ...(studies.length ? { studies } : {}) });
    while (this.previews.size > 25) this.previews.delete(this.previews.keys().next().value!);
    return {
      previewId, studyId: source.id, runCount: cycles, cycles, reuseMesh: first.reuseMesh,
      adapt: frozenAdapt, ...(frozenStop ? { stopQuantity: frozenStop } : {}), tasks, summary, outputEstimate: combined,
      steps: chain.map((row, i) => ({ index: i + 1, studyId: row.study.id, name: row.study.name, runId: row.runId, destination: `.kkss/runs/${row.runId}` })),
    };
  }
  private async previewVariantQueue(studyId: string, reuseMesh: boolean, rows: { name: string; settings: Json; assignments?: Record<string, number> }[], groupParentId?: string, onNotConverged?: 'hold' | 'continue', guards?: RunGuards, warmStart?: boolean): Promise<Record<string, unknown>> {    const store = this.store(), project = await store.read();
    if (!project) throw new Error('Create a study before planning variants.');
    if (!rows.length || rows.length > 50) throw new Error('A sweep must contain 1–50 explicit variant rows.');
    const source = this.study(project, studyId);
    const baseType = object(source.caseSettings) && typeof source.caseSettings.problemtypeId === 'string' ? source.caseSettings.problemtypeId : 'structural';
    // Warm-start rows chain restart files from the previous row (roadmap
    // item 8): only meaningful on the byte-identical reused mesh and a
    // restart-capable problemtype — both refused here, before anything builds.
    if (warmStart) {
      if (!reuseMesh) throw new Error('Warm-start sweeps reuse the study mesh byte for byte; set reuseMesh to true.');
      if (!supportsRestart(baseType)) throw new Error(`Warm-start sweeps need a restart-capable problemtype (structural, fluid, convectionDiffusion); "${baseType}" has none.`);
    }
    const baseDecl = BUILTIN_PROBLEMTYPES.find(pt => pt.decl.id === baseType)?.decl;
    if (!baseDecl) throw new Error(`Problemtype "${baseType}" has no declared variant schema.`);
    const baselineSettings: Json = source.caseSettings && object(source.caseSettings) ? source.caseSettings : JSON.parse(JSON.stringify(defaultCaseState(baseDecl))) as Json;
    if (rows.some(row => !object(row.settings) || row.settings.problemtypeId !== undefined && row.settings.problemtypeId !== baseType)) throw new Error('Variant rows must keep the source problemtype and provide a case settings object.');
    const table = source.parameters ?? [];
    // A row sets a bound path explicitly only through its parameter: moving
    // it both ways would silently drop one of them.
    const boundBy = new Map<string, string>();
    for (const param of table) {
      for (const target of param.targets) {
        if (target.kind === 'caseSettings') boundBy.set(`caseSettings.${target.path}`, param.name);
      }
    }
    const docs = await this.parameterDocs(store, source);
    const buildRow = async (row: (typeof rows)[number], prevRunId: string | undefined) => {
      for (const changed of changedJsonPaths(baselineSettings, row.settings)) {
        const owner = boundBy.get(`caseSettings.${changed}`);
        if (owner && !(row.assignments && Object.prototype.hasOwnProperty.call(row.assignments, owner))) {
          throw new Error(`Variant row "${row.name}" sets "${changed}", which study parameter "${owner}" also binds; move it through the parameter instead.`);
        }
      }
      const study = duplicateStudy(source, row.name, reuseMesh, row.settings);
      if (groupParentId) study.parentId = groupParentId;
      const preview = previewParameters(table, { caseSettings: row.settings, meshing: study.meshing, cadVariables: docs.cadVariables }, row.assignments);
      if (preview.findings.length) {
        throw new Error(`Variant row "${row.name}": ${preview.findings.map(f => f.message).join(' ')}`);
      }
      study.caseSettings = preview.settings;
      study.meshing = preview.meshing;
      const rowVariables = preview.variables;
      const rowReuse = Object.keys(rowVariables).length ? false : reuseMesh;
      if (Object.keys(rowVariables).length && reuseMesh) {
        throw new Error(`Variant row "${row.name}" moves a CAD-bound parameter; regenerate the mesh instead of reusing it.`);
      }
      if (warmStart) {
        if (Object.keys(rowVariables).length) {
          throw new Error(`Variant row "${row.name}" moves a CAD-bound parameter; a warm-start row needs the previous row's mesh byte for byte.`);
        }
        // Every warm row saves restart files (keep only the latest); rows
        // after the first load the previous row's latest at generation time
        // (no label — resolveRestartSource picks it when the predecessor's
        // solve has finished, which the dependency below guarantees).
        const settingsObj = preview.settings as Record<string, unknown>;
        const prevRestart = object(settingsObj.restart) ? settingsObj.restart as Record<string, unknown> : {};
        settingsObj.restart = {
          ...prevRestart,
          save: { frequency: 1, controlType: 'step', keep: 1 },
          ...(prevRunId ? { from: { runDirectory: `../../${prevRunId}/solve` } } : {}),
        };
      }
      const plan = await this.buildQueueTasks(store, study, rowReuse, preview.settings,
        Object.keys(rowVariables).length ? { variables: rowVariables } : undefined, undefined, onNotConverged, guards);
      return { study, rowVariables, ...plan };
    };
    // Warm rows build sequentially: each names its predecessor's run directory.
    const built = warmStart
      ? await (async () => {
          const out: Awaited<ReturnType<typeof buildRow>>[] = [];
          let prevRunId: string | undefined;
          for (const row of rows) {
            const plan = await buildRow(row, prevRunId);
            out.push(plan);
            prevRunId = plan.runId;
          }
          return out;
        })()
      : await Promise.all(rows.map(row => buildRow(row, undefined)));
    if (warmStart) {
      // Chain the queue itself: a row's generate waits for the previous row's
      // solve, so a failed predecessor blocks (never silently feeds) the next.
      for (let i = 1; i < built.length; i++) {
        const prevSolve = built[i - 1].tasks.find(t => t.kind === 'solve');
        const gen = built[i].tasks.find(t => t.kind === 'generate');
        if (prevSolve && gen && !gen.dependencies.includes(prevSolve.id)) gen.dependencies.push(prevSolve.id);
      }
    }
    const previewId = randomUUID(), tasks = built.flatMap(plan => plan.tasks);
    const effectiveReuse = built.some(plan => Object.keys(plan.rowVariables).length) ? false : reuseMesh;
    // One disk estimate across every row: each row's own frame plan against the
    // shared per-frame measurement (the source study's previous run or mesh),
    // so a 50-row sweep is refused before anything is persisted when it would
    // not fit. Unavailable per row is stated once, not repeated.
    const rowEstimates: DiskEstimate[] = [];
    let totalBytes = 0, totalFrames = 0, firstUnavailable: string | undefined;
    for (const plan of built) {
      const estimate = await this.outputEstimateFor(store, source, plan.caseState);
      rowEstimates.push(estimate);
      if (estimate.available) { totalBytes += estimate.totalBytes; totalFrames += estimate.frames; }
      else firstUnavailable ??= estimate.reason;
    }
    const combined: DiskEstimate = firstUnavailable !== undefined || totalBytes === 0
      ? { available: false, reason: firstUnavailable ?? 'no row produced an estimate' }
      : {
          available: true,
          frames: totalFrames,
          bytesPerFrame: rowEstimates.find(e => e.available)!.bytesPerFrame,
          totalBytes,
          freeBytes: rowEstimates.find(e => e.available)!.freeBytes,
          fraction: rowEstimates.find(e => e.available)!.freeBytes > 0 ? totalBytes / rowEstimates.find(e => e.available)!.freeBytes : Number.POSITIVE_INFINITY,
          basis: rowEstimates.find(e => e.available)!.basis,
          notes: [`summed over ${rows.length} variant row(s)`, ...rowEstimates.find(e => e.available)!.notes],
        };
    const estimateLines = this.applyBudget(combined, `The ${rows.length}-row sweep's combined output:`);
    const studyRevision = studyInputFingerprint(source);
    const preflight = await preflightRows(store.root, built.map(plan => plan.study));
    const times = await rowEstimatesFor(store.root, project.studies.flatMap(s => s.runs), source, built.map(plan => ({ caseState: plan.caseState, threads: plan.tasks.find(t => t.kind === 'solve')?.args.threads })));
    const holdNote = built.map(plan => plan.holdNote).find(Boolean);
    const guardNote = built.map(plan => plan.guardNote).find(Boolean);
    const summary = [...preflightLines(preflight), `${tasks.length} tasks for ${rows.length} variants`, `Mesh: ${effectiveReuse ? 'reuse immutable source mesh' : 'regenerate for each variant'}`,
      ...(warmStart ? ['Warm start: every row saves restart files and each row after the first loads the previous row\'s latest restart (resolved at generation time, same mesh byte for byte); a failed predecessor holds the chain.'] : []),
      ...(holdNote ? [holdNote] : []),
      ...(guardNote ? [guardNote] : []),
      ...estimateLines, times.line,
      ...built.map(({ study, runId, rowVariables }) => `${study.name}: ${changedJsonPaths(baselineSettings, study.caseSettings).join(', ') || 'no setting differences'}${Object.keys(rowVariables).length ? `; CAD variables ${Object.entries(rowVariables).map(([name, expression]) => `${name} = ${expression}`).join(', ')}` : ''} → .kkss/runs/${runId}`)];
    this.previews.set(previewId, { projectRevision: project.revision, studyRevision, studyId, tasks, summary, studies: built.map(plan => plan.study) });
    while (this.previews.size > 25) this.previews.delete(this.previews.keys().next().value!);
    return { previewId, studyId, runCount: rows.length, reuseMesh: effectiveReuse, summary, ...(preflight ? { preflight } : {}), outputEstimate: combined, variants: built.map(({ study, runId }, i) => ({ id: study.id, name: study.name, runId, destination: `.kkss/runs/${runId}`, differences: changedJsonPaths(baselineSettings, study.caseSettings), runtimeEstimate: times.estimates[i] })) };
  }
  private async previewProbe(studyId: string, settingPath: string, step: number): Promise<Record<string, unknown>> {
    const project = await this.store().read();
    if (!project) throw new Error('Create a study before planning probe runs.');
    const source = this.study(project, studyId);
    return this.advised(studyId, this.previewVariantQueue(studyId, true, probeRows(source, settingPath, step)));
  }
  private async previewGeometrySweep(studyId: string, variables: { name: unknown; values: unknown }[], mode: SweepMode = 'grid', onNotConverged?: 'hold' | 'continue', guards?: RunGuards): Promise<Record<string, unknown>> {
    if (!Array.isArray(variables) || variables.length < 1) throw new Error('Provide at least one variable.');
    const checked = variables.map(entry => variableExpressions(entry.name, entry.values));
    const expansion = expandSweep(checked.map(entry => ({ name: entry.name, values: entry.expressions })), mode);
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('Create a study before planning a geometry sweep.');
    const base = this.study(project, studyId);
    if (studyBindsCadVariables(base.parameters)) {
      throw new Error('This study binds CAD document variables through study parameters; a geometry sweep sets variables directly. Sweep the parameter by name instead.');
    }
    const problemtypeId = object(base.caseSettings) && typeof base.caseSettings.problemtypeId === 'string' ? base.caseSettings.problemtypeId : 'structural';
    const decl = BUILTIN_PROBLEMTYPES.find(pt => pt.decl.id === problemtypeId)?.decl;
    if (!decl) throw new Error(`Problemtype "${problemtypeId}" has no declared parameter schema.`);
    const caseState = base.caseSettings && object(base.caseSettings) ? JSON.parse(JSON.stringify(base.caseSettings)) as Json : JSON.parse(JSON.stringify(defaultCaseState(decl))) as Json;
    const built = [];
    for (const swept of expansion.rows) {
      const row = duplicateStudy(base, `${base.name} ${swept.label}`, false, caseState);
      const plan = await this.buildQueueTasks(store, row, false, caseState, { variables: swept.assignment as Record<string, string> }, undefined, onNotConverged, guards);
      built.push({ study: row, ...plan });
    }
    const previewId = randomUUID(), tasks = built.flatMap(plan => plan.tasks);
    // The per-frame measurement rides the base study (previous run or mesh
    // file); every row shares the case's frame plan, so the combined estimate
    // is per-row frames × rows against the one mesh measurement.
    const baseEstimate = await this.outputEstimateFor(store, base, caseState);
    const rowsCombined: DiskEstimate = !baseEstimate.available
      ? baseEstimate
      : {
          ...baseEstimate,
          frames: baseEstimate.frames * built.length,
          totalBytes: Math.ceil(baseEstimate.bytesPerFrame * baseEstimate.frames * built.length),
          fraction: baseEstimate.freeBytes > 0
            ? Math.ceil(baseEstimate.bytesPerFrame * baseEstimate.frames * built.length) / baseEstimate.freeBytes
            : Number.POSITIVE_INFINITY,
          notes: [`summed over ${built.length} geometry row(s)`, ...baseEstimate.notes],
        };
    const estimateLines = this.applyBudget(rowsCombined, `The ${built.length}-row geometry sweep's combined output:`);
    const studyRevision = studyInputFingerprint(base);
    const holdNote = built.map(plan => plan.holdNote).find(Boolean);
    const guardNote = built.map(plan => plan.guardNote).find(Boolean);
    const summary = [`Sweep: ${expansion.summary} (cap ${GEOMETRY_ROW_CAP}, shown before anything is persisted)`, `${tasks.length} tasks for ${built.length} geometry rows`, 'Each row: copy the model into its run directory → set the variable there → mesh → generate → solve. Your model is never edited.',
      'If a row loses a region the case references (matched by name only), its solve is not started.',
      ...(holdNote ? [holdNote] : []),
      ...(guardNote ? [guardNote] : []),
      ...estimateLines,
      ...built.map(({ study, runId }) => `${study.name} → .kkss/runs/${runId}`)];
    this.previews.set(previewId, { projectRevision: project.revision, studyRevision, studyId, tasks, summary, studies: built.map(row => row.study) });
    while (this.previews.size > 25) this.previews.delete(this.previews.keys().next().value!);
    return { previewId, studyId, runCount: built.length, reuseMesh: false, summary, outputEstimate: rowsCombined, expansion: { mode, count: expansion.count, summary: expansion.summary }, variants: built.map(({ study, runId }) => ({ id: study.id, name: study.name, runId, destination: `.kkss/runs/${runId}`, geometry: study.geometry })) };
  }
  private async previewParameterQueue(
    studyId: string,
    reuseMesh: boolean,
    parameters: { name: string; values: Json[] }[],
    mode: SweepMode = 'grid',
    sampled?: { parameters: SweepBoundParameter[]; sampling: SweepSampling; count: number; seed?: number },
    onNotConverged?: 'hold' | 'continue',
    guards?: RunGuards,
    warmStart?: boolean,
  ): Promise<Record<string, unknown>> {
    const names = sampled ? sampled.parameters.map(p => p.name) : parameters.map(p => p.name);
    const project = await this.store().read();
    if (!project) throw new Error('Create a study before planning variants.');
    const source = this.study(project, studyId);
    // A swept name is a study parameter when the table defines it, else a
    // dotted case-settings path. The parameter wins on a collision, and the
    // summary says which each name resolved to.
    const paramByName = new Map((source.parameters ?? []).map(p => [p.name, p]));
    const resolutions = new Map<string, 'parameter' | 'path'>();
    for (const name of names) {
      if (paramByName.has(name)) { resolutions.set(name, 'parameter'); continue; }
      if (!SETTING_PATH.test(name)) throw new Error('Sweep names a study parameter or a dotted case-settings path.');
      resolutions.set(name, 'path');
    }
    const sampledExpansion = sampled ? expandSampledSweep(sampled.parameters, sampled.sampling, sampled.count, sampled.seed) : undefined;
    const expansion = sampledExpansion ?? expandSweep(parameters, mode);
    const problemtypeId = object(source.caseSettings) && typeof source.caseSettings.problemtypeId === 'string' ? source.caseSettings.problemtypeId : 'structural';
    const decl = BUILTIN_PROBLEMTYPES.find(pt => pt.decl.id === problemtypeId)?.decl;
    if (!decl) throw new Error(`Problemtype "${problemtypeId}" has no declared parameter schema.`);
    const base = source.caseSettings && object(source.caseSettings) ? source.caseSettings : defaultCaseState(decl) as unknown as Json;
    const rows = expansion.rows.map(row => {
      const settings = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
      const assignments: Record<string, number> = {};
      for (const [key, value] of Object.entries(row.assignment)) {
        if (resolutions.get(key) === 'parameter') {
          if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new Error(`Sweep values for study parameter "${key}" must be finite numbers.`);
          }
          assignments[key] = value;
          continue;
        }
        const slot = settingSlot(settings, key);
        if (!slot) throw new Error(`Parameter path "${key}" does not exist in the case settings.`);
        slot.holder[slot.key] = value;
      }
      return { name: row.label, settings: settings as Json, ...(Object.keys(assignments).length ? { assignments } : {}) };
    });
    const preview = await this.previewVariantQueue(studyId, reuseMesh, rows, undefined, onNotConverged, guards, warmStart);
    const resolved = [...resolutions.entries()].filter(([, kind]) => kind === 'parameter').map(([name]) => name);
    if (Array.isArray(preview.summary)) preview.summary = [`Sweep: ${expansion.summary} (cap 50, shown before anything is persisted)${resolved.length ? `; ${resolved.map(name => `"${name}" is a study parameter`).join(', ')}` : ''}`, ...preview.summary as string[]];
    return {
      ...preview,
      expansion: sampledExpansion
        ? { sampling: sampledExpansion.sampling, count: sampledExpansion.count, seed: sampledExpansion.seed, summary: sampledExpansion.summary }
        : { mode, count: expansion.count, summary: expansion.summary },
    };
  }
  private async enqueuePreview(previewId: string, skipStudies: string[] = []): Promise<{ planRevision: string; tasks: Task[]; skipped: string[] }> {
    const preview = this.previews.get(previewId);
    if (!preview) throw new Error('That queue preview expired. Preview the concrete plan again.');
    const store = this.store(), project = await store.read();
    const study = project?.studies.find(s => s.id === preview.studyId);
    if (!project || !study || studyInputFingerprint(study) !== preview.studyRevision) {
      throw new Error('Study inputs changed after preview. Build and approve a new concrete plan.');
    }
    const kept = withoutRows(preview.tasks, preview.studies ?? [], skipStudies);
    this.previews.delete(previewId);
    const revision = await this.queue.enqueue(store, kept.tasks, preview.studies ? kept.studies : undefined);
    if (kept.skipped.length) await recordLeftOut(store, preview.studyId, kept.skipped);
    await this.snapshot(); this.deps.changed();
    return { planRevision: revision, tasks: kept.tasks, skipped: kept.skipped };
  }
  /**
   * Headless `study plan`: the same previews Home shows, as a portable
   * document. Nothing is persisted and no runner is called; the document's
   * `planRevision` is the approval fingerprint `study enqueue --plan` must name.
   */
  async headlessPlanDocument(
    studyId: string,
    opts: { reuseMesh?: boolean; staleOnly?: boolean; sweep?: ParsedSweep; onNotConverged?: 'hold' | 'continue'; guards?: RunGuards },
  ): Promise<PlanDocument> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('Create a study before planning a run.');
    const source = this.study(project, studyId);
    const solvesRunOn = this.deps.remote?.()?.host;
    const studyRevision = studyRevisionOf(source);
    // Sweep previews keep their tasks in the previews map (the tool result
    // carries variants/expansion only), so the document is built from the
    // stored record — the same record `queue_enqueue` would persist.
    const toDocument = (preview: Record<string, unknown>, reuseMesh: boolean): PlanDocument => {
      const stored = typeof preview.previewId === 'string' ? this.previews.get(preview.previewId) : undefined;
      if (stored) this.previews.delete(preview.previewId as string);
      const tasks = (stored?.tasks ?? preview.tasks) as Task[];
      const studies = (stored?.studies ?? (preview as { studies?: Study[] }).studies) as Study[] | undefined;
      return buildPlanDocument({
        studyId: source.id,
        studyRevision: stored?.studyRevision ?? studyRevision,
        tasks,
        ...(studies?.length ? { studies } : {}),
        summary: (stored?.summary ?? preview.summary) as string[],
        runCount: typeof preview.runCount === 'number' ? preview.runCount : 1,
        reuseMesh,
        ...(solvesRunOn ? { solvesRunOn } : {}),
        ...((preview as { readiness?: Record<string, string> }).readiness ? { readiness: (preview as { readiness?: Record<string, string> }).readiness! } : {}),
        ...((preview as { reevaluate?: unknown }).reevaluate !== undefined ? { reevaluate: (preview as { reevaluate?: unknown }).reevaluate } : {}),
        ...((preview as { rebuilds?: string }).rebuilds ? { rebuilds: (preview as { rebuilds?: string }).rebuilds! } : {}),
        ...((preview as { expansion?: unknown }).expansion !== undefined ? { expansion: (preview as { expansion?: unknown }).expansion } : {}),
        ...((preview as { variants?: unknown }).variants !== undefined ? { variants: (preview as { variants?: unknown }).variants } : {}),
      });
    };
    if (opts.sweep) {
      const sweep = opts.sweep;
      const policy = opts.onNotConverged ?? sweep.onNotConverged;
      const guards = opts.guards ?? sweep.guards;
      if (sweep.kind === 'geometry') {
        const preview = await this.previewGeometrySweep(studyId, sweep.variables as { name: unknown; values: unknown }[], sweep.mode, policy, guards);
        return toDocument(preview, false);
      }
      if (sweep.kind === 'parameters-sampled') {
        const preview = await this.previewParameterQueue(studyId, sweep.reuseMesh, [], 'grid', {
          parameters: sweep.sampled.parameters, sampling: sweep.sampled.sampling, count: sweep.sampled.count,
          ...(sweep.sampled.seed !== undefined ? { seed: sweep.sampled.seed } : {}),
        }, policy, guards);
        return toDocument(preview, sweep.reuseMesh);
      }
      const preview = await this.previewParameterQueue(studyId, sweep.reuseMesh, sweep.parameters, sweep.mode, undefined, policy, guards);
      return toDocument(preview, sweep.reuseMesh);
    }
    if (opts.staleOnly === true) {
      const state = await readiness(store.root, source, project.studies);
      const geometryOrMesh = [state.geometry, state.mesh].some(v => v !== 'ready');
      // Parameter-bound CAD variables only take effect through a fresh mesh,
      // and nothing records which values produced the current one — so a
      // study that binds them is never already current.
      const bindsCadVariables = studyBindsCadVariables(source.parameters);
      const rebuildMesh = geometryOrMesh || bindsCadVariables;
      const latest = source.runs[source.runs.length - 1];
      const reevaluate = await staleQuantities(store.root, source);
      if (!bindsCadVariables && !geometryOrMesh && state.case === 'ready' && latest?.state === 'succeeded' && latest.sourceRevision === source.source.revision && latest.meshRevision === source.mesh?.revision && latest.settings && fingerprint(latest.settings) === fingerprint(source.caseSettings) && true)
        return buildPlanDocument({
          studyId: source.id, studyRevision, tasks: [], summary: [], runCount: 0, reuseMesh: !geometryOrMesh,
          ...(solvesRunOn ? { solvesRunOn } : {}),
          readiness: state, reevaluate,
          ...(reevaluate.length
            ? { nothingToRebuild: true as const, note: 'Results are current but these saved quantities were evaluated on a changed result; re-run app__run_quantity_evaluate for each.' }
            : { nothingToDo: true as const }),
        });
      const preview = await this.previewQueuePlan(source.id, !rebuildMesh, opts.onNotConverged, opts.guards);
      const doc = toDocument({ ...preview, staleOnly: true, readiness: state, reevaluate, rebuilds: rebuildMesh ? 'mesh export, case generation and solve' : 'case generation and solve' }, !rebuildMesh);
      return doc;
    }
    const reuseMesh = opts.reuseMesh ?? true;
    const preview = await this.previewQueuePlan(studyId, reuseMesh, opts.onNotConverged, opts.guards);
    return toDocument(preview, reuseMesh);
  }
  /**
   * Headless `study enqueue`: validates a plan document printed by
   * `study plan` and persists it verbatim through `queue.enqueue`. Returns
   * the approval fingerprint and the queue's new plan revision (for
   * `study run --plan`).
   */
  async headlessEnqueueDocument(raw: unknown, expectedPlan: string): Promise<{ planRevision: string; queuePlanRevision: string; tasks: Task[] }> {
    const doc = parsePlanDocument(raw);
    const store = this.store(), project = await store.read();
    const study = project?.studies.find(s => s.id === doc.studyId);
    if (!project || !study) throw new Error('The plan study no longer exists. Build and approve a new concrete plan.');
    assertPlanDocumentForEnqueue(doc, studyRevisionOf(study), expectedPlan);
    const revision = await this.queue.enqueue(store, doc.tasks as Task[], doc.studies as Study[] | undefined);
    await this.snapshot(); this.deps.changed();
    return { planRevision: doc.planRevision, queuePlanRevision: revision, tasks: doc.tasks as Task[] };
  }
  /**
   * Roadmap item "Replay a study from its recorded steps": the export records
   * the chain, the preview validates it, and the replay below rebuilds it.
   * The replayed study always starts from a project-local copy of the source
   * (the file it was read from is only ever read), and the plan is enqueued
   * paused — nothing solves until `study run`. Only the cad/mesh MCP path the
   * queue already uses can start that work.
   */
  async studyJournalExport(studyId: string): Promise<StudyJournal> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const study = this.study(project, studyId);
    const sourceFile = resolveReference(store.root, study.source);
    let sourceRevision: string;
    try { sourceRevision = await fileRevision(sourceFile); }
    catch { throw new Error('The study geometry is missing; relink it before exporting a journal.'); }
    if (sourceRevision !== study.source.revision) {
      throw new Error('The study geometry changed since it was recorded; relink or refresh it before exporting a journal.');
    }
    let mesh: Study['mesh'] | null = null;
    if (study.mesh) {
      let meshFile: string;
      try { meshFile = resolveReference(store.root, study.mesh); }
      catch { throw new Error('The attached mesh reference is invalid; re-attach it before exporting a journal.'); }
      let meshRevision: string;
      try { meshRevision = await fileRevision(meshFile); }
      catch { throw new Error('The attached mesh is missing; re-attach it before exporting a journal.'); }
      if (meshRevision !== study.mesh.revision) {
        throw new Error('The attached mesh changed since it was recorded; re-attach it before exporting a journal.');
      }
      mesh = study.mesh;
    }
    // The sidecars beside the source, verbatim: the `.edits.json` op list with
    // its `bakedThrough` watermark plus Parts/planes/layers and the rest, so
    // the replay reproduces the recorded model exactly. Absent is absent.
    const sidecars: Record<string, string> = {};
    for (const suffix of CAD_SIDECAR_SUFFIXES) {
      try {
        const content = await fs.readFile(`${sourceFile}${suffix}`, 'utf8');
        if (content.length > 1_000_000) throw new Error(`The ${suffix} sidecar is larger than the 1 MB journal cap.`);
        sidecars[suffix] = content;
      } catch (error) {
        if (error instanceof Error && error.message.endsWith('journal cap.')) throw error;
      }
    }
    const edits = sidecars['.edits.json'];
    if (edits !== undefined) {
      let parsed: unknown;
      try { parsed = JSON.parse(edits); }
      catch { throw new Error('The model edits sidecar is not valid JSON; repair it before exporting a journal.'); }
      if (!object(parsed) || !Array.isArray((parsed as { ops?: unknown }).ops)) {
        throw new Error('The model edits sidecar holds no op list; repair it before exporting a journal.');
      }
    }
    if (study.caseSettings === null || !object(study.caseSettings)) {
      throw new Error('This study has no case settings; set them before exporting a journal.');
    }
    const problemtypeId = (study.caseSettings as Record<string, unknown>).problemtypeId;
    if (typeof problemtypeId !== 'string' || !BUILTIN_PROBLEMTYPES.some(pt => pt.decl.id === problemtypeId)) {
      throw new Error('This study names no known problemtype; set the case before exporting a journal.');
    }
    const reuseMesh = !!mesh;
    // A study that binds CAD document variables always replays from the
    // source: nothing records whether the attached mesh used those values,
    // so reusing it would silently skip the bindings. The journal then
    // carries no mesh and the plan regenerates it — stated, not silent.
    const bindsCadVariables = studyBindsCadVariables(study.parameters);
    let replayable = true, reason: string | undefined;
    if (study.geometry) {
      replayable = false;
      reason = 'A geometry-sweep row replays its swept variables, not its chain: duplicate the row or plan a new sweep instead.';
    } else if (restartOrigin(study.caseSettings)) {
      replayable = false;
      reason = 'A continued study replays its restart, not its chain: continue from the source run instead.';
    }
    const params = parseStudyParameters(study.parameters ?? []);
    const recordedMesh = bindsCadVariables ? null : mesh;
    const recordedReuse = !!recordedMesh;
    return buildStudyJournal({
      sourceProjectId: project.id,
      study: { name: study.name, source: study.source, meshing: study.meshing, mesh: recordedMesh, caseSettings: study.caseSettings, problemtypeId, ...(params.length ? { parameters: params } : {}) },
      sidecars,
      plan: { kinds: expectedPlanKinds(recordedReuse), runCount: 1, reuseMesh: recordedReuse, replayable, ...(replayable ? {} : { reason: reason! }) },
    });
  }
  /** One ordered replay validation against the selected project; writes nothing. */
  private async checkJournalReplay(journal: StudyJournal, name: string): Promise<{ steps: JournalStepReport[]; firstMismatch?: { step: JournalStep; finding: string }; reuseMesh: boolean }> {
    const store = this.store();
    const steps: JournalStepReport[] = [
      { step: 'journal', ok: true, detail: `Version-1 journal of "${journal.study.name}", created ${journal.createdAt}.` },
    ];
    const fail = (step: JournalStep, finding: string): { steps: JournalStepReport[]; firstMismatch: { step: JournalStep; finding: string }; reuseMesh: boolean } => {
      steps.push({ step, ok: false, finding });
      return { steps, firstMismatch: { step, finding }, reuseMesh: !!journal.study.mesh };
    };
    const project = await store.read();
    if (!project) {
      steps.push({ step: 'project', ok: true, detail: 'No project yet; replay creates one.' });
    } else if (project.id === journal.sourceProjectId) {
      return fail('project', 'Replay into the source project is refused; duplicate the study there instead.');
    } else {
      steps.push({ step: 'project', ok: true, detail: `Replaying into the selected project (${project.studies.length} studies).` });
    }
    if (project?.studies.some(s => s.name === name)) {
      return fail('study', `A study named "${name}" already exists; replay with a different name.`);
    }
    steps.push({ step: 'study', ok: true, detail: `The replayed study will be named "${name}".` });
    let sourceFile: string;
    try { sourceFile = resolveReference(store.root, journal.study.source); }
    catch { return fail('source', 'The journal geometry source is not a safe project-relative path.'); }
    try {
      const revision = await fileRevision(sourceFile);
      if (revision !== journal.study.source.revision) {
        return fail('source', `The geometry file differs from the recorded revision ${journal.study.source.revision} (actual ${revision}); place the recorded file before replaying.`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('The geometry file differs')) return fail('source', error.message);
      return fail('source', `The geometry file is missing at ${sourceFile}; place the recorded file before replaying.`);
    }
    steps.push({ step: 'source', ok: true, detail: `Geometry matches revision ${journal.study.source.revision.slice(0, 12)}.` });
    if (!journal.study.mesh) {
      steps.push({ step: 'mesh', ok: true, detail: 'No attached mesh; the plan regenerates it.' });
    } else {
      let meshFile: string;
      try { meshFile = resolveReference(store.root, journal.study.mesh); }
      catch { return fail('mesh', 'The journal mesh reference is not a safe project-relative path.'); }
      try {
        const revision = await fileRevision(meshFile);
        if (revision !== journal.study.mesh.revision) {
          return fail('mesh', `The mesh file differs from the recorded revision ${journal.study.mesh.revision} (actual ${revision}); place the recorded file before replaying.`);
        }
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('The mesh file differs')) return fail('mesh', error.message);
        return fail('mesh', `The mesh file is missing at ${meshFile}; place the recorded file before replaying.`);
      }
      steps.push({ step: 'mesh', ok: true, detail: `Mesh matches revision ${journal.study.mesh.revision.slice(0, 12)}.` });
    }
    if (!object(journal.study.meshing)) return fail('meshing', "The journal's mesh recipe is not a JSON object.");
    steps.push({ step: 'meshing', ok: true, detail: 'The mesh recipe parses.' });
    const caseSettings = journal.study.caseSettings;
    if (!object(caseSettings)) return fail('case', "The journal's case settings are not a JSON object.");
    const problemtypeId = (caseSettings as Record<string, unknown>).problemtypeId;
    if (typeof problemtypeId !== 'string' || !BUILTIN_PROBLEMTYPES.some(pt => pt.decl.id === problemtypeId)) {
      return fail('case', `The journal names no known problemtype (${JSON.stringify(problemtypeId)}).`);
    }
    if (problemtypeId !== journal.study.problemtypeId) {
      return fail('case', 'The journal case settings disagree with its recorded problemtype.');
    }
    steps.push({ step: 'case', ok: true, detail: `Case settings for problemtype "${problemtypeId}".` });
    if (!journal.plan.replayable) {
      return fail('plan', journal.plan.reason ?? 'This plan is recorded, not replayed.');
    }
    const reuseMesh = !!journal.study.mesh;
    try {
      const meshing = JSON.parse(JSON.stringify(journal.study.meshing)) as Json;
      const state = JSON.parse(JSON.stringify(caseSettings)) as Json;
      const transient: Study = { id: randomUUID(), name, source: journal.study.source, meshing, caseSettings: state, runs: [],
        ...(journal.study.parameters?.length ? { parameters: journal.study.parameters } : {}),
        ...(journal.study.mesh ? { mesh: journal.study.mesh, meshSourceRevision: journal.study.source.revision,
          meshOptionsRevision: fingerprint(meshing), caseMeshRevision: journal.study.mesh.revision } : {}) };
      // The journal's sidecars are authoritative here: they are what the
      // replay copies beside the source before building.
      const plan = await this.buildPlanWithParameters(store, transient, reuseMesh, state,
        undefined, undefined, journal.sidecars['.edits.json']);
      const kinds = plan.built.tasks.map(t => t.kind);
      if (kinds.join(',') !== journal.plan.kinds.join(',')) {
        return fail('plan', `The rebuilt plan (${kinds.join(' → ')}) no longer matches the recorded shape (${journal.plan.kinds.join(' → ')}); export a fresh journal.`);
      }
      steps.push({ step: 'plan', ok: true, detail: `${kinds.length} tasks: ${kinds.join(' → ')}${plan.parameterNote ? ` ${plan.parameterNote}` : ''}; the preview is enqueued paused, nothing starts.` });
    } catch (error) {
      return fail('plan', error instanceof Error ? error.message : String(error));
    }
    return { steps, reuseMesh };
  }
  /** Read-only: the ordered replay steps plus the first mismatch, without writing anything. */
  private async studyReplayPreview(args: Record<string, unknown>): Promise<unknown> {
    const journal = parseStudyJournal(args.journal);
    const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : journal.study.name;
    const checked = await this.checkJournalReplay(journal, name);
    return { studyName: name, reuseMesh: checked.reuseMesh, kinds: journal.plan.kinds, runCount: 1,
      steps: checked.steps, ...(checked.firstMismatch ? { firstMismatch: checked.firstMismatch } : { ready: true }) };
  }
  /**
   * Headless `study replay`: validates a journal printed by
   * `app__study_journal_export` against the target project, copies the source
   * and its sidecars into `.kkss/sources/` beside the new study (the file it
   * was read from is only ever read), and persists the rebuilt plan verbatim
   * through the same `queue.enqueue` the interactive preview uses — paused,
   * nothing started.
   */
  async headlessReplayDocument(raw: unknown, name?: string): Promise<{ studyId: string; studyName: string; tasks: Task[]; queuePlanRevision: string }> {
    const journal = parseStudyJournal(raw);
    const store = this.store();
    const targetName = typeof name === 'string' && name.trim() ? name.trim() : journal.study.name;
    if (!targetName) throw new Error('A replayed study needs a name.');
    const checked = await this.checkJournalReplay(journal, targetName);
    if (checked.firstMismatch) throw new Error(`Replay stopped at the ${checked.firstMismatch.step} step: ${checked.firstMismatch.finding}`);
    const reuseMesh = checked.reuseMesh;
    const sourceFile = resolveReference(store.root, journal.study.source);
    const newId = randomUUID();
    const directory = path.join(store.root, '.kkss', 'sources');
    const target = path.join(directory, `${newId}${path.extname(sourceFile)}`);
    await fs.mkdir(directory, { recursive: true });
    const temp = `${target}.${randomUUID()}.tmp`;
    try { await fs.copyFile(sourceFile, temp, fsConstants.COPYFILE_EXCL); await fs.rename(temp, target); }
    catch (error) { await fs.rm(temp, { force: true }); throw error; }
    for (const [suffix, content] of Object.entries(journal.sidecars)) {
      await writeFileAtomic(`${target}${suffix}`, content);
    }
    const revision = await fileRevision(target);
    if (revision !== journal.study.source.revision) {
      throw new Error('The copied geometry differs from the recorded revision; nothing was persisted.');
    }
    const meshing = JSON.parse(JSON.stringify(journal.study.meshing)) as Json;
    const caseSettings = JSON.parse(JSON.stringify(journal.study.caseSettings)) as Json;
    const meshRef = journal.study.mesh ? reference(store.root, resolveReference(store.root, journal.study.mesh), journal.study.mesh.revision) : undefined;
    const study: Study = { id: newId, name: targetName, source: reference(store.root, target, revision),
      meshing, caseSettings, runs: [],
      ...(journal.study.parameters?.length ? { parameters: journal.study.parameters } : {}),
      ...(meshRef ? { mesh: meshRef, meshSourceRevision: revision, meshOptionsRevision: fingerprint(meshing), caseMeshRevision: meshRef.revision } : {}) };
    const plan = await this.buildPlanWithParameters(store, study, reuseMesh, JSON.parse(JSON.stringify(caseSettings)) as Json);
    if (plan.built.tasks.map(t => t.kind).join(',') !== journal.plan.kinds.join(',')) {
      throw new Error('The rebuilt plan no longer matches the recorded shape; export a fresh journal.');
    }
    const queuePlanRevision = await this.queue.enqueue(store, plan.built.tasks, [study]);
    await this.snapshot(); this.deps.changed();
    return { studyId: study.id, studyName: targetName, tasks: plan.built.tasks, queuePlanRevision };
  }
  private async queuedTool(task: Task, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const key = name.startsWith('cad__') ? 'cad' : 'mesh';
    if (this.deps.toolReady && !this.deps.toolReady(key)) throw new WorkflowToolError(`${key} MCP server is unavailable. Start it and resume the paused queue.`, true);
    return this.invokeMcp(name, args);
  }
  private async validateQueuedTask(task: Task, store: ProjectStore): Promise<string[]> {
    const errors: string[] = [], project = await store.read();
    if (!project) return ['Project metadata is missing.'];
    const study = project.studies.find(s => s.id === task.studyId);
    if (!study) return ['The task study no longer exists.'];
    const runtime = this.deps.environment();
    if (typeof task.args.caseSettingsRevision === 'string' && fingerprint(study.caseSettings) !== task.args.caseSettingsRevision) errors.push('Case settings changed after preview; approve a new plan.');
    if (task.kind === 'geometry') {
      if (this.deps.toolReady && !this.deps.toolReady('cad')) errors.push('CAD MCP server is unavailable.');
      const base = task.args.baseSource as unknown as Study['source'];
      try {
        const baseFile = resolveReference(store.root, base);
        if (await fileRevision(baseFile) !== base.revision) errors.push('The base geometry changed after preview; approve a new plan.');
        const frozen = task.args.sidecarRevisions as Record<string, string>;
        for (const file of sidecarCandidates(baseFile)) {
          const name = path.basename(file);
          const now = await fileRevision(file).catch(() => undefined);
          if (now !== frozen[name]) errors.push(`The base model's ${name.slice(name.indexOf('.', 1))} sidecar changed after preview; approve a new plan.`);
        }
      } catch { errors.push('The base geometry is missing; relink it before dispatch.'); }
      return errors;
    }
    if (task.kind === 'mesh') {
      if (this.deps.toolReady && !this.deps.toolReady('cad')) errors.push('CAD MCP server is unavailable.');
      if (fingerprint(study.meshing) !== fingerprint(task.args.options)) errors.push('Meshing settings changed after preview; approve a new plan.');
      const source = task.args.source as unknown as Study['source'];
      try {
        if (resolveReference(store.root, source) !== resolveReference(store.root, study.source) || await fileRevision(resolveReference(store.root, source)) !== source.revision) errors.push('Geometry source changed after queue preview.');
      } catch { errors.push('Geometry source is missing; relink it before dispatch.'); }
      return errors;
    }
    if (task.kind === 'adapt') {
      if (this.deps.toolReady && !this.deps.toolReady('mesh')) errors.push('Mesh MCP server is unavailable.');
      // The predecessor solve reached by the dependency edge is the only
      // result this adaptation may read; its receipt artifact must still be
      // the bytes it recorded. The output must not already exist: a file
      // there before dispatch is ambiguous work, never silently overwritten.
      const solveId = typeof task.args.solveTaskId === 'string' ? task.args.solveTaskId : task.dependencies[0];
      const solve = project.queue.tasks.find(t => t.id === solveId);
      if (!solve || solve.kind !== 'solve') errors.push('The predecessor solve task is missing; approve a new plan.');
      else if (solve.state !== 'succeeded') errors.push(`The predecessor solve is ${solve.state}; adaptation needs a succeeded run.`);
      else {
        const result = solve.receipt?.artifacts.find(a => a.role === 'result' && a.ownerId === solve.runId);
        if (!result) errors.push('The predecessor solve attached no result artifact to adapt from.');
        else {
          try {
            const resultFile = resolveReference(store.root, result.reference);
            if (await fileRevision(resultFile) !== result.reference.revision) errors.push('The predecessor result changed after its solve; approve a new plan.');
          } catch { errors.push('The predecessor result is missing; approve a new plan.'); }
        }
      }
      try {
        const output = resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.output, 'Adapted mesh path'), revision: '' });
        if (await fs.access(output).then(() => true, () => false)) errors.push('The adapted mesh already exists before dispatch; reconcile it or approve a new plan.');
      } catch { errors.push('Adapted mesh path is invalid.'); }
      return errors;
    }
    if (this.deps.toolReady && !this.deps.toolReady('mesh')) errors.push('Mesh MCP server is unavailable.');
    const mesh = resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.mesh, 'Mesh path'), revision: '' });
    let validationMesh = mesh;
    try { await fs.access(mesh); }
    catch {
      if (object(task.args.meshSource)) {
        const source = task.args.meshSource as unknown as NonNullable<Study['mesh']>;
        try {
          validationMesh = resolveReference(store.root, source);
          if (await fileRevision(validationMesh) !== source.revision) errors.push('Reused mesh changed after preview.');
        } catch { errors.push('Reused mesh is missing.'); }
      } else errors.push('Mesh artifact is missing; complete its dependency first.');
    }
    const state = task.args.caseState;
    const problemtype = typeof task.args.problemtype === 'string' ? task.args.problemtype : undefined;
    if (!object(state) || !problemtype) return [...errors, 'Case state or problemtype is incomplete.'];
    if ((study.geometry || task.args.meshProducedBy === 'adapt') && task.kind === 'generate') {
      // A changed geometry (or an adapted mesh) may have lost a region the
      // case still points at. Names are all we can compare.
      const listing = await this.meshRegions(validationMesh);
      if (listing.regions) {
        const lost = carryOverReport(collectReferences(state as unknown as Json), listing.regions).regions.filter(row => row.status === 'lost');
        if (lost.length) {
          const why = study.geometry
            ? `With ${Object.entries(study.geometry.variables).map(([name, expression]) => `${name} = ${expression}`).join(', ')} the mesh`
            : 'The adapted mesh';
          errors.push(`${why} no longer has ${lost.map(row => row.path).join(', ')}, which the case still references (matched by name only); the solve was not started.`);
        }
      } else errors.push(`Regions could not be compared for this ${task.args.meshProducedBy === 'adapt' ? 'adapted' : 'geometry'} row (${listing.reason ?? 'unknown reason'}); the solve was not started.`);
      errors.push(...await brokenRowMesh(validationMesh));
    }
    const validation = await this.queuedTool(task, 'mesh__case_validate', { meshPath: validationMesh, problemtype, state: withFullSourcePaths(store.root, state as Json) }).catch(error => {
      errors.push(error instanceof Error ? error.message : String(error)); return undefined;
    });
    if (validation && validation.ok !== true) {
      const issues = Array.isArray(validation.issues) ? validation.issues.filter((v): v is string => typeof v === 'string') : [];
      errors.push(...(issues.length ? issues : ['Case validation returned no successful status: ' + JSON.stringify(validation)]));
    }
    const remoteSolve = this.remoteSolver(task, store);
    const schedulerSolve = this.schedulerSolver(task, store);
    const mpiSolve = this.mpiSolver(task, store);
    if (mpiSolve) {
      errors.push(...await mpiSolve.validate(task, store));
      if (runtimeFingerprint(runtime) !== task.args.runtimeRevision) errors.push('Solver runtime settings changed after preview; approve a new plan.');
      if (task.resources?.threads !== Number(task.args.mpiRanks) * Number(task.args.mpiThreadsPerRank)) errors.push('Solver resource reservation does not match its approved MPI allocation.');
    } else if (schedulerSolve) errors.push(...await schedulerSolve.validate(task, store));
    else if (remoteSolve) errors.push(...await remoteSolve.validate(task, store));
    else if (task.kind === 'solve') {
      const report = await this.environmentFor(problemtype, store.root);
      if (task.resources?.verified && task.resources.threads !== task.args.threads) errors.push('Solver resource reservation does not match its approved thread count.');
      const outputReport = discoverOutputs(path.dirname(mesh));
      if (outputReport.unsafe.length) errors.push('Configured output paths must stay inside the run workspace.');
      if (!report.requirementsComplete) errors.push('Problemtype prerequisites are incomplete or not declared.');
      if (!report.manual.capabilities.threads && task.args.threads !== undefined) errors.push('Verified thread control is unavailable.');
      if (typeof task.args.threads === 'number' && task.args.threads > report.cpuCount) errors.push('CPU budget changed; approve a new plan.');
      if (!report.manual.available) errors.push(report.manual.reason ?? 'Manual solver runtime is unavailable.');
      if (runtimeFingerprint(runtime) !== task.args.runtimeRevision) errors.push('Solver runtime settings changed after preview; approve a new plan.');
    }
    return errors;
  }
  private async dispatchQueuedTask(task: Task, store: ProjectStore): Promise<Receipt> {
    const root = store.root, ownerId = task.studyId;
    const outputReceipt = async (state: TaskState, files: { role: string; path: string; revision?: string }[], jobId?: string, message?: string, detail?: Json): Promise<Receipt> => ({
      version: 1, requestId: task.id, ownerId, ...(jobId ? { jobId } : {}), state,
      artifacts: await Promise.all(files.map(async file => ({ role: file.role, ownerId: task.runId,
        reference: reference(root, file.path, file.revision ?? await fileRevision(file.path)) }))), ...(message ? { message } : {}), ...(detail !== undefined ? { detail } : {}),
    });
    const abs = (rel: unknown, what: string) => resolveReference(root, { kind: 'project', path: relativeOutput(rel, what), revision: '' });
    try {
      if (task.kind === 'geometry') {
        const base = task.args.baseSource as unknown as Study['source'];
        const baseFile = resolveReference(root, base), destination = abs(task.args.destination, 'Geometry destination');
        if (await fileRevision(baseFile) !== base.revision) throw new WorkflowToolError('The base geometry changed before it could be copied.', false);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        // Same temp + rename discipline as study_copy_source_into_project; the user's files are only ever read.
        const copyTo = async (from: string, to: string, exclusive: boolean) => {
          const temp = `${to}.${randomUUID()}.tmp`;
          try { await fs.copyFile(from, temp, fsConstants.COPYFILE_EXCL); if (exclusive && await fs.access(to).then(() => true, () => false)) throw new WorkflowToolError('The geometry copy already exists; its status is uncertain.', true); await fs.rename(temp, to); }
          catch (error) { await fs.rm(temp, { force: true }); throw error; }
        };
        await copyTo(baseFile, destination, true);
        for (const sidecar of sidecarCandidates(baseFile)) {
          if (await fs.access(sidecar).then(() => true, () => false)) await copyTo(sidecar, destination + path.basename(sidecar).slice(path.basename(baseFile).length), false);
        }
        const assignments = Object.entries(task.args.variables as Record<string, string>);
        const state = await this.queuedTool(task, 'cad__get_state', { path: destination });
        const existing = Array.isArray(state.variables) ? state.variables.filter((v): v is { name: string; expr: string } => object(v) && typeof v.name === 'string' && typeof v.expr === 'string') : [];
        let next = existing;
        try { for (const [name, expression] of assignments) next = overrideVariable(next, name, String(expression)); }
        catch (error) { throw new WorkflowToolError(error instanceof Error ? error.message : String(error), false); }
        const applied = await this.queuedTool(task, 'cad__set_variables', { path: destination, variables: next });
        for (const [name, expression] of assignments) {
          const set = Array.isArray(applied.variables) ? applied.variables.find((v: unknown) => object(v) && v.name === name) : undefined;
          if (!object(set) || set.expr !== expression || set.error) throw new WorkflowToolError(`CAD did not accept ${name} = ${String(expression)}${object(set) && set.error ? `: ${String(set.error)}` : ''}.`, false);
        }
        return outputReceipt('succeeded', [{ role: 'geometry', path: destination }]);
      }
      if (task.kind === 'mesh') {
        const source = task.args.source as unknown as Study['source'];
        const outputPath = abs(task.args.output, 'Mesh destination'), handoffPath = abs(task.args.handoff, 'Handoff destination');
        const receiptPath = abs(`.kkss/runs/${task.runId}/cad-execution.json`, 'CAD execution receipt');
        await fs.mkdir(path.dirname(outputPath), { recursive: true });
        const result = await this.queuedTool(task, 'cad__export_mesh', { path: resolveReference(root, source), format: 'mdpaElements', outputPath,
          handoffPath, options: task.args.options as Record<string, unknown>, ownerId, requestId: task.id, receiptPath });
        if (!object(result.execution)) throw new WorkflowToolError('CAD runner returned no durable execution receipt; status is uncertain.', true);
        const execution = result.execution;
        if (execution.state !== 'succeeded' || !Array.isArray(execution.artifacts)) throw new WorkflowToolError('CAD runner returned a non-terminal or malformed mesh receipt.', true);
        const executionArtifacts: unknown[] = execution.artifacts;
        for (const [role, file] of [['mesh', outputPath], ['handoff', handoffPath]] as const) {
          const artifact = executionArtifacts.find((entry: unknown) => object(entry) && entry.role === role && object(entry.reference) &&
            path.resolve(String(entry.reference.path)) === file && typeof entry.reference.revision === 'string');
          if (!object(artifact) || !object(artifact.reference) || typeof artifact.reference.revision !== 'string' ||
              await fileRevision(file) !== artifact.reference.revision) {
            throw new WorkflowToolError(`CAD execution receipt is missing a verified ${role} artifact revision.`, false);
          }
        }
        const meshReceiptArtifact = executionArtifacts.find((entry: unknown) => object(entry) && entry.role === 'mesh' && object(entry.reference) &&
          path.resolve(String(entry.reference.path)) === outputPath) as { reference?: { revision?: unknown } } | undefined;
        const handoff = JSON.parse(await fs.readFile(handoffPath, 'utf8')) as Record<string, unknown>;
        if (handoff.version !== 1 || !object(handoff.source) || handoff.source.revision !== task.args.sourceRevision ||
            path.resolve(String(handoff.source.path)) !== resolveReference(root, source) || !Array.isArray(handoff.artifacts) ||
            !handoff.artifacts.some((entry: unknown) => object(entry) && entry.role === 'mesh' && object(entry.reference) &&
              path.resolve(String(entry.reference.path)) === outputPath && entry.reference.revision === meshReceiptArtifact?.reference?.revision)) {
          throw new WorkflowToolError('CAD export did not produce the requested version-1 mesh handoff for this source revision.', false);
        }
        return this.receiptFromCad(result.execution, root, task);
      }
      if (task.kind === 'adapt') {
        // Adapt the predecessor solve's result artifact (never a path from
        // the model, never the predecessor's input mesh) into this run's
        // input directory. The recipe's source hash must name the exact
        // result bytes the receipt recorded, and a referenced region that
        // the adapted mesh lost fails the cycle before any solve starts.
        const outputPath = abs(task.args.output, 'Adapted mesh destination');
        const project = await store.read();
        const solveId = typeof task.args.solveTaskId === 'string' ? task.args.solveTaskId : task.dependencies[0];
        const solve = project?.queue.tasks.find(t => t.id === solveId);
        if (!solve || solve.kind !== 'solve' || solve.state !== 'succeeded' || !solve.receipt) {
          throw new WorkflowToolError('The predecessor solve has no succeeded receipt to adapt from.', false);
        }
        const resultArtifact = solve.receipt.artifacts.find(a => a.role === 'result' && a.ownerId === solve.runId);
        if (!resultArtifact) throw new WorkflowToolError('The predecessor solve attached no result artifact to adapt from.', false);
        const resultPath = resolveReference(root, resultArtifact.reference);
        if (await fileRevision(resultPath) !== resultArtifact.reference.revision) {
          throw new WorkflowToolError('The predecessor result changed after its solve; approve a new plan.', false);
        }
        // Quantity-tolerance stop: evaluate the frozen scalar on this result
        // and compare it with the previous adapt task's recorded value (the
        // adapt that produced the predecessor cycle evaluated the cycle
        // before it). Within tolerance the loop stops HERE — this adapt task
        // fails with the reason recorded, so no adapted mesh and no further
        // cycle solve are started. The first adapt has no predecessor value
        // to compare with and only records its own.
        let stopDetail: Json | undefined;
        const stopSpec = object(task.args.stopQuantity) ? task.args.stopQuantity : undefined;
        if (stopSpec) {
          const evaluated = await this.queuedTool(task, 'mesh__case_evaluate_quantity', {
            path: resultPath, runId: solve.runId,
            field: String(stopSpec.field), kind: String(stopSpec.kind), component: String(stopSpec.component),
            region: typeof stopSpec.region === 'string' && stopSpec.region ? stopSpec.region : 'global',
            reduction: String(stopSpec.reduction), unit: String(stopSpec.unit),
            ...(typeof stopSpec.time === 'number' ? { time: stopSpec.time } : {}),
            ...(typeof stopSpec.timeStep === 'number' ? { timeStep: stopSpec.timeStep } : {}),
          });
          const quantity = object(evaluated.quantity) ? evaluated.quantity : undefined;
          const source = object(evaluated.source) ? evaluated.source : undefined;
          if (evaluated.runId !== solve.runId || !quantity || source?.revision !== resultArtifact.reference.revision) {
            throw new WorkflowToolError('The quantity evaluator returned a record that does not match the predecessor run and result revision; status is uncertain.', true);
          }
          const value = typeof quantity.value === 'number' && Number.isFinite(quantity.value) ? quantity.value : undefined;
          if (value === undefined) {
            throw new WorkflowToolError(`Stop quantity ${String(stopSpec.field)} has no finite value on run ${solve.runId.slice(0, 8)} (${String(stopSpec.reduction)} in ${String(stopSpec.region ?? 'global')}); the adaptive loop stops here. Approve a new plan with a defined quantity or without quantity stopping.`, false);
          }
          const prevAdapt = project?.queue.tasks.find(t => t.kind === 'adapt' && t.runId === solve.runId);
          const prevStop = object(prevAdapt?.receipt?.detail) && object(prevAdapt.receipt.detail.stopQuantity) ? prevAdapt.receipt.detail.stopQuantity : undefined;
          const previousValue = typeof prevStop?.value === 'number' && Number.isFinite(prevStop.value) ? prevStop.value : undefined;
          let change: number | undefined;
          if (previousValue !== undefined) {
            change = Math.abs(value - previousValue);
            const tol = typeof stopSpec.tolerance === 'number' ? stopSpec.tolerance : undefined;
            const rel = typeof stopSpec.relativeTolerance === 'number' ? stopSpec.relativeTolerance : undefined;
            const within = tol !== undefined ? change <= tol : previousValue === 0 ? value === 0 : change <= rel! * Math.abs(previousValue);
            if (within) {
              throw new WorkflowToolError(`Quantity tolerance reached: ${String(stopSpec.field)}/${String(stopSpec.component)} changed from ${previousValue} to ${value} ${String(stopSpec.unit)} between cycles (change ${change}, within ${tol !== undefined ? `${tol} ${String(stopSpec.unit)}` : `${rel} relative`}); the adaptive loop stops here and no further cycle is started.`, false);
            }
          }
          stopDetail = {
            field: String(stopSpec.field), kind: String(stopSpec.kind), component: String(stopSpec.component),
            region: typeof stopSpec.region === 'string' && stopSpec.region ? stopSpec.region : 'global',
            reduction: String(stopSpec.reduction), unit: String(stopSpec.unit), value,
            ...(previousValue !== undefined ? { previousValue, change } : {}),
          };
        }
        if (await fs.access(outputPath).then(() => true, () => false)) {
          throw new WorkflowToolError('The adapted mesh already exists; its origin is uncertain, so it was not overwritten.', true);
        }
        await fs.mkdir(path.dirname(outputPath), { recursive: true });
        const targetElements = typeof task.args.targetElements === 'number' ? task.args.targetElements : undefined;
        const maxElements = typeof task.args.maxElements === 'number' ? task.args.maxElements : undefined;
        const result = await this.queuedTool(task, 'mesh__mesh_adapt', {
          path: resultPath, outputPath,
          variable: String(task.args.variable), mode: String(task.args.mode ?? 'error'),
          hMin: Number(task.args.hMin), hMax: Number(task.args.hMax),
          ...(targetElements !== undefined ? { targetElements } : {}),
        });
        if (typeof result.outputPath !== 'string' || path.resolve(result.outputPath) !== outputPath) {
          throw new WorkflowToolError('The adaptation runner did not write the requested adapted mesh; status is uncertain.', true);
        }
        if (result.sourceResultHash !== resultArtifact.reference.revision) {
          throw new WorkflowToolError('The adaptation runner reported a different source result than the predecessor receipt; status is uncertain.', true);
        }
        const counts = object(result.elementCounts) ? result.elementCounts : undefined;
        const before = Number(counts?.before), after = Number(counts?.after);
        if (!Number.isSafeInteger(before) || before < 1 || !Number.isSafeInteger(after) || after < 1) {
          throw new WorkflowToolError('The adaptation runner returned no usable element counts; status is uncertain.', true);
        }
        if (maxElements !== undefined && after > maxElements) {
          throw new WorkflowToolError(`Element budget reached: adaptation produced ${after} elements, above the approved maximum of ${maxElements}; the loop stops before the next solve.`, false);
        }
        const nextStudy = project?.studies.find(s => s.id === task.studyId);
        const referenced = [...new Set(collectReferences(nextStudy?.caseSettings).map(r => r.path))];
        const emptyRules = (Array.isArray(result.emptyRules) ? result.emptyRules : [])
          .filter((e): e is { path: string } => object(e) && typeof e.path === 'string')
          .map(e => e.path);
        let lost: string[] = referenced.filter(p => emptyRules.includes(p));
        if (outputPath.toLowerCase().endsWith('.mdpa')) {
          const listing = await this.meshRegions(outputPath);
          if (!listing.regions) throw new WorkflowToolError(`Adapted regions could not be verified (${listing.reason ?? 'unknown reason'}); status is uncertain.`, true);
          lost = [...new Set([...lost, ...carryOverReport(collectReferences(nextStudy?.caseSettings), listing.regions).regions.filter(r => r.status === 'lost').map(r => r.path)])];
        } else {
          const parts = new Map<string, { nodes: number; elements: number; conditions: number }>();
          if (Array.isArray(result.subModelParts)) for (const entry of result.subModelParts) {
            if (object(entry) && typeof entry.path === 'string') parts.set(entry.path, { nodes: Number(entry.nodes) || 0, elements: Number(entry.elements) || 0, conditions: Number(entry.conditions) || 0 });
          }
          lost = [...new Set([...lost, ...referenced.filter(p => { const part = parts.get(p); return !part || part.nodes + part.elements + part.conditions === 0; })])];
        }
        if (lost.length) {
          throw new WorkflowToolError(`The adapted mesh no longer has ${lost.join(', ')}, which the case still references (matched by name only); the loop stops before the next solve.`, false);
        }
        const detail: Json = {
          variable: String(task.args.variable), mode: String(task.args.mode ?? 'error'),
          hMin: Number(task.args.hMin), hMax: Number(task.args.hMax),
          ...(targetElements !== undefined ? { targetElements } : {}),
          ...(maxElements !== undefined ? { maxElements } : {}),
          sourceResultHash: resultArtifact.reference.revision,
          elementCounts: { before, after, ...(Number.isSafeInteger(Number(counts?.target)) ? { target: Number(counts!.target) } : {}) },
          ...(object(result.metricBounds) ? { metricBounds: result.metricBounds as Json } : {}),
          regionsChecked: referenced,
          emptyRules,
          ...(stopDetail ? { stopQuantity: stopDetail } : {}),
        };
        const summary = typeof result.summary === 'string' && result.summary.trim()
          ? result.summary
          : `Adapted mesh from ${before} to ${after} element(s) (${String(task.args.mode ?? 'error')} on "${String(task.args.variable)}").`;
        return outputReceipt('succeeded', [{ role: 'mesh', path: outputPath }], undefined, summary, detail);
      }
      const meshPath = abs(task.args.mesh, 'Mesh path'), casePath = abs(task.args.casePath, 'Case state path');
      const state = task.args.caseState as Record<string, unknown>, problemtype = String(task.args.problemtype);
      if (task.kind === 'generate') {
        if (object(task.args.meshSource) && !await fs.access(meshPath).then(() => true, () => false)) {
          const source = task.args.meshSource as unknown as NonNullable<Study['mesh']>;
          const sourcePath = resolveReference(root, source);
          if (await fileRevision(sourcePath) !== source.revision) throw new WorkflowToolError('Reused mesh changed or disappeared before snapshot.', false);
          await fs.mkdir(path.dirname(meshPath), { recursive: true });
          await fs.copyFile(sourcePath, meshPath, fsConstants.COPYFILE_EXCL);
        }
        await this.copyMonitors(task, meshPath, root);
        await this.queuedTool(task, 'mesh__case_write_state', { meshPath, state });
        const generated = await this.queuedTool(task, 'mesh__case_generate', { meshPath, problemtype, state, casePath });
        const written = Array.isArray(generated.written) ? generated.written.filter((value): value is string => typeof value === 'string') : [];
        const files = [casePath, ...written];
        const unique = [...new Set(files)];
        return outputReceipt('succeeded', await Promise.all(unique.map(async file => ({ role: file === casePath ? 'case' : 'input', path: file, revision: await fileRevision(file) }))));
      }
      const runDirectory = abs(task.args.runDirectory, 'Run directory');
      const runtime = this.deps.environment();
      const response = await this.queuedTool(task, 'mesh__case_run', { meshPath, casePath, problemtype, generate: true, waitSeconds: 0,
        python: runtime.python, installPath: runtime.installPath ?? '', extraEnv: runtime.extraEnv ?? {},
        ...(typeof task.args.threads === 'number' ? { threads: task.args.threads } : {}),
        requestId: task.id, ownerId, runDirectory });
      if (!object(response.executionReceipt)) throw new WorkflowToolError('Runner returned no durable execution receipt; status is uncertain.', true);
      return this.receiptFromMesh(response.executionReceipt, root, task);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const uncertain = error instanceof WorkflowToolError ? error.uncertain : true;
      return { version: 1, requestId: task.id, ownerId, state: uncertain ? 'uncertain' : 'failed', artifacts: [], message };
    }
  }
  private async receiptFromMesh(raw: Record<string, unknown>, root: string, task: Task): Promise<Receipt> {
    if (raw.version !== 1 || raw.requestId !== task.id || raw.ownerId !== task.studyId) {
      throw new WorkflowToolError('Mesh execution receipt does not match the requested owner and request.', true);
    }
    const artifacts: Receipt['artifacts'] = [];
    const omitted: string[] = [];
    if (Array.isArray(raw.artifacts)) for (const entry of raw.artifacts) {
      if (!object(entry) || typeof entry.role !== 'string' || typeof entry.path !== 'string') continue;
      const file = path.resolve(entry.path), revision = typeof entry.revision === 'string' ? entry.revision.replace(/^sha256:/, '') : '';
      const directory = resolveReference(root, { kind: 'project', path: relativeOutput(task.args.runDirectory, 'Run directory'), revision: '' });
      if (!file.startsWith(directory + path.sep)) throw new WorkflowToolError('Mesh receipt references an artifact outside its isolated run directory.', true);
      if (!revision) { omitted.push(`${entry.role}: ${typeof entry.revisionUnavailable === 'string' ? entry.revisionUnavailable : 'no stable content revision was provided'}`); continue; }
      artifacts.push({ role: entry.role, ownerId: task.runId, reference: reference(root, file, revision) });
    }
    return { version: 1, requestId: task.id, ownerId: task.studyId, ...(typeof raw.jobId === 'string' ? { jobId: raw.jobId } : {}),
      state: appReceiptState(raw.state), artifacts,
      ...(Array.isArray(raw.outputFindings) ? { outputFindings: raw.outputFindings.filter((v): v is string => typeof v === 'string') } : {}),
      ...(object(raw.resources) && Number.isSafeInteger(raw.resources.requestedThreads) ? { resources: { requestedThreads: Number(raw.resources.requestedThreads), ...(Number.isSafeInteger(raw.resources.effectiveThreads) ? { effectiveThreads: Number(raw.resources.effectiveThreads) } : {}) } } : {}), ...((typeof raw.message === 'string' || omitted.length) ? { message: [typeof raw.message === 'string' ? raw.message : undefined, ...(omitted.length ? [`${omitted.length} artifact(s) were not attached because they have no bounded revision: ${omitted.join('; ')}`] : [])].filter(Boolean).join('\n') } : {}),
      ...(typeof raw.createdAt === 'number' ? { startedAt: raw.createdAt } : {}), ...(typeof raw.updatedAt === 'number' ? { finishedAt: raw.updatedAt } : {}) };
  }
  private receiptFromCad(raw: Record<string, unknown>, root: string, task: Task): Receipt {
    if (raw.version !== 1 || raw.requestId !== task.id || raw.ownerId !== task.studyId) {
      throw new WorkflowToolError('CAD execution receipt does not match the requested owner and request.', true);
    }
    const artifacts: Receipt['artifacts'] = [];
    if (Array.isArray(raw.artifacts)) for (const entry of raw.artifacts) {
      if (!object(entry) || typeof entry.role !== 'string' || !object(entry.reference) || typeof entry.reference.path !== 'string' || typeof entry.reference.revision !== 'string') continue;
      artifacts.push({ role: entry.role, ownerId: task.runId, reference: reference(root, entry.reference.path, entry.reference.revision) });
    }
    const timestamp = (value: unknown): number | undefined => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? Date.parse(value) : undefined;
    const createdAt = timestamp(raw.createdAt), updatedAt = timestamp(raw.updatedAt);
    return { version: 1, requestId: task.id, ownerId: task.studyId, ...(typeof raw.jobId === 'string' ? { jobId: raw.jobId } : {}),
      state: appReceiptState(raw.state), artifacts,
      ...(object(raw.resources) && Number.isSafeInteger(raw.resources.requestedThreads) ? { resources: { requestedThreads: Number(raw.resources.requestedThreads), ...(Number.isSafeInteger(raw.resources.effectiveThreads) ? { effectiveThreads: Number(raw.resources.effectiveThreads) } : {}) } } : {}), ...((typeof raw.message === 'string' || Array.isArray(raw.outputFindings)) ? { message: [typeof raw.message === 'string' ? raw.message : '', ...(Array.isArray(raw.outputFindings) ? raw.outputFindings.filter(v => typeof v === 'string') : [])].filter(Boolean).join(' ') } : {}),
      ...(createdAt !== undefined ? { startedAt: createdAt } : {}),
      ...(updatedAt !== undefined && ['succeeded', 'failed', 'cancelled'].includes(String(raw.state)) ? { finishedAt: updatedAt } : {}) };
  }
  private async lookupQueuedTask(task: Task, store: ProjectStore): Promise<Receipt | undefined> {
    const root = store.root;
    if (task.kind === 'solve') {
      const response = await this.queuedTool(task, 'mesh__case_status', { requestId: task.id, ownerId: task.studyId, runDirectory: resolveReference(root, { kind: 'project', path: relativeOutput(task.args.runDirectory, 'Run directory'), revision: '' }) }).catch(() => undefined);
      return response && object(response.executionReceipt) ? this.receiptFromMesh(response.executionReceipt, root, task) : undefined;
    }
    if (task.kind === 'mesh') {
      const receiptPath = resolveReference(root, { kind: 'project', path: `.kkss/runs/${task.runId}/cad-execution.json`, revision: '' });
      const response = await this.queuedTool(task, 'cad__job_status', { receiptPath, ownerId: task.studyId, requestId: task.id }).catch(() => undefined);
      if (response && response.version === 1 && response.ownerId === task.studyId && response.requestId === task.id) return this.receiptFromCad(response, root, task);
    }
    if (task.kind === 'adapt') {
      // No owner-scoped status endpoint exists for mesh_adapt, and a written
      // output file alone does not prove which result or parameters made it:
      // an interrupted adaptation stays uncertain, never reconciled by guess.
      return undefined;
    }
    if (task.kind === 'geometry') {
      // A synchronous task: the copy plus the swept expression in its sidecar is the only proof of completion.
      const destination = resolveReference(root, { kind: 'project', path: relativeOutput(task.args.destination, 'Geometry destination'), revision: '' });
      try {
        const state = await this.queuedTool(task, 'cad__get_state', { path: destination });
        for (const [name, expression] of Object.entries(task.args.variables as Record<string, string>)) {
          const found = Array.isArray(state.variables) ? state.variables.find((v: unknown) => object(v) && v.name === name) : undefined;
          if (!object(found) || found.expr !== expression) return undefined;
        }
        return { version: 1, requestId: task.id, ownerId: task.studyId, state: 'succeeded', artifacts: [{ role: 'geometry', ownerId: task.runId, reference: reference(root, destination, await fileRevision(destination)) }] };
      } catch { return undefined; }
    }
    const files = task.requiredArtifacts.map(p => resolveReference(root, { kind: 'project', path: relativeOutput(p, 'Required artifact'), revision: '' }));
    try {
      for (const file of files) await fs.access(file);
      if (task.kind === 'mesh') {
        const manifestPath = resolveReference(root, { kind: 'project', path: relativeOutput(task.args.handoff, 'Handoff'), revision: '' });
        const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as Record<string, unknown>;
        if (manifest.version !== 1 || !Array.isArray(manifest.artifacts)) return undefined;
        const artifact = manifest.artifacts.find((v: unknown) => object(v) && v.role === 'mesh' && object(v.reference) && v.reference.path === files[0]);
        if (!object(artifact) || !object(artifact.reference) || typeof artifact.reference.revision !== 'string' || await fileRevision(files[0]) !== artifact.reference.revision) return undefined;
      } else {
        const caseText = await fs.readFile(files[0], 'utf8'), parsed = parseCaseJson(caseText);
        if (!parsed.state || parsed.state.problemtypeId !== task.args.problemtype) return undefined;
        const projectParameters = await fs.readFile(files[1], 'utf8'); JSON.parse(projectParameters);
      }
      return { version: 1, requestId: task.id, ownerId: task.studyId, state: 'succeeded', artifacts: await Promise.all(files.map(async file => ({ role: task.kind === 'mesh' ? 'mesh' : 'input', ownerId: task.runId, reference: reference(root, file, await fileRevision(file)) }))) };
    } catch { return undefined; }
  }
  private async cancelQueuedTask(task: Task, store: ProjectStore): Promise<Receipt> {
    if (task.kind === 'mesh') {
      const receiptPath = resolveReference(store.root, { kind: 'project', path: `.kkss/runs/${task.runId}/cad-execution.json`, revision: '' });
      const response = await this.queuedTool(task, 'cad__job_cancel', { receiptPath, ownerId: task.studyId, requestId: task.id });
      return object(response) && response.version === 1 ? this.receiptFromCad(response, store.root, task) : { version: 1, requestId: task.id, ownerId: task.studyId, state: 'uncertain', artifacts: [] };
    }
    if (task.kind !== 'solve') return { version: 1, requestId: task.id, ownerId: task.studyId, state: 'uncertain', artifacts: [], message: 'This synchronous task has no owner-scoped cancellation endpoint.' };
    const response = await this.queuedTool(task, 'mesh__case_stop', { requestId: task.id, ownerId: task.studyId,
      runDirectory: resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.runDirectory, 'Run directory'), revision: '' }) });
    return object(response.executionReceipt) ? this.receiptFromMesh(response.executionReceipt, store.root, task) : { version: 1, requestId: task.id, ownerId: task.studyId, state: 'uncertain', artifacts: [] };
  }
  private async persistTerminalQueueRuns(store: ProjectStore = this.store()): Promise<void> {
    const project = await store.read();
    if (!project) return;
    const meshes = unattachedMeshes(project, 'mesh'), adapted = unattachedMeshes(project, 'adapt');
    const generations = project.queue.tasks.filter(t => t.kind === 'generate' && t.state === 'succeeded' && (() => {
      const study = project.studies.find(s => s.id === t.studyId);
      return !!study && typeof t.args.caseSettingsRevision === 'string' && fingerprint(study.caseSettings) === t.args.caseSettingsRevision &&
        (fingerprint(study.caseSettings) !== fingerprint(t.args.caseState) || study.caseMeshRevision !== study.mesh?.revision);
    })());
    const terminal = project.queue.tasks.filter(t => t.kind === 'solve' && ['succeeded', 'failed', 'cancelled', 'blocked'].includes(t.state) && !project.studies.find(s => s.id === t.studyId)?.runs.some(r => r.id === t.runId));
    const attachments: { taskId: string; studyId: string; source: Study['source']; mesh: Study['mesh']; handoff: Handoff; intent?: Study['intent']; sourceRevision: string; meshingRevision: string }[] = [];
    for (const task of meshes) {
      try {
        const manifestPath = resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.handoff, 'Handoff'), revision: '' });
        const raw: unknown = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
        if (!object(raw) || raw.version !== 1 || !object(raw.source) || typeof raw.source.path !== 'string' || typeof raw.source.revision !== 'string' ||
            !object(raw.units) || typeof raw.units.scale !== 'number' || !object(raw.options) || typeof raw.engine !== 'string' ||
            typeof raw.engineVersion !== 'string' || typeof raw.engineVersionSource !== 'string' || !Array.isArray(raw.artifacts) ||
            !Array.isArray(raw.groups) || !object(raw.boundaryCoverage) || typeof raw.boundaryCoverage.state !== 'string' || typeof raw.boundaryCoverage.reason !== 'string' || !Array.isArray(raw.findings)) continue;
        const meshFile = resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.output, 'Mesh output'), revision: '' });
        const meshRevision = await fileRevision(meshFile);
        const sourceFile = raw.source.kind === 'project' || raw.source.kind === 'external' ? resolveReference(store.root, raw.source as unknown as Study['source']) : '';
        if (!sourceFile) continue;
        const sourceRevision = await fileRevision(sourceFile);
        const receiptMesh = task.receipt!.artifacts.some(a => a.role === 'mesh' && resolveReference(store.root, a.reference) === meshFile && a.reference.revision === meshRevision);
        if (!receiptMesh) continue;
        const currentStudy = project.studies.find(s => s.id === task.studyId);
        const source = reference(store.root, sourceFile, raw.source.revision);
        const mesh = reference(store.root, meshFile, meshRevision);
        const artifacts = raw.artifacts.flatMap((entry: unknown) => {
          if (!object(entry) || typeof entry.role !== 'string' || typeof entry.ownerId !== 'string' || !object(entry.reference) || typeof entry.reference.path !== 'string' || typeof entry.reference.revision !== 'string') return [];
          try { return [{ role: entry.role, ownerId: entry.ownerId, reference: reference(store.root, resolveReference(store.root, entry.reference as unknown as Study['source']), entry.reference.revision) }]; }
          catch { return []; }
        });
        const intent = await intentFromManifest(store.root, manifestPath, raw);
        const carried = carryIntentIdentities(currentStudy?.intent, intent);
        attachments.push({ taskId: task.id, studyId: task.studyId, source, mesh,
          ...(carried.intent ? { intent: carried.intent } : {}),
          sourceRevision: typeof task.args.sourceRevision === 'string' ? task.args.sourceRevision : sourceRevision,
          meshingRevision: fingerprint(task.args.options), handoff: { version: 1, exportId: String(raw.exportId ?? task.id), source,
            replayRevision: String(raw.replayRevision ?? ''), units: { length: typeof raw.units.length === 'string' ? raw.units.length : null, scale: raw.units.scale },
            options: JSON.parse(JSON.stringify(raw.options)) as Json, engine: raw.engine, engineVersion: raw.engineVersion, engineVersionSource: raw.engineVersionSource,
            artifacts, groups: raw.groups as Handoff['groups'], boundaryCoverage: raw.boundaryCoverage as Handoff['boundaryCoverage'], findings: raw.findings as Handoff['findings'] } });
      } catch { /* Preserve the mesh export, but attach only verified evidence. */ }
    }
    const adaptedAttachments: { taskId: string; studyId: string; mesh: NonNullable<Study['mesh']>; sourceRevision: string; meshingRevision: string }[] = [];
    for (const task of adapted) {
      try {
        const artifact = task.receipt!.artifacts.find(a => a.role === 'mesh' && a.ownerId === task.runId);
        if (!artifact) continue;
        const meshFile = resolveReference(store.root, artifact.reference);
        if (await fileRevision(meshFile) !== artifact.reference.revision) continue;
        const study = project.studies.find(s => s.id === task.studyId); if (!study) continue;
        adaptedAttachments.push({ taskId: task.id, studyId: task.studyId, mesh: structuredClone(artifact.reference),
          sourceRevision: typeof task.args.sourceRevision === 'string' ? task.args.sourceRevision : study.source.revision,
          meshingRevision: fingerprint(study.meshing) });
      } catch { /* Attach only verified adapted meshes. */ }
    }
    if (!terminal.length && !attachments.length && !adaptedAttachments.length && !generations.length) return;
    const sizes = new Map<string, number>();
    for (const task of terminal) {
      const count = typeof task.args.mesh === 'string' ? await elementCount(store.root, { kind: 'project', path: task.args.mesh, revision: '' }) : undefined;
      if (count) sizes.set(task.id, count);
    }
    await store.update(p => {
      // Two checks of the queue can overlap: only the first may attach a mesh or record a run.
      const first = (taskId: string) => { const task = p.queue.tasks.find(t => t.id === taskId); return !!task && !task.attached && (task.attached = true); };
      for (const attached of attachments) {
        const study = p.studies.find(s => s.id === attached.studyId); if (!study || !first(attached.taskId)) continue;
        study.mesh = attached.mesh; study.meshSourceRevision = attached.sourceRevision;
        study.meshOptionsRevision = attached.meshingRevision; study.handoff = attached.handoff;
        if (attached.intent) study.intent = attached.intent; else delete study.intent;
      }
      for (const attached of adaptedAttachments) {
        const study = p.studies.find(s => s.id === attached.studyId); if (!study || !first(attached.taskId)) continue;
        study.mesh = attached.mesh; study.meshSourceRevision = attached.sourceRevision;
        study.meshOptionsRevision = attached.meshingRevision; delete study.caseMeshRevision;
        // An adapted mesh has no CAD manifest: the predecessor's intent no
        // longer describes it, so it is dropped rather than drifted.
        delete study.intent;
      }
      for (const task of generations) {
        const study = p.studies.find(s => s.id === task.studyId); if (!study) continue;
        if (typeof task.args.caseSettingsRevision === 'string' && fingerprint(study.caseSettings) === task.args.caseSettingsRevision) {
          study.caseSettings = JSON.parse(JSON.stringify(task.args.caseState)) as Json;
          study.caseMeshRevision = study.mesh?.revision;
        }
      }
      for (const task of terminal) {
        const study = p.studies.find(s => s.id === task.studyId); if (!study || study.runs.some(r => r.id === task.runId)) continue;
        const meshTask = p.queue.tasks.find(t => t.runId === task.runId && t.kind === 'mesh');
        const receipt = task.receipt ?? { version: 1 as const, requestId: task.id, ownerId: task.studyId, state: task.state, artifacts: [], message: task.error ?? 'A dependency did not complete.' };
        const meshArtifact = receipt.artifacts.find(a => a.role === 'mesh') ?? meshTask?.receipt?.artifacts.find(a => a.role === 'mesh');
        const meshRevision = meshArtifact?.reference.revision ?? study.mesh?.revision ?? 'missing';
        const adaptedFrom = ((): AdaptationProvenance | undefined => {
          const adaptTaskId = typeof task.args.adaptTaskId === 'string' ? task.args.adaptTaskId : undefined;
          const adaptTask = adaptTaskId ? p.queue.tasks.find(t => t.id === adaptTaskId && t.kind === 'adapt') : undefined;
          if (!adaptTask) return undefined;
          const detail = adaptTask.receipt?.detail;
          const counts = object(detail) && object(detail.elementCounts) ? detail.elementCounts : undefined;
          const before = Number(counts?.before), after = Number(counts?.after);
          return {
            studyId: typeof adaptTask.args.sourceStudyId === 'string' ? adaptTask.args.sourceStudyId : task.studyId,
            runId: typeof adaptTask.args.sourceRunId === 'string' ? adaptTask.args.sourceRunId : '',
            taskId: adaptTask.id,
            variable: String(adaptTask.args.variable),
            mode: adaptTask.args.mode === 'hessian' ? 'hessian' : 'error',
            hMin: Number(adaptTask.args.hMin), hMax: Number(adaptTask.args.hMax),
            ...(typeof adaptTask.args.targetElements === 'number' ? { targetElements: adaptTask.args.targetElements } : {}),
            ...(typeof adaptTask.args.maxElements === 'number' ? { maxElements: adaptTask.args.maxElements } : {}),
            ...(object(detail) && typeof detail.sourceResultHash === 'string' ? { sourceResultHash: detail.sourceResultHash } : {}),
            ...(Number.isSafeInteger(before) && Number.isSafeInteger(after) ? { elementCounts: { before, after, ...(Number.isSafeInteger(Number(counts?.target)) ? { target: Number(counts!.target) } : {}) } } : {}),
          };
        })();
        const local = !task.args.mpiRanks && !this.deps.remote?.() && !(object(receipt.detail) && receipt.detail.scheduler);
        const meshElements = sizes.get(task.id);
        study.runs.push({ ...(local ? { machine: machineKey() } : {}), ...(meshElements ? { meshElements } : {}), id: task.runId, studyId: study.id, sourceRevision: typeof task.args.sourceRevision === 'string' ? task.args.sourceRevision : study.source.revision, meshRevision,
          settings: task.args.caseState ?? null, directory: `.kkss/runs/${task.runId}`, state: task.state, artifacts: receipt.artifacts,
          ...(object(task.args.restartedFrom) && typeof (task.args.restartedFrom as Record<string, unknown>).runId === 'string' && (typeof (task.args.restartedFrom as Record<string, unknown>).label === 'number' || (task.args.restartedFrom as Record<string, unknown>).label === 'latest')
            ? { restartedFrom: task.args.restartedFrom as { runId: string; label: number | "latest" } } : {}),
          ...(adaptedFrom ? { adaptedFrom } : {}),
          receipt, ...(receipt.outputFindings ? { outputFindings: receipt.outputFindings } : {}), ...((): { resources?: NonNullable<Run['resources']> } => {
            const peak = this.peakRss.get(task.id);
            const merged = peak === undefined ? receipt.resources : mergePeakResources(receipt.resources, peak, task.args.threads) ?? receipt.resources;
            return merged ? { resources: merged } : {};
          })(), ...(receipt.startedAt !== undefined ? { startedAt: receipt.startedAt } : {}), ...(receipt.finishedAt !== undefined ? { finishedAt: receipt.finishedAt } : {}) });
        p.activeStudyId = study.id; p.activeRunId = task.runId;
      }
    });
  }
  /** The effective material library folders: the injected setting when the
   *  host wired one, else mesh's own default — the same folders the mesh
   *  sidebar scans through the shim. */
  private materialLibraryPaths(): string[] {
    return this.deps.materialLibraryPaths?.() ?? [...DEFAULT_MATERIAL_LIBRARY_PATHS];
  }

  /** `app__materials_list`: built-ins plus the project library, each row with its source. */
  materialsList(): unknown {
    return listMaterials(this.deps.root(), this.materialLibraryPaths());
  }

  /** Pack `.kkss/project.json` and every project-contained file it references into one archive. */
  async projectPack(args: Record<string, unknown>): Promise<unknown> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies to pack.');
    const includeRuns = args.includeRuns === true, out = path.resolve(text(args, 'outputPath'));
    const files: { path: string; data: Uint8Array }[] = [], external: { owner: string; path: string }[] = [], missing: string[] = [];
    let total = 0;
    const add = async (rel: string) => {
      const data = await fs.readFile(path.join(store.root, rel));
      total += data.length;
      if (total > 2 * 1024 ** 3) throw new Error('Project is larger than the 2 GB archive limit.');
      files.push({ path: rel, data });
    };
    for (const { owner, ref } of collectProjectReferences(project, includeRuns)) {
      if (ref.kind === 'external') { external.push({ owner, path: ref.path }); continue; }
      const rel = safeRelative(ref.path);
      if (!rel) throw new Error(`Unsafe reference path: ${ref.path}`);
      try { await add(rel); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') missing.push(rel); else throw e; }
    }
    // The project material library travels with the archive: preset files
    // are referenced by no study role, so nothing above would carry them.
    {
      const packed = new Set(files.map(f => f.path));
      // CAD stores the chosen preset on the Part, separately from the library.
      const root = await fs.realpath(store.root);
      for (const { owner, ref } of collectProjectReferences(project, false)) for (const suffix of ['.parts.json', '.simulation.json']) {
        if (ref.kind !== 'project' || !/:(source|baseSource)$/.test(owner)) continue;
        const rel = safeRelative(ref.path + suffix);
        if (!rel || packed.has(rel)) continue;
        const file = path.join(root, rel);
        const info = await fs.lstat(file).catch(e => { if (e.code !== 'ENOENT') throw e; });
        if (!info?.isFile() || !safeRelative(path.relative(root, await fs.realpath(file)))) continue;
        await add(rel);
        packed.add(rel);
      }
      for (const rel of presetArchiveFiles(store.root, this.materialLibraryPaths())) {
        if (packed.has(rel)) continue;
        try { await add(rel); packed.add(rel); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') missing.push(rel); else throw e; }
      }
    }
    if (includeRuns) for (const study of project.studies) for (const run of study.runs) {
      const walk = async (dir: string): Promise<void> => {
        for (const entry of await fs.readdir(path.join(store.root, dir), { withFileTypes: true }).catch(() => [])) {
          const rel = `${dir}/${entry.name}`;
          if (entry.isDirectory()) await walk(rel); else if (entry.isFile() && files.length < 5000) await add(rel);
        }
      };
      await walk(run.directory);
    }
    const report = { archive: out, includesRuns: includeRuns, external, missing, ...(await rightsReport(store.root, project.studies)) };
    if (args.dryRun === true) return { written: false, files: files.length, bytes: total, ...report };
    const copy = packagedProject(project, includeRuns); files.push({ path: '.kkss/project.json', data: new TextEncoder().encode(JSON.stringify(copy, null, 2) + '\n') });
    await writeFileAtomic(out, buildArchive(project, files, external, includeRuns, new Date().toISOString()));
    return { files: files.length, bytes: total, ...report };
  }

  /** The one relink code path: `app__study_relink_source` and the archive-import prompt both call it. */
  async relinkSource(studyId: string, sourcePath: string): Promise<unknown> {
    const file = path.resolve(sourcePath), revision = await fileRevision(file);
    return this.change((project, current) => {
      const study = this.study(project, studyId);
      study.source = reference(current.root, file, revision);
      project.activeStudyId = study.id; delete project.activeRunId;
      return { studyId: study.id, source: study.source, readiness: undefined };
    });
  }

  /**
   * Repoint a mesh, base-source, handoff or run-artifact reference at a moved file. Unlike `relinkSource` this never accepts a
   * replacement: the file's bytes must match the recorded revision, so nothing downstream goes stale and nothing is guessed.
   */
  async relinkReference(args: Record<string, unknown>): Promise<unknown> {
    const studyId = text(args, 'studyId'), role = text(args, 'role'), file = path.resolve(text(args, 'path'));
    const from = typeof args.from === 'string' && args.from ? args.from : undefined;
    if (role === 'source') throw new Error('Use app__study_relink_source for a study geometry file.');
    const pick = (study: Study) => {
      const refs = referencesForRole(study, role).filter(ref => from === undefined || ref.path === from);
      if (refs.length === 0) throw new Error(from === undefined ? `This study holds no ${role} reference.` : `No ${role} reference is recorded at ${from}.`);
      if (refs.length > 1) throw new Error(`${refs.length} ${role} references exist; pass \`from\` with the recorded path of the one to relink.`);
      return refs[0];
    };
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project.');
    const recorded = pick(this.study(project, studyId)), actual = await fileRevision(file);
    if (actual !== recorded.revision) return { relinked: false, reason: 'The file differs from the recorded revision; relocation needs the same bytes. Re-attach or rebuild instead.', expectedRevision: recorded.revision, actualRevision: actual };
    return this.change((p, s) => {
      const ref = pick(this.study(p, studyId));
      if (ref.revision !== recorded.revision) throw new Error('The reference changed while relinking.');
      Object.assign(ref, reference(s.root, file, actual));
      return { relinked: true, studyId, role, reference: ref };
    });
  }

  /** Unpack into a new folder; damaged or missing members are listed, never silently skipped, and nothing existing is overwritten. */
  async projectUnpack(args: Record<string, unknown>): Promise<unknown> {
    const archive = path.resolve(text(args, 'archivePath')), dest = path.resolve(text(args, 'destination'));
    const exists = (rel: string) => { try { return !!fsSync.statSync(path.join(dest, rel)); } catch { return false; } };
    const zip = readZip(new Uint8Array(await fs.readFile(archive)));
    const plan = planUnpack(zip.members, exists);
    if (plan.conflicts.length) return { unpacked: false, reason: 'Destination already holds files from this archive; choose an empty folder.', conflicts: plan.conflicts.slice(0, 50), problems: plan.problems, unsafeMembers: zip.unsafeMembers };
    for (const f of plan.files) {
      const target = path.resolve(dest, f.path);
      if (!target.startsWith(dest + path.sep)) throw new Error(`Unsafe path: ${f.path}`);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await writeFileAtomic(target, f.data);
    }
    const unresolvedExternalRefs = unresolvedExternal(plan.manifest, p => fsSync.existsSync(p));
    const externalReferences = plan.manifest.external.map(e => ({ ...e, exists: fsSync.existsSync(e.path) }));
    return { unpacked: true, destination: dest, files: plan.files.length, problems: plan.problems, unsafeMembers: zip.unsafeMembers, externalReferences, unresolvedExternal: unresolvedExternalRefs };
  }

  /** Receipt, environment report and solver-log tails of the selected run, for the diagnostics bundle. Text only, capped. */
  async runDiagnostics(): Promise<{ name: string; text: string }[]> {
    const out: { name: string; text: string }[] = [];
    let store: ProjectStore;
    try { store = this.store(); } catch { return out; }
    const project = await store.read();
    const study = project?.studies.find(x => x.id === project.activeStudyId);
    const run = study?.runs.find(x => x.id === project?.activeRunId) ?? study?.runs[study.runs.length - 1];
    if (!project || !study || !run) return out;
    out.push({ name: 'run/receipt.json', text: JSON.stringify({ studyId: study.id, run: { id: run.id, state: run.state, settings: run.settings, resources: run.resources, outputFindings: run.outputFindings, receipt: run.receipt } }, null, 2) });
    try { out.push({ name: 'run/environment.json', text: JSON.stringify(await this.environment(false), null, 2) }); } catch { /* optional */ }
    const dir = path.join(store.root, run.directory);
    const walk = async (d: string, depth: number): Promise<void> => {
      for (const e of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) {
        const full = path.join(d, e.name);
        if (e.isDirectory() && depth < 3) await walk(full, depth + 1);
        else if (e.isFile() && /\.(log|out|err)$/i.test(e.name) && out.length < 12) {
          const handle = await fs.open(full, 'r');
          try {
            const { size } = await handle.stat(), len = Math.min(size, 100_000), buf = Buffer.alloc(len);
            await handle.read(buf, 0, len, size - len);
            out.push({ name: `run/${path.relative(dir, full).split(path.sep).join('/')}`, text: buf.toString('utf8') });
          } finally { await handle.close(); }
        }
      }
    };
    await walk(dir, 0);
    return out;
  }

  /**
   * Read bounded display-only stdout tail, latest versioned convergence record,
   * and live solver process-tree CPU/RSS for one queued task. Stdout is never
   * parsed for a convergence or completion verdict.
   */
  async queueTaskOutput(taskId: string, opts: { offset?: number; maxBytes?: number } = {}): Promise<TaskRunOutput> {
    const store = this.store(), project = await store.read();
    const task = project?.queue.tasks.find(t => t.id === taskId);
    if (!task) throw new Error('Unknown queue task.');
    const maxBytes = Math.min(MAX_RUN_OUTPUT_BYTES, Math.max(1, Math.floor(opts.maxBytes ?? MAX_RUN_OUTPUT_BYTES)));
    const offset = typeof opts.offset === 'number' && Number.isSafeInteger(opts.offset) && opts.offset > 0 ? opts.offset : 0;
    const base: TaskRunOutput = {
      taskId: task.id, studyId: task.studyId, runId: task.runId, state: task.state,
      stdout: '', offset: 0, totalBytes: 0, truncated: false, remote: false,
    };
    if (task.kind !== 'solve') {
      return { ...base, note: `Live solver output is only available for solve tasks (this task is ${task.kind}).` };
    }
    const remote = this.deps.remote?.();
    if (remote) {
      const remoteDir = `kkss-runs/${task.studyId}-${task.runId}`;
      const logRes = await remote.ssh(remote.host, remoteTailCommand(`${remoteDir}/stdout.log`, offset, maxBytes)).catch(() => undefined);
      const parsedLog = logRes?.code === 0 ? parseRemoteTailOutput(logRes.stdout) : undefined;
      let convergence: LiveConvergenceSummary | undefined;
      let history: LiveConvergenceSummary[] = [];
      for (const convName of ['kkss-convergence-v2.jsonl', 'kkss-convergence-v1.jsonl']) {
        const convRes = await remote.ssh(remote.host, remoteTailCommand(`${remoteDir}/input/${convName}`, 0, 64_000)).catch(() => undefined);
        const parsedConv = convRes?.code === 0 ? parseRemoteTailOutput(convRes.stdout) : undefined;
        if (parsedConv?.chunk) {
          history = parseConvergenceHistory(parsedConv.chunk);
          convergence = history.at(-1);
          if (convergence) break;
        }
      }
      let resources: LiveProcessResources | undefined;
      if (task.state === 'running') {
        const recRes = await remote.ssh(remote.host, readReceiptCommand(remoteDir)).catch(() => undefined);
        if (recRes?.code === 0) {
          try {
            const raw = JSON.parse(recRes.stdout) as { pid?: unknown; startedAt?: unknown };
            if (typeof raw.pid === 'number' && typeof raw.startedAt === 'number') {
              const psRes = await remote.ssh(remote.host, PS_TREE_COMMAND).catch(() => undefined);
              if (psRes?.code === 0) resources = parsePsTree(psRes.stdout, raw.pid, raw.startedAt);
            }
          } catch { /* ignore unreadable receipt */ }
        }
      }
      return {
        ...base,
        remote: true,
        stdout: parsedLog?.chunk ?? '',
        offset: parsedLog ? parsedLog.totalBytes : offset,
        totalBytes: parsedLog?.totalBytes ?? 0,
        truncated: parsedLog ? parsedLog.startOffset > 0 : false,
        ...(convergence ? { convergence, history: liveSamples(history) } : {}),
        ...(resources ? { resources } : {}),
        ...(!parsedLog ? { note: 'No remote stdout.log yet.' } : {}),
      };
    }

    // Local solve (either local MPI under .kkss/runs/<runId>/mpi or mesh__case_run under runDirectory)
    const runDir = resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.runDirectory, 'Run directory'), revision: '' });
    const mpiDir = typeof task.args.mpiRanks === 'number' ? path.join(store.root, '.kkss', 'runs', task.runId, 'mpi') : undefined;
    const logCandidates = [
      ...(mpiDir ? [path.join(mpiDir, 'stdout.log')] : []),
      path.join(runDir, 'stdout.log'),
    ];
    for (const entry of await fs.readdir(runDir, { withFileTypes: true }).catch(() => [])) {
      if (entry.isFile() && /\.(kratosrun\.log|log|out)$/i.test(entry.name)) {
        const full = path.join(runDir, entry.name);
        if (!logCandidates.includes(full)) logCandidates.push(full);
      }
    }
    let logFile: string | undefined;
    for (const candidate of logCandidates) {
      if (await fs.access(candidate).then(() => true, () => false)) { logFile = candidate; break; }
    }
    if (logFile) {
      const handle = await fs.open(logFile, 'r');
      try {
        const { size } = await handle.stat();
        const start = Math.max(0, size - maxBytes);
        const len = size - start;
        const buf = Buffer.alloc(len);
        if (len > 0) await handle.read(buf, 0, len, start);
        const capped = capUtf8Tail(buf, maxBytes);
        base.stdout = capped.text;
        base.offset = size;
        base.totalBytes = size;
        base.truncated = start > 0 || capped.truncated;
      } finally { await handle.close(); }
    } else {
      base.note = 'No stdout.log written yet.';
    }

    // Latest versioned convergence record (display only)
    const convDirs = [...(mpiDir ? [path.join(mpiDir, 'input')] : []), runDir];
    for (const dir of convDirs) {
      for (const convName of ['kkss-convergence-v2.jsonl', 'kkss-convergence-v1.jsonl']) {
        const convPath = path.join(dir, convName);
        try {
          const handle = await fs.open(convPath, 'r');
          try {
            const { size } = await handle.stat();
            const len = Math.min(size, 256_000);
            const buf = Buffer.alloc(len);
            if (len > 0) await handle.read(buf, 0, len, size - len);
            const history = parseConvergenceHistory(buf.toString('utf8'));
            if (history.length) { base.convergence = history.at(-1); base.history = liveSamples(history); break; }
          } finally { await handle.close(); }
        } catch { /* optional */ }
      }
      if (base.convergence) break;
    }

    // Saved monitor points from the solver-live hook (display only; a solve without monitors writes none).
    for (const dir of convDirs) {
      const text = await fs.readFile(path.join(dir, 'kkss-live-monitors-v1.jsonl'), 'utf8').catch(() => undefined);
      const series = text ? monitorSeries(text) : [];
      if (series.length) { base.monitors = series; break; }
    }

    // Process-tree CPU time and RSS (trusted only with matching start time)
    if (task.state === 'running') {
      const sampled = await this.sampleLocalSolver(runDir, mpiDir);
      if (sampled) base.resources = sampled;
    }
    return base;
  }

  /** Process-tree CPU/RSS of a local solve; the root PID is trusted only with its recorded start time. */
  private async sampleLocalSolver(runDir: string, mpiDir: string | undefined): Promise<LiveProcessResources | undefined> {
    let pid: number | undefined;
    let startedAt: number | undefined;
    if (mpiDir) {
      try {
        const raw = JSON.parse(await fs.readFile(path.join(mpiDir, 'receipt.json'), 'utf8')) as { pid?: unknown; startedAt?: unknown };
        if (typeof raw.pid === 'number') pid = raw.pid;
        if (typeof raw.startedAt === 'number') startedAt = raw.startedAt;
      } catch { /* ignore */ }
    } else {
      for (const entry of await fs.readdir(runDir, { withFileTypes: true }).catch(() => [])) {
        if (!entry.isFile() || !entry.name.endsWith('.kratosrun.json')) continue;
        try {
          const parsed = parseRunJson(await fs.readFile(path.join(runDir, entry.name), 'utf8'));
          if (parsed.sidecar?.pid && parsed.sidecar.startedAt) {
            pid = parsed.sidecar.pid;
            startedAt = parsed.sidecar.startedAt;
            break;
          }
        } catch { /* ignore */ }
      }
    }
    if (pid === undefined || startedAt === undefined) return undefined;
    try {
      if (process.platform === 'win32') {
        const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_TREE_SCRIPT.replace('%PID%', String(pid))], { timeout: 8_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
        return parseWindowsProcessTree(stdout, pid, startedAt);
      }
      const { stdout } = await promisify(execFile)('sh', ['-c', PS_TREE_COMMAND], { timeout: 3_000, maxBuffer: 2 * 1024 * 1024 });
      return parsePsTree(stdout, pid, startedAt);
    } catch { return undefined; /* process exited or the sampler is unavailable */ }
  }

  /** Running peak resident set per local solve task, sampled on the queue tick. */
  private peakRss = new Map<string, number>();
  private async trackPeakRss(store: ProjectStore): Promise<void> {
    if (this.deps.remote?.()) return;
    const project = await store.read();
    if (!project) return;
    for (const task of project.queue.tasks) {
      if (task.kind !== 'solve' || task.state !== 'running' || typeof task.args.runDirectory !== 'string') continue;
      try {
        const runDir = resolveReference(store.root, { kind: 'project', path: relativeOutput(task.args.runDirectory, 'Run directory'), revision: '' });
        const mpiDir = typeof task.args.mpiRanks === 'number' ? path.join(store.root, '.kkss', 'runs', task.runId, 'mpi') : undefined;
        const sampled = await this.sampleLocalSolver(runDir, mpiDir);
        if (sampled && sampled.rssBytes > (this.peakRss.get(task.id) ?? 0)) this.peakRss.set(task.id, sampled.rssBytes);
      } catch { /* sampling is best effort */ }
    }
  }

  private async listAllTemplates(): Promise<{ scope: 'project' | 'user'; filePath: string; template: StudyTemplate }[]> {
    const out: { scope: 'project' | 'user'; filePath: string; template: StudyTemplate }[] = [];
    const root = this.deps.root();
    if (root) {
      for (const item of await listTemplateFiles(path.join(root, '.kkss', 'templates'))) {
        out.push({ scope: 'project', ...item });
      }
    }
    const userDir = this.deps.templatesDir?.();
    if (userDir) {
      for (const item of await listTemplateFiles(userDir)) {
        out.push({ scope: 'user', ...item });
      }
    }
    return out;
  }

  private async saveStudyTemplate(args: Record<string, unknown>): Promise<{ scope: 'project' | 'user'; filePath: string; template: StudyTemplate }> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const study = this.study(project, text(args, 'studyId'));
    const scope: 'project' | 'user' = args.scope === 'user' && this.deps.templatesDir?.() ? 'user' : 'project';
    const dir = scope === 'user' ? this.deps.templatesDir!() : path.join(store.root, '.kkss', 'templates');
    const template = extractStudyTemplate(study, {
      id: typeof args.id === 'string' && args.id.trim() ? args.id.trim() : undefined,
      name: text(args, 'name'),
      description: typeof args.description === 'string' ? args.description : undefined,
      regionLabels: object(args.regionLabels) ? (args.regionLabels as Record<string, string>) : undefined,
      thresholds: object(args.thresholds) ? (args.thresholds as Record<string, Json>) : undefined,
      resources: object(args.resources) ? (args.resources as { threads?: number; mpiRanks?: number }) : undefined,
    });
    const filePath = await saveTemplateFile(dir, template);
    this.deps.changed();
    return { scope, filePath, template };
  }

  private async applyStudyTemplate(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const templateId = text(args, 'templateId');
    const all = await this.listAllTemplates();
    const match = all.find(t => t.template.id === templateId || t.template.name === templateId);
    if (!match) throw new Error(`Study template not found: ${templateId}`);
    const regionMap: Record<string, string> = object(args.regionMap)
      ? Object.fromEntries(Object.entries(args.regionMap).filter(([, v]) => typeof v === 'string')) as Record<string, string>
      : {};
    const apply = args.apply === true;

    if (typeof args.studyId === 'string' && args.studyId.trim()) {
      const store = this.store(), project = await store.read();
      if (!project) throw new Error('No project studies.');
      const study = this.study(project, args.studyId.trim());
      let availableRegions: string[] | undefined;
      if (study.mesh) {
        try {
          const meshPath = resolveReference(store.root, study.mesh);
          if (meshPath.toLowerCase().endsWith('.mdpa')) {
            availableRegions = (await this.meshRegions(meshPath)).regions;
          }
        } catch { /* optional prefill */ }
      }
      const appliedResult = applyStudyTemplate(match.template, regionMap, availableRegions);
      const currentSettingsRev = fingerprint(study.caseSettings);
      if (!apply) {
        return {
          applied: false,
          studyId: study.id,
          templateId: match.template.id,
          expectedSettingsRevision: currentSettingsRev,
          ...appliedResult,
        };
      }
      if (typeof args.expectedSettingsRevision !== 'string' || !args.expectedSettingsRevision) {
        throw new Error('expectedSettingsRevision is required to apply a template to an existing study.');
      }
      if (args.expectedSettingsRevision !== currentSettingsRev) {
        throw new Error('The study settings changed since the template preview was created.');
      }
      if (appliedResult.missingPlaceholders.length > 0) {
        throw new Error(`Missing region mappings for template placeholders: ${appliedResult.missingPlaceholders.join(', ')}`);
      }
      const updated = await this.change(p =>
        this.setStudySettings(p, study.id, { meshing: appliedResult.meshing, caseSettings: appliedResult.caseSettings })
      );
      return { applied: true, study: updated, mapped: appliedResult.mapped };
    }

    const appliedResult = applyStudyTemplate(match.template, regionMap);
    if (!apply) {
      return {
        applied: false,
        templateId: match.template.id,
        ...appliedResult,
      };
    }
    if (appliedResult.missingPlaceholders.length > 0) {
      throw new Error(`Missing region mappings for template placeholders: ${appliedResult.missingPlaceholders.join(', ')}`);
    }
    const name = text(args, 'name');
    const source = path.resolve(text(args, 'source'));
    const revision = await fileRevision(source);
    const created = await this.change((p, store) => {
      const study: Study = {
        id: randomUUID(),
        name,
        source: reference(store.root, source, revision),
        meshing: appliedResult.meshing,
        caseSettings: appliedResult.caseSettings,
        runs: [],
      };
      p.studies.push(study);
      p.activeStudyId = study.id;
      delete p.activeRunId;
      return study;
    });
    return { applied: true, study: created, mapped: appliedResult.mapped };
  }

  private async hasGitRepo(root: string): Promise<boolean> {
    let cur = path.resolve(root);
    for (let i = 0; i < 6; i++) {
      try {
        await fs.access(path.join(cur, '.git'));
        return true;
      } catch {
        const parent = path.dirname(cur);
        if (parent === cur) break;
        cur = parent;
      }
    }
    return false;
  }

  private async listSnapshots(studyId?: string): Promise<Record<string, unknown>> {
    const store = this.store();
    const snapshots = await listStudySnapshots(store.root, studyId);
    const gitDetected = await this.hasGitRepo(store.root);
    return {
      snapshots,
      gitDetected,
      ...(gitDetected ? { note: 'This project is inside a git repository; committing .kkss/project.json and sidecars is recommended where git is available.' } : {}),
    };
  }

  private async createSnapshot(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const study = this.study(project, text(args, 'studyId'));
    const manifest = await createStudySnapshot(store.root, study, {
      name: text(args, 'name'),
      note: typeof args.note === 'string' ? args.note : undefined,
    });
    this.deps.changed();
    return { snapshot: manifest };
  }

  private async restoreSnapshot(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const snapshotId = text(args, 'snapshotId');
    const payload = await loadSnapshotPayload(store.root, snapshotId);
    const studyId = typeof args.studyId === 'string' && args.studyId.trim() ? args.studyId.trim() : payload.manifest.studyId;
    const study = this.study(project, studyId);
    const diff = previewSnapshotDiff(study, payload);
    const list = await listStudySnapshots(store.root, study.id);
    const entry = list.find(s => s.manifest.id === snapshotId);
    const apply = args.apply === true;
    if (!apply) {
      return {
        applied: false,
        snapshot: payload.manifest,
        meshStatus: entry?.meshStatus ?? 'none',
        ...(entry?.meshStatusDetail ? { meshStatusDetail: entry.meshStatusDetail } : {}),
        ...diff,
      };
    }
    if (typeof args.expectedSettingsRevision !== 'string' || !args.expectedSettingsRevision) {
      throw new Error('expectedSettingsRevision is required to restore a snapshot.');
    }
    if (args.expectedSettingsRevision !== diff.expectedSettingsRevision) {
      throw new Error('The study settings changed since the snapshot restore preview was created.');
    }
    const autoSnapshot = await createStudySnapshot(store.root, study, {
      name: `auto-before-restore-${payload.manifest.name}`,
      note: `Automatic snapshot before restoring ${payload.manifest.id}`,
      auto: true,
    });
    const updated = await this.change(p =>
      this.setStudySettings(p, study.id, { meshing: payload.meshing, caseSettings: payload.caseSettings })
    );
    // Restore sidecars if present in snapshot and source path exists.
    try {
      const sourcePath = resolveReference(store.root, study.source);
      if (payload.meshOptionsSidecar) {
        await writeFileAtomic(`${sourcePath}.mesh.json`, payload.meshOptionsSidecar);
      }
      if (payload.editsSidecar) {
        await writeFileAtomic(`${sourcePath}.edits.json`, payload.editsSidecar);
      }
    } catch { /* sidecars optional if source moved */ }
    return {
      applied: true,
      autoSnapshot,
      restoredFrom: payload.manifest.id,
      study: updated,
      ...diff,
    };
  }

  private async bindStudyParameter(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const studyId = text(args, 'studyId');
    const sourceStudyId = text(args, 'sourceStudyId');
    const targetPath = text(args, 'targetPath');
    const study = this.study(project, studyId);
    this.study(project, sourceStudyId);
    const pathCheck = validateNumericSettingsPath(study.caseSettings, targetPath);
    if (!pathCheck.ok) throw new Error(pathCheck.reason);

    const cycle = detectBindingCycle(project.studies, studyId, sourceStudyId);
    if (cycle) throw new Error(`Binding cycle refused: ${cycle.join(' -> ')}`);

    if (!object(args.quantity)) throw new Error('quantity definition is required.');
    const q = args.quantity;
    const kind = q.kind === 'Nodal' || q.kind === 'Elemental' || q.kind === 'Conditional' ? q.kind : undefined;
    if (!kind || typeof q.field !== 'string' || typeof q.component !== 'string' || typeof q.region !== 'string' || typeof q.time !== 'number' || typeof q.reduction !== 'string' || typeof q.unit !== 'string') {
      throw new Error('quantity must specify field, kind, component, region, time, reduction and unit.');
    }
    const unitFactor = typeof args.unitFactor === 'number' && Number.isFinite(args.unitFactor) && args.unitFactor > 0 ? args.unitFactor : undefined;
    const targetUnit = typeof args.targetUnit === 'string' && args.targetUnit.trim() ? args.targetUnit.trim() : undefined;
    if (targetUnit && targetUnit !== q.unit && unitFactor === undefined) {
      throw new Error(`Incompatible declared units (${q.unit} vs ${targetUnit}) without a unitFactor.`);
    }

    const binding: QuantityBinding = {
      targetPath,
      sourceStudyId,
      quantity: { field: q.field, kind, component: q.component, region: q.region, time: q.time, reduction: q.reduction, unit: q.unit },
      ...(unitFactor !== undefined ? { unitFactor } : {}),
      ...(targetUnit ? { targetUnit } : {}),
    };
    const resolved = resolveQuantityBinding(project.studies, binding);
    if (resolved.state === 'resolved') {
      binding.resolvedSourceRevision = resolved.sourceRevision;
    }

    const updated = await this.change(p => {
      const current = this.study(p, studyId);
      const next = (current.quantityBindings ?? []).filter(b => b.targetPath !== targetPath);
      next.push(binding);
      current.quantityBindings = next;
      return current;
    });
    return { studyId: updated.id, binding, status: resolved };
  }

  /** Records what is expected before the run. The assistant's tool always
   *  writes as `assistant` and may not replace the user's own prediction. */
  async setPrediction(args: Record<string, unknown>, author: PredictionAuthor): Promise<Record<string, unknown>> {
    const studyId = text(args, 'studyId');
    const clear = args.prediction === null;
    const fields = clear ? undefined : parsePrediction(args.prediction);
    const updated = await this.change(p => {
      const current = this.study(p, studyId);
      writePrediction(current, fields, author);
      return current;
    });
    return { studyId: updated.id, prediction: updated.prediction ?? null };
  }

  /** Sensor nodes from the last result file of each chosen run (sensorPlacement.ts). Reads only. */
  /** One nodal value per node for each chosen run, all on one mesh. */
  private async runValues(args: Record<string, unknown>) {
    const store = this.store(), project = await store.read();
    if (!project) throw new Error('No project studies.');
    const wanted = Array.isArray(args.runs) ? args.runs.filter(object) as { studyId?: unknown; runId?: unknown }[] : [];
    if (wanted.length < 2 || wanted.length > 60) throw new Error('Choose 2 to 60 runs.');
    const field = text(args, 'field'), component = typeof args.component === 'string' ? args.component.toLowerCase() : 'magnitude';
    const values: number[][] = [], used: { studyId: string; runId: string; study: string; file: string }[] = [];
    let coords: Float32Array | undefined;
    let meshFile: string | undefined;
    let first: Awaited<ReturnType<typeof parseVtkFile>> | undefined;
    for (const w of wanted) {
      const study = this.study(project, String(w.studyId)), run = study.runs.find(r => r.id === w.runId);
      if (!run || run.state !== 'succeeded') throw new Error('Choose succeeded runs only.');
      const last = run.artifacts.filter(a => a.role === 'result' && a.ownerId === run.id && a.reference.path.toLowerCase().endsWith('.vtk'))
        .sort((a, b) => a.reference.path.localeCompare(b.reference.path, undefined, { numeric: true })).at(-1);
      if (!last) throw new Error(`Run of ${study.name} has no VTK result file.`);
      const file = resolveReference(store.root, last.reference);
      if (await fileRevision(file) !== last.reference.revision) throw new Error(`Refused: ${path.basename(file)} has changed since the run.`);
      const model = await parseVtkFile(file);
      if (coords && (model.coords.length !== coords.length || model.coords.some((v, i) => Math.abs(v - coords![i]!) > 1e-6 * (1 + Math.abs(v))))) throw new Error('The runs are on different meshes.');
      coords ??= model.coords;
      first ??= model;
      meshFile ??= study.mesh && resolveReference(store.root, study.mesh);
      const data = model.fields.find(f => f.variable === field && f.kind === 'Nodal');
      if (!data) throw new Error(`Run of ${study.name} has no nodal ${field}.`);
      const axis = ['x', 'y', 'z'].indexOf(component);
      if (data.components > 1 && axis < 0 && component !== 'magnitude') throw new Error('component must be x, y, z or magnitude.');
      const column = new Array<number>(model.nodeCount).fill(Number.NaN);
      const at = new Map(Array.from(model.nodeIds, (id, i) => [id, i]));
      data.ids.forEach((id, row) => {
        const v = data.values.subarray(row * data.components, (row + 1) * data.components);
        column[at.get(id)!] = data.components === 1 ? v[0]! : axis >= 0 ? v[axis]! : Math.hypot(...v);
      });
      values.push(column);
      used.push({ studyId: study.id, runId: run.id, study: study.name, file: last.reference.path });
    }
    return { values, used, coords: coords!, meshFile, model: first!, field, component };
  }
  private async fieldRebuild(args: Record<string, unknown>): Promise<unknown> {
    const { values, used, coords, model, field, component } = await this.runValues(args);
    const readings = (Array.isArray(args.sensors) ? args.sensors.filter(object) : []).map(s => ({ node: Number(s.nodeIndex) - 1, value: Number(s.value) }));
    const out = rebuildField(values, readings);
    const name = `${field}_${component.toUpperCase()}_ESTIMATE`;
    let written: string | undefined;
    if (typeof args.outputPath === 'string' && args.apply === true) {
      written = path.resolve(args.outputPath);
      if (!written.toLowerCase().endsWith('.vtk')) throw new Error('The estimate is written as a .vtk file.');
      if (await fs.access(written).then(() => true, () => false)) throw new Error('Refused: that file exists. An estimate never replaces a result.');
      const fields = [{ kind: 'Nodal' as const, variable: name, components: 1, ids: model.nodeIds, values: out.field }];
      await writeFileAtomic(written, writeVtkLegacyTs({ ...model, fields }));
    }
    return {
      field: name, patterns: out.patterns, sensors: readings.length, misfit: out.misfit,
      outsideRuns: out.outside.map(node => ({ nodeIndex: node + 1, position: [coords[3 * node]!, coords[3 * node + 1]!, coords[3 * node + 2]!] })),
      min: out.field.reduce((a, v) => Math.min(a, v), Infinity), max: out.field.reduce((a, v) => Math.max(a, v), -Infinity),
      runs: used.map(u => u.study), ...(written ? { written } : {}),
      note: 'An estimate from earlier runs, not a solver result: it can only show patterns those runs had.',
    };
  }
  private async sensorPlacement(args: Record<string, unknown>, mark = false): Promise<unknown> {
    if (mark) args = { ...args, runs: groupRuns((await this.store().read())!, text(args, 'studyId')) };
    const { values, used, coords, meshFile, model, field, component } = await this.runValues(args);
    const excludedRegions = Array.isArray(args.excludeRegions) ? args.excludeRegions.map(String) : [];
    const blocked = new Set<string>();
    const key = (x: number, y: number, z: number) => [x, y, z].map(v => Math.fround(v).toPrecision(5)).join(' ');
    if (excludedRegions.length) {
      if (!meshFile || !meshFile.toLowerCase().endsWith('.mdpa')) throw new Error('Excluding regions needs an MDPA mesh.');
      const geometry = parseMdpaGeometry(await fs.readFile(meshFile, 'utf8'));
      for (const name of excludedRegions) {
        const region = geometry.regions.get(name);
        if (!region) throw new Error(`No region "${name}" in the mesh.`);
        for (const id of region.nodes) { const p = geometry.nodes.get(id); if (p) blocked.add(key(p[0]!, p[1]!, p[2]!)); }
      }
    }
    const xyz = (n: number) => [coords[3 * n]!, coords[3 * n + 1]!, coords[3 * n + 2]!] as const;
    const sensors = placeSensors(values, Number(args.count), n => !blocked.has(key(...xyz(n))));
    const marked = mark ? await writeSensorMarks(this.store().root, model, sensors.map(s => s.index), field) : undefined;
    if (marked) await this.deps.open(marked);
    return {
      ...(marked ? { marked, sensorMarks: true, summary: [`${sensors.length} sensor position(s) for ${field} ${component}, from ${used.length} runs. They are shown in the mesh view, coloured by rank in the SENSOR field.`, ...sensors.map((s, i) => `${i + 1}: ${xyz(s.index).map(v => v.toPrecision(4)).join(', ')} (unexplained after it: ${(100 * s.remaining).toPrecision(2)} %)`), 'This covers only the conditions in those runs.'].join('\n') } : {}),
      field, component, runs: used, excludedRegions,
      sensors: sensors.map(s => ({ nodeIndex: s.index + 1, position: xyz(s.index), remainingError: s.remaining })),
      note: 'remainingError is the largest part of any node still unexplained, relative to the largest value. It covers only the conditions in these runs.',
    };
  }

  private async setShaft(args: Record<string, unknown>): Promise<unknown> {
    const shaft = args.shaft === null ? undefined : args.shaft as ShaftInput;
    if (shaft !== undefined) checkShaft(shaft);
    const study = await this.change(p => {
      const current = this.study(p, text(args, 'studyId'));
      if (shaft) current.shaft = structuredClone(shaft); else delete current.shaft;
      return current;
    });
    return { studyId: study.id, shaft: study.shaft ?? null };
  }

  /** Replace a study's user-typed model assumptions (roadmap item 25). They
   *  ride every later run review beside the derived ones; they are not part
   *  of any settings fingerprint, so recording one never stales a run. */
  private async setStudyAssumptions(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const studyId = text(args, 'studyId');
    if (!Array.isArray(args.assumptions) || args.assumptions.some(a => typeof a !== 'string')) {
      throw new Error('assumptions must be an array of strings.');
    }
    const userAssumptions = sanitizeUserAssumptions(args.assumptions);
    const updated = await this.change(p => {
      const current = this.study(p, studyId);
      if (userAssumptions.length > 0) current.assumptions = userAssumptions;
      else delete current.assumptions;
      return current;
    });
    return {
      studyId: updated.id,
      userAssumptions,
      assumptions: deriveModelAssumptions(updated.caseSettings ?? null, userAssumptions),
    };
  }

  /** Replace a study's user-entered engineering limits and conservation
   *  balances. They judge results, never change one: not
   *  fingerprinted, so recording limits stales nothing; every later run review
   *  assesses them against that run's saved quantities and recorded settings.
   *  A balance with a missing term is not-assessed, a near-zero reference never
   *  divides by zero, and every term carries its origin. An empty list clears them. */
  private async setStudyLimits(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const studyId = text(args, 'studyId');
    if (!Array.isArray(args.limits)) throw new Error('limits must be an array.');
    const limits = sanitizeStudyLimits(args.limits);
    if (args.limits.length > 0 && limits.length === 0) {
      throw new Error('No valid limit: max/min/band/balance need a field and component with their number(s); conservation needs at least two signed terms, each with a source (quantity selector or numeric setting path with a unit), and a valid normalization/reference.');
    }
    const updated = await this.change(p => {
      const current = this.study(p, studyId);
      if (limits.length > 0) current.limits = limits;
      else delete current.limits;
      return current;
    });
    return { studyId: updated.id, limits };
  }

  /** Replace the saved report definition (roadmap item 22d): the
   *  figures its exports render on request. Like limits, it describes
   *  presentation only — not fingerprinted, stales nothing. */
  private async setStudyReportDefinition(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const studyId = text(args, 'studyId');
    if (!args.definition || typeof args.definition !== 'object' || Array.isArray(args.definition)) {
      throw new Error('definition must be an object with a figures list.');
    }
    const definition = sanitizeReportDefinition(args.definition);
    if (Array.isArray((args.definition as Record<string, unknown>).figures)
      && (args.definition as { figures: unknown[] }).figures.length > 0 && !definition.figures?.length) {
      throw new Error('No valid figure: each needs source "mesh" or "cad" (and a non-negative integer frame for mesh series).');
    }
    const updated = await this.change(p => {
      const current = this.study(p, studyId);
      if (definition.figures?.length) current.reportDefinition = definition;
      else delete current.reportDefinition;
      return current;
    });
    return { studyId: updated.id, definition: updated.reportDefinition ?? {} };
  }

  /** Render a study's defined figures for an export (roadmap item 22a). Mesh
   *  figures render the run's result file through `mesh__view_render` (PNG
   *  written beside the export, then embedded); CAD figures render the
   *  study source through `cad__render_snapshot`. Every failure is a named
   *  gap on that figure, never a failed export. */
  private async renderReportFigures(study: Study, run: Run | undefined): Promise<RenderedFigure[]> {
    const defs = study.reportDefinition?.figures ?? [];
    const root = this.store().root;
    const out: RenderedFigure[] = [];
    const MAX_FIGURE_BYTES = 4_000_000;
    for (const [i, def] of defs.entries()) {
      const label = def.label ?? (def.source === 'mesh' ? `Result view ${i + 1}` : `Model view ${i + 1}`);
      try {
        if (def.source === 'mesh') {
          const artifact = run?.artifacts.find(a => a.role === 'result' && a.ownerId === run.id);
          if (!artifact || !run) {
            out.push({
              label, status: 'unavailable', reason: 'no result file is attached to this run',
              caption: figureCaption(def, { fileName: '(no result file)', revision: run?.meshRevision ?? 'none recorded' }),
            });
            continue;
          }
          const resultFile = resolveReference(root, artifact.reference);
          const dir = path.join(root, '.kkss', 'reviews');
          await fs.mkdir(dir, { recursive: true });
          const pngFile = path.join(dir, `fig-${run.id}-${i}.png`);
          const rendered = await this.invokeMcp('mesh__view_render', {
            path: resultFile, outputPath: pngFile, overwrite: true,
            ...(def.template ? { template: def.template } : {}),
            ...(def.frame !== undefined ? { frame: def.frame } : {}),
          });
          const series = (rendered.series ?? {}) as { frame?: number; steps?: number; label?: string };
          const view = (rendered.view ?? {}) as { source?: string };
          const caption = figureCaption(def, {
            fileName: path.basename(resultFile), revision: artifact.reference.revision,
            frame: typeof series.frame === 'number' ? series.frame : def.frame,
            steps: typeof series.steps === 'number' ? series.steps : undefined,
            stepLabel: typeof series.label === 'string' ? series.label : undefined,
            viewSource: typeof view.source === 'string' ? view.source : undefined,
          });
          if (rendered.supported !== true) {
            out.push({ label, status: 'unavailable', reason: String(rendered.reason ?? rendered.error ?? 'the headless renderer is unavailable on this machine'), caption });
            continue;
          }
          const bytes = await fs.readFile(pngFile);
          if (bytes.length > MAX_FIGURE_BYTES) {
            out.push({ label, status: 'unavailable', reason: `rendered PNG is ${bytes.length} bytes, over the 4 MB embed cap`, caption });
            continue;
          }
          out.push({ label, status: 'rendered', caption, imageDataUrl: `data:image/png;base64,${bytes.toString('base64')}` });
        } else {
          const sourceFile = resolveReference(root, study.source);
          if (!this.deps.callMcpTool) throw new Error('MCP execution is not connected.');
          const result = await this.deps.callMcpTool('cad__render_snapshot', {
            path: sourceFile,
            ...(def.view ? { view: { kind: 'named', name: def.view } } : {}),
          }) as { isError?: boolean; content?: Array<Record<string, unknown>> };
          const caption = figureCaption(def, { fileName: path.basename(sourceFile), revision: study.source.revision });
          const image = result.content?.find(b => b.type === 'image' && typeof b.data === 'string');
          const textBlock = result.content?.find(b => b.type === 'text' && typeof b.text === 'string');
          let supportedFalse: string | undefined;
          if (typeof textBlock?.text === 'string') {
            try {
              const parsed = JSON.parse(textBlock.text) as Record<string, unknown>;
              if (parsed.supported === false) supportedFalse = String(parsed.reason ?? parsed.error ?? 'snapshot rendering is unavailable on this machine');
              if (Array.isArray(parsed.images)) {
                const first = parsed.images.find((im: Record<string, unknown>) => typeof im.data === 'string');
                if (first) { out.push({ label, status: 'rendered', caption, imageDataUrl: `data:${String(first.mimeType ?? 'image/png')};base64,${String(first.data)}` }); continue; }
              }
            } catch { /* plain-text result: fall through to the image-block check */ }
          }
          if (result.isError || supportedFalse || !image) {
            out.push({ label, status: 'unavailable', reason: supportedFalse ?? (result.isError ? 'render_snapshot reported an error' : 'no image was returned'), caption });
            continue;
          }
          out.push({ label, status: 'rendered', caption, imageDataUrl: `data:${String(image.mimeType ?? 'image/png')};base64,${String(image.data)}` });
        }
      } catch (error) {
        out.push({
          label, status: 'unavailable', reason: error instanceof Error ? error.message : String(error),
          caption: figureCaption(def, { fileName: def.source === 'mesh' ? '(result file)' : path.basename(resolveReference(root, study.source)), revision: def.source === 'mesh' ? (run?.meshRevision ?? 'none recorded') : study.source.revision }),
        });
      }
    }
    return out;
  }

  /** The explicit project folder's filtered tree (roadmap item 21): routable
   *  documents with sidecars folded under them, nested by folder, and the
   *  study store's runs grouped under their study. Exists only for an
   *  explicit root — the same safety rule problemtype discovery follows —
   *  and reads directory entries only: nothing it finds is executed. */
  async projectTree(): Promise<Record<string, unknown>> {
    const root = this.deps.root();
    if (!root) throw new Error('No explicit project folder is set (File ▸ Open Folder…); the project tree exists only for one.');
    const files: Array<{ path: string; isDirectory: boolean }> = [];
    const walk = async (rel: string, depth: number): Promise<void> => {
      if (files.length > PROJECT_TREE_MAX_FILES * 2 || depth > 8) return;
      let entries: Array<{ name: string; isDirectory(): boolean }>;
      try { entries = await fs.readdir(path.join(root, rel), { withFileTypes: true }) as unknown as Array<{ name: string; isDirectory(): boolean }>; }
      catch { return; }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        const childRel = rel ? `${rel}/${entry.name}` : entry.name;
        const isDir = entry.isDirectory();
        files.push({ path: childRel, isDirectory: isDir });
        if (isDir && !PROJECT_TREE_SKIP_DIRS.has(entry.name)) await walk(childRel, depth + 1);
      }
    };
    await walk('', 0);
    const project = await this.store().read().catch(() => null);
    const studies = (project?.studies ?? []).map(s => ({
      id: s.id, name: s.name,
      runs: s.runs.map(r => ({ id: r.id, state: r.state })),
      ...(s.source.kind === 'project' ? { sourcePath: s.source.path } : {}),
      ...(s.mesh?.kind === 'project' ? { meshPath: s.mesh.path } : {}),
    }));
    const tree = buildProjectTree(files, studies, p => modeForFile(path.join(root, p), 'cad'));
    return { projectRoot: root, entries: tree.root, truncated: tree.truncated, fileCount: tree.fileCount };
  }

  /** Write one report export (JSON + offline HTML, plus PDF when asked —
   *  roadmap item 22): the PDF is rendered from the same HTML by the
   *  injected printer, so the three files can never disagree. A pdf request
   *  with no printer (headless) refuses before anything is written. */
  private async writeReportExport(root: string, stem: string, payload: unknown, html: string, format: unknown): Promise<{ jsonFile: string; htmlFile: string; pdfFile?: string }> {
    if (format !== undefined && format !== 'html' && format !== 'pdf') throw new Error('format must be "html" or "pdf".');
    if (format === 'pdf' && !this.deps.printHtmlToPdf) {
      throw new Error('PDF export needs a window to render through, which headless runs do not have; export again with format "html".');
    }
    const directory = path.join(root, '.kkss', 'reviews');
    const jsonFile = path.join(directory, `${stem}.json`), htmlFile = path.join(directory, `${stem}.html`);
    await writeFileAtomic(jsonFile, JSON.stringify(payload, null, 2) + '\n');
    await writeFileAtomic(htmlFile, html);
    if (format !== 'pdf') return { jsonFile, htmlFile };
    const pdfFile = path.join(directory, `${stem}.pdf`);
    await writeFileAtomic(pdfFile, await this.deps.printHtmlToPdf!(html));
    return { jsonFile, htmlFile, pdfFile };
  }

  /** Report, inputs and results of chosen runs in one checkable package (verificationBundle.ts). */
  private async exportVerificationBundle(args: Record<string, unknown>): Promise<unknown> {
    const wanted = Array.isArray(args.runs) ? args.runs.filter(object) as { studyId?: unknown; runId?: unknown }[] : [];
    if (!wanted.length || wanted.length > 20) throw new Error('Choose 1 to 20 runs.');
    const out = path.resolve(text(args, 'outputPath'));
    if (!out.toLowerCase().endsWith('.zip')) throw new Error('outputPath must end in .zip.');
    const runs = [];
    for (const w of wanted) {
      const { study, run, review } = await this.buildRunReview(String(w.studyId), String(w.runId));
      if (run.state !== 'succeeded') throw new Error('Only succeeded runs can be packaged.');
      // The run records which geometry it used; a study edited since then cannot vouch for it.
      if (run.sourceRevision !== study.source.revision) throw new Error(`Refused: ${path.basename(study.source.path)} (source) changed since this run.`);
      runs.push({ run, source: study.source, review, html: reviewHtml(review) });
    }
    const bundle = await buildBundle(this.store().root, homedir(), runs);
    if (args.apply !== true) return { written: false, outputPath: out, files: bundle.files, note: 'Preview. Call again with apply: true to write it.' };
    if (fsSync.existsSync(out)) throw new Error('The output file already exists.');
    await writeFileAtomic(out, bundle.zip);
    return { written: true, outputPath: out, files: bundle.files };
  }

  tools(): AppTool[] {
    const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[], invoke: AppTool['invoke']): AppTool => ({ name: `app__${name}`, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, invoke });
    const str = { type: 'string', minLength: 1 };
    return [
      tool('check_simulation_environment', 'Check manual and tool-server runtimes independently without installing software. Reports selected case requirements and available resources.', {}, [], () => this.environment(true)),
      tool('view_snapshot', 'Capture the focused CAD or mesh view as an image, so you can see what the user sees (presentation only: nothing is written or changed). The image is shown in the transcript like other tool images. Call it when the user refers to what is on screen ("this face", "the red region"). Only a mode view is captured, never the chat, terminal or Settings; the Settings toggle can turn this off.', {}, [], async () => {
        if (!this.deps.captureView) throw new Error('View snapshots are unavailable here (no focused viewer; headless runs never capture).');
        const shot = await this.deps.captureView();
        return {
          content: [
            { type: 'text', text: JSON.stringify({ captured: true, mode: shot.mode, file: shot.file ?? null }) },
            { type: 'image', data: shot.data, mimeType: shot.mimeType },
          ],
        };
      }),
      tool('view_commands', 'List the presentation commands of the focused CAD or mesh view that the assistant may run (framing, standard views, display toggles, panel reveals): each with its id, title, category, availability and parameters. Only presentation is offered — commands that would edit a document, save a file or run a case are never listed here.', {}, [], async () => {
        if (!this.deps.viewCatalogue) throw new Error('View commands are unavailable here (no focused viewer; headless runs have none).');
        const { mode, entries } = await this.deps.viewCatalogue();
        return { mode, commands: filterPresentationCommands(mode, entries) };
      }),
      tool('view_command', 'Run one presentation command by id in the focused view (from app__view_commands), with optional args by parameter name. Presentation only: framing the model, a standard view, a display toggle, the zoom-to-selection framing on CAD. It changes what the user sees, never a document. Returns what the view reported (mesh view commands report only that they were sent).', {
        id: str,
        args: { type: 'object', additionalProperties: true },
      }, ['id'], async args => {
        if (!this.deps.viewCatalogue || !this.deps.invokeViewCommand) throw new Error('View commands are unavailable here (no focused viewer; headless runs have none).');
        const id = text(args, 'id');
        const { mode, entries } = await this.deps.viewCatalogue();
        const entry = filterPresentationCommands(mode, entries).find(e => e.id === id);
        if (!entry) throw new Error(`"${id}" is not an available presentation command of the focused ${mode === 'cad' ? 'CAD' : 'mesh'} view. Use app__view_commands to list them.`);
        if (!entry.available) throw new Error(`"${id}" is unavailable: ${entry.reason ?? 'not available now'}`);
        const callArgs = args.args && typeof args.args === 'object' && !Array.isArray(args.args) ? args.args as Record<string, unknown> : undefined;
        const result = await this.deps.invokeViewCommand(id, callArgs);
        return { mode, id, ...result };
      }),
      tool('project_tree', 'List the explicit project folder\'s tree: files KKSS can open (with the mode that owns each), their sidecars folded underneath, nested by folder, plus the project\'s studies with their runs grouped beneath. Only for an explicit project folder (File ▸ Open Folder…); capped and truncated-flagged rather than exhaustive. Use it to discover paths instead of guessing them.', {}, [], () => this.projectTree()),
      tool('study_list', 'List the current project studies and geometry-to-results readiness.', {}, [], () => this.snapshot()),
      tool('study_import_handoff', 'Import a version-1 CAD MDPA handoff after verifying current source and mesh hashes. Converts references to portable project-relative paths where possible.', { name: str, manifestPath: str }, ['name', 'manifestPath'], args => this.importHandoff(args)),
      tool('materials_list', 'Read-only: list material presets — the built-ins plus the project library (the kratos.materials.extraPaths folders, default .kratos/materials, under the explicit project root) — each row with its source and origin. This is the same catalog the mesh sidebar shows; to apply one to a case use mesh__case_material_assign with workspaceDirs set to the project root.', {}, [], async () => this.materialsList()),
      tool('study_create', 'Create an opt-in study in the selected project, referencing existing geometry without changing it.', { name: str, source: str }, ['name', 'source'], async args => {
        const source = path.resolve(text(args, 'source')), revision = await fileRevision(source);
        return this.change((p, store) => {
          const study: Study = { id: randomUUID(), name: text(args, 'name'), source: reference(store.root, source, revision), meshing: {}, caseSettings: null, runs: [] };
          p.studies.push(study); p.activeStudyId = study.id; delete p.activeRunId; return study;
        });
      }),
      tool('study_templates', 'Read-only: list saved study templates from the project (.kkss/templates/) and user data folder.', {}, [], async () => ({
        templates: await this.listAllTemplates(),
      })),
      tool('study_template_save', 'Save a study setup as a reusable JSON template with region names replaced by labelled placeholders, without any mesh, result, or absolute path.', {
        studyId: str,
        name: str,
        id: str,
        description: { type: 'string' },
        scope: { enum: ['project', 'user'] },
        regionLabels: { type: 'object', additionalProperties: { type: 'string' } },
        thresholds: { type: 'object' },
        resources: { type: 'object', properties: { threads: { type: 'integer' }, mpiRanks: { type: 'integer' } }, additionalProperties: false },
      }, ['studyId', 'name'], args => this.saveStudyTemplate(args)),
      tool('study_template_apply', 'Preview or apply a saved study template onto an existing study (bound to expectedSettingsRevision) or create a new study from it on new geometry. Without apply=true this only previews.', {
        templateId: str,
        studyId: str,
        name: str,
        source: str,
        regionMap: { type: 'object', additionalProperties: { type: 'string' } },
        apply: { type: 'boolean' },
        expectedSettingsRevision: str,
      }, ['templateId'], args => this.applyStudyTemplate(args)),
      tool('study_snapshots', 'Read-only: list named study snapshots under .kkss/snapshots/ with mesh revision status and whether the project is inside a git repository.', {
        studyId: str,
      }, [], args => this.listSnapshots(typeof args.studyId === 'string' && args.studyId.trim() ? args.studyId.trim() : undefined)),
      tool('study_snapshot', 'Save a named, hashed snapshot of a study (store entry, case settings, meshing options and source sidecars) under .kkss/snapshots/ without copying meshes or results.', {
        studyId: str,
        name: str,
        note: { type: 'string' },
      }, ['studyId', 'name'], args => this.createSnapshot(args)),
      tool('study_snapshot_restore', 'Preview or restore a study snapshot. Without apply=true this returns the settings diff, mesh revision status and expectedSettingsRevision. Applying writes an automatic snapshot first and marks dependents stale.', {
        snapshotId: str,
        studyId: str,
        apply: { type: 'boolean' },
        expectedSettingsRevision: str,
      }, ['snapshotId'], args => this.restoreSnapshot(args)),
      tool('study_bind_parameter', 'Bind a numeric dotted caseSettings path on one study to another study\'s saved scalar quantity definition (with optional unitFactor). Refuses cycles, non-numeric paths, and incompatible declared units without a factor.', {
        studyId: str,
        targetPath: str,
        sourceStudyId: str,
        quantity: {
          type: 'object',
          properties: {
            field: str,
            kind: { enum: ['Nodal', 'Elemental', 'Conditional'] },
            component: str,
            region: str,
            time: { type: 'number' },
            reduction: str,
            unit: str,
          },
          required: ['field', 'kind', 'component', 'region', 'time', 'reduction', 'unit'],
          additionalProperties: false,
        },
        unitFactor: { type: 'number', exclusiveMinimum: 0 },
        targetUnit: str,
      }, ['studyId', 'targetPath', 'sourceStudyId', 'quantity'], args => this.bindStudyParameter(args)),
      tool('study_prediction_set', 'Record what you expect a saved quantity of this study to be, before the run: field and component, optional region and reduction, value (or low and high), unit and a short reason. It is stored marked as the assistant\'s own prediction and shown beside the result in every run review; it judges nothing. You must not write or replace the user\'s own prediction. prediction: null clears your own.', {
        studyId: str,
        prediction: {
          anyOf: [
            { type: 'null' },
            { type: 'object', additionalProperties: false, required: ['field', 'component', 'unit', 'reason'], properties: {
              field: str, component: str, region: str, reduction: str,
              value: { type: 'number' }, low: { type: 'number' }, high: { type: 'number' }, unit: str, reason: str,
            } },
          ],
        },
      }, ['studyId', 'prediction'], args => this.setPrediction(args, 'assistant')),
      tool('study_assumptions_set', 'Replace a study\'s user-typed model assumptions (what the problemtype cannot know, e.g. contact neglected). They are listed in every run review beside the assumptions derived from the case settings; they change no solve and stale nothing. An empty list clears them.', {
        studyId: str,
        assumptions: { type: 'array', items: str, maxItems: 20 },
      }, ['studyId', 'assumptions'], args => this.setStudyAssumptions(args)),
      tool('study_limits_set', 'Replace a study\'s user-entered engineering limits. Every run review then assesses them against that run\'s saved quantities as Verdicts tiles (pass, marginal within the margin, fail, or not assessed with the reason when no matching quantity or its unit is missing); a verdict is a comparison against the user\'s own number, never a claim that a design is safe. Each limit: label, kind (max|min|band|balance|conservation), field and component of a saved quantity, optional region and unit; limit for max/min, low and high for band, otherField/otherComponent (and optional otherRegion/otherUnit) plus tolerancePercent for balance; margin is the amber-zone fraction (default 0.1). A conservation limit instead gives 2–12 terms {label, sign (+1|-1), coefficient?, origin?, source}: source is either {kind:"quantity", field, component, region?, unit?} selecting a current saved quantity (latest time) or {kind:"setting", path, unit} reading a numeric dotted caseSettings path from the run; every term must share one unit. It also takes normalization (maxAbsTerm default|sumAbsTerms|fixed with positive reference), tolerancePercent (default 5), nearZeroReference (default 1e-12), optional absoluteTolerance used when the reference is near zero so relative imbalance is never divided by zero, and signConvention (how signs are meant). A missing boundary/term or null quantity makes the balance not-assessed naming what is missing; every term and its origin are included in the verdict detail and JSON. Limits change no solve and stale nothing. An empty list clears them.', {
        studyId: str,
        limits: {
          type: 'array', maxItems: 20,
          items: {
            type: 'object', additionalProperties: false,
            properties: {
              label: str, kind: { type: 'string', enum: ['max', 'min', 'band', 'balance', 'conservation'] },
              field: str, component: str, region: str, unit: str,
              limit: { type: 'number' }, low: { type: 'number' }, high: { type: 'number' }, margin: { type: 'number' },
              otherField: str, otherComponent: str, otherRegion: str, otherUnit: str, tolerancePercent: { type: 'number' },
              terms: {
                type: 'array', minItems: 2, maxItems: 12,
                items: {
                  type: 'object', additionalProperties: false,
                  properties: {
                    label: str, sign: { type: 'number', enum: [1, -1] }, coefficient: { type: 'number' }, origin: str,
                    source: {
                      type: 'object', additionalProperties: false,
                      properties: { kind: { type: 'string', enum: ['quantity', 'setting'] }, field: str, component: str, region: str, unit: str, path: str },
                      required: ['kind'],
                    },
                  },
                  required: ['label', 'sign', 'source'],
                },
              },
              normalization: { type: 'string', enum: ['maxAbsTerm', 'sumAbsTerms', 'fixed'] },
              reference: { type: 'number' }, nearZeroReference: { type: 'number' }, absoluteTolerance: { type: 'number' },
              signConvention: str,
            },
          },
        },
      }, ['studyId', 'limits'], args => this.setStudyLimits(args)),
      tool('study_report_definition_set', 'Replace the saved report definition: the figures its exports render with figures:true (roadmap item 22). Each figure: source "mesh" (rendered from the run\'s result file through view_render; optional template name and series frame) or "cad" (the study source through render_snapshot; optional named view), plus optional label, field and component for the caption. Captions name the source file, its content revision and the rendered frame. A definition changes no solve and stales nothing. An empty figures list clears it.', {
        studyId: str,
        definition: {
          type: 'object', additionalProperties: false,
          properties: {
            figures: {
              type: 'array', maxItems: 10,
              items: {
                type: 'object', additionalProperties: false,
                properties: {
                  label: str, source: { enum: ['mesh', 'cad'] }, template: str, frame: { type: 'integer', minimum: 0 },
                  field: str, component: str, view: str,
                },
              },
            },
          },
        },
      }, ['studyId', 'definition'], args => this.setStudyReportDefinition(args)),
      tool('study_select', 'Select a study and optionally one of its owned runs.', { studyId: str, runId: str }, ['studyId'], args => this.change(p => {
        const study = this.study(p, text(args, 'studyId'));
        if (args.runId && !study.runs.some(r => r.id === args.runId)) throw new Error('Run does not belong to this study.');
        p.activeStudyId = study.id; p.activeRunId = typeof args.runId === 'string' ? args.runId : undefined;
        return { studyId: p.activeStudyId, runId: p.activeRunId };
      })),
      tool('study_open', 'Open a study geometry, mesh/case setup, or owned result in the existing viewer. For results, pass sample with path and revision from a reviewed quantity source and its recorded time to seek an exact frame. Include sample.contour with the saved field, kind and component to display it.', {
        studyId: str, stage: { enum: ['geometry', 'mesh', 'case', 'results'] }, runId: str,
        sample: { type: 'object', properties: { path: str, revision: str, time: { type: 'number' }, contour: contourSchema },
          required: ['path', 'revision', 'time'], additionalProperties: false },
      }, ['studyId', 'stage'], async args => {
        const store = this.store(), project = await store.read();
        if (!project) throw new Error('No project studies.');
        const study = this.study(project, text(args, 'studyId'));
        const run = study.runs.find(r => r.id === args.runId);
        if (args.sample !== undefined) {
          if (args.stage !== 'results' || !run || run.studyId !== study.id) throw new Error('Select the owning run for a result sample.');
          return openSample(store, run, args.sample, this.deps);
        }
        const ref = args.stage === 'geometry' ? study.source : args.stage === 'mesh' || args.stage === 'case' ? study.mesh : args.stage === 'results' ? run?.artifacts.find(a => a.role === 'result' && a.ownerId === run.id)?.reference : undefined;
        if (!ref) throw new Error('No artifact at this step. Select an owned run for results.');
        const file = resolveReference(store.root, ref); await fs.access(file); await this.deps.open(file); return { opened: file };
      }),
      tool('study_duplicate', 'Duplicate settings and source references with fresh identity, without copying process or result ownership. Choose whether to reuse the mesh.', { studyId: str, name: str, reuseMesh: { type: 'boolean' } }, ['studyId', 'name', 'reuseMesh'], args => this.change(p => {
        if (typeof args.reuseMesh !== 'boolean') throw new Error('Choose whether to reuse the mesh.');
        const study = duplicateStudy(this.study(p, text(args, 'studyId')), text(args, 'name'), args.reuseMesh);
        p.studies.push(study); p.activeStudyId = study.id; delete p.activeRunId; return study;
      })),
      tool('study_attach_mesh', 'Attach an existing exported mesh to a study and record its content revision. Imports a neighboring case setup when present.', { studyId: str, meshPath: str }, ['studyId', 'meshPath'], args => this.attachMesh(args)),
      tool('study_region_references', 'Read-only: list the SubModelPart regions a study references (case settings plus saved monitors, view layers, earlier quantities, child variants and pending queued states) and whether the attached mesh still has each one (MDPA fast path, adjacent CAD handoff manifest, or mesh__mesh_info). Stable CAD Part ids distinguish an id-backed rename from a delete+add when identity history is recorded; otherwise matching falls back to name-only hints. A suggested rename is still only a proposal: preview app__study_region_rename with expectedSettingsRevision before applying.', { studyId: str }, ['studyId'], args => this.regionReferences(args)),
      tool('study_region_rename', 'Move case-setting references from one region path to another (children follow). Without apply=true this only previews. Applying needs expectedSettingsRevision. Set includeMonitors on both calls and return expectedMonitorRevision from preview to also update the project mesh monitor sidecar.', { studyId: str, renames: { type: 'array', items: { type: 'object', properties: { from: str, to: str }, required: ['from', 'to'] } }, apply: { type: 'boolean' }, expectedSettingsRevision: str, includeMonitors: { type: 'boolean' }, expectedMonitorRevision: str }, ['studyId', 'renames'], args => this.renameRegions(args)),
      tool('study_relink_source', 'Explicitly relink a study to a geometry file after verifying it exists. Existing mesh and run artifacts are retained and become stale when their source revision differs.', { studyId: str, sourcePath: str }, ['studyId', 'sourcePath'], args => this.relinkSource(text(args, 'studyId'), text(args, 'sourcePath'))),
      tool('study_relink_reference', 'Repoint a study\'s mesh, base-source (geometry sweep), handoff or run-artifact reference (role: mesh, baseSource, handoff or <runId>:<artifactRole>) at a moved file. Accepted only when the file\'s bytes match the recorded revision, so nothing becomes stale; a different file is refused with both revisions. Pass `from` (the recorded path) when a role holds several references. Use app__study_relink_source for geometry.', { studyId: str, role: str, path: str, from: { type: 'string' } }, ['studyId', 'role', 'path'], args => this.relinkReference(args)),
      tool('study_copy_source_into_project', 'Copy the currently referenced geometry into .kkss/sources without changing the source file, then switch this study to the project-local copy.', { studyId: str }, ['studyId'], async args => {
        const store = this.store(), project = await store.read(); if (!project) throw new Error('No project.');
        const study = this.study(project, text(args, 'studyId')), sourcePath = resolveReference(store.root, study.source);
        const name = `${study.id}-${randomUUID()}${path.extname(sourcePath)}`;
        const directory = path.join(store.root, '.kkss', 'sources');
        const target = path.join(directory, name), temp = `${target}.${randomUUID()}.tmp`;
        await fs.mkdir(directory, { recursive: true });
        try { await fs.copyFile(sourcePath, temp, fsConstants.COPYFILE_EXCL); await fs.rename(temp, target); }
        catch (error) { await fs.rm(temp, { force: true }); throw error; }
        const revision = await fileRevision(target);
        return this.change(p => {
          const current = this.study(p, text(args, 'studyId'));
          current.source = reference(store.root, target, revision);
          p.activeStudyId = current.id; delete p.activeRunId;
          return { studyId: current.id, source: current.source };
        });
      }),
      tool('study_journal_export', 'Record one study chain as a versioned journal: geometry reference and revision, CAD edit ops with the baked watermark, the sidecars beside the source, the mesh reference when the study has one, and the problemtype, case settings and single-study plan shape. Writes nothing.', { studyId: str }, ['studyId'], args => this.studyJournalExport(text(args, 'studyId'))),
      tool('study_replay_preview', 'Read-only: validate a study journal against the selected project without writing anything. Returns the ordered replay steps and the first mismatch (missing or changed geometry/mesh, an existing study name, a sweep or restart plan that is recorded, not replayed). Replay into the source project is refused. Starting a replay stays a user action.', { journal: { type: 'object' }, name: { type: 'string' } }, ['journal'], args => this.studyReplayPreview(args)),
      tool('study_set_settings', 'Set a study’s meshing options or a case-state snapshot. Changing meshing options makes the attached mesh stale.', { studyId: str, meshing: { type: 'object' }, caseSettings: { type: ['object', 'null'] } }, ['studyId'], args => this.change(p => this.setStudySettings(p, text(args, 'studyId'), args))),
      tool('study_parameters', 'Read-only: the study’s named parameters with resolved values and per-target status. Each parameter is a number or an expression over earlier parameters, bound to dotted caseSettings/meshing paths or CAD document variables. A binding whose target no longer exists is reported, never silently dropped.', { studyId: str }, ['studyId'], args => this.studyParametersRead(text(args, 'studyId'))),
      tool('study_parameters_set', 'Preview, then with apply=true persist, a study’s named-parameter table as one revision-bound edit. Without apply this only previews: resolved values, old → new for every bound target, and the first mismatch. Applying needs expectedParametersRevision from the preview and refuses on any finding; CAD variables are never written to the model, only consumed at plan time through a private copy.', { studyId: str, parameters: { type: 'array' }, apply: { type: 'boolean' }, expectedParametersRevision: str }, ['studyId', 'parameters'], args => this.setStudyParameters(args)),
      tool('study_import_run', 'Import the attached mesh’s latest completed, failed or cancelled run as an immutable study snapshot; live and unverified orphaned runs are rejected.', { studyId: str }, ['studyId'], args => this.importRun(args)),
      tool('variants_create', 'Create up to 50 explicit study variants from a preview. This creates studies only; it does not queue or run a solve.', { studyId: str, reuseMesh: { type: 'boolean' }, rows: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', properties: { name: str, settings: { type: 'object' } }, required: ['name', 'settings'], additionalProperties: false } } }, ['studyId', 'reuseMesh', 'rows'], args => this.change(p => {
        const reuseMesh = args.reuseMesh;
        if (typeof reuseMesh !== 'boolean' || !Array.isArray(args.rows) || args.rows.some(r => !object(r) || typeof r.name !== 'string' || !object(r.settings))) throw new Error('Choose mesh reuse and provide explicit variant rows.');
        const source = this.study(p, text(args, 'studyId'));
        const rows = previewVariants(source, args.rows as { name: string; settings: Json }[]);
        const variants = rows.map(row => duplicateStudy(source, row.name, reuseMesh, row.settings));
        p.studies.push(...variants); return variants;
      })),
      tool('run_refinement_set', 'Save revision-bound mesh refinement metadata for a terminal run. Adaptive meshes require an explicit characteristic size and a justified sizing definition. Comparability and asymptotic range are user assumptions, not verified facts.', {
        studyId: str, runId: str, characteristicSize: { type: 'number', exclusiveMinimum: 0 }, domainMeasure: { type: 'number', exclusiveMinimum: 0 },
        lengthUnit: { enum: ['m', 'cm', 'mm'] }, dimension: { enum: [1, 2, 3] }, method: { enum: ['uniform', 'adaptive'] },
        sizingDefinition: str, justification: str, comparable: { type: 'boolean' }, asymptotic: { type: 'boolean' },
      }, ['studyId', 'runId', 'lengthUnit', 'dimension', 'method', 'sizingDefinition', 'justification', 'comparable', 'asymptotic'], async args => {
        const store = this.store();
        const project = await store.read(); if (!project) throw new Error('No project.');
        const run = this.study(project, text(args, 'studyId')).runs.find(r => r.id === text(args, 'runId'));
        if (!run || !['succeeded', 'failed', 'cancelled'].includes(run.state)) throw new Error('Select a terminal run.');
        const metadata: Refinement = { meshRevision: run.meshRevision, lengthUnit: args.lengthUnit as Refinement['lengthUnit'], dimension: args.dimension as Refinement['dimension'],
          method: args.method as Refinement['method'], sizingDefinition: text(args, 'sizingDefinition'), justification: text(args, 'justification'), comparable: args.comparable as boolean, asymptotic: args.asymptotic as boolean,
          ...(args.characteristicSize !== undefined ? { characteristicSize: args.characteristicSize as number } : {}), ...(args.domainMeasure !== undefined ? { domainMeasure: args.domainMeasure as number } : {}) };
        validateRefinement(metadata);
        const mesh = run.artifacts.find(a => a.role === 'mesh' && a.ownerId === run.id);
        if (!mesh || await fileRevision(resolveReference(store.root, mesh.reference)) !== run.meshRevision) throw new Error('The run mesh is missing or changed.');
        await store.update(p => { const current = this.study(p, run.studyId).runs.find(r => r.id === run.id); if (!current || current.meshRevision !== metadata.meshRevision) throw new Error('Run changed.'); current.refinement = metadata; });
        this.deps.changed(); return metadata;
      }),
      tool('run_review', 'Build a structured review for a terminal run with revision-checked generated inputs and mesh-quality diagnostics when the mesh runner is available. Preparation reports and their inputs are checked against owned revisions. Versioned structural, fluid, thermal, potential-flow and shallow-water monitors distinguish process completion, solver convergence, final-iteration residual norms and unavailable diagnostics. Saved scalar quantities are included only while their source result revision is current.', { studyId: str, runId: str }, ['studyId', 'runId'], async args => (await this.buildRunReview(text(args, 'studyId'), text(args, 'runId'))).review),
      tool('run_summary', 'Read-only: return a short, deterministic plain-language summary of a terminal run built strictly from its review (state, mesh revision, convergence vs. not-established reason, saved quantities with units, and recorded caveats, each line citing its review field).', { studyId: str, runId: str }, [], async args => {
        const store = this.store(), project = await store.read();
        if (!project) throw new Error('No project.');
        const studyId = typeof args.studyId === 'string' && args.studyId ? args.studyId : project.activeStudyId ?? project.studies[0]?.id;
        if (!studyId) throw new Error('No study selected.');
        const study = this.study(project, studyId);
        const runId = typeof args.runId === 'string' && args.runId
          ? args.runId
          : (project.activeRunId && study.runs.some(r => r.id === project.activeRunId) ? project.activeRunId : undefined)
            ?? ([...study.runs].reverse().find(r => ['succeeded', 'failed', 'cancelled', 'uncertain'].includes(r.state)) ?? study.runs[study.runs.length - 1])?.id;
        if (!runId) throw new Error('This study has no runs yet.');
        const { review } = await this.buildRunReview(study.id, runId);
        return { studyId: review.studyId, runId: review.run.id, summary: summarizeRunReview(review) };
      }),
      tool('run_diagnose', 'Read-only: explain why a terminal run stopped from its recorded receipt and convergence monitor — cancelled, stopped by a guard, diverged (with the last accepted step and first failed step), stagnated, failed without a monitor or uncertain — never from the exit code alone. Lists available restart labels and proposes a retry as a visible settings diff (smaller time step, more iterations, line search) or a continue-from-restart; it only proposes: nothing is written or enqueued and the original run is untouched.', { studyId: str, runId: str }, ['studyId', 'runId'], async args => {
        const { review } = await this.buildRunReview(text(args, 'studyId'), text(args, 'runId'));
        const store = this.store(), project = await store.read();
        const run = project?.studies.find(st => st.id === review.studyId)?.runs.find(r => r.id === review.run.id);
        if (!run) throw new Error('Run not found.');
        return diagnoseRun(withEvidence(run, review.evidence), listRestartLabels(path.resolve(store.root, run.directory, 'solve')));
      }),
      tool('queue_derived_retry_preview', 'Preview a derived retry of a failed, guard-stopped or diverged run: a NEW study over the same mesh whose case settings carry the diff proposed by app__run_diagnose (or an explicit changes list of {path, to}); the summary shows every setting old → new. This does not persist or launch anything and the original run and study stay unchanged; enqueue and start remain separate confirmations. Refused when no change is proposed or a path is not an existing setting.', { studyId: str, runId: str, changes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['path', 'to'], properties: { path: str, to: {} } } } }, ['studyId', 'runId'], args => this.advised(text(args, 'studyId'), this.previewDerivedRetry(text(args, 'studyId'), text(args, 'runId'), Array.isArray(args.changes) ? (args.changes as { path: string; to: unknown }[]) : undefined))),
      tool('study_transient_from_steady', 'Create a NEW transient study that starts from a succeeded run: a stationary heat run (initial temperature read from its result) or a fluid run (initial velocity and pressure read from its last result; the answer says whether the flow had settled, so pass that on), or a static run of a solid (the vibration starts at rest from its displacements, stored in the new study’s mesh, so change a load to make it swing). Same mesh, loads and supports. Refused if the run diverged or wrote none of those fields. It solves nothing.', { studyId: str, runId: str, timeStep: { type: 'number' }, endTime: { type: 'number' } }, ['studyId', 'runId', 'timeStep', 'endTime'], args => this.transientStudy(text(args, 'studyId'), text(args, 'runId'), Number(args.timeStep), Number(args.endTime))),
      tool('queue_planted_mistakes_preview', 'Preview one solve for each planted mistake that the pre-solve check misses, on NEW copies of the study. Nothing is persisted or launched; enqueue and start stay separate confirmations.', { studyId: str }, ['studyId'], args => this.previewPlanted(text(args, 'studyId'))),
      tool('run_planted_mistakes_score', 'After the planted copies are solved: evaluate the original run\'s saved quantities on each and report whether the run review notices the mistake (a limit reads worse, or a new warning). A failed solve is reported as failed, never as noticed. It saves those quantities on the copies.', { studyId: str }, ['studyId'], args => this.scorePlanted(text(args, 'studyId'))),
      tool('queue_doubled_loads_preview', 'Preview a check with a known answer for a LINEAR static structural study: a NEW study over the same mesh with every load and prescribed movement doubled, so displacements, reactions and stresses should double. Refused with the reason for non-linear cases or loads it cannot scale. Nothing is persisted or launched; enqueue and start stay separate confirmations.', { studyId: str }, ['studyId'], args => this.advised(text(args, 'studyId'), this.previewDoubledLoads(text(args, 'studyId')))),
      tool('study_turned_copy', 'Check with a known answer: create a NEW structural study on a copy of the MDPA mesh turned 90° about Z (or, with transform "mirror", mirrored in the x = 0 plane, or with "millimetres", restated in mm, N, t, s and MPa; static only), with loads, supports and material values changed to match. Refused with the reason for anything it does not know how to change. It solves nothing.', { studyId: str, transform: { enum: ['turn', 'mirror', 'millimetres'] } }, ['studyId'], args => this.createTurnedCopy(text(args, 'studyId'), args.transform === 'mirror' || args.transform === 'millimetres' ? args.transform : 'turn')),
      tool('run_turned_check', 'Read-only: compare the saved quantities of a turned copy\'s run with its original run (turned: x and y traded; in millimetres: displacements × 1000, stresses ÷ 1e6, reactions equal). Never that a result is correct.', { studyId: str, runId: str }, ['studyId', 'runId'], args => this.checkTurned(text(args, 'studyId'), text(args, 'runId'))),
      tool('run_doubled_loads_check', 'Read-only: compare the saved quantities of a doubled-loads copy\'s run with its original run. Reports consistent or inconsistent per quantity, never that a result is correct.', { studyId: str, runId: str }, ['studyId', 'runId'], args => this.checkDoubledLoads(text(args, 'studyId'), text(args, 'runId'))),
      tool('run_check', 'Read-only checks of a succeeded run. Load balance (static structural): the applied load (pressure, surface and point loads on its mesh) against the summed REACTION of its last result file. For a stationary thermal run it is a heat balance: volume sources and face fluxes against the summed REACTION_FLUX (values[0], W). Mesh change: how much each saved quantity changed between this run and earlier runs of the study on other meshes with the same settings, with an extrapolated value from three meshes. Each check is balanced, unbalanced or could-not-check with the reason; nothing is guessed, saved or solved. A balance does not show the result is correct.', { studyId: str, runId: str }, ['studyId', 'runId'], args => this.checkRun(text(args, 'studyId'), text(args, 'runId'))),
      tool('queue_difference_preview', 'Preview the solves that explain why two studies on one mesh give different answers: each differing case setting applied alone to the first study. Nothing is persisted or launched; enqueue and start stay separate confirmations.', { studyId: str, otherStudyId: str }, ['studyId', 'otherStudyId'], args => this.previewDifference(text(args, 'studyId'), text(args, 'otherStudyId'))),
      tool('run_explain_difference', 'Read-only: after those runs, how much each changed setting alone moves one saved quantity, and what only the changes together explain (its own line). Missing values stay missing with the reason.', { studyId: str, otherStudyId: str, field: str, component: str, region: str, reduction: str, unit: str }, ['studyId', 'otherStudyId', 'field', 'component'], args => this.explainDifference(args)),
      tool('run_compare', 'Compare two runs of one study as a facts-only Markdown report — verdict, identity table (source mesh, problemtype, settings, CAD source), every differing setting, and changed, one-sided and unverified outputs with the list bound named when hit. Same compareRuns core as mesh case_compare (facts only, never a judgement; incomparable pairs render their problems). Runs without an isolated execution receipt compare as incomparable rather than guessed.', { studyId: str, leftRunId: str, rightRunId: str }, ['studyId', 'leftRunId', 'rightRunId'], args => this.compareStudyRuns(text(args, 'studyId'), text(args, 'leftRunId'), text(args, 'rightRunId'))),
      tool('run_quantity_table', 'Evaluate one of a study\'s saved monitors once per run (mesh case_run_quantity) and return one Markdown row per run: state, last-frame time, the monitor values, the case settings that differ between runs as columns, and the reason where a run could not be evaluated (missing stays missing, never zero). Read-only: no file is written. monitorId is required only when the study has several saved monitors.', { studyId: str, monitorId: str }, ['studyId'], args => this.runQuantityTable(text(args, 'studyId'), typeof args.monitorId === 'string' && args.monitorId.trim() ? args.monitorId.trim() : undefined)),
      tool('runs_list', 'List every run the app knows about in one place: guided-queue runs (with their study) and mesh-tracked runs (RunManager), newest active first, deduped by execution-receipt request id when both owners know the same run. Read-only; cancelling or reviewing a row stays with its owner\'s tools and panels.', {}, [], async () => ({ runs: (await this.deps.mergedRuns?.()) ?? [] })),
      tool('run_quantity_evaluate', 'Evaluate one explicitly selected result field and save its definition, unit, value and exact source artifact revision into the owning run evidence.', {
        studyId: str, runId: str, resultPath: str,
        field: str, kind: { enum: ['Nodal', 'Elemental', 'Conditional'] },
        component: { enum: ['scalar', 'x', 'y', 'z', 'magnitude'] }, region: str,
        timeStep: { type: 'integer' }, time: { type: 'number' },
        reduction: { enum: ['min', 'max', 'minAbs', 'maxAbs', 'mean', 'std', 'median', 'sum', 'count', 'q1', 'q3', 'iqr'] }, unit: str,
      }, ['studyId', 'runId', 'field', 'kind', 'component', 'reduction', 'unit'], args => this.evaluateRunQuantity(args)),
      tool('run_compare_reference', 'Compare a succeeded run\'s result with a result another program wrote for the same problem (CalculiX .frd, VTK and other mesh formats), on a different mesh if need be. Give the field name in each file and the unit of both (nothing is converted). Refused when the units differ, a field is missing or the geometries do not overlap. The comparison is recorded on the run and shown in its review; a difference never says which result is right.', { studyId: str, runId: str, referencePath: str, field: str, referenceField: str, unit: str, referenceUnit: str }, ['studyId', 'runId', 'referencePath', 'field', 'referenceField', 'unit', 'referenceUnit'], args => this.compareReference(args)),
      tool('study_shrink_failure', 'Reduce a failing case to a small one that still fails the same way, for a bug report: cuts whole Parts and then halves of Parts out of the mesh, removes loads, supports and result output and halves the end time, one at a time, keeping a removal only if the same solver (or case generator) message remains. Runs the solver many times on copies under .kkss/shrink (about maxRuns × one solve); the study is not changed. A failure that does not repeat is reported as unstable.', { studyId: str, maxRuns: { type: 'integer', minimum: 3, maximum: 200 }, secondsPerRun: { type: 'integer', minimum: 10, maximum: 3600 } }, ['studyId'], async args => shrinkFailure(await this.copyRunHost(args), args)),
      ...[crackTools, zoomTools].flatMap(make => make({ store: () => this.store(), call: (name, args) => this.invokeMcp(name, args), change: fn => this.change(fn) })), ...compareScaleTools(() => this.store(), this.deps, async (s, r) => (await this.buildRunReview(s, r)).review.evidence.convergence.samples), ...assimilationTools(args => this.copyRunHost(args), file => this.deps.open(file)), ...loadHighlightTools(() => this.store(), file => this.deps.open(file)), ...formulaTools(() => this.store()),
      tool('study_calibrate', 'Find the values of up to six case settings that make the solve match measurements, by solving copies under .kkss/calibrate (the study is not changed). Give each parameter as {path (dotted path to a number in the case settings, for example materials.0.values.YOUNG_MODULUS), min, max, start?} and each measurement as {x, y, z, field (nodal result name), component? (x|y|z|magnitude for vectors), value, holdout?}. Hold back at least one measurement to check the result, and fit at least as many as there are parameters. Values the measurements cannot tell apart are reported as not identifiable. Each guess is one solver run and parameters each cost one more run to measure their effect, so ask how long one solve takes and agree the run limit first.', { studyId: str, parameters: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'object', additionalProperties: false, required: ['path', 'min', 'max'], properties: { path: str, min: { type: 'number' }, max: { type: 'number' }, start: { type: 'number' } } } }, measurements: { type: 'array', minItems: 2, items: { type: 'object', additionalProperties: false, required: ['x', 'y', 'z', 'field', 'value'], properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' }, field: str, component: { enum: ['x', 'y', 'z', 'magnitude'] }, value: { type: 'number' }, holdout: { type: 'boolean' } } } }, maxRuns: { type: 'integer', minimum: 3, maximum: 100 }, secondsPerRun: { type: 'integer', minimum: 10, maximum: 3600 } }, ['studyId', 'parameters', 'measurements'], async args => calibrateValues(await this.copyRunHost(args), args)),
      tool('run_quantity_reevaluate', 'Replay the saved quantity definitions of an earlier run (fromRunId, default: the study\'s previous run) on the target run\'s current attached result. Each definition is evaluated through the same revision-checked path as app__run_quantity_evaluate; one failure never stops the others and no value is copied or interpolated between runs.', { studyId: str, runId: str, fromRunId: str }, ['studyId', 'runId'], async args => {
        const store = this.store(), project = await store.read();
        if (!project) throw new Error('No project.');
        const study = this.study(project, text(args, 'studyId'));
        const target = study.runs.find(r => r.id === text(args, 'runId'));
        if (!target) throw new Error('Run does not belong to this study.');
        const index = study.runs.indexOf(target);
        const from = typeof args.fromRunId === 'string' && args.fromRunId ? study.runs.find(r => r.id === args.fromRunId) : study.runs[index - 1];
        if (!from) throw new Error('There is no earlier run to take quantity definitions from.');
        if (from.id === target.id) throw new Error('Choose a different source run.');
        const definitions = from.evidence?.quantities ?? [];
        if (!definitions.length) return { evaluated: 0, failed: 0, outcomes: [], note: 'The source run has no saved quantities.' };
        const outcomes: { field: string; region: string; time: number; ok: boolean; value?: number | null; reason?: string }[] = [];
        for (const q of definitions) {
          try {
            const result = await this.evaluateRunQuantity({ studyId: study.id, runId: target.id, field: q.field, kind: q.kind, component: q.component, region: q.region, reduction: q.reduction, unit: q.unit, time: q.time });
            outcomes.push({ field: q.field, region: q.region, time: q.time, ok: true, value: result.quantity.value });
          } catch (error) { outcomes.push({ field: q.field, region: q.region, time: q.time, ok: false, reason: error instanceof Error ? error.message : String(error) }); }
        }
        const failed = outcomes.filter(o => !o.ok).length;
        return { fromRunId: from.id, runId: target.id, evaluated: outcomes.length - failed, failed, outcomes };
      }),
      tool('run_review_export','Export a selected run review as JSON and self-contained offline HTML; with format "pdf" also as a PDF rendered from the same HTML, and with figures:true the saved report-definition figures rendered in (mesh results via view_render, geometry via render_snapshot; unavailable renders become named gaps).', { studyId: str, runId: str, format: { enum: ['html', 'pdf'] }, figures: { type: 'boolean' } }, ['studyId', 'runId'], async args => {
        const { store, study, run, review } = await this.buildRunReview(text(args, 'studyId'), text(args, 'runId'));
        const figures = args.figures === true ? await this.renderReportFigures(study, run) : undefined;
        const written = await this.writeReportExport(store.root, run.id, review, reviewHtml(review, figures), args.format);
        return { ...written, findings: review.evidence.findings, ...(figures ? { figures: figures.map(f => ({ label: f.label, status: f.status, ...(f.reason ? { reason: f.reason } : {}) })) } : {}) };
      }),
      tool('run_verification_bundle', 'One offline package for a colleague: each chosen succeeded run\'s report plus the exact geometry, mesh and result files it was made from, with a SHA-256 for each. Refused, naming the file, if any is missing or changed. Local paths are replaced in the reports; notes and credentials are never included. Without apply: true it only lists what would be packed.', { runs: { type: 'array', minItems: 1, items: { type: 'object', properties: { studyId: str, runId: str }, required: ['studyId', 'runId'], additionalProperties: false } }, outputPath: str, apply: { type: 'boolean' } }, ['runs', 'outputPath'], args => this.exportVerificationBundle(args)),
      tool('queue_plan_preview', 'Preview a concrete mesh → case-generation → solve plan with exact project-relative destinations. This does not persist tasks or launch work. With staleOnly=true reuseMesh is derived from the study\'s recorded revisions (a stale or missing geometry/mesh rebuilds the mesh; otherwise the mesh is reused) and a study that is already current returns nothingToDo. With continueFrom (a run of this study that ended and wrote restart files, optional label defaulting to its latest) the plan continues that run in a NEW study: the solve starts from the source run\'s restart, the plan is refused when the source wrote no restart files or the mesh differs, and the new study is created only when the preview is enqueued. When the plan will export a new mesh from the CAD source, regionCarryOver predicts the exported region names from the Parts sidecar and reports lost referenced regions and id-backed rename/delete candidates before anything runs (advisory; unavailable with a reason when there is no Parts sidecar). With onNotConverged "hold", tasks that depend on a solve are held when its solver-published monitor reads diverged (a monitor that reads unavailable never holds). With guards, an active solve is stopped through the normal cooperative-stop path when a guard fires: wallClockSeconds caps wall-clock time, divergence watches the versioned convergence stream for a residual growing by factor over windowSteps steps, and plateau stops when every saved monitor changed by less than tolerance over windowFrames frames. A guard that cannot be evaluated never fires, and the preview says so before anything runs.',
        { studyId: str, reuseMesh: { type: 'boolean' }, staleOnly: { type: 'boolean' }, onNotConverged: onNotConvergedSchema, guards: guardsSchema,
          continueFrom: { type: 'object', properties: { runId: str, label: { type: 'integer' } }, required: ['runId'], additionalProperties: false } }, ['studyId'], async args => {
          const policy = onNotConvergedPolicy(args);
          const guardSpec = args.guards === undefined ? undefined : parseGuards(args.guards);
          if (args.continueFrom !== undefined) {
            const from = object(args.continueFrom) ? args.continueFrom as { runId?: unknown; label?: unknown } : undefined;
            if (!from || typeof from.runId !== 'string') throw new Error('continueFrom needs the source run id.');
            if (from.label !== undefined && !Number.isInteger(from.label)) throw new Error('continueFrom label must be an integer.');
            return this.advised(text(args, 'studyId'), this.previewContinueQueue(text(args, 'studyId'), { runId: from.runId, ...(typeof from.label === 'number' ? { label: from.label } : {}) }, policy, guardSpec));
          }
          if (args.staleOnly === true) {
            const store = this.store(), project = await store.read();
            if (!project) throw new Error('Create a study before planning a run.');
            const study = this.study(project, text(args, 'studyId'));
            const state = await readiness(store.root, study);
            const geometryOrMesh = [state.geometry, state.mesh].some(v => v !== 'ready');
            const latest = study.runs[study.runs.length - 1];
            const reevaluate = await staleQuantities(store.root, study);
            if (!geometryOrMesh && state.case === 'ready' && latest?.state === 'succeeded' && latest.sourceRevision === study.source.revision && latest.meshRevision === study.mesh?.revision && latest.settings && fingerprint(latest.settings) === fingerprint(study.caseSettings) && true) return reevaluate.length ? { nothingToRebuild: true, readiness: state, reevaluate, note: 'Results are current but these saved quantities were evaluated on a changed result; re-run app__run_quantity_evaluate for each.' } : { nothingToDo: true, readiness: state };
            const plan = await this.previewQueuePlan(study.id, !geometryOrMesh, policy, guardSpec);
            return { ...plan, staleOnly: true, readiness: state, reevaluate, rebuilds: geometryOrMesh ? 'mesh export, case generation and solve' : 'case generation and solve' };
          }
          if (typeof args.reuseMesh !== 'boolean') throw new Error('Choose whether to reuse the study mesh.');
          return this.previewQueuePlan(text(args, 'studyId'), args.reuseMesh, policy, guardSpec);
        }),
      tool('queue_variants_preview', 'Preview a capped 1–50 row simulation sweep. Creates fresh variant identities only when enqueued; this preview does not write studies or launch tasks. With onNotConverged "hold", tasks that depend on a solve are held when its solver-published monitor reads diverged. With guards, an active solve is stopped through the normal cooperative-stop path when a guard fires (wallClockSeconds, divergence over the versioned convergence stream, plateau over saved monitors); a guard that cannot be evaluated never fires. With warmStart true (mesh reuse on a restart-capable problemtype only), every row saves restart files and each row after the first loads the previous row latest restart at generation time, chained through queue dependency edges; a failed predecessor holds the chain.',
        { studyId: str, reuseMesh: { type: 'boolean' }, warmStart: { type: 'boolean' }, onNotConverged: onNotConvergedSchema, guards: guardsSchema, rows: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', properties: { name: str, settings: { type: 'object' } }, required: ['name', 'settings'], additionalProperties: false } } }, ['studyId', 'reuseMesh', 'rows'], args => {
          if (typeof args.reuseMesh !== 'boolean' || !Array.isArray(args.rows) || args.rows.some(row => !object(row) || typeof row.name !== 'string' || !object(row.settings))) throw new Error('Choose mesh reuse and provide explicit variant rows.');
          if (args.warmStart !== undefined && typeof args.warmStart !== 'boolean') throw new Error('warmStart must be a boolean.');
          return this.advised(text(args, 'studyId'), this.previewVariantQueue(text(args, 'studyId'), args.reuseMesh, args.rows as { name: string; settings: Json }[], undefined, onNotConvergedPolicy(args), args.guards === undefined ? undefined : parseGuards(args.guards), args.warmStart === true));
        }),
      tool('queue_parameter_sweep_preview', 'Expand case setting dotted paths — or study parameter names, which apply to all of the parameter\'s targets — into a concrete paused-queue plan of up to 50 rows. Either give discrete values — parameterPath + values (one parameter) or parameters: [{path, values}] (up to 4) with mode "grid" (all combinations, the default) or "paired" (equal-length lists) — or give sampling: "latinHypercube" | "sobol", count (1–50), optional integer seed, and parameters: [{path, min, max}] (up to 10). The expansion is shown here, before anything is persisted. This preview writes nothing and starts no runs. With onNotConverged "hold", tasks that depend on a solve are held when its solver-published monitor reads diverged. With guards, an active solve is stopped through the normal cooperative-stop path when a guard fires (wallClockSeconds, divergence over the versioned convergence stream, plateau over saved monitors); a guard that cannot be evaluated never fires. With warmStart true (mesh reuse on a restart-capable problemtype only), every row saves restart files and each row after the first loads the previous row latest restart at generation time, chained through queue dependency edges; a failed predecessor holds the chain.',
        { studyId: str, reuseMesh: { type: 'boolean' }, warmStart: { type: 'boolean' }, onNotConverged: onNotConvergedSchema, guards: guardsSchema, parameterPath: str, values: { type: 'array', minItems: 1, maxItems: 50, items: {} },
          parameters: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'object', properties: { path: str, values: { type: 'array', minItems: 1, maxItems: 50, items: {} }, min: { type: 'number' }, max: { type: 'number' } }, required: ['path'], additionalProperties: false } },
          mode: { enum: ['grid', 'paired'] },
          sampling: { enum: ['latinHypercube', 'sobol'] },
          count: { type: 'integer', minimum: 1, maximum: 50 },
          seed: { type: 'integer' } }, ['studyId', 'reuseMesh'], args => {
          if (typeof args.reuseMesh !== 'boolean') throw new Error('Choose mesh reuse and provide parameter values.');
          const policy = onNotConvergedPolicy(args);
          const guardSpec = args.guards === undefined ? undefined : parseGuards(args.guards);
          const warmStart = args.warmStart === true;
          if (args.warmStart !== undefined && typeof args.warmStart !== 'boolean') throw new Error('warmStart must be a boolean.');
          const sampling = parseSweepSampling(args.sampling);
          if (sampling) {
            if (args.mode !== undefined) throw new Error('Give either mode or sampling, not both.');
            if (args.parameterPath !== undefined || args.values !== undefined) throw new Error('Space-filling sampling requires parameters: [{path, min, max}].');
            if (!Array.isArray(args.parameters)) throw new Error('Space-filling sampling requires parameters: [{path, min, max}].');
            if (typeof args.count !== 'number' || !Number.isInteger(args.count)) throw new Error('Space-filling sampling requires an integer count (1–50).');
            if (args.seed !== undefined && (typeof args.seed !== 'number' || !Number.isInteger(args.seed))) throw new Error('seed must be an integer.');
            const bounds: SweepBoundParameter[] = args.parameters.map(entry => {
              if (!object(entry) || typeof entry.path !== 'string' || typeof entry.min !== 'number' || typeof entry.max !== 'number') {
                throw new Error('Each sampled parameter needs path, min, and max.');
              }
              if (entry.values !== undefined) throw new Error('Sampled parameters take min and max, not values.');
              return { name: entry.path, min: entry.min, max: entry.max };
            });
            return this.advised(text(args, 'studyId'), this.previewParameterQueue(text(args, 'studyId'), args.reuseMesh, [], 'grid', {
              parameters: bounds, sampling, count: args.count, ...(typeof args.seed === 'number' ? { seed: args.seed } : {}),
            }, policy, guardSpec, warmStart));
          }
          if (args.count !== undefined || args.seed !== undefined) throw new Error('count and seed are only used with sampling ("latinHypercube" or "sobol").');
          if (args.parameters !== undefined && (args.parameterPath !== undefined || args.values !== undefined)) throw new Error('Give either parameters or parameterPath + values, not both.');
          const parameters = args.parameters !== undefined
            ? (Array.isArray(args.parameters) ? args.parameters.map(entry => {
                if (!object(entry) || typeof entry.path !== 'string' || !Array.isArray(entry.values)) throw new Error('Each parameter needs a path and a values array.');
                return { name: entry.path, values: entry.values as Json[] };
              }) : (() => { throw new Error('parameters must be a list.'); })())
            : (typeof args.parameterPath === 'string' && Array.isArray(args.values) ? [{ name: args.parameterPath, values: args.values as Json[] }] : (() => { throw new Error('Provide parameters, or parameterPath and values.'); })());
          return this.advised(text(args, 'studyId'), this.previewParameterQueue(text(args, 'studyId'), args.reuseMesh, parameters, parseSweepMode(args.mode), undefined, policy, guardSpec, warmStart));
        }),
      tool('queue_geometry_sweep_preview', 'Preview a 1–50 row geometry sweep over CAD document variables the model already defines. Give either variable + values (one variable), or variables: [{name, values}] (up to 4) with mode "grid" (all combinations, the default) or "paired" (equal-length lists). Each row copies the model into its own run directory, sets the variables on the copy, then meshes, generates and solves. Writes nothing and starts nothing; your own files are never edited. A row that loses a region the case references is stopped before its solve (matched by name only). The preview summary warns about numeric values past a variable\'s working range. With onNotConverged "hold", tasks that depend on a solve are held when its solver-published monitor reads diverged. With guards, an active solve is stopped through the normal cooperative-stop path when a guard fires (wallClockSeconds, divergence over the versioned convergence stream, plateau over saved monitors); a guard that cannot be evaluated never fires.',
        { studyId: str, variable: str, values: { type: 'array', minItems: 1, maxItems: GEOMETRY_ROW_CAP, items: {} },
          variables: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'object', properties: { name: str, values: { type: 'array', minItems: 1, maxItems: GEOMETRY_ROW_CAP, items: {} } }, required: ['name', 'values'], additionalProperties: false } },
          mode: { enum: ['grid', 'paired'] }, onNotConverged: onNotConvergedSchema, guards: guardsSchema }, ['studyId'], args => {
          if (args.variables !== undefined && (args.variable !== undefined || args.values !== undefined)) throw new Error('Give either variables or variable + values, not both.');
          const variables = args.variables !== undefined
            ? (Array.isArray(args.variables) ? args.variables.map(entry => { if (!object(entry)) throw new Error('Each variable needs a name and values.'); return { name: entry.name, values: entry.values }; }) : (() => { throw new Error('variables must be a list.'); })())
            : [{ name: args.variable, values: args.values }];
          return this.advised(text(args, 'studyId'), addSweepRanges(variables, async () => resolveReference(this.store().root, this.study((await this.store().read())!, text(args, 'studyId')).source), (name, params) => this.invokeMcp(name, params), this.previewGeometrySweep(text(args, 'studyId'), variables, parseSweepMode(args.mode), onNotConvergedPolicy(args), args.guards === undefined ? undefined : parseGuards(args.guards))));
        }),
      tool('queue_retry_variant_preview', 'Preview one fresh retry row for a failed or cancelled variant. Keeps it in the same comparison group and never overwrites the previous run. With onNotConverged "hold", tasks that depend on a solve are held when its solver-published monitor reads diverged. With guards, an active solve is stopped through the normal cooperative-stop path when a guard fires; a guard that cannot be evaluated never fires.',
        { studyId: str, reuseMesh: { type: 'boolean' }, onNotConverged: onNotConvergedSchema, guards: guardsSchema }, ['studyId', 'reuseMesh'], async args => {
          if (typeof args.reuseMesh !== 'boolean') throw new Error('Choose whether to reuse the variant mesh.');
          const project = await this.store().read(); if (!project) throw new Error('No project.');
          const source = this.study(project, text(args, 'studyId'));
          if (project.queue.tasks.some(task => task.studyId === source.id && ['waiting', 'held', 'dispatching', 'running', 'uncertain'].includes(task.state))) throw new Error('This variant has queued work. Resume or reconcile it before creating a retry.');
          const latest = source.runs[source.runs.length - 1];
          const latestSolve = [...project.queue.tasks].reverse().find(task => task.studyId === source.id && task.kind === 'solve');
          const retryable = latest?.state === 'failed' || latest?.state === 'cancelled' || latest?.state === 'blocked' || ['failed', 'cancelled', 'blocked'].includes(latestSolve?.state ?? '');
          if (!retryable) throw new Error('Only failed, cancelled or blocked variant rows can be retried.');
          const parentId = source.parentId ?? source.id;
          const retryNumber = project.studies.filter(study => study.parentId === parentId && study.name.startsWith(`${source.name} retry`)).length + 1;
          return this.advised(source.id, this.previewVariantQueue(source.id, args.reuseMesh, [{ name: `${source.name} retry ${retryNumber}`, settings: source.caseSettings }], parentId, onNotConvergedPolicy(args), args.guards === undefined ? undefined : parseGuards(args.guards)));
        }),
      tool('queue_adaptive_preview', 'Preview an adaptive-refinement loop of 1–10 solve cycles without writing or launching anything. Cycle 1 is the study\'s ordinary plan (reuseMesh chooses); each later cycle is a fresh study whose MDPA mesh is produced by an adapt task running mesh_adapt (mode "error" or "hessian") on the predecessor solve\'s result artifact with variable, hMin, hMax and optional targetElements/maxElements. The chain uses queue dependencies, so a failed or uncertain cycle blocks the next; an adaptation over maxElements or one that lost a case-referenced region (matched by name only) stops the loop before the next solve. With stopQuantity {field, kind, component, region?, reduction, unit, time?|timeStep?} plus exactly one of tolerance (absolute) or relativeTolerance, each adapt task first evaluates that scalar on the predecessor result and compares it with the previous cycle\'s value: within tolerance the loop stops there with the reason recorded on the adapt task (first comparison at cycle 3). Enqueue with queue_enqueue as usual.', { studyId: str, reuseMesh: { type: 'boolean' }, cycles: { type: 'integer', minimum: 1, maximum: 10 }, variable: str, mode: { enum: ['error', 'hessian'] }, hMin: { type: 'number' }, hMax: { type: 'number' }, targetElements: { type: 'integer', minimum: 1 }, maxElements: { type: 'integer', minimum: 1 },
        stopQuantity: { type: 'object', properties: { field: str, kind: { enum: ['Nodal', 'Elemental', 'Conditional'] }, component: { enum: ['scalar', 'x', 'y', 'z', 'magnitude'] }, region: str, reduction: str, unit: str, time: { type: 'number' }, timeStep: { type: 'integer', minimum: 0 } }, required: ['field', 'kind', 'component', 'reduction', 'unit'], additionalProperties: false },
        tolerance: { type: 'number', minimum: 0 }, relativeTolerance: { type: 'number', minimum: 0 },
        onNotConverged: onNotConvergedSchema, guards: guardsSchema }, ['studyId', 'reuseMesh', 'cycles', 'variable', 'hMin', 'hMax'], args => {
        if (typeof args.reuseMesh !== 'boolean') throw new Error('Choose whether cycle 1 reuses the study mesh.');
        if (typeof args.variable !== 'string') throw new Error('variable must name the Nodal result field.');
        if (typeof args.hMin !== 'number' || typeof args.hMax !== 'number') throw new Error('hMin and hMax must be numbers.');
        let stop: AdaptiveStopSpec | undefined;
        if (args.stopQuantity !== undefined || args.tolerance !== undefined || args.relativeTolerance !== undefined) {
          const q = object(args.stopQuantity) ? args.stopQuantity : undefined;
          if (!q) throw new Error('stopQuantity {field, kind, component, reduction, unit} is required with tolerance/relativeTolerance.');
          stop = {
            field: String(q.field ?? ''), kind: q.kind as AdaptiveStopSpec['kind'], component: String(q.component ?? ''),
            region: typeof q.region === 'string' ? q.region : 'global', reduction: String(q.reduction ?? ''), unit: String(q.unit ?? ''),
            ...(typeof q.time === 'number' ? { time: q.time } : {}),
            ...(typeof q.timeStep === 'number' ? { timeStep: q.timeStep } : {}),
            ...(args.tolerance !== undefined ? { tolerance: Number(args.tolerance) } : {}),
            ...(args.relativeTolerance !== undefined ? { relativeTolerance: Number(args.relativeTolerance) } : {}),
          };
        }
        return this.advised(text(args, 'studyId'), this.previewAdaptiveQueue(text(args, 'studyId'), args.reuseMesh, Number(args.cycles), {
          variable: args.variable,
          ...(args.mode !== undefined ? { mode: args.mode as 'error' | 'hessian' } : {}),
          hMin: args.hMin, hMax: args.hMax,
          ...(args.targetElements !== undefined ? { targetElements: Number(args.targetElements) } : {}),
          ...(args.maxElements !== undefined ? { maxElements: Number(args.maxElements) } : {}),
        }, onNotConvergedPolicy(args), args.guards === undefined ? undefined : parseGuards(args.guards), stop));
      }),
      tool('queue_enqueue', 'Persist a previously previewed task plan in the paused queue. No runner is called until queue_resume approves its exact plan revision. skipStudyIds leaves out rows of a sweep preview (the variant ids).',
        { previewId: str, skipStudyIds: { type: 'array', items: str } }, ['previewId'], args => this.enqueuePreview(text(args, 'previewId'), Array.isArray(args.skipStudyIds) ? args.skipStudyIds.map(String) : [])),
      tool('queue_inspect', 'Read the persistent queue and its task receipts. Set tail=true to also include a bounded display-only stdout tail, latest versioned convergence record and live solver CPU/memory for a solve task.',
        { taskId: str, tail: { type: 'boolean' }, maxBytes: { type: 'integer', minimum: 1, maximum: MAX_RUN_OUTPUT_BYTES } }, [], async args => {
          const queue = (await this.store().read())?.queue ?? { paused: true, tasks: [] };
          if (args.tail !== true) return queue;
          const requestedId = typeof args.taskId === 'string' && args.taskId ? args.taskId : undefined;
          const target = requestedId
            ? queue.tasks.find(t => t.id === requestedId)
            : queue.tasks.find(t => t.kind === 'solve' && ['running', 'dispatching'].includes(t.state))
              ?? [...queue.tasks].reverse().find(t => t.kind === 'solve');
          if (!target) return { ...queue, output: null };
          const maxBytes = typeof args.maxBytes === 'number' ? args.maxBytes : undefined;
          const output = await this.queueTaskOutput(target.id, { maxBytes });
          return { ...queue, output };
        }),
      tool('queue_reorder', 'Reorder waiting tasks only; dependency order is validated before persistence.',
        { taskIds: { type: 'array', items: str } }, ['taskIds'], async args => {
          if (!Array.isArray(args.taskIds) || args.taskIds.some(id => typeof id !== 'string')) throw new Error('taskIds must be a string array.');
          const store = this.store(); await this.queue.reorder(store, args.taskIds as string[]); await this.snapshot(); return (await store.read())?.queue;
        }),
      tool('queue_pause', 'Pause the persistent queue. Active owner-tracked work continues, but no waiting task is dispatched.', {}, [], async () => {
        const store = this.store(); await this.queue.pause(store); await this.snapshot(); return (await store.read())?.queue;
      }),
      tool('queue_resume', 'Resume an exact approved plan revision. The revision binds every task argument, input revision, dependency and destination.',
        { planRevision: str }, ['planRevision'], async args => {
          await this.deps.prepareQueue?.();
          const store = this.store(); await this.queue.resume(store, text(args, 'planRevision')); await this.persistTerminalQueueRuns(store); await this.snapshot(); return (await store.read())?.queue;
        }),
      tool('queue_resume_row', 'Resume one waiting run row from the exact approved queue revision; other waiting rows stay held. Failed rows need a fresh retry plan.',
        { taskId: str, planRevision: str }, ['taskId', 'planRevision'], async args => {
          await this.deps.prepareQueue?.();
          const store = this.store(), project = await store.read();
          const selectedTask = project?.queue.tasks.find(task => task.id === text(args, 'taskId'));
          if (!project || !selectedTask) throw new Error('The selected queue task no longer exists.');
          const rowTasks = project.queue.tasks.filter(task => task.studyId === selectedTask.studyId && task.runId === selectedTask.runId);
          if (rowTasks.some(task => ['dispatching', 'running', 'uncertain', 'failed', 'cancelled', 'blocked'].includes(task.state))) throw new Error('This row is active or has a failed task; let it reconcile or create a fresh retry plan.');
          const waitingIds = rowTasks.filter(task => ['waiting', 'held'].includes(task.state)).map(task => task.id);
          if (!waitingIds.length) throw new Error('This run row has no waiting tasks to resume.');
          await this.queue.resume(store, text(args, 'planRevision'), waitingIds);
          await this.persistTerminalQueueRuns(store); await this.snapshot(); return (await store.read())?.queue;
        }),
      tool('queue_cancel', 'Cancel a waiting task or request owner-scoped cancellation for a running CAD mesh export or solver task.', { taskId: str }, ['taskId'], async args => {
        const store = this.store(); await this.queue.cancel(store, text(args, 'taskId')); await this.snapshot(); return (await store.read())?.queue;
      }),
      tool('variants_preview', 'Preview 1–50 explicit case-setting variants without writing or launching anything.', { studyId: str, rows: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', properties: { name: str, settings: { type: 'object' } }, required: ['name', 'settings'], additionalProperties: false } } }, ['studyId', 'rows'], async args => {
        const p = await this.store().read(); if (!p) throw new Error('No project.');
        if (!Array.isArray(args.rows) || args.rows.some(r => !object(r) || typeof r.name !== 'string' || !object(r.settings))) throw new Error('Invalid variant rows.');
        return previewVariants(this.study(p, text(args, 'studyId')), args.rows as {name: string; settings: Json}[]);
      }),
      tool('variants_compare', 'Compare the parent study and its variants, retaining failed/unconverged/missing rows and comparing only saved scalar definitions with compatible units. Mesh-sensitivity estimates require revision-bound refinement metadata; assumptions and unavailable reasons accompany every result.', { studyId: str }, ['studyId'], async args => (await this.buildVariantComparison(text(args, 'studyId'))).comparison),
      tool('variants_compare_export', 'Write the current variant comparison as portable JSON and self-contained offline HTML; with format "pdf" also as a PDF rendered from the same HTML, and with figures:true the parent study report-definition figures rendered in from its latest run (unavailable renders become named gaps).', { studyId: str, format: { enum: ['html', 'pdf'] }, figures: { type: 'boolean' } }, ['studyId'], async args => {
        const { store, parent, comparison } = await this.buildVariantComparison(text(args, 'studyId'));
        const figures = args.figures === true ? await this.renderReportFigures(parent, parent.runs[parent.runs.length - 1]) : undefined;
        const written = await this.writeReportExport(store.root, `variants-${comparison.parentStudyId}`, comparison, comparisonHtml(comparison, figures), args.format);
        return { ...written, findings: comparison.findings, ...(figures ? { figures: figures.map(f => ({ label: f.label, status: f.status, ...(f.reason ? { reason: f.reason } : {}) })) } : {}) };
      }),
      tool('variants_sensitivity', 'Read-only: compute main-effect linear sensitivity (normalized [0, 1] parameter slopes and R²) and optional 1D/2D quadratic response-surface interpolation for a variant group. Missing values are excluded and counted; fewer than parameters + 2 valued rows returns "not enough runs", never a number. Response surfaces are labelled as interpolations of solved runs only.',
        { studyId: str, field: str, kind: { enum: ['Nodal', 'Elemental', 'Conditional'] }, component: str, region: str, reduction: str, time: { type: 'number' },
          axes: { type: 'array', minItems: 1, maxItems: 2, items: str } }, ['studyId'], async args => {
          const { comparison } = await this.buildVariantComparison(text(args, 'studyId'));
          const tables = comparison.parameterTables ?? [];
          const filtered = tables.filter(t =>
            (args.field === undefined || t.quantity.field === args.field)
            && (args.kind === undefined || t.quantity.kind === args.kind)
            && (args.component === undefined || t.quantity.component === args.component)
            && (args.region === undefined || t.quantity.region === args.region)
            && (args.reduction === undefined || t.quantity.reduction === args.reduction)
            && (args.time === undefined || t.quantity.time === args.time)
          );
          const axes = Array.isArray(args.axes) ? args.axes.filter((a): a is string => typeof a === 'string') : undefined;
          return {
            parentStudyId: comparison.parentStudyId,
            parentName: comparison.parentName,
            sensitivity: filtered.map(t => computeSensitivity(t)),
            responseSurfaces: filtered.map(t => computeResponseSurface(t, axes)),
          };
        }),
      tool('project_pack', 'Pack the project (.kkss/project.json plus every project-contained source, mesh, case input and, with includeRuns, run files) into one archive with SHA-256 hashes. External references are listed, never packed. The result lists the author and licence of each geometry file, part and material as their files state them; dryRun returns that list without writing.', { outputPath: str, includeRuns: { type: 'boolean' }, dryRun: { type: 'boolean' } }, ['outputPath'], args => this.projectPack(args)),
      tool('project_unpack', 'Unpack a project archive into an empty destination folder after verifying every hash. Damaged or missing members are reported; nothing existing is overwritten and external references missing on this machine are returned as unresolvedExternal (studyId, role, path); a missing study source is repointed with app__study_relink_source once the unpacked folder is the selected project.', { archivePath: str, destination: str }, ['archivePath', 'destination'], args => this.projectUnpack(args)),
      tool('goal_seek_next', 'Read-only, stateless goal-seek step. Give the target, relTolerance, lower/upper bounds, maxStep, initialStep, maxSolves and the iterates solved so far ({x, y, state, converged}; take y from app__variants_compare parameterTables, null if missing, and converged from the row). Returns reached, next (the value to run next as a one-value app__queue_parameter_sweep_preview), stopped (an iterate failed, was uncertain, had no value, or did not converge) or notReached. It never solves anything and never interpolates an answer.',
        { target: { type: 'number' }, relTolerance: { type: 'number' }, lower: { type: 'number' }, upper: { type: 'number' }, maxStep: { type: 'number' }, initialStep: { type: 'number' }, maxSolves: { type: 'integer' }, start: { type: 'number' },
          iterates: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: ['number', 'null'] }, state: { enum: ['succeeded', 'failed', 'uncertain', 'cancelled'] }, converged: { type: ['boolean', 'null'] } }, required: ['x', 'y', 'state'], additionalProperties: false } } },
        ['target', 'relTolerance', 'lower', 'upper', 'maxStep', 'initialStep', 'maxSolves', 'iterates'], async args => {
          const { iterates, ...spec } = args as unknown as SeekSpec & { iterates: Iterate[] };
          if (!Array.isArray(iterates)) throw new Error('iterates must be an array.');
          return nextIterate(iterates, spec);
        }),
      tool('goal_seek_iterates', 'Read-only: the goal-seek iterates already solved in a study\'s variant group (parent plus children), in creation order. For each study: x is the value of the named study parameter (when the study defines it) or the number at the dotted parameterPath of its caseSettings, y the value of the saved quantity matching the exact definition (field, kind, component, region, reduction, unit and, when given, time) on its latest run, only while that quantity\'s result revision is current; y is null when absent, never 0 or inferred; converged is the solver monitor verdict behind the run (false means the value is not established). start is the selected study\'s current parameter value or null. Feed iterates and start to app__goal_seek_next. Writes nothing.',
        { studyId: str, parameterPath: str, field: str, kind: { enum: ['Nodal', 'Elemental', 'Conditional'] }, component: str, region: str, reduction: str, unit: str, time: { type: 'number' } },
        ['studyId', 'parameterPath', 'field', 'kind', 'component', 'region', 'reduction', 'unit'], async args => {
          const store = this.store(), project = await store.read(); if (!project) throw new Error('No project.');
          const selected = this.study(project, text(args, 'studyId')), parent = selected.parentId ? project.studies.find(s => s.id === selected.parentId) : selected;
          if (!parent) throw new Error('The parent study is missing; relink the variant group first.');
          const dotted = text(args, 'parameterPath');
          // A swept name is a study parameter when the study defines it, else
          // a dotted case-settings path — the same precedence the sweep
          // preview uses, resolved per study of the group.
          const parameterValueAt = async (study: Study): Promise<{ found: boolean; value: number | null }> => {
            if (!(study.parameters ?? []).some(p => p.name === dotted)) return { found: false, value: null };
            const { values } = resolveParameterValues(study.parameters ?? []);
            const value = values[dotted];
            return { found: true, value: typeof value === 'number' && Number.isFinite(value) ? value : null };
          };
          const numberAt = (study: Study): number | null => {
            const slot = settingSlot(study.caseSettings, dotted);
            const current = slot?.holder[slot.key];
            return typeof current === 'number' && Number.isFinite(current) ? current : null;
          };
          const valueAt = async (study: Study): Promise<number | null> => {
            const param = await parameterValueAt(study);
            return param.found ? param.value : numberAt(study);
          };
          const wantTime = typeof args.time === 'number' ? args.time : undefined;
          const iterates: { x: number; y: number | null; state: Iterate['state']; converged: boolean | null }[] = [];
          const skipped: string[] = [];
          for (const study of [parent, ...project.studies.filter(s => s.parentId === parent.id)]) {
            const x = await valueAt(study), run = study.runs[study.runs.length - 1];
            if (x === null || !run) { skipped.push(study.name); continue; }
            let y: number | null = null;
            let converged: boolean | null = null;
            try {
              const evidence = (await this.buildRunReview(study.id, run.id)).review.evidence;
              const quantities = evidence.quantities ?? [];
              const match = quantities.find(q => q.field === args.field && q.kind === args.kind && q.component === args.component && q.region === args.region
                && q.reduction === args.reduction && q.unit === args.unit && (wantTime === undefined || q.time === wantTime));
              y = match && match.value !== null && Number.isFinite(match.value) ? match.value : null;
              converged = evidence.convergence.state === 'converged' ? true : evidence.convergence.state === 'diverged' ? false : null;
            } catch { y = null; }
            const state: Iterate['state'] = run.state === 'succeeded' ? 'succeeded' : run.state === 'failed' ? 'failed' : run.state === 'cancelled' ? 'cancelled' : 'uncertain';
            iterates.push({ x, y, state, converged });
          }
          return { start: await valueAt(selected), iterates, ...(skipped.length ? { skipped } : {}) };
        }),
      tool('study_preflight', 'Read-only pre-solve sanity check of a study\'s recorded case settings against its attached MDPA mesh (a VTK or STL mesh has only its element shapes checked): blocking findings for a region missing from the mesh or empty, a missing or non-positive material, a floating or under-constrained body and a reversed pressure face; advisory findings for a suspected mixed-unit system. Each finding names the region or key. A check that cannot run (no mesh, unreadable mesh, one that is not MDPA, mesh too large) is listed as incomplete and the status is never ready. It never solves, writes or changes the study.', { studyId: str }, ['studyId'], async args => {
        const store = this.store(), project = await store.read();
        if (!project) throw new Error('No project studies.');
        const study = this.study(project, text(args, 'studyId'));
        return studyPreflight(store.root, study);
      }),
      tool('study_check_the_checks', 'Read-only: plant one known mistake at a time (support removed, material removed, Young\'s modulus or density in the wrong scale, loads removed) in a copy of a study\'s case settings and report whether the pre-solve check notices each. A mistake that changes nothing is "not-planted". It never edits the study or solves.', { studyId: str }, ['studyId'], async args => {
        const store = this.store(), project = await store.read();
        if (!project) throw new Error('No project studies.');
        return studyPlantedMistakes(store.root, this.study(project, text(args, 'studyId')));
      }),
      tool('study_region_summary', 'Read-only: what one SubModelPart of a study\'s attached MDPA mesh holds (direct and with its children, each entity once) and whether a pressure/traction (needs conditions) or a nodal load can act on it, with the reason. Call it before proposing a load or support.', { studyId: str, region: str }, ['studyId', 'region'], async args => {
        const store = this.store(), project = await store.read();
        if (!project) throw new Error('No project studies.');
        return studyRegionSummary(store.root, this.study(project, text(args, 'studyId')), text(args, 'region'));
      }),
      tool('study_map', 'Read-only: what depends on what in a study (geometry, mesh, case, runs, copies), each current, out-of-date, missing or unknown with the reason and the tool that fixes it. Something built on a file that cannot be read is unknown, never current.', { studyId: str }, ['studyId'], async args => {
        const store = this.store(), project = await store.read();
        if (!project) throw new Error('No project studies.');
        const study = this.study(project, text(args, 'studyId'));
        return { studyId: study.id, name: study.name, nodes: studyMap(study, await readiness(store.root, study, project.studies), project.studies) };
      }),
      tool('tutorial_progress', `Read-only: which steps of a tutorial (${CHECKED_TUTORIALS.join(', ')}) a study has really done: done, todo, wrong (named, such as a load on the wrong face) or check-yourself. Without tutorial, the one that fits the study best. It never edits anything.`, { studyId: str, tutorial: str }, ['studyId'], async args => {
        const store = this.store(), project = await store.read();
        if (!project) throw new Error('No project studies.');
        const study = this.study(project, text(args, 'studyId'));
        const regions = study.mesh ? (await this.meshRegions(resolveReference(store.root, study.mesh))).regions : [];
        const tutorial = typeof args.tutorial === 'string' && args.tutorial ? args.tutorial : guessTutorial(study, regions);
        const steps = tutorialProgress(tutorial, study, regions, (await readiness(store.root, study)).geometry === 'ready');
        return { studyId: study.id, tutorial, title: TUTORIALS[tutorial]!.title, steps };
      }),
      tool('run_field_rebuild', 'Estimate a whole nodal field from a few sensor readings, as the mix of earlier succeeded runs (same mesh) that fits them. Give runs, field, component and sensors [{nodeIndex, value}] (node indices as app__sensor_placement returns them). Without apply it only reports the fit and the readings outside the runs; with outputPath (.vtk, new) and apply true it writes the estimate. It is never a solver result.', { runs: { type: 'array', minItems: 2, items: { type: 'object', properties: { studyId: str, runId: str }, required: ['studyId', 'runId'], additionalProperties: false } }, field: str, component: str, sensors: { type: 'array', minItems: 1, items: { type: 'object', properties: { nodeIndex: { type: 'integer', minimum: 1 }, value: { type: 'number' } }, required: ['nodeIndex', 'value'], additionalProperties: false } }, outputPath: str, apply: { type: 'boolean' } }, ['runs', 'field', 'sensors'], args => this.fieldRebuild(args)),
      tool('sensor_placement', 'Read-only: the few measurement points that say most about a nodal field, from at least two succeeded runs on one mesh (their last VTK result). Returns node index, position and the error left after each sensor. excludeRegions names mesh regions where a sensor cannot go.', { runs: { type: 'array', minItems: 2, items: { type: 'object', properties: { studyId: str, runId: str }, required: ['studyId', 'runId'], additionalProperties: false } }, field: str, component: str, count: { type: 'integer', minimum: 1 }, excludeRegions: { type: 'array', items: str } }, ['runs', 'field', 'count'], args => this.sensorPlacement(args)),
      tool('sensor_mark', 'Suggest measurement points from the succeeded runs of a study and its variants (at least two, on one mesh) and show them: writes a copy of the result mesh with a marker at each point and a SENSOR field holding its rank under .kkss/sensors, and opens it in Post-Processing. excludeRegions names mesh regions where a sensor cannot go. The points only cover the conditions in those runs.', { studyId: str, field: str, component: str, count: { type: 'integer', minimum: 1 }, excludeRegions: { type: 'array', items: str } }, ['studyId', 'field', 'count'], args => this.sensorPlacement(args, true)),
      tool('queue_probe_preview', 'Before a long study, preview three cheap extra solves on the study mesh: the same case under tighter solver tolerances, and one numeric case setting stepped up once and twice by relativeStep (default 0.05). Then enqueue, solve, save the quantities of interest on each and call app__run_probe_check.', { studyId: str, path: str, relativeStep: { type: 'number', exclusiveMinimum: 0, maximum: 1 } }, ['studyId', 'path'], args => this.previewProbe(text(args, 'studyId'), text(args, 'path'), typeof args.relativeStep === 'number' ? args.relativeStep : 0.05)),
      tool('run_probe_check', 'Read-only: from the solved probe runs, say for each saved quantity whether changes drown in noise or the answer is not smooth. It never says a case is correct.', { studyId: str }, ['studyId'], async args => {
        const { parent, comparison } = await this.buildVariantComparison(text(args, 'studyId'));
        return { studyId: parent.id, quantities: judgeProbeGroup(comparison.rows, comparison.quantities, parent.id) };
      }),
      tool('study_uncertainty_set', 'Keep an uncertainty study on a study (the app__run_uncertainty_sensitivity input with limits and observations), so run reviews show the chance of exceeding each limit while the study inputs are unchanged. uncertainty: null removes it.', { studyId: str, uncertainty: { type: ['object', 'null'] } }, ['studyId', 'uncertainty'], async args => {
        await this.change(p => recordUncertainty(this.study(p, text(args, 'studyId')), args.uncertainty));
        return { studyId: text(args, 'studyId'), recorded: args.uncertainty !== null };
      }),
      tool('study_shaft_set', 'Record the stepped shaft this study models (the app__shaft_check input), so every run review shows beam theory beside the solved von Mises maximum. shaft: null removes it. It solves and judges nothing.', { studyId: str, shaft: { type: ['object', 'null'] } }, ['studyId', 'shaft'], args => this.setShaft(args)),
      tool('study_next_step', 'Read-only: the geometry → mesh → (CAD intent) → case → run → review checklist of a study with each step done / todo / redo / blocked and the single next action (with the tool that performs it, where one exists). When the study mesh carries CAD simulation intent (Part materials/roles from the handoff manifest), an intent step reports how many suggestions are still unapplied and names any Part whose intent drifted. Derived from the recorded revisions; it computes and runs nothing.', { studyId: str }, ['studyId'], async args => {
        const store = this.store(), project = await store.read();
        if (!project) throw new Error('No project studies.');
        const study = this.study(project, text(args, 'studyId'));
        const state = await readiness(store.root, study, project.studies);
        return { studyId: study.id, name: study.name, readiness: state, ...(await this.checklistFor(store, study, state)) };
      }),
    ];
  }
}
