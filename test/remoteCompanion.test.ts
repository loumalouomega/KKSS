import { describe, expect, it } from "vitest";
import {
  evaluateRemoteCompanion,
  remoteCompanionTool,
  type RemoteCompanionOptions,
} from "../app/main/services/workflows/remoteCompanion";

const AS_OF = "2026-12-19T12:00:00Z";

function baseOptions(): RemoteCompanionOptions {
  return {
    gateway: { url: "https://gateway.lab.example", selfHosted: true, tlsEnabled: true },
    asOf: AS_OF,
    pairingTokens: [
      { id: "tok-1", projectId: "proj-a", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-18T10:00:00Z", usedByDeviceId: "phone-a" },
      { id: "tok-lost", projectId: "proj-a", createdAt: "2026-12-17T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-17T10:00:00Z", usedByDeviceId: "phone-lost" },
      { id: "tok-b", projectId: "proj-b", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-18T11:00:00Z", usedByDeviceId: "tablet-b" },
      { id: "tok-expired", projectId: "proj-a", createdAt: "2026-12-17T09:00:00Z", expiresAt: "2026-12-18T09:00:00Z" },
    ],
    devices: [
      {
        id: "phone-a", name: "Alice Phone", platform: "ios", pairedAt: "2026-12-18T10:00:00Z", projectId: "proj-a", pairingTokenId: "tok-1",
        credential: {
          id: "cred-a", issuedAt: "2026-12-18T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z",
          scopes: ["read-progress", "pause", "cancel", "approve"], projectIds: ["proj-a"],
        },
      },
      {
        id: "phone-lost", name: "Lost Phone", platform: "android", pairedAt: "2026-12-17T10:00:00Z", projectId: "proj-a", pairingTokenId: "tok-lost",
        credential: {
          id: "cred-lost", issuedAt: "2026-12-17T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z",
          scopes: ["read-progress", "cancel"], projectIds: ["proj-a"],
          revokedAt: "2026-12-19T08:00:00Z", revocationReason: "lost device",
        },
      },
      {
        id: "tablet-b", name: "Bob Tablet", platform: "android", pairedAt: "2026-12-18T11:00:00Z", projectId: "proj-b", pairingTokenId: "tok-b",
        credential: {
          id: "cred-b", issuedAt: "2026-12-18T11:00:00Z", expiresAt: "2026-12-25T11:00:00Z",
          scopes: ["read-progress"], projectIds: ["proj-b"],
        },
      },
    ],
    pendingDecisions: [
      {
        id: "dec-open", projectId: "proj-a", targetId: "run-1", title: "Approve write", createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
        desktopGate: { mode: "askOnWrite", toolClass: "write" },
      },
      {
        id: "dec-approve", projectId: "proj-a", targetId: "run-approve", title: "Approve queue change", createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
        desktopGate: { mode: "askAlways", toolClass: "write" },
      },
      {
        id: "dec-auto", projectId: "proj-a", targetId: "run-2", title: "Read report", createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T12:30:00Z",
        desktopGate: { mode: "askOnWrite", toolClass: "read" },
      },
      {
        id: "dec-desktop", projectId: "proj-a", targetId: "run-3", createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
        desktopGate: { mode: "askOnWrite", toolClass: "write" },
        resolution: { decision: "approved", resolvedAt: "2026-12-19T11:10:00Z", channel: "desktop" },
      },
      {
        id: "dec-expired", projectId: "proj-a", targetId: "run-4", createdAt: "2026-12-19T09:00:00Z", expiresAt: "2026-12-19T10:00:00Z",
        desktopGate: { mode: "askAlways", toolClass: "read" },
      },
    ],
    progress: [
      { id: "prog-a-solver", projectId: "proj-a", kind: "solver", label: "Structural solve", state: "running", updatedAt: "2026-12-19T11:55:00Z" },
      { id: "prog-a-agent", projectId: "proj-a", kind: "agent", label: "Agent review", state: "paused", updatedAt: "2026-12-19T11:56:00Z" },
      { id: "prog-b-solver", projectId: "proj-b", kind: "solver", label: "Other project solve", state: "running", updatedAt: "2026-12-19T11:54:00Z" },
    ],
    readRequests: [
      { id: "read-1", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:58:00Z", progressId: "prog-a-solver" },
      { id: "read-2", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:58:10Z" },
    ],
    actions: [
      { id: "act-pause", nonce: "nonce-pause", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:59:00Z", kind: "pause", targetId: "run-1" },
      { id: "act-cancel", nonce: "nonce-cancel", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:59:30Z", kind: "cancel", targetId: "run-2" },
      {
        id: "act-approve", nonce: "nonce-approve", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T12:00:00Z",
        kind: "approval", targetId: "run-approve", decision: "approve", approvalId: "dec-approve",
      },
    ],
  };
}

describe("remote session companion planner", () => {
  it("plans secure TLS pairing, expiring scoped credentials, read-only progress visibility, notifications, desktop-aligned approval resolution with acting device and hash-chained audit records", () => {
    const report = evaluateRemoteCompanion(baseOptions());
    expect(report.version).toBe(1);
    expect(report.asOf).toBe(AS_OF);
    expect(report.gateway).toEqual({ url: "https://gateway.lab.example", selfHosted: true, tlsEnabled: true, secure: true, issues: [] });
    expect(report.pairingTokens).toEqual([
      { id: "tok-1", projectId: "proj-a", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-18T10:00:00Z", usedByDeviceId: "phone-a", usedByDeviceIds: ["phone-a"], state: "used", issues: [] },
      { id: "tok-lost", projectId: "proj-a", createdAt: "2026-12-17T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-17T10:00:00Z", usedByDeviceId: "phone-lost", usedByDeviceIds: ["phone-lost"], state: "used", issues: [] },
      { id: "tok-b", projectId: "proj-b", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-18T11:00:00Z", usedByDeviceId: "tablet-b", usedByDeviceIds: ["tablet-b"], state: "used", issues: [] },
      { id: "tok-expired", projectId: "proj-a", createdAt: "2026-12-17T09:00:00Z", expiresAt: "2026-12-18T09:00:00Z", usedAt: null, usedByDeviceId: null, usedByDeviceIds: [], state: "expired", issues: [] },
    ]);
    expect(report.devices).toEqual([
      {
        id: "phone-a", name: "Alice Phone", platform: "ios", projectId: "proj-a", pairedAt: "2026-12-18T10:00:00Z", pairingTokenId: "tok-1",
        notifyOnReconnect: true, notifyOnPendingDecision: true,
        credential: {
          id: "cred-a", issuedAt: "2026-12-18T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z",
          scopes: ["read-progress", "pause", "cancel", "approve"], projectIds: ["proj-a"],
          revokedAt: null, revocationReason: null, stateAtAsOf: "active", activeAtAsOf: true, remainingSecondsAtAsOf: 511200,
        },
      },
      {
        id: "phone-lost", name: "Lost Phone", platform: "android", projectId: "proj-a", pairedAt: "2026-12-17T10:00:00Z", pairingTokenId: "tok-lost",
        notifyOnReconnect: true, notifyOnPendingDecision: true,
        credential: {
          id: "cred-lost", issuedAt: "2026-12-17T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z",
          scopes: ["read-progress", "cancel"], projectIds: ["proj-a"],
          revokedAt: "2026-12-19T08:00:00Z", revocationReason: "lost device",
          stateAtAsOf: "revoked", activeAtAsOf: false, remainingSecondsAtAsOf: null,
        },
      },
      {
        id: "tablet-b", name: "Bob Tablet", platform: "android", projectId: "proj-b", pairedAt: "2026-12-18T11:00:00Z", pairingTokenId: "tok-b",
        notifyOnReconnect: true, notifyOnPendingDecision: true,
        credential: {
          id: "cred-b", issuedAt: "2026-12-18T11:00:00Z", expiresAt: "2026-12-25T11:00:00Z",
          scopes: ["read-progress"], projectIds: ["proj-b"],
          revokedAt: null, revocationReason: null, stateAtAsOf: "active", activeAtAsOf: true, remainingSecondsAtAsOf: 514800,
        },
      },
    ]);
    expect(report.pendingDecisions).toEqual([
      {
        id: "dec-open", projectId: "proj-a", targetId: "run-1", title: "Approve write",
        createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
        desktopGate: { mode: "askOnWrite", toolClass: "write", alreadyAllowed: false },
        desktopRule: { requiresUserDecision: true, reason: "desktop approval mode askOnWrite prompts for write/unknown-class tools." },
        status: "pending", resolution: null,
      },
      {
        id: "dec-approve", projectId: "proj-a", targetId: "run-approve", title: "Approve queue change",
        createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
        desktopGate: { mode: "askAlways", toolClass: "write", alreadyAllowed: false },
        desktopRule: { requiresUserDecision: true, reason: "desktop approval mode askAlways prompts for every tool call." },
        status: "approved",
        resolution: { decision: "approved", resolvedAt: "2026-12-19T12:00:00Z", channel: "remote", deviceId: "phone-a" },
      },
      {
        id: "dec-auto", projectId: "proj-a", targetId: "run-2", title: "Read report",
        createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T12:30:00Z",
        desktopGate: { mode: "askOnWrite", toolClass: "read", alreadyAllowed: false },
        desktopRule: { requiresUserDecision: false, reason: "desktop approval mode askOnWrite auto-allows read-class tools." },
        status: "pending", resolution: null,
      },
      {
        id: "dec-desktop", projectId: "proj-a", targetId: "run-3", title: null,
        createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
        desktopGate: { mode: "askOnWrite", toolClass: "write", alreadyAllowed: false },
        desktopRule: { requiresUserDecision: true, reason: "desktop approval mode askOnWrite prompts for write/unknown-class tools." },
        status: "approved",
        resolution: { decision: "approved", resolvedAt: "2026-12-19T11:10:00Z", channel: "desktop", deviceId: null },
      },
      {
        id: "dec-expired", projectId: "proj-a", targetId: "run-4", title: null,
        createdAt: "2026-12-19T09:00:00Z", expiresAt: "2026-12-19T10:00:00Z",
        desktopGate: { mode: "askAlways", toolClass: "read", alreadyAllowed: false },
        desktopRule: { requiresUserDecision: true, reason: "desktop approval mode askAlways prompts for every tool call." },
        status: "expired", resolution: null,
      },
    ]);
    expect(report.progress).toEqual([
      { id: "prog-a-solver", projectId: "proj-a", kind: "solver", label: "Structural solve", state: "running", updatedAt: "2026-12-19T11:55:00Z", visibleToDeviceIds: ["phone-a"] },
      { id: "prog-a-agent", projectId: "proj-a", kind: "agent", label: "Agent review", state: "paused", updatedAt: "2026-12-19T11:56:00Z", visibleToDeviceIds: ["phone-a"] },
      { id: "prog-b-solver", projectId: "proj-b", kind: "solver", label: "Other project solve", state: "running", updatedAt: "2026-12-19T11:54:00Z", visibleToDeviceIds: ["tablet-b"] },
    ]);
    expect(report.readRequests).toEqual([
      {
        id: "read-1", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:58:00Z", progressId: "prog-a-solver",
        requiredScope: "read-progress", outcome: "allow", allowed: true, visibleProgressIds: ["prog-a-solver"], reasons: [],
        actingDevice: { deviceId: "phone-a", name: "Alice Phone", platform: "ios" },
      },
      {
        id: "read-2", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:58:10Z", progressId: null,
        requiredScope: "read-progress", outcome: "allow", allowed: true, visibleProgressIds: ["prog-a-solver", "prog-a-agent"], reasons: [],
        actingDevice: { deviceId: "phone-a", name: "Alice Phone", platform: "ios" },
      },
    ]);
    expect(report.actions).toEqual([
      {
        id: "act-pause", nonce: "nonce-pause", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:59:00Z",
        kind: "pause", requiredScope: "pause", targetId: "run-1", decision: null, approvalId: null,
        outcome: "allow", allowed: true, reasons: [], appliedToDecision: false,
        actingDevice: { deviceId: "phone-a", name: "Alice Phone", platform: "ios" },
      },
      {
        id: "act-cancel", nonce: "nonce-cancel", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:59:30Z",
        kind: "cancel", requiredScope: "cancel", targetId: "run-2", decision: null, approvalId: null,
        outcome: "allow", allowed: true, reasons: [], appliedToDecision: false,
        actingDevice: { deviceId: "phone-a", name: "Alice Phone", platform: "ios" },
      },
      {
        id: "act-approve", nonce: "nonce-approve", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T12:00:00Z",
        kind: "approval", requiredScope: "approve", targetId: "run-approve", decision: "approve", approvalId: "dec-approve",
        outcome: "allow", allowed: true, reasons: [], appliedToDecision: true,
        actingDevice: { deviceId: "phone-a", name: "Alice Phone", platform: "ios" },
      },
    ]);
    expect(report.notificationPlans).toEqual([
      {
        deviceId: "phone-a", deviceName: "Alice Phone", credentialId: "cred-a", projectIds: ["proj-a"],
        credentialActiveAtAsOf: true, canReadProgress: true, reconnectNotification: true,
        pendingDecisionNotification: true, pendingDecisionIds: ["dec-open"],
      },
      {
        deviceId: "phone-lost", deviceName: "Lost Phone", credentialId: "cred-lost", projectIds: ["proj-a"],
        credentialActiveAtAsOf: false, canReadProgress: false, reconnectNotification: false,
        pendingDecisionNotification: false, pendingDecisionIds: [],
      },
      {
        deviceId: "tablet-b", deviceName: "Bob Tablet", credentialId: "cred-b", projectIds: ["proj-b"],
        credentialActiveAtAsOf: true, canReadProgress: true, reconnectNotification: true,
        pendingDecisionNotification: true, pendingDecisionIds: [],
      },
    ]);
    expect(report.auditRecords).toHaveLength(6);
    expect(report.auditRecords.map(record => [record.seq, record.kind, record.requestId, record.outcome, record.reason])).toEqual([
      [1, "revocation", null, "revoked", "lost device"],
      [2, "read", "read-1", "allow", "allowed"],
      [3, "read", "read-2", "allow", "allowed"],
      [4, "action", "act-pause", "allow", "allowed"],
      [5, "action", "act-cancel", "allow", "allowed"],
      [6, "action", "act-approve", "allow", "allowed"],
    ]);
    expect(report.auditRecords[0]).toMatchObject({ at: "2026-12-19T08:00:00Z", projectId: "proj-a", deviceId: "phone-lost", previousDigest: null });
    expect(report.auditRecords[0].digest).toMatch(/^[0-9a-f]{64}$/);
    for (let index = 1; index < report.auditRecords.length; index++) {
      expect(report.auditRecords[index].previousDigest).toBe(report.auditRecords[index - 1].digest);
    }
    expect(report.auditDigest).toBe(report.auditRecords[5].digest);
    expect(report.summary).toEqual({
      asOf: AS_OF, gatewaySecure: true, pairingTokens: 4, pairingsWithIssues: 0, devices: 3,
      activeCredentials: 2, expiredCredentials: 0, revokedCredentials: 1,
      decisions: 5, pendingDecisionsOpen: 2, approvedDecisions: 2, deniedDecisions: 0, expiredDecisions: 1,
      progressEntries: 3, readRequests: 2, allowedReads: 2, deniedReads: 0,
      actions: 3, allowedActions: 3, deniedActions: 0, pauseActions: 1, cancelActions: 1, approvalActions: 1,
      replayDenials: 0, staleApprovalDenials: 0, crossProjectDenials: 0, scopeDenials: 0, revokedCredentialDenials: 0,
      notificationPlans: 3, pendingDecisionNotifications: 1, auditRecords: 6, blockerCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe(`Remote session companion plan as of 2026-12-19T12:00:00Z: gateway secure=true, 4 pairing token(s) (0 with issues), 3 device(s) (2 active, 0 expired, 1 revoked credentials), 5 pending decision(s) (2 open, 2 approved, 0 denied, 1 expired), 3 progress entries, 2 read request(s) (2 allowed, 0 denied), 3 action(s) (3 allowed, 0 denied; replay=0, stale approval=0, cross-project=0, scope=0, revoked credential=0), 3 notification plan(s) (1 pending-decision notification(s)), 6 audit record(s) digest ${report.auditDigest}; status verified.`);
    expect(report.findings).toContain('Gateway: url "https://gateway.lab.example", selfHosted=true, tlsEnabled=true, secure=true.');
    expect(report.findings).toContain('Pairing token "tok-expired" (project "proj-a") created 2026-12-17T09:00:00Z, expires 2026-12-18T09:00:00Z, usedAt=none, usedByDeviceId=none, usedByDeviceIds=[], state expired.');
    expect(report.findings).toContain('Device "phone-a" (Alice Phone, ios, project "proj-a") paired 2026-12-18T10:00:00Z via token "tok-1" notifyOnReconnect=true, notifyOnPendingDecision=true; credential "cred-a" 2026-12-18T10:00:00Z..2026-12-25T10:00:00Z scopes [read-progress, pause, cancel, approve] projects [proj-a] revokedAt=none, revocationReason=none, state active, activeAtAsOf=true, remainingSecondsAtAsOf=511200.');
    expect(report.findings).toContain('Pending decision "dec-open" (project "proj-a", target "run-1", title "Approve write") created 2026-12-19T11:00:00Z, expires 2026-12-19T13:00:00Z: desktopGate mode=askOnWrite, toolClass=write, alreadyAllowed=false; desktopRule requiresUserDecision=true (desktop approval mode askOnWrite prompts for write/unknown-class tools.); status pending, resolution none.');
    expect(report.findings).toContain('Progress "prog-a-solver" (project "proj-a", solver, "Structural solve", state running, updated 2026-12-19T11:55:00Z): read-only, visible to [phone-a].');
    expect(report.findings).toContain('Read request "read-1" by device "phone-a" (Alice Phone/ios) on project "proj-a" at 2026-12-19T11:58:00Z, progressId=prog-a-solver, scope read-progress: outcome allow, visible [prog-a-solver].');
    expect(report.findings).toContain('Action "act-approve" (nonce "nonce-approve", kind approval, target "run-approve", decision approve, approval "dec-approve") by device "phone-a" (Alice Phone/ios) on project "proj-a" at 2026-12-19T12:00:00Z, required scope "approve": outcome allow, appliedToDecision=true, acting device recorded "phone-a".');
    expect(report.findings).toContain('Notification plan for device "phone-a" (Alice Phone, credential "cred-a", projects [proj-a]): credentialActiveAtAsOf=true, canReadProgress=true, reconnectNotification=true, pendingDecisionNotification=true, pendingDecisionIds=[dec-open].');
    expect(report.findings).toContain(`Audit trail: 6 hash-chained record(s), final digest ${report.auditDigest}.`);
    expect(report.findings).toContain("Read-only plan: no gateway listener, TLS handshake, pairing, token issuance/redemption, credential issue/expiry/revocation, websocket reconnect, notification delivery, progress read, pause/cancel/approval action, desktop approval update, decision resolution or phone app ran; every action is planned and every credential/decision state is derived from supplied records (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/asOf and gateway/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied snapshots/);
    expect(report.exclusions.join(" ")).toMatch(/No TLS server/);
  });

  it("denies stale approvals, replayed requests, cross-project reads/progress/approvals, missing scopes and expired/revoked credentials; reports gateway/TLS and pairing-token gaps while keeping desktop auto rules from remote resolution", () => {
    const options: RemoteCompanionOptions = {
      gateway: { url: "http://insecure.example", selfHosted: false, tlsEnabled: false },
      asOf: AS_OF,
      pairingTokens: [
        { id: "tok-1", projectId: "proj-a", createdAt: "2026-12-18T08:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-18T10:00:00Z", usedByDeviceId: "phone-a" },
        { id: "tok-bad", projectId: "proj-a", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-18T10:00:00Z", usedAt: "2026-12-18T11:00:00Z", usedByDeviceId: "phone-late" },
        { id: "tok-reuse", projectId: "proj-a", createdAt: "2026-12-17T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-17T10:00:00Z", usedByDeviceId: "reuse-1" },
        { id: "tok-proj", projectId: "proj-b", createdAt: "2026-12-17T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-17T10:00:00Z", usedByDeviceId: "wrong-proj" },
        { id: "tok-expired-dev", projectId: "proj-a", createdAt: "2026-12-10T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-10T10:00:00Z", usedByDeviceId: "phone-expired" },
        { id: "tok-rev-dev", projectId: "proj-a", createdAt: "2026-12-15T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-15T10:00:00Z", usedByDeviceId: "phone-revoked" },
        { id: "tok-unmatched", projectId: "proj-a", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z", usedAt: "2026-12-18T10:00:00Z", usedByDeviceId: "phone-a" },
      ],
      devices: [
        {
          id: "phone-a", name: "Alice Phone", platform: "ios", pairedAt: "2026-12-18T10:00:00Z", projectId: "proj-a", pairingTokenId: "tok-1",
          credential: { id: "cred-a", issuedAt: "2026-12-18T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z", scopes: ["read-progress", "pause", "cancel", "approve"], projectIds: ["proj-a"] },
        },
        {
          id: "phone-late", name: "Late Phone", platform: "android", pairedAt: "2026-12-18T11:00:00Z", projectId: "proj-a", pairingTokenId: "tok-bad",
          credential: { id: "cred-late", issuedAt: "2026-12-18T11:00:00Z", expiresAt: "2026-12-25T11:00:00Z", scopes: ["read-progress", "pause"], projectIds: ["proj-a"] },
        },
        {
          id: "reuse-1", name: "Reuse One", platform: "ios", pairedAt: "2026-12-17T10:00:00Z", projectId: "proj-a", pairingTokenId: "tok-reuse",
          credential: { id: "cred-r1", issuedAt: "2026-12-17T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z", scopes: ["read-progress"], projectIds: ["proj-a"] },
        },
        {
          id: "reuse-2", name: "Reuse Two", platform: "ios", pairedAt: "2026-12-17T10:05:00Z", projectId: "proj-a", pairingTokenId: "tok-reuse",
          credential: { id: "cred-r2", issuedAt: "2026-12-17T10:05:00Z", expiresAt: "2026-12-25T10:05:00Z", scopes: ["read-progress"], projectIds: ["proj-a"] },
        },
        {
          id: "wrong-proj", name: "Wrong Project", platform: "android", pairedAt: "2026-12-17T10:00:00Z", projectId: "proj-a", pairingTokenId: "tok-proj",
          credential: { id: "cred-wrong", issuedAt: "2026-12-17T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z", scopes: ["read-progress"], projectIds: ["proj-a"] },
        },
        {
          id: "phone-expired", name: "Expired Phone", platform: "android", pairedAt: "2026-12-10T10:00:00Z", projectId: "proj-a", pairingTokenId: "tok-expired-dev",
          credential: { id: "cred-exp", issuedAt: "2026-12-10T10:00:00Z", expiresAt: "2026-12-19T11:00:00Z", scopes: ["read-progress", "cancel"], projectIds: ["proj-a"] },
        },
        {
          id: "phone-revoked", name: "Revoked Phone", platform: "ios", pairedAt: "2026-12-15T10:00:00Z", projectId: "proj-a", pairingTokenId: "tok-rev-dev",
          credential: {
            id: "cred-rev", issuedAt: "2026-12-15T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z",
            scopes: ["read-progress", "pause", "cancel", "approve"], projectIds: ["proj-a"],
            revokedAt: "2026-12-19T09:00:00Z", revocationReason: "lost device remote wipe",
          },
        },
      ],
      pendingDecisions: [
        {
          id: "dec-open", projectId: "proj-a", targetId: "run-open", title: "Open write", createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
          desktopGate: { mode: "askOnWrite", toolClass: "write" },
        },
        {
          id: "dec-auto", projectId: "proj-a", targetId: "run-auto", createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
          desktopGate: { mode: "askOnWrite", toolClass: "read" },
        },
        {
          id: "dec-cross", projectId: "proj-b", targetId: "run-b", createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
          desktopGate: { mode: "askOnWrite", toolClass: "write" },
        },
        {
          id: "dec-replay", projectId: "proj-a", targetId: "run-replay", createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
          desktopGate: { mode: "askOnWrite", toolClass: "write" },
        },
        {
          id: "dec-never", projectId: "proj-a", targetId: "run-never", createdAt: "2026-12-19T11:00:00Z", expiresAt: "2026-12-19T13:00:00Z",
          desktopGate: { mode: "never", toolClass: "write" },
        },
        {
          id: "dec-stale", projectId: "proj-a", targetId: "run-stale", createdAt: "2026-12-19T10:00:00Z", expiresAt: "2026-12-19T11:00:00Z",
          desktopGate: { mode: "askOnWrite", toolClass: "write" },
        },
      ],
      progress: [
        { id: "prog-a", projectId: "proj-a", kind: "solver", label: "Structural solve", state: "running", updatedAt: "2026-12-19T11:55:00Z" },
        { id: "prog-b", projectId: "proj-b", kind: "agent", label: "Agent work", state: "paused", updatedAt: "2026-12-19T11:55:00Z" },
      ],
      readRequests: [
        { id: "read-ok", deviceId: "reuse-1", projectId: "proj-a", at: "2026-12-19T11:58:00Z", progressId: "prog-a" },
        { id: "read-cross", deviceId: "phone-a", projectId: "proj-b", at: "2026-12-19T11:58:10Z" },
        { id: "read-cross-progress", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:58:20Z", progressId: "prog-b" },
        { id: "read-revoked", deviceId: "phone-revoked", projectId: "proj-a", at: "2026-12-19T11:58:30Z", progressId: "prog-a" },
        { id: "read-expired", deviceId: "phone-expired", projectId: "proj-a", at: "2026-12-19T11:58:40Z", progressId: "prog-a" },
        { id: "read-missing", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:58:50Z", progressId: "ghost" },
      ],
      actions: [
        { id: "act-auto", nonce: "nonce-auto", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:20:00Z", kind: "approval", targetId: "run-auto", decision: "deny", approvalId: "dec-auto" },
        { id: "act-cross", nonce: "nonce-cross", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:25:00Z", kind: "approval", targetId: "run-b", decision: "approve", approvalId: "dec-cross" },
        { id: "act-stale", nonce: "nonce-stale", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:30:00Z", kind: "approval", targetId: "run-stale", decision: "approve", approvalId: "dec-stale" },
        { id: "act-replay", nonce: "nonce-replay", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:40:00Z", kind: "approval", targetId: "run-replay", decision: "approve", approvalId: "dec-replay" },
        { id: "act-replay", nonce: "nonce-replay", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:40:05Z", kind: "approval", targetId: "run-replay", decision: "approve", approvalId: "dec-replay" },
        { id: "act-expired-cancel", nonce: "nonce-exp", deviceId: "phone-expired", projectId: "proj-a", at: "2026-12-19T11:45:00Z", kind: "cancel", targetId: "run-1" },
        { id: "act-lost-pause", nonce: "nonce-lost", deviceId: "phone-revoked", projectId: "proj-a", at: "2026-12-19T11:50:00Z", kind: "pause", targetId: "run-1" },
        { id: "act-noapprove", nonce: "nonce-noapprove", deviceId: "phone-late", projectId: "proj-a", at: "2026-12-19T11:55:00Z", kind: "approval", targetId: "run-open", decision: "approve", approvalId: "dec-open" },
      ],
    };
    const report = evaluateRemoteCompanion(options);
    expect(report.gateway).toEqual({
      url: "http://insecure.example", selfHosted: false, tlsEnabled: false, secure: false,
      issues: [
        'Gateway URL "http://insecure.example" must use https://; plaintext HTTP is refused.',
        "Gateway must be self-hosted; third-party hosted gateways are refused.",
        "Gateway TLS must be enabled for paired devices.",
      ],
    });
    expect(report.pairingTokens.find(token => token.id === "tok-bad")).toMatchObject({
      usedByDeviceIds: ["phone-late"], state: "used",
      issues: ['Device "phone-late" paired using expired token "tok-bad" at 2026-12-18T11:00:00Z (expired 2026-12-18T10:00:00Z).'],
    });
    expect(report.pairingTokens.find(token => token.id === "tok-reuse")).toMatchObject({
      usedByDeviceIds: ["reuse-1", "reuse-2"], state: "reused",
      issues: ['Pairing token "tok-reuse" was reused by devices: reuse-1, reuse-2.'],
    });
    expect(report.pairingTokens.find(token => token.id === "tok-proj")).toMatchObject({
      state: "used",
      issues: ['Device "wrong-proj" paired with token "tok-proj" issued for project "proj-b", not "proj-a".'],
    });
    expect(report.pairingTokens.find(token => token.id === "tok-unmatched")).toMatchObject({
      state: "used", usedByDeviceIds: [],
      issues: ['Pairing token "tok-unmatched" records usedByDeviceId "phone-a" but no paired device uses it.'],
    });
    expect(report.blockers).toEqual([
      'Gateway: Gateway URL "http://insecure.example" must use https://; plaintext HTTP is refused.',
      "Gateway: Gateway must be self-hosted; third-party hosted gateways are refused.",
      "Gateway: Gateway TLS must be enabled for paired devices.",
      'Pairing token "tok-bad": Device "phone-late" paired using expired token "tok-bad" at 2026-12-18T11:00:00Z (expired 2026-12-18T10:00:00Z).',
      'Pairing token "tok-reuse": Pairing token "tok-reuse" was reused by devices: reuse-1, reuse-2.',
      'Pairing token "tok-proj": Device "wrong-proj" paired with token "tok-proj" issued for project "proj-b", not "proj-a".',
      'Pairing token "tok-unmatched": Pairing token "tok-unmatched" records usedByDeviceId "phone-a" but no paired device uses it.',
    ]);
    expect(report.status).toBe("gaps");
    const device = (id: string) => report.devices.find(item => item.id === id)!;
    expect(device("phone-expired").credential).toMatchObject({ stateAtAsOf: "expired", activeAtAsOf: false, remainingSecondsAtAsOf: null });
    expect(device("phone-revoked").credential).toMatchObject({ stateAtAsOf: "revoked", activeAtAsOf: false, remainingSecondsAtAsOf: null });
    expect(report.summary).toMatchObject({
      gatewaySecure: false, pairingTokens: 7, pairingsWithIssues: 4, devices: 7,
      activeCredentials: 5, expiredCredentials: 1, revokedCredentials: 1,
    });
    const decision = (id: string) => report.pendingDecisions.find(item => item.id === id)!;
    expect(decision("dec-stale")).toMatchObject({
      status: "expired", desktopRule: { requiresUserDecision: true }, resolution: null,
    });
    expect(decision("dec-never").desktopRule).toEqual({
      requiresUserDecision: false, reason: "desktop approval mode never auto-allows without prompting (gateFor returns auto).",
    });
    expect(decision("dec-replay")).toMatchObject({
      status: "approved",
      resolution: { decision: "approved", resolvedAt: "2026-12-19T11:40:00Z", channel: "remote", deviceId: "phone-a" },
    });
    expect(decision("dec-open")).toMatchObject({ status: "pending", resolution: null });
    expect(decision("dec-auto")).toMatchObject({ status: "pending", resolution: null });
    expect(decision("dec-cross")).toMatchObject({ status: "pending", resolution: null });
    expect(report.progress.find(entry => entry.id === "prog-a")?.visibleToDeviceIds).toEqual([
      "phone-a", "phone-late", "reuse-1", "reuse-2", "wrong-proj",
    ]);
    expect(report.progress.find(entry => entry.id === "prog-b")?.visibleToDeviceIds).toEqual([]);
    const read = (id: string) => report.readRequests.find(item => item.id === id)!;
    expect(read("read-ok")).toMatchObject({ outcome: "allow", allowed: true, visibleProgressIds: ["prog-a"], reasons: [] });
    expect(read("read-cross")).toMatchObject({
      outcome: "deny", allowed: false, visibleProgressIds: [],
      reasons: ['Cross-project isolation: device "phone-a" requested project "proj-b", outside credential project bindings [proj-a].'],
    });
    expect(read("read-cross-progress")).toMatchObject({
      outcome: "deny", allowed: false, visibleProgressIds: [],
      reasons: ['Cross-project isolation: progress "prog-b" belongs to project "proj-b", not project "proj-a".'],
    });
    expect(read("read-revoked")).toMatchObject({
      outcome: "deny", allowed: false,
      reasons: ['Credential "cred-rev" for device "phone-revoked" is revoked as of 2026-12-19T09:00:00Z.'],
    });
    expect(read("read-expired")).toMatchObject({
      outcome: "deny", allowed: false,
      reasons: ['Credential "cred-exp" for device "phone-expired" expired at 2026-12-19T11:00:00Z.'],
    });
    expect(read("read-missing")).toMatchObject({
      outcome: "deny", allowed: false, visibleProgressIds: [],
      reasons: ['Progress "ghost" does not exist.'],
    });
    const action = (id: string, index = 0) => report.actions.filter(item => item.id === id)[index]!;
    expect(report.actions.map(item => [item.id, item.at, item.outcome])).toEqual([
      ["act-auto", "2026-12-19T11:20:00Z", "deny"],
      ["act-cross", "2026-12-19T11:25:00Z", "deny"],
      ["act-stale", "2026-12-19T11:30:00Z", "deny"],
      ["act-replay", "2026-12-19T11:40:00Z", "allow"],
      ["act-replay", "2026-12-19T11:40:05Z", "deny"],
      ["act-expired-cancel", "2026-12-19T11:45:00Z", "deny"],
      ["act-lost-pause", "2026-12-19T11:50:00Z", "deny"],
      ["act-noapprove", "2026-12-19T11:55:00Z", "deny"],
    ]);
    expect(action("act-auto")).toMatchObject({
      outcome: "deny", allowed: false, appliedToDecision: false,
      reasons: ['Desktop approval rule for "dec-auto" requires no user decision (desktop approval mode askOnWrite auto-allows read-class tools.); remote resolution is refused.'],
    });
    expect(action("act-cross")).toMatchObject({
      outcome: "deny", allowed: false, appliedToDecision: false,
      reasons: ['Cross-project isolation: approval request "dec-cross" belongs to project "proj-b", not project "proj-a".'],
    });
    expect(action("act-stale")).toMatchObject({
      outcome: "deny", allowed: false, appliedToDecision: false,
      reasons: ['Approval request "dec-stale" is stale: it expired at 2026-12-19T11:00:00Z.'],
    });
    expect(action("act-replay", 0)).toMatchObject({
      outcome: "allow", allowed: true, appliedToDecision: true, requiredScope: "approve",
      actingDevice: { deviceId: "phone-a", name: "Alice Phone", platform: "ios" },
    });
    expect(action("act-replay", 1)).toMatchObject({
      outcome: "deny", allowed: false, appliedToDecision: false,
      reasons: [
        'Replayed action request "act-replay" was already processed.',
        'Replayed action nonce "nonce-replay" was already used.',
        'Approval request "dec-replay" was already resolved (approved) by remote device "phone-a" at 2026-12-19T11:40:00Z.',
      ],
    });
    expect(action("act-expired-cancel")).toMatchObject({
      outcome: "deny", allowed: false,
      reasons: ['Credential "cred-exp" for device "phone-expired" expired at 2026-12-19T11:00:00Z.'],
    });
    expect(action("act-lost-pause")).toMatchObject({
      outcome: "deny", allowed: false,
      reasons: ['Credential "cred-rev" for device "phone-revoked" is revoked as of 2026-12-19T09:00:00Z.'],
    });
    expect(action("act-noapprove")).toMatchObject({
      outcome: "deny", allowed: false, appliedToDecision: false,
      reasons: ['Credential "cred-late" lacks required scope "approve".'],
    });
    const plan = (id: string) => report.notificationPlans.find(item => item.deviceId === id)!;
    expect(plan("phone-a")).toMatchObject({ credentialActiveAtAsOf: true, canReadProgress: true, reconnectNotification: true, pendingDecisionNotification: true, pendingDecisionIds: ["dec-open"] });
    expect(plan("phone-late")).toMatchObject({ credentialActiveAtAsOf: true, canReadProgress: true, pendingDecisionIds: ["dec-open"] });
    expect(plan("phone-revoked")).toMatchObject({ credentialActiveAtAsOf: false, canReadProgress: false, reconnectNotification: false, pendingDecisionNotification: false, pendingDecisionIds: [] });
    expect(report.auditRecords).toHaveLength(15);
    expect(report.auditRecords[0]).toMatchObject({ seq: 1, kind: "revocation", at: "2026-12-19T09:00:00Z", deviceId: "phone-revoked", outcome: "revoked", reason: "lost device remote wipe" });
    expect(report.auditRecords.filter(record => record.kind === "action")).toHaveLength(8);
    expect(report.auditRecords.filter(record => record.kind === "read")).toHaveLength(6);
    const replayAudit = report.auditRecords.find(record => record.kind === "action" && record.outcome === "deny" && record.reason.includes("Replayed action request"))!;
    expect(replayAudit).toMatchObject({ deviceId: "phone-a", projectId: "proj-a", requestId: "act-replay" });
    expect(replayAudit.reason).toContain('Approval request "dec-replay" was already resolved');
    expect(report.summary).toEqual({
      asOf: AS_OF, gatewaySecure: false, pairingTokens: 7, pairingsWithIssues: 4, devices: 7,
      activeCredentials: 5, expiredCredentials: 1, revokedCredentials: 1,
      decisions: 6, pendingDecisionsOpen: 4, approvedDecisions: 1, deniedDecisions: 0, expiredDecisions: 1,
      progressEntries: 2, readRequests: 6, allowedReads: 1, deniedReads: 5,
      actions: 8, allowedActions: 1, deniedActions: 7, pauseActions: 1, cancelActions: 1, approvalActions: 6,
      replayDenials: 1, staleApprovalDenials: 1, crossProjectDenials: 3, scopeDenials: 1, revokedCredentialDenials: 2,
      notificationPlans: 7, pendingDecisionNotifications: 5, auditRecords: 15, blockerCount: 7,
    });
  });

  it("sanitizes embedded gateway credentials without echoing secrets, supports minimal optional arrays and validates arguments", async () => {
    const secured = evaluateRemoteCompanion({
      ...baseOptions(),
      gateway: { url: "https://user:supersecret@gateway.lab.example/?token=supersecret", selfHosted: true, tlsEnabled: true },
      pendingDecisions: [], progress: [], readRequests: [], actions: [],
    });
    expect(secured.gateway.url).toBe("https://<credentials>@gateway.lab.example/?token=***");
    expect(secured.gateway.issues).toEqual([
      "Gateway URL embeds credentials (redacted: https://<credentials>@gateway.lab.example/?token=***); remove them.",
    ]);
    expect(secured.gateway.secure).toBe(false);
    expect(JSON.stringify(secured)).not.toContain("supersecret");
    expect(secured.status).toBe("gaps");
    expect(secured.auditRecords).toHaveLength(1);
    expect(secured.auditRecords[0]).toMatchObject({ kind: "revocation", deviceId: "phone-lost" });
    expect(secured.auditDigest).toBe(secured.auditRecords[0].digest);
    expect(secured.summary).toMatchObject({
      decisions: 0, progressEntries: 0, readRequests: 0, actions: 0, auditRecords: 1,
      notificationPlans: 3, pendingDecisionNotifications: 0, blockerCount: 1,
    });

    const minimal: RemoteCompanionOptions = {
      gateway: { url: "https://gw.example", selfHosted: true, tlsEnabled: true },
      asOf: AS_OF,
      pairingTokens: [{ id: "t", projectId: "p", createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-20T09:00:00Z" }],
      devices: [{
        id: "d", name: "D", platform: "ios", pairedAt: "2026-12-18T10:00:00Z", projectId: "p", pairingTokenId: "t",
        credential: { id: "c", issuedAt: "2026-12-18T10:00:00Z", expiresAt: "2026-12-25T10:00:00Z", scopes: ["read-progress"], projectIds: ["p"] },
      }],
    };
    const minimalReport = evaluateRemoteCompanion(minimal);
    expect(minimalReport.status).toBe("verified");
    expect(minimalReport.auditRecords).toEqual([]);
    expect(minimalReport.auditDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(minimalReport.summary).toMatchObject({ devices: 1, activeCredentials: 1, actions: 0, readRequests: 0, auditRecords: 0, blockerCount: 0 });
    expect(minimalReport.notificationPlans[0]).toMatchObject({ reconnectNotification: true, pendingDecisionNotification: true, pendingDecisionIds: [] });

    const valid = (): RemoteCompanionOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateRemoteCompanion({ ...valid(), ...patch } as never);
    const withToken = (patch: Record<string, unknown>): (() => unknown) => () => evaluateRemoteCompanion({ ...valid(), pairingTokens: valid().pairingTokens.map((token, index) => index === 0 ? { ...token, ...patch } : token) } as never);
    const withDevice = (device: unknown): (() => unknown) => () => evaluateRemoteCompanion({ ...valid(), devices: [device] } as never);
    const withCredential = (patch: Record<string, unknown>): (() => unknown) => () => evaluateRemoteCompanion({ ...valid(), devices: [{ ...valid().devices[0], credential: { ...valid().devices[0].credential, ...patch } }] } as never);
    const withDecision = (entry: unknown): (() => unknown) => () => evaluateRemoteCompanion({ ...valid(), pendingDecisions: [entry] } as never);
    const withProgress = (entry: unknown): (() => unknown) => () => evaluateRemoteCompanion({ ...valid(), progress: [entry] } as never);
    const withRead = (entry: unknown): (() => unknown) => () => evaluateRemoteCompanion({ ...valid(), readRequests: [entry] } as never);
    const withAction = (entry: unknown): (() => unknown) => () => evaluateRemoteCompanion({ ...valid(), actions: [entry] } as never);
    const baseToken = valid().pairingTokens[0];
    const baseDevice = valid().devices[0];
    const baseDecision = valid().pendingDecisions![0];
    const baseProgress = valid().progress![0];
    const baseRead = valid().readRequests![0];
    const baseAction = valid().actions![0];

    expect(() => evaluateRemoteCompanion(null as never)).toThrow(/must be an object/);
    expect(withOpt({ asOf: "bad" })).toThrow(/asOf must be an ISO-8601 timestamp/);
    expect(withOpt({ gateway: null })).toThrow(/gateway must be an object/);
    expect(withOpt({ gateway: { ...valid().gateway, url: "" } })).toThrow(/gateway\.url/);
    expect(withOpt({ gateway: { ...valid().gateway, selfHosted: "yes" } })).toThrow(/gateway\.selfHosted must be a boolean/);
    expect(withOpt({ gateway: { ...valid().gateway, tlsEnabled: "yes" } })).toThrow(/gateway\.tlsEnabled must be a boolean/);
    expect(withOpt({ pairingTokens: "x" })).toThrow(/pairingTokens must be an array of 1 to 200/);
    expect(withOpt({ pairingTokens: [] })).toThrow(/pairingTokens must be an array of 1 to 200/);
    expect(withOpt({ pairingTokens: Array(201).fill(baseToken) })).toThrow(/pairingTokens must be an array of 1 to 200/);
    expect(withOpt({ pairingTokens: [null] })).toThrow(/pairingTokens\[0\] must be an object/);
    expect(withToken({ id: "" })).toThrow(/pairingTokens\[0\]\.id/);
    expect(() => evaluateRemoteCompanion({ ...valid(), pairingTokens: [baseToken, baseToken] })).toThrow(/Duplicate pairing token id "tok-1"/);
    expect(withToken({ projectId: "" })).toThrow(/pairingTokens\[0\]\.projectId/);
    expect(withToken({ createdAt: "bad" })).toThrow(/createdAt must be an ISO-8601 timestamp/);
    expect(withToken({ expiresAt: "2026-12-18T09:00:00Z" })).toThrow(/expiresAt must be after createdAt/);
    expect(withToken({ usedAt: "bad" })).toThrow(/usedAt must be an ISO-8601 timestamp/);
    expect(withToken({ usedByDeviceId: null })).toThrow(/usedAt and usedByDeviceId must be supplied together/);
    expect(withToken({ usedByDeviceId: "nope" })).toThrow(/usedByDeviceId references unknown device "nope"/);
    expect(withOpt({ devices: "x" })).toThrow(/devices must be an array of 1 to 200/);
    expect(withOpt({ devices: [] })).toThrow(/devices must be an array of 1 to 200/);
    expect(withDevice(null)).toThrow(/devices\[0\] must be an object/);
    expect(withDevice({ ...baseDevice, id: "" })).toThrow(/devices\[0\]\.id/);
    expect(() => evaluateRemoteCompanion({ ...valid(), devices: [baseDevice, baseDevice] })).toThrow(/Duplicate device id "phone-a"/);
    expect(withDevice({ ...baseDevice, name: "" })).toThrow(/devices\[0\]\.name/);
    expect(withDevice({ ...baseDevice, platform: "" })).toThrow(/devices\[0\]\.platform/);
    expect(withDevice({ ...baseDevice, pairedAt: "bad" })).toThrow(/pairedAt must be an ISO-8601 timestamp/);
    expect(withDevice({ ...baseDevice, projectId: "" })).toThrow(/devices\[0\]\.projectId/);
    expect(withDevice({ ...baseDevice, pairingTokenId: "" })).toThrow(/pairingTokenId/);
    expect(withDevice({ ...baseDevice, pairingTokenId: "nope" })).toThrow(/references unknown pairing token "nope"/);
    expect(withDevice({ ...baseDevice, notifyOnReconnect: "yes" })).toThrow(/notifyOnReconnect must be a boolean/);
    expect(withDevice({ ...baseDevice, notifyOnPendingDecision: "yes" })).toThrow(/notifyOnPendingDecision must be a boolean/);
    expect(withDevice({ ...baseDevice, credential: null })).toThrow(/credential must be an object/);
    expect(withCredential({ id: "" })).toThrow(/credential\.id/);
    expect(() => evaluateRemoteCompanion({ ...valid(), devices: [valid().devices[0], { ...valid().devices[1], credential: { ...valid().devices[1].credential, id: "cred-a" } }] })).toThrow(/Duplicate credential id "cred-a"/);
    expect(withCredential({ issuedAt: "bad" })).toThrow(/credential\.issuedAt must be an ISO-8601 timestamp/);
    expect(withCredential({ expiresAt: "2026-12-18T10:00:00Z" })).toThrow(/credential\.expiresAt must be after issuedAt/);
    expect(withCredential({ scopes: "read-progress" })).toThrow(/scopes must be an array of 1 to 4 scopes/);
    expect(withCredential({ scopes: [] })).toThrow(/scopes must be an array of 1 to 4 scopes/);
    expect(withCredential({ scopes: ["read-progress", "read-progress"] })).toThrow(/scopes must not contain duplicates/);
    expect(withCredential({ scopes: ["admin"] })).toThrow(/must be read-progress, pause, cancel or approve/);
    expect(withCredential({ projectIds: "proj-a" })).toThrow(/projectIds must be an array of 1 to 50 project ids/);
    expect(withCredential({ projectIds: [] })).toThrow(/projectIds must be an array of 1 to 50 project ids/);
    expect(withCredential({ projectIds: ["proj-a", "proj-a"] })).toThrow(/projectIds must not contain duplicates/);
    expect(withCredential({ projectIds: ["proj-b"] })).toThrow(/projectIds must include device projectId "proj-a"/);
    expect(withCredential({ projectIds: [""] })).toThrow(/projectIds\[0\]/);
    expect(withCredential({ revokedAt: "bad" })).toThrow(/credential\.revokedAt must be an ISO-8601 timestamp/);
    expect(withCredential({ revocationReason: "" })).toThrow(/revocationReason/);
    expect(withOpt({ pendingDecisions: "x" })).toThrow(/pendingDecisions must be an array of up to 500/);
    expect(withOpt({ pendingDecisions: Array(501).fill(baseDecision) })).toThrow(/pendingDecisions must be an array of up to 500/);
    expect(withDecision(null)).toThrow(/pendingDecisions\[0\] must be an object/);
    expect(withDecision({ ...baseDecision, id: "" })).toThrow(/pendingDecisions\[0\]\.id/);
    expect(() => evaluateRemoteCompanion({ ...valid(), pendingDecisions: [baseDecision, baseDecision] })).toThrow(/Duplicate pending decision id "dec-open"/);
    expect(withDecision({ ...baseDecision, projectId: "" })).toThrow(/pendingDecisions\[0\]\.projectId/);
    expect(withDecision({ ...baseDecision, targetId: "" })).toThrow(/pendingDecisions\[0\]\.targetId/);
    expect(withDecision({ ...baseDecision, title: "" })).toThrow(/pendingDecisions\[0\]\.title/);
    expect(withDecision({ ...baseDecision, createdAt: "bad" })).toThrow(/createdAt must be an ISO-8601 timestamp/);
    expect(withDecision({ ...baseDecision, expiresAt: "2026-12-19T11:00:00Z" })).toThrow(/expiresAt must be after createdAt/);
    expect(withDecision({ ...baseDecision, desktopGate: null })).toThrow(/desktopGate must be an object/);
    expect(withDecision({ ...baseDecision, desktopGate: { mode: "bad", toolClass: "write" } })).toThrow(/desktopGate\.mode must be askOnWrite, askAlways or never/);
    expect(withDecision({ ...baseDecision, desktopGate: { mode: "askOnWrite", toolClass: "bad" } })).toThrow(/desktopGate\.toolClass must be read, write or unknown/);
    expect(withDecision({ ...baseDecision, desktopGate: { mode: "askOnWrite", toolClass: "write", alreadyAllowed: "yes" } })).toThrow(/alreadyAllowed must be a boolean/);
    expect(withDecision({ ...baseDecision, resolution: "x" })).toThrow(/resolution must be an object or null/);
    expect(withDecision({ ...baseDecision, resolution: { decision: "maybe", resolvedAt: "2026-12-19T11:10:00Z", channel: "desktop" } })).toThrow(/resolution\.decision must be approved or denied/);
    expect(withDecision({ ...baseDecision, resolution: { decision: "approved", resolvedAt: "bad", channel: "desktop" } })).toThrow(/resolution\.resolvedAt must be an ISO-8601 timestamp/);
    expect(withDecision({ ...baseDecision, resolution: { decision: "approved", resolvedAt: "2026-12-19T10:00:00Z", channel: "desktop" } })).toThrow(/resolvedAt must not be before createdAt/);
    expect(withDecision({ ...baseDecision, resolution: { decision: "approved", resolvedAt: "2026-12-19T11:10:00Z", channel: "phone" } })).toThrow(/resolution\.channel must be desktop or remote/);
    expect(withDecision({ ...baseDecision, resolution: { decision: "approved", resolvedAt: "2026-12-19T11:10:00Z", channel: "remote" } })).toThrow(/resolution\.deviceId is required for remote resolutions/);
    expect(withDecision({ ...baseDecision, resolution: { decision: "approved", resolvedAt: "2026-12-19T11:10:00Z", channel: "remote", deviceId: "nope" } })).toThrow(/references unknown device "nope"/);
    expect(withDecision({ ...baseDecision, resolution: { decision: "approved", resolvedAt: "2026-12-19T11:10:00Z", channel: "desktop", deviceId: "" } })).toThrow(/resolution\.deviceId/);
    expect(withDecision({ ...baseDecision, resolution: { decision: "approved", resolvedAt: "2026-12-19T11:10:00Z", channel: "desktop" } })).not.toThrow();
    expect(withOpt({ progress: "x" })).toThrow(/progress must be an array of up to 2000/);
    expect(withProgress(null)).toThrow(/progress\[0\] must be an object/);
    expect(withProgress({ ...baseProgress, id: "" })).toThrow(/progress\[0\]\.id/);
    expect(() => evaluateRemoteCompanion({ ...valid(), progress: [baseProgress, baseProgress] })).toThrow(/Duplicate progress id "prog-a-solver"/);
    expect(withProgress({ ...baseProgress, projectId: "" })).toThrow(/progress\[0\]\.projectId/);
    expect(withProgress({ ...baseProgress, kind: "other" })).toThrow(/progress\[0\]\.kind must be solver or agent/);
    expect(withProgress({ ...baseProgress, label: "" })).toThrow(/progress\[0\]\.label/);
    expect(withProgress({ ...baseProgress, state: "idle" })).toThrow(/progress\[0\]\.state must be running, paused, succeeded, failed or cancelled/);
    expect(withProgress({ ...baseProgress, updatedAt: "bad" })).toThrow(/updatedAt must be an ISO-8601 timestamp/);
    expect(withOpt({ readRequests: "x" })).toThrow(/readRequests must be an array of up to 1000/);
    expect(withRead(null)).toThrow(/readRequests\[0\] must be an object/);
    expect(withRead({ ...baseRead, id: "" })).toThrow(/readRequests\[0\]\.id/);
    expect(withRead({ ...baseRead, deviceId: "nope" })).toThrow(/references unknown device "nope"/);
    expect(withRead({ ...baseRead, projectId: "" })).toThrow(/readRequests\[0\]\.projectId/);
    expect(withRead({ ...baseRead, at: "bad" })).toThrow(/readRequests\[0\]\.at must be an ISO-8601 timestamp/);
    expect(withRead({ ...baseRead, progressId: "" })).toThrow(/progressId/);
    expect(withOpt({ actions: "x" })).toThrow(/actions must be an array of up to 1000/);
    expect(withAction(null)).toThrow(/actions\[0\] must be an object/);
    expect(withAction({ ...baseAction, id: "" })).toThrow(/actions\[0\]\.id/);
    expect(withAction({ ...baseAction, nonce: "" })).toThrow(/actions\[0\]\.nonce/);
    expect(withAction({ ...baseAction, deviceId: "nope" })).toThrow(/references unknown device "nope"/);
    expect(withAction({ ...baseAction, projectId: "" })).toThrow(/actions\[0\]\.projectId/);
    expect(withAction({ ...baseAction, at: "bad" })).toThrow(/actions\[0\]\.at must be an ISO-8601 timestamp/);
    expect(withAction({ ...baseAction, kind: "resume" })).toThrow(/actions\[0\]\.kind must be pause, cancel or approval/);
    expect(withAction({ ...baseAction, targetId: "" })).toThrow(/actions\[0\]\.targetId/);
    const approvalBaseAction = { ...baseAction, kind: "approval", decision: "approve", approvalId: "dec-open" };
    expect(withAction({ ...approvalBaseAction, decision: "maybe" })).toThrow(/actions\[0\]\.decision must be approve or deny for approval actions/);
    expect(withAction({ ...approvalBaseAction, approvalId: "" })).toThrow(/actions\[0\]\.approvalId/);
    expect(withAction({ ...approvalBaseAction, decision: undefined })).toThrow(/actions\[0\]\.decision must be approve or deny for approval actions/);
    expect(withAction({ ...baseAction, kind: "pause", decision: "approve", approvalId: "dec-open" })).toThrow(/decision is only valid for approval actions/);
    expect(withAction({ ...baseAction, kind: "pause", approvalId: "dec-open" })).toThrow(/approvalId is only valid for approval actions/);
    expect(withAction({ id: "p", nonce: "n", deviceId: "phone-a", projectId: "proj-a", at: "2026-12-19T11:00:00Z", kind: "pause", targetId: "run-1" })).not.toThrow();

    const tool = remoteCompanionTool();
    expect(tool.name).toBe("app__plan_remote_companion");
    expect(tool.description).toMatch(/Never pairs, connects, notifies, reads, pauses, cancels, approves, revokes or executes anything/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { devices: number } };
    expect(output.status).toBe("verified");
    expect(output.summary.devices).toBe(3);
  });
});
