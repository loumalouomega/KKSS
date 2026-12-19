/**
 * Archival research package audit and RO-Crate metadata builder over explicit
 * package/file/recipe/replay records (pure, Electron-free; no file writes,
 * downloads or repository publishing).
 *
 * Exports an RO-Crate 1.1 JSON-LD graph with authors/ORCIDs, licenses, file
 * checksums and citation metadata; previews exclusions for private notes,
 * credential patterns, restricted data and machine-specific paths without
 * leaking flagged content; validates archive structure and figure-recipe input
 * presence offline; verifies a clean-room replay record (environment locks,
 * source-run digest, file digests, produced values/digest) for one recipe; and
 * renders a separate reviewed deposit plan where publication always requires
 * author confirmation and is never performed by the tool.
 */
import type { AppTool } from "../chat/appTools";

export type ArchivalFileKind = "data" | "figure" | "notebook" | "code" | "other";
export type ArchivalVisibility = "public" | "privateNote" | "credential" | "restrictedData";
export type ExclusionCategory = "privateNote" | "credential" | "restrictedData" | "machinePath";
export interface ArchivalAuthorInput { name: string; orcid?: string; affiliation?: string; }
export interface ArchivalCitationInput { title: string; year?: number; doi?: string; journal?: string; publisher?: string; }
export interface ArchivalFileInput {
  path: string;
  sizeBytes: number;
  digest: string;
  mediaType?: string;
  kind?: ArchivalFileKind;
  visibility?: ArchivalVisibility;
  license?: string;
  redistributionAllowed?: boolean;
  restrictedReason?: string;
  contentSample?: string;
  originalLocation?: string;
}
export interface ArchivalEnvironmentLockInput { name: string; version?: string; digest?: string; }
export interface ArchivalFigureRecipeInput {
  id: string;
  title?: string;
  sourceRunDigest: string;
  files: string[];
  values?: Record<string, number | string>;
  outputDigest?: string;
  figurePath?: string;
}
export interface ArchivalPackageInput {
  id?: string;
  name: string;
  description?: string;
  authors?: ArchivalAuthorInput[];
  license?: string;
  citation?: ArchivalCitationInput;
  files: ArchivalFileInput[];
  environmentLocks?: ArchivalEnvironmentLockInput[];
  figureRecipes?: ArchivalFigureRecipeInput[];
}
export interface ArchivalCleanRoomInput {
  recipeId: string;
  directory: string;
  environmentLocksVerified: boolean;
  sourceRunDigest: string;
  fileDigests: Record<string, string>;
  producedValues?: Record<string, number | string>;
  producedDigest?: string;
}
export type DepositStatus = "draft" | "in-review" | "publish-requested";
export interface ArchivalDepositInput {
  repository?: string;
  status?: DepositStatus;
  reviewerDecision?: "pending" | "approved" | "rejected";
  authorConfirmed?: boolean;
}
export interface ArchivalPackageOptions {
  package: ArchivalPackageInput;
  cleanRoom?: ArchivalCleanRoomInput;
  deposit?: ArchivalDepositInput;
}

interface ParsedAuthor { name: string; orcid: string | null; affiliation: string | null; }
interface ParsedCitation { title: string; year: number | null; doi: string | null; journal: string | null; publisher: string | null; }
interface ParsedFile {
  path: string; sizeBytes: number; digest: string; mediaType: string | null; kind: ArchivalFileKind | null;
  visibility: ArchivalVisibility | null; license: string | null; redistributionAllowed: boolean;
  restrictedReason: string | null; contentSample: string | null; originalLocation: string | null;
}
interface ParsedLock { name: string; version: string | null; digest: string | null; }
interface ParsedRecipe {
  id: string; title: string | null; sourceRunDigest: string; files: string[];
  values: Record<string, number | string> | null; outputDigest: string | null; figurePath: string | null;
}
interface IncludedFileRow {
  path: string; sizeBytes: number; digest: string; mediaType: string | null; kind: ArchivalFileKind | null;
  visibility: "public" | null; license: string | null;
}
interface ExcludedFileRow { path: string; sizeBytes: number; categories: ExclusionCategory[]; reasons: string[]; }
interface CompletenessIssue { code: string; message: string; blocking: boolean; }

