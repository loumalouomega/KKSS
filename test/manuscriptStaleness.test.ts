import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  evaluateManuscriptStaleness,
  manuscriptStalenessTool,
  type ManuscriptEvidenceInput,
  type ManuscriptStalenessOptions,
} from "../app/main/services/workflows/manuscriptStaleness";

const evidence: ManuscriptEvidenceInput[] = [
  { id: "e-current", kind: "scalar", label: "val:current", recipe: { revision: "r1", currentRevision: "r1" }, run: { id: "run-1", status: "current" }, currentDisplay: "1.00 mm" },
  { id: "e-missing", kind: "figure", label: "fig:missing", path: "figures/missing.png", sourcePresent: false, currentPath: "figures/missing-v2.png" },
  { id: "e-recipe", kind: "table", label: "tab:results", path: "tables/results.tex", recipe: { name: "results-table", revision: "r1", currentRevision: "r2" }, currentPath: "tables/results-v2.tex", currentLabel: "tab:results-v2" },
  { id: "e-conv", kind: "figure", label: "fig:conv", path: "figures/convergence.png", recipe: { revision: "r1", currentRevision: "r2" }, currentPath: "figures/convergence-v2.png", currentLabel: "fig:conv-v2" },
  { id: "e-run", kind: "scalar", label: "val:run", run: { id: "run-2", status: "superseded", supersededBy: "run-3" }, currentDisplay: "9.81 mm" },
  { id: "e-frozen", kind: "scalar", label: "val:frozen", frozen: true, frozenReason: "submitted version", frozenRevision: "frozen-rev", recipe: { revision: "r1", currentRevision: "r2" } },
  { id: "e-recipe2", kind: "scalar", label: "val:recipe2", recipe: { revision: "r1", currentRevision: "r2" }, currentDisplay: "2.50 mm" },
];

const markdown = [
  "# Results",
  "Current value {{e-current}} and recipe value {{e-recipe2}}.",
  "Run claim {{e-run}} replaces the old one.",
  "Frozen claim {{e-frozen}} stays.",
  "Missing figure ![missing](figures/missing.png) and changed figure ![conv](figures/convergence.png).",
  "Unknown {{e-unknown}} stays.",
].join("\n");

const latex = [
  "See Fig.~\\ref{fig:conv} and Table~\\ref{tab:results}.",
  "\\includegraphics[width=.5\\linewidth]{figures/convergence.png}",
  "\\input{tables/results.tex}",
  "\\evid{e-frozen} and \\evid{e-current} and \\evid{e-unknown}",
  "\\ref{fig:unknown} and \\ref{fig:missing}",
].join("\n");

const baseOptions: ManuscriptStalenessOptions = {
  evidence,
  documents: [
    { path: "paper/main.md", text: markdown, submittedText: "# Submitted version\nFrozen claim {{e-frozen}} stays." },
    { path: "paper/main.tex", text: latex },
  ],
};

