import { describe, expect, it } from 'vitest';
import { buildEvidence, makeReview, reviewHtml, summarizeRunReview } from '../app/main/services/workflows/review';
import { parseStability } from '../app/main/services/workflows/stability';
import { runShape } from '../app/main/services/workflows/runTime';
import type { Run, Study } from '../app/main/services/workflows/contracts';

const run = (problem: Record<string, string | boolean | number>, state: Run['state'] = 'succeeded'): Run => ({
  id: 'run-1', studyId: 'study-1', sourceRevision: '', meshRevision: '', directory: '', state, artifacts: [],
  settings: { problemtypeId: 'structural', values: { problem } },
});
const buckling = { solverType: 'buckling', startTime: 0, endTime: 1, timeStep: 0.1 };
const factors = (values: number[]) => parseStability('kkss-buckling-v1.json', JSON.stringify({ version: 1, status: 'ok', factors: values }));
const messages = (r: Run, results = {}) => buildEvidence(r, undefined, undefined, [], 0, { stability: results }).findings.map(f => f.message);

describe('buckling and loaded frequencies in a run review', () => {
  it('shows the factors with what they leave out, in the text and in the export', () => {
    const study = { id: 'study-1', name: 'Column', source: { kind: 'project', path: 'c.mdpa', revision: '' }, runs: [] } as unknown as Study;
    const review = makeReview(1, study, run(buckling), undefined, undefined, [], 0, { stability: factors([4.31789, 38.86]) });
    expect(summarizeRunReview(review)).toContain('Buckling load factors: 4.3179, 38.86. The factor multiplies every load of the case');
    expect(reviewHtml(review)).toContain('4.3179, 38.86');
    expect(review.evidence.findings.some(f => /buckl/i.test(f.message))).toBe(false);
  });
  it('warns when the part buckles before its loads are reached', () => {
    expect(messages(run(buckling), factors([0.8, 3]))).toContain('The part buckles at 0.8 times the loads of this case, before they are fully applied.');
  });
  it('says why there is no factor, also when the run wrote nothing', () => {
    const none = parseStability('kkss-buckling-v1.json', JSON.stringify({ version: 1, status: 'no_result', reason: 'The loads stretch the part.' }));
    expect(messages(run(buckling), none)).toContain('No buckling load was found: The loads stretch the part.');
    expect(messages(run(buckling))).toContain('No buckling load was found: the run recorded no load factors.');
    expect(messages(run(buckling, 'failed')).some(m => m.includes('buckling'))).toBe(false);
    expect(messages(run({ solverType: 'static' })).some(m => m.includes('buckling'))).toBe(false);
  });
  it('lists the frequencies with and without the loads, and reports them missing', () => {
    const modes = { solverType: 'eigen_value', eigenPreload: true };
    const found = parseStability('kkss-frequencies-v1.json', JSON.stringify({ version: 1, unloaded: [45.8], loaded: [55.2] }));
    expect(buildEvidence(run(modes), undefined, undefined, [], 0, { stability: found }).stability?.loadedFrequencies?.loaded).toEqual([55.2]);
    expect(messages(run(modes))).toContain('The run recorded no frequencies of the loaded part.');
    expect(messages(run({ solverType: 'eigen_value' }))).not.toContain('The run recorded no frequencies of the loaded part.');
  });
  it('counts one solve, whatever time settings the case still holds', () => {
    expect(runShape(run(buckling).settings)).toMatchObject({ analysis: 'buckling', steps: 1 });
  });
});
