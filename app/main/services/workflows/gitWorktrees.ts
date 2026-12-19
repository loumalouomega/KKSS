/**
 * Git remotes/worktrees/merge/large-file recovery planner over explicit
 * repository records (pure, Electron-free; no Git command, credential helper,
 * network fetch, push, worktree, merge write, LFS upload or lock removal runs).
 *
 * Checks credential-helper use without echoing embedded URL credentials,
 * reports last successful fetch and incoming/outgoing commit previews, guards
 * branch changes against unsaved tabs, active runs and worktree occupancy,
 * previews worktree additions, performs line-based three-way merges (with
 * binary/conflict reporting), checks large-file/LFS storage, and reconciles
 * an interrupted push before offering a reviewed retry. Remote writes require
 * explicit confirmation; nothing is executed or written.
 */
import type { AppTool } from "../chat/appTools";

export type GitTransport = "http" | "ssh" | "local" | "other";
export type GitMergeStatus = "clean-merge" | "conflicts" | "binary-conflict";
export type GitInterruptionOutcome = "applied" | "not-applied" | "indeterminate" | "remote-diverged";

const TRANSPORTS: GitTransport[] = ["http", "ssh", "local", "other"];
const STORAGES = ["regular-blob", "lfs-pointer"] as const;
const REMOTE_STATUSES = ["reachable", "unreachable", "unknown"] as const;
const DEFAULT_LARGE_FILE_THRESHOLD = 5_000_000;

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const finiteNumber = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} must be a finite number.`);
  return value;
};
const nonNegativeNumber = (value: unknown, path: string): number => {
  const number = finiteNumber(value, path);
  if (number < 0) throw new Error(`${path} must be non-negative.`);
  return number;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function normalizeAbsolutePosix(value: unknown, path: string, maxLength = 1000): string {
  const raw = nonEmpty(value, path, maxLength);
  if (raw.includes("\0")) throw new Error(`${path} must not contain NUL characters.`);
  if (!raw.startsWith("/")) throw new Error(`${path} must be an absolute POSIX path.`);
  const parts = raw.split("/").filter(part => part.length > 0);
  if (parts.some(part => part === "." || part === "..")) throw new Error(`${path} must not contain "." or ".." segments.`);
  return "/" + parts.join("/");
}
function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
function classifyTransport(url: string): GitTransport {
  if (/^https?:\/\//i.test(url)) return "http";
  if (/^ssh:\/\//i.test(url) || /^[^/@\s:]+@[^/:]+:/.test(url)) return "ssh";
  if (/^file:\/\//i.test(url) || url.startsWith("/")) return "local";
  return "other";
}
function inspectUrlCredentials(raw: string): { sanitized: string; inlineCredentials: boolean } {
  const schemeMatch = raw.match(/^([a-z][a-z0-9+.-]*):\/\/([^/@]*)@/i);
  const scheme = schemeMatch ? schemeMatch[1].toLowerCase() : null;
  const userinfo = schemeMatch ? schemeMatch[2] : null;
  const tokenQuery = /[?&](?:token|access_token|password|passwd|key|secret|auth)=/i.test(raw);
  const userinfoIsSecret = userinfo !== null && (scheme !== "ssh" || userinfo.includes(":"));
  const inlineCredentials = tokenQuery || userinfoIsSecret;
  let sanitized = raw;
  if (schemeMatch && (userinfoIsSecret || tokenQuery)) {
    sanitized = sanitized.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]+@/i, "$1<credentials>@");
  }
  if (tokenQuery) {
    sanitized = sanitized.replace(/([?&](?:token|access_token|password|passwd|key|secret|auth)=)[^&#]*/gi, "$1***");
  }
  return { sanitized, inlineCredentials };
}

interface CommitSummary { hash: string; subject: string; }
interface ParsedRemote {
  name: string; rawUrl: string; url: string; transport: GitTransport; inlineCredentials: boolean;
  credentialHelper: string | null;
  lastFetch: { at: string; ok: boolean } | null;
  lastSuccessfulFetch: { at: string } | null;
  incoming: CommitSummary[];
  outgoing: CommitSummary[];
}
interface MergeHunk { start: number; end: number; lines: string[]; }
type TaggedHunk = MergeHunk & { side: "ours" | "theirs" };

function diffHunks(baseLines: string[], sideLines: string[]): MergeHunk[] {
  if (baseLines.join("\n") === sideLines.join("\n")) return [];
  const n = baseLines.length;
  const m = sideLines.length;
  if (n * m > 1_000_000) {
    return [{ start: 0, end: n, lines: sideLines.slice() }];
  }
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = baseLines[i] === sideLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const hunks: MergeHunk[] = [];
  let current: MergeHunk | null = null;
  const flush = () => { if (current !== null) { hunks.push(current); current = null; } };
  let i = 0;
  let j = 0;
  let basePos = 0;
  while (i < n && j < m) {
    if (baseLines[i] === sideLines[j]) {
      flush();
      i++; j++; basePos++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      current ??= { start: basePos, end: basePos, lines: [] };
      current.end = basePos + 1;
      i++; basePos++;
    } else {
      current ??= { start: basePos, end: basePos, lines: [] };
      current.lines.push(sideLines[j]);
      j++;
    }
  }
  while (i < n) {
    current ??= { start: basePos, end: basePos, lines: [] };
    current.end = basePos + 1;
    i++; basePos++;
  }
  while (j < m) {
    current ??= { start: basePos, end: basePos, lines: [] };
    current.lines.push(sideLines[j]);
    j++;
  }
  flush();
  return hunks;
}
function hunkOverlapsCluster(candidate: TaggedHunk, cluster: TaggedHunk[]): boolean {
  for (const existing of cluster) {
    if (existing.start < candidate.end && candidate.start < existing.end) return true;
    if (existing.start === existing.end && candidate.start === candidate.end && existing.start === candidate.start) return true;
    if (existing.start === existing.end && candidate.start <= existing.start && existing.start <= candidate.end) return true;
    if (candidate.start === candidate.end && existing.start <= candidate.start && candidate.start <= existing.end) return true;
  }
  return false;
}
function applySideHunks(hunks: MergeHunk[], cs: number, ce: number, baseLines: string[]): string[] {
  const out: string[] = [];
  let cursor = cs;
  const ordered = [...hunks].sort((a, b) => a.start - b.start || a.end - b.end);
  for (const hunk of ordered) {
    if (hunk.start < cursor) continue;
    out.push(...baseLines.slice(cursor, hunk.start));
    out.push(...hunk.lines);
    cursor = Math.max(cursor, hunk.end);
  }
  out.push(...baseLines.slice(cursor, ce));
  return out;
}
function linesEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}

interface ParsedMergeFile { id: string; path: string; baseText: string; oursText: string; theirsText: string; binary: boolean; }

function mergeThreeWay(file: ParsedMergeFile): {
  mergedText: string | null; conflicts: Array<{ index: number; baseLines: string[]; oursLines: string[]; theirsLines: string[] }>;
  automaticClusters: number; baseLineCount: number; oursLineCount: number; theirsLineCount: number;
} {
  const baseLines = file.baseText.split("\n");
  const oursLines = file.oursText.split("\n");
  const theirsLines = file.theirsText.split("\n");
  if (file.binary) {
    return { mergedText: null, conflicts: [], automaticClusters: 0, baseLineCount: baseLines.length, oursLineCount: oursLines.length, theirsLineCount: theirsLines.length };
  }
  const tagged: TaggedHunk[] = [
    ...diffHunks(baseLines, oursLines).map(hunk => ({ ...hunk, side: "ours" as const })),
    ...diffHunks(baseLines, theirsLines).map(hunk => ({ ...hunk, side: "theirs" as const })),
  ].sort((a, b) => a.start - b.start || a.end - b.end || (a.side === b.side ? 0 : a.side === "ours" ? -1 : 1));
  const out: string[] = [];
  const conflicts: Array<{ index: number; baseLines: string[]; oursLines: string[]; theirsLines: string[] }> = [];
  let automaticClusters = 0;
  let pos = 0;
  let index = 0;
  while (index < tagged.length) {
    const cluster: TaggedHunk[] = [tagged[index]];
    index++;
    while (index < tagged.length && hunkOverlapsCluster(tagged[index], cluster)) {
      cluster.push(tagged[index]);
      index++;
    }
    let cs = cluster[0].start;
    let ce = cluster[0].end;
    for (const hunk of cluster) { cs = Math.min(cs, hunk.start); ce = Math.max(ce, hunk.end); }
    if (cs < pos) {
      // Overlapping cluster coordinates already consumed; reconcile defensively by clamping.
      cs = pos;
      ce = Math.max(ce, pos);
    }
    out.push(...baseLines.slice(pos, cs));
    const oursHunks = cluster.filter(hunk => hunk.side === "ours");
    const theirsHunks = cluster.filter(hunk => hunk.side === "theirs");
    const baseSegment = baseLines.slice(cs, ce);
    if (theirsHunks.length === 0) {
      const merged = applySideHunks(oursHunks, cs, ce, baseLines);
      out.push(...merged);
      automaticClusters++;
    } else if (oursHunks.length === 0) {
      const merged = applySideHunks(theirsHunks, cs, ce, baseLines);
      out.push(...merged);
      automaticClusters++;
    } else {
      const ourSegment = applySideHunks(oursHunks, cs, ce, baseLines);
      const theirSegment = applySideHunks(theirsHunks, cs, ce, baseLines);
      if (linesEqual(ourSegment, theirSegment)) {
        out.push(...ourSegment);
        automaticClusters++;
      } else if (linesEqual(ourSegment, baseSegment)) {
        out.push(...theirSegment);
        automaticClusters++;
      } else if (linesEqual(theirSegment, baseSegment)) {
        out.push(...ourSegment);
        automaticClusters++;
      } else {
        conflicts.push({ index: conflicts.length + 1, baseLines: baseSegment, oursLines: ourSegment, theirsLines: theirSegment });
        out.push("<<<<<<< ours", ...ourSegment, "=======", ...theirSegment, ">>>>>>> theirs");
      }
    }
    pos = Math.max(pos, ce);
  }
  out.push(...baseLines.slice(pos));
  return {
    mergedText: out.join("\n"), conflicts, automaticClusters,
    baseLineCount: baseLines.length, oursLineCount: oursLines.length, theirsLineCount: theirsLines.length,
  };
}

export interface GitWorktreeOptions {
  repository: {
    root: string;
    currentBranch: string;
    head: string;
    unsavedTabs?: Array<{ id: string; path: string; reason?: string }>;
    activeRuns?: Array<{ id: string; kind?: string }>;
    existingWorktrees?: Array<{ path: string; branch: string; head?: string; locked?: boolean; prunable?: boolean }>;
    branchChange?: { targetBranch: string; force?: boolean };
  };
  remotes: Array<{
    name: string;
    url: string;
    credentialHelper?: string | null;
    lastFetch?: { at: string; ok: boolean } | null;
    lastSuccessfulFetch?: { at: string } | null;
    incoming?: Array<{ hash: string; subject: string }>;
    outgoing?: Array<{ hash: string; subject: string }>;
  }>;
  remoteWriteConfirmations?: Array<{ remote: string; confirmed: boolean }>;
  worktreeRequests?: Array<{ id?: string; path: string; branch: string; createBranch?: boolean; startPoint?: string }>;
  mergeRequests?: Array<{ id?: string; path: string; baseText: string; oursText: string; theirsText: string; binary?: boolean }>;
  largeFileThresholdBytes?: number;
  largeFileChecks?: Array<{
    path: string;
    sizeBytes: number;
    storage: "regular-blob" | "lfs-pointer";
    pointerOid?: string;
    pointerDeclaredSize?: number;
    lfsObjectUploaded?: boolean;
  }>;
  interruptedPush?: {
    remote: string;
    branch: string;
    localHead: string;
    remoteRefBefore?: string | null;
    remoteRefAfter?: string | null;
    remoteStatus: "reachable" | "unreachable" | "unknown";
    lockFilePresent?: boolean;
  };
}

export interface GitBranchChangeGuard {
  requested: boolean;
  fromBranch: string;
  targetBranch: string | null;
  forceRequested: boolean;
  status: "not-requested" | "allowed" | "blocked" | "already-on-branch";
  allowed: boolean;
  forceCannotBypass: boolean;
  blockedBy: {
    unsavedTabs: Array<{ id: string; path: string }>;
    activeRuns: Array<{ id: string }>;
    worktreePaths: string[];
    lockedPaths: string[];
  };
  issues: string[];
  note: string;
}

export interface GitWorktreePlan {
  id: string;
  path: string;
  branch: string;
  createBranch: boolean;
  startPoint: string | null;
  status: "ready" | "conflict";
  commandPreview: string;
  requiresConfirmation: true;
  confirmed: false;
  executionAllowed: false;
  issues: string[];
}

export interface GitMergeFileReport {
  id: string;
  path: string;
  binary: boolean;
  status: GitMergeStatus;
  clean: boolean;
  requiresManualResolution: boolean;
  conflictCount: number;
  automaticClusters: number;
  mergedText: string | null;
  conflicts: Array<{ index: number; baseLines: string[]; oursLines: string[]; theirsLines: string[] }>;
  lineCounts: { base: number; ours: number; theirs: number };
  issues: string[];
}

export interface GitLargeFileReport {
  path: string;
  sizeBytes: number;
  storage: "regular-blob" | "lfs-pointer";
  thresholdBytes: number;
  exceedsThreshold: boolean;
  pointerOid: string | null;
  pointerDeclaredSize: number | null;
  lfsObjectUploaded: boolean | null;
  status: "ok" | "large-blob-not-lfs" | "lfs-ok" | "lfs-issue";
  issues: string[];
}

export interface GitRemoteReport {
  name: string;
  url: string;
  transport: GitTransport;
  credentialHelper: string | null;
  credential: { accepted: boolean; inlineCredentials: boolean; requiresHelper: boolean; issues: string[] };
  lastFetch: {
    lastAttempt: { at: string; ok: boolean } | null;
    lastSuccessful: { at: string } | null;
    hasSuccessfulFetch: boolean;
    note: string;
  };
  incoming: CommitSummary[];
  outgoing: CommitSummary[];
  incomingCount: number;
  outgoingCount: number;
  previewSummary: string;
  fetchPlan: {
    remote: string; requiresNetwork: true; requiresCredentialHelper: boolean;
    confirmed: false; executionAllowed: false; note: string;
  };
  pushPlan: {
    remote: string; outgoingCount: number; requiresConfirmation: boolean; confirmed: boolean;
    status: "nothing-to-push" | "awaiting-confirmation" | "confirmed-not-executed";
    executionAllowed: false; note: string;
  };
}

export interface GitInterruptedPushReport {
  remote: string;
  branch: string;
  localHead: string;
  remoteRefBefore: string | null;
  remoteRefAfter: string | null;
  remoteStatus: "reachable" | "unreachable" | "unknown";
  lockFilePresent: boolean;
  outcome: GitInterruptionOutcome;
  recommendation: string;
  retryOffered: boolean;
  retryPlan: {
    offered: boolean; requiresConfirmation: true; confirmed: false; executionAllowed: false; note: string;
  };
  issues: string[];
}

export interface GitWorktreesReport {
  version: 1;
  repository: {
    root: string; currentBranch: string; head: string;
    unsavedTabs: Array<{ id: string; path: string; reason: string | null }>;
    activeRuns: Array<{ id: string; kind: string | null }>;
    existingWorktrees: Array<{ path: string; branch: string; head: string | null; locked: boolean; prunable: boolean }>;
  };
  branchChangeGuard: GitBranchChangeGuard;
  worktreePlans: GitWorktreePlan[];
  mergeFiles: GitMergeFileReport[];
  mergeSummary: {
    files: number; clean: number; conflicted: number; binaryConflicts: number; totalConflicts: number; passed: boolean;
  };
  largeFiles: GitLargeFileReport[];
  largeFileSummary: {
    thresholdBytes: number; files: number; ok: number; largeBlobs: number; lfsOk: number; lfsIssues: number; passed: boolean;
  };
  remotes: GitRemoteReport[];
  interruptedPush: GitInterruptedPushReport | null;
  summary: {
    root: string; currentBranch: string; branchChangeStatus: GitBranchChangeGuard["status"];
    worktreeRequests: number; readyWorktrees: number; worktreeConflicts: number;
    mergeFiles: number; mergeConflicts: number; binaryConflicts: number; mergeClean: boolean;
    largeFiles: number; largeFileIssues: number;
    remotes: number; incomingTotal: number; outgoingTotal: number; awaitingPushConfirmations: number;
    interruptionOutcome: GitInterruptionOutcome | null; retryOffered: boolean | null; blockerCount: number;
  };
  status: "ready" | "awaiting-confirmation" | "blocked";
  blockers: string[];
  requiresReview: true; applied: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateGitWorktrees(options: GitWorktreeOptions): GitWorktreesReport {
  if (!isObject(options)) throw new Error("Git worktree planner arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (!isObject(opts.repository)) throw new Error("repository must be an object.");
  const repoRaw = opts.repository;
  const root = normalizeAbsolutePosix(repoRaw.root, "repository.root");
  const currentBranch = nonEmpty(repoRaw.currentBranch, "repository.currentBranch", 300);
  const head = nonEmpty(repoRaw.head, "repository.head", 200);

  let unsavedTabs: Array<{ id: string; path: string; reason: string | null }> = [];
  if (repoRaw.unsavedTabs !== undefined) {
    if (!Array.isArray(repoRaw.unsavedTabs) || repoRaw.unsavedTabs.length > 500) throw new Error("repository.unsavedTabs must be an array of up to 500 entries.");
    unsavedTabs = repoRaw.unsavedTabs.map((raw, index) => {
      const path = `repository.unsavedTabs[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      return { id: nonEmpty(raw.id, `${path}.id`, 200), path: nonEmpty(raw.path, `${path}.path`, 1000), reason: optionalString(raw.reason, `${path}.reason`, 300) };
    });
  }
  let activeRuns: Array<{ id: string; kind: string | null }> = [];
  if (repoRaw.activeRuns !== undefined) {
    if (!Array.isArray(repoRaw.activeRuns) || repoRaw.activeRuns.length > 500) throw new Error("repository.activeRuns must be an array of up to 500 entries.");
    activeRuns = repoRaw.activeRuns.map((raw, index) => {
      const path = `repository.activeRuns[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      return { id: nonEmpty(raw.id, `${path}.id`, 200), kind: optionalString(raw.kind, `${path}.kind`, 100) };
    });
  }
  let existingWorktrees: Array<{ path: string; branch: string; head: string | null; locked: boolean; prunable: boolean }> = [];
  if (repoRaw.existingWorktrees !== undefined) {
    if (!Array.isArray(repoRaw.existingWorktrees) || repoRaw.existingWorktrees.length > 500) throw new Error("repository.existingWorktrees must be an array of up to 500 entries.");
    existingWorktrees = repoRaw.existingWorktrees.map((raw, index) => {
      const path = `repository.existingWorktrees[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      return {
        path: normalizeAbsolutePosix(raw.path, `${path}.path`),
        branch: nonEmpty(raw.branch, `${path}.branch`, 300),
        head: optionalString(raw.head, `${path}.head`, 200),
        locked: raw.locked === undefined ? false : boolean(raw.locked, `${path}.locked`),
        prunable: raw.prunable === undefined ? false : boolean(raw.prunable, `${path}.prunable`),
      };
    });
  }
  let branchChangeInput: { targetBranch: string; force: boolean } | null = null;
  if (repoRaw.branchChange !== undefined) {
    if (!isObject(repoRaw.branchChange)) throw new Error("repository.branchChange must be an object.");
    branchChangeInput = {
      targetBranch: nonEmpty(repoRaw.branchChange.targetBranch, "repository.branchChange.targetBranch", 300),
      force: repoRaw.branchChange.force === undefined ? false : boolean(repoRaw.branchChange.force, "repository.branchChange.force"),
    };
  }

  if (!Array.isArray(opts.remotes) || opts.remotes.length < 1 || opts.remotes.length > 50) throw new Error("remotes must be an array of 1 to 50 entries.");
  const remotes: ParsedRemote[] = [];
  const remoteNames = new Set<string>();
  for (let index = 0; index < opts.remotes.length; index++) {
    const raw = opts.remotes[index];
    const path = `remotes[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const name = nonEmpty(raw.name, `${path}.name`, 200);
    if (remoteNames.has(name)) throw new Error(`Duplicate remote name "${name}".`);
    remoteNames.add(name);
    const rawUrl = nonEmpty(raw.url, `${path}.url`, 2000);
    const credentialHelper = optionalString(raw.credentialHelper, `${path}.credentialHelper`, 500);
    let lastFetch: { at: string; ok: boolean } | null = null;
    if (raw.lastFetch !== undefined && raw.lastFetch !== null) {
      if (!isObject(raw.lastFetch)) throw new Error(`${path}.lastFetch must be an object or null.`);
      lastFetch = { at: nonEmpty(raw.lastFetch.at, `${path}.lastFetch.at`, 100), ok: boolean(raw.lastFetch.ok, `${path}.lastFetch.ok`) };
    }
    let lastSuccessfulFetch: { at: string } | null = null;
    if (raw.lastSuccessfulFetch !== undefined && raw.lastSuccessfulFetch !== null) {
      if (!isObject(raw.lastSuccessfulFetch)) throw new Error(`${path}.lastSuccessfulFetch must be an object or null.`);
      lastSuccessfulFetch = { at: nonEmpty(raw.lastSuccessfulFetch.at, `${path}.lastSuccessfulFetch.at`, 100) };
    }
    if (lastSuccessfulFetch === null && lastFetch !== null && lastFetch.ok) lastSuccessfulFetch = { at: lastFetch.at };
    const parseCommits = (value: unknown, listPath: string): CommitSummary[] => {
      if (value === undefined) return [];
      if (!Array.isArray(value) || value.length > 2000) throw new Error(`${listPath} must be an array of up to 2000 commit entries.`);
      return value.map((item, commitIndex) => {
        const commitPath = `${listPath}[${commitIndex}]`;
        if (!isObject(item)) throw new Error(`${commitPath} must be an object.`);
        return { hash: nonEmpty(item.hash, `${commitPath}.hash`, 100), subject: nonEmpty(item.subject, `${commitPath}.subject`, 500) };
      });
    };
    const incoming = parseCommits(raw.incoming, `${path}.incoming`);
    const outgoing = parseCommits(raw.outgoing, `${path}.outgoing`);
    const { sanitized, inlineCredentials } = inspectUrlCredentials(rawUrl);
    remotes.push({
      name, rawUrl, url: sanitized, transport: classifyTransport(rawUrl), inlineCredentials, credentialHelper,
      lastFetch, lastSuccessfulFetch, incoming, outgoing,
    });
  }

  let confirmations = new Map<string, boolean>();
  if (opts.remoteWriteConfirmations !== undefined) {
    if (!Array.isArray(opts.remoteWriteConfirmations) || opts.remoteWriteConfirmations.length > 100) throw new Error("remoteWriteConfirmations must be an array of up to 100 entries.");
    for (let index = 0; index < opts.remoteWriteConfirmations.length; index++) {
      const raw = opts.remoteWriteConfirmations[index];
      const path = `remoteWriteConfirmations[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const remote = nonEmpty(raw.remote, `${path}.remote`, 200);
      if (!remoteNames.has(remote)) throw new Error(`${path}.remote references unknown remote "${remote}".`);
      if (confirmations.has(remote)) throw new Error(`Duplicate remoteWriteConfirmations entry for remote "${remote}".`);
      confirmations.set(remote, boolean(raw.confirmed, `${path}.confirmed`));
    }
  }

  // Branch change guard.
  let branchChangeGuard: GitBranchChangeGuard;
  if (branchChangeInput === null) {
    branchChangeGuard = {
      requested: false, fromBranch: currentBranch, targetBranch: null, forceRequested: false, status: "not-requested", allowed: false,
      forceCannotBypass: true,
      blockedBy: { unsavedTabs: [], activeRuns: [], worktreePaths: [], lockedPaths: [] },
      issues: [], note: "No branch change requested.",
    };
  } else {
    const target = branchChangeInput.targetBranch;
    const blockedTabs = unsavedTabs.map(tab => ({ id: tab.id, path: tab.path }));
    const blockedRuns = activeRuns.map(run => ({ id: run.id }));
    const worktreePaths = existingWorktrees.filter(entry => entry.branch === target && entry.path !== root).map(entry => entry.path);
    const lockedPaths = existingWorktrees.filter(entry => entry.path === root && entry.locked).map(entry => entry.path);
    const issues: string[] = [];
    for (const tab of unsavedTabs) issues.push(`Unsaved tab "${tab.id}" ("${tab.path}") blocks switching to branch "${target}".`);
    for (const run of activeRuns) issues.push(`Active run "${run.id}" blocks switching to branch "${target}".`);
    for (const worktreePath of worktreePaths) issues.push(`Branch "${target}" is already checked out in worktree "${worktreePath}".`);
    for (const lockedPath of lockedPaths) issues.push(`Current worktree "${lockedPath}" is locked; unlock it before switching branches.`);
    let status: GitBranchChangeGuard["status"];
    let allowed: boolean;
    if (target === currentBranch) {
      status = "already-on-branch";
      allowed = false;
      issues.length = 0;
      issues.push(`Already on branch "${currentBranch}"; no branch change is planned.`);
    } else if (issues.length > 0) {
      status = "blocked";
      allowed = false;
    } else {
      status = "allowed";
      allowed = true;
    }
    branchChangeGuard = {
      requested: true, fromBranch: currentBranch, targetBranch: target, forceRequested: branchChangeInput.force, status, allowed,
      forceCannotBypass: true,
      blockedBy: { unsavedTabs: blockedTabs, activeRuns: blockedRuns, worktreePaths, lockedPaths },
      issues,
      note: status === "allowed"
        ? `Branch change from "${currentBranch}" to "${target}" is not blocked by unsaved tabs, active runs or worktree occupancy; the planner does not switch branches.`
        : status === "blocked"
          ? `Branch change to "${target}" is blocked; resolve the listed items before switching${branchChangeInput.force ? " (force cannot bypass unsaved tabs, active runs or worktree occupancy in this guard)" : ""}.`
          : `Already on branch "${currentBranch}"; no switch is needed.`,
    };
  }

  // Worktree plans.
  let worktreePlans: GitWorktreePlan[] = [];
  if (opts.worktreeRequests !== undefined) {
    if (!Array.isArray(opts.worktreeRequests) || opts.worktreeRequests.length > 50) throw new Error("worktreeRequests must be an array of up to 50 entries.");
    const seenIds = new Set<string>();
    const seenPaths = new Set<string>();
    const seenBranches = new Set<string>();
    worktreePlans = opts.worktreeRequests.map((raw, index) => {
      const requestPath = `worktreeRequests[${index}]`;
      if (!isObject(raw)) throw new Error(`${requestPath} must be an object.`);
      const id = optionalString(raw.id, `${requestPath}.id`, 200) ?? `worktree-${index + 1}`;
      if (seenIds.has(id)) throw new Error(`Duplicate worktree request id "${id}".`);
      seenIds.add(id);
      const path = normalizeAbsolutePosix(raw.path, `${requestPath}.path`);
      const branch = nonEmpty(raw.branch, `${requestPath}.branch`, 300);
      const createBranch = raw.createBranch === undefined ? false : boolean(raw.createBranch, `${requestPath}.createBranch`);
      const startPoint = optionalString(raw.startPoint, `${requestPath}.startPoint`, 300);
      if (startPoint !== null && !createBranch) throw new Error(`${requestPath}.startPoint requires createBranch=true.`);
      const issues: string[] = [];
      for (const existing of existingWorktrees) {
        if (existing.path === path) issues.push(`Worktree path "${path}" is already registered to branch "${existing.branch}".`);
        if (existing.branch === branch) {
          issues.push(createBranch
            ? `Branch "${branch}" already exists in worktree "${existing.path}"; cannot create it again.`
            : `Branch "${branch}" is already checked out in worktree "${existing.path}"; Git refuses the same branch in two worktrees.`);
        }
      }
      if (path === root) issues.push(`Worktree path "${path}" is the main worktree root and cannot be added again.`);
      if (seenPaths.has(path)) issues.push(`Worktree path "${path}" is requested more than once.`);
      if (seenBranches.has(branch)) issues.push(`Branch "${branch}" is requested by more than one worktree.`);
      if (branch === currentBranch) {
        issues.push(createBranch
          ? `Branch "${branch}" already exists on the current checkout; cannot create it again.`
          : `Branch "${branch}" is already checked out in the main worktree "${root}".`);
      }
      seenPaths.add(path);
      seenBranches.add(branch);
      const commandPreview = createBranch
        ? `git -C ${shQuote(root)} worktree add -b ${shQuote(branch)} ${shQuote(path)}${startPoint !== null ? ` ${shQuote(startPoint)}` : ""}`
        : `git -C ${shQuote(root)} worktree add ${shQuote(path)} ${shQuote(branch)}`;
      return {
        id, path, branch, createBranch, startPoint, status: issues.length === 0 ? "ready" : "conflict", commandPreview,
        requiresConfirmation: true, confirmed: false, executionAllowed: false, issues,
      };
    });
  }

  // Three-way merges.
  let mergeFiles: GitMergeFileReport[] = [];
  if (opts.mergeRequests !== undefined) {
    if (!Array.isArray(opts.mergeRequests) || opts.mergeRequests.length > 200) throw new Error("mergeRequests must be an array of up to 200 entries.");
    const seenMergeIds = new Set<string>();
    const seenMergePaths = new Set<string>();
    mergeFiles = opts.mergeRequests.map((raw, index) => {
      const requestPath = `mergeRequests[${index}]`;
      if (!isObject(raw)) throw new Error(`${requestPath} must be an object.`);
      const id = optionalString(raw.id, `${requestPath}.id`, 200) ?? `merge-${index + 1}`;
      if (seenMergeIds.has(id)) throw new Error(`Duplicate merge request id "${id}".`);
      seenMergeIds.add(id);
      const filePath = nonEmpty(raw.path, `${requestPath}.path`, 1000);
      if (seenMergePaths.has(filePath)) throw new Error(`Duplicate merge request path "${filePath}".`);
      seenMergePaths.add(filePath);
      const baseText = raw.baseText;
      const oursText = raw.oursText;
      const theirsText = raw.theirsText;
      if (typeof baseText !== "string" || baseText.length > 2_000_000) throw new Error(`${requestPath}.baseText must be a string up to 2000000 characters.`);
      if (typeof oursText !== "string" || oursText.length > 2_000_000) throw new Error(`${requestPath}.oursText must be a string up to 2000000 characters.`);
      if (typeof theirsText !== "string" || theirsText.length > 2_000_000) throw new Error(`${requestPath}.theirsText must be a string up to 2000000 characters.`);
      const binary = raw.binary === undefined ? false : boolean(raw.binary, `${requestPath}.binary`);
      const merged = mergeThreeWay({ id, path: filePath, baseText, oursText, theirsText, binary });
      let status: GitMergeStatus;
      let issues: string[] = [];
      if (binary) {
        status = "binary-conflict";
        issues = [`Binary file "${filePath}" cannot be line-merged; choose ours/theirs and regenerate the binary manually.`];
      } else if (merged.conflicts.length > 0) {
        status = "conflicts";
        issues = [`File "${filePath}" has ${merged.conflicts.length} conflict hunk(s); resolve the marked blocks manually.`];
      } else {
        status = "clean-merge";
      }
      return {
        id, path: filePath, binary, status, clean: status === "clean-merge", requiresManualResolution: status !== "clean-merge",
        conflictCount: merged.conflicts.length, automaticClusters: merged.automaticClusters, mergedText: merged.mergedText,
        conflicts: merged.conflicts,
        lineCounts: { base: merged.baseLineCount, ours: merged.oursLineCount, theirs: merged.theirsLineCount },
        issues,
      };
    });
  }
  const mergeSummary = {
    files: mergeFiles.length,
    clean: mergeFiles.filter(file => file.status === "clean-merge").length,
    conflicted: mergeFiles.filter(file => file.status === "conflicts").length,
    binaryConflicts: mergeFiles.filter(file => file.status === "binary-conflict").length,
    totalConflicts: mergeFiles.reduce((sum, file) => sum + file.conflictCount, 0),
    passed: mergeFiles.every(file => file.status === "clean-merge"),
  };

  // Large-file/LFS checks.
  const thresholdBytes = opts.largeFileThresholdBytes === undefined
    ? DEFAULT_LARGE_FILE_THRESHOLD
    : nonNegativeNumber(opts.largeFileThresholdBytes, "largeFileThresholdBytes");
  let largeFiles: GitLargeFileReport[] = [];
  if (opts.largeFileChecks !== undefined) {
    if (!Array.isArray(opts.largeFileChecks) || opts.largeFileChecks.length > 2000) throw new Error("largeFileChecks must be an array of up to 2000 entries.");
    const seenLargePaths = new Set<string>();
    largeFiles = opts.largeFileChecks.map((raw, index) => {
      const checkPath = `largeFileChecks[${index}]`;
      if (!isObject(raw)) throw new Error(`${checkPath} must be an object.`);
      const filePath = nonEmpty(raw.path, `${checkPath}.path`, 1000);
      if (seenLargePaths.has(filePath)) throw new Error(`Duplicate large-file check path "${filePath}".`);
      seenLargePaths.add(filePath);
      const sizeBytes = nonNegativeNumber(raw.sizeBytes, `${checkPath}.sizeBytes`);
      if (!STORAGES.includes(raw.storage as never)) throw new Error(`${checkPath}.storage must be regular-blob or lfs-pointer.`);
      const storage = raw.storage as "regular-blob" | "lfs-pointer";
      let pointerOid: string | null = null;
      let pointerDeclaredSize: number | null = null;
      let lfsObjectUploaded: boolean | null = null;
      if (storage === "regular-blob") {
        if (raw.pointerOid !== undefined || raw.pointerDeclaredSize !== undefined || raw.lfsObjectUploaded !== undefined) {
          throw new Error(`${checkPath}: pointer fields are only valid for lfs-pointer storage.`);
        }
      } else {
        pointerOid = optionalString(raw.pointerOid, `${checkPath}.pointerOid`, 300);
        if (raw.pointerDeclaredSize !== undefined && raw.pointerDeclaredSize !== null) pointerDeclaredSize = nonNegativeNumber(raw.pointerDeclaredSize, `${checkPath}.pointerDeclaredSize`);
        if (raw.lfsObjectUploaded !== undefined) lfsObjectUploaded = boolean(raw.lfsObjectUploaded, `${checkPath}.lfsObjectUploaded`);
      }
      const exceedsThreshold = sizeBytes > thresholdBytes;
      const issues: string[] = [];
      let status: GitLargeFileReport["status"];
      if (storage === "regular-blob") {
        if (exceedsThreshold) {
          status = "large-blob-not-lfs";
          issues.push(`Large file "${filePath}" (${sizeBytes} bytes) exceeds the ${thresholdBytes}-byte threshold and is stored as a regular blob; move it to Git LFS or keep it out of the repository.`);
        } else {
          status = "ok";
        }
      } else {
        if (pointerOid === null) issues.push(`LFS pointer for "${filePath}" is missing its object OID.`);
        if (pointerDeclaredSize !== null && pointerDeclaredSize !== sizeBytes) {
          issues.push(`LFS pointer declared size ${pointerDeclaredSize} differs from actual object size ${sizeBytes}.`);
        }
        if (lfsObjectUploaded !== true) {
          issues.push(`LFS object for "${filePath}" has not been uploaded to the remote; pushing the pointer would leave a broken reference.`);
        }
        status = issues.length === 0 ? "lfs-ok" : "lfs-issue";
      }
      return {
        path: filePath, sizeBytes, storage, thresholdBytes, exceedsThreshold, pointerOid,
        pointerDeclaredSize, lfsObjectUploaded, status, issues,
      };
    });
  }
  const largeFileSummary = {
    thresholdBytes,
    files: largeFiles.length,
    ok: largeFiles.filter(file => file.status === "ok").length,
    largeBlobs: largeFiles.filter(file => file.status === "large-blob-not-lfs").length,
    lfsOk: largeFiles.filter(file => file.status === "lfs-ok").length,
    lfsIssues: largeFiles.filter(file => file.status === "lfs-issue").length,
    passed: largeFiles.every(file => file.issues.length === 0),
  };

  // Remotes.
  const remoteReports: GitRemoteReport[] = remotes.map(remote => {
    const credentialIssues: string[] = [];
    const requiresHelper = remote.transport === "http";
    if (remote.inlineCredentials) {
      credentialIssues.push(`Remote "${remote.name}" URL embeds credentials (redacted: ${remote.url}); remove them and use a system credential helper.`);
    }
    if (remote.transport === "http") {
      if (remote.credentialHelper === null || remote.credentialHelper === "none") {
        credentialIssues.push(`HTTP(S) remote "${remote.name}" (${remote.url}) has no system credential helper configured; embedded URL credentials are refused.`);
      }
    } else if (remote.transport === "other") {
      credentialIssues.push(`Remote "${remote.name}" URL (${remote.url}) has an unrecognized transport; use an http(s), ssh or file URL with a system credential helper where needed.`);
    }
    const accepted = credentialIssues.length === 0;
    const lastSuccessful = remote.lastSuccessfulFetch;
    let fetchNote: string;
    if (lastSuccessful !== null) {
      fetchNote = `Last successful fetch at ${lastSuccessful.at}.`;
      if (remote.lastFetch !== null && !remote.lastFetch.ok) fetchNote += ` Latest fetch attempt at ${remote.lastFetch.at} failed; remote-tracking refs may be stale.`;
    } else if (remote.lastFetch !== null) {
      fetchNote = `No successful fetch recorded; latest attempt at ${remote.lastFetch.at} ${remote.lastFetch.ok ? "succeeded" : "failed"}.`;
    } else {
      fetchNote = "No successful fetch recorded; remote-tracking refs may be stale.";
    }
    const previewSummary = `Remote "${remote.name}": ${remote.incoming.length} incoming commit(s) to fetch, ${remote.outgoing.length} outgoing commit(s) to push; ${fetchNote}`;
    const fetchPlan: GitRemoteReport["fetchPlan"] = {
      remote: remote.name, requiresNetwork: true, requiresCredentialHelper: requiresHelper,
      confirmed: false, executionAllowed: false,
      note: `Fetch from remote "${remote.name}" was not executed; it requires network access${requiresHelper ? " through the configured system credential helper" : ""}.`,
    };
    const confirmedInput = confirmations.get(remote.name) === true;
    const hasOutgoing = remote.outgoing.length > 0;
    const pushPlan: GitRemoteReport["pushPlan"] = {
      remote: remote.name, outgoingCount: remote.outgoing.length,
      requiresConfirmation: hasOutgoing, confirmed: hasOutgoing && confirmedInput,
      status: !hasOutgoing ? "nothing-to-push" : confirmedInput ? "confirmed-not-executed" : "awaiting-confirmation",
      executionAllowed: false,
      note: !hasOutgoing
        ? `No outgoing commits for remote "${remote.name}"; nothing to push.`
        : confirmedInput
          ? `Remote-write confirmation recorded for remote "${remote.name}"; the push remains a user action and was not executed.`
          : `Push to remote "${remote.name}" requires explicit user confirmation for remote writes; no push was executed.`,
    };
    return {
      name: remote.name, url: remote.url, transport: remote.transport, credentialHelper: remote.credentialHelper,
      credential: { accepted, inlineCredentials: remote.inlineCredentials, requiresHelper, issues: credentialIssues },
      lastFetch: {
        lastAttempt: remote.lastFetch, lastSuccessful, hasSuccessfulFetch: lastSuccessful !== null, note: fetchNote,
      },
      incoming: remote.incoming, outgoing: remote.outgoing,
      incomingCount: remote.incoming.length, outgoingCount: remote.outgoing.length,
      previewSummary, fetchPlan, pushPlan,
    };
  });

  // Interrupted push reconciliation.
  let interruptedPush: GitInterruptedPushReport | null = null;
  if (opts.interruptedPush !== undefined) {
    if (!isObject(opts.interruptedPush)) throw new Error("interruptedPush must be an object.");
    const raw = opts.interruptedPush;
    const remote = nonEmpty(raw.remote, "interruptedPush.remote", 200);
    if (!remoteNames.has(remote)) throw new Error(`interruptedPush.remote references unknown remote "${remote}".`);
    const branch = nonEmpty(raw.branch, "interruptedPush.branch", 300);
    const localHead = nonEmpty(raw.localHead, "interruptedPush.localHead", 200);
    const remoteRefBefore = optionalString(raw.remoteRefBefore, "interruptedPush.remoteRefBefore", 200);
    const remoteRefAfter = optionalString(raw.remoteRefAfter, "interruptedPush.remoteRefAfter", 200);
    if (!REMOTE_STATUSES.includes(raw.remoteStatus as never)) throw new Error("interruptedPush.remoteStatus must be reachable, unreachable or unknown.");
    const remoteStatus = raw.remoteStatus as "reachable" | "unreachable" | "unknown";
    const lockFilePresent = raw.lockFilePresent === undefined ? false : boolean(raw.lockFilePresent, "interruptedPush.lockFilePresent");
    const issues: string[] = [];
    let outcome: GitInterruptionOutcome;
    let recommendation: string;
    let retryOffered = false;
    if (remoteStatus !== "reachable") {
      outcome = "indeterminate";
      recommendation = "reconcile-remote-ref";
      issues.push(`Remote "${remote}" status is "${remoteStatus}"; reconcile the remote ref before deciding whether the push applied.`);
    } else if (remoteRefAfter === localHead) {
      outcome = "applied";
      recommendation = "verify-remote-ref-no-retry";
    } else if (remoteRefAfter === remoteRefBefore) {
      outcome = "not-applied";
      recommendation = "offer-reviewed-retry";
      retryOffered = true;
    } else {
      outcome = "remote-diverged";
      recommendation = "fetch-and-review-remote";
      issues.push(`Remote "${remote}" branch "${branch}" is at ${remoteRefAfter ?? "missing"} while local head is ${localHead}; fetch and review before pushing.`);
    }
    if (lockFilePresent) {
      issues.push("A stale lock file is present after the interrupted push; inspect and remove it before retrying or running further Git operations.");
      if (retryOffered) {
        retryOffered = false;
        recommendation = "inspect-stale-lock";
      }
    }
    interruptedPush = {
      remote, branch, localHead, remoteRefBefore, remoteRefAfter, remoteStatus, lockFilePresent,
      outcome, recommendation, retryOffered,
      retryPlan: {
        offered: retryOffered, requiresConfirmation: true, confirmed: false, executionAllowed: false,
        note: retryOffered
          ? "A retry may be offered only after explicit user confirmation; it was not executed."
          : `Retry is not offered: ${recommendation}. Reconcile remote state before any push; nothing was executed.`,
      },
      issues,
    };
  }

  const blockers: string[] = [];
  if (branchChangeGuard.status === "blocked") {
    blockers.push(`Branch change to "${branchChangeGuard.targetBranch}": ${branchChangeGuard.issues.join(" ")}`);
  }
  for (const plan of worktreePlans) {
    for (const issue of plan.issues) blockers.push(`Worktree "${plan.id}": ${issue}`);
  }
  for (const file of mergeFiles) {
    for (const issue of file.issues) blockers.push(`Merge "${file.path}": ${issue}`);
  }
  for (const file of largeFiles) {
    for (const issue of file.issues) blockers.push(`Large file "${file.path}": ${issue}`);
  }
  for (const remote of remoteReports) {
    for (const issue of remote.credential.issues) blockers.push(`Remote "${remote.name}": ${issue}`);
  }
  if (interruptedPush !== null) {
    for (const issue of interruptedPush.issues) blockers.push(`Interrupted push: ${issue}`);
  }

  const awaitingConfirmations = remoteReports.filter(remote => remote.pushPlan.status === "awaiting-confirmation").length;
  const incomingTotal = remoteReports.reduce((sum, remote) => sum + remote.incomingCount, 0);
  const outgoingTotal = remoteReports.reduce((sum, remote) => sum + remote.outgoingCount, 0);
  const blockedSummary = blockers.length > 0;
  const summary = {
    root, currentBranch, branchChangeStatus: branchChangeGuard.status,
    worktreeRequests: worktreePlans.length,
    readyWorktrees: worktreePlans.filter(plan => plan.status === "ready").length,
    worktreeConflicts: worktreePlans.filter(plan => plan.status === "conflict").length,
    mergeFiles: mergeFiles.length,
    mergeConflicts: mergeSummary.totalConflicts,
    binaryConflicts: mergeSummary.binaryConflicts,
    mergeClean: mergeSummary.passed,
    largeFiles: largeFiles.length,
    largeFileIssues: largeFiles.filter(file => file.issues.length > 0).length,
    remotes: remoteReports.length, incomingTotal, outgoingTotal, awaitingPushConfirmations: awaitingConfirmations,
    interruptionOutcome: interruptedPush?.outcome ?? null,
    retryOffered: interruptedPush?.retryOffered ?? null,
    blockerCount: blockers.length,
  };
  const status: GitWorktreesReport["status"] = blockedSummary
    ? "blocked"
    : awaitingConfirmations > 0 || interruptedPush?.retryOffered === true ? "awaiting-confirmation" : "ready";

  const findings: string[] = [];
  findings.push(`Git repository plan at "${root}" (branch "${currentBranch}", head ${head}): ${remoteReports.length} remote(s) (${incomingTotal} incoming, ${outgoingTotal} outgoing), ${awaitingConfirmations} push(es) awaiting remote-write confirmation; branch change ${branchChangeGuard.status}; ${summary.readyWorktrees}/${worktreePlans.length} worktree plan(s) ready; ${mergeFiles.length} merge file(s) (${mergeSummary.clean} clean, ${mergeSummary.conflicted} conflicted, ${mergeSummary.binaryConflicts} binary, ${mergeSummary.totalConflicts} conflict hunk(s)); ${largeFiles.length} large-file check(s) (${summary.largeFileIssues} with issues); interrupted push outcome ${interruptedPush?.outcome ?? "none"}; status ${status}.`);
  if (branchChangeInput !== null) {
    findings.push(`Branch change guard: from "${currentBranch}" to "${branchChangeGuard.targetBranch}", forceRequested=${branchChangeGuard.forceRequested}, status ${branchChangeGuard.status}, allowed=${branchChangeGuard.allowed}, forceCannotBypass=${branchChangeGuard.forceCannotBypass}; blocked by unsaved tabs [${branchChangeGuard.blockedBy.unsavedTabs.map(tab => `${tab.id}:${tab.path}`).join(", ") || "none"}], active runs [${branchChangeGuard.blockedBy.activeRuns.map(run => run.id).join(", ") || "none"}], worktrees [${branchChangeGuard.blockedBy.worktreePaths.join(", ") || "none"}], locked [${branchChangeGuard.blockedBy.lockedPaths.join(", ") || "none"}]. ${branchChangeGuard.note}`);
  } else {
    findings.push("Branch change guard: not requested.");
  }
  for (const tab of unsavedTabs) findings.push(`Unsaved tab "${tab.id}" holds "${tab.path}"${tab.reason !== null ? ` (${tab.reason})` : ""}.`);
  for (const run of activeRuns) findings.push(`Active run "${run.id}"${run.kind !== null ? ` (${run.kind})` : ""} is running.`);
  for (const worktree of existingWorktrees) findings.push(`Existing worktree "${worktree.path}" holds branch "${worktree.branch}"${worktree.head !== null ? ` at ${worktree.head}` : ""}${worktree.locked ? " (locked)" : ""}${worktree.prunable ? " (prunable)" : ""}.`);
  if (worktreePlans.length === 0) findings.push("No worktree additions requested.");
  for (const plan of worktreePlans) {
    findings.push(`Worktree "${plan.id}": path "${plan.path}", branch "${plan.branch}", createBranch=${plan.createBranch}, startPoint=${plan.startPoint ?? "none"}, status ${plan.status}, requiresConfirmation=true, confirmed=false, executionAllowed=false. Command preview: ${plan.commandPreview}`);
    for (const issue of plan.issues) findings.push(`Worktree "${plan.id}" issue: ${issue}`);
  }
  const mergeSummaryText = `Three-way merge summary: ${mergeSummary.files} file(s), ${mergeSummary.clean} clean, ${mergeSummary.conflicted} conflicted, ${mergeSummary.binaryConflicts} binary conflict(s), ${mergeSummary.totalConflicts} conflict hunk(s), passed=${mergeSummary.passed}.`;
  findings.push(mergeSummaryText);
  for (const file of mergeFiles) {
    findings.push(`Merge "${file.path}" (${file.id}): status ${file.status}, binary=${file.binary}, conflictCount=${file.conflictCount}, automaticClusters=${file.automaticClusters}, lineCounts base/ours/theirs ${file.lineCounts.base}/${file.lineCounts.ours}/${file.lineCounts.theirs}, requiresManualResolution=${file.requiresManualResolution}.${file.mergedText !== null ? ` Merged text length ${file.mergedText.length} character(s).` : " No merged text (binary)."}`);
    for (const conflict of file.conflicts) {
      findings.push(`Conflict #${conflict.index} in "${file.path}": base [${conflict.baseLines.join(" | ")}], ours [${conflict.oursLines.join(" | ")}], theirs [${conflict.theirsLines.join(" | ")}].`);
    }
    for (const issue of file.issues) findings.push(`Merge issue "${file.path}": ${issue}`);
  }
  findings.push(`Large-file summary: threshold ${thresholdBytes} byte(s), ${largeFileSummary.files} file(s), ${largeFileSummary.ok} ok, ${largeFileSummary.largeBlobs} large blob(s) not in LFS, ${largeFileSummary.lfsOk} LFS ok, ${largeFileSummary.lfsIssues} LFS issue(s), passed=${largeFileSummary.passed}.`);
  for (const file of largeFiles) {
    findings.push(`Large-file check "${file.path}": ${file.sizeBytes} byte(s), storage ${file.storage}, exceedsThreshold=${file.exceedsThreshold}, pointerOid=${file.pointerOid ?? "none"}, pointerDeclaredSize=${file.pointerDeclaredSize ?? "none"}, lfsObjectUploaded=${file.lfsObjectUploaded ?? "none"}, status ${file.status}.${file.issues.length > 0 ? ` Issues: ${file.issues.join(" ")}` : ""}`);
  }
  for (const remote of remoteReports) {
    findings.push(`Remote "${remote.name}": url "${remote.url}", transport ${remote.transport}, credential helper ${remote.credentialHelper ?? "none"}, requiresHelper=${remote.credential.requiresHelper}, inlineCredentials=${remote.credential.inlineCredentials}, accepted=${remote.credential.accepted}.${remote.credential.issues.length > 0 ? ` Credential issues: ${remote.credential.issues.join(" ")}` : ""}`);
    findings.push(`Remote "${remote.name}" fetch history: last attempt ${remote.lastFetch.lastAttempt ? `${remote.lastFetch.lastAttempt.at} ok=${remote.lastFetch.lastAttempt.ok}` : "none"}, lastSuccessful ${remote.lastFetch.lastSuccessful?.at ?? "none"}, hasSuccessful=${remote.lastFetch.hasSuccessfulFetch}. ${remote.lastFetch.note}`);
    findings.push(`Remote "${remote.name}" preview: ${remote.previewSummary}`);
    for (const commit of remote.incoming) findings.push(`Remote "${remote.name}" incoming commit ${commit.hash}: ${commit.subject}`);
    for (const commit of remote.outgoing) findings.push(`Remote "${remote.name}" outgoing commit ${commit.hash}: ${commit.subject}`);
    findings.push(`Remote "${remote.name}" fetch plan: requiresNetwork=true, requiresCredentialHelper=${remote.fetchPlan.requiresCredentialHelper}, confirmed=false, executionAllowed=false. ${remote.fetchPlan.note}`);
    findings.push(`Remote "${remote.name}" push plan: outgoingCount=${remote.pushPlan.outgoingCount}, requiresConfirmation=${remote.pushPlan.requiresConfirmation}, confirmed=${remote.pushPlan.confirmed}, status ${remote.pushPlan.status}, executionAllowed=false. ${remote.pushPlan.note}`);
  }
  if (interruptedPush !== null) {
    findings.push(`Interrupted push to remote "${interruptedPush.remote}", branch "${interruptedPush.branch}", local head ${interruptedPush.localHead}: remote before ${interruptedPush.remoteRefBefore ?? "missing"} after ${interruptedPush.remoteRefAfter ?? "missing"}, remoteStatus=${interruptedPush.remoteStatus}, lockFilePresent=${interruptedPush.lockFilePresent}; outcome ${interruptedPush.outcome}, recommendation ${interruptedPush.recommendation}, retryOffered=${interruptedPush.retryOffered}. Retry plan: requiresConfirmation=true, confirmed=false, executionAllowed=false. ${interruptedPush.retryPlan.note}`);
    for (const issue of interruptedPush.issues) findings.push(`Interrupted push issue: ${issue}`);
  } else {
    findings.push("No interrupted push recorded; push recovery reconciliation was not evaluated.");
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only plan: no git command, credential helper, network fetch, push, worktree add/remove, merge write, large-file migration or lock cleanup ran; remote writes require explicit confirmation and nothing is executed or written (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1,
    repository: {
      root, currentBranch, head, unsavedTabs, activeRuns, existingWorktrees,
    },
    branchChangeGuard, worktreePlans, mergeFiles, mergeSummary, largeFiles, largeFileSummary,
    remotes: remoteReports, interruptedPush, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `Repository root must be an absolute POSIX path; currentBranch and head are non-empty. Remotes (1-50) are unique names with URLs; URLs are classified as http (https?://), ssh (ssh:// or scp-like user@host:path), local (file:// or absolute path) or other. HTTP(S) URLs with userinfo (any) and any scheme URL whose userinfo contains ":" or whose query carries token/access_token/password/passwd/key/secret/auth= are flagged inlineCredentials; output URLs redact secret userinfo to <credentials>@ and token query values to ***. Credential acceptance requires no inline credentials, a configured non-"none" credentialHelper for http transports (ssh/local need no helper), and a recognized transport; other transports fail. lastSuccessfulFetch defaults from lastSuccessfulFetch.at, or from lastFetch.at when lastFetch.ok=true; if both absent it is null with a stale-refs note; a failed latest lastFetch adds a stale note. previewSummary cites incoming/outgoing counts and fetch note; incoming/outgoing commit arrays are reported verbatim. Every fetchPlan is not executed and requiresCredentialHelper=true only for http; pushPlan requiresConfirmation only when outgoingCount>0, is confirmed only by a remoteWriteConfirmations entry with confirmed=true for that remote, and its status is nothing-to-push, awaiting-confirmation or confirmed-not-executed (executionAllowed=false always). The branch change guard blocks switching when any unsaved tab or active run exists, when targetBranch is checked out in a non-root existing worktree, or when the current root worktree is locked; force cannot bypass (forceCannotBypass=true); same target as currentBranch is already-on-branch (not allowed, no switch needed); if requested and unblocked status is allowed. Worktree request paths/branches must not duplicate existing worktrees, the main root, earlier requests or currentBranch (createBranch cannot re-create currentBranch); commandPreview is git -C '<root>' worktree add [-b '<branch>'] '<path>' ['<startPoint>'] for createBranch (startPoint only allowed with createBranch) else git -C '<root>' worktree add '<path>' '<branch>'; requiresConfirmation=true, confirmed=false, executionAllowed=false. Three-way merges compare LCS-based line hunks base->ours and base->theirs (product > 1,000,000 collapses to whole-file replacement); overlapping hunks group into clusters (non-empty interval overlap or any boundary/insertion overlap), equal results or one-sided changes auto-merge, otherwise conflict blocks are emitted with <<<<<<< ours / ======= / >>>>>>> theirs markers and conflictCount recorded; binary files always report binary-conflict with mergedText=null and manual resolution. Large-file checks use thresholdBytes (default 5000000): regular-blob above threshold is large-blob-not-lfs with issue, otherwise ok; lfs-pointer requires pointerOid, pointerDeclaredSize equal to sizeBytes when supplied, and lfsObjectUploaded=true, else lfs-issue, else lfs-ok. interruptedPush must name a configured remote; when remoteStatus != reachable outcome indeterminate (reconcile first); when reachable and remoteRefAfter == localHead outcome applied (no retry); when reachable and after == before outcome not-applied with retryOffered=true unless lockFilePresent, which adds a stale-lock issue and switches recommendation to inspect-stale-lock and retryOffered=false; any other reachable refs outcome remote-diverged (fetch/review); stale lock issue always adds blocker; retryPlan offered=retryOffered and always requiresConfirmation=true, confirmed=false, executionAllowed=false. Blockers collect blocked branch change, worktree/merge/large-file/credential/interruption issues. status is blocked when blockers exist, else awaiting-confirmation when any push awaits confirmation or an interrupted push offers a retry, else ready. Nothing is executed or written.`,
    assumptions: [
      "Repository root/currentBranch/head, unsaved tabs, active runs, existing worktrees, branch-change request, remote definitions (URL/credential helper/fetch history/incoming/outgoing commits), remote-write confirmations, worktree requests, merge input texts, large-file/LFS records and interrupted-push observations are explicit caller-supplied snapshots; the tool runs no git executable, reads no .git state, contacts no remote or credential helper, writes no files, adds/removes no worktrees, performs no merge and uploads nothing.",
      "Credential helpers are represented only by an optional configured helper name; no helper is invoked, no credential is stored, read, prompted or emitted. URLs are sanitized in output by replacing secret userinfo with <credentials>@ and token query values with ***; callers are expected to pass real configured URLs (secret-free) and the planner cannot detect all secret formats.",
      "Fetch history and incoming/outgoing commit lists are declared; no remote-tracking refs, reflogs, network connectivity or commit graph are inspected, and previews are plain lists of supplied hash/subject pairs rather than a computed reachability difference.",
      "Remote-write confirmation is a boolean per remote among the configured remotes; confirmation suppresses awaiting-confirmation only for that remote's pushPlan while executionAllowed remains false and no push happens. Fetch plans never execute and do not treat confirmation as required in this model.",
      "Branch-change guards rely on the declared unsaved tabs, active runs, existing worktrees and locked flags; Git's actual checkout cleanliness, stash state, submodule state and worktree lock files are not inspected. forceRequested is reported but forceCannotBypass is always true in this guard.",
      "Three-way merge is line-based LCS over supplied texts with conflict markers and manual resolution reporting; it does not use a Git merge driver, rename detection, index stages, word-level diff, CRLF normalization or semantic conflict detection beyond identical-line comparison. Binary inputs require manual resolution and never produce automatic merged bytes.",
      "Large-file checks compare declared sizeBytes and storage against the threshold; no file size, blob hashing, .gitattributes rules, LFS pointer format or remote LFS object storage is independently verified beyond pointerOid/pointerDeclaredSize/lfsObjectUploaded declarations.",
      "Interrupted push recovery compares declared local head and remote refs before/after with a declared remote status; it does not run ls-remote/fetch, inspect remote reflogs or local lock files, and stale lock detection is only the supplied lockFilePresent flag. Retry is offered only for a reachable remote whose ref is unchanged and no lock is reported, and still requires fresh explicit confirmation.",
    ],
    exclusions: [
      "No Git command execution, network fetch or push, credential helper invocation, SSH/HTTPS auth, reflog/fetch-head inspection, remote ref query, worktree add/remove/prune, stash, branch switch, merge tool launch, index update or lock file deletion occurs.",
      "No secret scanning beyond the explicit URL userinfo/token-query sanitization heuristic; credentials in remote names, commit messages or arbitrary text are not scrubbed and no secret vault/helper configuration is read.",
      "No merge of multi-file trees, file renames, submodules, LFS filters, smudge/clean processing or binary diffing is modeled; mergeRequests operate on independent supplied texts with fixed ours/theirs markers.",
      "No LFS setup/migration, .gitattributes editing, pointer upload or remote LFS verification occurs; largeFileChecks are advisory per declared storage and size.",
      "No actual push retry, fetch after interruption, stale lock removal or branch-change confirmation happens; all plans and command previews are advisory with executed/applied/executionAllowed false.",
    ],
  };
}

const commitSchema = {
  type: "object", additionalProperties: false, required: ["hash", "subject"],
  properties: { hash: { type: "string", minLength: 1 }, subject: { type: "string", minLength: 1 } },
};

export function gitWorktreesTool(): AppTool {
  return {
    name: "app__plan_git_worktrees",
    description:
      "Read-only Git remotes/worktrees planner over explicit records. Checks system credential-helper use without echoing embedded URL credentials, shows last successful fetch and incoming/outgoing commit previews, guards branch changes against unsaved tabs, active runs and worktree occupancy, previews worktree additions, runs a line-based three-way merge with conflict/binary reports, checks large-file/LFS storage and reconciles an interrupted push before offering a reviewed retry. Remote writes require explicit confirmation; never runs Git, fetches, pushes, switches branches, merges, uploads or writes files.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["repository", "remotes"],
      properties: {
        repository: {
          type: "object", additionalProperties: false, required: ["root", "currentBranch", "head"],
          properties: {
            root: { type: "string", minLength: 1 }, currentBranch: { type: "string", minLength: 1 }, head: { type: "string", minLength: 1 },
            unsavedTabs: {
              type: "array", maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["id", "path"],
                properties: { id: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 }, reason: { type: "string", minLength: 1 } },
              },
            },
            activeRuns: {
              type: "array", maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["id"],
                properties: { id: { type: "string", minLength: 1 }, kind: { type: "string", minLength: 1 } },
              },
            },
            existingWorktrees: {
              type: "array", maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["path", "branch"],
                properties: {
                  path: { type: "string", minLength: 1 }, branch: { type: "string", minLength: 1 },
                  head: { type: "string", minLength: 1 }, locked: { type: "boolean" }, prunable: { type: "boolean" },
                },
              },
            },
            branchChange: {
              type: "object", additionalProperties: false, required: ["targetBranch"],
              properties: { targetBranch: { type: "string", minLength: 1 }, force: { type: "boolean" } },
            },
          },
        },
        remotes: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["name", "url"],
            properties: {
              name: { type: "string", minLength: 1 }, url: { type: "string", minLength: 1 },
              credentialHelper: { type: ["string", "null"], minLength: 1 },
              lastFetch: {
                type: ["object", "null"], additionalProperties: false, required: ["at", "ok"],
                properties: { at: { type: "string", minLength: 1 }, ok: { type: "boolean" } },
              },
              lastSuccessfulFetch: {
                type: ["object", "null"], additionalProperties: false, required: ["at"],
                properties: { at: { type: "string", minLength: 1 } },
              },
              incoming: { type: "array", maxItems: 2000, items: commitSchema },
              outgoing: { type: "array", maxItems: 2000, items: commitSchema },
            },
          },
        },
        remoteWriteConfirmations: {
          type: "array", maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["remote", "confirmed"],
            properties: { remote: { type: "string", minLength: 1 }, confirmed: { type: "boolean" } },
          },
        },
        worktreeRequests: {
          type: "array", maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["path", "branch"],
            properties: {
              id: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 }, branch: { type: "string", minLength: 1 },
              createBranch: { type: "boolean" }, startPoint: { type: "string", minLength: 1 },
            },
          },
        },
        mergeRequests: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["path", "baseText", "oursText", "theirsText"],
            properties: {
              id: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 },
              baseText: { type: "string" }, oursText: { type: "string" }, theirsText: { type: "string" }, binary: { type: "boolean" },
            },
          },
        },
        largeFileThresholdBytes: { type: "number", minimum: 0 },
        largeFileChecks: {
          type: "array", maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["path", "sizeBytes", "storage"],
            properties: {
              path: { type: "string", minLength: 1 }, sizeBytes: { type: "number", minimum: 0 },
              storage: { type: "string", enum: ["regular-blob", "lfs-pointer"] },
              pointerOid: { type: "string", minLength: 1 }, pointerDeclaredSize: { type: "number", minimum: 0 },
              lfsObjectUploaded: { type: "boolean" },
            },
          },
        },
        interruptedPush: {
          type: "object", additionalProperties: false, required: ["remote", "branch", "localHead", "remoteStatus"],
          properties: {
            remote: { type: "string", minLength: 1 }, branch: { type: "string", minLength: 1 },
            localHead: { type: "string", minLength: 1 },
            remoteRefBefore: { type: ["string", "null"], minLength: 1 },
            remoteRefAfter: { type: ["string", "null"], minLength: 1 },
            remoteStatus: { type: "string", enum: ["reachable", "unreachable", "unknown"] },
            lockFilePresent: { type: "boolean" },
          },
        },
      },
    },
    invoke: async (args) => evaluateGitWorktrees(args as unknown as GitWorktreeOptions),
  };
}
