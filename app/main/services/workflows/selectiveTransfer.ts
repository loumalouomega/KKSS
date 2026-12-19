/**
 * Selective result-transfer planning over explicit artifact/chunk manifests
 * (pure, Electron-free; no filesystem, network or transfer execution).
 *
 * Selects a model, scalar history and chosen time steps (optionally full
 * fields) before downloading everything, distinguishes unavailable selected
 * artifacts, reports transfer/disk/quota estimates, verifies and resumes
 * received chunks, refuses mixed source revisions or corrupt chunks as
 * verified progress, and previews an atomic finalization and cleanup plan.
 * Nothing is downloaded, written, renamed or opened.
 */
import type { AppTool } from "../chat/appTools";

export type TransferArtifactKind = "model" | "scalarHistory" | "timeStep" | "fullField" | "other";

export interface TransferChunkInput { index: number; sizeBytes: number; digest: string; }
export interface TransferArtifactInput {
  id: string;
  kind: TransferArtifactKind;
  path: string;
  sizeBytes: number;
  digest: string;
  timeStep?: number;
  available?: boolean;
  unavailableReason?: string;
  chunks?: TransferChunkInput[];
}
export interface ReceivedChunkInput {
  artifactId: string;
  index: number;
  digest: string;
  actualDigest?: string;
  verified?: boolean;
  sizeBytes?: number;
}
export interface ExistingDestinationFileInput {
  path: string;
  revision?: string;
  digest?: string;
  complete?: boolean;
}
interface ParsedTransferArtifact {
  id: string; kind: TransferArtifactKind; path: string; sizeBytes: number; digest: string; timeStep: number | null;
  available: boolean; unavailableReason: string | null; chunks: TransferChunkInput[];
}

export interface SelectiveTransferOptions {
  transferId?: string;
  revision: string;
  artifacts: TransferArtifactInput[];
  request: {
    includeModel?: boolean;
    includeScalarHistory?: boolean;
    timeSteps?: number[];
    includeFullFields?: boolean;
    maxBytes?: number;
    quotaBytes?: number;
    destinationFreeBytes?: number;
    allowPartial?: boolean;
  };
  resumeFrom?: {
    transferId?: string;
    sourceRevision: string;
    receivedChunks?: ReceivedChunkInput[];
  };
  destination?: {
    stagingPath?: string;
    existingFiles?: ExistingDestinationFileInput[];
  };
}

