/** A hole dimensioned 10 mm from an edge of a block follows a variable typed in the panel; the edge that is deleted is reported. */
import fs from 'node:fs';
import { scenario, assert, until } from './context.mjs';

await scenario('cad-live-sketch', async c => {
  const file = c.copy('cad/examples/STP/block.stp', 'plate.stp');
  // Beside the block stands a plate of L x 60 x 10. The line lies on its right edge, as Use edge saves it, and a circle 10 mm beside it.
  const edgeRef = { edge: 'edge-12', origin: [0, 300, 10], normal: [0, 0, 1], at: [[100, 270, 10], [100, 330, 10]], of: 'saved before' };
  const plate = { op: 'addBox', center: [50, 300, 5], size: [100, 60, 10], exprs: { 'center[0]': 'L/2', 'size[0]': 'L' } };
  const edits = {
    version: 1, source: 'plate.stp', bakedThrough: 0,
    ops: [
      plate,
      { op: 'addLine', start: [100, 270, 10], end: [100, 330, 10], guide: true, edgeRef },
      { op: 'addCircleProfile', center: [90, 300, 10], normal: [0, 0, 1], radius: 5 },
    ],
    variables: [{ name: 'L', expr: '100' }, { name: 'gap', expr: '10' }],
    sketchConstraints: [
      { kind: 'pointLineDistance', point: { op: 2, at: 'center' }, line: { op: 1 }, value: 10, expr: 'gap' },
      { kind: 'distanceY', a: { op: 1, at: 'start' }, b: { op: 2, at: 'center' }, value: 30 },
    ],
  };
  fs.writeFileSync(`${file}.edits.json`, JSON.stringify(edits));
  const saved = () => JSON.parse(fs.readFileSync(`${file}.edits.json`, 'utf8'));
  const source = fs.readFileSync(file);
  const app = await c.launch(file);
  const cad = await c.page(app, 'cad');
  await cad.locator('#doc-chip-name').getByText('plate.stp', { exact: true }).waitFor();
  await until(() => saved().ops[1].edgeRef.of !== 'saved before', 'the edge is found in the model on opening');
  assert.deepEqual(saved().ops[1].start, [100, 270, 10], 'where it was saved');

  const row = async () => (await cad.locator('#sketch-panel').textContent()) ?? '';
  const type = (name, value) => cad.evaluate(([name, value]) => {
    const list = [...document.querySelectorAll('#variables-body input')], i = list.findIndex(el => el.value === name);
    const field = list.slice(i + 1).find(el => /^[\d.]+$/.test(el.value));
    field.value = value;
    for (const kind of ['input', 'change']) field.dispatchEvent(new Event(kind, { bubbles: true }));
  }, [name, value]);
  const holeAt = (x, what) => until(() => Math.abs(saved().ops[2].center[0] - x) < 1e-6, what);
  await type('L', '140');
  await holeAt(130, 'the hole stays 10 mm from the edge of the wider plate');
  assert.ok(Math.abs(saved().ops[1].start[0] - 140) < 1e-6, 'the line has followed the edge');
  await type('gap', '25');
  await holeAt(115, 'a new distance moves it');
  assert.equal(saved().variables.find(v => v.name === 'L').expr, '140', 'the window kept both values');
  if (process.env.KKSS_E2E_SHOTS) await cad.screenshot({ path: `${process.env.KKSS_E2E_SHOTS}/live-sketch.png` });

  // Without the plate there is no such edge. The block has others, and none of them is taken.
  const now = saved();
  await cad.evaluate(next => window.__kkss.post({ type: 'editsChanged', ops: next.ops, variables: next.variables }), { ...now, ops: [{ ...now.ops[0], suppressed: true }, ...now.ops.slice(1)] });
  await until(async () => /edge-\d+ is gone/.test(await row()), 'the Sketch panel says that the edge is gone');
  assert.ok(Math.abs(saved().ops[1].start[0] - 140) < 1e-6, 'and the line keeps its last position');
  assert.deepEqual(fs.readFileSync(file), source, 'the STEP file is untouched');
});
