/**
 * Lab notebook and decision-history audit drafting over explicit Markdown-note
 * records (pure, Electron-free; no filesystem writes, no truncation/OCR/network).
 *
 * Records hypotheses, expected outcomes, rejected approaches, rationale, follow-up
 * tasks and decisions; links experiment notes to the decision they changed; drafts
 * dated experiment-note / weekly-review / negative-result Markdown for review while
 * preserving the original observation verbatim; reopens failed runs from their notes
 * and reports recovered original settings or an explicit missing-artifact inventory.
 * Nothing is written or edited.
 */
import type { AppTool } from "../chat/appTools";

export type NotebookEntryKind = "hypothesis" | "experiment" | "decision" | "negative-result" | "weekly-review" | "follow-up";
export type NotebookDecisionStatus = "accepted" | "rejected" | "deferred" | "superseded";
export type NotebookFollowUpStatus = "open" | "done";
export type NotebookExperimentRunStatus = "failed" | "succeeded" | "cancelled" | "unknown";
export type NotebookHypothesisStatus = "open" | "supported" | "rejected" | "inconclusive";
export type NotebookDraftTemplate = "experiment-note" | "weekly-review" | "negative-result";

const ENTRY_KINDS: NotebookEntryKind[] = ["hypothesis", "experiment", "decision", "negative-result", "weekly-review", "follow-up"];
const DECISION_STATUSES: NotebookDecisionStatus[] = ["accepted", "rejected", "deferred", "superseded"];
const FOLLOWUP_STATUSES: NotebookFollowUpStatus[] = ["open", "done"];
const RUN_STATUSES: NotebookExperimentRunStatus[] = ["failed", "succeeded", "cancelled", "unknown"];
const HYPOTHESIS_STATUSES: NotebookHypothesisStatus[] = ["open", "supported", "rejected", "inconclusive"];
const DRAFT_TEMPLATES: NotebookDraftTemplate[] = ["experiment-note", "weekly-review", "negative-result"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const preserveText = (value: unknown, path: string, maxLength = 100000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters (preserved verbatim).`);
  return value;
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function parseDate(value: unknown, path: string): string {
  if (typeof value !== "string" || !DATE_RE.test(value)) throw new Error(`${path} must be a YYYY-MM-DD date.`);
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`${path} must be a real calendar date in YYYY-MM-DD form.`);
  }
  return value;
}
function datesBetween(fromDate: string, toDate: string): number {
  const from = Date.UTC(Number(fromDate.slice(0, 4)), Number(fromDate.slice(5, 7)) - 1, Number(fromDate.slice(8, 10)));
  const to = Date.UTC(Number(toDate.slice(0, 4)), Number(toDate.slice(5, 7)) - 1, Number(toDate.slice(8, 10)));
  return Math.round((to - from) / 86_400_000);
}
function validateJsonValue(value: unknown, path: string, depth = 0): void {
  if (depth > 20) throw new Error(`${path} exceeds maximum JSON nesting depth 20.`);
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${path} must contain only finite JSON numbers.`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => validateJsonValue(item, `${path}[${index}]`, depth + 1));
    return;
  }
  if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === "undefined") throw new Error(`${path}.${key} must not be undefined in JSON settings.`);
      validateJsonValue(item, `${path}.${key}`, depth + 1);
    }
    return;
  }
  throw new Error(`${path} must be a JSON value (null, string, boolean, finite number, array or object).`);
}
function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => jsonEqual(item, b[index]));
  }
  if (isObject(a) && isObject(b)) {
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    if (keysA.length !== keysB.length || keysA.some((key, index) => key !== keysB[index])) return false;
    return keysA.every(key => jsonEqual(a[key], b[key]));
  }
  return false;
}

interface RejectedApproach { approach: string; reason: string; }
interface HypothesisInput { statement: string; expectedOutcome?: string; status?: NotebookHypothesisStatus; }
interface DecisionInput {
  decisionId: string; statement: string; rationale: string; status?: NotebookDecisionStatus; supersedes?: string[];
}
interface FollowUpInput { taskId: string; description: string; owner?: string; dueDate?: string; status?: NotebookFollowUpStatus; }
interface ExperimentResultInput { quantity: string; value: number; unit?: string; }
interface ExperimentArtifactInput { path: string; revision?: string; digest?: string; }
interface ExperimentInput {
  studyId: string; runId?: string; runStatus?: NotebookExperimentRunStatus;
  settings?: Record<string, unknown>;
  result?: ExperimentResultInput;
  artifacts?: ExperimentArtifactInput[];
  decisionId?: string;
}
interface LinksInput { decisionId?: string; relatedEntryIds?: string[]; }
export interface NotebookEntryInput {
  id: string; date: string; kind: NotebookEntryKind; title: string; observation: string;
  hypothesis?: HypothesisInput; expectedOutcome?: string; actualOutcome?: string; approach?: string; rationale?: string;
  rejectedApproaches?: RejectedApproach[];
  decision?: DecisionInput; followUps?: FollowUpInput[]; links?: LinksInput; experiment?: ExperimentInput;
}
export interface NotebookReopenInput {
  noteId: string; checkedOn: string;
  currentSettings?: Record<string, unknown> | null;
  currentArtifacts: Array<{ path: string; present: boolean; revision?: string; digest?: string; note?: string }>;
}
export interface NotebookDraftInput extends Omit<NotebookEntryInput, "kind" | "id" | "title"> {
  id?: string; title?: string; template: NotebookDraftTemplate; study?: ExperimentInput;
}
export interface LabNotebookOptions {
  entries: NotebookEntryInput[];
  draft?: NotebookDraftInput;
  reopens?: NotebookReopenInput[];
  asOfDate?: string;
}

interface ParsedRejected { approach: string; reason: string; }
interface ParsedHypothesis { statement: string; expectedOutcome: string | null; status: NotebookHypothesisStatus; }
interface ParsedDecision { decisionId: string; statement: string; rationale: string; status: NotebookDecisionStatus; supersedes: string[]; }
interface ParsedFollowUp { taskId: string; description: string; owner: string | null; dueDate: string | null; status: NotebookFollowUpStatus; }
interface ParsedExperiment {
  studyId: string; runId: string | null; runStatus: NotebookExperimentRunStatus | null;
  settings: Record<string, unknown> | null; result: { quantity: string; value: number; unit: string | null } | null;
  artifacts: Array<{ path: string; revision: string | null; digest: string | null }>;
  decisionId: string | null;
}
interface ParsedLinks { decisionId: string | null; relatedEntryIds: string[]; }
interface ParsedEntry {
  id: string; date: string; kind: NotebookEntryKind; title: string; observation: string;
  hypothesis: ParsedHypothesis | null; expectedOutcome: string | null; actualOutcome: string | null;
  approach: string | null; rationale: string | null;
  rejectedApproaches: ParsedRejected[]; decision: ParsedDecision | null; followUps: ParsedFollowUp[];
  links: ParsedLinks | null; experiment: ParsedExperiment | null;
}

