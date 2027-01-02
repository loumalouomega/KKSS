// The same layout is required in a checkout and a Docker context without .git.
import { spawnSync } from 'node:child_process';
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

// CAD and Problemtypes each test against a commit of a sibling written in their
// own CI. An old one passes there and breaks here, so name it. This only warns:
// the repositories move one after another, and a Docker context has no index.
const pinned = (name) => spawnSync('git', ['ls-files', '-s', name], { encoding: 'utf8' }).stdout?.match(/^160000 ([0-9a-f]{40})/)?.[1];
for (const [name, file, pattern] of [
  ['problemtypes', 'cad/.github/actions/standalone-problemtypes/action.yml', /KKSS-Problemtypes\.git ([0-9a-f]{40})/],
  ['mesh', 'problemtypes/.github/workflows/ci.yml', /ref: ([0-9a-f]{40})\s+path: mesh/],
]) {
  const here = pinned(name);
  const there = existsSync(file) ? readFileSync(file, 'utf8').match(pattern)?.[1] : undefined;
  if (here && there && here !== there) {
    console.warn(`${process.env.GITHUB_ACTIONS ? '::warning::' : 'Warning: '}${file} tests ${name} at ${there.slice(0, 7)}, KKSS uses ${here.slice(0, 7)}`);
  }
}
