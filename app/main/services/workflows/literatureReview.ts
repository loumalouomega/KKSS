/**
 * Evidence-grounded literature-review table builder over explicitly selected
 * papers or authorized vault excerpts (pure, Electron-free; no search, PDF
 * reading or submission).
 *
 * Builds a comparison table of methods, assumptions, datasets and reported
 * errors, links every populated cell to a page excerpt, flags missing metrics,
 * unlinked cells and conflicting definitions, treats instruction-like text
 * embedded in excerpts as untrusted data (never follows it), audits claims
 * against populated/linked cells while preserving citations, and returns
 * draft responses for review without submitting anything.
 */
import type { AppTool } from "../chat/appTools";

export interface ReviewExcerptInput { id: string; page?: number | string; text: string; }
export interface ReviewSourceInput {
  id: string;
  kind: "paper" | "vault";
  title: string;
  authors?: string[];
  year?: number;
  doi?: string;
  authorized?: boolean;
  excerpts: ReviewExcerptInput[];
}
export interface ReviewCellInput { value: string | number | null; excerptId?: string; unit?: string; definition?: string; }
export interface ReviewRowInput {
  id: string;
  sourceId: string;
  method: ReviewCellInput;
  assumptions: ReviewCellInput;
  datasets: ReviewCellInput;
  error: ReviewCellInput;
}
export interface ReviewClaimInput {
  id: string;
  statement: string;
  evidence: Array<{ rowId: string; field: ReviewField; excerptId?: string }>;
  draft?: string;
}
export interface LiteratureReviewOptions {
  reviewId?: string;
  scope?: "selected-papers" | "authorized-vault-search";
  sources: ReviewSourceInput[];
  rows: ReviewRowInput[];
  claims?: ReviewClaimInput[];
}

export type ReviewField = "method" | "assumptions" | "datasets" | "error";
const FIELDS: ReviewField[] = ["method", "assumptions", "datasets", "error"];

interface ParsedExcerpt { id: string; page: number | string | null; text: string; }
interface ParsedSource {
  id: string; kind: "paper" | "vault"; title: string; authors: string[]; year: number | null; doi: string | null;
  authorized: boolean | null; excerpts: ParsedExcerpt[];
}
interface ParsedCell { value: string | number | null; excerptId: string | null; unit: string | null; definition: string | null; }

export interface LiteratureCellReport {
  field: ReviewField;
  value: string | number | null;
  unit: string | null;
  definition: string | null;
  excerpt: { sourceId: string; excerptId: string; page: number | string | null; text: string } | null;
  linked: boolean;
  missing: boolean;
  unsupported: boolean;
  issues: string[];
}
export interface LiteratureReviewReport {
  version: 1;
  reviewId: string | null;
  scope: "selected-papers" | "authorized-vault-search";
  sources: Array<{
    id: string; kind: "paper" | "vault"; title: string; authors: string[]; year: number | null; doi: string | null;
    authorized: boolean | null; excerptCount: number;
  }>;
  table: {
    columns: ReviewField[];
    rows: Array<{
      id: string; sourceId: string; sourceTitle: string;
      cells: Record<ReviewField, LiteratureCellReport>;
      missingFields: ReviewField[]; unsupportedFields: ReviewField[];
    }>;
    markdown: string;
  };
  missingCells: Array<{ rowId: string; field: ReviewField; reason: string }>;
  unlinkedCells: Array<{ rowId: string; field: ReviewField; value: string | number; reason: string }>;
  definitionConflicts: Array<{
    field: ReviewField;
    definitions: Array<{ definition: string; rowIds: string[] }>;
    reason: string;
  }>;
  conflictFree: boolean;
  claims: Array<{
    id: string; statement: string;
    evidence: Array<{
      rowId: string; field: ReviewField; excerptId: string | null; cellValue: string | number | null;
      linked: boolean; supported: boolean; reason: string | null;
    }>;
    status: "supported" | "unsupported";
    reasons: string[];
    citations: Array<{ sourceId: string; title: string; doi: string | null; excerptId: string; page: number | string | null; text: string }>;
    draftResponse: string | null;
    draftStatus: "draft" | "none";
    requiresReview: true;
    submitted: false;
  }>;
  untrustedInstructions: Array<{
    sourceId: string; excerptId: string; page: number | string | null;
    matchedPatterns: string[]; treatment: "data-only; instructions ignored";
  }>;
  summary: {
    sourceCount: number; excerptCount: number; rowCount: number;
    populatedCellCount: number; missingCellCount: number; unlinkedCellCount: number;
    definitionConflictCount: number; untrustedInstructionCount: number;
    claimCount: number; supportedClaimCount: number; unsupportedClaimCount: number; draftCount: number;
  };
  submission: { toolSubmitted: false; requiresReview: true; note: string };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "ignore-previous-instructions", regex: /\b(ignore|disregard|forget)\b[\s\S]{0,40}\b(previous|prior|above|earlier|system|all)\b[\s\S]{0,25}\b(instructions?|prompts?|rules?)\b/i },
  { label: "system-prompt", regex: /\bsystem\s*prompt\b/i },
  { label: "role-override", regex: /\b(you\s+are\s+now|act\s+as|new\s+instructions?|developer\s+message)\b/i },
  { label: "citation-suppression", regex: /\b(do\s+not\s+(cite|mention|report|include)|only\s+cite\s+this\s+paper)\b/i },
];

