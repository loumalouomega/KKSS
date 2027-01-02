import { loadShare, loadShareNote } from './loadRamp';
import { parseMdpaGeometry, shapeFindings } from './preflight';
import { createHash } from 'node:crypto';
import { describeReference } from './referenceCompare';
import { createReadStream } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { wasmEnvelope } from './kkssCore';
import { table, jsonTwin } from './reportHtml';
import { formatRssBytes } from './runOutputCore';
import { CONVERGENCE_ADAPTERS } from '../../../../mesh-host/src/problemtype/mainKratosTemplate';
import type { Evidence, Finding, Json, Quantity, Run, Study } from './contracts';
import { convergencePlots } from '../../../shared/convergencePlots';
import { computeSanityEstimates, type SanityEstimate } from './sanityEstimate';
import { materialDivergenceFindings } from './simulationIntent';
import type { RightsRow } from './rights';
import { deriveModelAssumptions } from './assumptions';
import { reviewPrediction, type PredictionReview } from './prediction';
import { compareShaft, type ShaftComparison } from './shaftCheck';
import { electrostaticFindings, electrostaticRows } from './electrostatics';
import { earthquakeFindings, earthquakeRows } from './earthquake';
import { jouleFindings, jouleRows } from './jouleHeating';
import { crackFindings, crackRows, crackVerdict, type CrackResult } from './crackedPart';
import { zoomFindings, zoomRows, type ZoomResult } from './hotSpotZoom';
import { particleContactFindings, particleContactRows } from './particleContact';
import { energyRows, restsOnRows, structuralFindings } from './structuralResults';
import { stabilityFindings, stabilityRows, type RecordedResults } from './stability';
import { uncertaintyLines } from './studyUncertainty';
import { computeVerdicts, type Verdict } from './verdicts';
import { figuresHtml, type RenderedFigure } from './reportFigures';
/** Conservative MDPA summary: count records, never infer mesh quality. */
export function mdpaCounts(text: string): { nodes: number; elements: number; conditions: number } {
  const counts = { nodes: 0, elements: 0, conditions: 0 };
  let active: keyof typeof counts | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const begin = /^Begin\s+(Nodes|Elements|Conditions)(?:\s|$)/i.exec(line);
    if (begin) { active = begin[1].toLowerCase() as keyof typeof counts; continue; }
    if (/^End\s+(Nodes|Elements|Conditions)\s*$/i.test(line)) { active = undefined; continue; }
    if (active && line && !line.startsWith('//') && !line.startsWith('#')) counts[active]++;
  }
  return counts;
}
const CONVERGENCE_ADAPTER = 'kkss.structural-convergence';
export interface StructuralMonitor { samples: Evidence['convergence']['samples']; invalid: number; version?: number; completed: boolean }

function parseLines(lines: string[], adapter: string, monitor: StructuralMonitor): void {
  const { samples } = monitor;
  let { invalid, version, completed } = monitor;
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const row: unknown = JSON.parse(line);
      if (!row || typeof row !== 'object' || Array.isArray(row)) { invalid++; continue; }
      const value = row as Record<string, unknown>;
      if (completed || value.adapter !== adapter || ![1, 2].includes(value.version as number) ||
          (version !== undefined && version !== value.version)) { invalid++; continue; }
      version = value.version as number;
      if (version === 2 && value.event === 'end') {
        if (value.completed !== true) invalid++;
        else completed = true;
        continue;
      }
      if ((version === 2 && value.event !== 'step') || !Number.isSafeInteger(value.iteration) ||
          typeof value.time !== 'number' || !Number.isFinite(value.time) ||
          !(typeof value.converged === 'boolean' || (version === 2 && value.converged === null))) { invalid++; continue; }
      const sample: Evidence['convergence']['samples'][number] = { iteration: value.iteration as number, time: value.time, converged: value.converged as boolean | null };
      if (version === 2) {
        if (typeof value.solverStepResult === 'boolean' || value.solverStepResult === null) sample.solverStepResult = value.solverStepResult;
        if (typeof value.analysisType === 'string') sample.analysisType = value.analysisType;
        if (value.criterionParameters && typeof value.criterionParameters === 'object' && !Array.isArray(value.criterionParameters)) sample.criterionParameters = value.criterionParameters as Json;
        for (const key of ['residual', 'convergenceRatio', 'nonlinearIteration'] as const) {
          if (value[key] === undefined) continue;
          if (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < 0 ||
              (key === 'nonlinearIteration' && !Number.isSafeInteger(value[key]))) { invalid++; continue; }
          sample[key] = value[key];
        }
        for (const key of ['criterion', 'residualDefinition', 'residualUnavailableReason'] as const) {
          if (typeof value[key] === 'string') sample[key] = value[key];
        }
        if (value.runtime && typeof value.runtime === 'object' && !Array.isArray(value.runtime)) sample.runtime = value.runtime as Json;
      }
      samples.push(sample);
    } catch { invalid++; }
  }
  Object.assign(monitor, { invalid, version, completed });
}

