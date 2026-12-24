/**
 * Who made each geometry file, part and material of a project, and under what
 * licence, as their files state it. Missing data reads "unknown", never a
 * default licence; sources that disagree are all shown. KKSS reports and does
 * not judge whether sharing is allowed.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Study } from './contracts';

export interface Origin { source?: string; author?: string; licence?: string }

export interface RightsRow {
  study: string;
  kind: 'geometry' | 'part' | 'material';
  name: string;
  source: string;
  author: string;
  licence: string;
  /** Two files state different authors or licences. */
  conflict: boolean;
}

const FIELDS = ['source', 'author', 'licence'] as const;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function origins(value: unknown): Origin[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).flatMap(raw => {
    if (!record(raw)) return [];
    const origin: Origin = {};
    for (const key of FIELDS) if (typeof raw[key] === 'string' && (raw[key] as string).trim()) origin[key] = (raw[key] as string).trim().slice(0, 500);
    return Object.keys(origin).length ? [origin] : [];
  });
}

/** The author and organisation a STEP header states; a header never states a licence. */
export function stepHeaderOrigin(head: string): Origin | undefined {
  const match = /FILE_NAME\s*\(\s*'(?:[^']|'')*'\s*,\s*'(?:[^']|'')*'\s*,\s*\(([^()]*)\)\s*,\s*\(([^()]*)\)/.exec(head);
  if (!match) return undefined;
  const names = [match[1], match[2]]
    .flatMap(list => [...list.matchAll(/'((?:[^']|'')*)'/g)].map(m => m[1].replace(/''/g, "'").trim()))
    .filter(name => name && !/^(unknown|none|author|organi[sz]ation)$/i.test(name));
  return names.length ? { source: 'STEP file header', author: [...new Set(names)].join(', ') } : undefined;
}

async function head(file: string, bytes: number): Promise<string> {
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    return buffer.toString('latin1', 0, (await handle.read(buffer, 0, bytes, 0)).bytesRead);
  } finally { await handle.close(); }
}

/** A sidecar as JSON, or nothing when it is absent, oversized or damaged. */
async function json(file: string): Promise<Record<string, unknown>> {
  try {
    if ((await fs.stat(file)).size > 4 * 1024 * 1024) return {};
    const value: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
    return record(value) ? value : {};
  } catch { return {}; }
}

function row(study: string, kind: RightsRow['kind'], name: string, stated: Origin[], fallbackSource: string): RightsRow {
  const values = (field: keyof Origin) => [...new Set(stated.map(o => o[field]).filter((v): v is string => !!v))];
  const text = (list: string[]) => list.join(' / ').replace(/[\t\r\n]+/g, ' ') || 'unknown';
  return { study, kind, name, source: text(values('source').length ? values('source') : [fallbackSource].filter(Boolean)), author: text(values('author')), licence: text(values('licence')), conflict: values('licence').length > 1 || values('author').length > 1 };
}

export async function collectRights(root: string, studies: readonly Study[]): Promise<RightsRow[]> {
  const rows: RightsRow[] = [];
  for (const study of studies) {
    const file = path.resolve(root, study.source.path);
    const ofFile = origins((await json(`${file}.origin.json`)).origins);
    if (/\.(step|stp)$/i.test(file)) {
      const header = await head(file, 20000).then(stepHeaderOrigin, () => undefined);
      if (header) ofFile.push(header);
    }
    rows.push(row(study.name, 'geometry', path.basename(file), ofFile, ''));
    const parts = (await json(`${file}.parts.json`)).parts;
    for (const part of Array.isArray(parts) ? parts.slice(0, 1000) : []) {
      if (record(part) && typeof part.name === 'string') rows.push(row(study.name, 'part', part.name, [...origins(part.origins), ...ofFile], ''));
    }
    const materials = record(study.caseSettings) && Array.isArray(study.caseSettings.materials) ? study.caseSettings.materials : [];
    const seen = new Set<string>();
    for (const entry of materials) {
      const preset = record(entry) && record(entry.preset) ? entry.preset : undefined;
      const name = typeof preset?.name === 'string' ? preset.name : record(entry) && typeof entry.smpPath === 'string' ? `values typed for ${entry.smpPath}` : undefined;
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const reference = typeof preset?.reference === 'string' ? preset.reference : typeof preset?.source === 'string' ? preset.source : '';
      rows.push(row(study.name, 'material', name, origins(preset?.origins), reference));
    }
  }
  return rows;
}

/** A short list for a confirmation dialog: how much is unknown or unclear, then the rows. */
export function renderRights(rows: readonly RightsRow[], limit = 20): string {
  if (!rows.length) return 'No geometry, part or material to list.';
  const unknown = rows.filter(r => r.licence === 'unknown').length;
  const conflicts = rows.filter(r => r.conflict).length;
  const lines = [
    `Licence unknown for ${unknown} of ${rows.length}${conflicts ? `; ${conflicts} with sources that disagree` : ''}.`,
    // Unclear rows first, so the cut-off never hides them.
    ...[...rows].sort((a, b) => Number(b.conflict) - Number(a.conflict)).slice(0, limit).map(r => `${r.kind} ${r.name}: source ${r.source}; author ${r.author}; licence ${r.licence}`),
  ];
  if (rows.length > limit) lines.push(`… and ${rows.length - limit} more.`);
  return lines.join('\n');
}

export async function rightsReport(root: string, studies: readonly Study[]): Promise<{ rights: RightsRow[]; rightsSummary: string }> {
  const rights = await collectRights(root, studies);
  return { rights, rightsSummary: renderRights(rights) };
}
