/**
 * Safe multi-file refactor planner over explicit file snapshots and edit ranges
 * (pure, Electron-free; no file writes, language servers or journals persisted).
 *
 * Applies language-server-style text edits in memory per file, shows proposed
 * hunks, rechecks expected revisions, flags dirty buffers, closed files and
 * generated sources, records original/proposed content for undo after restart,
 * and simulates a partly-completed write plus external edits for recovery.
 * Nothing is written or executed.
 */
import { createHash } from "node:crypto";
import type { AppTool } from "../chat/appTools";

export interface RefactorPosition { line: number; character: number; }
export interface RefactorRange { start: RefactorPosition; end: RefactorPosition; }
export interface MultiFileEditInput {
  id?: string;
  path: string;
  range: RefactorRange;
  newText: string;
  expectedText?: string;
}
export interface RefactorFileInput {
  path: string;
  root: string;
  revision: string;
  text: string;
  dirty?: boolean;
  closed?: boolean;
  generated?: boolean;
}
export interface MultiFileRefactorOptions {
  rename: { oldName: string; newName: string; description?: string };
  roots: Array<{ id: string; label?: string }>;
  files: RefactorFileInput[];
  edits: MultiFileEditInput[];
  expectedRevisions?: Record<string, string>;
  reviews?: Array<{ path: string; decision: "accept" | "reject" }>;
  allowGenerated?: boolean;
  interrupt?: {
    writtenFiles: string[];
    externalEdits?: Array<{ path: string; revision: string; text: string }>;
  };
}

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const optionalBoolean = (value: unknown, path: string): boolean => {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const nonNegativeInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`${path} must be a non-negative integer.`);
  return value;
};
function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export interface RefactorHunk {
  editId: string | null;
  index: number;
  path: string;
  range: RefactorRange;
  startOffset: number;
  endOffset: number;
  oldText: string;
  newText: string;
  preview: string;
}
export interface RefactorFileReport {
  path: string;
  root: string;
  revision: string;
  dirty: boolean;
  closed: boolean;
  generated: boolean;
  status: "ready" | "stale" | "conflict" | "blocked" | "unchanged";
  editCount: number;
  hunks: RefactorHunk[];
  conflictReasons: string[];
  warnings: string[];
  originalDigest: string;
  proposedDigest: string | null;
  proposedText: string | null;
  reviewDecision: "accept" | "reject" | null;
}
export interface RefactorJournalEntry {
  path: string;
  root: string;
  revision: string;
  originalDigest: string;
  proposedDigest: string;
  originalText: string;
  proposedText: string;
  state: "planned" | "blocked";
  reviewDecision: "accept" | "reject" | null;
  blockers: string[];
}
export interface RefactorRecoveryEntry {
  path: string;
  wasWritten: boolean;
  state: "written-intact" | "pending-intact" | "external-edit-conflict" | "stale-before-write";
  originalDigest: string;
  proposedDigest: string;
  currentDigest: string;
  currentRevision: string;
  currentRevisionMatches: boolean;
  canRollback: boolean;
  canResume: boolean;
  reasons: string[];
}
export interface RefactorRecoveryReport {
  interrupted: true;
  writtenFiles: string[];
  pendingFiles: string[];
  status: "recoverable" | "conflicts-detected";
  entries: RefactorRecoveryEntry[];
  rollbackSafePaths: string[];
  resumeSafePaths: string[];
  conflictPaths: string[];
  undoAfterRestart: {
    available: boolean;
    journalPersistedByPlanner: false;
    steps: string[];
  };
}
export interface MultiFileRefactorReport {
  version: 1;
  rename: { oldName: string; newName: string; description: string | null };
  roots: Array<{ id: string; label: string | null }>;
  files: RefactorFileReport[];
  affectedPaths: string[];
  status: "ready" | "stale" | "conflict" | "blocked";
  staleCheck: {
    checked: boolean;
    ok: boolean | null;
    stalePaths: string[];
    rows: Array<{ path: string; expectedRevision: string; actualRevision: string; matches: boolean }>;
  };
  review: {
    required: true;
    complete: boolean;
    entries: Array<{ path: string; decision: "accept" | "reject" | null }>;
    acceptedPaths: string[];
    rejectedPaths: string[];
    pendingPaths: string[];
  };
  journal: {
    journalId: string;
    persisted: false;
    entries: RefactorJournalEntry[];
    writeOrder: string[];
  };
  undoPlan: {
    available: boolean;
    afterRestart: true;
    steps: string[];
  };
  recovery: RefactorRecoveryReport | null;
  blockers: string[];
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

export function evaluateMultiFileRefactor(options: MultiFileRefactorOptions): MultiFileRefactorReport {
  if (!isObject(options)) throw new Error("Refactor arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;

  if (!isObject(opts.rename)) throw new Error("rename must be an object.");
  const rr = opts.rename;
  const oldName = nonEmpty(rr.oldName, "rename.oldName", 200);
  const newName = nonEmpty(rr.newName, "rename.newName", 200);
  if (oldName === newName) throw new Error("rename.newName must differ from rename.oldName.");
  const description = optionalString(rr.description, "rename.description", 1000);

  if (!Array.isArray(opts.roots) || opts.roots.length < 1 || opts.roots.length > 50) throw new Error("roots must be an array of 1 to 50 entries.");
  const roots: Array<{ id: string; label: string | null }> = [];
  const rootIds = new Set<string>();
  for (let index = 0; index < opts.roots.length; index++) {
    const raw = opts.roots[index];
    const path = `roots[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (rootIds.has(id)) throw new Error(`Duplicate root id "${id}".`);
    rootIds.add(id);
    const label = optionalString(raw.label, `${path}.label`, 300);
    roots.push({ id, label });
  }

  if (!Array.isArray(opts.files) || opts.files.length < 1 || opts.files.length > 500) throw new Error("files must be an array of 1 to 500 entries.");
  const files: Array<{
    path: string; root: string; revision: string; text: string;
    dirty: boolean; closed: boolean; generated: boolean; index: number;
  }> = [];
  const fileByPath = new Map<string, typeof files[number]>();
  for (let index = 0; index < opts.files.length; index++) {
    const raw = opts.files[index];
    const path = `files[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const filePath = nonEmpty(raw.path, `${path}.path`, 1000);
    if (fileByPath.has(filePath)) throw new Error(`Duplicate file snapshot path "${filePath}".`);
    const root = nonEmpty(raw.root, `${path}.root`, 200);
    if (!rootIds.has(root)) throw new Error(`${path}.root references unknown root "${root}".`);
    const revision = nonEmpty(raw.revision, `${path}.revision`, 200);
    if (typeof raw.text !== "string") throw new Error(`${path}.text must be a string.`);
    if (raw.text.length > 2_000_000) throw new Error(`${path}.text is limited to 2000000 characters.`);
    const dirty = optionalBoolean(raw.dirty, `${path}.dirty`);
    const closed = optionalBoolean(raw.closed, `${path}.closed`);
    const generated = optionalBoolean(raw.generated, `${path}.generated`);
    const record = { path: filePath, root, revision, text: raw.text, dirty, closed, generated, index };
    files.push(record);
    fileByPath.set(filePath, record);
  }

  if (!Array.isArray(opts.edits) || opts.edits.length < 1 || opts.edits.length > 2000) throw new Error("edits must be an array of 1 to 2000 entries.");
  interface ParsedEdit {
    id: string | null; path: string; range: RefactorRange; newText: string; expectedText: string | null; index: number;
  }
  const parsedEdits: ParsedEdit[] = [];
  const editIds = new Set<string>();
  const parsePosition = (value: unknown, path: string): RefactorPosition => {
    if (!isObject(value)) throw new Error(`${path} must be an object.`);
    return {
      line: nonNegativeInteger(value.line, `${path}.line`),
      character: nonNegativeInteger(value.character, `${path}.character`),
    };
  };
  for (let index = 0; index < opts.edits.length; index++) {
    const raw = opts.edits[index];
    const path = `edits[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = optionalString(raw.id, `${path}.id`, 200);
    if (id !== null) {
      if (editIds.has(id)) throw new Error(`Duplicate edit id "${id}".`);
      editIds.add(id);
    }
    const filePath = nonEmpty(raw.path, `${path}.path`, 1000);
    if (!fileByPath.has(filePath)) throw new Error(`${path}.path references unknown file "${filePath}".`);
    if (!isObject(raw.range)) throw new Error(`${path}.range must be an object.`);
    const start = parsePosition(raw.range.start, `${path}.range.start`);
    const end = parsePosition(raw.range.end, `${path}.range.end`);
    if (typeof raw.newText !== "string") throw new Error(`${path}.newText must be a string.`);
    if (raw.newText.length > 1_000_000) throw new Error(`${path}.newText is limited to 1000000 characters.`);
    let expectedText: string | null = null;
    if (raw.expectedText !== undefined) {
      if (typeof raw.expectedText !== "string") throw new Error(`${path}.expectedText must be a string.`);
      expectedText = raw.expectedText;
    }
    parsedEdits.push({ id, path: filePath, range: { start, end }, newText: raw.newText, expectedText, index });
  }

  const editsByPath = new Map<string, ParsedEdit[]>();
  for (const edit of parsedEdits) {
    const list = editsByPath.get(edit.path) ?? [];
    list.push(edit);
    editsByPath.set(edit.path, list);
  }
  const affectedPaths = files.filter(file => (editsByPath.get(file.path)?.length ?? 0) > 0).map(file => file.path);
  const affectedSet = new Set(affectedPaths);

  const allowGenerated = optionalBoolean(opts.allowGenerated, "allowGenerated");

  // expectedRevisions
  let expectedRevisions: Record<string, string> | null = null;
  if (opts.expectedRevisions !== undefined) {
    if (!isObject(opts.expectedRevisions)) throw new Error("expectedRevisions must be an object mapping paths to revisions.");
    expectedRevisions = {};
    for (const [path, value] of Object.entries(opts.expectedRevisions)) {
      if (!fileByPath.has(path)) throw new Error(`expectedRevisions references unknown file "${path}".`);
      expectedRevisions[path] = nonEmpty(value, `expectedRevisions.${path}`, 200);
    }
    for (const path of affectedPaths) {
      if (!(path in expectedRevisions)) throw new Error(`expectedRevisions is missing affected file "${path}".`);
    }
  }

  // reviews
  const reviewDecisions = new Map<string, "accept" | "reject">();
  if (opts.reviews !== undefined) {
    if (!Array.isArray(opts.reviews) || opts.reviews.length > 500) throw new Error("reviews must be an array of up to 500 entries.");
    for (let index = 0; index < opts.reviews.length; index++) {
      const raw = opts.reviews[index];
      const path = `reviews[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const filePath = nonEmpty(raw.path, `${path}.path`, 1000);
      if (!fileByPath.has(filePath)) throw new Error(`${path}.path references unknown file "${filePath}".`);
      if (!affectedSet.has(filePath)) throw new Error(`${path}.path references file "${filePath}" without proposed edits.`);
      if (reviewDecisions.has(filePath)) throw new Error(`Duplicate review decision for "${filePath}".`);
      if (raw.decision !== "accept" && raw.decision !== "reject") throw new Error(`${path}.decision must be accept or reject.`);
      reviewDecisions.set(filePath, raw.decision);
    }
  }

  // interrupt validation (structural only; readiness checked later)
  let interruptInput: {
    writtenFiles: string[];
    externalEdits: Array<{ path: string; revision: string; text: string }>;
  } | null = null;
  if (opts.interrupt !== undefined) {
    if (!isObject(opts.interrupt)) throw new Error("interrupt must be an object.");
    const ir = opts.interrupt;
    if (!Array.isArray(ir.writtenFiles) || ir.writtenFiles.length > 500) throw new Error("interrupt.writtenFiles must be an array of up to 500 paths.");
    const writtenFiles: string[] = [];
    const seenWritten = new Set<string>();
    for (let index = 0; index < ir.writtenFiles.length; index++) {
      const pathValue = nonEmpty(ir.writtenFiles[index], `interrupt.writtenFiles[${index}]`, 1000);
      if (!fileByPath.has(pathValue)) throw new Error(`interrupt.writtenFiles[${index}] references unknown file "${pathValue}".`);
      if (seenWritten.has(pathValue)) throw new Error(`Duplicate interrupt.writtenFiles path "${pathValue}".`);
      seenWritten.add(pathValue);
      writtenFiles.push(pathValue);
    }
    const externalEdits: Array<{ path: string; revision: string; text: string }> = [];
    if (ir.externalEdits !== undefined) {
      if (!Array.isArray(ir.externalEdits) || ir.externalEdits.length > 500) throw new Error("interrupt.externalEdits must be an array of up to 500 entries.");
      const seenExternal = new Set<string>();
      for (let index = 0; index < ir.externalEdits.length; index++) {
        const raw = ir.externalEdits[index];
        const path = `interrupt.externalEdits[${index}]`;
        if (!isObject(raw)) throw new Error(`${path} must be an object.`);
        const filePath = nonEmpty(raw.path, `${path}.path`, 1000);
        if (!fileByPath.has(filePath)) throw new Error(`${path}.path references unknown file "${filePath}".`);
        if (!affectedSet.has(filePath)) throw new Error(`${path}.path references file "${filePath}" without proposed edits.`);
        if (seenExternal.has(filePath)) throw new Error(`Duplicate external edit for "${filePath}".`);
        seenExternal.add(filePath);
        const revision = nonEmpty(raw.revision, `${path}.revision`, 200);
        if (typeof raw.text !== "string") throw new Error(`${path}.text must be a string.`);
        if (raw.text.length > 2_000_000) throw new Error(`${path}.text is limited to 2000000 characters.`);
        externalEdits.push({ path: filePath, revision, text: raw.text });
      }
    }
    interruptInput = { writtenFiles, externalEdits };
  }

  // Per-file hunks.
  const fileReports: RefactorFileReport[] = [];
  const fileByReportPath = new Map<string, RefactorFileReport>();
  const staleRows: Array<{ path: string; expectedRevision: string; actualRevision: string; matches: boolean }> = [];
  for (const file of files) {
    const fileEdits = editsByPath.get(file.path) ?? [];
    const warnings: string[] = [];
    if (file.dirty) warnings.push("Dirty buffer: edits target the recorded buffer snapshot; reconcile/save the buffer before writing the file on disk.");
    if (file.closed) warnings.push("Closed file: snapshot supplied explicitly for cross-file preview.");
    if (file.generated) warnings.push(allowGenerated
      ? "Generated source: allowGenerated=true acknowledges that the generator output will be overwritten unless the generator is updated."
      : "Generated source: preview only; set allowGenerated=true to make this file apply-ready.");
    const reviewDecision = reviewDecisions.get(file.path) ?? null;
    const originalDigest = sha256(file.text);
    if (fileEdits.length === 0) {
      const report: RefactorFileReport = {
        path: file.path, root: file.root, revision: file.revision, dirty: file.dirty, closed: file.closed, generated: file.generated,
        status: "unchanged", editCount: 0, hunks: [], conflictReasons: [], warnings,
        originalDigest, proposedDigest: null, proposedText: null, reviewDecision,
      };
      fileReports.push(report);
      fileByReportPath.set(report.path, report);
      continue;
    }

    const lines = file.text.split("\n");
    const offsetFor = (position: RefactorPosition, label: string, reasons: string[]): number | null => {
      if (position.line < 0 || position.line >= lines.length) {
        reasons.push(`Range ${label} line ${position.line} is outside file bounds (${lines.length} line(s), 0-based).`);
        return null;
      }
      const lineText = lines[position.line];
      if (position.character < 0 || position.character > lineText.length) {
        reasons.push(`Range ${label} character ${position.character} is outside line ${position.line} length ${lineText.length}.`);
        return null;
      }
      let offset = 0;
      for (let i = 0; i < position.line; i++) offset += lines[i].length + 1;
      return offset + position.character;
    };

    const conflictReasons: string[] = [];
    interface ComputedEdit { edit: ParsedEdit; startOffset: number; endOffset: number; }
    const computed: ComputedEdit[] = [];
    for (const edit of fileEdits) {
      const reasonsBefore = conflictReasons.length;
      const localReasons: string[] = [];
      const startOffset = offsetFor(edit.range.start, "start", localReasons);
      const endOffset = offsetFor(edit.range.end, "end", localReasons);
      if (startOffset === null || endOffset === null) {
        conflictReasons.push(...localReasons);
        continue;
      }
      if (startOffset > endOffset) {
        conflictReasons.push(`Edit ${edit.id ?? `#${edit.index}`} in "${file.path}" has start offset ${startOffset} after end offset ${endOffset}.`);
        continue;
      }
      const oldText = file.text.slice(startOffset, endOffset);
      if (edit.expectedText !== null && oldText !== edit.expectedText) {
        conflictReasons.push(`Edit ${edit.id ?? `#${edit.index}`} in "${file.path}" expected text ${JSON.stringify(edit.expectedText)} at range but found ${JSON.stringify(oldText)}.`);
        continue;
      }
      if (conflictReasons.length === reasonsBefore) computed.push({ edit, startOffset, endOffset });
    }

    const sorted = [...computed].sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset || a.edit.index - b.edit.index);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const next = sorted[i];
      if (next.startOffset < prev.endOffset) {
        conflictReasons.push(`Edit ${next.edit.id ?? `#${next.edit.index}`} overlaps edit ${prev.edit.id ?? `#${prev.edit.index}`} in "${file.path}".`);
      }
    }

    let hunks: RefactorHunk[] = [];
    let proposedText: string | null = null;
    let proposedDigest: string | null = null;
    if (conflictReasons.length === 0) {
      hunks = sorted.map((item, index) => {
        const oldText = file.text.slice(item.startOffset, item.endOffset);
        const minus = oldText.length > 0 ? oldText.split("\n").map(line => `-${line}`).join("\n") + "\n" : "";
        const plus = item.edit.newText.split("\n").map(line => `+${line}`).join("\n");
        const preview = `@@ ${file.path} ${item.edit.range.start.line + 1}:${item.edit.range.start.character + 1}-${item.edit.range.end.line + 1}:${item.edit.range.end.character + 1} @@\n${minus}${plus}`;
        return {
          editId: item.edit.id, index, path: file.path, range: item.edit.range,
          startOffset: item.startOffset, endOffset: item.endOffset,
          oldText, newText: item.edit.newText, preview,
        };
      });
      let cursor = 0;
      let built = "";
      for (const item of sorted) {
        built += file.text.slice(cursor, item.startOffset) + item.edit.newText;
        cursor = item.endOffset;
      }
      built += file.text.slice(cursor);
      proposedText = built;
      proposedDigest = sha256(built);
    }

    let stale = false;
    if (expectedRevisions !== null) {
      const expected = expectedRevisions[file.path];
      const matches = expected === file.revision;
      staleRows.push({ path: file.path, expectedRevision: expected, actualRevision: file.revision, matches });
      if (!matches) stale = true;
    }

    let status: RefactorFileReport["status"];
    if (stale) status = "stale";
    else if (conflictReasons.length > 0) status = "conflict";
    else if (file.generated && !allowGenerated) status = "blocked";
    else status = "ready";
    const report: RefactorFileReport = {
      path: file.path, root: file.root, revision: file.revision, dirty: file.dirty, closed: file.closed, generated: file.generated,
      status, editCount: fileEdits.length, hunks, conflictReasons, warnings,
      originalDigest, proposedDigest, proposedText, reviewDecision,
    };
    fileReports.push(report);
    fileByReportPath.set(report.path, report);
  }

  const stalePaths = staleRows.filter(row => !row.matches).map(row => row.path);
  const conflictFiles = fileReports.filter(report => report.status === "conflict");
  const blockedFiles = fileReports.filter(report => report.status === "blocked");
  const status: MultiFileRefactorReport["status"] =
    stalePaths.length > 0 ? "stale" : conflictFiles.length > 0 ? "conflict" : blockedFiles.length > 0 ? "blocked" : "ready";

  const acceptedPaths = affectedPaths.filter(path => reviewDecisions.get(path) === "accept");
  const rejectedPaths = affectedPaths.filter(path => reviewDecisions.get(path) === "reject");
  const pendingPaths = affectedPaths.filter(path => !reviewDecisions.has(path));
  const reviewComplete = pendingPaths.length === 0;
  const review = {
    required: true as const,
    complete: reviewComplete,
    entries: affectedPaths.map(path => ({ path, decision: reviewDecisions.get(path) ?? null })),
    acceptedPaths,
    rejectedPaths,
    pendingPaths,
  };

  const blockers: string[] = [];
  for (const path of stalePaths) {
    const row = staleRows.find(item => item.path === path)!;
    blockers.push(`Stale edit rejected for "${path}": expected revision "${row.expectedRevision}" but snapshot revision is "${row.actualRevision}".`);
  }
  for (const report of conflictFiles) for (const reason of report.conflictReasons) blockers.push(`${report.path}: ${reason}`);
  for (const report of blockedFiles) blockers.push(`${report.path}: generated source requires allowGenerated=true (preview only).`);

  // Journal.
  const journalEntries: RefactorJournalEntry[] = [];
  for (const report of fileReports) {
    if (report.editCount === 0 || report.proposedText === null || report.proposedDigest === null) continue;
    const entryBlockers: string[] = [];
    if (report.status !== "ready") {
      if (report.status === "stale") entryBlockers.push("Expected revision does not match the snapshot.");
      if (report.status === "conflict") entryBlockers.push(...report.conflictReasons);
      if (report.status === "blocked") entryBlockers.push("Generated source is not allowed for apply.");
    }
    journalEntries.push({
      path: report.path, root: report.root, revision: report.revision,
      originalDigest: report.originalDigest, proposedDigest: report.proposedDigest,
      originalText: report.path ? (fileByPath.get(report.path)!.text) : "",
      proposedText: report.proposedText,
      state: report.status === "ready" ? "planned" : "blocked",
      reviewDecision: report.reviewDecision, blockers: entryBlockers,
    });
  }
  const readyAffectedPaths = affectedPaths.filter(path => fileByReportPath.get(path)?.status === "ready");
  const writeOrder = readyAffectedPaths.filter(path => reviewDecisions.get(path) !== "reject");
  const journalId = sha256(JSON.stringify({
    oldName, newName,
    entries: journalEntries.map(entry => ({
      path: entry.path, revision: entry.revision, originalDigest: entry.originalDigest, proposedDigest: entry.proposedDigest,
    })),
  }));

  const undoSteps = journalEntries
    .filter(entry => entry.state === "planned")
    .map(entry => `Restore "${entry.path}" from journal originalText (revision "${entry.revision}", digest ${entry.originalDigest}) to undo the rename write; verify the file still matches proposed digest ${entry.proposedDigest} before overwriting.`);
  const undoPlan = {
    available: undoSteps.length > 0,
    afterRestart: true as const,
    steps: undoSteps,
  };

  // Recovery simulation.
  let recovery: RefactorRecoveryReport | null = null;
  if (interruptInput !== null) {
    const readySet = new Set(readyAffectedPaths);
    for (const path of interruptInput.writtenFiles) {
      if (!readySet.has(path)) throw new Error(`interrupt.writtenFiles references "${path}" which is not an apply-ready affected file.`);
    }
    for (const edit of interruptInput.externalEdits) {
      if (!readySet.has(edit.path)) throw new Error(`interrupt.externalEdits references "${edit.path}" which is not an apply-ready affected file.`);
    }
    const writtenSet = new Set(interruptInput.writtenFiles);
    const externalMap = new Map(interruptInput.externalEdits.map(edit => [edit.path, edit]));
    const pendingFiles = readyAffectedPaths.filter(path => !writtenSet.has(path));
    const entries: RefactorRecoveryEntry[] = [];
    for (const path of readyAffectedPaths) {
      const report = fileByReportPath.get(path)!;
      const base = fileByPath.get(path)!;
      const wasWritten = writtenSet.has(path);
      const external = externalMap.get(path);
      const currentText = external?.text ?? (wasWritten ? (report.proposedText as string) : base.text);
      const currentRevision = external?.revision ?? base.revision;
      const currentDigest = sha256(currentText);
      const proposedDigest = report.proposedDigest as string;
      const originalDigest = report.originalDigest;
      const currentRevisionMatches = currentRevision === base.revision;
      const reasons: string[] = [];
      let state: RefactorRecoveryEntry["state"];
      let canRollback = false;
      let canResume = false;
      if (wasWritten) {
        if (currentDigest === proposedDigest) {
          state = "written-intact";
          canRollback = true;
          reasons.push(`Written file still matches the journal's proposed digest ${proposedDigest}; rollback can restore original digest ${originalDigest}.`);
        } else {
          state = "external-edit-conflict";
          const matchesOriginal = currentDigest === originalDigest;
          reasons.push(`External edit detected after the planned write: current digest ${currentDigest} matches ${matchesOriginal ? "the original digest" : "neither the original nor the proposed digest"}; manual review is required before rolling back.`);
        }
      } else if (currentRevisionMatches && currentDigest === originalDigest) {
        state = "pending-intact";
        canResume = true;
        reasons.push(`Pending file is unchanged since the plan (revision "${base.revision}", digest ${originalDigest}); the journal's proposed write can resume after rechecking the revision.`);
      } else {
        state = "stale-before-write";
        reasons.push(`Pending file changed after the plan (revision "${base.revision}" -> "${currentRevision}", digest ${originalDigest} -> ${currentDigest}); re-plan the rename instead of resuming this journal.`);
      }
      entries.push({
        path, wasWritten, state, originalDigest, proposedDigest, currentDigest, currentRevision, currentRevisionMatches,
        canRollback, canResume, reasons,
      });
    }
    const rollbackSafePaths = entries.filter(entry => entry.state === "written-intact").map(entry => entry.path);
    const resumeSafePaths = entries.filter(entry => entry.state === "pending-intact").map(entry => entry.path);
    const conflictPaths = entries.filter(entry => entry.state === "external-edit-conflict" || entry.state === "stale-before-write").map(entry => entry.path);
    const steps: string[] = [];
    for (const entry of entries) {
      if (entry.state === "written-intact") steps.push(`Roll back "${entry.path}": restore journal originalText (digest ${entry.originalDigest}) after confirming the file still has digest ${entry.proposedDigest}.`);
      else if (entry.state === "pending-intact") steps.push(`Resume "${entry.path}": recheck revision equals "${fileByPath.get(entry.path)!.revision}" and digest ${entry.originalDigest}, then write journal proposedText (digest ${entry.proposedDigest}).`);
      else steps.push(`Resolve "${entry.path}" (${entry.state}): ${entry.reasons[0]}`);
    }
    steps.push(`Reload journal ${journalId} after restart: originalText and proposedText are embedded in its entries, so undo or resume does not depend on in-memory state; nothing was written by this planner.`);
    recovery = {
      interrupted: true,
      writtenFiles: [...interruptInput.writtenFiles],
      pendingFiles,
      status: conflictPaths.length === 0 ? "recoverable" : "conflicts-detected",
      entries,
      rollbackSafePaths,
      resumeSafePaths,
      conflictPaths,
      undoAfterRestart: { available: rollbackSafePaths.length > 0 || resumeSafePaths.length > 0, journalPersistedByPlanner: false, steps },
    };
  }

  let readyToApplyReason: string | null = null;
  if (status !== "ready") readyToApplyReason = `Plan has ${status} blockers; resolve them before applying.`;
  else if (!reviewComplete) readyToApplyReason = `File-level review is pending for ${pendingPaths.length} affected file(s): ${pendingPaths.join(", ")}.`;
  else if (rejectedPaths.length > 0) readyToApplyReason = `Rejected file(s) ${rejectedPaths.join(", ")} prevent applying the rename set; re-plan or accept every affected file.`;
  const readyToApply = readyToApplyReason === null && acceptedPaths.length === affectedPaths.length;

  const findings: string[] = [];
  findings.push(`Multi-file rename "${oldName}" -> "${newName}"${description ? ` (${description})` : ""}: ${affectedPaths.length} affected file(s) across ${roots.length} root(s); status ${status}; review ${reviewComplete ? "complete" : "pending"} (${acceptedPaths.length} accepted, ${rejectedPaths.length} rejected, ${pendingPaths.length} pending); readyToApply=${readyToApply}.`);
  for (const report of fileReports) {
    if (report.editCount === 0) {
      findings.push(`File "${report.path}" (root ${report.root}, revision ${report.revision}) has no proposed edits (unchanged).`);
      continue;
    }
    const flags = [report.dirty ? "dirty" : null, report.closed ? "closed" : null, report.generated ? "generated" : null].filter(Boolean).join(", ") || "clean-open";
    findings.push(`File "${report.path}" [root ${report.root}, revision ${report.revision}, ${flags}]: status ${report.status}, ${report.hunks.length} hunk(s), review=${report.reviewDecision ?? "pending"}, original ${report.originalDigest.slice(0, 12)}, proposed ${report.proposedDigest ? report.proposedDigest.slice(0, 12) : "none"}.`);
    for (const hunk of report.hunks) findings.push(hunk.preview);
    for (const warning of report.warnings) findings.push(`Note for "${report.path}": ${warning}`);
    for (const reason of report.conflictReasons) findings.push(`Conflict in "${report.path}": ${reason}`);
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  if (readyToApplyReason) findings.push(`Apply withheld: ${readyToApplyReason}`);
  findings.push(`Journal ${journalId} embeds originalText/proposedText for every planned entry; persisted=false by this planner, write order: ${writeOrder.join(", ") || "(none)"}.`);
  if (recovery) {
    findings.push(`Interrupted rename simulation: ${recovery.writtenFiles.length} written file(s), ${recovery.pendingFiles.length} pending, status ${recovery.status}; rollback-safe [${recovery.rollbackSafePaths.join(", ")}], resume-safe [${recovery.resumeSafePaths.join(", ")}], conflicts [${recovery.conflictPaths.join(", ")}].`);
    for (const entry of recovery.entries) for (const reason of entry.reasons) findings.push(`Recovery "${entry.path}" (${entry.state}): ${reason}`);
    findings.push(`Undo after restart: load journal ${journalId}; entries retain originalText, so rollback/resume works across a restart without in-memory state (planner wrote nothing).`);
  }
  findings.push("Draft only: hunks are previews requiring explicit per-file review; nothing was written, renamed, journaled or executed (applied=false, requiresReview=true, executionAllowed=false).");

  return {
    version: 1,
    rename: { oldName, newName, description },
    roots,
    files: fileReports,
    affectedPaths,
    status,
    staleCheck: {
      checked: expectedRevisions !== null,
      ok: expectedRevisions === null ? null : stalePaths.length === 0,
      stalePaths,
      rows: staleRows,
    },
    review,
    journal: { journalId, persisted: false, entries: journalEntries, writeOrder },
    undoPlan,
    recovery,
    blockers,
    readyToApply,
    readyToApplyReason,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Each edit positions are LSP-style 0-based line/character offsets on the file snapshot's "\\n"-split lines (character counts UTF-16 code units within the line; offset = sum of prior line lengths+1 + character). For each edited file edits are converted to [startOffset,endOffset) ranges; invalid/out-of-bounds positions, start > end, expectedText mismatches and overlapping ranges (sorted by start, next.start < prev.end) are conflictReasons. When conflictReasons is empty, hunks are produced in ascending start order and the proposed text is reconstructed by slicing the original around each replacement; oldText/newText previews prefix every line with - or +. Status priority per file: stale (expectedRevisions path mismatch, when supplied and covering every affected file) > conflict > blocked (generated=true and allowGenerated!=true) > ready; unchanged files have no edits. Top status priority is stale > conflict > blocked > ready. Reviews map files to accept/reject; pendingPaths = affected paths without a decision; reviewComplete = pendingPaths.length === 0; readyToApply = status==="ready" && reviewComplete && no rejected affected files && all affected files accepted. Journal entries exist for edited files with valid proposed text: state planned for ready files else blocked, and the journalId is SHA-256 over canonical {oldName,newName,entries:[path,revision,originalDigest,proposedDigest]}; writeOrder = ready affected paths without a reject decision. Interrupt simulation: writtenFiles must be ready affected paths; pending files are the remaining ready paths; a written file is written-intact when its current digest equals proposedDigest (rollback allowed), else external-edit-conflict; a pending file is pending-intact only when current revision equals its snapshot revision and current digest equals originalDigest (resume allowed), else stale-before-write; current state comes from externalEdits when supplied, otherwise written files hold proposedText and pending files hold original text. Recovery status is recoverable when conflictPaths is empty. Nothing is applied or persisted.`,
    assumptions: [
      "Rename metadata, roots, full file snapshots with revisions/root/dirty/closed/generated flags, language-server-style edits with 0-based line/character positions, expected revisions, review decisions and interrupt/external-edit simulation inputs are explicit caller-supplied values; the tool reads/writes no workspace, starts no language server, runs no compiler/tests and persists no journal file.",
      "Snapshot text is the authoritative source for offset calculation and proposed text; dirty buffers represent the buffer snapshot and dirty/closed/generated statuses are flags for review, not proof of disk state or generator provenance.",
      "Edits are treated as non-overlapping range replacements sorted by startOffset (overlap = next.start < prev.end); insertions (start == end) are supported, expectedText (when present) must match the snapshot slice exactly, and all positions are 0-based lines/UTF-16 character units.",
      "Expected revisions, when supplied, must cover every affected file; any mismatch rejects the affected file as stale and blocks readyToApply (previews may still be shown). Review decisions are per affected file; pending or rejected files keep readyToApply false.",
      "Journal entries embed originalText/proposedText plus SHA-256 digests and a deterministic journalId; persisted=false and the planner writes nothing, so an executor must persist the journal, recheck revisions before each write, and use journal originalText for undo after restart.",
      "Interrupt simulation compares current digest/revision against the journal's original/proposed digests and snapshot revision; externalEdits overlay current content, missing external edits assume written files contain proposedText and pending files original text. Recovery steps are advisory, not executed.",
    ],
    exclusions: [
      "No actual language-server protocol, symbol resolution, semantic analysis, reference discovery, formatting or rename correctness check is performed; edits are taken as given and may not cover every reference or may be syntactically invalid after replacement.",
      "Dirty buffers are not saved/merged, closed files are not read from disk, generated sources are not regenerated, and no external file watcher/editor conflict resolution occurs; warnings are advisory and apply decisions rely on the supplied flags and reviews.",
      "The planner does not write files, persist journals, roll back/resume an interrupted rename, run undo, commit or coordinate multiple processes; recovery/undo plans are text guidance for another executor and can race with concurrent edits.",
      "Position ranges use 0-based lines and UTF-16 code units (LSP convention) and the snapshot's \\n splitting; files with CRLF normalization, unusual encodings, BOMs or edits expressed in other coordinate conventions are outside this model.",
      "External edits are simulated only through supplied digest/revision records; content hashes cannot recover history or prove authorial intent, and conflict detection compares complete file digests rather than three-way merges.",
    ],
  };
}

export function multiFileRefactorTool(): AppTool {
  return {
    name: "app__plan_multi_file_refactor",
    description:
      "Read-only safe multi-file refactor planner over explicit file snapshots and language-server-style edit ranges. Produces per-file hunks with previews across roots (including closed files, dirty buffers and generated sources); detects invalid/overlapping/expected-text/out-of-bounds edits and stale expected revisions; reports file-level review decisions and write withholding; embeds original/proposed text in a deterministic journal for undo after restart; simulates an interrupted rename with external edits and reports rollback/resume guidance. Never writes files, persists journals, launches language servers or executes undo.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["rename", "roots", "files", "edits"],
      properties: {
        rename: {
          type: "object", additionalProperties: false, required: ["oldName", "newName"],
          properties: { oldName: { type: "string", minLength: 1 }, newName: { type: "string", minLength: 1 }, description: { type: "string", minLength: 1 } },
        },
        roots: {
          type: "array", minItems: 1, maxItems: 50,
          items: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 } } },
        },
        files: {
          type: "array", minItems: 1, maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["path", "root", "revision", "text"],
            properties: {
              path: { type: "string", minLength: 1 }, root: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 },
              text: { type: "string" }, dirty: { type: "boolean" }, closed: { type: "boolean" }, generated: { type: "boolean" },
            },
          },
        },
        edits: {
          type: "array", minItems: 1, maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["path", "range", "newText"],
            properties: {
              id: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 },
              range: {
                type: "object", additionalProperties: false, required: ["start", "end"],
                properties: {
                  start: positionSchema(), end: positionSchema(),
                },
              },
              newText: { type: "string" }, expectedText: { type: "string" },
            },
          },
        },
        expectedRevisions: { type: "object", additionalProperties: { type: "string", minLength: 1 } },
        reviews: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["path", "decision"],
            properties: { path: { type: "string", minLength: 1 }, decision: { type: "string", enum: ["accept", "reject"] } },
          },
        },
        allowGenerated: { type: "boolean" },
        interrupt: {
          type: "object", additionalProperties: false, required: ["writtenFiles"],
          properties: {
            writtenFiles: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
            externalEdits: {
              type: "array", maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["path", "revision", "text"],
                properties: { path: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 }, text: { type: "string" } },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateMultiFileRefactor(args as unknown as MultiFileRefactorOptions),
  };
}

function positionSchema(): Record<string, unknown> {
  return {
    type: "object", additionalProperties: false, required: ["line", "character"],
    properties: { line: { type: "integer", minimum: 0 }, character: { type: "integer", minimum: 0 } },
  };
}
