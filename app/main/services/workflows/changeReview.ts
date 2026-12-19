/**
 * Engineering change review between two saved study revisions (pure,
 * Electron-free).
 *
 * Compares case settings, material values, geometry and mesh digests, region
 * counts, explicit supports and reference quantities with deep JSON paths.
 * Inputs (settings/materials/digests/regions/supports) and outputs (reference
 * quantities) stay separate in the report and the draft review; when the
 * solver revision differs the attribution says plainly that output changes are
 * not attributable to input changes alone. Support changes are highlighted even
 * when both recorded solves succeeded, missing quantity values stay null
 * (never zero) and unit mismatches withhold deltas. Comments are linked to the
 * changed parameter paths or run records they target. The result includes a
 * Markdown draft review; nothing is written or executed.
 */
import type { AppTool } from "../chat/appTools";
import type { Json } from "./contracts";

export type ChangeClassification = "input" | "output" | "context";
export type ChangeCategory =
  | "case-setting" | "material" | "geometry-digest" | "mesh-digest"
  | "region-count" | "support" | "solver-revision" | "quantity";

export interface RevisionQuantityInput {
  field: string;
  component: string;
  kind?: string;
  region?: string;
  time?: number;
  reduction?: string;
  value: number | null;
  unit?: string;
  runId?: string;
}

export interface RevisionBundleInput {
  id: string;
  studyId?: string;
  studyName?: string;
  savedAt?: number;
  settings: Record<string, Json>;
  materials?: Json;
  geometryDigest?: string;
  meshDigest?: string;
  regionCounts?: Record<string, number>;
  quantities?: RevisionQuantityInput[];
  solverRevision?: string;
  supports?: Json;
  runState?: string;
  runId?: string;
}

export type CommentTarget = { kind: "parameter"; path: string } | { kind: "run"; runId: string };

export interface ChangeCommentInput {
  id?: string;
  author?: string;
  text: string;
  target: CommentTarget;
}

export interface EngineeringChangeReviewOptions {
  before: RevisionBundleInput;
  after: RevisionBundleInput;
  comments?: ChangeCommentInput[];
}

export interface NormalizedQuantityDefinition {
  field: string;
  component: string;
  kind?: string;
  region?: string;
  time?: number;
  reduction?: string;
}

export interface ChangeEntry {
  category: ChangeCategory;
  path: string;
  before: Json | null;
  after: Json | null;
  beforePresent: boolean;
  afterPresent: boolean;
  classification: ChangeClassification;
  supportRelated: boolean;
}

export interface QuantityChange {
  definition: NormalizedQuantityDefinition;
  path: string;
  before: { present: boolean; value: number | null; unit?: string; runId?: string };
  after: { present: boolean; value: number | null; unit?: string; runId?: string };
  valueDelta: number | null;
  relativeChangePercent: number | null;
  reason?: string;
}

export interface CommentRunMatch {
  revision: "before" | "after";
  runId: string;
  state?: string;
  quantityPaths: string[];
}

export interface CommentLink {
  id?: string;
  author?: string;
  text: string;
  target: CommentTarget;
  linked: boolean;
  matchedChanges: ChangeEntry[];
  matchedRuns: CommentRunMatch[];
  note?: string;
  reason?: string;
}

export interface Attribution {
  solverRevisionChanged: boolean;
  inputsChanged: boolean;
  outputsChanged: boolean;
  classification: "no-changes" | "inputs-changed" | "outputs-changed-without-input-change" | "solver-revision-changed";
  note: string;
}

export interface EngineeringChangeReview {
  version: 1;
  revisions: {
    before: { id: string; studyId?: string; studyName?: string; savedAt?: number; runId?: string; runState?: string };
    after: { id: string; studyId?: string; studyName?: string; savedAt?: number; runId?: string; runState?: string };
  };
  digests: {
    geometry: { before: string | null; after: string | null; changed: boolean };
    mesh: { before: string | null; after: string | null; changed: boolean };
  };
  solverRevision: { before: string | null; after: string | null; changed: boolean };
  solveStates: {
    before: { runId?: string; state?: string };
    after: { runId?: string; state?: string };
  };
  changes: ChangeEntry[];
  inputs: ChangeEntry[];
  outputs: ChangeEntry[];
  context: ChangeEntry[];
  supportChanges: ChangeEntry[];
  quantityChanges: QuantityChange[];
  comments: CommentLink[];
  attribution: Attribution;
  summary: {
    inputChangeCount: number;
    outputChangeCount: number;
    supportChangeCount: number;
    quantityChangeCount: number;
    commentCount: number;
    linkedCommentCount: number;
  };
  draftReview: string;
  findings: string[];
  assumptions: string[];
  exclusions: string[];
}

