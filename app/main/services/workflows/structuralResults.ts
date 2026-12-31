// What supports that only push still touch, and the energy balance of a dynamic
// run, as the run recorded them. The files and their meaning belong to Problemtypes.
import { ENERGY_DRIFT_LIMIT, energyDrift, percent, type EnergyBalance } from '../../../../mesh-host/src/problemtype/energyBalance';
import { siValue } from '../../../../mesh-host/src/problemtype/electrostatics';
import type { RestsOnResults } from '../../../../mesh-host/src/problemtype/restsOn';
import type { Finding } from './contracts';

/** The state of each floor at the last step. */
export const restsOnRows = (results?: RestsOnResults): [string, string][] =>
  (results?.steps.at(-1)?.supports ?? []).map(s => [`Rests on ${s.part}`, `${s.touching} of ${s.nodes} nodes touch, ${siValue(s.force, 'N')}`]);

export function energyRows(energy?: EnergyBalance): [string, string][] {
  if (!energy) return [];
  const top = (what: 'kinetic' | 'internal' | 'external' | 'damping'): string => siValue(Math.max(...energy.rows.map(r => Math.abs(r[what]))), 'J');
  const drift = energyDrift(energy);
  return [
    ['Largest kinetic energy', top('kinetic')], ['Largest stored energy', top('internal')], ['Largest work of the loads', top('external')],
    ...(energy.missing.some(m => m.startsWith('damping')) ? [] : [['Lost to damping', top('damping')] as [string, string]]),
    ...(drift === undefined ? [] : [['Change of the total energy', `up to ${percent(drift)} of the largest energy`] as [string, string]]),
  ];
}

export function structuralFindings({ restsOn, energy }: { restsOn?: RestsOnResults; energy?: EnergyBalance }): Finding[] {
  const findings: Finding[] = [];
  if (restsOn?.reason) findings.push({ severity: 'unavailable', message: `No result with supports that only push: ${restsOn.reason}`, target: 'results' });
  const lifted = restsOn?.steps.at(-1)?.supports.filter(s => s.touching === 0).map(s => s.part) ?? [];
  if (!restsOn?.reason && lifted.length > 0) findings.push({ severity: 'warning', message: `The part no longer touches the floor at ${lifted.join(', ')}.`, target: 'results' });
  if (!energy) return findings;
  const drift = energyDrift(energy);
  if (drift !== undefined && Math.abs(drift) > ENERGY_DRIFT_LIMIT) {
    findings.push({ severity: 'warning', message: `The total energy changes by up to ${percent(drift)} of the largest energy. The time step is too large for this movement: use a smaller one.`, target: 'results' });
  }
  if (energy.missing.length > 0) findings.push({ severity: 'unavailable', message: `No energy balance: ${energy.missing.join(', ')} could not be computed.`, target: 'results' });
  return findings;
}
