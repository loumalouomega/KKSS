/**
 * PDF evidence anchoring and reading-queue audit over explicit document page
 * snapshots (pure, Electron-free; no PDF parsing, OCR execution or network).
 *
 * Anchors highlights to document digest, page, bounding box and quoted text;
 * links them to methods, equations or open questions; re-anchors unique quote
 * matches when a revised PDF moves a paragraph and flags ambiguous/unresolved
 * anchors for review; handles rotated-page display bounds; distinguishes
 * native text-layer vs optional local-OCR text; withholds quoted excerpts
 * unless quoteExcerptsAllowed is explicitly true; and orders a reading queue.
 * Nothing is read, OCRed, written or executed.
 */
import type { AppTool } from "../chat/appTools";

export type PdfLinkKind = "method" | "equation" | "open-question" | "claim" | "other";
export type PdfReadingStatus = "unread" | "queued" | "reading" | "read";
export type PdfReadingPriority = "low" | "normal" | "high";
export type PdfTextSource = "text-layer" | "ocr";
export interface PdfBBox { x: number; y: number; width: number; height: number; }
export interface PdfBlockInput {
  id?: string;
  text: string;
  bbox: PdfBBox;
  source?: PdfTextSource;
  ocrConfidence?: number;
}
export interface PdfOcrInput { status: "performed" | "not-performed" | "unavailable"; engine?: string; confidence?: number; }
export interface PdfPageInput {
  number: number;
  width: number;
  height: number;
  rotation?: 0 | 90 | 180 | 270;
  scanned?: boolean;
  ocr?: PdfOcrInput;
  blocks?: PdfBlockInput[];
}
export interface PdfDocumentInput { id: string; digest: string; revision?: string; pages: PdfPageInput[]; }
export interface PdfLinkInput { kind: PdfLinkKind; target: string; label?: string; }
export interface PdfAnchorInput {
  id: string;
  documentId: string;
  digest: string;
  page: number;
  bbox: PdfBBox;
  quote: string;
  links?: PdfLinkInput[];
  reading?: { status?: PdfReadingStatus; priority?: PdfReadingPriority };
}
export interface PdfEvidenceOptions {
  documents: PdfDocumentInput[];
  anchors: PdfAnchorInput[];
  quoteExcerptsAllowed?: boolean;
  ocrConfidenceThreshold?: number;
}

