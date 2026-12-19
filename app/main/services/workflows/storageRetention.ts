/**
 * Storage-retention audit by scientific value over explicit artifact/reference
 * records (pure, Electron-free; no filesystem deletion or transfer).
 *
 * Classifies checkpoints, raw fields and derived tables against review,
 * manuscript, running-job and explicit evidence references plus pinning flags,
 * previews reclaimable space, requires a prior preview and detects changed
 * size/digest/reference/pin state between preview and cleanup, keeps deletion
 * as a local user action, and verifies an archived run's restored digests/sizes
 * on a second machine. Nothing is deleted, archived, restored or modified.
 */
import { createHash } from "node:crypto";
import type { AppTool } from "../chat/appTools";

export type StorageArtifactKind = "checkpoint" | "rawField" | "derivedTable" | "other";
export type StorageReferenceKind = "review" | "manuscript" | "runningJob" | "other";
export interface StorageReferenceInput { kind: StorageReferenceKind; id: string; detail?: string; }
export interface StorageArtifactInput {
  id: string;
  kind: StorageArtifactKind;
  path: string;
  sizeBytes: number;
  digest?: string;
  runId?: string;
  references?: StorageReferenceInput[];
  pinned?: boolean;
  pinnedReason?: string;
}
export interface PreviousPreviewEntryInput {
  artifactId: string;
  sizeBytes: number;
  digest?: string;
  referenced: boolean;
  pinned: boolean;
}
export interface CleanupIntentInput {
  selectedIds: string[];
  previousPreview?: PreviousPreviewEntryInput[];
}
export interface RestoreManifestEntryInput { artifactId: string; path: string; digest: string; sizeBytes: number; }
export interface RestoreTargetEntryInput {
  artifactId?: string;
  path?: string;
  digest?: string;
  sizeBytes?: number;
  present?: boolean;
}
export interface RestoreInput {
  runId: string;
  secondMachine: string;
  manifest: RestoreManifestEntryInput[];
  target: RestoreTargetEntryInput[];
}
export interface StorageRetentionOptions {
  artifacts: StorageArtifactInput[];
  cleanup?: CleanupIntentInput;
  restore?: RestoreInput;
}

