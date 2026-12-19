/**
 * Stale evidence detection in Markdown and LaTeX manuscripts (pure,
 * Electron-free).
 *
 * Tracks references to generated tables, figures and scalar values, resolving
 * logical evidence ids/labels/paths against declarations that carry source
 * presence, recipe revisions, run supersession and deliberate-freeze status.
 * Distinguishes missing sources, changed recipes, superseded runs, frozen
 * results and unresolved references; lists affected passages with line/column
 * context and review-required replacement suggestions for the current text,
 * while preserving an optional submitted snapshot as an immutable separate
 * digest. Never edits documents or writes anything.
 */
import { createHash } from "node:crypto";
import type { AppTool } from "../chat/appTools";

export interface ManuscriptEvidenceInput {
  id: string;
  kind: "table" | "figure" | "scalar";
  label?: string;
  path?: string;
  sourcePresent?: boolean;
  recipe?: { name?: string; revision: string; currentRevision?: string };
  run?: { id?: string; status?: "current" | "superseded"; supersededBy?: string };
  frozen?: boolean;
  frozenReason?: string;
  frozenRevision?: string;
  currentDisplay?: string;
  currentPath?: string;
  currentLabel?: string;
}
export interface ManuscriptDocumentInput {
  path: string;
  format?: "markdown" | "latex";
  text: string;
  submittedText?: string;
}
export interface ManuscriptStalenessOptions {
  documents: ManuscriptDocumentInput[];
  evidence: ManuscriptEvidenceInput[];
}

export type EvidenceStatus = "current" | "missing-source" | "changed-recipe" | "superseded-run" | "deliberately-frozen";