const LINK_KINDS: PdfLinkKind[] = ["method", "equation", "open-question", "claim", "other"];
const READING_STATUSES: PdfReadingStatus[] = ["unread", "queued", "reading", "read"];
const READING_PRIORITIES: PdfReadingPriority[] = ["low", "normal", "high"];
const ROTATIONS = [0, 90, 180, 270];
const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const finiteNumber = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} must be a finite number.`);
  return value;
};
const positiveNumber = (value: unknown, path: string): number => {
  const number = finiteNumber(value, path);
  if (number <= 0) throw new Error(`${path} must be positive.`);
  return number;
};
const unitInterval = (value: unknown, path: string): number => {
  const number = finiteNumber(value, path);
  if (number < 0 || number > 1) throw new Error(`${path} must be between 0 and 1.`);
  return number;
};
const hexDigest = (value: unknown, path: string): string => {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/i.test(value)) throw new Error(`${path} must be a 64-character hexadecimal digest.`);
  return value.toLowerCase();
};
function parseBbox(value: unknown, path: string, requireNonNegativeMin = false): PdfBBox {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  const x = finiteNumber(value.x, `${path}.x`);
  const y = finiteNumber(value.y, `${path}.y`);
  const width = positiveNumber(value.width, `${path}.width`);
  const height = positiveNumber(value.height, `${path}.height`);
  if (requireNonNegativeMin && (x < 0 || y < 0)) throw new Error(`${path}.x and ${path}.y must be non-negative.`);
  return { x, y, width, height };
}
function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
function overlapArea(a: PdfBBox, b: PdfBBox): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}
function withinBounds(bbox: PdfBBox, width: number, height: number): boolean {
  const eps = 1e-6;
  return bbox.x >= -eps && bbox.y >= -eps
    && bbox.x + bbox.width <= width + eps && bbox.y + bbox.height <= height + eps;
}

interface InternalPage {
  number: number;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  displayWidth: number;
  displayHeight: number;
  scanned: boolean;
  ocr: { status: "performed" | "not-performed" | "unavailable"; engine: string | null; confidence: number | null } | null;
  blocks: Array<{
    blockId: string; index: number; text: string; normalizedText: string; bbox: PdfBBox;
    source: PdfTextSource; ocrConfidence: number | null;
  }>;
}
interface InternalDocument {
  id: string;
  digest: string;
  revision: string | null;
  pages: InternalPage[];
  pageByNumber: Map<number, InternalPage>;
}
interface InternalAnchor {
  id: string;
  documentId: string;
  digest: string;
  page: number;
  bbox: PdfBBox;
  quote: string;
  normalizedQuote: string;
  links: Array<{ kind: PdfLinkKind; target: string; label: string | null }>;
  reading: { status: PdfReadingStatus; priority: PdfReadingPriority };
  index: number;
}

export interface PdfAnchorReport {
  id: string;
  documentId: string;
  page: number;
  bbox: PdfBBox;
  digest: string;
  documentDigest: string | null;
  digestMatches: boolean;
  documentRevision: string | null;
  status: "valid" | "moved" | "ambiguous" | "unresolved" | "out-of-bounds" | "missing-document";
  reviewRequired: boolean;
  flags: string[];
  matchedBlock: {
    page: number; blockId: string; bbox: PdfBBox; source: PdfTextSource; ocrUsed: boolean;
    ocrEngine: string | null; ocrConfidence: number | null; ocrConfidenceBelowThreshold: boolean | null;
  } | null;
  candidates: Array<{ page: number; blockId: string; bbox: PdfBBox; source: PdfTextSource; ocrUsed: boolean }>;
  locationChanged: boolean | null;
  pageReference: string;
  excerpt: string | null;
  excerptWithheldReason: string | null;
  excerptPageReference: string | null;
  proposedReanchor: { documentId: string; page: number; bbox: PdfBBox; blockId: string; pageReference: string } | null;
  links: Array<{ kind: PdfLinkKind; target: string; label: string | null }>;
  reading: { status: PdfReadingStatus; priority: PdfReadingPriority };
  issues: string[];
}
export interface PdfEvidenceReport {
  version: 1;
  authorization: { quoteExcerptsAllowed: boolean; ocrConfidenceThreshold: number; note: string };
  documents: Array<{
    id: string; digest: string; revision: string | null;
    pages: Array<{
      number: number; width: number; height: number; rotation: number;
      displayWidth: number; displayHeight: number; rotated: boolean;
      scanned: boolean; ocrStatus: "performed" | "not-performed" | "unavailable" | null;
      ocrEngine: string | null; blockCount: number; ocrBlockCount: number;
    }>;
  }>;
  anchors: PdfAnchorReport[];
  summary: {
    documentCount: number; pageCount: number; anchorCount: number;
    valid: number; moved: number; ambiguous: number; unresolved: number; outOfBounds: number; missingDocument: number;
    reviewRequiredCount: number; digestMismatchCount: number; ocrAnchorCount: number;
    excerptsReturned: number; excerptsWithheld: number;
    scannedPageCount: number; ocrPerformedPageCount: number;
  };
  linkSummary: {
    anchorsWithLinks: number; anchorsWithoutLinks: number; unlinkedAnchorIds: string[];
    counts: Record<PdfLinkKind, number>;
    targets: Array<{ kind: PdfLinkKind; target: string; anchorIds: string[] }>;
  };
  readingQueue: {
    countsByStatus: Record<PdfReadingStatus, number>;
    reviewRequiredIds: string[];
    ordered: Array<{ anchorId: string; documentId: string; page: number; status: PdfAnchorReport["status"]; priority: PdfReadingPriority; readingStatus: PdfReadingStatus; reviewRequired: boolean }>;
  };
  status: "ok" | "review-required";
  requiresReview: true;
  applied: false;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluatePdfEvidence(options: PdfEvidenceOptions): PdfEvidenceReport {
  if (!isObject(options)) throw new Error("PDF evidence arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  const quoteExcerptsAllowed = opts.quoteExcerptsAllowed === undefined ? false : opts.quoteExcerptsAllowed;
  if (typeof quoteExcerptsAllowed !== "boolean") throw new Error("quoteExcerptsAllowed must be a boolean.");
  const ocrConfidenceThreshold = opts.ocrConfidenceThreshold === undefined ? 0.8 : unitInterval(opts.ocrConfidenceThreshold, "ocrConfidenceThreshold");

  if (!Array.isArray(opts.documents) || opts.documents.length < 1 || opts.documents.length > 200) throw new Error("documents must be an array of 1 to 200 entries.");
  const documents: InternalDocument[] = [];
  const documentById = new Map<string, InternalDocument>();
  for (let docIndex = 0; docIndex < opts.documents.length; docIndex++) {
    const rawDoc = opts.documents[docIndex];
    const docPath = `documents[${docIndex}]`;
    if (!isObject(rawDoc)) throw new Error(`${docPath} must be an object.`);
    const id = nonEmpty(rawDoc.id, `${docPath}.id`, 200);
    if (documentById.has(id)) throw new Error(`Duplicate document id "${id}".`);
    const digest = hexDigest(rawDoc.digest, `${docPath}.digest`);
    const revision = optionalString(rawDoc.revision, `${docPath}.revision`, 200);
    if (!Array.isArray(rawDoc.pages) || rawDoc.pages.length < 1 || rawDoc.pages.length > 5000) throw new Error(`${docPath}.pages must be an array of 1 to 5000 pages.`);
    const pages: InternalPage[] = [];
    const pageByNumber = new Map<number, InternalPage>();
    for (let pageIndex = 0; pageIndex < rawDoc.pages.length; pageIndex++) {
      const rawPage = rawDoc.pages[pageIndex];
      const pagePath = `${docPath}.pages[${pageIndex}]`;
      if (!isObject(rawPage)) throw new Error(`${pagePath} must be an object.`);
      const number = rawPage.number;
      if (typeof number !== "number" || !Number.isInteger(number) || number < 1) throw new Error(`${pagePath}.number must be a positive integer.`);
      if (pageByNumber.has(number)) throw new Error(`Duplicate page number ${number} in document "${id}".`);
      const width = positiveNumber(rawPage.width, `${pagePath}.width`);
      const height = positiveNumber(rawPage.height, `${pagePath}.height`);
      let rotation: 0 | 90 | 180 | 270 = 0;
      if (rawPage.rotation !== undefined) {
        if (typeof rawPage.rotation !== "number" || !ROTATIONS.includes(rawPage.rotation)) throw new Error(`${pagePath}.rotation must be 0, 90, 180 or 270.`);
        rotation = rawPage.rotation as 0 | 90 | 180 | 270;
      }
      const displayWidth = rotation === 90 || rotation === 270 ? height : width;
      const displayHeight = rotation === 90 || rotation === 270 ? width : height;
      const scanned = rawPage.scanned === undefined ? false : rawPage.scanned;
      if (typeof scanned !== "boolean") throw new Error(`${pagePath}.scanned must be a boolean.`);
      let ocr: InternalPage["ocr"] = null;
      if (rawPage.ocr !== undefined) {
        if (!isObject(rawPage.ocr)) throw new Error(`${pagePath}.ocr must be an object.`);
        if (!["performed", "not-performed", "unavailable"].includes(rawPage.ocr.status as string)) throw new Error(`${pagePath}.ocr.status must be performed, not-performed or unavailable.`);
        const engine = optionalString(rawPage.ocr.engine, `${pagePath}.ocr.engine`, 200);
        if (rawPage.ocr.status === "performed" && engine === null) throw new Error(`${pagePath}.ocr.engine must be a non-empty string when ocr.status is performed.`);
        const confidence = rawPage.ocr.confidence === undefined ? null : unitInterval(rawPage.ocr.confidence, `${pagePath}.ocr.confidence`);
        ocr = { status: rawPage.ocr.status as "performed" | "not-performed" | "unavailable", engine, confidence };
      }
      if (!Array.isArray(rawPage.blocks)) throw new Error(`${pagePath}.blocks must be an array (possibly empty).`);
      if (rawPage.blocks.length > 5000) throw new Error(`${pagePath}.blocks is limited to 5000 entries.`);
      if (scanned && (ocr === null || ocr.status !== "performed") && rawPage.blocks.length > 0) {
        throw new Error(`${pagePath}: scanned=true page with text blocks requires ocr.status "performed" for local OCR; no text layer exists on a scan.`);
      }
      const blocks: InternalPage["blocks"] = [];
      const seenBlockIds = new Set<string>();
      for (let blockIndex = 0; blockIndex < rawPage.blocks.length; blockIndex++) {
        const rawBlock = rawPage.blocks[blockIndex];
        const blockPath = `${pagePath}.blocks[${blockIndex}]`;
        if (!isObject(rawBlock)) throw new Error(`${blockPath} must be an object.`);
        const text = nonEmpty(rawBlock.text, `${blockPath}.text`, 50000);
        const bbox = parseBbox(rawBlock.bbox, `${blockPath}.bbox`, true);
        if (!withinBounds(bbox, displayWidth, displayHeight)) {
          throw new Error(`${blockPath}.bbox lies outside the displayed page bounds ${displayWidth}x${displayHeight} (rotation ${rotation}).`);
        }
        let source: PdfTextSource;
        if (rawBlock.source === undefined) source = scanned ? "ocr" : "text-layer";
        else if (rawBlock.source === "text-layer" || rawBlock.source === "ocr") source = rawBlock.source;
        else throw new Error(`${blockPath}.source must be text-layer or ocr.`);
        if (source === "ocr" && (ocr === null || ocr.status !== "performed")) {
          throw new Error(`${blockPath}: OCR text requires page ocr.status "performed" (local OCR); no OCR text is fabricated.`);
        }
        const ocrConfidence = rawBlock.ocrConfidence === undefined ? null : unitInterval(rawBlock.ocrConfidence, `${blockPath}.ocrConfidence`);
        const blockId = rawBlock.id === undefined ? `block-${blockIndex}` : nonEmpty(rawBlock.id, `${blockPath}.id`, 200);
        if (seenBlockIds.has(blockId)) throw new Error(`Duplicate block id "${blockId}" on page ${number} of document "${id}".`);
        seenBlockIds.add(blockId);
        blocks.push({
          blockId, index: blockIndex, text, normalizedText: normalizeText(text), bbox, source, ocrConfidence,
        });
      }
      const page: InternalPage = {
        number, width, height, rotation, displayWidth, displayHeight, scanned, ocr, blocks,
      };
      pages.push(page);
      pageByNumber.set(number, page);
    }
    const doc: InternalDocument = { id, digest, revision, pages, pageByNumber };
    documents.push(doc);
    documentById.set(id, doc);
  }

  if (!Array.isArray(opts.anchors) || opts.anchors.length < 1 || opts.anchors.length > 2000) throw new Error("anchors must be an array of 1 to 2000 entries.");
  const anchors: InternalAnchor[] = [];
  const anchorIds = new Set<string>();
  for (let index = 0; index < opts.anchors.length; index++) {
    const raw = opts.anchors[index];
    const path = `anchors[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (anchorIds.has(id)) throw new Error(`Duplicate anchor id "${id}".`);
    anchorIds.add(id);
    const documentId = nonEmpty(raw.documentId, `${path}.documentId`, 200);
    const digest = hexDigest(raw.digest, `${path}.digest`);
    const page = raw.page;
    if (typeof page !== "number" || !Number.isInteger(page) || page < 1) throw new Error(`${path}.page must be a positive integer.`);
    const bbox = parseBbox(raw.bbox, `${path}.bbox`, false);
    const quote = nonEmpty(raw.quote, `${path}.quote`, 20000);
    let links: Array<{ kind: PdfLinkKind; target: string; label: string | null }> = [];
    if (raw.links !== undefined) {
      if (!Array.isArray(raw.links) || raw.links.length > 100) throw new Error(`${path}.links must be an array of up to 100 entries.`);
      links = raw.links.map((rawLink, linkIndex) => {
        const linkPath = `${path}.links[${linkIndex}]`;
        if (!isObject(rawLink)) throw new Error(`${linkPath} must be an object.`);
        if (!LINK_KINDS.includes(rawLink.kind as PdfLinkKind)) throw new Error(`${linkPath}.kind must be one of method, equation, open-question, claim, other.`);
        return {
          kind: rawLink.kind as PdfLinkKind,
          target: nonEmpty(rawLink.target, `${linkPath}.target`, 500),
          label: optionalString(rawLink.label, `${linkPath}.label`, 500),
        };
      });
    }
    let reading: { status: PdfReadingStatus; priority: PdfReadingPriority } = { status: "unread", priority: "normal" };
    if (raw.reading !== undefined) {
      if (!isObject(raw.reading)) throw new Error(`${path}.reading must be an object.`);
      const status = raw.reading.status === undefined ? "unread" : raw.reading.status;
      const priority = raw.reading.priority === undefined ? "normal" : raw.reading.priority;
      if (!READING_STATUSES.includes(status as PdfReadingStatus)) throw new Error(`${path}.reading.status must be unread, queued, reading or read.`);
      if (!READING_PRIORITIES.includes(priority as PdfReadingPriority)) throw new Error(`${path}.reading.priority must be low, normal or high.`);
      reading = { status: status as PdfReadingStatus, priority: priority as PdfReadingPriority };
    }
    anchors.push({
      id, documentId, digest, page, bbox, quote, normalizedQuote: normalizeText(quote), links, reading, index,
    });
  }

  const linkTargetMap = new Map<string, { kind: PdfLinkKind; target: string; anchorIds: string[] }>();
  const linkCounts: Record<PdfLinkKind, number> = { method: 0, equation: 0, "open-question": 0, claim: 0, other: 0 };
  const anchorsWithLinks: string[] = [];
  const unlinkedAnchorIds: string[] = [];
  const readingCounts: Record<PdfReadingStatus, number> = { unread: 0, queued: 0, reading: 0, read: 0 };

  const anchorReports: PdfAnchorReport[] = [];
  for (const anchor of anchors) {
    const document = documentById.get(anchor.documentId) ?? null;
    const flags: string[] = [];
    const issues: string[] = [];
    let status: PdfAnchorReport["status"];
    let digestMatches = false;
    let matchedBlock: PdfAnchorReport["matchedBlock"] = null;
    let candidates: PdfAnchorReport["candidates"] = [];
    let locationChanged: boolean | null = null;
    let excerpt: string | null = null;
    let excerptWithheldReason: string | null = null;
    let excerptPageReference: string | null = null;
    let proposedReanchor: PdfAnchorReport["proposedReanchor"] = null;
    let reviewRequired = false;
    let pageReference = `p. ${anchor.page}`;

    if (document === null) {
      status = "missing-document";
      reviewRequired = true;
      issues.push(`Document "${anchor.documentId}" is not present in the supplied document set.`);
      flags.push("missing-document");
    } else {
      digestMatches = document.digest === anchor.digest;
      if (!digestMatches) {
        flags.push("digest-changed");
        issues.push(`Document digest changed from anchor-pinned ${anchor.digest} to current ${document.digest}; anchor requires review.`);
      }
      const anchorPage = document.pageByNumber.get(anchor.page) ?? null;
      const bboxWithin = anchorPage === null ? null : withinBounds(anchor.bbox, anchorPage.displayWidth, anchorPage.displayHeight);
      const allMatches: Array<{ page: InternalPage; block: InternalPage["blocks"][number] }> = [];
      for (const page of document.pages) {
        for (const block of page.blocks) {
          if (block.normalizedText.includes(anchor.normalizedQuote)) allMatches.push({ page, block });
        }
      }
      let chosen: { page: InternalPage; block: InternalPage["blocks"][number] } | null = null;
      if (allMatches.length === 1) chosen = allMatches[0];
      else if (allMatches.length > 1) {
        if (anchorPage !== null) {
          const overlapping = allMatches.filter(match => match.page.number === anchorPage.number && overlapArea(anchor.bbox, match.block.bbox) > 0);
          if (overlapping.length === 1) chosen = overlapping[0];
        }
        if (chosen === null) {
          candidates = allMatches.map(match => ({
            page: match.page.number, blockId: match.block.blockId, bbox: match.block.bbox,
            source: match.block.source, ocrUsed: match.block.source === "ocr",
          }));
        }
      }
      if (chosen !== null) {
        const block = chosen.block;
        const page = chosen.page;
        const ocrUsed = block.source === "ocr";
        const engine = page.ocr?.status === "performed" ? page.ocr.engine : null;
        const ocrConfidence = ocrUsed ? (block.ocrConfidence ?? (page.ocr?.status === "performed" ? page.ocr.confidence : null)) : null;
        const ocrConfidenceBelowThreshold = ocrUsed ? (ocrConfidence === null ? null : ocrConfidence < ocrConfidenceThreshold) : null;
        const overlap = anchorPage !== null && page.number === anchorPage.number ? overlapArea(anchor.bbox, block.bbox) : 0;
        const changed = page.number !== anchor.page || overlap <= 0;
        if (anchorPage !== null && bboxWithin === false) {
          status = "out-of-bounds";
          locationChanged = null;
          reviewRequired = true;
          flags.push("out-of-bounds");
          issues.push(`Anchor bounding box [${anchor.bbox.x}, ${anchor.bbox.y}, ${anchor.bbox.width}x${anchor.bbox.height}] lies outside displayed page ${anchorPage.number} bounds ${anchorPage.displayWidth}x${anchorPage.displayHeight} (rotation ${anchorPage.rotation}).`);
        } else {
          locationChanged = changed;
          status = changed ? "moved" : "valid";
          if (changed) {
            reviewRequired = true;
            flags.push("moved");
            issues.push(`Quote anchor moved from page ${anchor.page} to page ${page.number} block "${block.blockId}" [${block.bbox.x}, ${block.bbox.y}, ${block.bbox.width}x${block.bbox.height}]; re-anchor proposal requires review.`);
            proposedReanchor = {
              documentId: document.id, page: page.number, bbox: block.bbox, blockId: block.blockId, pageReference: `p. ${page.number}`,
            };
          }
        }
        if (status !== "out-of-bounds") {
          matchedBlock = {
            page: page.number, blockId: block.blockId, bbox: block.bbox, source: block.source, ocrUsed,
            ocrEngine: engine, ocrConfidence, ocrConfidenceBelowThreshold,
          };
          pageReference = `p. ${page.number}`;
        } else {
          matchedBlock = {
            page: page.number, blockId: block.blockId, bbox: block.bbox, source: block.source, ocrUsed,
            ocrEngine: engine, ocrConfidence, ocrConfidenceBelowThreshold,
          };
        }
        if (ocrUsed) {
          flags.push("ocr-text");
          if (ocrConfidence === null) {
            flags.push("ocr-confidence-unknown");
            reviewRequired = true;
            issues.push(`Matched text on page ${page.number} block "${block.blockId}" is OCR text without a reported confidence; review required.`);
          } else if (ocrConfidence < ocrConfidenceThreshold) {
            flags.push("ocr-low-confidence");
            reviewRequired = true;
            issues.push(`Matched text on page ${page.number} block "${block.blockId}" is OCR text with confidence ${ocrConfidence} below threshold ${ocrConfidenceThreshold}; review required.`);
          }
        }
        if (!digestMatches) reviewRequired = true;
        if (status === "valid" || status === "moved") {
          if (quoteExcerptsAllowed) {
            excerpt = anchor.quote;
            excerptPageReference = `p. ${page.number}`;
          } else {
            excerptWithheldReason = "Quote excerpts are not authorized (quoteExcerptsAllowed=false); no quoted text is returned.";
          }
        }
      } else if (candidates.length > 0) {
        status = "ambiguous";
        reviewRequired = true;
        flags.push("ambiguous");
        issues.push(`Quote matches ${candidates.length} blocks across the document (${candidates.map(candidate => `p.${candidate.page}:${candidate.blockId}`).join(", ")}); cannot auto-select a unique anchor.`);
        excerptWithheldReason = "Quote excerpt withheld because the anchor is ambiguous.";
      } else {
        status = "unresolved";
        reviewRequired = true;
        flags.push("unresolved");
        if (anchorPage !== null && anchorPage.scanned && (anchorPage.ocr === null || anchorPage.ocr.status !== "performed")) {
          const ocrStatus = anchorPage.ocr?.status ?? "not-performed";
          flags.push("ocr-unavailable");
          const reason = ocrStatus === "unavailable"
            ? `Anchor page ${anchor.page} is a scanned image and local OCR is unavailable (ocr status unavailable); no OCR text exists to re-anchor the quote.`
            : `Anchor page ${anchor.page} is a scanned image and no local OCR text is available (ocr status not-performed); enable optional local OCR to re-anchor the quote.`;
          issues.push(reason);
        } else if (anchorPage === null) {
          issues.push(`Anchor page ${anchor.page} does not exist in document "${document.id}" and no block contains the quoted text.`);
        } else {
          issues.push(`No text block in document "${document.id}" contains the quoted text; anchor cannot be re-anchored.`);
        }
        excerptWithheldReason = "Quote excerpt withheld because the anchor is unresolved.";
      }
      if (anchorPage !== null && bboxWithin === false && status !== "out-of-bounds") {
        // No quote match but geometry is also outside displayed page bounds.
        status = "out-of-bounds";
        reviewRequired = true;
        flags.push("out-of-bounds");
        issues.push(`Anchor bounding box lies outside displayed page ${anchorPage.number} bounds ${anchorPage.displayWidth}x${anchorPage.displayHeight} (rotation ${anchorPage.rotation}).`);
      }
    }
    if (excerpt === null && excerptWithheldReason === null) {
      excerptWithheldReason = quoteExcerptsAllowed
        ? `Quote excerpt withheld because the anchor status is ${status}.`
        : "Quote excerpts are not authorized (quoteExcerptsAllowed=false); no quoted text is returned.";
    }
    if (anchor.links.length > 0) anchorsWithLinks.push(anchor.id);
    else unlinkedAnchorIds.push(anchor.id);
    for (const link of anchor.links) {
      linkCounts[link.kind]++;
      const key = `${link.kind}\u0000${link.target}`;
      const existing = linkTargetMap.get(key);
      if (existing) existing.anchorIds.push(anchor.id);
      else linkTargetMap.set(key, { kind: link.kind, target: link.target, anchorIds: [anchor.id] });
    }
    readingCounts[anchor.reading.status]++;
    anchorReports.push({
      id: anchor.id, documentId: anchor.documentId, page: anchor.page, bbox: anchor.bbox, digest: anchor.digest,
      documentDigest: document?.digest ?? null, digestMatches, documentRevision: document?.revision ?? null,
      status, reviewRequired, flags, matchedBlock, candidates, locationChanged, pageReference,
      excerpt, excerptWithheldReason, excerptPageReference, proposedReanchor, links: anchor.links,
      reading: anchor.reading, issues,
    });
  }

  const summary = {
    documentCount: documents.length,
    pageCount: documents.reduce((sum, doc) => sum + doc.pages.length, 0),
    anchorCount: anchors.length,
    valid: anchorReports.filter(anchor => anchor.status === "valid").length,
    moved: anchorReports.filter(anchor => anchor.status === "moved").length,
    ambiguous: anchorReports.filter(anchor => anchor.status === "ambiguous").length,
    unresolved: anchorReports.filter(anchor => anchor.status === "unresolved").length,
    outOfBounds: anchorReports.filter(anchor => anchor.status === "out-of-bounds").length,
    missingDocument: anchorReports.filter(anchor => anchor.status === "missing-document").length,
    reviewRequiredCount: anchorReports.filter(anchor => anchor.reviewRequired).length,
    digestMismatchCount: anchorReports.filter(anchor => anchor.documentDigest !== null && !anchor.digestMatches).length,
    ocrAnchorCount: anchorReports.filter(anchor => anchor.matchedBlock?.ocrUsed === true).length,
    excerptsReturned: anchorReports.filter(anchor => anchor.excerpt !== null).length,
    excerptsWithheld: anchorReports.filter(anchor => anchor.excerpt === null).length,
    scannedPageCount: documents.reduce((sum, doc) => sum + doc.pages.filter(page => page.scanned).length, 0),
    ocrPerformedPageCount: documents.reduce((sum, doc) => sum + doc.pages.filter(page => page.ocr?.status === "performed").length, 0),
  };

  const priorityWeight: Record<PdfReadingPriority, number> = { high: 0, normal: 1, low: 2 };
  const statusWeight: Record<PdfReadingStatus, number> = { reading: 0, queued: 1, unread: 2, read: 3 };
  const ordered = anchorReports
    .filter(anchor => anchor.reading.status !== "read")
    .map((anchor, index) => ({ anchor, index }))
    .sort((a, b) =>
      priorityWeight[a.anchor.reading.priority] - priorityWeight[b.anchor.reading.priority]
      || statusWeight[a.anchor.reading.status] - statusWeight[b.anchor.reading.status]
      || a.index - b.index)
    .map(({ anchor }) => ({
      anchorId: anchor.id, documentId: anchor.documentId, page: anchor.page, status: anchor.status,
      priority: anchor.reading.priority, readingStatus: anchor.reading.status, reviewRequired: anchor.reviewRequired,
    }));
  const reviewRequiredIds = anchorReports.filter(anchor => anchor.reviewRequired).map(anchor => anchor.id);
  const status: PdfEvidenceReport["status"] = summary.reviewRequiredCount > 0 ? "review-required" : "ok";
  const linkSummary = {
    anchorsWithLinks: anchorsWithLinks.length,
    anchorsWithoutLinks: unlinkedAnchorIds.length,
    unlinkedAnchorIds,
    counts: linkCounts,
    targets: Array.from(linkTargetMap.values()),
  };

  const findings: string[] = [];
  findings.push(`PDF evidence audit over ${documents.length} document(s), ${summary.pageCount} page(s) and ${anchors.length} anchor(s): status ${status}; valid ${summary.valid}, moved ${summary.moved}, ambiguous ${summary.ambiguous}, unresolved ${summary.unresolved}, out-of-bounds ${summary.outOfBounds}, missing-document ${summary.missingDocument}; reviewRequired ${summary.reviewRequiredCount}, digestMismatch ${summary.digestMismatchCount}, OCR anchors ${summary.ocrAnchorCount}; excerpts returned ${summary.excerptsReturned}, withheld ${summary.excerptsWithheld}.`);
  findings.push(`Quote excerpt authorization: quoteExcerptsAllowed=${quoteExcerptsAllowed}; ${quoteExcerptsAllowed ? "authorized excerpts are returned with page references and OCR/text-layer labels" : "all quoted excerpts are withheld"}. OCR confidence threshold ${ocrConfidenceThreshold}.`);
  for (const doc of documents) {
    for (const page of doc.pages) {
      findings.push(`Document "${doc.id}" (revision ${doc.revision ?? "none"}) page ${page.number}: rotation ${page.rotation}, displayed ${page.displayWidth}x${page.displayHeight}${page.rotation === 90 || page.rotation === 270 ? ` (rotated from ${page.width}x${page.height})` : ""}, scanned=${page.scanned}, ocr=${page.ocr?.status ?? "none"}${page.ocr?.engine ? ` (${page.ocr.engine})` : ""}, blocks ${page.blocks.length} (${page.blocks.filter(block => block.source === "ocr").length} OCR).`);
    }
  }
  for (const anchor of anchorReports) {
    const blockText = anchor.matchedBlock
      ? ` matched p.${anchor.matchedBlock.page}:${anchor.matchedBlock.blockId} source=${anchor.matchedBlock.source}${anchor.matchedBlock.ocrUsed ? ` ocrEngine=${anchor.matchedBlock.ocrEngine ?? "unknown"} ocrConfidence=${anchor.matchedBlock.ocrConfidence ?? "unknown"}` : ""}`
      : "";
    findings.push(`Anchor "${anchor.id}" on document "${anchor.documentId}" p.${anchor.page}: status ${anchor.status}${anchor.digestMatches ? "" : " (digest mismatch)"} reviewRequired=${anchor.reviewRequired}, flags [${anchor.flags.join(", ") || "none"}], pageReference ${anchor.pageReference}${blockText}, links [${anchor.links.map(link => `${link.kind}:${link.target}`).join(", ") || "none"}], reading ${anchor.reading.status}/${anchor.reading.priority}.`);
    if (anchor.excerpt !== null) {
      const source = anchor.matchedBlock?.ocrUsed ? "ocr" : "text-layer";
      findings.push(`Excerpt ${anchor.excerptPageReference ?? anchor.pageReference} [${source}${anchor.matchedBlock?.ocrEngine ? `:${anchor.matchedBlock.ocrEngine}` : ""}]: "${anchor.excerpt}"`);
    } else {
      findings.push(`Excerpt withheld for "${anchor.id}": ${anchor.excerptWithheldReason}`);
    }
    if (anchor.proposedReanchor) findings.push(`Proposed re-anchor for "${anchor.id}": document "${anchor.proposedReanchor.documentId}", page ${anchor.proposedReanchor.page} (${anchor.proposedReanchor.pageReference}), block "${anchor.proposedReanchor.blockId}", bbox [${anchor.proposedReanchor.bbox.x}, ${anchor.proposedReanchor.bbox.y}, ${anchor.proposedReanchor.bbox.width}x${anchor.proposedReanchor.bbox.height}]; requires review and is not applied.`);
    for (const candidate of anchor.candidates) findings.push(`Ambiguous candidate for "${anchor.id}": p.${candidate.page}:${candidate.blockId} [${candidate.bbox.x}, ${candidate.bbox.y}, ${candidate.bbox.width}x${candidate.bbox.height}] source=${candidate.source}.`);
    for (const issue of anchor.issues) findings.push(`Issue for "${anchor.id}": ${issue}`);
  }
  findings.push(`Link summary: ${linkSummary.anchorsWithLinks} anchor(s) linked, ${linkSummary.anchorsWithoutLinks} unlinked (${linkSummary.unlinkedAnchorIds.join(", ") || "none"}); counts method ${linkCounts.method}, equation ${linkCounts.equation}, open-question ${linkCounts["open-question"]}, claim ${linkCounts.claim}, other ${linkCounts.other}; targets [${linkSummary.targets.map(target => `${target.kind}:${target.target}=${target.anchorIds.join("+")}`).join(", ") || "none"}].`);
  findings.push(`Reading queue: unread ${readingCounts.unread}, queued ${readingCounts.queued}, reading ${readingCounts.reading}, read ${readingCounts.read}; ordered unfinished ids [${ordered.map(item => item.anchorId).join(", ") || "none"}]; review-required ids [${reviewRequiredIds.join(", ") || "none"}].`);
  findings.push("Draft audit only: re-anchor proposals, OCR flags and reading-queue order require review; nothing was read, OCRed, written or applied (applied=false, requiresReview=true, executionAllowed=false).");

  return {
    version: 1,
    authorization: {
      quoteExcerptsAllowed, ocrConfidenceThreshold,
      note: quoteExcerptsAllowed
        ? "Quoted excerpts are returned with page references and text-layer/OCR labels; OCR text is distinguished and low/unknown confidence is flagged."
        : "quoteExcerptsAllowed=false: quoted excerpt text is withheld; only structural anchor facts are reported.",
    },
    documents: documents.map(document => ({
      id: document.id, digest: document.digest, revision: document.revision,
      pages: document.pages.map(page => ({
        number: page.number, width: page.width, height: page.height, rotation: page.rotation,
        displayWidth: page.displayWidth, displayHeight: page.displayHeight,
        rotated: page.rotation === 90 || page.rotation === 270,
        scanned: page.scanned, ocrStatus: page.ocr?.status ?? null, ocrEngine: page.ocr?.engine ?? null,
        blockCount: page.blocks.length, ocrBlockCount: page.blocks.filter(block => block.source === "ocr").length,
      })),
    })),
    anchors: anchorReports,
    summary,
    linkSummary,
    readingQueue: { countsByStatus: readingCounts, reviewRequiredIds, ordered },
    status,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Each document has pages with PDF width/height and rotation in {0,90,180,270}; displayed page dimensions swap width/height for rotation 90/270 (displayWidth/displayHeight), and all block/anchor bounding boxes use displayed coordinates (x,y top-left, width,height positive). A block's text source defaults to "ocr" on scanned pages else "text-layer"; explicit block.source overrides; any OCR block requires page ocr.status="performed" with an engine, and scanned pages with blocks require performed local OCR. Non-scanned pages can still have text-layer blocks. A scanned page with ocr.status not-performed/unavailable has no text layer to fabricate. All anchor texts and block texts are whitespace-normalized (collapse runs to single spaces, trim) and a block matches when its normalized text includes the anchor's normalized quote. If exactly one block matches it is chosen; with multiple matches, blocks on the anchor page whose bbox has positive-area overlap with the anchor bbox narrow the set to the single overlapping block when unique, otherwise status ambiguous with candidates and no excerpt. With no match: unresolved, and if the anchor page exists, is scanned and ocr.status != performed, flags ocr-unavailable with a not-performed vs unavailable reason; missing page is noted; else no block contains quote. A present anchor page whose anchor bbox is not within displayWidth/displayHeight yields out-of-bounds (unless no page exists), reviewRequired. Otherwise a chosen block whose page differs from the anchor page or whose bbox has zero overlap with the anchor bbox sets status moved with locationChanged and a proposedReanchor {documentId,page,bbox,blockId,pageReference}; same page+overlap yields valid. Digest match is anchor.digest == document.digest; mismatch adds flag digest-changed and reviewRequired. OCR text (block source ocr) carries engine and confidence = block.ocrConfidence ?? page.ocr.confidence (if performed); missing confidence flags ocr-confidence-unknown and below-threshold confidence flags ocr-low-confidence, both reviewRequired. Excerpt text equals the anchor's quote only when status valid or moved and quoteExcerptsAllowed=true, with pageReference "p. <matchedPage>", matchedBlock source/ocr metadata and excerptPageReference; otherwise excerpt=null and excerptWithheldReason states authorization or resolution/ambiguity cause. Findings never echo unauthorized quotes. Links attach anchors to method/equation/open-question/claim/other targets; unlinked anchors and per-target anchor ids are summarized. Reading queue defaults status unread, priority normal; ordered unfinished anchors exclude read sorted by priority high<normal<low, then reading<queued<unread, then input order; reviewRequiredIds keep input order. reviewRequired = non-valid match (moved/ambiguous/unresolved/out-of-bounds/missing-document), digest mismatch, or OCR low/unknown confidence (or valid stays not required when digest matches and OCR confidence meets threshold). status is review-required when any anchor has reviewRequired else ok. Nothing is parsed, OCRed or written.`,
    assumptions: [
      "Documents (id, digest 64-hex, optional revision, pages with displayed-coordinate geometry/rotation/scanned/ocr and text blocks), anchors (id, documentId, digest, page, bbox, quote, links, reading queue fields), quoteExcerptsAllowed and ocrConfidenceThreshold are explicit caller-supplied snapshots; the tool opens/parses no PDF files, runs no OCR engine, downloads nothing and writes nothing.",
      "Bounding boxes and block geometry are expressed in displayed page coordinates (after rotation, origin top-left, points); rotation is used to compute displayed width/height for 90/270 pages and to report rotated page geometry, not to transform coordinates.",
      "Text matching is exact, case-sensitive whitespace-normalized substring containment against supplied blocks; no fuzzy matching, ligature/diacritic lifting, hyphenation joining, line-order reconstruction or cross-block stitching is performed, so quote matching quality depends on the supplied text-layer/OCR blocks.",
      "Digest is treated as an opaque document identity string (validated as 64 hex chars); the tool does not recompute PDF hashes. A digest mismatch flags review but still searches the current document blocks to propose moves; validity of anchoring does not depend on revision labels.",
      "OCR is optional and explicit: a scanned page without performed local OCR has no blocks; OCR blocks require performed OCR metadata and confidence is read from block.ocrConfidence or page.ocr.confidence. Missing confidence is flagged for review rather than assumed high or zero.",
      "Quoted excerpt text is returned only when quoteExcerptsAllowed=true and the anchor resolves uniquely (valid/moved); otherwise excerpt=null with a reason and findings never echo the quote. Re-anchor proposals are advisory page/bbox/block references and are never applied; reading queue ordering is a deterministic priority/status/input-order sort of unfinished anchors.",
    ],
    exclusions: [
      "No PDF parsing, page rendering, text extraction, coordinate transformation from PDF user space, OCR execution/installation or scanned-image preprocessing occurs; rotated pages are handled at the displayed-dimensions level only, and scanned pages only see whatever local OCR text the caller supplies.",
      "Ambiguous matches are not disambiguated beyond a unique bbox overlap on the anchor page; repeated headers, equations, hyphenated line breaks and quotes spanning multiple blocks remain unresolved or ambiguous for manual review and are never auto-anchored.",
      "No fuzzy/probabilistic re-anchoring, semantic similarity, paragraph alignment, language detection or reading-order inference is performed; moving a sentence out of the quoted block may make an anchor unresolved rather than found.",
      "Anchor/link mutations (re-anchoring, adding links, changing reading status), PDF revision writes, annotation exports and external metadata/DOI/OCR service lookups are not performed; reviewRequired flags, reanchor proposals and queue ordering are advisory output only.",
      "Authorization is a caller-declared boolean for returning excerpt text; the tool cannot verify legal rights, license terms or document ownership, and it does not enforce per-document or per-quote authorization beyond that single flag.",
    ],
  };
}

