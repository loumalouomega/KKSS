/**
 * Compares a fresh generation of the tutorial cases with the published records:
 * `node tools/tutorials/reverify.mjs <generation-directory> [case ...] [--skip=case,case]`.
 * Fails, naming the case and check, when a record is missing, a check was dropped,
 * a value is outside its limit or a limit was loosened. It changes no published
 * file; the verification page built from the new values is written beside them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadReports, renderPage } from './verificationPage.mjs';

const bounded = (row) => typeof row === 'object' && row !== null && ('maximum' in row || 'minimum' in row);

/** What is wrong with a fresh record, against the published one for the same case. */
export function compareRecords(id, published, fresh) {
  if (!fresh) return [`${id}: missing verification.json`];
  const problems = [];
  for (const [name, was] of Object.entries(published.checks)) {
    const now = fresh.checks?.[name];
    if (now === undefined) { problems.push(`${id}: ${name} is no longer checked`); continue; }
    if (!bounded(was)) continue;
    if (!bounded(now)) { problems.push(`${id}: ${name} lost its limit`); continue; }
    for (const [key, sign] of [['maximum', 1], ['minimum', -1]]) {
      if (!(key in was)) continue;
      if (!(key in now) || sign * now[key] > sign * was[key]) problems.push(`${id}: ${name} limit loosened from ${key} ${was[key]} to ${now[key] ?? 'none'}`);
    }
    const value = now.measured;
    if (!Number.isFinite(value)) problems.push(`${id}: ${name} has no measured value`);
    else if (now.status === 'failed' || ('maximum' in now && value > now.maximum) || ('minimum' in now && value < now.minimum))
      problems.push(`${id}: ${name} measured ${value}, outside its limit`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const args = process.argv.slice(2);
  const [generation, ...selected] = args.filter(a => !a.startsWith('--'));
  const skipped = args.filter(a => a.startsWith('--skip=')).flatMap(a => a.slice('--skip='.length).split(','));
  if (!generation) throw Error('Usage: node tools/tutorials/reverify.mjs <generation-directory> [case ...] [--skip=case,case]');
  const published = path.join(root, 'doc/public/examples/tutorials');
  const read = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return undefined; } };
  const problems = [];
  let compared = 0;
  for (const id of fs.readdirSync(published).sort()) {
    const record = read(path.join(published, id, 'verification.json'));
    if (!record || skipped.includes(id) || (selected.length && !selected.includes(id))) continue;
    compared++;
    problems.push(...compareRecords(id, record, read(path.join(generation, id, 'verification.json'))));
  }
  for (const id of selected) if (!read(path.join(published, id, 'verification.json'))) problems.push(`${id}: there is no published record`);
  if (!selected.length && !skipped.length && !problems.length) {
    const page = fs.readFileSync(path.join(root, 'doc/guide/verification.md'), 'utf8');
    fs.writeFileSync(path.join(generation, 'verification.md'), renderPage(page, loadReports(generation)));
  }
  for (const line of problems) console.error(line);
  console.log(`${compared} published records compared, ${problems.length} problem(s).`);
  if (problems.length || !compared) process.exitCode = 1;
}
