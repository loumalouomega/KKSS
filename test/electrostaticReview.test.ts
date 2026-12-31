import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseElectrostatics } from '../mesh-host/src/problemtype/electrostatics';
import { buildEvidence, makeReview, reviewHtml, summarizeRunReview } from '../app/main/services/workflows/review';
import { readRecordedResults } from '../app/main/services/workflows/stability';
import { fileRevision, reference } from '../app/main/services/workflows/project';
import type { Run, Study } from '../app/main/services/workflows/contracts';

const run = (over: Partial<Run> = {}): Run => ({
  id: 'run-1', studyId: 'study-1', sourceRevision: '', meshRevision: '', directory: '', state: 'succeeded', artifacts: [],
  settings: { problemtypeId: 'electrostatics', values: { problem: {} } }, ...over,
});
const recorded = (over: object = {}): string => JSON.stringify({
  version: 1, status: 'ok', per_depth: false, energy: 3.4e-12, free_charge: 0,
  electrodes: [{ name: 'Left', voltage: 0.5, charge: 6.8e-12 }, { name: 'Right', voltage: -0.5, charge: -6.8e-12 }],
  max_field: { value: 6.12, element: 3, at: [-0.2, 0, 0] },
  capacitances: [{ between: ['Left', 'Right'], value: 6.8e-12 }], ...over,
});
const study = { id: 'study-1', name: 'Spheres', source: { kind: 'project', path: 's.mdpa', revision: '' }, runs: [] } as unknown as Study;
const messages = (r: Run, text?: string) => buildEvidence(r, undefined, undefined, [], 0, { electrostatics: text ? parseElectrostatics(text) : undefined }).findings.map(f => f.message);

describe('electrostatic results in a run review', () => {
  it('shows charge, capacitance, energy and field in the text and the export', () => {
    const review = makeReview(1, study, run(), undefined, undefined, [], 0, { electrostatics: parseElectrostatics(recorded()) });
    const text = summarizeRunReview(review);
    for (const line of ['Capacitance between Left and Right: 6.8 pF', 'Charge on Right at -500 mV: -6.8 pC', 'Stored energy: 3.4 pJ', 'Largest electric field: 6.12 V/m at (-0.2, 0, 0)']) expect(text).toContain(line);
    expect(reviewHtml(review)).toContain('6.8 pF');
    expect(messages(run(), recorded()).some(m => m.includes('electric field'))).toBe(false);
  });
  it('gives plane results per metre of depth', () => {
    const review = makeReview(1, study, run(), undefined, undefined, [], 0, { electrostatics: parseElectrostatics(recorded({ per_depth: true })) });
    expect(summarizeRunReview(review)).toContain('6.8 pF/m');
  });
  it('says why there is no field, also when the run wrote nothing', () => {
    expect(messages(run(), recorded({ status: 'no_result', reason: 'The electrodes touch.' }))).toContain('No electric field was found: The electrodes touch.');
    expect(messages(run())).toContain('No electric field was found: the run recorded no charges.');
    expect(messages(run({ state: 'failed' })).some(m => m.includes('electric field'))).toBe(false);
  });
  it('reads the file only while it is the one the run recorded', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'electro-'));
    try {
      const file = path.join(root, 'kkss-electrostatics-v1.json');
      await fs.writeFile(file, recorded());
      const owned = run({ artifacts: [{ role: 'electrostatics', ownerId: 'run-1', reference: reference(root, file, await fileRevision(file)) }] });
      expect((await readRecordedResults(root, owned)).electrostatics?.capacitances[0]?.value).toBe(6.8e-12);
      await fs.writeFile(file, recorded({ energy: 1 }));
      expect(await readRecordedResults(root, owned)).toEqual({});
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});
