import { describe, expect, it } from "vitest";
import {
  evaluateTeamSessions,
  teamSessionsTool,
  type TeamSessionOptions,
} from "../app/main/services/workflows/teamSessions";

const BODY_1 = "Earlier note.";
const BODY_2 = "Choose the shell formulation.";
const BODY_3 = "Agree; check the report.";
const BODY_4 = "Agent handoff context.";

function baseOptions(): TeamSessionOptions {
  return {
    projectId: "proj-1",
    asOf: "2026-12-19T12:00:00Z",
    members: [
      { id: "alice", name: "Alice", role: "owner" },
      { id: "bob", name: "Bob", role: "maintainer" },
      { id: "carol", name: "Carol", role: "member" },
      { id: "dave", name: "Dave", role: "viewer" },
    ],
    devices: [
      { id: "alice-laptop", memberId: "alice" },
      { id: "alice-old", memberId: "alice", revoked: true, revokedAt: "2026-12-18T10:00:00Z", revokedByDeviceId: "alice-laptop" },
      { id: "bob-ws", memberId: "bob" },
      { id: "carol-pc", memberId: "carol" },
      { id: "dave-web", memberId: "dave" },
    ],
    invitations: [
      {
        id: "inv-pending", invitedByDeviceId: "bob-ws", invitee: "new@example.com", role: "member",
        createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z",
      },
      {
        id: "inv-accepted", invitedByDeviceId: "alice-laptop", invitee: "carol@example.com", role: "member",
        createdAt: "2026-12-15T09:00:00Z", expiresAt: "2026-12-18T09:00:00Z",
        acceptedByDeviceId: "carol-pc", acceptedAt: "2026-12-16T09:00:00Z",
      },
      {
        id: "inv-expired", invitedByDeviceId: "bob-ws", invitee: "viewer@example.com", role: "viewer",
        createdAt: "2026-12-01T09:00:00Z", expiresAt: "2026-12-02T09:00:00Z",
      },
    ],
    presence: [
      { deviceId: "alice-laptop", online: true, lastSeenAt: "2026-12-19T12:00:00Z", threadId: "thread-design" },
      { deviceId: "alice-old", online: false, lastSeenAt: "2026-12-18T09:55:00Z" },
      { deviceId: "bob-ws", online: false, lastSeenAt: "2026-12-19T11:00:00Z" },
      { deviceId: "carol-pc", online: true, lastSeenAt: "2026-12-19T11:59:00Z", threadId: "thread-design" },
    ],
    messages: [
      { id: "msg-1", threadId: "thread-design", authorDeviceId: "alice-old", revision: "rev-0", seq: 1, sentAt: "2026-12-18T09:00:00Z", body: BODY_1 },
      { id: "msg-2", threadId: "thread-design", parentId: null, authorDeviceId: "alice-laptop", revision: "rev-a", seq: 2, sentAt: "2026-12-19T09:00:00Z", body: BODY_2 },
      { id: "msg-3", threadId: "thread-design", parentId: "msg-2", authorDeviceId: "carol-pc", revision: "rev-b", seq: 3, sentAt: "2026-12-19T09:05:00Z", body: BODY_3 },
      { id: "msg-4", threadId: "thread-agent", parentId: null, authorDeviceId: "alice-laptop", revision: "rev-b", seq: 4, sentAt: "2026-12-19T09:20:00Z", body: BODY_4 },
    ],
    reconnects: [
      {
        id: "rc-1", deviceId: "carol-pc", resumeFromSeq: 1,
        delivered: [{ messageId: "msg-2", seq: 2 }, { messageId: "msg-3", seq: 3 }, { messageId: "msg-4", seq: 4 }],
      },
      { id: "rc-2", deviceId: "alice-old", resumeFromSeq: 0, delivered: [] },
    ],
    reservations: [
      {
        id: "res-1", path: "studies/main/project.json", deviceId: "carol-pc", acquiredAt: "2026-12-19T11:00:00Z",
        expiresAt: "2026-12-19T13:00:00Z", baseRevision: "rev-b",
      },
      {
        id: "res-2", path: "studies/main/project.json", deviceId: "bob-ws", acquiredAt: "2026-12-19T13:00:00Z",
        expiresAt: "2026-12-19T14:00:00Z",
      },
    ],
    initialFileRevisions: { "docs/note.md": "rev-1" },
    studyEdits: [
      { id: "edit-1", path: "docs/note.md", deviceId: "carol-pc", baseRevision: "rev-1", newRevision: "rev-2", at: "2026-12-19T11:10:00Z" },
      { id: "edit-2", path: "docs/note.md", deviceId: "bob-ws", baseRevision: "rev-2", newRevision: "rev-3", at: "2026-12-19T11:20:00Z" },
    ],
    handoffs: [
      {
        id: "handoff-1", fromThreadId: "thread-design", toThreadId: "thread-agent", fromDeviceId: "alice-laptop",
        messageIds: ["msg-2", "msg-3"], summary: "Selected decisions for the agent.", reviewed: true, reviewerDeviceId: "bob-ws",
      },
    ],
  };
}