export function pdfEvidenceTool(): AppTool {
  return {
    name: "app__run_pdf_evidence_audit",
    description:
      "Read-only PDF evidence anchoring and reading-queue audit over explicit document page snapshots. Anchors highlights to document digest, page, bounding box and quoted text; links them to methods, equations, open questions and claims; flags moved/ambiguous/unresolved/out-of-bounds anchors and stale digests for review with re-anchor proposals; handles rotated pages and distinguishes optional local OCR text (with confidence flags); withholds quoted excerpts unless quoteExcerptsAllowed is explicitly true; and orders the unfinished reading queue. Never opens/parses PDFs, runs OCR, writes or applies changes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["documents", "anchors"],
      properties: {
        documents: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "digest", "pages"],
            properties: {
              id: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 64, maxLength: 64 },
              revision: { type: "string", minLength: 1 }, pages: pagesSchema(),
            },
          },
        },
        anchors: {
          type: "array", minItems: 1, maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["id", "documentId", "digest", "page", "bbox", "quote"],
            properties: {
              id: { type: "string", minLength: 1 }, documentId: { type: "string", minLength: 1 },
              digest: { type: "string", minLength: 64, maxLength: 64 },
              page: { type: "integer", minimum: 1 }, bbox: bboxSchema(),
              quote: { type: "string", minLength: 1 },
              links: {
                type: "array", maxItems: 100,
                items: {
                  type: "object", additionalProperties: false, required: ["kind", "target"],
                  properties: {
                    kind: { type: "string", enum: ["method", "equation", "open-question", "claim", "other"] },
                    target: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 },
                  },
                },
              },
              reading: {
                type: "object", additionalProperties: false,
                properties: {
                  status: { type: "string", enum: ["unread", "queued", "reading", "read"] },
                  priority: { type: "string", enum: ["low", "normal", "high"] },
                },
              },
            },
          },
        },
        quoteExcerptsAllowed: { type: "boolean" },
        ocrConfidenceThreshold: { type: "number", minimum: 0, maximum: 1 },
      },
    },
    invoke: async (args) => evaluatePdfEvidence(args as unknown as PdfEvidenceOptions),
  };
}

