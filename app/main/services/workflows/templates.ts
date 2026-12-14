/**
 * Reusable study templates (pure, Electron-free).
 *
 * Extracts a study's problemtype, meshing options, case settings (with region
 * paths replaced by user-labelled placeholders), quantity definitions, review
 * thresholds and resource choices into a portable JSON file. Holds no mesh,
 * no result, and no absolute path.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { writeFileAtomic } from "../atomicWrite";
import type { Json, Quantity, Study } from "./contracts";
import { collectReferences } from "./regionReferences";

export interface TemplateRegionPlaceholder {
  key: string;
  originalPath: string;
  label: string;
}

export type TemplateQuantityDef = Omit<Quantity, "value" | "runId" | "source">;

export interface StudyTemplate {
  version: 1;
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  problemtype?: string;
  meshing: Json;
  caseSettings: Json;
  placeholders: TemplateRegionPlaceholder[];
  quantities: TemplateQuantityDef[];
  thresholds?: Record<string, Json>;
  resources?: { threads?: number; mpiRanks?: number };
}

const isObj = (v: unknown): v is { [key: string]: Json } =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function cloneJson<T extends Json>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sanitizeTemplateId(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "template";
}

function replaceRegionsInCaseSettings(
  caseSettings: Json,
  pathToKey: Map<string, string>
): Json {
  if (!isObj(caseSettings)) return caseSettings;
  const copy = cloneJson(caseSettings);
  if (!isObj(copy)) return copy;

  if (Array.isArray(copy.assignments)) {
    for (const entry of copy.assignments) {
      if (isObj(entry) && typeof entry.smpPath === "string") {
        const key = pathToKey.get(entry.smpPath);
        if (key) entry.smpPath = key;
      }
    }
  }
  if (Array.isArray(copy.materials)) {
    for (const entry of copy.materials) {
      if (isObj(entry) && typeof entry.smpPath === "string") {
        const key = pathToKey.get(entry.smpPath);
        if (key) entry.smpPath = key;
      }
    }
  }
  if (isObj(copy.collections)) {
    for (const entries of Object.values(copy.collections)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!isObj(entry) || !Array.isArray(entry.parts)) continue;
        entry.parts = entry.parts.map((part) =>
          typeof part === "string" && pathToKey.has(part) ? (pathToKey.get(part) as string) : part
        );
      }
    }
  }
  // Never store absolute paths inside templates.
  stripAbsolutePaths(copy);
  return copy;
}

function stripAbsolutePaths(value: Json): void {
  if (Array.isArray(value)) {
    for (const item of value) stripAbsolutePaths(item);
    return;
  }
  if (!isObj(value)) return;
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string" && (path.isAbsolute(v) || /^[a-zA-Z]:[\\/]/.test(v))) {
      delete value[k];
    } else if (typeof v === "object" && v !== null) {
      stripAbsolutePaths(v);
    }
  }
}

export function extractStudyTemplate(
  study: Study,
  options: {
    id?: string;
    name: string;
    description?: string;
    regionLabels?: Record<string, string>;
    thresholds?: Record<string, Json>;
    resources?: { threads?: number; mpiRanks?: number };
    now?: number;
  }
): StudyTemplate {
  const refs = collectReferences(study.caseSettings);
  const uniquePaths = [...new Set(refs.map((r) => r.path))];
  const placeholders: TemplateRegionPlaceholder[] = [];
  const pathToKey = new Map<string, string>();
  uniquePaths.forEach((origPath, index) => {
    const key = `{{region:${index + 1}}}`;
    const label = options.regionLabels?.[origPath]?.trim() || origPath;
    pathToKey.set(origPath, key);
    placeholders.push({ key, originalPath: origPath, label });
  });

  const caseSettings = replaceRegionsInCaseSettings(study.caseSettings, pathToKey);
  const meshing = cloneJson(study.meshing ?? {});
  stripAbsolutePaths(meshing);

  const problemtype =
    isObj(study.caseSettings) && typeof study.caseSettings.problemtype === "string"
      ? study.caseSettings.problemtype
      : undefined;

  // Collect latest run's quantity definitions (without values, runId, or source paths).
  const latestWithQty = [...study.runs].reverse().find((r) => (r.evidence?.quantities.length ?? 0) > 0);
  const quantities: TemplateQuantityDef[] = (latestWithQty?.evidence?.quantities ?? []).map((q) => ({
    field: q.field,
    kind: q.kind,
    component: q.component,
    region: pathToKey.get(q.region) ?? q.region,
    time: q.time,
    reduction: q.reduction,
    unit: q.unit,
  }));

  const id = sanitizeTemplateId(options.id ?? options.name);
  return {
    version: 1,
    id,
    name: options.name.trim(),
    ...(options.description ? { description: options.description.trim() } : {}),
    createdAt: options.now ?? Date.now(),
    ...(problemtype ? { problemtype } : {}),
    meshing,
    caseSettings,
    placeholders,
    quantities,
    ...(options.thresholds ? { thresholds: cloneJson(options.thresholds) } : {}),
    ...(options.resources ? { resources: { ...options.resources } } : {}),
  };
}

const foldName = (name: string): string => name.toLowerCase().replace(/[\s_\-.]+/g, "");

export function applyStudyTemplate(
  template: StudyTemplate,
  regionMap: Record<string, string>,
  availableRegions?: string[]
): {
  caseSettings: Json;
  meshing: Json;
  mapped: Record<string, string>;
  missingPlaceholders: string[];
} {
  const mapped: Record<string, string> = {};
  const missingPlaceholders: string[] = [];

  for (const ph of template.placeholders) {
    const explicit =
      regionMap[ph.key] ??
      regionMap[ph.label] ??
      regionMap[ph.originalPath];
    if (typeof explicit === "string" && explicit.trim()) {
      mapped[ph.key] = explicit.trim();
      continue;
    }
    if (availableRegions && availableRegions.length > 0) {
      const exact = availableRegions.find((r) => r === ph.originalPath || r === ph.label);
      if (exact) {
        mapped[ph.key] = exact;
        continue;
      }
      const foldedTarget = foldName(ph.label);
      const foldedOrig = foldName(ph.originalPath);
      const fuzzy = availableRegions.find((r) => {
        const fr = foldName(r);
        return fr === foldedTarget || fr === foldedOrig;
      });
      if (fuzzy) {
        mapped[ph.key] = fuzzy;
        continue;
      }
    }
    missingPlaceholders.push(`${ph.key} (${ph.label})`);
  }

  const keyToRegion = new Map(Object.entries(mapped));
  const substitute = (val: Json): Json => {
    if (typeof val === "string") return keyToRegion.get(val) ?? val;
    if (Array.isArray(val)) return val.map(substitute);
    if (isObj(val)) {
      const out: { [key: string]: Json } = {};
      for (const [k, v] of Object.entries(val)) out[k] = substitute(v);
      return out;
    }
    return val;
  };

  return {
    caseSettings: substitute(cloneJson(template.caseSettings)),
    meshing: cloneJson(template.meshing),
    mapped,
    missingPlaceholders,
  };
}

export async function saveTemplateFile(dir: string, template: StudyTemplate): Promise<string> {
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${sanitizeTemplateId(template.id)}.json`);
  await writeFileAtomic(filePath, JSON.stringify(template, null, 2) + "\n");
  return filePath;
}

export async function loadTemplateFile(filePath: string): Promise<StudyTemplate> {
  const raw = await fs.readFile(filePath, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  if (!isObj(parsed) || parsed.version !== 1 || typeof parsed.name !== "string") {
    throw new Error(`Invalid study template file: ${filePath}`);
  }
  return parsed as unknown as StudyTemplate;
}

export async function listTemplateFiles(dir: string): Promise<{ filePath: string; template: StudyTemplate }[]> {
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out: { filePath: string; template: StudyTemplate }[] = [];
  for (const name of entries.sort()) {
    if (!name.endsWith(".json")) continue;
    const filePath = path.join(dir, name);
    try {
      const template = await loadTemplateFile(filePath);
      out.push({ filePath, template });
    } catch {
      /* ignore corrupt/unrelated json */
    }
  }
  return out;
}
