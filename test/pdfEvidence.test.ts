import { describe, expect, it } from "vitest";
import {
  evaluatePdfEvidence,
  pdfEvidenceTool,
  type PdfEvidenceOptions,
} from "../app/main/services/workflows/pdfEvidence";

const digestD1 = "a".repeat(64);
const digestD2 = "b".repeat(64);
const digestOld = "c".repeat(64);

function baseOptions(): PdfEvidenceOptions {
  return {
    documents: [
      {
        id: "doc1", digest: digestD1, revision: "rev1",
        pages: [
          {
            number: 1, width: 612, height: 792, rotation: 0, scanned: false,
            blocks: [
              { id: "b1", text: "Introduction and methods", bbox: { x: 50, y: 40, width: 200, height: 20 } },
              { id: "b2", text: "The stress tensor is objective under rigid rotations.", bbox: { x: 50, y: 100, width: 400, height: 24 } },
              { id: "bdup1", text: "Duplicate phrase in header", bbox: { x: 10, y: 10, width: 150, height: 10 } },
              { id: "bdup2", text: "Duplicate phrase in footer", bbox: { x: 10, y: 760, width: 150, height: 10 } },
            ],
          },
          {
            number: 2, width: 612, height: 792, rotation: 90, scanned: true,
            ocr: { status: "performed", engine: "tesseract-local", confidence: 0.92 },
            blocks: [
              { id: "o1", text: "Scanned page paragraph about convergence.", bbox: { x: 640, y: 50, width: 120, height: 20 } },
              { id: "o2", text: "Low confidence OCR sentence.", bbox: { x: 40, y: 120, width: 300, height: 20 }, ocrConfidence: 0.55 },
            ],
          },
          { number: 3, width: 612, height: 792, scanned: true, ocr: { status: "unavailable" }, blocks: [] },
        ],
      },
      {
        id: "doc2", digest: digestD2, revision: "rev2",
        pages: [
          { number: 1, width: 612, height: 792, blocks: [] },
          {
            number: 2, width: 612, height: 792,
            blocks: [{ id: "m1", text: "Moved paragraph after revision.", bbox: { x: 60, y: 80, width: 300, height: 20 } }],
          },
        ],
      },
    ],
    anchors: [
      {
        id: "a1", documentId: "doc1", digest: digestD1, page: 1, bbox: { x: 70, y: 105, width: 100, height: 12 },
        quote: "stress tensor is objective",
        links: [{ kind: "method", target: "method:objective-stress", label: "Objective stress" }, { kind: "equation", target: "eq:2" }],
        reading: { status: "reading", priority: "high" },
      },
      {
        id: "a2", documentId: "doc1", digest: digestD1, page: 2, bbox: { x: 650, y: 55, width: 60, height: 10 },
        quote: "paragraph about convergence", links: [{ kind: "claim", target: "claim:convergence" }],
        reading: { status: "queued", priority: "high" },
      },
      {
        id: "a3", documentId: "doc1", digest: digestD1, page: 2, bbox: { x: 45, y: 125, width: 50, height: 10 },
        quote: "Low confidence OCR", links: [], reading: { status: "unread", priority: "normal" },
      },
      {
        id: "a4", documentId: "doc1", digest: digestD1, page: 1, bbox: { x: 200, y: 300, width: 20, height: 10 },
        quote: "Duplicate phrase", links: [{ kind: "open-question", target: "q:dup" }],
        reading: { status: "queued", priority: "high" },
      },
      {
        id: "a5", documentId: "doc1", digest: digestD1, page: 1, bbox: { x: 600, y: 700, width: 50, height: 50 },
        quote: "stress tensor is objective", links: [], reading: { status: "unread", priority: "low" },
      },
      {
        id: "a6", documentId: "doc1", digest: digestD1, page: 3, bbox: { x: 10, y: 10, width: 50, height: 10 },
        quote: "Missing scan text", links: [{ kind: "other", target: "note:scan" }],
        reading: { status: "unread", priority: "high" },
      },
      {
        id: "a7", documentId: "doc2", digest: digestOld, page: 1, bbox: { x: 50, y: 100, width: 200, height: 20 },
        quote: "Moved paragraph after revision", links: [{ kind: "method", target: "method:objective-stress" }],
        reading: { status: "reading", priority: "normal" },
      },
      {
        id: "a8", documentId: "doc2", digest: digestOld, page: 2, bbox: { x: 70, y: 85, width: 100, height: 10 },
        quote: "Moved paragraph after revision", links: [], reading: { status: "queued", priority: "normal" },
      },
      {
        id: "a9", documentId: "doc-missing", digest: digestD1, page: 1, bbox: { x: 10, y: 10, width: 20, height: 10 },
        quote: "anything", links: [], reading: { status: "read", priority: "low" },
      },
    ],
  };
}

