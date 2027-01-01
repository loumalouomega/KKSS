// Charges, capacitances and the largest field of an electrostatic run, as the
// run recorded them. The file and its meaning belong to Problemtypes.
import { siValue, type ElectrostaticResults } from '../../../../mesh-host/src/problemtype/electrostatics';
import type { Finding, Json, Run } from './contracts';

/** Name and value of everything the run recorded, for the review text and its export. */
export function electrostaticRows(results?: ElectrostaticResults): [string, string][] {
  if (results?.status !== 'ok') return [];
  const per = results.perDepth ? '/m' : '';
  return [
    ...results.capacitances.map((c): [string, string] => [`Capacitance between ${c.between.join(' and ')}`, siValue(c.value, `F${per}`)]),
    ...results.electrodes.map((e): [string, string] => [`Charge on ${e.name} at ${siValue(e.voltage, 'V')}`, siValue(e.charge, `C${per}`)]),
    ['Stored energy', siValue(results.energy, `J${per}`)],
    ...(results.maxField ? [['Largest electric field', `${siValue(results.maxField.value, 'V/m')} at (${results.maxField.at.map(x => Number(x.toPrecision(4))).join(', ')})`] as [string, string]] : []),
  ];
}

export function electrostaticFindings(run: Pick<Run, 'settings' | 'state'>, results?: ElectrostaticResults): Finding[] {
  const id = (run.settings as { problemtypeId?: Json } | null)?.problemtypeId;
  if (run.state !== 'succeeded' || id !== 'electrostatics' || results?.status === 'ok') return [];
  return [{ severity: 'unavailable', message: `No electric field was found: ${results?.reason ?? 'the run recorded no charges.'}`, target: 'results' }];
}
