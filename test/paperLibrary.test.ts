import { describe, expect, it } from "vitest";
import {
  evaluatePaperLibrary,
  paperLibraryTool,
  type PaperLibraryOptions,
} from "../app/main/services/workflows/paperLibrary";

const bibtexContent = String.raw`@string{journalName = {Journal of Tests}}
% comment line
@article{smith2020,
  author = {Garc{\'i}a, Ana and M{\"u}ller, J{\"o}rg},
  title = {A {Protected} Study},
  journal = journalName,
  year = {2020},
  doi = {https://doi.org/10.1000/ABC},
  url = {https://example.org/smith}
}

@misc{pre2021,
  author = {Doe, Jane},
  title = {A Preprint},
  archivePrefix = {arXiv},
  eprint = {2101.00001},
  year = 2021,
  doi = {10.1000/pre}
}

@article{corr2021,
  author = {Doe, Jane},
  title = {Correction to A Study},
  journal = {Journal of Tests},
  year = {2021},
  status = {correction},
  doi = {10.1000/corr}
}

@article{retr2022,
  author = {Doe, Jane},
  title = {Retracted Study},
  journal = {Journal of Tests},
  year = {2022},
  status = {retraction}
}`;

const cslContent = JSON.stringify([
  {
    "citation-key": "smith2020", type: "article-journal", title: "A Protected Study",
    author: [{ family: "García", given: "Ana" }, { family: "Müller", given: "Jörg" }],
    "container-title": "Journal of Tests", issued: { "date-parts": [[2020]] },
    DOI: "10.1000/abc", URL: "https://example.org/smith",
  },
  {
    "citation-key": "accepted-2023", type: "article-journal", title: "Another Accepted Paper",
    author: [{ literal: "Consortium Group" }], issued: { "date-parts": [[2023, 5]] },
    DOI: "10.1000/accepted",
  },
]);

const zoteroContent = JSON.stringify({
  items: [
    { key: "ATTACH", data: { itemType: "attachment", title: "PDF" } },
    { key: "NOTE", data: { itemType: "note", title: "note" } },
    {
      key: "ZOT1",
      data: {
        itemType: "journalArticle", title: "Conflict Paper",
        creators: [{ creatorType: "author", lastName: "López", firstName: "María" }],
        date: "2019-04", publicationTitle: "Journal A", DOI: "10.1000/conflict",
        extra: "Citation Key: zotconf\nStatus: accepted",
      },
    },
    {
      key: "ZOT2",
      data: {
        itemType: "journalArticle", title: "Conflict Paper (preprint)",
        creators: [{ creatorType: "author", lastName: "López", firstName: "María" }],
        date: "2019-04", publicationTitle: "Journal A", DOI: "10.1000/conflict",
        extra: "Citation Key: zotconf2",
      },
    },
  ],
});

const extraCsl = JSON.stringify([
  { "citation-key": "zotconf", type: "article-journal", title: "Different Work", DOI: "10.1000/other" },
]);

function baseOptions(): PaperLibraryOptions {
  return {
    imports: [
      { id: "bbt", format: "better-bibtex", content: bibtexContent },
      { id: "csl", format: "csl-json", content: cslContent },
      { id: "zot", format: "zotero-json", content: zoteroContent },
      { id: "extra", format: "csl-json", content: extraCsl },
    ],
    protectedKeys: ["smith2020", "missingKey"],
  };
}

