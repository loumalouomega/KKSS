/**
 * Named study parameters bound to CAD variables and case-setting paths
 * (roadmap item "Named study parameters bound to CAD variables and
 * case-setting paths").
 *
 * One table of named numbers or expressions over earlier parameters, each
 * bound to zero or more targets: a dotted `caseSettings` path, a dotted
 * `meshing` path, or a CAD document variable (applied at plan time through
 * the geometry-sweep copy, never to the user's model). A binding whose target
 * no longer exists is a finding, never a silent drop; JSON import and export
 * carry the table between projects.
 *
 * Expressions use the mesh evaluator's grammar (`mesh-host/src/parser/sizeExpr`,
 * eval-free, no `eval`): numbers, earlier parameters, `+ - * / ^`, unary
 * minus, parentheses and the mesh function/constant set. The parser
 * lowercases identifiers, so parameter names are unique case-insensitively
 * and may not collide with its function or constant names.
 *
 * Pure and Electron-free: no `node:*`, no CAD imports. Tests import this
 * directly.
 */
import { SETTING_PATH, settingSlot } from './settingPath';
import { EXPR_CONSTANT_NAMES, EXPR_FUNCTION_INFO, parseSizeExpr } from '../../../../mesh-host/src/parser/sizeExpr';
import { fingerprint } from './project';
import type { Json } from './contracts';

export type ParameterTarget =
  | { kind: 'caseSettings'; path: string }
  | { kind: 'meshing'; path: string }
  | { kind: 'cadVariable'; name: string };

export interface StudyParameter {
  name: string;
  /** A number or an expression over earlier parameters (mesh grammar, no `eval`). */
  expression: string;
  targets: ParameterTarget[];
}

/** Study-parameter and CAD-variable names: an identifier, at most 64 chars. */
export const PARAMETER_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

const RESERVED = new Set<string>([
  ...EXPR_FUNCTION_INFO.map(f => f.name.toLowerCase()),
  ...EXPR_CONSTANT_NAMES.map(c => c.toLowerCase()),
  // `evaluate` runs against a null-prototype scope, but a name that reads as
  // JS machinery is refused anyway rather than trusted to the scope shape.
  '__proto__', 'constructor', 'prototype',
  '__definegetter__', '__definesetter__', '__lookupgetter__', '__lookupsetter__',
]);

export interface ParameterFinding { severity: 'error'; message: string }

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Shape-checks an untrusted parsed-JSON parameter table; throws naming the problem. */
export function parseStudyParameters(raw: unknown): StudyParameter[] {
  if (!Array.isArray(raw)) throw new Error('Study parameters must be a list of {name, expression, targets}.');
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    const what = `Study parameter ${index + 1}`;
    if (!record(entry)) throw new Error(`${what} must be an object with a name, an expression and targets.`);
    if (typeof entry.name !== 'string' || !PARAMETER_NAME.test(entry.name)) {
      throw new Error(`${what} needs a name (letters, digits and underscore, starting with a letter or underscore).`);
    }
    const lowered = entry.name.toLowerCase();
    if (RESERVED.has(lowered)) throw new Error(`Study parameter "${entry.name}" collides with an expression function or constant.`);
    if (seen.has(lowered)) throw new Error(`Study parameter "${entry.name}" differs from another only by case; names are matched case-insensitively.`);
    seen.add(lowered);
    if (typeof entry.expression !== 'string' || !entry.expression.trim() || entry.expression.length > 1000) {
      throw new Error(`Study parameter "${entry.name}" needs an expression.`);
    }
    if (!Array.isArray(entry.targets)) throw new Error(`Study parameter "${entry.name}" needs a targets list (possibly empty).`);
    const targets: ParameterTarget[] = entry.targets.map((target: unknown, targetIndex: number): ParameterTarget => {
      const targetWhat = `Target ${targetIndex + 1} of parameter "${entry.name}"`;
      if (!record(target) || (target.kind !== 'caseSettings' && target.kind !== 'meshing' && target.kind !== 'cadVariable')) {
        throw new Error(`${targetWhat} needs kind "caseSettings", "meshing" or "cadVariable".`);
      }
      if (target.kind === 'cadVariable') {
        if (typeof target.name !== 'string' || !PARAMETER_NAME.test(target.name)) {
          throw new Error(`${targetWhat} needs the CAD document variable name it binds.`);
        }
        return { kind: 'cadVariable', name: target.name };
      }
      if (typeof target.path !== 'string' || !SETTING_PATH.test(target.path)) {
        throw new Error(`${targetWhat} needs a dotted document path (letters, digits and underscore, dot-separated).`);
      }
      return { kind: target.kind, path: target.path };
    });
    return { name: entry.name, expression: entry.expression, targets };
  });
}

