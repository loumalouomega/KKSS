/**
 * The Rust-streamed MDPA counts (`mdpaCountsStreaming`, mesh's `mdpa-core`
 * summary scanner) must agree with the conservative text counter
 * (`mdpaCounts`), which stays the oracle and the fallback: a mesh review must
 * never report different totals depending on which path answered.
 */
import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mdpaCounts } from '../app/main/services/workflows/review';
import { mdpaCountsStreaming, mdpaRegionsStreaming, readMdpaRegions } from '../app/main/services/workflows/meshCounts';
import { listMdpaRegions } from '../app/main/services/workflows/regionReferences';
import * as core from '../mesh-host/src/parser/mdpaWasm';

const FIXTURES = path.resolve(__dirname, '../mesh-host/src/test/fixtures');
function mdpaFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? mdpaFiles(p) : e.name.endsWith('.mdpa') ? [p] : [];
  });
}

describe('mdpaCountsStreaming', () => {
  const wasm = core.isMdpaWasmAvailable();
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

describe('MDPA region listing', () => {
  const wasm = core.isMdpaWasmAvailable();
  const part = 'Begin SubModelPart A\r\nBegin SubModelPart B// child\r\nEnd SubModelPart\r\nEnd SubModelPart';
  function fixture(text: string) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-regions-'));
    const file = path.join(dir, 'mesh.mdpa');
    fs.writeFileSync(file, text);
    return { file, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
  }

  it('matches the text listing on every committed fixture including declined scans', async () => {
    for (const file of mdpaFiles(FIXTURES)) {
      const expected = listMdpaRegions(fs.readFileSync(file, 'utf8'));
      const streamed = await mdpaRegionsStreaming(file);
      if (streamed) expect(streamed, file).toEqual(expected);
      expect(await readMdpaRegions(file), file).toEqual(expected);
    }
  });

  it.skipIf(!wasm)('streams nested and duplicate paths across chunk boundaries', async ({ onTestFinished }) => {
    const { file, cleanup } = fixture('//' + 'x'.repeat(262134) + '\n' + part + '\n' + part);
    onTestFinished(cleanup);
    const scan = vi.spyOn(core, 'scanMdpaFileWasm');
    onTestFinished(() => { scan.mockRestore(); });
    expect(await readMdpaRegions(file)).toEqual(['A', 'A/B', 'A', 'A/B']);
    expect(scan).toHaveBeenCalledOnce();
    fs.writeFileSync(file, part);
    expect(await readMdpaRegions(file)).toEqual(['A', 'A/B']);
    expect(scan).toHaveBeenCalledOnce();
  });

  it.skipIf(!wasm)('distinguishes an empty listing from a declined scan', async ({ onTestFinished }) => {
    const { file, cleanup } = fixture('');
    onTestFinished(cleanup);
    expect(await mdpaRegionsStreaming(file)).toEqual([]);
    for (const text of ['Begin SubModelPart Unclosed', 'Begin SubModelPart\nEnd SubModelPart']) {
      fs.writeFileSync(file, text);
      expect(await mdpaRegionsStreaming(file)).toBeUndefined();
      expect(await readMdpaRegions(file)).toEqual(listMdpaRegions(text));
    }
  });

  it('uses the text fallback when Wasm is missing or traps, retiring only a faulty core', async ({ onTestFinished }) => {
    const { file, cleanup } = fixture('//' + 'x'.repeat(262144) + '\n' + part);
    onTestFinished(cleanup);
    onTestFinished(() => { vi.restoreAllMocks(); });
    const retire = vi.spyOn(core, 'retireMdpaWasm').mockImplementation(() => {});
    const available = vi.spyOn(core, 'isMdpaWasmAvailable').mockReturnValue(false);
    expect(await readMdpaRegions(file)).toEqual(['A', 'A/B']);
    expect(retire).not.toHaveBeenCalled();
    available.mockReturnValue(true);
    const fault = new WebAssembly.RuntimeError('trap');
    vi.spyOn(core, 'scanMdpaFileWasm').mockRejectedValue(fault);
    expect(await readMdpaRegions(file)).toEqual(['A', 'A/B']);
    expect(retire).toHaveBeenCalledWith(fault);
  });
});
