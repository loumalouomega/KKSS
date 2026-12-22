import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** Refuse publication when a result's recorded input snapshot no longer matches. */
export async function changedVerificationInputs(directory, inputs = {}) {
  const changed = [];
  for (const [name, expected] of Object.entries(inputs)) {
    let actual;
    try {
      const target = path.resolve(directory, name);
      if (!target.startsWith(`${path.resolve(directory)}${path.sep}`)) {
        changed.push(`${name} (unsafe path)`);
        continue;
      }
      actual = sha256(await fs.readFile(target));
    } catch {
      changed.push(`${name} (missing)`);
      continue;
    }
    if (actual !== expected) changed.push(`${name} (revision changed)`);
  }
  return changed;
}

export const benchmarkChecks = {
  'end-loaded-three-mesh': ['end_deflection_relative_error', 'support_force_balance_relative', 'support_moment_balance_relative'],
  'heated-slab-three-mesh': ['heated_slab_peak_temperature_error_K', 'heated_slab_profile_error_K',
    'insulated_face_flux_relative', 'fixed_face_heat_balance_relative'],
};

export function passedChecks(report, keys) {
  return keys.every(key => {
    const row = report.checks?.[key];
    return row?.status === 'passed' && Number.isFinite(row.measured) && Number.isFinite(row.maximum) &&
      row.measured >= 0 && row.measured <= row.maximum;
  });
}

export function completeLevels(levels) {
  return levels.length === 3 && levels.every((row, i) =>
    row.verificationLevel === ['coarse', 'base', 'fine'][i] &&
    Number.isInteger(row.elements) && row.elements > (i ? levels[i - 1].elements : 0));
}
