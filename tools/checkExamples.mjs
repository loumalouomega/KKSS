/**
 * Publication integrity of the downloadable examples, run before every docs
 * build (`doc/package.json`) and in `npm test`. It says nothing about solver
 * results; verification stays with the tutorial pipeline.
 *
 *   node tools/checkExamples.mjs           check
 *   node tools/checkExamples.mjs --write   regenerate doc/public/examples/manifest.json
 *
 * The committed manifest lists each case's files, so a removed input or a
 * changed static upstream README shows up until someone regenerates it on
 * purpose. Tutorial zips must hold exactly the bytes of their folders, every
 * case needs its attribution, and every /examples/ link in the docs must
 * resolve.
 */
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

const sha = (data) => crypto.createHash("sha256").update(data).digest("hex");

/** Members of a zip through its central directory (stored or deflate only). */
export function readZipMembers(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip file");
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const members = new Map();
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("bad zip directory");
    const method = buffer.readUInt16LE(offset + 10);
    const size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extra = buffer.readUInt16LE(offset + 30);
    const comment = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const raw = buffer.subarray(start, start + size);
    if (!name.endsWith("/")) {
      members.set(name, method === 8 ? zlib.inflateRawSync(raw) : method === 0 ? raw : null);
    }
    offset += 46 + nameLength + extra + comment;
  }
  return members;
}

function files(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? files(full, base) : [path.relative(base, full).split(path.sep).join("/")];
  }).sort();
}

const subdirs = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [];

/** The manifest as the tree stands now. */
export function buildManifest(examples) {
  const cases = [];
  for (const group of ["tutorials", "kratos", "kratos-upstream"]) {
    for (const id of subdirs(path.join(examples, group))) {
      const dir = path.join(examples, group, id);
      const list = files(dir);
      const zip = group === "tutorials" && fs.existsSync(path.join(examples, group, `${id}.zip`)) ? `${group}/${id}.zip` : undefined;
      // Upstream READMEs are published as their authors wrote them.
      const pinned = group === "kratos-upstream"
        ? Object.fromEntries(list.filter((f) => /(^|\/)README\.md$/i.test(f)).map((f) => [f, sha(fs.readFileSync(path.join(dir, f)))]))
        : {};
      cases.push({ id: `${group}/${id}`, files: list, ...(zip ? { zip } : {}), ...(Object.keys(pinned).length ? { pinned } : {}) });
    }
  }
  return { version: 1, cases };
}

function checkCase(examples, entry, problems) {
  const dir = path.join(examples, ...entry.id.split("/"));
  const present = fs.existsSync(dir) ? new Set(files(dir)) : new Set();
  if (!present.size) return problems.push(`${entry.id}: the case folder is missing`);
  for (const file of entry.files) if (!present.has(file)) problems.push(`${entry.id}: missing file ${file}`);
  for (const file of present) if (!entry.files.includes(file)) problems.push(`${entry.id}: ${file} is not in the manifest (regenerate with --write)`);
  for (const [file, hash] of Object.entries(entry.pinned ?? {})) {
    if (present.has(file) && sha(fs.readFileSync(path.join(dir, file))) !== hash) problems.push(`${entry.id}: the upstream ${file} was modified`);
  }
  if (!entry.zip) return;
  const zipPath = path.join(examples, entry.zip);
  if (!fs.existsSync(zipPath)) return problems.push(`${entry.id}: missing download ${entry.zip}`);
  const members = readZipMembers(fs.readFileSync(zipPath));
  const prefix = `${entry.id.split("/")[1]}/`;
  for (const file of entry.files) {
    const data = members.get(prefix + file);
    if (!data) problems.push(`${entry.id}: ${entry.zip} lacks ${file}`);
    else if (present.has(file) && !data.equals(fs.readFileSync(path.join(dir, file)))) problems.push(`${entry.id}: ${file} differs between the folder and ${entry.zip}`);
  }
}

