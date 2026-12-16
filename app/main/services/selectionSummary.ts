/**
 * The focused viewer's current selection, as the assistant hears about it
 * (roadmap item 32, pure).
 *
 * Both viewers report `selectionChanged` embedder events — cad with counts
 * per entity type, Part names and an id sample; mesh with per-kind counts,
 * SubModelPart names and an id sample. This module normalizes either shape
 * into one bounded summary (counts, names, a capped id sample) and renders
 * the single context-suffix line. Everything entering from a webview is
 * re-validated here: counts are finite non-negative integers, names are
 * bounded strings, the sample is capped — a malformed report degrades to
 * "no selection", never to invented ids.
 */

export interface SelectionSummary {
  counts: Record<string, number>;
  total: number;
  names: string[];
  sample: Array<{ kind: string; id: string }>;
  truncated: boolean;
}

const MAX_COUNT_KINDS = 12;
const MAX_NAMES = 10;
const MAX_NAME_CHARS = 120;
const MAX_SAMPLE = 50;
const MAX_ID_CHARS = 40;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function countMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_COUNT_KINDS) break;
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
      out[key] = Math.floor(value);
    }
  }
  return out;
}

function nameList(...raws: unknown[]): string[] {
  const out: string[] = [];
  for (const raw of raws) {
    if (!Array.isArray(raw)) continue;
    for (const item of raw) {
      if (typeof item !== "string") continue;
      const name = item.trim().slice(0, MAX_NAME_CHARS);
      if (name && !out.includes(name)) out.push(name);
      if (out.length >= MAX_NAMES) return out;
    }
  }
  return out;
}

function sampleList(...raws: unknown[]): Array<{ kind: string; id: string }> {
  const out: Array<{ kind: string; id: string }> = [];
  for (const raw of raws) {
    if (!Array.isArray(raw)) continue;
    for (const item of raw) {
      if (!isRecord(item)) continue;
      const kindRaw = item.kind ?? item.entityType;
      const idRaw = item.id ?? item.entityId;
      if (typeof kindRaw !== "string" || !kindRaw.trim()) continue;
      if (typeof idRaw !== "string" && typeof idRaw !== "number") continue;
      const id = String(idRaw).trim().slice(0, MAX_ID_CHARS);
      if (!id) continue;
      out.push({ kind: kindRaw.trim().slice(0, 40), id });
      if (out.length >= MAX_SAMPLE) return out;
    }
  }
  return out;
}

/** Normalize a viewer `selectionChanged` report; undefined when it carries
 *  no selection (an empty report is the viewer saying "nothing selected"). */
export function sanitizeSelection(raw: unknown): SelectionSummary | undefined {
  if (!isRecord(raw)) return undefined;
  const counts = countMap(raw.counts ?? raw.kinds);
  const totalFromCounts = Object.values(counts).reduce((a, b) => a + b, 0);
  const totalRaw = raw.totalCount;
  const total = typeof totalRaw === "number" && Number.isFinite(totalRaw) && totalRaw >= 0
    ? Math.floor(totalRaw) : totalFromCounts;
  if (total === 0 && totalFromCounts === 0) return undefined;
  const names = nameList(raw.parts, raw.subModelParts, raw.names);
  const sample = sampleList(raw.sample, raw.sampleIds);
  return {
    counts, total, names, sample,
    truncated: raw.truncated === true || total > sample.length,
  };
}

/** The context-suffix line; `mode` names the viewer the selection is in. */
export function formatSelectionLine(selection: SelectionSummary, mode: "cad" | "mesh"): string {
  const viewer = mode === "cad" ? "CAD/pre-processing" : "mesh/post-processing";
  const countText = Object.entries(selection.counts)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${n} ${kind}`)
    .join(", ");
  const parts = [
    `Selection in the focused ${viewer} view: ${countText || `${selection.total} item(s)`}`,
    selection.names.length ? `${mode === "cad" ? "Parts" : "SubModelParts"}: ${selection.names.join(", ")}` : undefined,
    selection.sample.length
      ? `sample ids: ${selection.sample.map(s => `${s.kind}:${s.id}`).join(", ")}${selection.truncated ? ` (+${Math.max(0, selection.total - selection.sample.length)} more)` : ""}`
      : undefined,
  ].filter((p): p is string => !!p);
  return parts.join("; ");
}
