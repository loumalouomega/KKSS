import { describe, expect, it } from "vitest";
import {
  searchSimulationManifests,
  manifestSearchTool,
  type SimulationManifestInput,
} from "../app/main/services/workflows/manifestSearch";

const longReadme = Array.from({ length: 15 }, (_, i) => `Line ${i + 1} of the thermal README ${"x".repeat(60)}`).join("\n");
const manifests: SimulationManifestInput[] = [
  {
    schemaVersion: 2, id: "measured", name: "Steady thermal plate", problemType: "steady-thermal",
    assumptions: ["steady", "thermal"], applications: ["KratosThermalApplication"], author: "Alice", license: "MIT",
    runtime: { value: 60, unit: "s", source: "measured" }, memory: { value: 512, unit: "MB", source: "measured" },
    referenceQuantities: [{ name: "maxTemperature", value: 350, unit: "K" }],
    readme: "# Steady thermal plate\nShort readme.", snapshot: { revision: "rev-m", createdAt: "2026-01-01" },
    package: { singleFile: true, digest: "sha-m" },
  },
  {
    schemaVersion: 2, id: "estimated", name: "Steady thermal fin", problemType: "steady-thermal",
    assumptions: ["steady", "thermal"], applications: ["KratosThermalApplication"], author: "Bob", license: "Apache-2.0",
    runtime: { value: 2, unit: "min", source: "estimated" }, memory: { value: 1, unit: "GB", source: "estimated" },
    referenceQuantities: [{ name: "heatFlux", value: null, unit: "W" }], readme: longReadme,
    snapshot: { revision: "rev-e" }, package: { singleFile: false },
  },
  {
    schemaVersion: 1, id: "legacy", name: "Legacy thermal", problem_type: "steady-thermal",
    governing_assumptions: ["steady", "thermal"], required_applications: ["KratosThermalApplication"],
    author: "Carol", license: "MIT", runtime_seconds: 30, runtime_source: "measured",
    memory_mb: 256, memory_source: "estimated", reference_quantities: [{ name: "maxTemperature", value: 340, unit: "K" }],
    readme_preview: "# Legacy thermal\nOlder snapshot.", single_file: true, package_digest: "sha-legacy",
    snapshot_revision: "rev-1", created_at: "2025-12-12",
  },
  {
    schemaVersion: 2, id: "missing", name: "Steady thermal missing cost", problemType: "steady-thermal",
    assumptions: ["steady", "thermal"], applications: ["KratosThermalApplication"], author: "Dan", license: "MIT",
    readme: "# Missing cost", snapshot: { revision: "rev-x" },
  },
  {
    schemaVersion: 2, id: "over", name: "Steady thermal heavy", problemType: "steady-thermal",
    assumptions: ["steady", "thermal"], applications: ["KratosThermalApplication"], author: "Eve", license: "MIT",
    runtime: { value: 3600, unit: "s", source: "measured" }, memory: { value: 2, unit: "GB", source: "measured" },
    readme: "# Heavy",
  },
  {
    schemaVersion: 2, id: "transient", name: "Transient channel", problemType: "transient-thermal",
    assumptions: ["transient"], applications: ["KratosThermalApplication"], author: "Frank", license: "MIT",
    runtime: { value: 10, unit: "s", source: "measured" }, memory: { value: 128, unit: "MB", source: "measured" },
    readme: "# Transient",
  },
];