interface ParsedBundle {
  id: string;
  studyId?: string;
  studyName?: string;
  savedAt?: number;
  settings: Json;
  materials?: Json;
  geometryDigest?: string;
  meshDigest?: string;
  regionCounts?: Record<string, number>;
  quantities: Array<RevisionQuantityInput & { normalized: NormalizedQuantityDefinition; key: string; path: string }>;
  solverRevision?: string;
  supports?: Json;
  runState?: string;
  runId?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonValue(value: unknown, name: string, depth = 0): Json {
  if (depth > 80) throw new Error(`${name} is nested too deeply.`);
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${name} contains a non-finite number.`);
    return value;
  }
  if (Array.isArray(value)) return value.map((item, index) => parseJsonValue(item, `${name}[${index}]`, depth + 1));
  if (isPlainObject(value)) {
    const out: Record<string, Json> = {};
    for (const [key, item] of Object.entries(value)) out[key] = parseJsonValue(item, `${name}.${key}`, depth + 1);
    return out;
  }
  throw new Error(`${name} must contain only JSON values.`);
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonEmpty = (value: unknown, name: string, max = 500): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${name} is limited to ${max} characters.`);
  return text;
};
const round = (value: number): number => Number(value.toPrecision(12));

function definitionKey(definition: NormalizedQuantityDefinition): string {
  return JSON.stringify([
    definition.field, definition.kind ?? null, definition.component,
    definition.region ?? null, definition.time ?? null, definition.reduction ?? null,
  ]);
}

function quantityPath(definition: NormalizedQuantityDefinition): string {
  return [
    "quantity", definition.field, definition.component,
    definition.region ? definition.region : "global",
    definition.reduction ? definition.reduction : "default",
    definition.time !== undefined ? `t${definition.time}` : "latest",
  ].join(".");
}

function parseQuantity(raw: unknown, bundleName: string, index: number): RevisionQuantityInput & { normalized: NormalizedQuantityDefinition; key: string; path: string } {
  if (!isPlainObject(raw)) throw new Error(`${bundleName}.quantities[${index}] must be an object.`);
  const row = raw as Record<string, unknown>;
  const field = nonEmpty(row.field, `${bundleName}.quantities[${index}].field`, 160);
  const component = nonEmpty(row.component, `${bundleName}.quantities[${index}].component`, 120);
  const kind = row.kind === undefined ? undefined : nonEmpty(row.kind, `${bundleName}.quantities[${index}].kind`, 80);
  const region = row.region === undefined ? undefined : nonEmpty(row.region, `${bundleName}.quantities[${index}].region`, 200);
  const reduction = row.reduction === undefined ? undefined : nonEmpty(row.reduction, `${bundleName}.quantities[${index}].reduction`, 120);
  let time: number | undefined;
  if (row.time !== undefined) {
    if (!finite(row.time)) throw new Error(`${bundleName}.quantities[${index}].time must be a finite number when given.`);
    time = row.time;
  }
  if (row.value !== null && !finite(row.value)) throw new Error(`${bundleName}.quantities[${index}].value must be a finite number or null.`);
  const unit = row.unit === undefined ? undefined : nonEmpty(row.unit, `${bundleName}.quantities[${index}].unit`, 60);
  const runId = row.runId === undefined ? undefined : nonEmpty(row.runId, `${bundleName}.quantities[${index}].runId`, 160);
  const normalized: NormalizedQuantityDefinition = {
    field, component,
    ...(kind ? { kind } : {}), ...(region ? { region } : {}),
    ...(time !== undefined ? { time } : {}), ...(reduction ? { reduction } : {}),
  };
  return {
    ...normalized, value: row.value as number | null,
    ...(unit ? { unit } : {}), ...(runId ? { runId } : {}),
    normalized, key: definitionKey(normalized), path: quantityPath(normalized),
  };
}