function checkAttribution(examples, manifest, problems) {
  const has = (...parts) => fs.existsSync(path.join(examples, ...parts));
  if (!has("tutorials", "LICENSE")) problems.push("tutorials: missing attribution file tutorials/LICENSE");
  if (!has("kratos", "LICENSE") || !has("kratos", "NOTICE.md")) problems.push("kratos: missing attribution file kratos/LICENSE or kratos/NOTICE.md");
  if (!has("kratos-upstream", "LICENSE")) problems.push("kratos-upstream: missing attribution file kratos-upstream/LICENSE");
  for (const entry of manifest.cases) {
    if (entry.zip && !entry.files.includes("LICENSE")) problems.push(`${entry.id}: missing attribution (LICENSE)`);
  }
  const upstreamFile = path.join(examples, "kratos-upstream", "manifest.json");
  if (!fs.existsSync(upstreamFile)) return problems.push("kratos-upstream: missing manifest.json");
  const upstream = JSON.parse(fs.readFileSync(upstreamFile, "utf8"));
  if (!upstream.upstream || !upstream.commit) problems.push("kratos-upstream: manifest.json lacks the upstream repository or commit");
  const listed = new Set((upstream.cases ?? []).map((c) => `kratos-upstream/${c.id}`));
  for (const c of upstream.cases ?? []) if (!c.from || !c.title) problems.push(`kratos-upstream/${c.id}: manifest.json lacks its title or source path`);
  for (const entry of manifest.cases) {
    if (entry.id.startsWith("kratos-upstream/") && !listed.has(entry.id)) problems.push(`${entry.id}: not attributed in kratos-upstream/manifest.json`);
  }
}

function checkLinks(docRoot, examples, problems) {
  for (const file of files(docRoot).filter((f) => f.endsWith(".md") && !f.startsWith("public/") && !f.startsWith("node_modules/") && !f.startsWith(".vitepress/"))) {
    const text = fs.readFileSync(path.join(docRoot, file), "utf8");
    for (const match of text.matchAll(/(?:\]\(|href=["'])\/examples\/([^)\s"'#?]+)/g)) {
      const target = path.join(examples, decodeURIComponent(match[1]));
      if (!fs.existsSync(target)) problems.push(`${file}: broken download link /examples/${match[1]}`);
    }
  }
}

export function checkExamples(docRoot) {
  const examples = path.join(docRoot, "public", "examples");
  const problems = [];
  const manifestPath = path.join(examples, "manifest.json");
  if (!fs.existsSync(manifestPath)) return ["missing doc/public/examples/manifest.json (run with --write)"];
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const known = new Set(manifest.cases.map((c) => c.id));
  for (const entry of buildManifest(examples).cases) if (!known.has(entry.id)) problems.push(`${entry.id}: case is not in the manifest (regenerate with --write)`);
  for (const entry of manifest.cases) checkCase(examples, entry, problems);
  const bundle = path.join(examples, "tutorials", "tutorial-cases.zip");
  if (fs.existsSync(bundle)) {
    for (const [name, data] of readZipMembers(fs.readFileSync(bundle))) {
      const source = path.join(examples, "tutorials", name);
      if (!fs.existsSync(source)) problems.push(`tutorials/tutorial-cases.zip: ${name} has no matching file`);
      else if (!data?.equals(fs.readFileSync(source))) problems.push(`tutorials/tutorial-cases.zip: ${name} differs from the case folder`);
    }
  }
  checkAttribution(examples, manifest, problems);
  checkLinks(docRoot, examples, problems);
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const docRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "doc");
  if (process.argv.includes("--write")) {
    const manifest = buildManifest(path.join(docRoot, "public", "examples"));
    fs.writeFileSync(path.join(docRoot, "public", "examples", "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    console.log(`Wrote ${manifest.cases.length} cases.`);
  }
  const problems = checkExamples(docRoot);
  for (const problem of problems) console.error(`examples: ${problem}`);
  if (problems.length) process.exit(1);
  console.log("examples: all downloadable cases are complete and attributed.");
}
