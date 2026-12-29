// Run with Node 24. Time packing and result ownership, not just the kernel.
import assert from 'node:assert/strict';
import { cpus } from 'node:os';
const start = performance.now();
const { signedDoubleAreas } = await import('kkss-common/node');
console.log(process.version, cpus()[0].model, 'cold ms', performance.now() - start);
function scalar(ring) {
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x,y] = ring[i], [u,v] = ring[(i+1)%ring.length];
    total += x*v - y*u;
  }
  return total;
}
function batch(rings) {
  const offsets = new Uint32Array(rings.length + 1);
  for (let i=0; i<rings.length; i++) offsets[i+1] = offsets[i]+rings[i].length;
  const xy = new Float64Array(2*offsets[rings.length]);
  let k=0;
  for (const ring of rings) for (const p of ring) {
    xy[k++] = p[0];
    xy[k++] = p[1];
  }
  return signedDoubleAreas(xy,offsets);
}
function measure(fn) {
  const samples = [];
  for(let i=0;i<25;i++){
    const t = performance.now();
    const result = fn();
    if (i>=5) samples.push(performance.now()-t);
    assert.ok(result[0]>0);
  }
  samples.sort((a,b)=>a-b);
  return [samples[10],samples[18]].map(x=>x.toFixed(4));
}
for (const count of [1,100,10000]) for (const size of [4,32,128]){
  const rings = Array.from({length:count},(_,i)=>Array.from({length:size},(_,j)=>{
    const angle = 2*Math.PI*j/size;
    return [i+Math.cos(angle),Math.sin(angle)];
  }));
  const xy = Float64Array.from(rings.flat(2));
  const offsets = Uint32Array.from({length:count+1},(_,i)=>i*size);
  assert.deepEqual([...batch(rings)],rings.map(scalar));
  console.log(count,size,'median/p95 ms', 'scalar',measure(()=>rings.map(scalar)),
    'packed on demand',measure(()=>batch(rings)), 'prepacked',measure(()=>signedDoubleAreas(xy,offsets)));
}
