import { describe, expect, it } from "vitest";
import {
  evaluateMultiFileRefactor,
  multiFileRefactorTool,
  type MultiFileRefactorOptions,
} from "../app/main/services/workflows/multiFileRefactor";

const headerPath = "include/foo.hpp";
const sourcePath = "src/foo.cpp";
const generatedPath = "generated/api.cpp";
const headerText = "int oldFunc(int x);\nint other;";
const sourceText = "void f(){oldFunc();}";
const generatedText = "api oldFunc";
const headerEdit = { id: "decl", path: headerPath, range: { start: { line: 0, character: 4 }, end: { line: 0, character: 11 } }, newText: "newFunc", expectedText: "oldFunc" };
const sourceEdit = { id: "call", path: sourcePath, range: { start: { line: 0, character: 9 }, end: { line: 0, character: 16 } }, newText: "newFunc", expectedText: "oldFunc" };
const generatedEdit = { id: "gen", path: generatedPath, range: { start: { line: 0, character: 4 }, end: { line: 0, character: 11 } }, newText: "newFunc" };

function baseOptions(): MultiFileRefactorOptions {
  return {
    rename: { oldName: "oldFunc", newName: "newFunc", description: "rename oldFunc" },
    roots: [{ id: "workspace", label: "Workspace" }, { id: "deps", label: "Dependencies" }],
    files: [
      { path: headerPath, root: "workspace", revision: "h1", text: headerText, dirty: true },
      { path: sourcePath, root: "workspace", revision: "s1", text: sourceText, closed: true },
      { path: generatedPath, root: "deps", revision: "g1", text: generatedText, generated: true },
    ],
    edits: [headerEdit, sourceEdit],
  };
}

