/**
 * Searchable simulation manifests (pure, Electron-free).
 *
 * Normalises version-2 manifests and migrates legacy version-1 flat records
 * (problem_type/required_applications/memory_mb/...) without dropping
 * single-file package metadata or older snapshot revisions, exposes a README
 * preview, distinguishes measured/estimated/unknown cost sources, and filters
 * metadata plus memory/runtime limits. Manifests matching the metadata but
 * lacking cost data are reported separately as missingCostData; estimates are
 * kept in matches with explicit warnings, never silently promoted to measured.
 * Nothing is read or written.
 */
import type { AppTool } from "../chat/appTools";

export type CostSource = "measured" | "estimated" | "unknown";
export interface SimulationManifestInput {
  schemaVersion?: number;
  id?: string;
  name?: string;
  problemType?: string;
  assumptions?: string[];
  applications?: string[];
  author?: string;
  license?: string;
  runtime?: { value: number; unit: "s" | "min" | "h"; source?: CostSource };
  memory?: { value: number; unit: "MB" | "GB"; source?: CostSource };
  referenceQuantities?: Array<{ name: string; value: number | null; unit?: string }>;
  readme?: string;
  snapshot?: { revision: string; createdAt?: string };
  package?: { singleFile?: boolean; digest?: string; path?: string };
  // Legacy version-1 fields
  problem_type?: string;
  governing_assumptions?: string[];
  required_applications?: string[];
  runtime_seconds?: number;
  runtime_source?: CostSource;
  memory_mb?: number;
  memory_source?: CostSource;
  reference_quantities?: Array<{ name: string; value: number | null; unit?: string }>;
  readme_preview?: string;
  snapshot_revision?: string;
  created_at?: string;
  single_file?: boolean;
  package_digest?: string;
}
export interface ManifestSearchCriteria {
  query?: string;
  problemType?: string;
  assumptions?: string[];
  applications?: string[];
  author?: string;
  license?: string;
  memoryLimit?: { value: number; unit?: "MB" | "GB" };
  runtimeLimit?: { value: number; unit?: "s" | "min" | "h" };
}
export interface ManifestSearchOptions {
  manifests: SimulationManifestInput[];
  search?: ManifestSearchCriteria;
}

interface NormalizedManifest {
  id: string;
  sourceSchemaVersion: 1 | 2;
  migrated: boolean;
  migrationNotes: string[];
  name: string;
  problemType: string;
  assumptions: string[];
  applications: string[];
  author: string | null;
  license: string | null;
  runtime: { value: number; unit: "s" | "min" | "h"; seconds: number; source: CostSource } | null;
  memory: { value: number; unit: "MB" | "GB"; megabytes: number; source: CostSource } | null;
  referenceQuantities: Array<{ name: string; value: number | null; unit: string | null }>;
  readmePreview: { text: string; truncated: boolean; lineCount: number; charCount: number };
  snapshot: { revision: string; createdAt: string | null } | null;
  package: { singleFile: boolean; digest: string | null; path: string | null };
  costBasis: { memory: CostSource | null; runtime: CostSource | null };
}
export interface ManifestMatch {
  manifest: NormalizedManifest;
  matchReasons: string[];
  costWarnings: string[];
}
export interface ManifestSearchReport {
  version: 1;
  matches: ManifestMatch[];
  missingCostData: Array<{ manifest: NormalizedManifest; matchReasons: string[]; missingFields: string[]; reasons: string[] }>;
  excluded: Array<{ manifest: NormalizedManifest; reasons: string[] }>;
  summary: {
    manifestCount: number; matchCount: number; missingCostDataCount: number; excludedCount: number;
    migratedCount: number; estimatedCostMatches: number; unknownCostMatches: number;
  };
  migration: { migratedCount: number; legacyIds: string[]; notes: string[] };
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}


const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const TIME_UNITS: Record<string, number> = { s: 1, min: 60, h: 3600 };
const MEMORY_UNITS: Record<string, number> = { MB: 1, GB: 1024 };
const COST_SOURCES: CostSource[] = ["measured", "estimated", "unknown"];

