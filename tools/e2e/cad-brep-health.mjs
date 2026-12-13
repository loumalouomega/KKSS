import { scenario, assert, until } from './context.mjs';

// cad 3.47.0: the B-rep Health panel's opt-in sampled self-intersection check
// (host port of provider.ts's brepHealthRequest, `selfIntersection` always on the
// wire) — driven through the real viewer against the real compute worker.
await scenario('cad-brep-health', async c => {
  const torus = c.copy('cad/examples/STP/self-torus.stp');
  const app = await c.launch(torus);
  const cad = await c.page(app, 'cad');
  await cad.locator('#doc-chip-name').getByText('self-torus.stp', { exact: true }).waitFor();
  // The panel lives in the collapsed Advanced group of the side column; this
  // scenario is about the host round trip, so expand the group directly.
  await cad.evaluate(() => { document.getElementById('advanced-group').classList.remove('collapsed'); });
  const body = cad.locator('#brep-health-body');
  await cad.locator('#brep-health-check').click();
  await until(async () => /Healthy|issue|valid/i.test(await body.textContent()), 'the plain B-rep Health run reports', 120_000);
  assert.doesNotMatch(await body.textContent(), /self-intersection/i, 'the default run never samples self-intersection');
  await cad.locator('#brep-health-selfx').check();
  await cad.locator('#brep-health-check').click();
  await until(async () => /self-intersection/i.test(await body.textContent()), 'the opted-in run reports the sampled self-intersection fact', 120_000);
});
