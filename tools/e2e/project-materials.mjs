import fs from 'node:fs';
import path from 'node:path';
import { closeApp } from '../e2eShared.mjs';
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
    {id:'body-1',name:'Body',color:'#3290ff',volumes:['solid-0'],surfaces:[],lines:[],points:[]}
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
  await page.locator('.panel-rail [data-panel="simulation-panel"]').click({timeout:8000});
  await page.locator('#pt-select').selectOption('structural',{timeout:8000});
  await page.locator('#pt-parts .pt-add-where').selectOption('Body',{timeout:8000});
  await page.locator('#pt-parts .pt-add-row button').first().click();
  await page.locator('#pt-materials .pt-add-row button').first().click();
  await page.locator('#pt-assignments .pt-add-row button').first().click();
  await page.locator('#sim-save').click();
  const draft = file + '.simulation.json';
  await until(()=>fs.existsSync(draft),'saved CAD simulation');
  const saved = JSON.parse(fs.readFileSync(draft,'utf8'));
  assert.equal(saved.state.problemtypeId,'structural');
  assert.equal(saved.state.assignments[0].smpPath,'Body');
  assert.equal(saved.bindings[0].id,'body-1');
  assert.equal(saved.state.materials[0].smpPath,'Body');
  assert.equal(saved.state.assignments[1].smpPath,'Body');
  await page.locator('#sim-status').filter({hasText:/Saved/}).waitFor({timeout:8000});
  if(process.env.SIM_SHOT) await page.screenshot({path:process.env.SIM_SHOT});
  await closeApp(app);
  const reopened = await c.launch(file);
  const restored = await c.page(reopened,'cad');
  await restored.waitForFunction(()=>document.querySelector('#pt-select')?.value==='structural');
  assert.equal(await restored.locator('#pt-materials .pt-assign-path').first().textContent(),'Body');
});