/**
 * Evaluates every parameter's expression in table order against the earlier
 * parameters only (a later or unknown name fails to parse, so cycles are
 * unrepresentable). `overrides` fixes named parameters to swept values —
 * the expression is skipped but the value still seeds later parameters. A
 * failing parameter keeps no value and every target that names it is
 * reported, never guessed.
 */
export function resolveParameterValues(params: StudyParameter[], overrides: Record<string, number> = {}): { values: Record<string, number>; findings: ParameterFinding[] } {
  const values: Record<string, number> = {};
  const scope: Record<string, number> = Object.create(null);
  const allowed = new Set<string>();
  const findings: ParameterFinding[] = [];
  const known = new Set(params.map(p => p.name));
  for (const [name, value] of Object.entries(overrides)) {
    if (!known.has(name)) findings.push({ severity: 'error', message: `Sweep assigns unknown study parameter "${name}".` });
    else if (typeof value !== 'number' || !Number.isFinite(value)) findings.push({ severity: 'error', message: `Sweep value for study parameter "${name}" must be a finite number.` });
  }
  if (findings.length) return { values, findings };
  for (const param of params) {
    if (Object.prototype.hasOwnProperty.call(overrides, param.name)) {
      const value = overrides[param.name];
      values[param.name] = value;
      scope[param.name.toLowerCase()] = value;
      allowed.add(param.name.toLowerCase());
      continue;
    }
    let compiled: ReturnType<typeof parseSizeExpr>;
    try {
      compiled = parseSizeExpr(param.expression, allowed);
    } catch (error) {
      findings.push({ severity: 'error', message: `Parameter "${param.name}": ${error instanceof Error ? error.message : String(error)}` });
      continue;
    }
    const value = compiled.evaluate(scope);
    if (!Number.isFinite(value)) {
      findings.push({ severity: 'error', message: `Parameter "${param.name}" evaluates to a non-finite number.` });
      continue;
    }
    values[param.name] = value;
    scope[param.name.toLowerCase()] = value;
    allowed.add(param.name.toLowerCase());
  }
  return { values, findings };
}

/** The documents a parameter table resolves against. */
export interface ParameterDocs {
  caseSettings: Json;
  meshing: Json;
  /** CAD document variable names the source model defines (from its `.edits.json` sidecar). */
  cadVariables: string[];
}

export type ParameterRowStatus = 'applied' | 'unchanged' | 'missing-target' | 'not-a-number' | 'no-value' | 'conflict';

export interface ParameterRow {
  parameter: string;
  expression: string;
  /** The resolved number, or null when the expression failed. */
  value: number | null;
  target: ParameterTarget;
  /** The number the target holds today, when it holds one. */
  oldValue?: number;
  status: ParameterRowStatus;
  note?: string;
}

const navigate = (doc: unknown, path: string): { parent: Record<string, unknown>; key: string; current: unknown } | undefined => {
  const slot = settingSlot(doc, path);
  if (slot) return { parent: slot.holder, key: slot.key, current: slot.holder[slot.key] };
  // A missing last key is reported as "not a number" by the caller, as before.
  const at = path.lastIndexOf('.');
  const parent = at < 0 ? doc : settingSlot(doc, path.slice(0, at));
  const holder = at < 0 ? doc : parent ? (parent as { holder: Record<string, unknown>; key: string }).holder[(parent as { key: string }).key] : undefined;
  return record(holder) ? { parent: holder as Record<string, unknown>, key: path.slice(at + 1), current: undefined } : undefined;
};

