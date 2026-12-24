/** The sweep table's text, turned into what the preview tools take. */
import { expandSampledSweep, expandSweep, type SweepSampling } from "../../main/services/workflows/sweepExpansion";
import { t } from "../../shared/i18n";

export interface SweepRow { name: string; values: string }

const value = (text: string): unknown => text === "true" ? true : text === "false" ? false : Number.isFinite(Number(text)) ? Number(text) : text;

export function sweepRows(raw: string, most: number): { name: string; values: unknown[] }[] {
  const rows = (JSON.parse(raw) as SweepRow[]).filter(r => r.name.trim() || r.values.trim());
  if (!rows.length || rows.length > most) throw new Error(t("Sweep 1–{0} parameters.", { 0: most }));
  return rows.map(row => {
    const values = row.values.split(",").map(v => v.trim()).filter(Boolean).map(value);
    if (!row.name.trim() || !values.length || values.length > 50) throw new Error(t("Each row needs a name and 1–50 values separated by commas."));
    return { name: row.name.trim(), values };
  });
}

export function sweepBounds(raw: string): { path: string; min: number; max: number }[] {
  return sweepRows(raw, 10).map(({ name, values }) => {
    const [min, max] = values;
    if (values.length !== 2 || typeof min !== "number" || typeof max !== "number" || min >= max) throw new Error(t("For sampling, give each row two numbers: the lowest and the highest."));
    return { path: name, min, max };
  });
}

/** The rows the table would plan right now, or why it cannot yet. Uses the planner's own expansion. */
export function sweepPreview(raw: string, how: { mode: "grid" | "paired"; sampling?: SweepSampling; count: number; seed: number }): string {
  try {
    const result = how.sampling
      ? expandSampledSweep(sweepBounds(raw).map(({ path, min, max }) => ({ name: path, min, max })), how.sampling, how.count, how.seed)
      : expandSweep(sweepRows(raw, 4) as Parameters<typeof expandSweep>[0], how.mode);
    return [t("{0} runs:", { 0: result.count }), ...result.rows.map((row, i) => `${i + 1}. ${row.label}`)].join("\n");
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Dotted paths of the single values in a study's case settings, for suggestions. */
export function settingPaths(settings: unknown, prefix = "", depth = 0): string[] {
  if (!settings || typeof settings !== "object" || depth > 4) return [];
  return Object.entries(settings).flatMap(([key, v]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof v === "number" || typeof v === "string" || typeof v === "boolean" ? (prefix ? [path] : []) : settingPaths(v, path, depth + 1);
  });
}

/** Settings a stepped solve can move: non-zero numbers. Young's modulus comes first. */
export function steppablePaths(settings: unknown): string[] {
  const at = (path: string) => path.split(".").reduce<unknown>((v, key) => (v as Record<string, unknown> | undefined)?.[key], settings);
  return settingPaths(settings)
    .filter(path => { const v = at(path); return typeof v === "number" && v !== 0; })
    .sort((a, b) => Number(!a.endsWith("YOUNG_MODULUS")) - Number(!b.endsWith("YOUNG_MODULUS")));
}
