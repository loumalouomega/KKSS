/**
 * Versioned study journals for roadmap item "Replay a study from its recorded steps".
 *
 * A journal is one JSON document that records everything needed to reproduce a
 * study's chain in another project: the geometry reference and revision, the
 * CAD sidecars beside the source (the `.edits.json` op list with its
 * `bakedThrough` watermark, plus Parts/planes/layers and the rest, verbatim),
 * the mesh reference when the study has one, the problemtype and case
 * settings, and the single-study plan shape (task kinds in order, run count,
 * mesh reuse). Every path is project-relative; replay resolves it against the
 * *target* project and stops at the first step whose input differs.
 *
 * Pure and Electron-free: no `node:*`, no CAD imports (the edits sidecar is
 * carried as verbatim text and only structurally checked here — it must be a
 * JSON object with an `ops` array; the queue's CAD export replays it through
 * the same tail replay as any other open). Tests import this directly.
 */

import type { Json, Reference } from './contracts';
import { parseStudyParameters, type StudyParameter } from './studyParameters';

export interface JournalStudy {
  name: string;
  source: Reference;
  meshing: Json;
  /** The attached mesh, when the study has one; absent means the plan regenerates it. */
  mesh?: Reference | null;
  caseSettings: Json;
  problemtypeId: string;
  /** Named study parameters, carried so the replay resolves the same bindings. */
  parameters?: StudyParameter[];
}

export interface JournalPlanShape {
  /** Task kinds in order, e.g. `["mesh", "generate", "solve"]` or `["generate", "solve"]`. */
  kinds: string[];
  runCount: 1;
  reuseMesh: boolean;
  /**
   * False for what v1 records but does not replay: a geometry-sweep row
   * (the study carries `geometry`) or a continued study (its case settings
   * carry `restart.from`). The `reason` names the step replay stops at.
   */
  replayable: boolean;
  reason?: string;
}

export interface StudyJournal {
  version: 1;
  kind: 'study-journal';
  createdAt: string;
  generator: string;
  /** The project the journal was exported from; replay into it is refused. */
  sourceProjectId: string;
  study: JournalStudy;
  /** Raw sidecar texts keyed by suffix (`.edits.json`, `.parts.json`, …). */
  sidecars: Record<string, string>;
  plan: JournalPlanShape;
}

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const HEX64 = /^[a-f0-9]{64}$/i;

function checkReference(value: unknown, what: string): Reference {
  if (!record(value) || (value.kind !== 'project' && value.kind !== 'external') ||
      typeof value.path !== 'string' || !value.path ||
      typeof value.revision !== 'string' || !HEX64.test(value.revision)) {
    throw new Error(`The journal's ${what} is not a reference with a path and a content revision.`);
  }
  if (value.kind === 'external' && !value.path.startsWith('/')) {
    throw new Error(`The journal's ${what} is an external reference without an absolute path.`);
  }
  return value as Reference;
}

export function buildStudyJournal(args: {
  createdAt?: string;
  generator?: string;
  sourceProjectId: string;
  study: JournalStudy;
  sidecars?: Record<string, string>;
  plan: JournalPlanShape;
}): StudyJournal {
  const { sourceProjectId, study, plan } = args;
  if (typeof sourceProjectId !== 'string' || !sourceProjectId) {
    throw new Error('A journal needs the id of the project it was exported from.');
  }
  const source = checkReference(study.source, 'geometry source');
  const mesh = study.mesh === undefined || study.mesh === null ? null : checkReference(study.mesh, 'attached mesh');
  if (typeof study.name !== 'string' || !study.name) throw new Error('A journal needs the study name.');
  if (typeof study.problemtypeId !== 'string' || !study.problemtypeId) {
    throw new Error('A journal needs the problemtype id of its case settings.');
  }
  const sidecars = args.sidecars ?? {};
  if (!record(sidecars)) throw new Error("A journal's sidecars must be an object of suffix to text.");
  for (const [suffix, text] of Object.entries(sidecars)) {
    if (!suffix.startsWith('.') || typeof text !== 'string') {
      throw new Error(`A journal sidecar must be a suffix (".edits.json") to text, not ${JSON.stringify(suffix)}.`);
    }
    if (text.length > 1_000_000) throw new Error(`A journal sidecar is larger than the 1 MB inline cap: ${suffix}.`);
  }
  if (!Array.isArray(plan.kinds) || !plan.kinds.length ||
      plan.kinds.some(k => k !== 'mesh' && k !== 'generate' && k !== 'solve')) {
    throw new Error('A journal plan shape lists task kinds in order (mesh, generate, solve).');
  }
  if (!plan.kinds.includes('generate') || !plan.kinds.includes('solve')) {
    throw new Error('A journal plan shape always ends in case generation and a solve.');
  }
  if (plan.runCount !== 1) throw new Error('A journal replays one study chain, so its run count is 1.');
  if (typeof plan.reuseMesh !== 'boolean') throw new Error('A journal plan shape says whether the mesh is reused.');
  if (typeof plan.replayable !== 'boolean') throw new Error('A journal plan shape says whether it replays.');
  if (!plan.replayable && typeof plan.reason !== 'string') {
    throw new Error('A journal plan that does not replay names the step replay stops at.');
  }
  const createdAt = args.createdAt ?? new Date().toISOString();
  if (typeof createdAt !== 'string' || !createdAt) throw new Error('A journal needs its creation time.');
  return {
    version: 1,
    kind: 'study-journal',
    createdAt,
    generator: args.generator ?? 'kkss',
    sourceProjectId,
    study: { name: study.name, source, meshing: study.meshing ?? null, mesh, caseSettings: study.caseSettings ?? null, problemtypeId: study.problemtypeId,
      ...(study.parameters?.length ? { parameters: parseStudyParameters(study.parameters) } : {}) },
    sidecars: { ...sidecars },
    plan: { kinds: [...plan.kinds], runCount: 1, reuseMesh: plan.reuseMesh, replayable: plan.replayable, ...(plan.replayable ? {} : { reason: plan.reason }) },
  };
}

