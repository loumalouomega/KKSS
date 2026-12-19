/**
 * Remote guided-workflow client acceptance audit over explicit records
 * (pure, Electron-free; no ssh, network, timers, filesystem or side effects).
 *
 * Audits a live native sshd record and explicit platform client records for
 * the remote guided flows (remote file open/staging, save/write-back,
 * interactive tty shell, queued solve with downloaded outputs whose checksums
 * are verified, and a cancelled receipt), plus the Windows OpenSSH connection
 * sharing limitation and the out-of-scope flags (port-forwarded remote UI and
 * remote WASM kernel execution). Nothing is connected, executed or fetched.
 */
import type { AppTool } from "../chat/appTools";

export type RemoteClientPlatform = "windows" | "macos" | "linux";
export type SshdRecordKind = "native" | "stand-in" | "mocked";
export type RemoteFlowKey = "openFile" | "saveFile" | "remoteShell" | "queuedSolve" | "checksumVerified" | "cancel";
export type RemoteClientFlows = Record<RemoteFlowKey, boolean>;

const PLATFORMS: RemoteClientPlatform[] = ["windows", "macos", "linux"];
const DEFAULT_REQUIRED_PLATFORMS: RemoteClientPlatform[] = ["windows", "macos"];
const SSHD_KINDS: SshdRecordKind[] = ["native", "stand-in", "mocked"];
const FLOW_KEYS: RemoteFlowKey[] = ["openFile", "saveFile", "remoteShell", "queuedSolve", "checksumVerified", "cancel"];

const FLOW_DESCRIPTIONS: Record<RemoteFlowKey, string> = {
  openFile: "Remote file open/staging flow (openFile)",
  saveFile: "Remote file save/write-back flow (saveFile)",
  remoteShell: "Interactive remote shell flow with tty (remoteShell)",
  queuedSolve: "Queued remote solve with downloaded outputs flow (queuedSolve)",
  checksumVerified: "Downloaded solve output checksum verification (checksumVerified)",
  cancel: "Cancellation receipt cancelled check (cancel)",
};

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  }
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
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseFlows(value: unknown, path: string): RemoteClientFlows {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  return {
    openFile: boolean(value.openFile, `${path}.openFile`),
    saveFile: boolean(value.saveFile, `${path}.saveFile`),
    remoteShell: boolean(value.remoteShell, `${path}.remoteShell`),
    queuedSolve: boolean(value.queuedSolve, `${path}.queuedSolve`),
    checksumVerified: boolean(value.checksumVerified, `${path}.checksumVerified`),
    cancel: boolean(value.cancel, `${path}.cancel`),
  };
}

interface ParsedSshd {
  live: boolean;
  kind: SshdRecordKind;
  host: string;
  loopback: boolean;
  flows: RemoteClientFlows;
}
interface ParsedClient {
  id: string;
  platform: RemoteClientPlatform;
  native: boolean;
  live: boolean;
  flows: RemoteClientFlows;
}
interface ParsedSharing {
  supported: boolean;
  batchRelyOnSharing: boolean;
}
interface ParsedScope {
  portForwardingRemoteUi: boolean;
  remoteWasmKernels: boolean;
}

export interface RemoteClientVerificationOptions {
  requiredPlatforms?: RemoteClientPlatform[];
  sshd: {
    live: boolean;
    kind: SshdRecordKind;
    host: string;
    loopback: boolean;
    flows: RemoteClientFlows;
  };
  clients: Array<{
    id?: string;
    platform: RemoteClientPlatform;
    native: boolean;
    live: boolean;
    flows: RemoteClientFlows;
  }>;
  connectionSharing: Partial<Record<RemoteClientPlatform, {
    supported: boolean;
    batchRelyOnSharing: boolean;
  }>>;
  scope: {
    portForwardingRemoteUi: boolean;
    remoteWasmKernels: boolean;
  };
}

