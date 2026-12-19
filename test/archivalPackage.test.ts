import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  evaluateArchivalPackage,
  archivalPackageTool,
  type ArchivalPackageOptions,
} from "../app/main/services/workflows/archivalPackage";

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
const dataDigest = sha("figure-data");
const pdfDigest = sha("paper.pdf");

function baseOptions(): ArchivalPackageOptions {
  return {
    package: {
      id: "arch-1",
      name: "Cantilever verification archive",
      description: "Reproducible cantilever study",
      authors: [
        { name: "Alice Researcher", orcid: "0000-0002-1825-0097", affiliation: "University" },
        { name: "Bob Coauthor", orcid: "0000-0001-5109-3700" },
      ],
      license: "CC-BY-4.0",
      citation: { title: "Cantilever verification study", year: 2026, doi: "10.1234/kkss.2026", journal: "J. Sim" },
      files: [
        { path: "data/figure-data.csv", sizeBytes: 1200, digest: dataDigest, mediaType: "text/csv", kind: "data", license: "CC-BY-4.0" },
        { path: "paper.pdf", sizeBytes: 50000, digest: pdfDigest, mediaType: "application/pdf", kind: "other", visibility: "public" },
      ],
      environmentLocks: [{ name: "Kratos", version: "10.4.3", digest: "sha-lock-kratos" }],
      figureRecipes: [
        {
          id: "fig1", title: "Displacement curve", sourceRunDigest: sha("run-1"), files: ["data/figure-data.csv"],
          values: { peakDisplacement: 1.25, units: "mm" }, outputDigest: sha("fig1-output"), figurePath: "figures/fig1.svg",
        },
      ],
    },
    cleanRoom: {
      recipeId: "fig1",
      directory: "/tmp/clean-room/arch-1",
      environmentLocksVerified: true,
      sourceRunDigest: sha("run-1"),
      fileDigests: { "data/figure-data.csv": dataDigest },
      producedValues: { peakDisplacement: 1.2500000001, units: "mm" },
      producedDigest: sha("fig1-output"),
    },
    deposit: {
      repository: "zenodo-sandbox", status: "publish-requested", reviewerDecision: "approved", authorConfirmed: true,
    },
  };
}

