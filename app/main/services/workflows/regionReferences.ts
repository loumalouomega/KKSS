/**
 * Region (SubModelPart) references a study's settings and sidecars point at,
 * and what happens to them when the attached mesh or its CAD Parts change.
 *
 * Pure: no Electron, no filesystem — `service.ts` supplies the settings, mesh
 * region listings and CAD Part identities. Matching is by name, but when both
 * sides carry stable CAD Part ids (cad 4.3.0's Part rename/delete contract)
 * rename vs delete+add is distinguished and the report says which basis it
 * used. A suggested rename is still only ever *offered*; applying one is a
 * separate, explicit, revision-bound edit.
 */
import type { Json } from './contracts';
import type { PartIdentityChanges } from '../partIdentity';

export type ReferenceOwner = 'assignment' | 'material' | 'collection' | 'monitor' | 'quantity' | 'viewLayer' | 'sweep';
export interface RegionReference { owner: ReferenceOwner; label: string; path: string }
export type RegionStatus = 'kept' | 'lost';
export interface RegionRow {
  path: string;
  status: RegionStatus;
  references: { owner: ReferenceOwner; label: string }[];
  possibleRename?: string;
  possibleRenameBasis?: 'name-only' | 'part-id';
  /** Stable CAD Part id, when the rename event came from an id-matched Part. */
  partId?: string;
  /** Set when an id-backed CAD Part delete (not a rename) explains the lost reference. */
  deletedPart?: { id?: string; name: string };
}
export interface CarryOverReport {
  /** False when the mesh format has no region listing; nothing is claimed then. */
  available: boolean;
  unavailableReason?: string;
  basis: 'name-only' | 'part-id';
  regions: RegionRow[];
  /** Mesh regions no reference points at. */
  newRegions: string[];
  lost: number;
  /** CAD Part rename/delete/add facts (when the caller had them). */
  partEvents?: PartIdentityChanges;
  /** True when the listing is predicted from a CAD Parts sidecar before an export replaces the attached mesh. */
  predicted?: true;
}

export interface CarryOverOptions {
  basis?: 'name-only' | 'part-id';
  partEvents?: PartIdentityChanges;
}

const object = (value: unknown): value is { [key: string]: Json } => typeof value === 'object' && value !== null && !Array.isArray(value);
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Every SubModelPart path the case settings point at, with the thing that points. */
export function collectReferences(caseSettings: Json | undefined): RegionReference[] {
  const found: RegionReference[] = [];
  if (!object(caseSettings)) return found;
  if (Array.isArray(caseSettings.assignments)) {
    for (const entry of caseSettings.assignments) {
      if (object(entry) && typeof entry.smpPath === 'string' && entry.smpPath) {
        found.push({ owner: 'assignment', label: typeof entry.conditionId === 'string' ? entry.conditionId : 'assignment', path: entry.smpPath });
      }
    }
  }
  if (Array.isArray(caseSettings.materials)) {
    for (const entry of caseSettings.materials) {
      if (object(entry) && typeof entry.smpPath === 'string' && entry.smpPath) {
        found.push({ owner: 'material', label: typeof entry.lawId === 'string' ? entry.lawId : 'material', path: entry.smpPath });
      }
    }
  }
  if (object(caseSettings.collections)) {
    for (const [collectionId, entries] of Object.entries(caseSettings.collections)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!object(entry) || !Array.isArray(entry.parts)) continue;
        for (const part of entry.parts) {
          if (typeof part === 'string' && part) found.push({ owner: 'collection', label: `${collectionId}/${typeof entry.name === 'string' ? entry.name : '?'}`, path: part });
        }
      }
    }
  }
  return found;
}

/**
 * References held outside the case settings: saved monitors (region sources),
 * saved quantities of earlier runs, view-layer SubModelPart paths, and sweep
 * rows/plans (a study's variants and pending queued case states). Shapes are
 * tolerant JSON so malformed sidecars simply contribute nothing.
 */
export interface AuxiliaryReferenceInput {
  monitors?: unknown;
  quantities?: unknown;
  viewLayers?: unknown;
  sweep?: Array<{ label: string; caseSettings?: Json }>;
}

