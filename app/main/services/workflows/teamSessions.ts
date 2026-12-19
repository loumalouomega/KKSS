/**
 * Authenticated team-session audit over explicit project/invitation/device/
 * presence/message/reconnect/reservation/study-edit/handoff records (pure,
 * Electron-free; no server, network, chat, file/edit, invitation, revocation,
 * presence or delivery action executes).
 *
 * Checks project invitations and role permissions, device revocations and
 * revocation authority, presence clearing, threaded messages linked to
 * revisions, reconnect replay and duplicate delivery, file reservation
 * overlaps and conflict-aware study edits, and reviewed handoffs that transfer
 * selected partner context to an agent thread only with attribution. Nothing
 * is sent, accepted, revoked, delivered, reserved, edited, merged or applied.
 */
import type { AppTool } from "../chat/appTools";

export type TeamRole = "owner" | "maintainer" | "member" | "viewer";
export type InvitationRole = "maintainer" | "member" | "viewer";

const ROLES: TeamRole[] = ["owner", "maintainer", "member", "viewer"];
const INVITATION_ROLES: InvitationRole[] = ["maintainer", "member", "viewer"];
const ROLE_PERMISSIONS: Record<TeamRole, string[]> = {
  owner: [
    "invite-maintainer", "invite-member-or-viewer", "revoke-any", "revoke-member-or-viewer",
    "message", "edit-study", "reserve-file", "handoff", "review-handoff",
  ],
  maintainer: [
    "invite-member-or-viewer", "revoke-member-or-viewer",
    "message", "edit-study", "reserve-file", "handoff", "review-handoff",
  ],
  member: ["message", "edit-study", "reserve-file", "handoff", "review-handoff"],
  viewer: [],
};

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
const nonNegativeInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`${path} must be a non-negative integer.`);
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
function revokedAtOrBefore(device: { revoked: boolean; revokedAt: string | null }, at: string): boolean {
  if (!device.revoked) return false;
  if (device.revokedAt === null) return true;
  return timeMs(at) >= timeMs(device.revokedAt);
}
function canInviteRole(inviterRole: TeamRole, targetRole: InvitationRole): boolean {
  if (targetRole === "maintainer") return inviterRole === "owner";
  return inviterRole === "owner" || inviterRole === "maintainer";
}
function canRevokeDeviceRole(revokerRole: TeamRole, targetRole: TeamRole): boolean {
  if (targetRole === "owner" || targetRole === "maintainer") return revokerRole === "owner";
  return revokerRole === "owner" || revokerRole === "maintainer";
}

interface ParsedMember { id: string; name: string; role: TeamRole; }
interface ParsedDevice {
  id: string; memberId: string; revoked: boolean; revokedAt: string | null; revokedByDeviceId: string | null;
}
interface ParsedInvitation {
  id: string; invitedByDeviceId: string; invitee: string; role: InvitationRole;
  createdAt: string; expiresAt: string;
  acceptedByDeviceId: string | null; acceptedAt: string | null;
  revokedAt: string | null; revokedByDeviceId: string | null;
}
interface ParsedPresence { deviceId: string; online: boolean; lastSeenAt: string; threadId: string | null; }
interface ParsedMessage {
  id: string; threadId: string; parentId: string | null; authorDeviceId: string; revision: string;
  seq: number; sentAt: string; body: string;
}
interface ParsedReconnect {
  id: string; deviceId: string; resumeFromSeq: number;
  delivered: Array<{ messageId: string; seq: number }>;
}
interface ParsedReservation {
  id: string; path: string; deviceId: string; acquiredAt: string;
  releasedAt: string | null; expiresAt: string | null; baseRevision: string | null;
}
interface ParsedStudyEdit {
  id: string; path: string; deviceId: string; baseRevision: string; newRevision: string; at: string; inputIndex: number;
}
interface ParsedHandoff {
  id: string; fromThreadId: string; toThreadId: string; fromDeviceId: string;
  messageIds: string[]; summary: string; reviewed: boolean; reviewerDeviceId: string | null; attribution: string | null;
}

export interface TeamSessionOptions {
  projectId: string;
  asOf: string;
  members: Array<{ id: string; name: string; role: TeamRole }>;
  devices: Array<{ id: string; memberId: string; revoked?: boolean; revokedAt?: string | null; revokedByDeviceId?: string | null }>;
  invitations?: Array<{
    id: string; invitedByDeviceId: string; invitee: string; role: InvitationRole;
    createdAt: string; expiresAt: string;
    acceptedByDeviceId?: string | null; acceptedAt?: string | null;
    revokedAt?: string | null; revokedByDeviceId?: string | null;
  }>;
  presence?: Array<{ deviceId: string; online: boolean; lastSeenAt: string; threadId?: string | null }>;
  messages?: Array<{
    id: string; threadId: string; parentId?: string | null; authorDeviceId: string; revision: string;
    seq: number; sentAt: string; body: string;
  }>;
  reconnects?: Array<{
    id?: string; deviceId: string; resumeFromSeq: number;
    delivered: Array<{ messageId: string; seq: number }>;
  }>;
  reservations?: Array<{
    id: string; path: string; deviceId: string; acquiredAt: string;
    releasedAt?: string | null; expiresAt?: string | null; baseRevision?: string | null;
  }>;
  studyEdits?: Array<{
    id: string; path: string; deviceId: string; baseRevision: string; newRevision: string; at: string;
  }>;
  initialFileRevisions?: Record<string, string>;
  handoffs?: Array<{
    id: string; fromThreadId: string; toThreadId: string; fromDeviceId: string;
    messageIds: string[]; summary: string; reviewed: boolean; reviewerDeviceId?: string | null; attribution?: string | null;
  }>;
}

export interface TeamDeviceReport {
  id: string;
  memberId: string;
  memberName: string;
  memberRole: TeamRole;
  revoked: boolean;
  revokedAt: string | null;
  revokedByDeviceId: string | null;
  revokedByRole: TeamRole | null;
  revocationAuthority: "owner" | "maintainer" | "unrecorded" | "unauthorized" | null;
  issues: string[];
}

export interface TeamInvitationReport {
  id: string;
  invitedByDeviceId: string;
  invitee: string;
  role: InvitationRole;
  createdAt: string;
  expiresAt: string;
  acceptedByDeviceId: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
  revokedByDeviceId: string | null;
  status: "pending" | "accepted" | "expired" | "revoked";
  issues: string[];
}

export interface TeamPresenceReport {
  deviceId: string;
  memberId: string;
  online: boolean;
  lastSeenAt: string;
  threadId: string | null;
  effectiveOnline: boolean;
  clearedForRevokedDevice: boolean;
  issues: string[];
}

export interface TeamMessageReport {
  id: string;
  threadId: string;
  parentId: string | null;
  authorDeviceId: string;
  revision: string;
  seq: number;
  sentAt: string;
  bodyChars: number;
  valid: boolean;
  status: "valid" | "invalid";
  issues: string[];
}

export interface TeamThreadReport {
  threadId: string;
  messageCount: number;
  rootCount: number;
  replyCount: number;
  revisions: string[];
  messageIds: string[];
}

export interface TeamReconnectReport {
  id: string;
  deviceId: string;
  resumeFromSeq: number;
  expectedMessageIds: string[];
  deliveredCount: number;
  duplicateMessageIds: string[];
  missingMessageIds: string[];
  unexpectedMessageIds: string[];
  outOfOrder: boolean;
  seqMismatches: Array<{ messageId: string; deliveredSeq: number; expectedSeq: number }>;
  blockedForRevokedDevice: boolean;
  status: "complete" | "duplicates-detected" | "incomplete" | "blocked-revoked-device";
  issues: string[];
}

export interface TeamReservationReport {
  id: string;
  path: string;
  deviceId: string;
  acquiredAt: string;
  releasedAt: string | null;
  expiresAt: string | null;
  baseRevision: string | null;
  activeAtAsOf: boolean;
  status: "active" | "scheduled" | "released" | "expired";
  issues: string[];
}

export interface TeamReservationConflict {
  path: string;
  reservationA: string;
  reservationB: string;
  deviceA: string;
  deviceB: string;
  overlapStart: string;
  overlapEnd: string | null;
  message: string;
}

export interface TeamStudyEditConflict {
  kind: "revision" | "reservation";
  message: string;
  conflictingEditId: string | null;
  currentRevision: string | null;
  baseRevision: string | null;
  reservationId: string | null;
  heldByDeviceId: string | null;
}

