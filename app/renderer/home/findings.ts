/**
 * Pure model of the run-review findings list on Home: which rows get a Show
 * action, and which `study_open` stage it opens. The main process stamps
 * `target` on a finding; the renderer re-checks it because the value crosses
 * an IPC boundary, and offers nothing it cannot map.
 */
import type { ReviewField } from "../../main/services/workflows/sampleOpen";
import { IN_FILE_TIMELINE_EXTENSIONS, meshExtname } from "../../../mesh-host/src/parser/meshFormats";
import { parseFixTarget, type FixTarget } from "../../main/services/workflows/checklist";

export type ShowStage = "mesh" | "case" | "results";

export interface FindingRow {
  severity: "error" | "warning" | "unavailable";
  message: string;
  stage?: ShowStage;
  fix?: FixTarget;
}

const STAGES: readonly string[] = ["mesh", "case", "results"];
const SEVERITIES: readonly string[] = ["error", "warning", "unavailable"];

/** Rows for `review.evidence.findings`; malformed entries are dropped, never guessed. */
export function findingRows(value: unknown): FindingRow[] | undefined {
  const findings = (value as { evidence?: { findings?: unknown } } | null | undefined)?.evidence?.findings;
  if (!Array.isArray(findings)) return undefined;
  const rows: FindingRow[] = [];
  for (const f of findings) {
    if (!f || typeof f !== "object") continue;
    const { severity, message, target, fix } = f as Record<string, unknown>;
    if (typeof message !== "string" || typeof severity !== "string" || !SEVERITIES.includes(severity)) continue;
    const parsedFix = parseFixTarget(fix);
    rows.push({
      severity: severity as FindingRow["severity"],
      message,
      ...(typeof target === "string" && STAGES.includes(target) ? { stage: target as ShowStage } : {}),
      ...(parsedFix ? { fix: parsedFix } : {}),
    });
  }
  return rows;
}

/** The `study_open` arguments for a row's Show action; `results` also names the run. */
export function showArgs(row: FindingRow, studyId: string | undefined, runId: string | undefined): Record<string, unknown> | undefined {
  if (!row.stage || !studyId) return undefined;
  return { studyId, stage: row.stage, ...(row.stage === "results" && runId ? { runId } : {}) };
}

export type VerdictStatus = "pass" | "marginal" | "fail" | "not-assessed";

export interface VerdictRow {
  label: string;
  status: VerdictStatus;
  history?: SampleHistory;
  detail: string;
  /** Set when the fact quantity exists to Show on the model. */
  stage?: "results";
}

const VERDICT_STATUSES: readonly string[] = ["pass", "marginal", "fail", "not-assessed"];

/** Rows for `review.verdicts`; malformed entries are dropped, never guessed. */
export function verdictRows(value: unknown): VerdictRow[] | undefined {
  const verdicts = (value as { verdicts?: unknown } | null | undefined)?.verdicts;
  if (!Array.isArray(verdicts)) return undefined;
  const rows: VerdictRow[] = [];
  const review = value as { studyId?: unknown; run?: { id?: unknown }; evidence?: { quantities?: unknown } };
  const quantities = review.evidence?.quantities;
  for (const v of verdicts) {
    if (!v || typeof v !== "object") continue;
    const { label, status, detail, target } = v as Record<string, unknown>;
    if (typeof label !== "string" || typeof detail !== "string" || typeof status !== "string" || !VERDICT_STATUSES.includes(status)) continue;
    rows.push({
      label, detail,
      history: readHistory(v as Record<string, unknown>, quantities, review.studyId, review.run?.id),
      status: status as VerdictStatus,
      ...(target === "results" ? { stage: "results" as const } : {}),
    });
  }
  return rows;
}

export interface SampleHistory {
  source?: { studyId: string; runId: string; path: string; revision: string; contour: ReviewField };
  points: { time: number; value: number }[];
  firstViolation?: number;
  worst: number;
  limit: number;
  unit: string;
  kind: "min" | "max";
}

function readHistory(v: Record<string, unknown>, quantities: unknown, studyId: unknown, runId: unknown): SampleHistory | undefined {
  const { kind, limit, unit } = v;
  const h = v.history as { indices?: unknown; worst?: unknown; firstViolation?: unknown } | undefined;
  if (!Array.isArray(quantities) || !Array.isArray(h?.indices) || h.indices.length < 2 ||
      (kind !== "min" && kind !== "max") || typeof unit !== "string" ||
      typeof limit !== "number" || !Number.isFinite(limit)) return;
  const points: SampleHistory["points"] = [];
  for (const index of h.indices) {
    if (!Number.isSafeInteger(index) || index < 0) return;
    const q = quantities[index];
    if (!q || q.unit !== unit || !Number.isFinite(q.time) || !Number.isFinite(q.value) ||
        (points.length && q.time <= points[points.length - 1].time)) return;
    points.push({ time: q.time, value: q.value });
  }
  const position = (i: unknown): i is number => typeof i === "number" && Number.isInteger(i) && i >= 0 && i < points.length;
  if (!position(h.worst) || (h.firstViolation !== undefined && !position(h.firstViolation))) return;
  const { source: ref, field, kind: location, component } = quantities[h.indices[0]];
  const source = typeof studyId === "string" && typeof runId === "string" &&
    typeof ref?.path === "string" && IN_FILE_TIMELINE_EXTENSIONS.includes(meshExtname(ref.path)) &&
    typeof ref.revision === "string" && typeof field === "string" &&
    ["Nodal", "Elemental", "Conditional"].includes(location) && ["scalar", "magnitude", "x", "y", "z"].includes(component) &&
    h.indices.every(i => quantities[i].runId === runId && quantities[i].source?.path === ref.path &&
      quantities[i].source.revision === ref.revision && quantities[i].field === field &&
      quantities[i].kind === location && quantities[i].component === component)
    ? { studyId, runId, path: ref.path, revision: ref.revision, contour: { field, kind: location, component } } : undefined;
  return { source, points, limit, unit, kind, worst: h.worst, firstViolation: h.firstViolation };
}
