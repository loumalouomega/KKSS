// Measure cold indexing, cache reload, incremental refresh and query latency on
// 50,000 multilingual vault notes (roadmap item: Incremental vault index).
import { buildSync } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "kkss-vault-bench-"));
const bundle = join(dir, "bench.mjs");
try {
  buildSync({ entryPoints: ["tools/bench-vault-index.ts"], bundle: true, platform: "node", format: "esm", outfile: bundle });
  const root = join(dir, "vault");
  const cache = join(dir, "cache", "index.json");
  execFileSync(process.execPath, [bundle, "setup", root, cache], { stdio: "inherit" });
  const output = execFileSync(process.execPath, [bundle, "run", root, cache], { encoding: "utf8" });
  process.stdout.write(output);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