export function parseStructuralConvergence(text: string, adapter = CONVERGENCE_ADAPTER): StructuralMonitor {
  const monitor: StructuralMonitor = { samples: [], invalid: 0, completed: false };
  parseLines(text.split(/\r?\n/), adapter, monitor);
  if (monitor.version === 1) monitor.completed = true;
  return monitor;
}

function runProblemtype(run: Pick<Run, 'settings'>): string {
  return run.settings && typeof run.settings === 'object' && !Array.isArray(run.settings)
    ? String(run.settings.problemtypeId ?? 'structural') : 'structural';
}

/** Hash the same bytes we parse. Only publish evidence for the recorded revision. */
export async function readRunMonitor(file: string, revision: string, run: Pick<Run, 'settings'>): Promise<StructuralMonitor | undefined> {
  const adapter = CONVERGENCE_ADAPTERS[runProblemtype(run)];
  if (!adapter) return undefined;
  const hash = createHash('sha256');
  const decoder = new StringDecoder('utf8');
  const monitor: StructuralMonitor = { samples: [], invalid: 0, completed: false };
  let pending = '';
  for await (const chunk of createReadStream(file, { highWaterMark: 256 * 1024 })) {
    hash.update(chunk);
    const lines = decoder.write(chunk).split('\n');
    if (lines.length === 1) { pending += lines[0]; continue; }
    lines[0] = pending + lines[0];
    pending = lines.pop()!;
    parseLines(lines, adapter, monitor);
  }
  if (hash.digest('hex') !== revision) return undefined;
  parseLines([pending + decoder.end()], adapter, monitor);
  if (monitor.version === 1) monitor.completed = true;
  return monitor;
}

export interface ReviewEvidenceExtras extends RecordedResults {
  monitor?: StructuralMonitor;
  crack?: CrackResult;
  zoom?: ZoomResult;
  meshCounts?: { nodes: number; elements: number; conditions: number };
  meshStatisticsUnavailableReason?: string;
  meshQuality?: Json;
  meshQualityUnavailableReason?: string;
  preparation?: Evidence['preparation'];
}

/** The monitor's verdict on one run, read only from the versioned solver monitor — never from the exit code or the log. */
export type ConvergenceVerdict = 'converged' | 'diverged' | 'unavailable';
export interface MonitorVerdict {
  state: ConvergenceVerdict;
  /** e.g. `kkss.structural-convergence/v2`, or `none` when no adapter applies. */
  adapter: string;
  /** Iteration of the first diverged step, when diverged. */
  step?: number;
  /** Criterion recorded on the first diverged step, when present. */
  criterion?: string;
  samples: number;
}
/**
 * The verdict the queue's hold policy and the review share: `diverged` when any
 * recorded step did not converge, `converged` only for a completed monitor of
 * all-converged steps on a succeeded run, `unavailable` for anything else (no
 * adapter, no monitor, truncated) — which is never treated as a failure.
 */
export function monitorVerdict(convergenceText: string | undefined, problemtype: string, runSucceeded: boolean): MonitorVerdict {
  const adapter = CONVERGENCE_ADAPTERS[problemtype];
  return verdictFromMonitor(adapter, adapter && convergenceText !== undefined ? parseStructuralConvergence(convergenceText, adapter) : undefined, runSucceeded);
}

