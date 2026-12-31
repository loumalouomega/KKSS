// Contact force and movement of a structure hit by particles, as the run
// recorded them. The file and its meaning belong to Problemtypes.
import { SEVERAL_FACES_LIMIT, type ParticleContactResults } from '../../../../mesh-host/src/problemtype/particleStructure';
import { siValue } from '../../../../mesh-host/src/problemtype/electrostatics';
import type { Finding, Json, Run } from './contracts';

const after = (time: number): string => `after ${siValue(time, 's')}`;

/** Name and value of everything the run recorded, for the review text and its export. */
export function particleContactRows(results?: ParticleContactResults): [string, string][] {
  if (results?.status !== 'ok') return [];
  const { maxForce, maxDisplacement: moved, impulse } = results;
  const [size, ...parts] = [Math.hypot(...impulse), ...impulse].map(x => Number(x.toPrecision(4)));
  return [
    ['Particles at the end', String(results.particles)],
    ['Largest contact force', maxForce ? `${siValue(maxForce.value, 'N')} ${after(maxForce.time)}` : 'no particle touched the structure'],
    ...(maxForce && moved ? [['Largest movement of the contact surface', `${siValue(moved.value, 'm')} ${after(moved.time)}, at (${moved.at.map(x => Number(x.toPrecision(4))).join(', ')})`] as [string, string]] : []),
    ...(maxForce ? [['Impulse on the structure', `${size} N·s (${parts.join(', ')})`] as [string, string]] : []),
  ];
}

export function particleContactFindings(run: Pick<Run, 'settings' | 'state'>, results?: ParticleContactResults): Finding[] {
  const id = (run.settings as { problemtypeId?: Json } | null)?.problemtypeId;
  if (id !== 'demStructure') return [];
  // A particle that got through ends the run as failed; its reason is what the person needs.
  if (results?.status !== 'ok') {
    if (run.state !== 'succeeded' && !results?.reason) return [];
    return [{ severity: 'unavailable', message: `No contact result: ${results?.reason ?? 'the run recorded no contact.'}`, target: 'results' }];
  }
  if (!results.maxForce) return [{ severity: 'warning', message: 'No particle touched the structure. Check the initial velocity, gravity and the end time.', target: 'results' }];
  if (results.severalFaces > SEVERAL_FACES_LIMIT) {
    const share = Math.round(results.severalFaces * 100);
    return [{ severity: 'warning', message: `The contact forces are too high: in ${share} % of the contacts a particle pressed on several faces at once, and Kratos adds a full force for each. Aim beside the mesh nodes or use a finer mesh.`, target: 'results' }];
  }
  return [];
}
