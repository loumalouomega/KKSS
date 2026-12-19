import { describe, expect, it } from "vitest";
import {
  evaluateLinkRepair,
  linkRepairTool,
  type LinkRepairOptions,
} from "../app/main/services/workflows/linkRepair";

const projectAPath = "project-a/index.md";
const projectBPath = "project-b/report.md";
const projectALines = [
  "# Index",
  "Note [[old]] and alias [[old#Methods|methods alias]].",
  "Block [[old#^block1|block alias]] and qualified [[notes/old#Methods]].",
  'Markdown [old note](../vault/notes/old.md#Methods "Title").',
  "Guide qualified [[papers/guide]] and unqualified [[guide]].",
  'Guide md [guide](../vault/papers/guide.md) and embedded ![guide](../vault/papers/guide.md "Guide title").',
  "Figure ![[figure.png|300]] and plain ![[figure.png]].",
  'Figure md ![alt](../vault/attachments/figure.png "Cap").',
  "Stay ![plot](../vault/figures/plot.png) and ![[plot.png|200]].",
  "External [web](https://example.com/old.md).",
  "Self [top](#index) and [[#Index]].",
  "```md",
  "[[old]] [x](../vault/notes/old.md)",
  "```",
  "Inline `[[old]]` and `[x](../vault/notes/old.md)`.",
];
const projectAText = projectALines.join("\n");
const projectBText = [
  "[[old#Results|see results]]",
  "![figure](../vault/attachments/figure.png)",
  "[guide](../vault/papers/guide.md#Intro)",
].join("\n");

function baseOptions(): LinkRepairOptions {
  return {
    projects: [{ id: "project-a", label: "Project A" }, { id: "project-b", label: "Project B" }],
    vault: {
      root: "vault",
      notes: [
        { path: "vault/notes/new.md", aliases: ["New Note"] },
        { path: "vault/archive/papers/guide.md", headings: ["Intro"] },
      ],
      attachments: [
        { path: "vault/attachments/figure-v2.png" },
        { path: "vault/figures/plot.png" },
      ],
    },
    moves: [
      { kind: "note-move", from: "vault/notes/old.md", to: "vault/notes/new.md" },
      { kind: "directory-move", from: "vault/papers", to: "vault/archive/papers" },
      { kind: "attachment-rename", from: "vault/attachments/figure.png", to: "vault/attachments/figure-v2.png" },
    ],
    files: [
      { path: projectAPath, project: "project-a", revision: "a1", text: projectAText },
      { path: projectBPath, project: "project-b", revision: "b1", text: projectBText },
    ],
  };
}

