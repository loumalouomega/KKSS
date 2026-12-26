import fs from 'node:fs';
import path from 'node:path';
import { scenario, assert, selectFile } from './context.mjs';

await scenario('cad-surface-repair', async c => {
  const input = c.copy('cad/examples/STL/holed-cube.stl');
  const original = fs.readFileSync(input);
  const output = path.join(c.dir, 'repaired.stl');
  const app = await c.launch(input);
  const cad = await c.page(app, 'cad');
  const repair = cad.locator('#repair-run');
  await repair.waitFor({ timeout: 60000 });
  assert.equal(await repair.isEnabled(), true);
  await cad.locator('#repair-body .repair-options summary').first().click();
  await cad.getByLabel('Close large holes').check();
  await selectFile(app, output, true);
  await repair.click();
  await cad.locator('.repair-result').getByText(/repaired\.stl/).waitFor();
  assert.ok(fs.statSync(output).size > 0);
  assert.deepEqual(fs.readFileSync(input), original);
});