function parseRejectedList(value: unknown, path: string): ParsedRejected[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100) throw new Error(`${path} must be an array of up to 100 entries.`);
  return value.map((raw, index) => {
    const itemPath = `${path}[${index}]`;
    if (!isObject(raw)) throw new Error(`${itemPath} must be an object.`);
    return { approach: nonEmpty(raw.approach, `${itemPath}.approach`, 500), reason: nonEmpty(raw.reason, `${itemPath}.reason`, 2000) };
  });
}
function parseHypothesis(value: unknown, path: string): ParsedHypothesis {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  const statement = nonEmpty(value.statement, `${path}.statement`, 5000);
  const expectedOutcome = optionalString(value.expectedOutcome, `${path}.expectedOutcome`, 5000);
  const status = value.status === undefined ? "open" : value.status;
  if (!HYPOTHESIS_STATUSES.includes(status as NotebookHypothesisStatus)) throw new Error(`${path}.status must be open, supported, rejected or inconclusive.`);
  return { statement, expectedOutcome, status: status as NotebookHypothesisStatus };
}
function parseDecision(value: unknown, path: string): ParsedDecision {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  const decisionId = nonEmpty(value.decisionId, `${path}.decisionId`, 200);
  const statement = nonEmpty(value.statement, `${path}.statement`, 5000);
  const rationale = nonEmpty(value.rationale, `${path}.rationale`, 10000);
  const status = value.status === undefined ? "accepted" : value.status;
  if (!DECISION_STATUSES.includes(status as NotebookDecisionStatus)) throw new Error(`${path}.status must be accepted, rejected, deferred or superseded.`);
  let supersedes: string[] = [];
  if (value.supersedes !== undefined) {
    if (!Array.isArray(value.supersedes) || value.supersedes.length > 100) throw new Error(`${path}.supersedes must be an array of up to 100 decision ids.`);
    const seen = new Set<string>();
    supersedes = value.supersedes.map((item, index) => {
      const id = nonEmpty(item, `${path}.supersedes[${index}]`, 200);
      if (seen.has(id)) throw new Error(`Duplicate supersedes id "${id}" in ${path}.`);
      seen.add(id);
      return id;
    });
  }
  return { decisionId, statement, rationale, status: status as NotebookDecisionStatus, supersedes };
}
function parseFollowUps(value: unknown, path: string): ParsedFollowUp[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 200) throw new Error(`${path} must be an array of up to 200 entries.`);
  return value.map((raw, index) => {
    const itemPath = `${path}[${index}]`;
    if (!isObject(raw)) throw new Error(`${itemPath} must be an object.`);
    const status = raw.status === undefined ? "open" : raw.status;
    if (!FOLLOWUP_STATUSES.includes(status as NotebookFollowUpStatus)) throw new Error(`${itemPath}.status must be open or done.`);
    return {
      taskId: nonEmpty(raw.taskId, `${itemPath}.taskId`, 200),
      description: nonEmpty(raw.description, `${itemPath}.description`, 2000),
      owner: optionalString(raw.owner, `${itemPath}.owner`, 300),
      dueDate: raw.dueDate === undefined || raw.dueDate === null ? null : parseDate(raw.dueDate, `${itemPath}.dueDate`),
      status: status as NotebookFollowUpStatus,
    };
  });
}
function parseLinks(value: unknown, path: string): ParsedLinks {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  const decisionId = optionalString(value.decisionId, `${path}.decisionId`, 200);
  let relatedEntryIds: string[] = [];
  if (value.relatedEntryIds !== undefined) {
    if (!Array.isArray(value.relatedEntryIds) || value.relatedEntryIds.length > 100) throw new Error(`${path}.relatedEntryIds must be an array of up to 100 note ids.`);
    const seen = new Set<string>();
    relatedEntryIds = value.relatedEntryIds.map((item, index) => {
      const id = nonEmpty(item, `${path}.relatedEntryIds[${index}]`, 200);
      if (seen.has(id)) throw new Error(`Duplicate related entry id "${id}" in ${path}.`);
      seen.add(id);
      return id;
    });
  }
  return { decisionId, relatedEntryIds };
}
function parseExperiment(value: unknown, path: string): ParsedExperiment {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  const studyId = nonEmpty(value.studyId, `${path}.studyId`, 200);
  const runId = optionalString(value.runId, `${path}.runId`, 300);
  let runStatus: NotebookExperimentRunStatus | null = null;
  if (value.runStatus !== undefined) {
    if (!RUN_STATUSES.includes(value.runStatus as NotebookExperimentRunStatus)) throw new Error(`${path}.runStatus must be failed, succeeded, cancelled or unknown.`);
    runStatus = value.runStatus as NotebookExperimentRunStatus;
  }
  let settings: Record<string, unknown> | null = null;
  if (value.settings !== undefined) {
    if (!isObject(value.settings)) throw new Error(`${path}.settings must be a JSON object.`);
    validateJsonValue(value.settings, `${path}.settings`);
    settings = cloneJson(value.settings);
  }
  let result: ParsedExperiment["result"] = null;
  if (value.result !== undefined) {
    if (!isObject(value.result)) throw new Error(`${path}.result must be an object.`);
    if (typeof value.result.value !== "number" || !Number.isFinite(value.result.value)) throw new Error(`${path}.result.value must be a finite number.`);
    result = {
      quantity: nonEmpty(value.result.quantity, `${path}.result.quantity`, 300),
      value: value.result.value,
      unit: optionalString(value.result.unit, `${path}.result.unit`, 100),
    };
  }
  let artifacts: ParsedExperiment["artifacts"] = [];
  if (value.artifacts !== undefined) {
    if (!Array.isArray(value.artifacts) || value.artifacts.length > 500) throw new Error(`${path}.artifacts must be an array of up to 500 entries.`);
    const seen = new Set<string>();
    artifacts = value.artifacts.map((raw, index) => {
      const itemPath = `${path}.artifacts[${index}]`;
      if (!isObject(raw)) throw new Error(`${itemPath} must be an object.`);
      const artifactPath = nonEmpty(raw.path, `${itemPath}.path`, 1000);
      if (seen.has(artifactPath)) throw new Error(`Duplicate artifact path "${artifactPath}" in ${path}.artifacts.`);
      seen.add(artifactPath);
      return {
        path: artifactPath,
        revision: optionalString(raw.revision, `${itemPath}.revision`, 300),
        digest: optionalString(raw.digest, `${itemPath}.digest`, 300),
      };
    });
  }
  return { studyId, runId, runStatus, settings, result, artifacts, decisionId: optionalString(value.decisionId, `${path}.decisionId`, 200) };
}
function parseEntry(raw: unknown, path: string): ParsedEntry {
  if (!isObject(raw)) throw new Error(`${path} must be an object.`);
  const id = nonEmpty(raw.id, `${path}.id`, 200);
  const date = parseDate(raw.date, `${path}.date`);
  if (!ENTRY_KINDS.includes(raw.kind as NotebookEntryKind)) throw new Error(`${path}.kind must be one of hypothesis, experiment, decision, negative-result, weekly-review, follow-up.`);
  const kind = raw.kind as NotebookEntryKind;
  const title = nonEmpty(raw.title, `${path}.title`, 500);
  const observation = preserveText(raw.observation, `${path}.observation`);
  const hypothesis = raw.hypothesis === undefined ? null : parseHypothesis(raw.hypothesis, `${path}.hypothesis`);
  if (kind === "hypothesis" && hypothesis === null) throw new Error(`${path}.hypothesis is required for a hypothesis entry.`);
  const decision = raw.decision === undefined ? null : parseDecision(raw.decision, `${path}.decision`);
  if (kind === "decision" && decision === null) throw new Error(`${path}.decision is required for a decision entry.`);
  const experiment = raw.experiment === undefined ? null : parseExperiment(raw.experiment, `${path}.experiment`);
  if (kind === "experiment" && experiment === null) throw new Error(`${path}.experiment is required for an experiment entry.`);
  return {
    id, date, kind, title, observation, hypothesis,
    expectedOutcome: optionalString(raw.expectedOutcome, `${path}.expectedOutcome`, 5000),
    actualOutcome: optionalString(raw.actualOutcome, `${path}.actualOutcome`, 5000),
    approach: optionalString(raw.approach, `${path}.approach`, 5000),
    rationale: optionalString(raw.rationale, `${path}.rationale`, 10000),
    rejectedApproaches: parseRejectedList(raw.rejectedApproaches, `${path}.rejectedApproaches`),
    decision, followUps: parseFollowUps(raw.followUps, `${path}.followUps`),
    links: raw.links === undefined ? null : parseLinks(raw.links, `${path}.links`),
    experiment,
  };
}
function parseDraft(raw: unknown, path: string): {
  id: string | null; template: NotebookDraftTemplate; date: string; title: string; observation: string;
  hypothesis: ParsedHypothesis | null; expectedOutcome: string | null; actualOutcome: string | null;
  approach: string | null; rationale: string | null; rejectedApproaches: ParsedRejected[];
  decision: ParsedDecision | null; followUps: ParsedFollowUp[]; links: ParsedLinks | null; study: ParsedExperiment | null;
} {
  if (!isObject(raw)) throw new Error(`${path} must be an object.`);
  if (!DRAFT_TEMPLATES.includes(raw.template as NotebookDraftTemplate)) throw new Error(`${path}.template must be experiment-note, weekly-review or negative-result.`);
  const template = raw.template as NotebookDraftTemplate;
  const id = optionalString(raw.id, `${path}.id`, 200);
  const date = parseDate(raw.date, `${path}.date`);
  const title = optionalString(raw.title, `${path}.title`, 500) ?? `${template.replace(/-/g, " ")} ${date}`;
  const observation = preserveText(raw.observation, `${path}.observation`);
  const hypothesis = raw.hypothesis === undefined ? null : parseHypothesis(raw.hypothesis, `${path}.hypothesis`);
  const decision = raw.decision === undefined ? null : parseDecision(raw.decision, `${path}.decision`);
  const study = raw.study === undefined ? null : parseExperiment(raw.study, `${path}.study`);
  if (template === "experiment-note" && study === null) throw new Error(`${path}.study is required for an experiment-note draft.`);
  const links = raw.links === undefined ? null : parseLinks(raw.links, `${path}.links`);
  const decisionIds = new Set<string>();
  for (const candidate of [links?.decisionId ?? null, study?.decisionId ?? null, decision?.decisionId ?? null]) if (candidate) decisionIds.add(candidate);
  if (decisionIds.size > 1) throw new Error(`${path} links to multiple decision ids (${Array.from(decisionIds).join(", ")}); an experiment note changes at most one decision.`);
  return {
    id, template, date, title, observation, hypothesis,
    expectedOutcome: optionalString(raw.expectedOutcome, `${path}.expectedOutcome`, 5000),
    actualOutcome: optionalString(raw.actualOutcome, `${path}.actualOutcome`, 5000),
    approach: optionalString(raw.approach, `${path}.approach`, 5000),
    rationale: optionalString(raw.rationale, `${path}.rationale`, 10000),
    rejectedApproaches: parseRejectedList(raw.rejectedApproaches, `${path}.rejectedApproaches`),
    decision, followUps: parseFollowUps(raw.followUps, `${path}.followUps`), links, study,
  };
}