export interface ManuscriptReference {
  evidenceId: string | null;
  referenceKind: "markdown-token" | "markdown-link" | "latex-ref" | "latex-include" | "latex-evid";
  rawMatch: string;
  targetText: string;
  replacementScope: "token" | "target";
  start: number;
  end: number;
  line: number;
  column: number;
  status: EvidenceStatus | "unresolved-reference";
  stale: boolean;
  issues: string[];
  reasons: string[];
  suggestedReplacement: string | null;
  contextLine: string;
}
export interface ManuscriptDocumentReport {
  path: string;
  format: "markdown" | "latex";
  currentDigest: string;
  referenceCount: number;
  references: ManuscriptReference[];
  affectedPassages: Array<ManuscriptReference & { documentPath: string }>;
  proposedReplacements: Array<{
    documentPath: string; line: number; column: number; evidenceId: string | null;
    referenceKind: ManuscriptReference["referenceKind"]; rawMatch: string;
    replacementScope: "token" | "target"; from: string; to: string;
    reason: string; requiresReview: true;
  }>;
  submittedSnapshot: {
    digest: string; textLength: number; referenceCount: number; preserved: true; note: string;
  } | null;
}
export interface ManuscriptEvidenceReport {
  id: string; kind: "table" | "figure" | "scalar"; label: string | null; path: string | null;
  status: EvidenceStatus; stale: boolean; issues: string[]; reasons: string[];
}
export interface ManuscriptStalenessReport {
  version: 1;
  documents: ManuscriptDocumentReport[];
  evidence: ManuscriptEvidenceReport[];
  summary: {
    documentCount: number; referenceCount: number; affectedReferenceCount: number;
    currentReferenceCount: number; frozenReferenceCount: number; unresolvedReferenceCount: number;
    missingSourceCount: number; changedRecipeCount: number; supersededRunCount: number;
    proposedReplacementCount: number; submittedSnapshotsPreserved: number;
  };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const roundDigest = (text: string): string => createHash("sha256").update(text).digest("hex");
const parseString = (value: unknown, path: string, maxLength = 500): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const parseOptionalString = (value: unknown, path: string, maxLength = 500): string | null => {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
};
const normalizeTargetPath = (value: string): string => value.trim().replace(/\\/g, "/").replace(/^\.\//, "");
function lineColumnAt(text: string, index: number): { line: number; column: number; lineText: string } {
  const before = text.slice(0, index);
  const lines = before.split("\n");
  const line = lines.length;
  const column = lines[lines.length - 1].length + 1;
  const lineText = text.split("\n")[line - 1] ?? "";
  return { line, column, lineText: lineText.trim().slice(0, 240) };
}

interface RawRef { start: number; end: number; raw: string; referenceKind: ManuscriptReference["referenceKind"]; targetText: string; replacementScope: "token" | "target"; }
function scanReferences(text: string, format: "markdown" | "latex"): RawRef[] {
  const refs: RawRef[] = [];
  const addRegex = (regex: RegExp, kind: ManuscriptReference["referenceKind"], scope: "token" | "target", targetGroup: number) => {
    for (const match of text.matchAll(regex)) {
      const raw = match[0];
      const targetText = (match[targetGroup] ?? "").trim();
      if (!targetText) continue;
      refs.push({ start: match.index ?? 0, end: (match.index ?? 0) + raw.length, raw, referenceKind: kind, targetText, replacementScope: scope });
    }
  };
  if (format === "markdown") {
    addRegex(/\{\{\s*([A-Za-z0-9_.:-]+)\s*\}\}/g, "markdown-token", "token", 1);
    addRegex(/(!?\[[^\]]*\]\()([^)\s]+)(\s+"[^"]*")?\)/g, "markdown-link", "target", 2);
  } else {
    addRegex(/\\(?:ref|autoref|cref|Cref|eqref)\{([^{}]+)\}/g, "latex-ref", "target", 1);
    addRegex(/\\(?:includegraphics(?:\[[^\]]*\])?|input|include)\{([^{}]+)\}/g, "latex-include", "target", 1);
    addRegex(/\\(?:evid|evidence|scalar)\{([^{}]+)\}/g, "latex-evid", "token", 1);
  }
  refs.sort((a, b) => a.start - b.start || a.end - b.end);
  const dedup: RawRef[] = [];
  for (const ref of refs) {
    if (dedup.some(existing => existing.start === ref.start && existing.end === ref.end)) continue;
    dedup.push(ref);
  }
  return dedup;
}

export function evaluateManuscriptStaleness(options: ManuscriptStalenessOptions): ManuscriptStalenessReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Manuscript-staleness arguments must be an object.");
  if (!Array.isArray(options.evidence)) throw new Error("evidence must be an array.");
  if (options.evidence.length > 2000) throw new Error("evidence is limited to 2000 entries.");
  const evidenceIds = new Set<string>();
  const evidenceById = new Map<string, ManuscriptEvidenceReport>();
  const rawEvidenceById = new Map<string, ManuscriptEvidenceInput>();
  const evidenceReports: ManuscriptEvidenceReport[] = [];
  for (let index = 0; index < options.evidence.length; index++) {
    const path = `evidence[${index}]`;
    const raw = options.evidence[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 120);
    if (evidenceIds.has(id)) throw new Error(`Duplicate evidence id "${id}".`);
    evidenceIds.add(id);
    if (!["table", "figure", "scalar"].includes(record.kind as string)) throw new Error(`${path}.kind must be table, figure or scalar.`);
    const kind = record.kind as "table" | "figure" | "scalar";
    const label = parseOptionalString(record.label, `${path}.label`, 200);
    const sourcePath = parseOptionalString(record.path, `${path}.path`, 300);
    let sourcePresent = true;
    if (record.sourcePresent !== undefined) {
      if (typeof record.sourcePresent !== "boolean") throw new Error(`${path}.sourcePresent must be a boolean when given.`);
      sourcePresent = record.sourcePresent;
    }
    let recipe: ManuscriptEvidenceInput["recipe"];
    if (record.recipe !== undefined) {
      if (!record.recipe || typeof record.recipe !== "object" || Array.isArray(record.recipe)) throw new Error(`${path}.recipe must be an object when given.`);
      const r = record.recipe as unknown as Record<string, unknown>;
      recipe = {
        revision: parseString(r.revision, `${path}.recipe.revision`, 160),
        ...(r.name !== undefined ? { name: parseString(r.name, `${path}.recipe.name`, 160) } : {}),
        ...(r.currentRevision !== undefined ? { currentRevision: parseString(r.currentRevision, `${path}.recipe.currentRevision`, 160) } : {}),
      };
    }
    let run: ManuscriptEvidenceInput["run"];
    if (record.run !== undefined) {
      if (!record.run || typeof record.run !== "object" || Array.isArray(record.run)) throw new Error(`${path}.run must be an object when given.`);
      const r = record.run as unknown as Record<string, unknown>;
      if (r.status !== undefined && r.status !== "current" && r.status !== "superseded") throw new Error(`${path}.run.status must be current or superseded when given.`);
      run = {
        ...(r.id !== undefined ? { id: parseString(r.id, `${path}.run.id`, 160) } : {}),
        ...(r.status !== undefined ? { status: r.status as "current" | "superseded" } : {}),
        ...(r.supersededBy !== undefined ? { supersededBy: parseString(r.supersededBy, `${path}.run.supersededBy`, 160) } : {}),
      };
    }
    let frozen = false;
    if (record.frozen !== undefined) {
      if (typeof record.frozen !== "boolean") throw new Error(`${path}.frozen must be a boolean when given.`);
      frozen = record.frozen;
    }
    const frozenReason = parseOptionalString(record.frozenReason, `${path}.frozenReason`, 240);
    const frozenRevision = parseOptionalString(record.frozenRevision, `${path}.frozenRevision`, 160);
    const currentDisplay = parseOptionalString(record.currentDisplay, `${path}.currentDisplay`, 500);
    const currentPath = parseOptionalString(record.currentPath, `${path}.currentPath`, 400);
    const currentLabel = parseOptionalString(record.currentLabel, `${path}.currentLabel`, 200);
    const parsed: ManuscriptEvidenceInput = {
      id, kind, ...(label ? { label } : {}), ...(sourcePath ? { path: sourcePath } : {}), sourcePresent,
      ...(recipe ? { recipe } : {}), ...(run ? { run } : {}), frozen,
      ...(frozenReason ? { frozenReason } : {}), ...(frozenRevision ? { frozenRevision } : {}),
      ...(currentDisplay ? { currentDisplay } : {}), ...(currentPath ? { currentPath } : {}), ...(currentLabel ? { currentLabel } : {}),
    };
    rawEvidenceById.set(id, parsed);

    const issues: string[] = [];
    const reasons: string[] = [];
    const recipeChanged = recipe?.currentRevision !== undefined && recipe.currentRevision !== recipe.revision;
    const runSuperseded = run?.status === "superseded" || Boolean(run?.supersededBy);
    let status: EvidenceStatus;
    if (!sourcePresent) {
      status = "missing-source";
      issues.push("missing-source");
      reasons.push(`Source "${sourcePath ?? id}" is missing.`);
    } else if (frozen) {
      status = "deliberately-frozen";
      reasons.push(`Deliberately frozen at revision ${frozenRevision ?? recipe?.revision ?? "unspecified"}${frozenReason ? ` (${frozenReason})` : ""}; preserved without treating as stale.`);
    } else if (recipeChanged) {
      status = "changed-recipe";
      issues.push("changed-recipe");
      reasons.push(`Recipe revision changed from ${recipe?.revision} to ${recipe?.currentRevision}.`);
      if (runSuperseded) {
        issues.push("superseded-run");
        reasons.push(`Run ${run?.id ?? "unknown"} is superseded${run?.supersededBy ? ` by ${run.supersededBy}` : ""}.`);
      }
    } else if (runSuperseded) {
      status = "superseded-run";
      issues.push("superseded-run");
      reasons.push(`Run ${run?.id ?? "unknown"} is superseded${run?.supersededBy ? ` by ${run.supersededBy}` : ""}.`);
    } else {
      status = "current";
    }
    const stale = status === "missing-source" || status === "changed-recipe" || status === "superseded-run";
    const report: ManuscriptEvidenceReport = {
      id, kind, label, path: sourcePath, status, stale, issues, reasons,
    };
    evidenceReports.push(report);
    evidenceById.set(id, report);
  }

