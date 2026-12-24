// Opt-in: the published Mok FSI case with one input changed and with one wrong,
// solved from its downloadable archive (two 25 s coupled runs, about 15 minutes).
import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { unzipSync } from 'fflate';

const run = promisify(execFile);
const repository = path.join(__dirname, '..');

describe.skipIf(process.env.KKSS_RUN_TIER4_ACCEPTANCE !== '1')('Tier 4 changed and wrong fluid-structure cases', () => {
  it('passes with the viscosity doubled, and fails with the fluid density in t/m3', async () => {
    const python = process.env.KKSS_TIER4_PYTHON!;
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kkss-mok-'));
    const archive = unzipSync(await fs.readFile(path.join(repository, 'doc/public/examples/tutorials/fsi.zip')));
    const solve = async (name: string, from: string, to: string) => {
      const directory = path.join(root, name);
      for (const [member, bytes] of Object.entries(archive)) {
        const relative = member.replace(/^fsi\//, '');
        if (!relative || member.endsWith('/') || relative === 'kkss-convergence-v2.jsonl') continue;
        await fs.mkdir(path.dirname(path.join(directory, relative)), { recursive: true });
        await fs.writeFile(path.join(directory, relative), bytes);
      }
      const materials = path.join(directory, 'FluidMaterials.json');
      const text = await fs.readFile(materials, 'utf8');
      expect(text).toContain(from);
      await fs.writeFile(materials, text.replace(from, to));
      await run(python, ['MainKratos.py'], { cwd: directory, env: { ...process.env, OMP_NUM_THREADS: '2' }, maxBuffer: 256 * 1024 * 1024 });
      return run(python, [path.join(repository, 'tools/tutorials/verify.py'), 'fsi', directory], { maxBuffer: 1024 * 1024 });
    };
    try {
      const [changed, wrong] = await Promise.allSettled([
        solve('changed', '"DYNAMIC_VISCOSITY": 0.145', '"DYNAMIC_VISCOSITY": 0.29'),
        solve('wrong', '"DENSITY": 956.0', '"DENSITY": 0.956'),
      ]);
      expect(changed.status, String((changed as PromiseRejectedResult).reason)).toBe('fulfilled');
      const { checks } = JSON.parse((changed as PromiseFulfilledResult<{ stdout: string }>).value.stdout);
      console.info('changed tip', checks.tip_ux_peak_m, checks.tip_ux_final_m);
      expect(checks.coupling_nonconverged_steps).toBe(0);
      // The wrong run solves, and its converged steps say nothing about it: the tip check does.
      expect(wrong.status).toBe('rejected');
      expect(String((wrong as PromiseRejectedResult).reason)).toContain('tip_ux_peak_m_minimum');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  }, 3_600_000);
});