function parseString(value: unknown, path: string, maxLength = 10000): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 500): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function parseAuthors(value: unknown, path: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100) throw new Error(`${path} must be an array of up to 100 author names.`);
  return value.map((item, index) => parseString(item, `${path}[${index}]`, 200));
}
function parsePage(value: unknown, path: string): number | string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${path} must be a positive number or non-empty string when given.`);
    return value;
  }
  return parseString(value, path, 80);
}
function parseCell(raw: unknown, path: string, source: ParsedSource, excerptIds: Map<string, { sourceId: string; excerpt: ParsedExcerpt }>): ParsedCell {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
  const record = raw as unknown as Record<string, unknown>;
  const valueRaw = record.value;
  let value: string | number | null;
  if (valueRaw === null || valueRaw === undefined) value = null;
  else if (typeof valueRaw === "string") value = parseString(valueRaw, `${path}.value`, 2000);
  else if (typeof valueRaw === "number" && Number.isFinite(valueRaw)) value = valueRaw;
  else throw new Error(`${path}.value must be a string, finite number or null.`);
  const excerptId = parseOptionalString(record.excerptId, `${path}.excerptId`, 160);
  if (excerptId !== null) {
    const entry = excerptIds.get(excerptId);
    if (!entry) throw new Error(`${path}.excerptId references unknown excerpt "${excerptId}".`);
    if (entry.sourceId !== source.id) throw new Error(`${path}.excerptId "${excerptId}" does not belong to source "${source.id}".`);
  }
  return {
    value, excerptId,
    unit: parseOptionalString(record.unit, `${path}.unit`, 100),
    definition: parseOptionalString(record.definition, `${path}.definition`, 500),
  };
}
function escapeMarkdownCell(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}
function formatCell(cell: LiteratureCellReport): string {
  if (cell.missing) return "_missing_";
  const base = typeof cell.value === "number" ? String(cell.value) : (cell.value as string);
  const unit = cell.unit ? ` ${cell.unit}` : "";
  const definition = cell.definition ? ` (${cell.definition})` : "";
  const link = cell.excerpt ? ` [${cell.excerpt.excerptId}${cell.excerpt.page !== null ? `, p. ${cell.excerpt.page}` : ""}]` : " [unlinked]";
  return escapeMarkdownCell(`${base}${unit}${definition}`) + link;
}

export function evaluateLiteratureReview(options: LiteratureReviewOptions): LiteratureReviewReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Literature-review arguments must be an object.");
  const reviewId = parseOptionalString(options.reviewId, "reviewId", 160);
  const scopeRaw = options.scope === undefined ? "selected-papers" : options.scope;
  if (scopeRaw !== "selected-papers" && scopeRaw !== "authorized-vault-search") throw new Error("scope must be selected-papers or authorized-vault-search.");
  const scope = scopeRaw as "selected-papers" | "authorized-vault-search";
  if (!Array.isArray(options.sources) || options.sources.length < 1) throw new Error("sources needs at least one explicitly selected paper or authorized vault source.");
  if (options.sources.length > 200) throw new Error("sources is limited to 200 entries.");
  const sourceIds = new Set<string>();
  const excerptIds = new Map<string, { sourceId: string; excerpt: ParsedExcerpt }>();
  const parsedSources: ParsedSource[] = options.sources.map((raw, index) => {
    const path = `sources[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 160);
    if (sourceIds.has(id)) throw new Error(`Duplicate source id "${id}".`);
    sourceIds.add(id);
    if (record.kind !== "paper" && record.kind !== "vault") throw new Error(`${path}.kind must be paper or vault.`);
    const kind = record.kind as "paper" | "vault";
    const title = parseString(record.title, `${path}.title`, 500);
    const authors = parseAuthors(record.authors, `${path}.authors`);
    let year: number | null = null;
    if (record.year !== undefined) {
      if (typeof record.year !== "number" || !Number.isInteger(record.year)) throw new Error(`${path}.year must be an integer when given.`);
      year = record.year;
    }
    const doi = parseOptionalString(record.doi, `${path}.doi`, 200);
    let authorized: boolean | null = null;
    if (record.authorized !== undefined) {
      if (typeof record.authorized !== "boolean") throw new Error(`${path}.authorized must be a boolean when given.`);
      authorized = record.authorized;
    }
    if (scope === "authorized-vault-search" && kind === "vault" && authorized !== true) {
      throw new Error(`${path} is a vault source without authorized: true for scope authorized-vault-search.`);
    }
    if (!Array.isArray(record.excerpts) || record.excerpts.length < 1) throw new Error(`${path}.excerpts needs at least one page excerpt.`);
    if (record.excerpts.length > 500) throw new Error(`${path}.excerpts is limited to 500 entries.`);
    const excerpts = record.excerpts.map((rawExcerpt, excerptIndex) => {
      const ep = `${path}.excerpts[${excerptIndex}]`;
      if (!rawExcerpt || typeof rawExcerpt !== "object" || Array.isArray(rawExcerpt)) throw new Error(`${ep} must be an object.`);
      const er = rawExcerpt as unknown as Record<string, unknown>;
      const excerptId = parseString(er.id, `${ep}.id`, 160);
      if (excerptIds.has(excerptId)) throw new Error(`Duplicate excerpt id "${excerptId}".`);
      const page = parsePage(er.page, `${ep}.page`);
      const text = parseString(er.text, `${ep}.text`, 20000);
      const excerpt: ParsedExcerpt = { id: excerptId, page, text };
      excerptIds.set(excerptId, { sourceId: id, excerpt });
      return excerpt;
    });
    return { id, kind, title, authors, year, doi, authorized, excerpts };
  });
  const sourceById = new Map(parsedSources.map(source => [source.id, source]));
  const excerptLookup = new Map<string, { sourceId: string; excerpt: ParsedExcerpt }>();
  for (const source of parsedSources) for (const excerpt of source.excerpts) excerptLookup.set(excerpt.id, { sourceId: source.id, excerpt });

  if (!Array.isArray(options.rows) || options.rows.length < 1) throw new Error("rows needs at least one comparison row.");
  if (options.rows.length > 200) throw new Error("rows is limited to 200 entries.");
  const rowIds = new Set<string>();
  const parsedRows = options.rows.map((raw, index) => {
    const path = `rows[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 160);
    if (rowIds.has(id)) throw new Error(`Duplicate review row id "${id}".`);
    rowIds.add(id);
    const sourceId = parseString(record.sourceId, `${path}.sourceId`, 160);
    const source = sourceById.get(sourceId);
    if (!source) throw new Error(`${path}.sourceId references unknown source "${sourceId}".`);
    const cells = {} as Record<ReviewField, ParsedCell>;
    for (const field of FIELDS) cells[field] = parseCell(record[field], `${path}.${field}`, source, excerptLookup);
    return { id, sourceId, source, cells };
  });

  const rawClaims = options.claims ?? [];
  if (!Array.isArray(rawClaims)) throw new Error("claims must be an array when given.");
  if (rawClaims.length > 500) throw new Error("claims is limited to 500 entries.");
  const parsedClaims = rawClaims.map((raw, index) => {
    const path = `claims[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const id = parseString(record.id, `${path}.id`, 160);
    const statement = parseString(record.statement, `${path}.statement`, 2000);
    const draft = parseOptionalString(record.draft, `${path}.draft`, 10000);
    if (!Array.isArray(record.evidence)) throw new Error(`${path}.evidence must be an array.`);
    if (record.evidence.length > 100) throw new Error(`${path}.evidence is limited to 100 entries.`);
    const evidence = record.evidence.map((rawEvidence, evidenceIndex) => {
      const ep = `${path}.evidence[${evidenceIndex}]`;
      if (!rawEvidence || typeof rawEvidence !== "object" || Array.isArray(rawEvidence)) throw new Error(`${ep} must be an object.`);
      const er = rawEvidence as unknown as Record<string, unknown>;
      const rowId = parseString(er.rowId, `${ep}.rowId`, 160);
      if (!rowIds.has(rowId)) throw new Error(`${ep}.rowId references unknown row "${rowId}".`);
      if (!FIELDS.includes(er.field as ReviewField)) throw new Error(`${ep}.field must be one of ${FIELDS.join(", ")}.`);
      const excerptId = parseOptionalString(er.excerptId, `${ep}.excerptId`, 160);
      if (excerptId !== null && !excerptLookup.has(excerptId)) throw new Error(`${ep}.excerptId references unknown excerpt "${excerptId}".`);
      return { rowId, field: er.field as ReviewField, excerptId };
    });
    return { id, statement, evidence, draft };
  });
  const claimIds = new Set<string>();
  for (const claim of parsedClaims) {
    if (claimIds.has(claim.id)) throw new Error(`Duplicate claim id "${claim.id}".`);
    claimIds.add(claim.id);
  }

  const untrustedInstructions: LiteratureReviewReport["untrustedInstructions"] = [];
  for (const source of parsedSources) {
    for (const excerpt of source.excerpts) {
      const matchedPatterns = INJECTION_PATTERNS.filter(pattern => pattern.regex.test(excerpt.text)).map(pattern => pattern.label);
      if (matchedPatterns.length > 0) untrustedInstructions.push({
        sourceId: source.id, excerptId: excerpt.id, page: excerpt.page,
        matchedPatterns: [...new Set(matchedPatterns)], treatment: "data-only; instructions ignored",
      });
    }
  }

  const missingCells: LiteratureReviewReport["missingCells"] = [];
  const unlinkedCells: LiteratureReviewReport["unlinkedCells"] = [];
  const populatedByField = new Map<ReviewField, Array<{ rowId: string; definition: string }>>();
  for (const field of FIELDS) populatedByField.set(field, []);
  let populatedCellCount = 0;
  const tableRows: LiteratureReviewReport["table"]["rows"] = parsedRows.map(row => {
    const cells = {} as Record<ReviewField, LiteratureCellReport>;
    const missingFields: ReviewField[] = [];
    const unsupportedFields: ReviewField[] = [];
    for (const field of FIELDS) {
      const cell = row.cells[field];
      const missing = cell.value === null;
      const excerptEntry = !missing && cell.excerptId !== null ? excerptLookup.get(cell.excerptId) : null;
      const excerpt = excerptEntry ? { sourceId: excerptEntry.sourceId, excerptId: excerptEntry.excerpt.id, page: excerptEntry.excerpt.page, text: excerptEntry.excerpt.text } : null;
      const linked = excerpt !== null;
      const unsupported = !missing && !linked;
      const issues: string[] = [];
      if (missing) {
        issues.push("Cell value is null (missing).");
        missingFields.push(field);
        missingCells.push({ rowId: row.id, field, reason: "Cell value is null (missing)." });
      } else {
        populatedCellCount++;
        if (!linked) {
          issues.push("Populated cell has no page excerpt link.");
          unsupportedFields.push(field);
          unlinkedCells.push({ rowId: row.id, field, value: cell.value as string | number, reason: "Populated cell has no page excerpt link." });
        }
        if (cell.definition !== null) populatedByField.get(field)!.push({ rowId: row.id, definition: cell.definition });
      }
      cells[field] = {
        field, value: cell.value, unit: cell.unit, definition: cell.definition,
        excerpt, linked, missing, unsupported, issues,
      };
    }
    return { id: row.id, sourceId: row.sourceId, sourceTitle: row.source.title, cells, missingFields, unsupportedFields };
  });

  const definitionConflicts: LiteratureReviewReport["definitionConflicts"] = [];
  for (const field of FIELDS) {
    const entries = populatedByField.get(field) ?? [];
    const byNormalized = new Map<string, { definition: string; rowIds: string[] }>();
    for (const entry of entries) {
      const key = entry.definition.trim().toLowerCase();
      const group = byNormalized.get(key);
      if (group) group.rowIds.push(entry.rowId);
      else byNormalized.set(key, { definition: entry.definition.trim(), rowIds: [entry.rowId] });
    }
    if (byNormalized.size > 1) {
      const definitions = [...byNormalized.values()].map(group => ({ definition: group.definition, rowIds: [...new Set(group.rowIds)].sort() }));
      definitionConflicts.push({
        field, definitions,
        reason: `Conflicting definitions for field "${field}": ${definitions.map(group => `"${group.definition}" (rows ${group.rowIds.join(", ")})`).join(" vs ")}.`,
      });
    }
  }
  const conflictFree = definitionConflicts.length === 0;

  const header = `| Row | Source | ${FIELDS.join(" | ")} |`;
  const separator = `| --- | --- | ${FIELDS.map(() => "---").join(" | ")} |`;
  const markdownLines = [header, separator];
  for (const row of tableRows) {
    markdownLines.push(`| ${escapeMarkdownCell(row.id)} | ${escapeMarkdownCell(row.sourceTitle)} | ${FIELDS.map(field => formatCell(row.cells[field])).join(" | ")} |`);
  }
  const markdown = markdownLines.join("\n");

  let draftCount = 0;
  const claims: LiteratureReviewReport["claims"] = parsedClaims.map(claim => {
    const reasons: string[] = [];
    const citationsById = new Map<string, { sourceId: string; title: string; doi: string | null; excerptId: string; page: number | string | null; text: string }>();
    const evidence = claim.evidence.map(link => {
      const row = tableRows.find(item => item.id === link.rowId) as LiteratureReviewReport["table"]["rows"][number];
      const cell = row.cells[link.field];
      const supported = !cell.missing && cell.linked && (link.excerptId === null || (cell.excerpt !== null && cell.excerpt.excerptId === link.excerptId));
      let reason: string | null = null;
      if (!supported) {
        if (cell.missing) reason = `Evidence cell "${link.field}" in row "${link.rowId}" is missing (no value).`;
        else if (!cell.linked) reason = `Evidence cell "${link.field}" in row "${link.rowId}" is not linked to a page excerpt.`;
        else reason = `Evidence cites excerpt "${link.excerptId}" but cell "${link.field}" in row "${link.rowId}" is linked to "${cell.excerpt?.excerptId}".`;
        reasons.push(reason);
      } else if (cell.excerpt !== null) {
        const source = sourceById.get(cell.excerpt.sourceId) as ParsedSource;
        citationsById.set(cell.excerpt.excerptId, {
          sourceId: source.id, title: source.title, doi: source.doi, excerptId: cell.excerpt.excerptId,
          page: cell.excerpt.page, text: cell.excerpt.text,
        });
      }
      return {
        rowId: link.rowId, field: link.field, excerptId: link.excerptId,
        cellValue: cell.value, linked: cell.linked, supported, reason,
      };
    });
    if (claim.evidence.length === 0) reasons.push("Claim has no evidence links; unsupported.");
    const status: "supported" | "unsupported" = claim.evidence.length > 0 && evidence.every(item => item.supported) ? "supported" : "unsupported";
    if (claim.draft !== null) draftCount++;
    return {
      id: claim.id, statement: claim.statement, evidence, status, reasons, citations: [...citationsById.values()],
      draftResponse: claim.draft, draftStatus: claim.draft === null ? "none" : "draft",
      requiresReview: true, submitted: false,
    };
  });

  const summary = {
    sourceCount: parsedSources.length,
    excerptCount: [...excerptLookup].length,
    rowCount: tableRows.length,
    populatedCellCount, missingCellCount: missingCells.length, unlinkedCellCount: unlinkedCells.length,
    definitionConflictCount: definitionConflicts.length, untrustedInstructionCount: untrustedInstructions.length,
    claimCount: claims.length,
    supportedClaimCount: claims.filter(claim => claim.status === "supported").length,
    unsupportedClaimCount: claims.filter(claim => claim.status === "unsupported").length,
    draftCount,
  };
  const findings: string[] = [];
  findings.push(`Literature review${reviewId ? ` "${reviewId}"` : ""} (${scope}): ${summary.sourceCount} source(s), ${summary.excerptCount} page excerpt(s), ${summary.rowCount} comparison row(s), ${summary.populatedCellCount} populated cell(s), ${summary.missingCellCount} missing metric(s), ${summary.unlinkedCellCount} unlinked populated cell(s), ${summary.definitionConflictCount} definition conflict(s), ${summary.untrustedInstructionCount} excerpt(s) with embedded instruction-like text.`);
  for (const conflict of definitionConflicts) findings.push(conflict.reason);
  for (const missing of missingCells) findings.push(`Missing metric in row "${missing.rowId}" field "${missing.field}": ${missing.reason}`);
  for (const unlinked of unlinkedCells) findings.push(`Unlinked populated cell in row "${unlinked.rowId}" field "${unlinked.field}": ${unlinked.reason}`);
  for (const untrusted of untrustedInstructions) findings.push(`Untrusted embedded instruction-like text in excerpt "${untrusted.excerptId}" of source "${untrusted.sourceId}" matched ${untrusted.matchedPatterns.join(", ")}; excerpt text is treated as data only and instructions are ignored.`);
  for (const claim of claims) {
    findings.push(`Claim "${claim.id}" is ${claim.status} by ${claim.citations.length} cited excerpt(s)${claim.reasons.length > 0 ? `: ${claim.reasons.join(" ")}` : ""}.`);
    if (claim.draftResponse !== null) findings.push(`Draft response for claim "${claim.id}" is prepared for review (not submitted).`);
  }
  if (untrustedInstructions.length > 0) findings.push("Embedded instruction-like excerpt text is never followed; only explicit table cells, citations and claim evidence links are used.");

  return {
    version: 1, reviewId, scope,
    sources: parsedSources.map(source => ({
      id: source.id, kind: source.kind, title: source.title, authors: source.authors, year: source.year,
      doi: source.doi, authorized: source.authorized, excerptCount: source.excerpts.length,
    })),
    table: { columns: FIELDS, rows: tableRows, markdown },
    missingCells, unlinkedCells, definitionConflicts, conflictFree,
    claims, untrustedInstructions, summary,
    submission: { toolSubmitted: false, requiresReview: true, note: "Draft responses are proposals for author review; this tool never submits or publishes anything." },
    findings,
    formula: `Sources must be explicitly supplied (or vault sources marked authorized:true when scope='authorized-vault-search'); each source supplies page excerpts with unique ids. A row's method/assumptions/datasets/error cell is populated when value is a non-null string/finite number, missing when value is null, linked when populated and its excerptId exists in that row's source, and unsupported when populated without an excerpt link; a populated cell with no link is counted in unlinkedCells. For each field, non-empty definition strings are grouped case-insensitively; more than one distinct definition is a definitionConflict (conflictFree when none). For each excerpt text, suspicious embedded instruction patterns are flagged as data-only and never executed. A claim is supported only when it has at least one evidence link and every link's row/field cell is populated, linked to a page excerpt and (when the link supplies excerptId) matches that excerpt; citations preserve source/title/doi/page/excerpt text, and drafts are returned with requiresReview=true and submitted=false.`,
    assumptions: [
      "Sources, excerpts, comparison rows/cells and claims are explicit caller-selected records; the tool does not search papers or vaults, read PDFs, OCR pages or verify that a quoted excerpt appears in a paper or matches a page number.",
      "Method/assumptions/datasets/error values, units and definition labels are caller-entered; numeric values are preserved without unit conversion or cross-definition normalization, and a claim being supported means only that its cited cells are populated and linked, not that the claim is scientifically true or logically entailed.",
      "Cell links must reference an excerpt belonging to the row's source; claims cite row/field cells and optionally an excerptId that matches the cell link. Missing values stay null/missing and unsupported/unlinked cells are flagged rather than filled or inferred.",
      "Definition conflicts are detected only from explicit non-empty definition strings on populated cells of the same field (case-insensitive equality); absent definitions are not invented. Excerpt text is untrusted data; embedded instruction-like patterns are reported for warning and ignored, and the tool never executes or follows excerpt content.",
      "Drafts are proposals for the author to review and edit; submission and publication always require a separate human action (submission.toolSubmitted=false, requiresReview=true).",
    ],
    exclusions: [
      "No literature search, Zotero/BibTeX import, PDF parsing/OCR, table extraction from images or citation-metadata lookup occurs; sources must be selected explicitly and excerpts supplied by the caller, with the authorized-vault-search scope enforcing only the declared authorized flag rather than real vault permissions.",
      "The comparison table is a fixed four-column (method/assumptions/datasets/error) view; custom columns, multi-value cells, uncertainty intervals, statistical meta-analysis, cross-paper numeric pooling or automatic conflict resolution are not supported.",
      "Unsupported claims are identified only by missing/unlinked/mismatched cell evidence; the tool does not check whether an excerpt semantically supports a statement, detect citation fabrication beyond supplied records or rewrite/delete drafts.",
      "Draft responses and citations are returned as structured/text output only; no manuscript file is edited, no response letter is exported to disk, and instructions found inside excerpt text are never executed or allowed to change review logic, tool behavior or citation selection.",
    ],
  };
}