describe("stale evidence in manuscripts", () => {
  it("tracks Markdown/LaTeX references, classifies missing/changed/superseded/frozen/unresolved and preserves submitted snapshots", () => {
    const report = evaluateManuscriptStaleness(baseOptions);
    expect(report.version).toBe(1);
    expect(report.documents).toHaveLength(2);
    const md = report.documents[0];
    const tex = report.documents[1];
    expect(md.path).toBe("paper/main.md");
    expect(md.format).toBe("markdown");
    expect(md.currentDigest).toBe(createHash("sha256").update(markdown).digest("hex"));
    expect(md.referenceCount).toBe(7);
    expect(tex.path).toBe("paper/main.tex");
    expect(tex.format).toBe("latex");
    expect(tex.currentDigest).toBe(createHash("sha256").update(latex).digest("hex"));
    expect(tex.referenceCount).toBe(9);

    const mdRef = (needle: string) => md.references.find(ref => ref.rawMatch.includes(needle));
    expect(mdRef("{{e-current}}")).toMatchObject({
      evidenceId: "e-current", referenceKind: "markdown-token", targetText: "e-current",
      replacementScope: "token", line: 2, status: "current", stale: false, issues: [], reasons: [],
      suggestedReplacement: null, contextLine: "Current value {{e-current}} and recipe value {{e-recipe2}}.",
    });
    expect(mdRef("{{e-recipe2}}")).toMatchObject({
      evidenceId: "e-recipe2", status: "changed-recipe", stale: true, issues: ["changed-recipe"],
      reasons: ["Recipe revision changed from r1 to r2."], suggestedReplacement: "2.50 mm",
    });
    expect(mdRef("{{e-run}}")).toMatchObject({
      evidenceId: "e-run", status: "superseded-run", stale: true, issues: ["superseded-run"],
      reasons: ["Run run-2 is superseded by run-3."], suggestedReplacement: "9.81 mm",
    });
    expect(mdRef("{{e-frozen}}")).toMatchObject({
      evidenceId: "e-frozen", status: "deliberately-frozen", stale: false, issues: [],
      reasons: ["Deliberately frozen at revision frozen-rev (submitted version); preserved without treating as stale."],
      suggestedReplacement: null,
    });
    expect(mdRef("figures/missing.png")).toMatchObject({
      evidenceId: "e-missing", referenceKind: "markdown-link", targetText: "figures/missing.png",
      replacementScope: "target", status: "missing-source", stale: true, issues: ["missing-source"],
      reasons: ['Source "figures/missing.png" is missing.'], suggestedReplacement: "figures/missing-v2.png",
    });
    expect(mdRef("figures/convergence.png")).toMatchObject({
      evidenceId: "e-conv", referenceKind: "markdown-link", status: "changed-recipe", stale: true,
      suggestedReplacement: "figures/convergence-v2.png",
    });
    expect(mdRef("{{e-unknown}}")).toMatchObject({
      evidenceId: null, referenceKind: "markdown-token", status: "unresolved-reference", stale: true,
      issues: ["unresolved-reference"], reasons: ['Reference target "e-unknown" does not resolve to any declared evidence.'],
      suggestedReplacement: null,
    });
    expect(md.affectedPassages.map(ref => ref.evidenceId)).toEqual(["e-recipe2", "e-run", "e-missing", "e-conv", null]);
    expect(md.proposedReplacements).toEqual([
      { documentPath: "paper/main.md", line: 2, column: 46, evidenceId: "e-recipe2", referenceKind: "markdown-token", rawMatch: "{{e-recipe2}}", replacementScope: "token", from: "e-recipe2", to: "2.50 mm", reason: "Recipe revision changed from r1 to r2.", requiresReview: true },
      { documentPath: "paper/main.md", line: 3, column: 11, evidenceId: "e-run", referenceKind: "markdown-token", rawMatch: "{{e-run}}", replacementScope: "token", from: "e-run", to: "9.81 mm", reason: "Run run-2 is superseded by run-3.", requiresReview: true },
      { documentPath: "paper/main.md", line: 5, column: 16, evidenceId: "e-missing", referenceKind: "markdown-link", rawMatch: "![missing](figures/missing.png)", replacementScope: "target", from: "figures/missing.png", to: "figures/missing-v2.png", reason: 'Source "figures/missing.png" is missing.', requiresReview: true },
      { documentPath: "paper/main.md", line: 5, column: 67, evidenceId: "e-conv", referenceKind: "markdown-link", rawMatch: "![conv](figures/convergence.png)", replacementScope: "target", from: "figures/convergence.png", to: "figures/convergence-v2.png", reason: "Recipe revision changed from r1 to r2.", requiresReview: true },
    ]);
    const submittedDigest = createHash("sha256").update("# Submitted version\nFrozen claim {{e-frozen}} stays.").digest("hex");
    expect(md.submittedSnapshot).toEqual({
      digest: submittedDigest, textLength: 52, referenceCount: 1, preserved: true,
      note: "Submitted snapshot is preserved as a separate immutable digest; proposed replacements target the current text only and require review.",
    });
    expect(tex.submittedSnapshot).toBeNull();

    const texRef = (needle: string) => tex.references.find(ref => ref.rawMatch.includes(needle));
    expect(texRef("\\ref{fig:conv}")).toMatchObject({
      evidenceId: "e-conv", referenceKind: "latex-ref", targetText: "fig:conv", replacementScope: "target",
      status: "changed-recipe", stale: true, suggestedReplacement: "fig:conv-v2",
    });
    expect(texRef("\\ref{tab:results}")).toMatchObject({
      evidenceId: "e-recipe", referenceKind: "latex-ref", targetText: "tab:results",
      status: "changed-recipe", stale: true, suggestedReplacement: "tab:results-v2",
    });
    expect(texRef("\\includegraphics")).toMatchObject({
      evidenceId: "e-conv", referenceKind: "latex-include", targetText: "figures/convergence.png",
      status: "changed-recipe", suggestedReplacement: "figures/convergence-v2.png",
    });
    expect(texRef("\\input{tables/results.tex}")).toMatchObject({
      evidenceId: "e-recipe", referenceKind: "latex-include", targetText: "tables/results.tex",
      status: "changed-recipe", suggestedReplacement: "tables/results-v2.tex",
    });
    expect(texRef("\\evid{e-frozen}")).toMatchObject({ status: "deliberately-frozen", stale: false, suggestedReplacement: null });
    expect(texRef("\\evid{e-current}")).toMatchObject({ status: "current", stale: false });
    expect(texRef("\\evid{e-unknown}")).toMatchObject({ status: "unresolved-reference", stale: true, evidenceId: null });
    expect(texRef("\\ref{fig:unknown}")).toMatchObject({ status: "unresolved-reference", stale: true, evidenceId: null });
    expect(texRef("\\ref{fig:missing}")).toMatchObject({
      evidenceId: "e-missing", status: "missing-source", stale: true, suggestedReplacement: null,
    });
    expect(tex.affectedPassages).toHaveLength(7);
    expect(tex.proposedReplacements.map(row => `${row.from}->${row.to}`)).toEqual([
      "fig:conv->fig:conv-v2", "tab:results->tab:results-v2",
      "figures/convergence.png->figures/convergence-v2.png", "tables/results.tex->tables/results-v2.tex",
    ]);

    expect(report.evidence.find(row => row.id === "e-frozen")).toEqual({
      id: "e-frozen", kind: "scalar", label: "val:frozen", path: null, status: "deliberately-frozen", stale: false,
      issues: [], reasons: ["Deliberately frozen at revision frozen-rev (submitted version); preserved without treating as stale."],
    });
    expect(report.evidence.find(row => row.id === "e-recipe")).toMatchObject({ status: "changed-recipe", stale: true, issues: ["changed-recipe"] });

    expect(report.summary).toEqual({
      documentCount: 2, referenceCount: 16, affectedReferenceCount: 12,
      currentReferenceCount: 2, frozenReferenceCount: 2, unresolvedReferenceCount: 3,
      missingSourceCount: 2, changedRecipeCount: 6, supersededRunCount: 1,
      proposedReplacementCount: 8, submittedSnapshotsPreserved: 1,
    });
    expect(report.findings.some(finding => finding.startsWith("paper/main.md:2:46 [changed-recipe] evidence \"e-recipe2\": Recipe revision changed from r1 to r2.; suggested replacement \"e-recipe2\" -> \"2.50 mm\" (review required)."))).toBe(true);
    expect(report.findings).toContain('Frozen evidence "e-frozen" (Deliberately frozen at revision frozen-rev (submitted version); preserved without treating as stale.) is preserved and not flagged stale.');
    expect(report.findings.some(finding => finding.startsWith("Frozen evidence \"e-frozen\" referenced at paper/main.md:4"))).toBe(true);
    expect(report.findings.some(finding => finding.startsWith("Submitted snapshot for \"paper/main.md\" preserved (digest "))).toBe(true);
    expect(report.findings.some(finding => finding.startsWith("Stale evidence scan: 2 document(s), 16 reference(s), 12 affected passage(s); missing source 2, changed recipe 6, superseded run 1, deliberately frozen 2, unresolved 3, current 2; 8 review-required replacement proposal(s)."))).toBe(true);
    expect(report.formula).toMatch(/stale = status in \{missing-source, changed-recipe, superseded-run\}/);
    expect(report.assumptions.join(" ")).toMatch(/deliberately frozen with frozenReason\/frozenRevision/);
    expect(report.exclusions.join(" ")).toMatch(/No filesystem walk, Markdown\/LaTeX parser/);
  });

  it("highlights only claims affected when one evidence input changes", () => {
    const beforeEvidence = evidence.map(item => item.id === "e-conv" ? { ...item, recipe: { revision: "r1", currentRevision: "r1" } } : item);
    const before = evaluateManuscriptStaleness({ ...baseOptions, evidence: beforeEvidence });
    const after = evaluateManuscriptStaleness(baseOptions);
    const keyOf = (docPath: string, line: number, column: number, evidenceId: string | null) => `${docPath}:${line}:${column}:${evidenceId}`;
    const beforeKeys = new Set(before.documents.flatMap(doc => doc.affectedPassages.map(ref => keyOf(ref.documentPath, ref.line, ref.column, ref.evidenceId))));
    const afterKeys = new Set(after.documents.flatMap(doc => doc.affectedPassages.map(ref => keyOf(ref.documentPath, ref.line, ref.column, ref.evidenceId))));
    const newlyAffected = [...afterKeys].filter(key => !beforeKeys.has(key));
    expect(newlyAffected.sort()).toEqual([
      "paper/main.md:5:67:e-conv",
      "paper/main.tex:1:10:e-conv",
      "paper/main.tex:2:1:e-conv",
    ].sort());
    expect([...beforeKeys].filter(key => !afterKeys.has(key))).toEqual([]);
    expect(before.evidence.find(row => row.id === "e-conv")).toMatchObject({ status: "current", stale: false });
    expect(after.evidence.find(row => row.id === "e-conv")).toMatchObject({ status: "changed-recipe", stale: true });
    expect(before.summary.affectedReferenceCount).toBe(9);
    expect(after.summary.affectedReferenceCount).toBe(12);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid = baseOptions;
    expect(() => evaluateManuscriptStaleness(null as never)).toThrow(/must be an object/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: {} as never })).toThrow(/evidence must be an array/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [evidence[0], evidence[0]] })).toThrow(/Duplicate evidence id/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], kind: "chart" as never }] })).toThrow(/kind must be/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], label: "" }] })).toThrow(/label/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], path: "" }] })).toThrow(/path/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], sourcePresent: "no" as never }] })).toThrow(/sourcePresent must be a boolean/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], recipe: null as never }] })).toThrow(/recipe must be an object/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], recipe: { revision: "" } }] })).toThrow(/recipe.revision/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], run: null as never }] })).toThrow(/run must be an object/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], run: { status: "old" as never } }] })).toThrow(/run.status/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], frozen: "yes" as never }] })).toThrow(/frozen must be a boolean/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], frozenReason: "" }] })).toThrow(/frozenReason/);
    expect(() => evaluateManuscriptStaleness({ ...valid, evidence: [{ ...evidence[0], currentDisplay: "" }] })).toThrow(/currentDisplay/);
    expect(() => evaluateManuscriptStaleness({ ...valid, documents: [] })).toThrow(/documents needs at least one/);
    expect(() => evaluateManuscriptStaleness({ ...valid, documents: [valid.documents[0], valid.documents[0]] })).toThrow(/Duplicate document path/);
    expect(() => evaluateManuscriptStaleness({ ...valid, documents: [{ path: "paper.txt", text: "x" }] })).toThrow(/cannot infer from extension/);
    expect(() => evaluateManuscriptStaleness({ ...valid, documents: [{ path: "paper.md", format: "rst" as never, text: "x" }] })).toThrow(/format must be markdown or latex/);
    expect(() => evaluateManuscriptStaleness({ ...valid, documents: [{ path: "paper.md", text: 5 as never }] })).toThrow(/text must be a string/);
    expect(() => evaluateManuscriptStaleness({ ...valid, documents: [{ path: "paper.md", text: "x", submittedText: 5 as never }] })).toThrow(/submittedText must be a string/);

    const tool = manuscriptStalenessTool();
    expect(tool.name).toBe("app__run_manuscript_staleness");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { summary: { affectedReferenceCount: number } };
    expect(output.summary.affectedReferenceCount).toBe(12);
  });
});
