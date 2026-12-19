/**
 * Streamed-desktop acceptance audit over explicit validation records (pure,
 * Electron-free; no Xvfb, SwiftShader, VNC, Docker, network or Electron launch).
 *
 * Audits the required x11vnc/TigerVNC native amd64/arm64 live validation
 * matrix (exclusive second-client rejection with the first connection
 * preserved, reconnect, CAD/mesh rendering and TigerVNC resize evidence), the
 * Xvfb + SwiftShader default display verification, and the required Electron
 * flag set agreement across the entrypoint, smoke and e2eShared launchers.
 * Nothing is started, connected, resized, signalled or inspected.
 */
import type { AppTool } from "../chat/appTools";

export type StreamedDesktopBackend = "x11vnc" | "tigervnc";
export type StreamedDesktopArch = "amd64" | "arm64";
const BACKENDS: StreamedDesktopBackend[] = ["x11vnc", "tigervnc"];
const ARCHES: StreamedDesktopArch[] = ["amd64", "arm64"];
const COMBO_KEYS = BACKENDS.flatMap(backend => ARCHES.map(arch => `${backend}/${arch}`));

const FLAG_SOURCES = ["entrypoint", "smoke", "e2eShared"] as const;
type FlagSource = (typeof FLAG_SOURCES)[number];

export const REQUIRED_STREAMED_DESKTOP_FLAGS = [
  "--no-sandbox",
  "--enable-unsafe-swiftshader",
  "--disable-gpu-sandbox",
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--disable-gpu-compositing",
  "--disable-dev-shm-usage",
] as const;
const REQUIRED_FLAGS: readonly string[] = REQUIRED_STREAMED_DESKTOP_FLAGS;
const REQUIRED_FLAG_SET = new Set<string>(REQUIRED_FLAGS);

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseFlagArray(value: unknown, path: string): string[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error(`${path} must be an array of up to 100 flag strings.`);
  return value.map((item, index) => nonEmpty(item, `${path}[${index}]`, 200));
}

