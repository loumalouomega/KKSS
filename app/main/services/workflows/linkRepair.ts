/**
 * Cross-project Obsidian link repair planner over explicit vault inventories
 * (pure, Electron-free; no filesystem reads/writes, no watchers, no apply).
 *
 * Rewrites wiki links/embeds, Markdown links/images and preserves aliases,
 * heading/block anchors and fenced/inline code when notes, directories or
 * attachments move. Resolves ambiguous duplicate filenames and reports
 * unresolved links without rewriting them; produces per-file hunks and
 * requires explicit per-file review. Nothing is written.
 */
import type { AppTool } from "../chat/appTools";

export type RefactorLinkMoveKind = "note-move" | "directory-move" | "attachment-rename";
export interface LinkMoveInput { kind: RefactorLinkMoveKind; from: string; to: string; }
export interface VaultNoteInput {
  path: string;
  aliases?: string[];
  headings?: string[];
  blocks?: string[];
}
export interface VaultAttachmentInput { path: string; }
export interface VaultInput {
  root?: string;
  notes: VaultNoteInput[];
  attachments?: VaultAttachmentInput[];
}
export interface LinkRepairFileInput {
  path: string;
  project: string;
  revision: string;
  text: string;
}
export interface LinkRepairOptions {
  projects: Array<{ id: string; label?: string }>;
  vault: VaultInput;
  moves: LinkMoveInput[];
  files: LinkRepairFileInput[];
  reviews?: Array<{ path: string; decision: "accept" | "reject" }>;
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
const MOVE_KINDS: RefactorLinkMoveKind[] = ["note-move", "directory-move", "attachment-rename"];

function normalizePath(value: unknown, path: string, allowRoot = false): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${path} must be a non-empty relative path.`);
  const raw = value.trim();
  if (raw.startsWith("/") || raw.includes("\\") || /^[A-Za-z]:/.test(raw)) throw new Error(`${path} must be a relative POSIX path without backslashes, drive letters or a leading slash.`);
  const parts = raw.split("/");
  if (parts.some(part => part === "" || part === "." || part === "..")) throw new Error(`${path} must be a normalized relative path without empty, "." or ".." segments.`);
  return parts.join("/");
}
function normalizeJoin(base: string, relative: string): string | null {
  const stack = base === "" ? [] : base.split("/");
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (stack.length === 0) return null;
      stack.pop();
    } else stack.push(part);
  }
  return stack.join("/");
}
function dirname(path: string): string {
  const index = path.lastIndexOf("/");
  return index < 0 ? "" : path.slice(0, index);
}
function basename(path: string): string {
  const index = path.lastIndexOf("/");
  return index < 0 ? path : path.slice(index + 1);
}
function basenameNoMd(path: string): string {
  const base = basename(path);
  return base.endsWith(".md") ? base.slice(0, -3) : base;
}
function relativePath(fromDir: string, toPath: string): string {
  const from = fromDir === "" ? [] : fromDir.split("/");
  const to = toPath.split("/");
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  const up = from.slice(common).map(() => "..");
  return [...up, ...to.slice(common)].join("/");
}
function vaultRelative(path: string, vaultRoot: string): string {
  if (vaultRoot === "") return path;
  const prefix = vaultRoot + "/";
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}
function inlineCodeRanges(line: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let index = 0;
  while (index < line.length) {
    if (line[index] !== "`") { index++; continue; }
    let run = 0;
    while (line[index + run] === "`") run++;
    const start = index;
    index += run;
    let found = -1;
    let scan = index;
    while (scan < line.length) {
      if (line[scan] === "`") {
        let closeRun = 0;
        while (line[scan + closeRun] === "`") closeRun++;
        if (closeRun === run) { found = scan; break; }
        scan += closeRun;
      } else scan++;
    }
    if (found >= 0) {
      const end = found + run;
      ranges.push([start, end]);
      index = end;
    }
  }
  return ranges;
}
function inRanges(start: number, end: number, ranges: Array<[number, number]>): boolean {
  return ranges.some(([from, to]) => start < to && end > from);
}

interface InventoryEntry {
  kind: "note" | "attachment";
  path: string;
  oldPath: string;
  basename: string;
  basenameNoMd: string;
  oldBasename: string;
  oldBasenameNoMd: string;
  aliases: string[];
  headings: string[];
  blocks: string[];
}
interface InternalMove { kind: RefactorLinkMoveKind; from: string; to: string; }
interface InternalFile { path: string; project: string; revision: string; text: string; }
interface InternalNote { path: string; aliases: string[]; headings: string[]; blocks: string[]; headingsProvided: boolean; blocksProvided: boolean; }
interface InternalAttachment { path: string; }

function parseStringList(value: unknown, path: string, maxItems = 500): { list: string[]; provided: boolean } {
  if (value === undefined) return { list: [], provided: false };
  if (!Array.isArray(value) || value.length > maxItems) throw new Error(`${path} must be an array of up to ${maxItems} strings.`);
  const list: string[] = [];
  for (let index = 0; index < value.length; index++) {
    list.push(nonEmpty(value[index], `${path}[${index}]`, 500));
  }
  return { list, provided: true };
}