export interface ArchivalPackageReport {
  version: 1;
  packageId: string;
  packageName: string;
  includedFiles: IncludedFileRow[];
  exclusionPreview: {
    categories: Record<ExclusionCategory, string[]>;
    excludedFiles: ExcludedFileRow[];
    includedCount: number;
    excludedCount: number;
    includedBytes: number;
    excludedBytes: number;
  };
  roCrate: {
    "@context": string;
    "@graph": Array<Record<string, unknown>>;
    metadata: {
      packageId: string;
      description: string | null;
      authors: ParsedAuthor[];
      license: string | null;
      citation: ParsedCitation | null;
      environmentLocks: ParsedLock[];
      figureRecipes: ParsedRecipe[];
      checksums: Array<{ path: string; algorithm: "sha256"; digest: string; sizeBytes: number }>;
      excludedFiles: Array<{ path: string; categories: ExclusionCategory[] }>;
    };
  };
  completeness: { complete: boolean; blockingIssueCount: number; warningCount: number; issues: CompletenessIssue[] };
  figureRecipeChecks: Array<{
    recipeId: string;
    sourceRunDigest: string;
    files: Array<{ path: string; included: boolean; excluded: boolean; archiveDigest: string | null; passed: boolean; reason: string | null }>;
    valuesDeclared: boolean;
    outputDigestDeclared: boolean;
    issueCount: number;
  }>;
  offlineValidation: {
    valid: boolean;
    checks: Array<{ name: string; passed: boolean; reason: string | null }>;
    recipeIssues: Array<{ recipeId: string; path: string; reason: string }>;
    includedFileCount: number;
  };
  cleanRoomReplay: {
    available: boolean;
    verified: boolean;
    reason: string;
    recipeId: string | null;
    directory: string | null;
    checks: Array<{ name: string; passed: boolean; reason: string | null }>;
    fileChecks: Array<{ path: string; archiveDigest: string | null; cleanDigest: string | null; passed: boolean; reason: string | null }>;
    valuesMatch: boolean | null;
    digestMatch: boolean | null;
    producedValues: Record<string, number | string> | null;
  };
  deposit: {
    repository: string | null;
    status: DepositStatus;
    draftStage: boolean;
    reviewedDepositSeparate: true;
    publicationRequiresAuthorConfirmation: true;
    authorConfirmed: boolean;
    reviewerDecision: "pending" | "approved" | "rejected";
    blockers: string[];
    requirementsSatisfied: boolean;
    readyForManualPublication: boolean;
    allowedToPublish: false;
    published: false;
    toolSubmitted: false;
    note: string;
  };
  summary: {
    packageId: string; fileCount: number; includedFileCount: number; excludedFileCount: number;
    includedBytes: number; excludedBytes: number; authorCount: number; authorOrcidCount: number;
    environmentLockCount: number; figureRecipeCount: number;
    completenessBlockingIssueCount: number; completenessWarningCount: number;
    offlineValidationValid: boolean; cleanRoomAvailable: boolean; cleanRoomVerified: boolean;
    depositRequirementsSatisfied: boolean; readyForManualPublication: boolean;
  };
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const FILE_KINDS: ArchivalFileKind[] = ["data", "figure", "notebook", "code", "other"];
const VISIBILITIES: ArchivalVisibility[] = ["public", "privateNote", "credential", "restrictedData"];
const DEPOSIT_STATUSES: DepositStatus[] = ["draft", "in-review", "publish-requested"];
const REVIEW_DECISIONS = ["pending", "approved", "rejected"] as const;
const CATEGORY_ORDER: ExclusionCategory[] = ["privateNote", "credential", "restrictedData", "machinePath"];
const SHA256_RE = /^[0-9a-f]{64}$/i;
const ORCID_RE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i;

const nonEmpty = (value: unknown, path: string, maxLength = 2000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolOrDefault = (value: unknown, path: string, fallback: boolean): boolean => {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const nonNegative = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error(`${path} must be a non-negative finite number.`);
  return value;
};
const parseSha256 = (value: unknown, path: string): string => {
  if (typeof value !== "string" || !SHA256_RE.test(value.trim())) throw new Error(`${path} must be a 64-character SHA-256 hex digest.`);
  return value.trim().toLowerCase();
};
const round = (value: number): number => Number(value.toPrecision(12));

function parseValuesMap(value: unknown, path: string): Record<string, number | string> | null {
  if (value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} must be an object when given.`);
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length > 1000) throw new Error(`${path} is limited to 1000 entries.`);
  const out: Record<string, number | string> = {};
  for (const key of keys) {
    if (!key.trim()) throw new Error(`${path} contains an empty key.`);
    const item = record[key];
    if (typeof item === "string") {
      if (item.length > 2000) throw new Error(`${path}.${key} is limited to 2000 characters.`);
      out[key] = item;
    } else if (typeof item === "number" && Number.isFinite(item)) {
      out[key] = item;
    } else {
      throw new Error(`${path}.${key} must be a string or finite number.`);
    }
  }
  return out;
}
function valuesEqual(expected: number | string, produced: number | string | undefined): { match: boolean; reason: string | null } {
  if (produced === undefined) return { match: false, reason: "Produced value is missing." };
  if (typeof expected === "number" && typeof produced === "number") {
    const scale = Math.max(1, Math.abs(expected), Math.abs(produced));
    if (Math.abs(expected - produced) <= 1e-9 * scale) return { match: true, reason: null };
    return { match: false, reason: `Expected ${round(expected)} but produced ${round(produced)}.` };
  }
  if (typeof expected === "string" && typeof produced === "string" && expected === produced) return { match: true, reason: null };
  if (typeof expected !== typeof produced) return { match: false, reason: `Expected type ${typeof expected} but produced type ${typeof produced}.` };
  return { match: false, reason: `Expected "${String(expected)}" but produced "${String(produced)}".` };
}

interface ExclusionResult { categories: ExclusionCategory[]; reasons: string[]; }
function classifyExclusions(file: ParsedFile): ExclusionResult {
  const categories = new Set<ExclusionCategory>();
  const reasons: string[] = [];
  const rawPath = file.path;
  const sample = file.contentSample ?? "";
  const original = file.originalLocation ?? "";
  // Private notes: explicit visibility or path markers.
  if (file.visibility === "privateNote" || /(^|\/)(?:\.kkss\/user|private-notes|private)(?:\/|$)/i.test(rawPath)) {
    categories.add("privateNote");
    reasons.push("Private note: excluded from the public archive (explicit visibility or private path).");
  }
  // Credentials: explicit visibility, sensitive paths or credential-shaped content.
  const credentialPath = /(^|\/)(?:\.env(?:\.[^/]*)?|id_rsa|id_ed25519|credentials?(?:\.[A-Za-z0-9]+)?|secrets?(?:\.[A-Za-z0-9]+)?)$/i.test(rawPath);
  const credentialContent = /\b(?:api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*['"]?[^\s'"]{4,}/i.test(sample)
    || /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{16,})\b/.test(sample)
    || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(sample);
  if (file.visibility === "credential" || credentialPath || credentialContent) {
    categories.add("credential");
    reasons.push("Credential or secret material detected (visibility, filename or content pattern); excluded from the archive.");
  }
  // Restricted data / redistribution not allowed.
  if (file.visibility === "restrictedData" || !file.redistributionAllowed) {
    categories.add("restrictedData");
    reasons.push(file.restrictedReason ? `Restricted data: ${file.restrictedReason}` : "Restricted data: redistribution is not allowed.");
  }
  // Machine-specific paths in the archive path, original location or content sample.
  const machinePathInText = /(?:^|[\s'"`])(?:\/home\/|\/Users\/|\/mnt\/|\/opt\/|[A-Za-z]:\\)[^\s'"`]*/.test(sample)
    || /(?:^|[\s'"`])(?:\/home\/|\/Users\/|\/mnt\/|\/opt\/|[A-Za-z]:\\)/.test(original);
  const absolutePath = /^(?:\/|~\/|[A-Za-z]:[\\/])/.test(rawPath);
  if (absolutePath || machinePathInText || /^\/|^~\/|^[A-Za-z]:[\\/]/.test(original)) {
    categories.add("machinePath");
    reasons.push("Machine-specific absolute path detected (archive path, original location or content sample); excluded from the portable archive.");
  }
  const ordered = CATEGORY_ORDER.filter(category => categories.has(category));
  return { categories: ordered, reasons: [...new Set(reasons)] };
}

export function evaluateArchivalPackage(options: ArchivalPackageOptions): ArchivalPackageReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Archival-package arguments must be an object.");
  const packageRaw = options.package;
  if (!packageRaw || typeof packageRaw !== "object" || Array.isArray(packageRaw)) throw new Error("package must be an object.");
  const pr = packageRaw as unknown as Record<string, unknown>;
  const packageName = nonEmpty(pr.name, "package.name", 300);
  const packageId = optionalString(pr.id, "package.id", 200) ?? packageName;
  const description = optionalString(pr.description, "package.description", 2000);

  let authors: ParsedAuthor[] = [];
  if (pr.authors !== undefined) {
    if (!Array.isArray(pr.authors)) throw new Error("package.authors must be an array when given.");
    if (pr.authors.length > 100) throw new Error("package.authors is limited to 100 entries.");
    authors = pr.authors.map((raw, index) => {
      const path = `package.authors[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const record = raw as unknown as Record<string, unknown>;
      const orcid = optionalString(record.orcid, `${path}.orcid`, 40);
      if (orcid !== null && !ORCID_RE.test(orcid)) throw new Error(`${path}.orcid must look like 0000-0000-0000-0000.`);
      return {
        name: nonEmpty(record.name, `${path}.name`, 200),
        orcid: orcid ? orcid.toUpperCase() : null,
        affiliation: optionalString(record.affiliation, `${path}.affiliation`, 300),
      };
    });
  }
  const license = optionalString(pr.license, "package.license", 200);
  let citation: ParsedCitation | null = null;
  if (pr.citation !== undefined) {
    if (!pr.citation || typeof pr.citation !== "object" || Array.isArray(pr.citation)) throw new Error("package.citation must be an object when given.");
    const cr = pr.citation as unknown as Record<string, unknown>;
    let year: number | null = null;
    if (cr.year !== undefined) {
      if (typeof cr.year !== "number" || !Number.isFinite(cr.year) || !Number.isInteger(cr.year)) throw new Error("package.citation.year must be an integer when given.");
      year = cr.year;
    }
    citation = {
      title: nonEmpty(cr.title, "package.citation.title", 500),
      year,
      doi: optionalString(cr.doi, "package.citation.doi", 200),
      journal: optionalString(cr.journal, "package.citation.journal", 300),
      publisher: optionalString(cr.publisher, "package.citation.publisher", 300),
    };
  }

  if (!Array.isArray(pr.files) || pr.files.length < 1) throw new Error("package.files needs at least one file entry.");
  if (pr.files.length > 5000) throw new Error("package.files is limited to 5000 entries.");
  const seenPaths = new Set<string>();
  const files: ParsedFile[] = pr.files.map((raw, index) => {
    const path = `package.files[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const filePath = nonEmpty(record.path, `${path}.path`, 1000);
    if (seenPaths.has(filePath)) throw new Error(`Duplicate package file path "${filePath}".`);
    seenPaths.add(filePath);
    const sizeBytes = nonNegative(record.sizeBytes, `${path}.sizeBytes`);
    const digest = parseSha256(record.digest, `${path}.digest`);
    let kind: ArchivalFileKind | null = null;
    if (record.kind !== undefined) {
      if (!FILE_KINDS.includes(record.kind as ArchivalFileKind)) throw new Error(`${path}.kind must be data, figure, notebook, code or other.`);
      kind = record.kind as ArchivalFileKind;
    }
    let visibility: ArchivalVisibility | null = null;
    if (record.visibility !== undefined) {
      if (!VISIBILITIES.includes(record.visibility as ArchivalVisibility)) throw new Error(`${path}.visibility must be public, privateNote, credential or restrictedData.`);
      visibility = record.visibility as ArchivalVisibility;
    }
    const redistributionAllowed = boolOrDefault(record.redistributionAllowed, `${path}.redistributionAllowed`, true);
    let contentSample: string | null = null;
    if (record.contentSample !== undefined) {
      if (typeof record.contentSample !== "string") throw new Error(`${path}.contentSample must be a string when given.`);
      if (record.contentSample.length > 20000) throw new Error(`${path}.contentSample is limited to 20000 characters.`);
      contentSample = record.contentSample;
    }
    return {
      path: filePath, sizeBytes: round(sizeBytes), digest,
      mediaType: optionalString(record.mediaType, `${path}.mediaType`, 200),
      kind, visibility, license: optionalString(record.license, `${path}.license`, 200),
      redistributionAllowed, restrictedReason: optionalString(record.restrictedReason, `${path}.restrictedReason`, 500),
      contentSample, originalLocation: optionalString(record.originalLocation, `${path}.originalLocation`, 1000),
    };
  });

  let environmentLocks: ParsedLock[] = [];
  if (pr.environmentLocks !== undefined) {
    if (!Array.isArray(pr.environmentLocks)) throw new Error("package.environmentLocks must be an array when given.");
    if (pr.environmentLocks.length > 500) throw new Error("package.environmentLocks is limited to 500 entries.");
    const lockNames = new Set<string>();
    environmentLocks = pr.environmentLocks.map((raw, index) => {
      const path = `package.environmentLocks[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const record = raw as unknown as Record<string, unknown>;
      const name = nonEmpty(record.name, `${path}.name`, 200);
      if (lockNames.has(name)) throw new Error(`Duplicate environment lock name "${name}".`);
      lockNames.add(name);
      return {
        name,
        version: optionalString(record.version, `${path}.version`, 200),
        digest: optionalString(record.digest, `${path}.digest`, 200),
      };
    });
  }
  let figureRecipes: ParsedRecipe[] = [];
  if (pr.figureRecipes !== undefined) {
    if (!Array.isArray(pr.figureRecipes)) throw new Error("package.figureRecipes must be an array when given.");
    if (pr.figureRecipes.length > 200) throw new Error("package.figureRecipes is limited to 200 entries.");
    const recipeIds = new Set<string>();
    figureRecipes = pr.figureRecipes.map((raw, index) => {
      const path = `package.figureRecipes[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const record = raw as unknown as Record<string, unknown>;
      const id = nonEmpty(record.id, `${path}.id`, 160);
      if (recipeIds.has(id)) throw new Error(`Duplicate figure recipe id "${id}".`);
      recipeIds.add(id);
      if (!Array.isArray(record.files) || record.files.length < 1 || record.files.length > 2000) throw new Error(`${path}.files must list 1-2000 input files.`);
      const recipeFiles: string[] = [];
      const recipeFileSet = new Set<string>();
      record.files.forEach((item, fileIndex) => {
        const filePath = nonEmpty(item, `${path}.files[${fileIndex}]`, 1000);
        if (recipeFileSet.has(filePath)) throw new Error(`Duplicate file "${filePath}" in figure recipe "${id}".`);
        recipeFileSet.add(filePath);
        recipeFiles.push(filePath);
      });
      return {
        id,
        title: optionalString(record.title, `${path}.title`, 300),
        sourceRunDigest: parseSha256(record.sourceRunDigest, `${path}.sourceRunDigest`),
        files: recipeFiles,
        values: parseValuesMap(record.values, `${path}.values`),
        outputDigest: record.outputDigest === undefined ? null : parseSha256(record.outputDigest, `${path}.outputDigest`),
        figurePath: optionalString(record.figurePath, `${path}.figurePath`, 1000),
      };
    });
  }
  const recipeById = new Map(figureRecipes.map(recipe => [recipe.id, recipe]));

  // Clean-room replay input validation.
  let cleanRoomInput: {
    recipeId: string; directory: string; environmentLocksVerified: boolean; sourceRunDigest: string;
    fileDigests: Record<string, string>; producedValues: Record<string, number | string> | null; producedDigest: string | null;
  } | null = null;
  if (options.cleanRoom !== undefined) {
    if (!options.cleanRoom || typeof options.cleanRoom !== "object" || Array.isArray(options.cleanRoom)) throw new Error("cleanRoom must be an object when given.");
    const cr = options.cleanRoom as unknown as Record<string, unknown>;
    const recipeId = nonEmpty(cr.recipeId, "cleanRoom.recipeId", 160);
    if (!recipeById.has(recipeId)) throw new Error(`cleanRoom.recipeId references unknown figure recipe "${recipeId}".`);
    if (typeof cr.environmentLocksVerified !== "boolean") throw new Error("cleanRoom.environmentLocksVerified must be a boolean.");
    if (!cr.fileDigests || typeof cr.fileDigests !== "object" || Array.isArray(cr.fileDigests)) throw new Error("cleanRoom.fileDigests must be an object of relative paths to SHA-256 digests.");
    const fileDigestKeys = Object.keys(cr.fileDigests as Record<string, unknown>);
    if (fileDigestKeys.length > 2000) throw new Error("cleanRoom.fileDigests is limited to 2000 entries.");
    const fileDigests: Record<string, string> = {};
    for (const key of fileDigestKeys) {
      if (!key.trim()) throw new Error("cleanRoom.fileDigests contains an empty path key.");
      fileDigests[key] = parseSha256((cr.fileDigests as Record<string, unknown>)[key], `cleanRoom.fileDigests.${key}`);
    }
    cleanRoomInput = {
      recipeId,
      directory: nonEmpty(cr.directory, "cleanRoom.directory", 1000),
      environmentLocksVerified: cr.environmentLocksVerified as boolean,
      sourceRunDigest: parseSha256(cr.sourceRunDigest, "cleanRoom.sourceRunDigest"),
      fileDigests,
      producedValues: parseValuesMap(cr.producedValues, "cleanRoom.producedValues"),
      producedDigest: cr.producedDigest === undefined ? null : parseSha256(cr.producedDigest, "cleanRoom.producedDigest"),
    };
  }

  // Deposit input validation.
  let depositInput: { repository: string | null; status: DepositStatus; reviewerDecision: "pending" | "approved" | "rejected"; authorConfirmed: boolean };
  if (options.deposit !== undefined) {
    if (!options.deposit || typeof options.deposit !== "object" || Array.isArray(options.deposit)) throw new Error("deposit must be an object when given.");
    const dr = options.deposit as unknown as Record<string, unknown>;
    const status = dr.status === undefined ? "draft" : dr.status;
    if (!DEPOSIT_STATUSES.includes(status as DepositStatus)) throw new Error("deposit.status must be draft, in-review or publish-requested.");
    const reviewerDecision = dr.reviewerDecision === undefined ? "pending" : dr.reviewerDecision;
    if (!REVIEW_DECISIONS.includes(reviewerDecision as typeof REVIEW_DECISIONS[number])) throw new Error("deposit.reviewerDecision must be pending, approved or rejected.");
    depositInput = {
      repository: optionalString(dr.repository, "deposit.repository", 300),
      status: status as DepositStatus,
      reviewerDecision: reviewerDecision as typeof REVIEW_DECISIONS[number],
      authorConfirmed: boolOrDefault(dr.authorConfirmed, "deposit.authorConfirmed", false),
    };
  } else {
    depositInput = { repository: null, status: "draft", reviewerDecision: "pending", authorConfirmed: false };
  }

  // Preview exclusions and included files.
  const excludedFiles: ExcludedFileRow[] = [];
  const includedFiles: IncludedFileRow[] = [];
  const categoryPreview: Record<ExclusionCategory, string[]> = { privateNote: [], credential: [], restrictedData: [], machinePath: [] };
  for (const file of files) {
    const exclusion = classifyExclusions(file);
    if (exclusion.categories.length > 0) {
      excludedFiles.push({ path: file.path, sizeBytes: file.sizeBytes, categories: exclusion.categories, reasons: exclusion.reasons });
      for (const category of exclusion.categories) categoryPreview[category].push(file.path);
    } else {
      includedFiles.push({
        path: file.path, sizeBytes: file.sizeBytes, digest: file.digest, mediaType: file.mediaType, kind: file.kind,
        visibility: file.visibility === "public" ? "public" : null, license: file.license,
      });
    }
  }
  const includedPathSet = new Set(includedFiles.map(file => file.path));
  const includedBytes = round(includedFiles.reduce((sum, file) => sum + file.sizeBytes, 0));
  const excludedBytes = round(excludedFiles.reduce((sum, file) => sum + file.sizeBytes, 0));

  // Offline validation and figure-recipe input checks.
  const figureRecipeChecks: ArchivalPackageReport["figureRecipeChecks"] = figureRecipes.map(recipe => {
    const recipeFileChecks = recipe.files.map(filePath => {
      const included = includedPathSet.has(filePath);
      const excluded = excludedFiles.some(file => file.path === filePath);
      const archiveDigest = includedFiles.find(file => file.path === filePath)?.digest ?? null;
      let reason: string | null = null;
      if (!included) reason = excluded ? `Required recipe file "${filePath}" was excluded from the archive by the exclusion preview.` : `Required recipe file "${filePath}" is not in the package files list.`;
      return { path: filePath, included, excluded, archiveDigest, passed: included, reason };
    });
    const issues = recipeFileChecks.filter(check => !check.passed);
    return {
      recipeId: recipe.id,
      sourceRunDigest: recipe.sourceRunDigest,
      files: recipeFileChecks,
      valuesDeclared: recipe.values !== null,
      outputDigestDeclared: recipe.outputDigest !== null,
      issueCount: issues.length,
    };
  });
  const recipeIssues = figureRecipeChecks.flatMap(check => check.files.filter(file => !file.passed).map(file => ({
    recipeId: check.recipeId, path: file.path, reason: file.reason as string,
  })));
  const offlineChecks: Array<{ name: string; passed: boolean; reason: string | null }> = [
    { name: "included-files-present", passed: includedFiles.length > 0, reason: includedFiles.length > 0 ? null : "All package files were excluded or none are included." },
    { name: "sha256-checksums-present", passed: includedFiles.every(file => SHA256_RE.test(file.digest)), reason: includedFiles.every(file => SHA256_RE.test(file.digest)) ? null : "An included file is missing a valid SHA-256 checksum." },
    { name: "recipe-inputs-present", passed: recipeIssues.length === 0, reason: recipeIssues.length === 0 ? null : "One or more figure-recipe input files are missing or excluded from the archive." },
    { name: "exclusion-preview-generated", passed: true, reason: null },
  ];
  const offlineValid = offlineChecks.every(check => check.passed);

  // Completeness issues (rights metadata and archive reproducibility metadata).
  const issues: CompletenessIssue[] = [];
  if (authors.length === 0) issues.push({ code: "missing-authors", message: "No authors are declared for the archive.", blocking: true });
  for (const author of authors) {
    if (author.orcid === null) issues.push({ code: "missing-author-orcid", message: `Author "${author.name}" has no ORCID identifier.`, blocking: false });
  }
  if (license === null) issues.push({ code: "missing-license", message: "Rights metadata: no license is declared for the package.", blocking: true });
  if (citation === null) issues.push({ code: "missing-citation", message: "Citation metadata (title/year/DOI) is not declared.", blocking: false });
  if (environmentLocks.length === 0) issues.push({ code: "missing-environment-locks", message: "No environment locks are declared; clean-room reproduction cannot be independently verified.", blocking: false });
  if (figureRecipes.length === 0) issues.push({ code: "missing-figure-recipes", message: "No figure recipes are declared for clean-room reproduction.", blocking: false });
  if (includedFiles.length === 0) issues.push({ code: "no-included-files", message: "No files remain in the archive after exclusions.", blocking: true });
  const blockingIssues = issues.filter(issue => issue.blocking);
  const completeness = { complete: blockingIssues.length === 0, blockingIssueCount: blockingIssues.length, warningCount: issues.filter(issue => !issue.blocking).length, issues };

  // Clean-room replay verification.
  let cleanRoomReplay: ArchivalPackageReport["cleanRoomReplay"];
  if (cleanRoomInput === null) {
    cleanRoomReplay = {
      available: false, verified: false,
      reason: "No clean-room replay record was supplied.",
      recipeId: null, directory: null, checks: [], fileChecks: [],
      valuesMatch: null, digestMatch: null, producedValues: null,
    };
  } else {
    const recipe = recipeById.get(cleanRoomInput.recipeId) as ParsedRecipe;
    const checks: Array<{ name: string; passed: boolean; reason: string | null }> = [];
    const locksVerified = cleanRoomInput.environmentLocksVerified && environmentLocks.length > 0;
    checks.push({
      name: "environment-locks-verified", passed: locksVerified,
      reason: locksVerified ? null : cleanRoomInput.environmentLocksVerified ? "No environment locks are declared in the package." : "Clean-room replay did not verify the environment locks.",
    });
    const sourceRunMatches = cleanRoomInput.sourceRunDigest === recipe.sourceRunDigest;
    checks.push({
      name: "source-run-digest", passed: sourceRunMatches,
      reason: sourceRunMatches ? null : `Clean-room source run digest ${cleanRoomInput.sourceRunDigest} does not match recipe "${recipe.id}" sourceRunDigest ${recipe.sourceRunDigest}.`,
    });
    const fileChecks = recipe.files.map(filePath => {
      const archiveFile = includedFiles.find(file => file.path === filePath) ?? null;
      const archiveDigest = archiveFile?.digest ?? null;
      const cleanDigest = cleanRoomInput.fileDigests[filePath] ?? null;
      let reason: string | null = null;
      if (!archiveFile || archiveDigest === null) reason = `Recipe input "${filePath}" is not included in the archive (missing or excluded).`;
      else if (cleanDigest === null) reason = `Clean-room directory has no digest for "${filePath}".`;
      else if (cleanDigest !== archiveDigest) reason = `Clean-room digest ${cleanDigest} for "${filePath}" does not match archive digest ${archiveDigest}.`;
      return { path: filePath, archiveDigest, cleanDigest, passed: reason === null, reason };
    });
    const filesOk = fileChecks.every(check => check.passed);
    checks.push({
      name: "recipe-input-digests", passed: filesOk,
      reason: filesOk ? null : `Clean-room replay file checks failed for ${fileChecks.filter(check => !check.passed).length} recipe input(s).`,
    });
    let valuesMatch: boolean | null = null;
    if (recipe.values !== null) {
      const producedValues = cleanRoomInput.producedValues ?? {};
      const mismatches: string[] = [];
      for (const key of Object.keys(recipe.values)) {
        const result = valuesEqual(recipe.values[key], producedValues[key]);
        if (!result.match) mismatches.push(`${key}: ${result.reason ?? "values differ"}`);
      }
      valuesMatch = mismatches.length === 0;
    }
    checks.push({
      name: "recipe-values", passed: recipe.values === null ? true : valuesMatch === true,
      reason: recipe.values === null ? null : valuesMatch ? null : "Produced recipe values do not match the declared expected values.",
    });
    let digestMatch: boolean | null = null;
    if (recipe.outputDigest !== null) {
      digestMatch = cleanRoomInput.producedDigest === recipe.outputDigest;
    }
    checks.push({
      name: "output-digest", passed: recipe.outputDigest === null ? true : digestMatch === true,
      reason: recipe.outputDigest === null ? null : digestMatch ? null : "Produced output digest is missing or does not match the declared recipe outputDigest.",
    });
    const verified = checks.every(check => check.passed) && filesOk;
    const firstFailure = checks.find(check => !check.passed) ?? null;
    cleanRoomReplay = {
      available: true, verified,
      reason: verified ? `Clean-room replay verified for recipe "${recipe.id}" in ${cleanRoomInput.directory}.` : firstFailure?.reason ?? "Clean-room replay verification failed.",
      recipeId: recipe.id, directory: cleanRoomInput.directory,
      checks, fileChecks, valuesMatch, digestMatch,
      producedValues: cleanRoomInput.producedValues,
    };
  }

  // RO-Crate 1.1 JSON-LD metadata.
  const graph: Array<Record<string, unknown>> = [];
  graph.push({
    "@type": "CreativeWork",
    "@id": "ro-crate-metadata.json",
    "conformsTo": { "@id": "https://w3id.org/ro/crate/1.1" },
  });
  const authorEntities = authors.map((author, index) => ({
    "@id": `#author-${index + 1}`,
    "@type": "Person",
    "name": author.name,
    ...(author.orcid ? { "identifier": `https://orcid.org/${author.orcid}` } : {}),
    ...(author.affiliation ? { "affiliation": author.affiliation } : {}),
  }));
  for (const entity of authorEntities) graph.push(entity);
  const dataset: Record<string, unknown> = {
    "@id": "./", "@type": "Dataset", "name": packageName,
    ...(description ? { "description": description } : {}),
    ...(license ? { "license": license } : {}),
    ...(authorEntities.length > 0 ? { "author": authorEntities.map(entity => ({ "@id": entity["@id"] })) } : {}),
    "hasPart": includedFiles.map(file => ({ "@id": file.path })),
  };
  if (citation) {
    dataset["citation"] = {
      "@type": "CreativeWork",
      "name": citation.title,
      ...(citation.year !== null ? { "datePublished": String(citation.year) } : {}),
      ...(citation.doi ? { "identifier": citation.doi } : {}),
      ...(citation.journal ? { "isPartOf": citation.journal } : {}),
      ...(citation.publisher ? { "publisher": citation.publisher } : {}),
    };
  }
  graph.push(dataset);
  for (const file of includedFiles) {
    graph.push({
      "@id": file.path, "@type": "File",
      ...(file.kind ? { "additionalType": file.kind } : {}),
      "contentSize": file.sizeBytes,
      "encodingFormat": file.mediaType ?? "application/octet-stream",
      "sha256": file.digest,
      ...(file.license ? { "license": file.license } : {}),
    });
  }
  const roCrate = {
    "@context": "https://w3id.org/ro/crate/1.1/context",
    "@graph": graph,
    metadata: {
      packageId, description, authors, license, citation,
      environmentLocks, figureRecipes,
      checksums: includedFiles.map(file => ({ path: file.path, algorithm: "sha256" as const, digest: file.digest, sizeBytes: file.sizeBytes })),
      excludedFiles: excludedFiles.map(file => ({ path: file.path, categories: file.categories })),
    },
  };

  // Separate reviewed repository deposit plan (never performed by the tool).
  const blockers: string[] = [];
  for (const issue of blockingIssues) blockers.push(`Completeness: ${issue.message}`);
  for (const check of offlineChecks) if (!check.passed && check.reason) blockers.push(`Offline validation: ${check.reason}`);
  if (!cleanRoomReplay.available) blockers.push("Clean-room replay evidence is missing; produce a verified replay of at least one figure recipe from a clean directory.");
  else if (!cleanRoomReplay.verified) blockers.push(`Clean-room replay is not verified: ${cleanRoomReplay.reason}`);
  if (depositInput.reviewerDecision !== "approved") blockers.push(`Separate repository deposit review decision is "${depositInput.reviewerDecision}"; reviewer approval is required.`);
  if (!depositInput.authorConfirmed) blockers.push("Author confirmation for publication has not been given.");
  const requirementsSatisfied = blockers.length === 0;
  const readyForManualPublication = requirementsSatisfied && depositInput.status === "publish-requested";
  const deposit: ArchivalPackageReport["deposit"] = {
    repository: depositInput.repository,
    status: depositInput.status,
    draftStage: depositInput.status === "draft",
    reviewedDepositSeparate: true,
    publicationRequiresAuthorConfirmation: true,
    authorConfirmed: depositInput.authorConfirmed,
    reviewerDecision: depositInput.reviewerDecision,
    blockers,
    requirementsSatisfied,
    readyForManualPublication,
    allowedToPublish: false as const,
    published: false as const,
    toolSubmitted: false as const,
    note: "Repository deposit is separate from the archive and reviewed before publication; this tool never publishes or deposits anything. Publication always requires explicit author confirmation.",
  };

  const summary = {
    packageId, fileCount: files.length, includedFileCount: includedFiles.length, excludedFileCount: excludedFiles.length,
    includedBytes, excludedBytes, authorCount: authors.length,
    authorOrcidCount: authors.filter(author => author.orcid !== null).length,
    environmentLockCount: environmentLocks.length, figureRecipeCount: figureRecipes.length,
    completenessBlockingIssueCount: blockingIssues.length, completenessWarningCount: completeness.warningCount,
    offlineValidationValid: offlineValid, cleanRoomAvailable: cleanRoomReplay.available, cleanRoomVerified: cleanRoomReplay.verified,
    depositRequirementsSatisfied: requirementsSatisfied, readyForManualPublication,
  };

  const findings: string[] = [];
  findings.push(`Archival package "${packageName}" (${packageId}): ${summary.fileCount} file(s), ${summary.includedFileCount} included (${includedBytes} bytes), ${summary.excludedFileCount} excluded (${excludedBytes} bytes); ${authors.length} author(s) (${summary.authorOrcidCount} with ORCID), ${environmentLocks.length} environment lock(s), ${figureRecipes.length} figure recipe(s).`);
  for (const category of CATEGORY_ORDER) {
    if (categoryPreview[category].length > 0) findings.push(`Exclusion preview (${category}): ${categoryPreview[category].join(", ")} — excluded from the portable archive.`);
  }
  for (const excluded of excludedFiles) findings.push(`Excluded file "${excluded.path}": categories ${excluded.categories.join(", ")} — ${excluded.reasons.join(" ")}`);
  if (issues.length === 0) findings.push("Archive completeness audit passed with no issues.");
  else for (const issue of issues) findings.push(`Completeness ${issue.blocking ? "blocker" : "warning"} (${issue.code}): ${issue.message}`);
  for (const issue of recipeIssues) findings.push(`Figure recipe "${issue.recipeId}" input issue for "${issue.path}": ${issue.reason}`);
  findings.push(`Offline archive validation: ${offlineValid ? "valid" : "invalid"} (${offlineChecks.filter(check => check.passed).length}/${offlineChecks.length} checks passed).`);
  if (cleanRoomReplay.available) {
    findings.push(`Clean-room replay for recipe "${cleanRoomReplay.recipeId}" in ${cleanRoomReplay.directory}: ${cleanRoomReplay.verified ? "verified" : "not verified"}. ${cleanRoomReplay.reason}`);
    for (const check of cleanRoomReplay.checks) if (!check.passed && check.reason) findings.push(`Clean-room check "${check.name}" failed: ${check.reason}`);
  } else findings.push(`Clean-room replay: unavailable — ${cleanRoomReplay.reason}`);
  findings.push(`Separate deposit plan (${depositInput.status}${depositInput.repository ? `, repository ${depositInput.repository}` : ""}): reviewer ${depositInput.reviewerDecision}, author confirmed ${depositInput.authorConfirmed ? "yes" : "no"}, requirements ${requirementsSatisfied ? "satisfied" : "not satisfied"}, ready for manual publication ${readyForManualPublication ? "yes" : "no"}${blockers.length > 0 ? `; blockers: ${blockers.join(" ")}` : ""}.`);
  if (requirementsSatisfied && depositInput.status !== "publish-requested") findings.push("Deposit requirements are satisfied at draft/in-review stage; publication additionally requires a publish-requested status and remains a manual action.");
  if (readyForManualPublication) findings.push("Deposit is ready for manual publication after explicit author confirmation; this tool has not published, submitted or modified anything.");

  return {
    version: 1, packageId, packageName,
    includedFiles,
    exclusionPreview: {
      categories: categoryPreview, excludedFiles, includedCount: includedFiles.length, excludedCount: excludedFiles.length,
      includedBytes, excludedBytes,
    },
    roCrate,
    completeness,
    figureRecipeChecks,
    offlineValidation: { valid: offlineValid, checks: offlineChecks, recipeIssues, includedFileCount: includedFiles.length },
    cleanRoomReplay,
    deposit,
    summary,
    executionAllowed: false,
    findings,
    formula: `File digests are SHA-256 hex values (64 characters); included files are those with no exclusion category, excluded files carry one or more of privateNote (visibility=privateNote or private path marker), credential (visibility=credential, credential filename or credential-shaped contentSample/pattern), restrictedData (visibility=restrictedData or redistributionAllowed=false) or machinePath (absolute/home/drive path in archive path/originalLocation or /home,/Users,/mnt,/opt,drive path in contentSample). The RO-Crate graph has one Dataset entity (name, description, license, author refs, hasPart included files, citation metadata) plus Person entities (ORCID identifier https://orcid.org/<orcid> when supplied) and File entities (contentSize, encodingFormat, sha256, optional kind/license); metadata also carries environmentLocks, figureRecipes, included-file checksums and excluded file categories only (never excluded content). Completeness blocks on missing authors, missing license or no included files; missing ORCID/citation/environment locks/figure recipes are warnings. Offline validation checks included files exist, SHA-256 checksums are present, every figure-recipe input path is included (not missing/excluded) and exclusions were previewed; clean-room replay verifies environment locks (declared locks present and environmentLocksVerified=true), sourceRunDigest equality, each recipe input archive/clean digest equality, declared recipe values (numeric relative tolerance 1e-9 with scale ≥1, strings exact) and outputDigest (producedDigest equals declared outputDigest); verified means all checks and file checks pass. Deposit requirements are satisfied only when completeness has no blocking issues, offline validation is valid, clean-room replay is verified, reviewerDecision='approved' and authorConfirmed=true; readyForManualPublication also requires status='publish-requested', while allowedToPublish/published/toolSubmitted are always false.`,
    assumptions: [
      "Package metadata, files, sizes, SHA-256 digests, visibility/redistribution flags, content samples, environment locks, figure recipes, clean-room observations and deposit state are explicit caller-supplied records; the tool reads no files or PDFs, computes no checksum from bytes and never writes, uploads, deposits or publishes an archive.",
      "Rights metadata is represented by package license plus explicit restricted visibility/redistributionAllowed flags; missing authors/license/no included files block completeness while missing author ORCIDs, citation metadata, environment locks or figure recipes are reported as non-blocking warnings. A verified clean-room replay is still required for deposit requirements.",
      "Exclusion detection is pattern/metadata-based: explicit visibility plus conservative filename/content regexes flag private notes, credentials, restricted data and machine-specific paths; contentSample and originalLocation are scanned only in memory and never copied into the RO-Crate, exclusions or findings beyond category/path/reason. Pattern matching can miss unusual secrets or flag harmless text and requires human preview before sharing.",
      "Figure recipes reference archive file paths and a declared SHA-256 source-run digest; offline validation only checks listed input presence, not recipe reproducibility. Clean-room replay trusts supplied directory/observation records (environmentLocksVerified, sourceRunDigest, fileDigests, producedValues/producedDigest) and compares them to recipe/package declarations; numeric value comparison uses 1e-9 relative tolerance with scale at least 1 and strings exact.",
      "The repository deposit is separate from the RO-Crate output: draft/review/publish-requested state, reviewerDecision and authorConfirmed are explicit declarations. The tool never triggers publication; even when readyForManualPublication is true it returns allowedToPublish=false, published=false and toolSubmitted=false so author confirmation and repository submission remain manual steps.",
    ],
    exclusions: [
      "No archive/RO-Crate file is written or zipped, no ORCID/DOI/citation metadata is fetched or validated externally, no repository API is called and no data-license compatibility or copyright ownership analysis is performed beyond declared fields.",
      "Credential and private/restricted/machine-path detection is heuristic scanning of path patterns, visibility flags and bounded contentSample text; binary content, encoded/compressed secrets, metadata not included in contentSample, unusual path conventions (e.g. non-Windows drive mounts without /home,/Users,/mnt,/opt) or files not listed in package.files can escape detection and must be reviewed locally.",
      "Offline validation does not recompute SHA-256 checksums, extract files or verify disk readability; it validates supplied manifest structure and recipe input inclusion. Clean-room replay coverage is limited to the single supplied recipeId and declared observation record, without running a figure/plot tool or reproducing an environment from locks.",
      "A draft or in-review deposit is not published by this tool; publish-requested with authorConfirmed/reviewerDecision approved only computes readiness for a manual repository deposit, and exclusion previews omit flagged paths/content rather than sanitizing and rewriting them.",
    ],
  };
}

export function archivalPackageTool(): AppTool {
  return {
    name: "app__run_archival_package",
    description:
      "Read-only archival research package audit and RO-Crate 1.1 metadata builder over explicit package/file/recipe/replay records. Exports JSON-LD RO-Crate metadata with authors/ORCIDs, license, citation, file SHA-256 checksums, environment locks and figure recipes; previews exclusions for private notes, credentials, restricted data and machine-specific paths without leaking content; audits completeness/rights metadata, validates figure-recipe inputs offline, verifies a clean-room replay record (environment locks, source-run/file digests, produced values/digest) and computes a separate reviewed deposit plan that never publishes and always requires author confirmation. Never reads/writes files, scans disk or contacts a repository.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["package"],
      properties: {
        package: {
          type: "object", additionalProperties: false, required: ["name", "files"],
          properties: {
            id: { type: "string", minLength: 1 }, name: { type: "string", minLength: 1 }, description: { type: "string", minLength: 1 },
            authors: {
              type: "array", maxItems: 100,
              items: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1 }, orcid: { type: "string", minLength: 1 }, affiliation: { type: "string", minLength: 1 } } },
            },
            license: { type: "string", minLength: 1 },
            citation: {
              type: "object", additionalProperties: false, required: ["title"],
              properties: { title: { type: "string", minLength: 1 }, year: { type: "integer" }, doi: { type: "string", minLength: 1 }, journal: { type: "string", minLength: 1 }, publisher: { type: "string", minLength: 1 } },
            },
            files: {
              type: "array", minItems: 1, maxItems: 5000,
              items: {
                type: "object", additionalProperties: false, required: ["path", "sizeBytes", "digest"],
                properties: {
                  path: { type: "string", minLength: 1 }, sizeBytes: { type: "number", minimum: 0 }, digest: { type: "string", minLength: 1 },
                  mediaType: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["data", "figure", "notebook", "code", "other"] },
                  visibility: { type: "string", enum: ["public", "privateNote", "credential", "restrictedData"] }, license: { type: "string", minLength: 1 },
                  redistributionAllowed: { type: "boolean" }, restrictedReason: { type: "string", minLength: 1 },
                  contentSample: { type: "string" }, originalLocation: { type: "string", minLength: 1 },
                },
              },
            },
            environmentLocks: {
              type: "array", maxItems: 500,
              items: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 1 } } },
            },
            figureRecipes: {
              type: "array", maxItems: 200,
              items: {
                type: "object", additionalProperties: false, required: ["id", "sourceRunDigest", "files"],
                properties: {
                  id: { type: "string", minLength: 1 }, title: { type: "string", minLength: 1 }, sourceRunDigest: { type: "string", minLength: 1 },
                  files: { type: "array", minItems: 1, maxItems: 2000, items: { type: "string", minLength: 1 } },
                  values: { type: "object", additionalProperties: { type: ["number", "string"] } }, outputDigest: { type: "string", minLength: 1 }, figurePath: { type: "string", minLength: 1 },
                },
              },
            },
          },
        },
        cleanRoom: {
          type: "object", additionalProperties: false, required: ["recipeId", "directory", "environmentLocksVerified", "sourceRunDigest", "fileDigests"],
          properties: {
            recipeId: { type: "string", minLength: 1 }, directory: { type: "string", minLength: 1 }, environmentLocksVerified: { type: "boolean" },
            sourceRunDigest: { type: "string", minLength: 1 }, fileDigests: { type: "object", additionalProperties: { type: "string", minLength: 1 } },
            producedValues: { type: "object", additionalProperties: { type: ["number", "string"] } }, producedDigest: { type: "string", minLength: 1 },
          },
        },
        deposit: {
          type: "object", additionalProperties: false,
          properties: {
            repository: { type: "string", minLength: 1 }, status: { type: "string", enum: ["draft", "in-review", "publish-requested"] },
            reviewerDecision: { type: "string", enum: ["pending", "approved", "rejected"] }, authorConfirmed: { type: "boolean" },
          },
        },
      },
    },
    invoke: async (args) => evaluateArchivalPackage(args as unknown as ArchivalPackageOptions),
  };
}
