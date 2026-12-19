/**
 * Complete-component registration planning over explicit source snapshots
 * (pure, Electron-free; no file writes, builds or plugin loading).
 *
 * Generates reviewable CMake, application-registry, Python-binding and test
 * edit previews by inserting canonical registration lines after documented
 * marker comments, detects existing registrations/duplicates (idempotent
 * repeated planning never duplicates lines), rejects the set on stale
 * expected revisions, and validates optional build/load/minimal-case evidence.
 * Nothing is edited, built or executed.
 */
import type { AppTool } from "../chat/appTools";

export type ComponentRegistrationKind = "process" | "condition" | "variable" | "other";
export type RegistrationRole = "cmake" | "registry" | "binding" | "test";
export interface RegistrationTargetInput { path: string; marker?: string; }
export interface RegistrationFileInput { path: string; revision: string; text: string; }
export interface ComponentRegistrationOptions {
  component: {
    className: string;
    application: string;
    kind?: ComponentRegistrationKind;
    namespace?: string;
    sourcePath?: string;
    testSuiteName?: string;
  };
  targets: Record<RegistrationRole, RegistrationTargetInput>;
  files: RegistrationFileInput[];
  expectedRevisions?: Record<string, string>;
  validation?: {
    build: { status: "succeeded" | "failed"; buildId?: string; error?: string };
    load: { status: "loaded" | "failed"; loadedComponents: string[]; minimalCase: string; error?: string };
  };
}

const ROLES: RegistrationRole[] = ["cmake", "registry", "binding", "test"];
const KINDS: ComponentRegistrationKind[] = ["process", "condition", "variable", "other"];
const DEFAULT_MARKERS: Record<RegistrationRole, string> = {
  cmake: "# kkss:component-sources",
  registry: "// kkss:component-registry",
  binding: "// kkss:component-binding",
  test: "// kkss:component-tests",
};
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface RegistrationEdit {
  role: RegistrationRole;
  path: string;
  marker: string;
  markerLine: number;
  insertAfterLine: number;
  insertedLines: string[];
  insertedText: string;
  preview: string;
}
export interface RegistrationTargetReport {
  role: RegistrationRole;
  path: string;
  marker: string;
  markerFound: boolean;
  markerLine: number | null;
  registrationFound: boolean;
  existingCount: number;
  existingLineNumbers: number[];
  duplicateCount: number;
  edit: RegistrationEdit | null;
  reason: string | null;
}
export interface ComponentRegistrationReport {
  version: 1;
  component: {
    className: string;
    qualifiedName: string;
    application: string;
    kind: ComponentRegistrationKind;
    sourcePath: string;
    testSuiteName: string;
  };
  targets: RegistrationTargetReport[];
  edits: RegistrationEdit[];
  status: "ready" | "already-registered" | "validation-failed" | "stale" | "blocked";
  readyToApply: boolean;
  idempotentNoop: boolean;
  markerIssues: Array<{ role: RegistrationRole; path: string; marker: string; foundCount: number; reason: string }>;
  duplicateRegistrations: Array<{ role: RegistrationRole; path: string; count: number; lineNumbers: number[] }>;
  staleCheck: {
    checked: boolean;
    ok: boolean | null;
    expectedRevisions: Array<{ path: string; expectedRevision: string; actualRevision: string; matches: boolean }>;
    stalePaths: string[];
  };
  validation: {
    available: boolean;
    verified: boolean;
    buildStatus: "succeeded" | "failed" | null;
    buildId: string | null;
    loadStatus: "loaded" | "failed" | null;
    loadedComponents: string[];
    minimalCase: string | null;
    checks: Array<{ name: string; passed: boolean; reason: string | null }>;
    issues: string[];
  };
  blockers: string[];
  rollbackPlan: {
    baseRevisions: Array<{ path: string; revision: string }>;
    steps: string[];
  };
  requiresReview: true;
  applied: false;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateComponentRegistration(options: ComponentRegistrationOptions): ComponentRegistrationReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Component-registration arguments must be an object.");
  if (!options.component || typeof options.component !== "object" || Array.isArray(options.component)) throw new Error("component must be an object.");
  const cr = options.component as unknown as Record<string, unknown>;
  const className = nonEmpty(cr.className, "component.className", 200);
  if (!IDENTIFIER_RE.test(className)) throw new Error("component.className must be a valid identifier (letters, digits, underscore; not starting with a digit).");
  const application = nonEmpty(cr.application, "component.application", 200);
  if (!IDENTIFIER_RE.test(application)) throw new Error("component.application must be a valid identifier.");
  const kindInput = cr.kind === undefined ? "process" : cr.kind;
  if (!KINDS.includes(kindInput as ComponentRegistrationKind)) throw new Error("component.kind must be process, condition, variable or other.");
  const kind = kindInput as ComponentRegistrationKind;
  const namespace = optionalString(cr.namespace, "component.namespace", 200);
  if (namespace !== null && !namespace.split("::").every(part => IDENTIFIER_RE.test(part))) throw new Error("component.namespace must be an identifier or ::-separated identifiers.");
  const sourcePath = optionalString(cr.sourcePath, "component.sourcePath", 500) ?? `${className}.cpp`;
  const testSuiteName = optionalString(cr.testSuiteName, "component.testSuiteName", 300) ?? `${application}FastSuite`;
  if (!IDENTIFIER_RE.test(testSuiteName)) throw new Error("component.testSuiteName must be a valid identifier.");
  const qualifiedName = namespace ? `${namespace}::${className}` : className;