function parseString(value: unknown, path: string, maxLength = 500): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 500): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function parseStringList(value: unknown, path: string, maxItems = 200): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`${path} must be an array of strings.`);
  if (value.length > maxItems) throw new Error(`${path} is limited to ${maxItems} entries.`);
  return value.map((item, index) => parseString(item, `${path}[${index}]`, 200));
}
function parseCostSource(value: unknown, path: string, fallback: CostSource = "unknown"): CostSource {
  if (value === undefined) return fallback;
  if (!COST_SOURCES.includes(value as CostSource)) throw new Error(`${path} must be measured, estimated or unknown.`);
  return value as CostSource;
}
function buildReadmePreview(readme: string): { text: string; truncated: boolean; lineCount: number; charCount: number } {
  const lineCount = readme.length === 0 ? 0 : readme.split("\n").length;
  const truncatedByLines = readme.split("\n").slice(0, 12).join("\n");
  const preview = truncatedByLines.slice(0, 600);
  return { text: preview, truncated: preview.length < readme.length, lineCount, charCount: readme.length };
}
function parseReferenceQuantities(raw: unknown, path: string): Array<{ name: string; value: number | null; unit: string | null }> {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error(`${path} must be an array.`);
  if (raw.length > 100) throw new Error(`${path} is limited to 100 entries.`);
  return raw.map((item, index) => {
    const p = `${path}[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${p} must be an object.`);
    const record = item as unknown as Record<string, unknown>;
    const name = parseString(record.name, `${p}.name`, 160);
    let value: number | null = null;
    if (record.value !== null) {
      if (!finite(record.value)) throw new Error(`${p}.value must be a finite number or null.`);
      value = record.value as number;
    }
    const unit = parseOptionalString(record.unit, `${p}.unit`, 60);
    return { name, value, unit };
  });
}

