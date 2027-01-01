// Simulation intent: the CAD model's per-Part material/role suggestions,
// carried from the handoff manifest into the study store. Pure parsing and
// comparison over tolerant JSON shapes — the manifest is written by cad's
// export (interactive or MCP) and read back here, in the wizard suggestion,
// the checklist and run review. Nothing here applies a suggestion: applying
// happens in the mesh sidebar or through an approved case-setting tool.
import type { Finding, Json, SimulationIntent, IntentPart } from './contracts';
import { convertQuantity } from '../../../../mesh-host/src/problemtype/materialCatalog';
import { fingerprint } from './project';
import { emptyPartIdentityChanges, matchPartIdentities, type PartIdentityChanges } from '../partIdentity';

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** CAD's Part roles (cad protocol PART_ROLES); kept in sync by test. */
export const INTENT_ROLES = [
  'inlet', 'outlet', 'wall', 'symmetry', 'fixed', 'loaded', 'interface',
  'contact-primary', 'contact-secondary', 'far-field', 'free',
] as const;
const ROLE_SET = new Set<string>(INTENT_ROLES);

/** Parse the intent parts from a handoff manifest object (either cad's pure
 *  interactive shape or the augmented MCP shape — both retain `parts`). */
export function parseIntentManifest(raw: unknown): IntentPart[] | undefined {
  if (!record(raw) || !Array.isArray(raw.parts)) return undefined;
  const parts: IntentPart[] = [];
  for (const entry of raw.parts) {
    if (!record(entry) || typeof entry.name !== 'string' || !entry.name) continue;
    const part: IntentPart = { name: entry.name };
    if (typeof entry.id === 'string' && entry.id.trim()) part.id = entry.id.trim();
    if (record(entry.material) && typeof entry.material.name === 'string' && entry.material.name) {
      part.material = {
        name: entry.material.name,
        ...(typeof entry.material.projectId === "string" ? { projectId: entry.material.projectId } : {}),
        ...(typeof entry.material.density === 'number' && Number.isFinite(entry.material.density)
          ? { density: entry.material.density } : {}),
      };
    }
    if (typeof entry.role === 'string' && ROLE_SET.has(entry.role)) part.role = entry.role;
    if (typeof entry.axes === 'string' && entry.axes) part.axes = entry.axes;
    if (record(entry.stated) && typeof entry.stated.kind === 'string' && entry.stated.kind) {
      part.condition = { kind: entry.stated.kind, ...(typeof entry.stated.analysis === 'string' && entry.stated.analysis ? { analysis: entry.stated.analysis } : {}) };
    }
    parts.push(part);
  }
  return parts;
}

export function intentFingerprint(parts: IntentPart[]): string {
  return fingerprint([...parts].sort((a, b) => a.name.localeCompare(b.name)));
}

/** Human-readable changes between the stored intent and a freshly read one,
 *  naming the Part each time — these strings become the stale reason. */
export function diffIntent(stored: IntentPart[], current: IntentPart[]): string[] {
  const byName = new Map(current.map(p => [p.name, p]));
  const seen = new Set<string>();
  const reasons: string[] = [];
  const describe = (part: IntentPart): string => [
    part.material ? `material ${part.material.name}` : null,
    part.role ? `role ${part.role}` : null,
  ].filter(Boolean).join(', ') || 'no intent';
  for (const old of stored) {
    seen.add(old.name);
    const now = byName.get(old.name);
    if (!now) { reasons.push(`Part ${old.name} was removed or renamed`); continue; }
    if (old.role !== now.role) reasons.push(`Part ${old.name}: role changed (${old.role ?? 'none'} → ${now.role ?? 'none'})`);
    if (old.condition && now.condition && old.condition.kind !== now.condition.kind) reasons.push(`Part ${old.name}: condition changed (${old.condition.kind} → ${now.condition.kind})`);
    const oldMat = old.material?.name, newMat = now.material?.name;
    if (oldMat !== newMat) reasons.push(`Part ${old.name}: material changed (${oldMat ?? 'none'} → ${newMat ?? 'none'})`);
    else if (old.material?.projectId !== now.material?.projectId) reasons.push(`Part ${old.name}: project material changed`);
    else if (old.material?.density !== now.material?.density && oldMat)
      reasons.push(`Part ${old.name}: material ${oldMat} density changed (${old.material?.density ?? 'none'} → ${now.material?.density ?? 'none'} g/cm³)`);
  }
  for (const part of current) {
    if (!seen.has(part.name) && (part.material || part.role)) reasons.push(`Part ${part.name} is new (${describe(part)})`);
  }
  return reasons;
}