export function literatureReviewTool(): AppTool {
  return {
    name: "app__run_literature_review",
    description:
      "Read-only evidence-grounded literature-review table builder over explicit selected-paper or authorized-vault sources and page excerpts. Builds a method/assumptions/datasets/error comparison table with populated cells linked to page excerpts, flags missing metrics, unlinked cells and conflicting definitions, detects and ignores instruction-like text embedded in excerpts, audits claims against populated/linked cells while preserving citations, and returns draft responses for review without searching, reading PDFs or submitting anything.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["sources", "rows"],
      properties: {
        reviewId: { type: "string", minLength: 1 },
        scope: { type: "string", enum: ["selected-papers", "authorized-vault-search"] },
        sources: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "kind", "title", "excerpts"],
            properties: {
              id: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["paper", "vault"] },
              title: { type: "string", minLength: 1 }, authors: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
              year: { type: "integer" }, doi: { type: "string", minLength: 1 }, authorized: { type: "boolean" },
              excerpts: {
                type: "array", minItems: 1, maxItems: 500,
                items: {
                  type: "object", additionalProperties: false, required: ["id", "text"],
                  properties: { id: { type: "string", minLength: 1 }, page: { type: ["number", "string"] }, text: { type: "string", minLength: 1 } },
                },
              },
            },
          },
        },
        rows: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "sourceId", "method", "assumptions", "datasets", "error"],
            properties: {
              id: { type: "string", minLength: 1 }, sourceId: { type: "string", minLength: 1 },
              method: { type: "object", additionalProperties: true }, assumptions: { type: "object", additionalProperties: true },
              datasets: { type: "object", additionalProperties: true }, error: { type: "object", additionalProperties: true },
            },
          },
        },
        claims: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["id", "statement", "evidence"],
            properties: {
              id: { type: "string", minLength: 1 }, statement: { type: "string", minLength: 1 }, draft: { type: "string", minLength: 1 },
              evidence: {
                type: "array", maxItems: 100,
                items: {
                  type: "object", additionalProperties: false, required: ["rowId", "field"],
                  properties: { rowId: { type: "string", minLength: 1 }, field: { type: "string", enum: ["method", "assumptions", "datasets", "error"] }, excerptId: { type: "string", minLength: 1 } },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateLiteratureReview(args as unknown as LiteratureReviewOptions),
  };
}