describe("safe multi-file refactor planner", () => {
  it("previews hunks across dirty/open flags and closed files, journals original/proposed text and requires per-file review", () => {
    const report = evaluateMultiFileRefactor(baseOptions());
    expect(report.version).toBe(1);
    expect(report.rename).toEqual({ oldName: "oldFunc", newName: "newFunc", description: "rename oldFunc" });
    expect(report.roots).toEqual([{ id: "workspace", label: "Workspace" }, { id: "deps", label: "Dependencies" }]);
    expect(report.affectedPaths).toEqual([headerPath, sourcePath]);
    expect(report.status).toBe("ready");
    expect(report.staleCheck).toEqual({ checked: false, ok: null, stalePaths: [], rows: [] });
    expect(report.files.map(file => [file.path, file.status, file.editCount])).toEqual([
      [headerPath, "ready", 1], [sourcePath, "ready", 1], [generatedPath, "unchanged", 0],
    ]);
    expect(report.files[0]).toMatchObject({
      dirty: true, closed: false, generated: false, reviewDecision: null,
      conflictReasons: [], proposedText: "int newFunc(int x);\nint other;",
      hunks: [{
        editId: "decl", index: 0, path: headerPath, startOffset: 4, endOffset: 11, oldText: "oldFunc", newText: "newFunc",
        preview: "@@ include/foo.hpp 1:5-1:12 @@\n-oldFunc\n+newFunc",
      }],
    });
    expect(report.files[0].warnings).toEqual([
      "Dirty buffer: edits target the recorded buffer snapshot; reconcile/save the buffer before writing the file on disk.",
    ]);
    expect(report.files[1]).toMatchObject({
      closed: true, proposedText: "void f(){newFunc();}",
      warnings: ["Closed file: snapshot supplied explicitly for cross-file preview."],
      hunks: [{
        editId: "call", index: 0, path: sourcePath, startOffset: 9, endOffset: 16, oldText: "oldFunc", newText: "newFunc",
        preview: "@@ src/foo.cpp 1:10-1:17 @@\n-oldFunc\n+newFunc",
      }],
    });
    expect(report.files[2]).toMatchObject({
      dirty: false, closed: false, generated: true, status: "unchanged", hunks: [], proposedDigest: null, proposedText: null,
      warnings: ["Generated source: preview only; set allowGenerated=true to make this file apply-ready."],
    });
    expect(report.review).toEqual({
      required: true, complete: false,
      entries: [{ path: headerPath, decision: null }, { path: sourcePath, decision: null }],
      acceptedPaths: [], rejectedPaths: [], pendingPaths: [headerPath, sourcePath],
    });
    expect(report.readyToApply).toBe(false);
    expect(report.readyToApplyReason).toBe('File-level review is pending for 2 affected file(s): include/foo.hpp, src/foo.cpp.');
    expect(report.journal.persisted).toBe(false);
    expect(report.journal.journalId).toMatch(/^[0-9a-f]{64}$/);
    expect(report.journal.writeOrder).toEqual([headerPath, sourcePath]);
    expect(report.journal.entries).toHaveLength(2);
    expect(report.journal.entries[0]).toMatchObject({
      path: headerPath, root: "workspace", revision: "h1",
      originalText: headerText, proposedText: "int newFunc(int x);\nint other;",
      state: "planned", reviewDecision: null, blockers: [],
    });
    expect(report.journal.entries[0].originalDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(report.journal.entries[0].proposedDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(report.journal.entries[1]).toMatchObject({ path: sourcePath, state: "planned" });
    expect(report.undoPlan.available).toBe(true);
    expect(report.undoPlan.afterRestart).toBe(true);
    expect(report.undoPlan.steps).toHaveLength(2);
    expect(report.undoPlan.steps[0]).toContain(`Restore "${headerPath}" from journal originalText (revision "h1"`);
    expect(report.undoPlan.steps[1]).toContain(`Restore "${sourcePath}" from journal originalText (revision "s1"`);
    expect(report.recovery).toBeNull();
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('Multi-file rename "oldFunc" -> "newFunc" (rename oldFunc): 2 affected file(s) across 2 root(s); status ready; review pending (0 accepted, 0 rejected, 2 pending); readyToApply=false.');
    expect(report.findings).toContain('File "include/foo.hpp" [root workspace, revision h1, dirty]: status ready, 1 hunk(s), review=pending, original ' + report.files[0].originalDigest.slice(0, 12) + ', proposed ' + report.files[0].proposedDigest!.slice(0, 12) + '.');
    expect(report.findings).toContain("@@ include/foo.hpp 1:5-1:12 @@\n-oldFunc\n+newFunc");
    expect(report.findings).toContain('Note for "include/foo.hpp": Dirty buffer: edits target the recorded buffer snapshot; reconcile/save the buffer before writing the file on disk.');
    expect(report.findings).toContain(`File "${generatedPath}" (root deps, revision g1) has no proposed edits (unchanged).`);
    expect(report.findings).toContain(`Journal ${report.journal.journalId} embeds originalText/proposedText for every planned entry; persisted=false by this planner, write order: ${headerPath}, ${sourcePath}.`);
    expect(report.findings).toContain("Draft only: hunks are previews requiring explicit per-file review; nothing was written, renamed, journaled or executed (applied=false, requiresReview=true, executionAllowed=false).");
    expect(report.formula).toMatch(/LSP-style 0-based line\/character offsets/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied values/);
    expect(report.exclusions.join(" ")).toMatch(/No actual language-server protocol/);

    // File-level review: accept both.
    const accepted = baseOptions();
    accepted.reviews = [{ path: headerPath, decision: "accept" }, { path: sourcePath, decision: "accept" }];
    const acceptedReport = evaluateMultiFileRefactor(accepted);
    expect(acceptedReport.review).toEqual({
      required: true, complete: true,
      entries: [{ path: headerPath, decision: "accept" }, { path: sourcePath, decision: "accept" }],
      acceptedPaths: [headerPath, sourcePath], rejectedPaths: [], pendingPaths: [],
    });
    expect(acceptedReport.readyToApply).toBe(true);
    expect(acceptedReport.readyToApplyReason).toBeNull();

    // Rejecting one file withholds apply and removes it from writeOrder while the other stays accepted.
    const partial = baseOptions();
    partial.reviews = [{ path: headerPath, decision: "reject" }, { path: sourcePath, decision: "accept" }];
    const partialReport = evaluateMultiFileRefactor(partial);
    expect(partialReport.review.complete).toBe(true);
    expect(partialReport.review.rejectedPaths).toEqual([headerPath]);
    expect(partialReport.journal.writeOrder).toEqual([sourcePath]);
    expect(partialReport.readyToApply).toBe(false);
    expect(partialReport.readyToApplyReason).toBe(`Rejected file(s) ${headerPath} prevent applying the rename set; re-plan or accept every affected file.`);
  });

  it("blocks generated sources unless allowed, flags conflicts (overlap, expected text, bounds, order) and stale revisions", () => {
    const generated = baseOptions();
    generated.edits = [headerEdit, sourceEdit, generatedEdit];
    generated.reviews = [headerPath, sourcePath, generatedPath].map(path => ({ path, decision: "accept" as const }));
    const generatedReport = evaluateMultiFileRefactor(generated);
    expect(generatedReport.status).toBe("blocked");
    expect(generatedReport.files[2]).toMatchObject({ status: "blocked", editCount: 1, proposedText: "api newFunc" });
    expect(generatedReport.files[2].warnings[0]).toBe("Generated source: preview only; set allowGenerated=true to make this file apply-ready.");
    expect(generatedReport.blockers).toEqual([`${generatedPath}: generated source requires allowGenerated=true (preview only).`]);
    expect(generatedReport.readyToApply).toBe(false);
    expect(generatedReport.journal.entries.find(entry => entry.path === generatedPath)).toMatchObject({ state: "blocked", blockers: ["Generated source is not allowed for apply."] });
    expect(generatedReport.journal.writeOrder).toEqual([headerPath, sourcePath]);
    expect(generatedReport.findings).toContain(`Blocker: ${generatedPath}: generated source requires allowGenerated=true (preview only).`);

    const allowed = baseOptions();
    allowed.allowGenerated = true;
    allowed.edits = [headerEdit, sourceEdit, generatedEdit];
    allowed.reviews = [headerPath, sourcePath, generatedPath].map(path => ({ path, decision: "accept" as const }));
    const allowedReport = evaluateMultiFileRefactor(allowed);
    expect(allowedReport.status).toBe("ready");
    expect(allowedReport.readyToApply).toBe(true);
    expect(allowedReport.files[2].warnings[0]).toContain("allowGenerated=true acknowledges");

    // Overlapping edits within header: insert inside/over the expected range.
    const overlap = baseOptions();
    overlap.edits = [
      headerEdit,
      { id: "overlap", path: headerPath, range: { start: { line: 0, character: 8 }, end: { line: 0, character: 12 } }, newText: "X" },
      sourceEdit,
    ];
    const overlapReport = evaluateMultiFileRefactor(overlap);
    expect(overlapReport.status).toBe("conflict");
    expect(overlapReport.files[0].status).toBe("conflict");
    expect(overlapReport.files[0].hunks).toEqual([]);
    expect(overlapReport.files[0].proposedText).toBeNull();
    expect(overlapReport.files[0].conflictReasons.some(reason => reason.startsWith("Edit overlap overlaps edit decl in"))).toBe(true);
    expect(overlapReport.files[1].status).toBe("ready");
    expect(overlapReport.journal.entries.map(entry => entry.path)).toEqual([sourcePath]);
    expect(overlapReport.blockers.some(blocker => blocker.startsWith(`${headerPath}: Edit overlap overlaps edit decl in`))).toBe(true);
    expect(overlapReport.findings).toContain(`Apply withheld: Plan has conflict blockers; resolve them before applying.`);

    // expectedText mismatch.
    const expectedMismatch = baseOptions();
    expectedMismatch.edits = [{ ...headerEdit, expectedText: "different" }];
    const mismatchReport = evaluateMultiFileRefactor(expectedMismatch);
    expect(mismatchReport.files[0]).toMatchObject({ status: "conflict", hunks: [], proposedText: null });
    expect(mismatchReport.files[0].conflictReasons).toEqual([
      'Edit decl in "include/foo.hpp" expected text "different" at range but found "oldFunc".',
    ]);
    expect(mismatchReport.findings).toContain('Conflict in "include/foo.hpp": Edit decl in "include/foo.hpp" expected text "different" at range but found "oldFunc".');

    // Out-of-bounds line and character.
    const outOfBounds = baseOptions();
    outOfBounds.edits = [{ id: "oob", path: headerPath, range: { start: { line: 9, character: 0 }, end: { line: 9, character: 1 } }, newText: "x" }];
    const oobReport = evaluateMultiFileRefactor(outOfBounds);
    expect(oobReport.files[0].conflictReasons).toEqual([
      "Range start line 9 is outside file bounds (2 line(s), 0-based).",
      "Range end line 9 is outside file bounds (2 line(s), 0-based).",
    ]);
    const column = baseOptions();
    column.edits = [{ id: "col", path: headerPath, range: { start: { line: 1, character: 11 }, end: { line: 1, character: 11 } }, newText: "x" }];
    const colReport = evaluateMultiFileRefactor(column);
    expect(colReport.files[0].conflictReasons).toEqual(["Range start character 11 is outside line 1 length 10.", "Range end character 11 is outside line 1 length 10."]);

    // Start after end.
    const reversed = baseOptions();
    reversed.edits = [{ id: "rev", path: headerPath, range: { start: { line: 0, character: 11 }, end: { line: 0, character: 4 } }, newText: "x" }];
    const reversedReport = evaluateMultiFileRefactor(reversed);
    expect(reversedReport.files[0].conflictReasons).toEqual(['Edit rev in "include/foo.hpp" has start offset 11 after end offset 4.']);

    // Stale expected revision rejects the affected file and top status.
    const stale = baseOptions();
    stale.expectedRevisions = { [headerPath]: "old-h", [sourcePath]: "s1" };
    const staleReport = evaluateMultiFileRefactor(stale);
    expect(staleReport.status).toBe("stale");
    expect(staleReport.staleCheck).toEqual({
      checked: true, ok: false, stalePaths: [headerPath],
      rows: [
        { path: headerPath, expectedRevision: "old-h", actualRevision: "h1", matches: false },
        { path: sourcePath, expectedRevision: "s1", actualRevision: "s1", matches: true },
      ],
    });
    expect(staleReport.files[0].status).toBe("stale");
    expect(staleReport.files[0].hunks).toHaveLength(1);
    expect(staleReport.blockers).toEqual([`Stale edit rejected for "${headerPath}": expected revision "old-h" but snapshot revision is "h1".`]);
    expect(staleReport.journal.entries[0]).toMatchObject({ path: headerPath, state: "blocked", blockers: ["Expected revision does not match the snapshot."] });
    expect(staleReport.readyToApply).toBe(false);
    expect(staleReport.findings).toContain(`Blocker: Stale edit rejected for "${headerPath}": expected revision "old-h" but snapshot revision is "h1".`);
  });

  it("simulates interrupted writes, external edits to headers and undo/resume guidance with embedded journal text", () => {
    const options = baseOptions();
    options.reviews = [{ path: headerPath, decision: "accept" }, { path: sourcePath, decision: "accept" }];
    options.interrupt = { writtenFiles: [headerPath] };
    const report = evaluateMultiFileRefactor(options);
    expect(report.recovery).not.toBeNull();
    const recovery = report.recovery!;
    expect(recovery.interrupted).toBe(true);
    expect(recovery.writtenFiles).toEqual([headerPath]);
    expect(recovery.pendingFiles).toEqual([sourcePath]);
    expect(recovery.status).toBe("recoverable");
    expect(recovery.entries).toHaveLength(2);
    expect(recovery.entries[0]).toMatchObject({
      path: headerPath, wasWritten: true, state: "written-intact", currentRevision: "h1", currentRevisionMatches: true,
      canRollback: true, canResume: false, originalDigest: report.files[0].originalDigest, proposedDigest: report.files[0].proposedDigest,
    });
    expect(recovery.entries[0].currentDigest).toBe(report.files[0].proposedDigest);
    expect(recovery.entries[0].reasons[0]).toContain("Written file still matches the journal's proposed digest");
    expect(recovery.entries[1]).toMatchObject({
      path: sourcePath, wasWritten: false, state: "pending-intact", currentRevision: "s1", currentRevisionMatches: true,
      canRollback: false, canResume: true,
    });
    expect(recovery.entries[1].reasons[0]).toContain('is unchanged since the plan (revision "s1"');
    expect(recovery.rollbackSafePaths).toEqual([headerPath]);
    expect(recovery.resumeSafePaths).toEqual([sourcePath]);
    expect(recovery.conflictPaths).toEqual([]);
    expect(recovery.undoAfterRestart.available).toBe(true);
    expect(recovery.undoAfterRestart.journalPersistedByPlanner).toBe(false);
    expect(recovery.undoAfterRestart.steps).toHaveLength(3);
    expect(recovery.undoAfterRestart.steps[0]).toContain(`Roll back "${headerPath}"`);
    expect(recovery.undoAfterRestart.steps[1]).toContain(`Resume "${sourcePath}"`);
    expect(recovery.undoAfterRestart.steps[2]).toContain(`Reload journal ${report.journal.journalId} after restart`);
    expect(report.findings.some(finding => finding.startsWith(`Interrupted rename simulation: 1 written file(s), 1 pending, status recoverable;`))).toBe(true);
    expect(report.findings.some(finding => finding.startsWith(`Recovery "${headerPath}" (written-intact):`))).toBe(true);
    expect(report.findings).toContain(`Undo after restart: load journal ${report.journal.journalId}; entries retain originalText, so rollback/resume works across a restart without in-memory state (planner wrote nothing).`);

    // External edit to the written header after the planned write => conflict, no rollback.
    const writtenConflict = baseOptions();
    writtenConflict.interrupt = {
      writtenFiles: [headerPath],
      externalEdits: [{ path: headerPath, revision: "h2", text: "int newFunc(int y);\nint other;\nint added;" }],
    };
    const writtenReport = evaluateMultiFileRefactor(writtenConflict);
    expect(writtenReport.recovery!.status).toBe("conflicts-detected");
    expect(writtenReport.recovery!.entries[0]).toMatchObject({
      path: headerPath, wasWritten: true, state: "external-edit-conflict", currentRevision: "h2", currentRevisionMatches: false,
      canRollback: false, canResume: false,
    });
    expect(writtenReport.recovery!.entries[0].reasons[0]).toContain("External edit detected after the planned write");
    expect(writtenReport.recovery!.entries[0].reasons[0]).toContain("matches neither the original nor the proposed digest");
    expect(writtenReport.recovery!.conflictPaths).toEqual([headerPath]);
    expect(writtenReport.recovery!.rollbackSafePaths).toEqual([]);
    expect(writtenReport.recovery!.resumeSafePaths).toEqual([sourcePath]);

    // External edit to a pending header (e.g. a header modified while the rename was interrupted) => stale-before-write.
    const pendingConflict = baseOptions();
    pendingConflict.interrupt = {
      writtenFiles: [sourcePath],
      externalEdits: [{ path: headerPath, revision: "h2", text: headerText + "\n// external" }],
    };
    const pendingReport = evaluateMultiFileRefactor(pendingConflict);
    expect(pendingReport.recovery!.status).toBe("conflicts-detected");
    expect(pendingReport.recovery!.entries[0]).toMatchObject({
      path: headerPath, wasWritten: false, state: "stale-before-write", currentRevision: "h2", currentRevisionMatches: false,
      canRollback: false, canResume: false,
    });
    expect(pendingReport.recovery!.entries[0].reasons[0]).toContain('Pending file changed after the plan (revision "h1" -> "h2"');
    expect(pendingReport.recovery!.entries[1]).toMatchObject({ path: sourcePath, state: "written-intact", canRollback: true });
    expect(pendingReport.recovery!.rollbackSafePaths).toEqual([sourcePath]);
    expect(pendingReport.recovery!.resumeSafePaths).toEqual([]);
    expect(pendingReport.recovery!.conflictPaths).toEqual([headerPath]);

    // Same revision but changed text on a pending file still counts as a conflict.
    const pendingDigestConflict = baseOptions();
    pendingDigestConflict.interrupt = {
      writtenFiles: [sourcePath],
      externalEdits: [{ path: headerPath, revision: "h1", text: "changed without revision bump" }],
    };
    const digestReport = evaluateMultiFileRefactor(pendingDigestConflict);
    expect(digestReport.recovery!.entries[0].state).toBe("stale-before-write");
    expect(digestReport.recovery!.entries[0].currentRevisionMatches).toBe(true);
    expect(digestReport.recovery!.entries[0].canResume).toBe(false);
  });

  it("validates arguments, edit/review/expected-revision shapes, interrupt inputs and exposes the read-class tool", async () => {
    const valid = (): MultiFileRefactorOptions => baseOptions();
    expect(() => evaluateMultiFileRefactor(null as never)).toThrow(/must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), rename: null as never })).toThrow(/rename must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), rename: { oldName: "", newName: "newFunc" } })).toThrow(/rename\.oldName/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), rename: { oldName: "oldFunc", newName: "" } })).toThrow(/rename\.newName/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), rename: { oldName: "same", newName: "same" } })).toThrow(/must differ/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), rename: { oldName: "a", newName: "b", description: "" } })).toThrow(/rename\.description/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), roots: [] })).toThrow(/roots must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), roots: Array(51).fill({ id: "x" }) as never })).toThrow(/roots must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), roots: [null as never] })).toThrow(/roots\[0\] must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), roots: [{ id: "" }] })).toThrow(/roots\[0\]\.id/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), roots: [{ id: "a" }, { id: "a" }] })).toThrow(/Duplicate root id/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), roots: [{ id: "a", label: "" }] })).toThrow(/roots\[0\]\.label/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [] })).toThrow(/files must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: Array(501).fill({}) as never })).toThrow(/files must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [null as never] })).toThrow(/files\[0\] must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [{ ...valid().files[0], path: "" }] })).toThrow(/files\[0\]\.path/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [valid().files[0], valid().files[0]] })).toThrow(/Duplicate file snapshot path/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [{ ...valid().files[0], root: "nope" }] })).toThrow(/references unknown root/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [{ ...valid().files[0], revision: "" }] })).toThrow(/files\[0\]\.revision/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [{ ...valid().files[0], text: 3 as never }] })).toThrow(/files\[0\]\.text must be a string/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [{ ...valid().files[0], text: "x".repeat(2_000_001) }] })).toThrow(/limited to 2000000/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [{ ...valid().files[0], dirty: "yes" as never }] })).toThrow(/files\[0\]\.dirty must be a boolean/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [{ ...valid().files[0], closed: 1 as never }] })).toThrow(/files\[0\]\.closed must be a boolean/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), files: [{ ...valid().files[0], generated: "no" as never }] })).toThrow(/files\[0\]\.generated must be a boolean/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [] })).toThrow(/edits must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: Array(2001).fill({}) as never })).toThrow(/edits must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [null as never] })).toThrow(/edits\[0\] must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [headerEdit, { ...sourceEdit, id: "decl" }] })).toThrow(/Duplicate edit id/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [{ ...headerEdit, path: "missing.hpp" }] })).toThrow(/references unknown file/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [{ ...headerEdit, range: null as never }] })).toThrow(/edits\[0\]\.range must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [{ ...headerEdit, range: { start: null as never, end: headerEdit.range.end } }] })).toThrow(/range\.start must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [{ ...headerEdit, range: { start: { line: -1, character: 0 }, end: headerEdit.range.end } }] })).toThrow(/range\.start\.line must be a non-negative integer/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [{ ...headerEdit, range: { start: { line: 0, character: 1.5 }, end: headerEdit.range.end } }] })).toThrow(/range\.start\.character must be a non-negative integer/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [{ ...headerEdit, range: { start: headerEdit.range.start, end: { line: 0, character: -1 } } }] })).toThrow(/range\.end\.character must be a non-negative integer/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [{ ...headerEdit, newText: 5 as never }] })).toThrow(/edits\[0\]\.newText must be a string/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [{ ...headerEdit, newText: "x".repeat(1_000_001) }] })).toThrow(/newText is limited to 1000000/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), edits: [{ ...headerEdit, expectedText: 5 as never }] })).toThrow(/expectedText must be a string/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), expectedRevisions: [] as never })).toThrow(/expectedRevisions must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), expectedRevisions: { "missing": "r" } })).toThrow(/references unknown file/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), expectedRevisions: { [headerPath]: "" } })).toThrow(/expectedRevisions\.include/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), expectedRevisions: { [headerPath]: "h1" } })).toThrow(/is missing affected file/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), reviews: "no" as never })).toThrow(/reviews must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), reviews: Array(501).fill({}) as never })).toThrow(/reviews must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), reviews: [null as never] })).toThrow(/reviews\[0\] must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), reviews: [{ path: "missing", decision: "accept" }] })).toThrow(/references unknown file/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), reviews: [{ path: generatedPath, decision: "accept" }] })).toThrow(/without proposed edits/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), reviews: [{ path: headerPath, decision: "accept" }, { path: headerPath, decision: "reject" }] })).toThrow(/Duplicate review decision/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), reviews: [{ path: headerPath, decision: "maybe" as never }] })).toThrow(/must be accept or reject/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), allowGenerated: "yes" as never })).toThrow(/allowGenerated must be a boolean/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: null as never })).toThrow(/interrupt must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: "x" as never } })).toThrow(/writtenFiles must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [null as never] } })).toThrow(/writtenFiles\[0\]/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: ["missing"] } })).toThrow(/references unknown file/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [headerPath, headerPath] } })).toThrow(/Duplicate interrupt\.writtenFiles/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: ["include/foo.hpp"], externalEdits: "x" as never } })).toThrow(/externalEdits must be an array/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [], externalEdits: [null as never] } })).toThrow(/externalEdits\[0\] must be an object/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [], externalEdits: [{ path: "missing", revision: "r", text: "x" }] } })).toThrow(/references unknown file/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [], externalEdits: [{ path: generatedPath, revision: "r", text: "x" }] } })).toThrow(/without proposed edits/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [], externalEdits: [{ path: headerPath, revision: "r1", text: "x" }, { path: headerPath, revision: "r2", text: "y" }] } })).toThrow(/Duplicate external edit/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [], externalEdits: [{ path: headerPath, revision: "", text: "x" }] } })).toThrow(/externalEdits\[0\]\.revision/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [], externalEdits: [{ path: headerPath, revision: "r1", text: 1 as never }] } })).toThrow(/externalEdits\[0\]\.text must be a string/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [generatedPath] } })).toThrow(/not an apply-ready affected file/);
    expect(() => evaluateMultiFileRefactor({ ...valid(), interrupt: { writtenFiles: [], externalEdits: [{ path: generatedPath, revision: "r1", text: "x" }] } })).toThrow(/without proposed edits/);

    const tool = multiFileRefactorTool();
    expect(tool.name).toBe("app__plan_multi_file_refactor");
    expect(tool.description).toMatch(/Never writes files, persists journals, launches language servers or executes undo/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; affectedPaths: string[] };
    expect(output.status).toBe("ready");
    expect(output.affectedPaths).toEqual([headerPath, sourcePath]);
  });
});