export function collectAuxiliaryReferences(input: AuxiliaryReferenceInput): RegionReference[] {
  const found: RegionReference[] = [];
  if (Array.isArray(input.monitors)) {
    for (const raw of input.monitors) {
      if (!record(raw) || !record(raw.source) || raw.source.type !== 'region') continue;
      const path = typeof raw.source.submodelpart === 'string' ? raw.source.submodelpart.trim() : '';
      if (!path) continue;
      const id = typeof raw.id === 'string' && raw.id ? raw.id : typeof raw.name === 'string' && raw.name ? raw.name : '?';
      found.push({ owner: 'monitor', label: `monitor ${id}`, path });
    }
  }
  if (Array.isArray(input.quantities)) {
    for (const raw of input.quantities) {
      if (!record(raw)) continue;
      const path = typeof raw.region === 'string' ? raw.region.trim() : '';
      if (!path || path === 'global') continue;
      const field = typeof raw.field === 'string' && raw.field ? raw.field : 'quantity';
      const component = typeof raw.component === 'string' && raw.component ? `/${raw.component}` : '';
      const run = typeof raw.runId === 'string' && raw.runId ? ` (run ${raw.runId.slice(0, 8)})` : '';
      found.push({ owner: 'quantity', label: `quantity ${field}${component}${run}`, path });
    }
  }
  if (Array.isArray(input.viewLayers)) {
    for (const raw of input.viewLayers) {
      if (!record(raw) || !Array.isArray(raw.parts)) continue;
      const label = typeof raw.name === 'string' && raw.name ? raw.name : typeof raw.id === 'string' && raw.id ? raw.id : '?';
      for (const part of raw.parts) {
        if (typeof part === 'string' && part.trim()) found.push({ owner: 'viewLayer', label: `layer ${label}`, path: part.trim() });
      }
    }
  }
  for (const entry of input.sweep ?? []) {
    for (const ref of collectReferences(entry.caseSettings)) {
      found.push({ owner: 'sweep', label: `${entry.label} / ${ref.label}`, path: ref.path });
    }
  }
  return found;
}

/**
 * Slash-joined SubModelPart paths of an MDPA text, parents included
 * (`Fluid`, `Fluid/Inlet`). A line scan of Begin/End SubModelPart; the block
 * bodies are never read, so it stays cheap on large meshes.
 */
export function listMdpaRegions(text: string): string[] {
  const out: string[] = [], stack: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('Begin') && !line.startsWith('End')) continue;
    // Match mdpa-core even when a // comment touches the part name.
    const header = line.split('//', 1)[0];
    const begin = /^Begin\s+SubModelPart\s+(\S+)/.exec(header);
    if (begin) { stack.push(begin[1]); out.push(stack.join('/')); continue; }
    if (/^End\s+SubModelPart\b/.test(header)) stack.pop();
  }
  return out;
}

/** Slash-joined SubModelPart paths from mesh__mesh_info's `subModelParts` tree. */
export function listMeshInfoRegions(info: unknown): string[] | undefined {
  if (!record(info) || !Array.isArray(info.subModelParts)) return undefined;
  const out: string[] = [];
  const visit = (nodes: unknown[], parent: string): void => {
    for (const node of nodes) {
      if (!record(node)) continue;
      const path = typeof node.path === 'string' && node.path
        ? node.path
        : typeof node.name === 'string' && node.name
          ? (parent ? `${parent}/${node.name}` : node.name)
          : '';
      if (path) out.push(path);
      if (Array.isArray(node.children)) visit(node.children, path || parent);
    }
  };
  visit(info.subModelParts, '');
  return out;
}

/** Predicted/recorded region names from a CAD handoff manifest's Part list. */
export function listHandoffManifestRegions(raw: unknown): string[] | undefined {
  if (!record(raw) || !Array.isArray(raw.parts)) return undefined;
  const names: string[] = [];
  for (const entry of raw.parts) {
    if (!record(entry) || typeof entry.name !== 'string' || !entry.name) continue;
    if (entry.status === 'empty' || entry.status === 'unresolved') continue;
    if (!names.includes(entry.name)) names.push(entry.name);
  }
  return names.length > 0 ? names : undefined;
}

const fold = (name: string): string => name.toLowerCase().replace(/[\s_\-.]+/g, '');