describe("cross-project Obsidian link repair planner", () => {
  it("repairs wiki links, embeds, Markdown links and images across projects while preserving aliases, anchors, titles and code", () => {
    const report = evaluateLinkRepair(baseOptions());
    expect(report.version).toBe(1);
    expect(report.vault).toEqual({
      root: "vault", noteCount: 2, attachmentCount: 2,
      notePaths: ["vault/notes/new.md", "vault/archive/papers/guide.md"],
      attachmentPaths: ["vault/attachments/figure-v2.png", "vault/figures/plot.png"],
      moves: [
        { kind: "note-move", from: "vault/notes/old.md", to: "vault/notes/new.md", oldPath: "vault/notes/old.md", newPath: "vault/notes/new.md" },
        { kind: "directory-move", from: "vault/papers", to: "vault/archive/papers", oldPath: "vault/papers", newPath: "vault/archive/papers" },
        { kind: "attachment-rename", from: "vault/attachments/figure.png", to: "vault/attachments/figure-v2.png", oldPath: "vault/attachments/figure.png", newPath: "vault/attachments/figure-v2.png" },
      ],
    });
    expect(report.status).toBe("ready");
    expect(report.affectedPaths).toEqual([projectAPath, projectBPath]);
    expect(report.summary).toEqual({
      fileCount: 2, affectedFileCount: 2, linkCount: 19, okCount: 5, repairCount: 14,
      unresolvedCount: 0, ambiguousCount: 0, preservedCodeLinks: 4, ignoredExternalLinks: 1, hunkCount: 14,
    });
    const fileA = report.files[0];
    expect(fileA.path).toBe(projectAPath);
    expect(fileA.project).toBe("project-a");
    expect(fileA.revision).toBe("a1");
    expect(fileA.status).toBe("ready");
    expect(fileA.counts).toEqual({ ok: 5, repair: 11, unresolved: 0, ambiguous: 0, preservedCodeLinks: 4, ignoredExternalLinks: 1 });
    expect(fileA.links).toHaveLength(16);
    expect(fileA.hunks).toHaveLength(11);
    expect(fileA.reviewDecision).toBeNull();
    expect(fileA.originalDigest).toMatch(/^[0-9a-f]{16}$/);
    expect(fileA.proposedDigest).toMatch(/^[0-9a-f]{16}$/);
    expect(fileA.proposedText).toBe(projectALines.map(line => {
      if (line.startsWith("Note ")) return "Note [[new]] and alias [[new#Methods|methods alias]].";
      if (line.startsWith("Block ")) return "Block [[new#^block1|block alias]] and qualified [[notes/new#Methods]].";
      if (line.startsWith("Markdown ")) return 'Markdown [old note](../vault/notes/new.md#Methods "Title").';
      if (line.startsWith("Guide qualified ")) return "Guide qualified [[archive/papers/guide]] and unqualified [[guide]].";
      if (line.startsWith("Guide md ")) return 'Guide md [guide](../vault/archive/papers/guide.md) and embedded ![guide](../vault/archive/papers/guide.md "Guide title").';
      if (line.startsWith("Figure !")) return "Figure ![[figure-v2.png|300]] and plain ![[figure-v2.png]].";
      if (line.startsWith("Figure md ")) return 'Figure md ![alt](../vault/attachments/figure-v2.png "Cap").';
      return line;
    }).join("\n"));

    expect(fileA.hunks[0]).toEqual({
      index: 0, line: 2, column: 6, kind: "wiki", oldRaw: "[[old]]", newRaw: "[[new]]",
      preview: "@@ project-a/index.md 2:6 @@\n-[[old]]\n+[[new]]",
    });
    expect(fileA.hunks.map(hunk => [hunk.kind, hunk.oldRaw, hunk.newRaw])).toEqual([
      ["wiki", "[[old]]", "[[new]]"],
      ["wiki", "[[old#Methods|methods alias]]", "[[new#Methods|methods alias]]"],
      ["wiki", "[[old#^block1|block alias]]", "[[new#^block1|block alias]]"],
      ["wiki", "[[notes/old#Methods]]", "[[notes/new#Methods]]"],
      ["markdown", '[old note](../vault/notes/old.md#Methods "Title")', '[old note](../vault/notes/new.md#Methods "Title")'],
      ["wiki", "[[papers/guide]]", "[[archive/papers/guide]]"],
      ["markdown", "[guide](../vault/papers/guide.md)", "[guide](../vault/archive/papers/guide.md)"],
      ["image-markdown", '![guide](../vault/papers/guide.md "Guide title")', '![guide](../vault/archive/papers/guide.md "Guide title")'],
      ["embed-wiki", "![[figure.png|300]]", "![[figure-v2.png|300]]"],
      ["embed-wiki", "![[figure.png]]", "![[figure-v2.png]]"],
      ["image-markdown", '![alt](../vault/attachments/figure.png "Cap")', '![alt](../vault/attachments/figure-v2.png "Cap")'],
    ]);

    // Detailed link records: anchors, aliases, current/ok, self links and moved targets.
    expect(fileA.links.find(link => link.line === 2 && link.column === 6)).toMatchObject({
      kind: "wiki", raw: "[[old]]", target: "old", anchor: null, status: "repair", resolution: "moved",
      oldTargetPath: "vault/notes/old.md", newTargetPath: "vault/notes/new.md", newTarget: "new", newRaw: "[[new]]", candidates: [], reason: null,
    });
    expect(fileA.links.find(link => link.line === 3 && link.raw === "[[old#^block1|block alias]]")).toMatchObject({
      target: "old", anchor: "#^block1", status: "repair", newTarget: "new", newRaw: "[[new#^block1|block alias]]",
    });
    expect(fileA.links.find(link => link.raw === "[[notes/old#Methods]]")).toMatchObject({
      target: "notes/old", anchor: "#Methods", newTarget: "notes/new", newRaw: "[[notes/new#Methods]]",
    });
    expect(fileA.links.find(link => link.raw === "[[guide]]")).toMatchObject({
      status: "ok", resolution: "current", oldTargetPath: null, newTargetPath: "vault/archive/papers/guide.md", newTarget: null,
    });
    expect(fileA.links.find(link => link.raw === "![[figure.png|300]]")).toMatchObject({
      kind: "embed-wiki", target: "figure.png", status: "repair", newTarget: "figure-v2.png", newRaw: "![[figure-v2.png|300]]",
    });
    expect(fileA.links.find(link => link.raw === "[top](#index)")).toMatchObject({
      status: "ok", resolution: "self", target: "#index", anchor: "#index", reason: "Same-page fragment link has no file target.",
    });
    expect(fileA.links.find(link => link.raw === "[[#Index]]")).toMatchObject({
      status: "ok", resolution: "self", target: "", anchor: "#Index", reason: "Same-page anchor link has no file target.",
    });
    // Code fences and inline code stayed byte-identical.
    const outputLines = (fileA.proposedText as string).split("\n");
    expect(outputLines.slice(11, 15)).toEqual(projectALines.slice(11, 15));
    expect(outputLines[14]).toBe("Inline `[[old]]` and `[x](../vault/notes/old.md)`.");

    const fileB = report.files[1];
    expect(fileB.status).toBe("ready");
    expect(fileB.hunks.map(hunk => [hunk.oldRaw, hunk.newRaw])).toEqual([
      ["[[old#Results|see results]]", "[[new#Results|see results]]"],
      ["![figure](../vault/attachments/figure.png)", "![figure](../vault/attachments/figure-v2.png)"],
      ["[guide](../vault/papers/guide.md#Intro)", "[guide](../vault/archive/papers/guide.md#Intro)"],
    ]);
    expect(fileB.links.find(link => link.raw === "[guide](../vault/papers/guide.md#Intro)")).toMatchObject({
      anchor: "#Intro", newTargetPath: "vault/archive/papers/guide.md",
    });

    expect(report.projectSummaries).toEqual([
      {
        project: "project-a", label: "Project A", fileCount: 1, affectedFiles: [projectAPath],
        linkCount: 16, okCount: 5, repairCount: 11, unresolvedCount: 0, ambiguousCount: 0,
        preservedCodeLinks: 4, ignoredExternalLinks: 1,
      },
      {
        project: "project-b", label: "Project B", fileCount: 1, affectedFiles: [projectBPath],
        linkCount: 3, okCount: 0, repairCount: 3, unresolvedCount: 0, ambiguousCount: 0,
        preservedCodeLinks: 0, ignoredExternalLinks: 0,
      },
    ]);
    expect(report.review).toEqual({
      required: true, complete: false,
      entries: [{ path: projectAPath, decision: null }, { path: projectBPath, decision: null }],
      acceptedPaths: [], rejectedPaths: [], pendingPaths: [projectAPath, projectBPath],
    });
    expect(report.readyToApply).toBe(false);
    expect(report.readyToApplyReason).toBe("File-level review is pending for 2 affected file(s): project-a/index.md, project-b/report.md.");
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('Obsidian link repair across 2 project(s) and vault root "vault" with 2 note(s) and 2 attachment(s), 3 move(s): status ready; 19 link(s) checked (5 ok, 14 repair, 0 unresolved, 0 ambiguous), 14 hunk(s) in 2 affected file(s), 4 code link(s) preserved, 1 external link(s) ignored; readyToApply=false.');
    expect(report.findings).toContain("@@ project-a/index.md 2:6 @@\n-[[old]]\n+[[new]]");
    expect(report.findings).toContain(`Repair "${projectAPath}" 2:24: [[old#Methods|methods alias]] -> [[new#Methods|methods alias]] (old vault/notes/old.md -> new vault/notes/new.md, anchor #Methods preserved).`);
    expect(report.findings).toContain("Draft only: hunks are per-file repair previews requiring explicit review approval; nothing was written, renamed or executed (applied=false, requiresReview=true, executionAllowed=false).");
    expect(report.formula).toMatch(/Wiki links !\?\\\[\\\[/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied inputs/);
    expect(report.exclusions.join(" ")).toMatch(/No filesystem scanning/);

    // Explicit file-level review.
    const accepted = baseOptions();
    accepted.reviews = [{ path: projectAPath, decision: "accept" }, { path: projectBPath, decision: "accept" }];
    const acceptedReport = evaluateLinkRepair(accepted);
    expect(acceptedReport.review.complete).toBe(true);
    expect(acceptedReport.review.acceptedPaths).toEqual([projectAPath, projectBPath]);
    expect(acceptedReport.readyToApply).toBe(true);
    expect(acceptedReport.readyToApplyReason).toBeNull();
    const rejected = baseOptions();
    rejected.reviews = [{ path: projectAPath, decision: "accept" }, { path: projectBPath, decision: "reject" }];
    const rejectedReport = evaluateLinkRepair(rejected);
    expect(rejectedReport.review.complete).toBe(true);
    expect(rejectedReport.review.rejectedPaths).toEqual([projectBPath]);
    expect(rejectedReport.readyToApply).toBe(false);
    expect(rejectedReport.readyToApplyReason).toBe(`Rejected file(s) ${projectBPath} prevent applying the link repairs; re-plan or accept every affected file.`);
  });

  it("reports duplicate-filename ambiguity and unresolved links without rewriting them and blocks approval", () => {
    const duplicate = baseOptions();
    duplicate.vault.notes.push({ path: "vault/notes/dup.md" }, { path: "vault/archive/dup.md" });
    duplicate.files = [{
      path: projectAPath, project: "project-a", revision: "a1",
      text: "[[dup]]\n[[old]]",
    }];
    const duplicateReport = evaluateLinkRepair(duplicate);
    expect(duplicateReport.status).toBe("blocked");
    expect(duplicateReport.files[0].status).toBe("blocked");
    expect(duplicateReport.files[0].counts).toEqual({
      ok: 0, repair: 1, unresolved: 0, ambiguous: 1, preservedCodeLinks: 0, ignoredExternalLinks: 0,
    });
    expect(duplicateReport.files[0].links[0]).toEqual({
      line: 1, column: 1, kind: "wiki", raw: "[[dup]]", target: "dup", anchor: null,
      status: "ambiguous", resolution: "ambiguous", oldTargetPath: null, newTargetPath: null,
      newTarget: null, newRaw: null, candidates: ["vault/archive/dup.md", "vault/notes/dup.md"],
      reason: 'Wiki target "dup" matches multiple current vault entries: vault/archive/dup.md, vault/notes/dup.md.',
    });
    expect(duplicateReport.files[0].links[1]).toMatchObject({ line: 2, status: "repair", newRaw: "[[new]]" });
    expect(duplicateReport.files[0].hunks).toHaveLength(1);
    expect(duplicateReport.files[0].proposedText).toBe("[[dup]]\n[[new]]");
    expect(duplicateReport.affectedPaths).toEqual([projectAPath]);
    expect(duplicateReport.blockers).toEqual([
      `project-a/index.md:1:1: Wiki target "dup" matches multiple current vault entries: vault/archive/dup.md, vault/notes/dup.md.`,
    ]);
    expect(duplicateReport.readyToApply).toBe(false);
    expect(duplicateReport.readyToApplyReason).toBe("Plan blocked by 1 unresolved/ambiguous link(s); resolve them before applying repairs.");
    expect(duplicateReport.findings).toContain(`Link issue "project-a/index.md" 1:1: [[dup]] — Wiki target "dup" matches multiple current vault entries: vault/archive/dup.md, vault/notes/dup.md.`);

    // Ambiguity against pre-move basenames when two distinct notes moved from the same old name.
    const oldDup = baseOptions();
    oldDup.vault.notes = [
      { path: "vault/x/alpha.md" },
      { path: "vault/y/beta.md" },
    ];
    oldDup.vault.attachments = [];
    oldDup.moves = [
      { kind: "note-move", from: "vault/x/same.md", to: "vault/x/alpha.md" },
      { kind: "note-move", from: "vault/y/same.md", to: "vault/y/beta.md" },
    ];
    oldDup.files = [{ path: projectAPath, project: "project-a", revision: "a1", text: "[[same]]" }];
    const oldDupReport = evaluateLinkRepair(oldDup);
    expect(oldDupReport.files[0].links[0]).toMatchObject({
      status: "ambiguous", resolution: "ambiguous", candidates: ["vault/x/same.md", "vault/y/same.md"],
      reason: 'Wiki target "same" matches multiple pre-move vault entries: vault/x/same.md, vault/y/same.md.',
    });
    expect(oldDupReport.files[0].hunks).toEqual([]);
    expect(oldDupReport.status).toBe("blocked");
    expect(oldDupReport.summary.hunkCount).toBe(0);

    // Unresolved wiki and Markdown links, plus a clean vault produces clean status.
    const unresolved = baseOptions();
    unresolved.files = [{
      path: projectAPath, project: "project-a", revision: "a1", text: "x",
    }];
    unresolved.files = [{
      path: projectAPath, project: "project-a", revision: "a2",
      text: "[[ghost]] and [missing](../vault/nope.md)",
    }];
    const unresolvedReport = evaluateLinkRepair(unresolved);
    expect(unresolvedReport.status).toBe("blocked");
    expect(unresolvedReport.files[0].status).toBe("blocked");
    expect(unresolvedReport.files[0].links[0]).toMatchObject({
      kind: "wiki", status: "unresolved", resolution: "missing", reason: 'Wiki target "ghost" matches no current or pre-move vault entry.',
    });
    expect(unresolvedReport.files[0].links[1]).toMatchObject({
      kind: "markdown", status: "unresolved", resolution: "missing",
      reason: 'Markdown target "../vault/nope.md" resolves to "vault/nope.md", which matches no current or pre-move vault entry.',
    });
    expect(unresolvedReport.blockers).toEqual([
      'project-a/index.md:1:1: Wiki target "ghost" matches no current or pre-move vault entry.',
      'project-a/index.md:1:15: Markdown target "../vault/nope.md" resolves to "vault/nope.md", which matches no current or pre-move vault entry.',
    ]);
    expect(unresolvedReport.readyToApplyReason).toBe("Plan blocked by 2 unresolved/ambiguous link(s); resolve them before applying repairs.");

    const clean = baseOptions();
    clean.moves = [];
    clean.vault.notes = [{ path: "vault/notes/new.md" }, { path: "vault/archive/papers/guide.md" }];
    clean.vault.attachments = [{ path: "vault/attachments/figure-v2.png" }, { path: "vault/figures/plot.png" }];
    clean.files = [{
      path: projectAPath, project: "project-a", revision: "a1",
      text: "[[new]] [note](../vault/notes/new.md) `[[ignored]]`",
    }];
    const cleanReport = evaluateLinkRepair(clean);
    expect(cleanReport.status).toBe("clean");
    expect(cleanReport.affectedPaths).toEqual([]);
    expect(cleanReport.files[0].status).toBe("unchanged");
    expect(cleanReport.summary).toMatchObject({ linkCount: 2, okCount: 2, repairCount: 0, preservedCodeLinks: 1, ignoredExternalLinks: 0, hunkCount: 0 });
    expect(cleanReport.readyToApply).toBe(false);
    expect(cleanReport.readyToApplyReason).toBe("No link repairs are needed for the supplied moves.");
  });

  it("validates arguments, path normalization, vault inventory, move coherence, files and reviews", async () => {
    const valid = (): LinkRepairOptions => baseOptions();
    expect(() => evaluateLinkRepair(null as never)).toThrow(/must be an object/);
    expect(() => evaluateLinkRepair({ ...valid(), projects: [] })).toThrow(/projects must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), projects: Array(51).fill({ id: "p" }) as never })).toThrow(/projects must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), projects: [null as never] })).toThrow(/projects\[0\] must be an object/);
    expect(() => evaluateLinkRepair({ ...valid(), projects: [{ id: "" }] })).toThrow(/projects\[0\]\.id/);
    expect(() => evaluateLinkRepair({ ...valid(), projects: [{ id: "p" }, { id: "p" }] })).toThrow(/Duplicate project id/);
    expect(() => evaluateLinkRepair({ ...valid(), projects: [{ id: "p", label: "" }] })).toThrow(/projects\[0\]\.label/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: null as never })).toThrow(/vault must be an object/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, root: "/abs" } })).toThrow(/relative POSIX path/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, root: "a\\b" } })).toThrow(/relative POSIX path/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, root: "C:/x" } })).toThrow(/relative POSIX path/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, root: "a//b" } })).toThrow(/normalized relative path/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, root: "../x" } })).toThrow(/normalized relative path/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [] } })).toThrow(/vault\.notes must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: Array(2001).fill({ path: "x.md" }) as never } })).toThrow(/vault\.notes must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [null as never] } })).toThrow(/vault\.notes\[0\] must be an object/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [{ path: "/vault/x.md" }] } })).toThrow(/relative POSIX path/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [{ path: "vault/x.txt" }] } })).toThrow(/must end with \.md/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [{ path: "other/x.md" }] } })).toThrow(/must live under vault\.root/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [{ path: "vault/notes/new.md" }, { path: "vault/notes/new.md" }] } })).toThrow(/Duplicate vault note path/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [{ path: "vault/x.md", aliases: "a" as never }] } })).toThrow(/aliases must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [{ path: "vault/x.md", aliases: Array(501).fill("a") }] } })).toThrow(/aliases must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [{ path: "vault/x.md", aliases: [1 as never] }] } })).toThrow(/aliases\[0\]/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [{ path: "vault/x.md", headings: "h" as never }] } })).toThrow(/headings must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, notes: [{ path: "vault/x.md", blocks: "b" as never }] } })).toThrow(/blocks must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, attachments: "a" as never } })).toThrow(/attachments must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, attachments: Array(2001).fill({ path: "vault/a.png" }) as never } })).toThrow(/attachments must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, attachments: [null as never] } })).toThrow(/attachments\[0\] must be an object/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [], vault: { ...valid().vault, attachments: [{ path: "vault/a.txt" }] } })).not.toThrow();
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, attachments: [{ path: "vault/a.md" }] } })).toThrow(/must not be a \.md note/);
    expect(() => evaluateLinkRepair({ ...valid(), vault: { ...valid().vault, attachments: [{ path: "other/a.png" }] } })).toThrow(/must live under vault\.root/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [], vault: { ...valid().vault, attachments: [{ path: "vault/notes/new.md" }] } })).toThrow(/must not be a \.md note/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [], vault: { ...valid().vault, attachments: [{ path: "vault/a.png" }, { path: "vault/a.png" }] } })).toThrow(/Duplicate vault attachment path/);
    const extraNote = baseOptions();
    extraNote.vault.attachments = [{ path: "vault/attachments/figure-v2.png" }, { path: "vault/figures/plot.png" }, { path: "vault/notes/new.md" }];
    expect(() => evaluateLinkRepair(extraNote)).toThrow(/must not be a \.md note/);
    const dotMdAttachment = baseOptions();
    dotMdAttachment.vault.notes = [{ path: "vault/x.md" }];
    dotMdAttachment.vault.attachments = [{ path: "vault/y.md" }];
    expect(() => evaluateLinkRepair(dotMdAttachment)).toThrow(/must not be a \.md note/);
    const noteCollision = baseOptions();
    noteCollision.vault.notes = [{ path: "vault/x.md" }, { path: "vault/x.md" }];
    expect(() => evaluateLinkRepair(noteCollision)).toThrow(/Duplicate vault note path/);

    expect(() => evaluateLinkRepair({ ...valid(), moves: "x" as never })).toThrow(/moves must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: Array(201).fill({}) as never })).toThrow(/moves must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [null as never] })).toThrow(/moves\[0\] must be an object/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "bad" as never, from: "a", to: "b" }] })).toThrow(/moves\[0\]\.kind/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "note-move", from: "/a.md", to: "vault/notes/new.md" }] })).toThrow(/relative POSIX path/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "note-move", from: "vault/notes/old.md", to: "b/c.md" }] })).toThrow(/must live under vault\.root/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "note-move", from: "a.md", to: "a.md" }] })).toThrow(/must differ/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "note-move", from: "vault/notes/old.md", to: "vault/notes/new.md" }, { kind: "note-move", from: "vault/notes/old.md", to: "vault/notes/new.md" }] })).toThrow(/Duplicate move source/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "note-move", from: "vault/notes/old.md", to: "vault/notes/missing.md" }] })).toThrow(/must name an existing current vault note/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "note-move", from: "vault/notes/new.md", to: "vault/notes/new.md" }] })).toThrow(/must differ/);
    const existingFrom = baseOptions();
    existingFrom.moves = [{ kind: "note-move", from: "vault/notes/new.md", to: "vault/notes/new.md" }];
    expect(() => evaluateLinkRepair(existingFrom)).toThrow(/must differ/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "note-move", from: "vault/notes/new.md", to: "vault/notes/other.md" }] })).toThrow(/must name an existing current vault note/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "note-move", from: "vault/notes/old.txt", to: "vault/notes/new.md" }] })).toThrow(/must end with \.md/);
    const noteExists = baseOptions();
    noteExists.moves = [{ kind: "note-move", from: "vault/notes/old.md", to: "vault/notes/new.md" }];
    noteExists.vault.notes.push({ path: "vault/notes/old.md" });
    expect(() => evaluateLinkRepair(noteExists)).toThrow(/still exists/);
    const noteMoveOutside = baseOptions();
    noteMoveOutside.vault.root = "vault";
    noteMoveOutside.moves = [{ kind: "note-move", from: "other/old.md", to: "vault/notes/new.md" }];
    expect(() => evaluateLinkRepair(noteMoveOutside)).toThrow(/must live under vault\.root/);
    const noteMoveOutsideTo = baseOptions();
    noteMoveOutsideTo.moves = [{ kind: "note-move", from: "vault/notes/old.md", to: "other/new.md" }];
    expect(() => evaluateLinkRepair(noteMoveOutsideTo)).toThrow(/must live under vault\.root/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "attachment-rename", from: "vault/attachments/figure.png", to: "vault/attachments/missing.png" }] })).toThrow(/must name an existing current vault attachment/);
    expect(() => evaluateLinkRepair({ ...valid(), moves: [{ kind: "directory-move", from: "vault/papers", to: "vault/empty" }] })).toThrow(/must contain at least one current vault note or attachment/);

    expect(() => evaluateLinkRepair({ ...valid(), files: [] })).toThrow(/files must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), files: Array(2001).fill({}) as never })).toThrow(/files must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), files: [null as never] })).toThrow(/files\[0\] must be an object/);
    expect(() => evaluateLinkRepair({ ...valid(), files: [{ ...valid().files[0], path: "/abs.md" }] })).toThrow(/relative POSIX path/);
    expect(() => evaluateLinkRepair({ ...valid(), files: [valid().files[0], valid().files[0]] })).toThrow(/Duplicate file path/);
    expect(() => evaluateLinkRepair({ ...valid(), files: [{ ...valid().files[0], project: "nope" }] })).toThrow(/references unknown project/);
    expect(() => evaluateLinkRepair({ ...valid(), files: [{ ...valid().files[0], revision: "" }] })).toThrow(/files\[0\]\.revision/);
    expect(() => evaluateLinkRepair({ ...valid(), files: [{ ...valid().files[0], text: 3 as never }] })).toThrow(/files\[0\]\.text must be a string/);
    expect(() => evaluateLinkRepair({ ...valid(), files: [{ ...valid().files[0], text: "x".repeat(2_000_001) }] })).toThrow(/limited to 2000000/);
    expect(() => evaluateLinkRepair({ ...valid(), reviews: "x" as never })).toThrow(/reviews must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), reviews: Array(501).fill({}) as never })).toThrow(/reviews must be an array/);
    expect(() => evaluateLinkRepair({ ...valid(), reviews: [null as never] })).toThrow(/reviews\[0\] must be an object/);
    expect(() => evaluateLinkRepair({ ...valid(), reviews: [{ path: "/abs.md", decision: "accept" }] })).toThrow(/relative POSIX path/);
    expect(() => evaluateLinkRepair({ ...valid(), reviews: [{ path: "missing.md", decision: "accept" }] })).toThrow(/references unknown file/);
    expect(() => evaluateLinkRepair({ ...valid(), reviews: [{ path: projectAPath, decision: "accept" }, { path: projectAPath, decision: "reject" }] })).toThrow(/Duplicate review decision/);
    expect(() => evaluateLinkRepair({ ...valid(), reviews: [{ path: projectAPath, decision: "maybe" as never }] })).toThrow(/must be accept or reject/);

    const tool = linkRepairTool();
    expect(tool.name).toBe("app__plan_link_repair");
    expect(tool.description).toMatch(/Never reads\/writes files, watches the vault or applies repairs/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { linkCount: number } };
    expect(output.status).toBe("ready");
    expect(output.summary.linkCount).toBe(19);
  });
});
