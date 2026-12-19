/**
 * Accessibility beyond the automated pass audit over explicit acceptance
 * records (pure, Electron-free; no browser, screen reader, viewer, axe-core
 * run, DOM, file or network is touched).
 *
 * Checks the axe app-page matrix (four themes × English/Spanish, zero
 * violations), both viewer pages' axe full-matrix records, one recorded manual
 * screen-reader session per platform (Linux, Windows, macOS) whose findings
 * are filed with roadmap item ids, and implemented upstream mesh
 * forced-colours / CAD reduced-motion rules with evidence. Nothing runs.
 */
import type { AppTool } from "../chat/appTools";

export type AxeTheme = "vscode-dark" | "vscode-light" | "vscode-high-contrast" | "vscode-high-contrast-light";
export type AxeLanguage = "en" | "es";
export type AxeStatus = "passed" | "failed" | "skipped";
export type AxeViewer = "cad" | "mesh";
export type ManualPlatform = "linux" | "windows" | "macos";
export type ManualSessionStatus = "passed" | "issues-found" | "failed" | "not-recorded";
export type UpstreamRuleStatus = "implemented" | "pending";
export type IssueSeverity = "blocker" | "major" | "minor";

const THEMES: AxeTheme[] = ["vscode-dark", "vscode-light", "vscode-high-contrast", "vscode-high-contrast-light"];
const LANGUAGES: AxeLanguage[] = ["en", "es"];
const AXE_STATUSES: AxeStatus[] = ["passed", "failed", "skipped"];
const VIEWERS: AxeViewer[] = ["cad", "mesh"];
const PLATFORMS: ManualPlatform[] = ["linux", "windows", "macos"];
const SESSION_STATUSES: ManualSessionStatus[] = ["passed", "issues-found", "failed", "not-recorded"];
const UPSTREAM_STATUSES: UpstreamRuleStatus[] = ["implemented", "pending"];
const SEVERITIES: IssueSeverity[] = ["blocker", "major", "minor"];

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const nonNegativeInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`${path} must be a non-negative integer.`);
  return value;
};
const parseTimestamp = (value: unknown, path: string): string => {
  const text = nonEmpty(value, path, 100);
  if (Number.isNaN(Date.parse(text))) throw new Error(`${path} must be an ISO-8601 timestamp.`);
  return text;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export interface AccessibilityAuditOptions {
  axe: {
    appPages: Array<{ theme: AxeTheme; language: AxeLanguage; status: AxeStatus; violationCount: number; pagesChecked?: number }>;
    viewers: Array<{ viewer: AxeViewer; languages: AxeLanguage[]; themes: AxeTheme[]; status: AxeStatus; violationCount: number; upstreamIssueIds?: string[] }>;
  };
  manualSessions: Array<{
    id: string; platform: ManualPlatform; screenReader: string; recordedAt: string;
    status: ManualSessionStatus;
    issues?: Array<{ id: string; description: string; filed: boolean; roadmapItemId?: string | null; severity?: IssueSeverity }>;
  }>;
  upstream: {
    meshForcedColors: { status: UpstreamRuleStatus; evidence?: string | null };
    cadReducedMotion: { status: UpstreamRuleStatus; evidence?: string | null };
  };
}

export function evaluateAccessibilityAudit(options: AccessibilityAuditOptions): Record<string, unknown> {
  if (!isObject(options)) throw new Error("Accessibility audit arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  const blockers: string[] = [];

  if (!isObject(opts.axe)) throw new Error("axe must be an object.");
  const axeRaw = opts.axe;
  if (!Array.isArray(axeRaw.appPages) || axeRaw.appPages.length > 1000) throw new Error("axe.appPages must be an array of up to 1000 entries.");
  const appComboKeys = THEMES.flatMap(theme => LANGUAGES.map(language => `${theme}/${language}`));
  const appRecords = axeRaw.appPages.map((raw, index) => {
    const path = `axe.appPages[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!THEMES.includes(raw.theme as AxeTheme)) throw new Error(`${path}.theme must be vscode-dark, vscode-light, vscode-high-contrast or vscode-high-contrast-light.`);
    if (!LANGUAGES.includes(raw.language as AxeLanguage)) throw new Error(`${path}.language must be en or es.`);
    if (!AXE_STATUSES.includes(raw.status as AxeStatus)) throw new Error(`${path}.status must be passed, failed or skipped.`);
    const violationCount = nonNegativeInteger(raw.violationCount, `${path}.violationCount`);
    const pagesChecked = raw.pagesChecked === undefined ? null : nonNegativeInteger(raw.pagesChecked, `${path}.pagesChecked`);
    const issues: string[] = [];
    if (raw.status !== "passed") issues.push(`Axe run for ${raw.theme}/${raw.language} status is "${raw.status}".`);
    if (violationCount > 0) issues.push(`Axe run for ${raw.theme}/${raw.language} reported ${violationCount} violation(s).`);
    return {
      theme: raw.theme as AxeTheme, language: raw.language as AxeLanguage, combo: `${raw.theme}/${raw.language}`,
      status: raw.status as AxeStatus, violationCount, pagesChecked, passed: issues.length === 0, issues,
    };
  });
  const appIssues: string[] = [];
  const seenAppCombos = new Set<string>();
  for (const record of appRecords) {
    if (seenAppCombos.has(record.combo)) appIssues.push(`Duplicate axe app-page record for ${record.combo}.`);
    seenAppCombos.add(record.combo);
    for (const issue of record.issues) appIssues.push(issue);
  }
  const missingAppCombos = appComboKeys.filter(combo => !seenAppCombos.has(combo));
  for (const combo of missingAppCombos) appIssues.push(`Missing axe app-page record for ${combo}.`);
  const appPages = {
    requiredThemes: THEMES.slice(), requiredLanguages: LANGUAGES.slice(), requiredCombinations: appComboKeys,
    records: appRecords, presentCombinations: Array.from(seenAppCombos).sort(), missingCombinations: missingAppCombos,
    passed: appIssues.length === 0, issues: appIssues,
  };
  for (const issue of appIssues) blockers.push(`Axe app pages: ${issue}`);

  if (!Array.isArray(axeRaw.viewers) || axeRaw.viewers.length > 20) throw new Error("axe.viewers must be an array of up to 20 entries.");
  const seenViewers = new Set<string>();
  const viewerRecords = axeRaw.viewers.map((raw, index) => {
    const path = `axe.viewers[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!VIEWERS.includes(raw.viewer as AxeViewer)) throw new Error(`${path}.viewer must be cad or mesh.`);
    const viewer = raw.viewer as AxeViewer;
    if (seenViewers.has(viewer)) throw new Error(`Duplicate axe viewer record for "${viewer}".`);
    seenViewers.add(viewer);
    if (!Array.isArray(raw.languages) || raw.languages.length > LANGUAGES.length) throw new Error(`${path}.languages must be an array of up to ${LANGUAGES.length} languages.`);
    const seenLanguages = new Set<string>();
    const languages = raw.languages.map((item, itemIndex) => {
      if (!LANGUAGES.includes(item as AxeLanguage)) throw new Error(`${path}.languages[${itemIndex}] must be en or es.`);
      if (seenLanguages.has(item as string)) throw new Error(`${path}.languages must not contain duplicates.`);
      seenLanguages.add(item as string);
      return item as AxeLanguage;
    });
    if (!Array.isArray(raw.themes) || raw.themes.length > THEMES.length) throw new Error(`${path}.themes must be an array of up to ${THEMES.length} themes.`);
    const seenThemes = new Set<string>();
    const themes = raw.themes.map((item, itemIndex) => {
      if (!THEMES.includes(item as AxeTheme)) throw new Error(`${path}.themes[${itemIndex}] must be a supported theme.`);
      if (seenThemes.has(item as string)) throw new Error(`${path}.themes must not contain duplicates.`);
      seenThemes.add(item as string);
      return item as AxeTheme;
    });
    if (!AXE_STATUSES.includes(raw.status as AxeStatus)) throw new Error(`${path}.status must be passed, failed or skipped.`);
    const violationCount = nonNegativeInteger(raw.violationCount, `${path}.violationCount`);
    let upstreamIssueIds: string[] = [];
    if (raw.upstreamIssueIds !== undefined) {
      if (!Array.isArray(raw.upstreamIssueIds) || raw.upstreamIssueIds.length > 100) throw new Error(`${path}.upstreamIssueIds must be an array of up to 100 strings.`);
      upstreamIssueIds = raw.upstreamIssueIds.map((item, itemIndex) => nonEmpty(item, `${path}.upstreamIssueIds[${itemIndex}]`, 300));
    }
    const issues: string[] = [];
    const missingLanguages = LANGUAGES.filter(language => !languages.includes(language));
    const missingThemes = THEMES.filter(theme => !themes.includes(theme));
    if (missingLanguages.length > 0) issues.push(`Axe pass into the ${viewer} viewer is missing language(s): ${missingLanguages.join(", ")}.`);
    if (missingThemes.length > 0) issues.push(`Axe pass into the ${viewer} viewer is missing theme(s): ${missingThemes.join(", ")}.`);
    if (raw.status !== "passed") issues.push(`Axe pass into the ${viewer} viewer status is "${raw.status}".`);
    if (violationCount > 0) issues.push(`Axe pass into the ${viewer} viewer reports ${violationCount} violation(s).`);
    if (upstreamIssueIds.length > 0) issues.push(`Axe pass into the ${viewer} viewer still depends on unresolved upstream issue(s): ${upstreamIssueIds.join(", ")}.`);
    return {
      viewer, languages, themes, status: raw.status as AxeStatus, violationCount, upstreamIssueIds,
      missingLanguages, missingThemes, passed: issues.length === 0, issues,
    };
  });
  const viewerIssues: string[] = [];
  for (const viewer of VIEWERS) {
    if (!seenViewers.has(viewer)) viewerIssues.push(`Missing axe viewer record for "${viewer}".`);
  }
  const viewerRecordsSorted = VIEWERS.filter(viewer => seenViewers.has(viewer)).map(viewer => viewerRecords.find(record => record.viewer === viewer) as typeof viewerRecords[number]);
  for (const record of viewerRecordsSorted) {
    for (const issue of record.issues) viewerIssues.push(issue);
  }
  const viewers = { records: viewerRecordsSorted, passed: viewerIssues.length === 0, issues: viewerIssues };
  for (const issue of viewerIssues) blockers.push(`Axe viewers: ${issue}`);

  // Manual screen-reader sessions.
  if (!Array.isArray(opts.manualSessions) || opts.manualSessions.length > 200) throw new Error("manualSessions must be an array of up to 200 entries.");
  const sessionIds = new Set<string>();
  const sessionReports = opts.manualSessions.map((raw, index) => {
    const path = `manualSessions[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (sessionIds.has(id)) throw new Error(`Duplicate manual session id "${id}".`);
    sessionIds.add(id);
    if (!PLATFORMS.includes(raw.platform as ManualPlatform)) throw new Error(`${path}.platform must be linux, windows or macos.`);
    const screenReader = nonEmpty(raw.screenReader, `${path}.screenReader`, 200);
    const recordedAt = parseTimestamp(raw.recordedAt, `${path}.recordedAt`);
    if (!SESSION_STATUSES.includes(raw.status as ManualSessionStatus)) throw new Error(`${path}.status must be passed, issues-found, failed or not-recorded.`);
    const status = raw.status as ManualSessionStatus;
    let issuesRaw: Array<Record<string, unknown>> = [];
    if (raw.issues !== undefined) {
      if (!Array.isArray(raw.issues) || raw.issues.length > 500) throw new Error(`${path}.issues must be an array of up to 500 entries.`);
      issuesRaw = raw.issues.map((item, itemIndex) => {
        if (!isObject(item)) throw new Error(`${path}.issues[${itemIndex}] must be an object.`);
        if (item.severity !== undefined && !SEVERITIES.includes(item.severity as IssueSeverity)) throw new Error(`${path}.issues[${itemIndex}].severity must be blocker, major or minor.`);
        return { ...item, severity: (item.severity ?? "major") as IssueSeverity };
      });
    }
    const issues = issuesRaw.map((item, itemIndex) => {
      const issuePath = `${path}.issues[${itemIndex}]`;
      return {
        id: nonEmpty(item.id, `${issuePath}.id`, 200),
        description: nonEmpty(item.description, `${issuePath}.description`, 1000),
        filed: boolean(item.filed, `${issuePath}.filed`),
        roadmapItemId: optionalString(item.roadmapItemId, `${issuePath}.roadmapItemId`, 200),
        severity: item.severity as IssueSeverity,
      };
    });
    const sessionIssues: string[] = [];
    if (status === "passed" && issues.length > 0) sessionIssues.push(`Manual session "${id}" is marked passed but records ${issues.length} issue(s).`);
    if (status === "issues-found" && issues.length === 0) sessionIssues.push(`Manual session "${id}" is marked issues-found but records no issues.`);
    if (status === "failed") sessionIssues.push(`Manual session "${id}" on ${raw.platform} failed.`);
    if (status === "not-recorded") sessionIssues.push(`Manual session "${id}" on ${raw.platform} was not recorded.`);
    for (const issue of issues) {
      if (!issue.filed) sessionIssues.push(`Manual session issue "${issue.id}" is not filed.`);
      if (issue.roadmapItemId === null) sessionIssues.push(`Manual session issue "${issue.id}" has no roadmap item id.`);
    }
    const passed = sessionIssues.length === 0;
    return {
      id, platform: raw.platform as ManualPlatform, screenReader, recordedAt, status, issues,
      findingsTurnedIntoItems: issues.length > 0 && issues.every(issue => issue.filed && issue.roadmapItemId !== null),
      passed, checks: sessionIssues,
    };
  });
  const manualIssues: string[] = [];
  const sessionsOut = sessionReports;
  for (const session of sessionsOut) {
    for (const issue of session.checks) manualIssues.push(`Session "${session.id}": ${issue}`);
  }
  const platformsCovered = PLATFORMS.filter(platform => sessionsOut.some(session => session.platform === platform && session.passed));
  const platformsMissing = PLATFORMS.filter(platform => !sessionsOut.some(session => session.platform === platform));
  for (const platform of platformsMissing) manualIssues.push(`No recorded manual screen-reader session for ${platform}.`);
  const totalManualIssues = sessionsOut.reduce((sum, session) => sum + session.issues.length, 0);
  const filedManualIssues = sessionsOut.reduce((sum, session) => sum + session.issues.filter(issue => issue.filed && issue.roadmapItemId !== null).length, 0);
  const manualSessions = {
    requiredPlatforms: PLATFORMS.slice(), records: sessionsOut, platformsCovered, platformsMissing,
    totalIssues: totalManualIssues, filedIssues: filedManualIssues, unfiledIssues: totalManualIssues - filedManualIssues,
    passed: manualIssues.length === 0, issues: manualIssues,
  };
  for (const issue of manualIssues) blockers.push(`Manual sessions: ${issue}`);

  // Upstream upstream-rules.
  if (!isObject(opts.upstream)) throw new Error("upstream must be an object.");
  const upstreamRaw = opts.upstream;
  const parseRule = (value: unknown, path: string) => {
    if (!isObject(value)) throw new Error(`${path} must be an object.`);
    if (!UPSTREAM_STATUSES.includes(value.status as UpstreamRuleStatus)) throw new Error(`${path}.status must be implemented or pending.`);
    const evidence = optionalString(value.evidence, `${path}.evidence`, 1000);
    const issues: string[] = [];
    if (value.status !== "implemented") issues.push("status is pending, not implemented.");
    else if (evidence === null) issues.push("implemented status has no evidence.");
    return { status: value.status as UpstreamRuleStatus, evidence, passed: issues.length === 0, issues };
  };
  const meshRule = parseRule(upstreamRaw.meshForcedColors, "upstream.meshForcedColors");
  const cadRule = parseRule(upstreamRaw.cadReducedMotion, "upstream.cadReducedMotion");
  const upstreamIssues: string[] = [];
  for (const issue of meshRule.issues) upstreamIssues.push(`Mesh forced-colours rules: ${issue}`);
  for (const issue of cadRule.issues) upstreamIssues.push(`CAD reduced-motion rule: ${issue}`);
  const upstream = { meshForcedColors: meshRule, cadReducedMotion: cadRule, passed: upstreamIssues.length === 0, issues: upstreamIssues };
  for (const issue of upstreamIssues) blockers.push(`Upstream accessibility: ${issue}`);

  const summary = {
    appPageCombinations: appRecords.length, appPageRequiredCombinations: appComboKeys.length, appPagesPassed: appPages.passed,
    viewerRecords: viewerRecordsSorted.length, viewersPassed: viewers.passed,
    manualSessions: sessionsOut.length, manualPlatformsCovered: platformsCovered.length,
    manualTotalIssues: totalManualIssues, manualFiledIssues: filedManualIssues, manualPassed: manualSessions.passed,
    upstreamImplemented: upstream.passed, blockersCount: blockers.length,
  };
  const status = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Accessibility acceptance audit: axe app-page records ${appRecords.length}/${appComboKeys.length} (passed=${appPages.passed}), viewer axe records ${viewerRecordsSorted.length}/${VIEWERS.length} (passed=${viewers.passed}), manual sessions ${sessionsOut.length} covering ${platformsCovered.length}/${PLATFORMS.length} platform(s) with ${filedManualIssues}/${totalManualIssues} issue(s) filed (passed=${manualSessions.passed}), upstream rules implemented=${upstream.passed}, blockers ${blockers.length}, status ${status}.`);
  findings.push(`Axe app-page matrix: required ${appComboKeys.join(", ")}; present [${appPages.presentCombinations.join(", ")}]; missing [${missingAppCombos.join(", ")}]; ${appRecords.filter(record => record.passed).length}/${appRecords.length} record(s) passed.${appIssues.length > 0 ? ` Issues: ${appIssues.join(" ")}` : ""}`);
  for (const record of viewerRecordsSorted) {
    findings.push(`Viewer axe "${record.viewer}": languages [${record.languages.join(", ")}], themes [${record.themes.join(", ")}], status ${record.status}, violations ${record.violationCount}, upstream issues [${record.upstreamIssueIds.join(", ")}], passed=${record.passed}.${record.issues.length > 0 ? ` Issues: ${record.issues.join(" ")}` : ""}`);
  }
  for (const session of sessionsOut) {
    findings.push(`Manual session "${session.id}" (${session.platform}, ${session.screenReader}, recorded ${session.recordedAt}): status ${session.status}, findings ${session.issues.length}, findingsTurnedIntoItems=${session.findingsTurnedIntoItems}, passed=${session.passed}.${session.issues.length > 0 ? ` Findings: ${session.issues.map(issue => `${issue.id}${issue.filed ? "" : " (unfiled)"}${issue.roadmapItemId ? ` -> ${issue.roadmapItemId}` : " (no item)"} [${issue.severity}] ${issue.description}`).join("; ")}` : ""}${session.checks.length > 0 ? ` Issues: ${session.checks.join(" ")}` : ""}`);
  }
  findings.push(`Upstream rules: mesh forced-colours ${meshRule.status} (evidence ${meshRule.evidence ?? "none"}, passed=${meshRule.passed}); CAD reduced-motion ${cadRule.status} (evidence ${cadRule.evidence ?? "none"}, passed=${cadRule.passed}).${upstreamIssues.length > 0 ? ` Issues: ${upstreamIssues.join(" ")}` : ""}`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no browser, Electron window, axe-core run, screen reader, viewer, DOM, screenshot, issue tracker or file was opened, run or modified; all axe results, manual session records and upstream rule evidence are supplied declarations (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, axe: { appPages, viewers }, manualSessions, upstream, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `axe.appPages must contain one record per required combination of themes [vscode-dark, vscode-light, vscode-high-contrast, vscode-high-contrast-light] x languages [en, es] (8 combinations): unique duplicate combinations are issues, missing combinations are issues, status must be passed and violationCount must be 0 (otherwise issues). axe.viewers must contain one record per viewer [cad, mesh] (duplicates rejected): each record lists languages and themes subsets (must include both en/es and all four themes), status passed, violationCount 0 and no upstreamIssueIds; missing viewers/languages/themes/status/violations/upstream issues are blockers. manualSessions (<=200 unique ids) entries have platform linux/windows/macos, non-empty screenReader, ISO-8601 recordedAt, status passed|issues-found|failed|not-recorded and optional issues {id, description, filed, roadmapItemId, severity blocker|major|minor}. passed sessions must have no issue list; issues-found sessions need at least one issue; failed/not-recorded sessions are issues; every issue must have filed=true and a roadmapItemId. Each of linux, windows and macos needs at least one passed session (missing platform is an issue; a session with record issues/filed status passes when status passed+no issues or issues-found+issues all filed with roadmap ids). upstream.meshForcedColors and upstream.cadReducedMotion each require status implemented and non-empty evidence; pending or missing-evidence is an issue. Every issue becomes a blocker prefixed Axe app pages/Axe viewers/Manual sessions/Upstream accessibility; status verified only when blockers is empty. Nothing is executed.`,
    assumptions: [
      "Axe app-page records, viewer axe records (languages/themes/status/violations/upstream issue ids), manual screen-reader session records with filed roadmap links and upstream rule implementation evidence are explicit caller-supplied declarations; the tool runs no axe-core, browser, Electron app, viewer, manual user session or issue tracker query and writes no file.",
      "The axe matrix is checked structurally as exactly the 8 app-language/theme combinations and both viewer records with complete language/theme sets; duplicate records are reported. pass/fail names, rule ids and detailed axe violation JSON are not inspected, only status, violationCount and upstreamIssueIds declarations.",
      "Manual sessions are accepted as recorded facts with a screenReader name and ISO timestamp; the audit cannot verify a real screen-reader interaction, recording authenticity, session completeness or severity judgment. A session marked issues-found with every issue filed and linked to a roadmap item id is treated as findings turned into items; passed sessions must not carry issues.",
      "Roadmap item ids on manual issues are non-empty strings; no roadmap file lookup is performed to verify the item exists or is tracked. The audit does not create, assign, close or update issues, nor check retention of manual session recordings.",
      "The upstream rules are declarations with evidence strings only; forcing colours in mesh and reduced-motion support in CAD are not inspected in the submodule CSS or viewer code, and the tool cannot prove the evidence matches a release. Implementing them upstream does not re-hash or audit submodule gitlinks here.",
    ],
    exclusions: [
      "No axe-core injection, DOM snapshot, Playwright/Electron run, accessibility-tree query, contrast calculation, keyboard traversal script or language/theme screenshot comparison executes; only supplied booleans/counts are checked.",
      "No actual screen reader (NVDA, VoiceOver, Orca, Narrator or others), desktop accessibility API, speech output, input automation or human session recording/tracking is invoked or verified.",
      "No issue-tracker integration, roadmap item creation/verification, labels/severity requirements beyond the declared enum, or automated remediation of axe violations is performed.",
      "No submodule source inspection, CSS build check, forced-colours media-query test, prefers-reduced-motion animation check or release artifact inspection is performed for the upstream rules or viewer pages.",
      "No retention policy, privacy handling, localization review beyond en/es presence, or formal accessibility certification is claimed; passing this audit is not a manual sign-off or legal conformance statement.",
    ],
  };
}

export function accessibilityAuditTool(): AppTool {
  return {
    name: "app__run_accessibility_acceptance_audit",
    description:
      "Read-only accessibility acceptance audit over explicit records. Checks the axe app-page theme×language matrix (8 combinations, zero violations), both cad/mesh viewer axe records (full language/theme coverage, zero violations, no unresolved upstream issue ids), one recorded manual screen-reader session per Linux/Windows/macOS platform with every finding filed and linked to a roadmap item, and implemented upstream mesh forced-colours/CAD reduced-motion rules with evidence. Never runs axe, browsers, viewers, screen readers or issue trackers.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["axe", "manualSessions", "upstream"],
      properties: {
        axe: {
          type: "object", additionalProperties: false, required: ["appPages", "viewers"],
          properties: {
            appPages: {
              type: "array", maxItems: 1000,
              items: {
                type: "object", additionalProperties: false, required: ["theme", "language", "status", "violationCount"],
                properties: {
                  theme: { type: "string", enum: ["vscode-dark", "vscode-light", "vscode-high-contrast", "vscode-high-contrast-light"] },
                  language: { type: "string", enum: ["en", "es"] },
                  status: { type: "string", enum: ["passed", "failed", "skipped"] },
                  violationCount: { type: "integer", minimum: 0 }, pagesChecked: { type: "integer", minimum: 0 },
                },
              },
            },
            viewers: {
              type: "array", maxItems: 20,
              items: {
                type: "object", additionalProperties: false, required: ["viewer", "languages", "themes", "status", "violationCount"],
                properties: {
                  viewer: { type: "string", enum: ["cad", "mesh"] },
                  languages: { type: "array", minItems: 1, maxItems: 2, items: { type: "string", enum: ["en", "es"] } },
                  themes: { type: "array", minItems: 1, maxItems: 4, items: { type: "string", enum: ["vscode-dark", "vscode-light", "vscode-high-contrast", "vscode-high-contrast-light"] } },
                  status: { type: "string", enum: ["passed", "failed", "skipped"] },
                  violationCount: { type: "integer", minimum: 0 },
                  upstreamIssueIds: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
                },
              },
            },
          },
        },
        manualSessions: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "platform", "screenReader", "recordedAt", "status"],
            properties: {
              id: { type: "string", minLength: 1 }, platform: { type: "string", enum: ["linux", "windows", "macos"] },
              screenReader: { type: "string", minLength: 1 }, recordedAt: { type: "string", minLength: 1 },
              status: { type: "string", enum: ["passed", "issues-found", "failed", "not-recorded"] },
              issues: {
                type: "array", maxItems: 500,
                items: {
                  type: "object", additionalProperties: false, required: ["id", "description", "filed"],
                  properties: {
                    id: { type: "string", minLength: 1 }, description: { type: "string", minLength: 1 },
                    filed: { type: "boolean" }, roadmapItemId: { type: ["string", "null"], minLength: 1 },
                    severity: { type: "string", enum: ["blocker", "major", "minor"] },
                  },
                },
              },
            },
          },
        },
        upstream: {
          type: "object", additionalProperties: false, required: ["meshForcedColors", "cadReducedMotion"],
          properties: {
            meshForcedColors: {
              type: "object", additionalProperties: false, required: ["status"],
              properties: { status: { type: "string", enum: ["implemented", "pending"] }, evidence: { type: ["string", "null"], minLength: 1 } },
            },
            cadReducedMotion: {
              type: "object", additionalProperties: false, required: ["status"],
              properties: { status: { type: "string", enum: ["implemented", "pending"] }, evidence: { type: ["string", "null"], minLength: 1 } },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateAccessibilityAudit(args as unknown as AccessibilityAuditOptions),
  };
}
