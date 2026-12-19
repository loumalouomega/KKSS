/**
 * Dependency lock and offline replay audit over explicit dependency records
 * (pure, Electron-free; no filesystem or network access).
 *
 * Traces declared driver/JSON/material/mesh/sidecar/solver edges, requires
 * authors to declare dynamic files, computes a canonical lock digest from
 * digests, verifies optional Ed25519 publisher signatures against locally
 * trusted keys (including retired-key rotation and revoked-key refusal),
 * previews install/cache-repair plans by digest, and evaluates a pinned
 * offline replay against upstream updates. A changed dependency that lacks a
 * verified cached locked copy is refused before execution; nothing is fetched,
 * installed, repaired or executed.
 */
import { createHash, verify } from "node:crypto";
import type { AppTool } from "../chat/appTools";

export type DependencyRole = "driver" | "json" | "material" | "mesh" | "sidecar" | "solver" | "dynamic" | "other";
export type ReferenceKind = "driverImport" | "includedJson" | "materialTable" | "mesh" | "sidecar" | "solverBuild" | "dynamic" | "other";
export type KeyStatus = "active" | "retired" | "revoked";

export interface DependencyInput {
  id: string;
  role: DependencyRole;
  path: string;
  digest: string;
  sizeBytes?: number;
  revision?: string;
  publisher?: string;
  keyId?: string;
  signature?: string;
  signedAt?: string;
  cached?: boolean;
  cacheDigest?: string;
}
export interface DiscoveredReferenceInput { from: string; to: string; kind: ReferenceKind; path?: string; }
export interface DynamicFileInput { path: string; declaredBy?: string; reason?: string; }
export interface TrustedKeyInput { publisher: string; keyId: string; publicKey: string; status?: KeyStatus; }
export interface UnresolvedReferenceInput { from?: string; reference: string; kind?: ReferenceKind; reason?: string; }
export interface UpstreamUpdateInput { id: string; digest: string; revision?: string; }
export interface DependencyLockOptions {
  project?: string;
  lockId?: string;
  dependencies: DependencyInput[];
  discovered?: DiscoveredReferenceInput[];
  dynamicFiles?: DynamicFileInput[];
  unresolved?: UnresolvedReferenceInput[];
  trustedKeys?: TrustedKeyInput[];
  requireSignatures?: boolean;
  upstreamUpdates?: UpstreamUpdateInput[];
  replay?: { offline?: boolean; pinned?: boolean };
}

export interface DependencySignatureReport {
  dependencyId: string;
  status: "verified" | "unsigned" | "failed";
  publisher: string | null;
  keyId: string | null;
  keyStatus: KeyStatus | null;
  acceptedRetiredKey: boolean;
  signedAt: string | null;
  reason: string | null;
}
export interface DependencyCacheReport {
  dependencyId: string;
  status: "intact" | "corrupt" | "missing";
  expectedDigest: string;
  cacheDigest: string | null;
  sizeBytes: number | null;
}
export interface DependencyRepairEntry {
  dependencyId: string;
  action: "fetch" | "replace-corrupt";
  expectedDigest: string;
  reason: string;
  upstreamChanged: boolean;
  source: string;
  sizeBytes: number | null;
  requiresApproval: true;
}
interface ParsedDependency {
  id: string; role: DependencyRole; path: string; digest: string; sizeBytes: number | null; revision: string | null;
  publisher: string | null; keyId: string | null; signature: string | null; signedAt: string | null;
  cached: boolean; cacheDigest: string | null;
}

