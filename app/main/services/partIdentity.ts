/**
 * Stable CAD Part identity diffing for embedders (cad roadmap 5.3): a Part's
 * `id` is minted once and survives renames, so an id match distinguishes a
 * rename from a delete plus an add. Legacy sidecars without ids fall back to
 * name matching (where a rename still reads as delete + add, which is the
 * ambiguity ids remove). Pure and Electron-free — shared by the workflow
 * store's carry-over report and the CAD host's delete guard.
 */
export interface PartIdentity {
  id?: string;
  name: string;
}

export interface PartIdentityChanges {
  renamed: Array<{ id?: string; from: string; to: string }>;
  deleted: Array<{ id?: string; name: string }>;
  added: Array<{ id?: string; name: string }>;
}

export function emptyPartIdentityChanges(): PartIdentityChanges {
  return { renamed: [], deleted: [], added: [] };
}

/** Pairs input indexes (`before[i]` matched `after[pairs[k].after]`) plus the event lists. */
export function matchPartIdentities(
  before: readonly PartIdentity[],
  after: readonly PartIdentity[]
): { pairs: Array<{ before: number; after: number }>; changes: PartIdentityChanges; idAware: boolean } {
  const changes = emptyPartIdentityChanges();
  const beforeHasIds = before.some(p => typeof p.id === 'string' && p.id.length > 0);
  const afterHasIds = after.some(p => typeof p.id === 'string' && p.id.length > 0);
  const bothHaveIds = beforeHasIds && afterHasIds;
  const byIdAfter = new Map<string, number>();
  const byNameAfter = new Map<string, number>();
  for (const [index, part] of after.entries()) {
    if (part.id && !byIdAfter.has(part.id)) byIdAfter.set(part.id, index);
    if (!byNameAfter.has(part.name)) byNameAfter.set(part.name, index);
  }
  const used = new Set<number>();
  const pairs: Array<{ before: number; after: number }> = [];
  for (const [index, old] of before.entries()) {
    let match = old.id ? byIdAfter.get(old.id) : undefined;
    // A legacy sidecar (no ids on either side) matches by name; once both
    // sides carry stable ids a same-name part with another id is a delete+add.
    if (match === undefined && !bothHaveIds) match = byNameAfter.get(old.name);
    if (match === undefined || used.has(match)) {
      changes.deleted.push({ ...(old.id ? { id: old.id } : {}), name: old.name });
      continue;
    }
    used.add(match);
    pairs.push({ before: index, after: match });
    const now = after[match];
    if (now.name !== old.name) {
      const id = now.id ?? old.id;
      changes.renamed.push({ ...(id ? { id } : {}), from: old.name, to: now.name });
    }
  }
  for (const [index, part] of after.entries()) {
    if (!used.has(index)) changes.added.push({ ...(part.id ? { id: part.id } : {}), name: part.name });
  }
  return { pairs, changes, idAware: bothHaveIds };
}

/** Events only — convenience wrapper for callers that don't need the pairing. */
export function diffPartIdentities(before: readonly PartIdentity[], after: readonly PartIdentity[]): PartIdentityChanges {
  return matchPartIdentities(before, after).changes;
}
