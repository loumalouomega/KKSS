// The same layout is required in a checkout and a Docker context without .git.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

for (const name of ['stage.mjs', 'host/package.json', 'integration.patch', 'mesh-files.json', 'declarations.json', 'cad/storage.js', 'cad/editor.js', 'cad/bindings.mjs']) {
  if (!existsSync(join('problemtypes', name))) {
    throw Error(`Missing problemtypes/${name}. Run git submodule update --init problemtypes`);
  }
}
for (const viewer of ['cad', 'mesh']) {
  const manifest = join(viewer, '.gitmodules');
  if (!existsSync(join(viewer, 'package.json'))) {
    throw Error(`Missing ${viewer}. Run git submodule update --init ${viewer}`);
  }
  if (existsSync(manifest) && /^\s*path\s*=\s*"?problemtypes\/?"?\s*$/im.test(readFileSync(manifest, 'utf8'))) {
    throw Error(`${viewer} must use the shared ../problemtypes checkout. Update the viewer submodule.`);
  }
}

// A clean checkout and a Docker source context must both be self-contained.
const meshPackage = readFileSync('mesh/package.json', 'utf8');
if (/problemtypes|flowgraph|pyodide/i.test(meshPackage)) {
  throw Error('Mesh must build standalone. Keep solver and graph dependencies in problemtypes/host.');
}
