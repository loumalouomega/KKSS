// Types for the standalone KKSS-Examples exporter (exportExamples.mjs).
export interface ExportOptions {
  rootDir?: string;
  outDir?: string;
  check?: boolean;
}

export interface ExportCheckResult {
  ok: boolean;
  files: number;
  missing: string[];
  changed: string[];
  stale: string[];
}

export interface ExportWriteResult {
  ok: true;
  written: number;
  removed: number;
}

export const KKSS_SITE: string;
export const KKSS_REPO: string;
export const OWNED_ROOTS: string[];
export const OWNED_FILES: string[];
export const EXTRA_SCREENSHOTS: string[];

export function rewriteLinks(
  markdown: string,
  options?: { screenshotsPrefix?: string; docsBase?: string },
): string;

export function verifyPayloadHashes(
  caseDir: string,
  report: { case?: string; files?: Record<string, string> },
): number;

export function sha256Text(text: string): string;

export function buildExamplesPlan(rootDir?: string, nativeRoot?: string): {
  entries: unknown[];
  ownedRoots: string[];
  ownedFiles: string[];
};

export function exportExamples(options: ExportOptions & { check: true }): ExportCheckResult;
export function exportExamples(options?: ExportOptions): ExportCheckResult | ExportWriteResult;
