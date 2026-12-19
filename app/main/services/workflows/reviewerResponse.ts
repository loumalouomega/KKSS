/**
 * Reviewer response workspace over explicit submitted/revised manuscript
 * blocks, reviewer comments, linked commits/experiments and response drafts
 * (pure, Electron-free; no file writes, commit creation or submission).
 *
 * Preserves the submitted revision as an immutable hashed snapshot, links each
 * comment to its submitted passage and revised passage/page reference, attaches
 * explicit commit and experiment evidence, validates draft citations (passages,
 * commits, experiments) without inventing evidence, flags unresolved comments
 * after pagination changes/passage removal, and renders an escaped Markdown/
 * HTML response letter for author review. Nothing is submitted or modified.
 */
import { createHash } from "node:crypto";
import type { AppTool } from "../chat/appTools";

export interface ManuscriptBlockInput { id: string; page: number; text: string; section?: string; }
export interface ResponseCommitInput { id: string; hash: string; message: string; files?: string[]; }
export interface ResponseExperimentInput {
  id: string;
  studyId: string;
  runId: string;
  summary: string;
  verdict?: "pass" | "fail" | "marginal" | "not-assessed";
  digest?: string;
}
export interface ReviewerCommentInput {
  id: string;
  reviewer?: string;
  comment: string;
  submittedBlockId: string;
  revisedBlockId?: string;
  commitIds?: string[];
  experimentIds?: string[];
}
export interface ResponseCitationInput { kind: "passage" | "commit" | "experiment"; ref: string; }
export interface ResponseDraftInput {
  id?: string;
  commentId: string;
  text: string;
  resolved?: boolean;
  citations?: ResponseCitationInput[];
}
export interface ReviewerResponseOptions {
  manuscriptId?: string;
  submitted: { revision: string; blocks: ManuscriptBlockInput[] };
  revised: { revision: string; blocks: ManuscriptBlockInput[] };
  reviewerComments: ReviewerCommentInput[];
  commits?: ResponseCommitInput[];
  experiments?: ResponseExperimentInput[];
  responseDrafts?: ResponseDraftInput[];
}