function parseBundle(raw: unknown, name: "before" | "after"): ParsedBundle {
  if (!isPlainObject(raw)) throw new Error(`${name} must be a revision bundle object.`);
  const row = raw as Record<string, unknown>;
  const id = nonEmpty(row.id, `${name}.id`, 160);
  const studyId = row.studyId === undefined ? undefined : nonEmpty(row.studyId, `${name}.studyId`, 160);
  const studyName = row.studyName === undefined ? undefined : nonEmpty(row.studyName, `${name}.studyName`, 240);
  if (row.savedAt !== undefined && !finite(row.savedAt)) throw new Error(`${name}.savedAt must be a finite number when given.`);
  if (!isPlainObject(row.settings)) throw new Error(`${name}.settings must be a JSON object.`);
  const settings = parseJsonValue(row.settings, `${name}.settings`);
  let materials: Json | undefined;
  if (row.materials !== undefined) materials = parseJsonValue(row.materials, `${name}.materials`);
  let supports: Json | undefined;
  if (row.supports !== undefined) supports = parseJsonValue(row.supports, `${name}.supports`);
  const geometryDigest = row.geometryDigest === undefined ? undefined : nonEmpty(row.geometryDigest, `${name}.geometryDigest`, 200);
  const meshDigest = row.meshDigest === undefined ? undefined : nonEmpty(row.meshDigest, `${name}.meshDigest`, 200);
  let regionCounts: Record<string, number> | undefined;
  if (row.regionCounts !== undefined) {
    if (!isPlainObject(row.regionCounts)) throw new Error(`${name}.regionCounts must be an object of non-negative integer counts.`);
    regionCounts = {};
    for (const [region, count] of Object.entries(row.regionCounts)) {
      if (!region.trim()) throw new Error(`${name}.regionCounts has an empty region key.`);
      if (!finite(count) || !Number.isInteger(count) || count < 0) throw new Error(`${name}.regionCounts.${region} must be a non-negative integer.`);
      if (Object.prototype.hasOwnProperty.call(regionCounts, region)) throw new Error(`${name}.regionCounts repeats region "${region}".`);
      regionCounts[region] = count;
    }
  }
  const quantities: ParsedBundle["quantities"] = [];
  if (row.quantities !== undefined) {
    if (!Array.isArray(row.quantities)) throw new Error(`${name}.quantities must be an array when given.`);
    if (row.quantities.length > 1000) throw new Error(`${name}.quantities is limited to 1000 entries.`);
    const seen = new Set<string>();
    row.quantities.forEach((item, index) => {
      const quantity = parseQuantity(item, name, index);
      if (seen.has(quantity.key)) throw new Error(`${name}.quantities repeats definition ${quantity.normalized.field}/${quantity.normalized.component}.`);
      seen.add(quantity.key);
      quantities.push(quantity);
    });
  }
  const solverRevision = row.solverRevision === undefined ? undefined : nonEmpty(row.solverRevision, `${name}.solverRevision`, 200);
  const runState = row.runState === undefined ? undefined : nonEmpty(row.runState, `${name}.runState`, 60);
  const runId = row.runId === undefined ? undefined : nonEmpty(row.runId, `${name}.runId`, 160);
  return {
    id, ...(studyId ? { studyId } : {}), ...(studyName ? { studyName } : {}),
    ...(row.savedAt !== undefined ? { savedAt: row.savedAt as number } : {}),
    settings, ...(materials !== undefined ? { materials } : {}), ...(supports !== undefined ? { supports } : {}),
    ...(geometryDigest ? { geometryDigest } : {}), ...(meshDigest ? { meshDigest } : {}),
    ...(regionCounts ? { regionCounts } : {}), quantities, ...(solverRevision ? { solverRevision } : {}),
    ...(runState ? { runState } : {}), ...(runId ? { runId } : {}),
  };
}

interface LeafChange { path: string; before: Json | undefined; after: Json | undefined }

function deepEqual(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const aKeys = Object.keys(a), bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every(key => Object.prototype.hasOwnProperty.call(b, key) && deepEqual(a[key], b[key]));
  }
  return false;
}

function joinPath(prefix: string, key: string): string {
  return prefix ? `${prefix}.${key}` : key;
}

function diffJson(before: Json | undefined, after: Json | undefined, prefix: string): LeafChange[] {
  if (deepEqual(before, after)) return [];
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    return keys.flatMap(key =>
      diffJson(
        Object.prototype.hasOwnProperty.call(before, key) ? before[key] : undefined,
        Object.prototype.hasOwnProperty.call(after, key) ? after[key] : undefined,
        joinPath(prefix, key)
      )
    );
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const length = Math.max(before.length, after.length);
    const out: LeafChange[] = [];
    for (let i = 0; i < length; i++) {
      out.push(...diffJson(
        i < before.length ? before[i] : undefined,
        i < after.length ? after[i] : undefined,
        joinPath(prefix, String(i))
      ));
    }
    return out;
  }
  if (isPlainObject(before) && after === undefined) {
    const keys = Object.keys(before).sort();
    if (!keys.length) return [{ path: prefix || "(root)", before, after: undefined }];
    return keys.flatMap(key => diffJson(before[key], undefined, joinPath(prefix, key)));
  }
  if (after !== undefined && isPlainObject(after) && before === undefined) {
    const keys = Object.keys(after).sort();
    if (!keys.length) return [{ path: prefix || "(root)", before: undefined, after }];
    return keys.flatMap(key => diffJson(undefined, after[key], joinPath(prefix, key)));
  }
  if (Array.isArray(before) && after === undefined) {
    if (!before.length) return [{ path: prefix || "(root)", before, after: undefined }];
    return before.flatMap((item, index) => diffJson(item, undefined, joinPath(prefix, String(index))));
  }
  if (after !== undefined && Array.isArray(after) && before === undefined) {
    if (!after.length) return [{ path: prefix || "(root)", before: undefined, after }];
    return after.flatMap((item, index) => diffJson(undefined, item, joinPath(prefix, String(index))));
  }
  return [{ path: prefix || "(root)", before, after }];
}

function leafPaths(value: Json | undefined, prefix: string, out: Set<string>): void {
  if (value === undefined) return;
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (!keys.length && prefix) { out.add(prefix); return; }
    for (const key of keys) leafPaths(value[key], joinPath(prefix, key), out);
    return;
  }
  if (Array.isArray(value)) {
    if (!value.length && prefix) { out.add(prefix); return; }
    value.forEach((item, index) => leafPaths(item, joinPath(prefix, String(index)), out));
    return;
  }
  if (prefix) out.add(prefix);
}

function supportRelatedPath(path: string): boolean {
  return path.split(".").some(segment => /support|constraint|restraint|clamp|roller|fixed/i.test(segment));
}

