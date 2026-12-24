/**
 * One package a colleague can check offline: the run's report, the exact inputs
 * and results it was made from, and a SHA-256 for each file.
 *
 * Refused when any referenced file is gone or changed, naming it. Machine paths
 * are replaced in the report, and nothing else from the project is packed.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { redactPaths, zipStore } from "../diagnosticsCore";
import type { Reference, Run } from "./contracts";
import { resolveReference } from "./project";

export interface BundleRun { run: Run; source: Reference; review: unknown; html: string }
export interface Bundled { path: string; role: string; sha256: string; bytes: number }

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const LIMIT = 2 ** 31 - 2 ** 24;

export async function buildBundle(root: string, home: string, runs: readonly BundleRun[]): Promise<{ zip: Uint8Array; files: Bundled[] }> {
  const redaction = { home, tmp: "" };
  const clean = (text: string) => redactPaths(text.split(root).join("<project>"), redaction);
  const members: { name: string; data: Uint8Array }[] = [];
  const files: Bundled[] = [];
  const add = (name: string, role: string, data: Uint8Array) => {
    members.push({ name, data });
    files.push({ path: name, role, sha256: sha256(data), bytes: data.length });
  };
  let total = 0;
  for (const { run, source, review, html } of runs) {
    const folder = `run-${run.id.replace(/[^\w-]/g, "").slice(0, 8)}`;
    const referenced: { role: string; reference: Reference }[] = [{ role: "source", reference: source }, ...run.artifacts];
    const names = new Set<string>();
    for (const { role, reference } of referenced) {
      const shown = path.basename(reference.path);
      let data: Uint8Array;
      try { data = await fs.readFile(resolveReference(root, reference)); }
      catch { throw new Error(`Refused: ${shown} (${role}) is missing.`); }
      if (sha256(data) !== reference.revision) throw new Error(`Refused: ${shown} (${role}) has changed since it was recorded.`);
      if ((total += data.length) > LIMIT) throw new Error("Refused: the files are too large for one package.");
      let name = shown.replace(/[^\x20-\x7e]/g, "_");
      for (let n = 2; names.has(`${role}/${name}`); n++) name = `${n}-${shown.replace(/[^\x20-\x7e]/g, "_")}`;
      names.add(`${role}/${name}`);
      add(`${folder}/${role.replace(/[^\w-]/g, "_")}/${name}`, role, data);
    }
    add(`${folder}/report.html`, "report", new TextEncoder().encode(clean(html)));
    add(`${folder}/report.json`, "report", new TextEncoder().encode(clean(JSON.stringify(review, null, 2)) + "\n"));
  }
  const readme = "Open report.html in each run folder. To check the files against this package, compare each SHA-256 with manifest.json (for example: sha256sum <file>).\nThe checksums show the files belong together, not that the result is correct.\n";
  const manifest = JSON.stringify({ version: 1, files }, null, 2) + "\n";
  members.push({ name: "README.txt", data: new TextEncoder().encode(readme) }, { name: "manifest.json", data: new TextEncoder().encode(manifest) });
  return { zip: zipStore(members), files };
}
