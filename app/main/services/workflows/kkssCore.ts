import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Core {
  memory: WebAssembly.Memory;
  reserve(doubles: number): number;
  output(): number;
  guard(bytes: number, adapterLength: number): number;
  envelope(width: number): number;
}

let instance: Core | null | undefined;
// Calls are synchronous. Rust may grow memory on every call, so never cache
// views and copy results before returning them to another consumer.
function compute(run: (core: Core) => number): Float64Array | undefined {
  if (instance === null) return undefined;
  try {
    if (!instance) {
      const module = new WebAssembly.Module(readFileSync(join(__dirname, 'kkss_core.wasm')));
      instance = new WebAssembly.Instance(module).exports as unknown as Core;
    }
    const length = run(instance);
    if (length < 0) return undefined;
    return new Float64Array(instance.memory.buffer, instance.output(), length).slice();
  } catch {
    instance = null; // Never reuse a trapped instance.
    return undefined;
  }
}

/** Interleaved iteration/residual values. NaN marks a missing residual. */
export function guardPairs(text: string, adapter: string): Float64Array | undefined {
  return compute(core => {
    const prefix = Buffer.byteLength(adapter);
    const bytes = prefix + Buffer.byteLength(text);
    const ptr = core.reserve(Math.ceil(bytes / 8));
    const input = Buffer.from(core.memory.buffer, ptr, bytes);
    input.write(adapter);
    input.write(text, prefix);
    return core.guard(bytes, prefix);
  });
}

export function wasmEnvelope(values: Float64Array, width: number): Float64Array | undefined {
  return compute(core => {
    const ptr = core.reserve(values.length);
    new Float64Array(core.memory.buffer, ptr, values.length).set(values);
    return core.envelope(width);
  });
}