describe("archival research package and RO-Crate audit", () => {
  it("builds RO-Crate metadata with authors/ORCIDs/license/citation/checksums/locks/recipes, verifies clean-room replay and gates a separate reviewed deposit", () => {
    const report = evaluateArchivalPackage(baseOptions());
    expect(report.version).toBe(1);
    expect(report.packageId).toBe("arch-1");
    expect(report.packageName).toBe("Cantilever verification archive");
    expect(report.includedFiles).toEqual([
      { path: "data/figure-data.csv", sizeBytes: 1200, digest: dataDigest, mediaType: "text/csv", kind: "data", visibility: null, license: "CC-BY-4.0" },
      { path: "paper.pdf", sizeBytes: 50000, digest: pdfDigest, mediaType: "application/pdf", kind: "other", visibility: "public", license: null },
    ]);
    expect(report.exclusionPreview).toEqual({
      categories: { privateNote: [], credential: [], restrictedData: [], machinePath: [] },
      excludedFiles: [], includedCount: 2, excludedCount: 0, includedBytes: 51200, excludedBytes: 0,
    });
    expect(report.roCrate["@context"]).toBe("https://w3id.org/ro/crate/1.1/context");
    const graph = report.roCrate["@graph"];
    expect(graph).toHaveLength(1 + 2 + 1 + 2);
    expect(graph[0]).toEqual({
      "@type": "CreativeWork", "@id": "ro-crate-metadata.json", conformsTo: { "@id": "https://w3id.org/ro/crate/1.1" },
    });
    expect(graph[1]).toEqual({
      "@id": "#author-1", "@type": "Person", name: "Alice Researcher", identifier: "https://orcid.org/0000-0002-1825-0097", affiliation: "University",
    });
    expect(graph[2]).toEqual({
      "@id": "#author-2", "@type": "Person", name: "Bob Coauthor", identifier: "https://orcid.org/0000-0001-5109-3700",
    });
    expect(graph[3]).toEqual({
      "@id": "./", "@type": "Dataset", name: "Cantilever verification archive", description: "Reproducible cantilever study",
      license: "CC-BY-4.0",
      author: [{ "@id": "#author-1" }, { "@id": "#author-2" }],
      hasPart: [{ "@id": "data/figure-data.csv" }, { "@id": "paper.pdf" }],
      citation: { "@type": "CreativeWork", name: "Cantilever verification study", datePublished: "2026", identifier: "10.1234/kkss.2026", isPartOf: "J. Sim" },
    });
    expect(graph[4]).toEqual({
      "@id": "data/figure-data.csv", "@type": "File", additionalType: "data", contentSize: 1200,
      encodingFormat: "text/csv", sha256: dataDigest, license: "CC-BY-4.0",
    });
    expect(graph[5]).toEqual({
      "@id": "paper.pdf", "@type": "File", additionalType: "other", contentSize: 50000,
      encodingFormat: "application/pdf", sha256: pdfDigest,
    });
    expect(report.roCrate.metadata).toEqual({
      packageId: "arch-1",
      description: "Reproducible cantilever study",
      authors: [
        { name: "Alice Researcher", orcid: "0000-0002-1825-0097", affiliation: "University" },
        { name: "Bob Coauthor", orcid: "0000-0001-5109-3700", affiliation: null },
      ],
      license: "CC-BY-4.0",
      citation: { title: "Cantilever verification study", year: 2026, doi: "10.1234/kkss.2026", journal: "J. Sim", publisher: null },
      environmentLocks: [{ name: "Kratos", version: "10.4.3", digest: "sha-lock-kratos" }],
      figureRecipes: [{
        id: "fig1", title: "Displacement curve", sourceRunDigest: sha("run-1"), files: ["data/figure-data.csv"],
        values: { peakDisplacement: 1.25, units: "mm" }, outputDigest: sha("fig1-output"), figurePath: "figures/fig1.svg",
      }],
      checksums: [
        { path: "data/figure-data.csv", algorithm: "sha256", digest: dataDigest, sizeBytes: 1200 },
        { path: "paper.pdf", algorithm: "sha256", digest: pdfDigest, sizeBytes: 50000 },
      ],
      excludedFiles: [],
    });
    expect(report.completeness).toEqual({ complete: true, blockingIssueCount: 0, warningCount: 0, issues: [] });
    expect(report.figureRecipeChecks).toEqual([{
      recipeId: "fig1", sourceRunDigest: sha("run-1"),
      files: [{ path: "data/figure-data.csv", included: true, excluded: false, archiveDigest: dataDigest, passed: true, reason: null }],
      valuesDeclared: true, outputDigestDeclared: true, issueCount: 0,
    }]);
    expect(report.offlineValidation).toEqual({
      valid: true,
      checks: [
        { name: "included-files-present", passed: true, reason: null },
        { name: "sha256-checksums-present", passed: true, reason: null },
        { name: "recipe-inputs-present", passed: true, reason: null },
        { name: "exclusion-preview-generated", passed: true, reason: null },
      ],
      recipeIssues: [], includedFileCount: 2,
    });
    expect(report.cleanRoomReplay).toMatchObject({
      available: true, verified: true, recipeId: "fig1", directory: "/tmp/clean-room/arch-1",
      valuesMatch: true, digestMatch: true,
      reason: 'Clean-room replay verified for recipe "fig1" in /tmp/clean-room/arch-1.',
      fileChecks: [{ path: "data/figure-data.csv", archiveDigest: dataDigest, cleanDigest: dataDigest, passed: true, reason: null }],
    });
    expect(report.cleanRoomReplay.checks.map(check => [check.name, check.passed])).toEqual([
      ["environment-locks-verified", true], ["source-run-digest", true], ["recipe-input-digests", true],
      ["recipe-values", true], ["output-digest", true],
    ]);
    expect(report.deposit).toEqual({
      repository: "zenodo-sandbox", status: "publish-requested", draftStage: false, reviewedDepositSeparate: true,
      publicationRequiresAuthorConfirmation: true, authorConfirmed: true, reviewerDecision: "approved",
      blockers: [], requirementsSatisfied: true, readyForManualPublication: true,
      allowedToPublish: false, published: false, toolSubmitted: false,
      note: "Repository deposit is separate from the archive and reviewed before publication; this tool never publishes or deposits anything. Publication always requires explicit author confirmation.",
    });
    expect(report.summary).toEqual({
      packageId: "arch-1", fileCount: 2, includedFileCount: 2, excludedFileCount: 0,
      includedBytes: 51200, excludedBytes: 0, authorCount: 2, authorOrcidCount: 2,
      environmentLockCount: 1, figureRecipeCount: 1,
      completenessBlockingIssueCount: 0, completenessWarningCount: 0,
      offlineValidationValid: true, cleanRoomAvailable: true, cleanRoomVerified: true,
      depositRequirementsSatisfied: true, readyForManualPublication: true,
    });
    expect(report.executionAllowed).toBe(false);
    expect(report.findings).toContain('Archival package "Cantilever verification archive" (arch-1): 2 file(s), 2 included (51200 bytes), 0 excluded (0 bytes); 2 author(s) (2 with ORCID), 1 environment lock(s), 1 figure recipe(s).');
    expect(report.findings).toContain("Archive completeness audit passed with no issues.");
    expect(report.findings).toContain("Offline archive validation: valid (4/4 checks passed).");
    expect(report.findings).toContain('Clean-room replay for recipe "fig1" in /tmp/clean-room/arch-1: verified. Clean-room replay verified for recipe "fig1" in /tmp/clean-room/arch-1.');
    expect(report.findings).toContain("Separate deposit plan (publish-requested, repository zenodo-sandbox): reviewer approved, author confirmed yes, requirements satisfied, ready for manual publication yes.");
    expect(report.findings).toContain("Deposit is ready for manual publication after explicit author confirmation; this tool has not published, submitted or modified anything.");
    expect(report.formula).toMatch(/File digests are SHA-256 hex values/);
    expect(report.assumptions.join(" ")).toMatch(/Package metadata, files, sizes, SHA-256 digests/);
    expect(report.exclusions.join(" ")).toMatch(/No archive\/RO-Crate file is written or zipped/);
  });

  it("previews private/credential/restricted/machine-path exclusions without leaking content, flags missing rights metadata and blocks deposit on failed clean-room replay", () => {
    const restricted: ArchivalPackageOptions = {
      package: {
        name: "Restricted demo",
        files: [
          { path: "notes/private.md", sizeBytes: 100, digest: sha("private"), contentSample: "private thoughts" },
          { path: ".env", sizeBytes: 20, digest: sha("env"), contentSample: "API_KEY=supersecret123" },
          { path: "data/restricted.csv", sizeBytes: 300, digest: sha("restricted"), visibility: "restrictedData", redistributionAllowed: false, restrictedReason: "contains patient data" },
          { path: "analysis/raw.txt", sizeBytes: 50, digest: sha("raw"), contentSample: "Copied from /home/researcher/project/run/raw.txt" },
          { path: "data/public.csv", sizeBytes: 400, digest: sha("public"), mediaType: "text/csv", visibility: "public" },
        ],
      },
      deposit: { status: "draft" },
    };
    // Set visibility/modify input directly to exercise explicit flags on private note and credential too.
    restricted.package.files![0].visibility = "privateNote";
    restricted.package.files![1].visibility = "credential";
    const report = evaluateArchivalPackage(restricted);
    expect(report.includedFiles).toHaveLength(1);
    expect(report.includedFiles[0]).toMatchObject({ path: "data/public.csv", visibility: "public", digest: sha("public") });
    expect(report.exclusionPreview.categories).toEqual({
      privateNote: ["notes/private.md"],
      credential: [".env"],
      restrictedData: ["data/restricted.csv"],
      machinePath: ["analysis/raw.txt"],
    });
    expect(report.exclusionPreview.excludedFiles.map(file => [file.path, file.categories])).toEqual([
      ["notes/private.md", ["privateNote"]],
      [".env", ["credential"]],
      ["data/restricted.csv", ["restrictedData"]],
      ["analysis/raw.txt", ["machinePath"]],
    ]);
    expect(report.exclusionPreview.excludedFiles.find(file => file.path === "data/restricted.csv")?.reasons).toEqual(["Restricted data: contains patient data"]);
    expect(report.exclusionPreview.excludedFiles.find(file => file.path === "analysis/raw.txt")?.reasons[0]).toContain("Machine-specific absolute path detected");
    expect(report.exclusionPreview).toMatchObject({ includedCount: 1, excludedCount: 4, includedBytes: 400, excludedBytes: 470 });
    expect(JSON.stringify(report)).not.toContain("supersecret123");
    expect(JSON.stringify(report)).not.toContain("/home/researcher");
    expect(report.roCrate.metadata.excludedFiles).toEqual([
      { path: "notes/private.md", categories: ["privateNote"] },
      { path: ".env", categories: ["credential"] },
      { path: "data/restricted.csv", categories: ["restrictedData"] },
      { path: "analysis/raw.txt", categories: ["machinePath"] },
    ]);
    expect(report.completeness.complete).toBe(false);
    expect(report.completeness.issues.map(issue => [issue.code, issue.blocking])).toEqual([
      ["missing-authors", true], ["missing-license", true], ["missing-citation", false],
      ["missing-environment-locks", false], ["missing-figure-recipes", false],
    ]);
    expect(report.completeness).toMatchObject({ blockingIssueCount: 2, warningCount: 3 });
    expect(report.offlineValidation.valid).toBe(true);
    expect(report.cleanRoomReplay).toEqual({
      available: false, verified: false, reason: "No clean-room replay record was supplied.",
      recipeId: null, directory: null, checks: [], fileChecks: [], valuesMatch: null, digestMatch: null, producedValues: null,
    });
    expect(report.deposit).toMatchObject({
      status: "draft", draftStage: true, authorConfirmed: false, reviewerDecision: "pending",
      requirementsSatisfied: false, readyForManualPublication: false, allowedToPublish: false, published: false, toolSubmitted: false,
    });
    expect(report.deposit.blockers).toEqual([
      "Completeness: No authors are declared for the archive.",
      "Completeness: Rights metadata: no license is declared for the package.",
      "Clean-room replay evidence is missing; produce a verified replay of at least one figure recipe from a clean directory.",
      'Separate repository deposit review decision is "pending"; reviewer approval is required.',
      "Author confirmation for publication has not been given.",
    ]);
    expect(report.findings).toContain("Exclusion preview (privateNote): notes/private.md — excluded from the portable archive.");
    expect(report.findings).toContain('Excluded file ".env": categories credential — Credential or secret material detected (visibility, filename or content pattern); excluded from the archive.');
    expect(report.findings).toContain("Completeness blocker (missing-license): Rights metadata: no license is declared for the package.");
    expect(report.findings).toContain("Clean-room replay: unavailable — No clean-room replay record was supplied.");

    const failingCleanRoom = evaluateArchivalPackage({
      ...baseOptions(),
      cleanRoom: {
        recipeId: "fig1", directory: "/tmp/clean-room/bad", environmentLocksVerified: false,
        sourceRunDigest: sha("wrong-run"), fileDigests: { "data/figure-data.csv": sha("wrong-file") },
        producedValues: { peakDisplacement: 2.0, units: "cm" }, producedDigest: sha("wrong-output"),
      },
      deposit: { repository: "zenodo-sandbox", status: "publish-requested", reviewerDecision: "approved", authorConfirmed: true },
    });
    expect(failingCleanRoom.cleanRoomReplay.available).toBe(true);
    expect(failingCleanRoom.cleanRoomReplay.verified).toBe(false);
    expect(failingCleanRoom.cleanRoomReplay.reason).toBe("Clean-room replay did not verify the environment locks.");
    expect(failingCleanRoom.cleanRoomReplay.checks.map(check => [check.name, check.passed])).toEqual([
      ["environment-locks-verified", false], ["source-run-digest", false], ["recipe-input-digests", false],
      ["recipe-values", false], ["output-digest", false],
    ]);
    expect(failingCleanRoom.cleanRoomReplay.valuesMatch).toBe(false);
    expect(failingCleanRoom.cleanRoomReplay.digestMatch).toBe(false);
    expect(failingCleanRoom.cleanRoomReplay.fileChecks[0]).toMatchObject({
      passed: false, cleanDigest: sha("wrong-file"), archiveDigest: dataDigest,
      reason: `Clean-room digest ${sha("wrong-file")} for "data/figure-data.csv" does not match archive digest ${dataDigest}.`,
    });
    expect(failingCleanRoom.deposit.requirementsSatisfied).toBe(false);
    expect(failingCleanRoom.deposit.readyForManualPublication).toBe(false);
    expect(failingCleanRoom.deposit.blockers).toContain("Clean-room replay is not verified: Clean-room replay did not verify the environment locks.");

    const missingRecipeFile = evaluateArchivalPackage({
      ...baseOptions(),
      package: {
        ...baseOptions().package,
        files: [
          baseOptions().package.files[1],
          { path: "notes/private.md", sizeBytes: 10, digest: sha("p"), visibility: "privateNote" },
        ],
      },
    });
    expect(missingRecipeFile.figureRecipeChecks[0].files[0]).toMatchObject({
      path: "data/figure-data.csv", included: false, excluded: false, passed: false,
      reason: 'Required recipe file "data/figure-data.csv" is not in the package files list.',
    });
    expect(missingRecipeFile.offlineValidation.valid).toBe(false);
    expect(missingRecipeFile.offlineValidation.recipeIssues).toEqual([{
      recipeId: "fig1", path: "data/figure-data.csv", reason: 'Required recipe file "data/figure-data.csv" is not in the package files list.',
    }]);

    const draftSatisfied = evaluateArchivalPackage({
      ...baseOptions(),
      deposit: { repository: "zenodo-sandbox", status: "draft", reviewerDecision: "approved", authorConfirmed: true },
    });
    expect(draftSatisfied.deposit).toMatchObject({
      requirementsSatisfied: true, readyForManualPublication: false, draftStage: true,
      allowedToPublish: false, published: false, toolSubmitted: false,
    });
    expect(draftSatisfied.findings).toContain("Deposit requirements are satisfied at draft/in-review stage; publication additionally requires a publish-requested status and remains a manual action.");
  });

  it("validates package/files/recipes/replay/deposit inputs and exposes the read-class tool", async () => {
    const valid = (): ArchivalPackageOptions => ({
      package: {
        name: "Minimal", files: [{ path: "data.csv", sizeBytes: 1, digest: sha("data.csv") }],
      },
    });
    const pkg = baseOptions().package;
    const file = pkg.files[0];
    expect(() => evaluateArchivalPackage(null as never)).toThrow(/must be an object/);
    expect(() => evaluateArchivalPackage({ package: null as never })).toThrow(/package must be an object/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, name: "" } })).toThrow(/package\.name/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, id: "" } })).toThrow(/package\.id/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, description: "" } })).toThrow(/description/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, authors: {} as never } })).toThrow(/authors must be an array/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, authors: [null as never] } })).toThrow(/must be an object/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, authors: [{ name: "" }] } })).toThrow(/name/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, authors: [{ name: "A", orcid: "bad" }] } })).toThrow(/orcid must look like/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, authors: [{ name: "A", affiliation: "" }] } })).toThrow(/affiliation/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, license: "" } })).toThrow(/license/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, citation: null as never } })).toThrow(/citation must be an object/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, citation: { title: "" } } })).toThrow(/citation\.title/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, citation: { title: "T", year: 2026.5 } } })).toThrow(/citation\.year/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, citation: { title: "T", year: "2026" as never } } })).toThrow(/citation\.year/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, citation: { title: "T", doi: "" } } })).toThrow(/doi/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, citation: { title: "T", journal: "" } } })).toThrow(/journal/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, citation: { title: "T", publisher: "" } } })).toThrow(/publisher/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [] } })).toThrow(/at least one file entry/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [null as never] } })).toThrow(/must be an object/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, path: "" }] } })).toThrow(/path/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [file, { ...file }] } })).toThrow(/Duplicate package file path/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, sizeBytes: -1 }] } })).toThrow(/sizeBytes/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, digest: "short" }] } })).toThrow(/SHA-256/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, mediaType: "" }] } })).toThrow(/mediaType/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, kind: "binary" as never }] } })).toThrow(/kind must be/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, visibility: "secret" as never }] } })).toThrow(/visibility must be/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, license: "" }] } })).toThrow(/license/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, redistributionAllowed: "yes" as never }] } })).toThrow(/redistributionAllowed must be a boolean/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, restrictedReason: "" }] } })).toThrow(/restrictedReason/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, contentSample: 5 as never }] } })).toThrow(/contentSample must be a string/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, files: [{ ...file, originalLocation: "" }] } })).toThrow(/originalLocation/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, environmentLocks: {} as never } })).toThrow(/environmentLocks must be an array/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, environmentLocks: [null as never] } })).toThrow(/must be an object/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, environmentLocks: [{ name: "" }] } })).toThrow(/name/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, environmentLocks: [{ name: "L" }, { name: "L" }] } })).toThrow(/Duplicate environment lock/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, environmentLocks: [{ name: "L", version: "" }] } })).toThrow(/version/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, environmentLocks: [{ name: "L", digest: "" }] } })).toThrow(/digest/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: {} as never } })).toThrow(/figureRecipes must be an array/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [null as never] } })).toThrow(/must be an object/);
    const recipe = { id: "r", sourceRunDigest: sha("run"), files: ["data.csv"] };
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, id: "" }] } })).toThrow(/id/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [recipe, recipe] } })).toThrow(/Duplicate figure recipe id/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, title: "" }] } })).toThrow(/title/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, files: [] }] } })).toThrow(/must list 1-2000/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, files: ["data.csv", "data.csv"] }] } })).toThrow(/Duplicate file "data.csv"/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, files: [""] }] } })).toThrow(/files\[0\]/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, sourceRunDigest: "bad" }] } })).toThrow(/sourceRunDigest/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, values: [] as never }] } })).toThrow(/values must be an object/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, values: { "": 1 } }] } })).toThrow(/empty key/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, values: { a: true as never } }] } })).toThrow(/string or finite number/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, outputDigest: "bad" }] } })).toThrow(/outputDigest/);
    expect(() => evaluateArchivalPackage({ ...valid(), package: { ...valid().package, figureRecipes: [{ ...recipe, figurePath: "" }] } })).toThrow(/figurePath/);
    expect(() => evaluateArchivalPackage({ ...valid(), cleanRoom: null as never })).toThrow(/cleanRoom must be an object/);
    const cleanRoom = { recipeId: "r", directory: "/tmp/c", environmentLocksVerified: true, sourceRunDigest: sha("run"), fileDigests: { "data.csv": sha("data.csv") } };
    const withRecipe = { ...valid(), package: { ...valid().package, figureRecipes: [recipe] } };
    expect(() => evaluateArchivalPackage({ ...withRecipe, cleanRoom: { ...cleanRoom, recipeId: "ghost" } })).toThrow(/unknown figure recipe/);
    expect(() => evaluateArchivalPackage({ ...withRecipe, cleanRoom: { ...cleanRoom, directory: "" } })).toThrow(/directory/);
    expect(() => evaluateArchivalPackage({ ...withRecipe, cleanRoom: { ...cleanRoom, environmentLocksVerified: "yes" as never } })).toThrow(/environmentLocksVerified must be a boolean/);
    expect(() => evaluateArchivalPackage({ ...withRecipe, cleanRoom: { ...cleanRoom, sourceRunDigest: "bad" } })).toThrow(/sourceRunDigest/);
    expect(() => evaluateArchivalPackage({ ...withRecipe, cleanRoom: { ...cleanRoom, fileDigests: [] as never } })).toThrow(/fileDigests must be an object/);
    expect(() => evaluateArchivalPackage({ ...withRecipe, cleanRoom: { ...cleanRoom, fileDigests: { "data.csv": "bad" } } })).toThrow(/fileDigests\.data\.csv/);
    expect(() => evaluateArchivalPackage({ ...withRecipe, cleanRoom: { ...cleanRoom, producedValues: [] as never } })).toThrow(/producedValues must be an object/);
    expect(() => evaluateArchivalPackage({ ...withRecipe, cleanRoom: { ...cleanRoom, producedDigest: "bad" } })).toThrow(/producedDigest/);
    expect(() => evaluateArchivalPackage({ ...valid(), deposit: null as never })).toThrow(/deposit must be an object/);
    expect(() => evaluateArchivalPackage({ ...valid(), deposit: { status: "published" as never } })).toThrow(/deposit\.status/);
    expect(() => evaluateArchivalPackage({ ...valid(), deposit: { reviewerDecision: "accepted" as never } })).toThrow(/reviewerDecision/);
    expect(() => evaluateArchivalPackage({ ...valid(), deposit: { authorConfirmed: "yes" as never } })).toThrow(/authorConfirmed must be a boolean/);
    expect(() => evaluateArchivalPackage({ ...valid(), deposit: { repository: "" } })).toThrow(/repository/);

    const tool = archivalPackageTool();
    expect(tool.name).toBe("app__run_archival_package");
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { roCrate: { "@context": string }; completeness: { complete: boolean }; executionAllowed: boolean };
    expect(output.roCrate["@context"]).toBe("https://w3id.org/ro/crate/1.1/context");
    expect(output.completeness.complete).toBe(false);
    expect(output.executionAllowed).toBe(false);
  });
});
