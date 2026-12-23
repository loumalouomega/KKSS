/**
 * Would the pre-solve check notice a broken case? Plant one known mistake at a
 * time in a copy of the case settings and see whether a new finding appears.
 *
 * Pure: the study and its files are never edited. A mistake that leaves the
 * case unchanged is reported as not planted, never as caught. The run review
 * is not scored: it needs a finished solve of each broken copy.
 */
import { runPreflight, type PreflightInput } from "./preflight";

export interface PlantedMistake {
  id: string;
  description: string;
  outcome: "caught" | "missed" | "not-planted";
  /** New findings the planted mistake caused. */
  findings: string[];
}
export interface MistakeReport {
  version: 1;
  mistakes: PlantedMistake[];
  caught: number;
  planted: number;
  /** Findings the unchanged case already had; they never count as catching anything. */
  baseline: string[];
  incomplete: string[];
  note: string;
}

type Settings = Record<string, unknown>;
const record = (v: unknown): v is Settings => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (settings: Settings, key: string): Settings[] => Array.isArray(settings[key]) ? (settings[key] as unknown[]).filter(record) : [];

const dropAssignments = (conditionId: (id: string) => boolean) => (settings: Settings): void => {
  if (rows(settings, "assignments").length) settings.assignments = rows(settings, "assignments").filter(a => !conditionId(String(a.conditionId)));
};
const scaleMaterial = (key: string, factor: number) => (settings: Settings): void => {
  for (const material of rows(settings, "materials")) {
    const values = material.values;
    if (record(values) && typeof values[key] === "number") values[key] = (values[key] as number) * factor;
  }
};

const MISTAKES: { id: string; description: string; plant: (settings: Settings) => void }[] = [
  { id: "no-support", description: "Every displacement support removed", plant: dropAssignments(id => id === "displacement") },
  { id: "no-material", description: "Every material removed", plant: settings => { if (rows(settings, "materials").length) settings.materials = []; } },
  { id: "young-1000-times-small", description: "Young's modulus 1,000 times too small", plant: scaleMaterial("YOUNG_MODULUS", 1e-3) },
  { id: "young-half-again", description: "Young's modulus 1.5 times too large", plant: scaleMaterial("YOUNG_MODULUS", 1.5) },
  { id: "density-1000-times-large", description: "Density 1,000 times too large", plant: scaleMaterial("DENSITY", 1e3) },
  { id: "no-load", description: "Every pressure, point and body load removed", plant: dropAssignments(id => /load|pressure|force/i.test(id)) },
];

export function plantMistakes(input: PreflightInput): MistakeReport {
  const describe = (f: { check: string; region?: string; key?: string; message: string }) => f.message;
  const identity = (f: { check: string; region?: string; key?: string }) => `${f.check}|${f.region ?? ""}|${f.key ?? ""}`;
  const base = runPreflight(input);
  const known = new Set(base.findings.map(identity));
  const mistakes = MISTAKES.map(({ id, description, plant }): PlantedMistake => {
    const settings = structuredClone(input.caseSettings) as Settings;
    if (record(settings)) plant(settings);
    if (!record(settings) || JSON.stringify(settings) === JSON.stringify(input.caseSettings)) return { id, description, outcome: "not-planted", findings: [] };
    const found = runPreflight({ ...input, caseSettings: settings }).findings.filter(f => !known.has(identity(f)));
    return { id, description, outcome: found.length ? "caught" : "missed", findings: found.map(describe) };
  });
  return {
    version: 1, mistakes,
    caught: mistakes.filter(m => m.outcome === "caught").length,
    planted: mistakes.filter(m => m.outcome !== "not-planted").length,
    baseline: base.findings.map(describe),
    incomplete: base.incomplete.map(i => i.reason),
    note: "Only the pre-solve check is scored, not the review of a solved run. A missed mistake means this check would let it through.",
  };
}