describe("searchable simulation manifests", () => {
  it("migrates legacy manifests preserving packages/snapshots, previews READMEs and separates matches, missing cost data and exclusions", () => {
    const report = searchSimulationManifests({
      manifests,
      search: { query: "thermal", problemType: "steady-thermal", assumptions: ["steady", "thermal"], memoryLimit: { value: 1024, unit: "MB" } },
    });
    expect(report.version).toBe(1);
    expect(report.matches.map(match => match.manifest.id)).toEqual(["measured", "estimated", "legacy"]);
    expect(report.missingCostData.map(item => item.manifest.id)).toEqual(["missing"]);
    expect(report.excluded.map(item => item.manifest.id)).toEqual(["over", "transient"]);
    expect(report.summary).toEqual({
      manifestCount: 6, matchCount: 3, missingCostDataCount: 1, excludedCount: 2,
      migratedCount: 1, estimatedCostMatches: 2, unknownCostMatches: 0,
    });

    const measured = report.matches[0].manifest;
    expect(measured).toMatchObject({
      id: "measured", sourceSchemaVersion: 2, migrated: false, migrationNotes: [],
      name: "Steady thermal plate", problemType: "steady-thermal", assumptions: ["steady", "thermal"],
      applications: ["KratosThermalApplication"], author: "Alice", license: "MIT",
      runtime: { value: 60, unit: "s", seconds: 60, source: "measured" },
      memory: { value: 512, unit: "MB", megabytes: 512, source: "measured" },
      referenceQuantities: [{ name: "maxTemperature", value: 350, unit: "K" }],
      readmePreview: { text: "# Steady thermal plate\nShort readme.", truncated: false, lineCount: 2, charCount: 36 },
      snapshot: { revision: "rev-m", createdAt: "2026-01-01" },
      package: { singleFile: true, digest: "sha-m", path: null },
      costBasis: { memory: "measured", runtime: "measured" },
    });
    expect(report.matches[0].costWarnings).toEqual([]);
    expect(report.matches[0].matchReasons).toEqual([
      'problemType "steady-thermal" matches.',
      'query token(s) "thermal" all match.',
      'assumptions include "steady", "thermal".',
      "memory 512 MB (measured) <= limit 1024 MB.",
    ]);

    const estimated = report.matches[1];
    expect(estimated.manifest).toMatchObject({
      id: "estimated", runtime: { value: 2, unit: "min", seconds: 120, source: "estimated" },
      memory: { value: 1, unit: "GB", megabytes: 1024, source: "estimated" },
      referenceQuantities: [{ name: "heatFlux", value: null, unit: "W" }],
      costBasis: { memory: "estimated", runtime: "estimated" },
    });
    expect(estimated.manifest.readmePreview.truncated).toBe(true);
    expect(estimated.manifest.readmePreview.text).toHaveLength(600);
    expect(estimated.manifest.readmePreview.lineCount).toBe(15);
    expect(estimated.manifest.readmePreview.charCount).toBe(longReadme.length);
    expect(estimated.costWarnings).toEqual(["memory cost is estimated (not measured).", "runtime cost is estimated (not measured)."]);
    expect(estimated.matchReasons).toContain("memory 1024 MB (estimated) <= limit 1024 MB.");

    const legacy = report.matches[2].manifest;
    expect(legacy).toMatchObject({
      id: "legacy", sourceSchemaVersion: 1, migrated: true,
      name: "Legacy thermal", problemType: "steady-thermal", assumptions: ["steady", "thermal"],
      applications: ["KratosThermalApplication"], author: "Carol", license: "MIT",
      runtime: { value: 30, unit: "s", seconds: 30, source: "measured" },
      memory: { value: 256, unit: "MB", megabytes: 256, source: "estimated" },
      snapshot: { revision: "rev-1", createdAt: "2025-12-12" },
      package: { singleFile: true, digest: "sha-legacy", path: null },
      costBasis: { memory: "estimated", runtime: "measured" },
    });
    expect(legacy.migrationNotes[0]).toMatch(/Migrated schema 1 fields: problem_type -> problemType/);
    expect(legacy.migrationNotes.join(" ")).toContain("Preserved single-file package metadata: singleFile=true, digest=sha-legacy.");
    expect(legacy.migrationNotes.join(" ")).toContain('Preserved older snapshot revision="rev-1", createdAt="2025-12-12".');
    expect(report.migration).toMatchObject({ migratedCount: 1, legacyIds: ["legacy"] });

    expect(report.missingCostData[0]).toMatchObject({
      manifest: { id: "missing" }, missingFields: ["memory"], reasons: ["memory cost data is missing."],
    });
    expect(report.missingCostData[0].matchReasons).toEqual([
      'problemType "steady-thermal" matches.',
      'query token(s) "thermal" all match.',
      'assumptions include "steady", "thermal".',
    ]);
    expect(report.excluded[0]).toMatchObject({
      manifest: { id: "over" }, reasons: ["memory 2048 MB (measured) exceeds limit 1024 MB."],
    });
    expect(report.excluded[1]).toMatchObject({
      manifest: { id: "transient" },
      reasons: [
        'problemType "steady-thermal" does not match "transient-thermal".',
        'missing assumption(s): "steady", "thermal".',
      ],
    });

    expect(report.findings).toContain("Manifest search: 6 manifest(s), 3 match(es), 1 missing cost data, 2 excluded.");
    expect(report.findings).toContain('Manifest "missing" (Steady thermal missing cost) matches metadata but is listed separately for missing cost data: memory cost data is missing.');
    expect(report.findings.some(finding => finding.startsWith('Manifest "legacy": Migrated schema 1 fields: problem_type -> problemType'))).toBe(true);
    expect(report.findings).toContain("Legacy migration: 1 schema-1 manifest(s) migrated with single-file package metadata and older snapshot revisions preserved.");
    expect(report.findings).toContain("2 matched manifest(s) report estimated cost data; estimates are distinguished from measured costs and are not measurements.");
    expect(report.formula).toMatch(/a required memory\/runtime value that is absent.*routes metadata-matching manifests to missingCostData/);
    expect(report.assumptions.join(" ")).toMatch(/Cost sources are limited to measured, estimated or unknown/);
    expect(report.exclusions.join(" ")).toMatch(/No package extraction, download, verification/);
  });

  it("handles runtime limits, unknown cost sources, metadata-only searches and legacy defaults", () => {
    const legacyUnknown: SimulationManifestInput = {
      schemaVersion: 1, id: "legacy-unknown", name: "Old thermal", problem_type: "steady-thermal",
      governing_assumptions: ["steady", "thermal"], required_applications: ["KratosThermalApplication"], runtime_seconds: 20, memory_mb: 100,
      snapshot_revision: "rev-old", single_file: false,
    };
    const runtimeReport = searchSimulationManifests({
      manifests: [...manifests, legacyUnknown],
      search: { problemType: "steady-thermal", assumptions: ["thermal"], runtimeLimit: { value: 90, unit: "s" } },
    });
    expect(runtimeReport.matches.map(match => match.manifest.id)).toEqual(["measured", "legacy", "legacy-unknown"]);
    expect(runtimeReport.missingCostData.map(item => item.manifest.id)).toEqual(["missing"]);
    expect(runtimeReport.missingCostData[0]).toMatchObject({
      missingFields: ["runtime"], reasons: ["runtime cost data is missing."],
    });
    expect(runtimeReport.excluded.map(item => item.manifest.id)).toEqual(["estimated", "over", "transient"]);
    expect(runtimeReport.excluded[0].reasons).toEqual(["runtime 120 s (estimated) exceeds limit 90 s."]);
    expect(runtimeReport.summary.unknownCostMatches).toBe(1);
    expect(runtimeReport.matches.find(match => match.manifest.id === "legacy-unknown")?.costWarnings).toEqual([
      "memory cost source is unknown (not measured).", "runtime cost source is unknown (not measured).",
    ]);
    expect(runtimeReport.matches.find(match => match.manifest.id === "legacy-unknown")?.manifest).toMatchObject({
      runtime: { value: 20, unit: "s", seconds: 20, source: "unknown" },
      memory: { value: 100, unit: "MB", megabytes: 100, source: "unknown" },
      snapshot: { revision: "rev-old", createdAt: null }, package: { singleFile: false, digest: null, path: null },
    });
    expect(runtimeReport.findings).toContain("1 matched manifest(s) report unknown cost source; treat them as unmeasured.");

    const all = searchSimulationManifests({ manifests: [manifests[0]] });
    expect(all.matches).toHaveLength(1);
    expect(all.matches[0].matchReasons).toEqual([]);
    expect(all.missingCostData).toEqual([]);
    expect(all.excluded).toEqual([]);
    expect(all.summary).toMatchObject({ manifestCount: 1, matchCount: 1, missingCostDataCount: 0, excludedCount: 0, migratedCount: 0 });

    const metadataFilter = searchSimulationManifests({
      manifests, search: { author: "Alice", license: "MIT", applications: ["KratosThermalApplication"], query: "readme", problemType: "steady-thermal" },
    });
    expect(metadataFilter.matches.map(match => match.manifest.id)).toEqual(["measured"]);
    expect(metadataFilter.excluded).toHaveLength(5);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid = { manifests };
    expect(() => searchSimulationManifests(null as never)).toThrow(/must be an object/);
    expect(() => searchSimulationManifests({ manifests: [] })).toThrow(/at least one entry/);
    expect(() => searchSimulationManifests({ manifests: [manifests[0], manifests[0]] })).toThrow(/Duplicate manifest id/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], schemaVersion: 3 }] })).toThrow(/schemaVersion must be 1 or 2/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], schemaVersion: 1 }] })).toThrow(/problem_type/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], name: "" }] })).toThrow(/name/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], problemType: "" }] })).toThrow(/problemType/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], assumptions: {} as never }] })).toThrow(/assumptions must be an array/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], assumptions: [""] }] })).toThrow(/assumptions\[0\]/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], applications: "Kratos" as never }] })).toThrow(/applications must be an array/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], author: "" }] })).toThrow(/author/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], license: "" }] })).toThrow(/license/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], runtime: null as never }] })).toThrow(/runtime must be an object/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], runtime: { value: -1, unit: "s" } }] })).toThrow(/runtime.value/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], runtime: { value: 1, unit: "d" as never } }] })).toThrow(/runtime.unit/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], runtime: { value: 1, unit: "s", source: "guess" as never } }] })).toThrow(/runtime.source/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], memory: null as never }] })).toThrow(/memory must be an object/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], memory: { value: -1, unit: "MB" } }] })).toThrow(/memory.value/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], memory: { value: 1, unit: "TB" as never } }] })).toThrow(/memory.unit/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], referenceQuantities: {} as never }] })).toThrow(/referenceQuantities must be an array/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], referenceQuantities: [{ name: "", value: 1 }] }] })).toThrow(/name/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], referenceQuantities: [{ name: "x", value: Number.NaN }] }] })).toThrow(/finite number or null/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], referenceQuantities: [{ name: "x", value: 1, unit: "" }] }] })).toThrow(/unit/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], readme: 5 as never }] })).toThrow(/readme must be a string/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], snapshot: null as never }] })).toThrow(/snapshot must be an object/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], snapshot: { revision: "" } }] })).toThrow(/snapshot.revision/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], package: null as never }] })).toThrow(/package must be an object/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], package: { singleFile: "yes" as never } }] })).toThrow(/singleFile must be a boolean/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[0], package: { digest: "" } }] })).toThrow(/package.digest/);
    expect(() => searchSimulationManifests({ manifests, search: null as never })).toThrow(/search must be an object/);
    expect(() => searchSimulationManifests({ manifests, search: { query: "" } })).toThrow(/search.query/);
    expect(() => searchSimulationManifests({ manifests, search: { problemType: "" } })).toThrow(/search.problemType/);
    expect(() => searchSimulationManifests({ manifests, search: { assumptions: {} as never } })).toThrow(/search.assumptions/);
    expect(() => searchSimulationManifests({ manifests, search: { applications: [""] } })).toThrow(/search.applications\[0\]/);
    expect(() => searchSimulationManifests({ manifests, search: { author: "" } })).toThrow(/search.author/);
    expect(() => searchSimulationManifests({ manifests, search: { license: "" } })).toThrow(/search.license/);
    expect(() => searchSimulationManifests({ manifests, search: { memoryLimit: null as never } })).toThrow(/memoryLimit must be an object/);
    expect(() => searchSimulationManifests({ manifests, search: { memoryLimit: { value: -1 } } })).toThrow(/memoryLimit.value/);
    expect(() => searchSimulationManifests({ manifests, search: { memoryLimit: { value: 1, unit: "TB" as never } } })).toThrow(/memoryLimit.unit/);
    expect(() => searchSimulationManifests({ manifests, search: { runtimeLimit: null as never } })).toThrow(/runtimeLimit must be an object/);
    expect(() => searchSimulationManifests({ manifests, search: { runtimeLimit: { value: 1, unit: "d" as never } } })).toThrow(/runtimeLimit.unit/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[2], runtime_seconds: -1 }] })).toThrow(/runtime_seconds/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[2], memory_mb: -1 }] })).toThrow(/memory_mb/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[2], single_file: "yes" as never }] })).toThrow(/single_file must be a boolean/);
    expect(() => searchSimulationManifests({ manifests: [{ ...manifests[2], readme_preview: 5 as never }] })).toThrow(/readme_preview must be a string/);

    const tool = manifestSearchTool();
    expect(tool.name).toBe("app__search_simulation_manifests");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { matches: unknown[] };
    expect(output.matches).toHaveLength(6);
  });
});