function bboxSchema(): Record<string, unknown> {
  return {
    type: "object", additionalProperties: false, required: ["x", "y", "width", "height"],
    properties: {
      x: { type: "number" }, y: { type: "number" },
      width: { type: "number", exclusiveMinimum: 0 }, height: { type: "number", exclusiveMinimum: 0 },
    },
  };
}
function pagesSchema(): Record<string, unknown> {
  return {
    type: "array", minItems: 1, maxItems: 5000,
    items: {
      type: "object", additionalProperties: false, required: ["number", "width", "height", "blocks"],
      properties: {
        number: { type: "integer", minimum: 1 }, width: { type: "number", exclusiveMinimum: 0 },
        height: { type: "number", exclusiveMinimum: 0 }, rotation: { type: "integer", enum: [0, 90, 180, 270] },
        scanned: { type: "boolean" },
        ocr: {
          type: "object", additionalProperties: false, required: ["status"],
          properties: {
            status: { type: "string", enum: ["performed", "not-performed", "unavailable"] },
            engine: { type: "string", minLength: 1 }, confidence: { type: "number", minimum: 0, maximum: 1 },
          },
        },
        blocks: {
          type: "array", maxItems: 5000,
          items: {
            type: "object", additionalProperties: false, required: ["text", "bbox"],
            properties: {
              id: { type: "string", minLength: 1 }, text: { type: "string", minLength: 1 },
              bbox: bboxSchema(), source: { type: "string", enum: ["text-layer", "ocr"] },
              ocrConfidence: { type: "number", minimum: 0, maximum: 1 },
            },
          },
        },
      },
    },
  };
}
