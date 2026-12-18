/**
 * Incremental vault index rules: Markdown front matter, aliases, properties,
 * tags, headings, links, attachment references and metadata queries such as
 * `tag:turbulence status:unread`. Pure (no node builtins) so the Studio
 * renderer, main host and tests share one parser and matcher.
 */
import type { Note, VaultAttachmentRef, VaultPropertyValue } from "./studio";

export interface ParsedNote extends Note {
  title: string;
  aliases: string[];
  properties: Record<string, VaultPropertyValue>;
  headings: string[];
  attachments: VaultAttachmentRef[];
  unread: boolean;
}

const TAG_RE = /(?:^|\s)#([\p{L}\d_/-]+)/gu;
const KEY_RE = /@\w+\s*\{\s*([^,\s]+)/g;
const WIKI_TARGET = /\[\[([^\]|#\n]+)(?:[^\]\n]*)\]\]/g;
const EMBED_TARGET = /!\[\[([^\]|#\n]+)(?:[^\]\n]*)\]\]/g;
const MD_LINK = /!?\[[^\]\n]*\]\(\s*<?([^)>\s]+)>?(?:\s+["'][^"']*["'])?\s*\)/g;

function stripQuotes(value: string): string {
  const text = value.trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1);
  }
  return text;
}

function parseScalar(raw: string): VaultPropertyValue {
  const text = raw.trim();
  if (text.startsWith("[") && text.endsWith("]")) {
    const inner = text.slice(1, -1);
    const values: string[] = [];
    let current = "";
    let quote: string | null = null;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (quote) {
        if (ch === quote) quote = null;
        else current += ch;
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ",") { if (current.trim()) values.push(stripQuotes(current)); current = ""; }
      else current += ch;
    }
    if (current.trim()) values.push(stripQuotes(current));
    return values;
  }
  const unquoted = stripQuotes(text);
  if (/^(true|yes)$/i.test(unquoted)) return true;
  if (/^(false|no)$/i.test(unquoted)) return false;
  if (unquoted !== "" && Number.isFinite(Number(unquoted))) return Number(unquoted);
  return unquoted;
}

function parseProperties(text: string): { properties: Record<string, VaultPropertyValue>; body: string } {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { properties: {}, body: text };
  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---" || lines[i].trim() === "...") { close = i; break; }
  }
  if (close < 0) return { properties: {}, body: text };
  const properties: Record<string, VaultPropertyValue> = {};
  let currentKey: string | undefined;
  for (let i = 1; i < close; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && currentKey) {
      const existing = properties[currentKey];
      const value = stripQuotes(item[1]);
      if (Array.isArray(existing)) existing.push(value);
      else properties[currentKey] = existing === undefined || existing === "" ? [value] : [String(existing), value];
      continue;
    }
    const field = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (!field) continue;
    currentKey = field[1];
    const raw = field[2].trim();
    if (raw === "") properties[currentKey] = [];
    else properties[currentKey] = parseScalar(raw);
  }
  return { properties, body: lines.slice(close + 1).join("\n") };
}

function stringList(value: VaultPropertyValue | undefined): string[] {
  if (Array.isArray(value)) return value.map(item => item.trim()).filter(Boolean);
  if (typeof value === "string" && value.trim()) return [value.trim()];
  if (typeof value === "number" || typeof value === "boolean") return [String(value)];
  return [];
}

