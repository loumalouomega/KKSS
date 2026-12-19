import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  evaluatePatchReview,
  patchReviewTool,
  type PatchReviewOptions,
} from "../app/main/services/workflows/patchReview";

const sha = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const guideBase = "# Guide\nIntro paragraph\nOld method details\nKeep this line\nLast line";
const guideProposed = "# Guide\nIntro paragraph\nNew method details\nKeep this line\nLast line";
const appBase = "const a = 1;\nconst b = 2;\nconst c = 3;";
const appProposed = "const a = 1;\nconst b = 20;\nconst c = 3;";
const utilBase = "export const value = 1;";
const utilProposed = "export const value = 2;";

function baseOptions(): PatchReviewOptions {
  return {
    roots: [{ id: "vault", path: "vault", label: "Vault" }, { id: "repo", path: "repo/src", label: "Source" }],
    proposal: {
      id: "patch-1", title: "Update documentation and source", createdAt: "2026-12-19T10:00:00Z",
      searchGrant: { granted: true, expiresAt: "2026-12-31T00:00:00Z" },
      writeGrant: { granted: true, expiresAt: "2026-12-20T00:00:00Z", rootIds: ["vault", "repo"] },
      files: [
        { path: "notes/guide.md", root: "vault", baseRevision: "v1", baseText: guideBase, proposedText: guideProposed },
        { path: "app.ts", root: "repo", baseRevision: "r1", baseText: appBase, proposedText: appProposed },
        { path: "lib/util.ts", root: "repo", baseRevision: "u1", baseText: utilBase, proposedText: utilProposed },
      ],
    },
    review: {
      now: "2026-12-19T12:00:00Z",
      decisions: [
        { path: "notes/guide.md", decision: "accept" },
        { path: "app.ts", decision: "accept" },
        { path: "lib/util.ts", decision: "reject" },
      ],
      currentFiles: [
        { path: "notes/guide.md", root: "vault", revision: "v1", text: guideBase },
        { path: "app.ts", root: "repo", revision: "r1", text: appBase },
        { path: "lib/util.ts", root: "repo", revision: "u1", text: utilBase },
      ],
    },
  };
}

