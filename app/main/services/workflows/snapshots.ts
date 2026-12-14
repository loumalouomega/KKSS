/**
 * Study snapshots under `.kkss/snapshots/<id>/` (pure, Electron-free).
 *
 * Captures the study's store entry, case settings, and source sidecars
 * (`.mesh.json`, `.edits.json`) with SHA-256 hashes and an optional note,
 * without copying meshes or results (which are referenced by revision).
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { hashWriteContent, writeFileAtomic } from "../atomicWrite";
import { CAD_SIDECAR } from "../sidecarSuffixes";
import type { Json, Study } from "./contracts";
import { fileRevision, fingerprint, resolveReference } from "./project";

export interface StudySnapshotManifest {
  version: 1;
  id: string;
  studyId: string;
  studyName: string;
  name: string;
  note?: string;
  auto?: boolean;
  createdAt: number;
  meshRevision?: string;
  meshPath?: string;
  settingsRevision: string;
  hashes: Record<string, string>;
  files: string[];
}

export interface SnapshotListEntry {
  manifest: StudySnapshotManifest;
  meshStatus: "none" | "current" | "changed" | "missing";
  meshStatusDetail?: string;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "snapshot";
}

function diffJsonPaths(before: unknown, after: unknown, prefix = ""): string[] {
  if (fingerprint(before) === fingerprint(after)) return [];
  if (
    before &&
    after &&
    typeof before === "object" &&
    typeof after === "object" &&
    !Array.isArray(before) &&
    !Array.isArray(after)
  ) {
    const b = before as Record<string, unknown>;
    const a = after as Record<string, unknown>;
    const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].sort();
    return keys.flatMap((key) => diffJsonPaths(b[key], a[key], prefix ? `${prefix}.${key}` : key));
  }
  return [prefix || "(root)"];
}

export async function createStudySnapshot(
  projectRoot: string,
  study: Study,
  options: { name: string; note?: string; auto?: boolean; now?: number }
): Promise<StudySnapshotManifest> {
  const now = options.now ?? Date.now();
  const id = `${sanitizeId(options.name)}-${now}`;
  const dir = path.join(projectRoot, ".kkss", "snapshots", id);
  await fs.mkdir(dir, { recursive: true });

  const hashes: Record<string, string> = {};
  const files: string[] = [];

  const writeArtifact = async (relName: string, content: string | Uint8Array): Promise<void> => {
    const dest = path.join(dir, relName);
    await writeFileAtomic(dest, content);
    hashes[relName] = hashWriteContent(content);
    files.push(relName);
  };

  // Store study metadata without copying runs/results.
  const studyEntry: Omit<Study, "runs"> & { runCount: number } = {
    id: study.id,
    name: study.name,
    source: study.source,
    meshing: study.meshing,
    ...(study.mesh ? { mesh: study.mesh } : {}),
    ...(study.meshSourceRevision ? { meshSourceRevision: study.meshSourceRevision } : {}),
    ...(study.meshOptionsRevision ? { meshOptionsRevision: study.meshOptionsRevision } : {}),
    caseSettings: study.caseSettings,
    ...(study.caseMeshRevision ? { caseMeshRevision: study.caseMeshRevision } : {}),
    ...(study.parentId ? { parentId: study.parentId } : {}),
    ...(study.parameters ? { parameters: study.parameters } : {}),
    ...(study.geometry ? { geometry: study.geometry } : {}),
    runCount: study.runs.length,
  };
  await writeArtifact("study.json", JSON.stringify(studyEntry, null, 2) + "\n");
  await writeArtifact("caseSettings.json", JSON.stringify(study.caseSettings ?? null, null, 2) + "\n");
  await writeArtifact("meshing.json", JSON.stringify(study.meshing ?? {}, null, 2) + "\n");

  // Copy source sidecars (.mesh.json and .edits.json) if present beside the source.
  try {
    const sourcePath = resolveReference(projectRoot, study.source);
    for (const [key, suffix] of [
      ["meshOptions.sidecar.json", CAD_SIDECAR.meshOptions],
      ["edits.sidecar.json", CAD_SIDECAR.edits],
    ] as const) {
      const sidecarPath = `${sourcePath}${suffix}`;
      try {
        const bytes = await fs.readFile(sidecarPath);
        await writeArtifact(key, bytes);
      } catch {
        /* sidecar not present */
      }
    }
  } catch {
    /* unresolvable source */
  }

  const manifest: StudySnapshotManifest = {
    version: 1,
    id,
    studyId: study.id,
    studyName: study.name,
    name: options.name.trim(),
    ...(options.note ? { note: options.note.trim() } : {}),
    ...(options.auto ? { auto: true } : {}),
    createdAt: now,
    ...(study.mesh ? { meshRevision: study.mesh.revision, meshPath: study.mesh.path } : {}),
    settingsRevision: fingerprint(study.caseSettings),
    hashes,
    files,
  };
  await writeFileAtomic(path.join(dir, "snapshot.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

export async function listStudySnapshots(
  projectRoot: string,
  studyId?: string
): Promise<SnapshotListEntry[]> {
  const rootDir = path.join(projectRoot, ".kkss", "snapshots");
  let dirs: string[];
  try {
    dirs = await fs.readdir(rootDir);
  } catch {
    return [];
  }
  const out: SnapshotListEntry[] = [];
  for (const d of dirs.sort()) {
    const manifestPath = path.join(rootDir, d, "snapshot.json");
    try {
      const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8")) as StudySnapshotManifest;
      if (manifest.version !== 1) continue;
      if (studyId && manifest.studyId !== studyId) continue;

      let meshStatus: SnapshotListEntry["meshStatus"] = "none";
      let meshStatusDetail: string | undefined;
      if (manifest.meshPath && manifest.meshRevision) {
        const resolved = path.isAbsolute(manifest.meshPath)
          ? manifest.meshPath
          : path.resolve(projectRoot, manifest.meshPath);
        try {
          const rev = await fileRevision(resolved);
          if (rev === manifest.meshRevision) {
            meshStatus = "current";
          } else {
            meshStatus = "changed";
            meshStatusDetail = `Referenced mesh changed on disk (snapshot ${manifest.meshRevision.slice(0, 12)}, current ${rev.slice(0, 12)}).`;
          }
        } catch {
          meshStatus = "missing";
          meshStatusDetail = `Referenced mesh no longer exists at ${manifest.meshPath}.`;
        }
      }
      out.push({ manifest, meshStatus, ...(meshStatusDetail ? { meshStatusDetail } : {}) });
    } catch {
      /* ignore corrupt snapshot */
    }
  }
  return out;
}

export async function loadSnapshotPayload(
  projectRoot: string,
  snapshotId: string
): Promise<{
  manifest: StudySnapshotManifest;
  caseSettings: Json;
  meshing: Json;
  meshOptionsSidecar?: Buffer;
  editsSidecar?: Buffer;
}> {
  const dir = path.join(projectRoot, ".kkss", "snapshots", snapshotId);
  const manifest = JSON.parse(await fs.readFile(path.join(dir, "snapshot.json"), "utf8")) as StudySnapshotManifest;
  for (const rel of manifest.files) {
    const bytes = await fs.readFile(path.join(dir, rel));
    const actual = hashWriteContent(bytes);
    if (actual !== manifest.hashes[rel]) {
      throw new Error(`Snapshot ${snapshotId} failed hash check for ${rel}.`);
    }
  }
  const caseSettings = JSON.parse(await fs.readFile(path.join(dir, "caseSettings.json"), "utf8")) as Json;
  const meshing = JSON.parse(await fs.readFile(path.join(dir, "meshing.json"), "utf8")) as Json;
  let meshOptionsSidecar: Buffer | undefined;
  let editsSidecar: Buffer | undefined;
  if (manifest.files.includes("meshOptions.sidecar.json")) {
    meshOptionsSidecar = await fs.readFile(path.join(dir, "meshOptions.sidecar.json"));
  }
  if (manifest.files.includes("edits.sidecar.json")) {
    editsSidecar = await fs.readFile(path.join(dir, "edits.sidecar.json"));
  }
  return { manifest, caseSettings, meshing, meshOptionsSidecar, editsSidecar };
}

export function previewSnapshotDiff(
  study: Study,
  snapshot: { manifest: StudySnapshotManifest; caseSettings: Json; meshing: Json }
): {
  changedCasePaths: string[];
  changedMeshingPaths: string[];
  expectedSettingsRevision: string;
} {
  return {
    changedCasePaths: diffJsonPaths(study.caseSettings, snapshot.caseSettings),
    changedMeshingPaths: diffJsonPaths(study.meshing, snapshot.meshing),
    expectedSettingsRevision: fingerprint(study.caseSettings),
  };
}
