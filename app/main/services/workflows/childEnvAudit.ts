/**
 * Child-process environment audit over explicit launch records
 * (pure, Electron-free; no processes spawned, no shells or runners launched).
 *
 * Reuses the app's pure externalProcessEnv stripping rules to compute the
 * expected environment per launch kind: external user programs (terminal,
 * solve, ssh, uv/uvx, Kratos/PDF MCP, installer, vendor CLI) strip Electron
 * switches always and packager/loader vars in packaged builds (including PATH
 * entries under APPDIR); Node MCP children keep the raw environment plus
 * ELECTRON_RUN_AS_NODE=1; hooks/project MCP files get the SDK minimal allowlist
 * after stripping, plus explicit overrides. Observations are compared by
 * keys/values, Windows uses a node-launch/recorded-keys strategy (no POSIX
 * env -u), localSolve requires a live-solve-receipt assertion (not just a
 * terminal shell), and a packaged self-test record plan is emitted. Nothing is
 * launched or written.
 */
import type { AppTool } from "../chat/appTools";
import { ELECTRON_VARS, LOADER_VARS, PACKAGER_VARS, externalProcessEnv } from "../childEnv";

export type ChildLaunchKind =
  | "terminal" | "localSolve" | "ssh" | "uv" | "uvx" | "kratosMcp" | "pdfMcp"
  | "uvInstaller" | "vendorCli" | "nodeMcp" | "hook" | "projectMcp";
export type ChildEnvPlatform = "linux" | "windows" | "macos";
export type ChildEnvProbe = "env-u" | "node-launch" | "live-solve-receipt" | "recorded-keys";
export type ChildEnvObservationStatus = "passed" | "failed" | "missing";

const LAUNCH_KINDS: ChildLaunchKind[] = [
  "terminal", "localSolve", "ssh", "uv", "uvx", "kratosMcp", "pdfMcp",
  "uvInstaller", "vendorCli", "nodeMcp", "hook", "projectMcp",
];
const EXTERNAL_KINDS = new Set<ChildLaunchKind>([
  "terminal", "localSolve", "ssh", "uv", "uvx", "kratosMcp", "pdfMcp", "uvInstaller", "vendorCli",
]);
const MINIMAL_KINDS = new Set<ChildLaunchKind>(["hook", "projectMcp"]);
const PLATFORMS: ChildEnvPlatform[] = ["linux", "windows", "macos"];
const PROBES: ChildEnvProbe[] = ["env-u", "node-launch", "live-solve-receipt", "recorded-keys"];
const OBS_STATUSES: ChildEnvObservationStatus[] = ["passed", "failed", "missing"];
const MINIMAL_ENV_KEYS: Record<ChildEnvPlatform, string[]> = {
  linux: ["HOME", "LOGNAME", "PATH", "SHELL", "TERM", "USER"],
  macos: ["HOME", "LOGNAME", "PATH", "SHELL", "TERM", "USER"],
  windows: ["APPDATA", "HOMEDRIVE", "HOMEPATH", "LOCALAPPDATA", "PATH", "PROCESSOR_ARCHITECTURE", "SYSTEMDRIVE", "SYSTEMROOT", "TEMP", "USERNAME", "USERPROFILE"],
};
const ALL_FORBIDDEN_NAMES = new Set<string>([...ELECTRON_VARS, ...LOADER_VARS, ...PACKAGER_VARS]);

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function parseEnvRecord(value: unknown, path: string, maxEntries = 2000): Record<string, string> {
  if (!isObject(value)) throw new Error(`${path} must be an object mapping environment variable names to strings.`);
  const entries = Object.entries(value);
  if (entries.length > maxEntries) throw new Error(`${path} is limited to ${maxEntries} environment variables.`);
  const out: Record<string, string> = {};
  for (const [key, item] of entries) {
    if (!key.trim() || key.length > 500) throw new Error(`${path} contains an invalid environment variable name.`);
    if (typeof item !== "string" || item.length > 100000) throw new Error(`${path}.${key} must be a string up to 100000 characters.`);
    out[key] = item;
  }
  return out;
}
function parseObservation(value: unknown, path: string): ParsedObservation | null {
  if (value === undefined || value === null) return null;
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  if (!PROBES.includes(value.probe as ChildEnvProbe)) throw new Error(`${path}.probe must be env-u, node-launch, live-solve-receipt or recorded-keys.`);
  if (!OBS_STATUSES.includes(value.status as ChildEnvObservationStatus)) throw new Error(`${path}.status must be passed, failed or missing.`);
  let liveSolve: boolean | null = null;
  if (value.liveSolve !== undefined) {
    if (typeof value.liveSolve !== "boolean") throw new Error(`${path}.liveSolve must be a boolean.`);
    liveSolve = value.liveSolve;
  }
  let observedEnv: Record<string, string> | null = null;
  if (value.observedEnv !== undefined) observedEnv = parseEnvRecord(value.observedEnv, `${path}.observedEnv`);
  let observedKeys: string[] | null = null;
  if (value.observedKeys !== undefined) {
    if (!Array.isArray(value.observedKeys) || value.observedKeys.length > 4000) throw new Error(`${path}.observedKeys must be an array of up to 4000 environment variable names.`);
    const seen = new Set<string>();
    observedKeys = [];
    for (let index = 0; index < value.observedKeys.length; index++) {
      const key = nonEmpty(value.observedKeys[index], `${path}.observedKeys[${index}]`, 500);
      if (!seen.has(key)) { seen.add(key); observedKeys.push(key); }
    }
  }
  return { probe: value.probe as ChildEnvProbe, status: value.status as ChildEnvObservationStatus, liveSolve, observedEnv, observedKeys };
}