/** The SubModelPart name cad's MDPA writer gives a Part: "Lift (1)" becomes "Lift__1_". */
const meshName = (name: string): string => name.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(?![A-Za-z_])/, 'Part_');
/** Stated on a Part, but set with its material rather than as a boundary condition. */
const SECTIONS = new Set(['shell thickness', 'beam section', 'flow section']);
const lastSegment = (smpPath: string): string => smpPath.split('/').pop()?.trim() ?? smpPath;

/** Intent parts whose suggestion the case settings do not reflect yet: a
 *  material suggestion is pending while no material assignment names the
 *  Part's SubModelPart, a role or a condition of the source file while no
 *  boundary assignment does. Once the case uses one analysis of the source
 *  file, the conditions of the others are not wanted. */
export function pendingIntentParts(intent: SimulationIntent | undefined, caseSettings: Json): IntentPart[] {
  if (!intent) return [];
  const settings = record(caseSettings) ? caseSettings : {};
  const materials = Array.isArray(settings.materials) ? settings.materials : [];
  const assignments = Array.isArray(settings.assignments) ? settings.assignments : [];
  const lastSegmentsOf = (entries: unknown[]): Set<string> => new Set(
    entries.flatMap(e => record(e) && typeof e.smpPath === 'string' ? [meshName(lastSegment(e.smpPath))] : []));
  const materialFor = lastSegmentsOf(materials);
  const assignedFor = lastSegmentsOf(assignments);
  const used = new Set(intent.parts.flatMap(p => p.condition?.analysis && assignedFor.has(meshName(p.name)) ? [p.condition.analysis] : []));
  return intent.parts.filter(part => !(part.condition?.analysis && used.size && !used.has(part.condition.analysis)) && (
    (part.material && !materialFor.has(meshName(part.name)))
    || ((part.role || part.condition) && !(part.condition && SECTIONS.has(part.condition.kind) ? materialFor : assignedFor).has(meshName(part.name)))));
}

export interface FamilySuggestion {
  family: 'structural' | 'fluid' | 'thermal';
  basis: { part: string; role: string }[];
}

const FLOW_ROLES = new Set(['inlet', 'outlet', 'wall', 'far-field']);
const STRUCTURAL_ROLES = new Set(['fixed', 'loaded']);
const THERMAL_CONDITIONS = new Set(['temperature', 'heat exchange', 'heat source']);

/** Propose a physics family from Part roles for the New-simulation wizard.
 *  Only a unanimous non-neutral vote proposes; mixed or neutral-only models
 *  get no suggestion (the wizard never chooses silently). */
export function suggestIntentFamily(parts: Pick<IntentPart, 'name' | 'role' | 'condition'>[]): FamilySuggestion | undefined {
  const thermal = parts.filter(p => p.condition && THERMAL_CONDITIONS.has(p.condition.kind));
  if (thermal.length) {
    return parts.some(p => p.role && (FLOW_ROLES.has(p.role) || STRUCTURAL_ROLES.has(p.role))) ? undefined
      : { family: 'thermal', basis: thermal.map(p => ({ part: p.name, role: p.condition!.kind })) };
  }
  const flow = parts.filter(p => p.role && FLOW_ROLES.has(p.role));
  const structural = parts.filter(p => p.role && STRUCTURAL_ROLES.has(p.role));
  if (flow.length && !structural.length) {
    return { family: 'fluid', basis: flow.map(p => ({ part: p.name, role: p.role as string })) };
  }
  if (structural.length && !flow.length) {
    return { family: 'structural', basis: structural.map(p => ({ part: p.name, role: p.role as string })) };
  }
  return undefined;
}

/** Findings for run review when the case's material for a Part disagrees
 *  with the CAD intent snapshot: a different preset was applied, or the
 *  same-named preset's density no longer matches the picked density
 *  (intent density is g/cm³, preset values are resolved SI kg/m³). */