export interface DependencyLockReport {
  version: 1;
  project: string;
  lockId: string;
  lock: {
    lockDigest: string;
    complete: boolean;
    entries: Array<{
      id: string;
      role: DependencyRole;
      path: string;
      digest: string;
      revision: string | null;
      sizeBytes: number | null;
      dynamic: boolean;
      declaredDynamic: boolean;
      publishedBy: string | null;
      importedBy: string[];
    }>;
  };
  trace: {
    edges: DiscoveredReferenceInput[];
    byKind: Record<string, string[]>;
    bySource: Record<string, string[]>;
    unreferencedDependencyIds: string[];
  };
  dynamicFiles: Array<{ path: string; declaredBy: string | null; reason: string | null; dependencyIds: string[]; declared: boolean }>;
  unresolvedDependencies: Array<{ from: string; reference: string; kind: ReferenceKind; reason: string }>;
  signatures: {
    requireSignatures: boolean;
    verified: string[];
    unsigned: string[];
    failed: Array<{ dependencyId: string; reason: string }>;
    retiredAccepted: string[];
    anyFailed: boolean;
  };
  cache: {
    entries: DependencyCacheReport[];
    intactCount: number;
    corruptCount: number;
    missingCount: number;
    repairPlan: DependencyRepairEntry[];
    installPlan: {
      entries: DependencyRepairEntry[];
      requiresApproval: true;
      approved: false;
      executed: false;
      note: string;
    };
  };
  upstream: {
    updates: Array<{ dependencyId: string; lockedDigest: string; upstreamDigest: string; changed: boolean; revision: string | null }>;
    changedIds: string[];
  };
  replay: {
    offline: boolean;
    pinned: boolean;
    decision: "ready" | "needs-install-approval" | "refused";
    ready: boolean;
    executionAllowed: false;
    usedCachedPinnedIds: string[];
    refusals: string[];
    installApprovalRequiredIds: string[];
    reason: string;
  };
  summary: {
    dependencyCount: number; dynamicCount: number; edgeCount: number;
    unresolvedCount: number; signatureFailureCount: number;
    intactCacheCount: number; corruptCacheCount: number; missingCacheCount: number;
    upstreamChangedCount: number; installPlanCount: number;
  };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const ROLES: DependencyRole[] = ["driver", "json", "material", "mesh", "sidecar", "solver", "dynamic", "other"];
const REFERENCE_KINDS: ReferenceKind[] = ["driverImport", "includedJson", "materialTable", "mesh", "sidecar", "solverBuild", "dynamic", "other"];
const KEY_STATUSES: KeyStatus[] = ["active", "retired", "revoked"];
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;

function parseString(value: unknown, path: string, maxLength = 500): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 500): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function parseBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
}
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(",")}}`;
}
const signaturePayload = (dependency: { id: string; path: string; digest: string }): string => `${dependency.id}\n${dependency.path}\n${dependency.digest}`;

export function evaluateDependencyLock(options: DependencyLockOptions): DependencyLockReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Dependency-lock arguments must be an object.");
  const project = parseOptionalString(options.project, "project", 160) ?? "project";
  const lockId = parseOptionalString(options.lockId, "lockId", 160) ?? `${project}-lock`;
  if (!Array.isArray(options.dependencies) || options.dependencies.length < 1) throw new Error("dependencies needs at least one entry.");
  if (options.dependencies.length > 1000) throw new Error("dependencies is limited to 1000 entries.");
  const requireSignatures = options.requireSignatures === undefined ? false : parseBoolean(options.requireSignatures, "requireSignatures");
  const replayOffline = options.replay?.offline === undefined ? true : parseBoolean(options.replay.offline, "replay.offline");
  const replayPinned = options.replay?.pinned === undefined ? true : parseBoolean(options.replay.pinned, "replay.pinned");

  const depIds = new Set<string>();
  const dependencies: ParsedDependency[] = [];
  for (let index = 0; index < options.dependencies.length; index++) {
    const path = `dependencies[${index}]`;
    const raw = options.dependencies[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 160);
    if (depIds.has(id)) throw new Error(`Duplicate dependency id "${id}".`);
    depIds.add(id);
    const role = record.role;
    if (!ROLES.includes(role as DependencyRole)) throw new Error(`${path}.role must be one of ${ROLES.join(", ")}.`);
    const depPath = parseString(record.path, `${path}.path`, 1000);
    const digest = parseString(record.digest, `${path}.digest`, 300);
    let sizeBytes: number | null = null;
    if (record.sizeBytes !== undefined) {
      if (!nonNegative(record.sizeBytes)) throw new Error(`${path}.sizeBytes must be a non-negative finite number.`);
      sizeBytes = record.sizeBytes as number;
    }
    const revision = parseOptionalString(record.revision, `${path}.revision`, 200);
    let cached = false;
    if (record.cached !== undefined) cached = parseBoolean(record.cached, `${path}.cached`);
    const cacheDigest = parseOptionalString(record.cacheDigest, `${path}.cacheDigest`, 300);
    if (cacheDigest !== null && !cached) throw new Error(`${path}.cacheDigest requires cached: true.`);
    const signatureFields = [record.publisher, record.keyId, record.signature].filter(value => value !== undefined && value !== null && value !== "");
    if (signatureFields.length > 0 && signatureFields.length < 3) throw new Error(`${path} signature fields must include publisher, keyId and signature together.`);
    const publisher = parseOptionalString(record.publisher, `${path}.publisher`, 160);
    const keyId = parseOptionalString(record.keyId, `${path}.keyId`, 160);
    const signature = parseOptionalString(record.signature, `${path}.signature`, 4000);
    const signedAt = parseOptionalString(record.signedAt, `${path}.signedAt`, 120);
    if (signedAt !== null && signature === null) throw new Error(`${path}.signedAt requires a signature.`);
    dependencies.push({
      id, role: role as DependencyRole, path: depPath, digest, sizeBytes, revision,
      publisher, keyId, signature, signedAt, cached, cacheDigest: cached ? (cacheDigest ?? digest) : null,
    });
  }
  const depById = new Map(dependencies.map(dep => [dep.id, dep]));

  const rawDiscovered = options.discovered ?? [];
  if (!Array.isArray(rawDiscovered)) throw new Error("discovered must be an array when given.");
  if (rawDiscovered.length > 20000) throw new Error("discovered is limited to 20000 entries.");
  const unresolvedDependencies: DependencyLockReport["unresolvedDependencies"] = [];
  const edges: DiscoveredReferenceInput[] = rawDiscovered.map((raw, index) => {
    const path = `discovered[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const from = parseString(record.from, `${path}.from`, 1000);
    if (from !== "driver" && !depIds.has(from)) throw new Error(`${path}.from references unknown dependency source "${from}".`);
    const to = parseString(record.to, `${path}.to`, 1000);
    if (!REFERENCE_KINDS.includes(record.kind as ReferenceKind)) throw new Error(`${path}.kind must be one of ${REFERENCE_KINDS.join(", ")}.`);
    const kind = record.kind as ReferenceKind;
    const referencePath = parseOptionalString(record.path, `${path}.path`, 1000) ?? undefined;
    if (!depIds.has(to)) {
      unresolvedDependencies.push({
        from, reference: to, kind,
        reason: `Referenced dependency "${to}" is not declared in dependencies${referencePath ? ` (referenced at ${referencePath})` : ""}.`,
      });
    }
    return { from, to, kind, ...(referencePath ? { path: referencePath } : {}) };
  });

  const rawDynamic = options.dynamicFiles ?? [];
  if (!Array.isArray(rawDynamic)) throw new Error("dynamicFiles must be an array when given.");
  if (rawDynamic.length > 500) throw new Error("dynamicFiles is limited to 500 entries.");
  const dynamicPaths = new Set<string>();
  const dynamicEntries = rawDynamic.map((raw, index) => {
    const path = `dynamicFiles[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const filePath = parseString(record.path, `${path}.path`, 1000);
    if (dynamicPaths.has(filePath)) throw new Error(`Duplicate dynamic file path "${filePath}".`);
    dynamicPaths.add(filePath);
    const declaredBy = parseOptionalString(record.declaredBy, `${path}.declaredBy`, 160);
    if (declaredBy !== null && !depIds.has(declaredBy)) throw new Error(`${path}.declaredBy references unknown dependency "${declaredBy}".`);
    const reason = parseOptionalString(record.reason, `${path}.reason`, 400);
    const dependencyIds = dependencies.filter(dep => dep.path === filePath).map(dep => dep.id);
    if (dependencyIds.length === 0) {
      unresolvedDependencies.push({
        from: declaredBy ?? "driver", reference: filePath, kind: "dynamic",
        reason: `Declared dynamic file "${filePath}" is not among the dependency entries.`,
      });
    }
    return { path: filePath, declaredBy, reason, dependencyIds, declared: dependencyIds.length > 0 };
  });
  for (const dep of dependencies) {
    if (dep.role === "dynamic" && !dynamicPaths.has(dep.path)) {
      unresolvedDependencies.push({
        from: "driver", reference: dep.path, kind: "dynamic",
        reason: `Dynamic dependency "${dep.id}" (${dep.path}) was not declared by the author in dynamicFiles.`,
      });
    }
  }

  const rawUnresolved = options.unresolved ?? [];
  if (!Array.isArray(rawUnresolved)) throw new Error("unresolved must be an array when given.");
  if (rawUnresolved.length > 1000) throw new Error("unresolved is limited to 1000 entries.");
  rawUnresolved.forEach((raw, index) => {
    const path = `unresolved[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const from = parseOptionalString(record.from, `${path}.from`, 1000) ?? "driver";
    if (from !== "driver" && !depIds.has(from)) throw new Error(`${path}.from references unknown dependency source "${from}".`);
    const reference = parseString(record.reference, `${path}.reference`, 1000);
    const kind = record.kind === undefined ? "other" : record.kind;
    if (!REFERENCE_KINDS.includes(kind as ReferenceKind)) throw new Error(`${path}.kind must be one of ${REFERENCE_KINDS.join(", ")}.`);
    const reason = parseOptionalString(record.reason, `${path}.reason`, 500) ?? `Unresolved dependency reference "${reference}".`;
    unresolvedDependencies.push({ from, reference, kind: kind as ReferenceKind, reason });
  });

  const rawKeys = options.trustedKeys ?? [];
  if (!Array.isArray(rawKeys)) throw new Error("trustedKeys must be an array when given.");
  if (rawKeys.length > 500) throw new Error("trustedKeys is limited to 500 entries.");
  const keyMap = new Map<string, { publisher: string; keyId: string; publicKey: string; status: KeyStatus }>();
  rawKeys.forEach((raw, index) => {
    const path = `trustedKeys[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const publisher = parseString(record.publisher, `${path}.publisher`, 160);
    const keyId = parseString(record.keyId, `${path}.keyId`, 160);
    const publicKey = parseString(record.publicKey, `${path}.publicKey`, 20000);
    const status = record.status === undefined ? "active" : record.status;
    if (!KEY_STATUSES.includes(status as KeyStatus)) throw new Error(`${path}.status must be active, retired or revoked.`);
    const mapKey = `${publisher}\u0000${keyId}`;
    if (keyMap.has(mapKey)) throw new Error(`Duplicate trusted key "${publisher}/${keyId}".`);
    keyMap.set(mapKey, { publisher, keyId, publicKey, status: status as KeyStatus });
  });

  // Trace and lock entries.
  const byKind: Record<string, string[]> = {};
  const bySource: Record<string, string[]> = {};
  for (const edge of edges) {
    (byKind[edge.kind] ??= []).push(`${edge.from} -> ${edge.to}${edge.path ? ` (${edge.path})` : ""}`);
    (bySource[edge.from] ??= []).push(`${edge.kind}: ${edge.to}`);
  }
  const importedBy = new Map<string, string[]>();
  for (const edge of edges) {
    if (!depById.has(edge.to)) continue;
    const list = importedBy.get(edge.to) ?? [];
    list.push(`${edge.from}:${edge.kind}`);
    importedBy.set(edge.to, list);
  }
  const lockEntries = dependencies
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(dep => ({
      id: dep.id, role: dep.role, path: dep.path, digest: dep.digest, revision: dep.revision,
      sizeBytes: dep.sizeBytes, dynamic: dep.role === "dynamic", declaredDynamic: dep.role === "dynamic" ? dynamicPaths.has(dep.path) : true,
      publishedBy: dep.publisher ?? null,
      importedBy: (importedBy.get(dep.id) ?? []).slice().sort(),
    }));
  const lockDigest = sha256(canonicalize(lockEntries));
  const lockComplete = unresolvedDependencies.length === 0;
  const unreferencedDependencyIds = dependencies
    .filter(dep => dep.role !== "driver" && !(importedBy.get(dep.id)?.length))
    .map(dep => dep.id)
    .sort();
  if (unreferencedDependencyIds.length > 0) {
    // Unreferenced entries are retained in the lock; report them for review rather than assuming unused.
  }

  // Signature verification.
  const signatureReports: DependencySignatureReport[] = [];
  const verified: string[] = [];
  const unsigned: string[] = [];
  const failed: Array<{ dependencyId: string; reason: string }> = [];
  const retiredAccepted: string[] = [];
  for (const dep of dependencies) {
    if (!dep.publisher || !dep.keyId || !dep.signature) {
      if (requireSignatures) {
        const reason = `Dependency "${dep.id}" has no publisher signature and requireSignatures is true.`;
        failed.push({ dependencyId: dep.id, reason });
        signatureReports.push({ dependencyId: dep.id, status: "failed", publisher: null, keyId: null, keyStatus: null, acceptedRetiredKey: false, signedAt: dep.signedAt ?? null, reason });
      } else {
        unsigned.push(dep.id);
        signatureReports.push({ dependencyId: dep.id, status: "unsigned", publisher: null, keyId: null, keyStatus: null, acceptedRetiredKey: false, signedAt: dep.signedAt ?? null, reason: "No publisher signature supplied; unsigned dependency allowed because requireSignatures is false." });
      }
      continue;
    }
    const trusted = keyMap.get(`${dep.publisher}\u0000${dep.keyId}`);
    if (!trusted) {
      const reason = `No locally trusted key "${dep.publisher}/${dep.keyId}" for dependency "${dep.id}".`;
      failed.push({ dependencyId: dep.id, reason });
      signatureReports.push({ dependencyId: dep.id, status: "failed", publisher: dep.publisher, keyId: dep.keyId, keyStatus: null, acceptedRetiredKey: false, signedAt: dep.signedAt ?? null, reason });
      continue;
    }
    if (trusted.status === "revoked") {
      const reason = `Trusted key "${dep.publisher}/${dep.keyId}" is revoked; dependency "${dep.id}" cannot be verified.`;
      failed.push({ dependencyId: dep.id, reason });
      signatureReports.push({ dependencyId: dep.id, status: "failed", publisher: dep.publisher, keyId: dep.keyId, keyStatus: trusted.status, acceptedRetiredKey: false, signedAt: dep.signedAt ?? null, reason });
      continue;
    }
    let valid = false;
    let verificationError: string | null = null;
    try {
      valid = verify(null, Buffer.from(signaturePayload(dep)), trusted.publicKey, Buffer.from(dep.signature, "base64"));
    } catch (error) {
      verificationError = error instanceof Error ? error.message : String(error);
    }
    if (!valid) {
      const reason = `Signature verification failed for dependency "${dep.id}"${verificationError ? `: ${verificationError}` : "."}`;
      failed.push({ dependencyId: dep.id, reason });
      signatureReports.push({ dependencyId: dep.id, status: "failed", publisher: dep.publisher, keyId: dep.keyId, keyStatus: trusted.status, acceptedRetiredKey: false, signedAt: dep.signedAt ?? null, reason });
      continue;
    }
    verified.push(dep.id);
    const isRetired = trusted.status === "retired";
    if (isRetired) retiredAccepted.push(dep.id);
    signatureReports.push({
      dependencyId: dep.id, status: "verified", publisher: dep.publisher, keyId: dep.keyId, keyStatus: trusted.status,
      acceptedRetiredKey: isRetired, signedAt: dep.signedAt ?? null,
      reason: isRetired ? "Verified with a locally trusted retired key (rotation compatible for an existing lock)." : "Verified with a locally trusted active key.",
    });
  }
  const signatureBlock = { requireSignatures, verified, unsigned, failed, retiredAccepted, anyFailed: failed.length > 0 };

  // Cache status and install/cache-repair preview.
  const cacheEntries: DependencyCacheReport[] = dependencies.map(dep => {
    const expectedDigest = dep.digest;
    const cacheDigest = dep.cached ? dep.cacheDigest : null;
    const status: DependencyCacheReport["status"] = !dep.cached ? "missing" : cacheDigest === expectedDigest ? "intact" : "corrupt";
    return { dependencyId: dep.id, status, expectedDigest, cacheDigest, sizeBytes: dep.sizeBytes };
  });
  const cacheById = new Map(cacheEntries.map(entry => [entry.dependencyId, entry]));

  const rawUpdates = options.upstreamUpdates ?? [];
  if (!Array.isArray(rawUpdates)) throw new Error("upstreamUpdates must be an array when given.");
  if (rawUpdates.length > 1000) throw new Error("upstreamUpdates is limited to 1000 entries.");
  const updateIds = new Set<string>();
  const updates: DependencyLockReport["upstream"]["updates"] = rawUpdates.map((raw, index) => {
    const path = `upstreamUpdates[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const dependencyId = parseString(record.id, `${path}.id`, 160);
    if (!depById.has(dependencyId)) throw new Error(`${path}.id references unknown dependency "${dependencyId}".`);
    if (updateIds.has(dependencyId)) throw new Error(`Duplicate upstream update for dependency "${dependencyId}".`);
    updateIds.add(dependencyId);
    const upstreamDigest = parseString(record.digest, `${path}.digest`, 300);
    const revision = parseOptionalString(record.revision, `${path}.revision`, 200);
    const dep = depById.get(dependencyId) as ParsedDependency;
    return { dependencyId, lockedDigest: dep.digest, upstreamDigest, changed: upstreamDigest !== dep.digest, revision };
  });
  const changedById = new Map(updates.map(update => [update.dependencyId, update]));
  const changedIds = updates.filter(update => update.changed).map(update => update.dependencyId);

  const repairPlan: DependencyRepairEntry[] = [];
  for (const entry of cacheEntries) {
    if (entry.status === "intact") continue;
    const dep = depById.get(entry.dependencyId) as ParsedDependency;
    const upstreamChanged = changedIds.includes(entry.dependencyId);
    const action = entry.status === "corrupt" ? "replace-corrupt" : "fetch";
    const reason = entry.status === "corrupt"
      ? `Cached copy digest ${entry.cacheDigest} does not match locked digest ${dep.digest}.`
      : `Dependency "${dep.id}" is not cached; locked digest ${dep.digest} must be fetched.`;
    repairPlan.push({
      dependencyId: dep.id, action, expectedDigest: dep.digest, reason, upstreamChanged,
      source: upstreamChanged ? "pinned-mirror-or-backup" : "upstream",
      sizeBytes: dep.sizeBytes ?? null, requiresApproval: true,
    });
  }
  const installPlan = {
    entries: repairPlan,
    requiresApproval: true as const,
    approved: false as const,
    executed: false as const,
    note: "Preview only: no dependency is fetched, installed, repaired or replaced.",
  };

  // Offline replay decision.
  const refusals: string[] = [];
  const installApprovalRequiredIds: string[] = [];
  const usedCachedPinnedIds: string[] = [];
  if (unresolvedDependencies.length > 0) {
    refusals.push(`Lock is incomplete: ${unresolvedDependencies.length} unresolved dependency reference(s).`);
  }
  if (failed.length > 0) {
    refusals.push(`Signature verification failed for: ${failed.map(item => item.dependencyId).join(", ")}.`);
  }
  for (const dep of dependencies) {
    const cacheEntry = cacheById.get(dep.id) as DependencyCacheReport;
    const update = changedById.get(dep.id);
    const changed = update?.changed === true;
    if (changed) {
      if (!replayPinned) {
        refusals.push(`Dependency "${dep.id}" upstream changed from locked digest ${dep.digest} to ${update?.upstreamDigest}; an unpinned replay refuses the changed dependency.`);
      } else if (cacheEntry.status === "intact") {
        usedCachedPinnedIds.push(dep.id);
      } else {
        refusals.push(`Pinned dependency "${dep.id}" upstream changed from ${dep.digest} to ${update?.upstreamDigest}, and its cache is ${cacheEntry.status}; replay would fetch changed bytes and is refused.`);
      }
      continue;
    }
    if (cacheEntry.status === "intact") continue;
    if (replayOffline) {
      refusals.push(`Dependency "${dep.id}" cache is ${cacheEntry.status} and replay is offline; no verified locked copy is available.`);
    } else {
      installApprovalRequiredIds.push(dep.id);
    }
  }
  const decision: DependencyLockReport["replay"]["decision"] = refusals.length > 0
    ? "refused"
    : installApprovalRequiredIds.length > 0
      ? "needs-install-approval"
      : "ready";
  const ready = decision === "ready";
  const replayReason = decision === "ready"
    ? `All ${dependencies.length} dependency digest(s) are satisfied${usedCachedPinnedIds.length > 0 ? `; ${usedCachedPinnedIds.length} changed upstream update(s) ignored via intact pinned cache copies (${usedCachedPinnedIds.join(", ")})` : ""}.`
    : decision === "needs-install-approval"
      ? `Replay is not ready: install approval is required for uncached dependency digest(s) ${installApprovalRequiredIds.join(", ")}.`
      : `Replay refused before execution: ${refusals.join(" ")}`;

  const summary = {
    dependencyCount: dependencies.length,
    dynamicCount: dependencies.filter(dep => dep.role === "dynamic").length,
    edgeCount: edges.length,
    unresolvedCount: unresolvedDependencies.length,
    signatureFailureCount: failed.length,
    intactCacheCount: cacheEntries.filter(entry => entry.status === "intact").length,
    corruptCacheCount: cacheEntries.filter(entry => entry.status === "corrupt").length,
    missingCacheCount: cacheEntries.filter(entry => entry.status === "missing").length,
    upstreamChangedCount: changedIds.length,
    installPlanCount: repairPlan.length,
  };

  const findings: string[] = [];
  findings.push(`Dependency lock "${lockId}": ${summary.dependencyCount} dependency(ies), ${summary.edgeCount} traced edge(s), lock digest ${lockDigest.slice(0, 12)}… (${lockComplete ? "complete" : "incomplete"}).`);
  for (const item of unresolvedDependencies) findings.push(`Unresolved dependency from "${item.from}": ${item.reference} (${item.kind}) — ${item.reason}`);
  for (const dynamic of dynamicEntries) {
    findings.push(`Dynamic file declaration "${dynamic.path}"${dynamic.declaredBy ? ` by ${dynamic.declaredBy}` : ""}: ${dynamic.declared ? `links to ${dynamic.dependencyIds.join(", ")}` : "not linked to any dependency"}${dynamic.reason ? ` (${dynamic.reason})` : ""}.`);
  }
  for (const report of signatureReports) {
    if (report.status !== "verified") findings.push(`Signature ${report.status} for dependency "${report.dependencyId}": ${report.reason ?? ""}`);
    else if (report.acceptedRetiredKey) findings.push(`Dependency "${report.dependencyId}" signature verified with retired trusted key ${report.publisher}/${report.keyId} (rotation compatible).`);
  }
  if (unsigned.length > 0) findings.push(`${unsigned.length} dependency(ies) are unsigned (requireSignatures is false).`);
  for (const update of updates) {
    if (update.changed) findings.push(`Upstream update detected for dependency "${update.dependencyId}": locked ${update.lockedDigest}, upstream ${update.upstreamDigest}${update.revision ? ` (revision ${update.revision})` : ""}.`);
  }
  if (repairPlan.length > 0) findings.push(`Install/cache repair preview requests approval for ${repairPlan.length} dependency(ies) (${repairPlan.map(entry => `${entry.dependencyId}:${entry.action}`).join(", ")}); nothing is installed or repaired.`);
  else if (summary.corruptCacheCount === 0) findings.push("All dependencies have intact cached copies; no install plan is needed.");
  findings.push(replayReason);
  if (unreferencedDependencyIds.length > 0) findings.push(`Dependencies not reached by any traced edge: ${unreferencedDependencyIds.join(", ")}.`);

  return {
    version: 1, project, lockId,
    lock: { lockDigest, complete: lockComplete, entries: lockEntries },
    trace: {
      edges, byKind, bySource, unreferencedDependencyIds,
    },
    dynamicFiles: dynamicEntries,
    unresolvedDependencies,
    signatures: signatureBlock,
    cache: {
      entries: cacheEntries,
      intactCount: summary.intactCacheCount,
      corruptCount: summary.corruptCacheCount,
      missingCount: summary.missingCacheCount,
      repairPlan, installPlan,
    },
    upstream: { updates, changedIds },
    replay: {
      offline: replayOffline, pinned: replayPinned, decision, ready, executionAllowed: false,
      usedCachedPinnedIds, refusals, installApprovalRequiredIds, reason: replayReason,
    },
    summary, findings,
    formula: `Lock entries are canonically sorted by dependency id and hashed as SHA-256 of canonical JSON: lockDigest = sha256(canonicalJson(entries)), each entry carrying id/role/path/digest/revision/sizeBytes/dynamic/declaredDynamic/publishedBy/importedBy. Discovered edges trace driverImport/includedJson/materialTable/mesh/sidecar/solverBuild/dynamic/other references; an edge to an id not in dependencies and a dynamic dependency without a matching dynamicFiles declaration are unresolved, making the lock incomplete. Signed dependency payload is UTF-8 "${"<id>\\n<path>\\n<digest>"}" verified as Ed25519 with the trusted key matching publisher+keyId from trustedKeys; active and retired keys verify (retired is accepted for rotation-compatible existing locks), revoked or unknown keys and failed verification block replay, and unsigned dependencies pass only when requireSignatures is false. Cache state per dependency is intact when cached=true and (cacheDigest ?? digest) === digest, corrupt when cached=true and cacheDigest differs, and missing when cached is false. The install/cache-repair preview lists every non-intact cache entry with action fetch (missing) or replace-corrupt (corrupt), expected locked digest, sizeBytes, upstreamChanged and requiresApproval=true; nothing is installed or repaired. Upstream updates compare declared upstream digest to the locked digest; changed dependencies are refused unless replay.pinned is true AND the locked digest is cached intact (then the cached pinned copy is used and the upstream update is ignored), unpinned replay always refuses a changed dependency, offline replay refuses any non-intact cache even if upstream is unchanged, and online replay marks non-changed uncached entries as needs-install-approval (no execution).`,
    assumptions: [
      "Dependencies, discovered edges, dynamic-file declarations, unresolved references, trusted keys, signatures and upstream update digests are explicit caller-supplied records; the tool performs no filesystem scanning, import tracing, JSON/material/mesh parsing, package extraction, download, cache read/write, install, repair or solver execution.",
      "Publisher signatures are optional unless requireSignatures is true. A signature block supplies publisher, keyId and base64 Ed25519 signature together over the UTF-8 payload id/newline/path/newline/digest; trustedKeys entries are matched by exact publisher+keyId and status defaults to active. Retired keys are accepted and reported as rotation-compatible for existing locks; revoked or unknown keys fail verification.",
      "Dynamic files must be declared by the author in dynamicFiles and match at least one dependency path; a dynamic-role dependency without a matching declaration or a declaration with no matching dependency is reported unresolved rather than guessed.",
      "Cache integrity is judged only by comparing the declared cacheDigest (defaulting to the dependency digest when cached=true) to the locked digest. Missing/corrupt cache entries produce an approval-required fetch/replace-corrupt preview, never an automatic repair; when upstream changed, the preview names a pinned mirror/backup as the source.",
      "Replay is a decision only (executionAllowed is always false and no process is started). Pinned replay can ignore upstream updates only when every locked digest is cached intact; unpinned replay refuses changed dependencies; offline replay refuses any missing/corrupt cache; online replay with uncached unchanged dependencies returns needs-install-approval rather than silently fetching.",
    ],
    exclusions: [
      "No source code/import/JSON/material-table/mesh/sidecar/solver-build is parsed, resolved or inspected; discovered edges and locked digests are taken as reported, so a stale or incomplete tracing input cannot be detected by this tool.",
      "No cryptographic key discovery, revocation-list lookup, certificate-chain validation, timestamp authority check or key-rotation history is performed beyond the explicit Ed25519 signatures and trustedKeys records supplied; retired-key acceptance does not prove signing-time validity.",
      "No network or cache storage access occurs; install plans, cache repairs and downstream solver execution are advisory previews requiring explicit user approval in another step, and lockDigest is a content fingerprint of declared records rather than a signed package artifact.",
      "Hardlinks, archives, single-file bundles, solver binaries and transitive runtime libraries not listed in dependencies are outside scope; digests are not recomputed from bytes and no restore/verify of cached bytes is executed.",
    ],
  };
}

export function dependencyLockTool(): AppTool {
  return {
    name: "app__run_dependency_lock",
    description:
      "Read-only audit of an explicit dependency lock and replay plan. Traces driver/JSON/material/mesh/sidecar/solver edges, requires declared dynamic files, computes a canonical lock digest, verifies optional Ed25519 publisher signatures against trusted keys (accepting retired rotation keys, refusing revoked/unknown keys), previews approval-required install and cache-repair plans by pinned digest, and decides pinned/offline replay vs upstream changes (refusing changed dependencies unless a locked copy is cached intact; never fetches, installs, repairs or executes).",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["dependencies"],
      properties: {
        project: { type: "string", minLength: 1 },
        lockId: { type: "string", minLength: 1 },
        requireSignatures: { type: "boolean" },
        replay: {
          type: "object", additionalProperties: false,
          properties: { offline: { type: "boolean" }, pinned: { type: "boolean" } },
        },
        dependencies: {
          type: "array", minItems: 1, maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "role", "path", "digest"],
            properties: {
              id: { type: "string", minLength: 1 },
              role: { type: "string", enum: ["driver", "json", "material", "mesh", "sidecar", "solver", "dynamic", "other"] },
              path: { type: "string", minLength: 1 },
              digest: { type: "string", minLength: 1 },
              sizeBytes: { type: "number", minimum: 0 },
              revision: { type: "string", minLength: 1 },
              publisher: { type: "string", minLength: 1 },
              keyId: { type: "string", minLength: 1 },
              signature: { type: "string", minLength: 1 },
              signedAt: { type: "string", minLength: 1 },
              cached: { type: "boolean" },
              cacheDigest: { type: "string", minLength: 1 },
            },
          },
        },
        discovered: {
          type: "array", maxItems: 20000,
          items: {
            type: "object", additionalProperties: false, required: ["from", "to", "kind"],
            properties: {
              from: { type: "string", minLength: 1 }, to: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["driverImport", "includedJson", "materialTable", "mesh", "sidecar", "solverBuild", "dynamic", "other"] },
              path: { type: "string", minLength: 1 },
            },
          },
        },
        dynamicFiles: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["path"],
            properties: { path: { type: "string", minLength: 1 }, declaredBy: { type: "string", minLength: 1 }, reason: { type: "string", minLength: 1 } },
          },
        },
        unresolved: {
          type: "array", maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["reference"],
            properties: {
              from: { type: "string", minLength: 1 }, reference: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["driverImport", "includedJson", "materialTable", "mesh", "sidecar", "solverBuild", "dynamic", "other"] },
              reason: { type: "string", minLength: 1 },
            },
          },
        },
        trustedKeys: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["publisher", "keyId", "publicKey"],
            properties: {
              publisher: { type: "string", minLength: 1 }, keyId: { type: "string", minLength: 1 }, publicKey: { type: "string", minLength: 1 },
              status: { type: "string", enum: ["active", "retired", "revoked"] },
            },
          },
        },
        upstreamUpdates: {
          type: "array", maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "digest"],
            properties: { id: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 } },
          },
        },
      },
    },
    invoke: async (args) => evaluateDependencyLock(args as unknown as DependencyLockOptions),
  };
}