export interface StorageArtifactRow {
  id: string;
  kind: StorageArtifactKind;
  path: string;
  sizeBytes: number;
  digest: string | null;
  runId: string | null;
  pinned: boolean;
  pinnedReason: string | null;
  references: Array<{ kind: StorageReferenceKind; id: string; detail: string | null }>;
  referenceCount: number;
  referenced: boolean;
  protected: boolean;
  protectionReasons: string[];
  state: "protected" | "cleanup-candidate";
  reclaimableBytes: number;
}
export interface RestoreRow {
  artifactId: string;
  path: string;
  expectedDigest: string;
  expectedSizeBytes: number;
  present: boolean;
  targetPath: string | null;
  targetDigest: string | null;
  digestMatches: boolean;
  sizeMatches: boolean | null;
  verified: boolean;
  reasons: string[];
}
export interface StorageRetentionReport {
  version: 1;
  artifacts: StorageArtifactRow[];
  summary: {
    artifactCount: number; totalBytes: number;
    protectedCount: number; protectedBytes: number;
    referencedCount: number; pinnedCount: number;
    candidateCount: number; reclaimableBytes: number;
  };
  preview: {
    candidateIds: string[];
    protectedIds: string[];
    totalBytes: number;
    reclaimableBytes: number;
    previewDigest: string;
    note: string;
  };
  cleanup: {
    requested: boolean;
    selectedIds: string[];
    status: "not-requested" | "preview-only" | "preview-required" | "stale-preview" | "blocked" | "ready-for-local-deletion";
    eligibleIds: string[];
    blockedSelections: Array<{ artifactId: string; reasons: string[] }>;
    selectedReclaimableBytes: number;
    changesSincePreview: Array<{ artifactId: string; changes: string[] }>;
    previousPreviewSupplied: boolean;
    canProceed: boolean;
    requiresLocalUserAction: true;
    deletionPerformed: false;
    reason: string;
  };
  restore: {
    runId: string;
    secondMachine: string;
    manifestCount: number;
    rows: RestoreRow[];
    unmatchedTargets: Array<{ artifactId: string | null; path: string | null; reason: string }>;
    summary: {
      manifestCount: number; verifiedCount: number; missingCount: number;
      digestMismatchCount: number; sizeMismatchCount: number; unverifiedCount: number;
      verified: boolean; status: "verified" | "incomplete" | "mismatch";
    };
    restoredByTool: false;
  } | null;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const KINDS: StorageArtifactKind[] = ["checkpoint", "rawField", "derivedTable", "other"];
const REF_KINDS: StorageReferenceKind[] = ["review", "manuscript", "runningJob", "other"];
const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(",")}}`;
}
function parseString(value: unknown, path: string, maxLength = 1000): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 1000): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function parseBoolean(value: unknown, path: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
}

export function evaluateStorageRetention(options: StorageRetentionOptions): StorageRetentionReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Storage-retention arguments must be an object.");
  if (!Array.isArray(options.artifacts) || options.artifacts.length < 1) throw new Error("artifacts needs at least one entry.");
  if (options.artifacts.length > 2000) throw new Error("artifacts is limited to 2000 entries.");
  const artifactIds = new Set<string>();
  const artifacts: StorageArtifactRow[] = [];
  for (let index = 0; index < options.artifacts.length; index++) {
    const path = `artifacts[${index}]`;
    const raw = options.artifacts[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 160);
    if (artifactIds.has(id)) throw new Error(`Duplicate artifact id "${id}".`);
    artifactIds.add(id);
    if (!KINDS.includes(record.kind as StorageArtifactKind)) throw new Error(`${path}.kind must be one of ${KINDS.join(", ")}.`);
    const artifactPath = parseString(record.path, `${path}.path`, 1000);
    if (!nonNegative(record.sizeBytes)) throw new Error(`${path}.sizeBytes must be a non-negative finite number.`);
    const digest = parseOptionalString(record.digest, `${path}.digest`, 300);
    const runId = parseOptionalString(record.runId, `${path}.runId`, 160);
    const rawRefs = record.references ?? [];
    if (!Array.isArray(rawRefs)) throw new Error(`${path}.references must be an array when given.`);
    if (rawRefs.length > 500) throw new Error(`${path}.references is limited to 500 entries.`);
    const references = rawRefs.map((rawRef, refIndex) => {
      const rp = `${path}.references[${refIndex}]`;
      if (!rawRef || typeof rawRef !== "object" || Array.isArray(rawRef)) throw new Error(`${rp} must be an object.`);
      const rr = rawRef as unknown as Record<string, unknown>;
      if (!REF_KINDS.includes(rr.kind as StorageReferenceKind)) throw new Error(`${rp}.kind must be one of ${REF_KINDS.join(", ")}.`);
      return {
        kind: rr.kind as StorageReferenceKind,
        id: parseString(rr.id, `${rp}.id`, 200),
        detail: parseOptionalString(rr.detail, `${rp}.detail`, 400),
      };
    });
    const pinned = parseBoolean(record.pinned, `${path}.pinned`, false);
    const pinnedReason = parseOptionalString(record.pinnedReason, `${path}.pinnedReason`, 400);
    if (pinnedReason !== null && !pinned) throw new Error(`${path}.pinnedReason requires pinned: true.`);
    const referenced = references.length > 0;
    const protectionReasons: string[] = [];
    for (const reference of references) protectionReasons.push(`Referenced by ${reference.kind} "${reference.id}"${reference.detail ? ` (${reference.detail})` : ""}.`);
    if (pinned) protectionReasons.push(pinnedReason ? `Pinned evidence: ${pinnedReason}` : "Pinned evidence.");
    const protectedArtifact = referenced || pinned;
    const row: StorageArtifactRow = {
      id, kind: record.kind as StorageArtifactKind, path: artifactPath, sizeBytes: round(record.sizeBytes as number),
      digest, runId, pinned, pinnedReason, references, referenceCount: references.length,
      referenced, protected: protectedArtifact, protectionReasons, state: protectedArtifact ? "protected" : "cleanup-candidate",
      reclaimableBytes: protectedArtifact ? 0 : round(record.sizeBytes as number),
    };
    artifacts.push(row);
  }
  const artifactById = new Map(artifacts.map(artifact => [artifact.id, artifact]));
  const totalBytes = round(artifacts.reduce((sum, artifact) => sum + artifact.sizeBytes, 0));
  const protectedArtifacts = artifacts.filter(artifact => artifact.protected);
  const candidates = artifacts.filter(artifact => !artifact.protected);
  const protectedBytes = round(protectedArtifacts.reduce((sum, artifact) => sum + artifact.sizeBytes, 0));
  const reclaimableBytes = round(candidates.reduce((sum, artifact) => sum + artifact.sizeBytes, 0));
  const summary = {
    artifactCount: artifacts.length, totalBytes,
    protectedCount: protectedArtifacts.length, protectedBytes,
    referencedCount: artifacts.filter(artifact => artifact.referenced).length,
    pinnedCount: artifacts.filter(artifact => artifact.pinned).length,
    candidateCount: candidates.length, reclaimableBytes,
  };
  const previewState = artifacts.slice().sort((a, b) => a.id.localeCompare(b.id)).map(artifact => ({
    artifactId: artifact.id, sizeBytes: artifact.sizeBytes, digest: artifact.digest, referenced: artifact.referenced, pinned: artifact.pinned,
  }));
  const previewDigest = sha256(canonicalize(previewState));
  const preview = {
    candidateIds: candidates.map(artifact => artifact.id), protectedIds: protectedArtifacts.map(artifact => artifact.id),
    totalBytes, reclaimableBytes, previewDigest,
    note: "Preview only: unreferenced, unpinned artifacts are cleanup candidates; deletion is a local user action.",
  };

  // Cleanup intent evaluation.
  let cleanup: StorageRetentionReport["cleanup"];
  if (options.cleanup === undefined) {
    cleanup = {
      requested: false, selectedIds: [], status: "not-requested", eligibleIds: [], blockedSelections: [],
      selectedReclaimableBytes: 0, changesSincePreview: [], previousPreviewSupplied: false,
      canProceed: false, requiresLocalUserAction: true, deletionPerformed: false,
      reason: "No cleanup intent supplied; preview lists protected artifacts and cleanup candidates only.",
    };
  } else {
    const raw = options.cleanup;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("cleanup must be an object when given.");
    const cr = raw as unknown as Record<string, unknown>;
    if (!Array.isArray(cr.selectedIds)) throw new Error("cleanup.selectedIds must be an array of artifact ids.");
    if (cr.selectedIds.length > 2000) throw new Error("cleanup.selectedIds is limited to 2000 entries.");
    const selectedSet = new Set<string>();
    const selectedIds = cr.selectedIds.map((item, index) => {
      const id = parseString(item, `cleanup.selectedIds[${index}]`, 160);
      if (!artifactIds.has(id)) throw new Error(`cleanup.selectedIds[${index}] references unknown artifact "${id}".`);
      if (selectedSet.has(id)) throw new Error(`Duplicate cleanup selected artifact "${id}".`);
      selectedSet.add(id);
      return id;
    });
    let previousPreview: PreviousPreviewEntryInput[] | undefined;
    if (cr.previousPreview !== undefined) {
      if (!Array.isArray(cr.previousPreview)) throw new Error("cleanup.previousPreview must be an array when given.");
      if (cr.previousPreview.length > 2000) throw new Error("cleanup.previousPreview is limited to 2000 entries.");
      const prevIds = new Set<string>();
      previousPreview = cr.previousPreview.map((rawEntry, index) => {
        const path = `cleanup.previousPreview[${index}]`;
        if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) throw new Error(`${path} must be an object.`);
        const er = rawEntry as unknown as Record<string, unknown>;
        const artifactId = parseString(er.artifactId, `${path}.artifactId`, 160);
        if (prevIds.has(artifactId)) throw new Error(`Duplicate previousPreview entry for artifact "${artifactId}".`);
        prevIds.add(artifactId);
        if (!nonNegative(er.sizeBytes)) throw new Error(`${path}.sizeBytes must be a non-negative finite number.`);
        const digest = parseOptionalString(er.digest, `${path}.digest`, 300);
        if (typeof er.referenced !== "boolean") throw new Error(`${path}.referenced must be a boolean.`);
        if (typeof er.pinned !== "boolean") throw new Error(`${path}.pinned must be a boolean.`);
        return { artifactId, sizeBytes: er.sizeBytes as number, ...(digest !== null ? { digest } : {}), referenced: er.referenced as boolean, pinned: er.pinned as boolean };
      });
    }
    const prevById = new Map((previousPreview ?? []).map(entry => [entry.artifactId, entry]));
    const blockedSelections: Array<{ artifactId: string; reasons: string[] }> = [];
    const eligibleIds: string[] = [];
    const changesSincePreview: Array<{ artifactId: string; changes: string[] }> = [];
    let selectedReclaimableBytes = 0;
    for (const id of selectedIds) {
      const artifact = artifactById.get(id) as StorageArtifactRow;
      const reasons: string[] = [...artifact.protectionReasons];
      const changes: string[] = [];
      if (previousPreview !== undefined) {
        const prev = prevById.get(id);
        if (!prev) {
          changes.push("Artifact was not present in the previous cleanup preview.");
        } else {
          if (round(prev.sizeBytes) !== artifact.sizeBytes) changes.push(`Size changed from ${round(prev.sizeBytes)} to ${artifact.sizeBytes} bytes.`);
          const prevDigest = prev.digest ?? null;
          if (prevDigest !== artifact.digest) changes.push(`Digest changed from ${prevDigest ?? "none"} to ${artifact.digest ?? "none"}.`);
          if (prev.referenced !== artifact.referenced) changes.push(`Reference status changed from ${prev.referenced ? "referenced" : "unreferenced"} to ${artifact.referenced ? "referenced" : "unreferenced"}.`);
          if (prev.pinned !== artifact.pinned) changes.push(`Pinned status changed from ${prev.pinned ? "pinned" : "unpinned"} to ${artifact.pinned ? "pinned" : "unpinned"}.`);
        }
      } else {
        reasons.push("A prior cleanup preview is required before deletion confirmation.");
      }
      if (changes.length > 0) {
        changesSincePreview.push({ artifactId: id, changes });
        reasons.push(...changes.map(change => `State changed since preview: ${change}`));
      }
      if (reasons.length > 0) blockedSelections.push({ artifactId: id, reasons });
      else { eligibleIds.push(id); selectedReclaimableBytes = round(selectedReclaimableBytes + artifact.sizeBytes); }
    }
    let status: StorageRetentionReport["cleanup"]["status"];
    let reason: string;
    if (selectedIds.length === 0) {
      status = "preview-only";
      reason = "No artifacts are selected for cleanup; the cleanup preview remains advisory.";
    } else if (blockedSelections.length === 0) {
      status = "ready-for-local-deletion";
      reason = `Selected artifacts (${eligibleIds.join(", ")}) are unreferenced, unpinned, unchanged since the prior preview and digest-consistent; deletion may proceed only by a local user action.`;
    } else if (selectedIds.some(id => (artifactById.get(id) as StorageArtifactRow).protected)) {
      status = "blocked";
      reason = `Cleanup blocked by protected/selected artifacts: ${blockedSelections.map(item => `${item.artifactId} (${item.reasons.join(" ")})`).join("; ")}`;
    } else if (previousPreview === undefined) {
      status = "preview-required";
      reason = "A prior cleanup preview is required before confirming deletion; refresh the preview first.";
    } else {
      status = "stale-preview";
      reason = `Cleanup preview is stale for selected artifacts: ${blockedSelections.map(item => `${item.artifactId} (${item.reasons.join(" ")})`).join("; ")}`;
    }
    cleanup = {
      requested: true, selectedIds, status, eligibleIds, blockedSelections, selectedReclaimableBytes,
      changesSincePreview, previousPreviewSupplied: previousPreview !== undefined,
      canProceed: status === "ready-for-local-deletion", requiresLocalUserAction: true, deletionPerformed: false,
      reason,
    };
  }

  // Restore verification.
  let restore: StorageRetentionReport["restore"] = null;
  if (options.restore !== undefined) {
    const raw = options.restore;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("restore must be an object when given.");
    const rr = raw as unknown as Record<string, unknown>;
    const runId = parseString(rr.runId, "restore.runId", 160);
    const secondMachine = parseString(rr.secondMachine, "restore.secondMachine", 200);
    if (!Array.isArray(rr.manifest) || rr.manifest.length < 1) throw new Error("restore.manifest needs at least one entry.");
    if (rr.manifest.length > 5000) throw new Error("restore.manifest is limited to 5000 entries.");
    const manifestIds = new Set<string>();
    const manifestPaths = new Set<string>();
    const manifest: RestoreManifestEntryInput[] = rr.manifest.map((rawEntry, index) => {
      const path = `restore.manifest[${index}]`;
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) throw new Error(`${path} must be an object.`);
      const mr = rawEntry as unknown as Record<string, unknown>;
      const artifactId = parseString(mr.artifactId, `${path}.artifactId`, 160);
      if (manifestIds.has(artifactId)) throw new Error(`Duplicate restore manifest artifact "${artifactId}".`);
      manifestIds.add(artifactId);
      const filePath = parseString(mr.path, `${path}.path`, 1000);
      if (manifestPaths.has(filePath)) throw new Error(`Duplicate restore manifest path "${filePath}".`);
      manifestPaths.add(filePath);
      if (!nonNegative(mr.sizeBytes)) throw new Error(`${path}.sizeBytes must be a non-negative finite number.`);
      return { artifactId, path: filePath, digest: parseString(mr.digest, `${path}.digest`, 300), sizeBytes: round(mr.sizeBytes as number) };
    });
    if (!Array.isArray(rr.target)) throw new Error("restore.target must be an array of restored file records.");
    if (rr.target.length > 5000) throw new Error("restore.target is limited to 5000 entries.");
    const targetIds = new Set<string>();
    const targetPaths = new Set<string>();
    const target: RestoreTargetEntryInput[] = rr.target.map((rawEntry, index) => {
      const path = `restore.target[${index}]`;
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) throw new Error(`${path} must be an object.`);
      const tr = rawEntry as unknown as Record<string, unknown>;
      const artifactId = parseOptionalString(tr.artifactId, `${path}.artifactId`, 160);
      const filePath = parseOptionalString(tr.path, `${path}.path`, 1000);
      if (artifactId === null && filePath === null) throw new Error(`${path} must provide artifactId and/or path.`);
      if (artifactId !== null) {
        if (targetIds.has(artifactId)) throw new Error(`Duplicate restore target artifact "${artifactId}".`);
        targetIds.add(artifactId);
      }
      if (filePath !== null) {
        if (targetPaths.has(filePath)) throw new Error(`Duplicate restore target path "${filePath}".`);
        targetPaths.add(filePath);
      }
      const digest = parseOptionalString(tr.digest, `${path}.digest`, 300);
      let sizeBytes: number | null = null;
      if (tr.sizeBytes !== undefined) {
        if (!nonNegative(tr.sizeBytes)) throw new Error(`${path}.sizeBytes must be a non-negative finite number.`);
        sizeBytes = round(tr.sizeBytes as number);
      }
      const present = parseBoolean(tr.present, `${path}.present`, true);
      return { ...(artifactId !== null ? { artifactId } : {}), ...(filePath !== null ? { path: filePath } : {}), ...(digest !== null ? { digest } : {}), ...(sizeBytes !== null ? { sizeBytes } : {}), present };
    });
    const usedTargets = new Set<number>();
    const rows: RestoreRow[] = manifest.map(entry => {
      let targetIndex = -1;
      if (targetIds.has(entry.artifactId)) targetIndex = target.findIndex(item => item.artifactId === entry.artifactId);
      else if (targetPaths.has(entry.path)) targetIndex = target.findIndex(item => item.path === entry.path);
      else targetIndex = target.findIndex(item => item.artifactId === undefined && item.path === entry.path);
      const targetEntry = targetIndex >= 0 ? target[targetIndex] : undefined;
      if (targetIndex >= 0) usedTargets.add(targetIndex);
      const targetPath = targetEntry?.path ?? null;
      const targetDigest = targetEntry?.digest ?? null;
      let present = false;
      let digestMatches = false;
      let sizeMatches: boolean | null = null;
      const reasons: string[] = [];
      if (!targetEntry) {
        reasons.push(`No restored target file record matches artifact "${entry.artifactId}" (${entry.path}).`);
      } else if (targetEntry.present === false) {
        reasons.push(`Target file${targetPath ? ` ${targetPath}` : ""} is marked not present on ${secondMachine}.`);
      } else {
        present = true;
        if (targetEntry.digest === undefined) {
          reasons.push("Target file has no digest to verify.");
        } else if (targetEntry.digest !== entry.digest) {
          reasons.push(`Target digest ${targetEntry.digest} does not match expected digest ${entry.digest}.`);
        } else {
          digestMatches = true;
        }
        if (targetEntry.sizeBytes !== undefined) {
          sizeMatches = round(targetEntry.sizeBytes) === entry.sizeBytes;
          if (!sizeMatches) reasons.push(`Target size ${round(targetEntry.sizeBytes)} bytes does not match expected ${entry.sizeBytes} bytes.`);
        }
      }
      const verified = present && digestMatches && sizeMatches !== false;
      return {
        artifactId: entry.artifactId, path: entry.path, expectedDigest: entry.digest, expectedSizeBytes: entry.sizeBytes,
        present, targetPath, targetDigest, digestMatches, sizeMatches, verified, reasons,
      };
    });
    const missingCount = rows.filter(row => !row.present).length;
    const digestMismatchCount = rows.filter(row => row.present && row.targetDigest !== null && row.targetDigest !== row.expectedDigest).length;
    const unverifiedCount = rows.filter(row => row.present && row.targetDigest === null).length;
    const sizeMismatchCount = rows.filter(row => row.sizeMatches === false).length;
    const verifiedCount = rows.filter(row => row.verified).length;
    const verifiedAll = verifiedCount === rows.length;
    const status: "verified" | "incomplete" | "mismatch" = verifiedAll ? "verified" : digestMismatchCount > 0 || sizeMismatchCount > 0 ? "mismatch" : "incomplete";
    const unmatchedTargets = target
      .map((entry, index) => ({ entry, index }))
      .filter(item => !usedTargets.has(item.index))
      .map(item => ({
        artifactId: item.entry.artifactId ?? null, path: item.entry.path ?? null,
        reason: `Target record matches no manifest artifact${item.entry.artifactId ? ` (artifactId ${item.entry.artifactId})` : ""}${item.entry.path ? ` (path ${item.entry.path})` : ""}.`,
      }));
    restore = {
      runId, secondMachine, manifestCount: manifest.length, rows, unmatchedTargets,
      summary: {
        manifestCount: manifest.length, verifiedCount, missingCount, digestMismatchCount, sizeMismatchCount,
        unverifiedCount, verified: verifiedAll, status,
      },
      restoredByTool: false,
    };
  }

  const findings: string[] = [];
  findings.push(`Storage retention audit: ${summary.artifactCount} artifact(s), ${round(summary.totalBytes)} bytes total; ${summary.protectedCount} protected (${round(summary.protectedBytes)} bytes: ${summary.referencedCount} referenced, ${summary.pinnedCount} pinned), ${summary.candidateCount} cleanup candidate(s) reclaiming ${round(summary.reclaimableBytes)} bytes.`);
  for (const artifact of protectedArtifacts) findings.push(`Protected artifact "${artifact.id}" (${artifact.kind}, ${artifact.path}): ${artifact.protectionReasons.join(" ")}`);
  for (const candidate of candidates) findings.push(`Cleanup candidate "${candidate.id}" (${candidate.kind}, ${candidate.path}): ${candidate.sizeBytes} bytes, no review/manuscript/running-job references and not pinned.`);
  findings.push(`Cleanup preview digest ${previewDigest.slice(0, 12)}…; deletion is a local user action and nothing is deleted by this tool.`);
  if (cleanup.requested) {
    findings.push(`Cleanup intent: ${cleanup.status} — ${cleanup.reason}`);
    for (const blocked of cleanup.blockedSelections) findings.push(`Cleanup blocked for "${blocked.artifactId}": ${blocked.reasons.join(" ")}`);
    if (cleanup.status === "ready-for-local-deletion") findings.push(`Cleanup readiness: selected artifact(s) ${cleanup.eligibleIds.join(", ")} may be deleted locally (${round(cleanup.selectedReclaimableBytes)} bytes reclaimable); preview matches current state.`);
  }
  if (restore) {
    findings.push(`Restore verification for run "${restore.runId}" on ${restore.secondMachine}: status ${restore.summary.status}, ${restore.summary.verifiedCount}/${restore.summary.manifestCount} verified, ${restore.summary.missingCount} missing, ${restore.summary.digestMismatchCount} digest mismatch(es), ${restore.summary.unverifiedCount} unverified, ${restore.summary.sizeMismatchCount} size mismatch(es).`);
    for (const row of restore.rows) if (!row.verified) findings.push(`Restore issue for artifact "${row.artifactId}" (${row.path}): ${row.reasons.join(" ")}`);
    for (const unmatched of restore.unmatchedTargets) findings.push(`Restore target unmatched: ${unmatched.reason}`);
    if (restore.summary.verified) findings.push(`Restore verified on ${restore.secondMachine}: all ${restore.summary.manifestCount} artifact digests match the archived run "${restore.runId}".`);
  }

  return {
    version: 1, artifacts, summary, preview, cleanup, restore, executionAllowed: false, findings,
    formula: `An artifact is protected when it has at least one reference (kind review/manuscript/runningJob/other) or pinned=true; otherwise it is a cleanup candidate. totalBytes = Σ sizeBytes; protectedBytes = Σ protected artifact sizes; reclaimableBytes = Σ cleanup-candidate sizes. previewDigest = SHA-256 of canonical JSON of artifacts sorted by id with {artifactId,sizeBytes,digest,referenced,pinned}. Cleanup selectedIds must all exist and be unique; with no prior previousPreview each selected artifact gets a preview-required block, and with previousPreview each selected artifact is compared to its prior {sizeBytes,digest,referenced,pinned} entry plus current protection state, recording size/digest/reference/pin changes and never-present entries as changesSincePreview and blocking it. status = not-requested (no cleanup), preview-only (empty selection), ready-for-local-deletion (all selected unprotected, reviewed and unchanged), blocked (any selected artifact protected), preview-required (prior preview missing), or stale-preview (unprotected selection but changed/absent from prior preview); canProceed only for ready-for-local-deletion and deletionPerformed is always false. Restore matches each manifest artifact by target artifactId first else path, marks present=false when absent or explicitly not present, compares target digest (must be present and equal) and optional target sizeBytes, and status is verified only when all rows verify else mismatch if any digest/size mismatch else incomplete.`,
    assumptions: [
      "Artifacts, references, sizes, digests, pinning flags, previous-preview state and restored target file records are explicit caller-supplied values; the tool reads no filesystem, measures no disk usage, hashes no files, deletes/archives/restores nothing and treats deletion as a separate local user action.",
      "Scientific value/protection is represented only by the declared review/manuscript/runningJob/other references and pinned flag; artifacts with no declared reference are cleanup candidates even if they might be valuable for reasons not supplied. References are stored with kind/id/detail for explanation and any one blocks cleanup.",
      "Cleanup confirmation requires a previousPreview entry matching current sizeBytes, digest (including undefined equivalence), referenced and pinned state; any missing/changed state marks the preview stale and blocks deletion. SelectedIds is the complete requested cleanup set and eligibleIds is the subset with no blocker.",
      "Restore verification matches a target record by artifactId first, otherwise by exact path; a target marked present=false or absent is missing. Digest verification requires the target digest to equal the manifest digest (missing target digest is unverified, not passed), and size verification runs only when target sizeBytes is supplied; unmatched target records are reported without failing verification.",
      "Sizes and digests are treated as trustworthy metadata only; the audit supports a retention/restore procedure but is not an archive format, storage quota engine, garbage collector or access-control system.",
    ],
    exclusions: [
      "No checkpoint/raw-field/derived-table contents, symbolic links, shared blocks/filesystem deduplication, compression, permissions, running-process open file handles or repository/manuscript stores are inspected; reclaimableBytes is a plain sum of supplied sizes and may differ from actual freed disk space.",
      "No deletion, moving, archiving, uploading, restoring or checksum computation is performed, and stale/changed preview detection depends on comparing supplied previous/current records rather than watching the filesystem for concurrent edits.",
      "Reference extraction from reviews, manuscripts or running jobs is not implemented; caller-supplied references are authoritative, and artifacts absent from the list are neither protected nor counted (no scanning for unreferenced files).",
      "Restore verification is a manifest comparison over supplied target records on one declared secondMachine; it does not copy/extract files, validate archive integrity, reconstruct run state, resolve paths relative to a machine root or prove that restored data is readable by a solver.",
    ],
  };
}

export function storageRetentionTool(): AppTool {
  return {
    name: "app__run_storage_retention_audit",
    description:
      "Read-only storage-retention audit by scientific value over explicit artifacts and references. Classifies checkpoints, raw fields and derived tables as protected (review/manuscript/running-job references or pinned evidence) or cleanup candidates with reclaimable byte totals and a preview digest; evaluates cleanup selection against a prior preview to detect size/digest/reference/pin changes and blocks protected or stale selections while leaving deletion as a local user action; verifies an archived run restored on a second machine by manifest digests/sizes and reports missing/mismatch/unverified rows. Never deletes, archives, restores or scans files.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["artifacts"],
      properties: {
        artifacts: {
          type: "array", minItems: 1, maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "kind", "path", "sizeBytes"],
            properties: {
              id: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["checkpoint", "rawField", "derivedTable", "other"] },
              path: { type: "string", minLength: 1 }, sizeBytes: { type: "number", minimum: 0 }, digest: { type: "string", minLength: 1 },
              runId: { type: "string", minLength: 1 },
              references: {
                type: "array", maxItems: 500,
                items: { type: "object", additionalProperties: false, required: ["kind", "id"], properties: { kind: { type: "string", enum: ["review", "manuscript", "runningJob", "other"] }, id: { type: "string", minLength: 1 }, detail: { type: "string", minLength: 1 } } },
              },
              pinned: { type: "boolean" }, pinnedReason: { type: "string", minLength: 1 },
            },
          },
        },
        cleanup: {
          type: "object", additionalProperties: false, required: ["selectedIds"],
          properties: {
            selectedIds: { type: "array", maxItems: 2000, items: { type: "string", minLength: 1 } },
            previousPreview: {
              type: "array", maxItems: 2000,
              items: {
                type: "object", additionalProperties: false, required: ["artifactId", "sizeBytes", "referenced", "pinned"],
                properties: { artifactId: { type: "string", minLength: 1 }, sizeBytes: { type: "number", minimum: 0 }, digest: { type: "string", minLength: 1 }, referenced: { type: "boolean" }, pinned: { type: "boolean" } },
              },
            },
          },
        },
        restore: {
          type: "object", additionalProperties: false, required: ["runId", "secondMachine", "manifest", "target"],
          properties: {
            runId: { type: "string", minLength: 1 }, secondMachine: { type: "string", minLength: 1 },
            manifest: {
              type: "array", minItems: 1, maxItems: 5000,
              items: { type: "object", additionalProperties: false, required: ["artifactId", "path", "digest", "sizeBytes"], properties: { artifactId: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 1 }, sizeBytes: { type: "number", minimum: 0 } } },
            },
            target: {
              type: "array", maxItems: 5000,
              items: {
                type: "object", additionalProperties: false,
                properties: { artifactId: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 1 }, sizeBytes: { type: "number", minimum: 0 }, present: { type: "boolean" } },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateStorageRetention(args as unknown as StorageRetentionOptions),
  };
}
