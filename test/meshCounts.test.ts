/**
 * The Rust-streamed MDPA counts (`mdpaCountsStreaming`, mesh's `mdpa-core`
 * summary scanner) must agree with the conservative text counter
 * (`mdpaCounts`), which stays the oracle and the fallback: a mesh review must
 * never report different totals depending on which path answered.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mdpaCounts } from '../app/main/services/workflows/review';
import { mdpaCountsStreaming } from '../app/main/services/workflows/meshCounts';
import { isMdpaWasmAvailable } from '../mesh/src/parser/mdpaWasm';

const FIXTURES = path.resolve(__dirname, '../mesh/src/test/fixtures');
function mdpaFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? mdpaFiles(p) : e.name.endsWith('.mdpa') ? [p] : [];
  });
}

describe('mdpaCountsStreaming', () => {
  const wasm = isMdpaWasmAvailable();
  it.skipIf(!wasm)('agrees with the text counter on every committed mesh fixture, or declines', async () => {
    let compared = 0;
    for (const file of mdpaFiles(FIXTURES)) {
      const streamed = await mdpaCountsStreaming(file);
      if (!streamed) continue; // a declined file takes the text path in the service
      expect(streamed, file).toEqual(mdpaCounts(fs.readFileSync(file, 'utf8')));
      compared++;
    }
    expect(compared).toBeGreaterThan(3);
  });

  it.skipIf(!wasm)('ignores comments and blank lines inside blocks like the text counter', async () => {
    const text = 'Begin Nodes\n1 0 0 0\n// comment\n\n2 1 0 0\n3 0 1 0\nEnd Nodes\nBegin Elements Element2D3N\n1 1 1 2 3\nEnd Elements\nBegin Conditions LineCondition2D2N\n1 1 1 2\n2 1 2 3\nEnd Conditions\n';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-counts-'));
    try {
      const file = path.join(dir, 'm.mdpa');
      fs.writeFileSync(file, text);
      expect(mdpaCounts(text)).toEqual({ nodes: 3, elements: 1, conditions: 2 });
      expect(await mdpaCountsStreaming(file)).toEqual({ nodes: 3, elements: 1, conditions: 2 });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('declines (undefined) for a file that cannot be read', async () => {
    expect(await mdpaCountsStreaming(path.join(os.tmpdir(), 'kkss-no-such-file.mdpa'))).toBeUndefined();
  });
});