interface ParsedObservation {
  probe: ChildEnvProbe; status: ChildEnvObservationStatus; liveSolve: boolean | null;
  observedEnv: Record<string, string> | null; observedKeys: string[] | null;
}
interface ParsedLaunch {
  id: string; kind: ChildLaunchKind; overrides: Record<string, string>; observation: ParsedObservation | null;
}

export interface ChildEnvLaunchReport {
  id: string;
  kind: ChildLaunchKind;
  category: "external-user-program" | "node-mcp" | "sdk-minimal";
  expectedEnv: Record<string, string>;
  strippedFromParent: string[];
  expectedKeys: string[];
  preservedByDesign: boolean;
  overrides: Record<string, string>;
  overrideIssues: string[];
  observation: {
    present: boolean; probe: ChildEnvProbe | null; status: ChildEnvObservationStatus | null;
    liveSolve: boolean | null; valuesChecked: boolean; keysChecked: boolean;
    keysMatch: boolean | null; envMatch: boolean | null;
    missingExpectedKeys: string[]; valueMismatches: Array<{ key: string; expected: string; observed: string }>;
    forbiddenPresent: string[]; unexpectedKeys: string[];
    issues: string[];
  };
  issues: string[];
  passed: boolean;
}

export interface ChildEnvOptions {
  packaged: boolean;
  platform: ChildEnvPlatform;
  arch?: string;
  parentEnv: Record<string, string>;
  launches: Array<{
    id: string;
    kind: ChildLaunchKind;
    overrides?: Record<string, string>;
    observation?: {
      probe: ChildEnvProbe;
      status: ChildEnvObservationStatus;
      liveSolve?: boolean;
      observedEnv?: Record<string, string>;
      observedKeys?: string[];
    };
  }>;
}

