/**
 * Reviewed vault/source patch planning over explicit proposal snapshots
 * (pure, Electron-free; no filesystem reads/writes, no editor bridge, no apply).
 *
 * Shows line-based proposed hunks beside each file with paths, roots, base and
 * current revisions and per-file accept/reject decisions; keeps approved search
 * grants separate from write approval (writeGrant with optional expiry and root
 * restriction); rechecks changed/missing files, expired/insufficient write
 * grants and out-of-root paths at apply time; simulates applying only the
 * accepted conflict-free subset while proving rejected/pending/conflicting
 * files stay untouched; returns the accepted subset, conflicts and undo steps
 * to the requesting session. Nothing is written or executed.
 */
import { createHash } from "node:crypto";
import type { AppTool } from "../chat/appTools";

export interface PatchRootInput { id: string; path: string; label?: string; }
export interface PatchGrantInput { granted: boolean; expiresAt?: string; rootIds?: string[]; }
export interface PatchFileInput {
  path: string;
  root: string;
  baseRevision: string;
  baseText: string;
  proposedText: string;
}
export interface PatchProposalInput {
  id?: string;
  title?: string;
  createdAt?: string;
  files: PatchFileInput[];
  searchGrant?: PatchGrantInput;
  writeGrant?: PatchGrantInput;
}
export interface PatchReviewInput {
  now: string;
  decisions?: Array<{ path: string; decision: "accept" | "reject" }>;
  currentFiles?: Array<{ path: string; root: string; revision: string; text: string }>;
}
export interface PatchReviewOptions {
  roots: PatchRootInput[];
  proposal: PatchProposalInput;
  review: PatchReviewInput;
}

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function parseTimestamp(value: unknown, path: string): string {
  const text = nonEmpty(value, path, 100);
  if (!Number.isFinite(Date.parse(text))) throw new Error(`${path} must be a parseable date/time string (ISO 8601 recommended).`);
  return text;
}
function parseRootPath(value: unknown, path: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${path} must be a non-empty relative directory path.`);
  const raw = value.trim();
  if (raw.startsWith("/") || raw.includes("\\") || /^[A-Za-z]:/.test(raw)) throw new Error(`${path} must be a relative POSIX directory path without a leading slash, backslashes or drive letters.`);
  const parts = raw.split("/");
  if (parts.some(part => part === "" || part === "." || part === "..")) throw new Error(`${path} must be a normalized relative directory path without empty, "." or ".." segments.`);
  return parts.join("/");
}
function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function resolveUnderRoot(rootPath: string, rawPath: string): { ok: true; relativePath: string; workspacePath: string } | { ok: false; reason: string } {
  const raw = rawPath.trim();
  if (!raw) return { ok: false, reason: "Path is empty." };
  if (raw.startsWith("/") || raw.includes("\\") || /^[A-Za-z]:/.test(raw)) {
    return { ok: false, reason: `Path "${rawPath}" is absolute or uses non-POSIX syntax outside root "${rootPath}".` };
  }
  const rootParts = rootPath.split("/");
  const stack = [...rootParts];
  for (const part of raw.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (stack.length <= rootParts.length) {
        return { ok: false, reason: `Path "${rawPath}" escapes root "${rootPath}" above its boundary.` };
      }
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  if (stack.length <= rootParts.length) {
    return { ok: false, reason: `Path "${rawPath}" resolves to root "${rootPath}" itself rather than a file inside it.` };
  }
  const relativePath = stack.slice(rootParts.length).join("/");
  return { ok: true, relativePath, workspacePath: stack.join("/") };
}

interface DiffOp { type: "equal" | "delete" | "insert"; text: string; oldLine: number; newLine: number; }
export interface PatchHunk {
  index: number;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  oldText: string;
  newText: string;
  preview: string;
}
function computeHunks(oldText: string, newText: string): PatchHunk[] {
  const oldLines = oldText.split("\n");
  const newLines = newText.split("\n");
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0;
  while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix++;
  const oldMid = oldLines.slice(prefix, oldLines.length - suffix);
  const newMid = newLines.slice(prefix, newLines.length - suffix);
  const ops: DiffOp[] = [];
  for (let i = 0; i < prefix; i++) ops.push({ type: "equal", text: oldLines[i], oldLine: i + 1, newLine: i + 1 });
  let oldPos = prefix;
  let newPos = prefix;
  if (oldMid.length === 0) {
    for (const line of newMid) { ops.push({ type: "insert", text: line, oldLine: oldPos + 1, newLine: newPos + 1 }); newPos++; }
  } else if (newMid.length === 0) {
    for (const line of oldMid) { ops.push({ type: "delete", text: line, oldLine: oldPos + 1, newLine: newPos + 1 }); oldPos++; }
  } else if (oldMid.length * newMid.length > 1_000_000) {
    for (const line of oldMid) { ops.push({ type: "delete", text: line, oldLine: oldPos + 1, newLine: newPos + 1 }); oldPos++; }
    for (const line of newMid) { ops.push({ type: "insert", text: line, oldLine: oldPos + 1, newLine: newPos + 1 }); newPos++; }
  } else {
    const n = oldMid.length;
    const m = newMid.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = oldMid[i] === newMid[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (oldMid[i] === newMid[j]) {
        ops.push({ type: "equal", text: oldMid[i], oldLine: oldPos + 1, newLine: newPos + 1 });
        i++; j++; oldPos++; newPos++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: "delete", text: oldMid[i], oldLine: oldPos + 1, newLine: newPos + 1 });
        i++; oldPos++;
      } else {
        ops.push({ type: "insert", text: newMid[j], oldLine: oldPos + 1, newLine: newPos + 1 });
        j++; newPos++;
      }
    }
    while (i < n) { ops.push({ type: "delete", text: oldMid[i], oldLine: oldPos + 1, newLine: newPos + 1 }); i++; oldPos++; }
    while (j < m) { ops.push({ type: "insert", text: newMid[j], oldLine: oldPos + 1, newLine: newPos + 1 }); j++; newPos++; }
  }
  for (let k = 0; k < suffix; k++) {
    ops.push({ type: "equal", text: oldLines[oldLines.length - suffix + k], oldLine: oldLines.length - suffix + k + 1, newLine: newLines.length - suffix + k + 1 });
  }
  const CONTEXT = 2;
  const changeIndices = ops.map((op, index) => op.type !== "equal" ? index : -1).filter(index => index >= 0);
  if (changeIndices.length === 0) return [];
  const ranges: Array<[number, number]> = [];
  let start = Math.max(0, changeIndices[0] - CONTEXT);
  let end = Math.min(ops.length - 1, changeIndices[0] + CONTEXT);
  for (let k = 1; k < changeIndices.length; k++) {
    const c = changeIndices[k];
    if (c - CONTEXT <= end + 1) end = Math.min(ops.length - 1, Math.max(end, c + CONTEXT));
    else { ranges.push([start, end]); start = Math.max(0, c - CONTEXT); end = Math.min(ops.length - 1, c + CONTEXT); }
  }
  ranges.push([start, end]);
  return ranges.map(([from, to], index) => {
    const slice = ops.slice(from, to + 1);
    const oldStart = slice[0].oldLine;
    const newStart = slice[0].newLine;
    const oldCount = slice.filter(op => op.type !== "insert").length;
    const newCount = slice.filter(op => op.type !== "delete").length;
    const oldText = slice.filter(op => op.type === "delete").map(op => op.text).join("\n");
    const newText = slice.filter(op => op.type === "insert").map(op => op.text).join("\n");
    const previewLines = [`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`];
    for (const op of slice) previewLines.push(op.type === "equal" ? ` ${op.text}` : op.type === "delete" ? `-${op.text}` : `+${op.text}`);
    return { index, oldStart, oldCount, newStart, newCount, oldText, newText, preview: previewLines.join("\n") };
  });
}

export interface PatchConflict { code: string; reason: string; }
export interface PatchFileReport {
  path: string;
  resolvedPath: string | null;
  relativePath: string | null;
  root: string;
  baseRevision: string;
  currentRevision: string | null;
  decision: "accept" | "reject" | null;
  status: "accepted" | "rejected" | "pending" | "conflict";
  baseDigest: string;
  currentDigest: string | null;
  proposedDigest: string;
  hunks: PatchHunk[];
  conflicts: PatchConflict[];
  ready: boolean;
}
export interface PatchReviewReport {
  version: 1;
  proposal: { id: string | null; title: string | null; createdAt: string | null };
  roots: Array<{ id: string; path: string; label: string | null }>;
  grants: {
    now: string;
    searchGrant: { present: boolean; granted: boolean; expiresAt: string | null; expired: boolean | null; authorizesWrites: false; note: string };
    writeGrant: { present: boolean; granted: boolean; expiresAt: string | null; expired: boolean | null; rootIds: string[] | null };
    separation: string;
  };
  files: PatchFileReport[];
  summary: {
    files: number; hunks: number; accepted: number; rejected: number; pending: number; conflicts: number;
    appliedSimulated: number; untouched: number;
    expiredWriteGrant: boolean; searchGrantExpired: boolean; outOfRoot: number; changedFiles: number;
  };
  applyResult: {
    simulated: true; applied: false; executionAllowed: false; requiresReview: true;
    acceptedPaths: string[];
    appliedPaths: string[];
    rejectedPaths: string[];
    pendingPaths: string[];
    conflictPaths: string[];
    untouchedPaths: string[];
    files: Array<{
      path: string; resolvedPath: string; root: string; revision: string;
      text: string; beforeText: string; beforeDigest: string; afterDigest: string;
    }>;
    untouchedFiles: Array<{ path: string; resolvedPath: string | null; root: string; revision: string | null; text: string | null; digest: string | null; reason: string }>;
    conflicts: Array<{ path: string; code: string; reason: string }>;
    searchGrantIgnoredForWrites: true;
    note: string;
  };
  undoPlan: {
    available: boolean;
    steps: string[];
    note: string;
  };
  status: "conflicts" | "review-pending" | "ready" | "all-rejected";
  blockers: string[];
  readyToApply: boolean;
  requiresReview: true;
  applied: false;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluatePatchReview(options: PatchReviewOptions): PatchReviewReport {
  if (!isObject(options)) throw new Error("Patch review arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;

  if (!Array.isArray(opts.roots) || opts.roots.length < 1 || opts.roots.length > 50) throw new Error("roots must be an array of 1 to 50 entries.");
  const roots: Array<{ id: string; path: string; label: string | null }> = [];
  const rootById = new Map<string, { id: string; path: string; label: string | null }>();
  const rootPaths = new Set<string>();
  for (let index = 0; index < opts.roots.length; index++) {
    const raw = opts.roots[index];
    const path = `roots[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (rootById.has(id)) throw new Error(`Duplicate root id "${id}".`);
    const rootPath = parseRootPath(raw.path, `${path}.path`);
    if (rootPaths.has(rootPath)) throw new Error(`Duplicate root path "${rootPath}".`);
    rootPaths.add(rootPath);
    const label = optionalString(raw.label, `${path}.label`, 300);
    const root = { id, path: rootPath, label };
    roots.push(root);
    rootById.set(id, root);
  }

  if (!isObject(opts.proposal)) throw new Error("proposal must be an object.");
  const pr = opts.proposal;
  const proposalId = optionalString(pr.id, "proposal.id", 200);
  const proposalTitle = optionalString(pr.title, "proposal.title", 500);
  const proposalCreatedAt = pr.createdAt === undefined ? null : parseTimestamp(pr.createdAt, "proposal.createdAt");

  interface ParsedFile {
    index: number; path: string; root: string; baseRevision: string; baseText: string; proposedText: string;
    resolution: { ok: true; relativePath: string; workspacePath: string } | { ok: false; reason: string };
  }
  if (!Array.isArray(pr.files) || pr.files.length < 1 || pr.files.length > 500) throw new Error("proposal.files must be an array of 1 to 500 entries.");
  const parsedFiles: ParsedFile[] = [];
  const proposalPaths = new Set<string>();
  for (let index = 0; index < pr.files.length; index++) {
    const raw = pr.files[index];
    const path = `proposal.files[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const filePath = nonEmpty(raw.path, `${path}.path`, 1000);
    if (proposalPaths.has(filePath)) throw new Error(`Duplicate proposal file path "${filePath}".`);
    proposalPaths.add(filePath);
    const root = nonEmpty(raw.root, `${path}.root`, 200);
    if (!rootById.has(root)) throw new Error(`${path}.root references unknown root "${root}".`);
    const baseRevision = nonEmpty(raw.baseRevision, `${path}.baseRevision`, 300);
    if (typeof raw.baseText !== "string") throw new Error(`${path}.baseText must be a string.`);
    if (raw.baseText.length > 2_000_000) throw new Error(`${path}.baseText is limited to 2000000 characters.`);
    if (typeof raw.proposedText !== "string") throw new Error(`${path}.proposedText must be a string.`);
    if (raw.proposedText.length > 2_000_000) throw new Error(`${path}.proposedText is limited to 2000000 characters.`);
    if (raw.baseText === raw.proposedText) throw new Error(`${path}.proposedText must differ from baseText.`);
    parsedFiles.push({
      index, path: filePath, root, baseRevision, baseText: raw.baseText, proposedText: raw.proposedText,
      resolution: resolveUnderRoot(rootById.get(root)!.path, filePath),
    });
  }

  const parseGrant = (value: unknown, path: string): { present: boolean; granted: boolean; expiresAt: string | null; rootIds: string[] | null } => {
    if (value === undefined) return { present: false, granted: false, expiresAt: null, rootIds: null };
    if (!isObject(value)) throw new Error(`${path} must be an object.`);
    if (typeof value.granted !== "boolean") throw new Error(`${path}.granted must be a boolean.`);
    const expiresAt = value.expiresAt === undefined ? null : parseTimestamp(value.expiresAt, `${path}.expiresAt`);
    let rootIds: string[] | null = null;
    if (value.rootIds !== undefined) {
      if (!Array.isArray(value.rootIds) || value.rootIds.length > 50) throw new Error(`${path}.rootIds must be an array of up to 50 root ids.`);
      const seen = new Set<string>();
      rootIds = value.rootIds.map((item, index) => {
        const id = nonEmpty(item, `${path}.rootIds[${index}]`, 200);
        if (!rootById.has(id)) throw new Error(`${path}.rootIds[${index}] references unknown root "${id}".`);
        if (seen.has(id)) throw new Error(`Duplicate root id "${id}" in ${path}.rootIds.`);
        seen.add(id);
        return id;
      });
    }
    return { present: true, granted: value.granted, expiresAt, rootIds };
  };
  const searchGrantParsed = parseGrant(pr.searchGrant, "proposal.searchGrant");
  const writeGrantParsed = parseGrant(pr.writeGrant, "proposal.writeGrant");

  if (!isObject(opts.review)) throw new Error("review must be an object.");
  const rv = opts.review;
  const now = parseTimestamp(rv.now, "review.now");
  const nowMs = Date.parse(now);

  const decisions = new Map<string, "accept" | "reject">();
  if (rv.decisions !== undefined) {
    if (!Array.isArray(rv.decisions) || rv.decisions.length > 500) throw new Error("review.decisions must be an array of up to 500 entries.");
    for (let index = 0; index < rv.decisions.length; index++) {
      const raw = rv.decisions[index];
      const path = `review.decisions[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const filePath = nonEmpty(raw.path, `${path}.path`, 1000);
      if (!proposalPaths.has(filePath)) throw new Error(`${path}.path references file "${filePath}" which is not in proposal.files.`);
      if (decisions.has(filePath)) throw new Error(`Duplicate review decision for "${filePath}".`);
      if (raw.decision !== "accept" && raw.decision !== "reject") throw new Error(`${path}.decision must be accept or reject.`);
      decisions.set(filePath, raw.decision);
    }
  }

  interface CurrentFile { path: string; root: string; revision: string; text: string; resolution: { ok: true; relativePath: string; workspacePath: string } | { ok: false; reason: string } }
  let currentFilesInput: CurrentFile[] | null = null;
  if (rv.currentFiles !== undefined) {
    if (!Array.isArray(rv.currentFiles) || rv.currentFiles.length > 2000) throw new Error("review.currentFiles must be an array of up to 2000 entries.");
    currentFilesInput = [];
    const currentKeys = new Set<string>();
    for (let index = 0; index < rv.currentFiles.length; index++) {
      const raw = rv.currentFiles[index];
      const path = `review.currentFiles[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const filePath = nonEmpty(raw.path, `${path}.path`, 1000);
      const root = nonEmpty(raw.root, `${path}.root`, 200);
      if (!rootById.has(root)) throw new Error(`${path}.root references unknown root "${root}".`);
      const revision = nonEmpty(raw.revision, `${path}.revision`, 300);
      if (typeof raw.text !== "string") throw new Error(`${path}.text must be a string.`);
      if (raw.text.length > 2_000_000) throw new Error(`${path}.text is limited to 2000000 characters.`);
      const resolution = resolveUnderRoot(rootById.get(root)!.path, filePath);
      if (!resolution.ok) throw new Error(`${path}.path is invalid for current files: ${resolution.reason}`);
      const key = `${root}\u0000${resolution.relativePath}`;
      if (currentKeys.has(key)) throw new Error(`Duplicate current file path "${filePath}" under root "${root}".`);
      currentKeys.add(key);
      currentFilesInput.push({ path: filePath, root, revision, text: raw.text, resolution });
    }
  }
  const currentMap = new Map<string, { path: string; root: string; revision: string; text: string; relativePath: string; workspacePath: string }>();
  for (const file of currentFilesInput ?? []) {
    const res = file.resolution as { ok: true; relativePath: string; workspacePath: string };
    currentMap.set(`${file.root}\u0000${res.relativePath}`, {
      path: file.path, root: file.root, revision: file.revision, text: file.text, relativePath: res.relativePath, workspacePath: res.workspacePath,
    });
  }

  const searchExpired = searchGrantParsed.present && searchGrantParsed.expiresAt !== null
    ? nowMs >= Date.parse(searchGrantParsed.expiresAt)
    : null;
  const writeExpired = writeGrantParsed.present && writeGrantParsed.expiresAt !== null
    ? nowMs >= Date.parse(writeGrantParsed.expiresAt)
    : null;
  const grants: PatchReviewReport["grants"] = {
    now,
    searchGrant: {
      present: searchGrantParsed.present, granted: searchGrantParsed.granted,
      expiresAt: searchGrantParsed.expiresAt, expired: searchExpired, authorizesWrites: false,
      note: searchGrantParsed.present
        ? (searchExpired ? "Search grant is expired; search grants authorize search/read only and never authorize writes." : "Search grant authorizes search/read only; it is never used as write approval.")
        : "No search grant recorded; search grants would never authorize writes.",
    },
    writeGrant: {
      present: writeGrantParsed.present, granted: writeGrantParsed.granted,
      expiresAt: writeGrantParsed.expiresAt, expired: writeExpired, rootIds: writeGrantParsed.rootIds,
    },
    separation: "Search grants authorize searches/reads only and are never used for source writes; write approval requires writeGrant.granted plus per-file accepted decisions, revalidated at apply time for expiry, root scope, changed/missing files and out-of-root paths.",
  };

  const globalGrantConflicts: PatchConflict[] = [];
  if (!writeGrantParsed.present) {
    globalGrantConflicts.push({
      code: "write-not-approved",
      reason: "No write grant is recorded; search grants are separate and do not authorize source writes.",
    });
  } else if (!writeGrantParsed.granted) {
    globalGrantConflicts.push({
      code: "write-not-approved",
      reason: "writeGrant.granted is false; write approval was not granted and search grants never substitute for it.",
    });
  } else {
    if (writeExpired === true) {
      globalGrantConflicts.push({
        code: "expired-grant",
        reason: `Write grant expired at "${writeGrantParsed.expiresAt}" (review now "${now}"); renew write approval before applying.`,
      });
    }
    if (writeGrantParsed.rootIds !== null) {
      // root-not-allowed is added per file below.
    }
  }

  const files: PatchFileReport[] = [];
  for (const file of parsedFiles) {
    const decision = decisions.get(file.path) ?? null;
    const conflicts: PatchConflict[] = [];
    let resolvedPath: string | null = null;
    let relativePath: string | null = null;
    let currentRevision: string | null = null;
    let currentDigest: string | null = null;
    let currentTextForUndo: string | null = null;
    if (!file.resolution.ok) {
      conflicts.push({ code: "out-of-root", reason: file.resolution.reason });
    } else {
      resolvedPath = file.resolution.workspacePath;
      relativePath = file.resolution.relativePath;
      const key = `${file.root}\u0000${file.resolution.relativePath}`;
      const current = currentFilesInput === null
        ? { path: file.path, root: file.root, revision: file.baseRevision, text: file.baseText }
        : (currentMap.get(key) ?? null);
      if (current === null) {
        conflicts.push({
          code: "missing-file",
          reason: `Current workspace has no file "${resolvedPath}" (root "${file.root}"); the proposed patch target is missing.`,
        });
      } else {
        currentRevision = current.revision;
        currentDigest = sha256(current.text);
        currentTextForUndo = current.text;
        if (current.revision !== file.baseRevision) {
          conflicts.push({
            code: "changed-file",
            reason: `File revision changed from "${file.baseRevision}" to "${current.revision}" after the proposal was created.`,
          });
        }
        if (current.text !== file.baseText) {
          conflicts.push({
            code: "changed-file",
            reason: `Current file content differs from the proposal's baseText (base digest ${sha256(file.baseText).slice(0, 16)}, current digest ${currentDigest.slice(0, 16)}); re-plan against the current file.`,
          });
        }
      }
    }
    for (const conflict of globalGrantConflicts) conflicts.push({ ...conflict });
    if (writeGrantParsed.present && writeGrantParsed.granted && writeGrantParsed.rootIds !== null && !writeGrantParsed.rootIds.includes(file.root)) {
      conflicts.push({
        code: "root-not-allowed",
        reason: `Root "${file.root}" is outside writeGrant.rootIds [${writeGrantParsed.rootIds.join(", ")}].`,
      });
    }
    let status: PatchFileReport["status"];
    if (decision === "reject") status = "rejected";
    else if (decision === "accept") status = conflicts.length > 0 ? "conflict" : "accepted";
    else status = "pending";
    const hunks = computeHunks(file.baseText, file.proposedText);
    files.push({
      path: file.path, resolvedPath, relativePath, root: file.root, baseRevision: file.baseRevision,
      currentRevision, decision, status,
      baseDigest: sha256(file.baseText), currentDigest, proposedDigest: sha256(file.proposedText),
      hunks, conflicts, ready: conflicts.length === 0,
    });
    void currentTextForUndo;
  }

  const acceptedFiles = files.filter(file => file.decision === "accept" && file.status === "accepted");
  const acceptedPaths = files.filter(file => file.decision === "accept").map(file => file.path);
  const appliedFilesReport = files.filter(file => file.status === "accepted");
  const rejectedPaths = files.filter(file => file.decision === "reject").map(file => file.path);
  const pendingPaths = files.filter(file => file.decision === null).map(file => file.path);
  const conflictPaths = files.filter(file => file.status === "conflict").map(file => file.path);
  const appliedPaths = appliedFilesReport.map(file => file.path);
  const untouchedPaths = files.filter(file => file.status !== "accepted").map(file => file.path);
  const applyFiles: PatchReviewReport["applyResult"]["files"] = appliedFilesReport.map(file => {
    const parsed = parsedFiles.find(item => item.path === file.path)!;
    const currentText = file.currentRevision === null || currentFilesInput === null
      ? parsed.baseText
      : (currentMap.get(`${file.root}\u0000${file.relativePath}`)?.text ?? parsed.baseText);
    return {
      path: file.path, resolvedPath: file.resolvedPath as string, root: file.root, revision: file.baseRevision,
      text: parsed.proposedText, beforeText: currentText, beforeDigest: file.baseDigest, afterDigest: file.proposedDigest,
    };
  });
  const untouchedFiles: PatchReviewReport["applyResult"]["untouchedFiles"] = files
    .filter(file => file.status !== "accepted")
    .map(file => {
      const parsed = parsedFiles.find(item => item.path === file.path)!;
      const current = currentFilesInput === null
        ? (file.resolvedPath === null ? null : { revision: file.baseRevision, text: parsed.baseText })
        : (file.relativePath === null ? null : (currentMap.get(`${file.root}\u0000${file.relativePath}`) ?? null));
      return {
        path: file.path, resolvedPath: file.resolvedPath, root: file.root,
        revision: current?.revision ?? null, text: current?.text ?? null,
        digest: current ? sha256(current.text) : null,
        reason: file.status === "rejected" ? "rejected" : file.status === "conflict" ? "conflict" : "pending",
      };
    });
  const applyConflicts: PatchReviewReport["applyResult"]["conflicts"] = [];
  for (const file of files) {
    if (file.status === "conflict") for (const conflict of file.conflicts) applyConflicts.push({ path: file.path, code: conflict.code, reason: conflict.reason });
  }
  const applyResult: PatchReviewReport["applyResult"] = {
    simulated: true, applied: false, executionAllowed: false, requiresReview: true,
    acceptedPaths, appliedPaths, rejectedPaths, pendingPaths, conflictPaths, untouchedPaths,
    files: applyFiles, untouchedFiles, conflicts: applyConflicts,
    searchGrantIgnoredForWrites: true,
    note: "Simulation only: accepted conflict-free files would receive proposedText (after all grant/revision/root checks pass); rejected, pending and conflicting files remain untouched. Nothing is written.",
  };
  const undoSteps = applyFiles.map(file => `Restore "${file.path}" (root "${file.root}", resolved "${file.resolvedPath}") to revision "${file.revision}" using beforeText (digest ${file.beforeDigest}) to undo the simulated accepted patch; verify current digest ${file.afterDigest} before overwriting.`);
  const undoPlan = {
    available: applyFiles.length > 0,
    steps: undoSteps,
    note: "Undo steps are advisory for an external executor; the planner wrote nothing. Rejected/pending/conflicting files require no undo because they were untouched.",
  };

  const summary = {
    files: files.length,
    hunks: files.reduce((sum, file) => sum + file.hunks.length, 0),
    accepted: files.filter(file => file.decision === "accept").length,
    rejected: rejectedPaths.length,
    pending: pendingPaths.length,
    conflicts: conflictPaths.length,
    appliedSimulated: applyFiles.length,
    untouched: untouchedFiles.length,
    expiredWriteGrant: writeExpired === true,
    searchGrantExpired: searchExpired === true,
    outOfRoot: files.filter(file => file.conflicts.some(conflict => conflict.code === "out-of-root")).length,
    changedFiles: files.filter(file => file.conflicts.some(conflict => conflict.code === "changed-file")).length,
  };

  const blockers: string[] = [];
  for (const file of files) {
    if (file.status === "conflict") for (const conflict of file.conflicts) blockers.push(`"${file.path}" (${conflict.code}): ${conflict.reason}`);
  }
  const status: PatchReviewReport["status"] = conflictPaths.length > 0
    ? "conflicts"
    : pendingPaths.length > 0
      ? "review-pending"
      : acceptedPaths.length === 0 ? "all-rejected" : "ready";
  const readyToApply = status === "ready" && applyFiles.length > 0;

  const findings: string[] = [];
  findings.push(`Reviewed patch proposal${proposalId ? ` "${proposalId}"` : ""} over ${files.length} file(s) in ${roots.length} root(s): status ${status}; ${summary.hunks} hunk(s), accepted ${summary.accepted}, rejected ${summary.rejected}, pending ${summary.pending}, conflicts ${summary.conflicts}, simulated applied ${summary.appliedSimulated}, untouched ${summary.untouched}; searchGrantExpired=${summary.searchGrantExpired}, expiredWriteGrant=${summary.expiredWriteGrant}.`);
  findings.push(`Grants are separate: search grant present=${searchGrantParsed.present} granted=${searchGrantParsed.granted} expired=${searchExpired ?? "n/a"} authorizesWrites=false; write grant present=${writeGrantParsed.present} granted=${writeGrantParsed.granted} expiresAt=${writeGrantParsed.expiresAt ?? "none"} expired=${writeExpired ?? "n/a"} rootIds=${writeGrantParsed.rootIds ? `[${writeGrantParsed.rootIds.join(", ")}]` : "all"}; search grants never authorize source writes.`);
  for (const file of files) {
    findings.push(`File "${file.path}"${file.resolvedPath ? ` -> "${file.resolvedPath}"` : ""} (root "${file.root}", base revision "${file.baseRevision}", current revision "${file.currentRevision ?? "unavailable"}"): decision ${file.decision ?? "pending"}, status ${file.status}, ready=${file.ready}, hunks ${file.hunks.length}, conflicts ${file.conflicts.length}.`);
    for (const hunk of file.hunks) findings.push(hunk.preview);
    for (const conflict of file.conflicts) findings.push(`Conflict in "${file.path}" (${conflict.code}): ${conflict.reason}`);
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  if (appliedPaths.length > 0) findings.push(`Accepted subset applied in simulation: ${appliedPaths.join(", ")}; rejected/pending/conflicting files remain untouched: ${untouchedPaths.join(", ") || "none"}.`);
  else findings.push(`No files would be applied; all proposed files remain untouched (${untouchedPaths.join(", ") || "none"}).`);
  for (const conflict of applyConflicts) findings.push(`Apply conflict for "${conflict.path}" (${conflict.code}): ${conflict.reason}`);
  if (undoSteps.length > 0) findings.push(`Undo available for simulated applied subset: ${undoSteps.join(" ")}`);
  findings.push("Draft/simulation only: proposed hunks require per-file review, grants are rechecked at apply time and rejected edits leave their files untouched; nothing was written or executed (applied=false, requiresReview=true, executionAllowed=false).");

  return {
    version: 1,
    proposal: { id: proposalId, title: proposalTitle, createdAt: proposalCreatedAt },
    roots,
    grants,
    files,
    summary,
    applyResult,
    undoPlan,
    status,
    blockers,
    readyToApply,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Roots are normalized workspace-relative POSIX directories with unique ids/paths. Proposal file paths are resolved lexically under their root by starting from the root's path segments and processing raw path segments (skipping "." and empty segments, popping on ".." only while above root depth); absolute/backslash/drive paths, paths that pop past the root boundary and paths resolving to the root directory itself are out-of-root conflicts. Duplicate proposal raw paths, unknown roots, empty base/proposed equality and base/proposed text > 2000000 chars are validation errors. Each file gets line-based hunks computed from baseText -> proposedText by trimming equal prefix/suffix lines, LCS DP over the middle (or delete-all+insert-all when middle product > 1000000), then grouping changed operations with 2 context lines into unified-style hunks: @@ -oldStart,oldCount +newStart,newCount @@ with ' ' equal, '-' deleted, '+' inserted lines; oldText/newText are deleted/inserted lines joined by newline. Revisions/digests: baseDigest = sha256(baseText), proposedDigest = sha256(proposedText), currentDigest = sha256(current text). review.now and optional createdAt/expiresAt are parseable timestamps; searchGrant and writeGrant both validate granted boolean, optional expiresAt and optional rootIds (writeGrant rootIds subset of roots; expiry expired when now >= expiresAt). Search grants are separate: searchGrant.authorizesWrites is always false and never satisfies write approval. Write-grant conflicts: missing writeGrant or granted=false => write-not-approved; granted with expired=true => expired-grant; writeGrant.rootIds excluding file.root => root-not-allowed. Apply-time file conflicts: out-of-root; current workspace file missing relative to root (only when review.currentFiles supplied; otherwise current state assumes proposal base revision/baseText) => missing-file; current revision != baseRevision => changed-file; current text != baseText => changed-file; plus write grant conflicts. Decision per file: accept/reject/pending; status reject => rejected; accept with conflicts => conflict; accept without conflicts => accepted; otherwise pending. applyResult simulates applying exactly accepted conflict-free files (text=proposedText, beforeText=current/base text, before/after digests, revision=baseRevision), lists accepted/applied/rejected/pending/conflict/untouched paths, per-file untouched current text/digest/reason, and combined conflicts; untouched paths never receive proposedText. Undo steps describe restoring each simulated applied file from beforeText. Top status: conflicts if any accepted file has conflicts, else review-pending if any pending file, else all-rejected if no accepted, else ready; readyToApply = status ready && appliedSimulated > 0. Nothing is read or written.`,
    assumptions: [
      "Roots, proposal file snapshots (path, root, baseRevision, baseText, proposedText), optional proposal metadata, search/write grants and review inputs (now, per-file decisions, currentFiles) are explicit caller-supplied values; the tool reads/writes no vault/source files, invokes no editor or language server, persists no journal and never applies a patch.",
      "Paths are resolved purely lexically as workspace-relative POSIX paths under declared root directories (no filesystem/symlink/realpath resolution); out-of-root detection catches '..' escapes, absolute/backslash/drive paths and root-directory targets, but cannot detect symlinks inside a root that point outside at runtime.",
      "Hunks are deterministic line-based diffs over '\\n'-split text with two lines of context; baseText/proposedText are the complete file texts as supplied, so hunks are review previews rather than arbitrary patch-format parsing/application. Large middle sections over 1,000,000 line pairs collapse to one delete/insert hunk.",
      "Grant expiry is checked by comparing parseable timestamps with now >= expiresAt; searchGrant expiry is reported separately and never affects write approval. writeGrant.granted plus optional rootIds is the sole write-policy input; per-file accept decisions are still required for application.",
      "Current workspace state comes only from review.currentFiles; when omitted, every proposal file is assumed to still match its base revision/baseText (so conflict checks reduce to grant/out-of-root checks plus internal consistency). Missing/changed current files, expired/insufficient grants and out-of-root paths are reported as conflicts on accepted files and produce blockers; non-accepted files keep their decision status but expose conflicts/ready.",
      "applyResult is a simulation of applying the accepted conflict-free subset: appliedPaths/files list what an external executor would write, rejected/pending/conflicting files are listed untouched with current text/digests and reasons. Nothing is actually written; undoPlan steps reference stored beforeText for the simulated subset and are advisory.",
      "Review decisions are per raw proposal file path (unique within proposal.files); decisions for unknown files or duplicates are refused structurally. File-level decisions are atomic per file (no per-hunk partial accept within a file); search grants and write grants are independent fields and never inferred from each other.",
    ],
    exclusions: [
      "No filesystem access, symlink canonicalization, editor buffer integration, unsaved-buffer merge, conflict marker/diff3 resolution, file watcher, patch application, journal persistence or rollback execution is performed; undo/simulation output is advisory only.",
      "No full unified-diff patch parsing (git format-patch, binary patches, rename/copy detection, mode changes, CRLF preservation, encoding conversion or submodule updates) is supported; only supplied full-text snapshots produce line hunks on '\\n' splits.",
      "No cryptographic verification of documents/grant signatures, identity/authorization-server check, grant issuance/revocation lifecycle or user authentication is performed; granted/expiresAt/rootIds are trusted as declared inputs. Search grant scope/expiry is informational and never grants write access.",
      "No automatic re-planning against changed files, partial hunk merging, conflict resolution, external process invocation, multi-user concurrency control or race-free compare-and-swap write is implemented; external executors must recheck revisions/grants themselves.",
      "Out-of-root protection is lexical relative to declared root directories and does not resolve symlinks, mount points, hard links or bind mounts; paths containing whitespace are treated literally without normalization beyond segment traversal.",
    ],
  };
}

