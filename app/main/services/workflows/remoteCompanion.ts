/**
 * Remote session companion pairing/authorization/audit planner over explicit
 * gateway, pairing, credential, decision, progress, read and action records
 * (pure, Electron-free; nothing is paired, connected, delivered, paused,
 * cancelled, approved or revoked, and no device receives or executes anything).
 *
 * Plans TLS-only self-hosted pairing with one-time expiring tokens, expiring
 * scoped credentials (read-progress, pause, cancel, approve), read-only solver
 * and agent progress visibility, reconnect and pending-decision notification
 * plans, desktop-rule-aligned approval resolution recording the acting device,
 * immediate credential revocation, replay/stale-approval/cross-project denial
 * and a hash-chained audit record for every evaluated request.
 */
import { createHash } from "node:crypto";
import type { AppTool } from "../chat/appTools";

export type CompanionScope = "read-progress" | "pause" | "cancel" | "approve";
export type ApprovalMode = "askOnWrite" | "askAlways" | "never";
export type ToolClass = "read" | "write" | "unknown";
export type ActionKind = "pause" | "cancel" | "approval";

const SCOPES: CompanionScope[] = ["read-progress", "pause", "cancel", "approve"];
const APPROVAL_MODES: ApprovalMode[] = ["askOnWrite", "askAlways", "never"];
const TOOL_CLASSES: ToolClass[] = ["read", "write", "unknown"];
const ACTION_KINDS: ActionKind[] = ["pause", "cancel", "approval"];
const PROGRESS_KINDS = ["solver", "agent"] as const;
const PROGRESS_STATES = ["running", "paused", "succeeded", "failed", "cancelled"] as const;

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
const parseTimestamp = (value: unknown, path: string): string => {
  const text = nonEmpty(value, path, 100);
  if (Number.isNaN(Date.parse(text))) throw new Error(`${path} must be an ISO-8601 timestamp.`);
  return text;
};
const optionalTimestamp = (value: unknown, path: string): string | null => {
  if (value === undefined || value === null) return null;
  return parseTimestamp(value, path);
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function timeMs(value: string): number {
  return Date.parse(value);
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
function inspectGatewayUrl(raw: string): { sanitized: string; inlineCredentials: boolean; https: boolean } {
  const schemeMatch = raw.match(/^([a-z][a-z0-9+.-]*):\/\/([^/@]+)@/i);
  const tokenQuery = /[?&](?:token|access_token|password|passwd|key|secret|auth)=/i.test(raw);
  const inlineCredentials = schemeMatch !== null || tokenQuery;
  let sanitized = raw;
  if (schemeMatch) sanitized = sanitized.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]+@/i, "$1<credentials>@");
  if (tokenQuery) sanitized = sanitized.replace(/([?&](?:token|access_token|password|passwd|key|secret|auth)=)[^&#]*/gi, "$1***");
  return { sanitized, inlineCredentials, https: /^https:\/\//i.test(raw) };
}
function desktopRuleFor(gate: { mode: ApprovalMode; toolClass: ToolClass; alreadyAllowed: boolean }): { requiresUserDecision: boolean; reason: string } {
  if (gate.mode === "never") return { requiresUserDecision: false, reason: "desktop approval mode never auto-allows without prompting (gateFor returns auto)." };
  if (gate.alreadyAllowed) return { requiresUserDecision: false, reason: "the desktop conversation/project grant already allows this tool." };
  if (gate.mode === "askAlways") return { requiresUserDecision: true, reason: "desktop approval mode askAlways prompts for every tool call." };
  return gate.toolClass === "read"
    ? { requiresUserDecision: false, reason: "desktop approval mode askOnWrite auto-allows read-class tools." }
    : { requiresUserDecision: true, reason: "desktop approval mode askOnWrite prompts for write/unknown-class tools." };
}

interface ParsedToken {
  id: string; projectId: string; createdAt: string; expiresAt: string;
  usedAt: string | null; usedByDeviceId: string | null;
}
interface ParsedCredential {
  id: string; issuedAt: string; expiresAt: string; scopes: CompanionScope[]; projectIds: string[];
  revokedAt: string | null; revocationReason: string | null;
}
interface ParsedDevice {
  id: string; name: string; platform: string; pairedAt: string; projectId: string; pairingTokenId: string;
  notifyOnReconnect: boolean; notifyOnPendingDecision: boolean; credential: ParsedCredential;
}
interface ParsedDecision {
  id: string; projectId: string; targetId: string; title: string | null; createdAt: string; expiresAt: string;
  desktopGate: { mode: ApprovalMode; toolClass: ToolClass; alreadyAllowed: boolean };
  resolution: { decision: "approved" | "denied"; resolvedAt: string; channel: "desktop" | "remote"; deviceId: string | null } | null;
}
interface ParsedProgress {
  id: string; projectId: string; kind: "solver" | "agent"; label: string; state: typeof PROGRESS_STATES[number]; updatedAt: string;
}
interface ParsedReadRequest {
  id: string; deviceId: string; projectId: string; at: string; progressId: string | null; inputIndex: number;
}
interface ParsedAction {
  id: string; nonce: string; deviceId: string; projectId: string; at: string; kind: ActionKind;
  targetId: string; decision: "approve" | "deny" | null; approvalId: string | null; inputIndex: number;
}

export interface RemoteCompanionOptions {
  gateway: { url: string; selfHosted: boolean; tlsEnabled: boolean };
  asOf: string;
  pairingTokens: Array<{
    id: string; projectId: string; createdAt: string; expiresAt: string;
    usedAt?: string | null; usedByDeviceId?: string | null;
  }>;
  devices: Array<{
    id: string; name: string; platform: string; pairedAt: string; projectId: string; pairingTokenId: string;
    notifyOnReconnect?: boolean; notifyOnPendingDecision?: boolean;
    credential: {
      id: string; issuedAt: string; expiresAt: string; scopes: CompanionScope[]; projectIds: string[];
      revokedAt?: string | null; revocationReason?: string | null;
    };
  }>;
  pendingDecisions?: Array<{
    id: string; projectId: string; targetId: string; title?: string | null; createdAt: string; expiresAt: string;
    desktopGate: { mode: ApprovalMode; toolClass: ToolClass; alreadyAllowed?: boolean };
    resolution?: {
      decision: "approved" | "denied"; resolvedAt: string; channel: "desktop" | "remote"; deviceId?: string | null;
    } | null;
  }>;
  progress?: Array<{
    id: string; projectId: string; kind: "solver" | "agent"; label: string;
    state: typeof PROGRESS_STATES[number]; updatedAt: string;
  }>;
  readRequests?: Array<{ id: string; deviceId: string; projectId: string; at: string; progressId?: string | null }>;
  actions?: Array<{
    id: string; nonce: string; deviceId: string; projectId: string; at: string;
    kind: ActionKind; targetId: string; decision?: "approve" | "deny"; approvalId?: string;
  }>;
}

export interface CompanionGatewayReport {
  url: string;
  selfHosted: boolean;
  tlsEnabled: boolean;
  secure: boolean;
  issues: string[];
}

export interface CompanionTokenReport {
  id: string;
  projectId: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedByDeviceId: string | null;
  usedByDeviceIds: string[];
  state: "unused" | "used" | "expired" | "reused";
  issues: string[];
}

export interface CompanionDeviceReport {
  id: string;
  name: string;
  platform: string;
  projectId: string;
  pairedAt: string;
  pairingTokenId: string;
  notifyOnReconnect: boolean;
  notifyOnPendingDecision: boolean;
  credential: {
    id: string; issuedAt: string; expiresAt: string; scopes: CompanionScope[]; projectIds: string[];
    revokedAt: string | null; revocationReason: string | null;
    stateAtAsOf: "active" | "expired" | "revoked" | "not-yet-issued";
    activeAtAsOf: boolean;
    remainingSecondsAtAsOf: number | null;
  };
}

export interface CompanionDecisionReport {
  id: string;
  projectId: string;
  targetId: string;
  title: string | null;
  createdAt: string;
  expiresAt: string;
  desktopGate: { mode: ApprovalMode; toolClass: ToolClass; alreadyAllowed: boolean };
  desktopRule: { requiresUserDecision: boolean; reason: string };
  status: "pending" | "approved" | "denied" | "expired";
  resolution: { decision: "approved" | "denied"; resolvedAt: string; channel: "desktop" | "remote"; deviceId: string | null } | null;
}

export interface CompanionProgressReport {
  id: string;
  projectId: string;
  kind: "solver" | "agent";
  label: string;
  state: string;
  updatedAt: string;
  visibleToDeviceIds: string[];
}

export interface CompanionReadReport {
  id: string;
  deviceId: string;
  projectId: string;
  at: string;
  progressId: string | null;
  requiredScope: "read-progress";
  outcome: "allow" | "deny";
  allowed: boolean;
  visibleProgressIds: string[];
  reasons: string[];
  actingDevice: { deviceId: string; name: string; platform: string };
}

export interface CompanionActionReport {
  id: string;
  nonce: string;
  deviceId: string;
  projectId: string;
  at: string;
  kind: ActionKind;
  requiredScope: CompanionScope;
  targetId: string;
  decision: "approve" | "deny" | null;
  approvalId: string | null;
  outcome: "allow" | "deny";
  allowed: boolean;
  reasons: string[];
  appliedToDecision: boolean;
  actingDevice: { deviceId: string; name: string; platform: string };
}

export interface CompanionNotificationPlan {
  deviceId: string;
  deviceName: string;
  credentialId: string;
  projectIds: string[];
  credentialActiveAtAsOf: boolean;
  canReadProgress: boolean;
  reconnectNotification: boolean;
  pendingDecisionNotification: boolean;
  pendingDecisionIds: string[];
}

export interface CompanionAuditRecord {
  seq: number;
  kind: "revocation" | "action" | "read";
  at: string;
  projectId: string;
  deviceId: string;
  requestId: string | null;
  outcome: string;
  reason: string;
  previousDigest: string | null;
  digest: string;
}

export interface RemoteCompanionReport {
  version: 1;
  asOf: string;
  gateway: CompanionGatewayReport;
  pairingTokens: CompanionTokenReport[];
  devices: CompanionDeviceReport[];
  pendingDecisions: CompanionDecisionReport[];
  progress: CompanionProgressReport[];
  readRequests: CompanionReadReport[];
  actions: CompanionActionReport[];
  notificationPlans: CompanionNotificationPlan[];
  auditRecords: CompanionAuditRecord[];
  auditDigest: string;
  summary: {
    asOf: string;
    gatewaySecure: boolean;
    pairingTokens: number;
    pairingsWithIssues: number;
    devices: number;
    activeCredentials: number;
    expiredCredentials: number;
    revokedCredentials: number;
    decisions: number;
    pendingDecisionsOpen: number;
    approvedDecisions: number;
    deniedDecisions: number;
    expiredDecisions: number;
    progressEntries: number;
    readRequests: number;
    allowedReads: number;
    deniedReads: number;
    actions: number;
    allowedActions: number;
    deniedActions: number;
    pauseActions: number;
    cancelActions: number;
    approvalActions: number;
    replayDenials: number;
    staleApprovalDenials: number;
    crossProjectDenials: number;
    scopeDenials: number;
    revokedCredentialDenials: number;
    notificationPlans: number;
    pendingDecisionNotifications: number;
    auditRecords: number;
    blockerCount: number;
  };
  status: "verified" | "gaps";
  blockers: string[];
  requiresReview: true; applied: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateRemoteCompanion(options: RemoteCompanionOptions): RemoteCompanionReport {
  if (!isObject(options)) throw new Error("Remote companion arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  const asOf = parseTimestamp(opts.asOf, "asOf");

  if (!isObject(opts.gateway)) throw new Error("gateway must be an object.");
  const gatewayRaw = opts.gateway;
  const gatewayUrlRaw = nonEmpty(gatewayRaw.url, "gateway.url", 2000);
  const gatewaySelfHosted = boolean(gatewayRaw.selfHosted, "gateway.selfHosted");
  const gatewayTlsEnabled = boolean(gatewayRaw.tlsEnabled, "gateway.tlsEnabled");
  const gatewayUrlInfo = inspectGatewayUrl(gatewayUrlRaw);
  const gatewayIssues: string[] = [];
  if (!gatewayUrlInfo.https) gatewayIssues.push(`Gateway URL "${gatewayUrlInfo.sanitized}" must use https://; plaintext HTTP is refused.`);
  if (gatewayUrlInfo.inlineCredentials) gatewayIssues.push(`Gateway URL embeds credentials (redacted: ${gatewayUrlInfo.sanitized}); remove them.`);
  if (!gatewaySelfHosted) gatewayIssues.push("Gateway must be self-hosted; third-party hosted gateways are refused.");
  if (!gatewayTlsEnabled) gatewayIssues.push("Gateway TLS must be enabled for paired devices.");
  const gateway: CompanionGatewayReport = {
    url: gatewayUrlInfo.sanitized, selfHosted: gatewaySelfHosted, tlsEnabled: gatewayTlsEnabled,
    secure: gatewayIssues.length === 0, issues: gatewayIssues,
  };

  if (!Array.isArray(opts.pairingTokens) || opts.pairingTokens.length < 1 || opts.pairingTokens.length > 200) throw new Error("pairingTokens must be an array of 1 to 200 entries.");
  const tokens: ParsedToken[] = [];
  const tokenMap = new Map<string, ParsedToken>();
  for (let index = 0; index < opts.pairingTokens.length; index++) {
    const raw = opts.pairingTokens[index];
    const path = `pairingTokens[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (tokenMap.has(id)) throw new Error(`Duplicate pairing token id "${id}".`);
    const createdAt = parseTimestamp(raw.createdAt, `${path}.createdAt`);
    const expiresAt = parseTimestamp(raw.expiresAt, `${path}.expiresAt`);
    if (timeMs(expiresAt) <= timeMs(createdAt)) throw new Error(`${path}.expiresAt must be after createdAt.`);
    const usedAt = optionalTimestamp(raw.usedAt, `${path}.usedAt`);
    const usedByDeviceId = optionalString(raw.usedByDeviceId, `${path}.usedByDeviceId`, 200);
    if ((usedAt === null) !== (usedByDeviceId === null)) throw new Error(`${path}.usedAt and usedByDeviceId must be supplied together.`);
    const token: ParsedToken = {
      id, projectId: nonEmpty(raw.projectId, `${path}.projectId`, 300), createdAt, expiresAt, usedAt, usedByDeviceId,
    };
    tokens.push(token);
    tokenMap.set(id, token);
  }

  if (!Array.isArray(opts.devices) || opts.devices.length < 1 || opts.devices.length > 200) throw new Error("devices must be an array of 1 to 200 entries.");
  const devices: ParsedDevice[] = [];
  const deviceMap = new Map<string, ParsedDevice>();
  const credentialIds = new Set<string>();
  for (let index = 0; index < opts.devices.length; index++) {
    const raw = opts.devices[index];
    const path = `devices[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (deviceMap.has(id)) throw new Error(`Duplicate device id "${id}".`);
    const pairingTokenId = nonEmpty(raw.pairingTokenId, `${path}.pairingTokenId`, 200);
    if (!tokenMap.has(pairingTokenId)) throw new Error(`${path}.pairingTokenId references unknown pairing token "${pairingTokenId}".`);
    const projectId = nonEmpty(raw.projectId, `${path}.projectId`, 300);
    if (!isObject(raw.credential)) throw new Error(`${path}.credential must be an object.`);
    const cr = raw.credential;
    const credentialId = nonEmpty(cr.id, `${path}.credential.id`, 200);
    if (credentialIds.has(credentialId)) throw new Error(`Duplicate credential id "${credentialId}".`);
    credentialIds.add(credentialId);
    const issuedAt = parseTimestamp(cr.issuedAt, `${path}.credential.issuedAt`);
    const expiresAt = parseTimestamp(cr.expiresAt, `${path}.credential.expiresAt`);
    if (timeMs(expiresAt) <= timeMs(issuedAt)) throw new Error(`${path}.credential.expiresAt must be after issuedAt.`);
    if (!Array.isArray(cr.scopes) || cr.scopes.length < 1 || cr.scopes.length > SCOPES.length) throw new Error(`${path}.credential.scopes must be an array of 1 to ${SCOPES.length} scopes.`);
    const seenScopes = new Set<string>();
    const scopes = cr.scopes.map((scope, scopeIndex) => {
      if (!SCOPES.includes(scope as CompanionScope)) throw new Error(`${path}.credential.scopes[${scopeIndex}] must be read-progress, pause, cancel or approve.`);
      if (seenScopes.has(scope as string)) throw new Error(`${path}.credential.scopes must not contain duplicates.`);
      seenScopes.add(scope as string);
      return scope as CompanionScope;
    });
    if (!Array.isArray(cr.projectIds) || cr.projectIds.length < 1 || cr.projectIds.length > 50) throw new Error(`${path}.credential.projectIds must be an array of 1 to 50 project ids.`);
    const seenProjects = new Set<string>();
    const projectIds = cr.projectIds.map((project, projectIndex) => {
      const value = nonEmpty(project, `${path}.credential.projectIds[${projectIndex}]`, 300);
      if (seenProjects.has(value)) throw new Error(`${path}.credential.projectIds must not contain duplicates.`);
      seenProjects.add(value);
      return value;
    });
    if (!projectIds.includes(projectId)) throw new Error(`${path}.credential.projectIds must include device projectId "${projectId}".`);
    const revokedAt = optionalTimestamp(cr.revokedAt, `${path}.credential.revokedAt`);
    const revocationReason = optionalString(cr.revocationReason, `${path}.credential.revocationReason`, 500);
    const device: ParsedDevice = {
      id,
      name: nonEmpty(raw.name, `${path}.name`, 200),
      platform: nonEmpty(raw.platform, `${path}.platform`, 100),
      pairedAt: parseTimestamp(raw.pairedAt, `${path}.pairedAt`),
      projectId, pairingTokenId,
      notifyOnReconnect: raw.notifyOnReconnect === undefined ? true : boolean(raw.notifyOnReconnect, `${path}.notifyOnReconnect`),
      notifyOnPendingDecision: raw.notifyOnPendingDecision === undefined ? true : boolean(raw.notifyOnPendingDecision, `${path}.notifyOnPendingDecision`),
      credential: { id: credentialId, issuedAt, expiresAt, scopes, projectIds, revokedAt, revocationReason },
    };
    devices.push(device);
    deviceMap.set(id, device);
  }
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.usedByDeviceId !== null && !deviceMap.has(token.usedByDeviceId)) {
      throw new Error(`pairingTokens[${index}].usedByDeviceId references unknown device "${token.usedByDeviceId}".`);
    }
  }
  const requireDevice = (value: unknown, path: string): ParsedDevice => {
    const id = nonEmpty(value, path, 200);
    const device = deviceMap.get(id);
    if (!device) throw new Error(`${path} references unknown device "${id}".`);
    return device;
  };

  // Pending decisions.
  const pendingDecisions: ParsedDecision[] = [];
  const decisionMap = new Map<string, ParsedDecision>();
  if (opts.pendingDecisions !== undefined) {
    if (!Array.isArray(opts.pendingDecisions) || opts.pendingDecisions.length > 500) throw new Error("pendingDecisions must be an array of up to 500 entries.");
    for (let index = 0; index < opts.pendingDecisions.length; index++) {
      const raw = opts.pendingDecisions[index];
      const path = `pendingDecisions[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = nonEmpty(raw.id, `${path}.id`, 200);
      if (decisionMap.has(id)) throw new Error(`Duplicate pending decision id "${id}".`);
      const createdAt = parseTimestamp(raw.createdAt, `${path}.createdAt`);
      const expiresAt = parseTimestamp(raw.expiresAt, `${path}.expiresAt`);
      if (timeMs(expiresAt) <= timeMs(createdAt)) throw new Error(`${path}.expiresAt must be after createdAt.`);
      if (!isObject(raw.desktopGate)) throw new Error(`${path}.desktopGate must be an object.`);
      const dg = raw.desktopGate;
      if (!APPROVAL_MODES.includes(dg.mode as ApprovalMode)) throw new Error(`${path}.desktopGate.mode must be askOnWrite, askAlways or never.`);
      if (!TOOL_CLASSES.includes(dg.toolClass as ToolClass)) throw new Error(`${path}.desktopGate.toolClass must be read, write or unknown.`);
      const alreadyAllowed = dg.alreadyAllowed === undefined ? false : boolean(dg.alreadyAllowed, `${path}.desktopGate.alreadyAllowed`);
      let resolution: ParsedDecision["resolution"] = null;
      if (raw.resolution !== undefined && raw.resolution !== null) {
        if (!isObject(raw.resolution)) throw new Error(`${path}.resolution must be an object or null.`);
        const res = raw.resolution;
        if (res.decision !== "approved" && res.decision !== "denied") throw new Error(`${path}.resolution.decision must be approved or denied.`);
        const resolvedAt = parseTimestamp(res.resolvedAt, `${path}.resolution.resolvedAt`);
        if (timeMs(resolvedAt) < timeMs(createdAt)) throw new Error(`${path}.resolution.resolvedAt must not be before createdAt.`);
        if (res.channel !== "desktop" && res.channel !== "remote") throw new Error(`${path}.resolution.channel must be desktop or remote.`);
        let deviceId: string | null = null;
        if (res.channel === "remote") {
          if (res.deviceId === undefined || res.deviceId === null) throw new Error(`${path}.resolution.deviceId is required for remote resolutions.`);
          deviceId = requireDevice(res.deviceId, `${path}.resolution.deviceId`).id;
        } else {
          deviceId = optionalString(res.deviceId, `${path}.resolution.deviceId`, 200);
        }
        resolution = {
          decision: res.decision, resolvedAt, channel: res.channel, deviceId,
        };
      }
      const decision: ParsedDecision = {
        id, projectId: nonEmpty(raw.projectId, `${path}.projectId`, 300),
        targetId: nonEmpty(raw.targetId, `${path}.targetId`, 300),
        title: optionalString(raw.title, `${path}.title`, 500),
        createdAt, expiresAt,
        desktopGate: { mode: dg.mode as ApprovalMode, toolClass: dg.toolClass as ToolClass, alreadyAllowed },
        resolution,
      };
      pendingDecisions.push(decision);
      decisionMap.set(id, decision);
    }
  }

  // Progress.
  let parsedProgress: ParsedProgress[] = [];
  if (opts.progress !== undefined) {
    if (!Array.isArray(opts.progress) || opts.progress.length > 2000) throw new Error("progress must be an array of up to 2000 entries.");
    const seenProgressIds = new Set<string>();
    parsedProgress = opts.progress.map((raw, index) => {
      const path = `progress[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = nonEmpty(raw.id, `${path}.id`, 200);
      if (seenProgressIds.has(id)) throw new Error(`Duplicate progress id "${id}".`);
      seenProgressIds.add(id);
      if (!PROGRESS_KINDS.includes(raw.kind as never)) throw new Error(`${path}.kind must be solver or agent.`);
      if (!PROGRESS_STATES.includes(raw.state as never)) throw new Error(`${path}.state must be running, paused, succeeded, failed or cancelled.`);
      return {
        id, projectId: nonEmpty(raw.projectId, `${path}.projectId`, 300),
        kind: raw.kind as ParsedProgress["kind"],
        label: nonEmpty(raw.label, `${path}.label`, 500),
        state: raw.state as ParsedProgress["state"],
        updatedAt: parseTimestamp(raw.updatedAt, `${path}.updatedAt`),
      };
    });
  }

  // Read requests.
  let parsedReads: ParsedReadRequest[] = [];
  if (opts.readRequests !== undefined) {
    if (!Array.isArray(opts.readRequests) || opts.readRequests.length > 1000) throw new Error("readRequests must be an array of up to 1000 entries.");
    parsedReads = opts.readRequests.map((raw, index) => {
      const path = `readRequests[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const device = requireDevice(raw.deviceId, `${path}.deviceId`);
      return {
        id: nonEmpty(raw.id, `${path}.id`, 200), deviceId: device.id,
        projectId: nonEmpty(raw.projectId, `${path}.projectId`, 300),
        at: parseTimestamp(raw.at, `${path}.at`),
        progressId: optionalString(raw.progressId, `${path}.progressId`, 200),
        inputIndex: index,
      };
    });
  }

  // Actions.
  let parsedActions: ParsedAction[] = [];
  if (opts.actions !== undefined) {
    if (!Array.isArray(opts.actions) || opts.actions.length > 1000) throw new Error("actions must be an array of up to 1000 entries.");
    parsedActions = opts.actions.map((raw, index) => {
      const path = `actions[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const device = requireDevice(raw.deviceId, `${path}.deviceId`);
      if (!ACTION_KINDS.includes(raw.kind as ActionKind)) throw new Error(`${path}.kind must be pause, cancel or approval.`);
      const kind = raw.kind as ActionKind;
      let decision: "approve" | "deny" | null = null;
      let approvalId: string | null = null;
      if (kind === "approval") {
        if (raw.decision !== "approve" && raw.decision !== "deny") throw new Error(`${path}.decision must be approve or deny for approval actions.`);
        decision = raw.decision;
        approvalId = nonEmpty(raw.approvalId, `${path}.approvalId`, 200);
      } else {
        if (raw.decision !== undefined) throw new Error(`${path}.decision is only valid for approval actions.`);
        if (raw.approvalId !== undefined) throw new Error(`${path}.approvalId is only valid for approval actions.`);
      }
      return {
        id: nonEmpty(raw.id, `${path}.id`, 200), nonce: nonEmpty(raw.nonce, `${path}.nonce`, 200),
        deviceId: device.id, projectId: nonEmpty(raw.projectId, `${path}.projectId`, 300),
        at: parseTimestamp(raw.at, `${path}.at`), kind,
        targetId: nonEmpty(raw.targetId, `${path}.targetId`, 300),
        decision, approvalId, inputIndex: index,
      };
    });
  }

  // Blockers: gateway and pairing-token integrity only (denied requests are enforcement results).
  const blockers: string[] = [];
  for (const issue of gatewayIssues) blockers.push(`Gateway: ${issue}`);

  // Pairing token reports.
  const tokenReports: CompanionTokenReport[] = tokens.map(token => {
    const users = devices.filter(device => device.pairingTokenId === token.id);
    const issues: string[] = [];
    if (users.length > 1) {
      issues.push(`Pairing token "${token.id}" was reused by devices: ${users.map(device => device.id).join(", ")}.`);
    }
    if (users.length === 1) {
      const device = users[0];
      if (token.projectId !== device.projectId) {
        issues.push(`Device "${device.id}" paired with token "${token.id}" issued for project "${token.projectId}", not "${device.projectId}".`);
      }
      if (timeMs(device.pairedAt) >= timeMs(token.expiresAt)) {
        issues.push(`Device "${device.id}" paired using expired token "${token.id}" at ${device.pairedAt} (expired ${token.expiresAt}).`);
      }
      if (timeMs(device.pairedAt) < timeMs(token.createdAt)) {
        issues.push(`Device "${device.id}" paired using token "${token.id}" before it was created at ${token.createdAt}.`);
      }
      if (token.usedByDeviceId !== null && token.usedByDeviceId !== device.id) {
        issues.push(`Pairing token "${token.id}" records usedByDeviceId "${token.usedByDeviceId}", not its paired device "${device.id}".`);
      }
    } else if (users.length === 0 && token.usedByDeviceId !== null) {
      issues.push(`Pairing token "${token.id}" records usedByDeviceId "${token.usedByDeviceId}" but no paired device uses it.`);
    }
    let state: CompanionTokenReport["state"];
    if (users.length > 1) state = "reused";
    else if (users.length === 1 || token.usedAt !== null) state = "used";
    else if (timeMs(asOf) >= timeMs(token.expiresAt)) state = "expired";
    else state = "unused";
    for (const issue of issues) blockers.push(`Pairing token "${token.id}": ${issue}`);
    return {
      id: token.id, projectId: token.projectId, createdAt: token.createdAt, expiresAt: token.expiresAt,
      usedAt: token.usedAt, usedByDeviceId: token.usedByDeviceId,
      usedByDeviceIds: users.map(device => device.id), state, issues,
    };
  });

  // Device reports (credential state at asOf).
  const credStateAt = (credential: ParsedCredential, at: string): "active" | "expired" | "revoked" | "not-yet-issued" => {
    if (credential.revokedAt !== null && timeMs(at) >= timeMs(credential.revokedAt)) return "revoked";
    if (timeMs(at) >= timeMs(credential.expiresAt)) return "expired";
    if (timeMs(at) < timeMs(credential.issuedAt)) return "not-yet-issued";
    return "active";
  };
  const deviceReports: CompanionDeviceReport[] = devices.map(device => {
    const stateAtAsOf = credStateAt(device.credential, asOf);
    return {
      id: device.id, name: device.name, platform: device.platform, projectId: device.projectId,
      pairedAt: device.pairedAt, pairingTokenId: device.pairingTokenId,
      notifyOnReconnect: device.notifyOnReconnect, notifyOnPendingDecision: device.notifyOnPendingDecision,
      credential: {
        id: device.credential.id, issuedAt: device.credential.issuedAt, expiresAt: device.credential.expiresAt,
        scopes: device.credential.scopes, projectIds: device.credential.projectIds,
        revokedAt: device.credential.revokedAt, revocationReason: device.credential.revocationReason,
        stateAtAsOf, activeAtAsOf: stateAtAsOf === "active",
        remainingSecondsAtAsOf: stateAtAsOf === "active" ? Math.floor((timeMs(device.credential.expiresAt) - timeMs(asOf)) / 1000) : null,
      },
    };
  });

  // Progress visibility (read-only).
  const progressReports: CompanionProgressReport[] = parsedProgress.map(entry => ({
    id: entry.id, projectId: entry.projectId, kind: entry.kind, label: entry.label, state: entry.state,
    updatedAt: entry.updatedAt,
    visibleToDeviceIds: devices
      .filter(device => credStateAt(device.credential, asOf) === "active"
        && device.credential.scopes.includes("read-progress")
        && device.credential.projectIds.includes(entry.projectId))
      .map(device => device.id),
  }));

  const authReasons = (device: ParsedDevice, at: string, projectId: string, scope: CompanionScope): string[] => {
    const reasons: string[] = [];
    const credential = device.credential;
    if (!credential.projectIds.includes(projectId)) {
      reasons.push(`Cross-project isolation: device "${device.id}" requested project "${projectId}", outside credential project bindings [${credential.projectIds.join(", ")}].`);
    }
    if (credential.revokedAt !== null && timeMs(at) >= timeMs(credential.revokedAt)) {
      reasons.push(`Credential "${credential.id}" for device "${device.id}" is revoked as of ${credential.revokedAt}.`);
    }
    if (timeMs(at) < timeMs(credential.issuedAt)) {
      reasons.push(`Credential "${credential.id}" was not yet issued at ${at}.`);
    }
    if (timeMs(at) >= timeMs(credential.expiresAt)) {
      reasons.push(`Credential "${credential.id}" for device "${device.id}" expired at ${credential.expiresAt}.`);
    }
    if (!credential.scopes.includes(scope)) {
      reasons.push(`Credential "${credential.id}" lacks required scope "${scope}".`);
    }
    return reasons;
  };

  // Read requests.
  const readReports: CompanionReadReport[] = parsedReads.map(request => {
    const device = deviceMap.get(request.deviceId) as ParsedDevice;
    const reasons = authReasons(device, request.at, request.projectId, "read-progress");
    if (request.progressId !== null) {
      const progress = parsedProgress.find(entry => entry.id === request.progressId);
      if (!progress) {
        reasons.push(`Progress "${request.progressId}" does not exist.`);
      } else if (progress.projectId !== request.projectId) {
        reasons.push(`Cross-project isolation: progress "${progress.id}" belongs to project "${progress.projectId}", not project "${request.projectId}".`);
      }
    }
    const allowed = reasons.length === 0;
    const visibleProgressIds = allowed
      ? request.progressId !== null
        ? [request.progressId]
        : parsedProgress.filter(entry => entry.projectId === request.projectId).map(entry => entry.id)
      : [];
    return {
      id: request.id, deviceId: request.deviceId, projectId: request.projectId, at: request.at,
      progressId: request.progressId, requiredScope: "read-progress", outcome: allowed ? "allow" : "deny",
      allowed, visibleProgressIds, reasons,
      actingDevice: { deviceId: device.id, name: device.name, platform: device.platform },
    };
  });

  // Actions (sorted chronologically; duplicate id/nonce replayed requests are denied).
  const resolutionMap = new Map<string, { decision: "approved" | "denied"; resolvedAt: string; channel: "desktop" | "remote"; deviceId: string | null }>();
  for (const decision of pendingDecisions) if (decision.resolution !== null) resolutionMap.set(decision.id, decision.resolution);
  const seenActionIds = new Set<string>();
  const seenNonces = new Set<string>();
  const orderedActions = [...parsedActions].sort((a, b) => timeMs(a.at) - timeMs(b.at) || a.inputIndex - b.inputIndex);
  const actionReports: CompanionActionReport[] = orderedActions.map(action => {
    const device = deviceMap.get(action.deviceId) as ParsedDevice;
    const requiredScope: CompanionScope = action.kind === "approval" ? "approve" : action.kind;
    const reasons: string[] = [];
    if (seenActionIds.has(action.id)) reasons.push(`Replayed action request "${action.id}" was already processed.`);
    if (seenNonces.has(action.nonce)) reasons.push(`Replayed action nonce "${action.nonce}" was already used.`);
    seenActionIds.add(action.id);
    seenNonces.add(action.nonce);
    reasons.push(...authReasons(device, action.at, action.projectId, requiredScope));
    let appliedToDecision = false;
    if (action.kind === "approval" && action.approvalId !== null && action.decision !== null) {
      const decision = decisionMap.get(action.approvalId) ?? null;
      if (!decision) {
        reasons.push(`Approval request "${action.approvalId}" does not exist.`);
      } else {
        if (decision.projectId !== action.projectId) {
          reasons.push(`Cross-project isolation: approval request "${decision.id}" belongs to project "${decision.projectId}", not project "${action.projectId}".`);
        }
        if (decision.targetId !== action.targetId) {
          reasons.push(`Approval request "${decision.id}" targets "${decision.targetId}", not "${action.targetId}".`);
        }
        const rule = desktopRuleFor(decision.desktopGate);
        if (!rule.requiresUserDecision) {
          reasons.push(`Desktop approval rule for "${decision.id}" requires no user decision (${rule.reason}); remote resolution is refused.`);
        }
        if (timeMs(action.at) < timeMs(decision.createdAt)) {
          reasons.push(`Approval request "${decision.id}" was not yet created at ${action.at}.`);
        }
        if (timeMs(action.at) >= timeMs(decision.expiresAt)) {
          reasons.push(`Approval request "${decision.id}" is stale: it expired at ${decision.expiresAt}.`);
        }
        const existing = resolutionMap.get(decision.id);
        if (existing) {
          reasons.push(`Approval request "${decision.id}" was already resolved (${existing.decision}) by ${existing.channel}${existing.deviceId !== null ? ` device "${existing.deviceId}"` : ""} at ${existing.resolvedAt}.`);
        }
      }
    }
    const allowed = reasons.length === 0;
    if (allowed && action.kind === "approval" && action.approvalId !== null && action.decision !== null) {
      resolutionMap.set(action.approvalId, {
        decision: action.decision === "approve" ? "approved" : "denied",
        resolvedAt: action.at, channel: "remote", deviceId: action.deviceId,
      });
      appliedToDecision = true;
    }
    return {
      id: action.id, nonce: action.nonce, deviceId: action.deviceId, projectId: action.projectId, at: action.at,
      kind: action.kind, requiredScope, targetId: action.targetId, decision: action.decision, approvalId: action.approvalId,
      outcome: allowed ? "allow" : "deny", allowed, reasons, appliedToDecision,
      actingDevice: { deviceId: device.id, name: device.name, platform: device.platform },
    };
  });

  // Final decision reports.
  const decisionReports: CompanionDecisionReport[] = pendingDecisions.map(decision => {
    const rule = desktopRuleFor(decision.desktopGate);
    const resolution = resolutionMap.get(decision.id) ?? null;
    let status: CompanionDecisionReport["status"];
    if (resolution !== null) status = resolution.decision === "approved" ? "approved" : "denied";
    else if (timeMs(asOf) >= timeMs(decision.expiresAt)) status = "expired";
    else status = "pending";
    return {
      id: decision.id, projectId: decision.projectId, targetId: decision.targetId, title: decision.title,
      createdAt: decision.createdAt, expiresAt: decision.expiresAt, desktopGate: decision.desktopGate,
      desktopRule: rule, status, resolution,
    };
  });

  // Notification plans depend on active credentials at asOf and currently open decisions requiring desktop user decision.
  const decisionsRequiringUserAtAsOf = pendingDecisions.filter(decision => {
    const resolution = resolutionMap.get(decision.id) ?? null;
    if (resolution !== null) return false;
    if (timeMs(asOf) >= timeMs(decision.expiresAt)) return false;
    return desktopRuleFor(decision.desktopGate).requiresUserDecision;
  });
  const notificationPlans: CompanionNotificationPlan[] = devices.map(device => {
    const active = credStateAt(device.credential, asOf) === "active";
    const canReadProgress = active && device.credential.scopes.includes("read-progress");
    const reconnectNotification = canReadProgress && device.notifyOnReconnect;
    const pendingDecisionNotification = canReadProgress && device.notifyOnPendingDecision;
    const pendingDecisionIds = pendingDecisionNotification
      ? decisionsRequiringUserAtAsOf
        .filter(decision => device.credential.projectIds.includes(decision.projectId))
        .map(decision => decision.id)
      : [];
    return {
      deviceId: device.id, deviceName: device.name, credentialId: device.credential.id,
      projectIds: device.credential.projectIds.slice(), credentialActiveAtAsOf: active, canReadProgress,
      reconnectNotification, pendingDecisionNotification, pendingDecisionIds,
    };
  });

  // Audit records (chronological, hash-chained).
  type PendingAudit = { kind: "revocation" | "action" | "read"; at: string; projectId: string; deviceId: string; requestId: string | null; outcome: string; reason: string; order: number; kindOrder: number };
  const pendingAudit: PendingAudit[] = [];
  let auditOrder = 0;
  for (const device of devices) {
    if (device.credential.revokedAt !== null) {
      pendingAudit.push({
        kind: "revocation", at: device.credential.revokedAt, projectId: device.projectId, deviceId: device.id,
        requestId: null, outcome: "revoked", reason: device.credential.revocationReason ?? "credential revoked",
        order: auditOrder++, kindOrder: 0,
      });
    }
  }
  for (const action of actionReports) {
    pendingAudit.push({
      kind: "action", at: action.at, projectId: action.projectId, deviceId: action.deviceId,
      requestId: action.id, outcome: action.outcome, reason: action.reasons.length > 0 ? action.reasons.join("; ") : "allowed",
      order: auditOrder++, kindOrder: 1,
    });
  }
  for (const read of readReports) {
    pendingAudit.push({
      kind: "read", at: read.at, projectId: read.projectId, deviceId: read.deviceId,
      requestId: read.id, outcome: read.outcome, reason: read.reasons.length > 0 ? read.reasons.join("; ") : "allowed",
      order: auditOrder++, kindOrder: 2,
    });
  }
  pendingAudit.sort((a, b) => timeMs(a.at) - timeMs(b.at) || a.kindOrder - b.kindOrder || a.order - b.order);
  const auditRecords: CompanionAuditRecord[] = [];
  let previousDigest: string | null = null;
  for (let index = 0; index < pendingAudit.length; index++) {
    const event = pendingAudit[index];
    const base = {
      seq: index + 1, kind: event.kind, at: event.at, projectId: event.projectId, deviceId: event.deviceId,
      requestId: event.requestId, outcome: event.outcome, reason: event.reason,
    };
    const digest = sha256(`${previousDigest ?? "genesis"}|${canonicalize(base)}`);
    auditRecords.push({ ...base, previousDigest, digest });
    previousDigest = digest;
  }
  const auditDigest = previousDigest ?? sha256("genesis");

  // Summary counts.
  const allRequestReasons = [...actionReports.flatMap(action => action.reasons), ...readReports.flatMap(read => read.reasons)];
  const summary = {
    asOf,
    gatewaySecure: gateway.secure,
    pairingTokens: tokenReports.length,
    pairingsWithIssues: tokenReports.filter(token => token.issues.length > 0).length,
    devices: devices.length,
    activeCredentials: deviceReports.filter(device => device.credential.stateAtAsOf === "active").length,
    expiredCredentials: deviceReports.filter(device => device.credential.stateAtAsOf === "expired").length,
    revokedCredentials: deviceReports.filter(device => device.credential.stateAtAsOf === "revoked").length,
    decisions: decisionReports.length,
    pendingDecisionsOpen: decisionReports.filter(decision => decision.status === "pending").length,
    approvedDecisions: decisionReports.filter(decision => decision.status === "approved").length,
    deniedDecisions: decisionReports.filter(decision => decision.status === "denied").length,
    expiredDecisions: decisionReports.filter(decision => decision.status === "expired").length,
    progressEntries: progressReports.length,
    readRequests: readReports.length,
    allowedReads: readReports.filter(read => read.allowed).length,
    deniedReads: readReports.filter(read => !read.allowed).length,
    actions: actionReports.length,
    allowedActions: actionReports.filter(action => action.allowed).length,
    deniedActions: actionReports.filter(action => !action.allowed).length,
    pauseActions: actionReports.filter(action => action.kind === "pause").length,
    cancelActions: actionReports.filter(action => action.kind === "cancel").length,
    approvalActions: actionReports.filter(action => action.kind === "approval").length,
    replayDenials: actionReports.filter(action => action.reasons.some(reason => reason.startsWith("Replayed action request") || reason.startsWith("Replayed action nonce"))).length,
    staleApprovalDenials: actionReports.filter(action => action.reasons.some(reason => reason.includes("is stale: it expired"))).length,
    crossProjectDenials: [...actionReports, ...readReports].filter(item => item.reasons.some(reason => reason.includes("Cross-project isolation"))).length,
    scopeDenials: [...actionReports, ...readReports].filter(item => item.reasons.some(reason => reason.includes("lacks required scope"))).length,
    revokedCredentialDenials: [...actionReports, ...readReports].filter(item => item.reasons.some(reason => reason.includes("is revoked as of"))).length,
    notificationPlans: notificationPlans.length,
    pendingDecisionNotifications: notificationPlans.reduce((sum, plan) => sum + plan.pendingDecisionIds.length, 0),
    auditRecords: auditRecords.length,
    blockerCount: blockers.length,
  };
  const status: RemoteCompanionReport["status"] = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Remote session companion plan as of ${asOf}: gateway secure=${gateway.secure}, ${tokenReports.length} pairing token(s) (${summary.pairingsWithIssues} with issues), ${devices.length} device(s) (${summary.activeCredentials} active, ${summary.expiredCredentials} expired, ${summary.revokedCredentials} revoked credentials), ${decisionReports.length} pending decision(s) (${summary.pendingDecisionsOpen} open, ${summary.approvedDecisions} approved, ${summary.deniedDecisions} denied, ${summary.expiredDecisions} expired), ${progressReports.length} progress entr${progressReports.length === 1 ? "y" : "ies"}, ${readReports.length} read request(s) (${summary.allowedReads} allowed, ${summary.deniedReads} denied), ${actionReports.length} action(s) (${summary.allowedActions} allowed, ${summary.deniedActions} denied; replay=${summary.replayDenials}, stale approval=${summary.staleApprovalDenials}, cross-project=${summary.crossProjectDenials}, scope=${summary.scopeDenials}, revoked credential=${summary.revokedCredentialDenials}), ${notificationPlans.length} notification plan(s) (${summary.pendingDecisionNotifications} pending-decision notification(s)), ${auditRecords.length} audit record(s) digest ${auditDigest}; status ${status}.`);
  findings.push(`Gateway: url "${gateway.url}", selfHosted=${gateway.selfHosted}, tlsEnabled=${gateway.tlsEnabled}, secure=${gateway.secure}.${gateway.issues.length > 0 ? ` Issues: ${gateway.issues.join(" ")}` : ""}`);
  for (const token of tokenReports) {
    findings.push(`Pairing token "${token.id}" (project "${token.projectId}") created ${token.createdAt}, expires ${token.expiresAt}, usedAt=${token.usedAt ?? "none"}, usedByDeviceId=${token.usedByDeviceId ?? "none"}, usedByDeviceIds=[${token.usedByDeviceIds.join(", ")}], state ${token.state}.${token.issues.length > 0 ? ` Issues: ${token.issues.join(" ")}` : ""}`);
  }
  for (const device of deviceReports) {
    findings.push(`Device "${device.id}" (${device.name}, ${device.platform}, project "${device.projectId}") paired ${device.pairedAt} via token "${device.pairingTokenId}" notifyOnReconnect=${device.notifyOnReconnect}, notifyOnPendingDecision=${device.notifyOnPendingDecision}; credential "${device.credential.id}" ${device.credential.issuedAt}..${device.credential.expiresAt} scopes [${device.credential.scopes.join(", ")}] projects [${device.credential.projectIds.join(", ")}] revokedAt=${device.credential.revokedAt ?? "none"}, revocationReason=${device.credential.revocationReason ?? "none"}, state ${device.credential.stateAtAsOf}, activeAtAsOf=${device.credential.activeAtAsOf}, remainingSecondsAtAsOf=${device.credential.remainingSecondsAtAsOf ?? "n/a"}.`);
  }
  for (const decision of decisionReports) {
    findings.push(`Pending decision "${decision.id}" (project "${decision.projectId}", target "${decision.targetId}"${decision.title !== null ? `, title "${decision.title}"` : ""}) created ${decision.createdAt}, expires ${decision.expiresAt}: desktopGate mode=${decision.desktopGate.mode}, toolClass=${decision.desktopGate.toolClass}, alreadyAllowed=${decision.desktopGate.alreadyAllowed}; desktopRule requiresUserDecision=${decision.desktopRule.requiresUserDecision} (${decision.desktopRule.reason}); status ${decision.status}, resolution ${decision.resolution ? `${decision.resolution.decision} at ${decision.resolution.resolvedAt} via ${decision.resolution.channel}${decision.resolution.deviceId !== null ? ` device "${decision.resolution.deviceId}"` : ""}` : "none"}.`);
  }
  for (const progress of progressReports) {
    findings.push(`Progress "${progress.id}" (project "${progress.projectId}", ${progress.kind}, "${progress.label}", state ${progress.state}, updated ${progress.updatedAt}): read-only, visible to [${progress.visibleToDeviceIds.join(", ")}].`);
  }
  for (const read of readReports) {
    findings.push(`Read request "${read.id}" by device "${read.deviceId}" (${read.actingDevice.name}/${read.actingDevice.platform}) on project "${read.projectId}" at ${read.at}, progressId=${read.progressId ?? "none"}, scope read-progress: outcome ${read.outcome}, visible [${read.visibleProgressIds.join(", ")}].${read.reasons.length > 0 ? ` Reasons: ${read.reasons.join(" ")}` : ""}`);
  }
  for (const action of actionReports) {
    findings.push(`Action "${action.id}" (nonce "${action.nonce}", kind ${action.kind}, target "${action.targetId}"${action.decision !== null ? `, decision ${action.decision}` : ""}${action.approvalId !== null ? `, approval "${action.approvalId}"` : ""}) by device "${action.deviceId}" (${action.actingDevice.name}/${action.actingDevice.platform}) on project "${action.projectId}" at ${action.at}, required scope "${action.requiredScope}": outcome ${action.outcome}, appliedToDecision=${action.appliedToDecision}, acting device recorded "${action.actingDevice.deviceId}".${action.reasons.length > 0 ? ` Reasons: ${action.reasons.join(" ")}` : ""}`);
  }
  for (const plan of notificationPlans) {
    findings.push(`Notification plan for device "${plan.deviceId}" (${plan.deviceName}, credential "${plan.credentialId}", projects [${plan.projectIds.join(", ")}]): credentialActiveAtAsOf=${plan.credentialActiveAtAsOf}, canReadProgress=${plan.canReadProgress}, reconnectNotification=${plan.reconnectNotification}, pendingDecisionNotification=${plan.pendingDecisionNotification}, pendingDecisionIds=[${plan.pendingDecisionIds.join(", ")}].`);
  }
  findings.push(`Audit trail: ${auditRecords.length} hash-chained record(s), final digest ${auditDigest}.`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only plan: no gateway listener, TLS handshake, pairing, token issuance/redemption, credential issue/expiry/revocation, websocket reconnect, notification delivery, progress read, pause/cancel/approval action, desktop approval update, decision resolution or phone app ran; every action is planned and every credential/decision state is derived from supplied records (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, asOf, gateway, pairingTokens: tokenReports, devices: deviceReports,
    pendingDecisions: decisionReports, progress: progressReports, readRequests: readReports,
    actions: actionReports, notificationPlans, auditRecords, auditDigest, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `asOf and gateway {url, selfHosted, tlsEnabled} are required. Gateway is secure only when the URL uses https://, selfHosted=true, tlsEnabled=true and the URL carries no embedded credentials (userinfo is redacted to <credentials>@ and token/access_token/password/passwd/key/secret/auth query values to *** in output; any userinfo or token query is an inline-credential issue). pairingTokens (1-200, unique ids) have projectId, createdAt, expiresAt > createdAt and paired usedAt/usedByDeviceId; devices (1-200, unique ids) reference a token and a member-like project, have unique credential ids, issuedAt, expiresAt > issuedAt, 1-4 unique scopes among read-progress/pause/cancel/approve, 1-50 unique projectIds that include the device projectId, optional revokedAt/revocationReason, and default notifyOnReconnect/notifyOnPendingDecision=true. Token integrity checks: multiple devices on one token => reused; token projectId != device projectId; device pairedAt >= token.expiresAt or < token.createdAt; token.usedByDeviceId set to a different device than the one referencing it; used token with no referencing device. Token state reused > used (users.length===1 or usedAt set) > expired (asOf >= expiresAt) > unused. Token/gateway issues add blockers; status verified only when blockers is empty else gaps. Credential state at an instant: revoked if revokedAt set and at >= revokedAt; else expired if at >= expiresAt; else not-yet-issued if at < issuedAt; else active. Device reports state/active/remaining seconds at asOf. Pending decisions (unique ids, projectId, targetId, createdAt, expiresAt > createdAt, desktopGate {mode askOnWrite|askAlways|never, toolClass read|write|unknown, alreadyAllowed default false}, optional initial resolution with resolvedAt >= createdAt and channel desktop|remote; remote requires a paired deviceId, desktop deviceId optional) compute desktopRule requiring a user decision: mode never => false (gateFor auto), alreadyAllowed => false, mode askAlways => true, mode askOnWrite => toolClass read => false else true, else true. Decision status: resolved approved/denied, else expired when asOf >= expiresAt, else pending; a remote resolution requires an existing paired device. Progress entries (unique ids, projectId, kind solver|agent, label, state running|paused|succeeded|failed|cancelled, updatedAt) are read-only and visibleToDeviceIds lists devices whose credential is active at asOf with read-progress scope and a projectIds binding to the progress project. Read requests require scope read-progress; authorization denies a request when the requested project is outside credential projectIds (cross-project isolation), credential revokedAt <= at (immediate revocation), at < issuedAt, at >= expiresAt, or scope read-progress missing; a requested progressId must exist and belong to the request project; allowed reads list visible progress ids for the project (or the requested progressId). Actions (pause|cancel|approval) are sorted by at then input order; each consumes id and nonce so later duplicates are replay denials (Replayed action request/nonce), then require the kind scope (pause, cancel, approve) and the same credential/project/revocation/expiry checks. Approval actions require decision approve|deny and approvalId; the decision must exist, belong to the action project and target, have a desktopRule requiring a user decision, be created by action.at and not expired (stale approval when action.at >= expiresAt), and not already resolved (initial or by an earlier allowed action). Only an allowed approval action records a remote resolution with resolvedAt=action.at and deviceId=action.deviceId, setting appliedToDecision=true and updating the decision status; pause/cancel never resolve decisions. Every read and action records its actingDevice {deviceId, name, platform}. Notification plans per device: credentialActiveAtAsOf, canReadProgress=active && read-progress scope, reconnectNotification=canReadProgress && notifyOnReconnect, pendingDecisionNotification=canReadProgress && notifyOnPendingDecision, pendingDecisionIds = open decisions at asOf with requiresUserDecision whose project is bound to the credential when pendingDecisionNotification is true. Audit records include one revocation record per credential revokedAt and one action/read record per request, sorted by at (revocations before actions before reads on ties), with seq 1..N and digest = SHA-256(previousDigest ?? "genesis" + "|" + canonical JSON of the record without digests); previousDigest is null for the first, and auditDigest is the last digest or SHA-256("genesis") when empty. Denied requests are recorded enforcement outcomes, not blockers; blockers are gateway and pairing-token issues only. Nothing is paired, connected, delivered, read, paused, cancelled, approved, resolved, revoked or executed.`,
    assumptions: [
      "Gateway URL/self-hosted/TLS declarations, pairing tokens, paired devices and credentials (scopes, project bindings, issue/expiry/revocation times), pending decisions with desktop gates/resolutions, solver/agent progress entries, read requests and action requests are explicit caller-supplied snapshots; the tool opens no socket or TLS listener, runs no gateway, issues/revokes no token or credential, sends no notification, reads no progress, executes no pause/cancel/approve action, updates no desktop approval state or decision store and writes no audit file.",
      "Gateway security is a declaration check: https:// URL, selfHosted=true, tlsEnabled=true and no embedded URL credentials. Certificate pinning, HSTS, TLS version/cipher verification, reverse-proxy configuration, mTLS, DNS and firewall policy are not evaluated; URLs are sanitized for output but other secret leakage is not scanned.",
      "Pairing tokens are one-time codes by intended use; the audit detects reuse when multiple devices reference one token and rejects device pairing after expiry/before creation or across projects. It does not generate or hash pairing codes, verify QR payloads, enforce rate limits or implement lost-device pairing recovery actions.",
      "Credentials are expiring bearer capabilities scoped by the allowed action scopes and projectIds list; authorization at time t denies cross-project requests, revocation at revokedAt <= t, not-yet-issued t < issuedAt, expiry t >= expiresAt and missing scopes. Token format, cryptographic signing, refresh flow, storage and device attestation are not modeled; revocation is immediate from the recorded revokedAt for requests at or after that instant and device reports show the state at asOf.",
      "Desktop approval rules mirror the desktop gateFor semantics: mode never auto-allows without prompting, askAlways prompts for every call, askOnWrite auto-allows read-class tools and prompts for write/unknown-class tools, and conversation/project grants alreadyAllowed auto-allow. A pending decision carries that gate declaration; the audit does not inspect the actual desktop tool table, conversation grants, LLM mode or tool arguments beyond the supplied classification.",
      "Pending decisions are supplied with explicit projectId/targetId/createdAt/expiresAt and optional pre-existing resolution; remote approval actions must match decision project, target, lifetime, desktop user-decision requirement and unresolved state. Resolutions remembered in-memory during one evaluation only; no persistence across runs, callback to desktop UI, denial/allow notification to the agent or decision retry policy is modeled.",
      "Read requests are scoped to read-progress only and never change state; progress entries are display metadata (solver/agent kind, label, state, updatedAt) with no solver log content, convergence claim or agent transcript. Notification plans are derived from active credentials and open decisions; actual delivery channels, presence, retries, collapse/rate limiting, deep links and notification payloads are not simulated.",
      "Action request ids and nonces are treated as single-use within the evaluated list; the second occurrence of either is a replay denial regardless of whether an earlier matching request was allowed or denied. Input order ties break by input order after chronological sorting. Audit records are hash-chained over the record fields with canonical JSON; no external signing key, append-only storage, clock monotonicity or tamper-resistant hardware is modeled.",
      "Denied reads/actions are reported as deny outcomes with reasons and audit records; they do not by themselves add blockers (blockers cover gateway and pairing-token integrity gaps only). Stale approval, replay, cross-project, scope and revoked-credential denials are counted separately in the summary for monitoring.",
    ],
    exclusions: [
      "No TLS server, HTTP/WebSocket/SSE gateway, authentication middleware, pairing endpoint, QR code, deep link, push notification service, service worker or installable mobile app is built, started, installed or validated; pairing, reconnect notifications and delivery are declared plans only.",
      "No credential signing/encryption, secure storage, key rotation, revocation propagation, session invalidation, rate limiting, brute-force protection, certificate management or lost-device recovery workflow executes; revocation is audited solely from supplied timestamps and device reports show derived state.",
      "No actual solver or agent progress is read, subscribed to, polled or rendered; progress records are metadata snapshots and no convergence/agent activity claim is validated. No mobile UI, polling cadence, offline cache or read-only display is produced.",
      "No pause, cancel or approve action is executed against a solver, agent, queue, desktop approval prompt or decision store; approvals never leave the plan and desktop approvals are not mutated or duplicated. The audit does not enforce the real desktop toolPolicy table or model tool arguments beyond the supplied desktopGate classification.",
      "No real notification is sent, queued, retried or delivered; pending-decision notification lists and reconnect notification booleans are derived from active credentials and open decisions only, with no payload, delivery receipt or presence state.",
      "No audit record is persisted, exported as a file, uploaded or externally signed; the hash chain lives only in the report and does not prevent supply-chain or clock tampering. No log retention policy or cross-project storage isolation is implemented beyond denial decisions in report output.",
    ],
  };
}

const credentialSchema = {
  type: "object", additionalProperties: false, required: ["id", "issuedAt", "expiresAt", "scopes", "projectIds"],
  properties: {
    id: { type: "string", minLength: 1 }, issuedAt: { type: "string", minLength: 1 }, expiresAt: { type: "string", minLength: 1 },
    scopes: { type: "array", minItems: 1, maxItems: 4, items: { type: "string", enum: ["read-progress", "pause", "cancel", "approve"] } },
    projectIds: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", minLength: 1 } },
    revokedAt: { type: ["string", "null"], minLength: 1 },
    revocationReason: { type: ["string", "null"], minLength: 1 },
  },
};

export function remoteCompanionTool(): AppTool {
  return {
    name: "app__plan_remote_companion",
    description:
      "Read-only planner for a paired remote session companion. Checks TLS-only self-hosted gateway and one-time expiring pairing tokens, plans expiring scoped credentials (read-progress, pause, cancel, approve), read-only solver/agent progress visibility, reconnect and pending-decision notification plans, evaluates reads and pause/cancel/approval actions with desktop approval rules, stale-approval/replay/cross-project denial, immediate revocation, acting-device attribution and hash-chained audit records. Never pairs, connects, notifies, reads, pauses, cancels, approves, revokes or executes anything.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["gateway", "asOf", "pairingTokens", "devices"],
      properties: {
        gateway: {
          type: "object", additionalProperties: false, required: ["url", "selfHosted", "tlsEnabled"],
          properties: { url: { type: "string", minLength: 1 }, selfHosted: { type: "boolean" }, tlsEnabled: { type: "boolean" } },
        },
        asOf: { type: "string", minLength: 1 },
        pairingTokens: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "projectId", "createdAt", "expiresAt"],
            properties: {
              id: { type: "string", minLength: 1 }, projectId: { type: "string", minLength: 1 },
              createdAt: { type: "string", minLength: 1 }, expiresAt: { type: "string", minLength: 1 },
              usedAt: { type: ["string", "null"], minLength: 1 }, usedByDeviceId: { type: ["string", "null"], minLength: 1 },
            },
          },
        },
        devices: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "name", "platform", "pairedAt", "projectId", "pairingTokenId", "credential"],
            properties: {
              id: { type: "string", minLength: 1 }, name: { type: "string", minLength: 1 },
              platform: { type: "string", minLength: 1 }, pairedAt: { type: "string", minLength: 1 },
              projectId: { type: "string", minLength: 1 }, pairingTokenId: { type: "string", minLength: 1 },
              notifyOnReconnect: { type: "boolean" }, notifyOnPendingDecision: { type: "boolean" },
              credential: credentialSchema,
            },
          },
        },
        pendingDecisions: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["id", "projectId", "targetId", "createdAt", "expiresAt", "desktopGate"],
            properties: {
              id: { type: "string", minLength: 1 }, projectId: { type: "string", minLength: 1 },
              targetId: { type: "string", minLength: 1 }, title: { type: ["string", "null"], minLength: 1 },
              createdAt: { type: "string", minLength: 1 }, expiresAt: { type: "string", minLength: 1 },
              desktopGate: {
                type: "object", additionalProperties: false, required: ["mode", "toolClass"],
                properties: {
                  mode: { type: "string", enum: ["askOnWrite", "askAlways", "never"] },
                  toolClass: { type: "string", enum: ["read", "write", "unknown"] },
                  alreadyAllowed: { type: "boolean" },
                },
              },
              resolution: {
                type: ["object", "null"], additionalProperties: false, required: ["decision", "resolvedAt", "channel"],
                properties: {
                  decision: { type: "string", enum: ["approved", "denied"] },
                  resolvedAt: { type: "string", minLength: 1 },
                  channel: { type: "string", enum: ["desktop", "remote"] },
                  deviceId: { type: ["string", "null"], minLength: 1 },
                },
              },
            },
          },
        },
        progress: {
          type: "array", maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "projectId", "kind", "label", "state", "updatedAt"],
            properties: {
              id: { type: "string", minLength: 1 }, projectId: { type: "string", minLength: 1 },
              kind: { type: "string", enum: ["solver", "agent"] }, label: { type: "string", minLength: 1 },
              state: { type: "string", enum: ["running", "paused", "succeeded", "failed", "cancelled"] },
              updatedAt: { type: "string", minLength: 1 },
            },
          },
        },
        readRequests: {
          type: "array", maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "deviceId", "projectId", "at"],
            properties: {
              id: { type: "string", minLength: 1 }, deviceId: { type: "string", minLength: 1 },
              projectId: { type: "string", minLength: 1 }, at: { type: "string", minLength: 1 },
              progressId: { type: ["string", "null"], minLength: 1 },
            },
          },
        },
        actions: {
          type: "array", maxItems: 1000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "nonce", "deviceId", "projectId", "at", "kind", "targetId"],
            properties: {
              id: { type: "string", minLength: 1 }, nonce: { type: "string", minLength: 1 },
              deviceId: { type: "string", minLength: 1 }, projectId: { type: "string", minLength: 1 },
              at: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["pause", "cancel", "approval"] },
              targetId: { type: "string", minLength: 1 },
              decision: { type: "string", enum: ["approve", "deny"] },
              approvalId: { type: "string", minLength: 1 },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateRemoteCompanion(args as unknown as RemoteCompanionOptions),
  };
}
