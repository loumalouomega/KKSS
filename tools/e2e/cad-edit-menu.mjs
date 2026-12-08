import fs from 'node:fs';
import { scenario, assert, until, menu, quitApp } from './context.mjs';

// Edit ▸ Undo/Redo on a CAD tab (one step per request, native undo in a text
// field), plus the cad 3.45.0 host seams: face grow / similar selection and the
// single-key shortcut overrides.
await scenario('cad-edit-menu', async c => {
  const step = c.copy('cad/examples/STP/block.stp', 'part.stp');
  const ops = () => JSON.parse(fs.readFileSync(`${step}.edits.json`, 'utf8')).ops.length;
  const move = x => ({ op: 'translate', targets: ['solid-0'], vec: [x, 0, 0] });
  c.seed({ cadKeymap: { 'no-such-command': 'z' } });

  // The viewer's own history is hydrated from the sidecar, so write it first.
  let app = await c.launch(step);
  let cad = await c.page(app, 'cad');
  await cad.locator('#doc-chip-name').getByText('part.stp', { exact: true }).waitFor();
  await cad.evaluate(ops => window.__kkss.post({ type: 'editsChanged', ops, variables: [] }), [move(1), move(2), move(3)]);
  await until(async () => fs.existsSync(`${step}.edits.json`) && ops() === 3, 'sidecar written');
  await quitApp(app).catch(() => {});

  app = await c.launch(step);
  cad = await c.page(app, 'cad');
  await cad.locator('#edits-undo:not([disabled])').waitFor({ state: 'attached' });
  const settled = async (count, what) => {
    await until(async () => ops() === count, what);
    // A second, duplicate undo would land within the same debounce window.
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(ops(), count, `${what}: exactly one step`);
  };

  console.log('cad edit menu: menu Undo / Redo step once');
  await menu(app, 'Undo');
  await settled(2, 'Edit ▸ Undo');
  await menu(app, 'Redo');
  await settled(3, 'Edit ▸ Redo');

  console.log('cad edit menu: Ctrl+Z through the real input pipeline steps once');
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getAllWebContents().find(w => w.getURL().includes('/renderer/cad/'));
    wc.focus();
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'Z', modifiers: ['control'] });
  });
  await settled(2, 'Ctrl+Z');

  console.log('cad edit menu: a focused text field keeps its own undo');
  await cad.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'kkss-e2e-input';
    document.body.append(input);
    input.focus();
  });
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find(w => w.getURL().includes('/renderer/cad/')).focus());
  await menu(app, 'Undo');
  await new Promise(r => setTimeout(r, 1500));
  assert.equal(ops(), 2, 'the model history is untouched');
  await cad.evaluate(() => document.getElementById('kkss-e2e-input').remove());

  console.log('cad edit menu: face grow and similar selection answer');
  const ask = request => cad.evaluate(request => new Promise(resolve => {
    const listener = event => {
      if (event.data?.type !== 'selectEntitiesReply' || event.data.requestId !== request.requestId) return;
      window.removeEventListener('message', listener);
      resolve(event.data);
    };
    window.addEventListener('message', listener);
    window.__kkss.post(request);
  }), request);
  const grown = await ask({ type: 'selectEntitiesRequest', requestId: 'g', entityId: 'face-0', mode: 'grow', maxAngleDeg: 180 });
  assert.equal(grown.error, undefined);
  assert.equal(grown.entityIds.length, 6);
  const similar = await ask({ type: 'selectEntitiesRequest', requestId: 's', entityId: 'face-0', mode: 'similar' });
  assert.equal(similar.error, undefined);
  assert.ok(similar.entityIds.includes('face-0'));

  console.log('cad edit menu: the keymap setting reaches the viewer');
  await cad.locator('body').press('?');
  await cad.locator('#shortcut-sheet .shortcut-problems').getByText(/no-such-command/).waitFor();
});
