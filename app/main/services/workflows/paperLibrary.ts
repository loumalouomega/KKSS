/**
 * Paper-library import and citation reconciliation over explicit Zotero /
 * Better BibTeX exports (pure, Electron-free; no network, no database writes).
 *
 * Parses BibTeX/Better BibTeX text, CSL-JSON and Zotero JSON items; retains
 * stable citation keys (including protected keys), groups preprints, accepted
 * papers, corrections and retractions, reviews duplicate DOI matches and
 * conflicting metadata before merging, detects citation-key collisions,
 * round-trips a shared BibTeX bibliography with accented names intact, and
 * never performs external lookups without consent.
 */
import type { AppTool } from "../chat/appTools";

export type PaperImportFormat = "bibtex" | "better-bibtex" | "csl-json" | "zotero-json";
export type PaperStatus = "preprint" | "accepted" | "correction" | "retraction";
export interface PaperImportInput { id?: string; format: PaperImportFormat; content: string; }
export interface PaperLibraryOptions {
  imports: PaperImportInput[];
  protectedKeys?: string[];
}

const FORMATS: PaperImportFormat[] = ["bibtex", "better-bibtex", "csl-json", "zotero-json"];
const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

interface RawBibEntry {
  citationKey: string;
  entryType: string;
  fieldOrder: Array<[string, string]>;
  fields: Record<string, string>;
}
interface ParsedEntry {
  citationKey: string;
  entryType: string;
  bibtexEntryType: string;
  status: PaperStatus;
  fields: Record<string, string>;
  fieldOrder: Array<[string, string]>;
  title: string;
  authors: string[];
  year: string | null;
  container: string | null;
  doi: string | null;
  doiRaw: string | null;
  url: string | null;
  keyProtected: boolean;
  sourceId: string;
  sourceFormat: PaperImportFormat;
  sourceIndex: number;
}

