// Fails the documentation build when a verification claim lost its evidence.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brokenClaims } from './tutorials/evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const problems = brokenClaims(path.join(root, 'doc/public/examples/tutorials'));
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