function toEntry(category: ChangeCategory, path: string, change: LeafChange, classification: ChangeClassification, supportRelated = false): ChangeEntry {
  return {
    category, path,
    before: change.before === undefined ? null : change.before,
    after: change.after === undefined ? null : change.after,
    beforePresent: change.before !== undefined,
    afterPresent: change.after !== undefined,
    classification,
    supportRelated,
  };
}

function quantityState(quantity: ParsedBundle["quantities"][number] | undefined): QuantityChange["before"] {
  if (!quantity) return { present: false, value: null };
  return {
    present: true, value: quantity.value,
    ...(quantity.unit ? { unit: quantity.unit } : {}),
    ...(quantity.runId ? { runId: quantity.runId } : {}),
  };
}

function formatJsonValue(value: Json | null, present: boolean, empty = "(absent)"): string {
  if (!present) return empty;
  let text: string;
  try { text = JSON.stringify(value); } catch { text = String(value); }
  if (text.length > 160) text = `${text.slice(0, 157)}...`;
  return text.replace(/`/g, "\\`");
}

function definitionLabel(definition: NormalizedQuantityDefinition): string {
  return `${definition.kind ? `${definition.kind} ` : ""}${definition.field}/${definition.component}${definition.region ? ` @ ${definition.region}` : ""}${definition.time !== undefined ? ` t=${definition.time}` : ""}${definition.reduction ? ` (${definition.reduction})` : ""}`;
}

function renderDraft(review: Omit<EngineeringChangeReview, "draftReview">): string {
  const lines: string[] = [];
  const beforeLabel = review.revisions.before.studyName ? `${review.revisions.before.studyName} (${review.revisions.before.id})` : review.revisions.before.id;
  const afterLabel = review.revisions.after.studyName ? `${review.revisions.after.studyName} (${review.revisions.after.id})` : review.revisions.after.id;
  lines.push(`# Engineering change review: ${beforeLabel} → ${afterLabel}`, "");
  lines.push(`- Solver revision: ${review.solverRevision.before ?? "(absent)"} → ${review.solverRevision.after ?? "(absent)"} (${review.solverRevision.changed ? "changed" : "unchanged"})`);
  const beforeState = review.solveStates.before.state ?? "(not recorded)";
  const afterState = review.solveStates.after.state ?? "(not recorded)";
  lines.push(`- Solve state: ${beforeState} → ${afterState}`);
  lines.push(`- Geometry digest: ${review.digests.geometry.before ?? "(absent)"} → ${review.digests.geometry.after ?? "(absent)"} (${review.digests.geometry.changed ? "changed" : "unchanged"})`);
  lines.push(`- Mesh digest: ${review.digests.mesh.before ?? "(absent)"} → ${review.digests.mesh.after ?? "(absent)"} (${review.digests.mesh.changed ? "changed" : "unchanged"})`, "");

  lines.push(`## Changed inputs (${review.inputs.length})`, "");
  if (!review.inputs.length) lines.push("No recorded input changes.");
  else for (const entry of review.inputs) {
    const tags = [entry.category, ...(entry.supportRelated && entry.category !== "support" ? ["support-related"] : [])].join(", ");
    lines.push(`- [${tags}] \`${entry.path}\`: \`${formatJsonValue(entry.before, entry.beforePresent)}\` → \`${formatJsonValue(entry.after, entry.afterPresent)}\``);
  }
  lines.push("", `## Support conditions (${review.supportChanges.length})`, "");
  if (!review.supportChanges.length) lines.push("No recorded support-condition changes.");
  else for (const entry of review.supportChanges) {
    lines.push(`- \`${entry.path}\`: \`${formatJsonValue(entry.before, entry.beforePresent)}\` → \`${formatJsonValue(entry.after, entry.afterPresent)}\``);
  }
  if (review.supportChanges.length && review.solveStates.before.state === "succeeded" && review.solveStates.after.state === "succeeded") {
    lines.push("", "Both solves succeeded, but a support condition changed; solver success does not validate the changed support condition.");
  }
  lines.push("", `## Changed outputs (${review.quantityChanges.filter(change => change.before.present !== change.after.present || change.before.value !== change.after.value || (change.before.unit ?? undefined) !== (change.after.unit ?? undefined)).length})`, "");
  if (!review.quantityChanges.length) lines.push("No reference quantities were supplied for comparison.");
  else for (const change of review.quantityChanges) {
    const delta = change.valueDelta === null ? `n/a${change.reason ? ` (${change.reason})` : ""}` : `${change.valueDelta}${change.relativeChangePercent === null ? "" : ` (${change.relativeChangePercent}%)`}`;
    lines.push(`- ${definitionLabel(change.definition)}: ${formatJsonValue(change.before.value, change.before.present, "(absent)")}${change.before.unit ? ` ${change.before.unit}` : ""} → ${formatJsonValue(change.after.value, change.after.present, "(absent)")}${change.after.unit ? ` ${change.after.unit}` : ""}; delta ${delta}`);
  }
  lines.push("", "## Solver revision and output attribution", "");
  lines.push(`- Classification: ${review.attribution.classification}`);
  lines.push(`- ${review.attribution.note}`, "");
  lines.push(`## Comments (${review.comments.length})`, "");
  if (!review.comments.length) lines.push("No comments were attached.");
  else for (const comment of review.comments) {
    const author = comment.author ? `${comment.author}: ` : "";
    if (comment.linked) {
      const changePaths = [...new Set(comment.matchedChanges.map(entry => entry.path))];
      const runLabels = comment.matchedRuns.map(match => `${match.revision}:${match.runId}${match.state ? ` (${match.state})` : ""}`);
      const links = [...changePaths.map(path => `\`${path}\``), ...runLabels];
      lines.push(`- ${author}${comment.text} — linked to ${links.join(", ") || (comment.note ?? "the compared revisions")}${comment.note && links.length ? ` (${comment.note})` : ""}`);
    } else {
      lines.push(`- ${author}${comment.text} — unlinked${comment.reason ? `: ${comment.reason}` : ""}`);
    }
  }
  lines.push("", "## Findings", "");
  if (!review.findings.length) lines.push("No findings.");
  else for (const finding of review.findings) lines.push(`- ${finding}`);
  return lines.join("\n");
}

export function reviewEngineeringChange(options: EngineeringChangeReviewOptions): EngineeringChangeReview {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Change review arguments must be an object.");
  const before = parseBundle(options.before, "before");
  const after = parseBundle(options.after, "after");
  if (options.comments !== undefined && !Array.isArray(options.comments)) throw new Error("comments must be an array when given.");
  const commentsInput = options.comments ?? [];
  if (commentsInput.length > 500) throw new Error("comments is limited to 500 entries.");
  const parsedComments: ChangeCommentInput[] = commentsInput.map((item, index) => {
    if (!isPlainObject(item)) throw new Error(`comments[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const id = row.id === undefined ? undefined : nonEmpty(row.id, `comments[${index}].id`, 120);
    const author = row.author === undefined ? undefined : nonEmpty(row.author, `comments[${index}].author`, 120);
    const text = nonEmpty(row.text, `comments[${index}].text`, 4000);
    if (!isPlainObject(row.target)) throw new Error(`comments[${index}].target must be an object.`);
    const targetRaw = row.target as Record<string, unknown>;
    let target: CommentTarget;
    if (targetRaw.kind === "parameter") {
      target = { kind: "parameter", path: nonEmpty(targetRaw.path, `comments[${index}].target.path`, 500) };
    } else if (targetRaw.kind === "run") {
      target = { kind: "run", runId: nonEmpty(targetRaw.runId, `comments[${index}].target.runId`, 160) };
    } else throw new Error(`comments[${index}].target.kind must be parameter or run.`);
    return { ...(id ? { id } : {}), ...(author ? { author } : {}), text, target };
  });

  const findings: string[] = [];

  const inputChanges: ChangeEntry[] = [];
  for (const change of diffJson(before.settings, after.settings, "")) {
    inputChanges.push(toEntry("case-setting", change.path, change, "input", supportRelatedPath(change.path)));
  }
  if (before.materials !== undefined || after.materials !== undefined) {
    for (const change of diffJson(before.materials, after.materials, "materials")) {
      inputChanges.push(toEntry("material", change.path, change, "input", supportRelatedPath(change.path)));
    }
  }
  if (before.supports !== undefined || after.supports !== undefined) {
    for (const change of diffJson(before.supports, after.supports, "supports")) {
      inputChanges.push(toEntry("support", change.path, change, "input", true));
    }
  }
  const addDigest = (category: "geometry-digest" | "mesh-digest", path: string, beforeValue: string | undefined, afterValue: string | undefined) => {
    if (beforeValue === afterValue) return;
    inputChanges.push(toEntry(category, path, { path, before: beforeValue ?? undefined, after: afterValue ?? undefined }, "input"));
  };
  addDigest("geometry-digest", "geometryDigest", before.geometryDigest, after.geometryDigest);
  addDigest("mesh-digest", "meshDigest", before.meshDigest, after.meshDigest);
  const regionBefore = before.regionCounts ?? {};
  const regionAfter = after.regionCounts ?? {};
  for (const region of [...new Set([...Object.keys(regionBefore), ...Object.keys(regionAfter)])].sort()) {
    const hadBefore = Object.prototype.hasOwnProperty.call(regionBefore, region);
    const hadAfter = Object.prototype.hasOwnProperty.call(regionAfter, region);
    if (hadBefore && hadAfter && regionBefore[region] === regionAfter[region]) continue;
    inputChanges.push({
      category: "region-count", path: `regionCounts.${region}`,
      before: hadBefore ? regionBefore[region] : null, after: hadAfter ? regionAfter[region] : null,
      beforePresent: hadBefore, afterPresent: hadAfter,
      classification: "input", supportRelated: false,
    });
  }
  inputChanges.sort((a, b) => a.category.localeCompare(b.category) || a.path.localeCompare(b.path));

  const solverChanged = before.solverRevision !== after.solverRevision;
  const contextChanges: ChangeEntry[] = [];
  if (solverChanged) {
    contextChanges.push({
      category: "solver-revision", path: "solverRevision",
      before: before.solverRevision ?? null, after: after.solverRevision ?? null,
      beforePresent: before.solverRevision !== undefined, afterPresent: after.solverRevision !== undefined,
      classification: "context", supportRelated: false,
    });
  }

  const beforeQuantities = new Map(before.quantities.map(quantity => [quantity.key, quantity]));
  const afterQuantities = new Map(after.quantities.map(quantity => [quantity.key, quantity]));
  const allKeys = [...before.quantities.map(quantity => quantity.key), ...[...afterQuantities.keys()].filter(key => !beforeQuantities.has(key))];
  const quantityChanges: QuantityChange[] = [];
  const outputChanges: ChangeEntry[] = [];
  for (const key of allKeys) {
    const beforeQuantity = beforeQuantities.get(key);
    const afterQuantity = afterQuantities.get(key);
    const definition = (beforeQuantity ?? afterQuantity)!.normalized;
    const beforeState = quantityState(beforeQuantity);
    const afterState = quantityState(afterQuantity);
    const beforeUnit = beforeQuantity?.unit;
    const afterUnit = afterQuantity?.unit;
    const unitsCompatible = beforeUnit === afterUnit;
    const valueChanged = beforeState.present !== afterState.present || beforeState.value !== afterState.value || !unitsCompatible;
    if (!valueChanged) continue;
    let valueDelta: number | null = null;
    let relativeChangePercent: number | null = null;
    let reason: string | undefined;
    if (!beforeState.present || !afterState.present) {
      reason = !beforeState.present ? "quantity is missing from the before revision" : "quantity is missing from the after revision";
    } else if (!unitsCompatible) {
      reason = `units differ (${beforeUnit ?? "(none)"} vs ${afterUnit ?? "(none)"}); delta is withheld`;
    } else if (beforeState.value === null || afterState.value === null) {
      reason = "value is missing (null) in at least one revision; missing is not zero";
    } else {
      valueDelta = round(afterState.value - beforeState.value);
      const scale = Math.max(Math.abs(beforeState.value), Math.abs(afterState.value), 1);
      if (Math.abs(beforeState.value) <= 1e-12 * scale) {
        reason = "before value is near zero; relative change is undefined";
      } else {
        relativeChangePercent = round((valueDelta / Math.abs(beforeState.value)) * 100);
      }
    }
    const path = (beforeQuantity ?? afterQuantity)!.path;
    quantityChanges.push({
      definition, path, before: beforeState, after: afterState,
      valueDelta, relativeChangePercent, ...(reason ? { reason } : {}),
    });
    outputChanges.push({
      category: "quantity", path,
      before: beforeQuantity ? beforeQuantity.value : null,
      after: afterQuantity ? afterQuantity.value : null,
      beforePresent: !!beforeQuantity, afterPresent: !!afterQuantity,
      classification: "output", supportRelated: false,
    });
  }
  quantityChanges.sort((a, b) => a.path.localeCompare(b.path));
  outputChanges.sort((a, b) => a.path.localeCompare(b.path));

  const changes = [...inputChanges, ...outputChanges, ...contextChanges];
  const supportChanges = [...inputChanges.filter(entry => entry.category === "support" || entry.supportRelated)];
  const bothSucceeded = before.runState === "succeeded" && after.runState === "succeeded";
  if (supportChanges.length && bothSucceeded) {
    findings.push("Support condition changed between revisions even though both solves succeeded; solver success does not validate the changed support condition.");
  }
  if (!before.quantities.length && !after.quantities.length) {
    findings.push("No reference quantities are recorded in either revision; the output comparison is empty.");
  }

  const inputsChanged = inputChanges.length > 0;
  const outputsChanged = outputChanges.length > 0;
  let attribution: Attribution;
  if (solverChanged) {
    attribution = {
      solverRevisionChanged: true, inputsChanged, outputsChanged, classification: "solver-revision-changed",
      note: inputsChanged && outputsChanged
        ? "Solver revision changed together with inputs and outputs: output changes are separated from input changes and cannot be attributed to the inputs alone; compare the solver effect and input effect separately."
        : outputsChanged
          ? "Solver revision changed together with output changes while recorded inputs stayed the same; output changes are not attributable to inputs."
          : inputsChanged
            ? "Solver revision and inputs changed, but no reference quantity changed; the output comparison stays separate from the input changes."
            : "Solver revision changed without recorded input or output changes.",
    };
    findings.push(`Solver revision changed from ${before.solverRevision ?? "(absent)"} to ${after.solverRevision ?? "(absent)"}; input changes (${inputChanges.length}) and output changes (${outputChanges.length}) are kept separate and output changes cannot be attributed to the input changes alone.`);
  } else if (outputsChanged && !inputsChanged) {
    attribution = {
      solverRevisionChanged: false, inputsChanged, outputsChanged, classification: "outputs-changed-without-input-change",
      note: "Reference quantities changed while recorded inputs and solver revision are unchanged; check unrecorded setup, result or mesh revisions, or nondeterminism.",
    };
    findings.push(attribution.note);
  } else if (inputsChanged && outputsChanged) {
    attribution = {
      solverRevisionChanged: false, inputsChanged, outputsChanged, classification: "inputs-changed",
      note: "Inputs and reference quantities both changed at the same solver revision; output changes are consistent with the recorded input changes, while a controlled rerun remains the evidence.",
    };
  } else if (inputsChanged) {
    attribution = {
      solverRevisionChanged: false, inputsChanged, outputsChanged, classification: "inputs-changed",
      note: "Inputs changed at the same solver revision, but no reference quantity changed (or none were supplied for both revisions).",
    };
  } else {
    attribution = {
      solverRevisionChanged: false, inputsChanged, outputsChanged, classification: "no-changes",
      note: "No recorded settings, materials, digests, region counts, supports, solver revision or reference quantities changed.",
    };
  }

  const pathSets = new Map<string, Set<string>>();
  const buildPathSet = (bundle: ParsedBundle): Set<string> => {
    const set = new Set<string>();
    leafPaths(bundle.settings, "", set);
    leafPaths(bundle.materials, "materials", set);
    leafPaths(bundle.supports, "supports", set);
    return set;
  };
  pathSets.set("before", buildPathSet(before));
  pathSets.set("after", buildPathSet(after));

  const comments: CommentLink[] = parsedComments.map(comment => {
    if (comment.target.kind === "parameter") {
      const targetPath = comment.target.path;
      const matchedChanges = changes.filter(entry =>
        entry.path === targetPath
        || entry.path.startsWith(`${targetPath}.`)
        || targetPath.startsWith(`${entry.path}.`)
      );
      if (matchedChanges.length) {
        return { ...comment, linked: true, matchedChanges, matchedRuns: [] };
      }
      const exists = [...pathSets.values()].some(set =>
        set.has(targetPath) || [...set].some(path => path.startsWith(`${targetPath}.`))
      );
      if (exists) {
        return { ...comment, linked: true, matchedChanges: [], matchedRuns: [], note: "Parameter exists in the compared revisions but did not change." };
      }
      return {
        ...comment, linked: false, matchedChanges: [], matchedRuns: [],
        reason: `No matching changed path or parameter "${targetPath}" was found.`,
      };
    }
    const runId = comment.target.runId;
    const matchedRuns: CommentRunMatch[] = [];
    for (const [revision, bundle] of [["before", before], ["after", after]] as const) {
      const quantityPaths = bundle.quantities.filter(quantity => quantity.runId === runId).map(quantity => quantity.path);
      if (bundle.runId === runId || quantityPaths.length) {
        matchedRuns.push({
          revision, runId,
          ...(bundle.runState ? { state: bundle.runState } : {}),
          quantityPaths: [...new Set(quantityPaths)],
        });
      }
    }
    if (matchedRuns.length) return { ...comment, linked: true, matchedChanges: [], matchedRuns };
    return { ...comment, linked: false, matchedChanges: [], matchedRuns: [], reason: `No run "${runId}" exists in either revision.` };
  });

  const baseReview: Omit<EngineeringChangeReview, "draftReview"> = {
    version: 1,
    revisions: {
      before: {
        id: before.id, ...(before.studyId ? { studyId: before.studyId } : {}),
        ...(before.studyName ? { studyName: before.studyName } : {}),
        ...(before.savedAt !== undefined ? { savedAt: before.savedAt } : {}),
        ...(before.runId ? { runId: before.runId } : {}), ...(before.runState ? { runState: before.runState } : {}),
      },
      after: {
        id: after.id, ...(after.studyId ? { studyId: after.studyId } : {}),
        ...(after.studyName ? { studyName: after.studyName } : {}),
        ...(after.savedAt !== undefined ? { savedAt: after.savedAt } : {}),
        ...(after.runId ? { runId: after.runId } : {}), ...(after.runState ? { runState: after.runState } : {}),
      },
    },
    digests: {
      geometry: { before: before.geometryDigest ?? null, after: after.geometryDigest ?? null, changed: before.geometryDigest !== after.geometryDigest },
      mesh: { before: before.meshDigest ?? null, after: after.meshDigest ?? null, changed: before.meshDigest !== after.meshDigest },
    },
    solverRevision: { before: before.solverRevision ?? null, after: after.solverRevision ?? null, changed: solverChanged },
    solveStates: {
      before: { ...(before.runId ? { runId: before.runId } : {}), ...(before.runState ? { state: before.runState } : {}) },
      after: { ...(after.runId ? { runId: after.runId } : {}), ...(after.runState ? { state: after.runState } : {}) },
    },
    changes, inputs: inputChanges, outputs: outputChanges, context: contextChanges, supportChanges,
    quantityChanges, comments, attribution,
    summary: {
      inputChangeCount: inputChanges.length,
      outputChangeCount: outputChanges.length,
      supportChangeCount: supportChanges.length,
      quantityChangeCount: quantityChanges.length,
      commentCount: comments.length,
      linkedCommentCount: comments.filter(comment => comment.linked).length,
    },
    findings: [...new Set(findings)],
    assumptions: [
      "Revision bundles are explicit snapshots of saved study settings, materials, digests, region counts, supports, reference quantities and run/solver identities; this tool compares only the supplied values.",
      "Settings, materials and supports are diffed as JSON leaf paths (dot paths for keys, numeric indices for arrays); a removed or added value is marked present/absent rather than treated as null.",
      "Reference quantities are matched by field, component, optional kind, region, time and reduction; missing values stay null and never become zero. Deltas are withheld for missing values, mismatched units or a near-zero before value.",
      "Solver revision identity is recorded separately as context; when it differs, changed outputs cannot be attributed to changed inputs alone.",
      "Support changes come from the explicit `supports` value plus case-setting/material leaf paths whose key names contain support, constraint, restraint, clamp, roller or fixed; other boundary changes should be reviewed from settings.",
      "Comments link to changed paths (exact, parent or child path) or to recorded run ids/quantity runIds; an unchanged parameter can be linked with a note, and an unknown target is reported unlinked.",
    ],
    exclusions: [
      "No project, snapshot, store, result file, mesh or solver is read; the caller supplies both revision bundles and comments.",
      "No value is written, applied, restored or solved, and no geometry/mesh digest is recomputed or verified against files.",
      "Output attribution is a statement about what changed in the supplied records, not a causal proof or a validation of either revision; a changed solver revision requires a controlled comparison.",
      "Comments are user-authored text carried into the draft; the tool does not resolve threads, request approvals or modify the compared revisions.",
    ],
  };
  const draftReview = renderDraft(baseReview);
  return { ...baseReview, draftReview };
}

export function changeReviewTool(): AppTool {
  return {
    name: "app__run_change_review",
    description:
      "Read-only engineering change review between two explicit study revision bundles: deep-diffs case settings, materials, supports and region counts, compares geometry/mesh digests, solver revision and optional reference quantities (matched by field, component, kind, region, time and reduction with missing values kept null, units checked and near-zero relative change undefined), links comments to changed parameter paths or run ids, highlights support-condition changes even when both solves succeeded, separates changed inputs from changed outputs and states when a changed solver revision prevents attributing outputs to inputs. Returns structured changes, quantity deltas, comment links, attribution, findings and a Markdown draft review; never reads projects, applies changes or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["before", "after"],
      properties: {
        before: {
          type: "object", additionalProperties: false, required: ["id", "settings"],
          properties: {
            id: { type: "string", minLength: 1 },
            studyId: { type: "string", minLength: 1 },
            studyName: { type: "string", minLength: 1 },
            savedAt: { type: "number" },
            settings: { type: "object", additionalProperties: true },
            materials: { description: "Optional JSON material values (object, array or scalar)." },
            geometryDigest: { type: "string", minLength: 1 },
            meshDigest: { type: "string", minLength: 1 },
            regionCounts: { type: "object", additionalProperties: { type: "integer", minimum: 0 } },
            quantities: {
              type: "array", maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["field", "component", "value"],
                properties: {
                  field: { type: "string", minLength: 1 }, component: { type: "string", minLength: 1 },
                  kind: { type: "string" }, region: { type: "string" }, time: { type: "number" },
                  reduction: { type: "string" }, value: { type: ["number", "null"] },
                  unit: { type: "string" }, runId: { type: "string" },
                },
              },
            },
            solverRevision: { type: "string", minLength: 1 },
            supports: { description: "Optional JSON support/restraint records (array or object)." },
            runState: { type: "string", minLength: 1 },
            runId: { type: "string", minLength: 1 },
          },
        },
        after: {
          type: "object", additionalProperties: false, required: ["id", "settings"],
          properties: {
            id: { type: "string", minLength: 1 },
            studyId: { type: "string", minLength: 1 },
            studyName: { type: "string", minLength: 1 },
            savedAt: { type: "number" },
            settings: { type: "object", additionalProperties: true },
            materials: { description: "Optional JSON material values (object, array or scalar)." },
            geometryDigest: { type: "string", minLength: 1 },
            meshDigest: { type: "string", minLength: 1 },
            regionCounts: { type: "object", additionalProperties: { type: "integer", minimum: 0 } },
            quantities: {
              type: "array", maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["field", "component", "value"],
                properties: {
                  field: { type: "string", minLength: 1 }, component: { type: "string", minLength: 1 },
                  kind: { type: "string" }, region: { type: "string" }, time: { type: "number" },
                  reduction: { type: "string" }, value: { type: ["number", "null"] },
                  unit: { type: "string" }, runId: { type: "string" },
                },
              },
            },
            solverRevision: { type: "string", minLength: 1 },
            supports: { description: "Optional JSON support/restraint records (array or object)." },
            runState: { type: "string", minLength: 1 },
            runId: { type: "string", minLength: 1 },
          },
        },
        comments: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["text", "target"],
            properties: {
              id: { type: "string", minLength: 1 }, author: { type: "string", minLength: 1 },
              text: { type: "string", minLength: 1 },
              target: {
                type: "object", additionalProperties: false, required: ["kind"],
                properties: {
                  kind: { type: "string", enum: ["parameter", "run"] },
                  path: { type: "string", minLength: 1 },
                  runId: { type: "string", minLength: 1 },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => reviewEngineeringChange(args as unknown as EngineeringChangeReviewOptions),
  };
}
