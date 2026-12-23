import { buildSync } from "esbuild";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AnalysisPool, largerThan, pooled, POOLED_VALUES } from "../app/main/services/workflows/analysisPool";
import { analysisTools } from "../app/main/services/workflows/analysisTools";
import { runPreflight } from "../app/main/services/workflows/preflight";
import { analysisArguments } from "../tools/bench-pool-arguments";

const workflows = resolve(__dirname, "../app/main/services/workflows");
let dir: string, file: string;
const pools: AnalysisPool[] = [];
const pool = (options: ConstructorParameters<typeof AnalysisPool>[0] = {}) => {
  const created = new AnalysisPool({ file, ...options });
  pools.push(created);
  return created;
};
const script = (name: string, body: string) => {
  const path = join(dir, name);
  writeFileSync(path, `const { parentPort: port } = require('node:worker_threads');\n${body}`);
  return path;
};
const never = () => { throw new Error("ran inline"); };

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "kkss-pool-"));
  file = join(dir, "worker.js");
  buildSync({ entryPoints: [join(workflows, "workflowAnalysis.worker.ts")], bundle: true, platform: "node", outfile: file, logLevel: "error" });
  copyFileSync(join(workflows, "kkss_core.wasm"), join(dir, "kkss_core.wasm"));
});
afterEach(() => { pools.splice(0).forEach(p => p.dispose()); vi.restoreAllMocks(); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("analysis workers", () => {
  it("gives the inline result for every pooled analysis, with the Rust core loaded", async () => {
    const warn = vi.spyOn(console, "warn");
    const shared = pool({ size: 2 });
    const cases = analysisArguments(0.05);
    const wrapped = analysisTools().filter(tool => /pool\(\)|\.run\(/.test(tool.invoke.toString())).map(tool => tool.name);
    expect(cases.map(c => c.tool.name).sort()).toEqual(wrapped.sort());
    await Promise.all(cases.map(async ({ tool, args }) => {
      const inline = JSON.stringify(await tool.invoke(args));
      expect(await shared.run(tool.name, args, never), tool.name).toBe(inline);
    }));
    const input = {
      caseSettings: { problemtype: "kratos.structural", assignments: [{ conditionId: "displacement", smpPath: "Gone", values: {} }] },
      mdpaText: "Begin Nodes\n1 0 0 0\n2 1 0 0\nEnd Nodes\n",
    };
    expect(JSON.parse(await shared.run("preflight", input, never))).toEqual(JSON.parse(JSON.stringify(runPreflight(input))));
    expect(warn).not.toHaveBeenCalled();
  });

  it("reports validation errors with the same message and stays usable", async () => {
    const shared = pool({ size: 1 });
    const { tool, args } = analysisArguments(0.01)[0];
    const bad = { samples: [1], snCurve: [] };
    const message = await tool.invoke(bad).then(() => "", (error: Error) => error.message);
    expect(message).not.toBe("");
    await expect(shared.run(tool.name, bad, never)).rejects.toThrow(message);
    await expect(shared.run(tool.name, { samples: () => 1 } as never, never)).rejects.toThrow(/could not be cloned/);
    await expect(shared.run(tool.name, args, never)).resolves.toContain("damage");
    expect(shared.workers).toBe(1);
  });

  it("runs calls at the same time and drains a longer queue", async () => {
    // Each worker answers with how many calls were running, seen through shared memory.
    const running = new SharedArrayBuffer(4);
    const overlap = script("overlap.js", `port.postMessage({ ready: true, kernels: true });
      port.on('message', ({ args }) => { const n = new Int32Array(args.running); const now = Atomics.add(n, 0, 1) + 1;
        if (now === 1) Atomics.wait(n, 0, 1, 5000);
        Atomics.notify(n, 0); const seen = Atomics.load(n, 0); setTimeout(() => { Atomics.sub(n, 0, 1); port.postMessage({ text: String(seen) }); }, 20); });`);
    const shared = pool({ file: overlap, size: 2 });
    const seen = await Promise.all(Array.from({ length: 6 }, () => shared.run("x", { running }, never)));
    expect(seen).toHaveLength(6);
    expect(seen).toContain("2");
    expect(shared.workers).toBe(2);
  });

  it("fails only the call whose worker died, without retrying it inline", async () => {
    const crash = script("crash.js", `port.postMessage({ ready: true, kernels: true });
      port.on('message', ({ name }) => { if (name === 'crash') process.exit(3); port.postMessage({ text: name }); });`);
    const shared = pool({ file: crash, size: 1 });
    const inline = vi.fn();
    const results = await Promise.allSettled(["a", "crash", "b", "c"].map(name => shared.run(name, {}, inline)));
    expect(results.map(r => r.status === "fulfilled" ? r.value : (r.reason as Error).message)).toEqual([
      "a", "The analysis worker stopped unexpectedly: the worker exited", "b", "c",
    ]);
    expect(inline).not.toHaveBeenCalled();
  });

  it("runs inline when workers are missing or cannot start", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(pool({ file: join(dir, "missing.js") }).run("x", {}, () => 1)).resolves.toBe("1");
    const broken = pool({ file: script("broken.js", "throw new Error('no');"), size: 1 });
    await expect(Promise.all([broken.run("x", {}, () => 2), broken.run("y", {}, () => undefined)])).resolves.toEqual(["2", "null"]);
    await expect(broken.run("z", {}, async () => { throw new Error("bad input"); })).rejects.toThrow("bad input");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("stops idle workers, starts again, and rejects pending work on dispose", async () => {
    const hang = script("hang.js", "port.postMessage({ ready: true, kernels: true }); port.on('message', ({ name }) => { if (name !== 'hang') port.postMessage({ text: name }); });");
    const shared = pool({ file: hang, size: 1, idleMs: 20 });
    await shared.run("a", {}, never);
    await vi.waitFor(() => expect(shared.workers).toBe(0));
    await expect(shared.run("b", {}, never)).resolves.toBe("b");
    const pending = Promise.allSettled([shared.run("hang", {}, never), shared.run("queued", {}, never)]);
    shared.dispose();
    expect((await pending).map(r => r.status)).toEqual(["rejected", "rejected"]);
    expect(shared.workers).toBe(0);
  });

  it("keeps small inputs inline and returns large ones as text content", async () => {
    const run = vi.fn(async () => "[1]");
    const invoke = vi.fn(async () => 7);
    const tool = pooled({ name: "app__x", description: "", inputSchema: {}, invoke } as never, "large", () => ({ run }) as never);
    expect(await tool.invoke({ values: [1, 2] })).toBe(7);
    expect(run).not.toHaveBeenCalled();
    expect(await tool.invoke({ values: new Array(POOLED_VALUES + 1).fill(0) })).toEqual({ content: [{ type: "text", text: "[1]" }] });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(largerThan({ a: [[1, 2], { b: null }] }, 3)).toBe(false);
    expect(largerThan({ a: [[1, 2], { b: null }, 4] }, 3)).toBe(true);
    expect(largerThan({ csv: "1,2\n".repeat(100) }, 30)).toBe(true);
  });
});