  if (!Array.isArray(options.documents) || options.documents.length < 1) throw new Error("documents needs at least one document.");
  if (options.documents.length > 200) throw new Error("documents is limited to 200 entries.");
  const documentPaths = new Set<string>();
  const parsedDocuments = options.documents.map((raw, index) => {
    const path = `documents[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const docPath = parseString(record.path, `${path}.path`, 300);
    if (documentPaths.has(docPath)) throw new Error(`Duplicate document path "${docPath}".`);
    documentPaths.add(docPath);
    let format = record.format;
    if (format === undefined) {
      const lower = docPath.toLowerCase();
      if (lower.endsWith(".md") || lower.endsWith(".markdown")) format = "markdown";
      else if (lower.endsWith(".tex") || lower.endsWith(".latex")) format = "latex";
      else throw new Error(`${path}.format is required for "${docPath}" (cannot infer from extension).`);
    }
    if (format !== "markdown" && format !== "latex") throw new Error(`${path}.format must be markdown or latex.`);
    if (typeof record.text !== "string") throw new Error(`${path}.text must be a string.`);
    if (record.text.length > 5_000_000) throw new Error(`${path}.text is limited to 5000000 characters.`);
    let submittedText: string | null = null;
    if (record.submittedText !== undefined) {
      if (typeof record.submittedText !== "string") throw new Error(`${path}.submittedText must be a string when given.`);
      if (record.submittedText.length > 5_000_000) throw new Error(`${path}.submittedText is limited to 5000000 characters.`);
      submittedText = record.submittedText;
    }
    return { path: docPath, format: format as "markdown" | "latex", text: record.text as string, submittedText };
  });

  const lookupEvidence = (ref: RawRef): ManuscriptEvidenceInput | null => {
    const target = ref.targetText.trim();
    if (ref.referenceKind === "markdown-token" || ref.referenceKind === "latex-evid") {
      return rawEvidenceById.get(target) ?? null;
    }
    if (ref.referenceKind === "latex-ref") {
      return options.evidence.find(item => item.label === target || item.id === target) ?? null;
    }
    const normalized = normalizeTargetPath(target);
    return options.evidence.find(item => item.path !== undefined && normalizeTargetPath(item.path) === normalized) ?? null;
  };

  const documents: ManuscriptDocumentReport[] = [];
  const allAffected: Array<ManuscriptReference & { documentPath: string }> = [];
  const allProposed: ManuscriptDocumentReport["proposedReplacements"] = [];
  const findings: string[] = [];
  const submittedNotes: string[] = [];
  for (const doc of parsedDocuments) {
    const rawRefs = scanReferences(doc.text, doc.format);
    const references: ManuscriptReference[] = rawRefs.map(rawRef => {
      const evidence = lookupEvidence(rawRef);
      const pos = lineColumnAt(doc.text, rawRef.start);
      if (!evidence) {
        const reason = `Reference target "${rawRef.targetText}" does not resolve to any declared evidence.`;
        return {
          evidenceId: null, referenceKind: rawRef.referenceKind, rawMatch: rawRef.raw, targetText: rawRef.targetText,
          replacementScope: rawRef.replacementScope, start: rawRef.start, end: rawRef.end,
          line: pos.line, column: pos.column, status: "unresolved-reference", stale: true,
          issues: ["unresolved-reference"], reasons: [reason], suggestedReplacement: null, contextLine: pos.lineText,
        };
      }
      const report = evidenceById.get(evidence.id) as ManuscriptEvidenceReport;
      const stale = report.stale;
      let suggestedReplacement: string | null = null;
      if (stale) {
        if (rawRef.replacementScope === "token") suggestedReplacement = evidence.currentDisplay ?? null;
        else if (rawRef.referenceKind === "markdown-link" || rawRef.referenceKind === "latex-include") suggestedReplacement = evidence.currentPath ?? null;
        else suggestedReplacement = evidence.currentLabel ?? null;
      }
      return {
        evidenceId: evidence.id, referenceKind: rawRef.referenceKind, rawMatch: rawRef.raw, targetText: rawRef.targetText,
        replacementScope: rawRef.replacementScope, start: rawRef.start, end: rawRef.end,
        line: pos.line, column: pos.column, status: report.status, stale,
        issues: [...report.issues], reasons: [...report.reasons], suggestedReplacement, contextLine: pos.lineText,
      };
    });
    const affectedPassages = references.filter(ref => ref.stale).map(ref => ({ ...ref, documentPath: doc.path }));
    const proposedReplacements: ManuscriptDocumentReport["proposedReplacements"] = affectedPassages
      .filter(ref => ref.suggestedReplacement !== null)
      .map(ref => ({
        documentPath: doc.path, line: ref.line, column: ref.column, evidenceId: ref.evidenceId,
        referenceKind: ref.referenceKind, rawMatch: ref.rawMatch, replacementScope: ref.replacementScope,
        from: ref.targetText, to: ref.suggestedReplacement as string,
        reason: ref.reasons.join(" "), requiresReview: true as const,
      }));
    allAffected.push(...affectedPassages);
    allProposed.push(...proposedReplacements);
    let submittedSnapshot: ManuscriptDocumentReport["submittedSnapshot"] = null;
    if (doc.submittedText !== null) {
      const submittedDigest = roundDigest(doc.submittedText);
      const submittedRefs = scanReferences(doc.submittedText, doc.format).length;
      submittedSnapshot = {
        digest: submittedDigest, textLength: doc.submittedText.length, referenceCount: submittedRefs, preserved: true,
        note: "Submitted snapshot is preserved as a separate immutable digest; proposed replacements target the current text only and require review.",
      };
      submittedNotes.push(`Submitted snapshot for "${doc.path}" preserved (digest ${submittedDigest.slice(0, 12)}…, ${submittedRefs} reference(s)); proposed replacements target current text only.`);
    }
    documents.push({
      path: doc.path, format: doc.format, currentDigest: roundDigest(doc.text), referenceCount: references.length,
      references, affectedPassages, proposedReplacements, submittedSnapshot,
    });
    for (const passage of affectedPassages) {
      const replacement = passage.suggestedReplacement === null
        ? "no direct text replacement supplied"
        : `suggested replacement "${passage.targetText}" -> "${passage.suggestedReplacement}" (review required)`;
      findings.push(`${doc.path}:${passage.line}:${passage.column} [${passage.status}] evidence "${passage.evidenceId ?? "unknown"}": ${passage.reasons.join(" ")}; ${replacement}.`);
    }
    for (const ref of references.filter(item => item.status === "deliberately-frozen")) {
      findings.push(`Frozen evidence "${ref.evidenceId}" referenced at ${doc.path}:${ref.line} is deliberately frozen and preserved (${ref.reasons.join(" ")}).`);
    }
  }
  for (const report of evidenceReports) {
    if (report.status === "deliberately-frozen") {
      findings.push(`Frozen evidence "${report.id}" (${report.reasons.join(" ")}) is preserved and not flagged stale.`);
    }
  }
  findings.push(...submittedNotes);
  const statusCount = (predicate: (ref: ManuscriptReference) => boolean) => documents.reduce((sum, doc) => sum + doc.references.filter(predicate).length, 0);
  const summary = {
    documentCount: documents.length,
    referenceCount: documents.reduce((sum, doc) => sum + doc.references.length, 0),
    affectedReferenceCount: allAffected.length,
    currentReferenceCount: statusCount(ref => ref.status === "current"),
    frozenReferenceCount: statusCount(ref => ref.status === "deliberately-frozen"),
    unresolvedReferenceCount: statusCount(ref => ref.status === "unresolved-reference"),
    missingSourceCount: statusCount(ref => ref.status === "missing-source"),
    changedRecipeCount: statusCount(ref => ref.status === "changed-recipe"),
    supersededRunCount: statusCount(ref => ref.status === "superseded-run"),
    proposedReplacementCount: allProposed.length,
    submittedSnapshotsPreserved: documents.filter(doc => doc.submittedSnapshot !== null).length,
  };
  findings.push(`Stale evidence scan: ${summary.documentCount} document(s), ${summary.referenceCount} reference(s), ${summary.affectedReferenceCount} affected passage(s); missing source ${summary.missingSourceCount}, changed recipe ${summary.changedRecipeCount}, superseded run ${summary.supersededRunCount}, deliberately frozen ${summary.frozenReferenceCount}, unresolved ${summary.unresolvedReferenceCount}, current ${summary.currentReferenceCount}; ${summary.proposedReplacementCount} review-required replacement proposal(s).`);
  return {
    version: 1,
    documents, evidence: evidenceReports, summary,
    findings: [...new Set(findings)],
    formula: "Reference forms: Markdown token {{id}}, Markdown links/images with target path matching evidence.path, LaTeX \\ref/\\autoref/\\cref/\\Cref/\\eqref{label} matching evidence.label or id, \\includegraphics[opts]{path}/\\input{path}/\\include{path} matching evidence.path, and \\evid/\\evidence/\\scalar{id} matching evidence.id. Evidence status precedence: missing-source when sourcePresent=false; deliberately-frozen when frozen=true (preserved, never stale); changed-recipe when recipe.revision differs from recipe.currentRevision; superseded-run when run.status=superseded or run.supersededBy is set; otherwise current. Unknown targets are unresolved-reference. stale = status in {missing-source, changed-recipe, superseded-run} or unresolved-reference. Suggested replacements for stale references come from evidence.currentDisplay for tokens, currentPath for path references and currentLabel for label references, and require review. digests are SHA-256 hex of the exact UTF-8 text; submitted snapshots are reported separately and never modified.",
    assumptions: [
      "Manuscripts and evidence declarations are explicit caller-supplied text/records; evidence ids, labels, paths, recipe revisions, run statuses, source presence and freeze flags describe generated artifacts rather than reading or regenerating them.",
      "Markdown references are explicit {{id}} tokens and links/images whose target path matches an evidence path; LaTeX references use standard \\ref-family labels, \\includegraphics/\\input/\\include paths and \\evid/\\evidence/\\scalar id commands. Label/path matching is exact after trimming/normalizing leading ./, and unknown targets are unresolved rather than guessed.",
      "An evidence record can be deliberately frozen with frozenReason/frozenRevision; frozen evidence takes precedence over recipe/run changes and is reported as preserved, never stale, with no replacement proposed. Missing sources remain missing even if other metadata exists.",
      "A recipe is changed when both recipe.revision and recipe.currentRevision are present and differ; a run is superseded when run.status is superseded or run.supersededBy is supplied. Run supersession can be reported alongside a changed recipe, with changed-recipe as the primary status.",
      "Affected passages list current-text references whose evidence is stale or unresolved, with line/column/context and a review-required replacement suggestion when a currentDisplay/currentPath/currentLabel is supplied; the tool never edits text and the caller must review replacements.",
      "Optional submittedText is hashed and reported as an immutable submitted snapshot (digest, length, reference count) with preserved: true; proposals apply only to the current text and do not rewrite or diff the submitted version.",
    ],
    exclusions: [
      "No filesystem walk, Markdown/LaTeX parser, compiler, BibTeX processor, renderer or generated-artifact inspection is performed; callers supply text and artifact metadata, and source presence/recipe/run statuses are not independently verified on disk or in git.",
      "Reference detection is pattern-based for the documented token/link/LaTeX forms; it does not resolve macros, \\graphicspath, conditional includes, citation keys, cross-document reference databases, custom commands beyond \\evid/\\evidence/\\scalar, or plain prose mentions of values that carry no reference token.",
      "Only evidence-record staleness is classified; content digests of the referenced files, table cell/figure pixel changes, recipe dependency traversal, superseded-run result comparison and deliberate freeze approval semantics are caller declarations, not computed proofs.",
      "Suggested replacements are advisory strings from evidence metadata (currentDisplay/currentPath/currentLabel) and are never applied; absence of a suggested replacement means no direct text substitution is known for that reference kind, not that the claim is valid.",
      "Submitted snapshots are only hashed/reported and never rewritten; the tool does not perform manuscript refresh, version control, submission, approval workflow or conflict resolution between current and submitted text.",
    ],
  };
}

export function manuscriptStalenessTool(): AppTool {
  return {
    name: "app__run_manuscript_staleness",
    description:
      "Read-only stale-evidence scan of explicit Markdown/LaTeX manuscript texts against declared generated tables, figures and scalar evidence records. Detects {{id}} tokens, Markdown links/images, and LaTeX \\ref-family/\\includegraphics/\\input/\\evid references; distinguishes missing sources, changed recipes, superseded runs, deliberately frozen preserved results and unresolved references; lists affected passages with line/column/context and review-required replacement suggestions for current text; preserves optional submitted snapshots as separate immutable digests. Never edits documents or reads files.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["documents", "evidence"],
      properties: {
        evidence: {
          type: "array", maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "kind"],
            properties: {
              id: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["table", "figure", "scalar"] },
              label: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 },
              sourcePresent: { type: "boolean" },
              recipe: {
                type: "object", additionalProperties: false, required: ["revision"],
                properties: { name: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 }, currentRevision: { type: "string", minLength: 1 } },
              },
              run: {
                type: "object", additionalProperties: false,
                properties: {
                  id: { type: "string", minLength: 1 }, status: { type: "string", enum: ["current", "superseded"] },
                  supersededBy: { type: "string", minLength: 1 },
                },
              },
              frozen: { type: "boolean" }, frozenReason: { type: "string", minLength: 1 }, frozenRevision: { type: "string", minLength: 1 },
              currentDisplay: { type: "string", minLength: 1 }, currentPath: { type: "string", minLength: 1 }, currentLabel: { type: "string", minLength: 1 },
            },
          },
        },
        documents: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["path", "text"],
            properties: {
              path: { type: "string", minLength: 1 }, format: { type: "string", enum: ["markdown", "latex"] },
              text: { type: "string" }, submittedText: { type: "string" },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateManuscriptStaleness(args as unknown as ManuscriptStalenessOptions),
  };
}