function parseOptionalResize(value: unknown, path: string): boolean | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean or null.`);
  return value;
}

export interface StreamedDesktopAcceptanceRecordInput {
  backend: StreamedDesktopBackend;
  arch: StreamedDesktopArch;
  native: boolean;
  live: boolean;
  secondClientRejected: boolean;
  firstConnectionPreserved: boolean;
  reconnectPassed: boolean;
  cadRenderingPassed: boolean;
  meshRenderingPassed: boolean;
  resizePassed?: boolean | null;
}

export interface StreamedDesktopAcceptanceOptions {
  records: StreamedDesktopAcceptanceRecordInput[];
  defaults: {
    backend: string;
    renderer: string;
    verified: boolean;
  };
  electronFlags: {
    entrypoint: string[];
    smoke: string[];
    e2eShared: string[];
  };
}

interface ParsedRecord {
  backend: StreamedDesktopBackend;
  arch: StreamedDesktopArch;
  key: string;
  native: boolean;
  live: boolean;
  secondClientRejected: boolean;
  firstConnectionPreserved: boolean;
  reconnectPassed: boolean;
  cadRenderingPassed: boolean;
  meshRenderingPassed: boolean;
  resizePassed: boolean | null;
}

export interface StreamedDesktopAcceptanceRecordAudit {
  backend: StreamedDesktopBackend;
  arch: StreamedDesktopArch;
  key: string;
  native: boolean;
  live: boolean;
  secondClientRejected: boolean;
  firstConnectionPreserved: boolean;
  reconnectPassed: boolean;
  cadRenderingPassed: boolean;
  meshRenderingPassed: boolean;
  resizeApplicable: boolean;
  resizePassed: boolean | null;
  duplicate: boolean;
  issues: string[];
  passed: boolean;
}

export interface StreamedDesktopAcceptanceComboAudit {
  key: string;
  backend: StreamedDesktopBackend;
  arch: StreamedDesktopArch;
  required: true;
  recordFound: boolean;
  duplicate: boolean;
  passed: boolean;
  issues: string[];
}

export interface StreamedDesktopFlagSourceAudit {
  flags: string[];
  uniqueFlags: string[];
  duplicates: string[];
  missing: string[];
  extra: string[];
  matchesRequired: boolean;
  issues: string[];
}

export interface StreamedDesktopDefaultsAudit {
  backend: string;
  renderer: string;
  verified: boolean;
  xvfbDefault: boolean;
  swiftshaderDefault: boolean;
  testedDefault: boolean;
  passed: boolean;
  issues: string[];
}

export interface StreamedDesktopElectronFlagsAudit {
  required: string[];
  entrypoint: StreamedDesktopFlagSourceAudit;
  smoke: StreamedDesktopFlagSourceAudit;
  e2eShared: StreamedDesktopFlagSourceAudit;
  consistent: boolean;
  matchesRequired: boolean;
  passed: boolean;
  issues: string[];
}

export interface StreamedDesktopAcceptanceReport {
  version: 1;
  backends: StreamedDesktopBackend[];
  arches: StreamedDesktopArch[];
  records: StreamedDesktopAcceptanceRecordAudit[];
  matrix: StreamedDesktopAcceptanceComboAudit[];
  missingCombos: string[];
  duplicates: string[];
  defaults: StreamedDesktopDefaultsAudit;
  electronFlags: StreamedDesktopElectronFlagsAudit;
  summary: {
    records: number;
    expectedCombos: number;
    matchedCombos: number;
    passedCombos: number;
    failedCombos: number;
    missingCombos: number;
    duplicateCombos: number;
    nativeRecords: number;
    liveRecords: number;
    backendsVerified: number;
    archesVerified: number;
    defaultsPassed: boolean;
    electronFlagsConsistent: boolean;
    electronFlagsPassed: boolean;
    blockerCount: number;
  };
  status: "verified" | "gaps";
  blockers: string[];
  requiresReview: true;
  applied: false;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

function auditFlagSource(flags: string[]): StreamedDesktopFlagSourceAudit {
  const counts = new Map<string, number>();
  for (const flag of flags) counts.set(flag, (counts.get(flag) ?? 0) + 1);
  const uniqueFlags = Array.from(counts.keys());
  const duplicates = uniqueFlags.filter(flag => (counts.get(flag) ?? 0) > 1);
  const uniqueSet = new Set(uniqueFlags);
  const missing = REQUIRED_FLAGS.filter(flag => !uniqueSet.has(flag));
  const extra = uniqueFlags.filter(flag => !REQUIRED_FLAG_SET.has(flag));
  const issues: string[] = [];
  for (const flag of duplicates) issues.push(`Duplicate flag "${flag}".`);
  for (const flag of missing) issues.push(`Missing required flag "${flag}".`);
  for (const flag of extra) issues.push(`Unexpected flag "${flag}" not in the required set.`);
  return {
    flags,
    uniqueFlags,
    duplicates,
    missing,
    extra,
    matchesRequired: duplicates.length === 0 && missing.length === 0 && extra.length === 0,
    issues,
  };
}

export function evaluateStreamedDesktopAcceptance(options: StreamedDesktopAcceptanceOptions): StreamedDesktopAcceptanceReport {
  if (!isObject(options)) throw new Error("Streamed-desktop acceptance arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;

  if (!Array.isArray(opts.records) || opts.records.length > 24) throw new Error("records must be an array of up to 24 entries.");
  const parsed: ParsedRecord[] = [];
  for (let index = 0; index < opts.records.length; index++) {
    const path = `records[${index}]`;
    const raw = opts.records[index];
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!BACKENDS.includes(raw.backend as StreamedDesktopBackend)) throw new Error(`${path}.backend must be x11vnc or tigervnc.`);
    if (!ARCHES.includes(raw.arch as StreamedDesktopArch)) throw new Error(`${path}.arch must be amd64 or arm64.`);
    const backend = raw.backend as StreamedDesktopBackend;
    const arch = raw.arch as StreamedDesktopArch;
    parsed.push({
      backend,
      arch,
      key: `${backend}/${arch}`,
      native: boolean(raw.native, `${path}.native`),
      live: boolean(raw.live, `${path}.live`),
      secondClientRejected: boolean(raw.secondClientRejected, `${path}.secondClientRejected`),
      firstConnectionPreserved: boolean(raw.firstConnectionPreserved, `${path}.firstConnectionPreserved`),
      reconnectPassed: boolean(raw.reconnectPassed, `${path}.reconnectPassed`),
      cadRenderingPassed: boolean(raw.cadRenderingPassed, `${path}.cadRenderingPassed`),
      meshRenderingPassed: boolean(raw.meshRenderingPassed, `${path}.meshRenderingPassed`),
      resizePassed: parseOptionalResize(raw.resizePassed, `${path}.resizePassed`),
    });
  }

  const counts = new Map<string, number>();
  for (const record of parsed) counts.set(record.key, (counts.get(record.key) ?? 0) + 1);
  const duplicateKeys = COMBO_KEYS.filter(key => (counts.get(key) ?? 0) > 1);

  const recordAudits: StreamedDesktopAcceptanceRecordAudit[] = parsed.map(record => {
    const duplicate = (counts.get(record.key) ?? 0) > 1;
    const issues: string[] = [];
    if (duplicate) issues.push(`Duplicate validation record for required combo "${record.key}".`);
    if (!record.native) issues.push(`Record "${record.key}" is not marked as a native architecture run.`);
    if (!record.live) issues.push(`Record "${record.key}" did not record a live streamed-desktop run.`);
    if (!record.secondClientRejected) issues.push(`Record "${record.key}" did not reject a second concurrent client.`);
    if (!record.firstConnectionPreserved) issues.push(`Record "${record.key}" did not preserve the first client connection when the second client was rejected.`);
    if (!record.reconnectPassed) issues.push(`Record "${record.key}" did not pass reconnect validation.`);
    if (!record.cadRenderingPassed) issues.push(`Record "${record.key}" did not pass CAD rendering validation.`);
    if (!record.meshRenderingPassed) issues.push(`Record "${record.key}" did not pass mesh rendering validation.`);
    const resizeApplicable = record.backend === "tigervnc";
    if (resizeApplicable && record.resizePassed !== true) {
      issues.push(`TigerVNC resize validation did not pass for "${record.key}" (resizePassed=${record.resizePassed === null ? "missing" : "false"}).`);
    }
    return {
      ...record,
      resizeApplicable,
      duplicate,
      issues,
      passed: issues.length === 0,
    };
  });

  const firstByKey = new Map<string, StreamedDesktopAcceptanceRecordAudit>();
  for (const audit of recordAudits) if (!firstByKey.has(audit.key)) firstByKey.set(audit.key, audit);

  const matrix: StreamedDesktopAcceptanceComboAudit[] = [];
  for (const backend of BACKENDS) {
    for (const arch of ARCHES) {
      const key = `${backend}/${arch}`;
      const present = firstByKey.get(key);
      if (!present) {
        matrix.push({
          key,
          backend,
          arch,
          required: true,
          recordFound: false,
          duplicate: false,
          passed: false,
          issues: [`No streamed-desktop validation record found for required combo "${key}".`],
        });
      } else {
        matrix.push({
          key,
          backend,
          arch,
          required: true,
          recordFound: true,
          duplicate: present.duplicate,
          passed: present.passed,
          issues: [...present.issues],
        });
      }
    }
  }

  // Default display record.
  if (!isObject(opts.defaults)) throw new Error("defaults must be an object.");
  const defaultBackend = nonEmpty(opts.defaults.backend, "defaults.backend", 100);
  const defaultRenderer = nonEmpty(opts.defaults.renderer, "defaults.renderer", 100);
  const defaultVerified = boolean(opts.defaults.verified, "defaults.verified");
  const defaultIssues: string[] = [];
  const xvfbDefault = defaultBackend === "xvfb";
  const swiftshaderDefault = defaultRenderer === "swiftshader";
  const testedDefault = defaultVerified;
  if (!xvfbDefault) defaultIssues.push(`Default display backend is "${defaultBackend}" not "xvfb".`);
  if (!swiftshaderDefault) defaultIssues.push(`Default renderer is "${defaultRenderer}" not "swiftshader".`);
  if (!testedDefault) defaultIssues.push("Default Xvfb + SwiftShader display combination was not verified as tested.");
  const defaults: StreamedDesktopDefaultsAudit = {
    backend: defaultBackend,
    renderer: defaultRenderer,
    verified: defaultVerified,
    xvfbDefault,
    swiftshaderDefault,
    testedDefault,
    passed: defaultIssues.length === 0,
    issues: defaultIssues,
  };

  // Electron flags across the three launch surfaces.
  if (!isObject(opts.electronFlags)) throw new Error("electronFlags must be an object.");
  const flagArrays = {} as Record<FlagSource, string[]>;
  for (const source of FLAG_SOURCES) {
    flagArrays[source] = parseFlagArray(opts.electronFlags[source], `electronFlags.${source}`);
  }
  const flagAudits = {} as Record<FlagSource, StreamedDesktopFlagSourceAudit>;
  for (const source of FLAG_SOURCES) flagAudits[source] = auditFlagSource(flagArrays[source]);
  const crossIssues: string[] = [];
  const pairs: Array<[FlagSource, FlagSource]> = [
    ["entrypoint", "smoke"],
    ["entrypoint", "e2eShared"],
    ["smoke", "e2eShared"],
  ];
  for (const [left, right] of pairs) {
    const leftSet = new Set(flagAudits[left].uniqueFlags);
    const rightSet = new Set(flagAudits[right].uniqueFlags);
    const leftOnly = flagAudits[left].uniqueFlags.filter(flag => !rightSet.has(flag));
    const rightOnly = flagAudits[right].uniqueFlags.filter(flag => !leftSet.has(flag));
    if (leftOnly.length > 0 || rightOnly.length > 0) {
      crossIssues.push(`Flag set mismatch between ${left} and ${right}: ${left} only [${leftOnly.join(", ")}], ${right} only [${rightOnly.join(", ")}].`);
    }
  }
  const flagConsistent = crossIssues.length === 0;
  const flagMatchesRequired = FLAG_SOURCES.every(source => flagAudits[source].matchesRequired);
  const flagIssues: string[] = [
    ...FLAG_SOURCES.flatMap(source => flagAudits[source].issues.map(issue => `${source}: ${issue}`)),
    ...crossIssues,
  ];
  const electronFlags: StreamedDesktopElectronFlagsAudit = {
    required: [...REQUIRED_FLAGS],
    entrypoint: flagAudits.entrypoint,
    smoke: flagAudits.smoke,
    e2eShared: flagAudits.e2eShared,
    consistent: flagConsistent,
    matchesRequired: flagMatchesRequired,
    passed: flagConsistent && flagMatchesRequired,
    issues: flagIssues,
  };

  const missingCombos = matrix.filter(entry => !entry.recordFound).map(entry => entry.key);
  const duplicates = [...duplicateKeys];

  const blockers: string[] = [];
  for (const key of duplicateKeys) blockers.push(`Duplicate validation record for required combo "${key}".`);
  for (const entry of matrix) {
    if (!entry.recordFound) blockers.push(`${entry.key}: ${entry.issues[0]}`);
  }
  for (const audit of recordAudits) {
    for (const issue of audit.issues) {
      if (issue.startsWith("Duplicate validation record for required combo")) continue;
      blockers.push(`${audit.key}: ${issue}`);
    }
  }
  for (const issue of defaults.issues) blockers.push(`Defaults: ${issue}`);
  for (const source of FLAG_SOURCES) {
    for (const issue of flagAudits[source].issues) blockers.push(`Electron flags (${source}): ${issue}`);
  }
  for (const issue of crossIssues) blockers.push(`Electron flags: ${issue}`);

  const status: StreamedDesktopAcceptanceReport["status"] = blockers.length === 0 ? "verified" : "gaps";
  const passedCombos = matrix.filter(entry => entry.passed).length;
  const failedCombos = matrix.filter(entry => entry.recordFound && !entry.passed).length;
  const matchedCombos = matrix.filter(entry => entry.recordFound).length;
  const backendsVerified = BACKENDS.filter(backend => matrix.every(entry => entry.backend !== backend || entry.passed)).length;
  const archesVerified = ARCHES.filter(arch => matrix.every(entry => entry.arch !== arch || entry.passed)).length;
  const summary = {
    records: recordAudits.length,
    expectedCombos: COMBO_KEYS.length,
    matchedCombos,
    passedCombos,
    failedCombos,
    missingCombos: missingCombos.length,
    duplicateCombos: duplicateKeys.length,
    nativeRecords: recordAudits.filter(record => record.native).length,
    liveRecords: recordAudits.filter(record => record.live).length,
    backendsVerified,
    archesVerified,
    defaultsPassed: defaults.passed,
    electronFlagsConsistent: electronFlags.consistent,
    electronFlagsPassed: electronFlags.passed,
    blockerCount: blockers.length,
  };

  const findings: string[] = [];
  findings.push(`Streamed-desktop acceptance audit: ${recordAudits.length} record(s); ${passedCombos}/${matrix.length} required backend/architecture combos passed, ${failedCombos} failed, ${missingCombos.length} missing; defaults ${defaults.passed ? "passed" : "failed"}, Electron flags ${electronFlags.passed ? "passed" : "failed"} (consistent=${electronFlags.consistent}); status ${status}.`);
  for (const audit of recordAudits) {
    findings.push(`Record "${audit.key}": ${audit.passed ? "passed" : "failed"} native=${audit.native} live=${audit.live} secondClientRejected=${audit.secondClientRejected} firstConnectionPreserved=${audit.firstConnectionPreserved} reconnectPassed=${audit.reconnectPassed} cadRenderingPassed=${audit.cadRenderingPassed} meshRenderingPassed=${audit.meshRenderingPassed} resizeApplicable=${audit.resizeApplicable} resizePassed=${audit.resizePassed === null ? "null" : audit.resizePassed}.`);
    for (const issue of audit.issues) findings.push(`Issue for "${audit.key}": ${issue}`);
  }
  for (const entry of matrix) {
    if (!entry.recordFound) findings.push(`Missing required combo "${entry.key}": ${entry.issues[0]}`);
  }
  for (const key of duplicateKeys) findings.push(`Duplicate combo "${key}" has ${counts.get(key) ?? 0} validation records.`);
  findings.push(`Default display: backend="${defaults.backend}" (xvfbDefault=${defaults.xvfbDefault}) renderer="${defaults.renderer}" (swiftshaderDefault=${defaults.swiftshaderDefault}) verified=${defaults.verified} (testedDefault=${defaults.testedDefault}) passed=${defaults.passed}.`);
  for (const issue of defaults.issues) findings.push(`Default issue: ${issue}`);
  for (const source of FLAG_SOURCES) {
    const audit = flagAudits[source];
    findings.push(`Electron flags (${source}): [${audit.flags.join(", ")}] matchesRequired=${audit.matchesRequired} duplicates=[${audit.duplicates.join(", ")}] missing=[${audit.missing.join(", ")}] extra=[${audit.extra.join(", ")}].`);
    for (const issue of audit.issues) findings.push(`Electron flag issue (${source}): ${issue}`);
  }
  for (const issue of crossIssues) findings.push(`Electron flag issue: ${issue}`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no Xvfb, SwiftShader, x11vnc, TigerVNC, Docker session, VNC client or Electron process was started, connected, resized, signalled or inspected (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1,
    backends: [...BACKENDS],
    arches: [...ARCHES],
    records: recordAudits,
    matrix,
    missingCombos,
    duplicates,
    defaults,
    electronFlags,
    summary,
    status,
    blockers,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Required validation coverage is the 2x2 Cartesian product of backends {x11vnc, tigervnc} and native architectures {amd64, arm64}; each combo must appear in records exactly once (missing combos and duplicate combos are blockers). A record passes when duplicate=false, native=true, live=true, secondClientRejected=true (a second concurrent client is rejected), firstConnectionPreserved=true (the first connection survives that rejection), reconnectPassed=true, cadRenderingPassed=true and meshRenderingPassed=true. TigerVNC records additionally require resizePassed=true; for x11vnc resize is not applicable and resizePassed may be omitted/null (accepted booleans are reported but not required). Defaults pass when backend="xvfb", renderer="swiftshader" and verified=true (the Xvfb + SwiftShader combination is the tested default display). Electron flags pass when entrypoint, smoke and e2eShared each contain the required set {--no-sandbox, --enable-unsafe-swiftshader, --disable-gpu-sandbox, --use-gl=angle, --use-angle=swiftshader, --disable-gpu-compositing, --disable-dev-shm-usage} with no missing, extra or duplicate flags, and all three sources have equal unique flag sets regardless of order. Blockers collect duplicate/missing/failing combos, defaults issues and flag source/mismatch issues; status is verified only when blockers is empty, else gaps. Nothing is started, connected, resized or inspected.`,
    assumptions: [
      "Validation records (backend/architecture, native/live flags, second-client rejection and first-connection preservation, reconnect, CAD/mesh rendering and TigerVNC resize booleans), the default display declaration and the three Electron flag arrays are explicit caller-supplied records; the tool launches no container, X server, VNC server/client, renderer or Electron process and contacts no network.",
      "Native amd64 and arm64 coverage means each record describes a real native runner for that architecture; mocked, emulated or non-live evidence is detected only through the declared native/live booleans and cannot prove runner provenance beyond those fields.",
      "Sharing acceptance requires that a second concurrent client is rejected and the first connection is preserved; the tool treats those two booleans and reconnectPassed as explicit evidence and does not independently connect a VNC client.",
      "TigerVNC owns resize validation through resizePassed=true; x11vnc has no resize requirement in this audit, so its resizePassed is optional/null and any supplied boolean is reported but not enforced.",
      "Default display verification is the exact pair backend=\"xvfb\" and renderer=\"swiftshader\" with verified=true; no fallback renderer or alternate backend is accepted as a default.",
      "Electron flag comparison is set-based across entrypoint, smoke and e2eShared: order is ignored, duplicates are blockers, and each source must match the required seven-flag set exactly. Flag strings are declaration data, not parsed command lines.",
    ],
    exclusions: [
      "No actual Docker build/run, Xvfb/SwiftShader startup, x11vnc/TigerVNC launch, VNC sharing/reconnect test, client resize interaction, CAD/mesh render or Electron launch/flag parsing occurs; all recorded booleans are trusted declarations, not independently observed results.",
      "No inspection of docker/entrypoint.sh, tools/smoke.e2e.mjs, tools/e2eShared.mjs, compose files, images, logs, network sockets or process state is performed; callers must supply truthful records matching the shipped launchers.",
      "No container CPU/GPU/EGL/TigerVNC hardware rendering, display-color, clipboard or multi-client benchmark/performance validation is performed beyond the declared booleans.",
      "The audit does not repair, merge, deduplicate or write records and never starts or configures the streamed desktop; duplicate/missing/failing entries are only reported as blockers for review.",
    ],
  };
}

