/**
 * Packs: a team's reusable data files as one archive with a manifest.
 *
 * Data only. A pack can hold material libraries and mesh preset libraries,
 * never a problemtype, macro or any other file that runs. Nothing is written
 * unless the whole pack can be: no file is ever overwritten.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { textFile, zipStore } from "../diagnosticsCore";
import type { AppTool } from "../chat/appTools";
import { writeFileAtomic } from "../atomicWrite";
import { readZip, safeRelative } from "./projectArchive";

export interface PackManifest {
  kind: "kkss-pack";
  format: 1;
  name: string;
  version: string;
  licence: string;
  minimumKkss: string;
  requires: string[];
  files: { path: string; sha256: string; bytes: number }[];
}

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** The only places a pack may put files. */
export const packPath = (rel: string): boolean =>
  safeRelative(rel) === rel && (/^\.kratos\/materials\/(?:[\w .-]+\/)*[\w .-]+\.json$/.test(rel) || rel === "cad-preview-mesh-presets.json");

export function newerThan(required: string, current: string): boolean {
  const a = required.split(".").map(Number), b = current.split("-")[0]!.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

export function parseManifest(raw: unknown): PackManifest {
  const m = raw as Partial<PackManifest> | null;
  if (!m || m.kind !== "kkss-pack" || m.format !== 1) throw new Error("This is not a KKSS pack.");
  if (!NAME.test(String(m.name))) throw new Error("A pack name is lower-case letters, digits and dashes.");
  if (!VERSION.test(String(m.version)) || !VERSION.test(String(m.minimumKkss))) throw new Error("Pack versions look like 1.2.3.");
  if (typeof m.licence !== "string" || !m.licence.trim()) throw new Error("The pack does not state a licence.");
  if (!Array.isArray(m.requires) || !m.requires.every(r => typeof r === "string" && NAME.test(r))) throw new Error("Invalid pack dependencies.");
  if (!Array.isArray(m.files) || !m.files.length) throw new Error("The pack holds no files.");
  for (const f of m.files) if (!f || typeof f.sha256 !== "string" || !packPath(String(f.path))) throw new Error(`A pack cannot hold "${String(f?.path)}": only material and mesh preset libraries.`);
  return m as PackManifest;
}

export function openPack(bytes: Uint8Array): { manifest: PackManifest; files: Map<string, Uint8Array> } {
  const zip = readZip(bytes, { maxMembers: 2000, maxTotalBytes: 64 * 1024 ** 2 });
  if (zip.unsafeMembers.length) throw new Error(`The pack holds unsafe members: ${zip.unsafeMembers.join(", ")}`);
  const head = zip.members.get("manifest.json");
  if (!head) throw new Error("This is not a KKSS pack.");
  const manifest = parseManifest(JSON.parse(new TextDecoder().decode(head)));
  const files = new Map<string, Uint8Array>();
  for (const f of manifest.files) {
    const data = zip.members.get(`files/${f.path}`);
    if (!data || sha256(data) !== f.sha256) throw new Error(`The pack is damaged: ${f.path} is missing or changed.`);
    files.set(f.path, data);
  }
  if (zip.members.size !== files.size + 1) throw new Error("The pack holds files its manifest does not list.");
  return { manifest, files };
}

const recordFile = (root: string, name: string) => path.join(root, ".kkss", "packs", `${name}.json`);

export async function installedPacks(root: string): Promise<PackManifest[]> {
  const dir = path.join(root, ".kkss", "packs");
  const names = (await fs.readdir(dir).catch(() => [])).filter(n => n.endsWith(".json")).sort();
  return Promise.all(names.map(async n => parseManifest(JSON.parse(await fs.readFile(path.join(dir, n), "utf8")))));
}

export async function exportPack(root: string, meta: Omit<PackManifest, "kind" | "format" | "files">, files: string[], out: string): Promise<PackManifest> {
  const members: { name: string; data: Uint8Array }[] = [];
  const listed: PackManifest["files"] = [];
  for (const rel of [...new Set(files)]) {
    if (!packPath(rel)) throw new Error(`A pack cannot hold "${rel}": only material and mesh preset libraries.`);
    const data = await fs.readFile(path.join(root, rel));
    members.push({ name: `files/${rel}`, data });
    listed.push({ path: rel, sha256: sha256(data), bytes: data.length });
  }
  const manifest = parseManifest({ kind: "kkss-pack", format: 1, ...meta, files: listed });
  if (!out.toLowerCase().endsWith(".zip")) throw new Error("outputPath must end in .zip.");
  if (await fs.access(out).then(() => true, () => false)) throw new Error("The output file already exists.");
  await writeFileAtomic(out, zipStore([textFile("manifest.json", JSON.stringify(manifest, null, 2)), ...members]));
  return manifest;
}

export async function installPack(root: string, bytes: Uint8Array, kkssVersion: string): Promise<PackManifest> {
  const { manifest, files } = openPack(bytes);
  if (newerThan(manifest.minimumKkss, kkssVersion)) throw new Error(`This pack needs KKSS ${manifest.minimumKkss} or newer.`);
  const installed = new Set((await installedPacks(root)).map(p => p.name));
  if (installed.has(manifest.name)) throw new Error(`"${manifest.name}" is already installed: remove it first.`);
  const missing = manifest.requires.filter(r => !installed.has(r));
  if (missing.length) throw new Error(`Install these packs first: ${missing.join(", ")}.`);
  const taken = [];
  for (const rel of files.keys()) if (await fs.access(path.join(root, rel)).then(() => true, () => false)) taken.push(rel);
  if (taken.length) throw new Error(`Nothing was installed. These files already exist: ${taken.join(", ")}.`);
  for (const [rel, data] of files) await writeFileAtomic(path.join(root, rel), data);
  await writeFileAtomic(recordFile(root, manifest.name), JSON.stringify(manifest, null, 2));
  return manifest;
}

/** Deletes a pack's files. One changed since it was installed is kept and named. */
export async function removePack(root: string, name: string): Promise<{ removed: string[]; kept: string[] }> {
  const packs = await installedPacks(root);
  const pack = packs.find(p => p.name === name);
  if (!pack) throw new Error(`"${name}" is not installed.`);
  const needed = packs.filter(p => p.requires.includes(name)).map(p => p.name);
  if (needed.length) throw new Error(`Remove these first, they need it: ${needed.join(", ")}.`);
  const removed: string[] = [], kept: string[] = [];
  for (const f of pack.files) {
    const file = path.join(root, f.path);
    const data = await fs.readFile(file).catch(() => undefined);
    if (!data) continue;
    if (sha256(data) !== f.sha256) { kept.push(f.path); continue; }
    await fs.rm(file);
    removed.push(f.path);
  }
  await fs.rm(recordFile(root, name));
  return { removed, kept };
}

export function packTools(projectRoot: () => string | undefined, kkssVersion: string): AppTool[] {
  const root = () => {
    const dir = projectRoot();
    if (!dir) throw new Error("Open a project folder first.");
    return dir;
  };
  const str = { type: "string", minLength: 1 };
  const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[], invoke: (args: Record<string, unknown>) => Promise<unknown>): AppTool =>
    ({ name: `app__${name}`, description, inputSchema: { type: "object", additionalProperties: false, properties, required }, invoke });
  return [
    tool("pack_list", "Read-only: the data packs installed in this project.", {}, [], async () => ({ packs: await installedPacks(root()) })),
    tool("pack_inspect", "Read-only: what a pack file holds (name, version, licence, files), verifying its checksums. Installs nothing.", { path: str }, ["path"], async args => openPack(await fs.readFile(String(args.path))).manifest),
    tool("pack_export", "Write a .zip pack of material libraries (.kratos/materials/*.json) and the mesh preset library from the project. Data files only, never problemtypes or macros. Refuses to overwrite.", { name: str, version: str, licence: str, minimumKkss: str, requires: { type: "array", items: str }, files: { type: "array", minItems: 1, items: str }, outputPath: str }, ["name", "version", "licence", "files", "outputPath"], args =>
      exportPack(root(), { name: String(args.name), version: String(args.version), licence: String(args.licence), minimumKkss: typeof args.minimumKkss === "string" ? args.minimumKkss : kkssVersion.split("-")[0]!, requires: Array.isArray(args.requires) ? args.requires.map(String) : [] }, (args.files as unknown[]).map(String), path.resolve(String(args.outputPath)))),
    tool("pack_install", "Install a data pack into the project. Refused as a whole if it needs a newer KKSS or another pack, holds anything but data libraries, or would overwrite a file.", { path: str }, ["path"], async args => installPack(root(), await fs.readFile(String(args.path)), kkssVersion)),
    tool("pack_remove", "Remove an installed pack. Files changed since it was installed are kept and named.", { name: str }, ["name"], args => removePack(root(), String(args.name))),
  ];
}