export interface LinkRepairLinkReport {
  line: number;
  column: number;
  kind: "wiki" | "embed-wiki" | "markdown" | "image-markdown";
  raw: string;
  target: string;
  anchor: string | null;
  status: "ok" | "repair" | "unresolved" | "ambiguous";
  resolution: "current" | "moved" | "ambiguous" | "missing" | "self";
  oldTargetPath: string | null;
  newTargetPath: string | null;
  newTarget: string | null;
  newRaw: string | null;
  candidates: string[];
  reason: string | null;
}
export interface LinkRepairHunk {
  index: number;
  line: number;
  column: number;
  kind: LinkRepairLinkReport["kind"];
  oldRaw: string;
  newRaw: string;
  preview: string;
}
export interface LinkRepairFileReport {
  path: string;
  project: string;
  revision: string;
  status: "ready" | "blocked" | "unchanged";
  links: LinkRepairLinkReport[];
  hunks: LinkRepairHunk[];
  originalDigest: string;
  proposedDigest: string | null;
  proposedText: string | null;
  reviewDecision: "accept" | "reject" | null;
  counts: {
    ok: number;
    repair: number;
    unresolved: number;
    ambiguous: number;
    preservedCodeLinks: number;
    ignoredExternalLinks: number;
  };
}
export interface LinkRepairReport {
  version: 1;
  vault: {
    root: string;
    noteCount: number;
    attachmentCount: number;
    notePaths: string[];
    attachmentPaths: string[];
    moves: Array<{ kind: RefactorLinkMoveKind; from: string; to: string; oldPath: string; newPath: string }>;
  };
  files: LinkRepairFileReport[];
  projectSummaries: Array<{
    project: string;
    label: string | null;
    fileCount: number;
    affectedFiles: string[];
    linkCount: number;
    okCount: number;
    repairCount: number;
    unresolvedCount: number;
    ambiguousCount: number;
    preservedCodeLinks: number;
    ignoredExternalLinks: number;
  }>;
  affectedPaths: string[];
  status: "ready" | "clean" | "blocked";
  summary: {
    fileCount: number;
    affectedFileCount: number;
    linkCount: number;
    okCount: number;
    repairCount: number;
    unresolvedCount: number;
    ambiguousCount: number;
    preservedCodeLinks: number;
    ignoredExternalLinks: number;
    hunkCount: number;
  };
  blockers: string[];
  review: {
    required: true;
    complete: boolean;
    entries: Array<{ path: string; decision: "accept" | "reject" | null }>;
    acceptedPaths: string[];
    rejectedPaths: string[];
    pendingPaths: string[];
  };
  readyToApply: boolean;
  readyToApplyReason: string | null;
  requiresReview: true;
  applied: false;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

function sha256Hex(text: string): string {
  // Keep this module dependency-free besides AppTool: use a compact deterministic digest via Web Crypto is async,
  // so use a synchronous FNV-1a 64-bit representation split into two 32-bit halves for display digests.
  // (Content equality here is only a reporting fingerprint; edits are computed from text directly.)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (code + i) & 0xffff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

export function evaluateLinkRepair(options: LinkRepairOptions): LinkRepairReport {
  if (!isObject(options)) throw new Error("Link repair arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;

  if (!Array.isArray(opts.projects) || opts.projects.length < 1 || opts.projects.length > 50) throw new Error("projects must be an array of 1 to 50 entries.");
  const projects: Array<{ id: string; label: string | null }> = [];
  const projectIds = new Set<string>();
  for (let index = 0; index < opts.projects.length; index++) {
    const raw = opts.projects[index];
    const path = `projects[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (projectIds.has(id)) throw new Error(`Duplicate project id "${id}".`);
    projectIds.add(id);
    projects.push({ id, label: optionalString(raw.label, `${path}.label`, 300) });
  }

  if (!isObject(opts.vault)) throw new Error("vault must be an object.");
  const vaultRaw = opts.vault;
  const vaultRoot = vaultRaw.root === undefined ? "" : normalizePath(vaultRaw.root, "vault.root");
  if (!Array.isArray(vaultRaw.notes) || vaultRaw.notes.length < 1 || vaultRaw.notes.length > 2000) throw new Error("vault.notes must be an array of 1 to 2000 notes.");
  const notes: InternalNote[] = [];
  const notePaths = new Set<string>();
  for (let index = 0; index < vaultRaw.notes.length; index++) {
    const raw = vaultRaw.notes[index];
    const path = `vault.notes[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const notePath = normalizePath(raw.path, `${path}.path`);
    if (!notePath.endsWith(".md")) throw new Error(`${path}.path must end with .md.`);
    if (vaultRoot !== "" && !notePath.startsWith(vaultRoot + "/")) throw new Error(`${path}.path must live under vault.root "${vaultRoot}/".`);
    if (notePaths.has(notePath)) throw new Error(`Duplicate vault note path "${notePath}".`);
    notePaths.add(notePath);
    const aliases = parseStringList(raw.aliases, `${path}.aliases`).list;
    const headings = parseStringList(raw.headings, `${path}.headings`);
    const blocks = parseStringList(raw.blocks, `${path}.blocks`);
    notes.push({
      path: notePath, aliases, headings: headings.list, blocks: blocks.list,
      headingsProvided: headings.provided, blocksProvided: blocks.provided,
    });
  }
  const attachments: InternalAttachment[] = [];
  const attachmentPaths = new Set<string>();
  if (vaultRaw.attachments !== undefined) {
    if (!Array.isArray(vaultRaw.attachments) || vaultRaw.attachments.length > 2000) throw new Error("vault.attachments must be an array of up to 2000 entries.");
    for (let index = 0; index < vaultRaw.attachments.length; index++) {
      const raw = vaultRaw.attachments[index];
      const path = `vault.attachments[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const attachmentPath = normalizePath(raw.path, `${path}.path`);
      if (attachmentPath.endsWith(".md")) throw new Error(`${path}.path must not be a .md note; add it to vault.notes instead.`);
      if (vaultRoot !== "" && !attachmentPath.startsWith(vaultRoot + "/")) throw new Error(`${path}.path must live under vault.root "${vaultRoot}/".`);
      if (notePaths.has(attachmentPath) || attachmentPaths.has(attachmentPath)) throw new Error(`Duplicate vault attachment path "${attachmentPath}".`);
      attachmentPaths.add(attachmentPath);
      attachments.push({ path: attachmentPath });
    }
  }

  if (!Array.isArray(opts.moves) || opts.moves.length > 200) throw new Error("moves must be an array of up to 200 entries.");
  const moves: InternalMove[] = [];
  const moveFroms = new Set<string>();
  for (let index = 0; index < opts.moves.length; index++) {
    const raw = opts.moves[index];
    const path = `moves[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!MOVE_KINDS.includes(raw.kind as RefactorLinkMoveKind)) throw new Error(`${path}.kind must be note-move, directory-move or attachment-rename.`);
    const kind = raw.kind as RefactorLinkMoveKind;
    const from = normalizePath(raw.from, `${path}.from`);
    const to = normalizePath(raw.to, `${path}.to`);
    if (from === to) throw new Error(`${path}.from and ${path}.to must differ.`);
    if (moveFroms.has(from)) throw new Error(`Duplicate move source "${from}".`);
    moveFroms.add(from);
    if (vaultRoot !== "" && kind !== "directory-move") {
      if (!from.startsWith(vaultRoot + "/")) throw new Error(`${path}.from must live under vault.root "${vaultRoot}/".`);
      if (!to.startsWith(vaultRoot + "/")) throw new Error(`${path}.to must live under vault.root "${vaultRoot}/".`);
    }
    if (kind === "note-move") {
      if (!to.endsWith(".md") || !notePaths.has(to)) throw new Error(`${path}.to must name an existing current vault note.`);
      if (notePaths.has(from) || attachmentPaths.has(from)) throw new Error(`${path}.from "${from}" still exists in the current vault inventory.`);
      if (!from.endsWith(".md")) throw new Error(`${path}.from must end with .md for a note-move.`);
    } else if (kind === "attachment-rename") {
      if (!attachmentPaths.has(to)) throw new Error(`${path}.to must name an existing current vault attachment.`);
      if (notePaths.has(from) || attachmentPaths.has(from)) throw new Error(`${path}.from "${from}" still exists in the current vault inventory.`);
    } else {
      const prefix = to + "/";
      const hasMoved = notes.some(note => note.path.startsWith(prefix)) || attachments.some(attachment => attachment.path.startsWith(prefix));
      if (!hasMoved) throw new Error(`${path}.to directory must contain at least one current vault note or attachment.`);
    }
    moves.push({ kind, from, to });
  }

  if (!Array.isArray(opts.files) || opts.files.length < 1 || opts.files.length > 2000) throw new Error("files must be an array of 1 to 2000 entries.");
  const files: InternalFile[] = [];
  const fileByPath = new Map<string, InternalFile>();
  for (let index = 0; index < opts.files.length; index++) {
    const raw = opts.files[index];
    const path = `files[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const filePath = normalizePath(raw.path, `${path}.path`);
    if (fileByPath.has(filePath)) throw new Error(`Duplicate file path "${filePath}".`);
    const project = nonEmpty(raw.project, `${path}.project`, 200);
    if (!projectIds.has(project)) throw new Error(`${path}.project references unknown project "${project}".`);
    const revision = nonEmpty(raw.revision, `${path}.revision`, 200);
    if (typeof raw.text !== "string") throw new Error(`${path}.text must be a string.`);
    if (raw.text.length > 2_000_000) throw new Error(`${path}.text is limited to 2000000 characters.`);
    const file = { path: filePath, project, revision, text: raw.text };
    files.push(file);
    fileByPath.set(filePath, file);
  }

  // Build current and old inventories.
  const oldPathOf = (currentPath: string): string => {
    let result = currentPath;
    for (let index = moves.length - 1; index >= 0; index--) {
      const move = moves[index];
      if (move.kind === "directory-move") {
        if (result === move.to) result = move.from;
        else if (result.startsWith(move.to + "/")) result = move.from + result.slice(move.to.length);
      } else if (result === move.to) result = move.from;
    }
    return result;
  };
  const entries: InventoryEntry[] = [];
  for (const note of notes) {
    const oldPath = oldPathOf(note.path);
    entries.push({
      kind: "note", path: note.path, oldPath,
      basename: basename(note.path), basenameNoMd: basenameNoMd(note.path),
      oldBasename: basename(oldPath), oldBasenameNoMd: basenameNoMd(oldPath),
      aliases: note.aliases, headings: note.headings, blocks: note.blocks,
    });
  }
  for (const attachment of attachments) {
    const oldPath = oldPathOf(attachment.path);
    entries.push({
      kind: "attachment", path: attachment.path, oldPath,
      basename: basename(attachment.path), basenameNoMd: basename(attachment.path),
      oldBasename: basename(oldPath), oldBasenameNoMd: basename(oldPath),
      aliases: [], headings: [], blocks: [],
    });
  }
  const entryByCurrentPath = new Map(entries.map(entry => [entry.path, entry]));
  const entryByOldPath = new Map(entries.map(entry => [entry.oldPath, entry]));

  interface WikiResolution { count: number; current: InventoryEntry[]; old: InventoryEntry[]; }
  const resolveWiki = (target: string): WikiResolution => {
    const current: InventoryEntry[] = [];
    const old: InventoryEntry[] = [];
    if (target.includes("/")) {
      const candidate = normalizeJoin(vaultRoot, target);
      if (candidate !== null) {
        const withMd = target.endsWith(".md") ? [candidate] : [candidate, candidate + ".md"];
        for (const entry of entries) {
          if (withMd.includes(entry.path)) current.push(entry);
          if (withMd.includes(entry.oldPath)) old.push(entry);
        }
      }
    } else {
      for (const entry of entries) {
        const matchCurrent = entry.kind === "note"
          ? (target.endsWith(".md") ? entry.basename === target : entry.basenameNoMd === target)
          : entry.basename === target;
        if (matchCurrent) current.push(entry);
        const matchOld = entry.kind === "note"
          ? (target.endsWith(".md") ? entry.oldBasename === target : entry.oldBasenameNoMd === target)
          : entry.oldBasename === target;
        if (matchOld) old.push(entry);
      }
    }
    return { count: current.length + old.length, current, old };
  };
  const unique = (list: InventoryEntry[]): InventoryEntry | null => {
    const paths = new Set(list.map(entry => entry.path));
    return paths.size === 1 ? list[0] : null;
  };
  const resolveMarkdown = (sourcePath: string, rawPath: string): { current: InventoryEntry | null; old: InventoryEntry | null; candidate: string | null; currentCandidates: InventoryEntry[]; oldCandidates: InventoryEntry[] } => {
    const candidate = normalizeJoin(dirname(sourcePath), rawPath);
    if (candidate === null) return { current: null, old: null, candidate: null, currentCandidates: [], oldCandidates: [] };
    const currentEntry = entryByCurrentPath.get(candidate) ?? null;
    const oldEntry = entryByOldPath.get(candidate) ?? null;
    return {
      current: currentEntry, old: oldEntry, candidate,
      currentCandidates: currentEntry ? [currentEntry] : [],
      oldCandidates: oldEntry ? [oldEntry] : [],
    };
  };

  // Reviews (validation after affectedPaths known; decisions map parsed early).
  const reviewDecisions = new Map<string, "accept" | "reject">();
  if (opts.reviews !== undefined) {
    if (!Array.isArray(opts.reviews) || opts.reviews.length > 500) throw new Error("reviews must be an array of up to 500 entries.");
    for (let index = 0; index < opts.reviews.length; index++) {
      const raw = opts.reviews[index];
      const path = `reviews[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const filePath = normalizePath(raw.path, `${path}.path`);
      if (!fileByPath.has(filePath)) throw new Error(`${path}.path references unknown file "${filePath}".`);
      if (reviewDecisions.has(filePath)) throw new Error(`Duplicate review decision for "${filePath}".`);
      if (raw.decision !== "accept" && raw.decision !== "reject") throw new Error(`${path}.decision must be accept or reject.`);
      reviewDecisions.set(filePath, raw.decision as "accept" | "reject");
    }
  }

  const wikiRegex = /!?\[\[([^\[\]\n]+)\]\]/g;
  const mdLinkRegex = /(!?)\[([^\]\n]*)\]\(((?:<[^>\n]+>|[^)\s]+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?)\)/g;
  const internalWait = true; // placeholder to keep structure explicit

  interface RawRepair { line: number; column: number; startOffset: number; endOffset: number; oldRaw: string; newRaw: string; kind: LinkRepairLinkReport["kind"]; }
  const fileReports: LinkRepairFileReport[] = [];
  const affectedPaths: string[] = [];
  const blockers: string[] = [];
  const reviewValidationErrors: string[] = [];

  for (const file of files) {
    const sourceDir = dirname(file.path);
    const lines = file.text.split("\n");
    let lineOffset = 0;
    let fence: { char: string; length: number } | null = null;
    const links: LinkRepairLinkReport[] = [];
    const repairs: RawRepair[] = [];
    let preservedCodeLinks = 0;
    let ignoredExternalLinks = 0;
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];
      const lineStart = lineOffset;
      lineOffset += line.length + 1;
      const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
      const countLinkLike = (text: string): number => {
        let count = 0;
        wikiRegex.lastIndex = 0;
        while (wikiRegex.exec(text)) count++;
        mdLinkRegex.lastIndex = 0;
        while (mdLinkRegex.exec(text)) count++;
        return count;
      };
      if (fence !== null) {
        preservedCodeLinks += countLinkLike(line);
        if (fenceMatch && fenceMatch[1][0] === fence.char && fenceMatch[1].length >= fence.length) fence = null;
        continue;
      }
      if (fenceMatch) {
        fence = { char: fenceMatch[1][0], length: fenceMatch[1].length };
        preservedCodeLinks += countLinkLike(line);
        continue;
      }
      const codeRanges = inlineCodeRanges(line);

      interface Match { start: number; end: number; raw: string; kind: LinkRepairLinkReport["kind"]; target: string; anchor: string | null; newRaw: string | null; link: LinkRepairLinkReport; }
      const matches: Match[] = [];
      const resolveWikiLink = (raw: string, start: number, end: number, lineNumber: number, column: number, lineStartOffset: number): void => {
        if (inRanges(start, end, codeRanges)) { preservedCodeLinks++; return; }
        const content = raw.slice(raw.startsWith("!") ? 3 : 2, -2);
        const pipe = content.indexOf("|");
        const targetAnchor = pipe === -1 ? content : content.slice(0, pipe);
        const aliasPart = pipe === -1 ? "" : content.slice(pipe);
        const hash = targetAnchor.indexOf("#");
        const rawTarget = hash === -1 ? targetAnchor : targetAnchor.slice(0, hash);
        const anchor = hash === -1 ? null : targetAnchor.slice(hash);
        const target = rawTarget.trim();
        const kind: LinkRepairLinkReport["kind"] = raw.startsWith("![[") ? "embed-wiki" : "wiki";
        if (target === "") {
          const link: LinkRepairLinkReport = {
            line: lineNumber, column, kind, raw, target, anchor, status: "ok", resolution: "self",
            oldTargetPath: null, newTargetPath: null, newTarget: null, newRaw: null, candidates: [],
            reason: "Same-page anchor link has no file target.",
          };
          links.push(link);
          return;
        }
        const resolution = resolveWiki(target);
        const uniqueCurrent = unique(resolution.current);
        if (resolution.current.length === 1 && uniqueCurrent !== null) {
          links.push({
            line: lineNumber, column, kind, raw, target, anchor, status: "ok", resolution: "current",
            oldTargetPath: null, newTargetPath: uniqueCurrent.path, newTarget: null, newRaw: null, candidates: [],
            reason: null,
          });
          return;
        }
        if (resolution.current.length > 1) {
          const candidates = resolution.current.map(entry => entry.path).sort();
          links.push({
            line: lineNumber, column, kind, raw, target, anchor, status: "ambiguous", resolution: "ambiguous",
            oldTargetPath: null, newTargetPath: null, newTarget: null, newRaw: null, candidates,
            reason: `Wiki target "${target}" matches multiple current vault entries: ${candidates.join(", ")}.`,
          });
          return;
        }
        const uniqueOld = unique(resolution.old);
        if (resolution.old.length === 1 && uniqueOld !== null) {
          let newTarget: string;
          const pathQualified = target.includes("/");
          const hadMd = target.endsWith(".md");
          const leadingDotSlash = pathQualified && target.startsWith("./");
          if (uniqueOld.kind === "note") {
            if (pathQualified) {
              let rel = vaultRelative(uniqueOld.path, vaultRoot);
              rel = hadMd ? rel : rel.replace(/\.md$/, "");
              newTarget = (leadingDotSlash ? "./" : "") + rel;
            } else {
              const base = uniqueOld.basenameNoMd;
              newTarget = hadMd ? base + ".md" : base;
            }
          } else if (pathQualified) {
            let rel = vaultRelative(uniqueOld.path, vaultRoot);
            newTarget = (leadingDotSlash ? "./" : "") + rel;
          } else {
            newTarget = uniqueOld.basename;
          }
          const bracketPrefix = raw.startsWith("![[") ? "![[" : "[[";
          const newRaw = `${bracketPrefix}${newTarget}${anchor ?? ""}${aliasPart}]]`;
          if (newRaw !== raw) {
            repairs.push({ line: lineNumber, column, startOffset: lineStartOffset + start, endOffset: lineStartOffset + end, oldRaw: raw, newRaw, kind });
            links.push({
              line: lineNumber, column, kind, raw, target, anchor, status: "repair", resolution: "moved",
              oldTargetPath: uniqueOld.oldPath, newTargetPath: uniqueOld.path, newTarget, newRaw, candidates: [], reason: null,
            });
          } else {
            links.push({
              line: lineNumber, column, kind, raw, target, anchor, status: "ok", resolution: "current",
              oldTargetPath: null, newTargetPath: uniqueOld.path, newTarget: null, newRaw: null, candidates: [], reason: null,
            });
          }
          return;
        }
        if (resolution.old.length > 1) {
          const candidates = resolution.old.map(entry => entry.oldPath).sort();
          links.push({
            line: lineNumber, column, kind, raw, target, anchor, status: "ambiguous", resolution: "ambiguous",
            oldTargetPath: null, newTargetPath: null, newTarget: null, newRaw: null, candidates,
            reason: `Wiki target "${target}" matches multiple pre-move vault entries: ${candidates.join(", ")}.`,
          });
          return;
        }
        links.push({
          line: lineNumber, column, kind, raw, target, anchor, status: "unresolved", resolution: "missing",
          oldTargetPath: null, newTargetPath: null, newTarget: null, newRaw: null, candidates: [],
          reason: `Wiki target "${target}" matches no current or pre-move vault entry.`,
        });
      };

      wikiRegex.lastIndex = 0;
      let wikiMatch: RegExpExecArray | null;
      while ((wikiMatch = wikiRegex.exec(line)) !== null) {
        const start = wikiMatch.index;
        const end = start + wikiMatch[0].length;
        // Defer adding to links inside resolver; it pushes links itself.
        resolveWikiLink(wikiMatch[0], start, end, lineIndex + 1, start + 1, lineStart);
      }
      // Overlap ranges for wiki matches already handled.
      const wikiRanges: Array<[number, number]> = [];
      wikiRegex.lastIndex = 0;
      while ((wikiMatch = wikiRegex.exec(line)) !== null) wikiRanges.push([wikiMatch.index, wikiMatch.index + wikiMatch[0].length]);

      mdLinkRegex.lastIndex = 0;
      let mdMatch: RegExpExecArray | null;
      while ((mdMatch = mdLinkRegex.exec(line)) !== null) {
        const start = mdMatch.index;
        const end = start + mdMatch[0].length;
        if (wikiRanges.some(([from, to]) => start < to && end > from)) continue;
        if (inRanges(start, end, codeRanges)) { preservedCodeLinks++; continue; }
        const raw = mdMatch[0];
        const bang = mdMatch[1];
        const label = mdMatch[2];
        const content = mdMatch[3];
        const kind: LinkRepairLinkReport["kind"] = bang === "!" ? "image-markdown" : "markdown";
        let targetToken: string;
        let suffixAfter: string;
        let bareTarget: string;
        let angle = false;
        if (content.startsWith("<")) {
          const close = content.indexOf(">");
          if (close < 0) continue;
          targetToken = content.slice(0, close + 1);
          suffixAfter = content.slice(close + 1);
          bareTarget = targetToken.slice(1, -1);
          angle = true;
        } else {
          const space = content.search(/\s/);
          targetToken = space === -1 ? content : content.slice(0, space);
          suffixAfter = space === -1 ? "" : content.slice(space);
          bareTarget = targetToken;
        }
        if (bareTarget === "") continue;
        if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(bareTarget) || bareTarget.startsWith("//")) { ignoredExternalLinks++; continue; }
        const hash = bareTarget.indexOf("#");
        const rawPath = hash === -1 ? bareTarget : bareTarget.slice(0, hash);
        const anchor = hash === -1 ? null : bareTarget.slice(hash);
        if (rawPath === "") {
          links.push({
            line: lineIndex + 1, column: start + 1, kind, raw, target: bareTarget, anchor, status: "ok", resolution: "self",
            oldTargetPath: null, newTargetPath: null, newTarget: null, newRaw: null, candidates: [],
            reason: "Same-page fragment link has no file target.",
          });
          continue;
        }
        const resolution = resolveMarkdown(file.path, rawPath);
        if (resolution.currentCandidates.length === 1 && resolution.current !== null) {
          links.push({
            line: lineIndex + 1, column: start + 1, kind, raw, target: rawPath, anchor, status: "ok", resolution: "current",
            oldTargetPath: null, newTargetPath: resolution.current.path, newTarget: null, newRaw: null, candidates: [], reason: null,
          });
          continue;
        }
        if (resolution.currentCandidates.length > 1) {
          const candidates = resolution.currentCandidates.map(entry => entry.path).sort();
          links.push({
            line: lineIndex + 1, column: start + 1, kind, raw, target: rawPath, anchor, status: "ambiguous", resolution: "ambiguous",
            oldTargetPath: null, newTargetPath: null, newTarget: null, newRaw: null, candidates,
            reason: `Markdown target "${rawPath}" resolves ambiguously: ${candidates.join(", ")}.`,
          });
          continue;
        }
        if (resolution.oldCandidates.length === 1 && resolution.old !== null) {
          const newRelative = relativePath(sourceDir, resolution.old.path);
          const keepDotSlash = rawPath.startsWith("./") && !newRelative.startsWith("../");
          const newPathText = (keepDotSlash ? "./" : "") + newRelative;
          const newBareTarget = newPathText + (anchor ?? "");
          const newContent = (angle ? `<${newBareTarget}>` : newBareTarget) + suffixAfter;
          const newRaw = `${bang}[${label}](${newContent})`;
          if (newRaw !== raw) {
            repairs.push({ line: lineIndex + 1, column: start + 1, startOffset: lineStart + start, endOffset: lineStart + end, oldRaw: raw, newRaw, kind });
            links.push({
              line: lineIndex + 1, column: start + 1, kind, raw, target: rawPath, anchor, status: "repair", resolution: "moved",
              oldTargetPath: resolution.old.oldPath, newTargetPath: resolution.old.path, newTarget: newBareTarget, newRaw, candidates: [], reason: null,
            });
          } else {
            links.push({
              line: lineIndex + 1, column: start + 1, kind, raw, target: rawPath, anchor, status: "ok", resolution: "current",
              oldTargetPath: null, newTargetPath: resolution.old.path, newTarget: null, newRaw: null, candidates: [], reason: null,
            });
          }
          continue;
        }
        if (resolution.oldCandidates.length > 1) {
          const candidates = resolution.oldCandidates.map(entry => entry.oldPath).sort();
          links.push({
            line: lineIndex + 1, column: start + 1, kind, raw, target: rawPath, anchor, status: "ambiguous", resolution: "ambiguous",
            oldTargetPath: null, newTargetPath: null, newTarget: null, newRaw: null, candidates,
            reason: `Markdown target "${rawPath}" matches multiple pre-move entries: ${candidates.join(", ")}.`,
          });
          continue;
        }
        links.push({
          line: lineIndex + 1, column: start + 1, kind, raw, target: rawPath, anchor, status: "unresolved", resolution: "missing",
          oldTargetPath: null, newTargetPath: null, newTarget: null, newRaw: null, candidates: [],
          reason: resolution.candidate === null
            ? `Markdown target "${rawPath}" escapes above the workspace root.`
            : `Markdown target "${rawPath}" resolves to "${resolution.candidate}", which matches no current or pre-move vault entry.`,
        });
      }
      void matches;
    }
    // Sort all links by line/column for deterministic report order.
    links.sort((a, b) => a.line - b.line || a.column - b.column);
    repairs.sort((a, b) => a.startOffset - b.startOffset);
    const counts = {
      ok: links.filter(link => link.status === "ok").length,
      repair: links.filter(link => link.status === "repair").length,
      unresolved: links.filter(link => link.status === "unresolved").length,
      ambiguous: links.filter(link => link.status === "ambiguous").length,
      preservedCodeLinks, ignoredExternalLinks,
    };
    let proposedText: string | null = null;
    let proposedDigest: string | null = null;
    const hunks: LinkRepairHunk[] = [];
    if (repairs.length > 0) {
      let built = "";
      let cursor = 0;
      for (const repair of repairs) {
        built += file.text.slice(cursor, repair.startOffset) + repair.newRaw;
        cursor = repair.endOffset;
      }
      built += file.text.slice(cursor);
      proposedText = built;
      proposedDigest = sha256Hex(built);
      repairs.forEach((repair, index) => {
        hunks.push({
          index, line: repair.line, column: repair.column, kind: repair.kind,
          oldRaw: repair.oldRaw, newRaw: repair.newRaw,
          preview: `@@ ${file.path} ${repair.line}:${repair.column} @@\n-${repair.oldRaw}\n+${repair.newRaw}`,
        });
      });
    }
    const hasBlocking = counts.unresolved > 0 || counts.ambiguous > 0;
    const status: LinkRepairFileReport["status"] = hasBlocking ? "blocked" : repairs.length > 0 ? "ready" : "unchanged";
    if (repairs.length > 0) affectedPaths.push(file.path);
    for (const link of links) {
      if (link.status === "unresolved" || link.status === "ambiguous") {
        blockers.push(`${file.path}:${link.line}:${link.column}: ${link.reason}`);
      }
    }
    const report: LinkRepairFileReport = {
      path: file.path, project: file.project, revision: file.revision, status, links, hunks,
      originalDigest: sha256Hex(file.text), proposedDigest, proposedText,
      reviewDecision: reviewDecisions.get(file.path) ?? null, counts,
    };
    fileReports.push(report);
  }

  const affectedSet = new Set(affectedPaths);
  for (const [path] of reviewDecisions) {
    if (!affectedSet.has(path)) throw new Error(`reviews decision references file "${path}" which has no proposed repairs.`);
  }

  const topStatus: LinkRepairReport["status"] = fileReports.some(file => file.status === "blocked")
    ? "blocked"
    : affectedPaths.length > 0 ? "ready" : "clean";
  const acceptedPaths = affectedPaths.filter(path => reviewDecisions.get(path) === "accept");
  const rejectedPaths = affectedPaths.filter(path => reviewDecisions.get(path) === "reject");
  const pendingPaths = affectedPaths.filter(path => !reviewDecisions.has(path));
  const reviewComplete = pendingPaths.length === 0;

  const projectSummaries = projects.map(project => {
    const projectFiles = fileReports.filter(file => file.project === project.id);
    return {
      project: project.id, label: project.label, fileCount: projectFiles.length,
      affectedFiles: projectFiles.filter(file => file.hunks.length > 0).map(file => file.path),
      linkCount: projectFiles.reduce((sum, file) => sum + file.links.length, 0),
      okCount: projectFiles.reduce((sum, file) => sum + file.counts.ok, 0),
      repairCount: projectFiles.reduce((sum, file) => sum + file.counts.repair, 0),
      unresolvedCount: projectFiles.reduce((sum, file) => sum + file.counts.unresolved, 0),
      ambiguousCount: projectFiles.reduce((sum, file) => sum + file.counts.ambiguous, 0),
      preservedCodeLinks: projectFiles.reduce((sum, file) => sum + file.counts.preservedCodeLinks, 0),
      ignoredExternalLinks: projectFiles.reduce((sum, file) => sum + file.counts.ignoredExternalLinks, 0),
    };
  });

  const summary = {
    fileCount: fileReports.length,
    affectedFileCount: affectedPaths.length,
    linkCount: fileReports.reduce((sum, file) => sum + file.links.length, 0),
    okCount: fileReports.reduce((sum, file) => sum + file.counts.ok, 0),
    repairCount: fileReports.reduce((sum, file) => sum + file.counts.repair, 0),
    unresolvedCount: fileReports.reduce((sum, file) => sum + file.counts.unresolved, 0),
    ambiguousCount: fileReports.reduce((sum, file) => sum + file.counts.ambiguous, 0),
    preservedCodeLinks: fileReports.reduce((sum, file) => sum + file.counts.preservedCodeLinks, 0),
    ignoredExternalLinks: fileReports.reduce((sum, file) => sum + file.counts.ignoredExternalLinks, 0),
    hunkCount: fileReports.reduce((sum, file) => sum + file.hunks.length, 0),
  };

  let readyToApplyReason: string | null = null;
  if (topStatus === "blocked") readyToApplyReason = `Plan blocked by ${blockers.length} unresolved/ambiguous link(s); resolve them before applying repairs.`;
  else if (topStatus === "clean") readyToApplyReason = "No link repairs are needed for the supplied moves.";
  else if (!reviewComplete) readyToApplyReason = `File-level review is pending for ${pendingPaths.length} affected file(s): ${pendingPaths.join(", ")}.`;
  else if (rejectedPaths.length > 0) readyToApplyReason = `Rejected file(s) ${rejectedPaths.join(", ")} prevent applying the link repairs; re-plan or accept every affected file.`;
  const readyToApply = readyToApplyReason === null && acceptedPaths.length === affectedPaths.length;

  const findings: string[] = [];
  findings.push(`Obsidian link repair across ${projects.length} project(s) and vault root "${vaultRoot || "."}" with ${notes.length} note(s) and ${attachments.length} attachment(s), ${moves.length} move(s): status ${topStatus}; ${summary.linkCount} link(s) checked (${summary.okCount} ok, ${summary.repairCount} repair, ${summary.unresolvedCount} unresolved, ${summary.ambiguousCount} ambiguous), ${summary.hunkCount} hunk(s) in ${affectedPaths.length} affected file(s), ${summary.preservedCodeLinks} code link(s) preserved, ${summary.ignoredExternalLinks} external link(s) ignored; readyToApply=${readyToApply}.`);
  for (const move of moves) findings.push(`Move ${move.kind}: "${move.from}" -> "${move.to}" (old/new vault paths reconciled by inverse mapping).`);
  for (const file of fileReports) {
    findings.push(`File "${file.path}" [project ${file.project}, revision ${file.revision}]: status ${file.status}, ${file.links.length} link(s) (ok ${file.counts.ok}, repair ${file.counts.repair}, unresolved ${file.counts.unresolved}, ambiguous ${file.counts.ambiguous}), code-preserved ${file.counts.preservedCodeLinks}, external-ignored ${file.counts.ignoredExternalLinks}, review=${file.reviewDecision ?? "pending"}.`);
    for (const hunk of file.hunks) findings.push(hunk.preview);
    for (const link of file.links) {
      if (link.status === "unresolved" || link.status === "ambiguous") findings.push(`Link issue "${file.path}" ${link.line}:${link.column}: ${link.raw} — ${link.reason}`);
      else if (link.status === "repair") findings.push(`Repair "${file.path}" ${link.line}:${link.column}: ${link.raw} -> ${link.newRaw} (old ${link.oldTargetPath} -> new ${link.newTargetPath}, anchor ${link.anchor ?? "none"} preserved).`);
    }
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  if (readyToApplyReason) findings.push(`Apply withheld: ${readyToApplyReason}`);
  findings.push("Draft only: hunks are per-file repair previews requiring explicit review approval; nothing was written, renamed or executed (applied=false, requiresReview=true, executionAllowed=false).");

  void reviewValidationErrors;
  void internalWait;
  return {
    version: 1,
    vault: {
      root: vaultRoot, noteCount: notes.length, attachmentCount: attachments.length,
      notePaths: notes.map(note => note.path),
      attachmentPaths: attachments.map(attachment => attachment.path),
      moves: moves.map(move => ({
        kind: move.kind, from: move.from, to: move.to,
        oldPath: move.kind === "directory-move" ? move.from : move.from,
        newPath: move.kind === "directory-move" ? move.to : move.to,
      })),
    },
    files: fileReports,
    projectSummaries,
    affectedPaths,
    status: topStatus,
    summary,
    blockers,
    review: {
      required: true, complete: reviewComplete,
      entries: affectedPaths.map(path => ({ path, decision: reviewDecisions.get(path) ?? null })),
      acceptedPaths, rejectedPaths, pendingPaths,
    },
    readyToApply,
    readyToApplyReason,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Inventory paths are normalized workspace-relative POSIX paths; vault.notes/attachments live under vault.root (optional prefix). Each current inventory entry's old path is found by applying move inverses in reverse order: note-move/attachment-rename map to->from, directory-move maps to or to/... back to from or from/.... Wiki links !?\\[\\[...\\]\\] split content at the first | into aliasPart (preserved verbatim) and target#anchor (anchor preserved verbatim); path-qualified targets (containing /) are resolved relative to vault.root with or without a trailing .md for notes and as an exact path for attachments, while unqualified targets match note basename with or without .md or attachment basename. Markdown links/images !?\\[label\\](content) parse optional <angle> token + optional title; scheme:// and // links are ignored, pure #fragment links are same-page self links, otherwise the path before # is resolved by normalizing dirname(filePath)/rawPath against current paths, then old paths, and repaired relative paths are recomputed from dirname(filePath) to the new path (preserving ./ prefix when original had it and still relative). Current resolution wins uniquely (ok); current duplicates are ambiguous; otherwise unique old resolution yields a repair (new wiki target uses new basename or vault-relative path preserving .md presence and ./ prefix; new markdown target preserves angle brackets, title and #anchor), old duplicates are ambiguous, none unresolved. Fenced code blocks (lines opening with >=3 backticks or tildes, closed by same char and >= length) and inline backtick code spans are counted as preserved code links and never rewritten; external scheme// links are counted ignored. Per file, repaired link raws form replacement edits sorted by offset, hunks are previewed, and proposedText is reconstructed by slicing; file status is blocked if unresolved or ambiguous links exist, else ready if repairs exist, else unchanged. Top status is blocked if any file blocked, else ready if affected paths exist, else clean. reviews map affected (hunk-bearing) files to accept/reject; pendingPaths are affected files without a decision; readyToApply requires status ready, no pending/rejected affected files and all affected files accepted. Nothing is written.`,
    assumptions: [
      "Project definitions, vault root/notes/attachments (including optional aliases, headings and blocks metadata), move records, file snapshots with revisions and review decisions are explicit caller-supplied inputs; the tool reads no vault or project files, watches nothing, does not query Obsidian and writes nothing.",
      "All paths share one normalized workspace-relative POSIX coordinate; vault notes/attachments are expected to live under vault.root when set, and project files use relative Markdown paths resolved from their own directory. Path qualification for wiki targets is relative to vault.root; aliases/headings/blocks metadata is informational and links resolve by target name/path, not by alias lookup.",
      "A \"move\" pair describes a completed rename/move (old path absent from current inventory, new path present); inverse mapping produces the pre-move path used to recognize stale links. Chains of moves on one entry, case-insensitive filesystem collisions and files at old paths re-created after the move are outside the model and rejected by coherence checks where detectable.",
      "Wiki syntax supports !?[[target#anchor|alias]], URL-unsafe punctuation, same-page [[#anchor]] and path-qualified targets relative to vault.root with/without .md; Markdown links support !?[label](<target> \"title\") single-line inline forms. Reference-style links, embeds with HTML/MDX, transclusions with query strings, percent-encoded paths and multi-line link labels are not parsed.",
      "Fenced code detection treats a line starting with optional whitespace then >=3 backticks/tildes as opening/closing delimiters (closing requires same char and >= length); inline code uses matching same-length backtick runs. Code content is counted as preserved link-like matches and never rewritten, but unusual fence nesting/indentation inside block quotes may differ from a full Markdown parser.",
      "Repairs preserve the original wiki aliasPart, heading/block anchor suffix, Markdown label, angle-bracket style, title text, ./ relative prefix when applicable and file extension presence; anchors are not validated against headings/blocks declarations, so an anchor on a moved note is carried over unchanged.",
      "Proposed text applies all repairable links in a file; files containing any unresolved or ambiguous link are blocked so no partial repair is offered. review decisions are per affected file; pending/rejected files keep readyToApply false. Digests are deterministic FNV-1a-derived fingerprints for display, not cryptographic hashes.",
    ],
    exclusions: [
      "No filesystem scanning, note parsing, Obsidian API, backlink/frontmatter/alias resolution or Markdown AST parse occurs; only the supplied snapshots and inventory are analyzed, so unlisted notes, attachments, aliases and links in non-supplied files are invisible.",
      "Unresolved links, duplicate basenames and links pointing to moved entries that are absent from the supplied moves are reported, never guessed or created; ambiguous duplicate filenames are not auto-disambiguated by path insertion.",
      "No edits are written and no rename/move is executed; per-file hunks require explicit acceptance and the tool does not persist a journal, create backups, undo writes, watch for concurrent edits or merge with unsaved buffers.",
      "Anchors/headings/blocks are preserved syntactically but not rewritten or validated; if a heading or block block-id itself changes, broken anchors require manual repair. Links inside code fences/inline code, frontmatter or HTML blocks are intentionally left untouched or unparsed.",
      "External URLs and scheme/protocol targets are ignored, and file paths are not URL-decoded or case-folded; percent-encoded targets, query parameters, multi-line links, reference-style links and non-POSIX path conventions are not normalized.",
    ],
  };
}

export function linkRepairTool(): AppTool {
  return {
    name: "app__plan_link_repair",
    description:
      "Read-only Obsidian link repair planner across explicit project file snapshots and a shared vault inventory. Rewrites wiki links/embeds, Markdown links/images and preserves aliases, heading/block anchors and fenced/inline code when notes, directories or attachments move; reports duplicate-filename ambiguity and unresolved links without rewriting them; produces per-file diffs and requires explicit file-level review. Never reads/writes files, watches the vault or applies repairs.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["projects", "vault", "moves", "files"],
      properties: {
        projects: {
          type: "array", minItems: 1, maxItems: 50,
          items: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 } } },
        },
        vault: {
          type: "object", additionalProperties: false, required: ["notes"],
          properties: {
            root: { type: "string", minLength: 1 },
            notes: {
              type: "array", minItems: 1, maxItems: 2000,
              items: {
                type: "object", additionalProperties: false, required: ["path"],
                properties: {
                  path: { type: "string", minLength: 1 },
                  aliases: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
                  headings: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
                  blocks: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
                },
              },
            },
            attachments: {
              type: "array", maxItems: 2000,
              items: { type: "object", additionalProperties: false, required: ["path"], properties: { path: { type: "string", minLength: 1 } } },
            },
          },
        },
        moves: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["kind", "from", "to"],
            properties: {
              kind: { type: "string", enum: ["note-move", "directory-move", "attachment-rename"] },
              from: { type: "string", minLength: 1 }, to: { type: "string", minLength: 1 },
            },
          },
        },
        files: {
          type: "array", minItems: 1, maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["path", "project", "revision", "text"],
            properties: {
              path: { type: "string", minLength: 1 }, project: { type: "string", minLength: 1 },
              revision: { type: "string", minLength: 1 }, text: { type: "string" },
            },
          },
        },
        reviews: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["path", "decision"],
            properties: { path: { type: "string", minLength: 1 }, decision: { type: "string", enum: ["accept", "reject"] } },
          },
        },
      },
    },
    invoke: async (args) => evaluateLinkRepair(args as unknown as LinkRepairOptions),
  };
}
