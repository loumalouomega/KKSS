/**
 * Trusted SSH development roots planner over explicit host/root/probe/build
 * records (pure, Electron-free; nothing is connected, mapped on disk, built,
 * probed, attached, retried or executed).
 *
 * Maps local and remote source paths through trusted root pairs, reports
 * remote compiler/CMake/language-server/debug-adapter discovery, requires a
 * separate host-bound execution approval, compares build identities across
 * hosts after root redaction and reference results in matching units, and
 * reconciles a process interrupted by a dropped connection before offering a
 * retry. Nothing is run or written.
 */
import { createHash } from "node:crypto";
import type { AppTool } from "../chat/appTools";
import {
  evaluateBuildIdentity,
  type BuildExpectedInput,
  type BuildIdentityRecordInput,
  type BuildIdentityReport,
} from "./buildIdentity";

export type SshOperationKind = "cmake-configure" | "cmake-build" | "language-server" | "debug-adapter";
export type SshInterruptionOutcome =
  | "disconnected" | "host-mismatch" | "uncertain-process-match" | "ambiguous-process-match"
  | "existing-process-running" | "existing-process-finished" | "build-result-present" | "no-existing-process";

const OPERATION_KINDS: SshOperationKind[] = ["cmake-configure", "cmake-build", "language-server", "debug-adapter"];
const BUILD_ATTEMPT_KINDS = ["cmake-configure", "cmake-build"] as const;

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
const positiveInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) throw new Error(`${path} must be a positive integer.`);
  return value;
};
const finiteNumber = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} must be a finite number.`);
  return value;
};
const nonNegativeNumber = (value: unknown, path: string): number => {
  const number = finiteNumber(value, path);
  if (number < 0) throw new Error(`${path} must be non-negative.`);
  return number;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function normalizeAbsolutePosix(value: unknown, path: string, maxLength = 1000): string {
  const raw = nonEmpty(value, path, maxLength);
  if (raw.includes("\0")) throw new Error(`${path} must not contain NUL characters.`);
  if (!raw.startsWith("/")) throw new Error(`${path} must be an absolute POSIX path.`);
  const parts = raw.split("/").filter(part => part.length > 0);
  if (parts.some(part => part === "." || part === "..")) throw new Error(`${path} must not contain "." or ".." segments.`);
  return "/" + parts.join("/");
}
function relativeWithin(root: string, candidate: string): string | null {
  if (root === "/") return candidate.startsWith("/") ? candidate.slice(1) : null;
  if (candidate === root) return "";
  if (candidate.startsWith(root + "/")) return candidate.slice(root.length + 1);
  return null;
}
function mapPath(input: string, roots: ParsedRoot[]): MappedPath {
  const candidates: Array<{ root: ParsedRoot; matchedLength: number; direction: "local-to-remote" | "remote-to-local"; localPath: string; remotePath: string }> = [];
  for (const root of roots) {
    const localRel = relativeWithin(root.localPath, input);
    if (localRel !== null) {
      const remotePath = root.remotePath === "/" ? "/" + localRel : localRel === "" ? root.remotePath : `${root.remotePath}/${localRel}`;
      candidates.push({ root, matchedLength: root.localPath.length, direction: "local-to-remote", localPath: input, remotePath });
      continue;
    }
    const remoteRel = relativeWithin(root.remotePath, input);
    if (remoteRel !== null) {
      const localPath = root.localPath === "/" ? "/" + remoteRel : remoteRel === "" ? root.localPath : `${root.localPath}/${remoteRel}`;
      candidates.push({ root, matchedLength: root.remotePath.length, direction: "remote-to-local", localPath, remotePath: input });
    }
  }
  if (candidates.length === 0) {
    return {
      mapped: false, ambiguous: false, direction: null, rootName: null, inputPath: input,
      localPath: null, remotePath: null, candidates: [], issues: [`Path "${input}" is outside every trusted local/remote root pair.`],
    };
  }
  candidates.sort((a, b) => b.matchedLength - a.matchedLength);
  const topLength = candidates[0].matchedLength;
  const top = candidates.filter(candidate => candidate.matchedLength === topLength);
  const distinct = new Map<string, typeof top[number]>();
  for (const candidate of top) {
    const key = `${candidate.root.name}\u0000${candidate.localPath}\u0000${candidate.remotePath}`;
    if (!distinct.has(key)) distinct.set(key, candidate);
  }
  if (distinct.size > 1) {
    const names = Array.from(distinct.values()).map(candidate => `${candidate.root.name} (${candidate.direction}: ${candidate.localPath} <-> ${candidate.remotePath})`);
    return {
      mapped: false, ambiguous: true, direction: null, rootName: null, inputPath: input,
      localPath: null, remotePath: null, candidates: names,
      issues: [`Path "${input}" matches more than one root mapping at the same depth: ${names.join("; ")}.`],
    };
  }
  const chosen = Array.from(distinct.values())[0];
  return {
    mapped: true, ambiguous: false, direction: chosen.direction, rootName: chosen.root.name, inputPath: input,
    localPath: chosen.localPath, remotePath: chosen.remotePath, candidates: [], issues: [],
  };
}
function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(",")}}`;
}
function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

interface ParsedRoot { name: string; localPath: string; remotePath: string; }
interface MappedPath {
  mapped: boolean; ambiguous: boolean; direction: "local-to-remote" | "remote-to-local" | null;
  rootName: string | null; inputPath: string; localPath: string | null; remotePath: string | null;
  candidates: string[]; issues: string[];
}
interface ParsedTool { path: string; version: string; }
interface ParsedAdapter { path: string; version: string | null; }
interface ParsedProbe {
  host: string; connected: boolean;
  compilers: { c: ParsedTool | null; cxx: ParsedTool | null; cmake: ParsedTool | null };
  adapters: { languageServer: ParsedAdapter | null; debugAdapter: ParsedAdapter | null };
}

export interface SshDevRootsOptions {
  host: {
    alias: string;
    user?: string;
    port?: number;
    configSource?: string;
    trust: { trusted: boolean; fingerprint?: string; expectedFingerprint?: string };
  };
  roots: Array<{ name: string; localPath: string; remotePath: string }>;
  paths?: Array<{ id: string; path: string }>;
  remoteProbe: {
    host: string;
    connected: boolean;
    compilers?: {
      c?: { path: string; version: string };
      cxx?: { path: string; version: string };
      cmake?: { path: string; version: string };
    };
    adapters?: {
      languageServer?: { path: string; version?: string };
      debugAdapter?: { path: string; version?: string };
    };
  };
  operations: Array<{
    id: string;
    kind: SshOperationKind;
    workingDirectory: string;
    host?: string;
    command: string;
    args?: string[];
  }>;
  executionApproval: { targetHost: string; approved: boolean };
  builds: { local: BuildIdentityRecordInput; remote: BuildIdentityRecordInput };
  referenceResults: Array<{
    id: string;
    name: string;
    local: { value: number | null; unit: string };
    remote: { value: number | null; unit: string };
    tolerance: { absolute?: number; relativePercent?: number };
  }>;
  interruption?: {
    attempt: {
      id: string;
      kind: "cmake-configure" | "cmake-build";
      host: string;
      pid?: number;
      command: string;
      startedAt?: string;
    };
    reconnected: boolean;
    observed: Array<{
      pid: number;
      host: string;
      command: string;
      alive: boolean;
      startedAt?: string;
    }>;
    buildOutput?: { present: boolean; succeeded: boolean; path?: string };
  };
}

export interface SshPathMappingReport {
  id: string;
  inputPath: string;
  mapped: boolean;
  ambiguous: boolean;
  direction: "local-to-remote" | "remote-to-local" | null;
  rootName: string | null;
  localPath: string | null;
  remotePath: string | null;
  candidates: string[];
  issues: string[];
}