export function patchReviewTool(): AppTool {
  return {
    name: "app__run_patch_review",
    description:
      "Read-only reviewed vault/source patch planner over explicit file snapshots. Shows per-file proposed line hunks with paths, roots, base/current revisions and per-file accept/reject decisions; keeps search grants separate from write approval and rechecks writeGrant approval/expiry/root scope, changed or missing files and out-of-root paths at apply time; simulates applying only the accepted conflict-free subset while listing rejected/pending/conflicting files untouched; and returns the accepted subset, conflicts and undo steps for the requesting session. Never reads/writes files, connects to an editor or applies patches.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["roots", "proposal", "review"],
      properties: {
        roots: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["id", "path"],
            properties: { id: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 } },
          },
        },
        proposal: {
          type: "object", additionalProperties: false, required: ["files"],
          properties: {
            id: { type: "string", minLength: 1 }, title: { type: "string", minLength: 1 }, createdAt: { type: "string", minLength: 1 },
            files: {
              type: "array", minItems: 1, maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["path", "root", "baseRevision", "baseText", "proposedText"],
                properties: {
                  path: { type: "string", minLength: 1 }, root: { type: "string", minLength: 1 },
                  baseRevision: { type: "string", minLength: 1 }, baseText: { type: "string" }, proposedText: { type: "string" },
                },
              },
            },
            searchGrant: grantSchema(),
            writeGrant: grantSchema(),
          },
        },
        review: {
          type: "object", additionalProperties: false, required: ["now"],
          properties: {
            now: { type: "string", minLength: 1 },
            decisions: {
              type: "array", maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["path", "decision"],
                properties: { path: { type: "string", minLength: 1 }, decision: { type: "string", enum: ["accept", "reject"] } },
              },
            },
            currentFiles: {
              type: "array", maxItems: 2000,
              items: {
                type: "object", additionalProperties: false, required: ["path", "root", "revision", "text"],
                properties: {
                  path: { type: "string", minLength: 1 }, root: { type: "string", minLength: 1 },
                  revision: { type: "string", minLength: 1 }, text: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluatePatchReview(args as unknown as PatchReviewOptions),
  };
}

function grantSchema(): Record<string, unknown> {
  return {
    type: "object", additionalProperties: false, required: ["granted"],
    properties: {
      granted: { type: "boolean" }, expiresAt: { type: "string", minLength: 1 },
      rootIds: { type: "array", maxItems: 50, items: { type: "string", minLength: 1 } },
    },
  };
}
