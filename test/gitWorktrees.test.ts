import { describe, expect, it } from "vitest";
import {
  evaluateGitWorktrees,
  gitWorktreesTool,
  type GitWorktreeOptions,
} from "../app/main/services/workflows/gitWorktrees";

function baseOptions(): GitWorktreeOptions {
  return {
    repository: {
      root: "/home/dev/repo",
      currentBranch: "main",
      head: "h-main",
      unsavedTabs: [],
      activeRuns: [],
      existingWorktrees: [{ path: "/home/dev/repo", branch: "main", head: "h-main", locked: false }],
      branchChange: { targetBranch: "feature/x" },
    },
    remotes: [
      {
        name: "origin", url: "https://github.com/org/repo.git", credentialHelper: "manager",
        lastFetch: { at: "2026-12-19T08:00:00Z", ok: true },
        incoming: [{ hash: "1111111", subject: "Incoming fix" }],
        outgoing: [{ hash: "2222222", subject: "Outgoing change" }],
      },
      {
        name: "upstream", url: "git@github.com:org/repo.git", credentialHelper: null,
        lastFetch: { at: "2026-12-18T00:00:00Z", ok: false },
        lastSuccessfulFetch: { at: "2026-12-17T00:00:00Z" },
        incoming: [], outgoing: [],
      },
    ],
    remoteWriteConfirmations: [{ remote: "origin", confirmed: true }],
    worktreeRequests: [
      { id: "wt-feature", path: "/home/dev/worktrees/feature", branch: "feature/x", createBranch: false },
    ],
    mergeRequests: [
      {
        id: "merge-cpp", path: "src/main.cpp",
        baseText: "line1\nline2\nline3\nline4", oursText: "line1-ours\nline2\nline3\nline4", theirsText: "line1\nline2\nline3\nline4-theirs",
      },
    ],
    largeFileChecks: [
      { path: "small.txt", sizeBytes: 100, storage: "regular-blob" },
      {
        path: "mesh.vtu", sizeBytes: 20_000_000, storage: "lfs-pointer",
        pointerOid: "oid-sha256", pointerDeclaredSize: 20_000_000, lfsObjectUploaded: true,
      },
    ],
  };
}