export function streamedDesktopAcceptanceTool(): AppTool {
  return {
    name: "app__run_streamed_desktop_acceptance",
    description:
      "Read-only audit of streamed-desktop acceptance records for x11vnc and TigerVNC on native amd64/arm64 architectures. Checks required backend/architecture combos, native/live evidence, second-client rejection with first connection preserved, reconnect, CAD/mesh rendering, TigerVNC resize validation, Xvfb + SwiftShader verified default display, and required Electron flag set agreement across entrypoint, smoke and e2eShared; reports gaps, blockers and findings. Never starts VNC, Xvfb, SwiftShader, containers or Electron and contacts no network.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["records", "defaults", "electronFlags"],
      properties: {
        records: {
          type: "array",
          maxItems: 24,
          items: {
            type: "object",
            additionalProperties: false,
            required: [
              "backend",
              "arch",
              "native",
              "live",
              "secondClientRejected",
              "firstConnectionPreserved",
              "reconnectPassed",
              "cadRenderingPassed",
              "meshRenderingPassed",
            ],
            properties: {
              backend: { type: "string", enum: ["x11vnc", "tigervnc"] },
              arch: { type: "string", enum: ["amd64", "arm64"] },
              native: { type: "boolean" },
              live: { type: "boolean" },
              secondClientRejected: { type: "boolean" },
              firstConnectionPreserved: { type: "boolean" },
              reconnectPassed: { type: "boolean" },
              cadRenderingPassed: { type: "boolean" },
              meshRenderingPassed: { type: "boolean" },
              resizePassed: { type: ["boolean", "null"] },
            },
          },
        },
        defaults: {
          type: "object",
          additionalProperties: false,
          required: ["backend", "renderer", "verified"],
          properties: {
            backend: { type: "string", minLength: 1 },
            renderer: { type: "string", minLength: 1 },
            verified: { type: "boolean" },
          },
        },
        electronFlags: {
          type: "object",
          additionalProperties: false,
          required: ["entrypoint", "smoke", "e2eShared"],
          properties: {
            entrypoint: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
            smoke: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
            e2eShared: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
          },
        },
      },
    },
    invoke: async (args) => evaluateStreamedDesktopAcceptance(args as unknown as StreamedDesktopAcceptanceOptions),
  };
}
