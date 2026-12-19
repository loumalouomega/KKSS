import { describe, expect, it } from "vitest";
import {
  evaluateReviewerResponse,
  reviewerResponseTool,
  type ReviewerResponseOptions,
} from "../app/main/services/workflows/reviewerResponse";

function baseOptions(): ReviewerResponseOptions {
  return {
    manuscriptId: "paper-1",
    submitted: {
      revision: "sub-1",
      blocks: [
        { id: "b1", page: 2, section: "Introduction", text: "The beam is fixed at both ends." },
        { id: "b2", page: 3, section: "Results", text: "Peak stress is 100 MPa." },
        { id: "b3", page: 4, section: "Discussion", text: "Mesh convergence was not shown." },
        { id: "b4", page: 5, section: "Appendix", text: "Old appendix text." },
      ],
    },
    revised: {
      revision: "rev-2",
      blocks: [
        { id: "b1", page: 2, section: "Introduction", text: "The beam is fixed at both ends." },
        { id: "b2", page: 4, section: "Results", text: "Peak stress is 100 MPa after mesh refinement." },
        { id: "b3new", page: 5, section: "Results", text: "Mesh convergence is shown in Figure 3." },
      ],
    },
    commits: [
      { id: "abc", hash: "abc123", message: "Clarify supports", files: ["paper.tex"] },
      { id: "def", hash: "def456", message: "Add convergence plot", files: ["figures/conv.pdf"] },
    ],
    experiments: [
      { id: "exp1", studyId: "s1", runId: "r1", summary: "Verified cantilever displacement", verdict: "pass", digest: "dig1" },
      { id: "exp2", studyId: "s1", runId: "r2", summary: "Mesh sensitivity study", verdict: "marginal", digest: "dig2" },
    ],
    reviewerComments: [
      { id: "c1", reviewer: "R1", comment: "Please clarify boundary conditions.", submittedBlockId: "b1", commitIds: ["abc"], experimentIds: ["exp1"] },
      { id: "c2", reviewer: "R1", comment: "Peak stress value needs mesh details.", submittedBlockId: "b2", commitIds: ["abc", "def"] },
      { id: "c3", reviewer: "R2", comment: "Where is mesh convergence shown?", submittedBlockId: "b3", revisedBlockId: "b3new", experimentIds: ["exp2"] },
      { id: "c4", reviewer: "R2", comment: "Appendix claim should be revised.", submittedBlockId: "b4" },
      { id: "c5", reviewer: "R3", comment: "Explain fix <script>alert(1)</script>.", submittedBlockId: "b1" },
    ],
    responseDrafts: [
      {
        id: "d1", commentId: "c1", text: "We clarified the boundary conditions.", resolved: true,
        citations: [{ kind: "passage", ref: "submitted:b1" }, { kind: "commit", ref: "abc" }, { kind: "experiment", ref: "exp1" }],
      },
      {
        id: "d2", commentId: "c2", text: "We added mesh details.", resolved: true,
        citations: [{ kind: "passage", ref: "revised:b2" }, { kind: "commit", ref: "def" }],
      },
      {
        id: "d3", commentId: "c3", text: "Convergence now appears in Figure 3.", resolved: true,
        citations: [{ kind: "passage", ref: "revised:b3new" }, { kind: "experiment", ref: "exp2" }],
      },
      {
        id: "d4", commentId: "c4", text: "We removed the appendix claim.", resolved: true,
        citations: [{ kind: "passage", ref: "submitted:b4" }],
      },
      {
        id: "d5", commentId: "c5", text: "We fixed it.", resolved: true,
        citations: [{ kind: "passage", ref: "bad" }, { kind: "commit", ref: "missing" }, { kind: "experiment", ref: "ghost" }],
      },
    ],
  };
}