describe("Git remotes and worktrees planner", () => {
  it("verifies credential helpers, last successful fetch, incoming/outgoing previews, remote-write confirmation, branch guard, worktree preview, clean three-way merge and LFS checks", () => {
    const report = evaluateGitWorktrees(baseOptions());
    expect(report.version).toBe(1);
    expect(report.repository).toEqual({
      root: "/home/dev/repo", currentBranch: "main", head: "h-main",
      unsavedTabs: [], activeRuns: [],
      existingWorktrees: [{ path: "/home/dev/repo", branch: "main", head: "h-main", locked: false, prunable: false }],
    });
    expect(report.branchChangeGuard).toEqual({
      requested: true, fromBranch: "main", targetBranch: "feature/x", forceRequested: false, status: "allowed", allowed: true,
      forceCannotBypass: true,
      blockedBy: { unsavedTabs: [], activeRuns: [], worktreePaths: [], lockedPaths: [] },
      issues: [],
      note: 'Branch change from "main" to "feature/x" is not blocked by unsaved tabs, active runs or worktree occupancy; the planner does not switch branches.',
    });
    expect(report.worktreePlans).toEqual([
      {
        id: "wt-feature", path: "/home/dev/worktrees/feature", branch: "feature/x", createBranch: false, startPoint: null,
        status: "ready", commandPreview: "git -C '/home/dev/repo' worktree add '/home/dev/worktrees/feature' 'feature/x'",
        requiresConfirmation: true, confirmed: false, executionAllowed: false, issues: [],
      },
    ]);
    expect(report.mergeFiles).toEqual([
      {
        id: "merge-cpp", path: "src/main.cpp", binary: false, status: "clean-merge", clean: true,
        requiresManualResolution: false, conflictCount: 0, automaticClusters: 2,
        mergedText: "line1-ours\nline2\nline3\nline4-theirs", conflicts: [],
        lineCounts: { base: 4, ours: 4, theirs: 4 }, issues: [],
      },
    ]);
    expect(report.mergeSummary).toEqual({ files: 1, clean: 1, conflicted: 0, binaryConflicts: 0, totalConflicts: 0, passed: true });
    expect(report.largeFiles).toEqual([
      {
        path: "small.txt", sizeBytes: 100, storage: "regular-blob", thresholdBytes: 5_000_000, exceedsThreshold: false,
        pointerOid: null, pointerDeclaredSize: null, lfsObjectUploaded: null, status: "ok", issues: [],
      },
      {
        path: "mesh.vtu", sizeBytes: 20_000_000, storage: "lfs-pointer", thresholdBytes: 5_000_000, exceedsThreshold: true,
        pointerOid: "oid-sha256", pointerDeclaredSize: 20_000_000, lfsObjectUploaded: true, status: "lfs-ok", issues: [],
      },
    ]);
    expect(report.largeFileSummary).toEqual({
      thresholdBytes: 5_000_000, files: 2, ok: 1, largeBlobs: 0, lfsOk: 1, lfsIssues: 0, passed: true,
    });
    expect(report.remotes).toHaveLength(2);
    const [origin, upstream] = report.remotes;
    expect(origin).toEqual({
      name: "origin", url: "https://github.com/org/repo.git", transport: "http", credentialHelper: "manager",
      credential: { accepted: true, inlineCredentials: false, requiresHelper: true, issues: [] },
      lastFetch: {
        lastAttempt: { at: "2026-12-19T08:00:00Z", ok: true },
        lastSuccessful: { at: "2026-12-19T08:00:00Z" },
        hasSuccessfulFetch: true,
        note: "Last successful fetch at 2026-12-19T08:00:00Z.",
      },
      incoming: [{ hash: "1111111", subject: "Incoming fix" }],
      outgoing: [{ hash: "2222222", subject: "Outgoing change" }],
      incomingCount: 1, outgoingCount: 1,
      previewSummary: 'Remote "origin": 1 incoming commit(s) to fetch, 1 outgoing commit(s) to push; Last successful fetch at 2026-12-19T08:00:00Z.',
      fetchPlan: {
        remote: "origin", requiresNetwork: true, requiresCredentialHelper: true, confirmed: false, executionAllowed: false,
        note: 'Fetch from remote "origin" was not executed; it requires network access through the configured system credential helper.',
      },
      pushPlan: {
        remote: "origin", outgoingCount: 1, requiresConfirmation: true, confirmed: true,
        status: "confirmed-not-executed", executionAllowed: false,
        note: 'Remote-write confirmation recorded for remote "origin"; the push remains a user action and was not executed.',
      },
    });
    expect(upstream).toMatchObject({
      name: "upstream", url: "git@github.com:org/repo.git", transport: "ssh", credentialHelper: null,
      credential: { accepted: true, inlineCredentials: false, requiresHelper: false, issues: [] },
      lastFetch: {
        lastAttempt: { at: "2026-12-18T00:00:00Z", ok: false },
        lastSuccessful: { at: "2026-12-17T00:00:00Z" },
        hasSuccessfulFetch: true,
        note: "Last successful fetch at 2026-12-17T00:00:00Z. Latest fetch attempt at 2026-12-18T00:00:00Z failed; remote-tracking refs may be stale.",
      },
      incomingCount: 0, outgoingCount: 0,
      previewSummary: 'Remote "upstream": 0 incoming commit(s) to fetch, 0 outgoing commit(s) to push; Last successful fetch at 2026-12-17T00:00:00Z. Latest fetch attempt at 2026-12-18T00:00:00Z failed; remote-tracking refs may be stale.',
      fetchPlan: {
        remote: "upstream", requiresNetwork: true, requiresCredentialHelper: false, confirmed: false, executionAllowed: false,
        note: 'Fetch from remote "upstream" was not executed; it requires network access.',
      },
      pushPlan: {
        remote: "upstream", outgoingCount: 0, requiresConfirmation: false, confirmed: false,
        status: "nothing-to-push", executionAllowed: false,
        note: 'No outgoing commits for remote "upstream"; nothing to push.',
      },
    });
    expect(report.interruptedPush).toBeNull();
    expect(report.summary).toEqual({
      root: "/home/dev/repo", currentBranch: "main", branchChangeStatus: "allowed",
      worktreeRequests: 1, readyWorktrees: 1, worktreeConflicts: 0,
      mergeFiles: 1, mergeConflicts: 0, binaryConflicts: 0, mergeClean: true,
      largeFiles: 2, largeFileIssues: 0,
      remotes: 2, incomingTotal: 1, outgoingTotal: 1, awaitingPushConfirmations: 0,
      interruptionOutcome: null, retryOffered: null, blockerCount: 0,
    });
    expect(report.status).toBe("ready");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('Git repository plan at "/home/dev/repo" (branch "main", head h-main): 2 remote(s) (1 incoming, 1 outgoing), 0 push(es) awaiting remote-write confirmation; branch change allowed; 1/1 worktree plan(s) ready; 1 merge file(s) (1 clean, 0 conflicted, 0 binary, 0 conflict hunk(s)); 2 large-file check(s) (0 with issues); interrupted push outcome none; status ready.');
    expect(report.findings).toContain('Branch change guard: from "main" to "feature/x", forceRequested=false, status allowed, allowed=true, forceCannotBypass=true; blocked by unsaved tabs [none], active runs [none], worktrees [none], locked [none]. Branch change from "main" to "feature/x" is not blocked by unsaved tabs, active runs or worktree occupancy; the planner does not switch branches.');
    expect(report.findings).toContain('Worktree "wt-feature": path "/home/dev/worktrees/feature", branch "feature/x", createBranch=false, startPoint=none, status ready, requiresConfirmation=true, confirmed=false, executionAllowed=false. Command preview: git -C \'/home/dev/repo\' worktree add \'/home/dev/worktrees/feature\' \'feature/x\'');
    expect(report.findings).toContain('Three-way merge summary: 1 file(s), 1 clean, 0 conflicted, 0 binary conflict(s), 0 conflict hunk(s), passed=true.');
    expect(report.findings).toContain('Merge "src/main.cpp" (merge-cpp): status clean-merge, binary=false, conflictCount=0, automaticClusters=2, lineCounts base/ours/theirs 4/4/4, requiresManualResolution=false. Merged text length 35 character(s).');
    expect(report.findings).toContain('Large-file summary: threshold 5000000 byte(s), 2 file(s), 1 ok, 0 large blob(s) not in LFS, 1 LFS ok, 0 LFS issue(s), passed=true.');
    expect(report.findings).toContain('Remote "origin": url "https://github.com/org/repo.git", transport http, credential helper manager, requiresHelper=true, inlineCredentials=false, accepted=true.');
    expect(report.findings).toContain('Remote "origin" fetch history: last attempt 2026-12-19T08:00:00Z ok=true, lastSuccessful 2026-12-19T08:00:00Z, hasSuccessful=true. Last successful fetch at 2026-12-19T08:00:00Z.');
    expect(report.findings).toContain('Remote "origin" incoming commit 1111111: Incoming fix');
    expect(report.findings).toContain('Remote "origin" outgoing commit 2222222: Outgoing change');
    expect(report.findings).toContain('No interrupted push recorded; push recovery reconciliation was not evaluated.');
    expect(report.findings).toContain("Read-only plan: no git command, credential helper, network fetch, push, worktree add/remove, merge write, large-file migration or lock cleanup ran; remote writes require explicit confirmation and nothing is executed or written (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/Repository root must be an absolute POSIX path/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied snapshots/);
    expect(report.exclusions.join(" ")).toMatch(/No Git command execution/);
  });

  it("flags dirty tabs/active runs/locked worktree branch switch, embedded credentials with redacted URL, conflicted and binary merges, large blobs, broken LFS pointers and divergent interrupted push", () => {
    const options = baseOptions();
    options.repository = {
      root: "/home/dev/repo", currentBranch: "main", head: "h-main",
      unsavedTabs: [{ id: "tab-1", path: "/home/dev/repo/a.kkss", reason: "unsaved edits" }],
      activeRuns: [{ id: "run-9", kind: "solve" }],
      existingWorktrees: [
        { path: "/home/dev/repo", branch: "main", head: "h-main", locked: true },
        { path: "/home/dev/worktrees/other", branch: "feature/x", head: "h-fx", prunable: true },
      ],
      branchChange: { targetBranch: "feature/x", force: true },
    };
    options.remotes = [
      {
        name: "origin", url: "https://token:secret@github.com/org/repo.git", credentialHelper: null,
        lastFetch: { at: "2026-12-19T09:00:00Z", ok: false },
        outgoing: [{ hash: "abc1234", subject: "Push me" }],
      },
      { name: "mirror", url: "ftp://example.com/repo", credentialHelper: "store", lastFetch: null, incoming: [], outgoing: [] },
    ];
    options.remoteWriteConfirmations = [];
    options.worktreeRequests = [
      { id: "wt-a", path: "/home/dev/worktrees/a", branch: "feature/x" },
      { id: "wt-b", path: "/home/dev/worktrees/b", branch: "new-branch", createBranch: true, startPoint: "main" },
    ];
    options.mergeRequests = [
      {
        id: "conflict", path: "src/conflict.cpp",
        baseText: "a\nb\nc", oursText: "a\nB-ours\nc", theirsText: "a\nB-theirs\nc",
      },
      { id: "binary", path: "assets/logo.png", baseText: "base", oursText: "ours", theirsText: "theirs", binary: true },
    ];
    options.largeFileChecks = [
      { path: "data/big.bin", sizeBytes: 6_000_000, storage: "regular-blob" },
      { path: "data/ok.txt", sizeBytes: 1000, storage: "regular-blob" },
      { path: "meshes/big.vtu", sizeBytes: 10_000_000, storage: "lfs-pointer", pointerDeclaredSize: 9_000_000, lfsObjectUploaded: false },
    ];
    options.interruptedPush = {
      remote: "origin", branch: "feature/push", localHead: "head-local",
      remoteRefBefore: "old-ref", remoteRefAfter: "new-other", remoteStatus: "reachable", lockFilePresent: false,
    };
    const report = evaluateGitWorktrees(options);
    expect(report.branchChangeGuard).toEqual({
      requested: true, fromBranch: "main", targetBranch: "feature/x", forceRequested: true, status: "blocked", allowed: false,
      forceCannotBypass: true,
      blockedBy: {
        unsavedTabs: [{ id: "tab-1", path: "/home/dev/repo/a.kkss" }],
        activeRuns: [{ id: "run-9" }],
        worktreePaths: ["/home/dev/worktrees/other"],
        lockedPaths: ["/home/dev/repo"],
      },
      issues: [
        'Unsaved tab "tab-1" ("/home/dev/repo/a.kkss") blocks switching to branch "feature/x".',
        'Active run "run-9" blocks switching to branch "feature/x".',
        'Branch "feature/x" is already checked out in worktree "/home/dev/worktrees/other".',
        'Current worktree "/home/dev/repo" is locked; unlock it before switching branches.',
      ],
      note: 'Branch change to "feature/x" is blocked; resolve the listed items before switching (force cannot bypass unsaved tabs, active runs or worktree occupancy in this guard).',
    });
    expect(report.remotes[0].url).toBe("https://<credentials>@github.com/org/repo.git");
    expect(report.remotes[0].credential).toEqual({
      accepted: false, inlineCredentials: true, requiresHelper: true,
      issues: [
        'Remote "origin" URL embeds credentials (redacted: https://<credentials>@github.com/org/repo.git); remove them and use a system credential helper.',
        'HTTP(S) remote "origin" (https://<credentials>@github.com/org/repo.git) has no system credential helper configured; embedded URL credentials are refused.',
      ],
    });
    expect(report.remotes[0].lastFetch).toEqual({
      lastAttempt: { at: "2026-12-19T09:00:00Z", ok: false }, lastSuccessful: null, hasSuccessfulFetch: false,
      note: "No successful fetch recorded; latest attempt at 2026-12-19T09:00:00Z failed.",
    });
    expect(report.remotes[0].pushPlan).toEqual({
      remote: "origin", outgoingCount: 1, requiresConfirmation: true, confirmed: false,
      status: "awaiting-confirmation", executionAllowed: false,
      note: 'Push to remote "origin" requires explicit user confirmation for remote writes; no push was executed.',
    });
    expect(report.remotes[1]).toMatchObject({
      name: "mirror", url: "ftp://example.com/repo", transport: "other", credentialHelper: "store",
      credential: {
        accepted: false, inlineCredentials: false, requiresHelper: false,
        issues: ['Remote "mirror" URL (ftp://example.com/repo) has an unrecognized transport; use an http(s), ssh or file URL with a system credential helper where needed.'],
      },
      lastFetch: {
        lastAttempt: null, lastSuccessful: null, hasSuccessfulFetch: false,
        note: "No successful fetch recorded; remote-tracking refs may be stale.",
      },
      pushPlan: {
        remote: "mirror", outgoingCount: 0, requiresConfirmation: false, confirmed: false,
        status: "nothing-to-push", executionAllowed: false,
        note: 'No outgoing commits for remote "mirror"; nothing to push.',
      },
    });
    expect(JSON.stringify(report)).not.toContain("token:secret");
    expect(report.worktreePlans).toEqual([
      {
        id: "wt-a", path: "/home/dev/worktrees/a", branch: "feature/x", createBranch: false, startPoint: null,
        status: "conflict", commandPreview: "git -C '/home/dev/repo' worktree add '/home/dev/worktrees/a' 'feature/x'",
        requiresConfirmation: true, confirmed: false, executionAllowed: false,
        issues: ['Branch "feature/x" is already checked out in worktree "/home/dev/worktrees/other"; Git refuses the same branch in two worktrees.'],
      },
      {
        id: "wt-b", path: "/home/dev/worktrees/b", branch: "new-branch", createBranch: true, startPoint: "main",
        status: "ready", commandPreview: "git -C '/home/dev/repo' worktree add -b 'new-branch' '/home/dev/worktrees/b' 'main'",
        requiresConfirmation: true, confirmed: false, executionAllowed: false, issues: [],
      },
    ]);
    expect(report.mergeFiles[0]).toEqual({
      id: "conflict", path: "src/conflict.cpp", binary: false, status: "conflicts", clean: false,
      requiresManualResolution: true, conflictCount: 1, automaticClusters: 0,
      mergedText: "a\n<<<<<<< ours\nB-ours\n=======\nB-theirs\n>>>>>>> theirs\nc",
      conflicts: [{ index: 1, baseLines: ["b"], oursLines: ["B-ours"], theirsLines: ["B-theirs"] }],
      lineCounts: { base: 3, ours: 3, theirs: 3 },
      issues: ['File "src/conflict.cpp" has 1 conflict hunk(s); resolve the marked blocks manually.'],
    });
    expect(report.mergeFiles[1]).toEqual({
      id: "binary", path: "assets/logo.png", binary: true, status: "binary-conflict", clean: false,
      requiresManualResolution: true, conflictCount: 0, automaticClusters: 0, mergedText: null, conflicts: [],
      lineCounts: { base: 1, ours: 1, theirs: 1 },
      issues: ['Binary file "assets/logo.png" cannot be line-merged; choose ours/theirs and regenerate the binary manually.'],
    });
    expect(report.mergeSummary).toEqual({ files: 2, clean: 0, conflicted: 1, binaryConflicts: 1, totalConflicts: 1, passed: false });
    expect(report.largeFiles[0]).toEqual({
      path: "data/big.bin", sizeBytes: 6_000_000, storage: "regular-blob", thresholdBytes: 5_000_000, exceedsThreshold: true,
      pointerOid: null, pointerDeclaredSize: null, lfsObjectUploaded: null, status: "large-blob-not-lfs",
      issues: ['Large file "data/big.bin" (6000000 bytes) exceeds the 5000000-byte threshold and is stored as a regular blob; move it to Git LFS or keep it out of the repository.'],
    });
    expect(report.largeFiles[1]).toMatchObject({ path: "data/ok.txt", status: "ok", exceedsThreshold: false, issues: [] });
    expect(report.largeFiles[2]).toEqual({
      path: "meshes/big.vtu", sizeBytes: 10_000_000, storage: "lfs-pointer", thresholdBytes: 5_000_000, exceedsThreshold: true,
      pointerOid: null, pointerDeclaredSize: 9_000_000, lfsObjectUploaded: false, status: "lfs-issue",
      issues: [
        'LFS pointer for "meshes/big.vtu" is missing its object OID.',
        'LFS pointer declared size 9000000 differs from actual object size 10000000.',
        'LFS object for "meshes/big.vtu" has not been uploaded to the remote; pushing the pointer would leave a broken reference.',
      ],
    });
    expect(report.largeFileSummary).toEqual({
      thresholdBytes: 5_000_000, files: 3, ok: 1, largeBlobs: 1, lfsOk: 0, lfsIssues: 1, passed: false,
    });
    expect(report.interruptedPush).toEqual({
      remote: "origin", branch: "feature/push", localHead: "head-local",
      remoteRefBefore: "old-ref", remoteRefAfter: "new-other", remoteStatus: "reachable", lockFilePresent: false,
      outcome: "remote-diverged", recommendation: "fetch-and-review-remote", retryOffered: false,
      retryPlan: {
        offered: false, requiresConfirmation: true, confirmed: false, executionAllowed: false,
        note: "Retry is not offered: fetch-and-review-remote. Reconcile remote state before any push; nothing was executed.",
      },
      issues: ['Remote "origin" branch "feature/push" is at new-other while local head is head-local; fetch and review before pushing.'],
    });
    expect(report.status).toBe("blocked");
    expect(report.summary).toMatchObject({
      branchChangeStatus: "blocked", worktreeRequests: 2, readyWorktrees: 1, worktreeConflicts: 1,
      mergeFiles: 2, mergeConflicts: 1, binaryConflicts: 1, mergeClean: false,
      largeFiles: 3, largeFileIssues: 2, remotes: 2, incomingTotal: 0, outgoingTotal: 1, awaitingPushConfirmations: 1,
      interruptionOutcome: "remote-diverged", retryOffered: false,
    });
    expect(report.summary.blockerCount).toBe(report.blockers.length);
    expect(report.blockers).toContain('Branch change to "feature/x": Unsaved tab "tab-1" ("/home/dev/repo/a.kkss") blocks switching to branch "feature/x". Active run "run-9" blocks switching to branch "feature/x". Branch "feature/x" is already checked out in worktree "/home/dev/worktrees/other". Current worktree "/home/dev/repo" is locked; unlock it before switching branches.');
    expect(report.blockers).toContain('Worktree "wt-a": Branch "feature/x" is already checked out in worktree "/home/dev/worktrees/other"; Git refuses the same branch in two worktrees.');
    expect(report.blockers).toContain('Merge "src/conflict.cpp": File "src/conflict.cpp" has 1 conflict hunk(s); resolve the marked blocks manually.');
    expect(report.blockers).toContain('Merge "assets/logo.png": Binary file "assets/logo.png" cannot be line-merged; choose ours/theirs and regenerate the binary manually.');
    expect(report.blockers).toContain('Large file "data/big.bin": Large file "data/big.bin" (6000000 bytes) exceeds the 5000000-byte threshold and is stored as a regular blob; move it to Git LFS or keep it out of the repository.');
    expect(report.blockers).toContain('Remote "origin": HTTP(S) remote "origin" (https://<credentials>@github.com/org/repo.git) has no system credential helper configured; embedded URL credentials are refused.');
    expect(report.blockers).toContain('Remote "mirror": Remote "mirror" URL (ftp://example.com/repo) has an unrecognized transport; use an http(s), ssh or file URL with a system credential helper where needed.');
    expect(report.blockers).toContain('Interrupted push: Remote "origin" branch "feature/push" is at new-other while local head is head-local; fetch and review before pushing.');
    expect(report.findings).toContain('Interrupted push to remote "origin", branch "feature/push", local head head-local: remote before old-ref after new-other, remoteStatus=reachable, lockFilePresent=false; outcome remote-diverged, recommendation fetch-and-review-remote, retryOffered=false. Retry plan: requiresConfirmation=true, confirmed=false, executionAllowed=false. Retry is not offered: fetch-and-review-remote. Reconcile remote state before any push; nothing was executed.');
    expect(report.findings.some(line => line.includes('Remote "origin"') && line.includes("token:secret"))).toBe(false);
  });

  it("handles interrupted-push outcomes (applied, not-applied retry, stale lock, indeterminate), awaiting push confirmation, already-on-branch, token-query redaction and longest worktree createBranch rules", () => {
    const withInterruption = (interruptedPush: GitWorktreeOptions["interruptedPush"]) => evaluateGitWorktrees({ ...baseOptions(), interruptedPush });
    const baseAttempt = { remote: "origin", branch: "main", localHead: "h-main", remoteStatus: "reachable" as const, lockFilePresent: false };

    const applied = withInterruption({ ...baseAttempt, remoteRefBefore: "old-ref", remoteRefAfter: "h-main" });
    expect(applied.interruptedPush).toMatchObject({
      outcome: "applied", recommendation: "verify-remote-ref-no-retry", retryOffered: false, issues: [],
      retryPlan: {
        offered: false, requiresConfirmation: true, confirmed: false, executionAllowed: false,
        note: "Retry is not offered: verify-remote-ref-no-retry. Reconcile remote state before any push; nothing was executed.",
      },
    });
    expect(applied.status).toBe("ready");
    expect(applied.summary).toMatchObject({ interruptionOutcome: "applied", retryOffered: false, blockerCount: 0 });

    const alreadyApplied = withInterruption({ ...baseAttempt, remoteRefBefore: "h-main", remoteRefAfter: "h-main" });
    expect(alreadyApplied.interruptedPush).toMatchObject({ outcome: "applied", retryOffered: false });

    const notApplied = withInterruption({ ...baseAttempt, remoteRefBefore: "old-ref", remoteRefAfter: "old-ref" });
    expect(notApplied.interruptedPush).toMatchObject({
      outcome: "not-applied", recommendation: "offer-reviewed-retry", retryOffered: true, issues: [],
      retryPlan: {
        offered: true, requiresConfirmation: true, confirmed: false, executionAllowed: false,
        note: "A retry may be offered only after explicit user confirmation; it was not executed.",
      },
    });
    expect(notApplied.status).toBe("awaiting-confirmation");
    expect(notApplied.summary).toMatchObject({ interruptionOutcome: "not-applied", retryOffered: true, blockerCount: 0 });

    const staleLock = withInterruption({ ...baseAttempt, remoteRefBefore: "old-ref", remoteRefAfter: "old-ref", lockFilePresent: true });
    expect(staleLock.interruptedPush).toMatchObject({
      outcome: "not-applied", recommendation: "inspect-stale-lock", retryOffered: false, lockFilePresent: true,
      issues: ["A stale lock file is present after the interrupted push; inspect and remove it before retrying or running further Git operations."],
      retryPlan: {
        offered: false, requiresConfirmation: true, confirmed: false, executionAllowed: false,
        note: "Retry is not offered: inspect-stale-lock. Reconcile remote state before any push; nothing was executed.",
      },
    });
    expect(staleLock.status).toBe("blocked");
    expect(staleLock.blockers).toContain('Interrupted push: A stale lock file is present after the interrupted push; inspect and remove it before retrying or running further Git operations.');

    const unknown = withInterruption({ ...baseAttempt, remoteStatus: "unknown", remoteRefBefore: "old-ref", remoteRefAfter: "old-ref" });
    expect(unknown.interruptedPush).toMatchObject({
      outcome: "indeterminate", recommendation: "reconcile-remote-ref", retryOffered: false,
      issues: ['Remote "origin" status is "unknown"; reconcile the remote ref before deciding whether the push applied.'],
    });
    expect(unknown.status).toBe("blocked");

    const unreachable = withInterruption({ ...baseAttempt, remoteStatus: "unreachable", remoteRefBefore: "old-ref", remoteRefAfter: "h-main" });
    expect(unreachable.interruptedPush).toMatchObject({
      outcome: "indeterminate", recommendation: "reconcile-remote-ref", retryOffered: false,
      issues: ['Remote "origin" status is "unreachable"; reconcile the remote ref before deciding whether the push applied.'],
    });

    const awaiting = evaluateGitWorktrees({ ...baseOptions(), remoteWriteConfirmations: [] });
    expect(awaiting.status).toBe("awaiting-confirmation");
    expect(awaiting.blockers).toEqual([]);
    expect(awaiting.summary).toMatchObject({ awaitingPushConfirmations: 1, blockerCount: 0 });
    expect(awaiting.remotes[0].pushPlan).toMatchObject({
      confirmed: false, status: "awaiting-confirmation", requiresConfirmation: true,
      note: 'Push to remote "origin" requires explicit user confirmation for remote writes; no push was executed.',
    });

    const alreadyOnBranch = evaluateGitWorktrees({
      ...baseOptions(),
      repository: { ...baseOptions().repository, branchChange: { targetBranch: "main", force: true } },
      worktreeRequests: [
        { id: "new-one", path: "/home/dev/worktrees/new-one", branch: "topic", createBranch: true, startPoint: "main" },
        { id: "dup", path: "/home/dev/worktrees/new-one", branch: "topic", createBranch: true },
      ],
    });
    expect(alreadyOnBranch.branchChangeGuard).toEqual({
      requested: true, fromBranch: "main", targetBranch: "main", forceRequested: true, status: "already-on-branch", allowed: false,
      forceCannotBypass: true,
      blockedBy: { unsavedTabs: [], activeRuns: [], worktreePaths: [], lockedPaths: [] },
      issues: ['Already on branch "main"; no branch change is planned.'],
      note: 'Already on branch "main"; no switch is needed.',
    });
    expect(alreadyOnBranch.blockers).toEqual([
      'Worktree "dup": Worktree path "/home/dev/worktrees/new-one" is requested more than once.',
      'Worktree "dup": Branch "topic" is requested by more than one worktree.',
    ]);
    expect(alreadyOnBranch.worktreePlans[0]).toMatchObject({
      status: "ready", commandPreview: "git -C '/home/dev/repo' worktree add -b 'topic' '/home/dev/worktrees/new-one' 'main'",
    });
    expect(alreadyOnBranch.worktreePlans[1].status).toBe("conflict");
    expect(alreadyOnBranch.worktreePlans[1].issues).toEqual([
      'Worktree path "/home/dev/worktrees/new-one" is requested more than once.',
      'Branch "topic" is requested by more than one worktree.',
    ]);
    expect(alreadyOnBranch.status).toBe("blocked");

    const notRequested = evaluateGitWorktrees({
      ...baseOptions(),
      repository: { root: "/home/dev/repo", currentBranch: "main", head: "h-main" },
      worktreeRequests: [],
      mergeRequests: [],
      largeFileChecks: [],
    });
    expect(notRequested.branchChangeGuard).toMatchObject({ requested: false, status: "not-requested", allowed: false, targetBranch: null });
    expect(notRequested.mergeSummary).toEqual({ files: 0, clean: 0, conflicted: 0, binaryConflicts: 0, totalConflicts: 0, passed: true });
    expect(notRequested.largeFiles).toEqual([]);
    expect(notRequested.findings).toContain("Branch change guard: not requested.");
    expect(notRequested.findings).toContain("No worktree additions requested.");

    const hiddenToken = evaluateGitWorktrees({
      ...baseOptions(),
      remotes: [{ name: "origin", url: "https://github.com/org/repo.git?token=supersecret&x=1", credentialHelper: "store" }],
      remoteWriteConfirmations: [], worktreeRequests: [], mergeRequests: [], largeFileChecks: [],
    });
    expect(hiddenToken.remotes[0].url).toBe("https://github.com/org/repo.git?token=***&x=1");
    expect(hiddenToken.remotes[0].credential.inlineCredentials).toBe(true);
    expect(hiddenToken.remotes[0].credential.issues).toEqual([
      'Remote "origin" URL embeds credentials (redacted: https://github.com/org/repo.git?token=***&x=1); remove them and use a system credential helper.',
    ]);
    expect(JSON.stringify(hiddenToken)).not.toContain("supersecret");
  });

  it("validates arguments, repository fields, remotes, confirmations, worktree/merge/large-file records, interruptedPush and exposes the read-class tool", async () => {
    const valid = (): GitWorktreeOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateGitWorktrees({ ...valid(), ...patch } as never);
    const withRepo = (patch: Record<string, unknown>): (() => unknown) => () => evaluateGitWorktrees({ ...valid(), repository: { ...valid().repository, ...patch } } as never);
    const withRemote = (patch: Record<string, unknown>): (() => unknown) => () => evaluateGitWorktrees({ ...valid(), remotes: [{ ...valid().remotes[0], ...patch }] } as never);
    const withWorktree = (entry: unknown): (() => unknown) => () => evaluateGitWorktrees({ ...valid(), worktreeRequests: [entry] } as never);
    const withMerge = (entry: unknown): (() => unknown) => () => evaluateGitWorktrees({ ...valid(), mergeRequests: [entry] } as never);
    const withLarge = (entry: unknown): (() => unknown) => () => evaluateGitWorktrees({ ...valid(), largeFileChecks: [entry] } as never);
    const withInterruption = (patch: Record<string, unknown>): (() => unknown) => () => evaluateGitWorktrees({
      ...valid(), interruptedPush: { remote: "origin", branch: "main", localHead: "h", remoteStatus: "reachable", remoteRefBefore: "old", remoteRefAfter: "old", ...patch },
    } as never);

    expect(() => evaluateGitWorktrees(null as never)).toThrow(/must be an object/);
    expect(withOpt({ repository: null })).toThrow(/repository must be an object/);
    expect(withRepo({ root: "relative" })).toThrow(/absolute POSIX path/);
    expect(withRepo({ root: "/a/../b" })).toThrow(/must not contain/);
    expect(withRepo({ currentBranch: "" })).toThrow(/repository\.currentBranch/);
    expect(withRepo({ head: "" })).toThrow(/repository\.head/);
    expect(withRepo({ unsavedTabs: "x" })).toThrow(/unsavedTabs must be an array of up to 500/);
    expect(withRepo({ unsavedTabs: Array(501).fill({ id: "a", path: "p" }) })).toThrow(/unsavedTabs must be an array of up to 500/);
    expect(withRepo({ unsavedTabs: [null] })).toThrow(/unsavedTabs\[0\] must be an object/);
    expect(withRepo({ unsavedTabs: [{ id: "", path: "p" }] })).toThrow(/unsavedTabs\[0\]\.id/);
    expect(withRepo({ unsavedTabs: [{ id: "a", path: "" }] })).toThrow(/unsavedTabs\[0\]\.path/);
    expect(withRepo({ unsavedTabs: [{ id: "a", path: "p", reason: "" }] })).toThrow(/unsavedTabs\[0\]\.reason/);
    expect(withRepo({ activeRuns: "x" })).toThrow(/activeRuns must be an array of up to 500/);
    expect(withRepo({ activeRuns: [null] })).toThrow(/activeRuns\[0\] must be an object/);
    expect(withRepo({ activeRuns: [{ id: "" }] })).toThrow(/activeRuns\[0\]\.id/);
    expect(withRepo({ activeRuns: [{ id: "r", kind: "" }] })).toThrow(/activeRuns\[0\]\.kind/);
    expect(withRepo({ existingWorktrees: "x" })).toThrow(/existingWorktrees must be an array of up to 500/);
    expect(withRepo({ existingWorktrees: [null] })).toThrow(/existingWorktrees\[0\] must be an object/);
    expect(withRepo({ existingWorktrees: [{ path: "rel", branch: "main" }] })).toThrow(/absolute POSIX path/);
    expect(withRepo({ existingWorktrees: [{ path: "/w", branch: "" }] })).toThrow(/existingWorktrees\[0\]\.branch/);
    expect(withRepo({ existingWorktrees: [{ path: "/w", branch: "main", locked: "yes" }] })).toThrow(/locked must be a boolean/);
    expect(withRepo({ existingWorktrees: [{ path: "/w", branch: "main", prunable: "yes" }] })).toThrow(/prunable must be a boolean/);
    expect(withRepo({ existingWorktrees: [{ path: "/w", branch: "main", head: "" }] })).toThrow(/existingWorktrees\[0\]\.head/);
    expect(withRepo({ branchChange: null })).toThrow(/branchChange must be an object/);
    expect(withRepo({ branchChange: { targetBranch: "" } })).toThrow(/branchChange\.targetBranch/);
    expect(withRepo({ branchChange: { targetBranch: "x", force: "yes" } })).toThrow(/branchChange\.force must be a boolean/);
    expect(withOpt({ remotes: "x" })).toThrow(/remotes must be an array of 1 to 50/);
    expect(withOpt({ remotes: [] })).toThrow(/remotes must be an array of 1 to 50/);
    expect(withOpt({ remotes: Array(51).fill({ name: "o", url: "https://h/r" }) })).toThrow(/remotes must be an array of 1 to 50/);
    expect(withOpt({ remotes: [null] })).toThrow(/remotes\[0\] must be an object/);
    expect(withRemote({ name: "" })).toThrow(/remotes\[0\]\.name/);
    expect(withRemote({ url: "" })).toThrow(/remotes\[0\]\.url/);
    expect(withRemote({ credentialHelper: "" })).toThrow(/remotes\[0\]\.credentialHelper/);
    expect(withRemote({ lastFetch: [] })).toThrow(/lastFetch must be an object or null/);
    expect(withRemote({ lastFetch: { at: "", ok: true } })).toThrow(/lastFetch\.at/);
    expect(withRemote({ lastFetch: { at: "t", ok: "yes" } })).toThrow(/lastFetch\.ok must be a boolean/);
    expect(withRemote({ lastSuccessfulFetch: [] })).toThrow(/lastSuccessfulFetch must be an object or null/);
    expect(withRemote({ lastSuccessfulFetch: { at: "" } })).toThrow(/lastSuccessfulFetch\.at/);
    expect(withRemote({ incoming: "x" })).toThrow(/incoming must be an array of up to 2000/);
    expect(withRemote({ incoming: Array(2001).fill({ hash: "h", subject: "s" }) })).toThrow(/incoming must be an array of up to 2000/);
    expect(withRemote({ incoming: [null] })).toThrow(/incoming\[0\] must be an object/);
    expect(withRemote({ incoming: [{ hash: "", subject: "s" }] })).toThrow(/incoming\[0\]\.hash/);
    expect(withRemote({ incoming: [{ hash: "h", subject: "" }] })).toThrow(/incoming\[0\]\.subject/);
    expect(withRemote({ outgoing: [null] })).toThrow(/outgoing\[0\] must be an object/);
    expect(() => evaluateGitWorktrees({ ...valid(), remotes: [valid().remotes[0], valid().remotes[0]] })).toThrow(/Duplicate remote name "origin"/);
    expect(withOpt({ remoteWriteConfirmations: "x" })).toThrow(/remoteWriteConfirmations must be an array of up to 100/);
    expect(withOpt({ remoteWriteConfirmations: Array(101).fill({ remote: "origin", confirmed: true }) })).toThrow(/remoteWriteConfirmations must be an array of up to 100/);
    expect(withOpt({ remoteWriteConfirmations: [null] })).toThrow(/remoteWriteConfirmations\[0\] must be an object/);
    expect(withOpt({ remoteWriteConfirmations: [{ remote: "", confirmed: true }] })).toThrow(/remoteWriteConfirmations\[0\]\.remote/);
    expect(withOpt({ remoteWriteConfirmations: [{ remote: "nope", confirmed: true }] })).toThrow(/references unknown remote "nope"/);
    expect(withOpt({ remoteWriteConfirmations: [{ remote: "origin", confirmed: "yes" }] })).toThrow(/confirmed must be a boolean/);
    expect(withOpt({ remoteWriteConfirmations: [{ remote: "origin", confirmed: true }, { remote: "origin", confirmed: false }] })).toThrow(/Duplicate remoteWriteConfirmations entry for remote "origin"/);
    expect(withOpt({ worktreeRequests: "x" })).toThrow(/worktreeRequests must be an array of up to 50/);
    expect(withWorktree(null)).toThrow(/worktreeRequests\[0\] must be an object/);
    expect(withWorktree({ id: "", path: "/w", branch: "b" })).toThrow(/worktreeRequests\[0\]\.id/);
    expect(withWorktree({ id: "a", path: "rel", branch: "b" })).toThrow(/absolute POSIX path/);
    expect(withWorktree({ id: "a", path: "/w", branch: "" })).toThrow(/worktreeRequests\[0\]\.branch/);
    expect(withWorktree({ id: "a", path: "/w", branch: "b", createBranch: "yes" })).toThrow(/createBranch must be a boolean/);
    expect(withWorktree({ id: "a", path: "/w", branch: "b", startPoint: "main" })).toThrow(/startPoint requires createBranch=true/);
    expect(withWorktree({ id: "a", path: "/w", branch: "b", createBranch: true, startPoint: "" })).toThrow(/startPoint/);
    expect(() => evaluateGitWorktrees({ ...valid(), worktreeRequests: [{ id: "a", path: "/w1", branch: "b" }, { id: "a", path: "/w2", branch: "c" }] })).toThrow(/Duplicate worktree request id "a"/);
    expect(withOpt({ mergeRequests: "x" })).toThrow(/mergeRequests must be an array of up to 200/);
    expect(withMerge(null)).toThrow(/mergeRequests\[0\] must be an object/);
    expect(withMerge({ id: "", path: "p", baseText: "", oursText: "", theirsText: "" })).toThrow(/mergeRequests\[0\]\.id/);
    expect(withMerge({ id: "a", path: "", baseText: "", oursText: "", theirsText: "" })).toThrow(/mergeRequests\[0\]\.path/);
    expect(withMerge({ id: "a", path: "p", baseText: 1, oursText: "", theirsText: "" })).toThrow(/baseText must be a string up to 2000000 characters/);
    expect(withMerge({ id: "a", path: "p", baseText: "x".repeat(2_000_001), oursText: "", theirsText: "" })).toThrow(/baseText must be a string up to 2000000 characters/);
    expect(withMerge({ id: "a", path: "p", baseText: "", oursText: 1, theirsText: "" })).toThrow(/oursText must be a string/);
    expect(withMerge({ id: "a", path: "p", baseText: "", oursText: "x".repeat(2_000_001), theirsText: "" })).toThrow(/oursText must be a string up to 2000000 characters/);
    expect(withMerge({ id: "a", path: "p", baseText: "", oursText: "", theirsText: 1 })).toThrow(/theirsText must be a string/);
    expect(withMerge({ id: "a", path: "p", baseText: "", oursText: "", theirsText: "x".repeat(2_000_001) })).toThrow(/theirsText must be a string up to 2000000 characters/);
    expect(withMerge({ id: "a", path: "p", baseText: "", oursText: "", theirsText: "", binary: "yes" })).toThrow(/binary must be a boolean/);
    expect(() => evaluateGitWorktrees({ ...valid(), mergeRequests: [valid().mergeRequests![0], valid().mergeRequests![0]] })).toThrow(/Duplicate merge request id "merge-cpp"/);
    expect(withOpt({ largeFileThresholdBytes: "x" })).toThrow(/largeFileThresholdBytes must be a finite number/);
    expect(withOpt({ largeFileThresholdBytes: -1 })).toThrow(/must be non-negative/);
    expect(withOpt({ largeFileChecks: "x" })).toThrow(/largeFileChecks must be an array of up to 2000/);
    expect(withLarge(null)).toThrow(/largeFileChecks\[0\] must be an object/);
    expect(withLarge({ path: "", sizeBytes: 1, storage: "regular-blob" })).toThrow(/largeFileChecks\[0\]\.path/);
    expect(withLarge({ path: "p", sizeBytes: "x", storage: "regular-blob" })).toThrow(/sizeBytes must be a finite number/);
    expect(withLarge({ path: "p", sizeBytes: -1, storage: "regular-blob" })).toThrow(/must be non-negative/);
    expect(withLarge({ path: "p", sizeBytes: 1, storage: "git-lfs" })).toThrow(/storage must be regular-blob or lfs-pointer/);
    expect(withLarge({ path: "p", sizeBytes: 1, storage: "regular-blob", pointerOid: "x" })).toThrow(/pointer fields are only valid for lfs-pointer storage/);
    expect(withLarge({ path: "p", sizeBytes: 1, storage: "lfs-pointer", pointerOid: "" })).toThrow(/pointerOid/);
    expect(withLarge({ path: "p", sizeBytes: 1, storage: "lfs-pointer", pointerDeclaredSize: -1 })).toThrow(/must be non-negative/);
    expect(withLarge({ path: "p", sizeBytes: 1, storage: "lfs-pointer", lfsObjectUploaded: "yes" })).toThrow(/lfsObjectUploaded must be a boolean/);
    expect(() => evaluateGitWorktrees({ ...valid(), largeFileChecks: [{ path: "a", sizeBytes: 1, storage: "regular-blob" }, { path: "a", sizeBytes: 2, storage: "regular-blob" }] })).toThrow(/Duplicate large-file check path "a"/);
    expect(withOpt({ interruptedPush: null })).toThrow(/interruptedPush must be an object/);
    expect(withInterruption({ remote: "" })).toThrow(/interruptedPush\.remote/);
    expect(withInterruption({ remote: "nope" })).toThrow(/references unknown remote "nope"/);
    expect(withInterruption({ branch: "" })).toThrow(/interruptedPush\.branch/);
    expect(withInterruption({ localHead: "" })).toThrow(/interruptedPush\.localHead/);
    expect(withInterruption({ remoteRefBefore: "" })).toThrow(/interruptedPush\.remoteRefBefore/);
    expect(withInterruption({ remoteRefAfter: "" })).toThrow(/interruptedPush\.remoteRefAfter/);
    expect(withInterruption({ remoteStatus: "bad" })).toThrow(/remoteStatus must be reachable, unreachable or unknown/);
    expect(withInterruption({ lockFilePresent: "yes" })).toThrow(/lockFilePresent must be a boolean/);
    expect(withInterruption({ remoteRefBefore: null, remoteRefAfter: null })).not.toThrow();

    const tool = gitWorktreesTool();
    expect(tool.name).toBe("app__plan_git_worktrees");
    expect(tool.description).toMatch(/never runs Git, fetches, pushes, switches branches, merges, uploads or writes files/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { remotes: number } };
    expect(output.status).toBe("ready");
    expect(output.summary.remotes).toBe(2);
  });
});
