// app__view_field against the real mesh viewer, through the meta server (no LLM).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { scenario, assert, menu, until, root } from './context.mjs';
await scenario('view-field', async c => {
  const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r));
  const port = probe.address().port; await new Promise(r => probe.close(r));
  c.seed({ metaServerPort: port, metaServerToken: { plain: 'e2e-local-token' } });
  const file = c.copy('mesh/example/VTK/Main_0_6.vtk');
  const app = await c.launch(file);
  const view = await c.page(app, 'mesh');
  await view.locator('canvas').first().waitFor();
  await menu(app, 'Enable (external LLM access)');
  const url = `http://127.0.0.1:${port}/mcp`;
  await until(async () => { try { return (await fetch(url)).status === 401; } catch { return false; } }, 'MCP listener');
  const client = new Client({ name: 'e2e', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: 'Bearer e2e-local-token' } } }));
  const show = async args => { const r = await client.callTool({ name: 'app__view_field', arguments: args }); const text = r.content[0].text; return r.isError ? { error: text } : JSON.parse(text); };
  try {
    let answer;
    await until(async () => (answer = await show({ field: 'no-such-field' })).available?.length > 0, 'the viewer lists its fields', 60_000);
    assert.equal(answer.ok, false);
    console.log('available:', JSON.stringify(answer.available));
    const names = answer.available.map(a => (typeof a === 'string' ? a : a.field ?? a.key ?? a.name));
    const field = names.find(n => /DISPLACEMENT/i.test(n)) ?? names[0];
    const shown = await show({ field, component: 'y', range: [-0.5, 0.5] });
    console.log('shown:', JSON.stringify(shown));
    assert.equal(shown.ok, true);
    assert.deepEqual(shown.range, [-0.5, 0.5]);
    const auto = await show({ range: null });
    console.log('auto:', JSON.stringify(auto));
    assert.equal(auto.ok, true);
    assert.match((await show({ range: [2, 1] })).error, /low below high/);
  } finally { await client.close(); }
});