describe("reviewer response workspace", () => {
  it("preserves the submitted snapshot, maps revised page references, validates draft evidence/pagination resolution and renders an escaped response letter", () => {
    const report = evaluateReviewerResponse(baseOptions());
    expect(report.version).toBe(1);
    expect(report.manuscriptId).toBe("paper-1");
    expect(report.submittedSnapshot).toMatchObject({
      revision: "sub-1", blockCount: 4, pages: [2, 3, 4, 5], preserved: true,
      immutableNote: "The submitted revision snapshot and digest are immutable; comments, revised pagination and drafts never modify it.",
    });
    expect(report.submittedSnapshot.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(report.submittedSnapshot.blocks[0]).toEqual({ id: "b1", page: 2, text: "The beam is fixed at both ends.", section: "Introduction" });
    expect(report.revised).toEqual({ revision: "rev-2", blockCount: 3, pages: [2, 4, 5] });
    expect(report.commits).toEqual([
      { id: "abc", hash: "abc123", message: "Clarify supports", files: ["paper.tex"] },
      { id: "def", hash: "def456", message: "Add convergence plot", files: ["figures/conv.pdf"] },
    ]);
    expect(report.experiments).toEqual([
      { id: "exp1", studyId: "s1", runId: "r1", summary: "Verified cantilever displacement", verdict: "pass", digest: "dig1" },
      { id: "exp2", studyId: "s1", runId: "r2", summary: "Mesh sensitivity study", verdict: "marginal", digest: "dig2" },
    ]);

    const comments = Object.fromEntries(report.comments.map(comment => [comment.id, comment]));
    expect(comments.c1).toMatchObject({
      reviewer: "R1", comment: "Please clarify boundary conditions.",
      submittedPassage: { id: "b1", page: 2, section: "Introduction", text: "The beam is fixed at both ends." },
      revisedPassage: { id: "b1", page: 2, section: "Introduction", text: "The beam is fixed at both ends." },
      pageReference: { submittedPage: 2, revisedPage: 2, revisedBlockId: "b1", pageChanged: false, reason: null },
      passageMissing: false, textChanged: false, status: "resolved", resolved: true, unresolvedReasons: [],
    });
    expect(comments.c1.linkedCommits).toEqual([report.commits[0]]);
    expect(comments.c1.linkedExperiments).toEqual([report.experiments[0]]);
    expect(comments.c1.drafts).toEqual([{
      id: "d1", commentId: "c1", text: "We clarified the boundary conditions.", resolvedByAuthor: true,
      citations: [
        { kind: "passage", ref: "submitted:b1", valid: true, label: "submitted passage b1 (p. 2)", reason: null },
        { kind: "commit", ref: "abc", valid: true, label: "commit abc abc123 (Clarify supports)", reason: null },
        { kind: "experiment", ref: "exp1", valid: true, label: "experiment exp1 (study s1, run r1: Verified cantilever displacement)", reason: null },
      ],
      evidenceComplete: true, valid: true, issues: [], requiresReview: true, submitted: false,
    }]);

    expect(comments.c2).toMatchObject({
      submittedPassage: { id: "b2", page: 3 },
      revisedPassage: { id: "b2", page: 4, text: "Peak stress is 100 MPa after mesh refinement." },
      pageReference: { submittedPage: 3, revisedPage: 4, revisedBlockId: "b2", pageChanged: true, reason: null },
      textChanged: true, status: "resolved", resolved: true, unresolvedReasons: [],
    });
    expect(comments.c2.linkedCommits.map(commit => commit.id)).toEqual(["abc", "def"]);
    expect(comments.c2.drafts[0].citations.map(citation => [citation.ref, citation.valid])).toEqual([["revised:b2", true], ["def", true]]);

    expect(comments.c3).toMatchObject({
      submittedPassage: { id: "b3", page: 4 },
      revisedPassage: { id: "b3new", page: 5, section: "Results", text: "Mesh convergence is shown in Figure 3." },
      pageReference: { submittedPage: 4, revisedPage: 5, revisedBlockId: "b3new", pageChanged: true, reason: null },
      textChanged: true, status: "resolved", resolved: true, unresolvedReasons: [],
    });
    expect(comments.c3.linkedExperiments.map(experiment => experiment.id)).toEqual(["exp2"]);
    expect(comments.c3.drafts[0].citations).toEqual([
      { kind: "passage", ref: "revised:b3new", valid: true, label: "revised passage b3new (p. 5)", reason: null },
      { kind: "experiment", ref: "exp2", valid: true, label: "experiment exp2 (study s1, run r2: Mesh sensitivity study)", reason: null },
    ]);

    expect(comments.c4).toMatchObject({
      submittedPassage: { id: "b4", page: 5 },
      revisedPassage: null,
      pageReference: { submittedPage: 5, revisedPage: null, revisedBlockId: null, pageChanged: null, reason: 'Passage "b4" was not found in revised revision "rev-2".' },
      passageMissing: true, textChanged: false, status: "draft", resolved: false,
      unresolvedReasons: ['Passage "b4" was not found in revised revision "rev-2".'],
    });
    expect(comments.c4.drafts[0]).toMatchObject({ evidenceComplete: true, valid: true, resolvedByAuthor: true });

    expect(comments.c5).toMatchObject({
      reviewer: "R3", submittedPassage: { id: "b1", page: 2 }, revisedPassage: { id: "b1", page: 2 },
      pageReference: { submittedPage: 2, revisedPage: 2, revisedBlockId: "b1", pageChanged: false, reason: null },
      status: "draft", resolved: false,
    });
    const d5 = comments.c5.drafts[0];
    expect(d5).toMatchObject({
      id: "d5", resolvedByAuthor: true, evidenceComplete: false, valid: false,
      issues: [
        'Passage citation "bad" must use submitted:<blockId> or revised:<blockId>.',
        'Cited commit "missing" does not exist.',
        'Cited experiment "ghost" does not exist.',
      ],
    });
    expect(comments.c5.drafts[0].citations).toEqual([
      { kind: "passage", ref: "bad", valid: false, label: null, reason: 'Passage citation "bad" must use submitted:<blockId> or revised:<blockId>.' },
      { kind: "commit", ref: "missing", valid: false, label: null, reason: 'Cited commit "missing" does not exist.' },
      { kind: "experiment", ref: "ghost", valid: false, label: null, reason: 'Cited experiment "ghost" does not exist.' },
    ]);
    expect(comments.c5.unresolvedReasons).toEqual([
      "Draft marked resolved has incomplete evidence citations: Passage citation \"bad\" must use submitted:<blockId> or revised:<blockId>. Cited commit \"missing\" does not exist. Cited experiment \"ghost\" does not exist.",
    ]);

    expect(report.paginationChanges).toEqual([
      {
        commentId: "c2", submittedBlockId: "b2", submittedPage: 3, revisedPage: 4, revisedBlockId: "b2",
        change: "moved", pageChanged: true, reason: null, unresolved: false,
      },
      {
        commentId: "c3", submittedBlockId: "b3", submittedPage: 4, revisedPage: 5, revisedBlockId: "b3new",
        change: "moved", pageChanged: true, reason: null, unresolved: false,
      },
      {
        commentId: "c4", submittedBlockId: "b4", submittedPage: 5, revisedPage: null, revisedBlockId: null,
        change: "missing", pageChanged: null, reason: 'Passage "b4" was not found in revised revision "rev-2".', unresolved: true,
      },
    ]);
    expect(report.unresolvedCommentIds).toEqual(["c4", "c5"]);
    expect(report.unresolvedAfterPaginationChange).toEqual(["c4"]);
    expect(report.summary).toEqual({
      commentCount: 5, draftCount: 5, validDraftCount: 4, resolvedCommentCount: 3,
      unresolvedCommentCount: 2, paginationChangedCommentCount: 2, passageMissingCount: 1,
      unresolvedAfterPaginationChangeCount: 1, linkedCommitCount: 2, linkedExperimentCount: 2,
      citationCount: 11, validCitationCount: 8, invalidCitationCount: 3,
    });
    expect(report.drafts.map(draft => [draft.id, draft.valid])).toEqual([["d1", true], ["d2", true], ["d3", true], ["d4", true], ["d5", false]]);
    expect(report).toMatchObject({ requiresAuthorReview: true, submitted: false, submissionStatus: "draft", executionAllowed: false });

    expect(report.responseLetter.markdown).toContain("# Response to reviewers — paper-1");
    expect(report.responseLetter.markdown).toContain("- Submitted revision: sub-1 (immutable snapshot digest " + report.submittedSnapshot.digest + ")");
    expect(report.responseLetter.markdown).toContain("- Revised revision: rev-2");
    expect(report.responseLetter.markdown).toContain("- Reviewer comments: 5; resolved: 3; unresolved: 2");
    expect(report.responseLetter.markdown).toContain("- Unresolved after pagination changes: c4");
    expect(report.responseLetter.markdown).toContain("- **c4**: Passage \"b4\" was not found in revised revision \"rev-2\".");
    expect(report.responseLetter.markdown).toContain("## Comment c2 — R1");
    expect(report.responseLetter.markdown).toContain("Revised passage: b2, page 4 (moved from page 3)");
    expect(report.responseLetter.markdown).toContain("Linked commits: abc (abc123) Clarify supports; def (def456) Add convergence plot");
    expect(report.responseLetter.markdown).toContain("Status: RESOLVED");
    expect(report.responseLetter.markdown).toContain("Status: DRAFT — Passage \"b4\" was not found in revised revision \"rev-2\".");
    expect(report.responseLetter.markdown).toContain("- Cited evidence: submitted passage b1 (p. 2)");
    expect(report.responseLetter.markdown).toContain("### Response draft d5");
    expect(report.responseLetter.markdown).toContain("> Explain fix <script>alert(1)</script>.");
    expect(report.responseLetter.html).toContain("<!doctype html>");
    expect(report.responseLetter.html).toContain('<section id="comment-c2">');
    expect(report.responseLetter.html).toContain("Revised passage: b2, page 4 (moved from page 3)");
    expect(report.responseLetter.html).toContain("Status: RESOLVED");
    expect(report.responseLetter.html).toContain("Explain fix &lt;script&gt;alert(1)&lt;/script&gt;.");
    expect(report.responseLetter.html).not.toContain("<script>alert");
    expect(report.responseLetter.html).toContain("INVALID: Cited commit &quot;missing&quot; does not exist.");

    expect(report.findings).toContain('Reviewer response workspace for "paper-1": submitted revision "sub-1" preserved as immutable snapshot ' + report.submittedSnapshot.digest.slice(0, 12) + '… (4 block(s)); revised revision "rev-2" has 3 block(s); 5 comment(s), 5 draft(s), 3 resolved, 2 unresolved.');
    expect(report.findings).toContain('Pagination change for comment "c2": submitted passage "b2" page 3 moved to page 4 (block b2) and is resolved.');
    expect(report.findings).toContain('Pagination change for comment "c4": submitted passage "b4" page 5 is missing in the revised manuscript (Passage "b4" was not found in revised revision "rev-2".) and remains unresolved.');
    expect(report.findings).toContain('Unresolved reviewer comment "c4" (draft): Passage "b4" was not found in revised revision "rev-2".');
    expect(report.findings).toContain('Response draft "d5" for comment "c5" has incomplete evidence: Passage citation "bad" must use submitted:<blockId> or revised:<blockId>. Cited commit "missing" does not exist. Cited experiment "ghost" does not exist.');
    expect(report.findings).toContain("Unresolved comments affected by pagination changes: c4.");
    expect(report.findings).toContain("Response letter prepared (Markdown and escaped HTML) for author review; submitted=false, requiresAuthorReview=true.");
    expect(report.formula).toMatch(/submittedSnapshot\.digest = SHA-256/);
    expect(report.assumptions.join(" ")).toMatch(/Passage citations use the documented submitted:<blockId>\/revised:<blockId>/);
    expect(report.exclusions.join(" ")).toMatch(/No document comparison, quote matching/);
  });

  it("handles no-draft open comments and unresolved draft citations, and validates inputs and tool invocation", async () => {
    const minimal = (): ReviewerResponseOptions => ({
      submitted: { revision: "s1", blocks: [{ id: "p1", page: 1, text: "Original passage." }] },
      revised: { revision: "r2", blocks: [{ id: "p1", page: 2, text: "Revised passage." }] },
      reviewerComments: [{ id: "c1", comment: "Please improve this." , submittedBlockId: "p1" }],
    });
    const open = evaluateReviewerResponse(minimal());
    expect(open.comments[0]).toMatchObject({
      reviewer: null, status: "open", resolved: false,
      unresolvedReasons: ["No response draft has been prepared."],
      pageReference: { submittedPage: 1, revisedPage: 2, revisedBlockId: "p1", pageChanged: true, reason: null },
    });
    expect(open.summary).toMatchObject({
      commentCount: 1, draftCount: 0, resolvedCommentCount: 0, unresolvedCommentCount: 1,
      paginationChangedCommentCount: 1, unresolvedAfterPaginationChangeCount: 1,
    });
    expect(open.unresolvedAfterPaginationChange).toEqual(["c1"]);
    expect(open.responseLetter.markdown).toContain("[No response draft yet]");
    expect(open.responseLetter.html).toContain("<p>[No response draft yet]</p>");

    const draftUnresolved = evaluateReviewerResponse({
      ...minimal(),
      responseDrafts: [{ commentId: "c1", text: "Draft without citations." }],
    });
    expect(draftUnresolved.comments[0]).toMatchObject({
      status: "draft", resolved: false,
      unresolvedReasons: ["Response draft(s) are not marked resolved by the author."],
    });
    expect(draftUnresolved.drafts[0]).toMatchObject({
      id: "draft-1", resolvedByAuthor: false, evidenceComplete: false, valid: false,
      issues: ["Draft has no cited evidence."], citations: [],
    });

    const resolvedMinimal = evaluateReviewerResponse({
      ...minimal(),
      responseDrafts: [{ commentId: "c1", text: "Fixed and cited.", resolved: true, citations: [{ kind: "passage", ref: "revised:p1" }] }],
    });
    expect(resolvedMinimal.comments[0]).toMatchObject({ status: "resolved", resolved: true, unresolvedReasons: [] });
    expect(resolvedMinimal.unresolvedCommentIds).toEqual([]);
    expect(resolvedMinimal.drafts[0].citations[0]).toEqual({
      kind: "passage", ref: "revised:p1", valid: true, label: "revised passage p1 (p. 2)", reason: null,
    });

    const opts = baseOptions();
    expect(() => evaluateReviewerResponse(null as never)).toThrow(/must be an object/);
    expect(() => evaluateReviewerResponse({ ...opts, manuscriptId: "" })).toThrow(/manuscriptId/);
    expect(() => evaluateReviewerResponse({ ...opts, submitted: null as never })).toThrow(/submitted must be an object/);
    expect(() => evaluateReviewerResponse({ ...opts, revised: null as never })).toThrow(/revised must be an object/);
    expect(() => evaluateReviewerResponse({ ...opts, submitted: { ...opts.submitted, revision: "" } })).toThrow(/submitted\.revision/);
    expect(() => evaluateReviewerResponse({ ...opts, revised: { ...opts.revised, revision: "" } })).toThrow(/revised\.revision/);
    expect(() => evaluateReviewerResponse({ ...opts, submitted: { ...opts.submitted, blocks: [] } })).toThrow(/at least one manuscript block/);
    expect(() => evaluateReviewerResponse({ ...opts, submitted: { ...opts.submitted, blocks: [null as never] } })).toThrow(/must be an object/);
    expect(() => evaluateReviewerResponse({ ...opts, submitted: { ...opts.submitted, blocks: [{ id: "x", page: 1, text: "a" }, { id: "x", page: 2, text: "b" }] } })).toThrow(/Duplicate block id/);
    expect(() => evaluateReviewerResponse({ ...opts, submitted: { ...opts.submitted, blocks: [{ id: "", page: 1, text: "a" }] } })).toThrow(/id/);
    expect(() => evaluateReviewerResponse({ ...opts, submitted: { ...opts.submitted, blocks: [{ id: "x", page: 0, text: "a" }] } })).toThrow(/page must be a positive integer/);
    expect(() => evaluateReviewerResponse({ ...opts, submitted: { ...opts.submitted, blocks: [{ id: "x", page: 1, text: "" }] } })).toThrow(/text/);
    expect(() => evaluateReviewerResponse({ ...opts, submitted: { ...opts.submitted, blocks: [{ id: "x", page: 1, text: "a", section: "" }] } })).toThrow(/section/);
    expect(() => evaluateReviewerResponse({ ...opts, commits: "x" as never })).toThrow(/commits must be an array/);
    expect(() => evaluateReviewerResponse({ ...opts, commits: [null as never] })).toThrow(/must be an object/);
    expect(() => evaluateReviewerResponse({ ...opts, commits: [{ id: "a", hash: "h", message: "m" }, { id: "a", hash: "h2", message: "m2" }] })).toThrow(/Duplicate commit id/);
    expect(() => evaluateReviewerResponse({ ...opts, commits: [{ id: "a", hash: "", message: "m" }] })).toThrow(/hash/);
    expect(() => evaluateReviewerResponse({ ...opts, commits: [{ id: "a", hash: "h", message: "" }] })).toThrow(/message/);
    expect(() => evaluateReviewerResponse({ ...opts, commits: [{ id: "a", hash: "h", message: "m", files: [""] }] })).toThrow(/files\[0\]/);
    expect(() => evaluateReviewerResponse({ ...opts, experiments: {} as never })).toThrow(/experiments must be an array/);
    expect(() => evaluateReviewerResponse({ ...opts, experiments: [null as never] })).toThrow(/must be an object/);
    expect(() => evaluateReviewerResponse({ ...opts, experiments: [{ id: "e", studyId: "s", runId: "r", summary: "x" }, { id: "e", studyId: "s", runId: "r", summary: "y" }] })).toThrow(/Duplicate experiment id/);
    const exp = { id: "e", studyId: "s", runId: "r", summary: "x" };
    expect(() => evaluateReviewerResponse({ ...opts, experiments: [{ ...exp, studyId: "" }] })).toThrow(/studyId/);
    expect(() => evaluateReviewerResponse({ ...opts, experiments: [{ ...exp, runId: "" }] })).toThrow(/runId/);
    expect(() => evaluateReviewerResponse({ ...opts, experiments: [{ ...exp, summary: "" }] })).toThrow(/summary/);
    expect(() => evaluateReviewerResponse({ ...opts, experiments: [{ ...exp, verdict: "maybe" as never }] })).toThrow(/verdict/);
    expect(() => evaluateReviewerResponse({ ...opts, experiments: [{ ...exp, digest: "" }] })).toThrow(/digest/);
    expect(() => evaluateReviewerResponse({ ...opts, reviewerComments: [] })).toThrow(/at least one comment/);
    expect(() => evaluateReviewerResponse({ ...opts, reviewerComments: [null as never] })).toThrow(/must be an object/);
    const comment = opts.reviewerComments[0];
    expect(() => evaluateReviewerResponse({ ...opts, reviewerComments: [comment, comment] })).toThrow(/Duplicate reviewer comment id/);
    expect(() => evaluateReviewerResponse({ ...opts, reviewerComments: [{ ...comment, reviewer: "" }] })).toThrow(/reviewer/);
    expect(() => evaluateReviewerResponse({ ...opts, reviewerComments: [{ ...comment, comment: "" }] })).toThrow(/comment/);
    expect(() => evaluateReviewerResponse({ ...opts, reviewerComments: [{ ...comment, submittedBlockId: "ghost" }] })).toThrow(/unknown submitted block/);
    expect(() => evaluateReviewerResponse({ ...opts, reviewerComments: [{ ...comment, revisedBlockId: "ghost" }] })).toThrow(/unknown revised block/);
    expect(() => evaluateReviewerResponse({ ...opts, reviewerComments: [{ ...comment, commitIds: ["ghost"] }] })).toThrow(/unknown commit/);
    expect(() => evaluateReviewerResponse({ ...opts, reviewerComments: [{ ...comment, experimentIds: ["ghost"] }] })).toThrow(/unknown experiment/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: {} as never })).toThrow(/responseDrafts must be an array/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: [null as never] })).toThrow(/must be an object/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: [{ id: "d", commentId: "c1", text: "x" }, { id: "d", commentId: "c1", text: "y" }] })).toThrow(/Duplicate response draft id/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: [{ commentId: "ghost", text: "x" }] })).toThrow(/unknown reviewer comment/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: [{ commentId: "c1", text: "" }] })).toThrow(/text/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: [{ commentId: "c1", text: "x", resolved: "yes" as never }] })).toThrow(/resolved must be a boolean/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: [{ commentId: "c1", text: "x", citations: {} as never }] })).toThrow(/citations must be an array/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: [{ commentId: "c1", text: "x", citations: [null as never] }] })).toThrow(/must be an object/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: [{ commentId: "c1", text: "x", citations: [{ kind: "other" as never, ref: "x" }] }] })).toThrow(/kind must be passage, commit or experiment/);
    expect(() => evaluateReviewerResponse({ ...opts, responseDrafts: [{ commentId: "c1", text: "x", citations: [{ kind: "commit", ref: "" }] }] })).toThrow(/ref/);

    const tool = reviewerResponseTool();
    expect(tool.name).toBe("app__run_reviewer_response");
    const output = await tool.invoke(minimal() as unknown as Record<string, unknown>) as { summary: { commentCount: number; unresolvedCommentCount: number }; requiresAuthorReview: boolean };
    expect(output.summary).toMatchObject({ commentCount: 1, unresolvedCommentCount: 1 });
    expect(output.requiresAuthorReview).toBe(true);
  });
});