describe("reviewed vault and source patch planner", () => {
  it("shows per-file hunks, requires per-file decisions, applies only the accepted subset in simulation, leaves rejected files untouched and returns undo steps", () => {
    const report = evaluatePatchReview(baseOptions());
    expect(report.version).toBe(1);
    expect(report.proposal).toEqual({ id: "patch-1", title: "Update documentation and source", createdAt: "2026-12-19T10:00:00Z" });
    expect(report.roots).toEqual([
      { id: "vault", path: "vault", label: "Vault" }, { id: "repo", path: "repo/src", label: "Source" },
    ]);
    expect(report.grants).toEqual({
      now: "2026-12-19T12:00:00Z",
      searchGrant: {
        present: true, granted: true, expiresAt: "2026-12-31T00:00:00Z", expired: false, authorizesWrites: false,
        note: "Search grant authorizes search/read only; it is never used as write approval.",
      },
      writeGrant: { present: true, granted: true, expiresAt: "2026-12-20T00:00:00Z", expired: false, rootIds: ["vault", "repo"] },
      separation: "Search grants authorize searches/reads only and are never used for source writes; write approval requires writeGrant.granted plus per-file accepted decisions, revalidated at apply time for expiry, root scope, changed/missing files and out-of-root paths.",
    });
    const [guide, app, util] = report.files;
    expect(guide).toMatchObject({
      path: "notes/guide.md", resolvedPath: "vault/notes/guide.md", relativePath: "notes/guide.md", root: "vault",
      baseRevision: "v1", currentRevision: "v1", decision: "accept", status: "accepted",
      baseDigest: sha(guideBase), currentDigest: sha(guideBase), proposedDigest: sha(guideProposed),
      conflicts: [], ready: true,
    });
    expect(guide.hunks).toEqual([{
      index: 0, oldStart: 1, oldCount: 5, newStart: 1, newCount: 5,
      oldText: "Old method details", newText: "New method details",
      preview: "@@ -1,5 +1,5 @@\n # Guide\n Intro paragraph\n-Old method details\n+New method details\n Keep this line\n Last line",
    }]);
    expect(app).toMatchObject({
      path: "app.ts", resolvedPath: "repo/src/app.ts", relativePath: "app.ts", root: "repo",
      baseRevision: "r1", currentRevision: "r1", decision: "accept", status: "accepted", conflicts: [], ready: true,
    });
    expect(app.hunks).toEqual([{
      index: 0, oldStart: 1, oldCount: 3, newStart: 1, newCount: 3,
      oldText: "const b = 2;", newText: "const b = 20;",
      preview: "@@ -1,3 +1,3 @@\n const a = 1;\n-const b = 2;\n+const b = 20;\n const c = 3;",
    }]);
    expect(util).toMatchObject({
      path: "lib/util.ts", resolvedPath: "repo/src/lib/util.ts", relativePath: "lib/util.ts", root: "repo",
      baseRevision: "u1", currentRevision: "u1", decision: "reject", status: "rejected",
      baseDigest: sha(utilBase), proposedDigest: sha(utilProposed), conflicts: [], ready: true,
    });
    expect(util.hunks[0]).toMatchObject({ oldText: "export const value = 1;", newText: "export const value = 2;" });

    expect(report.summary).toEqual({
      files: 3, hunks: 3, accepted: 2, rejected: 1, pending: 0, conflicts: 0,
      appliedSimulated: 2, untouched: 1, expiredWriteGrant: false, searchGrantExpired: false,
      outOfRoot: 0, changedFiles: 0,
    });
    expect(report.applyResult).toEqual({
      simulated: true, applied: false, executionAllowed: false, requiresReview: true,
      acceptedPaths: ["notes/guide.md", "app.ts"],
      appliedPaths: ["notes/guide.md", "app.ts"],
      rejectedPaths: ["lib/util.ts"], pendingPaths: [], conflictPaths: [], untouchedPaths: ["lib/util.ts"],
      files: [
        {
          path: "notes/guide.md", resolvedPath: "vault/notes/guide.md", root: "vault", revision: "v1",
          text: guideProposed, beforeText: guideBase, beforeDigest: sha(guideBase), afterDigest: sha(guideProposed),
        },
        {
          path: "app.ts", resolvedPath: "repo/src/app.ts", root: "repo", revision: "r1",
          text: appProposed, beforeText: appBase, beforeDigest: sha(appBase), afterDigest: sha(appProposed),
        },
      ],
      untouchedFiles: [{
        path: "lib/util.ts", resolvedPath: "repo/src/lib/util.ts", root: "repo", revision: "u1",
        text: utilBase, digest: sha(utilBase), reason: "rejected",
      }],
      conflicts: [], searchGrantIgnoredForWrites: true,
      note: "Simulation only: accepted conflict-free files would receive proposedText (after all grant/revision/root checks pass); rejected, pending and conflicting files remain untouched. Nothing is written.",
    });
    expect(report.undoPlan).toEqual({
      available: true,
      steps: [
        `Restore "notes/guide.md" (root "vault", resolved "vault/notes/guide.md") to revision "v1" using beforeText (digest ${sha(guideBase)}) to undo the simulated accepted patch; verify current digest ${sha(guideProposed)} before overwriting.`,
        `Restore "app.ts" (root "repo", resolved "repo/src/app.ts") to revision "r1" using beforeText (digest ${sha(appBase)}) to undo the simulated accepted patch; verify current digest ${sha(appProposed)} before overwriting.`,
      ],
      note: "Undo steps are advisory for an external executor; the planner wrote nothing. Rejected/pending/conflicting files require no undo because they were untouched.",
    });
    expect(report.status).toBe("ready");
    expect(report.blockers).toEqual([]);
    expect(report.readyToApply).toBe(true);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    // Denying one edit leaves its file untouched: current text preserved, proposed text not in apply targets.
    expect(report.applyResult.untouchedFiles[0].text).toBe(utilBase);
    expect(report.applyResult.untouchedFiles[0].text).not.toBe(utilProposed);
    expect(report.applyResult.files.map(file => file.path)).not.toContain("lib/util.ts");
    expect(report.findings[0]).toBe('Reviewed patch proposal "patch-1" over 3 file(s) in 2 root(s): status ready; 3 hunk(s), accepted 2, rejected 1, pending 0, conflicts 0, simulated applied 2, untouched 1; searchGrantExpired=false, expiredWriteGrant=false.');
    expect(report.findings).toContain("Grants are separate: search grant present=true granted=true expired=false authorizesWrites=false; write grant present=true granted=true expiresAt=2026-12-20T00:00:00Z expired=false rootIds=[vault, repo]; search grants never authorize source writes.");
    expect(report.findings).toContain('File "notes/guide.md" -> "vault/notes/guide.md" (root "vault", base revision "v1", current revision "v1"): decision accept, status accepted, ready=true, hunks 1, conflicts 0.');
    expect(report.findings).toContain("@@ -1,5 +1,5 @@\n # Guide\n Intro paragraph\n-Old method details\n+New method details\n Keep this line\n Last line");
    expect(report.findings).toContain("Accepted subset applied in simulation: notes/guide.md, app.ts; rejected/pending/conflicting files remain untouched: lib/util.ts.");
    expect(report.findings.some(finding => finding.startsWith(`Undo available for simulated applied subset: Restore "notes/guide.md"`))).toBe(true);
    expect(report.findings).toContain("Draft/simulation only: proposed hunks require per-file review, grants are rechecked at apply time and rejected edits leave their files untouched; nothing was written or executed (applied=false, requiresReview=true, executionAllowed=false).");
    expect(report.formula).toMatch(/Roots are normalized workspace-relative POSIX directories/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied values/);
    expect(report.exclusions.join(" ")).toMatch(/No filesystem access, symlink canonicalization/);
  });

  it("rejects changed or missing files, expired/insufficient write grants, out-of-root paths and root-scope exclusions at apply time; keeps search grants separate", () => {
    // Search grant alone never approves writes.
    const noWrite = baseOptions();
    delete noWrite.proposal.writeGrant;
    const noWriteReport = evaluatePatchReview(noWrite);
    expect(noWriteReport.grants.searchGrant).toMatchObject({ present: true, granted: true, authorizesWrites: false });
    expect(noWriteReport.grants.writeGrant).toEqual({ present: false, granted: false, expiresAt: null, expired: null, rootIds: null });
    expect(noWriteReport.files[0]).toMatchObject({ decision: "accept", status: "conflict", ready: false });
    expect(noWriteReport.files[0].conflicts).toEqual([{
      code: "write-not-approved",
      reason: "No write grant is recorded; search grants are separate and do not authorize source writes.",
    }]);
    expect(noWriteReport.files[2]).toMatchObject({ decision: "reject", status: "rejected" });
    expect(noWriteReport.files[2].conflicts[0]).toMatchObject({ code: "write-not-approved" });
    expect(noWriteReport.status).toBe("conflicts");
    expect(noWriteReport.readyToApply).toBe(false);
    expect(noWriteReport.applyResult.appliedPaths).toEqual([]);
    expect(noWriteReport.applyResult.untouchedFiles.map(file => [file.path, file.reason])).toEqual([
      ["notes/guide.md", "conflict"], ["app.ts", "conflict"], ["lib/util.ts", "rejected"],
    ]);
    expect(noWriteReport.undoPlan).toEqual({ available: false, steps: [], note: "Undo steps are advisory for an external executor; the planner wrote nothing. Rejected/pending/conflicting files require no undo because they were untouched." });
    expect(noWriteReport.blockers[0]).toBe('"notes/guide.md" (write-not-approved): No write grant is recorded; search grants are separate and do not authorize source writes.');
    expect(noWriteReport.findings).toContain('No files would be applied; all proposed files remain untouched (notes/guide.md, app.ts, lib/util.ts).');

    const denied = baseOptions();
    denied.proposal.writeGrant = { granted: false };
    denied.review.decisions = [{ path: "notes/guide.md", decision: "accept" }];
    denied.review.currentFiles = [denied.review.currentFiles![0]];
    const deniedReport = evaluatePatchReview(denied);
    expect(deniedReport.files[0].conflicts).toEqual([{
      code: "write-not-approved",
      reason: "writeGrant.granted is false; write approval was not granted and search grants never substitute for it.",
    }]);

    // Expired write grant blocks apply; expired search grant alone does not block valid write grant.
    const expiredWrite = baseOptions();
    expiredWrite.proposal.writeGrant = { granted: true, expiresAt: "2026-12-19T12:00:00Z" };
    const expiredWriteReport = evaluatePatchReview(expiredWrite);
    expect(expiredWriteReport.grants.writeGrant.expired).toBe(true);
    expect(expiredWriteReport.summary.expiredWriteGrant).toBe(true);
    expect(expiredWriteReport.files[0].conflicts).toEqual([{
      code: "expired-grant",
      reason: 'Write grant expired at "2026-12-19T12:00:00Z" (review now "2026-12-19T12:00:00Z"); renew write approval before applying.',
    }]);
    expect(expiredWriteReport.status).toBe("conflicts");
    expect(expiredWriteReport.readyToApply).toBe(false);

    const expiredSearch = baseOptions();
    expiredSearch.proposal.searchGrant = { granted: true, expiresAt: "2026-12-19T11:00:00Z" };
    const expiredSearchReport = evaluatePatchReview(expiredSearch);
    expect(expiredSearchReport.grants.searchGrant).toMatchObject({ expired: true, authorizesWrites: false });
    expect(expiredSearchReport.summary.searchGrantExpired).toBe(true);
    expect(expiredSearchReport.files[0].conflicts).toEqual([]);
    expect(expiredSearchReport.status).toBe("ready");
    expect(expiredSearchReport.readyToApply).toBe(true);

    // Root scope restriction applies per file.
    const rootScope = baseOptions();
    rootScope.proposal.writeGrant = { granted: true, rootIds: ["vault"] };
    const rootScopeReport = evaluatePatchReview(rootScope);
    expect(rootScopeReport.files[0].status).toBe("accepted");
    expect(rootScopeReport.files[1]).toMatchObject({ status: "conflict", ready: false });
    expect(rootScopeReport.files[1].conflicts).toEqual([{
      code: "root-not-allowed", reason: 'Root "repo" is outside writeGrant.rootIds [vault].',
    }]);
    expect(rootScopeReport.applyResult.appliedPaths).toEqual(["notes/guide.md"]);
    expect(rootScopeReport.applyResult.untouchedFiles.map(file => [file.path, file.reason])).toEqual([
      ["app.ts", "conflict"], ["lib/util.ts", "rejected"],
    ]);
    expect(rootScopeReport.status).toBe("conflicts");

    // Changed file (content and revision) and missing file are rejected at apply time.
    const changed = baseOptions();
    changed.review.currentFiles = [
      { path: "notes/guide.md", root: "vault", revision: "v1", text: "# Guide\nIntro paragraph\nChanged elsewhere\nKeep this line\nLast line" },
      { path: "app.ts", root: "repo", revision: "r2", text: appBase },
      { path: "lib/util.ts", root: "repo", revision: "u1", text: utilBase },
    ];
    const changedReport = evaluatePatchReview(changed);
    expect(changedReport.summary.changedFiles).toBe(2);
    expect(changedReport.files[0].conflicts).toEqual([{
      code: "changed-file",
      reason: `Current file content differs from the proposal's baseText (base digest ${sha(guideBase).slice(0, 16)}, current digest ${sha(changed.review.currentFiles![0].text).slice(0, 16)}); re-plan against the current file.`,
    }]);
    expect(changedReport.files[0].currentDigest).toBe(sha(changed.review.currentFiles![0].text));
    expect(changedReport.files[1].conflicts).toEqual([{
      code: "changed-file", reason: 'File revision changed from "r1" to "r2" after the proposal was created.',
    }]);
    expect(changedReport.files[2]).toMatchObject({ decision: "reject", status: "rejected", conflicts: [] });
    expect(changedReport.status).toBe("conflicts");
    expect(changedReport.applyResult.appliedPaths).toEqual([]);
    expect(changedReport.applyResult.appliedPaths).toEqual([]);
    expect(changedReport.applyResult.untouchedFiles[0]).toMatchObject({
      path: "notes/guide.md", revision: "v1", text: changed.review.currentFiles![0].text, reason: "conflict",
    });
    expect(changedReport.applyResult.untouchedFiles[1]).toMatchObject({
      path: "app.ts", revision: "r2", text: appBase, reason: "conflict",
    });
    expect(changedReport.applyResult.conflicts.map(conflict => [conflict.path, conflict.code])).toEqual([
      ["notes/guide.md", "changed-file"], ["app.ts", "changed-file"],
    ]);

    const missing = baseOptions();
    missing.review.currentFiles = [
      { path: "app.ts", root: "repo", revision: "r1", text: appBase },
      { path: "lib/util.ts", root: "repo", revision: "u1", text: utilBase },
    ];
    const missingReport = evaluatePatchReview(missing);
    expect(missingReport.files[0].conflicts).toEqual([{
      code: "missing-file",
      reason: 'Current workspace has no file "vault/notes/guide.md" (root "vault"); the proposed patch target is missing.',
    }]);
    expect(missingReport.files[0]).toMatchObject({ currentRevision: null, currentDigest: null, status: "conflict" });
    expect(missingReport.files[1].status).toBe("accepted");

    // Out-of-root path (relative escape, absolute path, root-directory target) is a conflict, not applied.
    const outOfRoot = baseOptions();
    outOfRoot.proposal.id = "out-of-root";
    outOfRoot.proposal.files[0] = {
      path: "../escape.md", root: "vault", baseRevision: "v1", baseText: guideBase, proposedText: guideProposed,
    };
    outOfRoot.review.decisions = [{ path: "../escape.md", decision: "accept" }];
    outOfRoot.review.currentFiles = [];
    const outOfRootReport = evaluatePatchReview(outOfRoot);
    expect(outOfRootReport.files[0]).toMatchObject({
      path: "../escape.md", resolvedPath: null, relativePath: null, currentRevision: null, currentDigest: null,
      decision: "accept", status: "conflict", ready: false,
      conflicts: [{ code: "out-of-root", reason: 'Path "../escape.md" escapes root "vault" above its boundary.' }],
    });
    expect(outOfRootReport.files[0].hunks).toHaveLength(1);
    expect(outOfRootReport.summary.outOfRoot).toBe(1);
    expect(outOfRootReport.applyResult.appliedPaths).toEqual([]);
    expect(outOfRootReport.applyResult.untouchedFiles[0]).toMatchObject({ path: "../escape.md", resolvedPath: null, text: null, digest: null, reason: "conflict" });

    const absolute = baseOptions();
    absolute.proposal.files = [{ path: "/etc/passwd", root: "vault", baseRevision: "v1", baseText: "a", proposedText: "b" }];
    absolute.review.decisions = [{ path: "/etc/passwd", decision: "accept" }];
    absolute.review.currentFiles = [];
    const absoluteReport = evaluatePatchReview(absolute);
    expect(absoluteReport.files[0].conflicts[0]).toEqual({
      code: "out-of-root", reason: 'Path "/etc/passwd" is absolute or uses non-POSIX syntax outside root "vault".',
    });
    const rootItself = baseOptions();
    rootItself.proposal.files = [{ path: ".", root: "vault", baseRevision: "v1", baseText: "a", proposedText: "b" }];
    rootItself.review.decisions = [{ path: ".", decision: "accept" }];
    rootItself.review.currentFiles = [];
    const rootItselfReport = evaluatePatchReview(rootItself);
    expect(rootItselfReport.files[0].conflicts[0]).toEqual({
      code: "out-of-root", reason: 'Path "." resolves to root "vault" itself rather than a file inside it.',
    });

    // Pending decision: reported as review-pending and untouched even when other files are accepted.
    const pending = baseOptions();
    pending.review.decisions = [{ path: "notes/guide.md", decision: "accept" }];
    const pendingReport = evaluatePatchReview(pending);
    expect(pendingReport.status).toBe("review-pending");
    expect(pendingReport.readyToApply).toBe(false);
    expect(pendingReport.applyResult.acceptedPaths).toEqual(["notes/guide.md"]);
    expect(pendingReport.applyResult.appliedPaths).toEqual(["notes/guide.md"]);
    expect(pendingReport.applyResult.pendingPaths).toEqual(["app.ts", "lib/util.ts"]);
    expect(pendingReport.applyResult.untouchedFiles.map(file => [file.path, file.reason])).toEqual([
      ["app.ts", "pending"], ["lib/util.ts", "pending"],
    ]);
    expect(pendingReport.files[1]).toMatchObject({ decision: null, status: "pending" });

    // All rejected.
    const allRejected = baseOptions();
    allRejected.review.decisions = allRejected.proposal.files.map(file => ({ path: file.path, decision: "reject" as const }));
    const allRejectedReport = evaluatePatchReview(allRejected);
    expect(allRejectedReport.status).toBe("all-rejected");
    expect(allRejectedReport.applyResult.appliedPaths).toEqual([]);
    expect(allRejectedReport.undoPlan.available).toBe(false);
  });

  it("computes multiple context-separated hunks and handles omitted currentFiles as base snapshots", () => {
    const lines = Array.from({ length: 12 }, (_value, index) => `l${index + 1}`);
    const proposed = [...lines];
    proposed[2] = "L3";
    proposed[9] = "L10";
    const report = evaluatePatchReview({
      roots: [{ id: "r", path: "src" }],
      proposal: {
        files: [{ path: "multi.txt", root: "r", baseRevision: "m1", baseText: lines.join("\n"), proposedText: proposed.join("\n") }],
        writeGrant: { granted: true },
      },
      review: { now: "2026-12-19T12:00:00Z", decisions: [{ path: "multi.txt", decision: "accept" }] },
    });
    expect(report.files[0].status).toBe("accepted");
    expect(report.files[0].currentRevision).toBe("m1");
    expect(report.files[0].hunks).toEqual([
      {
        index: 0, oldStart: 1, oldCount: 5, newStart: 1, newCount: 5,
        oldText: "l3", newText: "L3",
        preview: "@@ -1,5 +1,5 @@\n l1\n l2\n-l3\n+L3\n l4\n l5",
      },
      {
        index: 1, oldStart: 8, oldCount: 5, newStart: 8, newCount: 5,
        oldText: "l10", newText: "L10",
        preview: "@@ -8,5 +8,5 @@\n l8\n l9\n-l10\n+L10\n l11\n l12",
      },
    ]);
    expect(report.applyResult.appliedPaths).toEqual(["multi.txt"]);
    expect(report.applyResult.files[0]).toMatchObject({
      text: proposed.join("\n"), beforeText: lines.join("\n"), revision: "m1",
    });
  });

  it("validates arguments, roots, proposal/grant structures, decisions, currentFiles and exposes the read-class tool", async () => {
    const valid = (): PatchReviewOptions => baseOptions();
    const file = baseOptions().proposal.files[0];
    const current = baseOptions().review.currentFiles![0];
    const withRoots = (value: unknown): (() => unknown) => () => evaluatePatchReview({ ...valid(), roots: value as never });
    const withProposal = (value: unknown): (() => unknown) => () => evaluatePatchReview({ ...valid(), proposal: value as never });
    const withFile = (value: unknown): (() => unknown) => () => evaluatePatchReview({ ...valid(), proposal: { ...valid().proposal, files: [value as never] } });
    const withReview = (value: unknown): (() => unknown) => () => evaluatePatchReview({ ...valid(), review: value as never });
    const withCurrent = (value: unknown): (() => unknown) => () => evaluatePatchReview({ ...valid(), review: { ...valid().review, currentFiles: [value as never] } });

    expect(() => evaluatePatchReview(null as never)).toThrow(/must be an object/);
    expect(withRoots([])).toThrow(/roots must be an array/);
    expect(withRoots(Array(51).fill({ id: "r", path: "p" }))).toThrow(/roots must be an array/);
    expect(withRoots([null])).toThrow(/roots\[0\] must be an object/);
    expect(withRoots([{ id: "", path: "p" }])).toThrow(/roots\[0\]\.id/);
    expect(withRoots([{ id: "r", path: "p" }, { id: "r", path: "q" }])).toThrow(/Duplicate root id/);
    expect(withRoots([{ id: "r", path: "" }])).toThrow(/roots\[0\]\.path/);
    expect(withRoots([{ id: "r", path: "/abs" }])).toThrow(/relative POSIX directory path/);
    expect(withRoots([{ id: "r", path: "a\\b" }])).toThrow(/relative POSIX directory path/);
    expect(withRoots([{ id: "r", path: "C:/x" }])).toThrow(/relative POSIX directory path/);
    expect(withRoots([{ id: "r", path: "a//b" }])).toThrow(/normalized relative directory path/);
    expect(withRoots([{ id: "r", path: "../x" }])).toThrow(/normalized relative directory path/);
    expect(withRoots([{ id: "r", path: "p" }, { id: "s", path: "p" }])).toThrow(/Duplicate root path/);
    expect(withRoots([{ id: "r", path: "p", label: "" }])).toThrow(/roots\[0\]\.label/);

    expect(withProposal(null)).toThrow(/proposal must be an object/);
    expect(withProposal({ ...valid().proposal, id: "" })).toThrow(/proposal\.id/);
    expect(withProposal({ ...valid().proposal, title: "" })).toThrow(/proposal\.title/);
    expect(withProposal({ ...valid().proposal, createdAt: "not-a-date" })).toThrow(/proposal\.createdAt must be a parseable date/);
    expect(withProposal({ ...valid().proposal, files: [] })).toThrow(/proposal\.files must be an array/);
    expect(withProposal({ ...valid().proposal, files: Array(501).fill({}) })).toThrow(/proposal\.files must be an array/);
    expect(withFile(null)).toThrow(/proposal\.files\[0\] must be an object/);
    expect(withFile({ ...file, path: "" })).toThrow(/proposal\.files\[0\]\.path/);
    expect(withProposal({ ...valid().proposal, files: [file, file] })).toThrow(/Duplicate proposal file path/);
    expect(withFile({ ...file, root: "" })).toThrow(/proposal\.files\[0\]\.root/);
    expect(withFile({ ...file, root: "missing" })).toThrow(/references unknown root/);
    expect(withFile({ ...file, baseRevision: "" })).toThrow(/baseRevision/);
    expect(withFile({ ...file, baseText: 5 })).toThrow(/baseText must be a string/);
    expect(withFile({ ...file, baseText: "x".repeat(2_000_001) })).toThrow(/baseText is limited to 2000000/);
    expect(withFile({ ...file, proposedText: 5 })).toThrow(/proposedText must be a string/);
    expect(withFile({ ...file, proposedText: "x".repeat(2_000_001) })).toThrow(/proposedText is limited to 2000000/);
    expect(withFile({ ...file, proposedText: file.baseText })).toThrow(/proposedText must differ from baseText/);

    expect(withProposal({ ...valid().proposal, searchGrant: null })).toThrow(/proposal\.searchGrant must be an object/);
    expect(withProposal({ ...valid().proposal, searchGrant: { granted: "yes" } })).toThrow(/searchGrant\.granted must be a boolean/);
    expect(withProposal({ ...valid().proposal, searchGrant: { granted: true, expiresAt: "bad" } })).toThrow(/searchGrant\.expiresAt must be a parseable date/);
    expect(withProposal({ ...valid().proposal, searchGrant: { granted: true, rootIds: "vault" } })).toThrow(/searchGrant\.rootIds must be an array/);
    expect(withProposal({ ...valid().proposal, searchGrant: { granted: true, rootIds: Array(51).fill("vault") } })).toThrow(/searchGrant\.rootIds must be an array/);
    expect(withProposal({ ...valid().proposal, searchGrant: { granted: true, rootIds: ["missing"] } })).toThrow(/references unknown root "missing"/);
    expect(withProposal({ ...valid().proposal, searchGrant: { granted: true, rootIds: ["vault", "vault"] } })).toThrow(/Duplicate root id "vault" in proposal\.searchGrant\.rootIds/);
    expect(withProposal({ ...valid().proposal, searchGrant: { granted: true, rootIds: [""] } })).toThrow(/rootIds\[0\]/);
    expect(withProposal({ ...valid().proposal, writeGrant: { granted: "no" } })).toThrow(/writeGrant\.granted must be a boolean/);
    expect(withProposal({ ...valid().proposal, writeGrant: { granted: true, expiresAt: "bad" } })).toThrow(/writeGrant\.expiresAt/);

    expect(withReview(null)).toThrow(/review must be an object/);
    expect(withReview({ ...valid().review, now: "bad" })).toThrow(/review\.now must be a parseable date/);
    expect(withReview({ ...valid().review, decisions: "x" })).toThrow(/review\.decisions must be an array/);
    expect(withReview({ ...valid().review, decisions: Array(501).fill({}) })).toThrow(/review\.decisions must be an array/);
    expect(withReview({ ...valid().review, decisions: [null] })).toThrow(/review\.decisions\[0\] must be an object/);
    expect(withReview({ ...valid().review, decisions: [{ path: "", decision: "accept" }] })).toThrow(/decisions\[0\]\.path/);
    expect(withReview({ ...valid().review, decisions: [{ path: "missing", decision: "accept" }] })).toThrow(/references file "missing" which is not in proposal\.files/);
    expect(withReview({ ...valid().review, decisions: [{ path: "app.ts", decision: "accept" }, { path: "app.ts", decision: "reject" }] })).toThrow(/Duplicate review decision/);
    expect(withReview({ ...valid().review, decisions: [{ path: "app.ts", decision: "maybe" }] })).toThrow(/decisions\[0\]\.decision must be accept or reject/);
    expect(withReview({ ...valid().review, currentFiles: "x" })).toThrow(/review\.currentFiles must be an array/);
    expect(withReview({ ...valid().review, currentFiles: Array(2001).fill({}) })).toThrow(/review\.currentFiles must be an array/);
    expect(withCurrent(null)).toThrow(/currentFiles\[0\] must be an object/);
    expect(withCurrent({ ...current, path: "" })).toThrow(/currentFiles\[0\]\.path/);
    expect(withCurrent({ ...current, root: "missing" })).toThrow(/references unknown root/);
    expect(withCurrent({ ...current, revision: "" })).toThrow(/currentFiles\[0\]\.revision/);
    expect(withCurrent({ ...current, text: 5 })).toThrow(/currentFiles\[0\]\.text must be a string/);
    expect(withCurrent({ ...current, text: "x".repeat(2_000_001) })).toThrow(/limited to 2000000/);
    expect(withCurrent({ ...current, path: "../escape.md" })).toThrow(/currentFiles\[0\]\.path is invalid for current files: Path "\.\.\/escape\.md" escapes root "vault"/);
    expect(withReview({
      ...valid().review,
      currentFiles: [current, { ...current, path: "notes/./guide.md" }],
    })).toThrow(/Duplicate current file path "notes\/\.\/guide\.md" under root "vault"/);

    const tool = patchReviewTool();
    expect(tool.name).toBe("app__run_patch_review");
    expect(tool.description).toMatch(/Never reads\/writes files, connects to an editor or applies patches/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; applyResult: { appliedPaths: string[] } };
    expect(output.status).toBe("ready");
    expect(output.applyResult.appliedPaths).toEqual(["notes/guide.md", "app.ts"]);
  });
});
