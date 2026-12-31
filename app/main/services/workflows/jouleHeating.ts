// Resistance, currents and heat of a run with resistive heating, as the run
// recorded them. The file and its meaning belong to Problemtypes.
import { jouleResistance, type JouleResults } from '../../../../mesh-host/src/problemtype/jouleHeating';
import { siValue } from '../../../../mesh-host/src/problemtype/electrostatics';
import type { Finding, Json, Run } from './contracts';

const place = (at: readonly number[]): string => `at (${at.map(x => Number(x.toPrecision(4))).join(', ')})`;
const seconds = (time: number): string => `${Number(time.toPrecision(6))} s`;

/** Name and value of everything the run recorded, for the review text and its export. */
export function jouleRows(results?: JouleResults): [string, string][] {
  if (results?.status !== 'ok') return [];
  const per = results.perDepth ? '/m' : '';
  const when = results.time === undefined ? '' : ` at ${seconds(results.time)}`;
  const resistance = jouleResistance(results);
  const { maxTemperature: hot, maxCurrentDensity: dense } = results;
  return [
    ...(resistance === undefined ? [] : [[`Resistance${when}`, siValue(resistance, results.perDepth ? 'Ω·m' : 'Ω')] as [string, string]]),
    ...results.terminals.map((t): [string, string] => [`Current into ${t.name}${when}`, `${siValue(t.current, `A${per}`)}, voltage ${siValue(t.voltage, 'V')}`]),
    [`Heat from the current${when}`, siValue(results.power, `W${per}`)],
    ...(results.energy === undefined ? [] : [['Heat since the start', siValue(results.energy, `J${per}`)] as [string, string]]),
    ...(dense ? [[`Largest current density${when}`, `${siValue(dense.value, 'A/m²')} ${place(dense.at)}`] as [string, string]] : []),
    ...(hot ? [['Highest temperature', `${Number(hot.value.toPrecision(6))} K ${place(hot.at)}${hot.time === undefined ? '' : ` after ${seconds(hot.time)}`}`] as [string, string]] : []),
  ];
}

export function jouleFindings(run: Pick<Run, 'settings' | 'state'>, results?: JouleResults): Finding[] {
  const id = (run.settings as { problemtypeId?: Json } | null)?.problemtypeId;
  // A refused case ends as a failed run, and its reason is what the person needs.
  if (id !== 'jouleHeating' || results?.status === 'ok' || (run.state !== 'succeeded' && !results?.reason)) return [];
  return [{ severity: 'unavailable', message: `No resistive heating was computed: ${results?.reason ?? 'the run recorded no currents.'}`, target: 'results' }];
}
