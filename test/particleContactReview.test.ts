import { describe, expect, it } from 'vitest';
import { parseParticleContact } from '../mesh-host/src/problemtype/particleStructure';
import { buildEvidence, makeReview, reviewHtml, summarizeRunReview } from '../app/main/services/workflows/review';
import { recordedResultRole } from '../app/main/services/workflows/stability';
import type { Run, Study } from '../app/main/services/workflows/contracts';

const run = (over: Partial<Run> = {}): Run => ({
  id: 'run-1', studyId: 'study-1', sourceRevision: '', meshRevision: '', directory: '', state: 'succeeded', artifacts: [],
  settings: { problemtypeId: 'demStructure', values: {} }, ...over,
});
const recorded = (over: object = {}) => parseParticleContact(JSON.stringify({
  version: 1, status: 'ok', reason: null, time: 0.008, particles: 1, impulse: [0, 0, -9.948], several_faces: 0,
  max_force: { value: 10740.8, time: 0.00066 }, max_displacement: { value: 0.00240389, time: 0.00584, at: [0.5, 0.5, 0] }, ...over,
}));
const study = { id: 'study-1', name: 'Plate', source: { kind: 'project', path: 'p.mdpa', revision: '' }, runs: [] } as unknown as Study;
const messages = (r: Run, particleContact?: ReturnType<typeof recorded>) => buildEvidence(r, undefined, undefined, [], 0, { particleContact }).findings.map(f => f.message);

describe('particles on a structure in a run review', () => {
  it('shows force, movement and impulse in the text and the export', () => {
    const review = makeReview(1, study, run(), undefined, undefined, [], 0, { particleContact: recorded() });
    const text = summarizeRunReview(review);
    for (const line of [
      'Largest contact force: 10.74 kN after 660 µs', 'Largest movement of the contact surface: 2.404 mm after 5.84 ms, at (0.5, 0.5, 0)', 'Impulse on the structure: 9.948 N·s (0, 0, -9.948)',
    ]) expect(text).toContain(line);
    expect(reviewHtml(review)).toContain('10.74 kN');
    expect(messages(run(), recorded()).some(m => /contact/.test(m))).toBe(false);
  });
  it('warns about forces counted several times and about a miss', () => {
    expect(messages(run(), recorded({ several_faces: 0.692 })).some(m => m.includes('too high: in 69 % of the contacts'))).toBe(true);
    expect(messages(run(), recorded({ max_force: { value: 0, time: 0 } })).some(m => m.startsWith('No particle touched the structure'))).toBe(true);
  });
  it('gives the reason of a run whose particle got through, and no values', () => {
    const lost = recorded({ status: 'failed', reason: 'A particle went through the contact surface Plate.' });
    expect(messages(run({ state: 'failed' }), lost)).toContain('No contact result: A particle went through the contact surface Plate.');
    expect(summarizeRunReview(makeReview(1, study, run({ state: 'failed' }), undefined, undefined, [], 0, { particleContact: lost }))).not.toContain('Largest contact force');
    expect(messages(run())).toContain('No contact result: the run recorded no contact.');
  });
  it('collects the file with the run', () => expect(recordedResultRole('kkss-particle-contact-v1.json')).toBe('particleContact'));
});
