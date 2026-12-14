/**
 * Cross-study scalar parameter bindings (pure, Electron-free).
 *
 * Binds a numeric dotted `caseSettings` path on study B to a saved scalar
 * `Quantity` definition on study A, with an optional `unitFactor`. Records
 * the binding definition (never a copied number), detects dependency cycles,
 * validates numeric targets and unit compatibility, and reports staleness
 * when study A's result revision changes.
 */
import type { Json, Quantity, Study } from "./contracts";

export interface BoundQuantityRef {
  field: string;
  kind: "Nodal" | "Elemental" | "Conditional";
  component: string;
  region: string;
  time: number;
  reduction: string;
  unit: string;
}

export interface QuantityBinding {
  targetPath: string;
  sourceStudyId: string;
  quantity: BoundQuantityRef;
  unitFactor?: number;
  targetUnit?: string;
  resolvedSourceRevision?: string;
}

const isObj = (v: unknown): v is Record<string, Json> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function validateNumericSettingsPath(
  caseSettings: Json,
  dottedPath: string
): { ok: true; current: number } | { ok: false; reason: string } {
  if (!dottedPath.trim()) return { ok: false, reason: "targetPath must be non-empty." };
  const segments = dottedPath.split(".");
  let cur: unknown = caseSettings;
  for (const seg of segments) {
    if (!isObj(cur) || !(seg in cur)) {
      return { ok: false, reason: `Path "${dottedPath}" does not exist in caseSettings.` };
    }
    cur = cur[seg];
  }
  if (typeof cur !== "number" || !Number.isFinite(cur)) {
    return {
      ok: false,
      reason: `Path "${dottedPath}" is not a finite number (found ${typeof cur}).`,
    };
  }
  return { ok: true, current: cur };
}

export function detectBindingCycle(
  studies: readonly Study[],
  targetStudyId: string,
  sourceStudyId: string
): string[] | null {
  if (targetStudyId === sourceStudyId) return [targetStudyId, sourceStudyId];
  const adj = new Map<string, string[]>();
  for (const s of studies) {
    adj.set(s.id, (s.quantityBindings ?? []).map((b) => b.sourceStudyId));
  }
  const existing = adj.get(targetStudyId) ?? [];
  adj.set(targetStudyId, [...existing, sourceStudyId]);

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (node: string): string[] | null => {
    visiting.add(node);
    stack.push(node);
    for (const next of adj.get(node) ?? []) {
      if (visiting.has(next)) {
        const idx = stack.indexOf(next);
        return [...stack.slice(idx), next];
      }
      if (!visited.has(next)) {
        const cycle = dfs(next);
        if (cycle) return cycle;
      }
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
    return null;
  };

  return dfs(targetStudyId);
}

export function findMatchingQuantity(
  study: Study,
  def: BoundQuantityRef
): Quantity | undefined {
  for (const run of [...study.runs].reverse()) {
    if (run.state !== "succeeded") continue;
    const match = run.evidence?.quantities.find(
      (q) =>
        q.field === def.field &&
        q.kind === def.kind &&
        q.component === def.component &&
        q.region === def.region &&
        q.time === def.time &&
        q.reduction === def.reduction
    );
    if (match) return match;
  }
  return undefined;
}

export function resolveQuantityBinding(
  studies: readonly Study[],
  binding: QuantityBinding
):
  | { state: "resolved"; value: number; sourceRevision: string; runId: string; sourceStudyName: string }
  | { state: "missing"; reason: string } {
  const sourceStudy = studies.find((s) => s.id === binding.sourceStudyId);
  if (!sourceStudy) {
    return { state: "missing", reason: `Source study "${binding.sourceStudyId}" not found.` };
  }
  if (
    binding.targetUnit &&
    binding.targetUnit !== binding.quantity.unit &&
    binding.unitFactor === undefined
  ) {
    return {
      state: "missing",
      reason: `Incompatible units (${binding.quantity.unit} vs ${binding.targetUnit}) without a unitFactor.`,
    };
  }
  const q = findMatchingQuantity(sourceStudy, binding.quantity);
  if (!q || q.value === null || !Number.isFinite(q.value)) {
    return {
      state: "missing",
      reason: `Source study "${sourceStudy.name}" (${sourceStudy.id}) has no current value for ${binding.quantity.field}/${binding.quantity.component} on ${binding.quantity.region}.`,
    };
  }
  const factor = binding.unitFactor ?? 1;
  return {
    state: "resolved",
    value: q.value * factor,
    sourceRevision: q.source.revision,
    runId: q.runId,
    sourceStudyName: sourceStudy.name,
  };
}

export function bindingStaleness(
  studies: readonly Study[],
  study: Study
): { stale: boolean; reasons: string[] } {
  const reasons: string[] = [];
  for (const b of study.quantityBindings ?? []) {
    const res = resolveQuantityBinding(studies, b);
    if (res.state === "missing") {
      reasons.push(res.reason);
      continue;
    }
    if (b.resolvedSourceRevision !== undefined && b.resolvedSourceRevision !== res.sourceRevision) {
      reasons.push(
        `Bound quantity from study "${res.sourceStudyName}" (${b.sourceStudyId}) changed result revision (${b.resolvedSourceRevision.slice(0, 12)} -> ${res.sourceRevision.slice(0, 12)}).`
      );
    }
  }
  return { stale: reasons.length > 0, reasons };
}