export interface LabNotebookReport {
  version: 1;
  asOfDate: string | null;
  counts: {
    entries: number; hypotheses: number; experiments: number; decisions: number;
    negativeResults: number; weeklyReviews: number; rejectedApproaches: number;
    followUps: number; followUpsOpen: number; followUpsDone: number; linkIssues: number;
  };
  entries: Array<{
    id: string; date: string; kind: NotebookEntryKind; title: string; observation: string;
    hypothesis: ParsedHypothesis | null; expectedOutcome: string | null; actualOutcome: string | null;
    approach: string | null; rationale: string | null; rejectedApproaches: ParsedRejected[];
    decision: ParsedDecision | null; followUps: ParsedFollowUp[]; links: ParsedLinks | null; experiment: ParsedExperiment | null;
  }>;
  decisions: Array<{
    entryId: string; date: string; decisionId: string; statement: string; rationale: string;
    status: NotebookDecisionStatus; supersedes: string[]; linkedEntryIds: string[];
  }>;
  hypotheses: Array<{ entryId: string; date: string; statement: string; expectedOutcome: string | null; status: NotebookHypothesisStatus }>;
  rejectedApproaches: Array<{ entryId: string; date: string; approach: string; reason: string }>;
  followUps: Array<{
    entryId: string; date: string; taskId: string; description: string; owner: string | null; dueDate: string | null;
    status: NotebookFollowUpStatus; overdue: boolean; overdueDays: number | null;
  }>;
  linkIssues: Array<{ entryId: string; field: string; targetId: string; reason: string }>;
  draft: {
    id: string; date: string; template: NotebookDraftTemplate; title: string; markdown: string;
    originalObservation: string; originalObservationPreserved: true;
    experiment: ParsedExperiment | null;
    linkedDecision: { decisionId: string; exists: boolean; statement: string | null; rationale: string | null; status: NotebookDecisionStatus | null } | null;
    followUps: ParsedFollowUp[]; issues: string[];
    requiresReview: true; applied: false; editable: true;
  } | null;
  reopens: Array<{
    noteId: string; date: string | null; checkedOn: string; elapsedDays: number | null;
    status: "recovered" | "missing-settings" | "missing-artifacts" | "missing-settings-and-artifacts" | "note-not-found" | "not-an-experiment";
    observation: string | null; studyId: string | null; runId: string | null; runStatus: NotebookExperimentRunStatus | null;
    originalSettings: Record<string, unknown> | null; settingsRecorded: boolean;
    currentSettingsMatches: boolean | null;
    artifacts: Array<{
      path: string; expectedRevision: string | null; expectedDigest: string | null;
      currentRevision: string | null; currentDigest: string | null; present: boolean; available: boolean;
      revisionMatches: boolean | null; digestMatches: boolean | null; status: string; reason: string | null;
    }>;
    expectedArtifactCount: number; availableArtifactCount: number;
    missingPaths: string[]; mismatchPaths: string[]; unreportedPaths: string[];
    allArtifactsAvailable: boolean;
    linkedDecision: { decisionId: string; exists: boolean; statement: string | null; rationale: string | null; status: NotebookDecisionStatus | null } | null;
    issues: string[];
  }>;
  status: "ok" | "review-required";
  requiresReview: true;
  applied: false;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

function markdownForDraft(
  draft: ReturnType<typeof parseDraft>, id: string, linkedDecision: LabNotebookReport["draft"] extends infer _D ? { decisionId: string; exists: boolean; statement: string | null; rationale: string | null; status: NotebookDecisionStatus | null } | null : never,
  openNotebookFollowUps: Array<{ entryId: string; taskId: string; description: string; dueDate: string | null; owner: string | null }>,
): string {
  const sections: string[] = [];
  sections.push(`# ${draft.title}`);
  sections.push([`- Date: ${draft.date}`, `- Note ID: ${id}`, `- Template: ${draft.template}`].join("\n"));
  sections.push(`## Observation\n\n${draft.observation}`);
  const rejected = draft.rejectedApproaches.length > 0
    ? draft.rejectedApproaches.map(item => `- ${item.approach} — ${item.reason}`).join("\n")
    : "- (none recorded)";
  const followUps = draft.followUps.length > 0
    ? draft.followUps.map(item => `- ${item.status === "done" ? "[x]" : "[ ]"} ${item.taskId}: ${item.description}${item.owner ? ` (owner: ${item.owner})` : ""}${item.dueDate ? ` — due ${item.dueDate}` : ""}`).join("\n")
    : "- (none recorded)";
  const decisionLines: string[] = [];
  const linkedId = linkedDecision?.decisionId ?? null;
  if (linkedId) {
    decisionLines.push(`- Decision ID: ${linkedId}`);
    if (linkedDecision?.exists) {
      decisionLines.push(`- Recorded decision: ${linkedDecision.statement} (status: ${linkedDecision.status})`);
      if (linkedDecision.rationale) decisionLines.push(`- Recorded rationale: ${linkedDecision.rationale}`);
    } else decisionLines.push("- Recorded decision: not found in the notebook index; review required.");
  } else decisionLines.push("- (no decision linked)");
  if (draft.decision) {
    decisionLines.push(`- Draft decision: ${draft.decision.statement} (status: ${draft.decision.status})`);
    decisionLines.push(`- Draft rationale: ${draft.decision.rationale}`);
    if (draft.decision.supersedes.length > 0) decisionLines.push(`- Supersedes: ${draft.decision.supersedes.join(", ")}`);
  }
  if (draft.template === "experiment-note" && draft.study) {
    const study = draft.study;
    const studyLines = [
      `- Study: ${study.studyId}`,
      `- Run: ${study.runId ?? "(none recorded)"}`,
      `- Run status: ${study.runStatus ?? "unknown"}`,
    ];
    if (study.result) studyLines.push(`- Result: ${study.result.quantity} = ${study.result.value}${study.result.unit ? ` ${study.result.unit}` : ""}`);
    else studyLines.push("- Result: (none recorded)");
    if (study.settings) {
      studyLines.push("", "### Original settings", "", "```json", JSON.stringify(study.settings, null, 2), "```");
    } else studyLines.push("- Original settings: (none recorded)");
    if (study.artifacts.length > 0) {
      studyLines.push("- Artifacts:");
      for (const artifact of study.artifacts) {
        studyLines.push(`  - \`${artifact.path}\`${artifact.revision ? ` (revision: ${artifact.revision})` : ""}${artifact.digest ? ` (digest: ${artifact.digest})` : ""}`);
      }
    } else studyLines.push("- Artifacts: (none recorded)");
    sections.push(`## Hypothesis and expected outcome\n\n${draft.hypothesis ? `- Statement: ${draft.hypothesis.statement}\n- Status: ${draft.hypothesis.status}${draft.hypothesis.expectedOutcome ? `\n- Expected outcome: ${draft.hypothesis.expectedOutcome}` : ""}` : "- (none recorded)"}${draft.expectedOutcome ? `\n- Expected outcome: ${draft.expectedOutcome}` : ""}`);
    sections.push(`## Approach and rationale\n\n- Approach: ${draft.approach ?? "(none recorded)"}\n- Rationale: ${draft.rationale ?? "(none recorded)"}\n\n## Result\n\n${studyLines.join("\n")}`);
    sections.push(`## Decision changed\n\n${decisionLines.join("\n")}`);
    sections.push(`## Rejected approaches\n\n${rejected}`);
    sections.push(`## Follow-ups\n\n${followUps}`);
  } else if (draft.template === "weekly-review") {
    sections.push(`## Summary\n\n- Progress / approach: ${draft.approach ?? "(none recorded)"}\n- Actual outcome: ${draft.actualOutcome ?? "(none recorded)"}\n- Rationale: ${draft.rationale ?? "(none recorded)"}${draft.expectedOutcome ? `\n- Expected outcome: ${draft.expectedOutcome}` : ""}`);
    sections.push(`## Decisions\n\n${decisionLines.join("\n")}`);
    sections.push(`## Rejected approaches and negative results\n\n${rejected}`);
    const existingOpen = openNotebookFollowUps.length > 0
      ? openNotebookFollowUps.map(item => `- [ ] ${item.taskId} (from ${item.entryId}): ${item.description}${item.owner ? ` (owner: ${item.owner})` : ""}${item.dueDate ? ` — due ${item.dueDate}` : ""}`).join("\n")
      : "- (none open)";
    sections.push(`## Open follow-ups from notebook\n\n${existingOpen}`);
    sections.push(`## Follow-ups added in this review\n\n${followUps}`);
  } else {
    sections.push(`## What was tried\n\n- Approach: ${draft.approach ?? "(none recorded)"}\n- Rationale: ${draft.rationale ?? "(none recorded)"}\n- Expected outcome: ${draft.expectedOutcome ?? "(none recorded)"}`);
    sections.push(`## What failed\n\n${draft.actualOutcome ?? "(none recorded)"}`);
    const evidenceLines: string[] = [];
    if (draft.study) {
      evidenceLines.push(`- Study: ${draft.study.studyId}`);
      evidenceLines.push(`- Run: ${draft.study.runId ?? "(none recorded)"}`);
      evidenceLines.push(`- Run status: ${draft.study.runStatus ?? "unknown"}`);
      if (draft.study.result) evidenceLines.push(`- Result: ${draft.study.result.quantity} = ${draft.study.result.value}${draft.study.result.unit ? ` ${draft.study.result.unit}` : ""}`);
      if (draft.study.settings) evidenceLines.push(`- Original settings: \`\`\`json\n${JSON.stringify(draft.study.settings, null, 2)}\n\`\`\``);
      if (draft.study.artifacts.length > 0) evidenceLines.push(`- Artifacts: ${draft.study.artifacts.map(artifact => `\`${artifact.path}\``).join(", ")}`);
    } else evidenceLines.push("- (no study record linked)");
    sections.push(`## Evidence\n\n${evidenceLines.join("\n")}`);
    sections.push(`## Decision and rationale\n\n${decisionLines.join("\n")}${draft.rationale ? `\n- Rationale: ${draft.rationale}` : ""}`);
    sections.push(`## Rejected approaches\n\n${rejected}`);
    sections.push(`## Follow-ups\n\n${followUps}`);
  }
  return sections.join("\n\n") + "\n";
}

export function evaluateLabNotebook(options: LabNotebookOptions): LabNotebookReport {
  if (!isObject(options)) throw new Error("Lab notebook arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (!Array.isArray(opts.entries) || opts.entries.length > 2000) throw new Error("entries must be an array of up to 2000 notebook records.");
  const entries: ParsedEntry[] = [];
  const entryById = new Map<string, ParsedEntry>();
  const decisionByEntry = new Map<string, ParsedEntry>();
  const decisionIds = new Set<string>();
  const asOfDate = opts.asOfDate === undefined ? null : parseDate(opts.asOfDate, "asOfDate");
  for (let index = 0; index < opts.entries.length; index++) {
    const entry = parseEntry(opts.entries[index], `entries[${index}]`);
    if (entryById.has(entry.id)) throw new Error(`Duplicate notebook entry id "${entry.id}".`);
    entryById.set(entry.id, entry);
    entries.push(entry);
    if (entry.decision) {
      if (decisionIds.has(entry.decision.decisionId)) throw new Error(`Duplicate decisionId "${entry.decision.decisionId}".`);
      decisionIds.add(entry.decision.decisionId);
      decisionByEntry.set(entry.decision.decisionId, entry);
    }
  }
  const decisionReferences = new Map<string, { decisionId: string; statement: string; rationale: string; status: NotebookDecisionStatus }>();
  for (const entry of entries) {
    if (entry.decision) decisionReferences.set(entry.decision.decisionId, {
      decisionId: entry.decision.decisionId, statement: entry.decision.statement, rationale: entry.decision.rationale, status: entry.decision.status,
    });
  }

  const linkIssues: LabNotebookReport["linkIssues"] = [];
  for (const entry of entries) {
    for (const relatedId of entry.links?.relatedEntryIds ?? []) {
      if (!entryById.has(relatedId)) {
        linkIssues.push({
          entryId: entry.id, field: "links.relatedEntryIds", targetId: relatedId,
          reason: `Related entry "${relatedId}" does not exist in the notebook.`,
        });
      }
    }
    if (entry.links?.decisionId && !decisionReferences.has(entry.links.decisionId)) {
      linkIssues.push({
        entryId: entry.id, field: "links.decisionId", targetId: entry.links.decisionId,
        reason: `Decision "${entry.links.decisionId}" is not recorded in the notebook.`,
      });
    }
    if (entry.experiment?.decisionId && !decisionReferences.has(entry.experiment.decisionId)) {
      linkIssues.push({
        entryId: entry.id, field: "experiment.decisionId", targetId: entry.experiment.decisionId,
        reason: `Decision "${entry.experiment.decisionId}" is not recorded in the notebook.`,
      });
    }
  }

  const decisions = entries.filter(entry => entry.decision !== null).map(entry => {
    const decision = entry.decision as ParsedDecision;
    const linkedEntryIds = entries
      .filter(other => other.id !== entry.id && (other.links?.decisionId === decision.decisionId || other.experiment?.decisionId === decision.decisionId))
      .map(other => other.id);
    return {
      entryId: entry.id, date: entry.date, decisionId: decision.decisionId, statement: decision.statement,
      rationale: decision.rationale, status: decision.status, supersedes: decision.supersedes, linkedEntryIds,
    };
  });
  const hypotheses = entries.filter(entry => entry.hypothesis !== null).map(entry => {
    const hypothesis = entry.hypothesis as ParsedHypothesis;
    return { entryId: entry.id, date: entry.date, statement: hypothesis.statement, expectedOutcome: hypothesis.expectedOutcome, status: hypothesis.status };
  });
  const rejectedApproaches = entries.flatMap(entry => entry.rejectedApproaches.map(item => ({
    entryId: entry.id, date: entry.date, approach: item.approach, reason: item.reason,
  })));
  const followUps = entries.flatMap(entry => entry.followUps.map(item => {
    let overdue = false;
    let overdueDays: number | null = null;
    if (asOfDate !== null && item.status === "open" && item.dueDate !== null && item.dueDate < asOfDate) {
      overdue = true;
      overdueDays = datesBetween(item.dueDate, asOfDate);
    }
    return {
      entryId: entry.id, date: entry.date, taskId: item.taskId, description: item.description,
      owner: item.owner, dueDate: item.dueDate, status: item.status, overdue, overdueDays,
    };
  }));

  // Draft.
  let draftReport: LabNotebookReport["draft"] = null;
  if (opts.draft !== undefined) {
    const parsedDraft = parseDraft(opts.draft, "draft");
    const existingIds = new Set(entries.map(entry => entry.id));
    if (parsedDraft.id && existingIds.has(parsedDraft.id)) throw new Error(`draft.id "${parsedDraft.id}" already exists in the notebook.`);
    let draftId = parsedDraft.id;
    if (!draftId) {
      const base = `draft-${parsedDraft.template}-${parsedDraft.date}`;
      draftId = base;
      let suffix = 2;
      while (existingIds.has(draftId)) { draftId = `${base}-${suffix}`; suffix++; }
    }
    const linkedDecisionId = parsedDraft.links?.decisionId ?? parsedDraft.study?.decisionId ?? parsedDraft.decision?.decisionId ?? null;
    const draftIssues: string[] = [];
    let linkedDecision: LabNotebookReport["draft"] extends infer _D ? { decisionId: string; exists: boolean; statement: string | null; rationale: string | null; status: NotebookDecisionStatus | null } | null : never = null;
    if (linkedDecisionId !== null) {
      const reference = decisionReferences.get(linkedDecisionId) ?? null;
      if (reference) linkedDecision = { decisionId: linkedDecisionId, exists: true, statement: reference.statement, rationale: reference.rationale, status: reference.status };
      else {
        linkedDecision = { decisionId: linkedDecisionId, exists: false, statement: null, rationale: null, status: null };
        draftIssues.push(`Linked decision "${linkedDecisionId}" is not recorded in the notebook; the drafted experiment note carries the link for review.`);
      }
    }
    const openNotebookFollowUps = followUps
      .filter(item => item.status === "open")
      .map(item => ({ entryId: item.entryId, taskId: item.taskId, description: item.description, dueDate: item.dueDate, owner: item.owner }));
    const markdown = markdownForDraft(parsedDraft, draftId, linkedDecision, openNotebookFollowUps);
    draftReport = {
      id: draftId, date: parsedDraft.date, template: parsedDraft.template, title: parsedDraft.title, markdown,
      originalObservation: parsedDraft.observation, originalObservationPreserved: true,
      experiment: parsedDraft.study,
      linkedDecision,
      followUps: parsedDraft.followUps,
      issues: draftIssues,
      requiresReview: true, applied: false, editable: true,
    };
  }

  // Reopen requests.
  const reopens: LabNotebookReport["reopens"] = [];
  if (opts.reopens !== undefined) {
    if (!Array.isArray(opts.reopens) || opts.reopens.length > 100) throw new Error("reopens must be an array of up to 100 entries.");
    for (let index = 0; index < opts.reopens.length; index++) {
      const raw = opts.reopens[index];
      const path = `reopens[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const noteId = nonEmpty(raw.noteId, `${path}.noteId`, 200);
      const checkedOn = parseDate(raw.checkedOn, `${path}.checkedOn`);
      let currentSettingsPresent = false;
      let currentSettings: Record<string, unknown> | null = null;
      if (raw.currentSettings !== undefined) {
        currentSettingsPresent = true;
        if (raw.currentSettings !== null) {
          if (!isObject(raw.currentSettings)) throw new Error(`${path}.currentSettings must be a JSON object or null.`);
          validateJsonValue(raw.currentSettings, `${path}.currentSettings`);
          currentSettings = cloneJson(raw.currentSettings);
        }
      }
      if (!Array.isArray(raw.currentArtifacts) || raw.currentArtifacts.length > 500) throw new Error(`${path}.currentArtifacts must be an array of up to 500 entries.`);
      const seenArtifactPaths = new Set<string>();
      const currentArtifacts = raw.currentArtifacts.map((artifactRaw, artifactIndex) => {
        const artifactPath = `${path}.currentArtifacts[${artifactIndex}]`;
        if (!isObject(artifactRaw)) throw new Error(`${artifactPath} must be an object.`);
        const artifactFile = nonEmpty(artifactRaw.path, `${artifactPath}.path`, 1000);
        if (seenArtifactPaths.has(artifactFile)) throw new Error(`Duplicate current artifact path "${artifactFile}" in ${path}.currentArtifacts.`);
        seenArtifactPaths.add(artifactFile);
        if (typeof artifactRaw.present !== "boolean") throw new Error(`${artifactPath}.present must be a boolean.`);
        const revision = optionalString(artifactRaw.revision, `${artifactPath}.revision`, 300);
        const digest = optionalString(artifactRaw.digest, `${artifactPath}.digest`, 300);
        const note = optionalString(artifactRaw.note, `${artifactPath}.note`, 1000);
        return { path: artifactFile, present: artifactRaw.present, revision, digest, note };
      });
      const entry = entryById.get(noteId) ?? null;
      if (entry === null) {
        reopens.push({
          noteId, date: null, checkedOn, elapsedDays: null, status: "note-not-found",
          observation: null, studyId: null, runId: null, runStatus: null,
          originalSettings: null, settingsRecorded: false, currentSettingsMatches: null,
          artifacts: [], expectedArtifactCount: 0, availableArtifactCount: 0,
          missingPaths: [], mismatchPaths: [], unreportedPaths: [], allArtifactsAvailable: false, linkedDecision: null,
          issues: [`Note "${noteId}" was not found in the notebook.`],
        });
        continue;
      }
      const elapsedDays = datesBetween(entry.date, checkedOn);
      if (elapsedDays < 0) throw new Error(`${path}.checkedOn "${checkedOn}" must not be before note date "${entry.date}".`);
      if (entry.experiment === null) {
        reopens.push({
          noteId, date: entry.date, checkedOn, elapsedDays, status: "not-an-experiment",
          observation: entry.observation, studyId: null, runId: null, runStatus: null,
          originalSettings: null, settingsRecorded: false, currentSettingsMatches: null,
          artifacts: [], expectedArtifactCount: 0, availableArtifactCount: 0,
          missingPaths: [], mismatchPaths: [], unreportedPaths: [], allArtifactsAvailable: false, linkedDecision: null,
          issues: [`Note "${noteId}" is kind "${entry.kind}" and records no experiment/study settings or artifacts.`],
        });
        continue;
      }
      const experiment = entry.experiment;
      const originalSettings = experiment.settings === null ? null : cloneJson(experiment.settings);
      const settingsRecorded = originalSettings !== null;
      const currentSettingsMatches = settingsRecorded && currentSettingsPresent ? jsonEqual(originalSettings, currentSettings) : null;
      const issues: string[] = [];
      if (!settingsRecorded) issues.push(`Note "${noteId}" recorded no original settings; original settings cannot be recovered from the note.`);
      const currentByPath = new Map(currentArtifacts.map(artifact => [artifact.path, artifact]));
      const artifactRows: LabNotebookReport["reopens"][number]["artifacts"] = [];
      for (const expected of experiment.artifacts) {
        const current = currentByPath.get(expected.path) ?? null;
        const present = current?.present ?? false;
        let status: string;
        let reason: string | null = null;
        let revisionMatches: boolean | null = null;
        let digestMatches: boolean | null = null;
        if (current === null || !present) {
          status = "missing";
          reason = `Artifact "${expected.path}" is not present in the current workspace.`;
        } else {
          if (expected.revision !== null && current.revision === null) {
            status = "revision-unreported";
            reason = `Artifact "${expected.path}" is present but its current revision was not reported (expected ${expected.revision}).`;
          } else if (expected.revision !== null && current.revision !== expected.revision) {
            status = "revision-mismatch";
            revisionMatches = false;
            reason = `Artifact "${expected.path}" revision changed from ${expected.revision} to ${current.revision}.`;
          } else {
            revisionMatches = expected.revision !== null ? true : null;
            if (expected.digest !== null && current.digest === null) {
              status = "digest-unreported";
              reason = `Artifact "${expected.path}" is present but its current digest was not reported (expected ${expected.digest}).`;
            } else if (expected.digest !== null && current.digest !== expected.digest) {
              status = "digest-mismatch";
              digestMatches = false;
              reason = `Artifact "${expected.path}" digest changed from ${expected.digest} to ${current.digest}.`;
            } else {
              digestMatches = expected.digest !== null ? true : null;
              status = "available";
            }
          }
        }
        if (reason) issues.push(reason);
        artifactRows.push({
          path: expected.path, expectedRevision: expected.revision, expectedDigest: expected.digest,
          currentRevision: current?.revision ?? null, currentDigest: current?.digest ?? null,
          present, available: status === "available", revisionMatches, digestMatches, status, reason,
        });
      }
      const expectedArtifactCount = artifactRows.length;
      const availableArtifactCount = artifactRows.filter(row => row.available).length;
      const missingPaths = artifactRows.filter(row => row.status === "missing").map(row => row.path);
      const mismatchPaths = artifactRows.filter(row => row.status === "revision-mismatch" || row.status === "digest-mismatch").map(row => row.path);
      const unreportedPaths = artifactRows.filter(row => row.status === "revision-unreported" || row.status === "digest-unreported").map(row => row.path);
      const allArtifactsAvailable = availableArtifactCount === expectedArtifactCount;
      const linkedDecisionId = experiment.decisionId ?? entry.links?.decisionId ?? null;
      let linkedDecision: LabNotebookReport["reopens"][number]["linkedDecision"] = null;
      if (linkedDecisionId !== null) {
        const reference = decisionReferences.get(linkedDecisionId) ?? null;
        if (reference) linkedDecision = { decisionId: linkedDecisionId, exists: true, statement: reference.statement, rationale: reference.rationale, status: reference.status };
        else {
          linkedDecision = { decisionId: linkedDecisionId, exists: false, statement: null, rationale: null, status: null };
          issues.push(`Linked decision "${linkedDecisionId}" is not recorded in the notebook.`);
        }
      }
      const status: LabNotebookReport["reopens"][number]["status"] = settingsRecorded && allArtifactsAvailable
        ? "recovered"
        : !settingsRecorded && allArtifactsAvailable
          ? "missing-settings"
          : settingsRecorded ? "missing-artifacts" : "missing-settings-and-artifacts";
      reopens.push({
        noteId, date: entry.date, checkedOn, elapsedDays, status,
        observation: entry.observation, studyId: experiment.studyId, runId: experiment.runId, runStatus: experiment.runStatus,
        originalSettings, settingsRecorded, currentSettingsMatches,
        artifacts: artifactRows, expectedArtifactCount, availableArtifactCount,
        missingPaths, mismatchPaths, unreportedPaths, allArtifactsAvailable, linkedDecision, issues,
      });
    }
  }

  const counts = {
    entries: entries.length,
    hypotheses: hypotheses.length,
    experiments: entries.filter(entry => entry.experiment !== null).length,
    decisions: decisions.length,
    negativeResults: entries.filter(entry => entry.kind === "negative-result").length,
    weeklyReviews: entries.filter(entry => entry.kind === "weekly-review").length,
    rejectedApproaches: rejectedApproaches.length,
    followUps: followUps.length,
    followUpsOpen: followUps.filter(item => item.status === "open").length,
    followUpsDone: followUps.filter(item => item.status === "done").length,
    linkIssues: linkIssues.length,
  };
  const reopenAttention = reopens.filter(item => item.status !== "recovered").length;
  const status: LabNotebookReport["status"] = draftReport !== null || linkIssues.length > 0 || reopenAttention > 0
    ? "review-required" : "ok";

  const findings: string[] = [];
  findings.push(`Lab notebook audit: ${counts.entries} entry/entries, ${counts.hypotheses} hypothesis(es), ${counts.experiments} experiment(s), ${counts.decisions} decision(s), ${counts.negativeResults} negative-result note(s), ${counts.weeklyReviews} weekly-review note(s), ${counts.rejectedApproaches} rejected approach(es), ${counts.followUps} follow-up task(s) (${counts.followUpsOpen} open, ${counts.followUpsDone} done), ${counts.linkIssues} link issue(s); status ${status}${asOfDate ? ` as of ${asOfDate}` : ""}.`);
  for (const decision of decisions) {
    findings.push(`Decision "${decision.decisionId}" (entry "${decision.entryId}", ${decision.date}, ${decision.status}): ${decision.statement}${decision.supersedes.length > 0 ? ` [supersedes ${decision.supersedes.join(", ")}]` : ""}; rationale: ${decision.rationale}; linked entries [${decision.linkedEntryIds.join(", ") || "none"}].`);
  }
  for (const hypothesis of hypotheses) {
    findings.push(`Hypothesis "${hypothesis.entryId}" (${hypothesis.date}, ${hypothesis.status}): ${hypothesis.statement}${hypothesis.expectedOutcome ? `; expected outcome: ${hypothesis.expectedOutcome}` : ""}.`);
  }
  for (const rejected of rejectedApproaches) {
    findings.push(`Rejected approach in "${rejected.entryId}" (${rejected.date}): ${rejected.approach} — ${rejected.reason}.`);
  }
  for (const task of followUps) {
    findings.push(`Follow-up "${task.taskId}" in "${task.entryId}" (${task.status}${task.owner ? `, owner ${task.owner}` : ""}${task.dueDate ? `, due ${task.dueDate}` : ""}${task.overdue ? `, OVERDUE by ${task.overdueDays} day(s)` : ""}): ${task.description}.`);
  }
  for (const issue of linkIssues) findings.push(`Link issue (${issue.entryId} ${issue.field} -> "${issue.targetId}"): ${issue.reason}`);
  if (draftReport) {
    findings.push(`Drafted ${draftReport.template} note "${draftReport.id}" dated ${draftReport.date}: original observation preserved verbatim; ${draftReport.experiment ? `study "${draftReport.experiment.studyId}"${draftReport.experiment.runId ? ` run "${draftReport.experiment.runId}"` : ""} linked` : "no study record"}; linked decision ${draftReport.linkedDecision ? `"${draftReport.linkedDecision.decisionId}" (${draftReport.linkedDecision.exists ? `recorded status ${draftReport.linkedDecision.status}` : "not recorded — review"})` : "(none)"}; editable Markdown drafted for review (requiresReview=true, applied=false).`);
    for (const issue of draftReport.issues) findings.push(`Draft issue for "${draftReport.id}": ${issue}`);
  }
  for (const reopen of reopens) {
    findings.push(`Reopen note "${reopen.noteId}" checked ${reopen.checkedOn}${reopen.elapsedDays !== null ? ` (${reopen.elapsedDays} day(s) after note date ${reopen.date})` : ""}: status ${reopen.status}${reopen.studyId ? `; study "${reopen.studyId}"${reopen.runId ? ` run "${reopen.runId}"` : ""}, run status ${reopen.runStatus ?? "unknown"}` : ""}; settingsRecorded=${reopen.settingsRecorded}${reopen.currentSettingsMatches !== null ? ` currentSettingsMatches=${reopen.currentSettingsMatches}` : ""}; artifacts ${reopen.availableArtifactCount}/${reopen.expectedArtifactCount} available (missing [${reopen.missingPaths.join(", ") || "none"}], mismatch [${reopen.mismatchPaths.join(", ") || "none"}], unreported [${reopen.unreportedPaths.join(", ") || "none"}])${reopen.linkedDecision ? `; linked decision "${reopen.linkedDecision.decisionId}"${reopen.linkedDecision.exists ? ` (${reopen.linkedDecision.status})` : " (not recorded)"}` : ""}.`);
    for (const artifact of reopen.artifacts) {
      if (artifact.reason) findings.push(`Reopen artifact "${artifact.path}" for "${reopen.noteId}": ${artifact.status} — ${artifact.reason}`);
    }
    for (const issue of reopen.issues) findings.push(`Reopen issue for "${reopen.noteId}": ${issue}`);
  }
  findings.push("Draft/read-only tool: entries are never edited or truncated, drafted Markdown is editable output for review only, missing artifacts/settings are reported explicitly, and nothing was written or applied (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, asOfDate, counts,
    entries: entries.map(entry => ({
      id: entry.id, date: entry.date, kind: entry.kind, title: entry.title, observation: entry.observation,
      hypothesis: entry.hypothesis, expectedOutcome: entry.expectedOutcome, actualOutcome: entry.actualOutcome,
      approach: entry.approach, rationale: entry.rationale, rejectedApproaches: entry.rejectedApproaches,
      decision: entry.decision, followUps: entry.followUps, links: entry.links, experiment: entry.experiment,
    })),
    decisions, hypotheses, rejectedApproaches, followUps, linkIssues, draft: draftReport, reopens,
    status, requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `Entries are validated records with unique ids, YYYY-MM-DD calendar dates, kind in {hypothesis,experiment,decision,negative-result,weekly-review,follow-up}, non-empty title and verbatim observation (not trimmed), optional hypothesis/decision/follow-up/experiment/links structures. A hypothesis entry requires hypothesis; a decision entry requires decision; an experiment entry requires experiment. decisionId values across decision entries are unique; links.relatedEntryIds, links.decisionId and experiment.decisionId that do not resolve in the notebook are reported as linkIssues (not rewritten). Decisions output lists each decision entry with linkedEntryIds = other entries whose links.decisionId or experiment.decisionId equals it; hypotheses and rejectedApproaches flatten entries; followUps flatten tasks and mark open tasks with dueDate < asOfDate as overdue with overdueDays = asOfDate - dueDate in whole days. Drafts: template experiment-note requires study; weekly-review/negative-result study optional; draft.date/id/title/observation validated (id defaults to draft-<template>-<date>, suffixed -2,-3... on collision; existing id refused), original observation is copied verbatim into the Markdown Observation section and reported as originalObservationPreserved=true; all decision links (links.decisionId, study.decisionId, decision.decisionId) must agree on at most one decisionId, resolved against recorded decisions into linkedDecision {exists:true,...} or {exists:false,...} with a draft issue; draft Markdown sections are deterministic and depend on template; draft.requiresReview=true, applied=false, editable=true. Reopens: each request supplies noteId, checkedOn >= note.date, optional currentSettings and currentArtifacts; missing note => note-not-found, entry without experiment => not-an-experiment; originalSettings is the deep-copied experiment.settings (null if none recorded); currentSettingsMatches is deep JSON equality when settings are recorded and currentSettings supplied, else null; each expected artifact (experiment.artifacts) is matched by path against currentArtifacts: absent/present=false => missing; present with expected revision/time-digest and missing current revision/digest => revision-unreported/digest-unreported; differing => revision-mismatch/digest-mismatch; otherwise available. Status is recovered when settings are recorded and every expected artifact is available; missing-settings/missing-artifacts/missing-settings-and-artifacts name exactly what is absent; explicit rows/missingPaths/mismatchPaths/unreportedPaths/issues report every missing or drifted artifact. Top status is review-required when a draft exists, linkIssues exist, or any reopen is not recovered (or draft issues exist); else ok. Nothing is written.`,
    assumptions: [
      "Notebook entries (including observation text, hypotheses, rejected approaches, decisions, follow-ups, links, experiment settings/results/artifacts), draft requests, reopen requests with current artifacts/settings and optional asOfDate are explicit caller-supplied values; the tool reads/writes no Markdown files, no study store and no artifact files, opens no PDFs and contacts no network.",
      "Original observation text is preserved verbatim in output and drafted Markdown without trimming/editing; Markdown drafting is deterministic and editable, but the tool never saves or overwrites a note. Optional fields omitted from draft render as explicit \"(none recorded)\" placeholders.",
      "Decisions are identified by unique decisionId on decision entries; an experiment note links to at most one decision via study.decisionId/links.decisionId/decision.decisionId. Supersedes chains are recorded as declared ids and not validated for cycles or resolution; relatedEntryIds/decision links that do not resolve are reported as linkIssues, never created or inferred.",
      "Experiment settings are stored as finite JSON values (deep-copied) and compared by deep structural equality; currentSettingsMatches is null when settings were not recorded or no currentSettings snapshot was supplied. Reopening reports the original settings from the note even if the current settings snapshot has changed or been lost.",
      "Artifact expectations come from experiment.artifacts with optional revision and/or digest string equality checks against reopens.currentArtifacts by path; presence is only as declared by present, revisions/digests are opaque strings, and missing/unreported/mismatch statuses are explicit rather than inferred from filesystem probing.",
      "Dates are validated real calendar dates in YYYY-MM-DD; elapsedDays and overdueDays use UTC calendar-day differences. checkedOn may not precede the note date. asOfDate only affects overdue flags and is optional; without it no task is marked overdue.",
      "Draft ids default to draft-<template>-<date> with numeric suffix on collision; a provided id colliding with an existing entry is refused. A draft linking to a non-existent decision is still drafted with linkedDecision.exists=false and an issue (review required), preserving the intended link for later reconciliation.",
    ],
    exclusions: [
      "No Markdown file reading/saving, note-edit application, vault search, frontmatter parsing, backlink maintenance or Obsidian round-trip is performed; only supplied structured records are audited and a Markdown string is returned as editable output.",
      "No automatic rewriting of existing observations, truncated notes, summaries, commit/export or deletion of old entries occurs; drafted text is a review artifact, not an applied edit, and previous notes remain intact.",
      "Artifacts are not opened, hashed, restored, moved or fetched; presence/revision/digest come solely from the supplied currentArtifacts list, so an unlisted expected artifact is reported missing even if files exist elsewhere on disk. Settings are not reconstructed from logs or solver files when absent from the note.",
      "No literature searches, DOI/PDF extraction, cross-note semantic search, embedding, contradiction detection across hypotheses, decision dependency solving, supersedes cycle checks, task scheduling/notifications or external service access is performed.",
      "Templates are lightweight deterministic Markdown skeletons (experiment-note, weekly-review, negative-result), not a full journal-style manuscript builder or localization/i18n formatter; optional metadata omitted by the caller appears as explicit placeholders.",
    ],
  };
}

export function labNotebookTool(): AppTool {
  return {
    name: "app__run_lab_notebook",
    description:
      "Read-only lab notebook and decision-history audit over explicit structured Markdown-note records. Records hypotheses, expected outcomes, rejected approaches, rationale, follow-up tasks and decisions; links experiment notes to the decision they changed; drafts dated experiment-note, weekly-review or negative-result Markdown for review while preserving the original observation verbatim; and reopens runs from their notes to recover original settings or report an explicit missing/mismatched/unreported artifact inventory. Never reads/writes note files, applies drafts, restores artifacts or contacts external services.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["entries"],
      properties: {
        entries: {
          type: "array", maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "date", "kind", "title", "observation"],
            properties: {
              id: { type: "string", minLength: 1 }, date: { type: "string", minLength: 10, maxLength: 10 },
              kind: { type: "string", enum: ["hypothesis", "experiment", "decision", "negative-result", "weekly-review", "follow-up"] },
              title: { type: "string", minLength: 1 }, observation: { type: "string", minLength: 1 },
              hypothesis: hypothesisSchema(), expectedOutcome: { type: "string", minLength: 1 },
              actualOutcome: { type: "string", minLength: 1 }, approach: { type: "string", minLength: 1 },
              rationale: { type: "string", minLength: 1 }, rejectedApproaches: rejectedSchema(),
              decision: decisionSchema(), followUps: followUpsSchema(),
              links: linksSchema(), experiment: experimentSchema(),
            },
          },
        },
        draft: {
          type: "object", additionalProperties: false, required: ["template", "date", "observation"],
          properties: {
            id: { type: "string", minLength: 1 }, template: { type: "string", enum: ["experiment-note", "weekly-review", "negative-result"] },
            date: { type: "string", minLength: 10, maxLength: 10 }, title: { type: "string", minLength: 1 },
            observation: { type: "string", minLength: 1 }, hypothesis: hypothesisSchema(),
            expectedOutcome: { type: "string", minLength: 1 }, actualOutcome: { type: "string", minLength: 1 },
            approach: { type: "string", minLength: 1 }, rationale: { type: "string", minLength: 1 },
            rejectedApproaches: rejectedSchema(), decision: decisionSchema(), followUps: followUpsSchema(),
            links: linksSchema(), study: experimentSchema(),
          },
        },
        reopens: {
          type: "array", maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["noteId", "checkedOn", "currentArtifacts"],
            properties: {
              noteId: { type: "string", minLength: 1 }, checkedOn: { type: "string", minLength: 10, maxLength: 10 },
              currentSettings: { type: ["object", "null"] },
              currentArtifacts: {
                type: "array", maxItems: 500,
                items: {
                  type: "object", additionalProperties: false, required: ["path", "present"],
                  properties: {
                    path: { type: "string", minLength: 1 }, present: { type: "boolean" },
                    revision: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 1 }, note: { type: "string", minLength: 1 },
                  },
                },
              },
            },
          },
        },
        asOfDate: { type: "string", minLength: 10, maxLength: 10 },
      },
    },
    invoke: async (args) => evaluateLabNotebook(args as unknown as LabNotebookOptions),
  };
}

function hypothesisSchema(): Record<string, unknown> {
  return {
    type: "object", additionalProperties: false, required: ["statement"],
    properties: {
      statement: { type: "string", minLength: 1 }, expectedOutcome: { type: "string", minLength: 1 },
      status: { type: "string", enum: ["open", "supported", "rejected", "inconclusive"] },
    },
  };
}
function rejectedSchema(): Record<string, unknown> {
  return {
    type: "array", maxItems: 100,
    items: { type: "object", additionalProperties: false, required: ["approach", "reason"], properties: { approach: { type: "string", minLength: 1 }, reason: { type: "string", minLength: 1 } } },
  };
}
function decisionSchema(): Record<string, unknown> {
  return {
    type: "object", additionalProperties: false, required: ["decisionId", "statement", "rationale"],
    properties: {
      decisionId: { type: "string", minLength: 1 }, statement: { type: "string", minLength: 1 },
      rationale: { type: "string", minLength: 1 }, status: { type: "string", enum: ["accepted", "rejected", "deferred", "superseded"] },
      supersedes: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
    },
  };
}
function followUpsSchema(): Record<string, unknown> {
  return {
    type: "array", maxItems: 200,
    items: {
      type: "object", additionalProperties: false, required: ["taskId", "description"],
      properties: {
        taskId: { type: "string", minLength: 1 }, description: { type: "string", minLength: 1 },
        owner: { type: "string", minLength: 1 }, dueDate: { type: "string", minLength: 10, maxLength: 10 },
        status: { type: "string", enum: ["open", "done"] },
      },
    },
  };
}
function linksSchema(): Record<string, unknown> {
  return {
    type: "object", additionalProperties: false,
    properties: {
      decisionId: { type: "string", minLength: 1 },
      relatedEntryIds: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
    },
  };
}
function experimentSchema(): Record<string, unknown> {
  return {
    type: "object", additionalProperties: false, required: ["studyId"],
    properties: {
      studyId: { type: "string", minLength: 1 }, runId: { type: "string", minLength: 1 },
      runStatus: { type: "string", enum: ["failed", "succeeded", "cancelled", "unknown"] },
      settings: { type: "object" },
      result: {
        type: "object", additionalProperties: false, required: ["quantity", "value"],
        properties: { quantity: { type: "string", minLength: 1 }, value: { type: "number" }, unit: { type: "string", minLength: 1 } },
      },
      artifacts: {
        type: "array", maxItems: 500,
        items: {
          type: "object", additionalProperties: false, required: ["path"],
          properties: { path: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 1 } },
        },
      },
      decisionId: { type: "string", minLength: 1 },
    },
  };
}
