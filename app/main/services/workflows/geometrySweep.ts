/**
 * Pure planning pieces of a geometry-parameter sweep.
 *
 * A CAD document variable lives in the model's `.edits.json` sidecar, never in
 * the geometry file, so a sweep row is a *copy* of the source file (same bytes,
 * so the same content revision) whose copied sidecar carries different variable
 * values. The user's own model and sidecars are never touched. Everything here
 * is Electron- and filesystem-free; `service.ts` supplies the effects.
 */
import * as path from 'node:path';
import { CAD_SIDECAR_SUFFIXES } from '../sidecarSuffixes';

export const GEOMETRY_ROW_CAP = 50;
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** One swept variable's value as the expression text `set_variables` takes. */
export function variableExpressions(name: unknown, values: unknown): { name: string; expressions: string[] } {
  if (typeof name !== 'string' || !VARIABLE_NAME.test(name)) throw new Error('variable must be a CAD document variable name (letters, digits, underscore).');
  if (!Array.isArray(values) || values.length < 1 || values.length > GEOMETRY_ROW_CAP) throw new Error(`Provide 1–${GEOMETRY_ROW_CAP} values.`);
  const expressions = values.map(value => {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error('Values must be finite numbers or expressions.');
      return String(value);
    }
    if (typeof value === 'string' && value.trim() && value.length <= 200) return value.trim();
    throw new Error('Each value must be a finite number or a short expression string.');
  });
  if (new Set(expressions).size !== expressions.length) throw new Error('Sweep values must be distinct.');
  return { name, expressions };
}

/** Where a row's copied model goes: inside its run directory, original file name kept. */
export function geometryDestination(runRoot: string, sourcePath: string): string {
  const base = path.basename(sourcePath);
  if (!base || base === '.' || base === '..') throw new Error('The geometry source has no file name.');
  return `${runRoot}/geometry/${base}`;
}

/** The sidecar files that may sit beside a model (the list the cloud layer shares). */
export function sidecarCandidates(modelPath: string): string[] {
  return CAD_SIDECAR_SUFFIXES.map(suffix => `${modelPath}${suffix}`);
}

export interface DocumentVariable { name: string; expr: string }

/**
 * Replace the swept variable's expression inside the model's full ordered
 * variable list. A name the model does not define is an error: adding one would
 * silently change nothing, because no op references it.
 */
export function overrideVariable(existing: DocumentVariable[], name: string, expr: string): DocumentVariable[] {
  if (!existing.some(variable => variable.name === name)) {
    throw new Error(`The model defines no variable "${name}"${existing.length ? ` (it has: ${existing.map(v => v.name).join(', ')})` : ''}.`);
  }
  return existing.map(variable => variable.name === name ? { name: variable.name, expr } : { name: variable.name, expr: variable.expr });
}

/** The range `cad__find_variable_range` reports: only the first failure on each side. */
export interface SweptRange {
  lower: { lastWorking: number; failsAt?: number; reason?: string };
  upper: { lastWorking: number; failsAt?: number; reason?: string };
}

const list = (values: number[]) => values.join(', ');

/**
 * What to say about one swept variable before any study exists. Values at or
 * beyond a seen failure are warned about; values further out than the search
 * reached are named as untried. Expressions are not judged.
 */
export function rangeWarnings(name: string, expressions: string[], range: SweptRange): string[] {
  const values = expressions.map(Number).filter(Number.isFinite);
  const lines: string[] = [];
  const untried: number[] = [];
  for (const side of ['lower', 'upper'] as const) {
    const { failsAt, lastWorking, reason } = range[side];
    const beyond = values.filter(value => (side === 'upper' ? value > lastWorking : value < lastWorking));
    if (failsAt === undefined) { untried.push(...beyond); continue; }
    const failing = beyond.filter(value => (side === 'upper' ? value >= failsAt : value <= failsAt));
    if (failing.length) lines.push(`Warning: ${name} = ${list(failing)} ${side === 'upper' ? 'at or above' : 'at or below'} ${failsAt}, where the model first stops working: ${reason ?? 'no reason given'}.`);
  }
  if (untried.length) lines.push(`${name} = ${list(untried)} is outside the range that was tried; it was not checked.`);
  return lines;
}

/**
 * Ask the CAD engine for each numeric variable's working range and return the
 * lines to add to a sweep preview. A check that cannot run says so and never
 * stops the plan.
 */
export async function sweepRangeLines(
  variables: { name: string; expressions: string[] }[],
  findRange: (name: string) => Promise<SweptRange>,
): Promise<string[]> {
  const lines: string[] = [];
  for (const { name, expressions } of variables) {
    if (!expressions.some(expression => Number.isFinite(Number(expression)))) continue;
    try {
      lines.push(...rangeWarnings(name, expressions, await findRange(name)));
    } catch (err) {
      lines.push(`The working range of ${name} was not checked: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
  }
  return lines;
}

/** Adds the working-range lines to a sweep preview the user has yet to approve. */
export async function addSweepRanges(
  variables: { name: unknown; values: unknown }[],
  sourcePath: () => Promise<string>,
  invoke: (tool: string, args: Record<string, unknown>) => Promise<unknown>,
  planned: Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const preview = await planned;
  const path = await sourcePath();
  const lines = await sweepRangeLines(variables.map(entry => variableExpressions(entry.name, entry.values)),
    async variable => await invoke('cad__find_variable_range', { path, variable }) as SweptRange);
  if (Array.isArray(preview.summary)) preview.summary.splice(1, 0, ...lines);
  return preview;
}
