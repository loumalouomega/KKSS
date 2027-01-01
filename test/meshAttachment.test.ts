import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { WorkflowService } from '../app/main/services/workflows/service';
import { fileRevision, reference } from '../app/main/services/workflows/project';
import type { Json, Study, Task } from '../app/main/services/workflows/contracts';

const folders: string[] = [];
afterEach(async () => { for (const dir of folders.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });

/** A study whose queue holds two finished meshings, coarse then fine. */
async function twoMeshings() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'attach-'));
  folders.push(root);
  const geometry = path.join(root, 'beam.step');
  await fs.writeFile(geometry, 'geometry');
  const service = new WorkflowService({ root: () => root, activeMesh: () => undefined,
    runtime: { discover: async () => ({ command: 'uvx', args: [] }) }, environment: () => ({ python: 'python', env: {} }),
    open: async () => undefined, changed: () => undefined });
  const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find(t => t.name === `app__${name}`)!.invoke(args);
  const study = await invoke('study_create', { name: 'Beam', source: geometry }) as Study;
  const finish = async (runId: string): Promise<string> => {
    const mesh = path.join(root, '.kkss', 'runs', runId, 'input', 'beam.mdpa'), handoff = path.join(root, '.kkss', 'runs', runId, 'handoff.json');
    await fs.mkdir(path.dirname(mesh), { recursive: true });
    await fs.writeFile(mesh, `// ${runId}\nBegin Nodes\nEnd Nodes\n`);
    const revision = await fileRevision(mesh);
    await fs.writeFile(handoff, JSON.stringify({ version: 1, exportId: runId, source: study.source, replayRevision: '', units: { length: 'mm', scale: 1 }, options: study.meshing,
      engine: 'gmsh', engineVersion: '4', engineVersionSource: 'test', artifacts: [], groups: [], boundaryCoverage: { state: 'unavailable', reason: 'Not measured.' }, findings: [] }));
    const task: Task = { id: `mesh-${runId}`, studyId: study.id, runId, kind: 'mesh', dependencies: [], state: 'succeeded',
      args: { source: study.source as unknown as Json, sourceRevision: study.source.revision, options: study.meshing, output: `.kkss/runs/${runId}/input/beam.mdpa`, handoff: `.kkss/runs/${runId}/handoff.json` },
      inputRevision: '', requiredArtifacts: [],
      receipt: { version: 1, requestId: `mesh-${runId}`, ownerId: study.id, state: 'succeeded', artifacts: [{ role: 'mesh', ownerId: runId, reference: reference(root, mesh, revision) }] } };
    await service.store().update(p => { p.queue.tasks.push(task); });
    return revision;
  };
  const persist = () => (service as unknown as { persistTerminalQueueRuns(): Promise<void> }).persistTerminalQueueRuns();
  const attached = async () => (await service.store().read())!.studies[0]!.mesh?.revision;
  return { root, service, invoke, study, finish, persist, attached };
}

describe('meshes the queue attaches to a study', () => {
  it('keeps the newest mesh however often the queue is checked', async () => {
    const { finish, persist, attached } = await twoMeshings();
    await finish('coarse');
    await persist();
    const fine = await finish('fine');
    for (let i = 0; i < 4; i++) { await persist(); expect(await attached()).toBe(fine); }
  });

  it('leaves a mesh attached by hand in place', async () => {
    const { root, invoke, study, finish, persist, attached } = await twoMeshings();
    await finish('coarse');
    await persist();
    const own = path.join(root, 'own.mdpa');
    await fs.writeFile(own, 'Begin Nodes\n1 0 0 0\nEnd Nodes\n');
    await invoke('study_attach_mesh', { studyId: study.id, meshPath: own });
    await persist();
    expect(await attached()).toBe(await fileRevision(own));
  });

  it('does not attach the mesh of a run an older project already recorded', async () => {
    const { service, finish, persist, attached } = await twoMeshings();
    await finish('coarse');
    await service.store().update(p => { p.studies[0]!.runs.push({ id: 'coarse', studyId: p.studies[0]!.id, sourceRevision: '', meshRevision: '', settings: null, directory: '.kkss/runs/coarse', state: 'succeeded', artifacts: [] }); });
    await persist();
    expect(await attached()).toBeUndefined();
  });

  it('records a finished run once when two checks of the queue overlap', async () => {
    const { service, study, persist } = await twoMeshings();
    await service.store().update(p => { p.queue.tasks.push({ id: 'solve', studyId: study.id, runId: 'run', kind: 'solve', dependencies: [], state: 'succeeded', args: {}, inputRevision: '', requiredArtifacts: [],
      receipt: { version: 1, requestId: 'solve', ownerId: study.id, state: 'succeeded', artifacts: [] } }); });
    await Promise.all([persist(), persist(), persist()]);
    expect((await service.store().read())!.studies[0]!.runs.map(r => r.id)).toEqual(['run']);
  });
});
