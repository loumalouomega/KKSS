/**
 * Build identity and full-checkout acceptance audit over explicit records
 * (pure, Electron-free; no filesystem, build or library loading).
 *
 * Records source revisions, local changes, compiler, CMake cache inputs,
 * enabled applications, Python ABI and loaded library paths in a canonical
 * identity digest, compares them with expected values using redacted paths in
 * mismatch messages, evaluates clean/incremental build evidence per platform
 * (including MSVC discovery on Windows and custom-application matching), and
 * catches a deliberately shadowed module before solving. Missing or
 * mismatching evidence requests a confirmed rebuild; nothing is built or run.
 */
import { createHash } from "node:crypto";
import type { AppTool } from "../chat/appTools";

export type BuildPlatform = "linux" | "macos" | "windows";
export interface BuildIdentityRecordInput {
  sourceRevision: string;
  localChanges?: Array<{ path: string; digest?: string; summary?: string }>;
  compiler?: { id?: string; version?: string; target?: string; generator?: string };
  cmakeCache?: Record<string, string>;
  enabledApplications?: string[];
  pythonAbi?: string;
  loadedLibraries?: Array<{ name?: string; path: string; sha256?: string }>;
  platform?: BuildPlatform;
  customApplication?: string;
}
export interface BuildExpectedInput {
  sourceRevision?: string;
  compiler?: { id?: string; version?: string };
  cmakeCache?: Record<string, string>;
  enabledApplications?: string[];
  pythonAbi?: string;
  platform?: BuildPlatform;
}
export interface BuildAttemptInput {
  id?: string;
  kind: "clean" | "incremental";
  platform: BuildPlatform;
  sourceRevision: string;
  customApplication?: string;
  outcome: "succeeded" | "failed" | "skipped";
  durationSeconds?: number;
  compilerEvidence?: {
    id?: string; version?: string;
    msvcDiscovery?: { found?: boolean; toolchain?: string; sdkVersion?: string; vswherePath?: string };
  };
  notes?: string;
}
export interface BuildShadowInput { moduleName?: string; expectedModulePath: string; observedModulePath: string; }
export interface BuildIdentityOptions {
  record: BuildIdentityRecordInput;
  expected?: BuildExpectedInput;
  attempts?: BuildAttemptInput[];
  shadow?: BuildShadowInput;
  acceptance?: {
    requireCleanAndIncremental?: boolean;
    platforms?: BuildPlatform[];
    customApplication?: string;
    requireMsvcDiscoveryOnWindows?: boolean;
    requireCompleteRecord?: boolean;
  };
  redaction?: { homeDirectory?: string; roots?: string[] };
}

