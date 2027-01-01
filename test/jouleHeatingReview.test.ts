import { describe, expect, it } from 'vitest';
import { parseJoule } from '../mesh-host/src/problemtype/jouleHeating';
import { buildEvidence, makeReview, reviewHtml, summarizeRunReview } from '../app/main/services/workflows/review';
import { recordedResultRole } from '../app/main/services/workflows/stability';
import type { Run, Study } from '../app/main/services/workflows/contracts';

const run = (over: Partial<Run> = {}): Run => ({
  id: 'run-1', studyId: 'study-1', sourceRevision: '', meshRevision: '', directory: '', state: 'succeeded', artifacts: [],
  settings: { problemtypeId: 'jouleHeating', values: { problem: {} } }, ...over,
});
const recorded = (over: object = {}): string => JSON.stringify({
  version: 1, status: 'ok', per_depth: false, time: 50, power: 2.9638, energy: 148.19,
  terminals: [{ name: 'Bottom', voltage: 0, current: -30 }, { name: 'Top', voltage: 0.098793, current: 30 }],
  max_current_density: { value: 2387324, at: [0, 0, 0.001] }, max_temperature: { value: 351.0927, at: [0, 0, 0.03], time: 50 }, ...over,
});
const study = { id: 'study-1', name: 'Wire', source: { kind: 'project', path: 'w.mdpa', revision: '' }, runs: [] } as unknown as Study;
const messages = (r: Run, text?: string) => buildEvidence(r, undefined, undefined, [], 0, { jouleHeating: text ? parseJoule(text) : undefined }).findings.map(f => f.message);

describe('resistive heating in a run review', () => {
  it('shows resistance, currents, heat and the highest temperature in the text and the export', () => {
    const review = makeReview(1, study, run(), undefined, undefined, [], 0, { jouleHeating: parseJoule(recorded()) });
    const text = summarizeRunReview(review);
    for (const line of [
      'Resistance at 50 s: 3.293 mΩ', 'Current into Top at 50 s: 30 A, voltage 98.79 mV', 'Heat from the current at 50 s: 2.964 W',
      'Heat since the start: 148.2 J', 'Largest current density at 50 s: 2.387 MA/m² at (0, 0, 0.001)', 'Highest temperature: 351.093 K at (0, 0, 0.03) after 50 s',
    ]) expect(text).toContain(line);
    expect(reviewHtml(review)).toContain('351.093 K');
    expect(messages(run(), recorded()).some(m => m.includes('resistive heating'))).toBe(false);
  });
  it('gives no time for a steady case and values per metre in the plane', () => {
    const steady = parseJoule(recorded({ time: undefined, energy: undefined, per_depth: true, max_temperature: { value: 304.53, at: [0, 0, 0] } }));
    const text = summarizeRunReview(makeReview(1, study, run(), undefined, undefined, [], 0, { jouleHeating: steady }));
    expect(text).toContain('Heat from the current: 2.964 W/m');
    expect(text).toContain('Highest temperature: 304.53 K at (0, 0, 0) [');
  });
  it('gives the reason a run stopped for, also when the run failed', () => {
    const refused = recorded({ status: 'no_result', reason: 'The terminal "Top" does not touch a conducting body.' });
    expect(messages(run({ state: 'failed' }), refused)).toContain('No resistive heating was computed: The terminal "Top" does not touch a conducting body.');
    expect(messages(run())).toContain('No resistive heating was computed: the run recorded no currents.');
    expect(messages(run({ state: 'failed' })).some(m => m.includes('resistive heating'))).toBe(false);
  });
  it('collects the file with the run', () => expect(recordedResultRole('kkss-joule-v1.json')).toBe('jouleHeating'));
});