export function searchSimulationManifests(options: ManifestSearchOptions): ManifestSearchReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Manifest-search arguments must be an object.");
  if (!Array.isArray(options.manifests) || options.manifests.length < 1) throw new Error("manifests needs at least one entry.");
  if (options.manifests.length > 2000) throw new Error("manifests is limited to 2000 entries.");
  const manifestIds = new Set<string>();
  const manifests: NormalizedManifest[] = [];
  const migrationNotesAll: string[] = [];
  const legacyIds: string[] = [];
  for (let index = 0; index < options.manifests.length; index++) {
    const path = `manifests[${index}]`;
    const raw = options.manifests[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    let schemaVersion: number;
    if (record.schemaVersion === undefined) {
      schemaVersion = ("problem_type" in record || "memory_mb" in record || "runtime_seconds" in record || "snapshot_revision" in record) ? 1 : 2;
    } else {
      if (record.schemaVersion !== 1 && record.schemaVersion !== 2) throw new Error(`${path}.schemaVersion must be 1 or 2.`);
      schemaVersion = record.schemaVersion as number;
    }
    const id = parseOptionalString(record.id, `${path}.id`, 120) ?? `manifest-${index + 1}`;
    if (manifestIds.has(id)) throw new Error(`Duplicate manifest id "${id}".`);
    manifestIds.add(id);
    const migrationNotes: string[] = [];
    if (schemaVersion === 1) {
      const name = parseString(record.name, `${path}.name`, 240);
      const problemType = parseString(record.problem_type, `${path}.problem_type`, 160);
      const assumptions = parseStringList(record.governing_assumptions, `${path}.governing_assumptions`);
      const applications = parseStringList(record.required_applications, `${path}.required_applications`);
      const author = parseOptionalString(record.author, `${path}.author`, 160);
      const license = parseOptionalString(record.license, `${path}.license`, 120);
      let runtime: NormalizedManifest["runtime"] = null;
      if (record.runtime_seconds !== undefined) {
        if (!nonNegative(record.runtime_seconds)) throw new Error(`${path}.runtime_seconds must be a non-negative finite number.`);
        const source = parseCostSource(record.runtime_source, `${path}.runtime_source`, "unknown");
        runtime = { value: round(record.runtime_seconds as number), unit: "s", seconds: round(record.runtime_seconds as number), source };
      } else if (record.runtime_source !== undefined) {
        parseCostSource(record.runtime_source, `${path}.runtime_source`);
      }
      let memory: NormalizedManifest["memory"] = null;
      if (record.memory_mb !== undefined) {
        if (!nonNegative(record.memory_mb)) throw new Error(`${path}.memory_mb must be a non-negative finite number.`);
        const source = parseCostSource(record.memory_source, `${path}.memory_source`, "unknown");
        memory = { value: round(record.memory_mb as number), unit: "MB", megabytes: round(record.memory_mb as number), source };
      } else if (record.memory_source !== undefined) {
        parseCostSource(record.memory_source, `${path}.memory_source`);
      }
      const referenceQuantities = parseReferenceQuantities(record.reference_quantities, `${path}.reference_quantities`);
      if (record.readme_preview !== undefined && typeof record.readme_preview !== "string") throw new Error(`${path}.readme_preview must be a string when given.`);
      const readme = (record.readme_preview as string | undefined) ?? "";
      let snapshot: NormalizedManifest["snapshot"] = null;
      if (record.snapshot_revision !== undefined) {
        const revision = parseString(record.snapshot_revision, `${path}.snapshot_revision`, 200);
        const createdAt = parseOptionalString(record.created_at, `${path}.created_at`, 80);
        snapshot = { revision, createdAt };
      } else if (record.created_at !== undefined) {
        parseOptionalString(record.created_at, `${path}.created_at`, 80);
      }
      let singleFile = false;
      if (record.single_file !== undefined) {
        if (typeof record.single_file !== "boolean") throw new Error(`${path}.single_file must be a boolean when given.`);
        singleFile = record.single_file;
      }
      const packageDigest = parseOptionalString(record.package_digest, `${path}.package_digest`, 200);
      migrationNotes.push(`Migrated schema 1 fields: problem_type -> problemType, governing_assumptions -> assumptions, required_applications -> applications, runtime_seconds/runtime_source -> runtime (s), memory_mb/memory_source -> memory (MB), reference_quantities -> referenceQuantities, readme_preview -> readme, snapshot_revision/created_at -> snapshot, single_file/package_digest -> package.`);
      if (singleFile || packageDigest !== null) migrationNotes.push(`Preserved single-file package metadata: singleFile=${singleFile}, digest=${packageDigest ?? "none"}.`);
      if (snapshot) migrationNotes.push(`Preserved older snapshot revision="${snapshot.revision}"${snapshot.createdAt ? `, createdAt="${snapshot.createdAt}"` : ""}.`);
      manifests.push({
        id, sourceSchemaVersion: 1, migrated: true, migrationNotes, name, problemType, assumptions, applications, author, license,
        runtime, memory, referenceQuantities, readmePreview: buildReadmePreview(readme), snapshot,
        package: { singleFile, digest: packageDigest, path: null },
        costBasis: { memory: memory?.source ?? null, runtime: runtime?.source ?? null },
      });
      legacyIds.push(id);
      migrationNotesAll.push(`Manifest "${id}": ${migrationNotes.join(" ")}`);
    } else {
      const name = parseString(record.name, `${path}.name`, 240);
      const problemType = parseString(record.problemType, `${path}.problemType`, 160);
      const assumptions = parseStringList(record.assumptions, `${path}.assumptions`);
      const applications = parseStringList(record.applications, `${path}.applications`);
      const author = parseOptionalString(record.author, `${path}.author`, 160);
      const license = parseOptionalString(record.license, `${path}.license`, 120);
      let runtime: NormalizedManifest["runtime"] = null;
      if (record.runtime !== undefined) {
        if (!record.runtime || typeof record.runtime !== "object" || Array.isArray(record.runtime)) throw new Error(`${path}.runtime must be an object when given.`);
        const r = record.runtime as unknown as Record<string, unknown>;
        if (!nonNegative(r.value)) throw new Error(`${path}.runtime.value must be a non-negative finite number.`);
        if (!(r.unit as string in TIME_UNITS)) throw new Error(`${path}.runtime.unit must be s, min or h.`);
        const source = parseCostSource(r.source, `${path}.runtime.source`, "unknown");
        const unit = r.unit as "s" | "min" | "h";
        runtime = { value: round(r.value as number), unit, seconds: round((r.value as number) * TIME_UNITS[unit]), source };
      }
      let memory: NormalizedManifest["memory"] = null;
      if (record.memory !== undefined) {
        if (!record.memory || typeof record.memory !== "object" || Array.isArray(record.memory)) throw new Error(`${path}.memory must be an object when given.`);
        const m = record.memory as unknown as Record<string, unknown>;
        if (!nonNegative(m.value)) throw new Error(`${path}.memory.value must be a non-negative finite number.`);
        if (!(m.unit as string in MEMORY_UNITS)) throw new Error(`${path}.memory.unit must be MB or GB.`);
        const source = parseCostSource(m.source, `${path}.memory.source`, "unknown");
        const unit = m.unit as "MB" | "GB";
        memory = { value: round(m.value as number), unit, megabytes: round((m.value as number) * MEMORY_UNITS[unit]), source };
      }
      const referenceQuantities = parseReferenceQuantities(record.referenceQuantities, `${path}.referenceQuantities`);
      if (record.readme !== undefined && typeof record.readme !== "string") throw new Error(`${path}.readme must be a string when given.`);
      if (typeof record.readme === "string" && record.readme.length > 1_000_000) throw new Error(`${path}.readme is limited to 1000000 characters.`);
      const readme = (record.readme as string | undefined) ?? "";
      let snapshot: NormalizedManifest["snapshot"] = null;
      if (record.snapshot !== undefined) {
        if (!record.snapshot || typeof record.snapshot !== "object" || Array.isArray(record.snapshot)) throw new Error(`${path}.snapshot must be an object when given.`);
        const s = record.snapshot as unknown as Record<string, unknown>;
        snapshot = { revision: parseString(s.revision, `${path}.snapshot.revision`, 200), createdAt: parseOptionalString(s.createdAt, `${path}.snapshot.createdAt`, 80) };
      }
      let pkg = { singleFile: false, digest: null as string | null, path: null as string | null };
      if (record.package !== undefined) {
        if (!record.package || typeof record.package !== "object" || Array.isArray(record.package)) throw new Error(`${path}.package must be an object when given.`);
        const p = record.package as unknown as Record<string, unknown>;
        let singleFile = false;
        if (p.singleFile !== undefined) {
          if (typeof p.singleFile !== "boolean") throw new Error(`${path}.package.singleFile must be a boolean when given.`);
          singleFile = p.singleFile;
        }
        pkg = {
          singleFile,
          digest: parseOptionalString(p.digest, `${path}.package.digest`, 200),
          path: parseOptionalString(p.path, `${path}.package.path`, 300),
        };
      }
      manifests.push({
        id, sourceSchemaVersion: 2, migrated: false, migrationNotes: [],
        name, problemType, assumptions, applications, author, license,
        runtime, memory, referenceQuantities, readmePreview: buildReadmePreview(readme), snapshot, package: pkg,
        costBasis: { memory: memory?.source ?? null, runtime: runtime?.source ?? null },
      });
    }
  }

  // Search criteria.
  let query: string | null = null;
  let problemType: string | null = null;
  let assumptionsFilter: string[] = [];
  let applicationsFilter: string[] = [];
  let author: string | null = null;
  let license: string | null = null;
  let memoryLimitMB: number | null = null;
  let runtimeLimitSeconds: number | null = null;
  if (options.search !== undefined) {
    if (!options.search || typeof options.search !== "object" || Array.isArray(options.search)) throw new Error("search must be an object when given.");
    const search = options.search as unknown as Record<string, unknown>;
    if (search.query !== undefined) query = parseString(search.query, "search.query", 500);
    if (search.problemType !== undefined) problemType = parseString(search.problemType, "search.problemType", 160).toLowerCase();
    if (search.assumptions !== undefined) assumptionsFilter = parseStringList(search.assumptions, "search.assumptions", 100).map(item => item.toLowerCase());
    if (search.applications !== undefined) applicationsFilter = parseStringList(search.applications, "search.applications", 100).map(item => item.toLowerCase());
    if (search.author !== undefined) author = parseString(search.author, "search.author", 160).toLowerCase();
    if (search.license !== undefined) license = parseString(search.license, "search.license", 120).toLowerCase();
    if (search.memoryLimit !== undefined) {
      if (!search.memoryLimit || typeof search.memoryLimit !== "object" || Array.isArray(search.memoryLimit)) throw new Error("search.memoryLimit must be an object when given.");
      const m = search.memoryLimit as unknown as Record<string, unknown>;
      if (!nonNegative(m.value)) throw new Error("search.memoryLimit.value must be a non-negative finite number.");
      const unit = m.unit === undefined ? "MB" : m.unit;
      if (unit !== "MB" && unit !== "GB") throw new Error("search.memoryLimit.unit must be MB or GB.");
      memoryLimitMB = (m.value as number) * MEMORY_UNITS[unit];
    }
    if (search.runtimeLimit !== undefined) {
      if (!search.runtimeLimit || typeof search.runtimeLimit !== "object" || Array.isArray(search.runtimeLimit)) throw new Error("search.runtimeLimit must be an object when given.");
      const r = search.runtimeLimit as unknown as Record<string, unknown>;
      if (!nonNegative(r.value)) throw new Error("search.runtimeLimit.value must be a non-negative finite number.");
      const unit = r.unit === undefined ? "s" : r.unit;
      if (typeof unit !== "string" || !(unit in TIME_UNITS)) throw new Error("search.runtimeLimit.unit must be s, min or h.");
      runtimeLimitSeconds = (r.value as number) * TIME_UNITS[unit];
    }
  }

  const matches: ManifestMatch[] = [];
  const missingCostData: ManifestSearchReport["missingCostData"] = [];
  const excluded: ManifestSearchReport["excluded"] = [];
  const findings: string[] = [];
  const queryTokens = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);

  for (const manifest of manifests) {
    const metadataReasons: string[] = [];
    const metadataMismatch: string[] = [];
    if (problemType !== null) {
      if (manifest.problemType.toLowerCase() === problemType) metadataReasons.push(`problemType "${manifest.problemType}" matches.`);
      else metadataMismatch.push(`problemType "${problemType}" does not match "${manifest.problemType}".`);
    }
    if (queryTokens.length > 0) {
      const haystack = [
        manifest.name, manifest.problemType, manifest.assumptions.join(" "), manifest.applications.join(" "),
        manifest.author ?? "", manifest.license ?? "", manifest.referenceQuantities.map(item => `${item.name} ${item.unit ?? ""}`).join(" "),
        manifest.readmePreview.text,
      ].join(" ").toLowerCase();
      const missingTokens = queryTokens.filter(token => !haystack.includes(token));
      if (missingTokens.length === 0) metadataReasons.push(`query token(s) ${queryTokens.map(token => `"${token}"`).join(", ")} all match.`);
      else metadataMismatch.push(`query token(s) not found: ${missingTokens.map(token => `"${token}"`).join(", ")}.`);
    }
    if (assumptionsFilter.length > 0) {
      const missing = assumptionsFilter.filter(term => !manifest.assumptions.some(item => item.toLowerCase().includes(term)));
      if (missing.length === 0) metadataReasons.push(`assumptions include ${assumptionsFilter.map(term => `"${term}"`).join(", ")}.`);
      else metadataMismatch.push(`missing assumption(s): ${missing.map(term => `"${term}"`).join(", ")}.`);
    }
    if (applicationsFilter.length > 0) {
      const missing = applicationsFilter.filter(term => !manifest.applications.some(item => item.toLowerCase().includes(term)));
      if (missing.length === 0) metadataReasons.push(`applications include ${applicationsFilter.map(term => `"${term}"`).join(", ")}.`);
      else metadataMismatch.push(`missing application(s): ${missing.map(term => `"${term}"`).join(", ")}.`);
    }
    if (author !== null) {
      if ((manifest.author ?? "").toLowerCase() === author) metadataReasons.push(`author "${manifest.author}" matches.`);
      else metadataMismatch.push(`author "${author}" does not match "${manifest.author ?? "none"}".`);
    }
    if (license !== null) {
      if ((manifest.license ?? "").toLowerCase() === license) metadataReasons.push(`license "${manifest.license}" matches.`);
      else metadataMismatch.push(`license "${license}" does not match "${manifest.license ?? "none"}".`);
    }
    if (metadataMismatch.length > 0) {
      excluded.push({ manifest, reasons: metadataMismatch });
      continue;
    }

    const missingReasons: string[] = [];
    const missingFields: string[] = [];
    const overReasons: string[] = [];
    if (memoryLimitMB !== null) {
      if (manifest.memory === null) {
        missingFields.push("memory");
        missingReasons.push("memory cost data is missing.");
      } else if (manifest.memory.megabytes > memoryLimitMB) {
        overReasons.push(`memory ${round(manifest.memory.megabytes)} MB (${manifest.memory.source}) exceeds limit ${round(memoryLimitMB)} MB.`);
      } else {
        metadataReasons.push(`memory ${round(manifest.memory.megabytes)} MB (${manifest.memory.source}) <= limit ${round(memoryLimitMB)} MB.`);
      }
    }
    if (runtimeLimitSeconds !== null) {
      if (manifest.runtime === null) {
        missingFields.push("runtime");
        missingReasons.push("runtime cost data is missing.");
      } else if (manifest.runtime.seconds > runtimeLimitSeconds) {
        overReasons.push(`runtime ${round(manifest.runtime.seconds)} s (${manifest.runtime.source}) exceeds limit ${round(runtimeLimitSeconds)} s.`);
      } else {
        metadataReasons.push(`runtime ${round(manifest.runtime.seconds)} s (${manifest.runtime.source}) <= limit ${round(runtimeLimitSeconds)} s.`);
      }
    }
    if (missingReasons.length > 0) {
      missingCostData.push({
        manifest, matchReasons: metadataReasons, missingFields,
        reasons: [...missingReasons, ...overReasons],
      });
      continue;
    }
    if (overReasons.length > 0) {
      excluded.push({ manifest, reasons: overReasons });
      continue;
    }
    const costWarnings: string[] = [];
    if (manifest.memory && manifest.memory.source !== "measured") {
      costWarnings.push(manifest.memory.source === "estimated" ? "memory cost is estimated (not measured)." : "memory cost source is unknown (not measured).");
    }
    if (manifest.runtime && manifest.runtime.source !== "measured") {
      costWarnings.push(manifest.runtime.source === "estimated" ? "runtime cost is estimated (not measured)." : "runtime cost source is unknown (not measured).");
    }
    matches.push({ manifest, matchReasons: metadataReasons, costWarnings });
  }

  const estimatedCostMatches = matches.filter(match => match.costWarnings.some(warning => warning.includes("estimated"))).length;
  const unknownCostMatches = matches.filter(match => match.costWarnings.some(warning => warning.includes("unknown"))).length;
  const summary = {
    manifestCount: manifests.length, matchCount: matches.length,
    missingCostDataCount: missingCostData.length, excludedCount: excluded.length,
    migratedCount: manifests.filter(manifest => manifest.migrated).length,
    estimatedCostMatches, unknownCostMatches,
  };
  const migration = {
    migratedCount: legacyIds.length, legacyIds,
    notes: migrationNotesAll,
  };
  findings.push(`Manifest search: ${summary.manifestCount} manifest(s), ${summary.matchCount} match(es), ${summary.missingCostDataCount} missing cost data, ${summary.excludedCount} excluded.`);
  for (const match of matches) {
    if (match.manifest.migrated) findings.push(`Manifest "${match.manifest.id}": ${match.manifest.migrationNotes.join(" ")}`);
    if (match.costWarnings.length > 0) findings.push(`Match "${match.manifest.id}" uses non-measured cost data: ${match.costWarnings.join(" ")}`);
  }
  for (const item of missingCostData) {
    findings.push(`Manifest "${item.manifest.id}" (${item.manifest.name}) matches metadata but is listed separately for missing cost data: ${item.reasons.join(" ")}`);
  }
  for (const item of excluded) {
    findings.push(`Excluded manifest "${item.manifest.id}": ${item.reasons.join(" ")}`);
  }
  if (summary.migratedCount > 0) findings.push(`Legacy migration: ${summary.migratedCount} schema-1 manifest(s) migrated with single-file package metadata and older snapshot revisions preserved.`);
  if (estimatedCostMatches > 0) findings.push(`${estimatedCostMatches} matched manifest(s) report estimated cost data; estimates are distinguished from measured costs and are not measurements.`);
  if (unknownCostMatches > 0) findings.push(`${unknownCostMatches} matched manifest(s) report unknown cost source; treat them as unmeasured.`);

  return {
    version: 1,
    matches, missingCostData, excluded, summary, migration,
    findings: [...new Set(findings)],
    formula: "Schema-2 canonical fields: name, problemType, assumptions[], applications[], author, license, runtime{value, unit s|min|h, source measured|estimated|unknown}, memory{value, unit MB|GB, source}, referenceQuantities[], readme, snapshot{revision, createdAt?}, package{singleFile, digest?, path?}. Schema-1 migration maps problem_type→problemType, governing_assumptions→assumptions, required_applications→applications, runtime_seconds/runtime_source→runtime (s), memory_mb/memory_source→memory (MB), reference_quantities→referenceQuantities, readme_preview→readme, snapshot_revision/created_at→snapshot and single_file/package_digest→package, preserving legacy package and snapshot metadata. Runtime seconds = value × {s:1, min:60, h:3600}; memory MB = value × {MB:1, GB:1024}. Filters are conjunctive: free-text query tokens (case-insensitive substring over metadata/readme preview), exact problemType, substring assumptions/applications, exact author/license. Cost limits compare normalized MB/seconds: <= limit matches, > limit excludes; a required memory/runtime value that is absent (or source missing value) routes metadata-matching manifests to missingCostData instead of matching or excluding. Measured/estimated/unknown cost sources are reported per match with warnings; 'measured' is never inferred from a numeric value without a declared source.",
    assumptions: [
      "Manifest records and their problem type, assumptions, applications, author, license, runtime, memory, reference quantities, README preview, snapshot metadata and package metadata are caller-supplied; the tool indexes/searches only these declared fields and never fetches packages or reads project files.",
      "Version 1 is the legacy flat schema migrated deterministically to version 2; single-file package metadata (singleFile, digest) and older snapshot revision/createdAt are preserved through migration and reported in migration notes. Version-2 canonical fields are authoritative for schemaVersion 2.",
      "Free-text query tokens must all appear case-insensitively in the metadata/README preview haystack; structured filters match problemType exactly, assumptions/applications by case-insensitive substring, author/license exact case-insensitively, and all filters are ANDed.",
      "Cost sources are limited to measured, estimated or unknown; missing source defaults to unknown rather than measured. Memory limits convert MB/GB to MB (1 GB = 1024 MB) and runtime limits convert s/min/h to seconds; a value <= limit passes, > limit excludes.",
      "When a cost limit is requested, metadata-matching manifests missing that memory/runtime value are placed in the separate missingCostData list with missing fields and reasons, never in matches and never silently excluded as if they exceeded. Matches with estimated or unknown cost sources are kept with costWarnings so the cost basis is visible.",
      "README previews expose at most the first 12 lines and 600 characters with truncated/lineCount/charCount flags; the full README text is not returned, preventing huge previews while still showing a representative excerpt.",
    ],
    exclusions: [
      "No package extraction, download, verification, signature check, solver invocation or filesystem access is performed; manifest fields, package digests/paths and snapshot metadata are declared labels and are not validated against archived bytes.",
      "Migration supports only schema versions 1 and 2; unknown fields, later schema versions, arbitrary legacy layouts, compression/single-file package formats and binary package inspection are not handled, and schema-1 mapping drops unrecognized extra keys.",
      "Search is metadata/filter matching over supplied fields, not semantic search, embedding similarity, ranking by relevance, fuzzy matching or natural-language inference; estimated/unknown costs are warnings and never converted into measured values, and no default estimates are synthesized.",
      "Reference quantities with null values remain null; cost limits do not evaluate search/reference quantities, PINN/solver time predictions, parallel scaling, memory peaks, uncertainty or unit conversion beyond MB/GB and s/min/h.",
      "Excluded manifests are listed with their metadata/cost reasons, and missingCostData is distinct from excluded; no manifest is modified or selected automatically, and the tool does not install, run or recommend a specific case beyond the filtered result list.",
    ],
  };
}