export interface BuildMismatch { field: string; expected: string; recorded: string; reason: string; }
export interface BuildIdentityReport {
  version: 1;
  identity: {
    identityDigest: string;
    sourceRevision: string;
    localChanges: Array<{ path: string; digest: string | null; summary: string | null; redacted: boolean }>;
    localChangesCount: number;
    dirtySourceTree: boolean;
    compiler: { id: string | null; version: string | null; target: string | null; generator: string | null } | null;
    cmakeCache: Record<string, string>;
    enabledApplications: string[];
    pythonAbi: string | null;
    platform: BuildPlatform | null;
    customApplication: string | null;
    loadedLibraries: Array<{ name: string | null; path: string; redacted: boolean; sha256: string | null }>;
  };
  recordCompleteness: { complete: boolean; gaps: string[] };
  expectedComparison: {
    expectedSupplied: boolean;
    matches: boolean | null;
    mismatches: BuildMismatch[];
  };
  shadow: {
    checked: boolean;
    moduleName: string | null;
    expectedModulePath: string | null;
    observedModulePath: string | null;
    pathsEqual: boolean | null;
    detected: boolean;
    beforeSolveReady: boolean;
    reason: string;
  };
  buildAcceptance: {
    required: boolean;
    platforms: BuildPlatform[];
    customApplication: string | null;
    requireMsvcDiscoveryOnWindows: boolean;
    attemptsSupplied: number;
    perPlatform: Array<{
      platform: BuildPlatform;
      clean: { found: boolean; attemptId: string | null; outcome: string | null; customApplication: string | null };
      incremental: { found: boolean; attemptId: string | null; outcome: string | null; customApplication: string | null };
      bothPassed: boolean;
      msvcDiscovery: { required: boolean; found: boolean; toolchain: string | null; sdkVersion: string | null; reason: string | null };
      passed: boolean;
      reasons: string[];
    }>;
    allPlatformsPassed: boolean;
    satisfied: boolean;
    rejectedAttempts: Array<{ attemptId: string; reason: string }>;
  };
  acceptancePassed: boolean;
  requiresConfirmedRebuild: boolean;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const PLATFORMS: BuildPlatform[] = ["linux", "macos", "windows"];
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

function parseString(value: unknown, path: string, maxLength = 1000): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function parseOptionalString(value: unknown, path: string, maxLength = 1000): string | null {
  if (value === undefined || value === null) return null;
  return parseString(value, path, maxLength);
}
function parseStringArray(value: unknown, path: string, maxItems = 5000): string[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be an array of strings.`);
  if (value.length > maxItems) throw new Error(`${path} is limited to ${maxItems} entries.`);
  return value.map((item, index) => parseString(item, `${path}[${index}]`, 500));
}
function parseCache(value: unknown, path: string): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} must be an object of string values.`);
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length > 500) throw new Error(`${path} is limited to 500 entries.`);
  const out: Record<string, string> = {};
  for (const key of keys) {
    if (!key.trim()) throw new Error(`${path} contains an empty cache key.`);
    if (typeof record[key] !== "string") throw new Error(`${path}.${key} must be a string.`);
    out[key] = record[key] as string;
  }
  return out;
}
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(",")}}`;
}
function normalizePath(value: string, platform: BuildPlatform | null): string {
  let out = value.replace(/\\/g, "/").replace(/\/+$/, "");
  if (out === "") out = "/";
  return platform === "windows" ? out.toLowerCase() : out;
}

export function evaluateBuildIdentity(options: BuildIdentityOptions): BuildIdentityReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Build-identity arguments must be an object.");
  const rawRecord = options.record;
  if (!rawRecord || typeof rawRecord !== "object" || Array.isArray(rawRecord)) throw new Error("record must be an object.");
  const rr = rawRecord as unknown as Record<string, unknown>;
  const sourceRevision = parseString(rr.sourceRevision, "record.sourceRevision", 200);
  let localChanges: Array<{ path: string; digest: string | null; summary: string | null }> = [];
  if (rr.localChanges !== undefined) {
    if (!Array.isArray(rr.localChanges)) throw new Error("record.localChanges must be an array when given.");
    if (rr.localChanges.length > 500) throw new Error("record.localChanges is limited to 500 entries.");
    localChanges = rr.localChanges.map((raw, index) => {
      const path = `record.localChanges[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const cr = raw as unknown as Record<string, unknown>;
      return { path: parseString(cr.path, `${path}.path`, 1000), digest: parseOptionalString(cr.digest, `${path}.digest`, 300), summary: parseOptionalString(cr.summary, `${path}.summary`, 400) };
    });
  }
  let compiler: { id: string | null; version: string | null; target: string | null; generator: string | null } | null = null;
  if (rr.compiler !== undefined) {
    if (!rr.compiler || typeof rr.compiler !== "object" || Array.isArray(rr.compiler)) throw new Error("record.compiler must be an object when given.");
    const cr = rr.compiler as unknown as Record<string, unknown>;
    compiler = {
      id: parseOptionalString(cr.id, "record.compiler.id", 120),
      version: parseOptionalString(cr.version, "record.compiler.version", 160),
      target: parseOptionalString(cr.target, "record.compiler.target", 160),
      generator: parseOptionalString(cr.generator, "record.compiler.generator", 160),
    };
  }
  const cmakeCache = rr.cmakeCache === undefined ? {} : parseCache(rr.cmakeCache, "record.cmakeCache");
  const hasCmakeCache = rr.cmakeCache !== undefined;
  const enabledApplications = rr.enabledApplications === undefined ? [] : parseStringArray(rr.enabledApplications, "record.enabledApplications", 500);
  const hasEnabledApplications = rr.enabledApplications !== undefined;
  const pythonAbi = parseOptionalString(rr.pythonAbi, "record.pythonAbi", 120);
  let loadedLibraries: Array<{ name: string | null; path: string; sha256: string | null }> = [];
  const rawLoaded = rr.loadedLibraries;
  if (rawLoaded !== undefined) {
    if (!Array.isArray(rawLoaded)) throw new Error("record.loadedLibraries must be an array when given.");
    if (rawLoaded.length > 5000) throw new Error("record.loadedLibraries is limited to 5000 entries.");
    loadedLibraries = rawLoaded.map((raw, index) => {
      const path = `record.loadedLibraries[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const lr = raw as unknown as Record<string, unknown>;
      return { name: parseOptionalString(lr.name, `${path}.name`, 200), path: parseString(lr.path, `${path}.path`, 1000), sha256: parseOptionalString(lr.sha256, `${path}.sha256`, 200) };
    });
  }
  let platform: BuildPlatform | null = null;
  if (rr.platform !== undefined) {
    if (!PLATFORMS.includes(rr.platform as BuildPlatform)) throw new Error("record.platform must be linux, macos or windows.");
    platform = rr.platform as BuildPlatform;
  }
  const customApplication = parseOptionalString(rr.customApplication, "record.customApplication", 200);

  // Redaction helper: roots first (more specific), then home -> "~".
  if (options.redaction !== undefined && (!options.redaction || typeof options.redaction !== "object" || Array.isArray(options.redaction))) throw new Error("redaction must be an object when given.");
  const home = parseOptionalString(options.redaction?.homeDirectory, "redaction.homeDirectory", 1000);
  const roots = options.redaction?.roots === undefined ? [] : parseStringArray(options.redaction.roots, "redaction.roots", 100);
  const cleanRoots = roots.map(root => root.replace(/[\\/]+$/, "")).filter(Boolean).sort((a, b) => b.length - a.length);
  const cleanHome = home ? home.replace(/[\\/]+$/, "") : null;
  const redactText = (text: string): string => {
    let out = text;
    for (const root of cleanRoots) {
      if (out === root) return "<root>";
      if (out.startsWith(`${root}/`) || out.startsWith(`${root}\\`)) {
        const rest = out.slice(root.length);
        out = `<root>${rest}`;
      }
    }
    if (cleanHome && (out === cleanHome || out.startsWith(`${cleanHome}/`) || out.startsWith(`${cleanHome}\\`))) {
      out = `~${out.slice(cleanHome.length)}`;
    }
    // Also replace embedded machine prefixes inside a longer text.
    for (const root of cleanRoots) out = out.split(`${root}/`).join("<root>/").split(`${root}\\`).join("<root>\\");
    if (cleanHome) out = out.split(`${cleanHome}/`).join("~/").split(`${cleanHome}\\`).join("~\\");
    return out;
  };
  const redactPath = (value: string): { value: string; redacted: boolean } => {
    const redacted = redactText(value);
    return { value: redacted, redacted: redacted !== value };
  };

  // Record completeness.
  const gaps: string[] = [];
  if (!compiler?.id) gaps.push("compiler id is not recorded.");
  if (!compiler?.version) gaps.push("compiler version is not recorded.");
  if (!hasCmakeCache) gaps.push("CMake cache inputs are not recorded.");
  if (!hasEnabledApplications || enabledApplications.length === 0) gaps.push("enabled applications are not recorded.");
  if (!pythonAbi) gaps.push("Python ABI is not recorded.");
  if (rawLoaded === undefined || loadedLibraries.length === 0) gaps.push("loaded library paths are not recorded.");
  if (!platform) gaps.push("platform is not recorded.");
  const recordComplete = gaps.length === 0;

  const redactedLocalChanges = localChanges.map(change => {
    const redacted = redactPath(change.path);
    return { path: redacted.value, digest: change.digest, summary: change.summary, redacted: redacted.redacted };
  });
  const redactedLoadedLibraries = loadedLibraries.map(lib => {
    const redacted = redactPath(lib.path);
    return { name: lib.name, path: redacted.value, redacted: redacted.redacted, sha256: lib.sha256 };
  });
  const redactedCache: Record<string, string> = {};
  for (const key of Object.keys(cmakeCache).sort()) redactedCache[key] = redactText(cmakeCache[key]);

  const normalizedRecord = {
    sourceRevision,
    localChanges: localChanges.slice().sort((a, b) => a.path.localeCompare(b.path)).map(change => ({ path: change.path, digest: change.digest, summary: change.summary })),
    compiler, cmakeCache: Object.fromEntries(Object.keys(cmakeCache).sort().map(key => [key, cmakeCache[key]])),
    enabledApplications: enabledApplications.slice().sort(),
    pythonAbi, loadedLibraries: loadedLibraries.slice().sort((a, b) => a.path.localeCompare(b.path)), platform, customApplication,
  };
  const identityDigest = sha256(canonicalize(normalizedRecord));

  // Expected comparison.
  const mismatches: BuildMismatch[] = [];
  let expectedSupplied = false;
  if (options.expected !== undefined) {
    expectedSupplied = true;
    if (!options.expected || typeof options.expected !== "object" || Array.isArray(options.expected)) throw new Error("expected must be an object when given.");
    const er = options.expected as unknown as Record<string, unknown>;
    if (er.sourceRevision !== undefined) {
      const expectedRevision = parseString(er.sourceRevision, "expected.sourceRevision", 200);
      if (expectedRevision !== sourceRevision) mismatches.push({ field: "sourceRevision", expected: expectedRevision, recorded: sourceRevision, reason: "Recorded source revision differs from the expected checkout revision." });
    }
    if (er.platform !== undefined) {
      if (!PLATFORMS.includes(er.platform as BuildPlatform)) throw new Error("expected.platform must be linux, macos or windows.");
      if (er.platform !== platform) mismatches.push({ field: "platform", expected: er.platform as string, recorded: platform ?? "missing", reason: "Recorded build platform differs from the expected platform." });
    }
    if (er.pythonAbi !== undefined) {
      const expectedAbi = parseString(er.pythonAbi, "expected.pythonAbi", 120);
      if (expectedAbi !== pythonAbi) mismatches.push({ field: "pythonAbi", expected: expectedAbi, recorded: pythonAbi ?? "missing", reason: "Recorded Python ABI differs from the expected ABI." });
    }
    if (er.compiler !== undefined) {
      if (!er.compiler || typeof er.compiler !== "object" || Array.isArray(er.compiler)) throw new Error("expected.compiler must be an object when given.");
      const ec = er.compiler as unknown as Record<string, unknown>;
      if (ec.id !== undefined) {
        const expectedId = parseString(ec.id, "expected.compiler.id", 120);
        if (expectedId !== compiler?.id) mismatches.push({ field: "compiler.id", expected: expectedId, recorded: compiler?.id ?? "missing", reason: "Recorded compiler id differs from the expected compiler." });
      }
      if (ec.version !== undefined) {
        const expectedVersion = parseString(ec.version, "expected.compiler.version", 160);
        if (expectedVersion !== compiler?.version) mismatches.push({ field: "compiler.version", expected: expectedVersion, recorded: compiler?.version ?? "missing", reason: "Recorded compiler version differs from the expected compiler." });
      }
    }
    if (er.enabledApplications !== undefined) {
      const expectedApps = parseStringArray(er.enabledApplications, "expected.enabledApplications", 500).slice().sort();
      const recordedApps = enabledApplications.slice().sort();
      const missingApps = expectedApps.filter(app => !recordedApps.includes(app));
      const extraApps = recordedApps.filter(app => !expectedApps.includes(app));
      if (missingApps.length > 0 || extraApps.length > 0) {
        mismatches.push({
          field: "enabledApplications",
          expected: expectedApps.join(", "),
          recorded: recordedApps.join(", "),
          reason: `Enabled applications differ${missingApps.length > 0 ? `; missing: ${missingApps.join(", ")}` : ""}${extraApps.length > 0 ? `; extra: ${extraApps.join(", ")}` : ""}.`,
        });
      }
    }
    if (er.cmakeCache !== undefined) {
      const expectedCache = parseCache(er.cmakeCache, "expected.cmakeCache");
      for (const key of Object.keys(expectedCache).sort()) {
        if (!(key in cmakeCache)) mismatches.push({ field: `cmakeCache.${key}`, expected: redactText(expectedCache[key]), recorded: "missing", reason: `Expected CMake cache input ${key} is not recorded.` });
        else if (cmakeCache[key] !== expectedCache[key]) mismatches.push({ field: `cmakeCache.${key}`, expected: redactText(expectedCache[key]), recorded: redactText(cmakeCache[key]), reason: `CMake cache input ${key} differs from the expected value.` });
      }
    }
  }
  const matchesExpected = expectedSupplied ? mismatches.length === 0 : null;

  // Shadow check.
  let shadowReport: BuildIdentityReport["shadow"];
  if (options.shadow !== undefined) {
    if (!options.shadow || typeof options.shadow !== "object" || Array.isArray(options.shadow)) throw new Error("shadow must be an object when given.");
    const sr = options.shadow as unknown as Record<string, unknown>;
    const moduleName = parseOptionalString(sr.moduleName, "shadow.moduleName", 200);
    const expectedRaw = parseString(sr.expectedModulePath, "shadow.expectedModulePath", 1000);
    const observedRaw = parseString(sr.observedModulePath, "shadow.observedModulePath", 1000);
    const expectedNorm = normalizePath(expectedRaw, platform);
    const observedNorm = normalizePath(observedRaw, platform);
    const pathsEqual = expectedNorm === observedNorm;
    const detected = !pathsEqual;
    const expectedRedacted = redactPath(expectedRaw);
    const observedRedacted = redactPath(observedRaw);
    shadowReport = {
      checked: true, moduleName,
      expectedModulePath: expectedRedacted.value, observedModulePath: observedRedacted.value,
      pathsEqual, detected, beforeSolveReady: !detected,
      reason: detected
        ? `Shadowed module${moduleName ? ` "${moduleName}"` : ""} detected before solve: expected ${expectedRedacted.value} but observed ${observedRedacted.value}.`
        : `Loaded module path matches the expected checkout path (${expectedRedacted.value}).`,
    };
  } else {
    shadowReport = {
      checked: false, moduleName: null, expectedModulePath: null, observedModulePath: null,
      pathsEqual: null, detected: false, beforeSolveReady: true,
      reason: "No shadow-module observation was supplied; shadowing was not checked.",
    };
  }

  // Attempts and acceptance.
  const rawAttempts = options.attempts ?? [];
  if (!Array.isArray(rawAttempts)) throw new Error("attempts must be an array when given.");
  if (rawAttempts.length > 500) throw new Error("attempts is limited to 500 entries.");
  const attempts = rawAttempts.map((raw, index) => {
    const path = `attempts[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const ar = raw as unknown as Record<string, unknown>;
    const id = parseOptionalString(ar.id, `${path}.id`, 160) ?? `attempt-${index + 1}`;
    if (ar.kind !== "clean" && ar.kind !== "incremental") throw new Error(`${path}.kind must be clean or incremental.`);
    if (!PLATFORMS.includes(ar.platform as BuildPlatform)) throw new Error(`${path}.platform must be linux, macos or windows.`);
    const attemptRevision = parseString(ar.sourceRevision, `${path}.sourceRevision`, 200);
    if (ar.outcome !== "succeeded" && ar.outcome !== "failed" && ar.outcome !== "skipped") throw new Error(`${path}.outcome must be succeeded, failed or skipped.`);
    const custom = parseOptionalString(ar.customApplication, `${path}.customApplication`, 200);
    let durationSeconds: number | null = null;
    if (ar.durationSeconds !== undefined) {
      if (!nonNegative(ar.durationSeconds)) throw new Error(`${path}.durationSeconds must be a non-negative finite number.`);
      durationSeconds = ar.durationSeconds as number;
    }
    let compilerEvidence: BuildAttemptInput["compilerEvidence"] | undefined;
    if (ar.compilerEvidence !== undefined) {
      if (!ar.compilerEvidence || typeof ar.compilerEvidence !== "object" || Array.isArray(ar.compilerEvidence)) throw new Error(`${path}.compilerEvidence must be an object when given.`);
      const ce = ar.compilerEvidence as unknown as Record<string, unknown>;
      let msvcDiscovery: { found?: boolean; toolchain?: string; sdkVersion?: string; vswherePath?: string } | undefined;
      if (ce.msvcDiscovery !== undefined) {
        if (!ce.msvcDiscovery || typeof ce.msvcDiscovery !== "object" || Array.isArray(ce.msvcDiscovery)) throw new Error(`${path}.compilerEvidence.msvcDiscovery must be an object when given.`);
        const md = ce.msvcDiscovery as unknown as Record<string, unknown>;
        if (md.found !== undefined && typeof md.found !== "boolean") throw new Error(`${path}.compilerEvidence.msvcDiscovery.found must be a boolean when given.`);
        msvcDiscovery = {
          ...(md.found !== undefined ? { found: md.found as boolean } : {}),
          ...(md.toolchain !== undefined ? { toolchain: parseString(md.toolchain, `${path}.compilerEvidence.msvcDiscovery.toolchain`, 200) } : {}),
          ...(md.sdkVersion !== undefined ? { sdkVersion: parseString(md.sdkVersion, `${path}.compilerEvidence.msvcDiscovery.sdkVersion`, 200) } : {}),
          ...(md.vswherePath !== undefined ? { vswherePath: parseString(md.vswherePath, `${path}.compilerEvidence.msvcDiscovery.vswherePath`, 1000) } : {}),
        };
      }
      compilerEvidence = {
        ...(ce.id !== undefined ? { id: parseString(ce.id, `${path}.compilerEvidence.id`, 120) } : {}),
        ...(ce.version !== undefined ? { version: parseString(ce.version, `${path}.compilerEvidence.version`, 160) } : {}),
        ...(msvcDiscovery !== undefined ? { msvcDiscovery } : {}),
      };
    }
    return {
      id, kind: ar.kind as "clean" | "incremental", platform: ar.platform as BuildPlatform, sourceRevision: attemptRevision,
      customApplication: custom, outcome: ar.outcome as "succeeded" | "failed" | "skipped", durationSeconds, compilerEvidence,
      notes: parseOptionalString(ar.notes, `${path}.notes`, 500),
    };
  });
  const attemptIds = new Set<string>();
  for (const attempt of attempts) {
    if (attemptIds.has(attempt.id)) throw new Error(`Duplicate attempt id "${attempt.id}".`);
    attemptIds.add(attempt.id);
  }

  if (options.acceptance !== undefined && (!options.acceptance || typeof options.acceptance !== "object" || Array.isArray(options.acceptance))) throw new Error("acceptance must be an object when given.");
  const acc = (options.acceptance ?? {}) as BuildIdentityOptions["acceptance"] & Record<string, unknown>;
  const requireCleanAndIncremental = acc.requireCleanAndIncremental === undefined ? true : typeof acc.requireCleanAndIncremental === "boolean" ? acc.requireCleanAndIncremental : (() => { throw new Error("acceptance.requireCleanAndIncremental must be a boolean."); })();
  const requireMsvc = acc.requireMsvcDiscoveryOnWindows === undefined ? true : typeof acc.requireMsvcDiscoveryOnWindows === "boolean" ? acc.requireMsvcDiscoveryOnWindows : (() => { throw new Error("acceptance.requireMsvcDiscoveryOnWindows must be a boolean."); })();
  const requireCompleteRecord = acc.requireCompleteRecord === undefined ? true : typeof acc.requireCompleteRecord === "boolean" ? acc.requireCompleteRecord : (() => { throw new Error("acceptance.requireCompleteRecord must be a boolean."); })();
  const acceptanceCustomApplication = parseOptionalString(acc.customApplication, "acceptance.customApplication", 200) ?? customApplication;
  let acceptancePlatforms: BuildPlatform[] = ["linux", "macos", "windows"];
  if (acc.platforms !== undefined) {
    if (!Array.isArray(acc.platforms) || acc.platforms.length < 1 || acc.platforms.length > PLATFORMS.length) throw new Error("acceptance.platforms must list 1-3 platforms.");
    const seenPlatforms = new Set<BuildPlatform>();
    acceptancePlatforms = acc.platforms.map((value, index) => {
      if (!PLATFORMS.includes(value as BuildPlatform)) throw new Error(`acceptance.platforms[${index}] must be linux, macos or windows.`);
      if (seenPlatforms.has(value as BuildPlatform)) throw new Error(`Duplicate acceptance platform "${value}".`);
      seenPlatforms.add(value as BuildPlatform);
      return value as BuildPlatform;
    });
  }

  const rejectedAttempts: Array<{ attemptId: string; reason: string }> = [];
  const attemptValid = (attempt: typeof attempts[number]): string | null => {
    if (attempt.sourceRevision !== sourceRevision) return `Recorded for source revision "${attempt.sourceRevision}", not "${sourceRevision}".`;
    if (acceptanceCustomApplication !== null && attempt.customApplication !== acceptanceCustomApplication) {
      return acceptanceCustomApplication === null ? "Custom application not matched." : `Custom application "${attempt.customApplication ?? "none"}" does not match required "${acceptanceCustomApplication}".`;
    }
    if (attempt.compilerEvidence) {
      if (attempt.compilerEvidence.id !== undefined && compiler?.id && attempt.compilerEvidence.id !== compiler.id) return `Compiler evidence id "${attempt.compilerEvidence.id}" differs from recorded compiler "${compiler.id}".`;
      if (attempt.compilerEvidence.version !== undefined && compiler?.version && attempt.compilerEvidence.version !== compiler.version) return `Compiler evidence version "${attempt.compilerEvidence.version}" differs from recorded compiler "${compiler.version}".`;
    }
    return null;
  };
  const perPlatform: BuildIdentityReport["buildAcceptance"]["perPlatform"] = acceptancePlatforms.map(platformValue => {
    const reasons: string[] = [];
    const findAttempt = (kind: "clean" | "incremental") => {
      const candidates = attempts.filter(attempt => attempt.kind === kind && attempt.platform === platformValue);
      const valid = candidates.filter(attempt => {
        const bad = attemptValid(attempt);
        if (bad !== null) { if (attempt.outcome === "succeeded") rejectedAttempts.push({ attemptId: attempt.id, reason: bad }); return false; }
        return true;
      });
      for (const attempt of candidates) {
        if (attempt.outcome !== "succeeded") rejectedAttempts.push({ attemptId: attempt.id, reason: `${kind} build on ${platformValue} outcome is ${attempt.outcome}${attempt.notes ? ` (${attempt.notes})` : ""}.` });
      }
      const passed = valid.find(attempt => attempt.outcome === "succeeded");
      return passed ?? null;
    };
    const cleanAttempt = findAttempt("clean");
    const incrementalAttempt = findAttempt("incremental");
    const cleanFound = cleanAttempt !== null;
    const incrementalFound = incrementalAttempt !== null;
    if (!cleanFound) reasons.push(`No succeeded clean build attempt for ${platformValue}${acceptanceCustomApplication ? ` with custom application "${acceptanceCustomApplication}"` : ""} on source revision "${sourceRevision}".`);
    if (!incrementalFound) reasons.push(`No succeeded incremental build attempt for ${platformValue}${acceptanceCustomApplication ? ` with custom application "${acceptanceCustomApplication}"` : ""} on source revision "${sourceRevision}".`);
    // MSVC discovery applies to Windows attempts (require if either clean/incremental exists or platform required).
    const windowsAttempt = cleanAttempt ?? incrementalAttempt;
    const discovery = windowsAttempt?.compilerEvidence?.msvcDiscovery;
    const discoveryFound = discovery?.found === true && Boolean(discovery.toolchain?.trim());
    const msvcRequired = platformValue === "windows" && requireMsvc;
    let msvcReason: string | null = null;
    if (msvcRequired && !discoveryFound) {
      msvcReason = windowsAttempt
        ? "Windows compiler evidence lacks a successful MSVC discovery (found=true with toolchain)."
        : "No succeeded Windows build attempt carries MSVC discovery evidence.";
      reasons.push(msvcReason);
    }
    const attemptMsvcOk = (attempt: typeof attempts[number] | null): boolean => {
      const d = attempt?.compilerEvidence?.msvcDiscovery;
      return d?.found === true && Boolean(d.toolchain?.trim());
    };
    if (msvcRequired && cleanFound && incrementalFound) {
      for (const [label, attempt] of [["clean", cleanAttempt], ["incremental", incrementalAttempt]] as const) {
        if (!attemptMsvcOk(attempt)) reasons.push(`${label} Windows build attempt lacks successful MSVC discovery evidence (found=true with toolchain).`);
      }
    }
    const bothPassed = cleanFound && incrementalFound && (!msvcRequired || (attemptMsvcOk(cleanAttempt) && attemptMsvcOk(incrementalAttempt)));
    const passed = bothPassed;
    return {
      platform: platformValue,
      clean: { found: cleanFound, attemptId: cleanAttempt?.id ?? null, outcome: cleanAttempt?.outcome ?? null, customApplication: cleanAttempt?.customApplication ?? null },
      incremental: { found: incrementalFound, attemptId: incrementalAttempt?.id ?? null, outcome: incrementalAttempt?.outcome ?? null, customApplication: incrementalAttempt?.customApplication ?? null },
      bothPassed, msvcDiscovery: { required: msvcRequired, found: msvcRequired ? discoveryFound : discovery?.found === true, toolchain: discovery?.toolchain ?? null, sdkVersion: discovery?.sdkVersion ?? null, reason: msvcReason },
      passed, reasons: [...new Set(reasons)],
    };
  });
  const allPlatformsPassed = perPlatform.every(item => item.passed);
  const buildSatisfied = requireCleanAndIncremental ? allPlatformsPassed : true;
  if (requireCleanAndIncremental && attempts.length === 0) {
    // allPlatformsPassed already false because each required platform lacks attempts.
  }

  const recordSatisfied = requireCompleteRecord ? recordComplete : true;
  const acceptancePassed = recordSatisfied && matchesExpected !== false && !shadowReport.detected && shadowReport.beforeSolveReady && buildSatisfied;
  const requiresConfirmedRebuild = !acceptancePassed;

  const findings: string[] = [];
  findings.push(`Build identity ${identityDigest.slice(0, 12)}… for source revision "${sourceRevision}" on ${platform ?? "unrecorded platform"}: ${localChanges.length} local change(s) recorded${localChanges.length > 0 ? " (dirty source tree)" : " (clean source tree)"}, compiler ${compiler?.id ? `${compiler.id} ${compiler.version ?? ""}`.trim() : "unrecorded"}, ${enabledApplications.length} enabled application(s), Python ABI ${pythonAbi ?? "unrecorded"}, ${loadedLibraries.length} loaded library path(s).`);
  for (const gap of gaps) findings.push(`Build identity record gap: ${gap}`);
  for (const mismatch of mismatches) findings.push(`Build identity mismatch (${mismatch.field}): expected ${mismatch.expected}, recorded ${mismatch.recorded} — ${mismatch.reason}`);
  if (shadowReport.checked) findings.push(shadowReport.reason);
  for (const item of perPlatform) {
    for (const reason of item.reasons) findings.push(`Build acceptance (${item.platform}): ${reason}`);
  }
  findings.push(`Build acceptance: ${perPlatform.filter(item => item.passed).length}/${perPlatform.length} platform(s) satisfied clean+incremental acceptance${requireCleanAndIncremental ? "" : " (clean+incremental acceptance requirement disabled)"}; ${rejectedAttempts.length} attempt(s) rejected/ignored.`);
  if (requiresConfirmedRebuild) {
    const blockers = [
      ...gaps.map(gap => `record gap: ${gap}`),
      ...mismatches.map(mismatch => `identity mismatch: ${mismatch.field}`),
      ...(shadowReport.detected ? [shadowReport.reason] : []),
      ...(buildSatisfied ? [] : perPlatform.flatMap(item => item.reasons)),
    ];
    findings.push(`Request a confirmed rebuild before solving: ${blockers.join(" ")}`);
  } else {
    findings.push("Build identity matches the expected checkout and full acceptance evidence (clean + incremental builds, custom application, MSVC discovery where required, shadow check) is complete; no rebuild is requested.");
  }

  return {
    version: 1,
    identity: {
      identityDigest, sourceRevision,
      localChanges: redactedLocalChanges, localChangesCount: localChanges.length, dirtySourceTree: localChanges.length > 0,
      compiler, cmakeCache: redactedCache, enabledApplications: enabledApplications.slice().sort(),
      pythonAbi, platform, customApplication, loadedLibraries: redactedLoadedLibraries,
    },
    recordCompleteness: { complete: recordComplete, gaps },
    expectedComparison: { expectedSupplied, matches: matchesExpected, mismatches },
    shadow: shadowReport,
    buildAcceptance: {
      required: requireCleanAndIncremental, platforms: acceptancePlatforms, customApplication: acceptanceCustomApplication,
      requireMsvcDiscoveryOnWindows: requireMsvc, attemptsSupplied: attempts.length,
      perPlatform, allPlatformsPassed, satisfied: buildSatisfied, rejectedAttempts,
    },
    acceptancePassed, requiresConfirmedRebuild, executionAllowed: false,
    findings,
    formula: `The build identity record normalizes sourceRevision, sorted localChanges({path,digest,summary}), compiler{id,version,target,generator}, sorted cmakeCache key/value pairs, sorted enabledApplications, pythonAbi, platform, customApplication and sorted loadedLibraries({name,path,sha256}); identityDigest = SHA-256 of the canonical JSON serialization (recursively sorted object keys) of that record. Record completeness requires compiler id+version, a declared CMake cache, at least one enabled application, Python ABI, at least one loaded library path and platform. Expected comparison checks exact sourceRevision/platform/pythonAbi/compiler id/version, set equality of enabledApplications (missing/extra named) and every expected cmakeCache key's exact value; expected supplies a subset of fields. Shadow check normalizes slashes/trailing slashes (case-insensitive on Windows) and reports detected when expectedModulePath != observedModulePath; mismatches are reported with paths redacted by replacing redaction.roots with "<root>" and redaction.homeDirectory with "~". Each required platform (default linux,macos,windows) must have a succeeded clean attempt and a succeeded incremental attempt whose sourceRevision equals the record and whose customApplication matches the required custom application (when declared); successful attempts with mismatching compiler evidence id/version are rejected. On Windows with requireMsvcDiscoveryOnWindows=true, both succeeded attempts must carry compilerEvidence.msvcDiscovery with found=true and a non-empty toolchain. acceptancePassed = (recordCompleteness if requireCompleteRecord else true) AND expectedComparison.matches !== false AND shadow not detected AND all required platforms pass (or requireCleanAndIncremental=false); requiresConfirmedRebuild = !acceptancePassed.`,
    assumptions: [
      "The build identity, expected values, clean/incremental attempt evidence, compiler/MSVC discovery evidence, loaded library paths, shadow observation and redaction prefixes are explicit caller-supplied records; the tool runs no compiler, CMake, clean/incremental build, Python probe, module import, file hashing or library loading.",
      "Local changes are allowed and recorded (dirtySourceTree=true) without automatically invalidating identity; identity mismatches come from expected fields, shadow detection or incomplete acceptance evidence. loadedLibraries paths and localChanges paths are redacted in output when they start with a configured root/home prefix, and mismatch messages redact embedded prefixes; the identity digest is computed over the unredacted normalized record so distinct machine paths remain distinguishable.",
      "Cross-platform acceptance requires successful clean and incremental attempts on each declared platform with matching source revision and required custom application; attempt compiler evidence, when supplied, must agree with the recorded compiler. MSVC discovery on Windows requires found=true and a non-empty toolchain on both succeeded attempts when enforcement is enabled (default true); sdkVersion/vswherePath are reported but not required for passing.",
      "Shadow comparison is lexical after normalizing separators, trailing slashes and Windows case; it does not resolve symlinks, query the dynamic loader or inspect loaded-library hashes. A detected shadow sets beforeSolveReady=false and requests a confirmed rebuild.",
      "Rebuild requests are advisory: the tool never performs builds or solves (executionAllowed=false). Path redaction depends solely on the supplied redaction prefixes and is not a guarantee that arbitrary secrets or usernames elsewhere in free-form summaries/notes are removed.",
    ],
    exclusions: [
      "No actual clean or incremental build is executed, no compiler/CMake/Python environment is discovered, no CMake cache file is parsed and no loaded library path or SHA-256 is verified against disk; acceptance reflects declared evidence only.",
      "The acceptance checks do not cover Linux/macOS toolchain discovery beyond supplied compiler id/version, cross-compilation targets, linker runtimes, ABI compatibility proofs, package/installer behavior or solver execution; a passed record is bookkeeping, not proof that the build is reproducible on another machine.",
      "Symlink/file-id comparison, Windows DLL search-order resolution, PATH inheritance, mixed Debug/Release runtimes and transitive dependency loading are not modeled; shadow detection is limited to the explicit expected/observed path pair.",
      "Free-form local change digests, summaries, attempt notes, compiler target/generator and loaded-library hashes are preserved as metadata only and are not verified, normalized across platform path spellings or used to decide equivalence beyond the documented comparison fields.",
    ],
  };
}

export function buildIdentityTool(): AppTool {
  return {
    name: "app__run_build_identity_check",
    description:
      "Read-only build-identity and full-checkout acceptance audit over explicit records. Computes a canonical identity digest from source revision, local changes, compiler, CMake cache, enabled applications, Python ABI, platform and loaded library paths; compares expected values with redacted-path mismatch explanations; evaluates clean and incremental build attempts across Linux/macOS/Windows including MSVC discovery and custom application matching; detects a deliberately shadowed module before solving; and requests a confirmed rebuild when evidence is missing or mismatching. Never builds, loads modules or solves.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["record"],
      properties: {
        record: {
          type: "object", additionalProperties: false, required: ["sourceRevision"],
          properties: {
            sourceRevision: { type: "string", minLength: 1 },
            localChanges: {
              type: "array", maxItems: 500,
              items: { type: "object", additionalProperties: false, required: ["path"], properties: { path: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 1 }, summary: { type: "string", minLength: 1 } } },
            },
            compiler: {
              type: "object", additionalProperties: false,
              properties: { id: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 }, target: { type: "string", minLength: 1 }, generator: { type: "string", minLength: 1 } },
            },
            cmakeCache: { type: "object", additionalProperties: { type: "string" } },
            enabledApplications: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
            pythonAbi: { type: "string", minLength: 1 },
            loadedLibraries: {
              type: "array", maxItems: 5000,
              items: { type: "object", additionalProperties: false, required: ["path"], properties: { name: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 }, sha256: { type: "string", minLength: 1 } } },
            },
            platform: { type: "string", enum: ["linux", "macos", "windows"] },
            customApplication: { type: "string", minLength: 1 },
          },
        },
        expected: {
          type: "object", additionalProperties: false,
          properties: {
            sourceRevision: { type: "string", minLength: 1 },
            compiler: { type: "object", additionalProperties: false, properties: { id: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 } } },
            cmakeCache: { type: "object", additionalProperties: { type: "string" } },
            enabledApplications: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
            pythonAbi: { type: "string", minLength: 1 },
            platform: { type: "string", enum: ["linux", "macos", "windows"] },
          },
        },
        attempts: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["kind", "platform", "sourceRevision", "outcome"],
            properties: {
              id: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["clean", "incremental"] },
              platform: { type: "string", enum: ["linux", "macos", "windows"] },
              sourceRevision: { type: "string", minLength: 1 },
              customApplication: { type: "string", minLength: 1 },
              outcome: { type: "string", enum: ["succeeded", "failed", "skipped"] },
              durationSeconds: { type: "number", minimum: 0 },
              compilerEvidence: {
                type: "object", additionalProperties: false,
                properties: {
                  id: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 },
                  msvcDiscovery: {
                    type: "object", additionalProperties: false,
                    properties: { found: { type: "boolean" }, toolchain: { type: "string", minLength: 1 }, sdkVersion: { type: "string", minLength: 1 }, vswherePath: { type: "string", minLength: 1 } },
                  },
                },
              },
              notes: { type: "string", minLength: 1 },
            },
          },
        },
        shadow: {
          type: "object", additionalProperties: false, required: ["expectedModulePath", "observedModulePath"],
          properties: { moduleName: { type: "string", minLength: 1 }, expectedModulePath: { type: "string", minLength: 1 }, observedModulePath: { type: "string", minLength: 1 } },
        },
        acceptance: {
          type: "object", additionalProperties: false,
          properties: {
            requireCleanAndIncremental: { type: "boolean" }, platforms: { type: "array", minItems: 1, maxItems: 3, items: { type: "string", enum: ["linux", "macos", "windows"] } },
            customApplication: { type: "string", minLength: 1 }, requireMsvcDiscoveryOnWindows: { type: "boolean" }, requireCompleteRecord: { type: "boolean" },
          },
        },
        redaction: {
          type: "object", additionalProperties: false,
          properties: { homeDirectory: { type: "string", minLength: 1 }, roots: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } } },
        },
      },
    },
    invoke: async (args) => evaluateBuildIdentity(args as unknown as BuildIdentityOptions),
  };
}
