import fs from 'node:fs';
import path from 'node:path';
import { scenario, assert, until } from './context.mjs';

const mesh = `Begin Nodes
1 0 0 0
2 1 0 0
3 0 1 0
4 0 0 1
End Nodes
Begin Elements Element3D4N
1 0 1 2 3 4
End Elements
Begin Conditions Condition3D3N
1 0 1 2 3
End Conditions
${['Volume', 'Boundary', 'Both'].map(name => `Begin SubModelPart ${name}
Begin SubModelPartNodes
1
2
3
4
End SubModelPartNodes
${name === 'Boundary' ? '' : 'Begin SubModelPartElements\n1\nEnd SubModelPartElements'}
${name === 'Volume' ? '' : 'Begin SubModelPartConditions\n1\nEnd SubModelPartConditions'}
End SubModelPart`).join('\n')}
`;

for (const mode of ['mesh', 'cad']) await scenario(mode + '-navigation', async c => {
  const file = mode === 'cad' ? c.copy('cad/examples/STP/bull.stp') : path.join(c.dir, 'parts.mdpa');
  if (mode === 'mesh') fs.writeFileSync(file, mesh);
  const app = await c.launch(file);
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1300, 1400));
  const page = await c.page(app, mode);
  page.setDefaultTimeout(10000);
  const tabs = page.locator('.panel-rail button[data-panel]:visible');
  await tabs.first().waitFor({ timeout: 60000 });
  await page.locator('#ribbon').waitFor();
  if (mode === 'mesh') {
    for (const label of ['Volume (Elements)', 'Boundary (Conditions)', 'Both (Mixed)']) {
      await page.getByLabel('Isolate ' + label, { exact: true }).waitFor();
    }
    const checks = () => page.locator('#outline input[type=checkbox]').evaluateAll(nodes => nodes.map(n => n.checked));
    const initial = await checks();
    await page.getByText('Save visibility', { exact: true }).click();
    await page.getByLabel('Isolate Both (Mixed)').click();
    assert.equal((await checks()).filter(Boolean).length, 1);
    await page.locator('.layer-actions').getByText('Restore').click();
    assert.deepEqual(await checks(), initial);
    await page.getByLabel('Entity type', { exact: true }).selectOption('Mixed');
    assert.equal(await page.locator('#outline .entity-shape').count(), 1);
    await page.getByLabel('Isolate Both (Mixed)').click();
    await page.locator('.layer-actions').getByText('Recall').click();
    await page.getByLabel('Entity type', { exact: true }).selectOption('');
    assert.deepEqual(await checks(), initial);
  }
  await tabs.first().click();
  await page.getByLabel('Pin this panel while switching').click();
  await tabs.nth(1).click();
  assert.equal(await page.locator('.panel-tabs > :is(.side-section,.browser-section,.sb-section):visible').count(), 2);
  await tabs.first().click();
  await page.getByLabel('Pin this panel while switching').click();
  // Select out of document order so hiding the first DOM node cannot pass.
  const sidebar = page.locator('.panel-tabs');
  const pressed = () => page.locator('.panel-rail [data-panel][aria-pressed=true]:visible')
    .evaluateAll(buttons => buttons.map(b => b.dataset.panel));
  const keys = await tabs.evaluateAll(buttons => buttons.map(b => b.dataset.panel));
  await tabs.nth(1).click(); // release the second panel
  assert.deepEqual(await pressed(), [keys[0]]);
  await tabs.nth(2).click();
  await tabs.nth(1).click();
  assert.deepEqual(await pressed(), keys.slice(0, 3));
  // Constrain the column to exactly two panels, then one. ResizeObserver
  // should retire the oldest selection without another click.
  const height = await sidebar.evaluate(side => {
    const sections = [...side.querySelectorAll(':scope > :is(.side-section,.browser-section,.sb-section)')]
      .filter(el => el.offsetHeight);
    return side.querySelector('.panel-tools').offsetHeight +
      sections.slice(1).reduce((sum, el) => sum + el.offsetHeight, 0) + 4;
  });
  await sidebar.evaluate((el, h) => { el.style.height = h + 'px'; }, height);
  await until(async () => (await pressed()).length === 2, 'two sections fit');
  assert.deepEqual(await pressed(), keys.slice(1, 3));
  await sidebar.evaluate(el => { el.style.removeProperty('height'); });
  await tabs.nth(3).click();
  assert.equal((await pressed()).length, 3);
  await sidebar.evaluate(el => { el.style.height = '180px'; });
  await until(async () => (await pressed()).length === 1, 'only newest section remains');
  assert.deepEqual(await pressed(), [keys[3]]);
  await sidebar.evaluate(el => { el.style.removeProperty('height'); });
  for (const tab of await tabs.all()) {
    await tab.click();
    assert.ok(await page.locator('.panel-tabs').evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
  }
  await page.getByLabel('Toggle focus mode').click();
  await tabs.first().click();
  await page.getByLabel('Fit sidebar width').click();
  await page.getByLabel('Find commands and customize ribbon').click();
  await page.locator('dialog [aria-label^="Favorite "]').first().click();
  assert.ok(await page.locator('dialog [aria-pressed=true]').count());
  await page.getByLabel('Toggle ribbon customization').click();
  await page.locator('dialog [aria-label^="Move down "]:enabled').first().click();
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  await page.getByLabel('Stack panels').click();
  await page.getByLabel('Use panel tabs').click();
  await page.locator('.panel-tabs').waitFor();
});
