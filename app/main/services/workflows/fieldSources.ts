/**
 * Conditions that read their value from a result of an earlier run. The path is
 * stored relative to the folder of a run's case, .kkss/runs/<id>/input, so the
 * project can be moved. Anything that reads the case from another folder has to
 * turn it into a full path first.
 */
import * as path from "node:path";
import type { Json } from "./contracts";

const caseFolder = (root: string): string => path.join(root, ".kkss", "runs", "next", "input");

/** How a case of this project names a result file. */
export const sourcePath = (root: string, file: string): string => path.relative(caseFolder(root), file).split(path.sep).join("/");

/** The same settings, readable from any folder. */
export function withFullSourcePaths<T extends Json>(root: string, settings: T): T {
  const walk = (value: Json, key?: string): Json => {
    if (Array.isArray(value)) return value.map(v => walk(v));
    if (typeof value !== "object" || value === null) return value;
    const next = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v as Json, k)])) as { [k: string]: Json };
    return key === "fieldSource" && typeof next.file === "string" ? { ...next, file: path.resolve(caseFolder(root), next.file) } : next;
  };
  return walk(settings) as T;
}
