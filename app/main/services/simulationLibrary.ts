import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { parseCaseJson, caseFilePath } from "../../../mesh-host/src/problemtype/caseFile";
import { starters } from "../../shared/simulationStarters";
import { t } from "../../shared/i18n";
import { sidecarNamesFor } from "./cloud/cachePathCore";
import { planExample } from "./examplesCore";
import { readAsset } from "./sharedAssets";
import type { Project, Reference, Json } from "./workflows/contracts";
import { fingerprint, parseProject } from "./workflows/project";
import { buildArchive, collectProjectReferences, packagedProject, planUnpack, readZip, safeRelative, sha256 } from "./workflows/projectArchive";
import { presetArchiveFiles } from "./workflows/materialsList";

const metadata = ".kkss/project.json";
const limit = 128 * 1024 * 1024;
const maxFiles = 5000;
const archiveName = /^hub-([A-Za-z0-9_-]{1,60})-v(\d{1,4}\.\d{1,4}\.\d{1,4})-([a-f0-9]{64})\.kkss\.zip$/;
type File = { path: string; data: Uint8Array };

export function inside(parent: string, child: string) {
  const rel = relative(parent, child);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}

function checkPath(path: string) {
  if (safeRelative(path) !== path || path.split("/").some(part =>
    part === "." || /[:<>|?*"\x00-\x1f]|[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part) ||
    (part.startsWith(".") && ![".kkss", ".kratos"].includes(part))) ||
    (path.startsWith(".kkss/") && path !== metadata && !path.startsWith(".kkss/runs/")) ||
    (path.startsWith(".kratos/") && !path.startsWith(".kratos/materials/")))
    throw new Error(t("Unsupported project path: {0}", { 0: path }));
}

async function localPath(root: string, path: string) {
  checkPath(path);
  const target = join(root, path);
  if (await realpath(target) !== target) throw new Error(t("Linked files are excluded: {0}", { 0: path }));
  return target;
}

// Run files are historical evidence. Never transfer live work or a dispatch queue.
function verifyProject(project: Project, files: Map<string, Uint8Array>) {
  if (!project.studies.length || project.queue.tasks.length || !project.queue.paused || project.activeRunId)
    throw new Error(t("A shared project needs a saved study and an empty, paused queue."));
  const refs = collectProjectReferences(project, true).map(item => item.ref);
  for (const study of project.studies) {
    if (study.intent?.manifest) refs.push(study.intent.manifest);
    if (study.handoff?.source) refs.push(study.handoff.source);
    if (study.runs.some(run => !["succeeded", "failed", "cancelled", "blocked"].includes(run.state)))
      throw new Error(t("Finish the runs or turn off run history."));
  }
  for (const ref of refs) {
    const data = files.get(ref.path);
    if (ref.kind !== "project" || !data || sha256(data) !== ref.revision)
      throw new Error(t("Missing, external or stale input: {0}", { 0: ref.path }));
  }
}

export async function listSimulations(room: string) {
  return (await readdir(room)).sort().flatMap(file => {
    const m = archiveName.exec(file);
    return m ? [{ file, name: m[1], version: m[2], digest: m[3] }] : [];
  });
}

function describe(project: Project, files: File[], bytes: Uint8Array, file: string) {
  return { file, digest: sha256(bytes), bytes: bytes.length, files: files.map(f => f.path),
    studies: project.studies.map(s => s.name), runs: project.studies.reduce((sum,s) => sum + s.runs.length, 0) };
}
export type SimulationPreview = ReturnType<typeof describe>;

export async function prepareSimulation(root: string, version: string, runs: boolean, extras: string[], materials: string[], generated: string) {
  if (typeof version !== "string" || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version))
    throw new Error(t("Use a version like 1.0.0."));
  root = await realpath(root);
  const raw = await readAsset(await localPath(root, metadata).catch(error => {
    if (error.code === "ENOENT") throw new Error(t("Create a study on Home or open a simulation starter first."));
    throw error;
  }), limit);
  const project = packagedProject(parseProject(JSON.parse(raw.toString("utf8"))), runs);
  project.queue = { paused: true, tasks: [] };
  const members = new Map<string, Uint8Array>();
  const json = Buffer.from(JSON.stringify(project, null, 2) + "\n");
  members.set(metadata, json);
  let remaining = limit - json.length;
  async function add(path: string, optional = false) {
    if (members.has(path)) return;
    if (members.size >= maxFiles) throw new Error(t("Project exceeds 5,000 files."));
    try {
      const file = await localPath(root, path);
      if ((await lstat(file)).size > remaining) throw new Error(t("Project exceeds 128 MiB."));
      const data = await readAsset(file, remaining, true);
      members.set(path, data);
      remaining -= data.length;
    } catch (error) {
      if (!optional || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  for (const { ref } of collectProjectReferences(project, runs)) {
    if (ref.kind !== "project") throw new Error(t("Missing, external or stale input: {0}", { 0: ref.path }));
    await add(ref.path);
  }
  const walk = async (dir: string): Promise<void> => {
    const source = await localPath(root, dir);
    for (const entry of await readdir(source, { withFileTypes: true })) {
      const path = dir + "/" + entry.name;
      if (entry.isDirectory()) await walk(path);
      else await add(path);
    }
  };
  for (const study of project.studies) {
    for (const ref of [study.intent?.manifest, study.handoff?.source]) if (ref?.kind === "project") await add(ref.path);
    for (const ref of [study.source, study.mesh]) {
      if (!ref) continue;
      const folder = dirname(ref.path);
      const prefix = folder === "." ? "" : folder + "/";
      for (const name of sidecarNamesFor(basename(ref.path))) {
        if (!name.endsWith(".kratosrun.json")) await add(prefix + name, true);
      }
      if (ref === study.mesh) await add(prefix + basename(caseFilePath(basename(ref.path))), true);
    }
    for (const run of study.runs) await walk(run.directory);
  }
  for (const path of presetArchiveFiles(root, materials)) await add(path);
  // Standard solver inputs alongside the working documents, plus any
  // application-specific inputs the publisher selects in the native picker.
  for (const entry of await readdir(root)) {
    if (/^(ProjectParameters\.json|[\w-]*Materials\.json|MainKratos[\w-]*\.py|mesh_case\.mdpa|LICENSE|README\.txt|recipe\.json|verification\.json)$/i.test(entry))
      await add(entry);
  }
  for (const path of extras) await add(path);
  verifyProject(project, members);
  const files = [...members.keys()].sort().map(path => ({ path, data: members.get(path)! }));
  const bytes = buildArchive(project, files, [], runs, generated);
  if (bytes.length > limit) throw new Error(t("Project exceeds 128 MiB."));
  const name = basename(root).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60);
  const file = `hub-${name}-v${version}-${sha256(bytes)}.kkss.zip`;
  return { bytes, preview: describe(project, files, bytes, file) };
}

export async function inspectSimulation(room: string, file: string) {
  const match = typeof file === "string" && archiveName.exec(file);
  if (!match) throw new Error(t("Invalid project package."));
  const bytes = await readAsset(join(room, file), limit);
  if (sha256(bytes) !== match[3]) throw new Error(t("Checksum mismatch. Check the source and retry after sync."));
  const zip = readZip(bytes, { maxMembers: maxFiles + 1, maxTotalBytes: limit });
  const plan = planUnpack(zip.members, () => false);
  const seen = new Set<string>();
  for (const f of plan.files) {
    checkPath(f.path);
    seen.add(f.path.toLowerCase());
  }
  if (zip.unsafeMembers.length || plan.problems.length || seen.size !== plan.files.length ||
    plan.files.length + 1 !== zip.members.size || !seen.has(metadata) || plan.manifest.external.length)
    throw new Error(t("Invalid project package."));
  const data = new Map(plan.files.map(f => [f.path, f.data]));
  const project = parseProject(JSON.parse(new TextDecoder().decode(data.get(metadata))));
  if (project.id !== plan.manifest.projectId) throw new Error(t("Invalid project package."));
  verifyProject(project, data);
  return { name: match[1] + "-v" + match[2], files: plan.files, preview: describe(project, plan.files, bytes, file) };
}

/** Write only in a newly allocated folder, never merge or select it automatically. */
export async function restoreSimulation(parent: string, name: string, files: File[]) {
  if (!/^[\w.-]+$/.test(name)) throw new Error(t("Invalid project package."));
  const dest = await mkdtemp(join(parent, name + "-"));
  try {
    for (const file of files) {
      checkPath(file.path);
      const target = join(dest, file.path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.data, { flag: "wx" });
    }
    return dest;
  } catch (err) {
    await rm(dest, { recursive: true, force: true });
    throw err;
  }
}

/** Build a guided study on the shipped, version-controlled tutorial files. */
export async function starterProject(dir: string, id: string) {
  const starter = starters.find(s => s.id === id);
  if (!starter) throw new Error(t("Invalid project package."));
  const plan = planExample(id, await readFile(join(dir, id + ".zip")));
  const files = plan.files.map(f => ({ path: f.rel.slice(id.length + 1), data: f.data }));
  const data = new Map(files.map(f => [f.path, f.data]));
  const ref = (path: string): Reference => ({ path, kind: "project", revision: sha256(data.get(path)!) });
  const source = ref(plan.entry.slice(id.length + 1)), mesh = ref("mesh.mdpa");
  const state = parseCaseJson(new TextDecoder().decode(data.get("mesh.kratoscase.json"))).state;
  if (!state) throw new Error(t("Invalid project package."));
  const studyId = randomUUID();
  const project: Project = { version: 1, id: randomUUID(), revision: 1, activeStudyId: studyId,
    studies: [{ id: studyId, name: t(starter.label), source, mesh, meshing: {}, meshSourceRevision: source.revision,
      meshOptionsRevision: fingerprint({}), caseSettings: JSON.parse(JSON.stringify(state)) as Json,
      caseMeshRevision: mesh.revision, runs: [] }], queue: { paused: true, tasks: [] } };
  files.push({ path: metadata, data: Buffer.from(JSON.stringify(project, null, 2) + "\n") });
  return files;
}