export interface SshdVerificationReport {
  live: boolean;
  kind: SshdRecordKind;
  host: string;
  loopback: boolean;
  flows: RemoteClientFlows;
  flowsPassed: boolean;
  passed: boolean;
  issues: string[];
}

export interface ClientVerificationRecord {
  id: string;
  platform: RemoteClientPlatform;
  required: boolean;
  native: boolean;
  live: boolean;
  flows: RemoteClientFlows;
  flowsPassed: boolean;
  passed: boolean;
  issues: string[];
}

export interface ClientsVerificationReport {
  requiredPlatforms: RemoteClientPlatform[];
  records: ClientVerificationRecord[];
  missingPlatforms: RemoteClientPlatform[];
  optionalPlatforms: RemoteClientPlatform[];
  passed: boolean;
  issues: string[];
}

export interface ConnectionSharingVerificationRecord {
  platform: RemoteClientPlatform;
  required: boolean;
  supported: boolean;
  batchRelyOnSharing: boolean;
  passed: boolean;
  issues: string[];
}

export interface ConnectionSharingVerificationReport {
  requiredPlatforms: RemoteClientPlatform[];
  records: ConnectionSharingVerificationRecord[];
  missingPlatforms: RemoteClientPlatform[];
  passed: boolean;
  issues: string[];
}

export interface ScopeVerificationReport {
  portForwardingRemoteUi: boolean;
  remoteWasmKernels: boolean;
  passed: boolean;
  issues: string[];
}

