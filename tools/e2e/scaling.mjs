/**
 * Display-scaling acceptance (roadmap item 20a): the layout audit at device
 * scale factors 1 / 1.25 / 1.5 / 2 crossed with app zoom 1 and the largest
 * zoom preset — the combination a scaled Windows laptop actually runs, which
 * the width-only audit in packaged.mjs never exercises. Each combination
 * relaunches (the device scale factor is a launch flag), audits the
 * app-owned pages for clipped/unnamed controls, checks the shell toolbar
 * buttons do not overlap each other, and proves a click lands on the
 * terminal toggle at that scale.
 */
import { scenario, assert, until, quitApp } from './context.mjs';
import { softwareGL } from '../e2eShared.mjs';
import { auditPages } from './layoutAudit.mjs';

const overlapsInPage = () => {
  const btns = [...document.querySelectorAll('#shell button')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none';
  });
  const out = [];
  for (let i = 0; i < btns.length; i++) {
    for (let j = i + 1; j < btns.length; j++) {
      const a = btns[i].getBoundingClientRect(), b = btns[j].getBoundingClientRect();
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (overlapX > 1 && overlapY > 1) out.push(`${btns[i].id} x ${btns[j].id}`);
    }
  }
  return out;
};

await scenario('scaling', async (c) => {
  c.seed({ uiTheme: 'dark' });
  for (const dsf of [1, 1.25, 1.5, 2]) {
    const app = await c.launch(c.copy('cad/examples/STP/block.stp'), {
      extraArgs: [...softwareGL, `--force-device-scale-factor=${dsf}`],
    });
    const shell = await c.page(app, 'shell');
    const home = await c.page(app, 'home');
    for (const zoom of [1, 1.5]) {
      await shell.evaluate((z) => {
        const s = document.getElementById('zoom-select');
        s.value = String(z);
        s.dispatchEvent(new Event('change'));
      }, zoom);
      await new Promise((r) => setTimeout(r, 500));
      const problems = await auditPages(
        app,
        [{ name: 'home', page: home }, { name: 'shell', page: shell }],
        [720, 1280]
      );
      assert.deepEqual(problems, [], `layout problems at dsf=${dsf} zoom=${zoom}:\n${problems.join('\n')}`);
      const overlaps = await shell.evaluate(overlapsInPage);
      assert.deepEqual(overlaps, [], `shell toolbar overlaps at dsf=${dsf} zoom=${zoom}: ${overlaps.join(', ')}`);
      // A real click must land on the control at this scale: the terminal
      // toggle flips its pressed state, then flips back.
      await shell.locator('#terminal-btn').click();
      await until(async () => (await shell.locator('#terminal-btn').getAttribute('aria-pressed')) === 'true',
        `terminal toggle pressed at dsf=${dsf} zoom=${zoom}`, 15_000);
      await shell.locator('#terminal-btn').click();
      await until(async () => (await shell.locator('#terminal-btn').getAttribute('aria-pressed')) === 'false',
        `terminal toggle released at dsf=${dsf} zoom=${zoom}`, 15_000);
    }
    await quitApp(app);
  }
});
