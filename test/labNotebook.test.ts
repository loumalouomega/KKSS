import { describe, expect, it } from "vitest";
import {
  evaluateLabNotebook,
  labNotebookTool,
  type LabNotebookOptions,
} from "../app/main/services/workflows/labNotebook";

const settings = { material: { E: 210000000000, nu: 0.3 }, loads: [{ force: 1000, direction: [0, 0, -1] }], steps: 20 };
const expObservation = "  Run failed before reaching steady state; original solver log retained.\n";
const hypObservation = "  Observed stiffness drift in coarse mesh.\n";

function baseOptions(): LabNotebookOptions {
  return {
    asOfDate: "2026-02-10",
    entries: [
      {
        id: "e-hyp", date: "2026-01-10", kind: "hypothesis", title: "Objective stress hypothesis",
        observation: hypObservation,
        hypothesis: { statement: "Stress measure is objective under rigid rotation", expectedOutcome: "Cauchy stress unchanged by rigid rotation", status: "supported" },
        expectedOutcome: "Rigid rotation leaves stress unchanged",
      },
      {
        id: "e-dec", date: "2026-01-15", kind: "decision", title: "Adopt objective stress measure",
        observation: "Decision record.",
        decision: {
          decisionId: "D-001", statement: "Use objective stress measure in all finite-strain postprocessors",
          rationale: "Coarse-mesh drift reversed under rigid rotation", status: "accepted", supersedes: ["D-000"],
        },
        rejectedApproaches: [{ approach: "Keep engineering stress", reason: "Not objective under rigid rotations" }],
        followUps: [
          { taskId: "T-001", description: "Add rigid-rotation regression test", owner: "Ana", dueDate: "2026-02-01", status: "open" },
          { taskId: "T-002", description: "Publish decision note", status: "done" },
        ],
      },
      {
        id: "e-exp", date: "2026-01-20", kind: "experiment", title: "Rigid rotation check",
        observation: expObservation,
        expectedOutcome: "Converge within 10 steps", actualOutcome: "Solver aborted at step 3",
        approach: "Apply 90-degree rigid spin", rationale: "Verify frame indifference",
        rejectedApproaches: [{ approach: "Use linearized strain", reason: "Misses finite rotation" }],
        links: { decisionId: "D-001", relatedEntryIds: ["e-hyp"] },
        experiment: {
          studyId: "study-rot", runId: "run-42", runStatus: "failed",
          settings: { ...settings },
          result: { quantity: "tip_displacement", value: 0.0012, unit: "m" },
          artifacts: [
            { path: "runs/run-42/input/ProjectParameters.json", revision: "rev-1", digest: "abc123" },
            { path: "vtk_output/result.vtk", revision: "rev-2", digest: "def456" },
          ],
          decisionId: "D-001",
        },
        followUps: [{ taskId: "T-003", description: "Re-run with smaller load step", dueDate: "2026-01-25", status: "open" }],
      },
      {
        id: "e-neg", date: "2026-01-22", kind: "negative-result", title: "Explicit geometry never converged",
        observation: "Negative result observation.",
        expectedOutcome: "Convergence within 20 iterations", actualOutcome: "Residual stalled at 1e-3",
        approach: "Explicit contact", rationale: "Use penalty contact instead",
        rejectedApproaches: [{ approach: "Explicit contact with default penalty", reason: "Stalled at 1e-3 residual" }],
        followUps: [{ taskId: "T-004", description: "Try implicit contact formulation", status: "done" }],
        links: { relatedEntryIds: ["e-exp", "missing-note"] },
      },
      {
        id: "e-week", date: "2026-01-25", kind: "weekly-review", title: "Week 4 review",
        observation: "Weekly observation.", approach: "Reviewed failed runs", actualOutcome: "Two runs failed",
      },
      {
        id: "e-exp-noset", date: "2026-02-01", kind: "experiment", title: "No settings run",
        observation: "obs",
        experiment: { studyId: "study-noset", runStatus: "failed", artifacts: [{ path: "out/file.txt" }] },
      },
    ],
    draft: {
      template: "experiment-note", date: "2026-02-05", title: "Rigid rotation check follow-up",
      observation: "  Raw observation: solver stopped at step 3; no results replaced.\n",
      expectedOutcome: "Converge within 10 steps", actualOutcome: "Run failed before steady state",
      approach: "Smaller load steps", rationale: "Reduce nonlinear jump",
      rejectedApproaches: [{ approach: "Larger load step", reason: "Diverges" }],
      decision: { decisionId: "D-001", statement: "Keep objective stress measure", rationale: "Failure was load-step related" },
      followUps: [{ taskId: "T-010", description: "Document smaller step result", owner: "Luis", dueDate: "2026-02-20", status: "open" }],
      links: { decisionId: "D-001" },
      study: {
        studyId: "study-rot", runId: "run-42", runStatus: "failed",
        settings: { ...settings },
        result: { quantity: "tip_displacement", value: 0.0012, unit: "m" },
        artifacts: [{ path: "runs/run-42/input/ProjectParameters.json", revision: "rev-1" }],
        decisionId: "D-001",
      },
    },
    reopens: [
      {
        noteId: "e-exp", checkedOn: "2026-07-20", currentSettings: { ...settings },
        currentArtifacts: [
          { path: "runs/run-42/input/ProjectParameters.json", present: true, revision: "rev-1", digest: "abc123" },
          { path: "vtk_output/result.vtk", present: false },
        ],
      },
      {
        noteId: "e-exp", checkedOn: "2026-07-21", currentSettings: { steps: 10 },
        currentArtifacts: [
          { path: "runs/run-42/input/ProjectParameters.json", present: true, revision: "rev-1" },
          { path: "vtk_output/result.vtk", present: true, revision: "rev-9", digest: "changed" },
        ],
      },
      { noteId: "e-exp-noset", checkedOn: "2026-08-01", currentArtifacts: [{ path: "out/file.txt", present: true }] },
      { noteId: "e-exp-noset", checkedOn: "2026-08-02", currentArtifacts: [] },
      { noteId: "e-hyp", checkedOn: "2026-07-20", currentArtifacts: [] },
      { noteId: "missing-note", checkedOn: "2026-07-20", currentArtifacts: [] },
      {
        noteId: "e-exp", checkedOn: "2026-07-22", currentSettings: { ...settings },
        currentArtifacts: [
          { path: "runs/run-42/input/ProjectParameters.json", present: true, revision: "rev-1", digest: "abc123" },
          { path: "vtk_output/result.vtk", present: true, revision: "rev-2", digest: "def456" },
        ],
      },
    ],
  };
}

