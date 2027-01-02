// Buckling load factors and the frequencies of a loaded part, as a finished run
// recorded them. The files and their meaning belong to Problemtypes.
import {
  BUCKLING_RESULTS, hasEigenPreload, isBuckling, parseBucklingResults, parseLoadedFrequencies, PRELOAD_RESULTS,
  type BucklingResults, type LoadedFrequencies,
} from '../../../../mesh-host/src/problemtype/stability';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileRevision, resolveReference } from './project';
import { ELECTROSTATICS_RESULTS, parseElectrostatics, type ElectrostaticResults } from '../../../../mesh-host/src/problemtype/electrostatics';
import { JOULE_RESULTS, parseJoule, type JouleResults } from '../../../../mesh-host/src/problemtype/jouleHeating';
import { EARTHQUAKE_RESULTS, parseEarthquake, type EarthquakeResults } from '../../../../mesh-host/src/problemtype/earthquake';
import { ENERGY_RESULTS, parseEnergy, type EnergyBalance } from '../../../../mesh-host/src/problemtype/energyBalance';
import { RESTS_ON_RESULTS, parseRestsOn, type RestsOnResults } from '../../../../mesh-host/src/problemtype/restsOn';
import { PARTICLE_CONTACT_RESULTS, parseParticleContact, type ParticleContactResults } from '../../../../mesh-host/src/problemtype/particleStructure';
import type { Finding, Json, Run } from './contracts';

export interface StabilityResults { buckling?: BucklingResults; loadedFrequencies?: LoadedFrequencies }

/** What a run can record beside its result frames. */
export interface RecordedResults { stability?: StabilityResults; earthquake?: EarthquakeResults; electrostatics?: ElectrostaticResults; jouleHeating?: JouleResults; restsOn?: RestsOnResults; energy?: EnergyBalance; particleContact?: ParticleContactResults }

const ROLES: Readonly<Record<string, keyof RecordedResults>> = {
  [EARTHQUAKE_RESULTS]: 'earthquake', [BUCKLING_RESULTS]: 'stability', [PRELOAD_RESULTS]: 'stability', [ELECTROSTATICS_RESULTS]: 'electrostatics', [JOULE_RESULTS]: 'jouleHeating',
  [RESTS_ON_RESULTS]: 'restsOn', [ENERGY_RESULTS]: 'energy', [PARTICLE_CONTACT_RESULTS]: 'particleContact',
};
export const RECORDED_RESULTS: readonly string[] = Object.keys(ROLES);
export const recordedResultRole = (name: string): string | undefined => ROLES[name];

export function parseStability(name: string, text: string): StabilityResults {
  const buckling = name === BUCKLING_RESULTS ? parseBucklingResults(text) : undefined;
  const loadedFrequencies = name === PRELOAD_RESULTS ? parseLoadedFrequencies(text) : undefined;
  return { ...(buckling ? { buckling } : {}), ...(loadedFrequencies ? { loadedFrequencies } : {}) };
}

/** Reads a run's own files; one that changed since the run or went missing is left out. */
export async function readRecordedResults(root: string, run: Run): Promise<RecordedResults> {
  const results: RecordedResults = {};
  for (const artifact of run.artifacts.filter(a => Object.values(ROLES).includes(a.role as keyof RecordedResults) && a.ownerId === run.id)) {
    try {
      const file = resolveReference(root, artifact.reference);
      if (await fileRevision(file) !== artifact.reference.revision) continue;
      const text = await fs.readFile(file, 'utf8');
      if (artifact.role === 'electrostatics') results.electrostatics = parseElectrostatics(text);
      else if (artifact.role === 'earthquake') results.earthquake = parseEarthquake(text);
      else if (artifact.role === 'jouleHeating') results.jouleHeating = parseJoule(text);
      else if (artifact.role === 'restsOn') results.restsOn = parseRestsOn(text);
      else if (artifact.role === 'energy') results.energy = parseEnergy(text);
      else if (artifact.role === 'particleContact') results.particleContact = parseParticleContact(text);
      else results.stability = { ...results.stability, ...parseStability(path.basename(file), text) };
    } catch { /* The review then says that the run recorded no result. */ }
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