  if (!options.targets || typeof options.targets !== "object" || Array.isArray(options.targets)) throw new Error("targets must be an object with cmake, registry, binding and test entries.");
  const targetsRaw = options.targets as unknown as Record<string, unknown>;
  const targetPaths = new Set<string>();
  const targets = {} as Record<RegistrationRole, { path: string; marker: string }>;
  for (const role of ROLES) {
    const target = targetsRaw[role];
    if (!target || typeof target !== "object" || Array.isArray(target)) throw new Error(`targets.${role} must be an object.`);
    const record = target as unknown as Record<string, unknown>;
    const path = nonEmpty(record.path, `targets.${role}.path`, 1000);
    if (targetPaths.has(path)) throw new Error(`Duplicate target file path "${path}" across registration roles.`);
    targetPaths.add(path);
    const marker = optionalString(record.marker, `targets.${role}.marker`, 300) ?? DEFAULT_MARKERS[role];
    targets[role] = { path, marker };
  }

  if (!Array.isArray(options.files) || options.files.length < 1) throw new Error("files needs at least the target file snapshots.");
  if (options.files.length > 500) throw new Error("files is limited to 500 entries.");
  const fileMap = new Map<string, { path: string; revision: string; text: string }>();
  for (let index = 0; index < options.files.length; index++) {
    const path = `files[${index}]`;
    const raw = options.files[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const filePath = nonEmpty(record.path, `${path}.path`, 1000);
    if (fileMap.has(filePath)) throw new Error(`Duplicate file snapshot path "${filePath}".`);
    const revision = nonEmpty(record.revision, `${path}.revision`, 200);
    if (typeof record.text !== "string") throw new Error(`${path}.text must be a string.`);
    if (record.text.length > 2_000_000) throw new Error(`${path}.text is limited to 2000000 characters.`);
    fileMap.set(filePath, { path: filePath, revision, text: record.text });
  }
  for (const role of ROLES) {
    if (!fileMap.has(targets[role].path)) throw new Error(`targets.${role}.path "${targets[role].path}" is not present in files.`);
  }

  let expectedRevisions: Record<string, string> | null = null;
  if (options.expectedRevisions !== undefined) {
    if (!options.expectedRevisions || typeof options.expectedRevisions !== "object" || Array.isArray(options.expectedRevisions)) throw new Error("expectedRevisions must be an object mapping file paths to revisions.");
    const record = options.expectedRevisions as unknown as Record<string, unknown>;
    expectedRevisions = {};
    for (const [path, value] of Object.entries(record)) {
      if (!fileMap.has(path)) throw new Error(`expectedRevisions references unknown file "${path}".`);
      expectedRevisions[path] = nonEmpty(value, `expectedRevisions.${path}`, 200);
    }
    for (const role of ROLES) {
      if (!(targets[role].path in expectedRevisions)) throw new Error(`expectedRevisions is missing target file "${targets[role].path}".`);
    }
  }
  let validationInput: ComponentRegistrationOptions["validation"] | null = null;
  if (options.validation !== undefined) {
    if (!options.validation || typeof options.validation !== "object" || Array.isArray(options.validation)) throw new Error("validation must be an object when given.");
    const vr = options.validation as unknown as Record<string, unknown>;
    if (!vr.build || typeof vr.build !== "object" || Array.isArray(vr.build)) throw new Error("validation.build must be an object.");
    const br = vr.build as unknown as Record<string, unknown>;
    if (br.status !== "succeeded" && br.status !== "failed") throw new Error("validation.build.status must be succeeded or failed.");
    const buildId = optionalString(br.buildId, "validation.build.buildId", 200) ?? undefined;
    const buildError = optionalString(br.error, "validation.build.error", 1000) ?? undefined;
    if (!vr.load || typeof vr.load !== "object" || Array.isArray(vr.load)) throw new Error("validation.load must be an object.");
    const lr = vr.load as unknown as Record<string, unknown>;
    if (lr.status !== "loaded" && lr.status !== "failed") throw new Error("validation.load.status must be loaded or failed.");
    if (!Array.isArray(lr.loadedComponents) || lr.loadedComponents.length > 500) throw new Error("validation.load.loadedComponents must be an array of up to 500 component names.");
    const loadedComponents = lr.loadedComponents.map((item, index) => nonEmpty(item, `validation.load.loadedComponents[${index}]`, 300));
    const minimalCase = nonEmpty(lr.minimalCase, "validation.load.minimalCase", 1000);
    const loadError = optionalString(lr.error, "validation.load.error", 1000) ?? undefined;
    validationInput = {
      build: { status: br.status as "succeeded" | "failed", ...(buildId !== undefined ? { buildId } : {}), ...(buildError !== undefined ? { error: buildError } : {}) },
      load: { status: lr.status as "loaded" | "failed", loadedComponents, minimalCase, ...(loadError !== undefined ? { error: loadError } : {}) },
    };
  }

  // Canonical lines/checks per role.
  const cmakeLine = `    ${sourcePath}`;
  const registryLine = `    KRATOS_REGISTER_${String(kind).toUpperCase()}(${qualifiedName});`;
  const bindingLine = `    py::class_<${qualifiedName}>(m, "${className}");`;
  const testLines = [
    `    KRATOS_TEST_CASE_IN_SUITE(${className}Test, ${testSuiteName})`,
    "    {",
    "        KRATOS_EXPECT_TRUE(true);",
    "    }",
  ];
  const testMacroRegex = new RegExp(`^KRATOS_TEST_CASE_IN_SUITE\\(\\s*${escapeRegex(className)}Test\\s*,`, "");

  // Stale expected-revision check.
  const expectedRows = expectedRevisions === null ? [] : ROLES.map(role => {
    const file = fileMap.get(targets[role].path) as { path: string; revision: string; text: string };
    const expected = expectedRevisions[targets[role].path];
    return { path: file.path, expectedRevision: expected, actualRevision: file.revision, matches: expected === file.revision };
  });
  const stalePaths = expectedRows.filter(row => !row.matches).map(row => row.path);
  const staleCheck = { checked: expectedRevisions !== null, ok: expectedRevisions === null ? null : stalePaths.length === 0, expectedRevisions: expectedRows, stalePaths };

  const markerIssues: ComponentRegistrationReport["markerIssues"] = [];
  const duplicateRegistrations: ComponentRegistrationReport["duplicateRegistrations"] = [];
  const proposedEdits: RegistrationEdit[] = [];
  const targetReports: RegistrationTargetReport[] = [];

  for (const role of ROLES) {
    const target = targets[role];
    const file = fileMap.get(target.path) as { path: string; revision: string; text: string };
    const lines = file.text.split(/\n/);
    const markerLineNumbers: number[] = [];
    for (let index = 0; index < lines.length; index++) {
      if (lines[index].trim() === target.marker.trim()) markerLineNumbers.push(index + 1);
    }
    const markerFound = markerLineNumbers.length > 0;
    const markerLine = markerLineNumbers.length > 0 ? markerLineNumbers[0] : null;
    const existingLineNumbers: number[] = [];
    for (let index = 0; index < lines.length; index++) {
      const trimmed = lines[index].trim();
      let found = false;
      if (role === "cmake") found = trimmed === cmakeLine.trim();
      else if (role === "registry") found = trimmed === registryLine.trim();
      else if (role === "binding") found = trimmed === bindingLine.trim();
      else found = testMacroRegex.test(trimmed);
      if (found) existingLineNumbers.push(index + 1);
    }
    const existingCount = existingLineNumbers.length;
    const registrationFound = existingCount > 0;
    const duplicateCount = Math.max(0, existingCount - 1);
    if (existingCount > 1) {
      duplicateRegistrations.push({ role, path: file.path, count: existingCount, lineNumbers: existingLineNumbers });
    }
    let edit: RegistrationEdit | null = null;
    let reason: string | null = null;
    if (!registrationFound) {
      if (markerLineNumbers.length === 0) {
        reason = `Marker "${target.marker}" was not found in "${file.path}".`;
        markerIssues.push({ role, path: file.path, marker: target.marker, foundCount: 0, reason });
      } else if (markerLineNumbers.length > 1) {
        reason = `Marker "${target.marker}" appears ${markerLineNumbers.length} times in "${file.path}" (lines ${markerLineNumbers.join(", ")}); exactly one insertion point is required.`;
        markerIssues.push({ role, path: file.path, marker: target.marker, foundCount: markerLineNumbers.length, reason });
      } else if (markerLine !== null) {
        const insertedLines = role === "test" ? [...testLines] : [role === "cmake" ? cmakeLine : role === "registry" ? registryLine : bindingLine];
        const before = markerLine > 1 ? lines[markerLine - 2] : null;
        const after = markerLine < lines.length ? lines[markerLine] : null;
        const previewLines = [`@@ ${file.path}:${markerLine} @@`];
        if (before !== null) previewLines.push(` ${before}`);
        previewLines.push(` ${lines[markerLine - 1]}`);
        for (const line of insertedLines) previewLines.push(`+${line}`);
        if (after !== null) previewLines.push(` ${after}`);
        edit = {
          role, path: file.path, marker: target.marker, markerLine, insertAfterLine: markerLine,
          insertedLines, insertedText: insertedLines.join("\n"), preview: previewLines.join("\n"),
        };
        proposedEdits.push(edit);
      }
    } else {
      reason = `Canonical ${role} registration already exists (${existingCount} occurrence(s)); no duplicate edit proposed.`;
    }
    targetReports.push({
      role, path: file.path, marker: target.marker, markerFound, markerLine, registrationFound,
      existingCount, existingLineNumbers, duplicateCount, edit, reason,
    });
  }

  // Build/load validation.
  const validationChecks: Array<{ name: string; passed: boolean; reason: string | null }> = [];
  const validationIssues: string[] = [];
  let validationReport: ComponentRegistrationReport["validation"];
  if (validationInput === null) {
    validationReport = {
      available: false, verified: false, buildStatus: null, buildId: null, loadStatus: null,
      loadedComponents: [], minimalCase: null, checks: [], issues: ["No build/load validation evidence supplied."],
    };
  } else {
    const buildOk = validationInput.build.status === "succeeded";
    const buildReason = buildOk ? null : validationInput.build.error ?? "Validation build failed.";
    validationChecks.push({ name: "build-succeeded", passed: buildOk, reason: buildReason });
    const minimalCaseOk = validationInput.load.minimalCase.trim().length > 0;
    validationChecks.push({ name: "minimal-case-declared", passed: minimalCaseOk, reason: minimalCaseOk ? null : "No minimal-case path was declared." });
    const loaded = validationInput.load.loadedComponents.includes(className)
      || validationInput.load.loadedComponents.includes(qualifiedName);
    let loadReason: string | null = null;
    if (validationInput.load.status !== "loaded") loadReason = validationInput.load.error ?? "Component load check failed.";
    else if (!loaded) loadReason = `Component "${className}" was not listed in loadedComponents (${validationInput.load.loadedComponents.join(", ")}).`;
    validationChecks.push({ name: "component-loaded", passed: validationInput.load.status === "loaded" && loaded, reason: loadReason });
    for (const check of validationChecks) if (!check.passed && check.reason) validationIssues.push(check.reason);
    validationReport = {
      available: true, verified: validationChecks.every(check => check.passed),
      buildStatus: validationInput.build.status, buildId: validationInput.build.buildId ?? null,
      loadStatus: validationInput.load.status, loadedComponents: validationInput.load.loadedComponents,
      minimalCase: validationInput.load.minimalCase, checks: validationChecks, issues: validationIssues,
    };
  }

  const blockers: string[] = [];
  let status: ComponentRegistrationReport["status"];
  let edits: RegistrationEdit[];
  if (staleCheck.ok === false) {
    status = "stale";
    for (const row of expectedRows) if (!row.matches) blockers.push(`Stale edit rejected: "${row.path}" expected revision "${row.expectedRevision}" but current is "${row.actualRevision}".`);
    edits = [];
  } else if (markerIssues.length > 0 || duplicateRegistrations.length > 0) {
    status = "blocked";
    for (const issue of markerIssues) blockers.push(issue.reason);
    for (const duplicate of duplicateRegistrations) blockers.push(`Duplicate ${duplicate.role} registration in "${duplicate.path}" appears ${duplicate.count} times (lines ${duplicate.lineNumbers.join(", ")}).`);
    edits = [];
  } else if (validationReport.available && !validationReport.verified) {
    status = "validation-failed";
    blockers.push(...validationIssues);
    edits = proposedEdits;
  } else if (targetReports.every(target => target.registrationFound)) {
    status = "already-registered";
    edits = [];
  } else {
    status = "ready";
    edits = proposedEdits;
  }
  const readyToApply = status === "ready";
  const idempotentNoop = status === "already-registered";

  const baseRevisions = ROLES.map(role => {
    const file = fileMap.get(targets[role].path) as { path: string; revision: string };
    return { path: file.path, revision: file.revision };
  });
  const rollbackPlan = {
    baseRevisions,
    steps: [
      ...baseRevisions.map(item => `Restore "${item.path}" from recorded base revision "${item.revision}" if the registration set must be undone.`),
      "Remove the inserted component registration lines after restoring; re-run this planner to confirm count 0 in every target.",
    ],
  };

  const existingRoleCount = targetReports.filter(target => target.registrationFound).length;
  const summary = {
    className, qualifiedName, application, kind,
    status, editCount: edits.length, existingRoleCount, duplicateRegistrationCount: duplicateRegistrations.length,
    markerIssueCount: markerIssues.length, staleCount: stalePaths.length,
    validationVerified: validationReport.available ? validationReport.verified : null,
  };
  const findings: string[] = [];
  findings.push(`Component registration for ${kind} "${className}" (${qualifiedName}) in application "${application}" / suite "${testSuiteName}": status ${status}; ${existingRoleCount}/4 registrations already present; ${edits.length} edit(s) proposed; stale=${stalePaths.length}, marker issues=${markerIssues.length}, duplicate registrations=${duplicateRegistrations.length}, validation=${validationReport.available ? (validationReport.verified ? "verified" : "failed") : "not supplied"}.`);
  for (const target of targetReports) {
    if (target.registrationFound) findings.push(`Target ${target.role} "${target.path}" already contains the canonical registration (${target.existingCount} occurrence(s) at lines ${target.existingLineNumbers.join(", ")}); no edit proposed.`);
    else if (target.edit !== null) findings.push(`Target ${target.role} "${target.path}" will insert after marker "${target.marker}" at line ${target.markerLine}:\n${target.edit.preview}`);
    else findings.push(`Target ${target.role} "${target.path}" cannot be edited: ${target.reason}`);
  }
  for (const duplicate of duplicateRegistrations) findings.push(`Duplicate registration blocker for ${duplicate.role} "${duplicate.path}": canonical line occurs ${duplicate.count} times at lines ${duplicate.lineNumbers.join(", ")}.`);
  for (const stale of blockers.filter(item => item.startsWith("Stale edit"))) findings.push(stale);
  if (validationReport.available) {
    findings.push(`Build/load validation (build ${validationReport.buildId ?? "unknown"}): build ${validationReport.buildStatus}, load ${validationReport.loadStatus}, minimal case ${validationReport.minimalCase}; component loaded=${validationReport.loadedComponents.includes(className) || validationReport.loadedComponents.includes(qualifiedName)}; verified=${validationReport.verified}.`);
    for (const issue of validationIssues) findings.push(`Validation issue: ${issue}`);
  } else findings.push("Build/load validation evidence was not supplied; the registration preview requires separate validation before applying.");
  if (status === "already-registered") findings.push("Repeated registration planning is idempotent: every canonical registration is already present and no duplicate insertion is proposed.");
  if (status === "stale") findings.push("Stale registration set rejected before applying: one or more target file revisions no longer match the reviewed expected revisions.");
  if (status === "blocked") findings.push("Registration set blocked: fix marker/duplicate issues before any edit can be applied.");
  if (status === "validation-failed") findings.push("Registration preview is withheld from apply until build and minimal-case load validation succeed.");
  findings.push("Draft only: per-file edits are previews for review; nothing was edited, built or loaded (applied=false, requiresReview=true, executionAllowed=false).");

  return {
    version: 1,
    component: { className, qualifiedName, application, kind, sourcePath, testSuiteName },
    targets: targetReports,
    edits,
    status,
    readyToApply,
    idempotentNoop,
    markerIssues,
    duplicateRegistrations,
    staleCheck,
    validation: validationReport,
    blockers,
    rollbackPlan,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Each target role (cmake, registry, binding, test) locates exactly one marker line (trimmed equality with marker or its default: "${DEFAULT_MARKERS.cmake}", "${DEFAULT_MARKERS.registry}", "${DEFAULT_MARKERS.binding}", "${DEFAULT_MARKERS.test}") and counts existing canonical registrations: CMake line "${cmakeLine.trim()}", registry line "${registryLine.trim()}", binding line "${bindingLine.trim()}", and test macro lines matching ^KRATOS_TEST_CASE_IN_SUITE(\\s*${className}Test\\s*, . If no registration exists and exactly one marker exists, an edit inserts the canonical lines immediately after the marker line with a contextual +/- preview; existing counts of 1 produce no edit and counts >1 produce duplicateRegistrations blockers. When expectedRevisions is supplied, every target file path must have an expected revision and any expected != actual file revision yields staleCheck.ok=false, status stale and no edits. status priority: stale (stale expected revisions) > blocked (missing/ambiguous markers for unregistered targets or duplicate registrations) > validation-failed (supplied build status must be succeeded, minimal case non-empty and load status loaded with loadedComponents including className or qualifiedName) > already-registered (all four target registrations already present, idempotentNoop=true) > ready. readyToApply is true only for ready; edits are the proposed per-target insert-after-marker edits (empty for stale/blocked/already-registered, preview retained for validation-failed). rollbackPlan records each target base revision for undo.`,
    assumptions: [
      "Component metadata, target paths/markers, file snapshots/revisions, expected revisions and build/load validation records are explicit caller-supplied values; the tool reads/writes no files, executes no CMake/compiler, loads no module and validates no actual source syntax.",
      "The generated lines are scaffold conventions tied to marker comments (CMake source path line, KRATOS_REGISTER_<KIND>(qualifiedName); registry macro, py::class_<qualifiedName>(m, \"className\") binding, and a KRATOS_TEST_CASE_IN_SUITE smoke test), not a full parse/rewrite of arbitrary Kratos CMakeLists/registry/binding/test files. Custom marker overrides change only the insertion anchor.",
      "Repeated planning is idempotent because existing canonical registrations are counted and no edit is emitted when one is already present; duplicate registrations are detected only by exact canonical line matches (test macro by className test-name pattern) and are blocked rather than automatically removed.",
      "Stale rejection requires expectedRevisions to cover all four target paths when supplied; any mismatch rejects the whole set (edits empty). Validation requires an explicit succeeded build, non-empty minimalCase and loaded status with the component listed (by className or qualifiedName); missing validation leaves status ready/preview but never claims validation passed.",
      "All edits are proposals for review (applied=false, requiresReview=true); rollback steps are advisory base-revision restoration guidance and the tool performs no write, journal or undo action.",
    ],
    exclusions: [
      "No source language parsing/compilation is performed: include paths, macro definitions, namespace placement, registration order, binding module variable name m, CMake target membership and actual test framework behavior are assumed to match the scaffold conventions/marker placement.",
      "No build environment, compiler discovery, minimal-case loading or plugin ABI verification is executed; supplied validation evidence is accepted as records and cannot prove that the exact generated edits were built or that the component actually loaded beyond the declared loadedComponents list.",
      "Marker comments must exist (or be supplied) exactly once for an unregistered target; files without markers, multiple insertion locations, registrations written with different macros/formatting or duplicate registrations with differing whitespace/namespace are not repaired automatically and may be missed/block.",
      "The tool does not apply edits, run CMake/tests, commit/rollback source changes or update existing registrations to new names; rollbackPlan only lists base revisions/steps for another executor.",
    ],
  };
}

export function componentRegistrationTool(): AppTool {
  return {
    name: "app__plan_component_registration",
    description:
      "Read-only complete-component registration planner over explicit source snapshots. Builds reviewable CMake, application-registry, Python-binding and test insert-after-marker edit previews with contextual diffs; detects already-present registrations so repeated planning is idempotent and blocks duplicates; rejects the set on stale expected revisions; evaluates optional build/minimal-case/load validation evidence; and reports blockers and rollback base revisions. Never writes files, builds, loads plugins or tests.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["component", "targets", "files"],
      properties: {
        component: {
          type: "object", additionalProperties: false, required: ["className", "application"],
          properties: {
            className: { type: "string", minLength: 1 }, application: { type: "string", minLength: 1 },
            kind: { type: "string", enum: ["process", "condition", "variable", "other"] },
            namespace: { type: "string", minLength: 1 }, sourcePath: { type: "string", minLength: 1 }, testSuiteName: { type: "string", minLength: 1 },
          },
        },
        targets: {
          type: "object", additionalProperties: false, required: ["cmake", "registry", "binding", "test"],
          properties: {
            cmake: { type: "object", additionalProperties: false, required: ["path"], properties: { path: { type: "string", minLength: 1 }, marker: { type: "string", minLength: 1 } } },
            registry: { type: "object", additionalProperties: false, required: ["path"], properties: { path: { type: "string", minLength: 1 }, marker: { type: "string", minLength: 1 } } },
            binding: { type: "object", additionalProperties: false, required: ["path"], properties: { path: { type: "string", minLength: 1 }, marker: { type: "string", minLength: 1 } } },
            test: { type: "object", additionalProperties: false, required: ["path"], properties: { path: { type: "string", minLength: 1 }, marker: { type: "string", minLength: 1 } } },
          },
        },
        files: {
          type: "array", minItems: 1, maxItems: 500,
          items: { type: "object", additionalProperties: false, required: ["path", "revision", "text"], properties: { path: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 }, text: { type: "string" } } },
        },
        expectedRevisions: { type: "object", additionalProperties: { type: "string", minLength: 1 } },
        validation: {
          type: "object", additionalProperties: false, required: ["build", "load"],
          properties: {
            build: fault("build"),
            load: fault("load"),
          },
        },
      },
    },
    invoke: async (args) => evaluateComponentRegistration(args as unknown as ComponentRegistrationOptions),
  };
}

function fault(kind: "build" | "load"): Record<string, unknown> {
  return kind === "build"
    ? {
      type: "object", additionalProperties: false, required: ["status"],
      properties: { status: { type: "string", enum: ["succeeded", "failed"] }, buildId: { type: "string", minLength: 1 }, error: { type: "string", minLength: 1 } },
    }
    : {
      type: "object", additionalProperties: false, required: ["status", "loadedComponents", "minimalCase"],
      properties: {
        status: { type: "string", enum: ["loaded", "failed"] },
        loadedComponents: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
        minimalCase: { type: "string", minLength: 1 }, error: { type: "string", minLength: 1 },
      },
    };
}
