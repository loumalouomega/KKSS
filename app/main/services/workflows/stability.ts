// Buckling load factors and the frequencies of a loaded part, as a finished run
// recorded them. The files and their meaning belong to Problemtypes.
import {
  BUCKLING_RESULTS, hasEigenPreload, isBuckling, parseBucklingResults, parseLoadedFrequencies, PRELOAD_RESULTS,
  type BucklingResults, type LoadedFrequencies,
} from '../../../../mesh-host/src/problemtype/stability';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileRevision, resolveReference } from './project';
import type { Finding, Json, Run } from './contracts';

export interface StabilityResults { buckling?: BucklingResults; loadedFrequencies?: LoadedFrequencies }

export const STABILITY_FILES: readonly string[] = [BUCKLING_RESULTS, PRELOAD_RESULTS];

export function parseStability(name: string, text: string): StabilityResults {
  const buckling = name === BUCKLING_RESULTS ? parseBucklingResults(text) : undefined;
  const loadedFrequencies = name === PRELOAD_RESULTS ? parseLoadedFrequencies(text) : undefined;
  return { ...(buckling ? { buckling } : {}), ...(loadedFrequencies ? { loadedFrequencies } : {}) };
}

/** Reads a run's own files; one that changed since the run or went missing is left out. */
export async function readStabilityArtifacts(root: string, run: Run): Promise<StabilityResults> {
  const results: StabilityResults = {};
  for (const artifact of run.artifacts.filter(a => a.role === 'stability' && a.ownerId === run.id)) {
    try {
      const file = resolveReference(root, artifact.reference);
      if (await fileRevision(file) === artifact.reference.revision) Object.assign(results, parseStability(path.basename(file), await fs.readFile(file, 'utf8')));
    } catch { /* The review then says that the run recorded no factors. */ }
  }
  return results;
}

const list = (values: readonly number[]): string => values.map(v => Number(v.toPrecision(5))).join(', ');

/** Name and value of everything the run recorded, for the review text and its export. */
export function stabilityRows({ buckling, loadedFrequencies }: StabilityResults): [string, string][] {
  return [
    ...(buckling?.status === 'ok' ? [['Buckling load factors', `${list(buckling.factors)}. ${buckling.scope}`] as [string, string]] : []),
    ...(loadedFrequencies ? [
      ['Frequencies without load (Hz)', list(loadedFrequencies.unloaded)] as [string, string],
      ['Frequencies under load (Hz)', list(loadedFrequencies.loaded)] as [string, string],
    ] : []),
  ];
}

/** What the results mean for the part, and what is missing from a run that should have written them. */
export function stabilityFindings(run: Pick<Run, 'settings' | 'state'>, results: StabilityResults = {}): Finding[] {
  if (run.state !== 'succeeded') return [];
  const settings = run.settings as { problemtypeId?: unknown; values?: { problem?: Record<string, Json> } } | null;
  const id = typeof settings?.problemtypeId === 'string' ? settings.problemtypeId : '';
  const problem = settings?.values?.problem ?? {};
  if (isBuckling(id, problem)) {
    const { buckling } = results;
    if (buckling?.status !== 'ok') {
      return [{ severity: 'unavailable', message: `No buckling load was found: ${buckling?.reason ?? 'the run recorded no load factors.'}`, target: 'results' }];
    }
    const lowest = Math.min(...buckling.factors);
    return lowest <= 1
      ? [{ severity: 'warning', message: `The part buckles at ${Number(lowest.toPrecision(3))} times the loads of this case, before they are fully applied.`, target: 'results' }]
      : [];
  }
  if (hasEigenPreload(id, problem) && !results.loadedFrequencies) {
    return [{ severity: 'unavailable', message: 'The run recorded no frequencies of the loaded part.', target: 'results' }];
  }
  return [];
}