export interface ChildEnvReport {
  version: 1;
  packaged: boolean;
  platform: ChildEnvPlatform;
  arch: string;
  selfTestRecord: {
    file: string;
    platform: ChildEnvPlatform; arch: string;
    injectedVars: string[];
    strippedNames: string[];
    survivingNames: string[];
    recommendedProbe: "env-u" | "node-launch";
    liveSolveAssertion: string;
  };
  launches: ChildEnvLaunchReport[];
  summary: {
    launches: number; passed: number; failed: number;
    liveSolveChecked: boolean; localSolveLaunchCount: number;
    windowsProbeStrategy: "node-launch-or-recorded-keys" | "env-u-or-node-launch";
    passedLaunchIds: string[]; failedLaunchIds: string[];
  };
  status: "verified" | "gaps";
  blockers: string[];
  requiresReview: true; applied: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateChildEnv(options: ChildEnvOptions): ChildEnvReport {
  if (!isObject(options)) throw new Error("Child-env audit arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (typeof opts.packaged !== "boolean") throw new Error("packaged must be a boolean.");
  const packaged = opts.packaged;
  if (!PLATFORMS.includes(opts.platform as ChildEnvPlatform)) throw new Error("platform must be linux, windows or macos.");
  const platform = opts.platform as ChildEnvPlatform;
  const arch = opts.arch === undefined ? "x64" : nonEmpty(opts.arch, "arch", 50);
  const parentEnv = parseEnvRecord(opts.parentEnv, "parentEnv");
  if (!Array.isArray(opts.launches) || opts.launches.length < 1 || opts.launches.length > 50) throw new Error("launches must be an array of 1 to 50 entries.");
  const launches: ParsedLaunch[] = [];
  const launchIds = new Set<string>();
  for (let index = 0; index < opts.launches.length; index++) {
    const raw = opts.launches[index];
    const path = `launches[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (launchIds.has(id)) throw new Error(`Duplicate launch id "${id}".`);
    launchIds.add(id);
    if (!LAUNCH_KINDS.includes(raw.kind as ChildLaunchKind)) throw new Error(`${path}.kind must be one of ${LAUNCH_KINDS.join(", ")}.`);
    const overrides = raw.overrides === undefined ? {} : parseEnvRecord(raw.overrides, `${path}.overrides`, 200);
    launches.push({ id, kind: raw.kind as ChildLaunchKind, overrides, observation: parseObservation(raw.observation, `${path}.observation`) });
  }
  const pathSeparator = platform === "windows" ? ";" : ":";
  const rawSanitized = externalProcessEnv(parentEnv, { packaged, pathSeparator }) as Record<string, string>;
  const strippedNames = Object.keys(parentEnv).filter(key => !(key in rawSanitized)).sort();
  const survivingNames = Object.keys(parentEnv).filter(key => key in rawSanitized).sort();

  const reports: ChildEnvLaunchReport[] = [];
  let liveSolveChecked = false;
  let localSolveLaunchCount = 0;
  for (const launch of launches) {
    const isExternal = EXTERNAL_KINDS.has(launch.kind);
    const isNodeMcp = launch.kind === "nodeMcp";
    const isMinimal = MINIMAL_KINDS.has(launch.kind);
    const category: ChildEnvLaunchReport["category"] = isExternal ? "external-user-program" : isNodeMcp ? "node-mcp" : "sdk-minimal";
    const forbiddenNames = new Set<string>(ELECTRON_VARS);
    if (packaged) { for (const name of LOADER_VARS) forbiddenNames.add(name); for (const name of PACKAGER_VARS) forbiddenNames.add(name); }
    const overrideIssues: string[] = [];
    let baseExpected: Record<string, string>;
    if (isExternal) {
      baseExpected = { ...rawSanitized };
    } else if (isNodeMcp) {
      baseExpected = { ...parentEnv };
    } else {
      baseExpected = {};
      const allowed = new Set(MINIMAL_ENV_KEYS[platform]);
      for (const [key, value] of Object.entries(rawSanitized)) if (allowed.has(key)) baseExpected[key] = value;
    }
    if (isExternal || isMinimal) {
      for (const overrideKey of Object.keys(launch.overrides)) {
        if (forbiddenNames.has(overrideKey)) overrideIssues.push(`Overrides reintroduce stripped variable "${overrideKey}" for ${category} launch.`);
      }
    }
    if (isNodeMcp && launch.overrides.ELECTRON_RUN_AS_NODE !== undefined && launch.overrides.ELECTRON_RUN_AS_NODE !== "1") {
      overrideIssues.push(`nodeMcp override sets ELECTRON_RUN_AS_NODE to "${launch.overrides.ELECTRON_RUN_AS_NODE}" instead of "1".`);
    }
    const expectedEnv: Record<string, string> = { ...baseExpected, ...launch.overrides };
    if (isNodeMcp) expectedEnv.ELECTRON_RUN_AS_NODE = "1";
    const strippedFromParent = Object.keys(parentEnv).filter(key => !(key in baseExpected)).sort();
    const expectedKeys = Object.keys(expectedEnv).sort();

    const obs = launch.observation;
    const obsIssues: string[] = [];
    let probe: ChildEnvProbe | null = null;
    let status: ChildEnvObservationStatus | null = null;
    let liveSolve: boolean | null = null;
    let keysChecked = false;
    let valuesChecked = false;
    let keysMatch: boolean | null = null;
    let envMatch: boolean | null = null;
    let missingExpectedKeys: string[] = [];
    let valueMismatches: Array<{ key: string; expected: string; observed: string }> = [];
    let forbiddenPresent: string[] = [];
    let unexpectedKeys: string[] = [];
    const liveSolveProbe = obs?.probe === "live-solve-receipt" && obs?.status === "passed" && obs?.liveSolve === true;
    if (launch.kind === "localSolve") {
      localSolveLaunchCount++;
      if (liveSolveProbe) liveSolveChecked = true;
    }
    const launchIssues: string[] = [...overrideIssues];
    if (obs === null) {
      obsIssues.push(`No recorded observation for launch "${launch.id}"; expected environment is planned only.`);
      launchIssues.push(...obsIssues);
    } else {
      probe = obs.probe; status = obs.status; liveSolve = obs.liveSolve;
      if (obs.status !== "passed") obsIssues.push(`Observation status is "${obs.status}" not passed.`);
      if (platform === "windows" && obs.probe === "env-u") {
        obsIssues.push("Windows has no POSIX env -u; assert absence with a node-launch probe or recorded observedKeys instead.");
      }
      if (launch.kind === "localSolve") {
        if (obs.liveSolve !== true) obsIssues.push("Live solve environment was not asserted; a terminal-shell check is insufficient for localSolve.");
        if (obs.probe !== "live-solve-receipt") obsIssues.push('localSolve observation must use probe "live-solve-receipt".');
      }
      const hasEnv = obs.observedEnv !== null;
      const hasKeys = obs.observedKeys !== null;
      if (!hasEnv && !hasKeys) {
        obsIssues.push("Observation has neither observedEnv nor observedKeys; cannot verify.");
      } else if (hasEnv || hasKeys) {
        keysChecked = true;
        const observedKeysSet = new Set(hasEnv ? Object.keys(obs.observedEnv as Record<string, string>) : (obs.observedKeys as string[]));
        missingExpectedKeys = expectedKeys.filter(key => !observedKeysSet.has(key));
        forbiddenPresent = Array.from(forbiddenNames).filter(name => !(name in expectedEnv) && observedKeysSet.has(name)).sort();
        unexpectedKeys = Array.from(observedKeysSet).filter(key => !(key in expectedEnv)).sort();
        if (hasEnv) {
          valuesChecked = true;
          const observedEnv = obs.observedEnv as Record<string, string>;
          valueMismatches = expectedKeys.filter(key => key in observedEnv && observedEnv[key] !== expectedEnv[key]).map(key => ({ key, expected: expectedEnv[key], observed: observedEnv[key] }));
        }
        keysMatch = missingExpectedKeys.length === 0 && forbiddenPresent.length === 0;
        envMatch = hasEnv ? keysMatch && valueMismatches.length === 0 : null;
        if (missingExpectedKeys.length > 0) obsIssues.push(`Observed environment is missing expected key(s): ${missingExpectedKeys.join(", ")}.`);
        if (forbiddenPresent.length > 0) obsIssues.push(`Stripped variable(s) still present in observed environment: ${forbiddenPresent.join(", ")}.`);
        for (const mismatch of valueMismatches) obsIssues.push(`Observed value for "${mismatch.key}" ("${mismatch.observed}") differs from expected ("${mismatch.expected}").`);
      }
      launchIssues.push(...obsIssues);
    }
    const passed = launchIssues.length === 0;
    reports.push({
      id: launch.id, kind: launch.kind, category, expectedEnv, strippedFromParent, expectedKeys,
      preservedByDesign: isNodeMcp, overrides: launch.overrides, overrideIssues,
      observation: {
        present: obs !== null, probe, status, liveSolve, valuesChecked, keysChecked,
        keysMatch, envMatch, missingExpectedKeys, valueMismatches, forbiddenPresent, unexpectedKeys, issues: obsIssues,
      },
      issues: launchIssues, passed,
    });
  }
  const blockers: string[] = [];
  if (localSolveLaunchCount === 0) blockers.push("No localSolve launch recorded; the audit must assert the environment handed to a live solve, not only a terminal shell.");
  for (const report of reports) {
    if (report.passed) continue;
    for (const issue of report.issues) blockers.push(`${report.id}: ${issue}`);
  }
  const status: ChildEnvReport["status"] = blockers.length === 0 ? "verified" : "gaps";
  const injectedVars = Object.keys(parentEnv).filter(key => ALL_FORBIDDEN_NAMES.has(key)).sort();
  const selfTestRecord = {
    file: `test-results/packaged-env-${platform}-${arch}.json`,
    platform, arch, injectedVars, strippedNames, survivingNames,
    recommendedProbe: (platform === "windows" ? "node-launch" : "env-u") as "env-u" | "node-launch",
    liveSolveAssertion: "A localSolve launch must be observed with a passed live-solve-receipt (liveSolve=true) and matching expected keys/values; a terminal-shell check alone is insufficient.",
  };
  const passedLaunches = reports.filter(report => report.passed).length;
  const summary = {
    launches: reports.length, passed: passedLaunches, failed: reports.length - passedLaunches,
    liveSolveChecked, localSolveLaunchCount,
    windowsProbeStrategy: (platform === "windows" ? "node-launch-or-recorded-keys" : "env-u-or-node-launch") as "node-launch-or-recorded-keys" | "env-u-or-node-launch",
    passedLaunchIds: reports.filter(report => report.passed).map(report => report.id),
    failedLaunchIds: reports.filter(report => !report.passed).map(report => report.id),
  };

  const findings: string[] = [];
  findings.push(`Child-process environment audit (${platform}/${arch}, packaged=${packaged}): ${reports.length} launch(es), ${passedLaunches} passed, ${reports.length - passedLaunches} failed; liveSolveChecked=${liveSolveChecked}, localSolve launches=${localSolveLaunchCount}; status ${status}. Windows-safe probe strategy: ${summary.windowsProbeStrategy}.`);
  findings.push(`Package self-test record plan: file "${selfTestRecord.file}", recommendedProbe "${selfTestRecord.recommendedProbe}", injectedVars [${injectedVars.join(", ") || "none"}], strippedNames [${strippedNames.join(", ") || "none"}], survivingNames [${survivingNames.join(", ") || "none"}].`);
  for (const report of reports) {
    findings.push(`Launch "${report.id}" (${report.kind}, ${report.category}): ${report.passed ? "passed" : "failed"}; expected keys [${report.expectedKeys.join(", ") || "none"}], stripped from parent [${report.strippedFromParent.join(", ") || "none"}], overrides [${Object.keys(report.overrides).join(", ") || "none"}], observation probe=${report.observation.probe ?? "none"} status=${report.observation.status ?? "none"} liveSolve=${report.observation.liveSolve ?? "none"} keysMatch=${report.observation.keysMatch ?? "none"} envMatch=${report.observation.envMatch ?? "none"} missingExpectedKeys=[${report.observation.missingExpectedKeys.join(", ") || "none"}] forbiddenPresent=[${report.observation.forbiddenPresent.join(", ") || "none"}] valueMismatches=${report.observation.valueMismatches.length} unexpectedKeys=[${report.observation.unexpectedKeys.join(", ") || "none"}].`);
    for (const issue of report.issues) findings.push(`Issue for "${report.id}": ${issue}`);
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no process, shell, solver, MCP server, installer or vendor CLI was launched; expected environments are computed from the supplied parent environment and recorded observations are verified as declarations (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, packaged, platform, arch, selfTestRecord, launches: reports, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `parentEnv is copied per launch kind. External user-program kinds (${Array.from(EXTERNAL_KINDS).join(", ")}) use externalProcessEnv(parentEnv, {packaged, pathSeparator}) which deletes ELECTRON_VARS always, and in packaged builds deletes LOADER_VARS and PACKAGER_VARS including APPDIR and removes PATH entries starting with APPDIR using ":" on POSIX or ";" on Windows; overrides are merged after stripping, and any override reintroducing a forbidden (stripped) variable is an issue. nodeMcp keeps the raw parent environment plus overrides and forces ELECTRON_RUN_AS_NODE=1 (override to another value is an issue); it preserves packager/loader vars by design. hook/projectMcp apply externalProcessEnv then keep only the SDK minimal allowlist (${MINIMAL_ENV_KEYS.linux.join(",")} POSIX; ${MINIMAL_ENV_KEYS.windows.join(",")} Windows) plus overrides; forbidden-variable overrides are issues. strippedFromParent = parent keys absent from base expected before overrides; strippedNames/survivingNames summarize the external sanitized env; injectedVars are parent keys in ELECTRON_VARS/LOADER_VARS/PACKAGER_VARS. For each observation: status must be passed; Windows rejects probe env-u (use node-launch/live-solve-receipt/recorded-keys); localSolve requires liveSolve=true and probe live-solve-receipt; observedEnv or observedKeys must be supplied. With observedEnv, keysChecked/valuesChecked compare all expected keys and values (missing expected keys, mismatched values, forbidden stripped names absent from expected but present in observed are issues); unexpected extra keys are listed but allowed. With observedKeys only, keysChecked compares missing expected keys and forbidden names; envMatch=null and valuesChecked=false. Overrides count as issues independently. blockers list each failed launch issue plus a missing localSolve launch; status verified only when blockers is empty and liveSolveChecked is true (no failed launches plus a passing localSolve live-solve-receipt); selfTestRecord.file is test-results/packaged-env-<platform>-<arch>.json. Nothing is spawned or written.`,
    assumptions: [
      "Packaged flag, platform/arch, parent environment, launch definitions (kind/overrides) and observation records (probe method, status, observedEnv or observedKeys, liveSolve flag) are explicit caller-supplied snapshots; the tool spawns no process or shell, runs no solver/MCP/installer, reads no test-results file and writes no record.",
      "External-process stripping reuses services/childEnv.ts's pure externalProcessEnv with the explicit packaged flag and platform pathSeparator; process.env mutation/global packagedBuild state is never touched. Variable names are matched case-sensitively as supplied (Windows environment case-folding is not simulated).",
      "Environment values are treated as opaque strings; PATH entries under APPDIR are filtered by prefix for external/minimal sanitized envs, but no other path normalization, delimiter escaping or variable expansion is performed. Unexpected extra observed keys (for example shell-added PWD/SHLVL/_ ) are reported but allowed.",
      "Overrides are applied after base sanitization (used for launcher-specific additions such as MCP env values, KKSS_HOOK_EVENT/KKSS_PROJECT_ROOT or nodeMcp ELECTRON_RUN_AS_NODE); external/minimal overrides that reintroduce stripped Electron/packager/loader names and nodeMcp overrides setting ELECTRON_RUN_AS_NODE to something other than 1 are issues.",
      "Windows has no POSIX env -u assertion in this model, so env-u probes on windows are refused and node-launch/live-solve-receipt/recorded-keys key probes are the accepted strategy; localSolve requires a live-solve-receipt observation with liveSolve=true rather than a terminal / env-u probe, reflecting the remaining live-solve assertion gap.",
      "Observed keys-only records verify presence/absence of expected/stripped names without values; observedEnv records additionally verify exact string equality for all expected keys. Extra observed keys are listed and allowed because shell/runtime probes may add keys. The self-test record plan names the per-platform file but the tool does not read or write it.",
    ],
    exclusions: [
      "No actual child process launch, shell invocation, terminal env-u probe, live solver run, MCP server start, uv installer or vendor CLI call occurs; all observations are trusted declarations and cannot prove runtime behavior beyond the supplied keys/values.",
      "No filesystem/registry environment inspection, Windows API environment reading, case-insensitive key folding, PATH canonicalization, symlink resolution or value redaction/secret detection occurs; parentEnv values are echoed in expectedEnv.",
      "No record file is read/written/validated against test-results, and the packaged self-test itself is not executed; the recommended file path and strategy are advisory output only.",
      "No automatic fixing of launch definitions, override pruning, env propagation across processes or shell syntax quoting is performed; callers must apply fixes and rerun observations externally.",
    ],
  };
}

export function childEnvAuditTool(): AppTool {
  return {
    name: "app__run_child_env_audit",
    description:
      "Read-only child-process environment audit over explicit launch definitions and observations. Computes expected environments using the app's externalProcessEnv stripping rules (Electron switches always, packaged packager/loader vars and APPDIR PATH entries), distinguishes external user programs, raw-environment Node MCP children and SDK-minimal hooks/project MCP launches, validates override safety, checks observed env keys/values and stripped-variable absence, enforces Windows-safe probes (no POSIX env-u) and a live-solve-receipt assertion for localSolve, and emits a per-platform packaged self-test record plan. Never spawns processes, runs solvers or writes files.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["packaged", "platform", "parentEnv", "launches"],
      properties: {
        packaged: { type: "boolean" }, platform: { type: "string", enum: ["linux", "windows", "macos"] },
        arch: { type: "string", minLength: 1 },
        parentEnv: { type: "object", additionalProperties: { type: "string" } },
        launches: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["id", "kind"],
            properties: {
              id: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["terminal", "localSolve", "ssh", "uv", "uvx", "kratosMcp", "pdfMcp", "uvInstaller", "vendorCli", "nodeMcp", "hook", "projectMcp"] },
              overrides: { type: "object", additionalProperties: { type: "string" } },
              observation: {
                type: "object", additionalProperties: false, required: ["probe", "status"],
                properties: {
                  probe: { type: "string", enum: ["env-u", "node-launch", "live-solve-receipt", "recorded-keys"] },
                  status: { type: "string", enum: ["passed", "failed", "missing"] },
                  liveSolve: { type: "boolean" },
                  observedEnv: { type: "object", additionalProperties: { type: "string" } },
                  observedKeys: { type: "array", maxItems: 4000, items: { type: "string", minLength: 1 } },
                },
              },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateChildEnv(args as unknown as ChildEnvOptions),
  };
}