describe("authenticated team-session audit", () => {
  it("verifies invitations, roles, revocation authority, presence clearing, threaded messages, clean replay after reconnect, reservations, sequential study edits and reviewed handoff with attribution", () => {
    const report = evaluateTeamSessions(baseOptions());
    expect(report.version).toBe(1);
    expect(report.projectId).toBe("proj-1");
    expect(report.asOf).toBe("2026-12-19T12:00:00Z");
    expect(report.members).toEqual([
      { id: "alice", name: "Alice", role: "owner", permissions: ["invite-maintainer", "invite-member-or-viewer", "revoke-any", "revoke-member-or-viewer", "message", "edit-study", "reserve-file", "handoff", "review-handoff"] },
      { id: "bob", name: "Bob", role: "maintainer", permissions: ["invite-member-or-viewer", "revoke-member-or-viewer", "message", "edit-study", "reserve-file", "handoff", "review-handoff"] },
      { id: "carol", name: "Carol", role: "member", permissions: ["message", "edit-study", "reserve-file", "handoff", "review-handoff"] },
      { id: "dave", name: "Dave", role: "viewer", permissions: [] },
    ]);
    expect(report.devices).toHaveLength(5);
    expect(report.devices.find(device => device.id === "alice-old")).toEqual({
      id: "alice-old", memberId: "alice", memberName: "Alice", memberRole: "owner", revoked: true,
      revokedAt: "2026-12-18T10:00:00Z", revokedByDeviceId: "alice-laptop", revokedByRole: "owner",
      revocationAuthority: "owner", issues: [],
    });
    expect(report.devices.find(device => device.id === "alice-laptop")).toEqual({
      id: "alice-laptop", memberId: "alice", memberName: "Alice", memberRole: "owner", revoked: false,
      revokedAt: null, revokedByDeviceId: null, revokedByRole: null, revocationAuthority: null, issues: [],
    });
    expect(report.invitations).toEqual([
      {
        id: "inv-pending", invitedByDeviceId: "bob-ws", invitee: "new@example.com", role: "member",
        createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z",
        acceptedByDeviceId: null, acceptedAt: null, revokedAt: null, revokedByDeviceId: null, status: "pending", issues: [],
      },
      {
        id: "inv-accepted", invitedByDeviceId: "alice-laptop", invitee: "carol@example.com", role: "member",
        createdAt: "2026-12-15T09:00:00Z", expiresAt: "2026-12-18T09:00:00Z",
        acceptedByDeviceId: "carol-pc", acceptedAt: "2026-12-16T09:00:00Z", revokedAt: null, revokedByDeviceId: null, status: "accepted", issues: [],
      },
      {
        id: "inv-expired", invitedByDeviceId: "bob-ws", invitee: "viewer@example.com", role: "viewer",
        createdAt: "2026-12-01T09:00:00Z", expiresAt: "2026-12-02T09:00:00Z",
        acceptedByDeviceId: null, acceptedAt: null, revokedAt: null, revokedByDeviceId: null, status: "expired", issues: [],
      },
    ]);
    expect(report.presence).toEqual([
      { deviceId: "alice-laptop", memberId: "alice", online: true, lastSeenAt: "2026-12-19T12:00:00Z", threadId: "thread-design", effectiveOnline: true, clearedForRevokedDevice: false, issues: [] },
      { deviceId: "alice-old", memberId: "alice", online: false, lastSeenAt: "2026-12-18T09:55:00Z", threadId: null, effectiveOnline: false, clearedForRevokedDevice: true, issues: [] },
      { deviceId: "bob-ws", memberId: "bob", online: false, lastSeenAt: "2026-12-19T11:00:00Z", threadId: null, effectiveOnline: false, clearedForRevokedDevice: false, issues: [] },
      { deviceId: "carol-pc", memberId: "carol", online: true, lastSeenAt: "2026-12-19T11:59:00Z", threadId: "thread-design", effectiveOnline: true, clearedForRevokedDevice: false, issues: [] },
    ]);
    expect(report.messages).toEqual([
      { id: "msg-1", threadId: "thread-design", parentId: null, authorDeviceId: "alice-old", revision: "rev-0", seq: 1, sentAt: "2026-12-18T09:00:00Z", bodyChars: BODY_1.length, valid: true, status: "valid", issues: [] },
      { id: "msg-2", threadId: "thread-design", parentId: null, authorDeviceId: "alice-laptop", revision: "rev-a", seq: 2, sentAt: "2026-12-19T09:00:00Z", bodyChars: BODY_2.length, valid: true, status: "valid", issues: [] },
      { id: "msg-3", threadId: "thread-design", parentId: "msg-2", authorDeviceId: "carol-pc", revision: "rev-b", seq: 3, sentAt: "2026-12-19T09:05:00Z", bodyChars: BODY_3.length, valid: true, status: "valid", issues: [] },
      { id: "msg-4", threadId: "thread-agent", parentId: null, authorDeviceId: "alice-laptop", revision: "rev-b", seq: 4, sentAt: "2026-12-19T09:20:00Z", bodyChars: BODY_4.length, valid: true, status: "valid", issues: [] },
    ]);
    expect(report.threads).toEqual([
      { threadId: "thread-agent", messageCount: 1, rootCount: 1, replyCount: 0, revisions: ["rev-b"], messageIds: ["msg-4"] },
      { threadId: "thread-design", messageCount: 3, rootCount: 2, replyCount: 1, revisions: ["rev-0", "rev-a", "rev-b"], messageIds: ["msg-1", "msg-2", "msg-3"] },
    ]);
    expect(report.reconnects).toEqual([
      {
        id: "rc-1", deviceId: "carol-pc", resumeFromSeq: 1, expectedMessageIds: ["msg-2", "msg-3", "msg-4"], deliveredCount: 3,
        duplicateMessageIds: [], missingMessageIds: [], unexpectedMessageIds: [], outOfOrder: false, seqMismatches: [],
        blockedForRevokedDevice: false, status: "complete", issues: [],
      },
      {
        id: "rc-2", deviceId: "alice-old", resumeFromSeq: 0, expectedMessageIds: [], deliveredCount: 0,
        duplicateMessageIds: [], missingMessageIds: [], unexpectedMessageIds: [], outOfOrder: false, seqMismatches: [],
        blockedForRevokedDevice: true, status: "blocked-revoked-device", issues: [],
      },
    ]);
    expect(report.reservations).toEqual([
      {
        id: "res-1", path: "studies/main/project.json", deviceId: "carol-pc", acquiredAt: "2026-12-19T11:00:00Z",
        releasedAt: null, expiresAt: "2026-12-19T13:00:00Z", baseRevision: "rev-b", activeAtAsOf: true, status: "active", issues: [],
      },
      {
        id: "res-2", path: "studies/main/project.json", deviceId: "bob-ws", acquiredAt: "2026-12-19T13:00:00Z",
        releasedAt: null, expiresAt: "2026-12-19T14:00:00Z", baseRevision: null, activeAtAsOf: false, status: "scheduled", issues: [],
      },
    ]);
    expect(report.reservationConflicts).toEqual([]);
    expect(report.studyEdits).toEqual([
      {
        id: "edit-1", path: "docs/note.md", deviceId: "carol-pc", baseRevision: "rev-1", newRevision: "rev-2", at: "2026-12-19T11:10:00Z",
        currentRevisionBefore: "rev-1", currentRevisionAfter: "rev-2", status: "applied-in-plan", accepted: true, conflicts: [], issues: [],
      },
      {
        id: "edit-2", path: "docs/note.md", deviceId: "bob-ws", baseRevision: "rev-2", newRevision: "rev-3", at: "2026-12-19T11:20:00Z",
        currentRevisionBefore: "rev-2", currentRevisionAfter: "rev-3", status: "applied-in-plan", accepted: true, conflicts: [], issues: [],
      },
    ]);
    expect(report.finalFileRevisions).toEqual({ "docs/note.md": "rev-3" });
    expect(report.handoffs).toEqual([
      {
        id: "handoff-1", fromThreadId: "thread-design", toThreadId: "thread-agent", fromDeviceId: "alice-laptop",
        messageIds: ["msg-2", "msg-3"],
        selectedMessages: [
          { id: "msg-2", threadId: "thread-design", seq: 2, authorDeviceId: "alice-laptop", revision: "rev-a", sentAt: "2026-12-19T09:00:00Z", bodyChars: BODY_2.length },
          { id: "msg-3", threadId: "thread-design", seq: 3, authorDeviceId: "carol-pc", revision: "rev-b", sentAt: "2026-12-19T09:05:00Z", bodyChars: BODY_3.length },
        ],
        summary: "Selected decisions for the agent.", reviewed: true, reviewerDeviceId: "bob-ws", reviewerRole: "maintainer",
        attribution: "Alice (alice-laptop)", allowed: true, status: "ready-to-transfer", issues: [],
      },
    ]);
    expect(report.summary).toEqual({
      projectId: "proj-1", asOf: "2026-12-19T12:00:00Z", members: 4, devices: 5, revokedDevices: 1,
      invitations: 3, acceptedInvitations: 1, pendingInvitations: 1, expiredInvitations: 1, revokedInvitations: 0,
      messages: 4, validMessages: 4, invalidMessages: 0, threads: 2,
      reconnects: 2, replaysComplete: 1, replaysDuplicates: 0, replaysIncomplete: 0, replaysBlockedRevoked: 1,
      reservations: 2, activeReservations: 1, reservationConflicts: 0,
      studyEdits: 2, acceptedEdits: 2, rejectedEdits: 0, conflictedEdits: 0,
      handoffs: 1, readyHandoffs: 1, unreviewedHandoffs: 0,
      activePresence: 2, revokedDevicesOnline: 0, blockerCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('Team session audit for project "proj-1" as of 2026-12-19T12:00:00Z: 4 member(s), 5 device(s) (1 revoked), 3 invitation(s) (1 accepted, 1 pending, 1 expired, 0 revoked), 4 message(s) across 2 thread(s) (0 invalid), 2 reconnect replay(s) (1 complete, 0 duplicate, 0 incomplete, 1 revoked-blocked), 2 reservation(s) (1 active, 0 conflict(s)), 2 study edit(s) (2 accepted, 0 rejected, 0 conflicted), 1 handoff(s) (1 ready, 0 awaiting review); presence online 2; status verified.');
    expect(report.findings).toContain('Role permissions: owner [invite-maintainer, invite-member-or-viewer, revoke-any, revoke-member-or-viewer, message, edit-study, reserve-file, handoff, review-handoff], maintainer [invite-member-or-viewer, revoke-member-or-viewer, message, edit-study, reserve-file, handoff, review-handoff], member [message, edit-study, reserve-file, handoff, review-handoff], viewer [none].');
    expect(report.findings).toContain('Member "alice" (Alice): role owner, permissions [invite-maintainer, invite-member-or-viewer, revoke-any, revoke-member-or-viewer, message, edit-study, reserve-file, handoff, review-handoff].');
    expect(report.findings).toContain('Device "alice-old" belongs to member "alice" (Alice, owner): revoked=true, revokedAt=2026-12-18T10:00:00Z, revokedBy=alice-laptop, revokedByRole=owner, authority=owner.');
    expect(report.findings).toContain('Invitation "inv-accepted" for "carol@example.com" (role member) from device "alice-laptop" created 2026-12-15T09:00:00Z, expires 2026-12-18T09:00:00Z: status accepted, acceptedBy=carol-pc at 2026-12-16T09:00:00Z, revokedAt=none, revokedBy=none.');
    expect(report.findings).toContain('Presence for device "alice-old" (member "alice"): online=false, effectiveOnline=false, lastSeenAt=2026-12-18T09:55:00Z, thread=none, clearedForRevokedDevice=true.');
    expect(report.findings).toContain('Message "msg-3" (seq 3, thread "thread-design", parent msg-2, author device "carol-pc", revision "rev-b", sent 2026-12-19T09:05:00Z, ' + BODY_3.length + ' character(s)): status valid.');
    expect(report.findings).toContain('Thread "thread-design": 3 message(s), 2 root(s), 1 reply/replies, revisions [rev-0, rev-a, rev-b], message ids [msg-1, msg-2, msg-3].');
    expect(report.findings).toContain('Reconnect "rc-1" for device "carol-pc" from seq 1: expected [msg-2, msg-3, msg-4], delivered 3, duplicates [], missing [], unexpected [], outOfOrder=false, seqMismatches=0, blockedForRevokedDevice=false, status complete.');
    expect(report.findings).toContain('Reservation "res-1" on "studies/main/project.json" by device "carol-pc" acquired 2026-12-19T11:00:00Z, released none, expires 2026-12-19T13:00:00Z, baseRevision=rev-b: activeAtAsOf=true, status active.');
    expect(report.findings).toContain('Study edit "edit-1" on "docs/note.md" by device "carol-pc" at 2026-12-19T11:10:00Z: base "rev-1" -> new "rev-2", current before rev-1 after rev-2, status applied-in-plan, accepted=true, conflicts=0.');
    expect(report.findings).toContain('Handoff "handoff-1" from thread "thread-design" to "thread-agent" initiated by device "alice-laptop" selecting [msg-2, msg-3], summary 33 character(s), reviewed=true, reviewer=bob-ws (maintainer), attribution "Alice (alice-laptop)", allowed=true, status ready-to-transfer.');
    expect(report.findings).toContain("Read-only audit: no server, network request, invitation, role change, revocation, presence update, message send, reconnect replay, reservation or release, study edit/merge or chat handoff/context transfer ran; state is checked only from supplied records (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/projectId and asOf must be supplied/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied snapshots/);
    expect(report.exclusions.join(" ")).toMatch(/No server, WebSocket/);
  });

  it("flags unauthorized revocations and invitations, revoked-device presence/messages/reservations/replay, duplicate delivery, reservation overlap, stale/reservation-conflicting/rejected study edits and unreviewed or invalid handoffs", () => {
    const options: TeamSessionOptions = {
      projectId: "proj-1",
      asOf: "2026-12-19T12:00:00Z",
      members: [
        { id: "alice", name: "Alice", role: "owner" },
        { id: "bob", name: "Bob", role: "maintainer" },
        { id: "carol", name: "Carol", role: "member" },
        { id: "dave", name: "Dave", role: "viewer" },
      ],
      devices: [
        { id: "alice-laptop", memberId: "alice" },
        { id: "bob-ws", memberId: "bob" },
        { id: "old-bob", memberId: "bob", revoked: true, revokedAt: "2026-12-19T08:00:00Z", revokedByDeviceId: "alice-laptop" },
        { id: "carol-pc", memberId: "carol" },
        { id: "dave-web", memberId: "dave" },
        { id: "rogue-1", memberId: "carol", revoked: true, revokedAt: "2026-12-18T12:00:00Z", revokedByDeviceId: "carol-pc" },
        { id: "rogue-2", memberId: "bob", revoked: true, revokedAt: "2026-12-18T12:00:00Z", revokedByDeviceId: "rogue-1" },
      ],
      invitations: [
        { id: "inv-bad-role", invitedByDeviceId: "bob-ws", invitee: "x@example.com", role: "maintainer", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z" },
        { id: "inv-revoked", invitedByDeviceId: "bob-ws", invitee: "x@example.com", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z", revokedAt: "2026-12-18T10:00:00Z", revokedByDeviceId: "dave-web" },
        { id: "inv-late", invitedByDeviceId: "alice-laptop", invitee: "x@example.com", role: "member", createdAt: "2026-12-10T00:00:00Z", expiresAt: "2026-12-12T00:00:00Z", acceptedByDeviceId: "carol-pc", acceptedAt: "2026-12-13T00:00:00Z" },
        { id: "inv-revoked-accept", invitedByDeviceId: "alice-laptop", invitee: "x@example.com", role: "member", createdAt: "2026-12-17T00:00:00Z", expiresAt: "2026-12-25T00:00:00Z", acceptedByDeviceId: "rogue-1", acceptedAt: "2026-12-18T13:00:00Z" },
        { id: "inv-role-mismatch", invitedByDeviceId: "alice-laptop", invitee: "x@example.com", role: "viewer", createdAt: "2026-12-17T00:00:00Z", expiresAt: "2026-12-25T00:00:00Z", acceptedByDeviceId: "carol-pc", acceptedAt: "2026-12-17T10:00:00Z" },
      ],
      presence: [
        { deviceId: "alice-laptop", online: true, lastSeenAt: "2026-12-19T12:00:00Z" },
        { deviceId: "bob-ws", online: true, lastSeenAt: "2026-12-19T11:59:00Z" },
        { deviceId: "dave-web", online: true, lastSeenAt: "2026-12-19T11:58:00Z" },
        { deviceId: "rogue-1", online: true, lastSeenAt: "2026-12-19T11:57:00Z" },
        { deviceId: "old-bob", online: false, lastSeenAt: "2026-12-19T07:55:00Z" },
      ],
      messages: [
        { id: "msg-1", threadId: "t1", authorDeviceId: "alice-laptop", revision: "r1", seq: 1, sentAt: "2026-12-19T09:00:00Z", body: "ok" },
        { id: "msg-2", threadId: "t1", parentId: "msg-missing", authorDeviceId: "carol-pc", revision: "r1", seq: 2, sentAt: "2026-12-19T09:01:00Z", body: "reply" },
        { id: "msg-3", threadId: "t2", parentId: "msg-1", authorDeviceId: "alice-laptop", revision: "r1", seq: 3, sentAt: "2026-12-19T09:02:00Z", body: "cross thread" },
        { id: "msg-4", threadId: "t1", parentId: "msg-4", authorDeviceId: "bob-ws", revision: "r1", seq: 4, sentAt: "2026-12-19T09:03:00Z", body: "self parent" },
        { id: "msg-5", threadId: "t1", authorDeviceId: "dave-web", revision: "r1", seq: 5, sentAt: "2026-12-19T09:04:00Z", body: "viewer post" },
        { id: "msg-6", threadId: "t1", authorDeviceId: "rogue-1", revision: "r1", seq: 6, sentAt: "2026-12-19T09:05:00Z", body: "revoked post" },
        { id: "msg-7", threadId: "t1", authorDeviceId: "old-bob", revision: "r0", seq: 7, sentAt: "2026-12-19T07:00:00Z", body: "historical post" },
      ],
      reconnects: [
        {
          id: "rc-dup", deviceId: "carol-pc", resumeFromSeq: 4,
          delivered: [{ messageId: "msg-5", seq: 5 }, { messageId: "msg-5", seq: 5 }, { messageId: "msg-6", seq: 6 }, { messageId: "msg-7", seq: 7 }],
        },
        {
          id: "rc-incomplete", deviceId: "bob-ws", resumeFromSeq: 1,
          delivered: [{ messageId: "msg-4", seq: 4 }, { messageId: "msg-2", seq: 99 }, { messageId: "msg-ghost", seq: 5 }],
        },
        { id: "rc-revoked", deviceId: "rogue-1", resumeFromSeq: 0, delivered: [{ messageId: "msg-1", seq: 1 }] },
      ],
      reservations: [
        { id: "res-1", path: "file.txt", deviceId: "carol-pc", acquiredAt: "2026-12-19T10:00:00Z", releasedAt: "2026-12-19T12:00:00Z" },
        { id: "res-2", path: "file.txt", deviceId: "bob-ws", acquiredAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z" },
        { id: "res-3", path: "other.txt", deviceId: "dave-web", acquiredAt: "2026-12-19T11:00:00Z" },
        { id: "res-4", path: "third.txt", deviceId: "rogue-1", acquiredAt: "2026-12-18T12:30:00Z" },
        { id: "res-5", path: "fourth.txt", deviceId: "rogue-2", acquiredAt: "2026-12-18T11:00:00Z" },
        { id: "res-6", path: "fifth.txt", deviceId: "carol-pc", acquiredAt: "2026-12-19T10:00:00Z", expiresAt: "2026-12-19T11:00:00Z" },
      ],
      initialFileRevisions: { "study.json": "r1" },
      studyEdits: [
        { id: "edit-1", path: "study.json", deviceId: "carol-pc", baseRevision: "r1", newRevision: "r2", at: "2026-12-19T10:30:00Z" },
        { id: "edit-2", path: "study.json", deviceId: "bob-ws", baseRevision: "r1", newRevision: "r3", at: "2026-12-19T10:40:00Z" },
        { id: "edit-3", path: "other.txt", deviceId: "dave-web", baseRevision: "x", newRevision: "y", at: "2026-12-19T11:30:00Z" },
        { id: "edit-4", path: "file.txt", deviceId: "carol-pc", baseRevision: "r", newRevision: "s", at: "2026-12-19T11:30:00Z" },
        { id: "edit-5", path: "study.json", deviceId: "rogue-1", baseRevision: "r2", newRevision: "r4", at: "2026-12-19T10:50:00Z" },
      ],
      handoffs: [
        { id: "h-1", fromThreadId: "t1", toThreadId: "agent", fromDeviceId: "alice-laptop", messageIds: ["msg-1", "missing"], summary: "s", reviewed: false },
        { id: "h-2", fromThreadId: "t1", toThreadId: "agent", fromDeviceId: "alice-laptop", messageIds: ["msg-1"], summary: "s", reviewed: true, reviewerDeviceId: "rogue-1" },
        { id: "h-3", fromThreadId: "t1", toThreadId: "agent", fromDeviceId: "dave-web", messageIds: ["msg-1"], summary: "s", reviewed: true, reviewerDeviceId: "carol-pc" },
        { id: "h-4", fromThreadId: "t1", toThreadId: "agent", fromDeviceId: "carol-pc", messageIds: ["msg-3"], summary: "s", reviewed: true, reviewerDeviceId: "alice-laptop" },
        { id: "h-5", fromThreadId: "t1", toThreadId: "agent", fromDeviceId: "rogue-1", messageIds: ["msg-1"], summary: "s", reviewed: true, reviewerDeviceId: "bob-ws" },
        { id: "h-6", fromThreadId: "t1", toThreadId: "agent", fromDeviceId: "alice-laptop", messageIds: ["msg-1"], summary: "s", reviewed: true },
        { id: "h-7", fromThreadId: "t1", toThreadId: "agent", fromDeviceId: "alice-laptop", messageIds: ["msg-1"], summary: "s", reviewed: true, reviewerDeviceId: "dave-web", attribution: "Alice via review" },
      ],
    };
    const report = evaluateTeamSessions(options);
    expect(report.status).toBe("gaps");
    expect(report.blockers).toHaveLength(report.summary.blockerCount);
    const byDevice = (id: string) => report.devices.find(device => device.id === id)!;
    expect(byDevice("rogue-1")).toMatchObject({
      revocationAuthority: "unauthorized", revokedByRole: "member",
      issues: ['Device "rogue-1" (member role member) cannot be revoked by member device "carol-pc".'],
    });
    expect(byDevice("rogue-2")).toMatchObject({
      revocationAuthority: "unauthorized", revokedByRole: "member",
      issues: ['Device "rogue-2" was revoked by already-revoked device "rogue-1".'],
    });
    expect(byDevice("old-bob")).toMatchObject({ revocationAuthority: "owner", revokedByRole: "owner", issues: [] });
    expect(report.blockers).toContain('Device "rogue-1": Device "rogue-1" (member role member) cannot be revoked by member device "carol-pc".');
    expect(report.blockers).toContain('Device "rogue-2": Device "rogue-2" was revoked by already-revoked device "rogue-1".');
    const inv = (id: string) => report.invitations.find(item => item.id === id)!;
    expect(inv("inv-bad-role")).toMatchObject({ status: "pending", issues: ['Device "bob-ws" (maintainer) cannot invite role maintainer.'] });
    expect(inv("inv-revoked")).toMatchObject({ status: "revoked", issues: ['Invitation "inv-revoked" cannot be revoked by viewer device "dave-web".'] });
    expect(inv("inv-late")).toMatchObject({ status: "accepted", issues: ['Invitation "inv-late" was accepted after it expired at 2026-12-12T00:00:00Z.'] });
    expect(inv("inv-revoked-accept")).toMatchObject({ status: "accepted", issues: ['Invitation "inv-revoked-accept" was accepted by revoked device "rogue-1".'] });
    expect(inv("inv-role-mismatch")).toMatchObject({ status: "accepted", issues: ['Invitation "inv-role-mismatch" role viewer does not match accepting member "carol" role member.'] });
    expect(report.blockers).toContain('Invitation "inv-bad-role": Device "bob-ws" (maintainer) cannot invite role maintainer.');
    expect(report.presence.find(entry => entry.deviceId === "rogue-1")).toMatchObject({
      online: true, effectiveOnline: false, clearedForRevokedDevice: false,
      issues: ['Revoked device "rogue-1" is still reported online; clear its presence.'],
    });
    expect(report.presence.find(entry => entry.deviceId === "old-bob")).toMatchObject({ clearedForRevokedDevice: true, effectiveOnline: false, issues: [] });
    expect(report.summary.revokedDevicesOnline).toBe(1);
    const message = (id: string) => report.messages.find(item => item.id === id)!;
    expect(message("msg-1")).toMatchObject({ valid: true, status: "valid", issues: [] });
    expect(message("msg-2")).toMatchObject({ valid: false, issues: ['Message "msg-2" replies to unknown parent "msg-missing".'] });
    expect(message("msg-3")).toMatchObject({ valid: false, issues: ['Message "msg-3" replies to parent "msg-1" in thread "t1", not thread "t2".'] });
    expect(message("msg-4")).toMatchObject({ valid: false, issues: ['Message "msg-4" cannot reply to itself.'] });
    expect(message("msg-5")).toMatchObject({ valid: false, issues: ['Viewer device "dave-web" cannot post message "msg-5".'] });
    expect(message("msg-6")).toMatchObject({ valid: false, issues: ['Revoked device "rogue-1" posted message "msg-6" after revocation.'] });
    expect(message("msg-7")).toMatchObject({ valid: true, status: "valid", issues: [] });
    expect(report.summary).toMatchObject({ messages: 7, validMessages: 2, invalidMessages: 5, threads: 2 });
    expect(report.blockers).toContain('Message "msg-5": Viewer device "dave-web" cannot post message "msg-5".');
    const rc = (id: string) => report.reconnects.find(item => item.id === id)!;
    expect(rc("rc-dup")).toEqual({
      id: "rc-dup", deviceId: "carol-pc", resumeFromSeq: 4, expectedMessageIds: ["msg-5", "msg-6", "msg-7"], deliveredCount: 4,
      duplicateMessageIds: ["msg-5"], missingMessageIds: [], unexpectedMessageIds: [], outOfOrder: false, seqMismatches: [],
      blockedForRevokedDevice: false, status: "duplicates-detected",
      issues: ['Reconnect for device "carol-pc" received duplicate message(s): msg-5.'],
    });
    expect(rc("rc-incomplete")).toEqual({
      id: "rc-incomplete", deviceId: "bob-ws", resumeFromSeq: 1, expectedMessageIds: ["msg-2", "msg-3", "msg-4", "msg-5", "msg-6", "msg-7"], deliveredCount: 3,
      duplicateMessageIds: [], missingMessageIds: ["msg-3", "msg-5", "msg-6", "msg-7"], unexpectedMessageIds: ["msg-ghost"],
      outOfOrder: true, seqMismatches: [{ messageId: "msg-2", deliveredSeq: 99, expectedSeq: 2 }],
      blockedForRevokedDevice: false, status: "incomplete",
      issues: [
        'Reconnect for device "bob-ws" did not replay expected message(s): msg-3, msg-5, msg-6, msg-7.',
        'Reconnect for device "bob-ws" received unexpected message(s): msg-ghost.',
        'Reconnect for device "bob-ws" delivered messages out of order.',
        'Reconnect for device "bob-ws" delivered message "msg-2" with seq 99, expected seq 2.',
      ],
    });
    expect(rc("rc-revoked")).toEqual({
      id: "rc-revoked", deviceId: "rogue-1", resumeFromSeq: 0, expectedMessageIds: [], deliveredCount: 1,
      duplicateMessageIds: [], missingMessageIds: [], unexpectedMessageIds: [], outOfOrder: false, seqMismatches: [],
      blockedForRevokedDevice: true, status: "blocked-revoked-device",
      issues: ['Revoked device "rogue-1" received replayed messages after revocation; replay must be refused.'],
    });
    expect(report.summary).toMatchObject({ reconnects: 3, replaysComplete: 0, replaysDuplicates: 1, replaysIncomplete: 1, replaysBlockedRevoked: 1 });
    expect(report.blockers).toContain('Reconnect "rc-dup": Reconnect for device "carol-pc" received duplicate message(s): msg-5.');
    expect(report.blockers).toContain('Reconnect "rc-revoked": Revoked device "rogue-1" received replayed messages after revocation; replay must be refused.');
    const res = (id: string) => report.reservations.find(item => item.id === id)!;
    expect(res("res-1")).toMatchObject({ activeAtAsOf: false, status: "released", issues: [] });
    expect(res("res-2")).toMatchObject({ activeAtAsOf: true, status: "active", issues: [] });
    expect(res("res-3")).toMatchObject({ status: "active", issues: ['Viewer device "dave-web" cannot reserve file "other.txt".'] });
    expect(res("res-4")).toMatchObject({ status: "active", issues: ['Revoked device "rogue-1" acquired reservation "res-4" on "third.txt" at or after revocation.'] });
    expect(res("res-5")).toMatchObject({ status: "active", issues: ['Revoked device "rogue-2" still holds active reservation "res-5" on "fourth.txt"; release it.'] });
    expect(res("res-6")).toMatchObject({ activeAtAsOf: false, status: "expired", issues: [] });
    expect(report.reservationConflicts).toEqual([
      {
        path: "file.txt", reservationA: "res-1", reservationB: "res-2", deviceA: "carol-pc", deviceB: "bob-ws",
        overlapStart: "2026-12-19T11:00:00Z", overlapEnd: "2026-12-19T12:00:00Z",
        message: 'Reservations "res-1" (device "carol-pc") and "res-2" (device "bob-ws") overlap on "file.txt" from 2026-12-19T11:00:00Z to 2026-12-19T12:00:00Z.',
      },
    ]);
    expect(report.summary).toMatchObject({ reservations: 6, activeReservations: 4, reservationConflicts: 1 });
    expect(report.blockers).toContain('Reservation conflict: Reservations "res-1" (device "carol-pc") and "res-2" (device "bob-ws") overlap on "file.txt" from 2026-12-19T11:00:00Z to 2026-12-19T12:00:00Z.');
    expect(report.studyEdits.map(edit => edit.id)).toEqual(["edit-1", "edit-2", "edit-5", "edit-3", "edit-4"]);
    const edit = (id: string) => report.studyEdits.find(item => item.id === id)!;
    expect(edit("edit-1")).toMatchObject({ status: "applied-in-plan", accepted: true, currentRevisionBefore: "r1", currentRevisionAfter: "r2", conflicts: [], issues: [] });
    expect(edit("edit-2")).toEqual({
      id: "edit-2", path: "study.json", deviceId: "bob-ws", baseRevision: "r1", newRevision: "r3", at: "2026-12-19T10:40:00Z",
      currentRevisionBefore: "r2", currentRevisionAfter: "r2", status: "conflict", accepted: false,
      conflicts: [{
        kind: "revision", message: 'Study edit "edit-2" on "study.json" has stale base revision "r1" (current "r2"); resolve conflict before applying.',
        conflictingEditId: "edit-1", currentRevision: "r2", baseRevision: "r1", reservationId: null, heldByDeviceId: null,
      }],
      issues: ['Study edit "edit-2" on "study.json" has stale base revision "r1" (current "r2"); resolve conflict before applying.'],
    });
    expect(edit("edit-5")).toMatchObject({
      status: "rejected", accepted: false, currentRevisionBefore: "r2", currentRevisionAfter: "r2", conflicts: [],
      issues: ['Revoked device "rogue-1" applied study edit "edit-5" after revocation.'],
    });
    expect(edit("edit-3")).toMatchObject({
      status: "rejected", accepted: false, currentRevisionBefore: null, currentRevisionAfter: null, conflicts: [],
      issues: ['Viewer device "dave-web" cannot apply study edit "edit-3".'],
    });
    expect(edit("edit-4")).toEqual({
      id: "edit-4", path: "file.txt", deviceId: "carol-pc", baseRevision: "r", newRevision: "s", at: "2026-12-19T11:30:00Z",
      currentRevisionBefore: null, currentRevisionAfter: null, status: "conflict", accepted: false,
      conflicts: [{
        kind: "reservation", message: 'Study edit "edit-4" on "file.txt" conflicts with active reservation "res-2" held by device "bob-ws".',
        conflictingEditId: null, currentRevision: null, baseRevision: "r", reservationId: "res-2", heldByDeviceId: "bob-ws",
      }],
      issues: ['Study edit "edit-4" on "file.txt" conflicts with active reservation "res-2" held by device "bob-ws".'],
    });
    expect(report.finalFileRevisions).toEqual({ "study.json": "r2" });
    expect(report.summary).toMatchObject({ studyEdits: 5, acceptedEdits: 1, rejectedEdits: 2, conflictedEdits: 2 });
    const handoff = (id: string) => report.handoffs.find(item => item.id === id)!;
    expect(handoff("h-1")).toMatchObject({
      status: "awaiting-review", allowed: false, reviewed: false, reviewerDeviceId: null,
      attribution: "Alice (alice-laptop)",
      issues: [
        'Handoff "h-1" selects unknown message "missing".',
        'Handoff "h-1" must be reviewed before transferring selected context from thread "t1" to "agent".',
      ],
    });
    expect(handoff("h-1").selectedMessages).toEqual([
      { id: "msg-1", threadId: "t1", seq: 1, authorDeviceId: "alice-laptop", revision: "r1", sentAt: "2026-12-19T09:00:00Z", bodyChars: 2 },
    ]);
    expect(handoff("h-2")).toMatchObject({
      status: "refused", allowed: false, reviewerRole: "member",
      issues: ['Reviewer device "rogue-1" is revoked; review of handoff "h-2" is invalid.'],
    });
    expect(handoff("h-3")).toMatchObject({
      status: "refused", allowed: false, reviewerRole: "member",
      issues: ['Viewer device "dave-web" cannot initiate handoff "h-3".'],
    });
    expect(handoff("h-4")).toMatchObject({
      status: "refused", allowed: false,
      issues: ['Handoff "h-4" selects message "msg-3" from thread "t2", not source thread "t1".'],
    });
    expect(handoff("h-5")).toMatchObject({
      status: "refused", allowed: false,
      issues: ['Revoked device "rogue-1" cannot initiate handoff "h-5".'],
    });
    expect(handoff("h-6")).toMatchObject({
      status: "refused", allowed: false,
      issues: ['Handoff "h-6" is marked reviewed but records no reviewer device.'],
    });
    expect(handoff("h-7")).toMatchObject({
      status: "refused", allowed: false, reviewerRole: "viewer", attribution: "Alice via review",
      issues: ['Viewer device "dave-web" cannot review handoff "h-7".'],
    });
    expect(report.summary).toMatchObject({ handoffs: 7, readyHandoffs: 0, unreviewedHandoffs: 1 });
    expect(report.blockers).toContain('Handoff "h-1": Handoff "h-1" selects unknown message "missing".');
    expect(report.findings).toContain('Study edit conflict (revision) for "edit-2": Study edit "edit-2" on "study.json" has stale base revision "r1" (current "r2"); resolve conflict before applying.');
    expect(report.findings).toContain('Reservation conflict: Reservations "res-1" (device "carol-pc") and "res-2" (device "bob-ws") overlap on "file.txt" from 2026-12-19T11:00:00Z to 2026-12-19T12:00:00Z.');
    expect(report.findings).toContain('Blocker: ' + report.blockers[0]);
  });

  it("supports omitted optional arrays with minimal members/devices and validates arguments, members, devices, invitations, presence, messages, reconnects, reservations, study edits, handoffs and the read-class tool", async () => {
    const minimal: TeamSessionOptions = {
      projectId: "p", asOf: "2026-12-19T12:00:00Z",
      members: [{ id: "m", name: "M", role: "owner" }], devices: [{ id: "d", memberId: "m" }],
    };
    const minimalReport = evaluateTeamSessions(minimal);
    expect(minimalReport.status).toBe("verified");
    expect(minimalReport.summary).toMatchObject({
      members: 1, devices: 1, invitations: 0, messages: 0, threads: 0, reconnects: 0,
      reservations: 0, studyEdits: 0, handoffs: 0, blockerCount: 0,
    });
    expect(minimalReport.findings).toContain("Team session audit for project \"p\" as of 2026-12-19T12:00:00Z: 1 member(s), 1 device(s) (0 revoked), 0 invitation(s) (0 accepted, 0 pending, 0 expired, 0 revoked), 0 message(s) across 0 thread(s) (0 invalid), 0 reconnect replay(s) (0 complete, 0 duplicate, 0 incomplete, 0 revoked-blocked), 0 reservation(s) (0 active, 0 conflict(s)), 0 study edit(s) (0 accepted, 0 rejected, 0 conflicted), 0 handoff(s) (0 ready, 0 awaiting review); presence online 0; status verified.");

    const valid = (): TeamSessionOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateTeamSessions({ ...valid(), ...patch } as never);
    const withMember = (member: unknown): (() => unknown) => () => evaluateTeamSessions({ ...valid(), members: [member] } as never);
    const withDevice = (device: unknown): (() => unknown) => () => evaluateTeamSessions({ ...valid(), devices: [device] } as never);
    const withInvitation = (entry: unknown): (() => unknown) => () => evaluateTeamSessions({ ...valid(), invitations: [entry] } as never);
    const withPresence = (entry: unknown): (() => unknown) => () => evaluateTeamSessions({ ...valid(), presence: [entry] } as never);
    const withMessage = (entry: unknown): (() => unknown) => () => evaluateTeamSessions({ ...valid(), messages: [entry] } as never);
    const withReconnect = (entry: unknown): (() => unknown) => () => evaluateTeamSessions({ ...valid(), reconnects: [entry] } as never);
    const withReservation = (entry: unknown): (() => unknown) => () => evaluateTeamSessions({ ...valid(), reservations: [entry] } as never);
    const withEdit = (entry: unknown): (() => unknown) => () => evaluateTeamSessions({ ...valid(), studyEdits: [entry] } as never);
    const withHandoff = (entry: unknown): (() => unknown) => () => evaluateTeamSessions({ ...valid(), handoffs: [entry] } as never);

    expect(() => evaluateTeamSessions(null as never)).toThrow(/must be an object/);
    expect(withOpt({ projectId: "" })).toThrow(/projectId/);
    expect(withOpt({ asOf: "not-a-date" })).toThrow(/asOf must be an ISO-8601 timestamp/);
    expect(withOpt({ members: "x" })).toThrow(/members must be an array of 1 to 200/);
    expect(withOpt({ members: [] })).toThrow(/members must be an array of 1 to 200/);
    expect(withOpt({ members: Array(201).fill({ id: "a", name: "A", role: "owner" }) })).toThrow(/members must be an array of 1 to 200/);
    expect(withMember(null)).toThrow(/members\[0\] must be an object/);
    expect(withMember({ id: "", name: "A", role: "owner" })).toThrow(/members\[0\]\.id/);
    expect(withMember({ id: "a", name: "", role: "owner" })).toThrow(/members\[0\]\.name/);
    expect(withMember({ id: "a", name: "A", role: "admin" })).toThrow(/role must be owner, maintainer, member or viewer/);
    expect(() => evaluateTeamSessions({ ...valid(), members: [valid().members[0], valid().members[0]] })).toThrow(/Duplicate member id "alice"/);
    expect(withOpt({ devices: "x" })).toThrow(/devices must be an array of 1 to 500/);
    expect(withOpt({ devices: [] })).toThrow(/devices must be an array of 1 to 500/);
    expect(withDevice(null)).toThrow(/devices\[0\] must be an object/);
    expect(withDevice({ id: "", memberId: "alice" })).toThrow(/devices\[0\]\.id/);
    expect(() => evaluateTeamSessions({ ...valid(), devices: [valid().devices[0], valid().devices[0]] })).toThrow(/Duplicate device id "alice-laptop"/);
    expect(withDevice({ id: "x", memberId: "nope" })).toThrow(/references unknown member "nope"/);
    expect(withDevice({ id: "x", memberId: "alice", revoked: "yes" })).toThrow(/revoked must be a boolean/);
    expect(withDevice({ id: "x", memberId: "alice", revokedAt: "2026-12-18T10:00:00Z" })).toThrow(/revokedAt requires revoked=true/);
    expect(withDevice({ id: "x", memberId: "alice", revokedAt: "bad", revoked: true })).toThrow(/revokedAt must be an ISO-8601 timestamp/);
    expect(withDevice({ id: "x", memberId: "alice", revokedByDeviceId: "alice-laptop" })).toThrow(/revokedByDeviceId requires revoked=true/);
    expect(withDevice({ id: "x", memberId: "alice", revoked: true, revokedByDeviceId: "nope" })).toThrow(/references unknown device "nope"/);
    expect(withOpt({ invitations: "x" })).toThrow(/invitations must be an array of up to 200/);
    expect(withInvitation(null)).toThrow(/invitations\[0\] must be an object/);
    expect(withInvitation({ id: "", invitedByDeviceId: "alice-laptop", invitee: "e", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z" })).toThrow(/invitations\[0\]\.id/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "nope", invitee: "e", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z" })).toThrow(/references unknown device "nope"/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "alice-laptop", invitee: "", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z" })).toThrow(/invitee/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "alice-laptop", invitee: "e", role: "owner", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z" })).toThrow(/role must be maintainer, member or viewer/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "alice-laptop", invitee: "e", role: "member", createdAt: "bad", expiresAt: "2026-12-25T09:00:00Z" })).toThrow(/createdAt must be an ISO-8601 timestamp/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "alice-laptop", invitee: "e", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "bad" })).toThrow(/expiresAt must be an ISO-8601 timestamp/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "alice-laptop", invitee: "e", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-18T09:00:00Z" })).toThrow(/expiresAt must be after createdAt/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "alice-laptop", invitee: "e", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z", acceptedAt: "2026-12-19T09:00:00Z" })).toThrow(/acceptedAt and acceptedByDeviceId must be supplied together/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "alice-laptop", invitee: "e", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z", acceptedByDeviceId: "nope", acceptedAt: "2026-12-19T09:00:00Z" })).toThrow(/references unknown device "nope"/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "alice-laptop", invitee: "e", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z", revokedAt: "2026-12-19T09:00:00Z" })).toThrow(/revokedAt and revokedByDeviceId must be supplied together/);
    expect(withInvitation({ id: "i", invitedByDeviceId: "alice-laptop", invitee: "e", role: "member", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-25T09:00:00Z", revokedByDeviceId: "alice-laptop", revokedAt: "bad" })).toThrow(/revokedAt must be an ISO-8601 timestamp/);
    expect(withOpt({ presence: "x" })).toThrow(/presence must be an array of up to 500/);
    expect(withPresence(null)).toThrow(/presence\[0\] must be an object/);
    expect(withPresence({ deviceId: "nope", online: true, lastSeenAt: "2026-12-19T12:00:00Z" })).toThrow(/references unknown device "nope"/);
    expect(withPresence({ deviceId: "alice-laptop", online: "yes", lastSeenAt: "2026-12-19T12:00:00Z" })).toThrow(/online must be a boolean/);
    expect(withPresence({ deviceId: "alice-laptop", online: true, lastSeenAt: "bad" })).toThrow(/lastSeenAt must be an ISO-8601 timestamp/);
    expect(withPresence({ deviceId: "alice-laptop", online: true, lastSeenAt: "2026-12-19T12:00:00Z", threadId: "" })).toThrow(/threadId/);
    expect(() => evaluateTeamSessions({ ...valid(), presence: [{ deviceId: "alice-laptop", online: true, lastSeenAt: "2026-12-19T12:00:00Z" }, { deviceId: "alice-laptop", online: false, lastSeenAt: "2026-12-19T12:00:00Z" }] })).toThrow(/Duplicate presence entry for device "alice-laptop"/);
    expect(withOpt({ messages: "x" })).toThrow(/messages must be an array of up to 5000/);
    expect(withMessage(null)).toThrow(/messages\[0\] must be an object/);
    const baseMsg = { id: "m1", threadId: "t", authorDeviceId: "alice-laptop", revision: "r", seq: 1, sentAt: "2026-12-19T09:00:00Z", body: "b" };
    expect(withMessage({ ...baseMsg, id: "" })).toThrow(/messages\[0\]\.id/);
    expect(withMessage({ ...baseMsg, seq: 0 })).toThrow(/seq must be a positive integer/);
    expect(withMessage({ ...baseMsg, authorDeviceId: "nope" })).toThrow(/references unknown device "nope"/);
    expect(withMessage({ ...baseMsg, threadId: "" })).toThrow(/messages\[0\]\.threadId/);
    expect(withMessage({ ...baseMsg, revision: "" })).toThrow(/messages\[0\]\.revision/);
    expect(withMessage({ ...baseMsg, sentAt: "bad" })).toThrow(/sentAt must be an ISO-8601 timestamp/);
    expect(withMessage({ ...baseMsg, body: "" })).toThrow(/messages\[0\]\.body/);
    expect(withMessage({ ...baseMsg, body: "x".repeat(4001) })).toThrow(/up to 4000 characters/);
    expect(withMessage({ ...baseMsg, parentId: "" })).toThrow(/parentId/);
    expect(() => evaluateTeamSessions({ ...valid(), messages: [baseMsg, { ...baseMsg, threadId: "t2" }] })).toThrow(/Duplicate message id "m1"/);
    expect(() => evaluateTeamSessions({ ...valid(), messages: [baseMsg, { ...baseMsg, id: "m2" }] })).toThrow(/Duplicate message sequence 1/);
    expect(withOpt({ reconnects: "x" })).toThrow(/reconnects must be an array of up to 200/);
    expect(withReconnect(null)).toThrow(/reconnects\[0\] must be an object/);
    const baseReconnect = { id: "rc", deviceId: "carol-pc", resumeFromSeq: 0, delivered: [] };
    expect(withReconnect({ ...baseReconnect, id: "" })).toThrow(/reconnects\[0\]\.id/);
    expect(withReconnect({ ...baseReconnect, deviceId: "nope" })).toThrow(/references unknown device "nope"/);
    expect(withReconnect({ ...baseReconnect, resumeFromSeq: -1 })).toThrow(/resumeFromSeq must be a non-negative integer/);
    expect(withReconnect({ ...baseReconnect, delivered: "x" })).toThrow(/delivered must be an array of up to 20000/);
    expect(withReconnect({ ...baseReconnect, delivered: [null] })).toThrow(/delivered\[0\] must be an object/);
    expect(withReconnect({ ...baseReconnect, delivered: [{ messageId: "", seq: 1 }] })).toThrow(/delivered\[0\]\.messageId/);
    expect(withReconnect({ ...baseReconnect, delivered: [{ messageId: "m", seq: 0 }] })).toThrow(/delivered\[0\]\.seq must be a positive integer/);
    expect(withOpt({ reservations: "x" })).toThrow(/reservations must be an array of up to 2000/);
    expect(withReservation(null)).toThrow(/reservations\[0\] must be an object/);
    const baseRes = { id: "r1", path: "f", deviceId: "carol-pc", acquiredAt: "2026-12-19T10:00:00Z" };
    expect(withReservation({ ...baseRes, id: "" })).toThrow(/reservations\[0\]\.id/);
    expect(withReservation({ ...baseRes, path: "" })).toThrow(/reservations\[0\]\.path/);
    expect(withReservation({ ...baseRes, deviceId: "nope" })).toThrow(/references unknown device "nope"/);
    expect(withReservation({ ...baseRes, acquiredAt: "bad" })).toThrow(/acquiredAt must be an ISO-8601 timestamp/);
    expect(withReservation({ ...baseRes, releasedAt: "bad" })).toThrow(/releasedAt must be an ISO-8601 timestamp/);
    expect(withReservation({ ...baseRes, releasedAt: "2026-12-19T10:00:00Z" })).toThrow(/releasedAt must be after acquiredAt/);
    expect(withReservation({ ...baseRes, expiresAt: "2026-12-19T09:00:00Z" })).toThrow(/expiresAt must be after acquiredAt/);
    expect(withReservation({ ...baseRes, baseRevision: "" })).toThrow(/baseRevision/);
    expect(() => evaluateTeamSessions({ ...valid(), reservations: [baseRes, { ...baseRes, deviceId: "bob-ws" }] })).toThrow(/Duplicate reservation id "r1"/);
    expect(withOpt({ initialFileRevisions: [] })).toThrow(/initialFileRevisions must be an object/);
    expect(withOpt({ initialFileRevisions: { "": "r1" } })).toThrow(/invalid path key/);
    expect(withOpt({ initialFileRevisions: { "a": 1 } })).toThrow(/must be a non-empty revision string/);
    expect(withOpt({ studyEdits: "x" })).toThrow(/studyEdits must be an array of up to 5000/);
    expect(withEdit(null)).toThrow(/studyEdits\[0\] must be an object/);
    const baseEdit = { id: "e1", path: "f", deviceId: "carol-pc", baseRevision: "r1", newRevision: "r2", at: "2026-12-19T10:00:00Z" };
    expect(withEdit({ ...baseEdit, id: "" })).toThrow(/studyEdits\[0\]\.id/);
    expect(withEdit({ ...baseEdit, path: "" })).toThrow(/studyEdits\[0\]\.path/);
    expect(withEdit({ ...baseEdit, deviceId: "nope" })).toThrow(/references unknown device "nope"/);
    expect(withEdit({ ...baseEdit, baseRevision: "" })).toThrow(/studyEdits\[0\]\.baseRevision/);
    expect(withEdit({ ...baseEdit, newRevision: "" })).toThrow(/studyEdits\[0\]\.newRevision/);
    expect(withEdit({ ...baseEdit, at: "bad" })).toThrow(/studyEdits\[0\]\.at must be an ISO-8601 timestamp/);
    expect(() => evaluateTeamSessions({ ...valid(), studyEdits: [baseEdit, baseEdit] })).toThrow(/Duplicate study edit id "e1"/);
    expect(withOpt({ handoffs: "x" })).toThrow(/handoffs must be an array of up to 500/);
    expect(withHandoff(null)).toThrow(/handoffs\[0\] must be an object/);
    const baseHandoff = { id: "h", fromThreadId: "t1", toThreadId: "t2", fromDeviceId: "alice-laptop", messageIds: ["msg-1"], summary: "s", reviewed: true };
    expect(withHandoff({ ...baseHandoff, id: "" })).toThrow(/handoffs\[0\]\.id/);
    expect(withHandoff({ ...baseHandoff, fromThreadId: "" })).toThrow(/handoffs\[0\]\.fromThreadId/);
    expect(withHandoff({ ...baseHandoff, toThreadId: "" })).toThrow(/handoffs\[0\]\.toThreadId/);
    expect(withHandoff({ ...baseHandoff, fromDeviceId: "nope" })).toThrow(/references unknown device "nope"/);
    expect(withHandoff({ ...baseHandoff, messageIds: "x" })).toThrow(/messageIds must be an array of 1 to 200/);
    expect(withHandoff({ ...baseHandoff, messageIds: [] })).toThrow(/messageIds must be an array of 1 to 200/);
    expect(withHandoff({ ...baseHandoff, messageIds: Array(201).fill("msg-1") })).toThrow(/messageIds must be an array of 1 to 200/);
    expect(withHandoff({ ...baseHandoff, messageIds: [""] })).toThrow(/messageIds\[0\]/);
    expect(withHandoff({ ...baseHandoff, messageIds: ["msg-1", "msg-1"] })).toThrow(/selects message "msg-1" more than once/);
    expect(withHandoff({ ...baseHandoff, summary: "" })).toThrow(/summary/);
    expect(withHandoff({ ...baseHandoff, summary: "x".repeat(4001) })).toThrow(/up to 4000 characters/);
    expect(withHandoff({ ...baseHandoff, reviewed: "yes" })).toThrow(/reviewed must be a boolean/);
    expect(withHandoff({ ...baseHandoff, reviewerDeviceId: "nope" })).toThrow(/references unknown device "nope"/);
    expect(withHandoff({ ...baseHandoff, attribution: "" })).toThrow(/attribution/);
    expect(() => evaluateTeamSessions({ ...valid(), handoffs: [baseHandoff, baseHandoff] })).toThrow(/Duplicate handoff id "h"/);

    const tool = teamSessionsTool();
    expect(tool.name).toBe("app__run_team_session_audit");
    expect(tool.description).toMatch(/Never sends, accepts, revokes, replays, reserves, edits, merges or transfers anything/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { members: number } };
    expect(output.status).toBe("verified");
    expect(output.summary.members).toBe(4);
  });
});
