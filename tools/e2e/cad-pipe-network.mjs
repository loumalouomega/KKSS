/** A pipe network typed as a table, its Parts, and the same network changed through Edit table. */
import fs from 'node:fs';
import { scenario, assert, until } from './context.mjs';

await scenario('cad-pipe-network', async c => {
  const file = c.copy('cad/examples/STP/block.stp', 'pipes.stp');
  fs.writeFileSync(`${file}.edits.json`, JSON.stringify({ version: 1, source: 'pipes.stp', bakedThrough: 0, ops: [{ op: 'deleteSolids', targets: ['solid-0'] }], variables: [{ name: 'L', expr: '300' }] }));
  const source = fs.readFileSync(file);
  const saved = (kind) => { try { return JSON.parse(fs.readFileSync(`${file}.${kind}.json`, 'utf8')); } catch { return {}; } };
  const app = await c.launch(file);
  const cad = await c.page(app, 'cad');
  await cad.locator('#doc-chip-name').getByText('pipes.stp', { exact: true }).waitFor();
  const form = cad.locator('#edits-params'), table = form.locator('.pipe-table-text'), report = form.locator('.pipe-table-report');
  await cad.evaluate(() => [...document.querySelectorAll('.op-btn')].find(b => b.querySelector('.op-name')?.textContent === 'Pipe network').click());
  await table.waitFor();

  await table.fill('node,A,,0,0,0\nnode,B,,25,0,0,30\nnode,C,,25,80,0\nrun,,,A,B,C');
  await report.getByText('Line 2: the pipe A–B is 25 long, but its bend needs 30 at B.').waitFor();

  await table.fill('node,Inlet,,0,0,0\nnode,Split,Inlet,L,0,0\nnode,Corner,Split,200,0,0,80\nnode,Top,Corner,0,0,250\nnode,Side,Split,150,-150,0\nrun,,,Inlet,Split,Corner,Top\nrun,,,Split,Side\n');
  await report.getByText('Open ends: Inlet, Top, Side').waitFor();
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await until(() => saved('edits').ops?.at(-1)?.op === 'pipeNetwork', 'the network is saved with the edits');
  assert.equal(saved('edits').ops.at(-1).exprs['positions[1][0]'], 'L', 'the variable stays in the table');
  await until(() => saved('parts').parts?.length === 5, 'the walls and open ends become Parts');
  assert.deepEqual(saved('parts').parts.map(p => p.name), ['Pipe wall', 'Pipe bore', 'Pipe end Inlet', 'Pipe end Top', 'Pipe end Side']);
  assert.ok(saved('parts').parts.every(p => p.surfaces.length > 0), 'each has faces');

  await cad.locator('.edit-table').click();
  await form.getByRole('button', { name: 'Replace', exact: true }).waitFor();
  assert.match(await table.inputValue(), /node,Split,Inlet,L,0,0/, 'Edit table shows the table as it was typed');
  if (process.env.KKSS_E2E_SHOTS) await cad.screenshot({ path: `${process.env.KKSS_E2E_SHOTS}/pipe-network.png` });
  await table.fill((await table.inputValue()).replace('0,0,250', '0,0,400'));
  await form.getByRole('button', { name: 'Replace', exact: true }).click();
  await until(() => saved('edits').ops.at(-1).positions[3][2] === 400, 'the changed node is saved');
  assert.equal(saved('edits').ops.length, 2, 'in the same edit');
  assert.deepEqual(fs.readFileSync(file), source, 'the STEP file is untouched');
});
