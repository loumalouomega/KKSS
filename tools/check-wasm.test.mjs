import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkWasm } from './check-wasm.mjs';

test('rejects missing, invalid and stale packaged cores', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'kkss-wasm-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const files = [
    ['node_modules/kkss-common/common.wasm', 'kkss-common/common.wasm'],
    ['app/main/services/workflows/kkss_core.wasm', 'kkss_core.wasm'],
    ['cad/src/wasm/cad-core/cad_core_bg.wasm', 'cad-core/cad_core_bg.wasm',
      'cad-runtime/dist/cad-core/cad_core_bg.wasm', 'renderer/dist/cad-core/cad_core_bg.wasm'],
    ['mesh/src/parser/wasm/mdpa-core/mdpa_core_bg.wasm', 'mdpa-core/mdpa_core_bg.wasm'],
    ['mesh/src/parser/wasm/mdpa-core-web/mdpa_core_bg.wasm',
      'media/mdpa-core/mdpa_core_bg.wasm', 'renderer/mesh/mdpa-core/mdpa_core_bg.wasm'],
  ];
  for (const [source, ...paths] of files) {
    for (const path of paths) {
      const file = join(out, path);
      mkdirSync(dirname(file), { recursive: true });
      copyFileSync(source, file);
    }
  }
  checkWasm(out);
  for (const [source, ...paths] of files) {
    for (const path of paths) {
      const file = join(out, path);
      rmSync(file);
      assert.throws(() => checkWasm(out), { code: 'ENOENT' });
      writeFileSync(file, 'invalid');
      assert.throws(() => checkWasm(out), /Invalid WASM/);
      writeFileSync(file, Buffer.from('0061736d01000000', 'hex'));
      assert.throws(() => checkWasm(out), /differs from/);
      copyFileSync(source, file);
    }
  }
});
