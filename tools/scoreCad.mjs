// Scores generated CAD models against reference shapes, for judging a change of
// prompt, tool or model. It builds nothing and calls no language model: put one
// STEP per case in <folder>/reference and the assistant's in <folder>/candidate.
//
//   npm run build:app && node tools/scoreCad.mjs <folder> [--model NAME] [--provider NAME]
//
// <folder>/excluded.json ({"case": "why its reference is wrong or ambiguous"})
// keeps those cases out of the score.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export const DISTANCE_MM = 0.2;
export const VOLUME_PERCENT = 0.5;

/** A match needs both: the surfaces within 0.2 mm, and the same volume (a small scale moves no surface that far). */
export function verdict(referenceVolume, candidateVolume, distance) {
  const volume = Math.abs(candidateVolume - referenceVolume) / Math.abs(referenceVolume) * 100;
  const why = [];
  if (!(distance <= DISTANCE_MM)) why.push(`surfaces ${Number(distance.toPrecision(3))} mm apart`);
  if (!(volume <= VOLUME_PERCENT)) why.push(`volume off by ${Number(volume.toPrecision(3))}%`);
  return { match: !why.length, distanceMm: distance, volumePercent: volume, why: why.join(", ") };
}

export async function score(folder, runtime = path.join(import.meta.dirname, "..", "out", "cad-runtime")) {
  const server = path.join(runtime, "dist", "mcp-server.js");
  if (!fs.existsSync(server)) throw new Error("Build first: npm run build:app");
  const excluded = fs.existsSync(path.join(folder, "excluded.json")) ? JSON.parse(fs.readFileSync(path.join(folder, "excluded.json"), "utf8")) : {};
  const references = fs.readdirSync(path.join(folder, "reference")).filter(f => /\.st(e)?p$/i.test(f)).sort();
  if (!references.length) throw new Error(`No STEP files in ${path.join(folder, "reference")}.`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-score-"));
  const client = new Client({ name: "score-cad", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], env: { ...process.env, CAD_PREVIEW_ROOT: runtime }, stderr: "ignore" }));
  const call = async (name, args) => {
    const out = await client.callTool({ name, arguments: args });
    const text = out.content.find(c => c.type === "text")?.text ?? "";
    if (out.isError) throw new Error(text.slice(0, 200));
    const value = JSON.parse(text);
    if (value.supported === false) throw new Error(value.warnings?.join(" ") || `${name} is not supported for this file.`);
    return value;
  };
  const volumeOf = async file => (await call("get_mass_properties", { path: file })).volume;
  const surface = async (file, name, size) => {
    const copy = path.join(work, `${name}.step`);
    fs.copyFileSync(file, copy);
    // Edits not yet saved into the file are part of the model.
    if (fs.existsSync(`${file}.edits.json`)) fs.copyFileSync(`${file}.edits.json`, `${copy}.edits.json`);
    await call("export_mesh", { path: copy, format: "stl", outputPath: `${copy}.stl`, options: { dimension: 2, sizeMax: size } });
    return `${copy}.stl`;
  };
  const cases = [];
  try {
    for (const file of references) {
      const name = file.replace(/\.[^.]+$/, "");
      if (excluded[name]) { cases.push({ name, excluded: String(excluded[name]) }); continue; }
      const reference = path.join(folder, "reference", file), candidate = path.join(folder, "candidate", file);
      // A model the assistant did not finish counts as a miss.
      if (!fs.existsSync(candidate)) { cases.push({ name, match: false, why: "no model was made" }); continue; }
      let volume;
      try { volume = await volumeOf(reference); } catch (error) { cases.push({ name, excluded: `the reference could not be read: ${error.message}` }); continue; }
      try {
        const size = Math.min(2, Math.max(0.1, Math.cbrt(Math.abs(volume)) / 20));
        const a = await surface(reference, `${name}-reference`, size), b = await surface(candidate, `${name}-candidate`, size);
        let distance = 0;
        for (const [from, to] of [[a, b], [b, a]]) {
          const d = await call("analyze_deviation", { path: from, referencePath: to });
          distance = Math.max(distance, Math.abs(d.min), Math.abs(d.max));
        }
        cases.push({ name, ...verdict(volume, await volumeOf(candidate), distance) });
      } catch (error) {
        cases.push({ name, match: false, why: `could not be measured: ${error.message}` });
      }
    }
  } finally {
    await client.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  const scored = cases.filter(c => !c.excluded);
  return { matched: scored.filter(c => c.match).length, scored: scored.length, excluded: cases.length - scored.length, cases };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const option = name => { const i = args.indexOf(name); return i < 0 ? "not stated" : args.splice(i, 2)[1]; };
  const model = option("--model"), provider = option("--provider");
  const root = path.join(import.meta.dirname, "..");
  const cadVersion = JSON.parse(fs.readFileSync(path.join(root, "cad", "package.json"), "utf8")).version;
  const result = await score(path.resolve(args[0] ?? "."));
  console.log(JSON.stringify({ provider, model, cadVersion, limits: { distanceMm: DISTANCE_MM, volumePercent: VOLUME_PERCENT }, ...result }, null, 2));
}