describe("lab notebook and decision history", () => {
  it("audits hypotheses, decisions, rejected approaches, follow-ups and link issues; drafts an experiment note preserving the observation and links the decision; reopens failed runs with recovered settings or missing artifact reports", () => {
    const report = evaluateLabNotebook(baseOptions());
    expect(report.version).toBe(1);
    expect(report.asOfDate).toBe("2026-02-10");
    expect(report.counts).toEqual({
      entries: 6, hypotheses: 1, experiments: 2, decisions: 1, negativeResults: 1, weeklyReviews: 1,
      rejectedApproaches: 3, followUps: 4, followUpsOpen: 2, followUpsDone: 2, linkIssues: 1,
    });
    expect(report.entries).toHaveLength(6);
    expect(report.entries[0].observation).toBe(hypObservation);
    expect(report.entries[2].observation).toBe(expObservation);
    expect(report.decisions).toEqual([{
      entryId: "e-dec", date: "2026-01-15", decisionId: "D-001",
      statement: "Use objective stress measure in all finite-strain postprocessors",
      rationale: "Coarse-mesh drift reversed under rigid rotation", status: "accepted",
      supersedes: ["D-000"], linkedEntryIds: ["e-exp"],
    }]);
    expect(report.hypotheses).toEqual([{
      entryId: "e-hyp", date: "2026-01-10", statement: "Stress measure is objective under rigid rotation",
      expectedOutcome: "Cauchy stress unchanged by rigid rotation", status: "supported",
    }]);
    expect(report.rejectedApproaches.map(item => [item.entryId, item.approach])).toEqual([
      ["e-dec", "Keep engineering stress"],
      ["e-exp", "Use linearized strain"],
      ["e-neg", "Explicit contact with default penalty"],
    ]);
    expect(report.followUps).toEqual([
      { entryId: "e-dec", date: "2026-01-15", taskId: "T-001", description: "Add rigid-rotation regression test", owner: "Ana", dueDate: "2026-02-01", status: "open", overdue: true, overdueDays: 9 },
      { entryId: "e-dec", date: "2026-01-15", taskId: "T-002", description: "Publish decision note", owner: null, dueDate: null, status: "done", overdue: false, overdueDays: null },
      { entryId: "e-exp", date: "2026-01-20", taskId: "T-003", description: "Re-run with smaller load step", owner: null, dueDate: "2026-01-25", status: "open", overdue: true, overdueDays: 16 },
      { entryId: "e-neg", date: "2026-01-22", taskId: "T-004", description: "Try implicit contact formulation", owner: null, dueDate: null, status: "done", overdue: false, overdueDays: null },
    ]);
    expect(report.linkIssues).toEqual([{
      entryId: "e-neg", field: "links.relatedEntryIds", targetId: "missing-note",
      reason: 'Related entry "missing-note" does not exist in the notebook.',
    }]);

    const draft = report.draft!;
    expect(draft).toMatchObject({
      id: "draft-experiment-note-2026-02-05", date: "2026-02-05", template: "experiment-note",
      title: "Rigid rotation check follow-up",
      originalObservation: "  Raw observation: solver stopped at step 3; no results replaced.\n",
      originalObservationPreserved: true,
      linkedDecision: {
        decisionId: "D-001", exists: true,
        statement: "Use objective stress measure in all finite-strain postprocessors",
        rationale: "Coarse-mesh drift reversed under rigid rotation", status: "accepted",
      },
      followUps: [{ taskId: "T-010", description: "Document smaller step result", owner: "Luis", dueDate: "2026-02-20", status: "open" }],
      issues: [], requiresReview: true, applied: false, editable: true,
    });
    expect(draft.experiment).toMatchObject({
      studyId: "study-rot", runId: "run-42", runStatus: "failed", settings: settings,
      result: { quantity: "tip_displacement", value: 0.0012, unit: "m" }, decisionId: "D-001",
    });
    expect(draft.markdown).toContain("# Rigid rotation check follow-up\n\n- Date: 2026-02-05\n- Note ID: draft-experiment-note-2026-02-05\n- Template: experiment-note");
    expect(draft.markdown).toContain("## Observation\n\n  Raw observation: solver stopped at step 3; no results replaced.\n");
    expect(draft.markdown).toContain("- Expected outcome: Converge within 10 steps");
    expect(draft.markdown).toContain("## Approach and rationale\n\n- Approach: Smaller load steps\n- Rationale: Reduce nonlinear jump");
    expect(draft.markdown).toContain("- Study: study-rot\n- Run: run-42\n- Run status: failed\n- Result: tip_displacement = 0.0012 m");
    expect(draft.markdown).toContain('### Original settings\n\n```json\n' + JSON.stringify(settings, null, 2) + "\n```");
    expect(draft.markdown).toContain("- `runs/run-42/input/ProjectParameters.json` (revision: rev-1)");
    expect(draft.markdown).toContain("- Decision ID: D-001\n- Recorded decision: Use objective stress measure in all finite-strain postprocessors (status: accepted)");
    expect(draft.markdown).toContain("- Draft decision: Keep objective stress measure (status: accepted)");
    expect(draft.markdown).toContain("- Larger load step — Diverges");
    expect(draft.markdown).toContain("- [ ] T-010: Document smaller step result (owner: Luis) — due 2026-02-20");

    expect(report.reopens).toHaveLength(7);
    const reopened = report.reopens[0];
    expect(reopened).toMatchObject({
      noteId: "e-exp", date: "2026-01-20", checkedOn: "2026-07-20", elapsedDays: 181,
      status: "missing-artifacts", observation: expObservation, studyId: "study-rot", runId: "run-42", runStatus: "failed",
      originalSettings: settings, settingsRecorded: true, currentSettingsMatches: true,
      expectedArtifactCount: 2, availableArtifactCount: 1,
      missingPaths: ["vtk_output/result.vtk"], mismatchPaths: [], unreportedPaths: [], allArtifactsAvailable: false,
      linkedDecision: {
        decisionId: "D-001", exists: true,
        statement: "Use objective stress measure in all finite-strain postprocessors",
        rationale: "Coarse-mesh drift reversed under rigid rotation", status: "accepted",
      },
      issues: ['Artifact "vtk_output/result.vtk" is not present in the current workspace.'],
    });
    expect(reopened.artifacts).toEqual([
      {
        path: "runs/run-42/input/ProjectParameters.json", expectedRevision: "rev-1", expectedDigest: "abc123",
        currentRevision: "rev-1", currentDigest: "abc123", present: true, available: true,
        revisionMatches: true, digestMatches: true, status: "available", reason: null,
      },
      {
        path: "vtk_output/result.vtk", expectedRevision: "rev-2", expectedDigest: "def456",
        currentRevision: null, currentDigest: null, present: false, available: false,
        revisionMatches: null, digestMatches: null, status: "missing",
        reason: 'Artifact "vtk_output/result.vtk" is not present in the current workspace.',
      },
    ]);
    const drift = report.reopens[1];
    expect(drift).toMatchObject({
      noteId: "e-exp", checkedOn: "2026-07-21", elapsedDays: 182, status: "missing-artifacts",
      currentSettingsMatches: false, expectedArtifactCount: 2, availableArtifactCount: 0,
      missingPaths: [], mismatchPaths: ["vtk_output/result.vtk"], unreportedPaths: ["runs/run-42/input/ProjectParameters.json"],
      allArtifactsAvailable: false,
    });
    expect(drift.artifacts[0]).toMatchObject({ status: "digest-unreported", available: false, revisionMatches: true, digestMatches: null, reason: 'Artifact "runs/run-42/input/ProjectParameters.json" is present but its current digest was not reported (expected abc123).' });
    expect(drift.artifacts[1]).toMatchObject({ status: "revision-mismatch", available: false, revisionMatches: false, digestMatches: null, currentRevision: "rev-9", reason: 'Artifact "vtk_output/result.vtk" revision changed from rev-2 to rev-9.' });
    expect(drift.issues).toEqual([
      'Artifact "runs/run-42/input/ProjectParameters.json" is present but its current digest was not reported (expected abc123).',
      'Artifact "vtk_output/result.vtk" revision changed from rev-2 to rev-9.',
    ]);
    expect(report.reopens[2]).toMatchObject({
      noteId: "e-exp-noset", checkedOn: "2026-08-01", elapsedDays: 181, status: "missing-settings",
      originalSettings: null, settingsRecorded: false, currentSettingsMatches: null,
      expectedArtifactCount: 1, availableArtifactCount: 1, allArtifactsAvailable: true,
      linkedDecision: null, issues: ['Note "e-exp-noset" recorded no original settings; original settings cannot be recovered from the note.'],
    });
    expect(report.reopens[3]).toMatchObject({
      noteId: "e-exp-noset", checkedOn: "2026-08-02", elapsedDays: 182, status: "missing-settings-and-artifacts",
      missingPaths: ["out/file.txt"], availableArtifactCount: 0, allArtifactsAvailable: false,
      issues: [
        'Note "e-exp-noset" recorded no original settings; original settings cannot be recovered from the note.',
        'Artifact "out/file.txt" is not present in the current workspace.',
      ],
    });
    expect(report.reopens[4]).toMatchObject({
      noteId: "e-hyp", date: "2026-01-10", checkedOn: "2026-07-20", elapsedDays: 191, status: "not-an-experiment",
      observation: hypObservation, studyId: null, runId: null, runStatus: null, originalSettings: null,
      settingsRecorded: false, currentSettingsMatches: null, artifacts: [], allArtifactsAvailable: false,
      linkedDecision: null, issues: ['Note "e-hyp" is kind "hypothesis" and records no experiment/study settings or artifacts.'],
    });
    expect(report.reopens[5]).toMatchObject({
      noteId: "missing-note", date: null, checkedOn: "2026-07-20", elapsedDays: null, status: "note-not-found",
      observation: null, studyId: null, originalSettings: null, issues: ['Note "missing-note" was not found in the notebook.'],
    });
    expect(report.reopens[6]).toMatchObject({
      noteId: "e-exp", checkedOn: "2026-07-22", elapsedDays: 183, status: "recovered",
      currentSettingsMatches: true, availableArtifactCount: 2, expectedArtifactCount: 2, allArtifactsAvailable: true,
      missingPaths: [], mismatchPaths: [], unreportedPaths: [], issues: [],
    });
    expect(report.reopens[6].artifacts.every(artifact => artifact.status === "available" && artifact.available)).toBe(true);

    expect(report.status).toBe("review-required");
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe("Lab notebook audit: 6 entry/entries, 1 hypothesis(es), 2 experiment(s), 1 decision(s), 1 negative-result note(s), 1 weekly-review note(s), 3 rejected approach(es), 4 follow-up task(s) (2 open, 2 done), 1 link issue(s); status review-required as of 2026-02-10.");
    expect(report.findings).toContain('Decision "D-001" (entry "e-dec", 2026-01-15, accepted): Use objective stress measure in all finite-strain postprocessors [supersedes D-000]; rationale: Coarse-mesh drift reversed under rigid rotation; linked entries [e-exp].');
    expect(report.findings).toContain('Hypothesis "e-hyp" (2026-01-10, supported): Stress measure is objective under rigid rotation; expected outcome: Cauchy stress unchanged by rigid rotation.');
    expect(report.findings).toContain('Rejected approach in "e-exp" (2026-01-20): Use linearized strain — Misses finite rotation.');
    expect(report.findings).toContain('Follow-up "T-001" in "e-dec" (open, owner Ana, due 2026-02-01, OVERDUE by 9 day(s)): Add rigid-rotation regression test.');
    expect(report.findings).toContain('Link issue (e-neg links.relatedEntryIds -> "missing-note"): Related entry "missing-note" does not exist in the notebook.');
    expect(report.findings).toContain('Drafted experiment-note note "draft-experiment-note-2026-02-05" dated 2026-02-05: original observation preserved verbatim; study "study-rot" run "run-42" linked; linked decision "D-001" (recorded status accepted); editable Markdown drafted for review (requiresReview=true, applied=false).');
    expect(report.findings).toContain('Reopen note "e-exp" checked 2026-07-20 (181 day(s) after note date 2026-01-20): status missing-artifacts; study "study-rot" run "run-42", run status failed; settingsRecorded=true currentSettingsMatches=true; artifacts 1/2 available (missing [vtk_output/result.vtk], mismatch [none], unreported [none]); linked decision "D-001" (accepted).');
    expect(report.findings).toContain('Reopen artifact "vtk_output/result.vtk" for "e-exp": missing — Artifact "vtk_output/result.vtk" is not present in the current workspace.');
    expect(report.findings).toContain("Draft/read-only tool: entries are never edited or truncated, drafted Markdown is editable output for review only, missing artifacts/settings are reported explicitly, and nothing was written or applied (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/Entries are validated records/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied values/);
    expect(report.exclusions.join(" ")).toMatch(/No Markdown file reading\/saving/);
  });

  it("supports weekly-review and negative-result drafts, open notebook follow-ups, missing-decision draft issues, default/suffixed draft ids and clean ok status", () => {
    const cleanEntries = [{
      id: "d1", date: "2026-03-01", kind: "decision" as const, title: "Decide mesh", observation: "  keep exactly  \n",
      decision: { decisionId: "D-9", statement: "Use quadratic elements", rationale: "Best accuracy per dof" },
      followUps: [{ taskId: "T-OPEN", description: "Check convergence", owner: "Ana", dueDate: "2026-03-05", status: "open" as const }],
    }];
    const clean = evaluateLabNotebook({ entries: cleanEntries, asOfDate: "2026-03-10" });
    expect(clean.status).toBe("ok");
    expect(clean.counts).toMatchObject({ entries: 1, decisions: 1, followUps: 1, followUpsOpen: 1, linkIssues: 0 });
    expect(clean.entries[0].observation).toBe("  keep exactly  \n");
    expect(clean.draft).toBeNull();
    expect(clean.reopens).toEqual([]);
    expect(clean.followUps[0]).toMatchObject({ overdue: true, overdueDays: 5 });

    const weekly = evaluateLabNotebook({
      entries: cleanEntries,
      draft: {
        id: "weekly-1", template: "weekly-review", date: "2026-03-07", title: "Week 10 review",
        observation: "  Weekly obs raw\n", approach: "Ran three meshes", actualOutcome: "One failed",
        rationale: "Refine coarse mesh", expectedOutcome: "All converge",
        followUps: [{ taskId: "T-NEW", description: "Fix mesh", status: "open" }],
        study: { studyId: "study-x", runStatus: "failed", settings: { a: 1 }, decisionId: "D-9" },
      },
    });
    expect(weekly.status).toBe("review-required");
    const wdraft = weekly.draft!;
    expect(wdraft).toMatchObject({
      id: "weekly-1", date: "2026-03-07", template: "weekly-review", title: "Week 10 review",
      originalObservation: "  Weekly obs raw\n", originalObservationPreserved: true,
      linkedDecision: { decisionId: "D-9", exists: true, statement: "Use quadratic elements", rationale: "Best accuracy per dof", status: "accepted" },
      issues: [], requiresReview: true, applied: false, editable: true,
    });
    expect(wdraft.markdown).toContain("# Week 10 review");
    expect(wdraft.markdown).toContain("## Observation\n\n  Weekly obs raw\n");
    expect(wdraft.markdown).toContain("## Summary\n\n- Progress / approach: Ran three meshes\n- Actual outcome: One failed\n- Rationale: Refine coarse mesh\n- Expected outcome: All converge");
    expect(wdraft.markdown).toContain("- Decision ID: D-9\n- Recorded decision: Use quadratic elements (status: accepted)");
    expect(wdraft.markdown).toContain("## Open follow-ups from notebook\n\n- [ ] T-OPEN (from d1): Check convergence (owner: Ana) — due 2026-03-05");
    expect(wdraft.markdown).toContain("## Follow-ups added in this review\n\n- [ ] T-NEW: Fix mesh");
    expect(weekly.findings).toContain('Drafted weekly-review note "weekly-1" dated 2026-03-07: original observation preserved verbatim; study "study-x" linked; linked decision "D-9" (recorded status accepted); editable Markdown drafted for review (requiresReview=true, applied=false).');

    const negative = evaluateLabNotebook({
      entries: [],
      draft: {
        template: "negative-result", date: "2026-04-01", observation: "Raw negative observation",
        expectedOutcome: "Convergence", actualOutcome: "Diverged", approach: "Explicit contact",
        rationale: "Use implicit instead", rejectedApproaches: [{ approach: "Explicit default", reason: "Diverged" }],
        decision: { decisionId: "D-missing", statement: "Switch to implicit contact", rationale: "Explicit did not converge" },
        study: {
          studyId: "study-neg", runId: "r9", runStatus: "failed", settings: { k: 1 },
          result: { quantity: "residual", value: 1.5 }, artifacts: [{ path: "a.log", revision: "v1" }],
        },
      },
    });
    const ndraft = negative.draft!;
    expect(ndraft).toMatchObject({
      id: "draft-negative-result-2026-04-01", date: "2026-04-01", template: "negative-result", title: "negative result 2026-04-01",
      originalObservation: "Raw negative observation", originalObservationPreserved: true,
      linkedDecision: { decisionId: "D-missing", exists: false, statement: null, rationale: null, status: null },
      issues: ['Linked decision "D-missing" is not recorded in the notebook; the drafted experiment note carries the link for review.'],
      requiresReview: true, applied: false, editable: true,
    });
    expect(negative.status).toBe("review-required");
    expect(negative.counts.entries).toBe(0);
    expect(ndraft.markdown).toContain("## Observation\n\nRaw negative observation");
    expect(ndraft.markdown).toContain("## What was tried\n\n- Approach: Explicit contact\n- Rationale: Use implicit instead\n- Expected outcome: Convergence");
    expect(ndraft.markdown).toContain("## What failed\n\nDiverged");
    expect(ndraft.markdown).toContain("- Study: study-neg\n- Run: r9\n- Run status: failed\n- Result: residual = 1.5");
    expect(ndraft.markdown).toContain('- Original settings: ```json\n{\n  "k": 1\n}\n```');
    expect(ndraft.markdown).toContain("- Artifacts: `a.log`");
    expect(ndraft.markdown).toContain("- Decision ID: D-missing\n- Recorded decision: not found in the notebook index; review required.\n- Draft decision: Switch to implicit contact (status: accepted)");
    expect(negative.findings).toContain('Draft issue for "draft-negative-result-2026-04-01": Linked decision "D-missing" is not recorded in the notebook; the drafted experiment note carries the link for review.');

    // Collision-resistant generated id when an existing entry already uses the base name.
    const collision = evaluateLabNotebook({
      entries: [{
        id: "draft-experiment-note-2026-05-01", date: "2026-04-01", kind: "decision", title: "Existing",
        observation: "obs", decision: { decisionId: "D-1", statement: "s", rationale: "r" },
      }],
      draft: { template: "experiment-note", date: "2026-05-01", observation: "obs", study: { studyId: "s" } },
    });
    expect(collision.draft).toMatchObject({
      id: "draft-experiment-note-2026-05-01-2", title: "experiment note 2026-05-01",
      experiment: { studyId: "s", runId: null, runStatus: null, settings: null, result: null, artifacts: [], decisionId: null },
    });
    expect(collision.draft!.markdown).toContain("- (no decision linked)");
  });

  it("validates arguments, entry structures, settings JSON, links, drafts, reopens and exposes the read-class tool", async () => {
    const valid = (): LabNotebookOptions => baseOptions();
    const entry = baseOptions().entries[2];
    const hyp = baseOptions().entries[0];
    const decisionEntry = baseOptions().entries[1];
    const draft = baseOptions().draft!;
    const reopen = baseOptions().reopens![0];
    const withEntry = (value: unknown): (() => unknown) => () => evaluateLabNotebook({ entries: [value as never] });
    const withDraft = (value: unknown): (() => unknown) => () => evaluateLabNotebook({ entries: [], draft: value as never });
    const withReopen = (value: unknown): (() => unknown) => () => evaluateLabNotebook({ entries: baseOptions().entries, reopens: [value as never] });

    expect(() => evaluateLabNotebook(null as never)).toThrow(/must be an object/);
    expect(() => evaluateLabNotebook({ entries: "x" as never })).toThrow(/entries must be an array/);
    expect(() => evaluateLabNotebook({ entries: Array(2001).fill({}) as never })).toThrow(/entries must be an array/);
    expect(() => evaluateLabNotebook({ entries: [null as never] })).toThrow(/entries\[0\] must be an object/);
    expect(withEntry({ ...entry, id: "" })).toThrow(/entries\[0\]\.id/);
    expect(() => evaluateLabNotebook({ entries: [entry, entry] })).toThrow(/Duplicate notebook entry id/);
    expect(withEntry({ ...entry, date: "2026/01/20" })).toThrow(/YYYY-MM-DD/);
    expect(withEntry({ ...entry, date: "2026-02-30" })).toThrow(/real calendar date/);
    expect(withEntry({ ...entry, kind: "bad" })).toThrow(/entries\[0\]\.kind must be one of/);
    expect(withEntry({ ...entry, title: "" })).toThrow(/entries\[0\]\.title/);
    expect(withEntry({ ...entry, observation: "   " })).toThrow(/entries\[0\]\.observation/);
    expect(withEntry({ ...entry, observation: "x".repeat(100_001) })).toThrow(/up to 100000 characters/);
    expect(withEntry({ ...hyp, hypothesis: null })).toThrow(/hypothesis must be an object/);
    const { hypothesis: _hypothesis, ...hypWithoutHypothesis } = hyp;
    expect(withEntry(hypWithoutHypothesis)).toThrow(/hypothesis is required/);
    const { decision: _decision, ...entryWithoutDecision } = entry;
    expect(withEntry({ ...entryWithoutDecision, kind: "decision" })).toThrow(/decision is required for a decision entry/);
    expect(withEntry({ ...hyp, hypothesis: "x" })).toThrow(/entries\[0\]\.hypothesis must be an object/);
    expect(withEntry({ ...hyp, hypothesis: { statement: "" } })).toThrow(/hypothesis\.statement/);
    expect(withEntry({ ...hyp, hypothesis: { statement: "s", expectedOutcome: "" } })).toThrow(/hypothesis\.expectedOutcome/);
    expect(withEntry({ ...hyp, hypothesis: { statement: "s", status: "bad" } })).toThrow(/hypothesis\.status must be/);
    expect(withEntry({ ...entry, rejectedApproaches: "x" })).toThrow(/rejectedApproaches must be an array/);
    expect(withEntry({ ...entry, rejectedApproaches: Array(101).fill({}) })).toThrow(/rejectedApproaches must be an array/);
    expect(withEntry({ ...entry, rejectedApproaches: [null] })).toThrow(/rejectedApproaches\[0\] must be an object/);
    expect(withEntry({ ...entry, rejectedApproaches: [{ approach: "", reason: "r" }] })).toThrow(/rejectedApproaches\[0\]\.approach/);
    expect(withEntry({ ...entry, rejectedApproaches: [{ approach: "a", reason: "" }] })).toThrow(/rejectedApproaches\[0\]\.reason/);
    expect(withEntry({ ...entry, decision: "x" })).toThrow(/entries\[0\]\.decision must be an object/);
    expect(withEntry({ ...entry, decision: { decisionId: "", statement: "s", rationale: "r" } })).toThrow(/decision\.decisionId/);
    expect(withEntry({ ...entry, decision: { decisionId: "d", statement: "", rationale: "r" } })).toThrow(/decision\.statement/);
    expect(withEntry({ ...entry, decision: { decisionId: "d", statement: "s", rationale: "" } })).toThrow(/decision\.rationale/);
    expect(withEntry({ ...entry, decision: { decisionId: "d", statement: "s", rationale: "r", status: "bad" } })).toThrow(/decision\.status must be/);
    expect(withEntry({ ...entry, decision: { decisionId: "d", statement: "s", rationale: "r", supersedes: "x" } })).toThrow(/supersedes must be an array/);
    expect(withEntry({ ...entry, decision: { decisionId: "d", statement: "s", rationale: "r", supersedes: ["a", "a"] } })).toThrow(/Duplicate supersedes id/);
    expect(withEntry({ ...entry, decision: { decisionId: "d", statement: "s", rationale: "r", supersedes: [""] } })).toThrow(/supersedes\[0\]/);
    expect(withEntry({ ...entry, followUps: "x" })).toThrow(/followUps must be an array/);
    expect(withEntry({ ...entry, followUps: Array(201).fill({}) })).toThrow(/followUps must be an array/);
    expect(withEntry({ ...entry, followUps: [null] })).toThrow(/followUps\[0\] must be an object/);
    expect(withEntry({ ...entry, followUps: [{ taskId: "", description: "d" }] })).toThrow(/followUps\[0\]\.taskId/);
    expect(withEntry({ ...entry, followUps: [{ taskId: "t", description: "" }] })).toThrow(/followUps\[0\]\.description/);
    expect(withEntry({ ...entry, followUps: [{ taskId: "t", description: "d", owner: "" }] })).toThrow(/followUps\[0\]\.owner/);
    expect(withEntry({ ...entry, followUps: [{ taskId: "t", description: "d", dueDate: "bad" }] })).toThrow(/dueDate must be a YYYY-MM-DD/);
    expect(withEntry({ ...entry, followUps: [{ taskId: "t", description: "d", status: "bad" }] })).toThrow(/followUps\[0\]\.status must be open or done/);
    expect(withEntry({ ...entry, links: null })).toThrow(/links must be an object/);
    expect(withEntry({ ...entry, links: { decisionId: "" } })).toThrow(/links\.decisionId/);
    expect(withEntry({ ...entry, links: { relatedEntryIds: "x" } })).toThrow(/relatedEntryIds must be an array/);
    expect(withEntry({ ...entry, links: { relatedEntryIds: Array(101).fill("a") } })).toThrow(/relatedEntryIds must be an array/);
    expect(withEntry({ ...entry, links: { relatedEntryIds: ["a", "a"] } })).toThrow(/Duplicate related entry id/);
    expect(withEntry({ ...entry, links: { relatedEntryIds: [""] } })).toThrow(/relatedEntryIds\[0\]/);
    expect(withEntry({ ...entry, experiment: null })).toThrow(/experiment must be an object/);
    const { experiment: _experiment, ...entryWithoutExperiment } = entry;
    expect(withEntry({ ...entryWithoutExperiment, kind: "experiment" })).toThrow(/experiment is required for an experiment entry/);
    expect(withEntry({ ...entry, experiment: "x" })).toThrow(/experiment must be an object/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, studyId: "" } })).toThrow(/experiment\.studyId/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, runId: "" } })).toThrow(/experiment\.runId/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, runStatus: "bad" } })).toThrow(/experiment\.runStatus must be/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, settings: [] } })).toThrow(/experiment\.settings must be a JSON object/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, settings: { a: Number.NaN } } })).toThrow(/finite JSON numbers/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, settings: { a: () => 1 } } })).toThrow(/must be a JSON value/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, result: null } })).toThrow(/experiment\.result must be an object/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, result: { quantity: "", value: 1 } } })).toThrow(/result\.quantity/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, result: { quantity: "q", value: Number.POSITIVE_INFINITY } } })).toThrow(/result\.value must be a finite number/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, result: { quantity: "q", value: 1, unit: "" } } })).toThrow(/result\.unit/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, artifacts: "x" } })).toThrow(/artifacts must be an array/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, artifacts: Array(501).fill({}) } })).toThrow(/artifacts must be an array/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, artifacts: [null] } })).toThrow(/artifacts\[0\] must be an object/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, artifacts: [{ path: "" }] } })).toThrow(/artifacts\[0\]\.path/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, artifacts: [{ path: "a" }, { path: "a" }] } })).toThrow(/Duplicate artifact path/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, artifacts: [{ path: "a", revision: "" }] } })).toThrow(/artifacts\[0\]\.revision/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, artifacts: [{ path: "a", digest: "" }] } })).toThrow(/artifacts\[0\]\.digest/);
    expect(withEntry({ ...entry, experiment: { ...entry.experiment, decisionId: "" } })).toThrow(/experiment\.decisionId/);
    expect(withEntry({ ...entry, expectedOutcome: "" })).toThrow(/expectedOutcome/);
    expect(withEntry({ ...entry, actualOutcome: "" })).toThrow(/actualOutcome/);
    expect(withEntry({ ...entry, approach: "" })).toThrow(/approach/);
    expect(withEntry({ ...entry, rationale: "" })).toThrow(/rationale/);
    expect(withEntry({ ...hyp, kind: "hypothesis", hypothesis: null })).toThrow(/hypothesis/);
    expect(() => evaluateLabNotebook({ entries: [decisionEntry, { ...decisionEntry, id: "other" }] })).toThrow(/Duplicate decisionId/);
    expect(() => evaluateLabNotebook({ entries: [], asOfDate: "bad" })).toThrow(/asOfDate must be a YYYY-MM-DD/);
    expect(() => evaluateLabNotebook({ entries: [], asOfDate: "2026-02-30" })).toThrow(/real calendar date/);

    expect(() => evaluateLabNotebook({ entries: [], draft: null as never })).toThrow(/draft must be an object/);
    expect(withDraft({ ...draft, template: "bad" })).toThrow(/draft\.template must be/);
    expect(withDraft({ ...draft, id: "" })).toThrow(/draft\.id/);
    expect(withDraft({ ...draft, date: "bad" })).toThrow(/draft\.date must be a YYYY-MM-DD/);
    expect(withDraft({ ...draft, title: "" })).toThrow(/draft\.title/);
    expect(withDraft({ ...draft, observation: "  " })).toThrow(/draft\.observation/);
    expect(withDraft({ ...draft, expectedOutcome: "" })).toThrow(/draft\.expectedOutcome/);
    expect(withDraft({ ...draft, approach: "" })).toThrow(/draft\.approach/);
    expect(withDraft({ ...draft, rationale: "" })).toThrow(/draft\.rationale/);
    expect(withDraft({ ...draft, actualOutcome: "" })).toThrow(/draft\.actualOutcome/);
    expect(withDraft({ ...draft, rejectedApproaches: "x" })).toThrow(/draft\.rejectedApproaches must be an array/);
    expect(withDraft({ ...draft, followUps: "x" })).toThrow(/draft\.followUps must be an array/);
    expect(withDraft({ ...draft, links: "x" })).toThrow(/draft\.links must be an object/);
    expect(withDraft({ template: "experiment-note", date: "2026-02-05", observation: "obs" })).toThrow(/draft\.study is required for an experiment-note draft/);
    expect(withDraft({ ...draft, links: { decisionId: "D-OTHER" } })).toThrow(/links to multiple decision ids/);
    expect(() => evaluateLabNotebook({ entries: baseOptions().entries, draft: { ...draft, id: "e-hyp" } })).toThrow(/draft\.id "e-hyp" already exists/);
    expect(withDraft({ ...draft, hypothesis: "x" })).toThrow(/draft\.hypothesis must be an object/);
    expect(withDraft({ ...draft, decision: "x" })).toThrow(/draft\.decision must be an object/);
    expect(withDraft({ ...draft, study: "x" })).toThrow(/draft\.study must be an object/);

    expect(() => evaluateLabNotebook({ entries: [], reopens: "x" as never })).toThrow(/reopens must be an array/);
    expect(() => evaluateLabNotebook({ entries: [], reopens: Array(101).fill({}) as never })).toThrow(/reopens must be an array/);
    expect(withReopen(null)).toThrow(/reopens\[0\] must be an object/);
    expect(withReopen({ ...reopen, noteId: "" })).toThrow(/reopens\[0\]\.noteId/);
    expect(withReopen({ ...reopen, checkedOn: "bad" })).toThrow(/reopens\[0\]\.checkedOn must be a YYYY-MM-DD/);
    expect(withReopen({ ...reopen, checkedOn: "2026-01-01" })).toThrow(/must not be before note date "2026-01-20"/);
    expect(withReopen({ ...reopen, currentSettings: [] })).toThrow(/reopens\[0\]\.currentSettings must be a JSON object or null/);
    expect(withReopen({ ...reopen, currentSettings: { a: Number.NaN } })).toThrow(/finite JSON numbers/);
    expect(withReopen({ ...reopen, currentArtifacts: "x" })).toThrow(/currentArtifacts must be an array/);
    expect(withReopen({ ...reopen, currentArtifacts: Array(501).fill({}) })).toThrow(/currentArtifacts must be an array/);
    expect(withReopen({ ...reopen, currentArtifacts: [null] })).toThrow(/currentArtifacts\[0\] must be an object/);
    expect(withReopen({ ...reopen, currentArtifacts: [{ path: "", present: true }] })).toThrow(/currentArtifacts\[0\]\.path/);
    expect(withReopen({ ...reopen, currentArtifacts: [{ path: "a", present: true }, { path: "a", present: true }] })).toThrow(/Duplicate current artifact path/);
    expect(withReopen({ ...reopen, currentArtifacts: [{ path: "a", present: "yes" }] })).toThrow(/present must be a boolean/);
    expect(withReopen({ ...reopen, currentArtifacts: [{ path: "a", present: true, revision: "" }] })).toThrow(/revision/);
    expect(withReopen({ ...reopen, currentArtifacts: [{ path: "a", present: true, digest: "" }] })).toThrow(/digest/);
    expect(withReopen({ ...reopen, currentArtifacts: [{ path: "a", present: true, note: "" }] })).toThrow(/note/);

    const tool = labNotebookTool();
    expect(tool.name).toBe("app__run_lab_notebook");
    expect(tool.description).toMatch(/Never reads\/writes note files, applies drafts, restores artifacts or contacts external services/);
    const output = await tool.invoke({ entries: [{ id: "n1", date: "2026-03-01", kind: "decision", title: "T", observation: "O", decision: { decisionId: "D", statement: "S", rationale: "R" } }] } as unknown as Record<string, unknown>) as { status: string; counts: { entries: number } };
    expect(output.status).toBe("ok");
    expect(output.counts.entries).toBe(1);
  });
});
