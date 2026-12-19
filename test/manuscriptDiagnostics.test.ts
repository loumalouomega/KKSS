import { describe, expect, it } from "vitest";
import {
  evaluateManuscriptDiagnostics,
  manuscriptDiagnosticsTool,
  type ManuscriptDiagnosticsOptions,
} from "../app/main/services/workflows/manuscriptDiagnostics";

function baseOptions(): ManuscriptDiagnosticsOptions {
  return {
    rootFile: "main.tex",
    bibliographyEngine: "bibtex",
    files: [
      {
        path: "main.tex", kind: "tex",
        text: [
          "\\documentclass{article}",
          "\\usepackage{graphicx}",
          "\\addbibresource{refs.bib}",
          "\\begin{document}",
          "\\input{chapters/intro}",
          "\\include{chapters/method}",
          "See \\ref{sec:intro} and \\cref{sec:missing,fig:plot}.",
          "\\cite{knuth1984,missingKey}",
          "\\parencite[see][p. 2]{biberKey}",
          "\\includegraphics[width=.5\\linewidth]{figures/plot}",
          "\\includegraphics{figures/missing.pdf}",
          "\\bibliography{refs}",
          "% \\input{commented-out}",
          "\\end{document}",
        ].join("\n"),
      },
      {
        path: "chapters/intro.tex", kind: "tex",
        text: ["\\section{Intro}\\label{sec:intro}", "\\input{nested/details}", "\\label{sec:dup}"].join("\n"),
      },
      {
        path: "chapters/nested/details.tex", kind: "tex",
        text: ["Nested detail chapter.", "\\label{sec:nested}"].join("\n"),
      },
      {
        path: "chapters/method.tex", kind: "tex",
        text: ["\\section{Method}", "\\label{sec:method}", "\\label{sec:dup}", "Text error here \\foo.", "More text."].join("\n"),
      },
      { path: "unreached.tex", kind: "tex", text: "\\section{Not included}" },
      {
        path: "refs.bib", kind: "bib",
        text: [
          "@article{knuth1984,", "  title = {Literate Programming}", "}",
          "@article{biberKey,", "  title = {Biber entry}", "}",
          "@book{knuth1984,", "  title = {Duplicate key}", "}",
        ].join("\n"),
      },
      { path: "figures/plot.png", kind: "figure", generated: true },
    ],
    compilerLog: [
      "chapters/method.tex:4: error: Undefined control sequence \\foo",
      "chapters/method.tex:5:12: warning: Unused label",
      "! Fatal error in root",
      "l.7 \\badcommand",
      "ghost.tex:2: error: not a listed file",
    ].join("\n"),
    build: {
      status: "failed",
      pdf: {
        path: "paper.pdf", revision: "old-rev", digest: "old-dig", producedByThisBuild: false,
        previousRevision: "old-rev", previousDigest: "old-dig",
      },
    },
    syncTex: [
      { page: 1, x: 100, y: 200, file: "chapters/method.tex", line: 4, column: 5 },
      { page: 2, x: 10, y: 20, file: "chapters/method.tex", line: 99 },
      { page: 3, x: 0, y: 0, file: "ghost.tex", line: 1 },
    ],
  };
}