/**
 * Previews every bound target: resolves the expressions, reads each target's
 * current number and reports old → new per row. Findings block applying, and
 * applying is the same function — a previewed table that still resolves
 * applies exactly what it showed.
 */
export function previewParameters(params: StudyParameter[], docs: ParameterDocs, overrides: Record<string, number> = {}): {
  values: Record<string, number>;
  rows: ParameterRow[];
  findings: ParameterFinding[];
  /** CAD variable assignments for the geometry-sweep copy (`set_variables` text). */
  variables: Record<string, string>;
  /** The case settings and meshing with every resolvable target applied. */
  settings: Json;
  meshing: Json;
} {
  const { values, findings } = resolveParameterValues(params, overrides);
  const rows: ParameterRow[] = [];
  const variables: Record<string, string> = {};
  const boundVariables = new Map<string, string>();
  const settings = JSON.parse(JSON.stringify(docs.caseSettings ?? null)) as Json;
  const meshing = JSON.parse(JSON.stringify(docs.meshing ?? null)) as Json;
  const cadNames = new Set(docs.cadVariables);
  const fail = (message: string): void => { findings.push({ severity: 'error', message }); };
  for (const param of params) {
    const value = values[param.name];
    for (const target of param.targets) {
      if (value === undefined) {
        rows.push({ parameter: param.name, expression: param.expression, value: null, target, status: 'no-value' });
        continue;
      }
      if (target.kind === 'cadVariable') {
        if (!cadNames.has(target.name)) {
          rows.push({ parameter: param.name, expression: param.expression, value, target, status: 'missing-target' });
          fail(`Parameter "${param.name}": the model defines no CAD variable "${target.name}".`);
          continue;
        }
        const bound = boundVariables.get(target.name);
        if (bound !== undefined && bound !== param.name) {
          rows.push({ parameter: param.name, expression: param.expression, value, target, status: 'conflict', note: `Already bound by "${bound}".` });
          fail(`Parameters "${bound}" and "${param.name}" both bind CAD variable "${target.name}".`);
          continue;
        }
        boundVariables.set(target.name, param.name);
        variables[target.name] = String(value);
        rows.push({ parameter: param.name, expression: param.expression, value, target, status: 'applied' });
        continue;
      }
      const doc = target.kind === 'caseSettings' ? settings : meshing;
      const located = record(doc) ? navigate(doc, target.path) : undefined;
      if (!located || !(located.key in located.parent)) {
        rows.push({ parameter: param.name, expression: param.expression, value, target, status: 'missing-target' });
        fail(`Parameter "${param.name}": target ${target.kind} path "${target.path}" no longer exists.`);
        continue;
      }
      if (typeof located.current !== 'number' || !Number.isFinite(located.current)) {
        rows.push({ parameter: param.name, expression: param.expression, value, target, status: 'not-a-number' });
        fail(`Parameter "${param.name}": target ${target.kind} path "${target.path}" is not a number.`);
        continue;
      }
      if (located.current === value) {
        rows.push({ parameter: param.name, expression: param.expression, value, target, status: 'unchanged', oldValue: located.current });
        continue;
      }
      located.parent[located.key] = value;
      rows.push({ parameter: param.name, expression: param.expression, value, target, status: 'applied', oldValue: located.current });
    }
  }
  return { values, rows, findings, variables, settings, meshing };
}

/** True when any parameter binds a CAD document variable (the plan must re-mesh from a private copy). */
export function studyBindsCadVariables(params: StudyParameter[] | undefined): boolean {
  return !!params?.some(p => p.targets.some(t => t.kind === 'cadVariable'));
}

/** The revision an apply guards on: the proposed table, so a changed table cannot slip under a preview. */
export function parametersFingerprint(params: StudyParameter[]): string {
  return fingerprint(params);
}

/** CAD document variable names from a sidecar text; tolerant like every sidecar read (absent or broken means none). */
export function cadVariableNamesFromSidecar(text: string | undefined): string[] {
  if (!text) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    if (!record(parsed) || !Array.isArray(parsed.variables)) return [];
    return (parsed.variables as unknown[])
      .filter(v => record(v) && typeof (v as { name?: unknown }).name === 'string')
      .map(v => (v as { name: string }).name);
  } catch { return []; }
}
