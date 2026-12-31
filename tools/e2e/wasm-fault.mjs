// A memory fault in a WebAssembly kernel is an error, not the end of the app.
import { scenario, assert } from './context.mjs';
await scenario('wasm-fault', async c => {
  const app = await c.launch();
  await c.page(app, 'home');
  // (module (memory 1) (func (export "f") (result i32) (i32.load (i32.const -16)))), run in a worker like the CAD kernel
  const message = await app.evaluate(() => new Promise((resolve, reject) => {
    const { Worker } = process.mainModule.require('node:worker_threads');
    const worker = new Worker(`
      const bytes = new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,3,2,1,0,5,3,1,0,1,7,5,1,1,102,0,0,10,9,1,7,0,65,112,40,2,0,11]);
      try { new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.f(); }
      catch (err) { require('node:worker_threads').parentPort.postMessage(String(err)); }`, { eval: true });
    worker.on('message', resolve); worker.on('error', reject);
  }));
  assert.match(message, /memory access out of bounds/);
  assert.ok(app.windows().length > 0);
});