export interface SshOperationReport {
  id: string;
  kind: SshOperationKind;
  targetHost: string;
  hostMatches: boolean;
  workingDirectory: MappedPath;
  command: string;
  args: string[];
  commandLine: string;
  sshPreview: string | null;
  requiredCapabilities: string[];
  missingCapabilities: string[];
  planningStatus: "ready" | "blocked";
  approval: "approved" | "awaiting-approval" | "host-mismatch";
  requiresSeparateExecutionApproval: true;
  executionApprovedForHost: boolean;
  ready: boolean;
  mayExecute: false;
  executed: false;
  issues: string[];
}

export interface SshInterruptionReport {
  attempt: {
    id: string; kind: "cmake-configure" | "cmake-build"; host: string;
    pid: number | null; command: string; startedAt: string | null;
  };
  reconnected: boolean;
  observedCount: number;
  matchedProcesses: Array<{ pid: number; host: string; command: string; alive: boolean; startedAt: string | null; startTimeVerified: boolean }>;
  outcome: SshInterruptionOutcome;
  recommendation: string;
  retryOffered: boolean;
  retryPlan: {
    offered: boolean;
    requiresConfirmation: true;
    requiresSeparateExecutionApproval: true;
    executionApprovedForHost: boolean;
    executionAllowed: false;
    note: string;
  };
  buildOutput: { present: boolean; succeeded: boolean; path: string | null } | null;
  issues: string[];
}

export interface SshReferenceResultReport {
  id: string;
  name: string;
  local: { value: number | null; unit: string };
  remote: { value: number | null; unit: string };
  tolerance: { absolute: number | null; relativePercent: number | null };
  signedDifference: number | null;
  absoluteDifference: number | null;
  relativeDifferencePercent: number | null;
  withinAbsolute: boolean | null;
  withinRelative: boolean | null;
  withinTolerance: boolean | null;
  status: "within-tolerance" | "outside-tolerance" | "unavailable" | "unit-mismatch";
  reasons: string[];
}