describe("multi-file manuscript diagnostics", () => {
  it("traverses nested includes, finds duplicate labels/undefined refs/missing citations/figures, maps compiler errors and SyncTeX, and flags stale PDF visibility", () => {
    const report = evaluateManuscriptDiagnostics(baseOptions());
    expect(report.version).toBe(1);
    expect(report.rootFile).toBe("main.tex");
    expect(report.bibliographyEngine).toBe("bibtex");
    expect(report.files).toEqual({
      count: 7, texFileCount: 5, bibFileCount: 1, figureFileCount: 1,
      paths: ["chapters/intro.tex", "chapters/method.tex", "chapters/nested/details.tex", "figures/plot.png", "main.tex", "refs.bib", "unreached.tex"],
      unreachableTexFiles: ["unreached.tex"],
    });
    expect(report.includeGraph).toEqual({
      order: ["main.tex", "chapters/intro.tex", "chapters/nested/details.tex", "chapters/method.tex"],
      edges: [
        { from: "main.tex", to: "chapters/intro.tex", kind: "input", line: 5, column: 1, exists: true },
        { from: "chapters/intro.tex", to: "chapters/nested/details.tex", kind: "input", line: 2, column: 1, exists: true },
        { from: "main.tex", to: "chapters/method.tex", kind: "include", line: 6, column: 1, exists: true },
      ],
    });
    expect(report.labels.map(label => [label.label, label.file, label.line, label.column])).toEqual([
      ["sec:intro", "chapters/intro.tex", 1, 16],
      ["sec:dup", "chapters/intro.tex", 3, 1],
      ["sec:nested", "chapters/nested/details.tex", 2, 1],
      ["sec:method", "chapters/method.tex", 2, 1],
      ["sec:dup", "chapters/method.tex", 3, 1],
    ]);
    // labelCount is 5 including the duplicate occurrence.
    expect(report.references.map(ref => [ref.command, ref.target, ref.resolved])).toEqual([
      ["ref", "sec:intro", true], ["cref", "sec:missing", false], ["cref", "fig:plot", false],
    ]);
    expect(report.citations.bibEntries.map(entry => [entry.key, entry.file, entry.line])).toEqual([
      ["knuth1984", "refs.bib", 1], ["biberKey", "refs.bib", 4], ["knuth1984", "refs.bib", 7],
    ]);
    expect(report.citations.uses.map(use => [use.command, use.key, use.resolved])).toEqual([
      ["cite", "knuth1984", true], ["cite", "missingKey", false], ["parencite", "biberKey", true],
    ]);
    expect(report.citations.missing).toEqual(["missingKey"]);
    expect(report.citations.uniqueUsedKeys).toEqual(["biberKey", "knuth1984", "missingKey"]);
    expect(report.bibliography).toEqual({
      engine: "bibtex",
      declarations: [
        { file: "main.tex", line: 3, column: 1, command: "addbibresource", declared: "refs.bib", resolvedPath: "refs.bib", exists: true, engine: "biber" },
        { file: "main.tex", line: 12, column: 1, command: "bibliography", declared: "refs", resolvedPath: "refs.bib", exists: true, engine: "bibtex" },
      ],
    });
    expect(report.figures).toEqual([
      { file: "main.tex", line: 10, column: 1, declared: "figures/plot", resolvedPath: "figures/plot", exists: false, fileKind: null, generated: false },
      { file: "main.tex", line: 11, column: 1, declared: "figures/missing.pdf", resolvedPath: "figures/missing.pdf", exists: false, fileKind: null, generated: false },
    ]);
    // included graphics with extensionless declared path do not match the .png file under the exact-path rule
    expect(report.diagnostics.filter(item => item.kind === "missing-figure")).toHaveLength(2);

    const kinds = report.diagnostics.map(item => item.kind);
    expect(kinds).toContain("duplicate-label");
    expect(kinds).toContain("undefined-reference");
    expect(kinds).toContain("duplicate-bib-key");
    expect(kinds).toContain("missing-citation");
    expect(kinds).toContain("missing-figure");
    expect(kinds).toContain("stale-pdf");
    const dupLabel = report.diagnostics.find(item => item.kind === "duplicate-label")!;
    expect(dupLabel).toEqual({
      kind: "duplicate-label", severity: "error", file: "chapters/method.tex", line: 3, column: 1, target: "sec:dup",
      message: 'Duplicate label "sec:dup" first defined at chapters/intro.tex:3; this occurrence duplicates it.',
      sourceLine: "\\label{sec:dup}", proposedFix: 'Rename or remove the duplicate label "sec:dup".',
    });
    const undef = report.diagnostics.filter(item => item.kind === "undefined-reference");
    expect(undef.map(item => item.target)).toEqual(["sec:missing", "fig:plot"]);
    expect(undef[0]).toEqual({
      kind: "undefined-reference", severity: "error", file: "main.tex", line: 7, column: 25, target: "sec:missing",
      message: "Undefined reference \\cref{sec:missing}: no matching \\label{sec:missing} exists.",
      sourceLine: "See \\ref{sec:intro} and \\cref{sec:missing,fig:plot}.",
      proposedFix: 'Define label "sec:missing" or correct the reference target.',
    });
    expect(report.diagnostics.find(item => item.kind === "duplicate-bib-key")).toMatchObject({
      severity: "warning", file: "refs.bib", line: 7, column: 1, target: "knuth1984",
      message: 'Duplicate bibliography key "knuth1984" first defined at refs.bib:1.',
    });
    expect(report.diagnostics.find(item => item.kind === "missing-citation")).toEqual({
      kind: "missing-citation", severity: "error", file: "main.tex", line: 8, column: 1, target: "missingKey",
      message: 'Missing citation key "missingKey" from \\cite; not found in 1 bibliography file(s) (bibtex engine).',
      sourceLine: "\\cite{knuth1984,missingKey}",
      proposedFix: 'Add a bibliography entry with key "missingKey" or correct the citation key.',
    });

    expect(report.compilerDiagnostics.map(item => [item.kind, item.file, item.line, item.column, item.mapped])).toEqual([
      ["compiler-error", "chapters/method.tex", 4, null, true],
      ["compiler-warning", "chapters/method.tex", 5, 12, true],
      ["compiler-error", "main.tex", 7, null, true],
      ["compiler-error", "ghost.tex", 2, null, false],
    ]);
    expect(report.compilerDiagnostics[0]).toMatchObject({
      severity: "error", message: "Undefined control sequence \\foo",
      sourceLine: "Text error here \\foo.", proposedFix: 'Review "chapters/method.tex:4" and address: Undefined control sequence \\foo',
      originalFile: "chapters/method.tex",
    });
    expect(report.compilerDiagnostics[2]).toMatchObject({
      message: "Fatal error in root", sourceLine: "See \\ref{sec:intro} and \\cref{sec:missing,fig:plot}.",
      proposedFix: 'Review "main.tex:7" and address: Fatal error in root',
    });
    expect(report.compilerDiagnostics[3]).toMatchObject({
      message: 'not a listed file (unmapped: file "ghost.tex" is not in the manuscript files list).',
      sourceLine: null, originalFile: "ghost.tex",
    });

    expect(report.syncTex).toEqual([
      {
        page: 1, x: 100, y: 200, file: "chapters/method.tex", line: 4, column: 5, valid: true,
        sourceText: "Text error here \\foo.", reason: null,
      },
      {
        page: 2, x: 10, y: 20, file: "chapters/method.tex", line: 99, column: null, valid: false,
        sourceText: null, reason: 'Source line 99 is outside "chapters/method.tex" (5 lines).',
      },
      {
        page: 3, x: 0, y: 0, file: "ghost.tex", line: 1, column: null, valid: false,
        sourceText: null, reason: 'Source file "ghost.tex" is not in the manuscript files list.',
      },
    ]);
    expect(report.unmappedSyncTex).toEqual([
      { page: 2, x: 10, y: 20, file: "chapters/method.tex", line: 99, reason: 'Source line 99 is outside "chapters/method.tex" (5 lines).' },
      { page: 3, x: 0, y: 0, file: "ghost.tex", line: 1, reason: 'Source file "ghost.tex" is not in the manuscript files list.' },
    ]);

    expect(report.build).toEqual({
      status: "failed",
      pdf: { path: "paper.pdf", revision: "old-rev", digest: "old-dig", producedByThisBuild: false, previousRevision: "old-rev", previousDigest: "old-dig" },
      freshPdf: false, stalePdfVisible: true,
      reasons: [
        'Build failed; older PDF revision "old-rev" is still visible and was not produced by a successful build.',
        "Previous PDF snapshot recorded revision old-rev digest old-dig.",
      ],
    });
    expect(report.diagnostics.find(item => item.kind === "stale-pdf")).toEqual({
      kind: "stale-pdf", severity: "warning", file: "paper.pdf", line: null, column: null, target: "paper.pdf",
      message: 'Build failed; older PDF revision "old-rev" is still visible and was not produced by a successful build.',
      sourceLine: null, proposedFix: "Rebuild the manuscript and verify a fresh PDF before sharing.",
    });

    expect(report.summary).toMatchObject({
      fileCount: 7, texFileCount: 5, bibFileCount: 1, figureFileCount: 1,
      includedFileCount: 4, unreachableTexFileCount: 1,
      labelCount: 5, duplicateLabelCount: 1, referenceCount: 3, undefinedReferenceCount: 2,
      citationUseCount: 3, missingCitationCount: 1, bibliographyFileCount: 1,
      figureReferenceCount: 2, missingFigureCount: 2,
      compilerErrorCount: 3, compilerWarningCount: 1, mappedCompilerErrorCount: 2, unmappedCompilerErrorCount: 1,
      syncTexValidCount: 1, syncTexUnmappedCount: 2,
      buildStatus: "failed", freshPdf: false, stalePdfVisible: true,
    });
    expect(report.summary.diagnosticCounts).toMatchObject({
      "duplicate-label": 1, "undefined-reference": 2, "duplicate-bib-key": 1, "missing-citation": 1,
      "missing-figure": 2, "stale-pdf": 1, "compiler-error": 3, "compiler-warning": 1,
    });
    expect(report.executionAllowed).toBe(false);
    expect(report.findings).toContain('Multi-file manuscript diagnostics for root "main.tex" (bibtex): 7 file(s), 4 included TeX file(s), 1 unreachable TeX file(s), 5 label(s), 3 reference(s), 3 citation use(s), 2 figure reference(s), 4 compiler diagnostic(s), 3 SyncTeX mapping(s).');
    expect(report.findings).toContain('TeX files not reachable from the root include graph: unreached.tex.');
    expect(report.formula).toMatch(/Build freshness requires status='succeeded'/);
    expect(report.assumptions.join(" ")).toMatch(/Manuscript files, their texts, bibliography entries, compiler log and SyncTeX records/);
    expect(report.exclusions.join(" ")).toMatch(/No LaTeX\/BibTeX\/Biber compilation/);
  });

  it("handles successful fresh builds, missing bibliography/includes/cycles, generated figure extension resolution and biber citations", () => {
    const report = evaluateManuscriptDiagnostics({
      rootFile: "paper.tex",
      bibliographyEngine: "biber",
      files: [
        {
          path: "paper.tex", kind: "tex",
          text: [
            "\\addbibresource{references}",
            "\\include{chapter}",
            "\\cite{known}",
            "\\includegraphics{pic.png}",
          ].join("\n"),
        },
        {
          path: "chapter.tex", kind: "tex",
          text: "\\input{paper.tex}\n\\section{Chapter}\\label{ch:one}\n\\ref{ch:one}\n\\cite{missing}",
        },
        { path: "references.bib", kind: "bib", text: "@misc{known, title={Known}}" },
        { path: "pic.png", kind: "figure", generated: true },
      ],
      compilerLog: "",
      build: { status: "succeeded", pdf: { path: "paper.pdf", revision: "new-rev", producedByThisBuild: true } },
      syncTex: [{ page: 1, x: 1, y: 2, file: "chapter.tex", line: 2 }],
    });
    expect(report.includeGraph.order).toEqual(["paper.tex", "chapter.tex"]);
    expect(report.diagnostics.find(item => item.kind === "include-cycle")).toMatchObject({
      severity: "error", file: "chapter.tex", line: 1, column: 1, target: "paper.tex",
      message: 'Include cycle detected: "paper.tex" is already being included.',
      proposedFix: 'Remove the cyclic \\input{paper.tex} from "chapter.tex".',
    });
    expect(report.diagnostics.find(item => item.kind === "missing-bibliography")).toMatchObject({
      severity: "error", file: "paper.tex", line: 1, column: 1,
      message: 'Bibliography file "references" was not found (resolved as "references").',
    });
    expect(report.diagnostics.find(item => item.kind === "missing-citation")).toMatchObject({
      file: "chapter.tex", line: 4, column: 1, target: "missing",
      message: 'Missing citation key "missing" from \\cite; not found in 1 bibliography file(s) (biber engine).',
    });
    expect(report.citations.missing).toEqual(["missing"]);
    expect(report.figures).toEqual([
      { file: "paper.tex", line: 4, column: 1, declared: "pic.png", resolvedPath: "pic.png", exists: true, fileKind: "figure", generated: true },
    ]);
    expect(report.diagnostics.filter(item => item.kind === "missing-figure")).toEqual([]);
    expect(report.build).toMatchObject({
      status: "succeeded",
      pdf: { path: "paper.pdf", revision: "new-rev", digest: null, producedByThisBuild: true, previousRevision: null, previousDigest: null },
      freshPdf: true, stalePdfVisible: false,
      reasons: ["PDF paper.pdf revision new-rev was produced by this successful build."],
    });
    expect(report.diagnostics.find(item => item.kind === "stale-pdf")).toBeUndefined();
    expect(report.syncTex[0]).toMatchObject({ valid: true, sourceText: "\\section{Chapter}\\label{ch:one}", column: null });
    expect(report.summary).toMatchObject({
      buildStatus: "succeeded", freshPdf: true, stalePdfVisible: false,
      bibliographyFileCount: 1, missingCitationCount: 1, missingFigureCount: 0, figureReferenceCount: 1,
    });

    const succeededButStale = evaluateManuscriptDiagnostics({
      rootFile: "paper.tex",
      files: [{ path: "paper.tex", kind: "tex", text: "Hello" }],
      build: { status: "succeeded", pdf: { path: "paper.pdf", revision: "old", producedByThisBuild: false } },
    });
    expect(succeededButStale.build).toMatchObject({ freshPdf: false, stalePdfVisible: true });
    expect(succeededButStale.build?.reasons[0]).toBe('Build succeeded, but recorded PDF paper.pdf revision "old" was not produced by this build (stale visible output).');
    const noPdf = evaluateManuscriptDiagnostics({
      rootFile: "paper.tex",
      files: [{ path: "paper.tex", kind: "tex", text: "Hello" }],
      build: { status: "failed" },
    });
    expect(noPdf.build).toMatchObject({ status: "failed", pdf: null, freshPdf: false, stalePdfVisible: false, reasons: ["No PDF output was recorded for this build."] });
    expect(noPdf.diagnostics.find(item => item.kind === "missing-pdf")?.message).toBe("Build failed and no PDF output was recorded.");
  });

  it("validates files, paths, build/syncTeX records and exposes the read-class tool", async () => {
    const valid = (): ManuscriptDiagnosticsOptions => ({
      rootFile: "main.tex",
      files: [{ path: "main.tex", kind: "tex", text: "Hello \\label{x} \\ref{x}" }],
    });
    expect(() => evaluateManuscriptDiagnostics(null as never)).toThrow(/must be an object/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), rootFile: "" })).toThrow(/rootFile/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), rootFile: "/abs/main.tex" })).toThrow(/relative path/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), rootFile: "../main.tex" })).toThrow(/relative path/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), bibliographyEngine: "makeindex" as never })).toThrow(/bibtex or biber/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [] })).toThrow(/at least one entry/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [null as never] })).toThrow(/must be an object/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "" }] })).toThrow(/path/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "/abs.tex" }] })).toThrow(/relative path/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "../x.tex" }] })).toThrow(/relative path/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "main.tex", text: "x" }, { path: "./main.tex", text: "y" }] })).toThrow(/Duplicate manuscript file path/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "x.tex", kind: "bad" as never, text: "x" }] })).toThrow(/kind must be/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "x.tex", kind: "tex" }] })).toThrow(/text is required/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "x.bib", kind: "bib" }] })).toThrow(/text is required/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "x.tex", kind: "tex", text: 5 as never }] })).toThrow(/text must be a string/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "x.tex", kind: "tex", text: "x", generated: "yes" as never }] })).toThrow(/generated must be a boolean/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "missing.tex", kind: "tex", text: "x" }] })).toThrow(/rootFile "main.tex" is not present/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), files: [{ path: "main.tex", kind: "figure", text: "x" }] })).toThrow(/must have kind "tex"/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), compilerLog: 5 as never })).toThrow(/compilerLog must be a string/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), build: null as never })).toThrow(/build must be an object/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), build: { status: "ok" as never } })).toThrow(/build\.status/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), build: { status: "succeeded", pdf: null as never } })).toThrow(/build\.pdf must be an object/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), build: { status: "succeeded", pdf: { path: "" } } })).toThrow(/build\.pdf\.path/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), build: { status: "succeeded", pdf: { path: "p.pdf", producedByThisBuild: "yes" as never } } })).toThrow(/producedByThisBuild/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), build: { status: "succeeded", pdf: { path: "p.pdf", revision: "" } } })).toThrow(/revision/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), syncTex: "x" as never })).toThrow(/syncTex must be an array/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), syncTex: [null as never] })).toThrow(/must be an object/);
    const sync = { page: 1, x: 0, y: 0, file: "main.tex", line: 1 };
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), syncTex: [{ ...sync, page: 0 }] })).toThrow(/page must be a positive integer/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), syncTex: [{ ...sync, x: Number.NaN }] })).toThrow(/x must be a finite number/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), syncTex: [{ ...sync, y: Number.NaN }] })).toThrow(/y must be a finite number/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), syncTex: [{ ...sync, file: "" }] })).toThrow(/file/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), syncTex: [{ ...sync, line: 0 }] })).toThrow(/line must be a positive integer/);
    expect(() => evaluateManuscriptDiagnostics({ ...valid(), syncTex: [{ ...sync, column: 0 }] })).toThrow(/column must be a positive integer/);

    const tool = manuscriptDiagnosticsTool();
    expect(tool.name).toBe("app__run_manuscript_diagnostics");
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { summary: { labelCount: number; undefinedReferenceCount: number }; executionAllowed: boolean };
    expect(output.summary.labelCount).toBe(1);
    expect(output.summary.undefinedReferenceCount).toBe(0);
    expect(output.executionAllowed).toBe(false);
  });
});