export interface RemoteClientVerificationReport {
  version: 1;
  sshd: SshdVerificationReport;
  clients: ClientsVerificationReport;
  connectionSharing: ConnectionSharingVerificationReport;
  scope: ScopeVerificationReport;
  summary: {
    requiredPlatforms: number;
    clientRecords: number;
    clientsPassed: number;
    clientsFailed: number;
    missingPlatforms: number;
    optionalClientRecords: number;
    sshdPassed: boolean;
    loopbackSshd: boolean;
    connectionSharingRecords: number;
    connectionSharingMissing: number;
    connectionSharingPassed: boolean;
    scopePassed: boolean;
    blockers: number;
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

function missingFlowIssues(flows: RemoteClientFlows): string[] {
  const issues: string[] = [];
  for (const key of FLOW_KEYS) {
    if (!flows[key]) issues.push(`${FLOW_DESCRIPTIONS[key]} was not verified (${key}=false).`);
  }
  return issues;
}

function flowsPassed(flows: RemoteClientFlows): boolean {
  return FLOW_KEYS.every(key => flows[key]);
}

function flowSummary(flows: RemoteClientFlows): string {
  return FLOW_KEYS.map(key => `${key}=${flows[key]}`).join(", ");
}

export function evaluateRemoteClientVerification(options: RemoteClientVerificationOptions): RemoteClientVerificationReport {
  if (!isObject(options)) throw new Error("Remote-client verification arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;

  let requiredPlatforms: RemoteClientPlatform[] = [...DEFAULT_REQUIRED_PLATFORMS];
  if (opts.requiredPlatforms !== undefined) {
    if (!Array.isArray(opts.requiredPlatforms) || opts.requiredPlatforms.length < 1 || opts.requiredPlatforms.length > PLATFORMS.length) {
      throw new Error("requiredPlatforms must be an array of 1 to 3 unique platforms (windows, macos, linux).");
    }
    const seen = new Set<RemoteClientPlatform>();
    requiredPlatforms = [];
    for (let index = 0; index < opts.requiredPlatforms.length; index++) {
      const value = opts.requiredPlatforms[index];
      if (!PLATFORMS.includes(value as RemoteClientPlatform)) throw new Error(`requiredPlatforms[${index}] must be windows, macos or linux.`);
      const platform = value as RemoteClientPlatform;
      if (seen.has(platform)) throw new Error(`Duplicate required platform "${platform}".`);
      seen.add(platform);
      requiredPlatforms.push(platform);
    }
  }

  if (!isObject(opts.sshd)) throw new Error("sshd must be an object.");
  const rawSshd = opts.sshd;
  if (!SSHD_KINDS.includes(rawSshd.kind as SshdRecordKind)) throw new Error("sshd.kind must be native, stand-in or mocked.");
  const sshd: ParsedSshd = {
    live: boolean(rawSshd.live, "sshd.live"),
    kind: rawSshd.kind as SshdRecordKind,
    host: nonEmpty(rawSshd.host, "sshd.host", 500),
    loopback: boolean(rawSshd.loopback, "sshd.loopback"),
    flows: parseFlows(rawSshd.flows, "sshd.flows"),
  };

  if (!Array.isArray(opts.clients) || opts.clients.length > 12) throw new Error("clients must be an array of up to 12 entries.");
  const clients: ParsedClient[] = [];
  const clientPlatforms = new Set<RemoteClientPlatform>();
  for (let index = 0; index < opts.clients.length; index++) {
    const path = `clients[${index}]`;
    const raw = opts.clients[index];
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!PLATFORMS.includes(raw.platform as RemoteClientPlatform)) throw new Error(`${path}.platform must be windows, macos or linux.`);
    const platform = raw.platform as RemoteClientPlatform;
    if (clientPlatforms.has(platform)) throw new Error(`Duplicate client record for platform "${platform}".`);
    clientPlatforms.add(platform);
    const id = optionalString(raw.id, `${path}.id`, 200) ?? `${platform}-client`;
    clients.push({
      id,
      platform,
      native: boolean(raw.native, `${path}.native`),
      live: boolean(raw.live, `${path}.live`),
      flows: parseFlows(raw.flows, `${path}.flows`),
    });
  }

  if (!isObject(opts.connectionSharing)) throw new Error("connectionSharing must be an object.");
  const rawSharing = opts.connectionSharing;
  const sharing = new Map<RemoteClientPlatform, ParsedSharing>();
  for (const platform of PLATFORMS) {
    const value = rawSharing[platform];
    if (value === undefined) continue;
    const path = `connectionSharing.${platform}`;
    if (!isObject(value)) throw new Error(`${path} must be an object.`);
    sharing.set(platform, {
      supported: boolean(value.supported, `${path}.supported`),
      batchRelyOnSharing: boolean(value.batchRelyOnSharing, `${path}.batchRelyOnSharing`),
    });
  }

  if (!isObject(opts.scope)) throw new Error("scope must be an object.");
  const scope: ParsedScope = {
    portForwardingRemoteUi: boolean(opts.scope.portForwardingRemoteUi, "scope.portForwardingRemoteUi"),
    remoteWasmKernels: boolean(opts.scope.remoteWasmKernels, "scope.remoteWasmKernels"),
  };

  const requiredSet = new Set(requiredPlatforms);

  const sshdIssues: string[] = [];
  if (sshd.kind !== "native") {
    sshdIssues.push(`sshd record kind is "${sshd.kind}" not "native" (only a real native sshd satisfies remote client acceptance).`);
  }
  if (!sshd.live) {
    sshdIssues.push("sshd record did not record a live run (mocked/stand-in coverage does not close the remote-client gap).");
  }
  sshdIssues.push(...missingFlowIssues(sshd.flows));
  const sshdFlowsPassed = flowsPassed(sshd.flows);
  const sshdPassed = sshdIssues.length === 0;
  const sshdReport: SshdVerificationReport = {
    live: sshd.live,
    kind: sshd.kind,
    host: sshd.host,
    loopback: sshd.loopback,
    flows: { ...sshd.flows },
    flowsPassed: sshdFlowsPassed,
    passed: sshdPassed,
    issues: sshdIssues,
  };

  const clientAudits: ClientVerificationRecord[] = clients.map(record => {
    const required = requiredSet.has(record.platform);
    const issues: string[] = [];
    if (!record.native) {
      issues.push("Client record did not use a native client (native=false); a live run on the target operating system is required.");
    }
    if (!record.live) {
      issues.push("Client record did not record a live run (live=false); mocked or static coverage does not close the client gap.");
    }
    issues.push(...missingFlowIssues(record.flows));
    return {
      id: record.id,
      platform: record.platform,
      required,
      native: record.native,
      live: record.live,
      flows: { ...record.flows },
      flowsPassed: flowsPassed(record.flows),
      passed: issues.length === 0,
      issues,
    };
  });
  const recordedClientPlatforms = new Set(clients.map(client => client.platform));
  const missingPlatforms = requiredPlatforms.filter(platform => !recordedClientPlatforms.has(platform));
  const optionalPlatforms = clients.filter(client => !requiredSet.has(client.platform)).map(client => client.platform);
  const clientBlockers: string[] = [];
  for (const audit of clientAudits) {
    if (!audit.required) continue;
    for (const issue of audit.issues) clientBlockers.push(`client ${audit.platform}: ${issue}`);
  }
  for (const platform of missingPlatforms) {
    clientBlockers.push(`client ${platform}: No client verification record was supplied for required platform "${platform}".`);
  }
  const clientsReport: ClientsVerificationReport = {
    requiredPlatforms: [...requiredPlatforms],
    records: clientAudits,
    missingPlatforms,
    optionalPlatforms,
    passed: missingPlatforms.length === 0 && clientAudits.filter(audit => audit.required).every(audit => audit.passed),
    issues: clientBlockers,
  };

  const sharingRecords: ConnectionSharingVerificationRecord[] = [];
  const sharingBlockers: string[] = [];
  for (const platform of PLATFORMS) {
    const record = sharing.get(platform);
    if (!record) continue;
    const required = requiredSet.has(platform);
    const issues: string[] = [];
    if (platform === "windows") {
      if (record.supported) {
        issues.push("Windows OpenSSH implements no connection sharing (ControlMaster/Multiplexing unsupported); supported must be false on windows.");
      }
      if (record.batchRelyOnSharing) {
        issues.push("Windows OpenSSH implements no connection sharing; batch calls must not rely on connection sharing (batchRelyOnSharing must be false on windows).");
      }
    } else if (record.batchRelyOnSharing && !record.supported) {
      issues.push("Batch ssh calls rely on connection sharing (batchRelyOnSharing=true) while support is reported false (supported=false); batch calls must not rely on unsupported connection sharing.");
    }
    const audit: ConnectionSharingVerificationRecord = {
      platform,
      required,
      supported: record.supported,
      batchRelyOnSharing: record.batchRelyOnSharing,
      passed: issues.length === 0,
      issues,
    };
    sharingRecords.push(audit);
    for (const issue of issues) sharingBlockers.push(`connectionSharing ${platform}: ${issue}`);
  }
  const sharingPresent = new Set(sharingRecords.map(record => record.platform));
  const sharingMissing = requiredPlatforms.filter(platform => !sharingPresent.has(platform));
  for (const platform of sharingMissing) {
    sharingBlockers.push(`connectionSharing ${platform}: No connection-sharing record was supplied for required platform "${platform}".`);
  }
  const connectionSharingReport: ConnectionSharingVerificationReport = {
    requiredPlatforms: [...requiredPlatforms],
    records: sharingRecords,
    missingPlatforms: sharingMissing,
    passed: sharingMissing.length === 0 && sharingRecords.every(record => record.passed),
    issues: sharingBlockers,
  };

  const scopeIssues: string[] = [];
  if (scope.portForwardingRemoteUi) {
    scopeIssues.push("Port-forwarded remote UI is out of scope and must not be claimed (scope.portForwardingRemoteUi=true).");
  }
  if (scope.remoteWasmKernels) {
    scopeIssues.push("Remote WASM kernel execution is out of scope and must not be claimed (scope.remoteWasmKernels=true).");
  }
  const scopeReport: ScopeVerificationReport = {
    portForwardingRemoteUi: scope.portForwardingRemoteUi,
    remoteWasmKernels: scope.remoteWasmKernels,
    passed: scopeIssues.length === 0,
    issues: scopeIssues,
  };

  const blockers: string[] = [];
  for (const issue of sshdIssues) blockers.push(`sshd: ${issue}`);
  blockers.push(...clientBlockers, ...sharingBlockers);
  for (const issue of scopeIssues) blockers.push(`scope: ${issue}`);
  const status: RemoteClientVerificationReport["status"] = blockers.length === 0 ? "verified" : "gaps";

  const summary = {
    requiredPlatforms: requiredPlatforms.length,
    clientRecords: clientAudits.length,
    clientsPassed: clientAudits.filter(audit => audit.passed).length,
    clientsFailed: clientAudits.filter(audit => !audit.passed).length,
    missingPlatforms: missingPlatforms.length,
    optionalClientRecords: optionalPlatforms.length,
    sshdPassed,
    loopbackSshd: sshd.loopback,
    connectionSharingRecords: sharingRecords.length,
    connectionSharingMissing: sharingMissing.length,
    connectionSharingPassed: connectionSharingReport.passed,
    scopePassed: scopeReport.passed,
    blockers: blockers.length,
  };

  const findings: string[] = [];
  findings.push(
    `Remote guided-workflow client acceptance audit: sshd ${sshdPassed ? "passed" : "failed"} (kind ${sshd.kind}, live=${sshd.live}, host "${sshd.host}", loopback=${sshd.loopback}); ${requiredPlatforms.length} required platform(s) [${requiredPlatforms.join(", ")}], ${clientAudits.length} client record(s) (${summary.clientsPassed} passed, ${summary.clientsFailed} failed, ${missingPlatforms.length} required missing, ${optionalPlatforms.length} optional); connection sharing ${connectionSharingReport.passed ? "passed" : "failed"} (${sharingRecords.length} record(s), ${sharingMissing.length} required missing); scope ${scopeReport.passed ? "passed" : "failed"}; status ${status}.`
  );
  findings.push(
    `sshd host "${sshd.host}": ${sshdPassed ? "passed" : "failed"} kind=${sshd.kind} live=${sshd.live} loopback=${sshd.loopback} flows ${flowSummary(sshd.flows)}.`
  );
  for (const issue of sshdIssues) findings.push(`Issue for sshd: ${issue}`);
  if (sshd.loopback) {
    findings.push(
      `Loopback note: sshd host "${sshd.host}" is loopback (loopback=true); loopback is informational and not a blocker, but a non-loopback real sshd is preferred for closing Windows/macOS client acceptance.`
    );
  } else {
    findings.push(`Non-loopback sshd: host "${sshd.host}" is not loopback (loopback=false), which is preferred for closing Windows/macOS client acceptance.`);
  }
  for (const audit of clientAudits) {
    findings.push(
      `Client "${audit.id}" (${audit.platform}, ${audit.required ? "required" : "optional"}): ${audit.passed ? "passed" : "failed"} native=${audit.native} live=${audit.live} flows ${flowSummary(audit.flows)}.`
    );
    for (const issue of audit.issues) findings.push(`Issue for client "${audit.id}" (${audit.platform}): ${issue}`);
    if (!audit.required) {
      findings.push(
        `Informational: client record "${audit.id}" is for non-required platform "${audit.platform}" and does not satisfy required platforms [${requiredPlatforms.join(", ")}]${audit.passed ? "" : "; its failures are reported only and do not block"}.`
      );
    }
  }
  for (const platform of missingPlatforms) {
    findings.push(`Missing required client platform "${platform}": no client verification record was supplied.`);
  }
  for (const audit of sharingRecords) {
    findings.push(
      `Connection sharing [${audit.platform}] (${audit.required ? "required" : "optional"}): ${audit.passed ? "passed" : "failed"} supported=${audit.supported} batchRelyOnSharing=${audit.batchRelyOnSharing}.`
    );
    for (const issue of audit.issues) findings.push(`Issue for connection sharing [${audit.platform}]: ${issue}`);
  }
  for (const platform of sharingMissing) {
    findings.push(`Missing connection-sharing record for required platform "${platform}".`);
  }
  const windowsSharing = sharingRecords.find(record => record.platform === "windows") ?? null;
  if (windowsSharing && windowsSharing.passed) {
    findings.push(
      "Windows OpenSSH implements no connection sharing; the Windows record confirms supported=false and batch calls do not rely on connection sharing (batchRelyOnSharing=false)."
    );
  } else {
    findings.push(
      "Windows OpenSSH implements no connection sharing; Windows batch ssh calls must not rely on connection sharing (supported must be false and batchRelyOnSharing must be false)."
    );
  }
  findings.push(
    `Out-of-scope flags: portForwardingRemoteUi=${scope.portForwardingRemoteUi}, remoteWasmKernels=${scope.remoteWasmKernels}; ${scopeReport.passed ? "neither out-of-scope capability is claimed" : "out-of-scope capabilities are claimed and must be withdrawn"}.`
  );
  for (const issue of scopeIssues) findings.push(`Issue for scope: ${issue}`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push(
    "Read-only audit: no ssh connection, remote command, remote shell, solver run or remote file operation was opened, executed or modified (requiresReview=true, applied=false, executionAllowed=false)."
  );

  return {
    version: 1,
    sshd: sshdReport,
    clients: clientsReport,
    connectionSharing: connectionSharingReport,
    scope: scopeReport,
    summary,
    status,
    blockers,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula:
      `Required platforms default to [windows, macos] and may be overridden with 1-3 unique platforms from {windows, macos, linux}. sshd passes only when kind="native", live=true and every flow flag (openFile, saveFile, remoteShell, queuedSolve, checksumVerified, cancel) is true; loopback is informational only and never a blocker. Each required platform must have exactly one client record (duplicates refused) that passes when native=true, live=true and all six flow flags are true; records for non-required platforms are reported as optional and neither satisfy a missing required platform nor add blockers. connectionSharing requires a {supported, batchRelyOnSharing} record per required platform; a supplied record passes when (a) on windows supported=false and batchRelyOnSharing=false (Windows OpenSSH implements no connection sharing and batch calls do not rely on it), and (b) on every platform batchRelyOnSharing=true implies supported=true (batch calls may rely on connection sharing only where supported). scope passes only when portForwardingRemoteUi=false and remoteWasmKernels=false (out-of-scope capabilities are not claimed). Any failed sshd/client/connection-sharing check, missing required client or sharing record, or claimed out-of-scope flag becomes a blocker; status is "verified" only when blockers is empty, else "gaps". Nothing connects over ssh, runs commands or solves, or touches remote files.`,
    assumptions: [
      "Required platforms, the sshd record (live, kind, host, loopback, flows), client records (id, platform, native, live, flows), connection-sharing records (supported, batchRelyOnSharing) and scope flags are explicit caller-supplied records; the tool opens no ssh connection, contacts no host or network, runs no command, remote shell or solve, and touches no remote file.",
      "Loopback sshd is accepted as informational and not a blocker because the Linux-client remote-flow slice was verified against a real loopback sshd; a non-loopback real sshd remains preferred for closing Windows/macOS client acceptance and is reported distinctly.",
      "Flow evidence is accepted as declared booleans: openFile covers remote file staging/opening, saveFile covers write-back, remoteShell covers an interactive ssh -t/tty shell, queuedSolve covers a queued solve with outputs downloaded, checksumVerified covers checksum verification of those downloaded outputs, and cancel covers a cancelled receipt; native/live flags and kind cannot be independently proven beyond the recorded declarations.",
      "Windows OpenSSH is treated as implementing no connection sharing (no ControlMaster/Multiplexing), so supported=true or batchRelyOnSharing=true on windows is always a blocker. macOS/Linux records may report either support value, but batch calls may rely on connection sharing only when supported=true.",
      "Required platforms default to windows and macos; a supplied linux record is reported as optional and does not block or satisfy required platforms. Each required platform needs one client record and one connection-sharing record; missing records are gaps, not implicit passes.",
      "Out-of-scope capabilities (port-forwarded remote UI and remote WASM kernel execution) must be explicitly declared false; the audit verifies only the declared flows and never infers additional capabilities.",
    ],
    exclusions: [
      "No actual sshd, ssh client, Windows/macOS/Linux host, remote shell, remote file staging/write-back, solver run, cancellation, download or checksum recomputation is executed or observed; all evidence is trusted declarations, not independently observed behavior.",
      "No Windows-specific OpenSSH binary inspection, ControlMaster/Multiplexing probing, ssh_config parsing or cross-platform runner provisioning occurs; connection-sharing capability is taken from explicit records plus the known Windows limitation.",
      "No UI/CLI rendering of a port-forwarded remote interface, remote WASM kernel execution, solver convergence validation, authentication-method testing (keys/agent/password), network condition or performance measurement is performed.",
      "No mutation, retry, cleanup, remote directory change, session restore or filesystem access occurs; the audit does not read docs/roadmaps or CI artifacts and relies on callers supplying truthful records.",
    ],
  };
}

export function remoteClientVerificationTool(): AppTool {
  const flowsSchema = {
    type: "object",
    additionalProperties: false,
    required: [...FLOW_KEYS],
    properties: Object.fromEntries(FLOW_KEYS.map(key => [key, { type: "boolean" }])),
  };
  const sharingSchema = {
    type: "object",
    additionalProperties: false,
    required: ["supported", "batchRelyOnSharing"],
    properties: {
      supported: { type: "boolean" },
      batchRelyOnSharing: { type: "boolean" },
    },
  };
  return {
    name: "app__run_remote_client_acceptance",
    description:
      "Read-only audit of remote guided-workflow client acceptance records for a real sshd and explicit platform clients. Checks native/live sshd evidence and remote flows (file open/staging, save/write-back, interactive tty shell, queued solve with outputs downloaded and checksum verified, cancelled receipt), required client platform records, Windows OpenSSH connection-sharing limits and batch reliance, and out-of-scope claims (port-forwarded remote UI, remote WASM kernels); reports gaps and blockers. Never opens ssh, runs commands or solves, or touches remote files.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["sshd", "clients", "connectionSharing", "scope"],
      properties: {
        requiredPlatforms: {
          type: "array",
          minItems: 1,
          maxItems: 3,
          uniqueItems: true,
          items: { type: "string", enum: [...PLATFORMS] },
        },
        sshd: {
          type: "object",
          additionalProperties: false,
          required: ["live", "kind", "host", "loopback", "flows"],
          properties: {
            live: { type: "boolean" },
            kind: { type: "string", enum: [...SSHD_KINDS] },
            host: { type: "string", minLength: 1 },
            loopback: { type: "boolean" },
            flows: flowsSchema,
          },
        },
        clients: {
          type: "array",
          maxItems: 12,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["platform", "native", "live", "flows"],
            properties: {
              id: { type: "string", minLength: 1 },
              platform: { type: "string", enum: [...PLATFORMS] },
              native: { type: "boolean" },
              live: { type: "boolean" },
              flows: flowsSchema,
            },
          },
        },
        connectionSharing: {
          type: "object",
          additionalProperties: false,
          properties: {
            windows: sharingSchema,
            macos: sharingSchema,
            linux: sharingSchema,
          },
        },
        scope: {
          type: "object",
          additionalProperties: false,
          required: ["portForwardingRemoteUi", "remoteWasmKernels"],
          properties: {
            portForwardingRemoteUi: { type: "boolean" },
            remoteWasmKernels: { type: "boolean" },
          },
        },
      },
    },
    invoke: async (args) => evaluateRemoteClientVerification(args as unknown as RemoteClientVerificationOptions),
  };
}