export function manifestSearchTool(): AppTool {
  return {
    name: "app__search_simulation_manifests",
    description:
      "Read-only search over explicit versioned simulation manifests. Migrates legacy schema-1 flat fields to schema-2 while preserving single-file package metadata and older snapshot revisions, returns README previews (12 lines/600 chars max), indexes problem type/assumptions/required applications/license/author/runtime/memory/reference quantities, and filters metadata plus memory/runtime limits. Distinguishes measured/estimated/unknown cost sources with warnings, reports metadata-matching manifests with missing memory/runtime cost data in a separate missingCostData list, and explains every match/exclusion with reasons. Never reads files or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["manifests"],
      properties: {
        manifests: {
          type: "array", minItems: 1, maxItems: 2000,
          items: { type: "object", additionalProperties: true },
        },
        search: {
          type: "object", additionalProperties: false,
          properties: {
            query: { type: "string", minLength: 1 }, problemType: { type: "string", minLength: 1 },
            assumptions: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
            applications: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
            author: { type: "string", minLength: 1 }, license: { type: "string", minLength: 1 },
            memoryLimit: {
              type: "object", additionalProperties: false, required: ["value"],
              properties: { value: { type: "number", minimum: 0 }, unit: { type: "string", enum: ["MB", "GB"] } },
            },
            runtimeLimit: {
              type: "object", additionalProperties: false, required: ["value"],
              properties: { value: { type: "number", minimum: 0 }, unit: { type: "string", enum: ["s", "min", "h"] } },
            },
          },
        },
      },
    },
    invoke: async (args) => searchSimulationManifests(args as unknown as ManifestSearchOptions),
  };
}
