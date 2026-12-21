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
