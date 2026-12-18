import { resultCompanions } from '../../../../mesh/src/problemtype/outputDiscovery';
import { meshExtname, IN_FILE_TIMELINE_EXTENSIONS } from '../../../../mesh/src/parser/meshFormats';
import { fileRevision, fingerprint, resolveReference } from './project';
import type { ProjectStore } from './project';

import type { Run } from './contracts';
interface FrameDeps {
  frameTimes?(file: string): Promise<number[]>;
  openFrame?(file: string, frame: number, time: number): Promise<void>;
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Resolve a chart sample against persisted evidence, never against the
 * active tab or a client-supplied filesystem path. */
export async function openSample(store: ProjectStore, run: Run, sample: unknown, deps: FrameDeps) {
  if (!object(sample) || typeof sample.time !== 'number' || !Number.isFinite(sample.time)
    || typeof sample.path !== 'string' || typeof sample.revision !== 'string') throw new Error('Invalid saved sample.');
  const time = sample.time;
  const artifact = run.artifacts.find(a => a.role === 'result' && a.ownerId === run.id
    && a.reference.path === sample.path && a.reference.revision === sample.revision);
  if (!artifact || !run.evidence?.quantities.some(q => q.runId === run.id && Number.isFinite(q.value)
    && q.time === time && fingerprint(q.source) === fingerprint(artifact.reference))) {
    throw new Error('This sample no longer belongs to the reviewed result. Refresh the review.');
  }
  const file = resolveReference(store.root, artifact.reference);
  if (!IN_FILE_TIMELINE_EXTENSIONS.includes(meshExtname(file))) throw new Error('This result has no supported in-file timeline.');
  if (!deps.frameTimes || !deps.openFrame) throw new Error('Frame navigation requires the desktop viewer.');
  const verify = async () => {
    if (await fileRevision(file) !== artifact.reference.revision) throw new Error('The saved result has changed.');
    for (const companion of resultCompanions(file)) {
      const owned = run.artifacts.find(a => a.role === 'result-companion' && a.ownerId === run.id
        && resolveReference(store.root, a.reference) === companion);
      if (!owned || await fileRevision(companion) !== owned.reference.revision) throw new Error('Unverified result companion.');
    }
  };
  await verify();
  const times = await deps.frameTimes(file);
  if (times.length < 2 || !times.every(Number.isFinite)) throw new Error('No recorded timeline is available.');
  const frame = times.indexOf(time);
  if (frame < 0) {
    let before = -Infinity, after = Infinity;
    for (const t of times) {
      if (t < time && t > before) before = t;
      if (t > time && t < after) after = t;
    }
    throw new Error(`No frame at t=${time}. Neighboring frame times: ${[before, after].filter(Number.isFinite).join(', ')}.`);
  }
  if (times.lastIndexOf(time) !== frame) throw new Error(`Multiple frames at t=${time}. Select the frame in the viewer.`);
  await verify();
  await deps.openFrame(file, frame, time);
  return { opened: file, frame, time };
}
