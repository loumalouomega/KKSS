// Opt-in live acceptance for the offline verification bundle: three solved
// meshes, packaged, unpacked and checked file by file.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { liveProject, type Planned } from './helpers/liveProject';

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 offline verification bundle', () => {
  it('packs a three-mesh study that checks out offline, and refuses a changed result', async () => {
    const { root, invoke, solve, measure, studyOf, cantilever, close } = await liveProject('bundle');
    try {
      const { study, runId } = await cantilever({ conditionId: 'surfacePressure', values: { value: 100_000 } }, 0.7);
      for (const size of [0.55, 0.45]) {
        await invoke('study_set_settings', { studyId: study.id, meshing: { dimension: 3, sizeMin: size, sizeMax: size } });
        await solve(await invoke('queue_plan_preview', { studyId: study.id, reuseMesh: false }) as Planned);
      }
      const runs = (await studyOf(study.id)).runs;
      expect(runs).toHaveLength(3);
      for (const run of runs) await measure(study.id, run.id);
      const outputPath = path.join(root, 'bundle.zip');
      const chosen = runs.map(r => ({ studyId: study.id, runId: r.id }));
      await invoke('run_verification_bundle', { runs: chosen, outputPath, apply: true });

      const files = unzipSync(new Uint8Array(await fs.readFile(outputPath)));
      const manifest = JSON.parse(strFromU8(files['manifest.json']!)) as { files: { path: string; sha256: string; role: string }[] };
      for (const f of manifest.files) expect(createHash('sha256').update(files[f.path]!).digest('hex'), f.path).toBe(f.sha256);
      expect(Object.keys(files).filter(n => n !== 'manifest.json' && n !== 'README.txt').sort()).toEqual(manifest.files.map(f => f.path).sort());
      const names = Object.keys(files).map(n => n.split('/').slice(1).join('/'));
      console.info([...new Set(names.map(n => n.replace(/\d+(?=\.vtk)/, 'N')))].sort().join('\n'));
      for (const [name, data] of Object.entries(files)) {
        if (!name.endsWith('.html')) continue;
        const html = strFromU8(data);
        expect(html).not.toContain(root);
        expect(html).not.toMatch(/(src|href)=["']https?:/i);
      }
      // A colleague has what the solve was made from.
      for (const needed of ['ProjectParameters.json', 'StructuralMaterials.json', 'MainKratos.py', 'cantilever.mdpa']) {
        expect(names.filter(n => n.endsWith(needed)), needed).not.toHaveLength(0);
      }

      const changed = runs[0]!.artifacts.find(a => a.role === 'result')!;
      await fs.appendFile(path.resolve(root, changed.reference.path), '\n');
      await expect(invoke('run_verification_bundle', { runs: chosen, outputPath: path.join(root, 'again.zip'), apply: true })).rejects.toThrow(/has changed/);
      expect(runId).toBeTruthy();
    } finally {
      await close();
    }
  }, 900_000);
});
