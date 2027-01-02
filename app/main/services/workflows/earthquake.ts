// The peak response of an earthquake run, as the run recorded it. The file and
// its meaning belong to Problemtypes.
import { EARTHQUAKE_MASS_SHARE, isEarthquake, type EarthquakeResults } from '../../../../mesh-host/src/problemtype/earthquake';
import { siValue } from '../../../../mesh-host/src/problemtype/electrostatics';
import type { Finding, Json, Run } from './contracts';

const percent = (share: number): string => `${Number((100 * share).toPrecision(3))} %`;

/** Name and value of everything the run recorded, for the review text and its export. */
export function earthquakeRows(results?: EarthquakeResults): [string, string][] {
  if (results?.status !== 'ok') return [];
  const { axes, directions, modes } = results;
  const shares = (values: readonly number[]): string => axes.map((a, i) => `${a.toUpperCase()} ${percent(values[i])}`).join(', ');
  return [
    ...axes.map((a, i): [string, string] => [`Peak along ${a.toUpperCase()}`, `${siValue(results.groundForce[i], 'N')} on the ground, moves by up to ${siValue(results.displacement[i].value, 'm')} at node ${results.displacement[i].node}`]),
    ...directions.map((d): [string, string] => [`Shaking along ${d.axis.toUpperCase()}`, `${percent(d.share)} of the mass in ${modes.length} modes${d.complete ? '' : ', incomplete'}`]),
    ...modes.map((m, i): [string, string] => [`Mode ${i + 1}`, `${Number(m.period.toPrecision(4))} s, ${Number(m.frequency.toPrecision(4))} Hz. Mass: ${shares(m.share)}`]),
    ['What the peaks mean', results.scope],
  ];
}

/** What is missing from the answer, or from a run that should have written one. */
export function earthquakeFindings(run: Pick<Run, 'settings' | 'state'>, results?: EarthquakeResults): Finding[] {
  const settings = run.settings as { problemtypeId?: unknown; values?: { problem?: Record<string, Json> } } | null;
  const id = typeof settings?.problemtypeId === 'string' ? settings.problemtypeId : '';
  if (!isEarthquake(id, settings?.values?.problem)) return [];
  if (results?.status !== 'ok') {
    // A refused case ends as a failed run, and its reason is what the person needs.
    return run.state === 'succeeded' || results?.reason ? [{ severity: 'unavailable', message: `No earthquake response was found: ${results?.reason ?? 'the run recorded none.'}`, target: 'results' }] : [];
  }
  return [
    ...results.directions.filter(d => !d.complete).map((d): Finding => ({
      severity: 'warning', target: 'case',
      message: `The modes hold ${percent(d.share)} of the mass along ${d.axis.toUpperCase()} and need ${percent(EARTHQUAKE_MASS_SHARE)}, so the earthquake response is incomplete. Ask for more modes.`,
    })),
    ...(results.outsideTable.length ? [{
      severity: 'warning', target: 'case',
      message: `The spectrum table ends before the period of mode ${results.outsideTable.join(', ')}. The run used the last value of the table there.`,
    } as Finding] : []),
  ];
}
