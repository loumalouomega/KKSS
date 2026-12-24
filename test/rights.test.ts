import { afterAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { collectRights, renderRights } from '../app/main/services/workflows/rights';
import type { Study } from '../app/main/services/workflows/contracts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-rights-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('authors and licences', () => {
  it('lists a library component, a library material and a part of unknown origin with their source', async () => {
    fs.writeFileSync(path.join(root, 'assembly.step'), "HEADER;\nFILE_NAME('a','2026',('Ana'),('ACME'),'x','y','z');\n");
    fs.writeFileSync(path.join(root, 'assembly.step.parts.json'), JSON.stringify({ parts: [
      { name: 'bolt', origins: [{ source: 'https://step.parts/p/1', author: 'B', licence: 'CC-BY 3.0' }, { licence: 'All rights reserved' }] },
      { name: 'bracket' },
    ] }));
    const study = { name: 'S', source: { path: 'assembly.step' }, caseSettings: { materials: [{ smpPath: 'Solid', preset: { name: 'Steel', reference: 'EN 10025' } }] } } as unknown as Study;
    const rows = await collectRights(root, [study]);
    const by = (name: string) => rows.find(r => r.name === name)!;
    expect(by('bolt')).toMatchObject({ kind: 'part', source: 'https://step.parts/p/1 / STEP file header', licence: 'CC-BY 3.0 / All rights reserved', conflict: true });
    expect(by('bracket')).toMatchObject({ source: 'STEP file header', author: 'Ana, ACME', licence: 'unknown' });
    expect(by('Steel')).toMatchObject({ kind: 'material', source: 'EN 10025', author: 'unknown', licence: 'unknown' });
    expect(renderRights(rows)).toMatch(/^Licence unknown for 3 of 4; 1 with sources that disagree\./);
    expect(renderRights(rows, 1).split('\n')[1]).toContain('bolt');
  });

  it('reads nothing into missing or damaged files', async () => {
    fs.writeFileSync(path.join(root, 'b.stl'), 'solid b');
    fs.writeFileSync(path.join(root, 'b.stl.parts.json'), '{');
    expect(await collectRights(root, [{ name: 'T', source: { path: 'b.stl' }, caseSettings: null } as unknown as Study]))
      .toEqual([{ study: 'T', kind: 'geometry', name: 'b.stl', source: 'unknown', author: 'unknown', licence: 'unknown', conflict: false }]);
  });
});