/** Shape-checks an untrusted parsed-JSON journal; throws naming the problem. */
export function parseStudyJournal(raw: unknown): StudyJournal {
  if (!record(raw)) throw new Error('The study journal is not an object.');
  if (raw.version !== 1 || raw.kind !== 'study-journal') {
    throw new Error('The study journal is not a version-1 study journal.');
  }
  if (typeof raw.createdAt !== 'string' || !raw.createdAt) throw new Error("The study journal has no creation time.");
  if (typeof raw.generator !== 'string' || !raw.generator) throw new Error('The study journal names no generator.');
  if (typeof raw.sourceProjectId !== 'string' || !raw.sourceProjectId) {
    throw new Error('The study journal names no source project.');
  }
  if (!record(raw.study)) throw new Error("The study journal has no study.");
  if (!record(raw.plan)) throw new Error("The study journal has no plan shape.");
  const study = raw.study as Record<string, unknown>;
  const source = checkReference(study.source, 'geometry source');
  const mesh = study.mesh === undefined || study.mesh === null ? null : checkReference(study.mesh, 'attached mesh');
  if (typeof study.name !== 'string' || !study.name) throw new Error("The study journal's study has no name.");
  if (typeof study.problemtypeId !== 'string' || !study.problemtypeId) {
    throw new Error("The study journal's study names no problemtype.");
  }
  if (study.parameters !== undefined && !Array.isArray(study.parameters)) {
    throw new Error("The study journal's study parameters are not a list.");
  }
  return buildStudyJournal({
    createdAt: raw.createdAt,
    generator: raw.generator,
    sourceProjectId: raw.sourceProjectId,
    study: { name: study.name, source, meshing: (study.meshing ?? null) as Json, mesh, caseSettings: (study.caseSettings ?? null) as Json, problemtypeId: study.problemtypeId,
      ...(study.parameters !== undefined ? { parameters: study.parameters as StudyParameter[] } : {}) },
    sidecars: (record(raw.sidecars) ? raw.sidecars : {}) as Record<string, string>,
    plan: {
      kinds: (raw.plan as Record<string, unknown>).kinds as string[],
      runCount: (raw.plan as Record<string, unknown>).runCount as 1,
      reuseMesh: (raw.plan as Record<string, unknown>).reuseMesh as boolean,
      replayable: (raw.plan as Record<string, unknown>).replayable as boolean,
      reason: (raw.plan as Record<string, unknown>).reason as string | undefined,
    },
  });
}

/** The ordered replay steps, each validated before the next runs. */
export const JOURNAL_STEPS = ['journal', 'project', 'study', 'source', 'mesh', 'meshing', 'case', 'plan'] as const;
export type JournalStep = (typeof JOURNAL_STEPS)[number];

export interface JournalStepReport { step: JournalStep; ok: boolean; detail?: string; finding?: string }

/** The plan-kinds a single-study replay rebuilds, for the shape comparison. */
export function expectedPlanKinds(reuseMesh: boolean): string[] {
  return reuseMesh ? ['generate', 'solve'] : ['mesh', 'generate', 'solve'];
}