interface ParsedBlock { id: string; page: number; text: string; section: string | null; }
interface ParsedCommit { id: string; hash: string; message: string; files: string[]; }
interface ParsedExperiment { id: string; studyId: string; runId: string; summary: string; verdict: "pass" | "fail" | "marginal" | "not-assessed" | null; digest: string | null; }
export interface ReviewerDraftCitationReport {
  kind: "passage" | "commit" | "experiment";
  ref: string;
  valid: boolean;
  label: string | null;
  reason: string | null;
}
export interface ReviewerDraftReport {
  id: string;
  commentId: string;
  text: string;
  resolvedByAuthor: boolean;
  citations: ReviewerDraftCitationReport[];
  evidenceComplete: boolean;
  valid: boolean;
  issues: string[];
  requiresReview: true;
  submitted: false;
}
export interface ReviewerCommentReport {
  id: string;
  reviewer: string | null;
  comment: string;
  submittedPassage: ParsedBlock;
  revisedPassage: ParsedBlock | null;
  pageReference: {
    submittedPage: number;
    revisedPage: number | null;
    revisedBlockId: string | null;
    pageChanged: boolean | null;
    reason: string | null;
  };
  passageMissing: boolean;
  textChanged: boolean;
  linkedCommits: ParsedCommit[];
  linkedExperiments: ParsedExperiment[];
  drafts: ReviewerDraftReport[];
  status: "resolved" | "draft" | "open";
  resolved: boolean;
  unresolvedReasons: string[];
}
export interface ReviewerResponseReport {
  version: 1;
  manuscriptId: string | null;
  submittedSnapshot: {
    revision: string;
    digest: string;
    blockCount: number;
    pages: number[];
    preserved: true;
    immutableNote: string;
    blocks: ParsedBlock[];
  };
  revised: { revision: string; blockCount: number; pages: number[] };
  comments: ReviewerCommentReport[];
  commits: ParsedCommit[];
  experiments: ParsedExperiment[];
  drafts: ReviewerDraftReport[];
  paginationChanges: Array<{
    commentId: string;
    submittedBlockId: string;
    submittedPage: number;
    revisedPage: number | null;
    revisedBlockId: string | null;
    change: "moved" | "missing";
    pageChanged: boolean | null;
    reason: string | null;
    unresolved: boolean;
  }>;
  unresolvedCommentIds: string[];
  unresolvedAfterPaginationChange: string[];
  responseLetter: {
    markdown: string;
    html: string;
  };
  summary: {
    commentCount: number; draftCount: number; validDraftCount: number;
    resolvedCommentCount: number; unresolvedCommentCount: number;
    paginationChangedCommentCount: number; passageMissingCount: number;
    unresolvedAfterPaginationChangeCount: number;
    linkedCommitCount: number; linkedExperimentCount: number;
    citationCount: number; validCitationCount: number; invalidCitationCount: number;
  };
  requiresAuthorReview: true;
  submitted: false;
  submissionStatus: "draft";
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const VERDICTS = ["pass", "fail", "marginal", "not-assessed"] as const;
const nonEmpty = (value: unknown, path: string, maxLength = 2000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 500): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolOrDefault = (value: unknown, path: string, fallback: boolean): boolean => {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
function parseBlocks(raw: unknown, path: string): ParsedBlock[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error(`${path} needs at least one manuscript block.`);
  if (raw.length > 5000) throw new Error(`${path} is limited to 5000 blocks.`);
  const ids = new Set<string>();
  return raw.map((item, index) => {
    const bp = `${path}[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${bp} must be an object.`);
    const record = item as unknown as Record<string, unknown>;
    const id = nonEmpty(record.id, `${bp}.id`, 160);
    if (ids.has(id)) throw new Error(`Duplicate block id "${id}" in ${path}.`);
    ids.add(id);
    if (typeof record.page !== "number" || !Number.isFinite(record.page) || !Number.isInteger(record.page) || record.page < 1) throw new Error(`${bp}.page must be a positive integer.`);
    const text = nonEmpty(record.text, `${bp}.text`, 100000);
    const section = optionalString(record.section, `${bp}.section`, 300);
    return { id, page: record.page as number, text, section };
  });
}
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(",")}}`;
}
function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function htmlLines(lines: string[]): string {
  return lines.map(line => `<p>${escapeHtml(line)}</p>`).join("\n");
}

export function evaluateReviewerResponse(options: ReviewerResponseOptions): ReviewerResponseReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Reviewer-response arguments must be an object.");
  const manuscriptId = optionalString(options.manuscriptId, "manuscriptId", 200);
  if (!options.submitted || typeof options.submitted !== "object" || Array.isArray(options.submitted)) throw new Error("submitted must be an object.");
  if (!options.revised || typeof options.revised !== "object" || Array.isArray(options.revised)) throw new Error("revised must be an object.");
  const submittedRaw = options.submitted as unknown as Record<string, unknown>;
  const revisedRaw = options.revised as unknown as Record<string, unknown>;
  const submittedRevision = nonEmpty(submittedRaw.revision, "submitted.revision", 200);
  const revisedRevision = nonEmpty(revisedRaw.revision, "revised.revision", 200);
  const submittedBlocks = parseBlocks(submittedRaw.blocks, "submitted.blocks");
  const revisedBlocks = parseBlocks(revisedRaw.blocks, "revised.blocks");
  const submittedBlockById = new Map(submittedBlocks.map(block => [block.id, block]));
  const revisedBlockById = new Map(revisedBlocks.map(block => [block.id, block]));
  const submittedDigest = createHash("sha256").update(canonicalize({ revision: submittedRevision, blocks: submittedBlocks })).digest("hex");

  const rawCommits = options.commits ?? [];
  if (!Array.isArray(rawCommits)) throw new Error("commits must be an array when given.");
  if (rawCommits.length > 2000) throw new Error("commits is limited to 2000 entries.");
  const commitIds = new Set<string>();
  const commits: ParsedCommit[] = rawCommits.map((raw, index) => {
    const path = `commits[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = nonEmpty(record.id, `${path}.id`, 160);
    if (commitIds.has(id)) throw new Error(`Duplicate commit id "${id}".`);
    commitIds.add(id);
    const hash = nonEmpty(record.hash, `${path}.hash`, 200);
    const message = nonEmpty(record.message, `${path}.message`, 500);
    let files: string[] = [];
    if (record.files !== undefined) {
      if (!Array.isArray(record.files) || record.files.length > 1000) throw new Error(`${path}.files must be an array of up to 1000 paths.`);
      files = record.files.map((item, fileIndex) => nonEmpty(item, `${path}.files[${fileIndex}]`, 500));
    }
    return { id, hash, message, files };
  });
  const commitById = new Map(commits.map(commit => [commit.id, commit]));

  const rawExperiments = options.experiments ?? [];
  if (!Array.isArray(rawExperiments)) throw new Error("experiments must be an array when given.");
  if (rawExperiments.length > 2000) throw new Error("experiments is limited to 2000 entries.");
  const experimentIds = new Set<string>();
  const experiments: ParsedExperiment[] = rawExperiments.map((raw, index) => {
    const path = `experiments[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = nonEmpty(record.id, `${path}.id`, 160);
    if (experimentIds.has(id)) throw new Error(`Duplicate experiment id "${id}".`);
    experimentIds.add(id);
    let verdict: ParsedExperiment["verdict"] = null;
    if (record.verdict !== undefined) {
      if (!VERDICTS.includes(record.verdict as typeof VERDICTS[number])) throw new Error(`${path}.verdict must be pass, fail, marginal or not-assessed.`);
      verdict = record.verdict as ParsedExperiment["verdict"];
    }
    return {
      id,
      studyId: nonEmpty(record.studyId, `${path}.studyId`, 160),
      runId: nonEmpty(record.runId, `${path}.runId`, 160),
      summary: nonEmpty(record.summary, `${path}.summary`, 1000),
      verdict,
      digest: optionalString(record.digest, `${path}.digest`, 300),
    };
  });
  const experimentById = new Map(experiments.map(experiment => [experiment.id, experiment]));

  if (!Array.isArray(options.reviewerComments) || options.reviewerComments.length < 1) throw new Error("reviewerComments needs at least one comment.");
  if (options.reviewerComments.length > 1000) throw new Error("reviewerComments is limited to 1000 entries.");
  const commentIds = new Set<string>();
  const parsedComments = options.reviewerComments.map((raw, index) => {
    const path = `reviewerComments[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = nonEmpty(record.id, `${path}.id`, 160);
    if (commentIds.has(id)) throw new Error(`Duplicate reviewer comment id "${id}".`);
    commentIds.add(id);
    const reviewer = optionalString(record.reviewer, `${path}.reviewer`, 200);
    const comment = nonEmpty(record.comment, `${path}.comment`, 10000);
    const submittedBlockId = nonEmpty(record.submittedBlockId, `${path}.submittedBlockId`, 160);
    if (!submittedBlockById.has(submittedBlockId)) throw new Error(`${path}.submittedBlockId references unknown submitted block "${submittedBlockId}".`);
    const revisedBlockId = optionalString(record.revisedBlockId, `${path}.revisedBlockId`, 160);
    if (revisedBlockId !== null && !revisedBlockById.has(revisedBlockId)) throw new Error(`${path}.revisedBlockId references unknown revised block "${revisedBlockId}".`);
    let commitLinks: string[] = [];
    if (record.commitIds !== undefined) {
      if (!Array.isArray(record.commitIds) || record.commitIds.length > 100) throw new Error(`${path}.commitIds must be an array of up to 100 commit ids.`);
      commitLinks = record.commitIds.map((item, linkIndex) => {
        const commitId = nonEmpty(item, `${path}.commitIds[${linkIndex}]`, 160);
        if (!commitById.has(commitId)) throw new Error(`${path}.commitIds[${linkIndex}] references unknown commit "${commitId}".`);
        return commitId;
      });
    }
    let experimentLinks: string[] = [];
    if (record.experimentIds !== undefined) {
      if (!Array.isArray(record.experimentIds) || record.experimentIds.length > 100) throw new Error(`${path}.experimentIds must be an array of up to 100 experiment ids.`);
      experimentLinks = record.experimentIds.map((item, linkIndex) => {
        const experimentId = nonEmpty(item, `${path}.experimentIds[${linkIndex}]`, 160);
        if (!experimentById.has(experimentId)) throw new Error(`${path}.experimentIds[${linkIndex}] references unknown experiment "${experimentId}".`);
        return experimentId;
      });
    }
    return { id, reviewer, comment, submittedBlockId, revisedBlockId, commitIds: [...new Set(commitLinks)], experimentIds: [...new Set(experimentLinks)] };
  });

  const rawDrafts = options.responseDrafts ?? [];
  if (!Array.isArray(rawDrafts)) throw new Error("responseDrafts must be an array when given.");
  if (rawDrafts.length > 1000) throw new Error("responseDrafts is limited to 1000 entries.");
  const draftIds = new Set<string>();
  const parsedDrafts = rawDrafts.map((raw, index) => {
    const path = `responseDrafts[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = optionalString(record.id, `${path}.id`, 160) ?? `draft-${index + 1}`;
    if (draftIds.has(id)) throw new Error(`Duplicate response draft id "${id}".`);
    draftIds.add(id);
    const commentId = nonEmpty(record.commentId, `${path}.commentId`, 160);
    if (!commentIds.has(commentId)) throw new Error(`${path}.commentId references unknown reviewer comment "${commentId}".`);
    const text = nonEmpty(record.text, `${path}.text`, 20000);
    const resolvedByAuthor = boolOrDefault(record.resolved, `${path}.resolved`, false);
    let citations: ResponseCitationInput[] = [];
    if (record.citations !== undefined) {
      if (!Array.isArray(record.citations) || record.citations.length > 100) throw new Error(`${path}.citations must be an array of up to 100 entries.`);
      citations = record.citations.map((rawCitation, citationIndex) => {
        const cp = `${path}.citations[${citationIndex}]`;
        if (!rawCitation || typeof rawCitation !== "object" || Array.isArray(rawCitation)) throw new Error(`${cp} must be an object.`);
        const cr = rawCitation as unknown as Record<string, unknown>;
        if (cr.kind !== "passage" && cr.kind !== "commit" && cr.kind !== "experiment") throw new Error(`${cp}.kind must be passage, commit or experiment.`);
        return { kind: cr.kind, ref: nonEmpty(cr.ref, `${cp}.ref`, 500) };
      });
    }
    return { id, commentId, text, resolvedByAuthor, citations };
  });

  const validateCitation = (citation: ResponseCitationInput): ReviewerDraftCitationReport => {
    if (citation.kind === "passage") {
      const match = /^(submitted|revised):(.+)$/.exec(citation.ref);
      if (!match) return { kind: "passage", ref: citation.ref, valid: false, label: null, reason: `Passage citation "${citation.ref}" must use submitted:<blockId> or revised:<blockId>.` };
      const side = match[1] as "submitted" | "revised";
      const blockId = match[2];
      const block = (side === "submitted" ? submittedBlockById : revisedBlockById).get(blockId);
      if (!block) return { kind: "passage", ref: citation.ref, valid: false, label: null, reason: `Cited ${side} passage "${blockId}" does not exist.` };
      return { kind: "passage", ref: citation.ref, valid: true, label: `${side} passage ${blockId} (p. ${block.page})`, reason: null };
    }
    if (citation.kind === "commit") {
      const commit = commitById.get(citation.ref);
      if (!commit) return { kind: "commit", ref: citation.ref, valid: false, label: null, reason: `Cited commit "${citation.ref}" does not exist.` };
      return { kind: "commit", ref: citation.ref, valid: true, label: `commit ${commit.id} ${commit.hash} (${commit.message})`, reason: null };
    }
    const experiment = experimentById.get(citation.ref);
    if (!experiment) return { kind: "experiment", ref: citation.ref, valid: false, label: null, reason: `Cited experiment "${citation.ref}" does not exist.` };
    return {
      kind: "experiment", ref: citation.ref, valid: true,
      label: `experiment ${experiment.id} (study ${experiment.studyId}, run ${experiment.runId}: ${experiment.summary})`, reason: null,
    };
  };
  const draftReports: ReviewerDraftReport[] = parsedDrafts.map(draft => {
    const citations = draft.citations.map(validateCitation);
    const issues: string[] = [];
    if (citations.length === 0) issues.push("Draft has no cited evidence.");
    for (const citation of citations) if (!citation.valid && citation.reason) issues.push(citation.reason);
    const evidenceComplete = citations.length > 0 && citations.every(citation => citation.valid);
    return {
      id: draft.id, commentId: draft.commentId, text: draft.text, resolvedByAuthor: draft.resolvedByAuthor,
      citations, evidenceComplete, valid: evidenceComplete, issues,
      requiresReview: true, submitted: false,
    };
  });

  const commentReports: ReviewerCommentReport[] = parsedComments.map(comment => {
    const submittedBlock = submittedBlockById.get(comment.submittedBlockId) as ParsedBlock;
    const revisedBlock = comment.revisedBlockId !== null
      ? revisedBlockById.get(comment.revisedBlockId) as ParsedBlock
      : revisedBlockById.get(comment.submittedBlockId) ?? null;
    const passageMissing = revisedBlock === null;
    const pageChanged = revisedBlock === null ? null : revisedBlock.page !== submittedBlock.page;
    const pageReference = {
      submittedPage: submittedBlock.page,
      revisedPage: revisedBlock?.page ?? null,
      revisedBlockId: revisedBlock?.id ?? null,
      pageChanged,
      reason: passageMissing ? `Passage "${comment.submittedBlockId}" was not found in revised revision "${revisedRevision}".` : null,
    };
    const drafts = draftReports.filter(draft => draft.commentId === comment.id);
    const unresolvedReasons: string[] = [];
    if (passageMissing) unresolvedReasons.push(pageReference.reason as string);
    if (drafts.length === 0) unresolvedReasons.push("No response draft has been prepared.");
    else {
      const resolvedDrafts = drafts.filter(draft => draft.resolvedByAuthor);
      if (resolvedDrafts.length === 0) unresolvedReasons.push("Response draft(s) are not marked resolved by the author.");
      else if (!resolvedDrafts.some(draft => draft.evidenceComplete)) {
        const issues = [...new Set(resolvedDrafts.flatMap(draft => draft.issues))];
        unresolvedReasons.push(`Draft marked resolved has incomplete evidence citations: ${issues.join(" ")}`);
      }
    }
    const resolved = !passageMissing && drafts.some(draft => draft.resolvedByAuthor && draft.evidenceComplete);
    const status: ReviewerCommentReport["status"] = resolved ? "resolved" : drafts.length > 0 ? "draft" : "open";
    return {
      id: comment.id, reviewer: comment.reviewer, comment: comment.comment,
      submittedPassage: submittedBlock, revisedPassage: revisedBlock, pageReference,
      passageMissing, textChanged: revisedBlock !== null && revisedBlock.text !== submittedBlock.text,
      linkedCommits: comment.commitIds.map(id => commitById.get(id) as ParsedCommit),
      linkedExperiments: comment.experimentIds.map(id => experimentById.get(id) as ParsedExperiment),
      drafts, status, resolved, unresolvedReasons,
    };
  });

  const paginationChanges = commentReports
    .filter(comment => comment.pageReference.pageChanged !== false)
    .map(comment => ({
      commentId: comment.id, submittedBlockId: comment.submittedPassage.id,
      submittedPage: comment.submittedPassage.page, revisedPage: comment.revisedPassage?.page ?? null,
      revisedBlockId: comment.revisedPassage?.id ?? null,
      change: comment.passageMissing ? "missing" as const : "moved" as const,
      pageChanged: comment.pageReference.pageChanged,
      reason: comment.pageReference.reason,
      unresolved: !comment.resolved,
    }));
  const unresolvedCommentIds = commentReports.filter(comment => !comment.resolved).map(comment => comment.id);
  const unresolvedAfterPaginationChange = paginationChanges.filter(change => change.unresolved).map(change => change.commentId);
  const allCitations = draftReports.flatMap(draft => draft.citations);
  const summary = {
    commentCount: commentReports.length,
    draftCount: draftReports.length,
    validDraftCount: draftReports.filter(draft => draft.valid).length,
    resolvedCommentCount: commentReports.filter(comment => comment.resolved).length,
    unresolvedCommentCount: unresolvedCommentIds.length,
    paginationChangedCommentCount: commentReports.filter(comment => comment.pageReference.pageChanged === true).length,
    passageMissingCount: commentReports.filter(comment => comment.passageMissing).length,
    unresolvedAfterPaginationChangeCount: unresolvedAfterPaginationChange.length,
    linkedCommitCount: new Set(commentReports.flatMap(comment => comment.linkedCommits.map(commit => commit.id))).size,
    linkedExperimentCount: new Set(commentReports.flatMap(comment => comment.linkedExperiments.map(experiment => experiment.id))).size,
    citationCount: allCitations.length,
    validCitationCount: allCitations.filter(citation => citation.valid).length,
    invalidCitationCount: allCitations.filter(citation => !citation.valid).length,
  };

  // Response letter (Markdown + escaped self-contained HTML).
  const md: string[] = [];
  md.push(`# Response to reviewers${manuscriptId ? ` — ${manuscriptId}` : ""}`);
  md.push("");
  md.push(`- Submitted revision: ${submittedRevision} (immutable snapshot digest ${submittedDigest})`);
  md.push(`- Revised revision: ${revisedRevision}`);
  md.push(`- Reviewer comments: ${summary.commentCount}; resolved: ${summary.resolvedCommentCount}; unresolved: ${summary.unresolvedCommentCount}`);
  md.push(`- Unresolved after pagination changes: ${unresolvedAfterPaginationChange.length > 0 ? unresolvedAfterPaginationChange.join(", ") : "none"}`);
  md.push("");
  md.push("## Summary of unresolved comments");
  if (unresolvedCommentIds.length === 0) md.push("All reviewer comments are resolved by author-confirmed drafts with complete evidence citations.");
  else for (const comment of commentReports.filter(item => !item.resolved)) md.push(`- **${comment.id}**: ${comment.unresolvedReasons.join(" ")}`);
  md.push("");
  for (const comment of commentReports) {
    md.push(`## Comment ${comment.id}${comment.reviewer ? ` — ${comment.reviewer}` : ""}`);
    md.push("");
    md.push("### Reviewer comment");
    for (const line of comment.comment.split(/\r?\n/)) md.push(`> ${line}`);
    md.push("");
    md.push(`Submitted passage: ${comment.submittedPassage.id}, page ${comment.submittedPassage.page}${comment.submittedPassage.section ? ` (${comment.submittedPassage.section})` : ""}`);
    if (comment.revisedPassage) md.push(`Revised passage: ${comment.revisedPassage.id}, page ${comment.revisedPassage.page}${comment.revisedPassage.page !== comment.submittedPassage.page ? ` (moved from page ${comment.submittedPassage.page})` : ""}`);
    else md.push(`Revised passage: UNRESOLVED — ${comment.pageReference.reason}`);
    if (comment.linkedCommits.length > 0) md.push(`Linked commits: ${comment.linkedCommits.map(commit => `${commit.id} (${commit.hash}) ${commit.message}`).join("; ")}`);
    if (comment.linkedExperiments.length > 0) md.push(`Linked experiments: ${comment.linkedExperiments.map(experiment => `${experiment.id} [study ${experiment.studyId}, run ${experiment.runId}${experiment.verdict ? `, ${experiment.verdict}` : ""}] ${experiment.summary}`).join("; ")}`);
    md.push(`Status: ${comment.status.toUpperCase()}${comment.resolved ? "" : ` — ${comment.unresolvedReasons.join(" ")}`}`);
    md.push("");
    if (comment.drafts.length === 0) md.push("[No response draft yet]");
    else for (const draft of comment.drafts) {
      md.push(`### Response draft ${draft.id}`);
      md.push("");
      md.push(draft.text);
      md.push("");
      md.push(`- Resolved by author: ${draft.resolvedByAuthor ? "yes" : "no"}`);
      md.push(`- Evidence complete: ${draft.evidenceComplete ? "yes" : "no"}${draft.issues.length > 0 ? ` (${draft.issues.join(" ")})` : ""}`);
      if (draft.citations.length === 0) md.push("- Cited evidence: none");
      else for (const citation of draft.citations) md.push(`- Cited evidence: ${citation.label ?? citation.ref}${citation.valid ? "" : ` [INVALID: ${citation.reason}]`}`);
      md.push("");
    }
  }
  const markdown = md.join("\n").trimEnd();

  const html: string[] = [];
  html.push("<!doctype html>");
  html.push('<html lang="en">');
  html.push(`<head><meta charset="utf-8"><title>Response to reviewers${manuscriptId ? ` — ${escapeHtml(manuscriptId)}` : ""}</title></head>`);
  html.push("<body>");
  html.push(`<article>`);
  html.push(`<h1>Response to reviewers${manuscriptId ? ` — ${escapeHtml(manuscriptId)}` : ""}</h1>`);
  html.push(`<ul>`);
  html.push(`<li>Submitted revision: ${escapeHtml(submittedRevision)} (immutable snapshot digest ${escapeHtml(submittedDigest)})</li>`);
  html.push(`<li>Revised revision: ${escapeHtml(revisedRevision)}</li>`);
  html.push(`<li>Reviewer comments: ${summary.commentCount}; resolved: ${summary.resolvedCommentCount}; unresolved: ${summary.unresolvedCommentCount}</li>`);
  html.push(`<li>Unresolved after pagination changes: ${escapeHtml(unresolvedAfterPaginationChange.length > 0 ? unresolvedAfterPaginationChange.join(", ") : "none")}</li>`);
  html.push(`</ul>`);
  html.push(`<h2>Summary of unresolved comments</h2>`);
  if (unresolvedCommentIds.length === 0) html.push(`<p>All reviewer comments are resolved by author-confirmed drafts with complete evidence citations.</p>`);
  else {
    html.push("<ul>");
    for (const comment of commentReports.filter(item => !item.resolved)) html.push(`<li><strong>${escapeHtml(comment.id)}</strong>: ${escapeHtml(comment.unresolvedReasons.join(" "))}</li>`);
    html.push("</ul>");
  }
  for (const comment of commentReports) {
    html.push(`<section id="comment-${escapeHtml(comment.id)}">`);
    html.push(`<h2>Comment ${escapeHtml(comment.id)}${comment.reviewer ? ` — ${escapeHtml(comment.reviewer)}` : ""}</h2>`);
    html.push(`<h3>Reviewer comment</h3>`);
    html.push(`<blockquote>${escapeHtml(comment.comment).replace(/\r?\n/g, "<br>")}</blockquote>`);
    html.push(`<p>Submitted passage: ${escapeHtml(comment.submittedPassage.id)}, page ${comment.submittedPassage.page}${comment.submittedPassage.section ? ` (${escapeHtml(comment.submittedPassage.section)})` : ""}</p>`);
    if (comment.revisedPassage) html.push(`<p>Revised passage: ${escapeHtml(comment.revisedPassage.id)}, page ${comment.revisedPassage.page}${comment.revisedPassage.page !== comment.submittedPassage.page ? ` (moved from page ${comment.submittedPassage.page})` : ""}</p>`);
    else html.push(`<p>Revised passage: UNRESOLVED — ${escapeHtml(comment.pageReference.reason ?? "")}</p>`);
    if (comment.linkedCommits.length > 0) html.push(`<p>Linked commits: ${escapeHtml(comment.linkedCommits.map(commit => `${commit.id} (${commit.hash}) ${commit.message}`).join("; "))}</p>`);
    if (comment.linkedExperiments.length > 0) html.push(`<p>Linked experiments: ${escapeHtml(comment.linkedExperiments.map(experiment => `${experiment.id} [study ${experiment.studyId}, run ${experiment.runId}${experiment.verdict ? `, ${experiment.verdict}` : ""}] ${experiment.summary}`).join("; "))}</p>`);
    html.push(`<p>Status: ${comment.status.toUpperCase()}${comment.resolved ? "" : ` — ${escapeHtml(comment.unresolvedReasons.join(" "))}`}</p>`);
    if (comment.drafts.length === 0) html.push(`<p>[No response draft yet]</p>`);
    else for (const draft of comment.drafts) {
      html.push(`<h3>Response draft ${escapeHtml(draft.id)}</h3>`);
      html.push(htmlLines(draft.text.split(/\r?\n/)));
      html.push(`<ul>`);
      html.push(`<li>Resolved by author: ${draft.resolvedByAuthor ? "yes" : "no"}</li>`);
      html.push(`<li>Evidence complete: ${draft.evidenceComplete ? "yes" : "no"}${draft.issues.length > 0 ? ` (${escapeHtml(draft.issues.join(" "))})` : ""}</li>`);
      if (draft.citations.length === 0) html.push(`<li>Cited evidence: none</li>`);
      else for (const citation of draft.citations) html.push(`<li>Cited evidence: ${escapeHtml(citation.label ?? citation.ref)}${citation.valid ? "" : ` [INVALID: ${escapeHtml(citation.reason ?? "")}]`}</li>`);
      html.push(`</ul>`);
    }
    html.push(`</section>`);
  }
  html.push("</article>");
  html.push("</body>");
  html.push("</html>");
  const htmlOutput = html.join("\n");

  const findings: string[] = [];
  findings.push(`Reviewer response workspace${manuscriptId ? ` for "${manuscriptId}"` : ""}: submitted revision "${submittedRevision}" preserved as immutable snapshot ${submittedDigest.slice(0, 12)}… (${submittedBlocks.length} block(s)); revised revision "${revisedRevision}" has ${revisedBlocks.length} block(s); ${summary.commentCount} comment(s), ${summary.draftCount} draft(s), ${summary.resolvedCommentCount} resolved, ${summary.unresolvedCommentCount} unresolved.`);
  for (const change of paginationChanges) {
    findings.push(`Pagination change for comment "${change.commentId}": submitted passage "${change.submittedBlockId}" page ${change.submittedPage} ${change.change === "missing" ? `is missing in the revised manuscript${change.reason ? ` (${change.reason})` : ""}` : `moved to page ${change.revisedPage} (block ${change.revisedBlockId})`}${change.unresolved ? " and remains unresolved." : " and is resolved."}`);
  }
  for (const comment of commentReports) {
    if (!comment.resolved) findings.push(`Unresolved reviewer comment "${comment.id}" (${comment.status}): ${comment.unresolvedReasons.join(" ")}`);
    else findings.push(`Reviewer comment "${comment.id}" resolved by author-confirmed draft with complete evidence citations.`);
  }
  for (const draft of draftReports) {
    if (!draft.valid) findings.push(`Response draft "${draft.id}" for comment "${draft.commentId}" has incomplete evidence: ${draft.issues.join(" ")}`);
  }
  if (unresolvedAfterPaginationChange.length > 0) findings.push(`Unresolved comments affected by pagination changes: ${unresolvedAfterPaginationChange.join(", ")}.`);
  findings.push(`Response letter prepared (Markdown and escaped HTML) for author review; submitted=${false}, requiresAuthorReview=${true}.`);

  return {
    version: 1, manuscriptId,
    submittedSnapshot: {
      revision: submittedRevision, digest: submittedDigest, blockCount: submittedBlocks.length,
      pages: [...new Set(submittedBlocks.map(block => block.page))].sort((a, b) => a - b),
      preserved: true,
      immutableNote: "The submitted revision snapshot and digest are immutable; comments, revised pagination and drafts never modify it.",
      blocks: submittedBlocks,
    },
    revised: { revision: revisedRevision, blockCount: revisedBlocks.length, pages: [...new Set(revisedBlocks.map(block => block.page))].sort((a, b) => a - b) },
    comments: commentReports, commits, experiments, drafts: draftReports, paginationChanges,
    unresolvedCommentIds, unresolvedAfterPaginationChange,
    responseLetter: { markdown, html: htmlOutput },
    summary, requiresAuthorReview: true, submitted: false, submissionStatus: "draft", executionAllowed: false,
    findings,
    formula: `submittedSnapshot.digest = SHA-256 of canonical JSON of {revision, blocks[{id,page,text,section}]} in submitted order; the snapshot is never modified by revised data or comments. Each comment links to its submittedBlockId and resolves revised passage by explicit revisedBlockId when supplied else the same block id in the revised manuscript. pageReference.revisedPage = revised block page or null when missing; pageChanged = revisedPage != submittedPage (null when missing); paginationChanges lists comments with pageChanged !== false (moved or missing) and marks unresolved = !comment.resolved. Draft citations validate: passage refs exactly "submitted:<blockId>" or "revised:<blockId>" must exist in that revision; commit refs must equal a supplied commit id; experiment refs must equal a supplied experiment id. A draft is valid/evidenceComplete only when it has at least one citation and every citation is valid. A comment is resolved only when its revised passage exists and at least one draft has resolved=true with evidenceComplete; otherwise status is draft when drafts exist or open when none, and unresolvedReasons list passage/draft/citation causes. summary counts comments/drafts/resolutions/pagination/missing passages/unresolved-after-pagination/linked commits and experiments/citations. The response letter embeds the submitted digest, revised page references, linked evidence, draft texts and unresolved statuses, with HTML-escaped user content.`,
    assumptions: [
      "Submitted/revised blocks, reviewer comments, commit/experiment records, links and response drafts are explicit caller-supplied records; the tool reads no manuscript files, creates no commits, runs no experiments, edits no source and never submits a response letter.",
      "The submitted snapshot digest is computed from the supplied revision text/blocks in order and is preserved in the output; it is an audit fingerprint, not an immutable version-control commit or external timestamp. Revised pagination is mapped only by explicit block identities (same id or revisedBlockId); quote-based passage tracking is not inferred.",
      "Passage citations use the documented submitted:<blockId>/revised:<blockId> notation, commit/experiment citations refer to explicit supplied ids, and citation validity is referential only (existence in the supplied records), not a semantic check that the evidence supports the draft wording. A draft with no citations or any invalid citation is evidenceComplete=false and cannot resolve a comment.",
      "A comment remains unresolved if its revised passage is missing, no draft exists, drafts lack resolved=true, or the resolved draft lacks complete valid evidence; resolved=true is the author's explicit confirmation and the tool never sets it automatically. Linked commits/experiments come from comment.commitIds/comment.experimentIds; missing ids are validation errors.",
      "The response letter Markdown/HTML is a rendering of supplied records for author review (requiresAuthorReview=true, submitted=false, submissionStatus='draft'); HTML escapes all user text and contains no scripts, external assets or automatic submission action.",
    ],
    exclusions: [
      "No document comparison, quote matching, automatic passage relocation across pagination, diff generation or bidirectional GitHub/PR review integration is performed; if revisedBlockId is omitted the tool only checks whether the same block id exists in the revised manuscript.",
      "No review workflow state machine, reviewer identity verification, email/portal submission, response-letter file export to disk, commit/experiment execution or evidence rescanning occurs; commits/experiments are trusted summaries and their hashes/digests are not validated against a repository or study store.",
      "Citation validity checks identifiers only and cannot detect a passage or commit that exists but does not support the draft; invalid/missing citation wording is advisory and the author must correct text, evidence or resolution flags.",
      "The output letter is not a journal-specific template, does not track page numbers beyond declared block pages, does not reconcile reviewer comment threads/replies, and escaping in HTML prevents markup injection but does not redact secrets or sensitive content in supplied comment/draft text.",
    ],
  };
}

export function reviewerResponseTool(): AppTool {
  return {
    name: "app__run_reviewer_response",
    description:
      "Read-only reviewer-response workspace over explicit submitted/revised manuscript blocks, reviewer comments, linked commits/experiments and response drafts. Preserves an immutable hashed submitted snapshot, maps each comment to submitted and revised passages/page references, links explicit commit and experiment evidence, validates draft passage/commit/experiment citations and author-confirmed resolution, flags unresolved comments after pagination changes or missing passages, and renders an escaped Markdown/HTML response letter for author review. Never edits files, creates commits or submits anything.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["submitted", "revised", "reviewerComments"],
      properties: {
        manuscriptId: { type: "string", minLength: 1 },
        submitted: {
          type: "object", additionalProperties: false, required: ["revision", "blocks"],
          properties: {
            revision: { type: "string", minLength: 1 },
            blocks: {
              type: "array", minItems: 1, maxItems: 5000,
              items: { type: "object", additionalProperties: false, required: ["id", "page", "text"], properties: { id: { type: "string", minLength: 1 }, page: { type: "integer", minimum: 1 }, text: { type: "string", minLength: 1 }, section: { type: "string", minLength: 1 } } },
            },
          },
        },
        revised: {
          type: "object", additionalProperties: false, required: ["revision", "blocks"],
          properties: {
            revision: { type: "string", minLength: 1 },
            blocks: {
              type: "array", minItems: 1, maxItems: 5000,
              items: { type: "object", additionalProperties: false, required: ["id", "page", "text"], properties: { id: { type: "string", minLength: 1 }, page: { type: "integer", minimum: 1 }, text: { type: "string", minLength: 1 }, section: { type: "string", minLength: 1 } } },
            },
          },
        },
        reviewerComments: {
          type: "array", minItems: 1, maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "comment", "submittedBlockId"],
            properties: {
              id: { type: "string", minLength: 1 }, reviewer: { type: "string", minLength: 1 }, comment: { type: "string", minLength: 1 },
              submittedBlockId: { type: "string", minLength: 1 }, revisedBlockId: { type: "string", minLength: 1 },
              commitIds: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
              experimentIds: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
            },
          },
        },
        commits: {
          type: "array", maxItems: 2000,
          items: { type: "object", additionalProperties: false, required: ["id", "hash", "message"], properties: { id: { type: "string", minLength: 1 }, hash: { type: "string", minLength: 1 }, message: { type: "string", minLength: 1 }, files: { type: "array", maxItems: 1000, items: { type: "string", minLength: 1 } } } },
        },
        experiments: {
          type: "array", maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "studyId", "runId", "summary"],
            properties: { id: { type: "string", minLength: 1 }, studyId: { type: "string", minLength: 1 }, runId: { type: "string", minLength: 1 }, summary: { type: "string", minLength: 1 }, verdict: { type: "string", enum: ["pass", "fail", "marginal", "not-assessed"] }, digest: { type: "string", minLength: 1 } },
          },
        },
        responseDrafts: {
          type: "array", maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["commentId", "text"],
            properties: {
              id: { type: "string", minLength: 1 }, commentId: { type: "string", minLength: 1 }, text: { type: "string", minLength: 1 }, resolved: { type: "boolean" },
              citations: {
                type: "array", maxItems: 100,
                items: { type: "object", additionalProperties: false, required: ["kind", "ref"], properties: { kind: { type: "string", enum: ["passage", "commit", "experiment"] }, ref: { type: "string", minLength: 1 } } },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateReviewerResponse(args as unknown as ReviewerResponseOptions),
  };
}
