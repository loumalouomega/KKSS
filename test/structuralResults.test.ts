import { describe, expect, it } from 'vitest';
import { parseEnergy } from '../mesh-host/src/problemtype/energyBalance';
import { parseRestsOn } from '../mesh-host/src/problemtype/restsOn';
import { makeReview, reviewHtml, summarizeRunReview } from '../app/main/services/workflows/review';
import { recordedResultRole } from '../app/main/services/workflows/stability';
import type { Run, Study } from '../app/main/services/workflows/contracts';

const run: Run = {
  id: 'run-1', studyId: 'study-1', sourceRevision: '', meshRevision: '', directory: '', state: 'succeeded', artifacts: [],
  settings: { problemtypeId: 'structural', values: { problem: {} } },
};
const study = { id: 'study-1', name: 'Bench', source: { kind: 'project', path: 'b.mdpa', revision: '' }, runs: [] } as unknown as Study;
const rests = (last: number, reason?: string) => parseRestsOn(JSON.stringify({ steps: [{ time: 1, supports: [{ part: 'Foot', nodes: 4, touching: 3, force: 750 }, { part: 'Heel', nodes: 4, touching: last, force: last * 10 }] }], reason }));
const energy = (end: number, missing = '') => parseEnergy(`# missing: ${missing}\ntime,kinetic,internal,external,damping\n0,0,0,0,0\n1,${end},4,10,0\n`);
const review = (extras: object) => makeReview(1, study, run, undefined, undefined, [], 0, extras);
const messages = (extras: object) => review(extras).evidence.findings.map(f => f.message);

describe('supports that only push and the energy balance in a run review', () => {
  it('shows what still touches and warns about a face that has lifted', () => {
    expect(summarizeRunReview(review({ restsOn: rests(2) }))).toContain('Rests on Foot: 3 of 4 nodes touch, 750 N [evidence.restsOn]');
    expect(messages({ restsOn: rests(2) }).some(m => m.includes('no longer touches'))).toBe(false);
    expect(messages({ restsOn: rests(0) })).toContain('The part no longer touches the floor at Heel.');
    expect(messages({ restsOn: rests(0, 'it lifts off.') })).toContain('No result with supports that only push: it lifts off.');
  });
  it('shows the energies and warns about a drift', () => {
    expect(reviewHtml(review({ energy: energy(6) }))).toContain('Energy balance');
    expect(summarizeRunReview(review({ energy: energy(6) }))).toContain('Change of the total energy: up to 0% of the largest energy');
    expect(messages({ energy: energy(6) }).some(m => m.includes('energy'))).toBe(false);
    expect(messages({ energy: energy(8) }).some(m => m.includes('up to 20% of the largest energy'))).toBe(true);
  });
  it('claims no balance when something is missing', () => {
    const partial = { energy: energy(8, 'damping of beams and shells proportional to stiffness') };
    expect(messages(partial)).toContain('No energy balance: damping of beams and shells proportional to stiffness could not be computed.');
    expect(summarizeRunReview(review(partial))).not.toContain('Lost to damping');
  });
  it('collects both files with the run', () => {
    expect([recordedResultRole('kkss-rests-on-v1.json'), recordedResultRole('kkss-energy-v1.csv')]).toEqual(['restsOn', 'energy']);
  });
});
