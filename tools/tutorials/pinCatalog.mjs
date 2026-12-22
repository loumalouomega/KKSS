// Run after examples:export --check, with a reviewed KKSS-Examples checkout.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const cwd = process.argv[2] ?? '../KKSS-Examples';
const git = (...args) => execFileSync('git', args, { cwd });
const revision = git('rev-parse', 'HEAD').toString().trim();
const index = git('show', 'HEAD:tutorials-v1.json');
const { version, cases } = JSON.parse(index);
if (version !== 1 || !cases.length) throw Error('Expected the v1 tutorial catalog');
const pin = {
  revision, bytes: index.length, sha256: createHash('sha256').update(index).digest('hex'),
  cantilever: JSON.parse(git('show', 'HEAD:examples/structural/verification.json')).checks,
  cases: cases.map(({ id, title, family, bytes }) => ({ id, title, family, bytes })),
};
writeFileSync(new URL('../../app/main/services/tutorialCatalog.json', import.meta.url), JSON.stringify(pin, null, 2) + '\n');
