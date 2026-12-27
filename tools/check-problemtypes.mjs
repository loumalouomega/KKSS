// Standalone extensions need independent gitlinks. KKSS must ship one revision.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['problemtypes', 'cad/problemtypes', 'mesh/problemtypes'];
for (const root of roots) {
  if (!existsSync(join(root, 'mesh-files.json'))) {
    throw Error('Missing ' + root + '. Run git submodule update --init --recursive');
  }
}
if (existsSync('.git')) {
  const pins = roots.map(root => execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {encoding:'utf8'}).trim());
  if (new Set(pins).size !== 1) throw Error('KKSS, CAD and Mesh need the same Problemtypes revision: ' + pins.join(', '));
} else {
  // Docker build contexts omit Git metadata.
  for (const file of ['declarations.json', 'mesh-files.json', 'cad/storage.js', 'cad/editor.js', 'cad/bindings.mjs']) {
    const [app, ...viewers] = roots.map(root => readFileSync(join(root, file)));
    if (!viewers.every(bytes => app.equals(bytes))) throw Error('Problemtypes sources disagree: ' + file);
  }
}