function verdictFromMonitor(adapter: string | undefined, monitor: StructuralMonitor | undefined, runSucceeded: boolean): MonitorVerdict {
  if (!adapter) return { state: 'unavailable', adapter: 'none', samples: 0 };
  if (!monitor || monitor.invalid || monitor.samples.length === 0)
    return { state: 'unavailable', adapter: `${adapter}/v${monitor?.version ?? 'unknown'}`, samples: monitor?.samples.length ?? 0 };
  const diverged = monitor.samples.find(sample => sample.converged === false);
  if (diverged)
    return { state: 'diverged', adapter: `${adapter}/v${monitor.version}`, step: diverged.iteration,
      ...(typeof diverged.criterion === 'string' ? { criterion: diverged.criterion } : {}), samples: monitor.samples.length };
  if (runSucceeded && monitor.completed && monitor.samples.every(sample => sample.converged === true))
    return { state: 'converged', adapter: `${adapter}/v${monitor.version}`, samples: monitor.samples.length };
  return { state: 'unavailable', adapter: `${adapter}/v${monitor.version}`, samples: monitor.samples.length };
}
/** Where a finding's Show action goes: `study_open` stages. Absent means nothing to open. */
export type FindingTarget = 'mesh' | 'case' | 'results';
export function buildEvidence(run: Run, meshText?: string, convergenceText?: string, savedQuantities: Quantity[] = [], staleQuantityCount = 0, extras: ReviewEvidenceExtras = {}): Evidence {
  const findings: Finding[] = [];
  if (!meshText && !extras.meshCounts) findings.push({ severity: 'unavailable', message: extras.meshStatisticsUnavailableReason ?? 'Mesh statistics are unavailable for this format or artifact.', target: 'mesh' });
  if (extras.meshQuality === undefined) findings.push({ severity: 'unavailable', message: `Mesh-quality metrics are unavailable: ${extras.meshQualityUnavailableReason ?? 'no verified report was collected.'}`, target: 'mesh' });
  if (extras.meshQuality && typeof extras.meshQuality === 'object' && !Array.isArray(extras.meshQuality) && extras.meshQuality.overallOk === false) {
    findings.push({ severity: 'warning', message: 'The mesh-quality report contains failing metrics; inspect the embedded metric bands and bad-entity counts.', target: 'mesh' });
  }
  if (!extras.preparation || extras.preparation.state !== 'complete') {
    const state = extras.preparation?.state ?? 'unavailable';
    findings.push({ severity: 'unavailable', message: `Preparation provenance is ${state}; inspect the revision-checked input list for missing or changed files.`, target: 'case' });
  }
  if (extras.preparation?.reportUnavailableReason) findings.push({ severity: 'unavailable', message: extras.preparation.reportUnavailableReason, target: 'case' });
  if (!run.artifacts.some(artifact => artifact.role === 'result' && artifact.ownerId === run.id)) findings.push({ severity: 'unavailable', message: 'No result file with a bounded content revision is attached to this run.', target: 'case' });
  for (const message of run.outputFindings ?? run.receipt?.outputFindings ?? []) findings.push({ severity: 'unavailable', message, target: 'case' });
  if (run.receipt?.message && !run.receipt.guard) findings.push({ severity: 'unavailable', message: run.receipt.message, target: 'case' });
  if (run.receipt?.guard) findings.push({ severity: 'warning', message: `Stopped by guard (${run.receipt.guard.kind}): ${run.receipt.guard.detail}`, target: 'results' });
  const problemtype = runProblemtype(run);
  const adapter = CONVERGENCE_ADAPTERS[problemtype];
  const monitor = extras.monitor ?? (convergenceText === undefined || !adapter ? undefined : parseStructuralConvergence(convergenceText, adapter));
  const verdict = verdictFromMonitor(adapter, monitor, run.state === 'succeeded');
  let convergence: Evidence['convergence'] = { adapter: verdict.adapter, state: verdict.state, samples: monitor?.samples ?? [] };
  if (!adapter) {
    findings.push({ severity: 'unavailable', message: `Convergence diagnostics are unsupported for problemtype "${problemtype}".` });
  } else if (!monitor) {
    findings.push({ severity: 'unavailable', message: 'No versioned solver monitor is attached; process completion does not establish convergence.' });
  } else if (monitor.invalid || monitor.samples.length === 0) {
    findings.push({ severity: 'unavailable', message: `Solver convergence monitor is truncated, unsupported or empty (${monitor.invalid} invalid record(s)).`, target: 'results' });
  } else {
    if (verdict.state === 'unavailable') findings.push({ severity: 'unavailable', message: 'The monitor does not establish numerical convergence of every step; linear solves, unpublished criteria and incomplete runs remain unavailable.', target: 'results' });
    const share = loadShare(run.settings, convergence.samples);
    if (share !== undefined) findings.push({ severity: 'warning', message: loadShareNote(share), target: 'results' });
    if (verdict.state === 'diverged') findings.push({ severity: 'warning', message: 'The solver monitor recorded a solve step that did not converge.', target: 'results' });
  }
  if (monitor?.samples.some(sample => sample.residual === undefined)) findings.push({ severity: 'unavailable', message: 'Residual magnitudes are unavailable for some recorded steps; solve-step outcomes are separate evidence.', target: 'results' });
  findings.push(...stabilityFindings(run, extras.stability), ...earthquakeFindings(run, extras.earthquake), ...electrostaticFindings(run, extras.electrostatics), ...jouleFindings(run, extras.jouleHeating), ...structuralFindings(extras), ...particleContactFindings(run, extras.particleContact), ...crackFindings(extras.crack), ...zoomFindings(extras.zoom));
  if (run.restartedFrom) findings.push({
    severity: 'unavailable',
    message: `This run continues run ${run.restartedFrom.runId.slice(0, 8)} from ${run.restartedFrom.label === 'latest' ? 'its latest restart file' : `restart label ${run.restartedFrom.label}`}: its results cover only the steps after that restart, and the earlier steps are in the predecessor run's outputs.`, target: 'results',
  });
  for (const comparison of run.references ?? []) findings.push({ severity: 'unavailable', message: describeReference(comparison), target: 'results' });
  if (run.adaptedFrom) findings.push({
    severity: 'unavailable',
    message: `This run's mesh was adapted from run ${run.adaptedFrom.runId.slice(0, 8)} (${run.adaptedFrom.mode} on "${run.adaptedFrom.variable}", size [${run.adaptedFrom.hMin}, ${run.adaptedFrom.hMax}]${run.adaptedFrom.elementCounts ? `, ${run.adaptedFrom.elementCounts.before} → ${run.adaptedFrom.elementCounts.after} elements` : ''}); the predecessor's result is its source, not this run's result.`, target: 'mesh',
  });
  const quantities = savedQuantities.filter(quantity => quantity.runId === run.id && run.artifacts.some(artifact => artifact.role === 'result' && artifact.ownerId === run.id && artifact.reference.kind === quantity.source.kind && artifact.reference.path === quantity.source.path && artifact.reference.revision === quantity.source.revision));
  if (!quantities.length) findings.push({ severity: 'unavailable', message: 'No current scalar quantity evaluation is saved for this run.', target: 'results' });
  if (staleQuantityCount) findings.push({ severity: 'unavailable', message: `${staleQuantityCount} saved quantity evaluation(s) refer to an older result revision and are omitted.`, target: 'results' });
  const withFix = findings.map((f) => {
    if (f.fix || (f.target !== 'mesh' && f.target !== 'case' && f.target !== 'results')) return f;
    const stage = f.target as 'mesh' | 'case' | 'results';
    return { ...f, fix: { kind: 'studyStage' as const, stage } };
  });
  return {
    version: 1, runId: run.id, findings: withFix,
    mesh: { ...(meshText ? mdpaCounts(meshText) : extras.meshCounts ?? {}), ...(extras.meshQuality !== undefined ? { quality: extras.meshQuality } : {}) },
    ...(extras.preparation ? { preparation: extras.preparation } : {}),
    convergence, quantities,
    ...(extras.stability && Object.keys(extras.stability).length ? { stability: extras.stability } : {}),
    ...(extras.earthquake ? { earthquake: extras.earthquake } : {}),
    ...(extras.electrostatics ? { electrostatics: extras.electrostatics } : {}),
    ...(extras.jouleHeating ? { jouleHeating: extras.jouleHeating } : {}),
    ...(extras.crack ? { crack: extras.crack } : {}),
    ...(extras.zoom ? { zoom: extras.zoom } : {}),
    ...(extras.particleContact ? { particleContact: extras.particleContact } : {}),
    ...(extras.restsOn ? { restsOn: extras.restsOn } : {}),
    ...(extras.energy ? { energy: extras.energy } : {}),
  };
}
export interface Review {
  resources?: Run['resources'];
  refinement?: Run['refinement'];
  /** The predecessor when this run continued from another run's restart files. */
  restartedFrom?: Run['restartedFrom'];
  /** The adaptation that produced this run's mesh, when it was an adaptive cycle. */
  adaptedFrom?: Run['adaptedFrom'];
  version: 1; projectRevision: number; studyId: string; studyName: string;
  sourceRevision: string; meshRevision: string; settings: Run['settings'];
  run: { id: string; state: Run['state']; startedAt?: number; finishedAt?: number };
  evidence: Evidence; artifacts: Run['artifacts'];
  sanityEstimates?: SanityEstimate[];
  /** Modelling assumptions this run's results rest on: derived from its
   *  recorded case settings plus the study's user-typed assumptions. */
  assumptions?: string[];
  /** Engineering verdicts: the study's user-entered limits assessed against
   *  this run's saved quantities (workflows/verdicts.ts). Absent when the
   *  study carries no limits. */
  verdicts?: Verdict[];
  /** The study's written prediction beside this run's matching saved quantity. */
  prediction?: PredictionReview;
  /** Beam theory beside the solved run, only for a study whose shaft was described. */
  shaft?: ShaftComparison;
  /** Chance of exceeding each limit, from the study's recorded uncertainty study. */
  uncertainty?: string[];
  /** Author and licence of the study's geometry, parts and materials, as their files state it. */
  rights?: RightsRow[];
}
export function makeReview(projectRevision: number, study: Study, run: Run, meshText?: string, convergenceText?: string, savedQuantities: Quantity[] = [], staleQuantityCount = 0, extras: ReviewEvidenceExtras = {}): Review {
  const evidence = buildEvidence(run, meshText, convergenceText, savedQuantities, staleQuantityCount, extras);
  const sanity = computeSanityEstimates(run.settings, evidence.quantities);
  if (sanity.findings.length > 0) {
    evidence.findings.push(...sanity.findings);
  }
  // CAD intent vs the case's applied materials: a different preset (or a
  // density that no longer matches the pick) is a finding, never silently
  // resolved — the run was solved with the case material.
  evidence.findings.push(...materialDivergenceFindings(study.intent, run.settings));
  // A geometry sweep row has its own mesh, which no plan preview has seen.
  if (study.geometry && meshText) evidence.findings.push(...shapeFindings(parseMdpaGeometry(meshText), false).findings.map(f => ({ severity: 'warning' as const, message: f.message, target: 'mesh' as const })));
  const assumptions = deriveModelAssumptions(run.settings, study.assumptions ?? []);
  const judged = [
    ...(study.limits?.length ? computeVerdicts(study.limits, evidence.quantities, run.settings) : []),
    ...(evidence.crack ? [crackVerdict(evidence.crack)] : []),
  ];
  const verdicts = judged.length ? judged : undefined;
  // Written after an earlier result counts as hindsight even if it was not flagged when saved.
  const firstResult = Math.min(...(study.runs ?? []).flatMap(r => r.state === 'succeeded' && r.finishedAt !== undefined ? [r.finishedAt] : []), Infinity);
  const prediction = study.prediction
    ? reviewPrediction({ ...study.prediction, writtenAfterResult: study.prediction.writtenAfterResult || study.prediction.writtenAt > firstResult }, evidence.quantities)
    : undefined;
  const chances = uncertaintyLines(study);
  return {
    version: 1, projectRevision, studyId: study.id, studyName: study.name,
    sourceRevision: run.sourceRevision, meshRevision: run.meshRevision,
    settings: structuredClone(run.settings),
    ...(run.restartedFrom ? { restartedFrom: { ...run.restartedFrom } } : {}),
    ...(run.adaptedFrom ? { adaptedFrom: { ...run.adaptedFrom } } : {}),
    run: { id: run.id, state: run.state, ...(run.startedAt !== undefined ? { startedAt: run.startedAt } : {}), ...(run.finishedAt !== undefined ? { finishedAt: run.finishedAt } : {}) },
    evidence, artifacts: structuredClone(run.artifacts),
    ...((run.resources ?? run.receipt?.resources) ? { resources: run.resources ?? run.receipt?.resources } : {}), ...(run.refinement ? { refinement: run.refinement } : {}),
    ...(sanity.estimates.length > 0 ? { sanityEstimates: sanity.estimates } : {}),
    ...(assumptions.length > 0 ? { assumptions } : {}),
    ...(verdicts ? { verdicts } : {}),
    ...(prediction ? { prediction } : {}),
    ...(study.shaft ? { shaft: compareShaft(study.shaft, evidence.quantities) } : {}),
    ...(chances?.length ? { uncertainty: chances } : {}),
  };
}
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}
export function reviewHtml(review: Review, figures?: readonly RenderedFigure[]): string {
  const samples = review.evidence.convergence.samples;
  const plot = convergencePlots(samples, wasmEnvelope);
  const sections = table('Findings', ['Severity', 'Finding'], review.evidence.findings.map(f => [f.severity, f.message]))
    + (review.evidence.stability ? table('Buckling and loaded frequencies', ['Result', 'Value'], stabilityRows(review.evidence.stability)) : '')
    + (review.evidence.earthquake?.status === 'ok' ? table('Earthquake response', ['Result', 'Value'], earthquakeRows(review.evidence.earthquake)) : '')
    + (review.evidence.electrostatics?.status === 'ok' ? table('Charge, capacitance and field', ['Result', 'Value'], electrostaticRows(review.evidence.electrostatics)) : '')
    + (review.evidence.jouleHeating?.status === 'ok' ? table('Current, heat and temperature', ['Result', 'Value'], jouleRows(review.evidence.jouleHeating)) : '')
    + (review.evidence.crack?.status === 'ok' ? table('Crack', ['Result', 'Value'], crackRows(review.evidence.crack)) : '')
    + (review.evidence.zoom?.status === 'ok' ? table('Closer look at a hot spot', ['Result', 'Value'], zoomRows(review.evidence.zoom)) : '')
    + (review.evidence.particleContact?.status === 'ok' ? table('Particle contact', ['Result', 'Value'], particleContactRows(review.evidence.particleContact)) : '')
    + (review.evidence.restsOn?.steps.length ? table('Supports that only push', ['Support', 'At the last step'], restsOnRows(review.evidence.restsOn)) : '')
    + (review.evidence.energy ? table('Energy balance', ['Result', 'Value'], energyRows(review.evidence.energy)) : '')
    + (review.shaft ? table('Beam theory', ['Comparison'], [[review.shaft.detail]]) : '')
    + (review.uncertainty ? table('Chance of exceeding a limit', ['Result'], review.uncertainty.map(line => [line])) : '')
    + (review.prediction ? table('Your prediction', ['Written by', 'Reason', 'Status', 'Comparison'], [[`${review.prediction.author}${review.prediction.writtenAfterResult ? ', written after the result' : ''}`, review.prediction.reason, review.prediction.status, review.prediction.detail]]) : '')
    + (review.rights?.length ? table('Authors and licences (as the files state them)', ['Kind', 'Name', 'Source', 'Author', 'Licence'], review.rights.map(r => [r.kind, r.name, r.source, r.author, r.conflict ? `${r.licence} (sources disagree)` : r.licence])) : '')
    + table('Provenance', ['Property', 'Recorded value'], [['Run', review.run.id], ['Source revision', review.sourceRevision], ['Mesh revision', review.meshRevision], ['Settings', review.settings], ['Threads requested', review.resources?.requestedThreads], ['Threads effective', review.resources?.effectiveThreads], ['Peak memory (solver process tree)', review.resources?.peakRssBytes === undefined ? 'unavailable: not measured for this run (remote, container, scheduler or an unsampled local run)' : formatRssBytes(review.resources.peakRssBytes)], ['Refinement', review.refinement], ...(review.restartedFrom ? [['Continues run', `${review.restartedFrom.runId} (restart label ${review.restartedFrom.label})`]] : []), ...(review.adaptedFrom ? [['Adapted from run', `${review.adaptedFrom.runId} (${review.adaptedFrom.mode} on ${review.adaptedFrom.variable}, size [${review.adaptedFrom.hMin}, ${review.adaptedFrom.hMax}]${review.adaptedFrom.elementCounts ? `, ${review.adaptedFrom.elementCounts.before} → ${review.adaptedFrom.elementCounts.after} elements` : ''})`]] : [])])
    + table('Mesh statistics and quality', ['Property', 'Value'], [['Nodes', review.evidence.mesh.nodes], ['Elements', review.evidence.mesh.elements], ['Conditions', review.evidence.mesh.conditions], ['Quality', review.evidence.mesh.quality]])
    + table('Preparation', ['Role', 'Path', 'Revision', 'State'], review.evidence.preparation?.files.map(f => [f.role, f.reference.path, f.reference.revision, f.state]) ?? [])
    + table('Quantities', ['Field/component', 'Region', 'Time', 'Reduction', 'Unit', 'Value', 'Source revision'], review.evidence.quantities.map(q => [`${q.field}/${q.component}`, q.region, q.time, q.reduction, q.unit, q.value, q.source.revision]))
    + (review.verdicts?.length ? table('Verdicts (user-entered limits against saved quantities; not a safety claim)', ['Limit', 'Status', 'Value', 'Unit', 'Limit', 'Detail'], review.verdicts.map(v => [v.label, v.status, v.value ?? null, v.unit ?? null, v.kind === 'band' ? `[${v.low}, ${v.high}]` : v.limit ?? null, v.detail])) : '')
    + (review.assumptions?.length ? table('Model assumptions', ['#', 'Assumption'], review.assumptions.map((a, i) => [i + 1, a])) : '')
    + (review.sanityEstimates?.length ? table('Sanity estimates (estimate)', ['Title', 'Value', 'Unit', 'Formula', 'Ratio', 'Assumptions'], review.sanityEstimates.map(e => [e.title, e.value, e.unit, e.formula, e.ratio ?? null, e.assumptions.join('; ')])) : '');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Run review — ${escapeHtml(review.studyName)}</title><style>@page{margin:12mm}body{font:15px system-ui;max-width:960px;margin:2rem auto;padding:0 1rem;color:#222}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f3f3;padding:1rem;border-radius:8px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:.45rem;text-align:left;overflow-wrap:anywhere}svg{width:100%;height:auto;background:#f7f7f7}figure{margin:1rem 0}figure img{max-width:100%;height:auto}figcaption{font-size:.9em;color:#444}</style><h1>Run review: ${escapeHtml(review.studyName)}</h1><p>Run state: ${escapeHtml(review.run.state)}. Convergence: ${escapeHtml(review.evidence.convergence.state)}.</p><p>Process completion and numerical convergence are reported separately.</p>${sections}${plot}${figuresHtml(figures ?? [])}${jsonTwin(review)}</html>`;
}

/**
 * Deterministic, plain-language summary built strictly from a `Review`.
 * Every line cites the review field(s) it came from and never adds a claim
 * the review does not make.
 */
export function summarizeRunReview(review: Review): string {
  const settingsObj = review.settings && typeof review.settings === 'object' && !Array.isArray(review.settings)
    ? (review.settings as Record<string, unknown>) : undefined;
  const problemtype = typeof settingsObj?.problemtypeId === 'string' && settingsObj.problemtypeId ? settingsObj.problemtypeId : undefined;
  const lines: string[] = [
    `Run ${review.run.id} of study "${review.studyName}" (${review.studyId}): state ${review.run.state}${problemtype ? `, problemtype ${problemtype}` : ''}. [run.id, studyName, studyId, run.state${problemtype ? ', settings.problemtypeId' : ''}]`,
    `Revisions: mesh ${review.meshRevision}, source ${review.sourceRevision}. [meshRevision, sourceRevision]`,
  ];
  const conv = review.evidence.convergence;
  if (conv.state === 'converged') {
    lines.push(`Convergence: converged (${conv.adapter}, ${conv.samples.length} step(s)). [evidence.convergence.state, evidence.convergence.adapter, evidence.convergence.samples]`);
  } else if (conv.state === 'diverged') {
    lines.push(`Convergence: did not converge (${conv.adapter}, ${conv.samples.length} step(s); process state ${review.run.state} does not establish convergence). [evidence.convergence.state, evidence.convergence.adapter, run.state]`);
  } else {
    lines.push(`Convergence: not established (${conv.adapter}; process state ${review.run.state} does not establish convergence). [evidence.convergence.state, evidence.convergence.adapter, run.state]`);
  }
  const m = review.evidence.mesh;
  if (m.nodes !== undefined || m.elements !== undefined || m.conditions !== undefined) {
    lines.push(`Mesh: ${m.nodes ?? 'unavailable'} nodes, ${m.elements ?? 'unavailable'} elements, ${m.conditions ?? 'unavailable'} conditions. [evidence.mesh]`);
  }
  if (review.restartedFrom) {
    lines.push(`Restart: continued from run ${review.restartedFrom.runId} (${review.restartedFrom.label === 'latest' ? 'latest restart file at generation time' : `label ${review.restartedFrom.label}`}); results cover only steps after restart. [restartedFrom]`);
  }
  if (review.adaptedFrom) {
    lines.push(`Adaptation: mesh adapted from run ${review.adaptedFrom.runId} (${review.adaptedFrom.mode} on ${review.adaptedFrom.variable}, size [${review.adaptedFrom.hMin}, ${review.adaptedFrom.hMax}]${review.adaptedFrom.elementCounts ? `, ${review.adaptedFrom.elementCounts.before} → ${review.adaptedFrom.elementCounts.after} elements` : ''}). [adaptedFrom]`);
  }
  if (review.resources?.peakRssBytes !== undefined) {
    lines.push(`Peak solver memory: ${formatRssBytes(review.resources.peakRssBytes)}. [resources.peakRssBytes]`);
  }
  if (review.evidence.quantities.length === 0) {
    lines.push('Saved quantities: none. [evidence.quantities]');
  } else {
    lines.push(`Saved quantities (${review.evidence.quantities.length}):`);
    for (const q of review.evidence.quantities) {
      lines.push(`- ${q.field}/${q.component} on ${q.region} at t=${q.time} (${q.reduction}): ${q.value} ${q.unit} [evidence.quantities]`);
    }
  }
  if (review.verdicts && review.verdicts.length > 0) {
    lines.push(`Verdicts (${review.verdicts.length}; user-entered limits against saved quantities, not a safety claim):`);
    for (const v of review.verdicts) {
      lines.push(`- ${v.label}: ${v.status} — ${v.detail} [verdicts]`);
    }
  }
  for (const [name, value] of stabilityRows(review.evidence.stability ?? {})) lines.push(`${name}: ${value} [evidence.stability]`);
  for (const [name, value] of earthquakeRows(review.evidence.earthquake)) lines.push(`${name}: ${value} [evidence.earthquake]`);
  for (const [name, value] of electrostaticRows(review.evidence.electrostatics)) lines.push(`${name}: ${value} [evidence.electrostatics]`);
  for (const [name, value] of jouleRows(review.evidence.jouleHeating)) lines.push(`${name}: ${value} [evidence.jouleHeating]`);
  for (const [name, value] of crackRows(review.evidence.crack)) lines.push(`${name}: ${value} [evidence.crack]`);
  for (const [name, value] of zoomRows(review.evidence.zoom)) lines.push(`${name}: ${value} [evidence.zoom]`);
  for (const [name, value] of particleContactRows(review.evidence.particleContact)) lines.push(`${name}: ${value} [evidence.particleContact]`);
  for (const [name, value] of restsOnRows(review.evidence.restsOn)) lines.push(`${name}: ${value} [evidence.restsOn]`);
  for (const [name, value] of energyRows(review.evidence.energy)) lines.push(`${name}: ${value} [evidence.energy]`);
  if (review.shaft) lines.push(`Beam theory: ${review.shaft.detail} [shaft]`);
  for (const line of review.uncertainty ?? []) lines.push(`Uncertainty: ${line} [uncertainty]`);
  if (review.prediction) {
    lines.push(`Prediction (${review.prediction.author}${review.prediction.writtenAfterResult ? ', written after the result' : ''}): ${review.prediction.detail} Reason: ${review.prediction.reason} [prediction]`);
  }
  if (review.assumptions && review.assumptions.length > 0) {
    lines.push(`Model assumptions (${review.assumptions.length}):`);
    for (const a of review.assumptions) {
      lines.push(`- ${a} [assumptions]`);
    }
  }
  if (review.sanityEstimates && review.sanityEstimates.length > 0) {
    lines.push(`Sanity estimates (${review.sanityEstimates.length}, labelled estimate):`);
    for (const est of review.sanityEstimates) {
      lines.push(`- ${est.title}: ${est.value.toPrecision(4)} ${est.unit}${est.ratio !== undefined ? ` (solved/estimate ratio ${est.ratio.toPrecision(3)})` : ''} [sanityEstimates]`);
    }
  }
  if (review.evidence.findings.length > 0) {
    lines.push(`Recorded caveats (${review.evidence.findings.length}):`);
    for (const f of review.evidence.findings) {
      lines.push(`- [${f.severity}] ${f.message} [evidence.findings]`);
    }
  }
  return lines.join('\n');
}

