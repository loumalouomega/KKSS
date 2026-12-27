// Check the pinned gallery offline through the app downloader and staged Mesh server.
// Use disposable copies so case generation never writes into KKSS-Examples.
import { build } from 'esbuild';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, servers } from './mcp.mjs';

const checkout = path.resolve(process.argv[2] ?? '../KKSS-Examples');
const temp = await mkdtemp(path.join(tmpdir(), 'kkss-gallery-'));
let server;
try {
  const outfile = path.join(temp, 'download.mjs');
  await build({
    entryPoints: [path.join(root, 'app/main/services/tutorialDownload.ts')],
    bundle: true, platform: 'node', format: 'esm', outfile,
  });
  const { tutorials, downloadTutorial } = await import(pathToFileURL(outfile));
  const pin = JSON.parse(await readFile(path.join(root, 'app/main/services/tutorialCatalog.json'), 'utf8'));
  const base = 'https://raw.githubusercontent.com/loumalouomega/KKSS-Examples/' + pin.revision + '/';
  async function local(url) {
    if (!url.startsWith(base)) throw Error('Unexpected gallery URL ' + url);
    return new Response(await readFile(path.join(checkout, url.slice(base.length))));
  }
  if (!tutorials.length) throw Error('Empty gallery');
  server = await servers();
  let passed = 0;
  for (const { id } of tutorials) {
    try {
      const { mesh: meshPath, target } = await downloadTutorial(id, temp, local);
      // Only scan the verified case's own definitions. Never scan the parent
      // or load a neighbouring project's problemtype with the same name.
      const args = { meshPath, workspaceDirs: [path.join(target, '.kratos/problemtypes')] };
      const result = await server.call('mesh__case_validate', args);
      if (!result.ok) throw Error('Preflight refused: ' + JSON.stringify(result.issues));
      await server.call('mesh__case_generate', args);
      passed++;
      console.log('Generated', id);
    } catch (e) {
      console.error('FAILED', id, e.message);
      process.exitCode = 1;
    }
  }
  console.log('Validated and generated ' + passed + '/' + tutorials.length + ' cases');
} finally {
  try { await server?.close(); }
  finally { await rm(temp, { recursive: true, force: true }); }
}