export function materialDivergenceFindings(intent: SimulationIntent | undefined, caseSettings: Json): Finding[] {
  if (!intent?.parts.some(p => p.material) || !record(caseSettings) || !Array.isArray(caseSettings.materials)) return [];
  const findings: Finding[] = [];
  for (const entry of caseSettings.materials) {
    if (!record(entry) || typeof entry.smpPath !== 'string') continue;
    const partName = lastSegment(entry.smpPath);
    const part = intent.parts.find(p => p.name === partName && p.material);
    if (!part?.material) continue;
    const preset = record(entry.preset) ? entry.preset : undefined;
    const presetName = typeof preset?.name === 'string' ? preset.name : undefined;
    if (part.material.projectId && typeof preset?.id === 'string' && part.material.projectId !== preset.id) {
      findings.push({
        severity: 'warning',
        message: `Case preset for Part ${part.name} is "${preset.id}", but CAD picked "${part.material.projectId}".`,
        target: 'case',
      });
      continue;
    }
    if (presetName && presetName.toLowerCase() !== part.material.name.toLowerCase()) {
      findings.push({
        severity: 'warning',
        message: `Case material for Part ${part.name} is "${presetName}", but CAD intent picked "${part.material.name}". The model was solved with the case material.`,
        target: 'case',
      });
      continue;
    }
    const values = record(preset?.values) ? preset.values : undefined;
    const units = record(preset?.units) ? preset.units : undefined;
    const density = typeof values?.DENSITY === 'number'
      ? convertQuantity(values.DENSITY, typeof units?.DENSITY === 'string' ? units.DENSITY : 'kg/m³', 'kg/m³')
      : undefined;
    const presetDensity = density?.ok ? density.value : undefined;
    const intentDensity = part.material.density;
    if (presetName && presetDensity !== undefined && intentDensity !== undefined && intentDensity > 0) {
      const expected = intentDensity * 1000;
      if (Math.abs(presetDensity - expected) / expected > 0.01) {
        findings.push({
          severity: 'warning',
          message: `Material "${presetName}" for Part ${part.name}: case density ${presetDensity} kg/m³ differs from the CAD intent density ${expected} kg/m³ (picked as ${intentDensity} g/cm³).`,
          target: 'case',
        });
      }
    }
  }
  return findings;
}


/**
 * Carry CAD Part identities forward from a study's previous manifest/intent to
 * a freshly read manifest: renames keep their old name in `formerNames` and
 * deletions accumulate in `deletedParts`, so later reports can distinguish a
 * rename from a delete+add. Matching is by stable Part id when both sides carry
 * ids, else by name (legacy sidecars, where a rename still reads as delete+add).
 */
export function carryIntentIdentities(
  previous: SimulationIntent | undefined,
  fresh: SimulationIntent | undefined,
  after: readonly IntentPart[] = fresh?.parts ?? []
): { intent: SimulationIntent | undefined; events: PartIdentityChanges; basis: 'name-only' | 'part-id' } {
  if (!fresh) return { intent: undefined, events: emptyPartIdentityChanges(), basis: 'name-only' };
  const prevParts = previous?.parts ?? [];
  const match = matchPartIdentities(prevParts, after);
  const oldForFresh = new Map<number, IntentPart>();
  for (const pair of match.pairs) oldForFresh.set(pair.after, prevParts[pair.before]);
  const mergedParts: IntentPart[] = after.map((part, index) => {
    const old = oldForFresh.get(index);
    const former: string[] = [];
    const push = (name: string | undefined) => {
      if (name && name !== part.name && !former.includes(name)) former.push(name);
    };
    for (const name of old?.formerNames ?? []) push(name);
    if (old && old.name !== part.name) push(old.name);
    for (const name of part.formerNames ?? []) push(name);
    return { ...part, ...(former.length ? { formerNames: former } : {}) };
  });
  const seenDeleted = new Set<string>();
  const deletedParts: Array<{ id?: string; name: string }> = [];
  for (const entry of [...(previous?.deletedParts ?? []), ...match.changes.deleted]) {
    const key = `${entry.id ?? ''}\0${entry.name}`;
    if (seenDeleted.has(key)) continue;
    seenDeleted.add(key);
    deletedParts.push({ ...(entry.id ? { id: entry.id } : {}), name: entry.name });
  }
  const intent: SimulationIntent = {
    ...fresh,
    parts: mergedParts,
    ...(deletedParts.length ? { deletedParts } : {}),
  };
  return { intent, events: match.changes, basis: match.idAware ? 'part-id' : 'name-only' };
}

/** Rename/delete events implied by a stored intent's accumulated history (for
 *  `app__study_region_references` after an export has already been attached). */
export function intentHistoryEvents(intent: SimulationIntent | undefined): { events: PartIdentityChanges; basis: 'name-only' | 'part-id' } {
  const events = emptyPartIdentityChanges();
  if (!intent) return { events, basis: 'name-only' };
  for (const part of intent.parts) {
    for (const old of part.formerNames ?? []) {
      if (old && old !== part.name) events.renamed.push({ ...(part.id ? { id: part.id } : {}), from: old, to: part.name });
    }
  }
  for (const d of intent.deletedParts ?? []) events.deleted.push({ ...(d.id ? { id: d.id } : {}), name: d.name });
  const idBacked = events.renamed.some(e => e.id) || events.deleted.some(e => e.id);
  return { events, basis: idBacked ? 'part-id' : 'name-only' };
}