export type ChunkStatus = "verified" | "corrupt" | "missing" | "stale";
export interface ChunkStatusRow {
  artifactId: string;
  index: number;
  sizeBytes: number;
  expectedDigest: string;
  receivedDigest: string | null;
  status: ChunkStatus;
  reason: string | null;
}
export interface CleanupEntry {
  path: string;
  artifactId: string;
  index: number;
  bytes: number;
  reason: string;
}
export interface SelectiveTransferReport {
  version: 1;
  transferId: string;
  sourceRevision: string;
  selection: {
    requested: { includeModel: boolean; includeScalarHistory: boolean; timeSteps: number[]; includeFullFields: boolean };
    selectedIds: string[];
    unselectedIds: string[];
    selectedArtifacts: Array<{
      id: string; kind: TransferArtifactKind; path: string; timeStep: number | null;
      sizeBytes: number; digest: string; chunkCount: number;
    }>;
    missingRequested: { model: boolean; scalarHistory: boolean; fullFields: boolean; timeSteps: number[] };
  };
  availability: {
    allowPartial: boolean;
    hasUnavailable: boolean;
    unavailableArtifacts: Array<{ id: string; kind: TransferArtifactKind; path: string; reason: string }>;
    proceedsWithAvailable: boolean;
    excludedUnavailableIds: string[];
  };
  resume: {
    attempted: boolean;
    transferId: string | null;
    resumeSourceRevision: string | null;
    sourceReplaced: boolean;
    canResume: boolean;
    restartRequired: boolean;
    receivedCount: number;
    verifiedCount: number;
    corruptCount: number;
    staleCount: number;
    unrelatedCount: number;
    verifiedBytes: number;
    verifiedChunks: ChunkStatusRow[];
    corruptChunks: ChunkStatusRow[];
    staleChunks: ChunkStatusRow[];
    missingChunks: ChunkStatusRow[];
    unrelatedChunks: Array<{ artifactId: string; index: number; digest: string; reason: string }>;
    chunkStatus: ChunkStatusRow[];
  };
  totals: {
    selectedCount: number;
    totalBytes: number;
    verifiedBytes: number;
    remainingTransferBytes: number;
    percentVerified: number | null;
    cleanupBytes: number;
    diskEstimate: { stagingBytes: number; finalBytes: number; peakBytes: number };
  };
  budget: {
    selectedBytes: number;
    remainingTransferBytes: number;
    maxBytes: number | null;
    quotaBytes: number | null;
    destinationFreeBytes: number | null;
    withinMaxBytes: boolean | null;
    withinQuota: boolean | null;
    withinFreeSpace: boolean | null;
    freeAfterBytes: number | null;
    peakDiskBytes: number;
  };
  destination: {
    stagingPath: string;
    existingFileChecks: Array<{ path: string; status: "absent" | "already-complete" | "conflict"; reasons: string[] }>;
    conflicts: string[];
  };
  finalization: {
    atomic: true;
    ready: boolean;
    reason: string;
    mixedRevisionBlocked: boolean;
    incompleteChunkCount: number;
    blockedReasons: string[];
    steps: string[];
    cleanup: CleanupEntry[];
  };
  cleanupPlan: {
    stagingPath: string;
    entries: CleanupEntry[];
    bytes: number;
    note: string;
  };
  status: "blocked" | "planned" | "in-progress" | "ready-to-finalize";
  executionAllowed: false;
  finalized: false;
  openedAsComplete: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const KINDS: TransferArtifactKind[] = ["model", "scalarHistory", "timeStep", "fullField", "other"];
const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;
const integer = (value: unknown): value is number => finite(value) && Number.isInteger(value);
const nonNegativeInteger = (value: unknown): value is number => integer(value) && value >= 0;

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

export function planSelectiveTransfer(options: SelectiveTransferOptions): SelectiveTransferReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Selective-transfer arguments must be an object.");
  const transferId = parseOptionalString(options.transferId, "transferId", 160) ?? `transfer-${parseString(options.revision, "revision", 200)}`;
  const sourceRevision = parseString(options.revision, "revision", 200);
  if (!Array.isArray(options.artifacts) || options.artifacts.length < 1) throw new Error("artifacts needs at least one entry.");
  if (options.artifacts.length > 2000) throw new Error("artifacts is limited to 2000 entries.");
  const artifactIds = new Set<string>();
  const artifactPaths = new Set<string>();
  const timeStepValues = new Set<number>();
  const artifacts: ParsedTransferArtifact[] = options.artifacts.map((raw, index) => {
    const path = `artifacts[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 160);
    if (artifactIds.has(id)) throw new Error(`Duplicate artifact id "${id}".`);
    artifactIds.add(id);
    if (!KINDS.includes(record.kind as TransferArtifactKind)) throw new Error(`${path}.kind must be one of ${KINDS.join(", ")}.`);
    const kind = record.kind as TransferArtifactKind;
    const artifactPath = parseString(record.path, `${path}.path`, 1000);
    if (artifactPaths.has(artifactPath)) throw new Error(`Duplicate artifact path "${artifactPath}".`);
    artifactPaths.add(artifactPath);
    if (!nonNegative(record.sizeBytes)) throw new Error(`${path}.sizeBytes must be a non-negative finite number.`);
    const sizeBytes = record.sizeBytes as number;
    const digest = parseString(record.digest, `${path}.digest`, 300);
    let timeStep: number | null = null;
    if (record.timeStep !== undefined) {
      if (!finite(record.timeStep)) throw new Error(`${path}.timeStep must be a finite number.`);
      timeStep = record.timeStep as number;
    }
    if (kind === "timeStep") {
      if (timeStep === null) throw new Error(`${path}.timeStep is required for a timeStep artifact.`);
      if (timeStepValues.has(timeStep)) throw new Error(`Duplicate timeStep value ${timeStep}.`);
      timeStepValues.add(timeStep);
    } else if (timeStep !== null) {
      // Non-timeStep artifacts may carry a tooling timeStep label; it is not selectable by request.timeSteps.
    }
    const available = parseBoolean(record.available, `${path}.available`, true);
    const unavailableReason = parseOptionalString(record.unavailableReason, `${path}.unavailableReason`, 400);
    let chunks: TransferChunkInput[];
    if (record.chunks !== undefined) {
      if (!Array.isArray(record.chunks) || record.chunks.length < 1) throw new Error(`${path}.chunks must be a non-empty array when given.`);
      if (record.chunks.length > 5000) throw new Error(`${path}.chunks is limited to 5000 entries.`);
      const indices = new Set<number>();
      chunks = record.chunks.map((rawChunk, chunkIndex) => {
        const cp = `${path}.chunks[${chunkIndex}]`;
        if (!rawChunk || typeof rawChunk !== "object" || Array.isArray(rawChunk)) throw new Error(`${cp} must be an object.`);
        const cr = rawChunk as unknown as Record<string, unknown>;
        if (!nonNegativeInteger(cr.index)) throw new Error(`${cp}.index must be a non-negative integer.`);
        if (indices.has(cr.index as number)) throw new Error(`${cp}.index duplicates chunk index ${cr.index}.`);
        indices.add(cr.index as number);
        if (!nonNegative(cr.sizeBytes)) throw new Error(`${cp}.sizeBytes must be a non-negative finite number.`);
        const chunkDigest = parseString(cr.digest, `${cp}.digest`, 300);
        return { index: cr.index as number, sizeBytes: cr.sizeBytes as number, digest: chunkDigest };
      }).sort((a, b) => a.index - b.index);
      for (let i = 0; i < chunks.length; i++) {
        if (chunks[i].index !== i) throw new Error(`${path}.chunks indices must be consecutive starting at 0.`);
      }
      const chunkSum = chunks.reduce((sum, chunk) => sum + chunk.sizeBytes, 0);
      if (round(chunkSum) !== round(sizeBytes)) throw new Error(`${path}.chunks sizeBytes sum ${round(chunkSum)} does not match artifact sizeBytes ${round(sizeBytes)}.`);
    } else {
      chunks = [{ index: 0, sizeBytes, digest }];
    }
    return { id, kind, path: artifactPath, sizeBytes, digest, timeStep, available, unavailableReason, chunks };
  });

  const requestRaw = options.request;
  if (!requestRaw || typeof requestRaw !== "object" || Array.isArray(requestRaw)) throw new Error("request must be an object.");
  const requestRecord = requestRaw as unknown as Record<string, unknown>;
  const includeModel = parseBoolean(requestRecord.includeModel, "request.includeModel", false);
  const includeScalarHistory = parseBoolean(requestRecord.includeScalarHistory, "request.includeScalarHistory", false);
  const includeFullFields = parseBoolean(requestRecord.includeFullFields, "request.includeFullFields", false);
  const allowPartial = parseBoolean(requestRecord.allowPartial, "request.allowPartial", false);
  const requestedTimeSteps: number[] = [];
  if (requestRecord.timeSteps !== undefined) {
    if (!Array.isArray(requestRecord.timeSteps)) throw new Error("request.timeSteps must be an array when given.");
    if (requestRecord.timeSteps.length > 1000) throw new Error("request.timeSteps is limited to 1000 entries.");
    const seenTimes = new Set<number>();
    for (let i = 0; i < requestRecord.timeSteps.length; i++) {
      const time = requestRecord.timeSteps[i];
      if (!finite(time)) throw new Error(`request.timeSteps[${i}] must be a finite number.`);
      if (seenTimes.has(time)) throw new Error(`Duplicate requested timeStep ${time}.`);
      seenTimes.add(time);
      requestedTimeSteps.push(time);
    }
  }
  if (!includeModel && !includeScalarHistory && !includeFullFields && requestedTimeSteps.length === 0) {
    throw new Error("request selects no artifacts: enable includeModel, includeScalarHistory, includeFullFields or list timeSteps.");
  }
  const optionalLimit = (value: unknown, path: string): number | null => {
    if (value === undefined) return null;
    if (!nonNegative(value)) throw new Error(`${path} must be a non-negative finite number.`);
    return value as number;
  };
  const maxBytes = optionalLimit(requestRecord.maxBytes, "request.maxBytes");
  const quotaBytes = optionalLimit(requestRecord.quotaBytes, "request.quotaBytes");
  const destinationFreeBytes = optionalLimit(requestRecord.destinationFreeBytes, "request.destinationFreeBytes");

  let resumeFrom: { transferId: string | null; sourceRevision: string; receivedChunks: ReceivedChunkInput[] } | null = null;
  if (options.resumeFrom !== undefined) {
    if (!options.resumeFrom || typeof options.resumeFrom !== "object" || Array.isArray(options.resumeFrom)) throw new Error("resumeFrom must be an object when given.");
    const record = options.resumeFrom as unknown as Record<string, unknown>;
    const resumeId = parseOptionalString(record.transferId, "resumeFrom.transferId", 160);
    const resumeRevision = parseString(record.sourceRevision, "resumeFrom.sourceRevision", 200);
    const rawChunks = record.receivedChunks ?? [];
    if (!Array.isArray(rawChunks)) throw new Error("resumeFrom.receivedChunks must be an array when given.");
    if (rawChunks.length > 10000) throw new Error("resumeFrom.receivedChunks is limited to 10000 entries.");
    const seenChunks = new Set<string>();
    const receivedChunks = rawChunks.map((raw, index) => {
      const path = `resumeFrom.receivedChunks[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const cr = raw as unknown as Record<string, unknown>;
      const artifactId = parseString(cr.artifactId, `${path}.artifactId`, 160);
      if (!artifactIds.has(artifactId)) throw new Error(`${path}.artifactId references unknown artifact "${artifactId}".`);
      if (!nonNegativeInteger(cr.index)) throw new Error(`${path}.index must be a non-negative integer.`);
      const key = `${artifactId}\u0000${cr.index}`;
      if (seenChunks.has(key)) throw new Error(`Duplicate received chunk for artifact "${artifactId}" index ${cr.index}.`);
      seenChunks.add(key);
      const digest = parseString(cr.digest, `${path}.digest`, 300);
      const actualDigest = parseOptionalString(cr.actualDigest, `${path}.actualDigest`, 300);
      let verified: boolean | undefined;
      if (cr.verified !== undefined) {
        if (typeof cr.verified !== "boolean") throw new Error(`${path}.verified must be a boolean when given.`);
        verified = cr.verified;
      }
      let sizeBytes: number | undefined;
      if (cr.sizeBytes !== undefined) {
        if (!nonNegative(cr.sizeBytes)) throw new Error(`${path}.sizeBytes must be a non-negative finite number.`);
        sizeBytes = cr.sizeBytes as number;
      }
      return { artifactId, index: cr.index as number, digest, ...(actualDigest !== null ? { actualDigest } : {}), ...(verified !== undefined ? { verified } : {}), ...(sizeBytes !== undefined ? { sizeBytes } : {}) };
    });
    resumeFrom = { transferId: resumeId, sourceRevision: resumeRevision, receivedChunks };
  }