function normalizeAttachmentTarget(raw: string): string | undefined {
  let target = raw.trim().replace(/^<|>$/g, "");
  if (!target || target.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("\\")) return undefined;
  target = target.split(/[?#]/, 1)[0];
  try { target = decodeURIComponent(target); } catch { /* keep literal */ }
  target = target.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!target || target.length > 512) return undefined;
  return target;
}

function attachmentKind(target: string, embed: boolean): "embed" | "link" {
  return embed ? "embed" : "link";
}

function looksLikeAttachment(target: string): boolean {
  const name = target.split("/").pop() ?? target;
  if (!/\.[A-Za-z0-9]{1,10}$/.test(name)) return false;
  return !/\.(md|markdown)$/i.test(name);
}

/** Parse one Markdown or BibTeX note into the metadata the index stores. */
export function parseVaultNote(file: string, text: string): ParsedNote {
  const isMarkdown = /\.md$/i.test(file);
  const { properties, body } = isMarkdown ? parseProperties(text) : { properties: {}, body: text };
  const base = file.split("/").pop()!;
  const title = typeof properties.title === "string" && properties.title.trim()
    ? properties.title.trim()
    : base.replace(/\.(md|bib)$/i, "");
  const aliases = [...new Set([
    ...stringList(properties.aliases),
    ...stringList(properties.alias),
  ])].slice(0, 64);
  const tags = [...new Set([
    ...stringList(properties.tags),
    ...stringList(properties.tag),
    ...[...body.matchAll(TAG_RE)].map(match => match[1]),
  ].map(tag => tag.replace(/^#/, "")).filter(Boolean).slice(0, 128))];
  const links = isMarkdown
    ? [...new Set([...body.matchAll(WIKI_TARGET)].map(match => match[1].trim()))]
    : [];
  const keys = [...text.matchAll(KEY_RE)].map(match => match[1]);
  const headings = isMarkdown
    ? body.split(/\r?\n/).flatMap(line => {
        const match = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
        return match ? [match[1].trim()] : [];
      }).slice(0, 512)
    : [];
  const attachments: VaultAttachmentRef[] = [];
  const seen = new Set<string>();
  const pushAttachment = (raw: string, kind: "embed" | "link") => {
    const target = normalizeAttachmentTarget(raw);
    if (!target || !looksLikeAttachment(target)) return;
    const id = `${kind}\0${target}`;
    if (seen.has(id)) return;
    seen.add(id);
    attachments.push({ target, kind: attachmentKind(target, kind === "embed") });
  };
  if (isMarkdown) {
    for (const match of body.matchAll(EMBED_TARGET)) pushAttachment(match[1], "embed");
    for (const match of body.matchAll(WIKI_TARGET)) {
      if (match.index !== undefined && match.index > 0 && body[match.index - 1] === "!") continue;
      pushAttachment(match[1], "link");
    }
    for (const match of body.matchAll(MD_LINK)) {
      const full = match[0];
      if (/^!\[/.test(full) || /^!\[\[/.test(full)) pushAttachment(match[1], "embed");
      else pushAttachment(match[1], "link");
    }
  }
  const status = typeof properties.status === "string" ? properties.status.trim().toLowerCase() : undefined;
  const unread = status === "unread" || properties.unread === true || tags.some(tag => tag.toLowerCase() === "unread");
  return {
    file, links, tags, keys, title, aliases, properties, headings, attachments, unread,
  };
}

export interface VaultQuery {
  raw: string;
  filters: {
    tags: string[];
    statuses: string[];
    unread?: boolean;
    properties: { key: string; value?: string }[];
    aliases: string[];
    attachments: string[];
    paths: string[];
  };
  terms: string[];
  /** Free text terms joined by single spaces (for excerpt matching). */
  text: string;
}

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: string | null = null;
  let started = false;
  for (const ch of input) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started || current) tokens.push(current);
      current = "";
      started = false;
    } else {
      current += ch;
      started = true;
    }
  }
  if (started || current) tokens.push(current);
  return tokens;
}

/** Parse metadata filters and free terms; unknown `prefix:value` tokens are free text. */
export function parseVaultQuery(raw: string): VaultQuery {
  const query: VaultQuery = {
    raw: String(raw ?? ""),
    filters: { tags: [], statuses: [], properties: [], aliases: [], attachments: [], paths: [] },
    terms: [], text: "",
  };
  const tokens = tokenize(query.raw.trim());
  for (const token of tokens) {
    if (!token) continue;
    if (token.startsWith("#") && token.length > 1) {
      query.filters.tags.push(token.slice(1).toLowerCase());
      continue;
    }
    const colon = token.indexOf(":");
    if (colon > 0) {
      const prefix = token.slice(0, colon).toLowerCase();
      const value = token.slice(colon + 1).trim();
      if (prefix === "tag" || prefix === "tags") { if (value) query.filters.tags.push(value.replace(/^#/, "").toLowerCase()); continue; }
      if (prefix === "status") { if (value) query.filters.statuses.push(value.toLowerCase()); continue; }
      if (prefix === "unread") {
        if (/^(true|yes|1)$/i.test(value)) query.filters.unread = true;
        else if (/^(false|no|0)$/i.test(value)) query.filters.unread = false;
        else query.filters.statuses.push(value.toLowerCase());
        continue;
      }
      if (prefix === "property" || prefix === "prop") {
        const eq = value.indexOf("=");
        if (eq > 0) query.filters.properties.push({ key: value.slice(0, eq).trim().toLowerCase(), value: value.slice(eq + 1).trim().toLowerCase() });
        else if (value) query.filters.properties.push({ key: value.toLowerCase() });
        continue;
      }
      if (prefix === "alias") { if (value) query.filters.aliases.push(value.toLowerCase()); continue; }
      if (prefix === "attachment" || prefix === "att") { if (value) query.filters.attachments.push(value.toLowerCase()); continue; }
      if (prefix === "path" || prefix === "file") { if (value) query.filters.paths.push(value.toLowerCase()); continue; }
    }
    query.terms.push(token.toLowerCase());
  }
  query.text = query.terms.join(" ");
  return query;
}

function hasFilters(query: VaultQuery): boolean {
  const f = query.filters;
  return !!(
    f.tags.length || f.statuses.length || f.unread !== undefined || f.properties.length ||
    f.aliases.length || f.attachments.length || f.paths.length
  );
}

export function vaultQueryHasFilters(query: VaultQuery): boolean {
  return hasFilters(query);
}

function propertyMatches(note: Note, key: string, value?: string): boolean {
  const properties = note.properties ?? {};
  const entry = Object.entries(properties).find(([name]) => name.toLowerCase() === key);
  if (!entry) return false;
  if (value === undefined) return true;
  const values = Array.isArray(entry[1]) ? entry[1] : [entry[1]];
  return values.some(item => String(item).toLowerCase() === value);
}

function matchNote(note: Note, query: VaultQuery, includeTerms = true): string[] | undefined {
  const reasons: string[] = [];
  const tags = (note.tags ?? []).map(tag => tag.toLowerCase());
  for (const required of query.filters.tags) {
    if (!tags.some(tag => tag === required || tag.startsWith(required + "/"))) return undefined;
    reasons.push(`tag:${required}`);
  }
  for (const status of query.filters.statuses) {
    const value = note.properties?.status;
    const statusMatch = typeof value === "string" && value.trim().toLowerCase() === status;
    const unreadMatch = status === "unread" && note.unread === true;
    if (!statusMatch && !unreadMatch) return undefined;
    reasons.push(`status:${status}`);
  }
  if (query.filters.unread !== undefined) {
    if ((note.unread === true) !== query.filters.unread) return undefined;
    reasons.push(`unread:${query.filters.unread}`);
  }
  for (const prop of query.filters.properties) {
    if (!propertyMatches(note, prop.key, prop.value)) return undefined;
    reasons.push(`property:${prop.key}${prop.value !== undefined ? `=${prop.value}` : ""}`);
  }
  for (const alias of query.filters.aliases) {
    if (!(note.aliases ?? []).some(item => item.toLowerCase().includes(alias))) return undefined;
    reasons.push(`alias:${alias}`);
  }
  for (const attachment of query.filters.attachments) {
    if (!(note.attachments ?? []).some(item => item.target.toLowerCase().includes(attachment) || (item.resolved ?? "").toLowerCase().includes(attachment))) return undefined;
    reasons.push(`attachment:${attachment}`);
  }
  for (const path of query.filters.paths) {
    if (!note.file.toLowerCase().includes(path)) return undefined;
    reasons.push(`path:${path}`);
  }
  if (includeTerms && query.terms.length) {
    const haystack = [
      note.file, note.title ?? "", ...(note.aliases ?? []), ...(note.tags ?? []), ...(note.headings ?? []),
      ...Object.entries(note.properties ?? {}).flatMap(([key, value]) => [key, ...(Array.isArray(value) ? value : [String(value)])]),
    ].join("\n").toLowerCase();
    for (const term of query.terms) {
      if (!haystack.includes(term)) return undefined;
      reasons.push(`text:${term}`);
    }
  }
  return reasons;
}

export interface VaultQueryResult {
  query: string;
  parsed: VaultQuery;
  notes: Note[];
  /** Per matched note, the filters/terms that selected it. */
  reasons: Record<string, string[]>;
  metadataOnly: boolean;
}

/** Notes matching only the metadata filters of an already parsed query. */
export function filterVaultNotes(notes: readonly Note[], parsed: VaultQuery): Note[] {
  return notes.filter(note => matchNote(note, parsed, false) !== undefined);
}

/** Filter notes by a metadata query; matches all filters and all free terms. */
export function queryVaultNotes(notes: readonly Note[], raw: string): VaultQueryResult {
  const parsed = parseVaultQuery(raw);
  const matched: Note[] = [];
  const reasons: Record<string, string[]> = {};
  for (const note of notes) {
    const why = matchNote(note, parsed);
    if (!why) continue;
    matched.push(note);
    reasons[note.file] = why;
  }
  matched.sort((a, b) => a.file.localeCompare(b.file));
  return { query: parsed.raw, parsed, notes: matched, reasons, metadataOnly: hasFilters(parsed) };
}

/** Resolve a wiki target against note paths and unique aliases; ambiguous targets stay unresolved. */
export function resolveWikiTarget(target: string, notes: readonly Note[]): string | undefined {
  const wanted = target.trim().toLowerCase();
  if (!wanted) return undefined;
  const pathMatches = notes.filter(note => {
    const file = note.file.toLowerCase();
    const stem = file.replace(/\.md$/i, "");
    const base = stem.split("/").pop()!;
    return file === wanted || stem === wanted || base === wanted || file === wanted + ".md";
  });
  if (pathMatches.length === 1) return pathMatches[0].file;
  if (pathMatches.length > 1) {
    const exact = pathMatches.find(note => {
      const file = note.file.toLowerCase();
      return file === wanted || file === wanted + ".md";
    });
    return exact?.file;
  }
  const aliasMatches = notes.filter(note => (note.aliases ?? []).some(alias => alias.toLowerCase() === wanted));
  return aliasMatches.length === 1 ? aliasMatches[0].file : undefined;
}

/** Resolve attachment existence and backlinks over a note set. */
export function resolveVaultRelations(
  notes: readonly Note[],
  allFiles: ReadonlySet<string>,
): { notes: ParsedNote[]; backlinks: Record<string, string[]>; unresolvedAttachments: number } {
  const resolved: ParsedNote[] = notes.map(note => ({
    ...note,
    title: note.title ?? note.file.split("/").pop()!.replace(/\.(md|bib)$/i, ""),
    aliases: [...(note.aliases ?? [])],
    properties: { ...(note.properties ?? {}) },
    headings: [...(note.headings ?? [])],
    attachments: (note.attachments ?? []).map(item => ({ target: item.target, kind: item.kind })),
    unread: note.unread === true,
    backlinks: [],
  }));
  const assetNames = [...allFiles].filter(file => !/\.(md|bib)$/i.test(file));
  const assetByBase = new Map<string, string[]>();
  for (const file of assetNames) {
    const base = file.split("/").pop()!.toLowerCase();
    const list = assetByBase.get(base) ?? [];
    list.push(file);
    assetByBase.set(base, list);
  }
  const filesLower = new Map<string, string>();
  for (const file of allFiles) filesLower.set(file.toLowerCase(), file);
  let unresolvedAttachments = 0;
  const resolvePath = (fromFile: string, target: string): string | undefined => {
    const baseParts = fromFile.split("/").slice(0, -1);
    const combined = target.startsWith("/") ? target.slice(1).split("/") : [...baseParts, ...target.split("/")];
    const clean: string[] = [];
    for (const part of combined) {
      if (!part || part === ".") continue;
      if (part === "..") { if (!clean.length) return undefined; clean.pop(); }
      else clean.push(part);
    }
    const path = clean.join("/");
    if (allFiles.has(path)) return path;
    if (allFiles.has(target) && !target.startsWith("/")) return target;
    const lower = path.toLowerCase();
    const exact = filesLower.get(lower);
    if (exact) return exact;
    const base = clean[clean.length - 1]?.toLowerCase();
    if (base) {
      const matches = assetByBase.get(base) ?? [];
      if (matches.length === 1) return matches[0];
    }
    return undefined;
  };
  for (const note of resolved) {
    note.attachments = note.attachments.map(item => {
      const path = resolvePath(note.file, item.target);
      if (!path) unresolvedAttachments++;
      return path ? { target: item.target, kind: item.kind, resolved: path, exists: true } : { target: item.target, kind: item.kind, exists: false };
    });
  }
  // Index targets once so resolving every link is O(1) even on 50,000-note vaults.
  const targetIndex = new Map<string, ParsedNote[]>();
  const exactIndex = new Map<string, ParsedNote>();
  const aliasIndex = new Map<string, ParsedNote[]>();
  const addIndex = (map: Map<string, ParsedNote[]>, key: string, note: ParsedNote) => {
    const list = map.get(key) ?? [];
    if (list[list.length - 1] !== note) list.push(note);
    map.set(key, list);
  };
  for (const note of resolved) {
    const file = note.file.toLowerCase();
    const stem = file.replace(/\.md$/i, "");
    const base = stem.split("/").pop()!;
    for (const key of new Set([file, stem, base])) addIndex(targetIndex, key, note);
    exactIndex.set(file, note);
    if (!exactIndex.has(stem)) exactIndex.set(stem, note);
    for (const alias of note.aliases) addIndex(aliasIndex, alias.toLowerCase(), note);
  }
  const resolveFast = (target: string): string | undefined => {
    const wanted = target.trim().toLowerCase();
    if (!wanted) return undefined;
    const matches = targetIndex.get(wanted);
    if (matches?.length === 1) return matches[0].file;
    if (matches && matches.length > 1) return exactIndex.get(wanted)?.file;
    const aliases = aliasIndex.get(wanted);
    return aliases?.length === 1 ? aliases[0].file : undefined;
  };
  const backlinkMap = new Map<string, Set<string>>();
  for (const note of resolved) {
    for (const link of note.links) {
      const target = resolveFast(link);
      if (!target || target === note.file) continue;
      if (!backlinkMap.has(target)) backlinkMap.set(target, new Set());
      backlinkMap.get(target)!.add(note.file);
    }
  }
  const backlinks: Record<string, string[]> = {};
  for (const note of resolved) {
    const list = [...(backlinkMap.get(note.file) ?? [])].sort();
    note.backlinks = list;
    if (list.length) backlinks[note.file] = list;
  }
  return { notes: resolved, backlinks, unresolvedAttachments };
}