describe("PDF evidence anchoring and reading queue audit", () => {
  it("handles valid, moved, ambiguous, unresolved, out-of-bounds, rotated OCR and missing-document anchors; withholds unauthorized excerpts; orders links and reading queue", () => {
    const report = evaluatePdfEvidence(baseOptions());
    expect(report.version).toBe(1);
    expect(report.authorization).toEqual({
      quoteExcerptsAllowed: false, ocrConfidenceThreshold: 0.8,
      note: "quoteExcerptsAllowed=false: quoted excerpt text is withheld; only structural anchor facts are reported.",
    });
    expect(report.documents.map(doc => [doc.id, doc.digest, doc.revision, doc.pages.length])).toEqual([
      ["doc1", digestD1, "rev1", 3], ["doc2", digestD2, "rev2", 2],
    ]);
    expect(report.documents[0].pages[1]).toEqual({
      number: 2, width: 612, height: 792, rotation: 90, displayWidth: 792, displayHeight: 612,
      rotated: true, scanned: true, ocrStatus: "performed", ocrEngine: "tesseract-local", blockCount: 2, ocrBlockCount: 2,
    });
    expect(report.documents[0].pages[2]).toEqual({
      number: 3, width: 612, height: 792, rotation: 0, displayWidth: 612, displayHeight: 792,
      rotated: false, scanned: true, ocrStatus: "unavailable", ocrEngine: null, blockCount: 0, ocrBlockCount: 0,
    });
    expect(report.documents[1].pages[1]).toMatchObject({ number: 2, rotation: 0, scanned: false, blockCount: 1, ocrBlockCount: 0 });

    const byId = Object.fromEntries(report.anchors.map(anchor => [anchor.id, anchor]));
    // a1: valid native text-layer anchor.
    expect(byId.a1).toMatchObject({
      id: "a1", documentId: "doc1", page: 1, bbox: { x: 70, y: 105, width: 100, height: 12 },
      digest: digestD1, documentDigest: digestD1, digestMatches: true, documentRevision: "rev1",
      status: "valid", reviewRequired: false, flags: [], locationChanged: false, pageReference: "p. 1",
      matchedBlock: {
        page: 1, blockId: "b2", bbox: { x: 50, y: 100, width: 400, height: 24 }, source: "text-layer",
        ocrUsed: false, ocrEngine: null, ocrConfidence: null, ocrConfidenceBelowThreshold: null,
      },
      candidates: [], excerpt: null,
      excerptWithheldReason: "Quote excerpts are not authorized (quoteExcerptsAllowed=false); no quoted text is returned.",
      excerptPageReference: null, proposedReanchor: null,
      links: [{ kind: "method", target: "method:objective-stress", label: "Objective stress" }, { kind: "equation", target: "eq:2", label: null }],
      reading: { status: "reading", priority: "high" }, issues: [],
    });
    // a2: rotated-page OCR anchor within swapped displayed bounds (x=650 > original width 612).
    expect(byId.a2).toMatchObject({
      status: "valid", reviewRequired: false, flags: ["ocr-text"], locationChanged: false, pageReference: "p. 2",
      digestMatches: true, excerpt: null,
      matchedBlock: {
        page: 2, blockId: "o1", bbox: { x: 640, y: 50, width: 120, height: 20 }, source: "ocr",
        ocrUsed: true, ocrEngine: "tesseract-local", ocrConfidence: 0.92, ocrConfidenceBelowThreshold: false,
      },
      issues: [],
    });
    // a3: low-confidence OCR flags review.
    expect(byId.a3).toMatchObject({
      status: "valid", reviewRequired: true, flags: ["ocr-text", "ocr-low-confidence"], locationChanged: false,
      matchedBlock: {
        page: 2, blockId: "o2", source: "ocr", ocrUsed: true, ocrEngine: "tesseract-local",
        ocrConfidence: 0.55, ocrConfidenceBelowThreshold: true,
      },
      issues: ['Matched text on page 2 block "o2" is OCR text with confidence 0.55 below threshold 0.8; review required.'],
    });
    // a4: duplicate quote match ambiguous; candidates retained.
    expect(byId.a4).toMatchObject({
      status: "ambiguous", reviewRequired: true, flags: ["ambiguous"], matchedBlock: null, locationChanged: null,
      pageReference: "p. 1", excerpt: null,
      excerptWithheldReason: "Quote excerpt withheld because the anchor is ambiguous.",
      proposedReanchor: null,
      candidates: [
        { page: 1, blockId: "bdup1", bbox: { x: 10, y: 20 - 10, width: 150, height: 10 }, source: "text-layer", ocrUsed: false },
        { page: 1, blockId: "bdup2", bbox: { x: 10, y: 760, width: 150, height: 10 }, source: "text-layer", ocrUsed: false },
      ],
      issues: ["Quote matches 2 blocks across the document (p.1:bdup1, p.1:bdup2); cannot auto-select a unique anchor."],
    });
    // a5: bounding box outside displayed page bounds.
    expect(byId.a5).toMatchObject({
      status: "out-of-bounds", reviewRequired: true, flags: ["out-of-bounds"], locationChanged: null,
      excerpt: null, excerptWithheldReason: "Quote excerpts are not authorized (quoteExcerptsAllowed=false); no quoted text is returned.",
      proposedReanchor: null,
      matchedBlock: { page: 1, blockId: "b2", source: "text-layer", ocrUsed: false },
      issues: ["Anchor bounding box [600, 700, 50x50] lies outside displayed page 1 bounds 612x792 (rotation 0)."],
    });
    // a6: scanned page without local OCR -> unresolved with OCR-specific reason.
    expect(byId.a6).toMatchObject({
      status: "unresolved", reviewRequired: true, flags: ["unresolved", "ocr-unavailable"], matchedBlock: null,
      candidates: [], locationChanged: null, pageReference: "p. 3", excerpt: null,
      excerptWithheldReason: "Quote excerpt withheld because the anchor is unresolved.",
      issues: ["Anchor page 3 is a scanned image and local OCR is unavailable (ocr status unavailable); no OCR text exists to re-anchor the quote."],
    });
    // a7: revised document moved the paragraph and digest is stale -> moved + proposed re-anchor.
    expect(byId.a7).toMatchObject({
      status: "moved", reviewRequired: true, flags: ["digest-changed", "moved"], locationChanged: true, pageReference: "p. 2",
      digestMatches: false, documentDigest: digestD2, documentRevision: "rev2",
      matchedBlock: { page: 2, blockId: "m1", bbox: { x: 60, y: 80, width: 300, height: 20 }, source: "text-layer", ocrUsed: false },
      proposedReanchor: { documentId: "doc2", page: 2, bbox: { x: 60, y: 80, width: 300, height: 20 }, blockId: "m1", pageReference: "p. 2" },
      excerpt: null, issues: [
        `Document digest changed from anchor-pinned ${digestOld} to current ${digestD2}; anchor requires review.`,
        'Quote anchor moved from page 1 to page 2 block "m1" [60, 80, 300x20]; re-anchor proposal requires review.',
      ],
    });
    // a8: same location after revision but digest mismatch still requires review and stays valid.
    expect(byId.a8).toMatchObject({
      status: "valid", reviewRequired: true, flags: ["digest-changed"], locationChanged: false, pageReference: "p. 2",
      digestMatches: false, documentDigest: digestD2, proposedReanchor: null,
      matchedBlock: { page: 2, blockId: "m1", bbox: { x: 60, y: 80, width: 300, height: 20 }, source: "text-layer" },
      issues: [`Document digest changed from anchor-pinned ${digestOld} to current ${digestD2}; anchor requires review.`],
    });
    // a9: missing document.
    expect(byId.a9).toMatchObject({
      status: "missing-document", reviewRequired: true, flags: ["missing-document"], digestMatches: false,
      documentDigest: null, documentRevision: null, matchedBlock: null, candidates: [], locationChanged: null,
      pageReference: "p. 1", excerpt: null, proposedReanchor: null, reading: { status: "read", priority: "low" },
      issues: ['Document "doc-missing" is not present in the supplied document set.'],
    });

    expect(report.summary).toEqual({
      documentCount: 2, pageCount: 5, anchorCount: 9,
      valid: 4, moved: 1, ambiguous: 1, unresolved: 1, outOfBounds: 1, missingDocument: 1,
      reviewRequiredCount: 7, digestMismatchCount: 2, ocrAnchorCount: 2,
      excerptsReturned: 0, excerptsWithheld: 9,
      scannedPageCount: 2, ocrPerformedPageCount: 1,
    });
    expect(report.linkSummary).toEqual({
      anchorsWithLinks: 5, anchorsWithoutLinks: 4, unlinkedAnchorIds: ["a3", "a5", "a8", "a9"],
      counts: { method: 2, equation: 1, "open-question": 1, claim: 1, other: 1 },
      targets: [
        { kind: "method", target: "method:objective-stress", anchorIds: ["a1", "a7"] },
        { kind: "equation", target: "eq:2", anchorIds: ["a1"] },
        { kind: "claim", target: "claim:convergence", anchorIds: ["a2"] },
        { kind: "open-question", target: "q:dup", anchorIds: ["a4"] },
        { kind: "other", target: "note:scan", anchorIds: ["a6"] },
      ],
    });
    expect(report.readingQueue.countsByStatus).toEqual({ unread: 3, queued: 3, reading: 2, read: 1 });
    expect(report.readingQueue.ordered.map(entry => entry.anchorId)).toEqual(["a1", "a2", "a4", "a6", "a7", "a8", "a3", "a5"]);
    expect(report.readingQueue.ordered[0]).toEqual({
      anchorId: "a1", documentId: "doc1", page: 1, status: "valid", priority: "high", readingStatus: "reading", reviewRequired: false,
    });
    expect(report.readingQueue.ordered[3]).toMatchObject({ anchorId: "a6", documentId: "doc1", page: 3, status: "unresolved", priority: "high", readingStatus: "unread", reviewRequired: true });
    expect(report.readingQueue.reviewRequiredIds).toEqual(["a3", "a4", "a5", "a6", "a7", "a8", "a9"]);
    expect(report.status).toBe("review-required");
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);

    // Unauthorized excerpt text must not leak anywhere in the report or findings.
    const serialized = JSON.stringify(report);
    for (const secret of ["stress tensor is objective", "paragraph about convergence", "Low confidence OCR", "Duplicate phrase", "Missing scan text", "Moved paragraph after revision", "anything"]) {
      expect(serialized).not.toContain(secret);
    }
    expect(report.findings[0]).toBe("PDF evidence audit over 2 document(s), 5 page(s) and 9 anchor(s): status review-required; valid 4, moved 1, ambiguous 1, unresolved 1, out-of-bounds 1, missing-document 1; reviewRequired 7, digestMismatch 2, OCR anchors 2; excerpts returned 0, withheld 9.");
    expect(report.findings).toContain("Quote excerpt authorization: quoteExcerptsAllowed=false; all quoted excerpts are withheld. OCR confidence threshold 0.8.");
    expect(report.findings).toContain('Document "doc1" (revision rev1) page 2: rotation 90, displayed 792x612 (rotated from 612x792), scanned=true, ocr=performed (tesseract-local), blocks 2 (2 OCR).');
    expect(report.findings).toContain('Anchor "a2" on document "doc1" p.2: status valid reviewRequired=false, flags [ocr-text], pageReference p. 2 matched p.2:o1 source=ocr ocrEngine=tesseract-local ocrConfidence=0.92, links [claim:claim:convergence], reading queued/high.');
    expect(report.findings).toContain('Excerpt withheld for "a1": Quote excerpts are not authorized (quoteExcerptsAllowed=false); no quoted text is returned.');
    expect(report.findings).toContain('Proposed re-anchor for "a7": document "doc2", page 2 (p. 2), block "m1", bbox [60, 80, 300x20]; requires review and is not applied.');
    expect(report.findings).toContain('Ambiguous candidate for "a4": p.1:bdup1 [10, 10, 150x10] source=text-layer.');
    expect(report.findings).toContain('Issue for "a6": Anchor page 3 is a scanned image and local OCR is unavailable (ocr status unavailable); no OCR text exists to re-anchor the quote.');
    expect(report.findings).toContain("Link summary: 5 anchor(s) linked, 4 unlinked (a3, a5, a8, a9); counts method 2, equation 1, open-question 1, claim 1, other 1; targets [method:method:objective-stress=a1+a7, equation:eq:2=a1, claim:claim:convergence=a2, open-question:q:dup=a4, other:note:scan=a6].");
    expect(report.findings).toContain("Reading queue: unread 3, queued 3, reading 2, read 1; ordered unfinished ids [a1, a2, a4, a6, a7, a8, a3, a5]; review-required ids [a3, a4, a5, a6, a7, a8, a9].");
    expect(report.findings).toContain("Draft audit only: re-anchor proposals, OCR flags and reading-queue order require review; nothing was read, OCRed, written or applied (applied=false, requiresReview=true, executionAllowed=false).");
    expect(report.formula).toMatch(/Each document has pages with PDF width\/height/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied snapshots/);
    expect(report.exclusions.join(" ")).toMatch(/No PDF parsing, page rendering, text extraction/);
  });

  it("returns authorized excerpts with page references and OCR/text-layer distinction; handles unknown OCR confidence and clean status", () => {
    const options = baseOptions();
    options.quoteExcerptsAllowed = true;
    const report = evaluatePdfEvidence(options);
    expect(report.authorization.quoteExcerptsAllowed).toBe(true);
    expect(report.authorization.note).toContain("Quoted excerpts are returned with page references");
    const byId = Object.fromEntries(report.anchors.map(anchor => [anchor.id, anchor]));
    expect(byId.a1).toMatchObject({
      excerpt: "stress tensor is objective", excerptPageReference: "p. 1", excerptWithheldReason: null,
      matchedBlock: { source: "text-layer", ocrUsed: false },
    });
    expect(byId.a2).toMatchObject({
      excerpt: "paragraph about convergence", excerptPageReference: "p. 2", excerptWithheldReason: null,
      matchedBlock: { source: "ocr", ocrUsed: true, ocrEngine: "tesseract-local", ocrConfidence: 0.92 },
    });
    expect(byId.a3).toMatchObject({
      excerpt: "Low confidence OCR", excerptPageReference: "p. 2", excerptWithheldReason: null,
      flags: ["ocr-text", "ocr-low-confidence"], reviewRequired: true,
    });
    expect(byId.a7).toMatchObject({
      status: "moved", excerpt: "Moved paragraph after revision", excerptPageReference: "p. 2", excerptWithheldReason: null, reviewRequired: true,
    });
    expect(byId.a8).toMatchObject({
      status: "valid", excerpt: "Moved paragraph after revision", excerptPageReference: "p. 2", reviewRequired: true, digestMatches: false,
    });
    expect(byId.a4).toMatchObject({ excerpt: null, excerptWithheldReason: "Quote excerpt withheld because the anchor is ambiguous." });
    expect(byId.a6).toMatchObject({ excerpt: null, excerptWithheldReason: "Quote excerpt withheld because the anchor is unresolved." });
    expect(byId.a5).toMatchObject({ excerpt: null, excerptWithheldReason: "Quote excerpt withheld because the anchor status is out-of-bounds." });
    expect(byId.a9).toMatchObject({ excerpt: null, excerptWithheldReason: "Quote excerpt withheld because the anchor status is missing-document." });
    expect(report.summary).toMatchObject({ excerptsReturned: 5, excerptsWithheld: 4 });
    expect(report.findings).toContain('Excerpt p. 1 [text-layer]: "stress tensor is objective"');
    expect(report.findings).toContain('Excerpt p. 2 [ocr:tesseract-local]: "paragraph about convergence"');
    expect(report.findings).toContain('Excerpt p. 2 [text-layer]: "Moved paragraph after revision"');
    expect(JSON.stringify(report)).toContain("paragraph about convergence");

    // Unknown OCR confidence on a scanned page whose OCR metadata reports no confidence.
    const unknown = evaluatePdfEvidence({
      documents: [{
        id: "scan", digest: digestD1,
        pages: [{
          number: 1, width: 600, height: 800, scanned: true,
          ocr: { status: "performed", engine: "local-ocr" },
          blocks: [{ id: "u1", text: "Unclear scanned words", bbox: { x: 20, y: 20, width: 200, height: 20 } }],
        }],
      }],
      anchors: [{
        id: "u-anchor", documentId: "scan", digest: digestD1, page: 1,
        bbox: { x: 25, y: 25, width: 50, height: 10 }, quote: "Unclear scanned words",
      }],
    });
    expect(unknown.anchors[0]).toMatchObject({
      status: "valid", reviewRequired: true, flags: ["ocr-text", "ocr-confidence-unknown"], excerpt: null,
      matchedBlock: {
        page: 1, blockId: "u1", source: "ocr", ocrUsed: true, ocrEngine: "local-ocr",
        ocrConfidence: null, ocrConfidenceBelowThreshold: null,
      },
      issues: ['Matched text on page 1 block "u1" is OCR text without a reported confidence; review required.'],
    });
    expect(unknown.summary).toMatchObject({
      anchorCount: 1, valid: 1, reviewRequiredCount: 1, ocrAnchorCount: 1, scannedPageCount: 1, ocrPerformedPageCount: 1,
    });

    // Clean valid anchor with quoteExcerptsAllowed false except no review needed -> top status ok.
    const clean = evaluatePdfEvidence({
      documents: [{
        id: "clean", digest: digestD2,
        pages: [{ number: 1, width: 100, height: 100, blocks: [{ id: "b", text: "quote text", bbox: { x: 0, y: 0, width: 100, height: 20 } }] }],
      }],
      anchors: [{ id: "a", documentId: "clean", digest: digestD2, page: 1, bbox: { x: 5, y: 5, width: 20, height: 10 }, quote: "quote text" }],
    });
    expect(clean.status).toBe("ok");
    expect(clean.anchors[0]).toMatchObject({ status: "valid", reviewRequired: false, documentDigest: digestD2, documentRevision: null });
    expect(clean.readingQueue.ordered.map(entry => entry.anchorId)).toEqual(["a"]);
    expect(clean.summary).toMatchObject({ reviewRequiredCount: 0, excerptsReturned: 0, excerptsWithheld: 1 });
    expect(clean.findings[0]).toContain("status ok;");
  });

  it("validates arguments, document/page/block geometry, OCR rules, anchors/links/reading and exposes the read-class tool", async () => {
    const validDoc = baseOptions().documents[0];
    const validAnchor = baseOptions().anchors[0];
    const valid = (): PdfEvidenceOptions => baseOptions();
    const withDoc = (doc: unknown): (() => unknown) => () => evaluatePdfEvidence({ ...valid(), documents: [doc as never] });
    const withPage = (page: unknown): (() => unknown) => () => evaluatePdfEvidence({ ...valid(), documents: [{ ...validDoc, pages: [page as never] }] });
    const withBlock = (block: unknown, page?: unknown): (() => unknown) => () => evaluatePdfEvidence({
      ...valid(),
      documents: [{ ...validDoc, pages: [{ ...validDoc.pages[0], blocks: [block as never] }, ...(page ? [page as never] : [])] }],
    });
    const withAnchor = (anchor: unknown): (() => unknown) => () => evaluatePdfEvidence({ ...valid(), anchors: [anchor as never] });

    expect(() => evaluatePdfEvidence(null as never)).toThrow(/must be an object/);
    expect(() => evaluatePdfEvidence({ ...valid(), quoteExcerptsAllowed: "yes" as never })).toThrow(/quoteExcerptsAllowed must be a boolean/);
    expect(() => evaluatePdfEvidence({ ...valid(), ocrConfidenceThreshold: -0.1 })).toThrow(/between 0 and 1/);
    expect(() => evaluatePdfEvidence({ ...valid(), ocrConfidenceThreshold: 1.1 })).toThrow(/between 0 and 1/);
    expect(() => evaluatePdfEvidence({ ...valid(), ocrConfidenceThreshold: Number.NaN })).toThrow(/finite number/);
    expect(() => evaluatePdfEvidence({ ...valid(), documents: [] })).toThrow(/documents must be an array/);
    expect(() => evaluatePdfEvidence({ ...valid(), documents: Array(201).fill({}) as never })).toThrow(/documents must be an array/);
    expect(() => evaluatePdfEvidence({ ...valid(), documents: [null as never] })).toThrow(/documents\[0\] must be an object/);
    expect(withDoc({ ...validDoc, id: "" })).toThrow(/documents\[0\]\.id/);
    expect(() => evaluatePdfEvidence({ ...valid(), documents: [validDoc, validDoc] })).toThrow(/Duplicate document id/);
    expect(withDoc({ ...validDoc, digest: "short" })).toThrow(/64-character hexadecimal digest/);
    expect(withDoc({ ...validDoc, revision: "" })).toThrow(/documents\[0\]\.revision/);
    expect(withDoc({ ...validDoc, pages: [] })).toThrow(/pages must be an array/);
    expect(withDoc({ ...validDoc, pages: Array(5001).fill({}) })).toThrow(/pages must be an array/);
    expect(withDoc({ ...validDoc, pages: [null] })).toThrow(/pages\[0\] must be an object/);
    expect(withPage({ ...validDoc.pages[0], number: 0 })).toThrow(/number must be a positive integer/);
    expect(withPage({ ...validDoc.pages[0], number: 1.5 })).toThrow(/number must be a positive integer/);
    expect(() => evaluatePdfEvidence({ ...valid(), documents: [{ ...validDoc, pages: [validDoc.pages[0], validDoc.pages[0]] }] })).toThrow(/Duplicate page number/);
    expect(withPage({ ...validDoc.pages[0], width: 0 })).toThrow(/width must be positive/);
    expect(withPage({ ...validDoc.pages[0], height: Number.POSITIVE_INFINITY })).toThrow(/finite number/);
    expect(withPage({ ...validDoc.pages[0], rotation: 45 as never })).toThrow(/rotation must be 0, 90, 180 or 270/);
    expect(withPage({ ...validDoc.pages[0], scanned: "yes" as never })).toThrow(/scanned must be a boolean/);
    expect(withPage({ ...validDoc.pages[0], ocr: null as never })).toThrow(/ocr must be an object/);
    expect(withPage({ ...validDoc.pages[0], ocr: { status: "bad" as never } })).toThrow(/ocr\.status must be performed, not-performed or unavailable/);
    expect(withPage({ ...validDoc.pages[0], ocr: { status: "performed" as never } })).toThrow(/ocr\.engine must be a non-empty string/);
    expect(withPage({ ...validDoc.pages[0], ocr: { status: "performed", engine: "" } })).toThrow(/ocr\.engine/);
    expect(withPage({ ...validDoc.pages[0], ocr: { status: "performed", engine: "e", confidence: 2 } })).toThrow(/ocr\.confidence must be between 0 and 1/);
    expect(withPage({ ...validDoc.pages[0], blocks: "x" as never })).toThrow(/blocks must be an array/);
    expect(withPage({ ...validDoc.pages[0], blocks: Array(5001).fill({}) })).toThrow(/blocks is limited to 5000/);
    expect(withBlock(null)).toThrow(/blocks\[0\] must be an object/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], text: "" })).toThrow(/blocks\[0\]\.text/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], bbox: null })).toThrow(/blocks\[0\]\.bbox must be an object/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], bbox: { x: Number.NaN, y: 0, width: 1, height: 1 } })).toThrow(/bbox\.x must be a finite number/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], bbox: { x: 0, y: 0, width: 0, height: 1 } })).toThrow(/bbox\.width must be positive/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], bbox: { x: -1, y: 0, width: 1, height: 1 } })).toThrow(/must be non-negative/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], bbox: { x: 600, y: 0, width: 50, height: 10 } })).toThrow(/lies outside the displayed page bounds 612x792 \(rotation 0\)/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], source: "bad" as never })).toThrow(/source must be text-layer or ocr/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], source: "ocr" as never })).toThrow(/OCR text requires page ocr\.status "performed"/);
    expect(withPage({ ...validDoc.pages[0], scanned: true })).toThrow(/scanned=true page with text blocks requires ocr\.status "performed"/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], ocrConfidence: 1.5 })).toThrow(/ocrConfidence must be between 0 and 1/);
    expect(withBlock({ ...validDoc.pages[0].blocks![0], id: "" })).toThrow(/blocks\[0\]\.id/);
    expect(() => evaluatePdfEvidence({
      ...valid(),
      documents: [{ ...validDoc, pages: [{ ...validDoc.pages[0], blocks: [validDoc.pages[0].blocks![0], validDoc.pages[0].blocks![0]] }] }],
    })).toThrow(/Duplicate block id/);
    // Rotated page accepts a block beyond the unrotated width but inside swapped display bounds.
    expect(() => evaluatePdfEvidence({
      ...valid(),
      documents: [{
        ...validDoc,
        pages: [{ number: 1, width: 612, height: 792, rotation: 90, blocks: [{ id: "r", text: "rotated", bbox: { x: 640, y: 20, width: 100, height: 10 } }] }],
      }],
    })).not.toThrow();
    expect(() => evaluatePdfEvidence({
      ...valid(),
      documents: [{
        ...validDoc,
        pages: [{ number: 1, width: 612, height: 792, rotation: 90, blocks: [{ id: "r", text: "rotated", bbox: { x: 700, y: 20, width: 100, height: 10 } }] }],
      }],
    })).toThrow(/lies outside the displayed page bounds 792x612 \(rotation 90\)/);

    expect(() => evaluatePdfEvidence({ ...valid(), anchors: [] })).toThrow(/anchors must be an array/);
    expect(() => evaluatePdfEvidence({ ...valid(), anchors: Array(2001).fill({}) as never })).toThrow(/anchors must be an array/);
    expect(withAnchor(null)).toThrow(/anchors\[0\] must be an object/);
    expect(withAnchor({ ...validAnchor, id: "" })).toThrow(/anchors\[0\]\.id/);
    expect(() => evaluatePdfEvidence({ ...valid(), anchors: [validAnchor, validAnchor] })).toThrow(/Duplicate anchor id/);
    expect(withAnchor({ ...validAnchor, documentId: "" })).toThrow(/anchors\[0\]\.documentId/);
    expect(withAnchor({ ...validAnchor, digest: "xyz" })).toThrow(/64-character hexadecimal digest/);
    expect(withAnchor({ ...validAnchor, page: 0 })).toThrow(/page must be a positive integer/);
    expect(withAnchor({ ...validAnchor, bbox: null })).toThrow(/anchors\[0\]\.bbox must be an object/);
    expect(withAnchor({ ...validAnchor, bbox: { x: 0, y: 0, width: 0, height: 1 } })).toThrow(/bbox\.width must be positive/);
    expect(withAnchor({ ...validAnchor, bbox: { x: Number.NaN, y: 0, width: 1, height: 1 } })).toThrow(/bbox\.x must be a finite number/);
    expect(withAnchor({ ...validAnchor, quote: "" })).toThrow(/anchors\[0\]\.quote/);
    expect(withAnchor({ ...validAnchor, links: "x" })).toThrow(/links must be an array/);
    expect(withAnchor({ ...validAnchor, links: Array(101).fill({}) })).toThrow(/links must be an array/);
    expect(withAnchor({ ...validAnchor, links: [null] })).toThrow(/links\[0\] must be an object/);
    expect(withAnchor({ ...validAnchor, links: [{ kind: "bad", target: "t" }] })).toThrow(/links\[0\]\.kind must be one of/);
    expect(withAnchor({ ...validAnchor, links: [{ kind: "method", target: "" }] })).toThrow(/links\[0\]\.target/);
    expect(withAnchor({ ...validAnchor, links: [{ kind: "method", target: "t", label: "" }] })).toThrow(/links\[0\]\.label/);
    expect(withAnchor({ ...validAnchor, reading: null })).toThrow(/anchors\[0\]\.reading must be an object/);
    expect(withAnchor({ ...validAnchor, reading: { status: "bad" } })).toThrow(/reading\.status must be unread, queued, reading or read/);
    expect(withAnchor({ ...validAnchor, reading: { priority: "bad" } })).toThrow(/reading\.priority must be low, normal or high/);

    const tool = pdfEvidenceTool();
    expect(tool.name).toBe("app__run_pdf_evidence_audit");
    expect(tool.description).toMatch(/Never opens\/parses PDFs, runs OCR, writes or applies changes/);
    const output = await tool.invoke({
      documents: [{
        id: "clean", digest: digestD2,
        pages: [{ number: 1, width: 100, height: 100, blocks: [{ id: "b", text: "quote text", bbox: { x: 0, y: 0, width: 100, height: 20 } }] }],
      }],
      anchors: [{ id: "a", documentId: "clean", digest: digestD2, page: 1, bbox: { x: 5, y: 5, width: 20, height: 10 }, quote: "quote text" }],
    } as unknown as Record<string, unknown>) as { status: string; summary: { valid: number } };
    expect(output.status).toBe("ok");
    expect(output.summary.valid).toBe(1);
  });
});