export interface SshDevRootsReport {
  version: 1;
  targetHost: {
    alias: string; user: string | null; port: number | null; configSource: string;
    trust: {
      trusted: boolean; fingerprint: string | null; expectedFingerprint: string | null;
      fingerprintVerified: boolean | null; trustAccepted: boolean; issues: string[];
    };
  };
  roots: Array<{ name: string; localPath: string; remotePath: string }>;
  pathMappings: SshPathMappingReport[];
  discovery: {
    host: string;
    selectedHostMatches: boolean;
    connected: boolean;
    compilers: { c: ParsedTool | null; cxx: ParsedTool | null; cmake: ParsedTool | null };
    adapters: { languageServer: ParsedAdapter | null; debugAdapter: ParsedAdapter | null };
    availableCapabilities: string[];
    missingCapabilities: string[];
    issues: string[];
  };
  executionApproval: {
    targetHost: string;
    selectedHost: string;
    approved: boolean;
    state: "approved" | "awaiting-approval" | "host-mismatch";
    separateFromFileTrust: true;
    executionAllowed: false;
    issues: string[];
  };
  operations: SshOperationReport[];
  buildComparison: {
    localIdentityDigest: string;
    remoteIdentityDigest: string;
    localComparableDigest: string;
    remoteComparableDigest: string;
    identitiesMatch: boolean;
    expectedMatches: boolean | null;
    differences: string[];
    mismatches: BuildIdentityReport["expectedComparison"]["mismatches"];
    localCompleteness: BuildIdentityReport["recordCompleteness"];
    remoteCompleteness: BuildIdentityReport["recordCompleteness"];
  };
  referenceResults: SshReferenceResultReport[];
  interruption: SshInterruptionReport | null;
  summary: {
    roots: number; pathMappings: number; mappedPaths: number; unmappedPaths: number; ambiguousPaths: number;
    operations: number; readyOperations: number; blockedOperations: number;
    connected: boolean; approvalState: "approved" | "awaiting-approval" | "host-mismatch";
    identitiesMatch: boolean; referencePassed: number; referenceFailed: number;
    interruptionOutcome: SshInterruptionOutcome | null; retryOffered: boolean | null;
    blockerCount: number;
  };
  status: "ready" | "awaiting-approval" | "blocked";
  blockers: string[];
  requiresReview: true; applied: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateSshDevRoots(options: SshDevRootsOptions): SshDevRootsReport {
  if (!isObject(options)) throw new Error("SSH development roots arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;

  if (!isObject(opts.host)) throw new Error("host must be an object.");
  const hostRaw = opts.host;
  const alias = nonEmpty(hostRaw.alias, "host.alias", 200);
  const user = optionalString(hostRaw.user, "host.user", 200);
  let port: number | null = null;
  if (hostRaw.port !== undefined) {
    port = positiveInteger(hostRaw.port, "host.port");
    if (port > 65535) throw new Error("host.port must be between 1 and 65535.");
  }
  const configSource = optionalString(hostRaw.configSource, "host.configSource", 1000) ?? "~/.ssh/config";
  if (!isObject(hostRaw.trust)) throw new Error("host.trust must be an object.");
  const trustRaw = hostRaw.trust;
  const trustTrusted = boolean(trustRaw.trusted, "host.trust.trusted");
  const fingerprint = optionalString(trustRaw.fingerprint, "host.trust.fingerprint", 500);
  const expectedFingerprint = optionalString(trustRaw.expectedFingerprint, "host.trust.expectedFingerprint", 500);
  const trustIssues: string[] = [];
  if (!trustTrusted) trustIssues.push(`Host "${alias}" is not trusted; trust its host key before mapping roots or running operations.`);
  let fingerprintVerified: boolean | null = null;
  if (expectedFingerprint !== null) {
    if (fingerprint === null) {
      fingerprintVerified = false;
      trustIssues.push(`Host key fingerprint was not recorded; expected "${expectedFingerprint}" could not be verified.`);
    } else {
      fingerprintVerified = fingerprint === expectedFingerprint;
      if (!fingerprintVerified) trustIssues.push(`Host key fingerprint "${fingerprint}" does not match expected "${expectedFingerprint}".`);
    }
  }
  const trustAccepted = trustTrusted && trustIssues.length === 0;

  if (!Array.isArray(opts.roots) || opts.roots.length < 1 || opts.roots.length > 50) throw new Error("roots must be an array of 1 to 50 entries.");
  const roots: ParsedRoot[] = [];
  const rootNames = new Set<string>();
  const localRoots = new Set<string>();
  const remoteRoots = new Set<string>();
  for (let index = 0; index < opts.roots.length; index++) {
    const raw = opts.roots[index];
    const path = `roots[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const name = nonEmpty(raw.name, `${path}.name`, 200);
    if (rootNames.has(name)) throw new Error(`Duplicate root name "${name}".`);
    rootNames.add(name);
    const localPath = normalizeAbsolutePosix(raw.localPath, `${path}.localPath`);
    const remotePath = normalizeAbsolutePosix(raw.remotePath, `${path}.remotePath`);
    if (localRoots.has(localPath)) throw new Error(`Duplicate root localPath "${localPath}".`);
    if (remoteRoots.has(remotePath)) throw new Error(`Duplicate root remotePath "${remotePath}".`);
    localRoots.add(localPath);
    remoteRoots.add(remotePath);
    roots.push({ name, localPath, remotePath });
  }

  let pathQueryInputs: Array<{ id: string; path: string }> = [];
  if (opts.paths !== undefined) {
    if (!Array.isArray(opts.paths) || opts.paths.length > 200) throw new Error("paths must be an array of up to 200 entries.");
    const seenPathIds = new Set<string>();
    pathQueryInputs = opts.paths.map((raw, index) => {
      const path = `paths[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = nonEmpty(raw.id, `${path}.id`, 200);
      if (seenPathIds.has(id)) throw new Error(`Duplicate path query id "${id}".`);
      seenPathIds.add(id);
      return { id, path: normalizeAbsolutePosix(raw.path, `${path}.path`) };
    });
  }
  const pathMappings: SshPathMappingReport[] = pathQueryInputs.map(query => {
    const mapped = mapPath(query.path, roots);
    return { id: query.id, ...mapped };
  });

  if (!isObject(opts.remoteProbe)) throw new Error("remoteProbe must be an object.");
  const probeRaw = opts.remoteProbe;
  const probeHost = nonEmpty(probeRaw.host, "remoteProbe.host", 200);
  const probeConnected = boolean(probeRaw.connected, "remoteProbe.connected");
  const parseTool = (value: unknown, path: string): ParsedTool | null => {
    if (value === undefined) return null;
    if (!isObject(value)) throw new Error(`${path} must be an object.`);
    return { path: nonEmpty(value.path, `${path}.path`, 1000), version: nonEmpty(value.version, `${path}.version`, 300) };
  };
  let compilersRaw: Record<string, unknown> = {};
  if (probeRaw.compilers !== undefined) {
    if (!isObject(probeRaw.compilers)) throw new Error("remoteProbe.compilers must be an object.");
    compilersRaw = probeRaw.compilers;
    for (const key of Object.keys(compilersRaw)) {
      if (!["c", "cxx", "cmake"].includes(key)) throw new Error(`remoteProbe.compilers.${key} is not supported (expected c, cxx or cmake).`);
    }
  }
  const adaptersRaw: Record<string, unknown> = {};
  if (probeRaw.adapters !== undefined) {
    if (!isObject(probeRaw.adapters)) throw new Error("remoteProbe.adapters must be an object.");
    Object.assign(adaptersRaw, probeRaw.adapters);
    for (const key of Object.keys(adaptersRaw)) {
      if (!["languageServer", "debugAdapter"].includes(key)) throw new Error(`remoteProbe.adapters.${key} is not supported (expected languageServer or debugAdapter).`);
    }
  }
  const parseAdapter = (value: unknown, path: string): ParsedAdapter | null => {
    if (value === undefined) return null;
    if (!isObject(value)) throw new Error(`${path} must be an object.`);
    return { path: nonEmpty(value.path, `${path}.path`, 1000), version: optionalString(value.version, `${path}.version`, 300) };
  };
  const probe: ParsedProbe = {
    host: probeHost, connected: probeConnected,
    compilers: {
      c: parseTool(compilersRaw.c, "remoteProbe.compilers.c"),
      cxx: parseTool(compilersRaw.cxx, "remoteProbe.compilers.cxx"),
      cmake: parseTool(compilersRaw.cmake, "remoteProbe.compilers.cmake"),
    },
    adapters: {
      languageServer: parseAdapter(adaptersRaw.languageServer, "remoteProbe.adapters.languageServer"),
      debugAdapter: parseAdapter(adaptersRaw.debugAdapter, "remoteProbe.adapters.debugAdapter"),
    },
  };
  const probeIssues: string[] = [];
  const selectedHostMatches = probe.host === alias;
  if (!selectedHostMatches) probeIssues.push(`Remote probe targets host "${probe.host}", not selected host "${alias}".`);
  if (!probe.connected) probeIssues.push(`Host "${probe.host}" is not connected; compiler, CMake, language-server and debug-adapter discovery is unavailable.`);
  const connected = probe.connected && selectedHostMatches;
  const availableCapabilities: string[] = [];
  const missingCapabilities: string[] = [];
  const checkCapability = (name: string, present: boolean): boolean => {
    if (connected && present) { availableCapabilities.push(name); return true; }
    missingCapabilities.push(name);
    return false;
  };
  checkCapability("compiler:c", probe.compilers.c !== null);
  checkCapability("compiler:cxx", probe.compilers.cxx !== null);
  checkCapability("compiler:cmake", probe.compilers.cmake !== null);
  checkCapability("language-server", probe.adapters.languageServer !== null);
  checkCapability("debug-adapter", probe.adapters.debugAdapter !== null);

  if (!isObject(opts.executionApproval)) throw new Error("executionApproval must be an object.");
  const approvalRaw = opts.executionApproval;
  const approvalTargetHost = nonEmpty(approvalRaw.targetHost, "executionApproval.targetHost", 200);
  const approvalApproved = boolean(approvalRaw.approved, "executionApproval.approved");
  const approvalIssues: string[] = [];
  let approvalState: SshDevRootsReport["executionApproval"]["state"];
  if (approvalTargetHost !== alias) {
    approvalState = "host-mismatch";
    approvalIssues.push(`Execution approval names host "${approvalTargetHost}", not selected host "${alias}"; separate approval for "${alias}" is required.`);
  } else if (!approvalApproved) {
    approvalState = "awaiting-approval";
    approvalIssues.push(`Execution on host "${alias}" awaits separate user approval bound to that host.`);
  } else {
    approvalState = "approved";
  }

  if (!Array.isArray(opts.operations) || opts.operations.length < 1 || opts.operations.length > 200) throw new Error("operations must be an array of 1 to 200 entries.");
  const operations: SshOperationReport[] = [];
  const operationIds = new Set<string>();
  for (let index = 0; index < opts.operations.length; index++) {
    const raw = opts.operations[index];
    const path = `operations[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (operationIds.has(id)) throw new Error(`Duplicate operation id "${id}".`);
    operationIds.add(id);
    if (!OPERATION_KINDS.includes(raw.kind as SshOperationKind)) throw new Error(`${path}.kind must be cmake-configure, cmake-build, language-server or debug-adapter.`);
    const kind = raw.kind as SshOperationKind;
    const workingDirectoryInput = normalizeAbsolutePosix(raw.workingDirectory, `${path}.workingDirectory`);
    const opHost = optionalString(raw.host, `${path}.host`, 200) ?? alias;
    const command = nonEmpty(raw.command, `${path}.command`, 500);
    let args: string[] = [];
    if (raw.args !== undefined) {
      if (!Array.isArray(raw.args) || raw.args.length > 1000) throw new Error(`${path}.args must be an array of up to 1000 strings.`);
      args = raw.args.map((arg, argIndex) => {
        if (typeof arg !== "string" || arg.length > 2000) throw new Error(`${path}.args[${argIndex}] must be a string up to 2000 characters.`);
        return arg;
      });
    }
    const mapped = mapPath(workingDirectoryInput, roots);
    const opIssues: string[] = [];
    const hostMatches = opHost === alias;
    if (!hostMatches) opIssues.push(`Operation targets host "${opHost}", not selected host "${alias}".`);
    if (!trustAccepted) opIssues.push(`Host "${alias}" is not trusted; this operation cannot target its remote root.`);
    for (const issue of mapped.issues) opIssues.push(issue);
    let requiredCapabilities: string[] = [];
    if (kind === "cmake-configure" || kind === "cmake-build") requiredCapabilities = ["compiler:c", "compiler:cxx", "compiler:cmake"];
    else if (kind === "language-server") requiredCapabilities = ["language-server"];
    else requiredCapabilities = ["debug-adapter"];
    const missing = requiredCapabilities.filter(capability => !availableCapabilities.includes(capability));
    if (missing.length > 0) opIssues.push(`Required capability/capabilities unavailable on selected host "${alias}": ${missing.join(", ")}.`);
    const commandLine = [command, ...args].map(shQuote).join(" ");
    let sshPreview: string | null = null;
    if (mapped.mapped && mapped.remotePath !== null) {
      const remoteShellCommand = `cd ${shQuote(mapped.remotePath)} && ${commandLine}`;
      sshPreview = `ssh -o BatchMode=yes ${shQuote(alias)} -- ${shQuote(remoteShellCommand)}`;
    }
    const planningStatus: SshOperationReport["planningStatus"] = opIssues.length === 0 ? "ready" : "blocked";
    operations.push({
      id, kind, targetHost: alias, hostMatches, workingDirectory: mapped, command, args, commandLine, sshPreview,
      requiredCapabilities, missingCapabilities: missing, planningStatus, approval: approvalState,
      requiresSeparateExecutionApproval: true, executionApprovedForHost: approvalState === "approved",
      ready: planningStatus === "ready", mayExecute: false, executed: false, issues: opIssues,
    });
  }

  if (!isObject(opts.builds)) throw new Error("builds must be an object.");
  if (!isObject(opts.builds.local)) throw new Error("builds.local must be an object.");
  if (!isObject(opts.builds.remote)) throw new Error("builds.remote must be an object.");
  const localBuilds = opts.builds.local as unknown as BuildIdentityRecordInput;
  const remoteBuilds = opts.builds.remote as unknown as BuildIdentityRecordInput;
  const localIdentity = evaluateBuildIdentity({ record: localBuilds, redaction: { roots: roots.map(root => root.localPath) } });
  const localIdentityRaw = localIdentity.identity;
  const expectedFromLocal: BuildExpectedInput = {
    sourceRevision: localIdentityRaw.sourceRevision,
    ...(localIdentityRaw.compiler
      ? {
        compiler: {
          ...(localIdentityRaw.compiler.id !== null ? { id: localIdentityRaw.compiler.id } : {}),
          ...(localIdentityRaw.compiler.version !== null ? { version: localIdentityRaw.compiler.version } : {}),
        },
      }
      : {}),
    enabledApplications: localIdentityRaw.enabledApplications,
    ...(localIdentityRaw.pythonAbi !== null ? { pythonAbi: localIdentityRaw.pythonAbi } : {}),
    ...(localIdentityRaw.platform !== null ? { platform: localIdentityRaw.platform } : {}),
  };
  const remoteIdentity = evaluateBuildIdentity({
    record: remoteBuilds, expected: expectedFromLocal, redaction: { roots: roots.map(root => root.remotePath) },
  });
  const comparableIdentity = (identity: BuildIdentityReport["identity"]) => ({
    sourceRevision: identity.sourceRevision,
    localChanges: identity.localChanges.map(change => ({ path: change.path, digest: change.digest, summary: change.summary })).sort((a, b) => a.path.localeCompare(b.path)),
    compiler: identity.compiler,
    cmakeCache: Object.fromEntries(Object.keys(identity.cmakeCache).sort().map(key => [key, identity.cmakeCache[key]])),
    enabledApplications: identity.enabledApplications.slice().sort(),
    pythonAbi: identity.pythonAbi,
    platform: identity.platform,
    customApplication: identity.customApplication,
    loadedLibraries: identity.loadedLibraries.map(library => ({ name: library.name, path: library.path, sha256: library.sha256 })).sort((a, b) => a.path.localeCompare(b.path)),
  });
  const localComparable = comparableIdentity(localIdentity.identity);
  const remoteComparable = comparableIdentity(remoteIdentity.identity);
  const localComparableDigest = sha256(canonicalize(localComparable));
  const remoteComparableDigest = sha256(canonicalize(remoteComparable));
  const comparableKeys: Array<keyof typeof localComparable> = [
    "sourceRevision", "localChanges", "compiler", "cmakeCache", "enabledApplications", "pythonAbi", "platform", "customApplication", "loadedLibraries",
  ];
  const differences = comparableKeys.filter(key => canonicalize(localComparable[key]) !== canonicalize(remoteComparable[key]));
  const identitiesMatch = differences.length === 0;
  const expectedMatches = remoteIdentity.expectedComparison.matches;

  if (!Array.isArray(opts.referenceResults) || opts.referenceResults.length < 1 || opts.referenceResults.length > 100) throw new Error("referenceResults must be an array of 1 to 100 entries.");
  const referenceResults: SshReferenceResultReport[] = [];
  const referenceIds = new Set<string>();
  for (let index = 0; index < opts.referenceResults.length; index++) {
    const raw = opts.referenceResults[index];
    const path = `referenceResults[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (referenceIds.has(id)) throw new Error(`Duplicate reference result id "${id}".`);
    referenceIds.add(id);
    const name = nonEmpty(raw.name, `${path}.name`, 500);
    if (!isObject(raw.local)) throw new Error(`${path}.local must be an object.`);
    if (!isObject(raw.remote)) throw new Error(`${path}.remote must be an object.`);
    const localValue = raw.local.value === null ? null : finiteNumber(raw.local.value, `${path}.local.value`);
    const remoteValue = raw.remote.value === null ? null : finiteNumber(raw.remote.value, `${path}.remote.value`);
    const localUnit = nonEmpty(raw.local.unit, `${path}.local.unit`, 100);
    const remoteUnit = nonEmpty(raw.remote.unit, `${path}.remote.unit`, 100);
    if (!isObject(raw.tolerance)) throw new Error(`${path}.tolerance must be an object.`);
    const absoluteTolerance = raw.tolerance.absolute === undefined ? null : nonNegativeNumber(raw.tolerance.absolute, `${path}.tolerance.absolute`);
    const relativeTolerance = raw.tolerance.relativePercent === undefined ? null : nonNegativeNumber(raw.tolerance.relativePercent, `${path}.tolerance.relativePercent`);
    if (absoluteTolerance === null && relativeTolerance === null) throw new Error(`${path}.tolerance must declare absolute and/or relativePercent.`);
    const reasons: string[] = [];
    let signedDifference: number | null = null;
    let absoluteDifference: number | null = null;
    let relativeDifferencePercent: number | null = null;
    let withinAbsolute: boolean | null = null;
    let withinRelative: boolean | null = null;
    let withinTolerance: boolean | null = null;
    let status: SshReferenceResultReport["status"];
    if (localUnit !== remoteUnit) {
      status = "unit-mismatch";
      reasons.push(`Local unit "${localUnit}" differs from remote unit "${remoteUnit}"; no unit conversion is inferred.`);
    } else if (localValue === null || remoteValue === null) {
      status = "unavailable";
      if (localValue === null) reasons.push("Local reference value is missing (null); no comparison was invented.");
      if (remoteValue === null) reasons.push("Remote reference value is missing (null); no comparison was invented.");
    } else {
      signedDifference = remoteValue - localValue;
      absoluteDifference = Math.abs(signedDifference);
      const scale = Math.max(Math.abs(localValue), Math.abs(remoteValue), 1e-12);
      relativeDifferencePercent = (absoluteDifference / scale) * 100;
      withinAbsolute = absoluteTolerance !== null ? absoluteDifference <= absoluteTolerance : null;
      withinRelative = relativeTolerance !== null ? relativeDifferencePercent <= relativeTolerance : null;
      withinTolerance = (withinAbsolute === null || withinAbsolute) && (withinRelative === null || withinRelative);
      status = withinTolerance ? "within-tolerance" : "outside-tolerance";
      if (!withinAbsolute && absoluteTolerance !== null) reasons.push(`Absolute difference ${absoluteDifference} exceeds absolute tolerance ${absoluteTolerance}.`);
      if (!withinRelative && relativeTolerance !== null) reasons.push(`Relative difference ${relativeDifferencePercent}% exceeds relative tolerance ${relativeTolerance}%.`);
    }
    referenceResults.push({
      id, name, local: { value: localValue, unit: localUnit }, remote: { value: remoteValue, unit: remoteUnit },
      tolerance: { absolute: absoluteTolerance, relativePercent: relativeTolerance },
      signedDifference, absoluteDifference, relativeDifferencePercent, withinAbsolute, withinRelative, withinTolerance, status, reasons,
    });
  }

  let interruption: SshInterruptionReport | null = null;
  if (opts.interruption !== undefined) {
    if (!isObject(opts.interruption)) throw new Error("interruption must be an object.");
    const intr = opts.interruption;
    if (!isObject(intr.attempt)) throw new Error("interruption.attempt must be an object.");
    const attemptRaw = intr.attempt;
    const attemptId = nonEmpty(attemptRaw.id, "interruption.attempt.id", 200);
    if (!BUILD_ATTEMPT_KINDS.includes(attemptRaw.kind as never)) throw new Error("interruption.attempt.kind must be cmake-configure or cmake-build.");
    const attemptKind = attemptRaw.kind as "cmake-configure" | "cmake-build";
    const attemptHost = nonEmpty(attemptRaw.host, "interruption.attempt.host", 200);
    const attemptPid = attemptRaw.pid === undefined ? null : positiveInteger(attemptRaw.pid, "interruption.attempt.pid");
    const attemptCommand = nonEmpty(attemptRaw.command, "interruption.attempt.command", 500);
    const attemptStartedAt = optionalString(attemptRaw.startedAt, "interruption.attempt.startedAt", 100);
    const reconnected = boolean(intr.reconnected, "interruption.reconnected");
    if (!Array.isArray(intr.observed) || intr.observed.length > 500) throw new Error("interruption.observed must be an array of up to 500 entries.");
    const observed = intr.observed.map((raw, index) => {
      const path = `interruption.observed[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      return {
        pid: positiveInteger(raw.pid, `${path}.pid`), host: nonEmpty(raw.host, `${path}.host`, 200),
        command: nonEmpty(raw.command, `${path}.command`, 500),
        alive: boolean(raw.alive, `${path}.alive`),
        startedAt: optionalString(raw.startedAt, `${path}.startedAt`, 100),
      };
    });
    let buildOutput: SshInterruptionReport["buildOutput"] = null;
    if (intr.buildOutput !== undefined) {
      if (!isObject(intr.buildOutput)) throw new Error("interruption.buildOutput must be an object.");
      const bo = intr.buildOutput;
      buildOutput = {
        present: boolean(bo.present, "interruption.buildOutput.present"),
        succeeded: boolean(bo.succeeded, "interruption.buildOutput.succeeded"),
        path: optionalString(bo.path, "interruption.buildOutput.path", 1000),
      };
    }
    const intrIssues: string[] = [];
    const matched: SshInterruptionReport["matchedProcesses"] = [];
    let outcome: SshInterruptionOutcome;
    let recommendation: string;
    let retryOffered = false;
    if (attemptHost !== alias) {
      outcome = "host-mismatch";
      recommendation = "select-the-target-host";
      intrIssues.push(`Interrupted build attempt targets host "${attemptHost}", not selected host "${alias}"; its process cannot be reconciled from this plan.`);
    } else if (!reconnected) {
      outcome = "disconnected";
      recommendation = "reconnect-and-reconcile";
      intrIssues.push("Connection is still down; reconnect and reconcile the existing build process before offering a retry.");
    } else {
      const candidates: Array<{ observed: typeof observed[number]; startTimeVerified: boolean }> = [];
      for (const entry of observed) {
        if (entry.host !== attemptHost || entry.command !== attemptCommand) continue;
        if (attemptPid !== null && entry.pid !== attemptPid) continue;
        if (attemptStartedAt !== null && entry.startedAt !== null && entry.startedAt !== attemptStartedAt) continue;
        const startTimeVerified = !(attemptStartedAt !== null && entry.startedAt === null);
        candidates.push({ observed: entry, startTimeVerified });
      }
      for (const candidate of candidates) {
        matched.push({
          pid: candidate.observed.pid, host: candidate.observed.host, command: candidate.observed.command,
          alive: candidate.observed.alive, startedAt: candidate.observed.startedAt, startTimeVerified: candidate.startTimeVerified,
        });
      }
      const unverified = candidates.filter(candidate => !candidate.startTimeVerified);
      const verified = candidates.filter(candidate => candidate.startTimeVerified);
      if (candidates.length === 0) {
        if (buildOutput !== null && buildOutput.present) {
          outcome = "build-result-present";
          recommendation = "review-existing-build-output";
          intrIssues.push("Reconnect found no existing build process, but a build output is already present; reconcile that output instead of retrying.");
        } else {
          outcome = "no-existing-process";
          recommendation = "offer-reviewed-retry";
          retryOffered = true;
        }
      } else if (candidates.length > 1) {
        outcome = "ambiguous-process-match";
        recommendation = "resolve-process-identity";
        intrIssues.push(`Reconnect observed ${candidates.length} candidate processes matching the interrupted build; resolve process identity before offering a retry.`);
      } else if (unverified.length > 0) {
        outcome = "uncertain-process-match";
        recommendation = "verify-process-start-time";
        intrIssues.push("Observed matching process lacks the attempt's recorded start time; process identity cannot be verified and no retry is offered.");
      } else if (verified[0].observed.alive) {
        outcome = "existing-process-running";
        recommendation = "reconcile-existing-process";
        intrIssues.push(`Existing build process pid ${verified[0].observed.pid} is still running after reconnect; reconcile/observe it instead of starting a duplicate build.`);
      } else {
        outcome = "existing-process-finished";
        recommendation = "collect-finished-result";
        intrIssues.push(`Existing build process pid ${verified[0].observed.pid} finished during the disconnect; inspect its result/log before any retry.`);
      }
    }
    const retryPlan: SshInterruptionReport["retryPlan"] = {
      offered: retryOffered,
      requiresConfirmation: true,
      requiresSeparateExecutionApproval: true,
      executionApprovedForHost: approvalState === "approved",
      executionAllowed: false,
      note: retryOffered
        ? "Reconnect reconciled the interrupted attempt: no existing process and no existing build output. A retry may be offered only after explicit user confirmation and separate host-bound execution approval; nothing was executed."
        : `Retry is not offered: ${recommendation}. Reconcile the existing process, output or connection first; nothing was executed.`,
    };
    interruption = {
      attempt: { id: attemptId, kind: attemptKind, host: attemptHost, pid: attemptPid, command: attemptCommand, startedAt: attemptStartedAt },
      reconnected, observedCount: observed.length, matchedProcesses: matched, outcome, recommendation,
      retryOffered, retryPlan, buildOutput, issues: intrIssues,
    };
  }

  const blockers: string[] = [];
  for (const issue of trustIssues) blockers.push(`Host trust: ${issue}`);
  for (const issue of probeIssues) blockers.push(`Remote probe: ${issue}`);
  for (const mapping of pathMappings) {
    for (const issue of mapping.issues) blockers.push(`Path "${mapping.id}": ${issue}`);
  }
  if (approvalState === "host-mismatch") blockers.push(`Execution approval: ${approvalIssues[0]}`);
  for (const operation of operations) {
    for (const issue of operation.issues) blockers.push(`Operation "${operation.id}": ${issue}`);
  }
  if (!identitiesMatch) blockers.push(`Build identity differs between local and remote host after root redaction (differences: ${differences.join(", ")}).`);
  if (expectedMatches === false) {
    for (const mismatch of remoteIdentity.expectedComparison.mismatches) {
      blockers.push(`Build identity mismatch (${mismatch.field}): ${mismatch.reason} Expected ${mismatch.expected}, recorded ${mismatch.recorded}.`);
    }
  }
  for (const reference of referenceResults) {
    if (reference.status === "within-tolerance") continue;
    const reasonText = reference.reasons.join(" ") || reference.status;
    blockers.push(`Reference result "${reference.id}" (${reference.name}): ${reasonText}`);
  }
  if (interruption !== null) {
    for (const issue of interruption.issues) blockers.push(`Interruption: ${issue}`);
  }

  const mappedPaths = pathMappings.filter(mapping => mapping.mapped).length;
  const unmappedPaths = pathMappings.filter(mapping => !mapping.mapped && !mapping.ambiguous).length;
  const ambiguousPaths = pathMappings.filter(mapping => mapping.ambiguous).length;
  const readyOperations = operations.filter(operation => operation.planningStatus === "ready").length;
  const referencePassed = referenceResults.filter(reference => reference.status === "within-tolerance").length;
  const summary = {
    roots: roots.length, pathMappings: pathMappings.length, mappedPaths, unmappedPaths, ambiguousPaths,
    operations: operations.length, readyOperations, blockedOperations: operations.length - readyOperations,
    connected, approvalState,
    identitiesMatch, referencePassed, referenceFailed: referenceResults.length - referencePassed,
    interruptionOutcome: interruption?.outcome ?? null, retryOffered: interruption?.retryOffered ?? null,
    blockerCount: blockers.length,
  };
  const status: SshDevRootsReport["status"] = blockers.length > 0 ? "blocked" : approvalState === "approved" ? "ready" : "awaiting-approval";

  const findings: string[] = [];
  findings.push(`SSH development roots plan for host "${alias}" (${user ?? "default user"}${port !== null ? `:${port}` : ""}, config ${configSource}): trust accepted=${trustAccepted}; ${roots.length} root(s), ${pathMappings.length} path mapping(s) (${mappedPaths} mapped, ${unmappedPaths} unmapped, ${ambiguousPaths} ambiguous); ${readyOperations}/${operations.length} operation(s) ready; connected=${connected}; execution approval state ${approvalState}; build identities match=${identitiesMatch}; reference results ${referencePassed}/${referenceResults.length} within tolerance; status ${status}.`);
  findings.push(`Trust: trusted=${trustTrusted}, fingerprint=${fingerprint ?? "none"}, expectedFingerprint=${expectedFingerprint ?? "none"}, verified=${fingerprintVerified ?? "n/a"}, accepted=${trustAccepted}.${trustIssues.length > 0 ? ` Issues: ${trustIssues.join(" ")}` : ""}`);
  for (const root of roots) findings.push(`Root "${root.name}": local "${root.localPath}" <-> remote "${root.remotePath}".`);
  for (const mapping of pathMappings) {
    findings.push(`Path mapping "${mapping.id}" for "${mapping.inputPath}": mapped=${mapping.mapped}${mapping.mapped ? ` direction ${mapping.direction} via root "${mapping.rootName}" -> local "${mapping.localPath}", remote "${mapping.remotePath}"` : mapping.ambiguous ? ` ambiguous candidates [${mapping.candidates.join("; ")}]` : " outside roots"}.${mapping.issues.length > 0 ? ` Issues: ${mapping.issues.join(" ")}` : ""}`);
  }
  findings.push(`Remote discovery (probe host "${probe.host}", selected "${alias}", connected=${probeConnected}): C=${formatTool(probe.compilers.c)}, CXX=${formatTool(probe.compilers.cxx)}, CMake=${formatTool(probe.compilers.cmake)}, language server=${formatAdapter(probe.adapters.languageServer)}, debug adapter=${formatAdapter(probe.adapters.debugAdapter)}; available [${availableCapabilities.join(", ") || "none"}], missing [${missingCapabilities.join(", ") || "none"}].`);
  if (probeIssues.length > 0) findings.push(`Remote probe issues: ${probeIssues.join(" ")}`);
  findings.push(`Execution approval: targetHost "${approvalTargetHost}", selected host "${alias}", approved=${approvalApproved}, state ${approvalState} (separate from host/file trust; executionAllowed=false).${approvalIssues.length > 0 ? ` ${approvalIssues.join(" ")}` : ""}`);
  for (const operation of operations) {
    findings.push(`Operation "${operation.id}" (${operation.kind}): target host "${operation.targetHost}" (matches=${operation.hostMatches}), working directory "${operation.workingDirectory.inputPath}" -> ${operation.workingDirectory.mapped ? `local "${operation.workingDirectory.localPath}", remote "${operation.workingDirectory.remotePath}" via root "${operation.workingDirectory.rootName}"` : "unmapped"}; command line ${operation.commandLine}; required capabilities [${operation.requiredCapabilities.join(", ")}] missing [${operation.missingCapabilities.join(", ") || "none"}]; planning ${operation.planningStatus}, approval ${operation.approval}, ready=${operation.ready}, mayExecute=false, executed=false.${operation.sshPreview ? ` SSH preview: ${operation.sshPreview}` : " No SSH preview (working directory did not map)."}`);
    for (const issue of operation.issues) findings.push(`Operation "${operation.id}" issue: ${issue}`);
  }
  findings.push(`Cross-host build identity: local digest ${localIdentity.identity.identityDigest}, remote digest ${remoteIdentity.identity.identityDigest}; comparable (root-redacted) digests local ${localComparableDigest} remote ${remoteComparableDigest}, identitiesMatch=${identitiesMatch}${differences.length > 0 ? ` (differences: ${differences.join(", ")})` : ""}; expected-vs-local matches=${expectedMatches ?? "n/a"}; local record complete=${localIdentity.recordCompleteness.complete}${localIdentity.recordCompleteness.complete ? "" : ` (${localIdentity.recordCompleteness.gaps.join(" ")})`}, remote record complete=${remoteIdentity.recordCompleteness.complete}${remoteIdentity.recordCompleteness.complete ? "" : ` (${remoteIdentity.recordCompleteness.gaps.join(" ")})`}.`);
  for (const mismatch of remoteIdentity.expectedComparison.mismatches) findings.push(`Build mismatch (${mismatch.field}): ${mismatch.reason} Expected ${mismatch.expected}, recorded ${mismatch.recorded}.`);
  for (const reference of referenceResults) {
    findings.push(`Reference result "${reference.id}" (${reference.name}): local ${reference.local.value ?? "missing"} ${reference.local.unit}, remote ${reference.remote.value ?? "missing"} ${reference.remote.unit}, signed difference ${reference.signedDifference ?? "n/a"}, absolute difference ${reference.absoluteDifference ?? "n/a"}, relative ${reference.relativeDifferencePercent !== null ? `${reference.relativeDifferencePercent}%` : "n/a"}; tolerance absolute=${reference.tolerance.absolute ?? "none"}, relativePercent=${reference.tolerance.relativePercent ?? "none"}; withinAbsolute=${reference.withinAbsolute ?? "n/a"}, withinRelative=${reference.withinRelative ?? "n/a"}, withinTolerance=${reference.withinTolerance ?? "n/a"}, status ${reference.status}.${reference.reasons.length > 0 ? ` ${reference.reasons.join(" ")}` : ""}`);
  }
  if (interruption !== null) {
    findings.push(`Interruption attempt "${interruption.attempt.id}" (${interruption.attempt.kind}, host "${interruption.attempt.host}", pid ${interruption.attempt.pid ?? "unrecorded"}, command "${interruption.attempt.command}"): reconnected=${interruption.reconnected}, observed ${interruption.observedCount} process(es), matched ${interruption.matchedProcesses.length}, outcome ${interruption.outcome}, recommendation ${interruption.recommendation}, retryOffered=${interruption.retryOffered}, buildOutputPresent=${interruption.buildOutput?.present ?? false}. Retry plan: requiresConfirmation=true, requiresSeparateExecutionApproval=true, executionApprovedForHost=${interruption.retryPlan.executionApprovedForHost}, executionAllowed=false. ${interruption.retryPlan.note}`);
    for (const matched of interruption.matchedProcesses) {
      findings.push(`Matched process pid ${matched.pid} on "${matched.host}" command "${matched.command}" alive=${matched.alive} startedAt=${matched.startedAt ?? "unrecorded"} startTimeVerified=${matched.startTimeVerified}.`);
    }
    for (const issue of interruption.issues) findings.push(`Interruption issue: ${issue}`);
  } else {
    findings.push("No connection interruption recorded; retry reconciliation was not evaluated.");
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only plan: no SSH connection, host-key trust change, path mounting, compiler/CMake/language-server/debug-adapter invocation, build, process reconciliation, retry or transfer ran; host-bound execution approval is requested separately and nothing is executed (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1,
    targetHost: {
      alias, user, port, configSource,
      trust: { trusted: trustTrusted, fingerprint, expectedFingerprint, fingerprintVerified, trustAccepted, issues: trustIssues },
    },
    roots: roots.map(root => ({ ...root })),
    pathMappings, discovery: {
      host: probe.host, selectedHostMatches, connected,
      compilers: probe.compilers, adapters: probe.adapters,
      availableCapabilities, missingCapabilities, issues: probeIssues,
    },
    executionApproval: {
      targetHost: approvalTargetHost, selectedHost: alias, approved: approvalApproved, state: approvalState,
      separateFromFileTrust: true, executionAllowed: false, issues: approvalIssues,
    },
    operations, buildComparison: {
      localIdentityDigest: localIdentity.identity.identityDigest,
      remoteIdentityDigest: remoteIdentity.identity.identityDigest,
      localComparableDigest, remoteComparableDigest, identitiesMatch, expectedMatches, differences,
      mismatches: remoteIdentity.expectedComparison.mismatches,
      localCompleteness: localIdentity.recordCompleteness, remoteCompleteness: remoteIdentity.recordCompleteness,
    },
    referenceResults, interruption, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `Host alias, user, port, config source and trust declarations are validated; host trust is accepted only when trust.trusted=true and every recorded expectedFingerprint matches trust.fingerprint (missing fingerprint with expected is false; no expected means trust.trusted alone). Roots are normalized absolute POSIX localPath/remotePath pairs with unique names and unique local/remote paths. Path mapping examines every root where the normalized input lies under localPath (direction local-to-remote) or under remotePath (remote-to-local); if located under localPath of a root that direction wins for that root; candidates sort by longest matched root prefix and must yield one distinct result — zero results is unmapped, ties are ambiguous; both add blockers for paths/operations. Remote probe must target the selected alias and be connected or all five capabilities (compiler:c, compiler:cxx, compiler:cmake, language-server, debug-adapter) are missing; operations map their workingDirectory, require op host match (default selected alias), trusted host, mapped working directory and kind-specific capabilities (cmake-configure/cmake-build require compiler:c, compiler:cxx, compiler:cmake; language-server requires language-server; debug-adapter requires debug-adapter). Command line = POSIX single-quoted command and args; SSH preview = ssh -o BatchMode=yes <alias> -- '<cd remoteWorkingDirectory && commandLine>'. Execution approval is separate from trust: targetHost must equal selected alias (else host-mismatch) and approved=true (else awaiting-approval); approval binds to the host and each operation requires separate execution approval; mayExecute/executed/executionAllowed stay false. Build identity records are normalized by buildIdentity.evaluateBuildIdentity with redaction roots local/remote respectively; remote also compares against expected fields derived from the local identity (sourceRevision, compiler id/version, enabledApplications, pythonAbi, platform) and both normalized identities are compared after replacing their roots with <root> via canonical JSON SHA-256 comparable digests over sourceRevision, sorted localChanges(path,digest,summary), compiler, sorted cmakeCache, sorted enabledApplications, pythonAbi, platform, customApplication, sorted loadedLibraries(name,path,sha256); differences name the unequal fields. Reference results require matching declared units (else unit-mismatch), non-null finite values (else unavailable), signedDifference = remote - local, absoluteDifference = |signedDifference|, relativeDifferencePercent = 100*absoluteDifference/max(|local|,|remote|,1e-12); tolerance limits are ANDed (absolute optional, relativePercent optional, at least one required) with withinAbsolute = absoluteDifference <= absolute, withinRelative = relativeDifferencePercent <= relativePercent, withinTolerance both applicable; status within-tolerance, outside-tolerance, unavailable or unit-mismatch. Interruption reconciliation: when attempt host differs outcome host-mismatch; when not reconnected outcome disconnected; otherwise candidate observed processes match on host and command plus pid when attempt records one plus startedAt when both record it; a candidate matching attempt.startedAt when observed startedAt is missing is unverified. 0 candidates with present build output => build-result-present, else no-existing-process and retryOffered=true; >1 candidate => ambiguous-process-match; only unverified candidates => uncertain-process-match; single verified alive => existing-process-running; single verified dead => existing-process-finished; every non-no-existing-process outcome adds a blocker. retryPlan offered only for no-existing-process, always requiresConfirmation=true, requiresSeparateExecutionApproval=true, executionApprovedForHost when approval state is approved, executionAllowed=false. status is blocked when blockers exist, else awaiting-approval unless approval state is approved, else ready. Nothing is connected, probed, built, reconciled or executed.`,
    assumptions: [
      "Host alias/user/port, SSH config source, trust/fingerprint declarations, local/remote root pairs, path queries, remote compiler/CMake/language-server/debug-adapter probe records, operation definitions, host-bound execution approval, local and remote build identity records, reference result values/units/tolerances and interruption attempt/observed-process/build-output records are explicit caller-supplied snapshots; the tool opens no SSH connection, reads no ssh config or known_hosts, mounts nothing, spawns no compiler/CMake/language-server/debugger, builds nothing, reconciles no process, requests no retry and executes nothing.",
      "Paths are treated as POSIX absolute strings normalized by collapsing duplicate/trailing slashes and refusing \".\" or \"..\" segments; Windows local paths are not modeled. Root matching uses lexical prefixes with longest-prefix selection, not realpath, symlink resolution or remote filesystem checks, so an unverified remote directory may not exist.",
      "Trust is a declaration plus optional recorded fingerprint equality against expectedFingerprint; no host-key exchange, known_hosts parse, SSH config resolution, identity-file handling, agent prompt or credential store is involved. Credentials are never requested or emitted.",
      "Execution approval is a separate host-bound declaration (targetHost equal to the selected alias, approved true) distinct from trusting the host or mapping roots; an approval for another host is a host-mismatch blocker. The plan only generates an illustrative ssh -o BatchMode=yes command preview using POSIX single quoting; it does not run the command, establish connection sharing, or verify remote tool paths/versions beyond supplied probe records.",
      "Remote compiler/CMake/language-server/debug-adapter discovery is trusted from the probe record for the selected alias when connected; tool versions, executable existence, architecture and environment are not independently checked, and capabilities are unavailable whenever the probe is disconnected or targets another host.",
      "Build identity comparison reuses buildIdentity.evaluateBuildIdentity for both records (including redaction and completeness); the cross-host comparable digests hash normalized identities after root redaction, so relative paths under each root and CMake cache values containing root prefixes line up when local and remote layouts correspond. Differences outside those roots remain distinct and are reported, as are recorded local changes, custom application, python ABI, platform and enabled application set changes.",
      "Reference results are compared directly in their declared units only when the local and remote unit strings match; no unit table or conversion is applied, missing values stay null/unavailable rather than zero, and tolerance checks require every declared limit (absolute and/or relativePercent) using scale max(|local|,|remote|,1e-12).",
      "Interruption reconciliation relies on observed host/command/pid/startedAt/alive declarations; matching requires host and command, pid equality when the attempt records a pid, and startedAt equality when both record it (a missing observed start time with a recorded attempt start time is an unverified match). Multiple candidates are ambiguous; only a reconnected attempt with zero candidates and no present build output offers a retry, which still requires confirmation and separate execution approval. A finished process, live process, present output or unknown identity blocks auto-retry; build output contents are not read.",
    ],
    exclusions: [
      "No actual SSH connection, authentication, host-key verification, config/known_hosts parsing, port forwarding, connection sharing/master setup, remote command execution, CMake configure/build, language server or debug adapter launch, process listing, signal, retry, cleanup or file transfer occurs; all observations are declarations.",
      "No remote filesystem path existence/symlink/realpath validation, Windows drive/UNC path handling, USER/HOME expansion (~) or environment-variable expansion is performed; configSource is echoed only.",
      "No credential, identity key, passphrase or agent interaction is modeled; SSH config options beyond alias/user/port/configSource, ProxyJump, control sockets, or Host blocks are not evaluated.",
      "No compiler/CMake/language-server/debug-adapter capability probing, version comparison, ABI check beyond the supplied build record, or platform architecture reasoning beyond the supplied probe and build identity records is performed.",
      "No automatic reconciliation, process attach, result collection, retry launch, approval grant or host trust change happens; retryPlan and sshPreview are advisory strings with executionAllowed=false everywhere.",
      "Reference result comparison includes no uncertainty propagation, unit conversion, statistics aggregation or tolerance selection beyond the explicitly declared limits and units; cross-host build comparison does not prove binaries produce identical results, hence the separate reference-result checks.",
    ],
  };
}

function formatTool(tool: ParsedTool | null): string {
  return tool ? `${tool.path} (${tool.version})` : "not discovered";
}
function formatAdapter(adapter: ParsedAdapter | null): string {
  return adapter ? `${adapter.path}${adapter.version ? ` (${adapter.version})` : ""}` : "not discovered";
}

const identityRecordSchema = {
  type: "object", additionalProperties: false, required: ["sourceRevision"],
  properties: {
    sourceRevision: { type: "string", minLength: 1 },
    localChanges: {
      type: "array", maxItems: 500,
      items: {
        type: "object", additionalProperties: false, required: ["path"],
        properties: { path: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 1 }, summary: { type: "string", minLength: 1 } },
      },
    },
    compiler: {
      type: "object", additionalProperties: false,
      properties: {
        id: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 },
        target: { type: "string", minLength: 1 }, generator: { type: "string", minLength: 1 },
      },
    },
    cmakeCache: { type: "object", additionalProperties: { type: "string" } },
    enabledApplications: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
    pythonAbi: { type: "string", minLength: 1 },
    loadedLibraries: {
      type: "array", maxItems: 5000,
      items: {
        type: "object", additionalProperties: false, required: ["path"],
        properties: { name: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 }, sha256: { type: "string", minLength: 1 } },
      },
    },
    platform: { type: "string", enum: ["linux", "macos", "windows"] },
    customApplication: { type: "string", minLength: 1 },
  },
};

export function sshDevRootsTool(): AppTool {
  return {
    name: "app__plan_ssh_dev_roots",
    description:
      "Read-only planner for trusted SSH development roots. Maps local and remote source paths through trusted root pairs, reports remote compiler/CMake/language-server/debug-adapter discovery on the selected host, requires a separate host-bound execution approval, compares build identities across hosts after root redaction and reference results in matching units, and reconciles a build process interrupted by a dropped connection before offering a reviewed retry. Never connects, builds, probes, executes or retries anything.",
    inputSchema: {
      type: "object", additionalProperties: false,
      required: ["host", "roots", "remoteProbe", "operations", "executionApproval", "builds", "referenceResults"],
      properties: {
        host: {
          type: "object", additionalProperties: false, required: ["alias", "trust"],
          properties: {
            alias: { type: "string", minLength: 1 }, user: { type: "string", minLength: 1 },
            port: { type: "integer", minimum: 1, maximum: 65535 }, configSource: { type: "string", minLength: 1 },
            trust: {
              type: "object", additionalProperties: false, required: ["trusted"],
              properties: {
                trusted: { type: "boolean" }, fingerprint: { type: "string", minLength: 1 },
                expectedFingerprint: { type: "string", minLength: 1 },
              },
            },
          },
        },
        roots: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["name", "localPath", "remotePath"],
            properties: {
              name: { type: "string", minLength: 1 }, localPath: { type: "string", minLength: 1 },
              remotePath: { type: "string", minLength: 1 },
            },
          },
        },
        paths: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "path"],
            properties: { id: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 } },
          },
        },
        remoteProbe: {
          type: "object", additionalProperties: false, required: ["host", "connected"],
          properties: {
            host: { type: "string", minLength: 1 }, connected: { type: "boolean" },
            compilers: {
              type: "object", additionalProperties: false,
              properties: {
                c: { type: "object", additionalProperties: false, required: ["path", "version"], properties: { path: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 } } },
                cxx: { type: "object", additionalProperties: false, required: ["path", "version"], properties: { path: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 } } },
                cmake: { type: "object", additionalProperties: false, required: ["path", "version"], properties: { path: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 } } },
              },
            },
            adapters: {
              type: "object", additionalProperties: false,
              properties: {
                languageServer: { type: "object", additionalProperties: false, required: ["path"], properties: { path: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 } } },
                debugAdapter: { type: "object", additionalProperties: false, required: ["path"], properties: { path: { type: "string", minLength: 1 }, version: { type: "string", minLength: 1 } } },
              },
            },
          },
        },
        operations: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "kind", "workingDirectory", "command"],
            properties: {
              id: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["cmake-configure", "cmake-build", "language-server", "debug-adapter"] },
              workingDirectory: { type: "string", minLength: 1 }, host: { type: "string", minLength: 1 },
              command: { type: "string", minLength: 1 },
              args: { type: "array", maxItems: 1000, items: { type: "string", maxLength: 2000 } },
            },
          },
        },
        executionApproval: {
          type: "object", additionalProperties: false, required: ["targetHost", "approved"],
          properties: { targetHost: { type: "string", minLength: 1 }, approved: { type: "boolean" } },
        },
        builds: {
          type: "object", additionalProperties: false, required: ["local", "remote"],
          properties: { local: identityRecordSchema, remote: identityRecordSchema },
        },
        referenceResults: {
          type: "array", minItems: 1, maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["id", "name", "local", "remote", "tolerance"],
            properties: {
              id: { type: "string", minLength: 1 }, name: { type: "string", minLength: 1 },
              local: {
                type: "object", additionalProperties: false, required: ["value", "unit"],
                properties: { value: { type: ["number", "null"] }, unit: { type: "string", minLength: 1 } },
              },
              remote: {
                type: "object", additionalProperties: false, required: ["value", "unit"],
                properties: { value: { type: ["number", "null"] }, unit: { type: "string", minLength: 1 } },
              },
              tolerance: {
                type: "object", additionalProperties: false,
                properties: { absolute: { type: "number", minimum: 0 }, relativePercent: { type: "number", minimum: 0 } },
              },
            },
          },
        },
        interruption: {
          type: "object", additionalProperties: false, required: ["attempt", "reconnected", "observed"],
          properties: {
            attempt: {
              type: "object", additionalProperties: false, required: ["id", "kind", "host", "command"],
              properties: {
                id: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["cmake-configure", "cmake-build"] },
                host: { type: "string", minLength: 1 }, pid: { type: "integer", minimum: 1 },
                command: { type: "string", minLength: 1 }, startedAt: { type: "string", minLength: 1 },
              },
            },
            reconnected: { type: "boolean" },
            observed: {
              type: "array", maxItems: 500,
              items: {
                type: "object", additionalProperties: false, required: ["pid", "host", "command", "alive"],
                properties: {
                  pid: { type: "integer", minimum: 1 }, host: { type: "string", minLength: 1 },
                  command: { type: "string", minLength: 1 }, alive: { type: "boolean" },
                  startedAt: { type: "string", minLength: 1 },
                },
              },
            },
            buildOutput: {
              type: "object", additionalProperties: false, required: ["present", "succeeded"],
              properties: { present: { type: "boolean" }, succeeded: { type: "boolean" }, path: { type: "string", minLength: 1 } },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateSshDevRoots(args as unknown as SshDevRootsOptions),
  };
}