describe("paper library and citation reconciliation", () => {
  it("imports BibTeX/Better BibTeX, CSL-JSON and Zotero JSON; groups statuses; reviews duplicate DOIs, conflicts and key collisions; round-trips accents and protected keys", () => {
    const report = evaluatePaperLibrary(baseOptions());
    expect(report.version).toBe(1);
    expect(report.imports.map(entry => [entry.id, entry.format, entry.recordCount])).toEqual([
      ["bbt", "better-bibtex", 4], ["csl", "csl-json", 2], ["zot", "zotero-json", 2], ["extra", "csl-json", 1],
    ]);
    expect(report.imports[0].note).toContain("Better BibTeX/BibTeX text parsed");
    expect(report.imports[2].note).toContain("attachments/notes/annotations skipped");
    expect(report.records).toHaveLength(9);
    expect(report.records[0]).toEqual({
      citationKey: "smith2020", keyProtected: true, sourceId: "bbt", sourceFormat: "better-bibtex",
      entryType: "article", status: "accepted", title: "A {Protected} Study",
      authors: ["Garc{\\'i}a, Ana", 'M{\\"u}ller, J{\\"o}rg'], year: "2020", container: "Journal of Tests",
      doi: "10.1000/abc", url: "https://example.org/smith",
    });
    expect(report.records[1]).toMatchObject({
      citationKey: "pre2021", keyProtected: false, status: "preprint", year: "2021", doi: "10.1000/pre",
    });
    expect(report.records[2]).toMatchObject({ citationKey: "corr2021", status: "correction", year: "2021" });
    expect(report.records[3]).toMatchObject({ citationKey: "retr2022", status: "retraction", year: "2022" });
    expect(report.records[4]).toMatchObject({
      citationKey: "smith2020", sourceId: "csl", status: "accepted", title: "A Protected Study",
      authors: ["García, Ana", "Müller, Jörg"], year: "2020", doi: "10.1000/abc",
    });
    expect(report.records[5]).toMatchObject({
      citationKey: "accepted-2023", authors: ["Consortium Group"], year: "2023", doi: "10.1000/accepted",
    });
    expect(report.records[6]).toMatchObject({
      citationKey: "zotconf", sourceId: "zot", status: "accepted", authors: ["López, María"],
      year: "2019", container: "Journal A", doi: "10.1000/conflict",
    });
    expect(report.records[7]).toMatchObject({ citationKey: "zotconf2", sourceId: "zot", title: "Conflict Paper (preprint)" });
    expect(report.records[8]).toMatchObject({ citationKey: "zotconf", sourceId: "extra", title: "Different Work", doi: "10.1000/other" });
    expect(report.groups.preprints.map(record => record.citationKey)).toEqual(["pre2021"]);
    expect(report.groups.accepted.map(record => [record.sourceId, record.citationKey])).toEqual([
      ["bbt", "smith2020"], ["csl", "smith2020"], ["csl", "accepted-2023"],
      ["zot", "zotconf"], ["zot", "zotconf2"], ["extra", "zotconf"],
    ]);
    expect(report.groups.corrections.map(record => record.citationKey)).toEqual(["corr2021"]);
    expect(report.groups.retractions.map(record => record.citationKey)).toEqual(["retr2022"]);

    expect(report.duplicateGroups).toHaveLength(2);
    const mergeable = report.duplicateGroups.find(group => group.doi === "10.1000/abc")!;
    expect(mergeable).toMatchObject({
      metadataMatches: true, conflicts: [], protectedKeyConflict: false, status: "ready-to-merge",
      proposedMerge: { citationKey: "smith2020", citationKeys: ["smith2020"], keyProtected: true },
    });
    expect(mergeable.entries).toEqual([
      { citationKey: "smith2020", sourceId: "bbt", keyProtected: true, status: "accepted", title: "A {Protected} Study" },
      { citationKey: "smith2020", sourceId: "csl", keyProtected: true, status: "accepted", title: "A Protected Study" },
    ]);
    const conflict = report.duplicateGroups.find(group => group.doi === "10.1000/conflict")!;
    expect(conflict.status).toBe("conflict-needs-review");
    expect(conflict.metadataMatches).toBe(false);
    expect(conflict.protectedKeyConflict).toBe(false);
    expect(conflict.proposedMerge).toBeNull();
    expect(conflict.conflicts).toEqual([{
      field: "title",
      values: [
        { citationKey: "zotconf", sourceId: "zot", value: "Conflict Paper" },
        { citationKey: "zotconf2", sourceId: "zot", value: "Conflict Paper (preprint)" },
      ],
    }]);
    expect(report.keyCollisions).toEqual([{
      citationKey: "zotconf",
      entries: [
        { sourceId: "zot", doi: "10.1000/conflict", title: "Conflict Paper", status: "accepted" },
        { sourceId: "extra", doi: "10.1000/other", title: "Different Work", status: "accepted" },
      ],
      conflict: true,
      reason: 'Citation key "zotconf" is shared by 2 entries with differing identity (10.1000/conflict, 10.1000/other); stable keys are never auto-renamed.',
    }]);
    expect(report.mergeReview).toEqual({
      requiresReview: true, applied: false, duplicateGroupCount: 2, mergeableCount: 1, conflictCount: 2,
      readyToMergeDois: ["10.1000/abc"], conflictingDois: ["10.1000/conflict"],
    });
    expect(report.status).toBe("conflicts");
    expect(report.blockers).toEqual([
      'Duplicate DOI "10.1000/conflict" has conflicting metadata (title); review before merging.',
      'Citation key "zotconf" is shared by 2 entries with differing identity (10.1000/conflict, 10.1000/other); stable keys are never auto-renamed.',
    ]);

    // Round-trip preserves exact keys, raw brace-protected accents, @string resolution and Unicode names.
    expect(report.roundTrip.format).toBe("bibtex");
    expect(report.roundTrip.entryCount).toBe(9);
    expect(report.roundTrip.protectedKeys).toEqual(["smith2020"]);
    expect(report.roundTrip.protectedKeysMissing).toEqual(["missingKey"]);
    expect(report.roundTrip.bibtex).toContain(
      '@article{smith2020,\n  author = {Garc{\\\'i}a, Ana and M{\\"u}ller, J{\\"o}rg},\n  title = {A {Protected} Study},\n  journal = {Journal of Tests},\n  year = {2020},\n  doi = {https://doi.org/10.1000/ABC},\n  url = {https://example.org/smith}\n}',
    );
    expect(report.roundTrip.bibtex).toContain('@misc{pre2021,\n  author = {Doe, Jane},\n  title = {A Preprint},\n  archiveprefix = {arXiv},\n  eprint = {2101.00001},\n  year = {2021},\n  doi = {10.1000/pre}\n}');
    expect(report.roundTrip.bibtex).toContain("author = {García, Ana and Müller, Jörg}");
    expect(report.roundTrip.bibtex).toContain("@article{retr2022,");
    expect(report.externalLookups).toEqual({
      performed: false, requiresConsent: true,
      note: "No external DOI/metadata/retraction lookups were performed; any external lookup requires explicit user consent.",
    });
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toContain("4 import(s): 9 record(s) (1 preprint(s), 6 accepted, 1 correction(s), 1 retraction(s)), 2 duplicate DOI group(s) (1 mergeable, 1 conflicting), 1 citation-key collision(s); status conflicts.");
    expect(report.findings).toContain('Import "zot" (zotero-json): 2 record(s); Zotero JSON bibliographic items parsed (attachments/notes/annotations skipped); data.citationKey or key retained.');
    expect(report.findings).toContain('Duplicate DOI conflict "10.1000/conflict" field title: zotconf=Conflict Paper ; zotconf2=Conflict Paper (preprint).');
    expect(report.findings).toContain('Proposed merge for DOI "10.1000/abc": primary key "smith2020", retained citation keys [smith2020], keyProtected=true; merge requires review and was not applied.');
    expect(report.findings).toContain('Round-trip BibTeX: 9 entry/entries with keys retained verbatim; protected keys preserved [smith2020]; protectedKeys missing from imports [missingKey].');
    expect(report.findings).toContain("External metadata/DOI lookups were not performed (performed=false, requiresConsent=true); any external lookup requires explicit user consent.");
    expect(report.findings).toContain("Draft preview only: duplicate-DOI merges, protected-key collisions and bibliography writes require review; nothing was merged, written or looked up (applied=false, requiresReview=true, executionAllowed=false).");
    expect(report.formula).toMatch(/Imports are parsed by format/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied export text/);
    expect(report.exclusions.join(" ")).toMatch(/No BibTeX\/BibLaTeX\/CSL complete grammar/);
  });

  it("handles clean libraries, protected-key merge conflicts and citation reconciliation across better-bibtex/bibtex imports", () => {
    const clean = evaluatePaperLibrary({
      imports: [{
        id: "single", format: "bibtex",
        content: "@article{only2020, author = {Nguy{\\~e}n, An}, title = {Single Paper}, year = {2020}, doi = {doi:10.5555/ONE}}",
      }],
    });
    expect(clean.status).toBe("clean");
    expect(clean.groups.accepted.map(record => record.citationKey)).toEqual(["only2020"]);
    expect(clean.records[0]).toMatchObject({
      keyProtected: false, doi: "10.5555/one", title: "Single Paper", authors: ["Nguy{\\~e}n, An"],
      status: "accepted", container: null, url: null,
    });
    expect(clean.duplicateGroups).toEqual([]);
    expect(clean.keyCollisions).toEqual([]);
    expect(clean.blockers).toEqual([]);
    expect(clean.externalLookups.performed).toBe(false);
    expect(clean.roundTrip.protectedKeys).toEqual([]);
    expect(clean.findings[0]).toContain("status clean.");
    expect(clean.findings.some(finding => finding.startsWith("Record \"only2020\""))).toBe(true);
    expect(clean.findings).toContain("External metadata/DOI lookups were not performed (performed=false, requiresConsent=true); any external lookup requires explicit user consent.");

    // Two protected keys on the same DOI conflict even when all metadata matches.
    const protectedConflict = evaluatePaperLibrary({
      protectedKeys: ["keyA", "keyB"],
      imports: [{
        id: "dup", format: "csl-json",
        content: JSON.stringify([
          { "citation-key": "keyA", type: "article-journal", title: "Same Work", author: [{ family: "One", given: "A" }], issued: { "date-parts": [[2024]] }, DOI: "10.77/same" },
          { "citation-key": "keyB", type: "article-journal", title: "Same Work", author: [{ family: "One", given: "A" }], issued: { "date-parts": [[2024]] }, DOI: "10.77/SAME" },
        ]),
      }],
    });
    expect(protectedConflict.status).toBe("conflicts");
    expect(protectedConflict.duplicateGroups[0]).toMatchObject({
      doi: "10.77/same", metadataMatches: false, protectedKeyConflict: true,
      status: "conflict-needs-review", proposedMerge: null,
    });
    expect(protectedConflict.duplicateGroups[0].conflicts).toEqual([{
      field: "protected-citation-key",
      values: [
        { citationKey: "keyA", sourceId: "dup", value: "keyA" },
        { citationKey: "keyB", sourceId: "dup", value: "keyB" },
      ],
    }]);
    expect(protectedConflict.blockers).toEqual([
      'Duplicate DOI "10.77/same" has conflicting metadata (protected-citation-key); review before merging.',
    ]);

    // Identical metadata without protected keys is ready-to-merge with review required (not auto-applied).
    const ready = evaluatePaperLibrary({
      imports: [{
        id: "dup", format: "csl-json",
        content: JSON.stringify([
          { "citation-key": "alpha", type: "article-journal", title: "Same Work", author: [{ family: "One", given: "A" }], issued: { "date-parts": [[2024]] }, DOI: "10.77/same" },
          { "citation-key": "beta", type: "article-journal", title: "same   work", author: [{ family: "One", given: "A" }], issued: { "date-parts": [[2024]] }, DOI: "10.77/same" },
        ]),
      }],
    });
    expect(ready.status).toBe("review-required");
    expect(ready.mergeReview).toEqual({
      requiresReview: true, applied: false, duplicateGroupCount: 1, mergeableCount: 1, conflictCount: 0,
      readyToMergeDois: ["10.77/same"], conflictingDois: [],
    });
    expect(ready.duplicateGroups[0].proposedMerge).toEqual({
      citationKey: "alpha", citationKeys: ["alpha", "beta"], keyProtected: false,
    });
    expect(ready.blockers).toEqual([]);
    expect(ready.mergeReview.applied).toBe(false);

    // Same key with no shared DOI collides; same key with one shared DOI is a duplicate-DOI group, not collision.
    const noDoi = evaluatePaperLibrary({
      imports: [{
        id: "no-doi", format: "bibtex",
        content: "@article{shared, title = {Work One}}\n@article{shared, title = {Work Two}}",
      }],
    });
    expect(noDoi.keyCollisions).toHaveLength(1);
    expect(noDoi.keyCollisions[0].entries.map(entry => entry.doi)).toEqual([null, null]);
    expect(noDoi.keyCollisions[0].reason).toContain("differing identity (no DOI)");
    expect(noDoi.status).toBe("conflicts");
  });

  it("validates arguments, BibTeX/CSL/Zotero parsing errors, protected keys and exposes the read-class tool", async () => {
    const valid = (): PaperLibraryOptions => ({ imports: [{ id: "b", format: "bibtex", content: "@article{k, title = {T}}" }] });
    expect(() => evaluatePaperLibrary(null as never)).toThrow(/must be an object/);
    expect(() => evaluatePaperLibrary({ ...valid(), imports: [] })).toThrow(/imports must be an array/);
    expect(() => evaluatePaperLibrary({ ...valid(), imports: Array(51).fill({ format: "bibtex", content: "x" }) as never })).toThrow(/imports must be an array/);
    expect(() => evaluatePaperLibrary({ imports: [null as never] })).toThrow(/imports\[0\] must be an object/);
    expect(() => evaluatePaperLibrary({ imports: [{ id: "", format: "bibtex", content: "x" }] })).toThrow(/imports\[0\]\.id/);
    expect(() => evaluatePaperLibrary({ imports: [{ id: "a", format: "bibtex", content: "@article{k, title = {T}}" }, { id: "a", format: "bibtex", content: "@article{k, title = {T}}" }] })).toThrow(/Duplicate import id/);
    expect(() => evaluatePaperLibrary({ imports: [{ format: "bad" as never, content: "x" }] })).toThrow(/imports\[0\]\.format/);
    expect(() => evaluatePaperLibrary({ imports: [{ format: "bibtex", content: 3 as never }] })).toThrow(/imports\[0\]\.content must be a string/);
    expect(() => evaluatePaperLibrary({ imports: [{ format: "bibtex", content: "x".repeat(5_000_001) }] })).toThrow(/limited to 5000000/);
    expect(() => evaluatePaperLibrary({ ...valid(), protectedKeys: "x" as never })).toThrow(/protectedKeys must be an array/);
    expect(() => evaluatePaperLibrary({ ...valid(), protectedKeys: Array(501).fill("k") })).toThrow(/protectedKeys must be an array/);
    expect(() => evaluatePaperLibrary({ ...valid(), protectedKeys: [""] })).toThrow(/protectedKeys\[0\]/);
    expect(() => evaluatePaperLibrary({ ...valid(), protectedKeys: ["a", "a"] })).toThrow(/Duplicate protected key/);

    // BibTeX parser error surfaces.
    const bib = (content: string): (() => unknown) => () => evaluatePaperLibrary({ imports: [{ format: "bibtex", content }] });
    expect(bib("plain text")).toThrow(/expected "@"/);
    expect(bib("@")).toThrow(/missing entry type/);
    expect(bib("@article key")).toThrow(/expected "\{" or "\("/);
    expect(bib("@comment{unterminated")).toThrow(/unterminated @comment/);
    expect(bib("@string{name}")).toThrow(/missing "="/);
    expect(bib("@string{name = {v}")).toThrow(/missing its closing/);
    expect(bib("@article{}")).toThrow(/missing its citation key/);
    expect(bib("@article{k, title = {unterminated}")).toThrow(/unterminated entry/);
    expect(bib("@article{k, title = {unterminated")).toThrow(/unterminated braced value/);
    expect(bib('@article{k, title = "unterminated}')).toThrow(/unterminated quoted value/);
    expect(bib("@article{k, = {x}}")).toThrow(/expected a field name/);
    expect(bib("@article{k, title {x}}")).toThrow(/is missing "="/);
    expect(bib("@article{k, title = }")).toThrow(/expected a BibTeX value/);
    expect(bib("@article{k, title = {x} trailing}")).toThrow(/expected "," or "}" after field "title"/);
    expect(bib("@article{k, author = {A}}")).toThrow(/missing a title field/);
    expect(bib("   ")).toThrow(/produced no BibTeX records/);
    expect(bib("@comment{nested {braces}} @preamble{\\x} @article{k, title = {T}}")).not.toThrow();
    expect(bib('@article{k, title = "Quoted {Title}" # " Extra", year = 2020}')).not.toThrow();

    // CSL-JSON parser errors.
    const csl = (content: string): (() => unknown) => () => evaluatePaperLibrary({ imports: [{ format: "csl-json", content }] });
    expect(csl("{bad")).toThrow(/not valid JSON/);
    expect(csl("{}")).toThrow(/must be an array of items/);
    expect(csl("[]")).toThrow(/produced no records/);
    expect(csl("[null]")).toThrow(/imports\[0\] \(csl-json\)\[0\] must be an object/);
    expect(csl(JSON.stringify([{ type: "article-journal", title: "T" }]))).toThrow(/missing a citation key/);
    expect(csl(JSON.stringify([{ id: "k", title: "" }]))).toThrow(/missing a string title|missing a citation key/);
    expect(csl(JSON.stringify([{ "citation-key": "k", title: "T", author: 3 }]))).toThrow(/author must be an array or string/);
    expect(csl(JSON.stringify([{ "citation-key": "k", title: "T", author: [1] }]))).toThrow(/author\[0\] must be an object/);
    expect(csl(JSON.stringify([{ "citation-key": "k", title: "T", issued: 4 }]))).toThrow(/issued must be an object/);
    expect(csl(JSON.stringify([{ "citation-key": "k", title: "T", issued: { "date-parts": 4 } }]))).toThrow(/date-parts must be an array of arrays/);
    expect(csl(JSON.stringify([{ "citation-key": "k", title: "T", issued: { "date-parts": [4] } }]))).toThrow(/date-parts must be an array of arrays/);
    expect(csl(JSON.stringify([{ "citation-key": "k", type: "preprint", title: "P" }]))).not.toThrow();
    expect(csl(JSON.stringify([{ id: "str-id", title: "T", author: "A and B", year: 2020 }]))).not.toThrow();

    // Zotero JSON parser errors.
    const zot = (content: string): (() => unknown) => () => evaluatePaperLibrary({ imports: [{ format: "zotero-json", content }] });
    expect(zot("{bad")).toThrow(/not valid JSON/);
    expect(zot("[]")).toThrow(/must be an object with an items array/);
    expect(zot(JSON.stringify({ items: "x" }))).toThrow(/must be an object with an items array/);
    expect(zot(JSON.stringify({ items: [null] }))).toThrow(/must be an object with a data object/);
    expect(zot(JSON.stringify({ items: [{ data: "x" }] }))).toThrow(/must be an object with a data object/);
    expect(zot(JSON.stringify({ items: [{ key: "A", data: { itemType: "attachment" } }] }))).toThrow(/produced no bibliographic records/);
    expect(zot(JSON.stringify({ items: [{ data: { itemType: "journalArticle", title: "T" } }] }))).toThrow(/missing a citation key/);
    expect(zot(JSON.stringify({ items: [{ key: "K", data: { itemType: "journalArticle" } }] }))).toThrow(/missing a string title/);
    expect(zot(JSON.stringify({ items: [{ key: "K", data: { itemType: "journalArticle", title: "T", creators: "x" } }] }))).toThrow(/creators must be an array/);
    expect(zot(JSON.stringify({ items: [{ key: "K", data: { itemType: "journalArticle", title: "T", creators: [null] } }] }))).not.toThrow();
    expect(zot(JSON.stringify({ items: [{ data: { itemType: "journalArticle", title: "T", citationKey: "C", creators: [{ lastName: "L", firstName: "F" }, { name: "Org" }] } }] }))).not.toThrow();

    const tool = paperLibraryTool();
    expect(tool.name).toBe("app__run_paper_library_reconcile");
    expect(tool.description).toMatch(/Never writes library files or merges records/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; roundTrip: { entryCount: number } };
    expect(output.status).toBe("clean");
    expect(output.roundTrip.entryCount).toBe(1);
  });
});
