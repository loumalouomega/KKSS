import fs from 'node:fs';
import path from 'node:path';
import { scenario, assert, until, waitForMarkers } from './context.mjs';

await scenario('project-materials', async c => {
  const file = c.copy('cad/examples/STP/block.stp');
  const library = path.join(c.dir, '.kratos/materials');
  fs.mkdirSync(library, {recursive:true});
  fs.writeFileSync(path.join(library, 'steel.json'), JSON.stringify([
    { id: 's355', name: 'S355', source:{name:'Example'}, values:{DENSITY:7850} },
    { id: 'thermal', name: 'Thermal', source:{name:'Example'}, values:{CONDUCTIVITY:30} }
  ]));
  const sidecar = file + '.parts.json';
  fs.writeFileSync(sidecar,JSON.stringify({version:1,source:'block.stp',parts:[
    {name:'Body',color:'#3290ff',volumes:['solid-0'],surfaces:[],lines:[],points:[]}
  ]}));
  c.seed({projectRoot:c.dir,cadUpAxis:'z'});
  const app = await c.launch(file);
  const page = await c.page(app,'cad');
  await page.locator('#doc-chip-name').getByText('block.stp',{exact:true}).waitFor();
  await waitForMarkers(() => c.output(app), ['[cad] host → webview: geometry'], Date.now() + 60000);
  await page.locator('.panel-rail [data-panel="parts-panel"]').click();
  const picker = page.locator('.part-material').first();
  await page.locator(".part-row").first().hover();
  await picker.waitFor({timeout:15000});
  assert.ok(await page.locator(".part-row").first().evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.equal(await picker.locator('option[value="project:thermal"]').isDisabled(),true);
  await picker.selectOption('project:s355');
  await until(()=>JSON.parse(fs.readFileSync(sidecar,'utf8')).parts[0].material?.projectId==='s355','saved project material');
  assert.equal(JSON.parse(fs.readFileSync(sidecar,'utf8')).parts[0].density,7.85);
  if(process.env.CAD_SHOT) await page.screenshot({path:process.env.CAD_SHOT});
});
