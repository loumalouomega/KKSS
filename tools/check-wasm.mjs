import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';

const root = fileURLToPath(new URL('../', import.meta.url));

/** Check every runtime location, including the independent webview copies. */
export function checkWasm(out) {
  function check(source, ...destinations) {
    const expected = readFileSync(join(root, source));
    for (const destination of destinations) {
      const file = join(out, destination);
      const actual = readFileSync(file);
      assert(WebAssembly.validate(actual), `Invalid WASM core at ${file}`);
      assert(actual.equals(expected), `WASM core at ${file} differs from ${source}`);
    }
  }
  check('node_modules/kkss-common/common.wasm', 'kkss-common/common.wasm');
  check('app/main/services/workflows/kkss_core.wasm', 'kkss_core.wasm');
  check('cad/src/wasm/cad-core/cad_core_bg.wasm',
    'cad-core/cad_core_bg.wasm', 'cad-runtime/dist/cad-core/cad_core_bg.wasm',
    'renderer/dist/cad-core/cad_core_bg.wasm');
  check('mesh/src/parser/wasm/mdpa-core/mdpa_core_bg.wasm', 'mdpa-core/mdpa_core_bg.wasm');
  check('mesh/src/parser/wasm/mdpa-core-web/mdpa_core_bg.wasm',
    'media/mdpa-core/mdpa_core_bg.wasm', 'renderer/mesh/mdpa-core/mdpa_core_bg.wasm');
  console.log(`Verified KKSS, Common, CAD and MDPA cores in ${out}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) checkWasm(process.argv[2] ?? join(root, 'out'));
