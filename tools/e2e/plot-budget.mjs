// Opt-in. Generates ~135 MB of inputs in the disposable scenario directory.
import { join } from 'node:path';
import { plotFixtures } from '../../mesh-host/scripts/plotFixtures.mjs';
import { scenario, assert, selectFile, until } from './context.mjs';

await scenario('plot-budget', async c => {
  const { csv, mesh, recipes } = plotFixtures(c.dir, {
    ROWS: 1_000_000, N: 99, STEPS: 100, STEP_NODES: 1000, CASES: ['mesh', 'history']
  });
  recipes.table = {
    version: 1, sources: [{ id: 't', type: 'table', path: csv }],
    series: [{ id: 's', source: 't', name: 'a', x: 'c0', y: 'c1' }],
    presentation: { family: 'line', title: 'Scientific plot' }
  };
  c.seed({ meshSummaryThresholdMb: 10 });
  const app = await c.launch(join(c.dir, 'small.mdpa'));
  const page = await c.page(app, 'mesh');
  await page.locator('#doc-chip-name').getByText('small.mdpa', { exact: true }).waitFor();
  await page.evaluate(() => window.__kkss.post({ type: 'plotOpen' }));
  await page.waitForFunction(() => document.getElementById('plot-status'));
  // Wait for the lazy plot bundle before timing the first request.
  await page.waitForFunction(() => document.querySelector('#plot-actions button'));
  let requestId = 100;
  for (const [name, cancel] of [['table', true], ['table'], ['table'], ['mesh'], ['history']]) {
    await app.evaluate(() => {
      let last = Date.now();
      globalThis.probe = { gap: 0, peakMiB: 0, timer: setInterval(() => {
        const now = Date.now();
        probe.gap = Math.max(probe.gap, now - last);
        probe.peakMiB = Math.max(probe.peakMiB, Math.round(process.memoryUsage.rss() / 1048576));
        last = now;
      }, 20) };
    });
    const data = await page.evaluate(({ recipe, requestId, cancel }) => new Promise((resolve, reject) => {
      const start = performance.now();
      let last = start, gap = 0, raf;
      function frame() {
        const now = performance.now();
        gap = Math.max(gap, now - last);
        last = now;
        raf = requestAnimationFrame(frame);
      }
      frame();
      const timeout = setTimeout(() => reject(new Error('plot timeout')), 120000);
      function receive({ data }) {
        if (data?.requestId !== requestId || !(data.type === 'plotError' || data.type === 'plotResult' && data.complete)) return;
        clearTimeout(timeout);
        window.removeEventListener('message', receive);
        cancelAnimationFrame(raf);
        const ds = data.dataset;
        resolve({ ms: Math.round(performance.now() - start), frameGapMs: Math.round(Math.max(gap, performance.now() - last)),
          error: data.message, partial: ds?.partial, count: ds?.fullCount, display: ds?.series[0]?.points.length, mean: ds?.series[0]?.statistics.mean });
      }
      window.addEventListener('message', receive);
      window.__kkss.post({ type: 'plotEvaluate', recipe, requestId });
      if (cancel) setTimeout(() => window.__kkss.post({ type: 'plotCancel' }), 50);
    }), { recipe: recipes[name], cancel, requestId: ++requestId });
    const host = await app.evaluate(() => {
      const { gap, peakMiB, timer } = globalThis.probe;
      clearInterval(timer);
      delete globalThis.probe;
      return { hostGapMs: gap, peakMiB };
    });
    console.log(name, JSON.stringify({ ...data, ...host }));
    if (cancel) {
      assert.ok(data.partial || /cancel|abort/i.test(data.error));
      assert.ok(data.ms < 5000, 'cancellation within five seconds');
    }
    else {
      assert.equal(data.count, name === 'history' ? 100 : 1_000_000);
      assert.ok(data.display > 0 && data.display <= 5000 && !data.partial);
      if (name === 'table') assert.ok(Math.abs(data.mean - 249999.75) < 1e-5);
    }
  }
  await selectFile(app, mesh);
  const started = Date.now();
  await (await c.page(app, 'shell')).locator('#open-btn').click();
  // The host can reuse the current tab.
  let summary;
  await until(async () => {
    for (const candidate of app.windows().filter(p => p.url().includes('/renderer/mesh/'))) {
      if (await candidate.locator('#summary-preview-surface').isVisible()) {
        summary = candidate;
        return true;
      }
    }
    return false;
  }, 'large mesh summary', 60000);
  const text = await summary.locator('#summary-overlay').innerText();
  console.log('summary ms', Date.now() - started, text);
  assert.match(text.replaceAll(',', ''), /1000000/);
  const preview = summary.locator('#summary-preview-surface');
  const streamStart = Date.now();
  await preview.click();
  await summary.getByText('Surface preview loaded', { exact: true }).waitFor({ timeout: 60000 });
  assert.ok(await summary.locator('#summary-overlay').isVisible());
  console.log('stream ms', Date.now() - streamStart);
});