  let destination: { stagingPath: string; existingFiles: ExistingDestinationFileInput[] } | null = null;
  if (options.destination !== undefined) {
    if (!options.destination || typeof options.destination !== "object" || Array.isArray(options.destination)) throw new Error("destination must be an object when given.");
    const record = options.destination as unknown as Record<string, unknown>;
    const stagingPath = parseOptionalString(record.stagingPath, "destination.stagingPath", 1000) ?? ".kkss/transfer-staging";
    const rawFiles = record.existingFiles ?? [];
    if (!Array.isArray(rawFiles)) throw new Error("destination.existingFiles must be an array when given.");
    if (rawFiles.length > 5000) throw new Error("destination.existingFiles is limited to 5000 entries.");
    const files = rawFiles.map((raw, index) => {
      const path = `destination.existingFiles[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const fr = raw as unknown as Record<string, unknown>;
      const filePath = parseString(fr.path, `${path}.path`, 1000);
      const revision = parseOptionalString(fr.revision, `${path}.revision`, 200);
      const digest = parseOptionalString(fr.digest, `${path}.digest`, 300);
      let complete = false;
      if (fr.complete !== undefined) {
        if (typeof fr.complete !== "boolean") throw new Error(`${path}.complete must be a boolean when given.`);
        complete = fr.complete;
      }
      return { path: filePath, ...(revision !== null ? { revision } : {}), ...(digest !== null ? { digest } : {}), complete };
    });
    destination = { stagingPath, existingFiles: files };
  } else {
    destination = { stagingPath: ".kkss/transfer-staging", existingFiles: [] };
  }
  const stagingPath = destination.stagingPath;

  // Selection.
  const selectedRequested = artifacts.filter(artifact => {
    if (artifact.kind === "model") return includeModel;
    if (artifact.kind === "scalarHistory") return includeScalarHistory;
    if (artifact.kind === "fullField") return includeFullFields;
    if (artifact.kind === "timeStep") return artifact.timeStep !== null && requestedTimeSteps.includes(artifact.timeStep);
    return false;
  });
  const selectedIds = selectedRequested.map(artifact => artifact.id);
  const unselectedIds = artifacts.filter(artifact => !selectedIds.includes(artifact.id)).map(artifact => artifact.id);
  const missingRequested = {
    model: includeModel && !artifacts.some(artifact => artifact.kind === "model"),
    scalarHistory: includeScalarHistory && !artifacts.some(artifact => artifact.kind === "scalarHistory"),
    fullFields: includeFullFields && !artifacts.some(artifact => artifact.kind === "fullField"),
    timeSteps: requestedTimeSteps.filter(time => !artifacts.some(artifact => artifact.kind === "timeStep" && artifact.timeStep === time)),
  };
  const hardBlockers: string[] = [];
  if (missingRequested.model) hardBlockers.push("request.includeModel is true but no model artifact is available in the manifest.");
  if (missingRequested.scalarHistory) hardBlockers.push("request.includeScalarHistory is true but no scalarHistory artifact is available in the manifest.");
  if (missingRequested.fullFields) hardBlockers.push("request.includeFullFields is true but no fullField artifact is available in the manifest.");
  if (missingRequested.timeSteps.length > 0) hardBlockers.push(`Requested time step(s) have no artifact: ${missingRequested.timeSteps.join(", ")}.`);

  const unavailableSelected = selectedRequested.filter(artifact => !artifact.available);
  const availabilityReport = {
    allowPartial,
    hasUnavailable: unavailableSelected.length > 0,
    unavailableArtifacts: unavailableSelected.map(artifact => ({
      id: artifact.id, kind: artifact.kind, path: artifact.path,
      reason: artifact.unavailableReason ?? "Selected artifact is marked unavailable.",
    })),
    proceedsWithAvailable: unavailableSelected.length > 0 && allowPartial,
    excludedUnavailableIds: unavailableSelected.map(artifact => artifact.id),
  };
  if (unavailableSelected.length > 0 && !allowPartial) {
    hardBlockers.push(`Selected artifact(s) are unavailable and request.allowPartial is false: ${unavailableSelected.map(artifact => `${artifact.id} (${artifact.unavailableReason ?? "unavailable"})`).join(", ")}.`);
  }
  const plannedArtifacts = selectedRequested.filter(artifact => artifact.available);
  if (selectedRequested.length > 0 && plannedArtifacts.length === 0) {
    hardBlockers.push("No selected artifact is available to transfer.");
  }

  // Resume/progress and chunk statuses.
  const resumeAttempted = resumeFrom !== null;
  const resumeSourceRevision = resumeFrom?.sourceRevision ?? null;
  const sourceReplaced = resumeFrom !== null && resumeFrom.sourceRevision !== sourceRevision;
  if (sourceReplaced) {
    hardBlockers.push(`Source revision changed from "${resumeSourceRevision}" to "${sourceRevision}" during an interrupted transfer; mixed revisions cannot open as complete and the transfer must restart from a clean staging directory.`);
  }
  const receivedById = new Map<string, ReceivedChunkInput>();
  if (resumeFrom) for (const chunk of resumeFrom.receivedChunks) receivedById.set(`${chunk.artifactId}\u0000${chunk.index}`, chunk);
  const chunkStatus: ChunkStatusRow[] = [];
  const verifiedChunks: ChunkStatusRow[] = [];
  const corruptChunks: ChunkStatusRow[] = [];
  const staleChunks: ChunkStatusRow[] = [];
  const missingChunks: ChunkStatusRow[] = [];
  const unrelatedChunks: Array<{ artifactId: string; index: number; digest: string; reason: string }> = [];
  const expectedKeys = new Set<string>();
  for (const artifact of plannedArtifacts) {
    for (const chunk of artifact.chunks) {
      const key = `${artifact.id}\u0000${chunk.index}`;
      expectedKeys.add(key);
      const received = receivedById.get(key);
      if (!received) {
        const row: ChunkStatusRow = { artifactId: artifact.id, index: chunk.index, sizeBytes: chunk.sizeBytes, expectedDigest: chunk.digest, receivedDigest: null, status: "missing", reason: "Chunk has not been received." };
        missingChunks.push(row); chunkStatus.push(row); continue;
      }
      if (sourceReplaced) {
        const row: ChunkStatusRow = { artifactId: artifact.id, index: chunk.index, sizeBytes: chunk.sizeBytes, expectedDigest: chunk.digest, receivedDigest: received.digest, status: "stale", reason: `Received from replaced source revision "${resumeSourceRevision}"; it cannot contribute to current revision "${sourceRevision}".` };
        staleChunks.push(row); chunkStatus.push(row); continue;
      }
      let reason: string | null = null;
      if (received.verified === false) reason = "Chunk is explicitly marked unverified.";
      else if (received.digest !== chunk.digest) reason = `Received digest ${received.digest} does not match expected chunk digest ${chunk.digest}.`;
      else if (received.actualDigest !== undefined && received.actualDigest !== chunk.digest) reason = `Actual digest ${received.actualDigest} does not match expected chunk digest ${chunk.digest}.`;
      else if (received.sizeBytes !== undefined && round(received.sizeBytes) !== round(chunk.sizeBytes)) reason = `Received size ${round(received.sizeBytes)} bytes does not match expected ${round(chunk.sizeBytes)} bytes.`;
      if (reason !== null) {
        const row: ChunkStatusRow = { artifactId: artifact.id, index: chunk.index, sizeBytes: chunk.sizeBytes, expectedDigest: chunk.digest, receivedDigest: received.actualDigest ?? received.digest, status: "corrupt", reason };
        corruptChunks.push(row); missingChunks.push(row); chunkStatus.push(row);
        continue;
      }
      const row: ChunkStatusRow = { artifactId: artifact.id, index: chunk.index, sizeBytes: chunk.sizeBytes, expectedDigest: chunk.digest, receivedDigest: received.digest, status: "verified", reason: null };
      verifiedChunks.push(row); chunkStatus.push(row);
    }
  }
  if (resumeFrom) {
    for (const received of resumeFrom.receivedChunks) {
      const key = `${received.artifactId}\u0000${received.index}`;
      if (expectedKeys.has(key)) continue;
      const artifact = artifacts.find(item => item.id === received.artifactId);
      const isSelectedAvailable = plannedArtifacts.some(item => item.id === received.artifactId);
      let reason: string;
      if (!isSelectedAvailable) reason = "Chunk belongs to an artifact that is not selected/available for this transfer and is ignored.";
      else {
        const existsOnArtifact = artifact?.chunks.some(chunk => chunk.index === received.index) ?? false;
        reason = existsOnArtifact
          ? "Chunk index was not part of the expected chunk manifest (possibly from a different artifact revision)."
          : "Chunk index does not exist in the current artifact chunk manifest.";
      }
      unrelatedChunks.push({ artifactId: received.artifactId, index: received.index, digest: received.digest, reason });
    }
  }
  const verifiedBytes = verifiedChunks.reduce((sum, chunk) => sum + chunk.sizeBytes, 0);
  const remainingTransferBytes = missingChunks.reduce((sum, chunk) => sum + chunk.sizeBytes, 0);
  const totalBytes = plannedArtifacts.reduce((sum, artifact) => sum + artifact.sizeBytes, 0);
  const totalRemainingBytes = sourceReplaced ? totalBytes : remainingTransferBytes;
  const canResume = resumeAttempted && !sourceReplaced;
  const resumeReport = {
    attempted: resumeAttempted,
    transferId: resumeFrom?.transferId ?? null,
    resumeSourceRevision,
    sourceReplaced,
    canResume,
    restartRequired: sourceReplaced,
    receivedCount: resumeFrom?.receivedChunks.length ?? 0,
    verifiedCount: verifiedChunks.length,
    corruptCount: corruptChunks.length,
    staleCount: staleChunks.length,
    unrelatedCount: unrelatedChunks.length,
    verifiedBytes,
    verifiedChunks,
    corruptChunks,
    staleChunks,
    missingChunks,
    unrelatedChunks,
    chunkStatus,
  };

  // Budget and destination checks.
  const peakDiskBytes = totalBytes;
  const withinMaxBytes = maxBytes === null ? null : totalBytes <= maxBytes;
  const withinQuota = quotaBytes === null ? null : totalBytes <= quotaBytes;
  const withinFreeSpace = destinationFreeBytes === null ? null : totalBytes <= destinationFreeBytes;
  const freeAfterBytes = destinationFreeBytes === null ? null : Math.max(0, destinationFreeBytes - totalBytes);
  if (withinMaxBytes === false) hardBlockers.push(`Selected artifacts (${round(totalBytes)} bytes) exceed request.maxBytes (${round(maxBytes as number)} bytes).`);
  if (withinQuota === false) hardBlockers.push(`Selected artifacts (${round(totalBytes)} bytes) exceed request.quotaBytes (${round(quotaBytes as number)} bytes).`);
  if (withinFreeSpace === false) hardBlockers.push(`Selected artifacts (${round(totalBytes)} bytes) exceed destination free space (${round(destinationFreeBytes as number)} bytes).`);

  const existingChecks: SelectiveTransferReport["destination"]["existingFileChecks"] = [];
  const conflicts: string[] = [];
  for (const file of destination.existingFiles) {
    const planned = plannedArtifacts.find(artifact => artifact.path === file.path);
    if (!planned) continue;
    if (file.complete === true && file.digest === planned.digest && (file.revision === undefined || file.revision === sourceRevision)) {
      existingChecks.push({ path: file.path, status: "already-complete", reasons: [] });
      continue;
    }
    const reasons: string[] = [];
    if (file.complete !== true) reasons.push("Existing destination file is incomplete.");
    if (file.digest !== undefined && file.digest !== planned.digest) reasons.push(`Existing destination digest ${file.digest} differs from expected ${planned.digest}.`);
    if (file.digest === undefined) reasons.push("Existing destination file has no digest to verify.");
    if (file.revision !== undefined && file.revision !== sourceRevision) reasons.push(`Existing destination revision "${file.revision}" differs from source revision "${sourceRevision}".`);
    existingChecks.push({ path: file.path, status: "conflict", reasons });
    conflicts.push(`Destination path "${file.path}" conflicts with the selected artifact: ${reasons.join(" ")}`);
  }
  for (const conflict of conflicts) hardBlockers.push(conflict);
  // Mention absent selected artifact paths for clarity.
  for (const artifact of plannedArtifacts) {
    if (!existingChecks.some(check => check.path === artifact.path)) existingChecks.push({ path: artifact.path, status: "absent", reasons: [] });
  }

  // Cleanup preview for stale/corrupt/unrelated chunks.
  const cleanupEntries: CleanupEntry[] = [];
  for (const chunk of [...staleChunks, ...corruptChunks]) {
    const reason = chunk.reason ?? (chunk.status === "stale" ? "Stale chunk from a replaced source revision." : "Corrupt or unverified chunk.");
    cleanupEntries.push({ path: `${stagingPath}/${chunk.artifactId}/chunk-${chunk.index}.part`, artifactId: chunk.artifactId, index: chunk.index, bytes: chunk.sizeBytes, reason });
  }
  for (const unrelated of unrelatedChunks) {
    const artifact = artifacts.find(item => item.id === unrelated.artifactId);
    const expectedChunk = artifact?.chunks.find(chunk => chunk.index === unrelated.index);
    cleanupEntries.push({ path: `${stagingPath}/${unrelated.artifactId}/chunk-${unrelated.index}.part`, artifactId: unrelated.artifactId, index: unrelated.index, bytes: expectedChunk?.sizeBytes ?? 0, reason: unrelated.reason });
  }
  const cleanupBytes = cleanupEntries.reduce((sum, entry) => sum + entry.bytes, 0);

  const incompleteChunkCount = missingChunks.length + staleChunks.length;
  const mixedRevisionBlocked = sourceReplaced;
  const blockedReasons = [...hardBlockers];
  if (!resumeAttempted) blockedReasons.push("Transfer has not started; finalization is available only after every chunk is verified and the source revision matches.");
  if (sourceReplaced) blockedReasons.push("Mixed revisions cannot open as complete: stale chunks from the replaced source are excluded and a clean restart is required.");
  if (incompleteChunkCount > 0) blockedReasons.push(`${incompleteChunkCount} chunk(s) are missing or unverified (${corruptChunks.length} corrupt, ${staleChunks.length} stale).`);
  const readyToFinalize = hardBlockers.length === 0 && resumeAttempted && !sourceReplaced && plannedArtifacts.length > 0 && incompleteChunkCount === 0;
  const finalizeReason = readyToFinalize
    ? `All ${plannedArtifacts.length} artifact(s) and every chunk match source revision "${sourceRevision}"; the staging directory can be atomically finalized.`
    : hardBlockers.length > 0
      ? `Finalization blocked: ${hardBlockers.join(" ")}`
      : sourceReplaced
        ? `Finalization blocked: mixed source revisions (interrupted from "${resumeSourceRevision}", current "${sourceRevision}") cannot open as complete; restart from a clean staging directory.`
        : !resumeAttempted
          ? "Finalization is not ready: no transfer progress has been supplied yet."
          : `Finalization is not ready: ${incompleteChunkCount} chunk(s) still need verified transfer.`;
  const status: SelectiveTransferReport["status"] = hardBlockers.length > 0 ? "blocked" : readyToFinalize ? "ready-to-finalize" : resumeAttempted ? "in-progress" : "planned";
  const percentVerified = resumeAttempted && !sourceReplaced && totalBytes > 0 ? round((verifiedBytes / totalBytes) * 100) : resumeAttempted && !sourceReplaced && totalBytes === 0 ? 100 : null;

  const steps = [
    `Write only missing verified chunks into "${stagingPath}/<artifact>/chunk-<index>.part" and record each digest.`,
    `Recheck every chunk digest and size against the manifest and confirm source revision "${sourceRevision}" is unchanged before finalization.`,
    "Build each destination file from its verified chunks in the staging directory and fsync the file.",
    "Atomically rename each completed staging file over its destination path, then write a completion manifest carrying transferId, source revision and artifact digests.",
    "Remove only staging .part files and the empty staging directory listed in cleanup after every rename succeeds.",
  ];
  const findings: string[] = [];
  findings.push(`Selective transfer "${transferId}" for source revision "${sourceRevision}": selected ${plannedArtifacts.length} available artifact(s), ${round(totalBytes)} bytes; ${resumeAttempted ? `${verifiedChunks.length} chunk(s) verified (${round(verifiedBytes)} bytes), ${round(totalRemainingBytes)} bytes remaining` : "fresh plan, no transfer progress supplied"}.`);
  if (missingRequested.model || missingRequested.scalarHistory || missingRequested.fullFields || missingRequested.timeSteps.length > 0) {
    findings.push(`Requested selection has no artifact for: ${[
      missingRequested.model ? "model" : "", missingRequested.scalarHistory ? "scalarHistory" : "", missingRequested.fullFields ? "fullFields" : "",
      ...missingRequested.timeSteps.map(time => `timeStep ${time}`),
    ].filter(Boolean).join(", ")}.`);
  }
  if (availabilityReport.hasUnavailable) findings.push(`${availabilityReport.unavailableArtifacts.length} selected artifact(s) are unavailable: ${availabilityReport.unavailableArtifacts.map(item => `${item.id} (${item.reason})`).join(", ")}; ${availabilityReport.proceedsWithAvailable ? "request.allowPartial permits proceeding with the available subset." : "request.allowPartial is false, so the transfer is blocked."}`);
  if (sourceReplaced) findings.push(`Source revision was replaced during the interrupted transfer ("${resumeSourceRevision}" -> "${sourceRevision}"): ${staleChunks.length} stale chunk(s) excluded; mixed revisions cannot open as complete and a clean restart is required.`);
  else if (resumeAttempted && corruptChunks.length > 0) findings.push(`${corruptChunks.length} received chunk(s) failed verification and are not counted as progress: ${corruptChunks.map(chunk => `${chunk.artifactId}[${chunk.index}] (${chunk.reason ?? "invalid"})`).join(", ")}.`);
  if (unrelatedChunks.length > 0) findings.push(`${unrelatedChunks.length} received chunk(s) do not belong to the current selection/manifest and are ignored/cleanup candidates.`);
  if (conflicts.length > 0) findings.push(`Destination conflicts block finalization: ${conflicts.join(" ")}`);
  if (withinMaxBytes === false || withinQuota === false || withinFreeSpace === false) findings.push(`Transfer size ${round(totalBytes)} bytes exceeds a declared budget or free-space limit (maxBytes ${maxBytes ?? "none"}, quotaBytes ${quotaBytes ?? "none"}, destinationFreeBytes ${destinationFreeBytes ?? "none"}).`);
  if (cleanupEntries.length > 0) findings.push(`Cleanup preview lists ${cleanupEntries.length} temporary/partial chunk file(s) (${round(cleanupBytes)} bytes) under "${stagingPath}"; nothing is removed by this tool.`);
  findings.push(finalizeReason);

  return {
    version: 1, transferId, sourceRevision,
    selection: {
      requested: { includeModel, includeScalarHistory, timeSteps: requestedTimeSteps, includeFullFields },
      selectedIds, unselectedIds,
      selectedArtifacts: plannedArtifacts.map(artifact => ({ id: artifact.id, kind: artifact.kind, path: artifact.path, timeStep: artifact.timeStep, sizeBytes: artifact.sizeBytes, digest: artifact.digest, chunkCount: artifact.chunks.length })),
      missingRequested,
    },
    availability: availabilityReport,
    resume: resumeReport,
    totals: {
      selectedCount: plannedArtifacts.length, totalBytes, verifiedBytes: verifiedBytes,
      remainingTransferBytes: totalRemainingBytes, percentVerified, cleanupBytes,
      diskEstimate: { stagingBytes: totalBytes, finalBytes: totalBytes, peakBytes: peakDiskBytes },
    },
    budget: {
      selectedBytes: totalBytes, remainingTransferBytes: totalRemainingBytes, maxBytes, quotaBytes, destinationFreeBytes,
      withinMaxBytes, withinQuota, withinFreeSpace, freeAfterBytes, peakDiskBytes,
    },
    destination: { stagingPath, existingFileChecks: existingChecks, conflicts },
    finalization: {
      atomic: true, ready: readyToFinalize, reason: finalizeReason, mixedRevisionBlocked,
      incompleteChunkCount, blockedReasons, steps, cleanup: cleanupEntries,
    },
    cleanupPlan: {
      stagingPath, entries: cleanupEntries, bytes: cleanupBytes,
      note: "Preview only: remove only listed temporary/partial chunk files after the finalization or restart decision; nothing is deleted or written by this tool.",
    },
    status, executionAllowed: false, finalized: false, openedAsComplete: false,
    findings,
    formula: `Selected artifacts are the available artifacts whose kind matches includeModel/includeScalarHistory/includeFullFields or whose timeStep is listed in request.timeSteps; artifacts with available=false block finalization unless request.allowPartial is true, in which case only the available subset is planned. Each artifact uses its explicit chunks manifest (indices 0..n-1 with size sum equal to artifact.sizeBytes) or one synthesized chunk (index 0, artifact digest/size). Resume compares each received chunk against the expected (artifactId,index) digest and size: it is verified only when the transfer is not from a replaced source revision, verified is not false, digest and supplied actualDigest/size match; mismatching chunks are corrupt and remain required, chunks from a replaced source revision (resumeFrom.sourceRevision !== revision) are stale and excluded, verifiedBytes sums verified chunks and remainingTransferBytes sums missing/corrupt chunks (or totalBytes when the source was replaced and stale chunks must all be re-fetched). totalBytes = sum of planned artifact sizeBytes; percentVerified = verifiedBytes/totalBytes × 100 for an un-replaced resumed transfer (null for a fresh transfer or unknown total). Budget checks: totalBytes <= maxBytes, totalBytes <= quotaBytes, totalBytes <= destinationFreeBytes; disk estimate stages/finalizes totalBytes once with peakDiskBytes = totalBytes, and freeAfterBytes = max(0, destinationFreeBytes − totalBytes) when free space is declared. Atomic finalization is ready only with no hard blockers (missing requested selection, unavailable without allowPartial, budget/disk limits, destination conflicts, replaced source revision), an existing resume, a non-replaced source revision, at least one planned artifact and zero missing/corrupt/stale chunks; cleanup lists only stale/corrupt/unrelated .part files under staging (bytes from expected chunk size or 0 when unknown).`,
    assumptions: [
      "Artifact manifests (kind/path/sizeBytes/digest/timeStep/chunks/availability), request selection/limits, received chunk digests and destination existing files are explicit caller-supplied records; the tool reads no result files, hashes no bytes and performs no transfer, extraction, staging write, rename, deletion or opening.",
      "Time-step selection matches the exact numeric timeStep declared on kind='timeStep' artifacts; duplicate time steps, duplicate artifact ids/paths and non-contiguous chunk indices are rejected. A non-timeStep artifact's timeStep label is informational and cannot be selected via request.timeSteps.",
      "Verified progress requires both declared received digest and supplied actualDigest (when given) and sizeBytes (when given) to match the expected chunk; verified=false, digest mismatch, size mismatch or actualDigest mismatch marks the chunk corrupt rather than partially accepting it. Fresh plans have no verified progress and cannot finalize yet.",
      "When resumeFrom.sourceRevision differs from revision, every received chunk is stale regardless of digest and cannot contribute to the current transfer; mixed revisions can never finalize or open as complete. Corrupt/unverified chunks are not counted toward verifiedBytes or percentVerified and must be re-fetched.",
      "Budget checks compare total selected bytes (not remaining bytes) to maxBytes/quotaBytes/free space. peakDiskBytes is the simple single-copy staging estimate (totalBytes) and ignores filesystem allocation overhead, existing destination bytes or temporary metadata; multi-filesystem rename copies are not modeled.",
      "Destination conflicts are checked only against paths listed in destination.existingFiles; an absent path is treated as absent, and an existing file is already complete only when complete=true, digest matches and revision is absent or equal to the source revision. The cleanup plan lists only stale/corrupt/unrelated received chunks under stagingPath and is never executed by this tool.",
    ],
    exclusions: [
      "No network protocol, chunk hashing/checksum computation, resumable download, disk mounting, quota enforcement or atomic rename is executed; received progress and disk sizes are trusted declared records, and actual byte-level verification must occur in the transfer implementation.",
      "Only scalar artifact metadata and chunks are modeled; nested archive directories, compression, encryption, delta encoding, parallel chunk ordering, filesystem block allocation, symlink replacement semantics and crash consistency of the destination filesystem are not simulated.",
      "No full-field content is inspected, no solver/result format is parsed or converted, and no project/study revision database is consulted; source replacement is detected only by comparing the declared resumeFrom.sourceRevision with revision (and destination file revision/digest conflicts).",
      "The cleanup preview does not verify that files on disk are safe to delete beyond the declared chunk paths and must be reviewed by a transferring implementation; the tool never deletes, finalizes, opens or marks anything complete.",
    ],
  };
}

export function selectiveTransferTool(): AppTool {
  return {
    name: "app__plan_selective_transfer",
    description:
      "Read-only selective result-transfer planner over explicit artifacts and chunk manifests. Selects model, scalar history and chosen time steps (optionally full fields), reports unavailable selected artifacts and partial-availability behavior, estimates transfer/disk/quota usage, verifies received chunks for deterministic resume, discards corrupt chunks and refuses/reports mixed source revisions as unable to open complete, checks destination conflicts, previews an atomic finalization procedure and lists temporary cleanup candidates. Never transfers, writes, deletes, finalizes or opens files.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["revision", "artifacts", "request"],
      properties: {
        transferId: { type: "string", minLength: 1 },
        revision: { type: "string", minLength: 1 },
        request: {
          type: "object", additionalProperties: false,
          properties: {
            includeModel: { type: "boolean" }, includeScalarHistory: { type: "boolean" },
            timeSteps: { type: "array", maxItems: 1000, items: { type: "number" } },
            includeFullFields: { type: "boolean" }, allowPartial: { type: "boolean" },
            maxBytes: { type: "number", minimum: 0 }, quotaBytes: { type: "number", minimum: 0 },
            destinationFreeBytes: { type: "number", minimum: 0 },
          },
        },
        artifacts: {
          type: "array", minItems: 1, maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "kind", "path", "sizeBytes", "digest"],
            properties: {
              id: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["model", "scalarHistory", "timeStep", "fullField", "other"] },
              path: { type: "string", minLength: 1 }, sizeBytes: { type: "number", minimum: 0 },
              digest: { type: "string", minLength: 1 }, timeStep: { type: "number" },
              available: { type: "boolean" }, unavailableReason: { type: "string", minLength: 1 },
              chunks: {
                type: "array", minItems: 1, maxItems: 5000,
                items: {
                  type: "object", additionalProperties: false, required: ["index", "sizeBytes", "digest"],
                  properties: { index: { type: "integer", minimum: 0 }, sizeBytes: { type: "number", minimum: 0 }, digest: { type: "string", minLength: 1 } },
                },
              },
            },
          },
        },
        resumeFrom: {
          type: "object", additionalProperties: false, required: ["sourceRevision"],
          properties: {
            transferId: { type: "string", minLength: 1 }, sourceRevision: { type: "string", minLength: 1 },
            receivedChunks: {
              type: "array", maxItems: 10000,
              items: {
                type: "object", additionalProperties: false, required: ["artifactId", "index", "digest"],
                properties: {
                  artifactId: { type: "string", minLength: 1 }, index: { type: "integer", minimum: 0 }, digest: { type: "string", minLength: 1 },
                  actualDigest: { type: "string", minLength: 1 }, verified: { type: "boolean" }, sizeBytes: { type: "number", minimum: 0 },
                },
              },
            },
          },
        },
        destination: {
          type: "object", additionalProperties: false,
          properties: {
            stagingPath: { type: "string", minLength: 1 },
            existingFiles: {
              type: "array", maxItems: 5000,
              items: {
                type: "object", additionalProperties: false, required: ["path"],
                properties: {
                  path: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 },
                  digest: { type: "string", minLength: 1 }, complete: { type: "boolean" },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => planSelectiveTransfer(args as unknown as SelectiveTransferOptions),
  };
}