/** Compare what the settings reference with the regions the mesh now has. */
export function carryOverReport(
  references: RegionReference[],
  meshRegions: string[] | undefined,
  unavailableReason?: string,
  options: CarryOverOptions = {}
): CarryOverReport {
  const events = options.partEvents;
  const idBacked = !!events && (events.renamed.some(e => !!e.id) || events.deleted.some(e => !!e.id));
  const basis = options.basis ?? (idBacked ? 'part-id' : 'name-only');
  const withEvents = events ? { partEvents: events } : {};
  if (!meshRegions) {
    return { available: false, unavailableReason: unavailableReason ?? 'The mesh format has no text region listing.', basis, regions: [], newRegions: [], lost: 0, ...withEvents };
  }
  const present = new Set(meshRegions);
  const byPath = new Map<string, RegionReference[]>();
  for (const ref of references) byPath.set(ref.path, [...(byPath.get(ref.path) ?? []), ref]);
  const referenced = new Set(byPath.keys());
  const newRegions = meshRegions.filter(path => !referenced.has(path));
  const claimed = new Set<string>();
  const renames = events?.renamed ?? [];
  const deleted = events?.deleted ?? [];
  const regions: RegionRow[] = [...byPath.entries()].map(([path, refs]) => {
    const row: RegionRow = { path, status: present.has(path) ? 'kept' : 'lost', references: refs.map(({ owner, label }) => ({ owner, label })) };
    if (row.status === 'lost') {
      // 1) A CAD Part rename event (id-backed when ids were present) whose
      //    target region exists in the mesh — a definitive rename, not a guess.
      for (const event of renames) {
        if (path !== event.from && !path.startsWith(`${event.from}/`)) continue;
        const candidate = event.to + path.slice(event.from.length);
        if (!present.has(candidate) || claimed.has(candidate)) continue;
        row.possibleRename = candidate;
        row.possibleRenameBasis = event.id ? 'part-id' : 'name-only';
        if (event.id) row.partId = event.id;
        claimed.add(candidate);
        break;
      }
      if (row.possibleRename) return row;
      // 2) A CAD Part delete event explains the orphan — never guess a rename
      //    onto a same-named new Part when the stable id says it was deleted.
      const deletedEvent = deleted.find(event => path === event.name || path.startsWith(`${event.name}/`));
      if (deletedEvent) {
        row.deletedPart = { ...(deletedEvent.id ? { id: deletedEvent.id } : {}), name: deletedEvent.name };
        return row;
      }
      // 3) Legacy/name-only fuzzy suggestion: same leaf under a different parent
      //    or same name modulo case/separators.
      const leaf = path.split('/').pop() ?? path;
      const candidates = newRegions.filter(n => !claimed.has(n) && (fold(n) === fold(path) || fold(n.split('/').pop() ?? n) === fold(leaf)));
      if (candidates.length === 1) {
        row.possibleRename = candidates[0];
        row.possibleRenameBasis = 'name-only';
        claimed.add(candidates[0]);
      }
    }
    return row;
  });
  return { available: true, basis, regions, newRegions, lost: regions.filter(r => r.status === 'lost').length, ...withEvents };
}

export interface RenameEntry { from: string; to: string }

/** `A` → `X` also moves `A/B` → `X/B`; anything else is untouched. */
export function renamePath(path: string, from: string, to: string): string {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;
}

/** A copy of the settings with every reference moved; the input is never mutated. */
export function applyRenames(caseSettings: Json, renames: RenameEntry[]): { settings: Json; changed: number } {
  const settings = JSON.parse(JSON.stringify(caseSettings)) as Json;
  let changed = 0;
  const move = (path: string): string => {
    let next = path;
    for (const { from, to } of renames) next = renamePath(next, from, to);
    if (next !== path) changed += 1;
    return next;
  };
  if (!object(settings)) return { settings, changed };
  for (const list of [settings.assignments, settings.materials]) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) if (object(entry) && typeof entry.smpPath === 'string') entry.smpPath = move(entry.smpPath);
  }
  if (object(settings.collections)) {
    for (const entries of Object.values(settings.collections)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (object(entry) && Array.isArray(entry.parts)) entry.parts = entry.parts.map(part => typeof part === 'string' ? move(part) : part);
      }
    }
  }
  return { settings, changed };
}

/** Validates a user-supplied rename list; throws a message fit to show. */
export function parseRenames(value: unknown): RenameEntry[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) throw new Error('renames must be a list of 1–100 {from, to} pairs.');
  const seen = new Set<string>();
  return value.map(item => {
    if (!object(item as Json) || typeof (item as { from?: unknown }).from !== 'string' || typeof (item as { to?: unknown }).to !== 'string') throw new Error('Each rename needs string from and to.');
    const { from, to } = item as RenameEntry;
    if (!from || !to || from === to) throw new Error('A rename needs two different, non-empty paths.');
    if (/[\s]/.test(to) || to.startsWith('/') || to.endsWith('/') || to.includes('//')) throw new Error(`"${to}" is not a valid SubModelPart path.`);
    if (seen.has(from)) throw new Error(`"${from}" is renamed twice.`);
    seen.add(from);
    return { from, to };
  });
}