export interface TeamStudyEditReport {
  id: string;
  path: string;
  deviceId: string;
  baseRevision: string;
  newRevision: string;
  at: string;
  currentRevisionBefore: string | null;
  currentRevisionAfter: string | null;
  status: "applied-in-plan" | "conflict" | "rejected";
  accepted: boolean;
  conflicts: TeamStudyEditConflict[];
  issues: string[];
}

export interface TeamHandoffReport {
  id: string;
  fromThreadId: string;
  toThreadId: string;
  fromDeviceId: string;
  messageIds: string[];
  selectedMessages: Array<{
    id: string; threadId: string; seq: number; authorDeviceId: string; revision: string; sentAt: string; bodyChars: number;
  }>;
  summary: string;
  reviewed: boolean;
  reviewerDeviceId: string | null;
  reviewerRole: TeamRole | null;
  attribution: string;
  allowed: boolean;
  status: "ready-to-transfer" | "awaiting-review" | "refused";
  issues: string[];
}

export interface TeamSessionReport {
  version: 1;
  projectId: string;
  asOf: string;
  rolePermissions: Record<TeamRole, string[]>;
  members: Array<{ id: string; name: string; role: TeamRole; permissions: string[] }>;
  devices: TeamDeviceReport[];
  invitations: TeamInvitationReport[];
  presence: TeamPresenceReport[];
  messages: TeamMessageReport[];
  threads: TeamThreadReport[];
  reconnects: TeamReconnectReport[];
  reservations: TeamReservationReport[];
  reservationConflicts: TeamReservationConflict[];
  studyEdits: TeamStudyEditReport[];
  finalFileRevisions: Record<string, string>;
  handoffs: TeamHandoffReport[];
  summary: {
    projectId: string; asOf: string; members: number; devices: number; revokedDevices: number;
    invitations: number; acceptedInvitations: number; pendingInvitations: number; expiredInvitations: number; revokedInvitations: number;
    messages: number; validMessages: number; invalidMessages: number; threads: number;
    reconnects: number; replaysComplete: number; replaysDuplicates: number; replaysIncomplete: number; replaysBlockedRevoked: number;
    reservations: number; activeReservations: number; reservationConflicts: number;
    studyEdits: number; acceptedEdits: number; rejectedEdits: number; conflictedEdits: number;
    handoffs: number; readyHandoffs: number; unreviewedHandoffs: number;
    activePresence: number; revokedDevicesOnline: number;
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

export function evaluateTeamSessions(options: TeamSessionOptions): TeamSessionReport {
  if (!isObject(options)) throw new Error("Team-session audit arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  const projectId = nonEmpty(opts.projectId, "projectId", 300);
  const asOf = parseTimestamp(opts.asOf, "asOf");

  if (!Array.isArray(opts.members) || opts.members.length < 1 || opts.members.length > 200) throw new Error("members must be an array of 1 to 200 entries.");
  const members: ParsedMember[] = [];
  const memberMap = new Map<string, ParsedMember>();
  for (let index = 0; index < opts.members.length; index++) {
    const raw = opts.members[index];
    const path = `members[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (memberMap.has(id)) throw new Error(`Duplicate member id "${id}".`);
    if (!ROLES.includes(raw.role as TeamRole)) throw new Error(`${path}.role must be owner, maintainer, member or viewer.`);
    const member: ParsedMember = { id, name: nonEmpty(raw.name, `${path}.name`, 200), role: raw.role as TeamRole };
    members.push(member);
    memberMap.set(id, member);
  }

  if (!Array.isArray(opts.devices) || opts.devices.length < 1 || opts.devices.length > 500) throw new Error("devices must be an array of 1 to 500 entries.");
  const devices: ParsedDevice[] = [];
  const deviceMap = new Map<string, ParsedDevice>();
  for (let index = 0; index < opts.devices.length; index++) {
    const raw = opts.devices[index];
    const path = `devices[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (deviceMap.has(id)) throw new Error(`Duplicate device id "${id}".`);
    const memberId = nonEmpty(raw.memberId, `${path}.memberId`, 200);
    if (!memberMap.has(memberId)) throw new Error(`${path}.memberId references unknown member "${memberId}".`);
    const revoked = raw.revoked === undefined ? false : boolean(raw.revoked, `${path}.revoked`);
    const revokedAt = optionalTimestamp(raw.revokedAt, `${path}.revokedAt`);
    const revokedByDeviceId = optionalString(raw.revokedByDeviceId, `${path}.revokedByDeviceId`, 200);
    if (!revoked && revokedAt !== null) throw new Error(`${path}.revokedAt requires revoked=true.`);
    if (!revoked && revokedByDeviceId !== null) throw new Error(`${path}.revokedByDeviceId requires revoked=true.`);
    const device: ParsedDevice = { id, memberId, revoked, revokedAt, revokedByDeviceId };
    devices.push(device);
    deviceMap.set(id, device);
  }
  for (let index = 0; index < devices.length; index++) {
    const device = devices[index];
    if (device.revokedByDeviceId !== null && !deviceMap.has(device.revokedByDeviceId)) {
      throw new Error(`devices[${index}].revokedByDeviceId references unknown device "${device.revokedByDeviceId}".`);
    }
  }
  const requireDevice = (value: unknown, path: string): ParsedDevice => {
    const id = nonEmpty(value, path, 200);
    const device = deviceMap.get(id);
    if (!device) throw new Error(`${path} references unknown device "${id}".`);
    return device;
  };
  const memberOfDevice = (device: ParsedDevice): ParsedMember => memberMap.get(device.memberId) as ParsedMember;

  // Device revocation authority.
  const deviceReports: TeamDeviceReport[] = [];
  const blockers: string[] = [];
  for (const device of devices) {
    const member = memberOfDevice(device);
    const issues: string[] = [];
    let revocationAuthority: TeamDeviceReport["revocationAuthority"] = null;
    let revokedByRole: TeamRole | null = null;
    if (device.revoked) {
      if (device.revokedByDeviceId === null) {
        revocationAuthority = "unrecorded";
      } else {
        const revoker = deviceMap.get(device.revokedByDeviceId) as ParsedDevice;
        revokedByRole = memberOfDevice(revoker).role;
        const revokerSelfRevoked = revoker.revoked
          && (revoker.revokedAt === null || device.revokedAt === null || timeMs(device.revokedAt) >= timeMs(revoker.revokedAt));
        if (revokerSelfRevoked) {
          revocationAuthority = "unauthorized";
          issues.push(`Device "${device.id}" was revoked by already-revoked device "${revoker.id}".`);
        } else if (!canRevokeDeviceRole(revokedByRole, member.role)) {
          revocationAuthority = "unauthorized";
          issues.push(`Device "${device.id}" (member role ${member.role}) cannot be revoked by ${revokedByRole} device "${revoker.id}".`);
        } else {
          revocationAuthority = revokedByRole === "owner" ? "owner" : "maintainer";
        }
      }
    }
    deviceReports.push({
      id: device.id, memberId: device.memberId, memberName: member.name, memberRole: member.role,
      revoked: device.revoked, revokedAt: device.revokedAt, revokedByDeviceId: device.revokedByDeviceId,
      revokedByRole, revocationAuthority, issues,
    });
    for (const issue of issues) blockers.push(`Device "${device.id}": ${issue}`);
  }

  // Invitations.
  let invitations: TeamInvitationReport[] = [];
  if (opts.invitations !== undefined) {
    if (!Array.isArray(opts.invitations) || opts.invitations.length > 200) throw new Error("invitations must be an array of up to 200 entries.");
    const seenInvitationIds = new Set<string>();
    invitations = opts.invitations.map((raw, index) => {
      const path = `invitations[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = nonEmpty(raw.id, `${path}.id`, 200);
      if (seenInvitationIds.has(id)) throw new Error(`Duplicate invitation id "${id}".`);
      seenInvitationIds.add(id);
      const invitedByDeviceId = requireDevice(raw.invitedByDeviceId, `${path}.invitedByDeviceId`).id;
      const invitee = nonEmpty(raw.invitee, `${path}.invitee`, 500);
      if (!INVITATION_ROLES.includes(raw.role as InvitationRole)) throw new Error(`${path}.role must be maintainer, member or viewer.`);
      const role = raw.role as InvitationRole;
      const createdAt = parseTimestamp(raw.createdAt, `${path}.createdAt`);
      const expiresAt = parseTimestamp(raw.expiresAt, `${path}.expiresAt`);
      if (timeMs(expiresAt) <= timeMs(createdAt)) throw new Error(`${path}.expiresAt must be after createdAt.`);
      const acceptedByDeviceId = raw.acceptedByDeviceId === undefined || raw.acceptedByDeviceId === null ? null : requireDevice(raw.acceptedByDeviceId, `${path}.acceptedByDeviceId`).id;
      const acceptedAt = optionalTimestamp(raw.acceptedAt, `${path}.acceptedAt`);
      if ((acceptedByDeviceId === null) !== (acceptedAt === null)) throw new Error(`${path}.acceptedAt and acceptedByDeviceId must be supplied together.`);
      const revokedAt = optionalTimestamp(raw.revokedAt, `${path}.revokedAt`);
      const revokedByDeviceId = raw.revokedByDeviceId === undefined || raw.revokedByDeviceId === null ? null : requireDevice(raw.revokedByDeviceId, `${path}.revokedByDeviceId`).id;
      if ((revokedAt === null) !== (revokedByDeviceId === null)) throw new Error(`${path}.revokedAt and revokedByDeviceId must be supplied together.`);
      const inviter = deviceMap.get(invitedByDeviceId) as ParsedDevice;
      const inviterRole = memberOfDevice(inviter).role;
      const issues: string[] = [];
      if (revokedAtOrBefore(inviter, createdAt)) issues.push(`Inviter device "${inviter.id}" was already revoked when invitation "${id}" was created.`);
      if (!canInviteRole(inviterRole, role)) issues.push(`Device "${inviter.id}" (${inviterRole}) cannot invite role ${role}.`);
      if (acceptedAt !== null && acceptedByDeviceId !== null) {
        const acceptedDevice = deviceMap.get(acceptedByDeviceId) as ParsedDevice;
        if (timeMs(acceptedAt) > timeMs(expiresAt)) issues.push(`Invitation "${id}" was accepted after it expired at ${expiresAt}.`);
        if (revokedAt !== null && timeMs(acceptedAt) >= timeMs(revokedAt)) issues.push(`Invitation "${id}" was accepted after revocation.`);
        if (revokedAtOrBefore(acceptedDevice, acceptedAt)) issues.push(`Invitation "${id}" was accepted by revoked device "${acceptedDevice.id}".`);
        const acceptedMember = memberOfDevice(acceptedDevice);
        if (acceptedMember.role !== role) issues.push(`Invitation "${id}" role ${role} does not match accepting member "${acceptedMember.id}" role ${acceptedMember.role}.`);
      }
      if (revokedAt !== null && revokedByDeviceId !== null) {
        const revoker = deviceMap.get(revokedByDeviceId) as ParsedDevice;
        const revokerRole = memberOfDevice(revoker).role;
        if (revokedAtOrBefore(revoker, revokedAt)) issues.push(`Invitation "${id}" was revoked by already-revoked device "${revoker.id}".`);
        else if (!canInviteRole(revokerRole, role)) issues.push(`Invitation "${id}" cannot be revoked by ${revokerRole} device "${revoker.id}".`);
      }
      let status: TeamInvitationReport["status"];
      if (revokedAt !== null) status = "revoked";
      else if (acceptedAt !== null) status = "accepted";
      else if (timeMs(asOf) >= timeMs(expiresAt)) status = "expired";
      else status = "pending";
      for (const issue of issues) blockers.push(`Invitation "${id}": ${issue}`);
      return {
        id, invitedByDeviceId, invitee, role, createdAt, expiresAt,
        acceptedByDeviceId, acceptedAt, revokedAt, revokedByDeviceId, status, issues,
      };
    });
  }

  // Presence.
  let presence: TeamPresenceReport[] = [];
  if (opts.presence !== undefined) {
    if (!Array.isArray(opts.presence) || opts.presence.length > 500) throw new Error("presence must be an array of up to 500 entries.");
    const seenPresenceDevices = new Set<string>();
    presence = opts.presence.map((raw, index) => {
      const path = `presence[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const device = requireDevice(raw.deviceId, `${path}.deviceId`);
      if (seenPresenceDevices.has(device.id)) throw new Error(`Duplicate presence entry for device "${device.id}".`);
      seenPresenceDevices.add(device.id);
      const online = boolean(raw.online, `${path}.online`);
      const lastSeenAt = parseTimestamp(raw.lastSeenAt, `${path}.lastSeenAt`);
      const threadId = optionalString(raw.threadId, `${path}.threadId`, 300);
      const issues: string[] = [];
      const clearedForRevokedDevice = device.revoked && !online;
      if (device.revoked && online) issues.push(`Revoked device "${device.id}" is still reported online; clear its presence.`);
      for (const issue of issues) blockers.push(`Presence "${device.id}": ${issue}`);
      return {
        deviceId: device.id, memberId: device.memberId, online, lastSeenAt, threadId,
        effectiveOnline: online && !device.revoked, clearedForRevokedDevice, issues,
      };
    });
  }

  // Messages and threads.
  let messages: TeamMessageReport[] = [];
  const parsedMessages: ParsedMessage[] = [];
  const messageById = new Map<string, ParsedMessage>();
  if (opts.messages !== undefined) {
    if (!Array.isArray(opts.messages) || opts.messages.length > 5000) throw new Error("messages must be an array of up to 5000 entries.");
    for (let index = 0; index < opts.messages.length; index++) {
      const raw = opts.messages[index];
      const path = `messages[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = nonEmpty(raw.id, `${path}.id`, 200);
      if (messageById.has(id)) throw new Error(`Duplicate message id "${id}".`);
      const seq = positiveInteger(raw.seq, `${path}.seq`);
      if (Array.from(messageById.values()).some(message => message.seq === seq)) throw new Error(`Duplicate message sequence ${seq}.`);
      const authorDeviceId = requireDevice(raw.authorDeviceId, `${path}.authorDeviceId`).id;
      const message: ParsedMessage = {
        id, threadId: nonEmpty(raw.threadId, `${path}.threadId`, 300),
        parentId: optionalString(raw.parentId, `${path}.parentId`, 200),
        authorDeviceId, revision: nonEmpty(raw.revision, `${path}.revision`, 200),
        seq, sentAt: parseTimestamp(raw.sentAt, `${path}.sentAt`),
        body: nonEmpty(raw.body, `${path}.body`, 4000),
      };
      parsedMessages.push(message);
      messageById.set(id, message);
    }
    messages = parsedMessages.map(message => {
      const issues: string[] = [];
      if (message.parentId !== null) {
        if (message.parentId === message.id) {
          issues.push(`Message "${message.id}" cannot reply to itself.`);
        } else {
          const parent = messageById.get(message.parentId);
          if (!parent) issues.push(`Message "${message.id}" replies to unknown parent "${message.parentId}".`);
          else if (parent.threadId !== message.threadId) issues.push(`Message "${message.id}" replies to parent "${parent.id}" in thread "${parent.threadId}", not thread "${message.threadId}".`);
        }
      }
      const author = deviceMap.get(message.authorDeviceId) as ParsedDevice;
      const authorRole = memberOfDevice(author).role;
      if (authorRole === "viewer") issues.push(`Viewer device "${author.id}" cannot post message "${message.id}".`);
      if (revokedAtOrBefore(author, message.sentAt)) issues.push(`Revoked device "${author.id}" posted message "${message.id}" after revocation.`);
      for (const issue of issues) blockers.push(`Message "${message.id}": ${issue}`);
      return {
        id: message.id, threadId: message.threadId, parentId: message.parentId, authorDeviceId: message.authorDeviceId,
        revision: message.revision, seq: message.seq, sentAt: message.sentAt, bodyChars: message.body.length,
        valid: issues.length === 0, status: issues.length === 0 ? "valid" : "invalid", issues,
      };
    });
  }
  const threadIds = Array.from(new Set(parsedMessages.map(message => message.threadId))).sort((a, b) => a.localeCompare(b));
  const threads: TeamThreadReport[] = threadIds.map(threadId => {
    const list = parsedMessages.filter(message => message.threadId === threadId).sort((a, b) => a.seq - b.seq);
    const rootCount = list.filter(message => message.parentId === null).length;
    const revisions = Array.from(new Set(list.map(message => message.revision))).sort((a, b) => a.localeCompare(b));
    return {
      threadId, messageCount: list.length, rootCount, replyCount: list.length - rootCount,
      revisions, messageIds: list.map(message => message.id),
    };
  });

  // Reconnects / replay.
  let reconnects: TeamReconnectReport[] = [];
  if (opts.reconnects !== undefined) {
    if (!Array.isArray(opts.reconnects) || opts.reconnects.length > 200) throw new Error("reconnects must be an array of up to 200 entries.");
    const seenReconnectIds = new Set<string>();
    const orderedMessages = [...parsedMessages].sort((a, b) => a.seq - b.seq);
    reconnects = opts.reconnects.map((raw, index) => {
      const path = `reconnects[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = optionalString(raw.id, `${path}.id`, 200) ?? `reconnect-${index + 1}`;
      if (seenReconnectIds.has(id)) throw new Error(`Duplicate reconnect id "${id}".`);
      seenReconnectIds.add(id);
      const device = requireDevice(raw.deviceId, `${path}.deviceId`);
      const resumeFromSeq = nonNegativeInteger(raw.resumeFromSeq, `${path}.resumeFromSeq`);
      if (!Array.isArray(raw.delivered) || raw.delivered.length > 20000) throw new Error(`${path}.delivered must be an array of up to 20000 entries.`);
      const delivered = raw.delivered.map((item, deliveryIndex) => {
        const deliveryPath = `${path}.delivered[${deliveryIndex}]`;
        if (!isObject(item)) throw new Error(`${deliveryPath} must be an object.`);
        return {
          messageId: nonEmpty(item.messageId, `${deliveryPath}.messageId`, 200),
          seq: positiveInteger(item.seq, `${deliveryPath}.seq`),
        };
      });
      const issues: string[] = [];
      if (device.revoked) {
        if (delivered.length > 0) issues.push(`Revoked device "${device.id}" received replayed messages after revocation; replay must be refused.`);
        for (const issue of issues) blockers.push(`Reconnect "${id}": ${issue}`);
        return {
          id, deviceId: device.id, resumeFromSeq, expectedMessageIds: [], deliveredCount: delivered.length,
          duplicateMessageIds: [], missingMessageIds: [], unexpectedMessageIds: [], outOfOrder: false, seqMismatches: [],
          blockedForRevokedDevice: true, status: "blocked-revoked-device", issues,
        };
      }
      const expectedMessages = orderedMessages.filter(message => message.seq > resumeFromSeq);
      const expectedMessageIds = expectedMessages.map(message => message.id);
      const expectedSet = new Set(expectedMessageIds);
      const deliveryCounts = new Map<string, number>();
      for (const entry of delivered) deliveryCounts.set(entry.messageId, (deliveryCounts.get(entry.messageId) ?? 0) + 1);
      const duplicateSet = new Set<string>();
      for (const [messageId, count] of deliveryCounts) if (count > 1) duplicateSet.add(messageId);
      const unexpectedSet = new Set<string>();
      for (const entry of delivered) {
        const message = messageById.get(entry.messageId);
        if (!message) {
          unexpectedSet.add(entry.messageId);
          continue;
        }
        if (!expectedSet.has(entry.messageId)) {
          if (message.seq <= resumeFromSeq) duplicateSet.add(entry.messageId);
        }
      }
      const deliveredIds = new Set(delivered.map(entry => entry.messageId));
      const duplicateMessageIds = Array.from(duplicateSet).sort((a, b) => a.localeCompare(b));
      const unexpectedMessageIds = Array.from(unexpectedSet).sort((a, b) => a.localeCompare(b));
      const missingMessageIds = expectedMessageIds.filter(messageId => !deliveredIds.has(messageId));
      const seqMismatches: TeamReconnectReport["seqMismatches"] = [];
      for (const entry of delivered) {
        const message = messageById.get(entry.messageId);
        if (message && entry.seq !== message.seq) seqMismatches.push({ messageId: message.id, deliveredSeq: entry.seq, expectedSeq: message.seq });
      }
      let outOfOrder = false;
      let previousSeq: number | null = null;
      for (const entry of delivered) {
        const seqValue = messageById.get(entry.messageId)?.seq ?? entry.seq;
        if (previousSeq !== null && seqValue < previousSeq) outOfOrder = true;
        previousSeq = seqValue;
      }
      if (missingMessageIds.length > 0) issues.push(`Reconnect for device "${device.id}" did not replay expected message(s): ${missingMessageIds.join(", ")}.`);
      if (duplicateMessageIds.length > 0) issues.push(`Reconnect for device "${device.id}" received duplicate message(s): ${duplicateMessageIds.join(", ")}.`);
      if (unexpectedMessageIds.length > 0) issues.push(`Reconnect for device "${device.id}" received unexpected message(s): ${unexpectedMessageIds.join(", ")}.`);
      if (outOfOrder) issues.push(`Reconnect for device "${device.id}" delivered messages out of order.`);
      for (const mismatch of seqMismatches) {
        issues.push(`Reconnect for device "${device.id}" delivered message "${mismatch.messageId}" with seq ${mismatch.deliveredSeq}, expected seq ${mismatch.expectedSeq}.`);
      }
      let status: TeamReconnectReport["status"];
      if (missingMessageIds.length > 0 || unexpectedMessageIds.length > 0 || outOfOrder || seqMismatches.length > 0) status = "incomplete";
      else if (duplicateMessageIds.length > 0) status = "duplicates-detected";
      else status = "complete";
      for (const issue of issues) blockers.push(`Reconnect "${id}": ${issue}`);
      return {
        id, deviceId: device.id, resumeFromSeq, expectedMessageIds, deliveredCount: delivered.length,
        duplicateMessageIds, missingMessageIds, unexpectedMessageIds, outOfOrder, seqMismatches,
        blockedForRevokedDevice: false, status, issues,
      };
    });
  }

  // Reservations.
  let reservations: TeamReservationReport[] = [];
  let parsedReservations: ParsedReservation[] = [];
  if (opts.reservations !== undefined) {
    if (!Array.isArray(opts.reservations) || opts.reservations.length > 2000) throw new Error("reservations must be an array of up to 2000 entries.");
    const seenReservationIds = new Set<string>();
    parsedReservations = opts.reservations.map((raw, index) => {
      const path = `reservations[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = nonEmpty(raw.id, `${path}.id`, 200);
      if (seenReservationIds.has(id)) throw new Error(`Duplicate reservation id "${id}".`);
      seenReservationIds.add(id);
      const device = requireDevice(raw.deviceId, `${path}.deviceId`);
      const acquiredAt = parseTimestamp(raw.acquiredAt, `${path}.acquiredAt`);
      const releasedAt = optionalTimestamp(raw.releasedAt, `${path}.releasedAt`);
      const expiresAt = optionalTimestamp(raw.expiresAt, `${path}.expiresAt`);
      if (releasedAt !== null && timeMs(releasedAt) <= timeMs(acquiredAt)) throw new Error(`${path}.releasedAt must be after acquiredAt.`);
      if (expiresAt !== null && timeMs(expiresAt) <= timeMs(acquiredAt)) throw new Error(`${path}.expiresAt must be after acquiredAt.`);
      return {
        id, path: nonEmpty(raw.path, `${path}.path`, 1000), deviceId: device.id, acquiredAt, releasedAt, expiresAt,
        baseRevision: optionalString(raw.baseRevision, `${path}.baseRevision`, 200),
      };
    });
    reservations = parsedReservations.map(reservation => {
      const device = deviceMap.get(reservation.deviceId) as ParsedDevice;
      const role = memberOfDevice(device).role;
      const asOfMs = timeMs(asOf);
      const activeAtAsOf =
        timeMs(reservation.acquiredAt) <= asOfMs
        && (reservation.releasedAt === null || timeMs(reservation.releasedAt) > asOfMs)
        && (reservation.expiresAt === null || timeMs(reservation.expiresAt) > asOfMs);
      let status: TeamReservationReport["status"];
      if (activeAtAsOf) status = "active";
      else if (timeMs(reservation.acquiredAt) > asOfMs) status = "scheduled";
      else if (reservation.releasedAt !== null && timeMs(reservation.releasedAt) <= asOfMs) status = "released";
      else if (reservation.expiresAt !== null && timeMs(reservation.expiresAt) <= asOfMs) status = "expired";
      else status = "released";
      const issues: string[] = [];
      if (role === "viewer") issues.push(`Viewer device "${device.id}" cannot reserve file "${reservation.path}".`);
      if (device.revoked) {
        const acquiredAfterRevocation = device.revokedAt === null || timeMs(reservation.acquiredAt) >= timeMs(device.revokedAt);
        if (acquiredAfterRevocation) {
          issues.push(`Revoked device "${device.id}" acquired reservation "${reservation.id}" on "${reservation.path}" at or after revocation.`);
        } else if (activeAtAsOf && (device.revokedAt === null || timeMs(device.revokedAt) <= asOfMs)) {
          issues.push(`Revoked device "${device.id}" still holds active reservation "${reservation.id}" on "${reservation.path}"; release it.`);
        }
      }
      for (const issue of issues) blockers.push(`Reservation "${reservation.id}": ${issue}`);
      return {
        id: reservation.id, path: reservation.path, deviceId: reservation.deviceId, acquiredAt: reservation.acquiredAt,
        releasedAt: reservation.releasedAt, expiresAt: reservation.expiresAt, baseRevision: reservation.baseRevision,
        activeAtAsOf, status, issues,
      };
    });
  }
  const reservationConflicts: TeamReservationConflict[] = [];
  for (let i = 0; i < parsedReservations.length; i++) {
    for (let j = i + 1; j < parsedReservations.length; j++) {
      const a = parsedReservations[i];
      const b = parsedReservations[j];
      if (a.path !== b.path || a.deviceId === b.deviceId) continue;
      const endA = a.releasedAt !== null && a.expiresAt !== null ? (timeMs(a.releasedAt) <= timeMs(a.expiresAt) ? a.releasedAt : a.expiresAt) : a.releasedAt ?? a.expiresAt;
      const endB = b.releasedAt !== null && b.expiresAt !== null ? (timeMs(b.releasedAt) <= timeMs(b.expiresAt) ? b.releasedAt : b.expiresAt) : b.releasedAt ?? b.expiresAt;
      const startA = timeMs(a.acquiredAt);
      const startB = timeMs(b.acquiredAt);
      const endAMs = endA === null ? Infinity : timeMs(endA);
      const endBMs = endB === null ? Infinity : timeMs(endB);
      if (startA >= endBMs || startB >= endAMs) continue;
      const overlapStartMs = Math.max(startA, startB);
      const overlapEndMs = Math.min(endAMs, endBMs);
      if (overlapStartMs >= overlapEndMs) continue;
      const overlapStart = overlapStartMs === startA ? a.acquiredAt : b.acquiredAt;
      const overlapEnd = overlapEndMs === Infinity ? null : (endAMs === overlapEndMs ? endA : endB);
      const message = `Reservations "${a.id}" (device "${a.deviceId}") and "${b.id}" (device "${b.deviceId}") overlap on "${a.path}" from ${overlapStart}${overlapEnd !== null ? ` to ${overlapEnd}` : ""}.`;
      reservationConflicts.push({
        path: a.path, reservationA: a.id, reservationB: b.id, deviceA: a.deviceId, deviceB: b.deviceId,
        overlapStart, overlapEnd, message,
      });
      blockers.push(`Reservation conflict: ${message}`);
    }
  }

  // Study edits.
  let initialFileRevisions: Record<string, string> = {};
  if (opts.initialFileRevisions !== undefined) {
    if (!isObject(opts.initialFileRevisions)) throw new Error("initialFileRevisions must be an object mapping paths to revision strings.");
    const entries = Object.entries(opts.initialFileRevisions);
    if (entries.length > 5000) throw new Error("initialFileRevisions is limited to 5000 entries.");
    for (const [key, value] of entries) {
      if (!key.trim() || key.length > 1000) throw new Error("initialFileRevisions contains an invalid path key.");
      if (typeof value !== "string" || !value.trim() || value.length > 200) throw new Error(`initialFileRevisions.${key} must be a non-empty revision string.`);
      initialFileRevisions[key] = value.trim();
    }
  }
  let parsedEdits: ParsedStudyEdit[] = [];
  if (opts.studyEdits !== undefined) {
    if (!Array.isArray(opts.studyEdits) || opts.studyEdits.length > 5000) throw new Error("studyEdits must be an array of up to 5000 entries.");
    const seenEditIds = new Set<string>();
    parsedEdits = opts.studyEdits.map((raw, index) => {
      const path = `studyEdits[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = nonEmpty(raw.id, `${path}.id`, 200);
      if (seenEditIds.has(id)) throw new Error(`Duplicate study edit id "${id}".`);
      seenEditIds.add(id);
      const device = requireDevice(raw.deviceId, `${path}.deviceId`);
      return {
        id, path: nonEmpty(raw.path, `${path}.path`, 1000), deviceId: device.id,
        baseRevision: nonEmpty(raw.baseRevision, `${path}.baseRevision`, 200),
        newRevision: nonEmpty(raw.newRevision, `${path}.newRevision`, 200),
        at: parseTimestamp(raw.at, `${path}.at`), inputIndex: index,
      };
    });
  }
  const currentRevisions = new Map<string, string>(Object.entries(initialFileRevisions));
  const lastAcceptedEdit = new Map<string, string>();
  const studyEdits: TeamStudyEditReport[] = [];
  const orderedEdits = [...parsedEdits].sort((a, b) => timeMs(a.at) - timeMs(b.at) || a.inputIndex - b.inputIndex);
  for (const edit of orderedEdits) {
    const device = deviceMap.get(edit.deviceId) as ParsedDevice;
    const role = memberOfDevice(device).role;
    const beforeRevision = currentRevisions.has(edit.path) ? currentRevisions.get(edit.path) as string : null;
    const policyIssues: string[] = [];
    if (role === "viewer") policyIssues.push(`Viewer device "${device.id}" cannot apply study edit "${edit.id}".`);
    if (revokedAtOrBefore(device, edit.at)) policyIssues.push(`Revoked device "${device.id}" applied study edit "${edit.id}" after revocation.`);
    const conflicts: TeamStudyEditConflict[] = [];
    for (const reservation of parsedReservations) {
      if (reservation.path !== edit.path || reservation.deviceId === edit.deviceId) continue;
      const activeAtEdit =
        timeMs(reservation.acquiredAt) <= timeMs(edit.at)
        && (reservation.releasedAt === null || timeMs(reservation.releasedAt) > timeMs(edit.at))
        && (reservation.expiresAt === null || timeMs(reservation.expiresAt) > timeMs(edit.at));
      if (!activeAtEdit) continue;
      conflicts.push({
        kind: "reservation",
        message: `Study edit "${edit.id}" on "${edit.path}" conflicts with active reservation "${reservation.id}" held by device "${reservation.deviceId}".`,
        conflictingEditId: null, currentRevision: beforeRevision, baseRevision: edit.baseRevision,
        reservationId: reservation.id, heldByDeviceId: reservation.deviceId,
      });
    }
    if (beforeRevision !== null && edit.baseRevision !== beforeRevision) {
      conflicts.push({
        kind: "revision",
        message: `Study edit "${edit.id}" on "${edit.path}" has stale base revision "${edit.baseRevision}" (current "${beforeRevision}"); resolve conflict before applying.`,
        conflictingEditId: lastAcceptedEdit.get(edit.path) ?? null,
        currentRevision: beforeRevision, baseRevision: edit.baseRevision,
        reservationId: null, heldByDeviceId: null,
      });
    }
    const issues = [...policyIssues, ...conflicts.map(conflict => conflict.message)];
    const accepted = policyIssues.length === 0 && conflicts.length === 0;
    const status: TeamStudyEditReport["status"] = policyIssues.length > 0 ? "rejected" : conflicts.length > 0 ? "conflict" : "applied-in-plan";
    if (accepted) {
      currentRevisions.set(edit.path, edit.newRevision);
      lastAcceptedEdit.set(edit.path, edit.id);
    }
    for (const issue of issues) blockers.push(`Study edit "${edit.id}": ${issue}`);
    studyEdits.push({
      id: edit.id, path: edit.path, deviceId: edit.deviceId, baseRevision: edit.baseRevision, newRevision: edit.newRevision, at: edit.at,
      currentRevisionBefore: beforeRevision, currentRevisionAfter: accepted ? edit.newRevision : beforeRevision,
      status, accepted, conflicts, issues,
    });
  }
  const finalFileRevisions: Record<string, string> = {};
  for (const key of Array.from(currentRevisions.keys()).sort((a, b) => a.localeCompare(b))) finalFileRevisions[key] = currentRevisions.get(key) as string;

  // Reviewed handoffs.
  let handoffs: TeamHandoffReport[] = [];
  if (opts.handoffs !== undefined) {
    if (!Array.isArray(opts.handoffs) || opts.handoffs.length > 500) throw new Error("handoffs must be an array of up to 500 entries.");
    const seenHandoffIds = new Set<string>();
    handoffs = opts.handoffs.map((raw, index) => {
      const path = `handoffs[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const id = nonEmpty(raw.id, `${path}.id`, 200);
      if (seenHandoffIds.has(id)) throw new Error(`Duplicate handoff id "${id}".`);
      seenHandoffIds.add(id);
      const fromThreadId = nonEmpty(raw.fromThreadId, `${path}.fromThreadId`, 300);
      const toThreadId = nonEmpty(raw.toThreadId, `${path}.toThreadId`, 300);
      const fromDevice = requireDevice(raw.fromDeviceId, `${path}.fromDeviceId`);
      if (!Array.isArray(raw.messageIds) || raw.messageIds.length < 1 || raw.messageIds.length > 200) throw new Error(`${path}.messageIds must be an array of 1 to 200 message ids.`);
      const seenSelected = new Set<string>();
      const messageIds = raw.messageIds.map((item, messageIndex) => {
        const messageId = nonEmpty(item, `${path}.messageIds[${messageIndex}]`, 200);
        if (seenSelected.has(messageId)) throw new Error(`${path}.messageIds selects message "${messageId}" more than once.`);
        seenSelected.add(messageId);
        return messageId;
      });
      const summary = nonEmpty(raw.summary, `${path}.summary`, 4000);
      const reviewed = boolean(raw.reviewed, `${path}.reviewed`);
      const reviewerDevice = raw.reviewerDeviceId === undefined || raw.reviewerDeviceId === null ? null : requireDevice(raw.reviewerDeviceId, `${path}.reviewerDeviceId`);
      const attributionInput = optionalString(raw.attribution, `${path}.attribution`, 500);
      const issues: string[] = [];
      const selectedMessages: TeamHandoffReport["selectedMessages"] = [];
      for (const messageId of messageIds) {
        const message = messageById.get(messageId);
        if (!message) {
          issues.push(`Handoff "${id}" selects unknown message "${messageId}".`);
          continue;
        }
        selectedMessages.push({
          id: message.id, threadId: message.threadId, seq: message.seq, authorDeviceId: message.authorDeviceId,
          revision: message.revision, sentAt: message.sentAt, bodyChars: message.body.length,
        });
        if (message.threadId !== fromThreadId) {
          issues.push(`Handoff "${id}" selects message "${message.id}" from thread "${message.threadId}", not source thread "${fromThreadId}".`);
        }
      }
      if (memberOfDevice(fromDevice).role === "viewer") issues.push(`Viewer device "${fromDevice.id}" cannot initiate handoff "${id}".`);
      if (fromDevice.revoked) issues.push(`Revoked device "${fromDevice.id}" cannot initiate handoff "${id}".`);
      if (!reviewed) issues.push(`Handoff "${id}" must be reviewed before transferring selected context from thread "${fromThreadId}" to "${toThreadId}".`);
      if (reviewed && reviewerDevice === null) issues.push(`Handoff "${id}" is marked reviewed but records no reviewer device.`);
      let reviewerRole: TeamRole | null = null;
      if (reviewerDevice !== null) {
        reviewerRole = memberOfDevice(reviewerDevice).role;
        if (reviewerDevice.revoked) issues.push(`Reviewer device "${reviewerDevice.id}" is revoked; review of handoff "${id}" is invalid.`);
        if (reviewerRole === "viewer") issues.push(`Viewer device "${reviewerDevice.id}" cannot review handoff "${id}".`);
      }
      const attribution = attributionInput ?? `${memberOfDevice(fromDevice).name} (${fromDevice.id})`;
      const allowed = issues.length === 0;
      const status: TeamHandoffReport["status"] = !reviewed ? "awaiting-review" : allowed ? "ready-to-transfer" : "refused";
      for (const issue of issues) blockers.push(`Handoff "${id}": ${issue}`);
      return {
        id, fromThreadId, toThreadId, fromDeviceId: fromDevice.id, messageIds, selectedMessages, summary,
        reviewed, reviewerDeviceId: reviewerDevice?.id ?? null, reviewerRole, attribution, allowed, status, issues,
      };
    });
  }

  const invitationCount = (status: TeamInvitationReport["status"]) => invitations.filter(invitation => invitation.status === status).length;
  const activeReservations = reservations.filter(reservation => reservation.activeAtAsOf).length;
  const summary = {
    projectId, asOf, members: members.length, devices: devices.length,
    revokedDevices: devices.filter(device => device.revoked).length,
    invitations: invitations.length,
    acceptedInvitations: invitationCount("accepted"),
    pendingInvitations: invitationCount("pending"),
    expiredInvitations: invitationCount("expired"),
    revokedInvitations: invitationCount("revoked"),
    messages: messages.length,
    validMessages: messages.filter(message => message.valid).length,
    invalidMessages: messages.filter(message => !message.valid).length,
    threads: threads.length,
    reconnects: reconnects.length,
    replaysComplete: reconnects.filter(report => report.status === "complete").length,
    replaysDuplicates: reconnects.filter(report => report.status === "duplicates-detected").length,
    replaysIncomplete: reconnects.filter(report => report.status === "incomplete").length,
    replaysBlockedRevoked: reconnects.filter(report => report.status === "blocked-revoked-device").length,
    reservations: reservations.length, activeReservations,
    reservationConflicts: reservationConflicts.length,
    studyEdits: studyEdits.length,
    acceptedEdits: studyEdits.filter(edit => edit.accepted).length,
    rejectedEdits: studyEdits.filter(edit => edit.status === "rejected").length,
    conflictedEdits: studyEdits.filter(edit => edit.status === "conflict").length,
    handoffs: handoffs.length,
    readyHandoffs: handoffs.filter(handoff => handoff.status === "ready-to-transfer").length,
    unreviewedHandoffs: handoffs.filter(handoff => handoff.status === "awaiting-review").length,
    activePresence: presence.filter(entry => entry.effectiveOnline).length,
    revokedDevicesOnline: presence.filter(entry => entry.online && !entry.effectiveOnline).length,
    blockerCount: blockers.length,
  };
  const status: TeamSessionReport["status"] = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Team session audit for project "${projectId}" as of ${asOf}: ${summary.members} member(s), ${summary.devices} device(s) (${summary.revokedDevices} revoked), ${summary.invitations} invitation(s) (${summary.acceptedInvitations} accepted, ${summary.pendingInvitations} pending, ${summary.expiredInvitations} expired, ${summary.revokedInvitations} revoked), ${summary.messages} message(s) across ${summary.threads} thread(s) (${summary.invalidMessages} invalid), ${summary.reconnects} reconnect replay(s) (${summary.replaysComplete} complete, ${summary.replaysDuplicates} duplicate, ${summary.replaysIncomplete} incomplete, ${summary.replaysBlockedRevoked} revoked-blocked), ${summary.reservations} reservation(s) (${summary.activeReservations} active, ${summary.reservationConflicts} conflict(s)), ${summary.studyEdits} study edit(s) (${summary.acceptedEdits} accepted, ${summary.rejectedEdits} rejected, ${summary.conflictedEdits} conflicted), ${summary.handoffs} handoff(s) (${summary.readyHandoffs} ready, ${summary.unreviewedHandoffs} awaiting review); presence online ${summary.activePresence}; status ${status}.`);
  findings.push(`Role permissions: owner [${ROLE_PERMISSIONS.owner.join(", ")}], maintainer [${ROLE_PERMISSIONS.maintainer.join(", ")}], member [${ROLE_PERMISSIONS.member.join(", ")}], viewer [none].`);
  for (const member of members) findings.push(`Member "${member.id}" (${member.name}): role ${member.role}, permissions [${ROLE_PERMISSIONS[member.role].join(", ") || "none"}].`);
  for (const device of deviceReports) {
    findings.push(`Device "${device.id}" belongs to member "${device.memberId}" (${device.memberName}, ${device.memberRole}): revoked=${device.revoked}, revokedAt=${device.revokedAt ?? "none"}, revokedBy=${device.revokedByDeviceId ?? "none"}, revokedByRole=${device.revokedByRole ?? "none"}, authority=${device.revocationAuthority ?? "n/a"}.${device.issues.length > 0 ? ` Issues: ${device.issues.join(" ")}` : ""}`);
  }
  for (const invitation of invitations) {
    findings.push(`Invitation "${invitation.id}" for "${invitation.invitee}" (role ${invitation.role}) from device "${invitation.invitedByDeviceId}" created ${invitation.createdAt}, expires ${invitation.expiresAt}: status ${invitation.status}, acceptedBy=${invitation.acceptedByDeviceId ?? "none"}${invitation.acceptedAt ? ` at ${invitation.acceptedAt}` : ""}, revokedAt=${invitation.revokedAt ?? "none"}, revokedBy=${invitation.revokedByDeviceId ?? "none"}.${invitation.issues.length > 0 ? ` Issues: ${invitation.issues.join(" ")}` : ""}`);
  }
  for (const entry of presence) {
    findings.push(`Presence for device "${entry.deviceId}" (member "${entry.memberId}"): online=${entry.online}, effectiveOnline=${entry.effectiveOnline}, lastSeenAt=${entry.lastSeenAt}, thread=${entry.threadId ?? "none"}, clearedForRevokedDevice=${entry.clearedForRevokedDevice}.${entry.issues.length > 0 ? ` Issues: ${entry.issues.join(" ")}` : ""}`);
  }
  for (const message of messages) {
    findings.push(`Message "${message.id}" (seq ${message.seq}, thread "${message.threadId}", parent ${message.parentId ?? "none"}, author device "${message.authorDeviceId}", revision "${message.revision}", sent ${message.sentAt}, ${message.bodyChars} character(s)): status ${message.status}.${message.issues.length > 0 ? ` Issues: ${message.issues.join(" ")}` : ""}`);
  }
  for (const thread of threads) {
    findings.push(`Thread "${thread.threadId}": ${thread.messageCount} message(s), ${thread.rootCount} root(s), ${thread.replyCount} reply/replies, revisions [${thread.revisions.join(", ")}], message ids [${thread.messageIds.join(", ")}].`);
  }
  for (const reconnect of reconnects) {
    findings.push(`Reconnect "${reconnect.id}" for device "${reconnect.deviceId}" from seq ${reconnect.resumeFromSeq}: expected [${reconnect.expectedMessageIds.join(", ")}], delivered ${reconnect.deliveredCount}, duplicates [${reconnect.duplicateMessageIds.join(", ")}], missing [${reconnect.missingMessageIds.join(", ")}], unexpected [${reconnect.unexpectedMessageIds.join(", ")}], outOfOrder=${reconnect.outOfOrder}, seqMismatches=${reconnect.seqMismatches.length}, blockedForRevokedDevice=${reconnect.blockedForRevokedDevice}, status ${reconnect.status}.${reconnect.issues.length > 0 ? ` Issues: ${reconnect.issues.join(" ")}` : ""}`);
  }
  for (const reservation of reservations) {
    findings.push(`Reservation "${reservation.id}" on "${reservation.path}" by device "${reservation.deviceId}" acquired ${reservation.acquiredAt}, released ${reservation.releasedAt ?? "none"}, expires ${reservation.expiresAt ?? "none"}, baseRevision=${reservation.baseRevision ?? "none"}: activeAtAsOf=${reservation.activeAtAsOf}, status ${reservation.status}.${reservation.issues.length > 0 ? ` Issues: ${reservation.issues.join(" ")}` : ""}`);
  }
  for (const conflict of reservationConflicts) findings.push(`Reservation conflict: ${conflict.message}`);
  for (const edit of studyEdits) {
    findings.push(`Study edit "${edit.id}" on "${edit.path}" by device "${edit.deviceId}" at ${edit.at}: base "${edit.baseRevision}" -> new "${edit.newRevision}", current before ${edit.currentRevisionBefore ?? "none"} after ${edit.currentRevisionAfter ?? "none"}, status ${edit.status}, accepted=${edit.accepted}, conflicts=${edit.conflicts.length}.${edit.issues.length > 0 ? ` Issues: ${edit.issues.join(" ")}` : ""}`);
    for (const conflict of edit.conflicts) findings.push(`Study edit conflict (${conflict.kind}) for "${edit.id}": ${conflict.message}`);
  }
  for (const handoff of handoffs) {
    findings.push(`Handoff "${handoff.id}" from thread "${handoff.fromThreadId}" to "${handoff.toThreadId}" initiated by device "${handoff.fromDeviceId}" selecting [${handoff.messageIds.join(", ")}], summary ${handoff.summary.length} character(s), reviewed=${handoff.reviewed}, reviewer=${handoff.reviewerDeviceId ?? "none"} (${handoff.reviewerRole ?? "none"}), attribution "${handoff.attribution}", allowed=${handoff.allowed}, status ${handoff.status}.${handoff.issues.length > 0 ? ` Issues: ${handoff.issues.join(" ")}` : ""}`);
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no server, network request, invitation, role change, revocation, presence update, message send, reconnect replay, reservation or release, study edit/merge or chat handoff/context transfer ran; state is checked only from supplied records (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, projectId, asOf, rolePermissions: ROLE_PERMISSIONS,
    members: members.map(member => ({ ...member, permissions: ROLE_PERMISSIONS[member.role] })),
    devices: deviceReports, invitations, presence, messages, threads, reconnects, reservations,
    reservationConflicts, studyEdits, finalFileRevisions, handoffs, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `projectId and asOf must be supplied; members (1-200, unique ids, roles owner>maintainer>member>viewer) and devices (1-500, unique ids referencing members) are required. Role permissions table: owner [invite-maintainer, invite-member-or-viewer, revoke-any, revoke-member-or-viewer, message, edit-study, reserve-file, handoff, review-handoff]; maintainer [invite-member-or-viewer, revoke-member-or-viewer, message, edit-study, reserve-file, handoff, review-handoff]; member [message, edit-study, reserve-file, handoff, review-handoff]; viewer []. Timestamps must parse as ISO-8601 and comparisons use Date.parse milliseconds. A device is revoked=true with optional revokedAt and revokedByDeviceId; revokedAt/revokedByDeviceId require revoked=true. Revocation authority: no revoker => unrecorded (no issue); revoker exists and (revoker revoked with revokedAt=null or target revokedAt >= revoker revokedAt) => unauthorized; otherwise owner may revoke any target role, maintainer may revoke only member/viewer targets, others cannot; issues block. Invitations require inviter owner for maintainer invitations and owner/maintainer for member/viewer; inviter revoked at createdAt is invalid; acceptedAt/acceptedByDeviceId and revokedAt/revokedByDeviceId are paired, expiresAt after createdAt; acceptance after expiry or at/after revocation is an issue; accepting device revoked at acceptedAt is an issue; accepting member role must equal invitation role; revocation by revoked-at-time device or by a role that cannot invite that role is an issue; status priority revoked (revokedAt set) > accepted (acceptedAt set) > expired (asOf >= expiresAt) > pending. Presence rows are unique per device; a revoked device reported online is an issue and effectiveOnline is false, while a revoked device with online=false is clearedForRevokedDevice with no issue; effectiveOnline=online && !revoked. Messages require unique ids and unique positive seq, valid thread/revision/sentAt/body up to 4000 chars; parent must exist, cannot be self, and must be in the same thread; viewer authors and devices revoked at or before sentAt are issues; threads group by threadId sorted with root/reply counts and unique revisions. Reconnects (unique ids default reconnect-N) replay messages with seq > resumeFromSeq in ascending seq: for a revoked device expected ids are [] and any delivered message is an issue with status blocked-revoked-device; otherwise missing expected ids, unexpected unknown ids, duplicate deliveries (same id more than once or already-seen seq <= resumeFromSeq), decreasing seq order and delivered-vs-message seq mismatches are issues; status incomplete when missing/unexpected/order/seq mismatch exist, else duplicates-detected when duplicates exist, else complete. Reservations require unique ids, path, device, acquiredAt < releasedAt/expiresAt; activeAtAsOf = acquiredAt <= asOf and no release/expiry <= asOf; status active, scheduled (acquired after asOf), released/expired, or released fallback; viewer reservation and revoked device acquiring at/after revocation or still holding an active reservation at asOf (with revokedAt <= asOf) are issues; pairwise intervals [acquiredAt, min(releasedAt, expiresAt)) on the same path by different devices overlap when both starts precede the other ends, producing overlapStart=max(starts), overlapEnd=min(ends) or null if open, and conflict blockers. Study edits sort by at then input order: viewer or device revoked at edit time reject the edit; reservation overlaps (another device with an interval containing edit.at) and stale baseRevision (current revision exists and differs from baseRevision, naming the last accepted edit) are conflicts; only accepted edits update the path revision to newRevision; initialFileRevisions seeds current revisions; finalFileRevisions reports sorted paths. Handoffs select 1-200 unique non-empty message ids from the source thread, carry a summary, reviewed flag, optional reviewer device and attribution; unknown or wrong-thread messages, viewer or revoked initiating device, missing reviewed flag/reviewer, revoked reviewer, or viewer reviewer are issues; attribution defaults to "<member name> (<from device id>)"; allowed only with no issues, status awaiting-review when not reviewed, else refused when issues, else ready-to-transfer. Blockers collect every device/invitation/presence/message/reconnect/reservation/conflict/study-edit/handoff issue; status verified only when blockers is empty else gaps. Nothing is sent, accepted, revoked, replayed, reserved, edited, merged, transferred or applied.`,
    assumptions: [
      "Project id, audit timestamp, members/roles, devices/revocation records, invitations, presence entries, threaded messages with revisions, reconnect deliveries, reservations, study edits, initial file revisions and handoff requests are explicit caller-supplied snapshots; the tool starts no server, opens no network or WebSocket, sends/replays no message, accepts/revokes no invitation or device, updates no presence, reserves no file, edits/merges no study and performs no chat handoff or context transfer.",
      "Timestamps are treated as ISO-8601 strings and ordered with Date.parse milliseconds; offset-bearing timestamps compare by instant while their original strings are echoed. The audit is evaluated at the single declared asOf instant; historical actions are judged against recorded revokedAt/acceptedAt/expiresAt/sentAt/edit times, and current-state checks (presence, replay refusal, active reservations, handoff initiator) use the device's revoked flag.",
      "Role permissions are a fixed table (owner, maintainer, member, viewer): only owner may invite or revoke maintainers or owners; owner/maintainer may invite/revoke member/viewer roles; members can message/edit/reserve/handoff/review; viewers are read-only and cannot post, edit, reserve, handoff or review. There is no role-history timeline, so role changes are not evaluated retroactively.",
      "Device revocation authority is checked only when revokedByDeviceId records a revoking device; an unrecorded revocation (revokedByDeviceId absent) is accepted as an out-of-band administrative fact and reported as authority unrecorded, not an error. A revoker itself revoked at/before the revocation time or lacking role permission makes the revocation unauthorized and blocks.",
      "Invitation acceptance checks the accepting device's member role against the invited role at audit time; no email delivery, token verification, invitation link, domain restriction or identity-provider proof is modeled. Expired pending invitations are reported as expired without being treated as violations; acceptance after expiry/revocation is a violation.",
      "Messages are declared records with monotonic unique seq; threading checks only parent existence, self-parenting and same-thread membership. Revision links are opaque non-empty identifiers; no diff/content validation, edit history lookup, body-content moderation or secret scrubbing is performed, and body text is represented only by character count in the report.",
      "Reconnect replay compares declared delivered message ids/seqs against messages with seq > resumeFromSeq; delivery ordering is checked for decreasing known seq, and duplicates include repeated ids and already-seen seq at/below resumeFromSeq. No transport deduplication, acknowledgement cursor persistence, presence ordering or offline queue simulation happens beyond these checks.",
      "Reservation overlaps are computed over declared time intervals on identical path strings (no path normalization or filesystem checks) for different devices only; same-device overlapping reservations are not flagged. Study edit processing is an in-memory sequential plan sorted by at/input order; rejected/conflicted edits do not advance the path revision, and only baseRevision equality is checked (no 3-way merge or content diff).",
      "Handoffs operate on supplied message ids and thread ids with metadata only (bodyChars, no message body copied); reviewed+reviewer+attribution are declarations checked for presence, revocation and non-viewer role. No partner/agent thread routing, context packing, attribution formatting beyond the default, or transfer execution occurs.",
    ],
    exclusions: [
      "No server, WebSocket/HTTP transport, authentication, OAuth/OIDC, TLS, email delivery, push notification, presence heartbeat, replay socket or database transaction is run or validated; duplicate/lost/revoked behavior is judged only from supplied records.",
      "No actual invitation creation/acceptance/revocation, role assignment, device revocation key rotation, session invalidation or lost-device recovery occurs; existing sessions are not kicked and encryption/key management is out of scope.",
      "No message send/edit/delete, threading repair, mention notification, revision resolution (commit lookup), body content inspection, retention/expiry deletion or data-loss prevention beyond the supplied records is performed.",
      "No file reservation acquisition/renewal/release, lock daemon, filesystem conflict detection or path canonicalization happens; overlap detection is interval arithmetic on declared strings and different-device reservations only.",
      "No study edit is applied, merged, rolled back or conflict-resolved; revision identifiers are opaque strings and no file content, three-way merge, CRDT or simultaneous-write guarantee is modeled.",
      "No handoff or context transfer between partner and agent threads is executed, no thread storage/redaction/retention policy is enforced, and the report produces no UI.",
    ],
  };
}

const roleSchema = { type: "string", enum: ["owner", "maintainer", "member", "viewer"] };

export function teamSessionsTool(): AppTool {
  return {
    name: "app__run_team_session_audit",
    description:
      "Read-only audit of authenticated team-session records. Checks project invitations and role permissions, device revocation authority, presence clearing for revoked devices, threaded messages linked to revisions, reconnect replay for missing/out-of-order/duplicate delivery and revoked devices, file reservation overlaps, conflict-aware study edits with stale base revisions and reviewed handoffs with attribution. Never sends, accepts, revokes, replays, reserves, edits, merges or transfers anything.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["projectId", "asOf", "members", "devices"],
      properties: {
        projectId: { type: "string", minLength: 1 },
        asOf: { type: "string", minLength: 1 },
        members: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "name", "role"],
            properties: { id: { type: "string", minLength: 1 }, name: { type: "string", minLength: 1 }, role: roleSchema },
          },
        },
        devices: {
          type: "array", minItems: 1, maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["id", "memberId"],
            properties: {
              id: { type: "string", minLength: 1 }, memberId: { type: "string", minLength: 1 },
              revoked: { type: "boolean" }, revokedAt: { type: ["string", "null"], minLength: 1 },
              revokedByDeviceId: { type: ["string", "null"], minLength: 1 },
            },
          },
        },
        invitations: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "invitedByDeviceId", "invitee", "role", "createdAt", "expiresAt"],
            properties: {
              id: { type: "string", minLength: 1 }, invitedByDeviceId: { type: "string", minLength: 1 },
              invitee: { type: "string", minLength: 1 }, role: { type: "string", enum: ["maintainer", "member", "viewer"] },
              createdAt: { type: "string", minLength: 1 }, expiresAt: { type: "string", minLength: 1 },
              acceptedByDeviceId: { type: ["string", "null"], minLength: 1 },
              acceptedAt: { type: ["string", "null"], minLength: 1 },
              revokedAt: { type: ["string", "null"], minLength: 1 },
              revokedByDeviceId: { type: ["string", "null"], minLength: 1 },
            },
          },
        },
        presence: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["deviceId", "online", "lastSeenAt"],
            properties: {
              deviceId: { type: "string", minLength: 1 }, online: { type: "boolean" },
              lastSeenAt: { type: "string", minLength: 1 }, threadId: { type: ["string", "null"], minLength: 1 },
            },
          },
        },
        messages: {
          type: "array", maxItems: 5000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "threadId", "authorDeviceId", "revision", "seq", "sentAt", "body"],
            properties: {
              id: { type: "string", minLength: 1 }, threadId: { type: "string", minLength: 1 },
              parentId: { type: ["string", "null"], minLength: 1 }, authorDeviceId: { type: "string", minLength: 1 },
              revision: { type: "string", minLength: 1 }, seq: { type: "integer", minimum: 1 },
              sentAt: { type: "string", minLength: 1 }, body: { type: "string", minLength: 1, maxLength: 4000 },
            },
          },
        },
        reconnects: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["deviceId", "resumeFromSeq", "delivered"],
            properties: {
              id: { type: "string", minLength: 1 }, deviceId: { type: "string", minLength: 1 },
              resumeFromSeq: { type: "integer", minimum: 0 },
              delivered: {
                type: "array", maxItems: 20000,
                items: {
                  type: "object", additionalProperties: false, required: ["messageId", "seq"],
                  properties: { messageId: { type: "string", minLength: 1 }, seq: { type: "integer", minimum: 1 } },
                },
              },
            },
          },
        },
        reservations: {
          type: "array", maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "path", "deviceId", "acquiredAt"],
            properties: {
              id: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 },
              deviceId: { type: "string", minLength: 1 }, acquiredAt: { type: "string", minLength: 1 },
              releasedAt: { type: ["string", "null"], minLength: 1 }, expiresAt: { type: ["string", "null"], minLength: 1 },
              baseRevision: { type: ["string", "null"], minLength: 1 },
            },
          },
        },
        studyEdits: {
          type: "array", maxItems: 5000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "path", "deviceId", "baseRevision", "newRevision", "at"],
            properties: {
              id: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 },
              deviceId: { type: "string", minLength: 1 }, baseRevision: { type: "string", minLength: 1 },
              newRevision: { type: "string", minLength: 1 }, at: { type: "string", minLength: 1 },
            },
          },
        },
        initialFileRevisions: { type: "object", additionalProperties: { type: "string", minLength: 1 } },
        handoffs: {
          type: "array", maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["id", "fromThreadId", "toThreadId", "fromDeviceId", "messageIds", "summary", "reviewed"],
            properties: {
              id: { type: "string", minLength: 1 }, fromThreadId: { type: "string", minLength: 1 },
              toThreadId: { type: "string", minLength: 1 }, fromDeviceId: { type: "string", minLength: 1 },
              messageIds: { type: "array", minItems: 1, maxItems: 200, items: { type: "string", minLength: 1 } },
              summary: { type: "string", minLength: 1, maxLength: 4000 }, reviewed: { type: "boolean" },
              reviewerDeviceId: { type: ["string", "null"], minLength: 1 },
              attribution: { type: ["string", "null"], minLength: 1 },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateTeamSessions(args as unknown as TeamSessionOptions),
  };
}
