import { describe, expect, it } from 'vitest';
import { parseEarthquake } from '../mesh-host/src/problemtype/earthquake';
import { deriveModelAssumptions } from '../app/main/services/workflows/assumptions';
import { buildEvidence, makeReview, reviewHtml, summarizeRunReview } from '../app/main/services/workflows/review';
import { recordedResultRole } from '../app/main/services/workflows/stability';
import type { Run, Study } from '../app/main/services/workflows/contracts';

const settings = { problemtypeId: 'structural', values: { problem: { solverType: 'response_spectrum' } } };
const run = (over: Partial<Run> = {}): Run => ({
  id: 'run-1', studyId: 'study-1', sourceRevision: '', meshRevision: '', directory: '', state: 'succeeded', artifacts: [], settings, ...over,
});
const recorded = (over: object = {}): string => JSON.stringify({
  version: 1, status: 'ok', axes: ['x', 'y'], mass: { total: [61000, 61000], moving: [60000, 60000] },
  modes: [
    { frequency: 2.1637, period: 0.46217, participation: [234.2, 0], mass: [54844, 0], share: [0.914, 0] },
    { frequency: 6.0626, period: 0.16495, participation: [67, 0], mass: [4494, 0], share: [0.0749, 0] },
  ],
  directions: [{ axis: 'x', share: 0.9889, complete: true, accelerations: [5, 5], groundForce: 275152 }],
  groundForce: [275152, 12], displacement: [{ node: 7, value: 0.04955 }, { node: 7, value: 1.2e-6 }], outsideTable: [], ...over,
});
const study = { id: 'study-1', name: 'Frame', source: { kind: 'project', path: 'f.mdpa', revision: '' }, runs: [] } as unknown as Study;
const messages = (r: Run, text?: string) => buildEvidence(r, undefined, undefined, [], 0, { earthquake: text ? parseEarthquake(text) : undefined }).findings.map(f => f.message);

describe('an earthquake response in a run review', () => {
  it('shows the peaks, the mass and every mode in the text and the export, with what they mean', () => {
    const review = makeReview(1, study, run(), undefined, undefined, [], 0, { earthquake: parseEarthquake(recorded()) });
    const text = summarizeRunReview(review);
    for (const line of [
      'Peak along X: 275.2 kN on the ground, moves by up to 49.55 mm at node 7', 'Shaking along X: 98.9 % of the mass in 2 modes',
      'Mode 1: 0.4622 s, 2.164 Hz. Mass: X 91.4 %, Y 0 %', 'they have no sign and do not act at the same time',
    ]) expect(text).toContain(line);
    expect(reviewHtml(review)).toContain('Earthquake response');
    expect(messages(run(), recorded()).some(m => /earthquake|spectrum/i.test(m))).toBe(false);
  });
  it('warns of missing mass and of modes beyond the table', () => {
    const few = recorded({ directions: [{ axis: 'x', share: 0.62, complete: false, accelerations: [5, 5], groundForce: 1 }], outsideTable: [1, 2] });
    expect(messages(run(), few)).toEqual(expect.arrayContaining([
      'The modes hold 62 % of the mass along X and need 90 %, so the earthquake response is incomplete. Ask for more modes.',
      'The spectrum table ends before the period of mode 1, 2. The run used the last value of the table there.',
    ]));
  });
  it('gives the reason a run stopped for, and asks nothing of other analyses', () => {
    const none = JSON.stringify({ version: 1, status: 'no_result', reason: 'the part can move freely' });
    expect(messages(run({ state: 'failed' }), none)).toContain('No earthquake response was found: the part can move freely');
    expect(messages(run())).toContain('No earthquake response was found: the run recorded none.');
    expect(messages(run({ settings: { problemtypeId: 'structural', values: { problem: { solverType: 'static' } } } })).some(m => /earthquake/i.test(m))).toBe(false);
  });
  it('collects the file with the run and states what the model leaves out', () => {
    expect(recordedResultRole('kkss-earthquake-v1.json')).toBe('earthquake');
    expect(deriveModelAssumptions(settings).join()).toMatch(/Earthquake peaks of a linear structure, without permanent loads/);
  });
});
