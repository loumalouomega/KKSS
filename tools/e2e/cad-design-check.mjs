/** Design rules that follow an edit, tolerances that add up, and drawing sheets from cad's own form. */
import fs from 'node:fs';
import { scenario, assert, selectFile, until } from './context.mjs';
import { cadCommand } from '../viewerCommands.mjs';

await scenario('cad-design-check', async c => {
  const file = c.copy('cad/examples/STP/block.stp', 'bar.stp');
  // Beside the block stands a 10 x 10 x L steel bar, 47.1 g at L = 60.
  const bar = at => ({ op: 'addBox', center: [500, 0, 0], size: [10, 10, at], exprs: { 'size[2]': 'L' } });
  const edits = at => ({
    version: 1, source: 'bar.stp', bakedThrough: 0, ops: [bar(at)],
    variables: [{ name: 'L', expr: String(at), tol: { plus: 1, minus: 1 } }],
  });
  fs.writeFileSync(`${file}.edits.json`, JSON.stringify(edits(60)));
  fs.writeFileSync(`${file}.parts.json`, JSON.stringify({ version: 1, source: 'bar.stp', parts: [{ id: 'p1', name: 'Bar', color: '#888888', volumes: ['solid-1'], surfaces: [], lines: [], points: [], density: 7.85 }] }));
  const app = await c.launch(file);
  const cad = await c.page(app, 'cad');
  await cad.locator('#doc-chip-name').getByText('bar.stp', { exact: true }).waitFor();
  const rules = () => JSON.parse(fs.readFileSync(`${file}.parts.json`, 'utf8')).rules ?? [];
  const row = cad.locator('.rule-row');

  await cad.locator('#rules-header').evaluate(el => { if (el.parentElement.classList.contains('collapsed')) el.click(); });
  await cad.locator('#rules-max').evaluate(() => {
    for (const [id, value] of [['rules-quantity', 'mass'], ['rules-a', 'Bar'], ['rules-max', '50'], ['rules-name', 'Light enough']]) {
      const input = document.getElementById(id);
      input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.getElementById('rules-save').click();
  });
  await until(async () => await row.count() === 1 && await row.getAttribute('data-status') === 'met', 'the 47.1 g bar meets "at most 50 g"');
  assert.match(await row.textContent(), /47\.1/);
  assert.deepEqual(rules(), [{ name: 'Light enough', quantity: 'mass', a: { part: 'Bar', partId: 'p1' }, max: 50 }]);

  const change = at => cad.evaluate(next => window.__kkss.post({ type: 'editsChanged', ops: next.ops, variables: next.variables.map(v => ({ ...v, value: Number(v.expr) })) }), edits(at));
  await change(66);
  await until(async () => await row.getAttribute('data-status') === 'broken', 'the longer bar breaks the rule');
  assert.match(await row.textContent(), /51\.8/);
  await change(60);
  await until(async () => await row.getAttribute('data-status') === 'met', 'the rule recovers');
  assert.equal(rules().length, 1, 'a Parts write keeps the rules');

  await row.locator('button', { hasText: '±' }).evaluate(el => el.click());
  await until(async () => /46\.31 … 47\.88 g/.test(await cad.locator('#rules-analysis').textContent()), 'L = 60 ± 1 gives 46.315 to 47.885 g');

  await cad.evaluate(() => document.getElementById('menu-export-sheet').click());
  let form;
  await until(async () => {
    for (const page of app.windows()) if (page.url().startsWith('data:text/html') && await page.locator('#cutAxis').count()) form = page;
    return !!form;
  }, 'the drawing sheet form opens');
  assert.equal(await form.locator('#title').inputValue(), 'bar.stp');
  if (process.env.KKSS_E2E_SHOTS) await form.screenshot({ path: `${process.env.KKSS_E2E_SHOTS}/sheet-form.png` });
  await form.locator('#cutAxis').selectOption('y');
  await form.locator('#cutAt').fill('0');
  const sheet = `${c.dir}/bar.svg`;
  await selectFile(app, sheet, true);
  await form.locator('#export').click();
  await until(() => fs.existsSync(sheet), 'the sheet is written');
  const svg = fs.readFileSync(sheet, 'utf8');
  for (const text of ['FRONT', 'bar.stp', 'SECTION']) assert.ok(svg.includes(text), `the sheet shows ${text}`);
  await until(() => !app.windows().includes(form), 'the form closes after the export');
  if (process.env.KKSS_E2E_SHOTS) { await cad.screenshot({ path: `${process.env.KKSS_E2E_SHOTS}/rules.png` }); fs.copyFileSync(sheet, `${process.env.KKSS_E2E_SHOTS}/bar.svg`); }
});