function normalizeDoi(raw: string | null): string | null {
  if (raw === null) return null;
  let value = raw.trim();
  if (!value) return null;
  value = value.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").trim();
  return value ? value.toLowerCase() : null;
}
const ACCENTS: Record<string, string> = {
  '"': "\u0308", "'": "\u0301", "`": "\u0300", "^": "\u0302", "~": "\u0303",
  c: "\u0327", v: "\u030c", u: "\u0306", "=": "\u0304", ".": "\u0307", H: "\u030b",
};
function decodeLatexAccents(input: string): string {
  let text = input.replace(/\{?\\([`'^~"=.uvHc])\s*\{?([A-Za-z])\}?\}?/g, (_match, accent: string, letter: string) => {
    const marker = ACCENTS[accent];
    return marker ? (letter + marker).normalize("NFC") : letter;
  });
  text = text.replace(/[{}]/g, "");
  return text.normalize("NFC");
}
function compareValue(value: string | string[] | null): string {
  if (value === null) return "";
  const text = Array.isArray(value) ? value.join(" and ") : value;
  return decodeLatexAccents(text).replace(/\s+/g, " ").trim().toLowerCase();
}

function parseBibtex(content: string, label: string): RawBibEntry[] {
  let index = 0;
  const length = content.length;
  const strings = new Map<string, string>();
  const skipWs = (): void => {
    while (index < length) {
      if (/\s/.test(content[index])) { index++; continue; }
      if (content[index] === "%") { while (index < length && content[index] !== "\n") index++; continue; }
      break;
    }
  };
  const parseValue = (): string => {
    let result = "";
    for (;;) {
      skipWs();
      if (index >= length) throw new Error(`${label}: unexpected end of BibTeX while reading a field value.`);
      const ch = content[index];
      if (ch === "{") {
        let depth = 0;
        const start = index + 1;
        index++;
        while (index < length) {
          if (content[index] === "{") depth++;
          else if (content[index] === "}") {
            if (depth === 0) break;
            depth--;
          }
          index++;
        }
        if (index >= length) throw new Error(`${label}: unterminated braced value in BibTeX.`);
        result += content.slice(start, index);
        index++;
      } else if (ch === '"') {
        index++;
        let braceDepth = 0;
        const start = index;
        while (index < length) {
          const current = content[index];
          if (current === "\\" && index + 1 < length) { index += 2; continue; }
          if (current === "{") braceDepth++;
          else if (current === "}") { if (braceDepth > 0) braceDepth--; }
          else if (current === '"' && braceDepth === 0) break;
          index++;
        }
        if (index >= length) throw new Error(`${label}: unterminated quoted value in BibTeX.`);
        result += content.slice(start, index);
        index++;
      } else {
        const start = index;
        while (index < length && !/[\s,{}()#"=]/.test(content[index])) index++;
        const token = content.slice(start, index);
        if (!token) throw new Error(`${label}: expected a BibTeX value at offset ${index}.`);
        result += strings.get(token.toLowerCase()) ?? token;
      }
      skipWs();
      if (content[index] === "#") { index++; continue; }
      return result;
    }
  };

  const entries: RawBibEntry[] = [];
  for (;;) {
    skipWs();
    if (index >= length) break;
    if (content[index] !== "@") throw new Error(`${label}: expected "@" at offset ${index}.`);
    index++;
    const typeStart = index;
    while (index < length && /[A-Za-z]/.test(content[index])) index++;
    const entryType = content.slice(typeStart, index).toLowerCase();
    if (!entryType) throw new Error(`${label}: missing entry type after "@".`);
    skipWs();
    if (content[index] !== "{" && content[index] !== "(") throw new Error(`${label}: expected "{" or "(" after @${entryType}.`);
    const open = content[index];
    const close = open === "{" ? "}" : ")";
    index++;
    if (entryType === "comment" || entryType === "preamble") {
      let depth = 1;
      while (index < length && depth > 0) {
        if (content[index] === open) depth++;
        else if (content[index] === close) depth--;
        index++;
      }
      if (depth !== 0) throw new Error(`${label}: unterminated @${entryType} block.`);
      continue;
    }
    if (entryType === "string") {
      skipWs();
      const nameStart = index;
      while (index < length && /[A-Za-z0-9_-]/.test(content[index])) index++;
      const name = content.slice(nameStart, index).toLowerCase();
      if (!name) throw new Error(`${label}: @string is missing a name.`);
      skipWs();
      if (content[index] !== "=") throw new Error(`${label}: @string "${name}" is missing "=".`);
      index++;
      const value = parseValue();
      strings.set(name, value);
      skipWs();
      if (content[index] !== close) throw new Error(`${label}: @string "${name}" is missing its closing "${close}".`);
      index++;
      continue;
    }
    // Regular entry: key up to comma or close.
    const keyStart = index;
    while (index < length && content[index] !== "," && content[index] !== close) index++;
    const citationKey = content.slice(keyStart, index).trim();
    if (!citationKey) throw new Error(`${label}: @${entryType} entry is missing its citation key.`);
    if (index < length && content[index] === ",") index++;
    const fields: Record<string, string> = {};
    const fieldOrder: Array<[string, string]> = [];
    let closed = false;
    while (index < length) {
      skipWs();
      if (index >= length) break;
      if (content[index] === close) { index++; closed = true; break; }
      if (content[index] === ",") { index++; continue; }
      const nameStart = index;
      while (index < length && /[A-Za-z0-9_:-]/.test(content[index])) index++;
      const fieldName = content.slice(nameStart, index).toLowerCase();
      if (!fieldName) throw new Error(`${label}: expected a field name in @${entryType}{${citationKey}} at offset ${index}.`);
      skipWs();
      if (content[index] !== "=") throw new Error(`${label}: field "${fieldName}" in @${entryType}{${citationKey}} is missing "=".`);
      index++;
      const value = parseValue();
      fields[fieldName] = value;
      fieldOrder.push([fieldName, value]);
      skipWs();
      if (content[index] === ",") { index++; continue; }
      if (content[index] === close) { index++; closed = true; break; }
      if (index >= length) break;
      throw new Error(`${label}: expected "," or "${close}" after field "${fieldName}" in @${entryType}{${citationKey}}.`);
    }
    if (!closed) throw new Error(`${label}: unterminated entry @${entryType}{${citationKey}}.`);
    if (!fields.title || !fields.title.trim()) throw new Error(`${label}: entry @${entryType}{${citationKey}} is missing a title field.`);
    entries.push({ citationKey, entryType, fieldOrder, fields });
  }
  if (entries.length === 0) throw new Error(`${label}: content produced no BibTeX records.`);
  return entries;
}

function classifyStatus(entryType: string, fields: Record<string, string>): PaperStatus {
  const statusField = (fields.status ?? fields["publication-status"] ?? "").toLowerCase();
  const combined = `${entryType.toLowerCase()} ${statusField}`;
  if (/retract/.test(combined)) return "retraction";
  if (/corrig|errat|correction/.test(combined)) return "correction";
  if (/preprint|posted-content|unpublished/.test(combined)) return "preprint";
  const archive = (fields.archiveprefix ?? fields.archive ?? fields.repository ?? fields.eprint ?? "").toLowerCase();
  const hasPublishedVenue = Boolean(fields.journal || fields.booktitle || fields["container-title"] || fields["event-title"]);
  if (/arxiv|biorxiv|medrxiv|preprint|ssrn|osf/.test(archive) && !hasPublishedVenue && statusField !== "accepted") return "preprint";
  if (/retract/.test(fields.note ?? "") && !hasPublishedVenue) return "retraction";
  return "accepted";
}
function splitAuthors(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw.split(/\s+and\s+/i).map(part => part.trim()).filter(Boolean);
}
function firstYear(fields: Record<string, string>): string | null {
  const direct = fields.year ?? fields.date ?? fields.issued;
  if (direct) {
    const match = /\b(\d{4})\b/.exec(direct);
    if (match) return match[1];
  }
  return null;
}
function makeEntry(
  raw: { citationKey: string; entryType: string; bibtexEntryType: string; fields: Record<string, string>; fieldOrder: Array<[string, string]> },
  sourceId: string, sourceFormat: PaperImportFormat, sourceIndex: number, protectedKeys: Set<string>,
): ParsedEntry {
  const title = (raw.fields.title ?? "").trim();
  if (!title) throw new Error(`Record "${raw.citationKey}" is missing a title.`);
  const authorRaw = raw.fields.author ?? raw.fields.editor;
  const authors = splitAuthors(authorRaw);
  const copyright = raw.fields.journal ?? raw.fields.booktitle ?? raw.fields["container-title"] ?? null;
  const doiRaw = raw.fields.doi ?? null;
  return {
    citationKey: raw.citationKey, entryType: raw.entryType, bibtexEntryType: raw.bibtexEntryType,
    status: classifyStatus(raw.entryType, raw.fields),
    fields: { ...raw.fields }, fieldOrder: raw.fieldOrder,
    title, authors, year: firstYear(raw.fields), container: copyright,
    doi: normalizeDoi(doiRaw), doiRaw: doiRaw ? doiRaw.trim() : null,
    url: raw.fields.url ?? null,
    keyProtected: protectedKeys.has(raw.citationKey),
    sourceId, sourceFormat, sourceIndex,
  };
}

const BIBTEX_TYPE_MAP: Record<string, string> = {
  "article-journal": "article", article: "article", "journal-article": "article", journalarticle: "article",
  "conference-paper": "inproceedings", "paper-conference": "inproceedings", conferencepaper: "inproceedings",
  book: "book", chapter: "incollection", "book-chapter": "incollection", thesis: "phdthesis",
  report: "techreport", "posted-content": "misc", preprint: "misc", unpublished: "misc",
};
function bibTypeFor(entryType: string): string {
  const raw = entryType.trim().toLowerCase();
  return BIBTEX_TYPE_MAP[raw] ?? (raw === "" ? "misc" : raw);
}

function parseCslItem(raw: unknown, label: string): { citationKey: string; entryType: string; fields: Record<string, string>; fieldOrder: Array<[string, string]> } {
  if (!isObject(raw)) throw new Error(`${label} must be an object.`);
  const citationKey = firstString(raw["citation-key"], raw.citationKey, raw.citekey, typeof raw.id === "string" ? raw.id : undefined);
  if (!citationKey) throw new Error(`${label} is missing a citation key (citation-key/citationKey/citekey/id).`);
  const entryType = typeof raw.type === "string" && raw.type.trim() ? raw.type.trim() : "article-journal";
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) throw new Error(`${label} ("${citationKey}") is missing a string title.`);
  const authorField = raw.author ?? raw.editor;
  let authorsRaw = "";
  if (typeof authorField === "string") authorsRaw = authorField;
  else if (Array.isArray(authorField)) {
    authorsRaw = authorField.map((person, personIndex) => {
      if (!isObject(person)) throw new Error(`${label}.author[${personIndex}] must be an object.`);
      if (typeof person.literal === "string" && person.literal.trim()) return person.literal.trim();
      const family = typeof person.family === "string" ? person.family.trim() : "";
      const given = typeof person.given === "string" ? person.given.trim() : "";
      return [family, given].filter(Boolean).join(", ");
    }).filter(Boolean).join(" and ");
  } else if (authorField !== undefined) throw new Error(`${label}.author must be an array or string.`);
  let year: string | null = null;
  if (raw.issued !== undefined) {
    if (!isObject(raw.issued)) throw new Error(`${label}.issued must be an object.`);
    const dateParts = raw.issued["date-parts"];
    if (dateParts !== undefined) {
      if (!Array.isArray(dateParts) || (dateParts.length > 0 && !Array.isArray(dateParts[0]))) throw new Error(`${label}.issued.date-parts must be an array of arrays.`);
      if (dateParts.length > 0 && dateParts[0].length > 0) year = String(dateParts[0][0]);
    }
  } else if (raw.year !== undefined) year = typeof raw.year === "number" ? String(raw.year) : (typeof raw.year === "string" ? raw.year.trim() : null);
  const container = firstString(raw["container-title"], raw.journal, raw["event-title"]);
  const doi = firstString(raw.DOI, raw.doi);
  const url = firstString(raw.URL, raw.url);
  const status = firstString(raw.status, raw.genre);
  const note = firstString(raw.note);
  const archive = firstString(raw.archive, raw.archive_location, raw.repository, raw.publisher);
  const fields: Record<string, string> = { title };
  const fieldOrder: Array<[string, string]> = [["title", title]];
  const add = (name: string, value: string | null): void => { if (value) { fields[name] = value; fieldOrder.push([name, value]); } };
  if (authorsRaw) { fields.author = authorsRaw; fieldOrder.unshift(["author", authorsRaw]); }
  if (container) add("journal", container);
  if (year) add("year", year);
  if (doi) add("doi", doi);
  if (url) add("url", url);
  if (status) add("status", status);
  if (note) add("note", note);
  if (archive) add("archive", archive);
  return { citationKey, entryType, fields, fieldOrder };
}
function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function parseZoteroNative(content: string, label: string): Array<{ key: string; entryType: string; fields: Record<string, string>; fieldOrder: Array<[string, string]> }> {
  let parsed: unknown;
  try { parsed = JSON.parse(content); } catch { throw new Error(`${label}: content is not valid JSON.`); }
  if (!isObject(parsed) || !Array.isArray(parsed.items)) throw new Error(`${label}: Zotero JSON must be an object with an items array.`);
  interface NativeDoc { key: string; entryType: string; fields: Record<string, string>; fieldOrder: Array<[string, string]>; }
  const docs: NativeDoc[] = [];
  parsed.items.forEach((item, itemIndex) => {
    const itemPath = `${label}.items[${itemIndex}]`;
    if (!isObject(item) || !isObject(item.data)) throw new Error(`${itemPath} must be an object with a data object.`);
    const data = item.data;
    const itemType = typeof data.itemType === "string" ? data.itemType : "";
    if (["attachment", "note", "annotation"].includes(itemType)) return;
    const extra = typeof data.extra === "string" ? data.extra : "";
    const extraMap: Record<string, string> = {};
    for (const line of extra.split(/\r?\n/)) {
      const match = /^\s*([^:]+):\s*(.*)$/.exec(line);
      if (match) extraMap[match[1].trim().toLowerCase()] = match[2].trim();
    }
    const key = firstString(data.citationKey, data["citation-key"], data.citekey, extraMap["citation key"], item.key, data.key);
    if (!key) throw new Error(`${itemPath} is missing a citation key (citation-key/data.key).`);
    const title = typeof data.title === "string" ? data.title.trim() : "";
    if (!title) throw new Error(`${itemPath} ("${key}") is missing a string title.`);
    const creators = data.creators;
    let authorsRaw = "";
    if (creators !== undefined) {
      if (!Array.isArray(creators)) throw new Error(`${itemPath}.data.creators must be an array.`);
      const authors = creators.filter((creator): creator is Record<string, unknown> => isObject(creator) && (creator.creatorType === undefined || creator.creatorType === "author"));
      authorsRaw = authors.map(creator => {
        const lastName = typeof creator.lastName === "string" ? creator.lastName.trim() : "";
        const firstName = typeof creator.firstName === "string" ? creator.firstName.trim() : "";
        if (lastName || firstName) return [lastName, firstName].filter(Boolean).join(", ");
        return typeof creator.name === "string" ? creator.name.trim() : "";
      }).filter(Boolean).join(" and ");
    }
    const dateMatch = typeof data.date === "string" ? /\b(\d{4})\b/.exec(data.date) : null;
    const fields: Record<string, string> = { title };
    const fieldOrder: Array<[string, string]> = [["title", title]];
    const add = (name: string, value: string | null): void => { if (value) { fields[name] = value; fieldOrder.push([name, value]); } };
    if (authorsRaw) { fields.author = authorsRaw; fieldOrder.unshift(["author", authorsRaw]); }
    add("journal", firstString(data.publicationTitle, data.proceedingsTitle, data.bookTitle));
    add("year", dateMatch ? dateMatch[1] : null);
    add("doi", firstString(data.DOI, data.doi));
    add("url", typeof data.url === "string" ? data.url : null);
    add("status", firstString(data.status, extraMap.status));
    add("archive", firstString(data.archiveID, data.repository, extraMap.repository));
    if (extraMap["archive location"] || extraMap["archive prefix"]) add("archiveprefix", firstString(extraMap["archive prefix"], extraMap["archive location"]));
    docs.push({ key, entryType: itemType || "article", fields, fieldOrder });
  });
  if (docs.length === 0) throw new Error(`${label}: Zotero JSON produced no bibliographic records.`);
  return docs;
}

export interface PaperRecordReport {
  citationKey: string;
  keyProtected: boolean;
  sourceId: string;
  sourceFormat: PaperImportFormat;
  entryType: string;
  status: PaperStatus;
  title: string;
  authors: string[];
  year: string | null;
  container: string | null;
  doi: string | null;
  url: string | null;
}
export interface PaperDuplicateConflict {
  field: string;
  values: Array<{ citationKey: string; sourceId: string; value: string | null }>;
}
export interface PaperDuplicateGroup {
  doi: string;
  entries: Array<{ citationKey: string; sourceId: string; keyProtected: boolean; status: PaperStatus; title: string }>;
  metadataMatches: boolean;
  conflicts: PaperDuplicateConflict[];
  protectedKeyConflict: boolean;
  status: "ready-to-merge" | "conflict-needs-review";
  proposedMerge: { citationKey: string; citationKeys: string[]; keyProtected: boolean } | null;
}
export interface PaperLibraryReport {
  version: 1;
  imports: Array<{ id: string; format: PaperImportFormat; recordCount: number; note: string }>;
  records: PaperRecordReport[];
  groups: {
    preprints: PaperRecordReport[];
    accepted: PaperRecordReport[];
    corrections: PaperRecordReport[];
    retractions: PaperRecordReport[];
  };
  duplicateGroups: PaperDuplicateGroup[];
  keyCollisions: Array<{
    citationKey: string;
    entries: Array<{ sourceId: string; doi: string | null; title: string; status: PaperStatus }>;
    conflict: true;
    reason: string;
  }>;
  mergeReview: {
    requiresReview: true;
    applied: false;
    duplicateGroupCount: number;
    mergeableCount: number;
    conflictCount: number;
    readyToMergeDois: string[];
    conflictingDois: string[];
  };
  roundTrip: {
    format: "bibtex";
    entryCount: number;
    protectedKeys: string[];
    protectedKeysMissing: string[];
    bibtex: string;
  };
  externalLookups: { performed: false; requiresConsent: true; note: string };
  status: "clean" | "review-required" | "conflicts";
  blockers: string[];
  requiresReview: true;
  applied: false;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

function compareFieldValue(record: ParsedEntry, field: string): string | null {
  if (field === "title") return record.title;
  if (field === "authors") return record.authors.length > 0 ? record.authors.join(" and ") : null;
  if (field === "year") return record.year;
  if (field === "container") return record.container;
  if (field === "status") return record.status;
  return null;
}

export function evaluatePaperLibrary(options: PaperLibraryOptions): PaperLibraryReport {
  if (!isObject(options)) throw new Error("Paper-library arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (!Array.isArray(opts.imports) || opts.imports.length < 1 || opts.imports.length > 50) throw new Error("imports must be an array of 1 to 50 entries.");
  let protectedKeysInput: string[] = [];
  if (opts.protectedKeys !== undefined) {
    if (!Array.isArray(opts.protectedKeys) || opts.protectedKeys.length > 500) throw new Error("protectedKeys must be an array of up to 500 strings.");
    const seen = new Set<string>();
    for (let index = 0; index < opts.protectedKeys.length; index++) {
      const key = nonEmpty(opts.protectedKeys[index], `protectedKeys[${index}]`, 300);
      if (seen.has(key)) throw new Error(`Duplicate protected key "${key}".`);
      seen.add(key);
      protectedKeysInput.push(key);
    }
  }
  const protectedKeys = new Set(protectedKeysInput);

  interface ImportParsed { id: string; format: PaperImportFormat; entries: ParsedEntry[]; note: string; }
  const parsedImports: ImportParsed[] = [];
  const importIds = new Set<string>();
  const records: ParsedEntry[] = [];
  for (let importIndex = 0; importIndex < opts.imports.length; importIndex++) {
    const raw = opts.imports[importIndex];
    const path = `imports[${importIndex}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = raw.id === undefined ? `import-${importIndex + 1}` : nonEmpty(raw.id, `${path}.id`, 200);
    if (importIds.has(id)) throw new Error(`Duplicate import id "${id}".`);
    importIds.add(id);
    if (!FORMATS.includes(raw.format as PaperImportFormat)) throw new Error(`${path}.format must be one of bibtex, better-bibtex, csl-json, zotero-json.`);
    const format = raw.format as PaperImportFormat;
    if (typeof raw.content !== "string") throw new Error(`${path}.content must be a string.`);
    if (raw.content.length > 5_000_000) throw new Error(`${path}.content is limited to 5000000 characters.`);
    const label = `${path} (${format})`;
    const entries: ParsedEntry[] = [];
    let note = "";
    if (format === "bibtex" || format === "better-bibtex") {
      const rawEntries = parseBibtex(raw.content, label);
      rawEntries.forEach((entry, index) => {
        const record = makeEntry({
          citationKey: entry.citationKey, entryType: entry.entryType, bibtexEntryType: entry.entryType,
          fields: entry.fields, fieldOrder: entry.fieldOrder,
        }, id, format, index, protectedKeys);
        entries.push(record);
      });
      note = format === "better-bibtex" ? "Better BibTeX/BibTeX text parsed; entry keys retained verbatim." : "BibTeX text parsed; entry keys and field values retained verbatim.";
    } else if (format === "csl-json") {
      let parsed: unknown;
      try { parsed = JSON.parse(raw.content); } catch { throw new Error(`${label}: content is not valid JSON.`); }
      if (!Array.isArray(parsed)) throw new Error(`${label}: CSL-JSON content must be an array of items.`);
      if (parsed.length === 0) throw new Error(`${label}: CSL-JSON produced no records.`);
      parsed.forEach((item, index) => {
        const mapped = parseCslItem(item, `${label}[${index}]`);
        entries.push(makeEntry({
          citationKey: mapped.citationKey, entryType: mapped.entryType, bibtexEntryType: bibTypeFor(mapped.entryType),
          fields: mapped.fields, fieldOrder: mapped.fieldOrder,
        }, id, format, index, protectedKeys));
      });
      note = "CSL-JSON items parsed; citation-key/citationKey/citekey/id retained as stable citation key.";
    } else {
      const docs = parseZoteroNative(raw.content, label);
      docs.forEach((doc, index) => {
        entries.push(makeEntry({
          citationKey: doc.key, entryType: doc.entryType, bibtexEntryType: bibTypeFor(doc.entryType),
          fields: doc.fields, fieldOrder: doc.fieldOrder,
        }, id, format, index, protectedKeys));
      });
      note = "Zotero JSON bibliographic items parsed (attachments/notes/annotations skipped); data.citationKey or key retained.";
    }
    parsedImports.push({ id, format, entries, note });
    records.push(...entries);
  }
  const recordByKey = new Map<string, PaperRecordReport>();
  const recordReports: PaperRecordReport[] = records.map(record => {
    const report: PaperRecordReport = {
      citationKey: record.citationKey, keyProtected: record.keyProtected, sourceId: record.sourceId,
      sourceFormat: record.sourceFormat, entryType: record.entryType, status: record.status,
      title: record.title, authors: record.authors, year: record.year, container: record.container,
      doi: record.doi, url: record.url,
    };
    return report;
  });
  recordReports.forEach(report => { if (!recordByKey.has(report.citationKey)) recordByKey.set(report.citationKey, report); });

  const groups = {
    preprints: recordReports.filter(record => record.status === "preprint"),
    accepted: recordReports.filter(record => record.status === "accepted"),
    corrections: recordReports.filter(record => record.status === "correction"),
    retractions: recordReports.filter(record => record.status === "retraction"),
  };

  const byDoi = new Map<string, ParsedEntry[]>();
  for (const record of records) {
    if (record.doi === null) continue;
    const list = byDoi.get(record.doi) ?? [];
    list.push(record);
    byDoi.set(record.doi, list);
  }
  const duplicateGroups: PaperDuplicateGroup[] = [];
  for (const [doi, group] of byDoi) {
    if (group.length < 2) continue;
    const conflicts: PaperDuplicateConflict[] = [];
    for (const field of ["title", "authors", "year", "container", "status"]) {
      const values = group.map(record => compareFieldValue(record, field));
      const distinct = new Set(values.map(compareValue));
      if (distinct.size > 1) {
        conflicts.push({
          field,
          values: group.map((record, index) => ({
            citationKey: record.citationKey, sourceId: record.sourceId,
            value: field === "status" ? values[index] : (Array.isArray(values[index]) ? (values[index] as string[]).join(" and ") : values[index]),
          })),
        });
      }
    }
    const protectedInGroup = group.filter(record => record.keyProtected);
    const distinctProtected = Array.from(new Set(protectedInGroup.map(record => record.citationKey)));
    const protectedKeyConflict = distinctProtected.length > 1;
    if (protectedKeyConflict) {
      conflicts.push({
        field: "protected-citation-key",
        values: protectedInGroup.map(record => ({ citationKey: record.citationKey, sourceId: record.sourceId, value: record.citationKey })),
      });
    }
    const status = conflicts.length === 0 && !protectedKeyConflict ? "ready-to-merge" : "conflict-needs-review";
    const primary = protectedInGroup.length > 0 && distinctProtected.length === 1
      ? protectedInGroup[0].citationKey
      : group[0].citationKey;
    duplicateGroups.push({
      doi,
      entries: group.map(record => ({
        citationKey: record.citationKey, sourceId: record.sourceId, keyProtected: record.keyProtected,
        status: record.status, title: record.title,
      })),
      metadataMatches: conflicts.length === 0 && !protectedKeyConflict,
      conflicts,
      protectedKeyConflict,
      status,
      proposedMerge: status === "ready-to-merge"
        ? {
          citationKey: primary,
          citationKeys: Array.from(new Set(group.map(record => record.citationKey))),
          keyProtected: group.some(record => record.keyProtected),
        }
        : null,
    });
  }

  const keyGroups = new Map<string, ParsedEntry[]>();
  for (const record of records) {
    const list = keyGroups.get(record.citationKey) ?? [];
    list.push(record);
    keyGroups.set(record.citationKey, list);
  }
  const keyCollisions: PaperLibraryReport["keyCollisions"] = [];
  for (const [citationKey, group] of keyGroups) {
    if (group.length < 2) continue;
    const dois = new Set(group.map(record => record.doi));
    const singleSharedDoi = dois.size === 1 && !dois.has(null);
    if (singleSharedDoi) continue; // duplicate DOI group handles identical-key duplicates
    keyCollisions.push({
      citationKey,
      entries: group.map(record => ({ sourceId: record.sourceId, doi: record.doi, title: record.title, status: record.status })),
      conflict: true,
      reason: `Citation key "${citationKey}" is shared by ${group.length} entries with differing identity (${Array.from(new Set(group.map(record => record.doi ?? "no DOI"))).join(", ")}); stable keys are never auto-renamed.`,
    });
  }

  // Round-trip BibTeX with original keys, field values, braces and Unicode accents preserved.
  const serializeEntry = (record: ParsedEntry): string => {
    const fields = record.fieldOrder.filter(([name], index, list) => list.findIndex(([other]) => other === name) === index);
    const lines = fields.map(([name, value]) => `  ${name} = {${value}}`);
    return `@${record.bibtexEntryType}{${record.citationKey},\n${lines.join(",\n")}\n}`;
  };
  const bibtex = records.map(serializeEntry).join("\n\n") + (records.length > 0 ? "\n" : "");
  const presentKeys = new Set(records.map(record => record.citationKey));
  const protectedKeysPresent = Array.from(protectedKeys).filter(key => presentKeys.has(key));
  const protectedKeysMissing = Array.from(protectedKeys).filter(key => !presentKeys.has(key));

  const mergeableCount = duplicateGroups.filter(group => group.status === "ready-to-merge").length;
  const conflictCount = duplicateGroups.filter(group => group.status === "conflict-needs-review").length + keyCollisions.length;
  const status: PaperLibraryReport["status"] = conflictCount > 0 ? "conflicts" : duplicateGroups.length > 0 ? "review-required" : "clean";
  const blockers: string[] = [];
  for (const group of duplicateGroups) {
    if (group.status === "conflict-needs-review") {
      blockers.push(`Duplicate DOI "${group.doi}" has conflicting metadata (${group.conflicts.map(conflict => conflict.field).join(", ")}); review before merging.`);
    }
  }
  for (const collision of keyCollisions) blockers.push(collision.reason);

  const findings: string[] = [];
  findings.push(`Paper library reconciliation across ${parsedImports.length} import(s): ${records.length} record(s) (${groups.preprints.length} preprint(s), ${groups.accepted.length} accepted, ${groups.corrections.length} correction(s), ${groups.retractions.length} retraction(s)), ${duplicateGroups.length} duplicate DOI group(s) (${mergeableCount} mergeable, ${duplicateGroups.length - mergeableCount} conflicting), ${keyCollisions.length} citation-key collision(s); status ${status}.`);
  for (const entry of parsedImports) findings.push(`Import "${entry.id}" (${entry.format}): ${entry.entries.length} record(s); ${entry.note}`);
  for (const record of records) {
    findings.push(`Record "${record.citationKey}"${record.keyProtected ? " [protected key]" : ""} from ${record.sourceId} (${record.sourceFormat}): status ${record.status}, title "${record.title}", authors ${record.authors.length}, year ${record.year ?? "unknown"}, DOI ${record.doi ?? "none"}.`);
  }
  for (const group of duplicateGroups) {
    findings.push(`Duplicate DOI "${group.doi}": entries [${group.entries.map(entry => entry.citationKey).join(", ")}]; metadataMatches=${group.metadataMatches}; status ${group.status}.`);
    for (const conflict of group.conflicts) {
      findings.push(`Duplicate DOI conflict "${group.doi}" field ${conflict.field}: ${conflict.values.map(value => `${value.citationKey}=${value.value ?? "null"}`).join(" ; ")}.`);
    }
    if (group.proposedMerge) findings.push(`Proposed merge for DOI "${group.doi}": primary key "${group.proposedMerge.citationKey}", retained citation keys [${group.proposedMerge.citationKeys.join(", ")}], keyProtected=${group.proposedMerge.keyProtected}; merge requires review and was not applied.`);
  }
  for (const collision of keyCollisions) findings.push(`Key collision: ${collision.reason}`);
  findings.push(`Round-trip BibTeX: ${records.length} entry/entries with keys retained verbatim; protected keys preserved [${protectedKeysPresent.join(", ") || "(none)"}]${protectedKeysMissing.length > 0 ? `; protectedKeys missing from imports [${protectedKeysMissing.join(", ")}]` : ""}.`);
  findings.push("External metadata/DOI lookups were not performed (performed=false, requiresConsent=true); any external lookup requires explicit user consent.");
  findings.push("Draft preview only: duplicate-DOI merges, protected-key collisions and bibliography writes require review; nothing was merged, written or looked up (applied=false, requiresReview=true, executionAllowed=false).");

  return {
    version: 1,
    imports: parsedImports.map(entry => ({ id: entry.id, format: entry.format, recordCount: entry.entries.length, note: entry.note })),
    records: recordReports,
    groups,
    duplicateGroups,
    keyCollisions,
    mergeReview: {
      requiresReview: true, applied: false,
      duplicateGroupCount: duplicateGroups.length, mergeableCount, conflictCount,
      readyToMergeDois: duplicateGroups.filter(group => group.status === "ready-to-merge").map(group => group.doi),
      conflictingDois: duplicateGroups.filter(group => group.status === "conflict-needs-review").map(group => group.doi),
    },
    roundTrip: { format: "bibtex", entryCount: records.length, protectedKeys: protectedKeysPresent, protectedKeysMissing, bibtex },
    externalLookups: {
      performed: false, requiresConsent: true,
      note: "No external DOI/metadata/retraction lookups were performed; any external lookup requires explicit user consent.",
    },
    status,
    blockers,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Imports are parsed by format: bibtex/better-bibtex scan @type{key, field = {value}|"value"|bare#...} entries with @string macro substitution, balanced braces/quotes, comments skipped, lower-cased field names and raw values retained; csl-json parses an array of items retaining citation key from citation-key/citationKey/citekey (or string id), mapping type/title/author/issued.date-parts[0][0]/container-title/DOI/URL/status/note/archive; zotero-json parses {items:[{key,data}]}, skipping attachment/note/annotation itemTypes and mapping data.citationKey or extra "Citation Key:" or item.key/data.key, creators (creatorType author or all when absent) as "Last, First" joined by " and ", date's first 4-digit year, publicationTitle/DOI/url/status/archive and extra "Status:". Status classification checks type+status for /retract/ => retraction, /corrig|errat|correction/ => correction, /preprint|posted-content|unpublished/ => preprint, then archive markers /arxiv|biorxiv|medrxiv|preprint|ssrn|osf/ with no journal/booktitle/container-title/event-title and status not accepted => preprint, note retract without venue => retraction, else accepted. DOI normalization trims, strips https?://(dx.)?doi.org/ and doi: prefixes, lowercases. Duplicate DOI groups compare title/authors/year/container/status after LaTeX accent decoding (common accents), brace removal, whitespace collapse and lowercasing; any distinct value adds a conflict field, and >1 distinct protected citation keys adds protected-citation-key conflict. A group is ready-to-merge only with zero conflicts, with proposed primary key = the single protected key if one exists else first entry's key and citationKeys = unique keys in input order; otherwise conflict-needs-review with proposedMerge=null. Citation-key collisions group records by key and flag groups of >=2 whose DOI set is not exactly one shared non-null DOI. Groups partition records by status. Round-trip BibTeX serializes every record in input order as @bibtexEntryType{key, field = {raw value}}, unique field order, original key and raw values (braces/accents/Unicode) preserved; protectedKeys marks keys protected and lists missing ones. External lookups are never performed. Status is conflicts if any duplicate conflict or key collision, else review-required if duplicate groups exist, else clean.`,
    assumptions: [
      "Imports, format names, content strings and optional protectedKeys are explicit caller-supplied export text; the tool reads/writes no Zotero/Better BibTeX database, accesses no network, and does not verify DOIs, retraction notices or citation metadata against external services.",
      "The BibTeX parser implements a pragmatic subset of braced/quoted/bare values with # concatenation, @string macros, balanced braces, comments and nested delimiters; it preserves raw field text (including TeX accent braces) for round-trip and only decodes common LaTeX accent sequences for metadata comparison.",
      "CSL-JSON is treated as an array of items and Zotero native JSON as {items:[{key,data}]}; non-bibliographic Zotero item types attachment/note/annotation are skipped. Citation keys come from explicit citation-key/citationKey/citekey fields, extra Citation Key lines or item/data keys, and are never regenerated or renamed.",
      "Status grouping is derived from entry types/status/archive/note markers using deterministic keyword rules; ambiguous publication types fall back to accepted, and the tool does not interpret journal policy or external retraction databases.",
      "Duplicate DOIs are compared by normalized DOI depth-first across all imports; metadata comparison ignores field formatting differences covered by common accent decoding and case/whitespace normalization, but field-set differences not compared (e.g. abstract, pages) do not create conflicts. Merging only proposes primary/retained keys and is never applied.",
      "Protected keys are only protected from renaming/merging away silently: duplicate DOI groups with two distinct protected keys conflict, missing protected keys are reported, and round-trip output keeps every entry key verbatim. Accented names/titles are preserved as input Unicode or TeX braces; no transliteration or normalization is written back.",
    ],
    exclusions: [
      "No BibTeX/BibLaTeX/CSL complete grammar, biblatex-only features, crossref/inheritance, encoding detection, Unicode normalization/canonicalization, citation key generation, deduplication of non-DOI entries, or BibTeX database writes are performed.",
      "No external DOI metadata, retraction, preprint-to-journal linkage or library lookup is performed; external lookups require separate user consent and are explicitly reported as not performed.",
      "Duplicate records without DOI, citation-key collisions, protected-key conflicts and metadata conflicts are reported for review and never auto-merged or auto-renamed; the proposed merge is advisory and applied=false. No import file is modified.",
      "Zotero collections, notes attachments, annotations, tags, creator roles beyond author/editor, date ranges, item relations and Better BibTeX-specific export metadata are ignored beyond the mapped fields above; CSL JSON objects with non-array top-level items or Zotero translator exports with other envelopes are refused.",
      "Round-trip BibTeX output is a readable regeneration from parsed fields (not byte-identical formatting): comments, @preamble/@string definition blocks, field-name casing, whitespace/line wrapping and delimiters are not preserved.",
    ],
  };
}

export function paperLibraryTool(): AppTool {
  return {
    name: "app__run_paper_library_reconcile",
    description:
      "Read-only paper-library reconciliation over explicit Zotero / Better BibTeX exports (BibTeX/Better BibTeX text, CSL-JSON, Zotero JSON). Retains stable citation keys including protected keys, groups preprints, accepted papers, corrections and retractions, reviews duplicate DOI matches and conflicting metadata before merging, detects citation-key collisions, round-trips a shared BibTeX bibliography preserving accented names and protected keys verbatim, and never performs external lookups without consent. Never writes library files or merges records.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["imports"],
      properties: {
        imports: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["format", "content"],
            properties: {
              id: { type: "string", minLength: 1 },
              format: { type: "string", enum: ["bibtex", "better-bibtex", "csl-json", "zotero-json"] },
              content: { type: "string" },
            },
          },
        },
        protectedKeys: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
      },
    },
    invoke: async (args) => evaluatePaperLibrary(args as unknown as PaperLibraryOptions),
  };
}
