/**
 * Multi-file manuscript diagnostics over explicit TeX/bibliography/figure
 * records, compiler log and SyncTeX mappings (pure, Electron-free; no file
 * reading, TeX compilation or PDF editing).
 *
 * Traverses \input/\include from a root TeX file, reports duplicate labels,
 * undefined references, missing bibliography files/citations, missing figures
 * and unreachable chapters, maps compiler errors/warnings and SyncTeX positions
 * back to source file/line with proposed fixes, and flags a failed/stale build
 * whose older PDF is still visible. Nothing is compiled or written.
 */
import type { AppTool } from "../chat/appTools";

export type TexFileKind = "tex" | "bib" | "figure" | "other";
export interface ManuscriptFileInput { path: string; kind?: TexFileKind; text?: string; generated?: boolean; }
export interface SyncTexInput { page: number; x: number; y: number; file: string; line: number; column?: number; }
export interface ManuscriptBuildInput {
  status: "succeeded" | "failed";
  pdf?: {
    path: string;
    revision?: string;
    digest?: string;
    producedByThisBuild?: boolean;
    previousRevision?: string;
    previousDigest?: string;
  };
}
export interface ManuscriptDiagnosticsOptions {
  rootFile: string;
  files: ManuscriptFileInput[];
  bibliographyEngine?: "bibtex" | "biber";
  compilerLog?: string;
  build?: ManuscriptBuildInput;
  syncTex?: SyncTexInput[];
}

export type ManuscriptDiagnosticKind =
  | "missing-include" | "include-cycle" | "duplicate-label" | "undefined-reference"
  | "missing-bibliography" | "duplicate-bib-key" | "missing-citation" | "missing-figure"
  | "compiler-error" | "compiler-warning" | "stale-pdf" | "missing-pdf";
export interface ManuscriptDiagnostic {
  kind: ManuscriptDiagnosticKind;
  severity: "error" | "warning";
  file: string | null;
  line: number | null;
  column: number | null;
  target: string | null;
  message: string;
  sourceLine: string | null;
  proposedFix: string;
}
export interface ManuscriptDiagnosticsReport {
  version: 1;
  rootFile: string;
  bibliographyEngine: "bibtex" | "biber";
  files: {
    count: number; texFileCount: number; bibFileCount: number; figureFileCount: number;
    paths: string[]; unreachableTexFiles: string[];
  };
  includeGraph: {
    order: string[];
    edges: Array<{ from: string; to: string; kind: "input" | "include"; line: number; column: number; exists: boolean }>;
  };
  labels: Array<{ label: string; file: string; line: number; column: number }>;
  references: Array<{ command: string; target: string; file: string; line: number; column: number; resolved: boolean }>;
  citations: {
    bibEntries: Array<{ key: string; file: string; line: number; column: number }>;
    uses: Array<{ command: string; key: string; file: string; line: number; column: number; resolved: boolean }>;
    missing: string[];
    totalUses: number;
    uniqueUsedKeys: string[];
  };
  bibliography: {
    engine: "bibtex" | "biber";
    declarations: Array<{ file: string; line: number; column: number; command: string; declared: string; resolvedPath: string; exists: boolean; engine: "bibtex" | "biber" }>;
  };
  figures: Array<{ file: string; line: number; column: number; declared: string; resolvedPath: string; exists: boolean; fileKind: TexFileKind | null; generated: boolean }>;
  compilerDiagnostics: Array<ManuscriptDiagnostic & { mapped: boolean; originalFile?: string }>;
  syncTex: Array<{ page: number; x: number; y: number; file: string; line: number; column: number | null; valid: boolean; sourceText: string | null; reason: string | null }>;
  unmappedSyncTex: Array<{ page: number; x: number; y: number; file: string; line: number; reason: string }>;
  build: {
    status: "succeeded" | "failed";
    pdf: { path: string; revision: string | null; digest: string | null; producedByThisBuild: boolean; previousRevision: string | null; previousDigest: string | null } | null;
    freshPdf: boolean;
    stalePdfVisible: boolean;
    reasons: string[];
  } | null;
  diagnostics: ManuscriptDiagnostic[];
  summary: {
    fileCount: number; texFileCount: number; bibFileCount: number; figureFileCount: number;
    includedFileCount: number; unreachableTexFileCount: number;
    labelCount: number; duplicateLabelCount: number; referenceCount: number; undefinedReferenceCount: number;
    citationUseCount: number; missingCitationCount: number; bibliographyFileCount: number;
    figureReferenceCount: number; missingFigureCount: number;
    compilerErrorCount: number; compilerWarningCount: number; mappedCompilerErrorCount: number; unmappedCompilerErrorCount: number;
    syncTexValidCount: number; syncTexUnmappedCount: number;
    buildStatus: "succeeded" | "failed" | null; freshPdf: boolean | null; stalePdfVisible: boolean;
    diagnosticCounts: Record<string, number>;
  };
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const KINDS: TexFileKind[] = ["tex", "bib", "figure", "other"];
const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 500): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
function normalizePosix(input: string): string {
  const raw = input.replace(/\\/g, "/");
  const absolute = raw.startsWith("/");
  const stack: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") stack.pop();
      else if (!absolute) stack.push("..");
    } else stack.push(part);
  }
  const joined = stack.join("/");
  if (absolute) return joined ? `/${joined}` : "/";
  return joined || ".";
}
function joinRelative(fromFile: string, target: string): string {
  const raw = target.trim().replace(/\\/g, "/");
  if (raw.startsWith("/")) return normalizePosix(raw);
  const slash = fromFile.lastIndexOf("/");
  const dir = slash >= 0 ? fromFile.slice(0, slash) : "";
  return normalizePosix(dir ? `${dir}/${raw}` : raw);
}
function dirName(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash >= 0 ? path.slice(0, slash) : "";
}
function stripTexComment(line: string): string {
  for (let index = 0; index < line.length; index++) {
    if (line[index] !== "%") continue;
    let backslashes = 0;
    for (let j = index - 1; j >= 0 && line[j] === "\\"; j--) backslashes++;
    if (backslashes % 2 === 0) return line.slice(0, index);
  }
  return line;
}
function kindFromExtension(path: string): TexFileKind {
  const lower = path.toLowerCase();
  if (lower.endsWith(".tex")) return "tex";
  if (lower.endsWith(".bib")) return "bib";
  return "other";
}

export function evaluateManuscriptDiagnostics(options: ManuscriptDiagnosticsOptions): ManuscriptDiagnosticsReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Manuscript-diagnostics arguments must be an object.");
  const rootFile = normalizePosix(nonEmpty(options.rootFile, "rootFile", 1000));
  if (rootFile.startsWith("/") || rootFile === ".." || rootFile.startsWith("../")) throw new Error("rootFile must be a relative path inside the manuscript root.");
  const engineRaw = options.bibliographyEngine === undefined ? "bibtex" : options.bibliographyEngine;
  if (engineRaw !== "bibtex" && engineRaw !== "biber") throw new Error("bibliographyEngine must be bibtex or biber.");
  const bibliographyEngine = engineRaw as "bibtex" | "biber";
  if (!Array.isArray(options.files) || options.files.length < 1) throw new Error("files needs at least one entry.");
  if (options.files.length > 2000) throw new Error("files is limited to 2000 entries.");
  const fileMap = new Map<string, { path: string; kind: TexFileKind; text: string | null; generated: boolean }>();
  for (let index = 0; index < options.files.length; index++) {
    const path = `files[${index}]`;
    const raw = options.files[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const normalized = normalizePosix(nonEmpty(record.path, `${path}.path`, 1000));
    if (normalized.startsWith("/") || normalized === ".." || normalized.startsWith("../")) throw new Error(`${path}.path must be a relative path inside the manuscript root.`);
    if (fileMap.has(normalized)) throw new Error(`Duplicate manuscript file path "${normalized}".`);
    const kind = record.kind === undefined ? kindFromExtension(normalized) : record.kind;
    if (!KINDS.includes(kind as TexFileKind)) throw new Error(`${path}.kind must be tex, bib, figure or other.`);
    let text: string | null = null;
    if (record.text !== undefined) {
      if (typeof record.text !== "string") throw new Error(`${path}.text must be a string when given.`);
      if (record.text.length > 2_000_000) throw new Error(`${path}.text is limited to 2000000 characters.`);
      text = record.text;
    }
    if ((kind === "tex" || kind === "bib") && text === null) throw new Error(`${path}.text is required for a ${kind} file.`);
    let generated = false;
    if (record.generated !== undefined) {
      if (typeof record.generated !== "boolean") throw new Error(`${path}.generated must be a boolean when given.`);
      generated = record.generated;
    }
    fileMap.set(normalized, { path: normalized, kind: kind as TexFileKind, text, generated });
  }
  const rootEntry = fileMap.get(rootFile);
  if (!rootEntry) throw new Error(`rootFile "${rootFile}" is not present in files.`);
  if (rootEntry.kind !== "tex") throw new Error(`rootFile "${rootFile}" must have kind "tex".`);
  if (options.compilerLog !== undefined && typeof options.compilerLog !== "string") throw new Error("compilerLog must be a string when given.");
  if (options.compilerLog !== undefined && options.compilerLog.length > 2_000_000) throw new Error("compilerLog is limited to 2000000 characters.");
  const compilerLog = (options.compilerLog as string | undefined) ?? "";
  let buildInput: ManuscriptBuildInput | null = null;
  if (options.build !== undefined) {
    if (!options.build || typeof options.build !== "object" || Array.isArray(options.build)) throw new Error("build must be an object when given.");
    const br = options.build as unknown as Record<string, unknown>;
    if (br.status !== "succeeded" && br.status !== "failed") throw new Error("build.status must be succeeded or failed.");
    let pdf: NonNullable<ManuscriptBuildInput["pdf"]> | undefined;
    if (br.pdf !== undefined) {
      if (!br.pdf || typeof br.pdf !== "object" || Array.isArray(br.pdf)) throw new Error("build.pdf must be an object when given.");
      const pr = br.pdf as unknown as Record<string, unknown>;
      let producedByThisBuild = true;
      if (pr.producedByThisBuild !== undefined) {
        if (typeof pr.producedByThisBuild !== "boolean") throw new Error("build.pdf.producedByThisBuild must be a boolean when given.");
        producedByThisBuild = pr.producedByThisBuild;
      }
      pdf = {
        path: nonEmpty(pr.path, "build.pdf.path", 1000),
        revision: optionalString(pr.revision, "build.pdf.revision", 200) ?? undefined,
        digest: optionalString(pr.digest, "build.pdf.digest", 300) ?? undefined,
        producedByThisBuild,
        previousRevision: optionalString(pr.previousRevision, "build.pdf.previousRevision", 200) ?? undefined,
        previousDigest: optionalString(pr.previousDigest, "build.pdf.previousDigest", 300) ?? undefined,
      };
    }
    buildInput = { status: br.status as "succeeded" | "failed", ...(pdf !== undefined ? { pdf } : {}) };
  }
  // SyncTeX validation is structural here; mapping happens after file texts are known.
  let syncTexInput: SyncTexInput[] | null = null;
  if (options.syncTex !== undefined) {
    if (!Array.isArray(options.syncTex)) throw new Error("syncTex must be an array when given.");
    if (options.syncTex.length > 10000) throw new Error("syncTex is limited to 10000 entries.");
    syncTexInput = options.syncTex.map((raw, index) => {
      const path = `syncTex[${index}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
      const sr = raw as unknown as Record<string, unknown>;
      if (typeof sr.page !== "number" || !Number.isFinite(sr.page) || !Number.isInteger(sr.page) || sr.page < 1) throw new Error(`${path}.page must be a positive integer.`);
      if (typeof sr.x !== "number" || !Number.isFinite(sr.x)) throw new Error(`${path}.x must be a finite number.`);
      if (typeof sr.y !== "number" || !Number.isFinite(sr.y)) throw new Error(`${path}.y must be a finite number.`);
      if (typeof sr.line !== "number" || !Number.isFinite(sr.line) || !Number.isInteger(sr.line) || sr.line < 1) throw new Error(`${path}.line must be a positive integer.`);
      let column: number | undefined;
      if (sr.column !== undefined) {
        if (typeof sr.column !== "number" || !Number.isFinite(sr.column) || !Number.isInteger(sr.column) || sr.column < 1) throw new Error(`${path}.column must be a positive integer when given.`);
        column = sr.column as number;
      }
      return { page: sr.page as number, x: sr.x as number, y: sr.y as number, file: normalizePosix(nonEmpty(sr.file, `${path}.file`, 1000)), line: sr.line as number, ...(column !== undefined ? { column } : {}) };
    });
  }

  const linesByFile = new Map<string, string[]>();
  for (const [path, entry] of fileMap) {
    if (entry.text !== null) linesByFile.set(path, entry.text.split(/\r?\n/));
  }
  const lineTextAt = (file: string, line: number): string | null => {
    const lines = linesByFile.get(file);
    if (!lines || line < 1 || line > lines.length) return null;
    return lines[line - 1] ?? "";
  };

  const diagnostics: ManuscriptDiagnostic[] = [];
  const includes: ManuscriptDiagnosticsReport["includeGraph"] = { order: [], edges: [] };

  // Recursive include traversal.
  const visited = new Set<string>();
  const stack: string[] = [];
  const visitTex = (file: string): void => {
    if (visited.has(file)) return;
    visited.add(file);
    includes.order.push(file);
    stack.push(file);
    const lines = linesByFile.get(file) ?? [];
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const visible = stripTexComment(lines[lineIndex]);
      const regex = /\\(input|include)\{([^}]+)\}/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(visible)) !== null) {
        const command = match[1] as "input" | "include";
        const declared = match[2].trim();
        const line = lineIndex + 1;
        const column = match.index + 1;
        let resolvedPath = joinRelative(file, declared);
        if (!fileMap.has(resolvedPath) && !/\.[^/]+$/.test(declared)) {
          const withExtension = `${resolvedPath}.tex`;
          if (fileMap.has(withExtension)) resolvedPath = withExtension;
        }
        const entry = fileMap.get(resolvedPath);
        if (!entry) {
          includes.edges.push({ from: file, to: resolvedPath, kind: command, line, column, exists: false });
          diagnostics.push({
            kind: "missing-include", severity: "error", file, line, column, target: resolvedPath,
            message: `Included file "${declared}" was not found (resolved as "${resolvedPath}").`,
            sourceLine: lines[lineIndex] ?? null,
            proposedFix: `Add "${resolvedPath}" or correct the \\${command} path.`,
          });
          continue;
        }
        includes.edges.push({ from: file, to: resolvedPath, kind: command, line, column, exists: true });
        if (stack.includes(resolvedPath)) {
          diagnostics.push({
            kind: "include-cycle", severity: "error", file, line, column, target: resolvedPath,
            message: `Include cycle detected: "${resolvedPath}" is already being included.`,
            sourceLine: lines[lineIndex] ?? null,
            proposedFix: `Remove the cyclic \\${command}{${declared}} from "${file}".`,
          });
          continue;
        }
        if (entry.kind !== "tex") {
          diagnostics.push({
            kind: "missing-include", severity: "error", file, line, column, target: resolvedPath,
            message: `Included path "${declared}" resolves to a ${entry.kind} file, not a TeX source.`,
            sourceLine: lines[lineIndex] ?? null,
            proposedFix: `Include a .tex file or use the proper command for "${resolvedPath}".`,
          });
          continue;
        }
        visitTex(resolvedPath);
      }
    }
    stack.pop();
  };
  visitTex(rootFile);

  // Helper to scan reachable tex files in include order.
  const scanReachable = (callback: (file: string, lineIndex: number, visible: string, lineNumber: number) => void): void => {
    for (const file of includes.order) {
      const lines = linesByFile.get(file) ?? [];
      for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
        callback(file, lineIndex, stripTexComment(lines[lineIndex]), lineIndex + 1);
      }
    }
  };

  // Labels.
  const labelLocations: Array<{ label: string; file: string; line: number; column: number }> = [];
  const labelFirst = new Map<string, { file: string; line: number; column: number }>();
  scanReachable((file, lineIndex, visible, lineNumber) => {
    const lines = linesByFile.get(file) ?? [];
    const regex = /\\label\{([^}]+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(visible)) !== null) {
      const label = match[1].trim();
      const location = { label, file, line: lineNumber, column: match.index + 1 };
      labelLocations.push(location);
      const first = labelFirst.get(label);
      if (first) {
        diagnostics.push({
          kind: "duplicate-label", severity: "error", file, line: lineNumber, column: match.index + 1, target: label,
          message: `Duplicate label "${label}" first defined at ${first.file}:${first.line}; this occurrence duplicates it.`,
          sourceLine: lines[lineIndex] ?? null,
          proposedFix: `Rename or remove the duplicate label "${label}".`,
        });
      } else {
        labelFirst.set(label, { file, line: lineNumber, column: match.index + 1 });
      }
    }
  });

  // References.
  const references: ManuscriptDiagnosticsReport["references"] = [];
  scanReachable((file, lineIndex, visible, lineNumber) => {
    const lines = linesByFile.get(file) ?? [];
    const regex = /\\(ref|autoref|cref|Cref|eqref|pageref|nameref)\{([^}]+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(visible)) !== null) {
      const command = match[1];
      const targets = match[2].split(",").map(item => item.trim()).filter(Boolean);
      for (const target of targets) {
        const resolved = labelFirst.has(target);
        references.push({ command, target, file, line: lineNumber, column: match.index + 1, resolved });
        if (!resolved) {
          diagnostics.push({
            kind: "undefined-reference", severity: "error", file, line: lineNumber, column: match.index + 1, target,
            message: `Undefined reference \\${command}{${target}}: no matching \\label{${target}} exists.`,
            sourceLine: lines[lineIndex] ?? null,
            proposedFix: `Define label "${target}" or correct the reference target.`,
          });
        }
      }
    }
  });

  // Bibliography entries and declarations.
  const bibEntries: ManuscriptDiagnosticsReport["citations"]["bibEntries"] = [];
  const bibKeys = new Set<string>();
  const bibKeyLocations = new Map<string, { file: string; line: number; column: number }>();
  for (const [path, entry] of fileMap) {
    if (entry.kind !== "bib") continue;
    const lines = linesByFile.get(path) ?? [];
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const regex = /@([A-Za-z]+)\s*\{\s*([^,\s]+)\s*,/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(lines[lineIndex])) !== null) {
        const type = match[1].toLowerCase();
        if (type === "comment" || type === "string" || type === "preamble") continue;
        const key = match[2];
        const line = lineIndex + 1;
        const column = match.index + 1;
        bibEntries.push({ key, file: path, line, column });
        bibKeys.add(key);
        const first = bibKeyLocations.get(key);
        if (first) {
          diagnostics.push({
            kind: "duplicate-bib-key", severity: "warning", file: path, line, column, target: key,
            message: `Duplicate bibliography key "${key}" first defined at ${first.file}:${first.line}.`,
            sourceLine: lines[lineIndex] ?? null,
            proposedFix: `Rename duplicate bibliography key "${key}".`,
          });
        } else bibKeyLocations.set(key, { file: path, line, column });
      }
    }
  }
  const bibliographyDeclarations: ManuscriptDiagnosticsReport["bibliography"]["declarations"] = [];
  scanReachable((file, lineIndex, visible, lineNumber) => {
    const lines = linesByFile.get(file) ?? [];
    const regex = /\\(bibliography|addbibresource)(?:\[[^\]]*\])?\{([^}]+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(visible)) !== null) {
      const command = match[1];
      const declaredRaw = match[2].trim();
      const declaredList = command === "bibliography" ? declaredRaw.split(",").map(item => item.trim()).filter(Boolean) : [declaredRaw];
      for (const declared of declaredList) {
        const target = command === "bibliography" && !declared.toLowerCase().endsWith(".bib") ? `${declared}.bib` : declared;
        let resolvedPath = joinRelative(file, target);
        if (!fileMap.has(resolvedPath)) {
          const rootResolved = normalizePosix(target);
          if (fileMap.has(rootResolved)) resolvedPath = rootResolved;
        }
        const exists = fileMap.has(resolvedPath);
        const declarationEngine = command === "bibliography" ? bibliographyEngine : "biber" as const;
        bibliographyDeclarations.push({ file, line: lineNumber, column: match.index + 1, command, declared, resolvedPath, exists, engine: declarationEngine });
        if (!exists) {
          diagnostics.push({
            kind: "missing-bibliography", severity: "error", file, line: lineNumber, column: match.index + 1, target: resolvedPath,
            message: `Bibliography file "${declared}" was not found (resolved as "${resolvedPath}").`,
            sourceLine: lines[lineIndex] ?? null,
            proposedFix: `Add "${resolvedPath}" or correct the bibliography path.`,
          });
        }
      }
    }
  });

  // Citations.
  const citationUses: ManuscriptDiagnosticsReport["citations"]["uses"] = [];
  scanReachable((file, lineIndex, visible, lineNumber) => {
    const lines = linesByFile.get(file) ?? [];
    const regex = /\\([A-Za-z]*cite[A-Za-z*]*)\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(visible)) !== null) {
      const command = match[1];
      if (command === "nocite" || command.includes("style") || command.includes("set")) continue;
      const keys = match[2].split(",").map(item => item.trim()).filter(Boolean);
      for (const key of keys) {
        if (key === "*") continue;
        const resolved = bibKeys.has(key);
        citationUses.push({ command, key, file, line: lineNumber, column: match.index + 1, resolved });
        if (!resolved) {
          diagnostics.push({
            kind: "missing-citation", severity: "error", file, line: lineNumber, column: match.index + 1, target: key,
            message: `Missing citation key "${key}" from \\${command}; not found in ${[...fileMap.values()].filter(item => item.kind === "bib").length} bibliography file(s) (${bibliographyEngine} engine).`,
            sourceLine: lines[lineIndex] ?? null,
            proposedFix: `Add a bibliography entry with key "${key}" or correct the citation key.`,
          });
        }
      }
    }
  });

  // Figures.
  const figures: ManuscriptDiagnosticsReport["figures"] = [];
  scanReachable((file, lineIndex, visible, lineNumber) => {
    const lines = linesByFile.get(file) ?? [];
    const regex = /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(visible)) !== null) {
      const declared = match[1].trim();
      let resolvedPath = joinRelative(file, declared);
      let entry = fileMap.get(resolvedPath);
      if (!entry) {
        const fromRoot = normalizePosix(declared);
        if (fileMap.has(fromRoot)) { resolvedPath = fromRoot; entry = fileMap.get(fromRoot); }
      }
      figures.push({
        file, line: lineNumber, column: match.index + 1, declared, resolvedPath, exists: entry !== undefined,
        fileKind: entry?.kind ?? null, generated: entry?.generated === true,
      });
      if (!entry) {
        diagnostics.push({
          kind: "missing-figure", severity: "error", file, line: lineNumber, column: match.index + 1, target: resolvedPath,
          message: `Figure file "${declared}" was not found (resolved as "${resolvedPath}").`,
          sourceLine: lines[lineIndex] ?? null,
          proposedFix: `Add "${resolvedPath}" or correct the \\includegraphics path.`,
        });
      }
    }
  });

  // Compiler log parsing.
  const compilerDiagnostics: ManuscriptDiagnosticsReport["compilerDiagnostics"] = [];
  if (compilerLog.length > 0) {
    const logLines = compilerLog.split(/\r?\n/);
    const fileErrorPattern = /^(.+?):(\d+)(?::(\d+))?:\s*(error|warning):\s*(.+)$/;
    for (let logIndex = 0; logIndex < logLines.length; logIndex++) {
      const rawLine = logLines[logIndex];
      const fileMatch = fileErrorPattern.exec(rawLine);
      if (fileMatch) {
        const originalFile = fileMatch[1].trim();
        const normalizedCandidate = normalizePosix(originalFile.replace(/^\.\//, ""));
        const fileEntry = fileMap.get(normalizedCandidate);
        const line = Number.parseInt(fileMatch[2], 10);
        const column = fileMatch[3] ? Number.parseInt(fileMatch[3], 10) : null;
        const severity = fileMatch[4] as "error" | "warning";
        const message = fileMatch[5].trim();
        const sourceText = fileEntry ? lineTextAt(normalizedCandidate, line) : null;
        const mapped = fileEntry !== undefined && sourceText !== null;
        const unmappedDetail = fileEntry
          ? `line ${line} is outside "${normalizedCandidate}"`
          : `file "${originalFile}" is not in the manuscript files list`;
        const diagnostic: ManuscriptDiagnostic & { mapped: boolean; originalFile?: string } = {
          kind: severity === "error" ? "compiler-error" : "compiler-warning", severity,
          file: fileEntry ? normalizedCandidate : originalFile, line, column: column && column > 0 ? column : null,
          target: null,
          message: mapped ? message : `${message} (unmapped: ${unmappedDetail}).`,
          sourceLine: sourceText,
          proposedFix: mapped ? `Review "${normalizedCandidate}:${line}" and address: ${message}` : `Check the compiler log path/line "${originalFile}:${line}" against the manuscript files.`,
          mapped, originalFile,
        };
        compilerDiagnostics.push(diagnostic);
        continue;
      }
      const texErrorMatch = /^!\s*(.+)$/.exec(rawLine);
      if (texErrorMatch) {
        const nextLine = logIndex + 1 < logLines.length ? logLines[logIndex + 1] : "";
        const lineMatch = /^l\.(\d+)\s*(.*)$/.exec(nextLine);
        const message = texErrorMatch[1].trim();
        if (lineMatch) {
          const line = Number.parseInt(lineMatch[1], 10);
          const sourceText = lineTextAt(rootFile, line);
          const mapped = sourceText !== null;
          compilerDiagnostics.push({
            kind: "compiler-error", severity: "error", file: rootFile, line, column: null, target: null,
            message: mapped ? message : `${message} (unmapped: line ${line} is outside "${rootFile}").`,
            sourceLine: sourceText,
            proposedFix: mapped ? `Review "${rootFile}:${line}" and address: ${message}` : `Check TeX error line ${line} in "${rootFile}".`,
            mapped,
          });
        } else {
          compilerDiagnostics.push({
            kind: "compiler-error", severity: "error", file: null, line: null, column: null, target: null,
            message: `${message} (unmapped: no l.<line> location followed the TeX error).`,
            sourceLine: null,
            proposedFix: `Locate the TeX error in the build log and correct the source.`,
            mapped: false,
          });
        }
      }
    }
  }
  const mappedCompilerErrorCount = compilerDiagnostics.filter(item => item.kind === "compiler-error" && item.mapped).length;
  const unmappedCompilerErrorCount = compilerDiagnostics.filter(item => item.kind === "compiler-error" && !item.mapped).length;

  // SyncTeX mappings.
  const syncTexMapped: ManuscriptDiagnosticsReport["syncTex"] = [];
  const unmappedSyncTex: ManuscriptDiagnosticsReport["unmappedSyncTex"] = [];
  for (const record of syncTexInput ?? []) {
    const entry = fileMap.get(record.file);
    const lines = entry ? linesByFile.get(record.file) : undefined;
    if (!entry) {
      const reason = `Source file "${record.file}" is not in the manuscript files list.`;
      syncTexMapped.push({ ...record, column: record.column ?? null, valid: false, sourceText: null, reason });
      unmappedSyncTex.push({ page: record.page, x: record.x, y: record.y, file: record.file, line: record.line, reason });
    } else if (!lines || record.line < 1 || record.line > lines.length) {
      const reason = `Source line ${record.line} is outside "${record.file}" (${lines ? lines.length : 0} lines).`;
      syncTexMapped.push({ ...record, column: record.column ?? null, valid: false, sourceText: null, reason });
      unmappedSyncTex.push({ page: record.page, x: record.x, y: record.y, file: record.file, line: record.line, reason });
    } else {
      syncTexMapped.push({
        ...record, column: record.column ?? null, valid: true, sourceText: lines[record.line - 1] ?? "", reason: null,
      });
    }
  }

  // Build/PDF freshness.
  let buildReport: ManuscriptDiagnosticsReport["build"] = null;
  if (buildInput !== null) {
    const pdfInfo = buildInput.pdf ?? null;
    let freshPdf = false;
    let stalePdfVisible = false;
    const reasons: string[] = [];
    if (pdfInfo === null) {
      freshPdf = false;
      reasons.push("No PDF output was recorded for this build.");
      diagnostics.push({
        kind: "missing-pdf", severity: "warning", file: null, line: null, column: null, target: null,
        message: buildInput.status === "failed" ? "Build failed and no PDF output was recorded." : "Build succeeded but no PDF output was recorded.",
        sourceLine: null,
        proposedFix: "Build the manuscript and verify the PDF output before sharing it.",
      });
    } else {
      const produced = pdfInfo.producedByThisBuild === true;
      freshPdf = buildInput.status === "succeeded" && produced;
      if (freshPdf) {
        reasons.push(`PDF ${pdfInfo.path}${pdfInfo.revision ? ` revision ${pdfInfo.revision}` : ""} was produced by this successful build.`);
      } else {
        stalePdfVisible = true;
        if (buildInput.status === "failed") {
          const oldRevision = pdfInfo.previousRevision ?? pdfInfo.revision;
          reasons.push(`Build failed; ${oldRevision ? `older PDF revision "${oldRevision}" is still visible` : `PDF ${pdfInfo.path} is still visible`} and was not produced by a successful build.`);
        } else {
          reasons.push(`Build succeeded, but recorded PDF ${pdfInfo.path}${pdfInfo.revision ? ` revision "${pdfInfo.revision}"` : ""} was not produced by this build (stale visible output).`);
        }
        diagnostics.push({
          kind: "stale-pdf", severity: "warning", file: pdfInfo.path, line: null, column: null, target: pdfInfo.path,
          message: reasons[reasons.length - 1], sourceLine: null,
          proposedFix: "Rebuild the manuscript and verify a fresh PDF before sharing.",
        });
      }
      if (pdfInfo.previousRevision !== undefined || pdfInfo.previousDigest !== undefined) {
        reasons.push(`Previous PDF snapshot recorded${pdfInfo.previousRevision ? ` revision ${pdfInfo.previousRevision}` : ""}${pdfInfo.previousDigest ? ` digest ${pdfInfo.previousDigest}` : ""}.`);
      }
    }
    buildReport = {
      status: buildInput.status,
      pdf: pdfInfo === null ? null : {
        path: pdfInfo.path, revision: pdfInfo.revision ?? null, digest: pdfInfo.digest ?? null,
        producedByThisBuild: pdfInfo.producedByThisBuild !== false,
        previousRevision: pdfInfo.previousRevision ?? null, previousDigest: pdfInfo.previousDigest ?? null,
      },
      freshPdf, stalePdfVisible, reasons,
    };
  }

  const combinedDiagnostics: ManuscriptDiagnostic[] = [...diagnostics, ...compilerDiagnostics.map(item => ({
    kind: item.kind, severity: item.severity, file: item.file, line: item.line, column: item.column, target: item.target,
    message: item.message, sourceLine: item.sourceLine, proposedFix: item.proposedFix,
  }))];

  const diagnosticCounts: Record<string, number> = {};
  for (const diagnostic of combinedDiagnostics) diagnosticCounts[diagnostic.kind] = (diagnosticCounts[diagnostic.kind] ?? 0) + 1;
  const unreachableTexFiles = [...fileMap.values()].filter(entry => entry.kind === "tex" && !visited.has(entry.path)).map(entry => entry.path).sort();
  const missing = [...new Set(citationUses.filter(use => !use.resolved).map(use => use.key))].sort();
  const uniqueUsedKeys = [...new Set(citationUses.map(use => use.key))].sort();
  const texFileCount = [...fileMap.values()].filter(entry => entry.kind === "tex").length;
  const bibFileCount = [...fileMap.values()].filter(entry => entry.kind === "bib").length;
  const figureFileCount = [...fileMap.values()].filter(entry => entry.kind === "figure").length;
  const compilerErrorCount = compilerDiagnostics.filter(item => item.kind === "compiler-error").length;
  const compilerWarningCount = compilerDiagnostics.filter(item => item.kind === "compiler-warning").length;
  const summary: ManuscriptDiagnosticsReport["summary"] = {
    fileCount: fileMap.size, texFileCount, bibFileCount, figureFileCount,
    includedFileCount: includes.order.length, unreachableTexFileCount: unreachableTexFiles.length,
    labelCount: labelLocations.length,
    duplicateLabelCount: combinedDiagnostics.filter(item => item.kind === "duplicate-label").length,
    referenceCount: references.length,
    undefinedReferenceCount: references.filter(item => !item.resolved).length,
    citationUseCount: citationUses.length,
    missingCitationCount: missing.length,
    bibliographyFileCount: bibFileCount,
    figureReferenceCount: figures.length,
    missingFigureCount: figures.filter(item => !item.exists).length,
    compilerErrorCount, compilerWarningCount, mappedCompilerErrorCount, unmappedCompilerErrorCount,
    syncTexValidCount: syncTexMapped.filter(item => item.valid).length,
    syncTexUnmappedCount: unmappedSyncTex.length,
    buildStatus: buildReport?.status ?? null,
    freshPdf: buildReport === null ? null : buildReport.freshPdf,
    stalePdfVisible: buildReport?.stalePdfVisible ?? false,
    diagnosticCounts,
  };

  const findings: string[] = [];
  findings.push(`Multi-file manuscript diagnostics for root "${rootFile}" (${bibliographyEngine}): ${fileMap.size} file(s), ${includes.order.length} included TeX file(s), ${unreachableTexFiles.length} unreachable TeX file(s), ${labelLocations.length} label(s), ${references.length} reference(s), ${citationUses.length} citation use(s), ${figures.length} figure reference(s), ${compilerDiagnostics.length} compiler diagnostic(s), ${syncTexMapped.length} SyncTeX mapping(s).`);
  for (const diagnostic of combinedDiagnostics) {
    const location = diagnostic.file ? `${diagnostic.file}${diagnostic.line !== null ? `:${diagnostic.line}` : ""}${diagnostic.column !== null ? `:${diagnostic.column}` : ""}` : "unknown location";
    findings.push(`[${diagnostic.severity}] ${diagnostic.kind} at ${location}: ${diagnostic.message} Fix: ${diagnostic.proposedFix}`);
  }
  if (unreachableTexFiles.length > 0) findings.push(`TeX files not reachable from the root include graph: ${unreachableTexFiles.join(", ")}.`);
  if (missing.length > 0) findings.push(`Missing citation key(s): ${missing.join(", ")}.`);
  if (buildReport !== null) {
    findings.push(`Build status ${buildReport.status}: ${buildReport.freshPdf ? "fresh PDF" : "no fresh PDF"}${buildReport.stalePdfVisible ? "; an older/stale PDF is still visible" : ""}. ${buildReport.reasons.join(" ")}`);
  }
  if (combinedDiagnostics.length === 0 && buildReport === null && unmappedSyncTex.length === 0) findings.push("No manuscript diagnostics were found in the supplied files/compiler log/SyncTeX records.");

  return {
    version: 1, rootFile, bibliographyEngine,
    files: { count: fileMap.size, texFileCount, bibFileCount, figureFileCount, paths: [...fileMap.keys()].sort(), unreachableTexFiles },
    includeGraph: includes,
    labels: labelLocations,
    references,
    citations: { bibEntries, uses: citationUses, missing, totalUses: citationUses.length, uniqueUsedKeys },
    bibliography: { engine: bibliographyEngine, declarations: bibliographyDeclarations },
    figures,
    compilerDiagnostics,
    syncTex: syncTexMapped,
    unmappedSyncTex,
    build: buildReport,
    diagnostics: combinedDiagnostics,
    summary,
    executionAllowed: false,
    findings,
    formula: `Root TeX and included files are scanned after stripping unescaped % comments. \\input/\\include targets resolve relative to the including file (adding .tex when the target has no extension); missing targets and cycles produce diagnostics. Labels \\label{name} are collected across reachable files; a repeated label is a duplicate-label diagnostic at later occurrences, and \\ref/\\autoref/\\cref/\\Cref/\\eqref/\\pageref/\\nameref targets (comma-separated) without a matching label are undefined-reference diagnostics. BibTeX-style entries @type{key, are collected from all bib files; \\bibliography{a,b} resolves .bib files and \\addbibresource{file} declarations are reported with their engine; citation commands \\*cite* (optional args allowed, excluding nocite/style/set) missing from collected keys produce missing-citation diagnostics. \\includegraphics targets resolve relative to source/root and absent files produce missing-figure diagnostics. Compiler log lines matching file:line[:col]: error|warning: message map to a file/line when the file is listed and line exists, and TeX '! message' with a following 'l.<line>' maps to the root file; otherwise they are flagged unmapped. SyncTeX records map only when the source file is listed and line is within its line count. Build freshness requires status='succeeded' and pdf.producedByThisBuild=true; a failed build or non-fresh PDF still visible sets stalePdfVisible=true with a stale-pdf diagnostic.`,
    assumptions: [
      "Manuscript files, their texts, bibliography entries, compiler log and SyncTeX records are explicit caller-supplied data; the tool reads no project files, invokes no TeX/BibTeX/Biber compiler, parses a simplified TeX subset (line-based regexes after stripping unescaped % comments) and does not expand macros, conditionals, \\graphicspath, import subfiles or package behavior.",
      "Include paths resolve relative to the including file (with .tex append when extensionless), while bibliography declarations try the including directory then root and figure paths try including directory then root. Compiler file paths are matched against normalized listed paths exactly after stripping a leading ./; absolute or differently rooted log paths are reported unmapped rather than guessed.",
      "Bibliography entries are extracted from @type{key, patterns in kind='bib' files excluding @comment/@string/@preamble, and citations are resolved against the union of all collected keys regardless of engine; missing citations are reported for both BibTeX and Biber without claiming engine-specific processing succeeded.",
      "SyncTeX input is a list of already-decoded source positions; validation only checks file membership and line bounds and returns the source line text, not column-accurate glyph mapping. Build freshness/stale-PDF reporting is based solely on declared status/producedByThisBuild and does not inspect PDF bytes or timestamps.",
    ],
    exclusions: [
      "No LaTeX/BibTeX/Biber compilation, multi-pass reference resolution, SyncTeX binary parsing, PDF rendering, figure checksum inspection, TeX macro expansion or full grammar parsing is performed; regex extraction can miss unusual formatting, dynamic includes, generated .tex files not supplied, or commands layered inside macros.",
      "Duplicate-label and undefined-reference checks cover the supplied reachable TeX files only; labels generated by packages, citations inside included binary/verbatim content, cross-document xr/external references and conditional branches are outside scope, and unreachable TeX files are listed rather than parsed as part of the document.",
      "Compiler diagnostics are mapped from two documented log patterns only; complex multi-line LaTeX errors, warnings without file:line, BibTeX/Biber .blg logs, build-tool output and SyncTeX reverse/forward queries beyond supplied records are not reconstructed.",
      "The tool reports diagnostics and proposed fixes but never edits TeX/bibliography/figure files, rebuilds, deletes older PDFs or resolves missing citations/figures; proposed fixes are advisory text for author review.",
    ],
  };
}

export function manuscriptDiagnosticsTool(): AppTool {
  return {
    name: "app__run_manuscript_diagnostics",
    description:
      "Read-only multi-file manuscript diagnostics over explicit TeX/bib/figure file texts, compiler log and SyncTeX records. Traverses nested \\input/\\include from a root file, reports missing includes/cycles/unreachable chapters, duplicate labels, undefined references, missing bibliography files and citations (BibTeX and Biber), missing figures and generated-figure links; maps compiler errors/warnings and SyncTeX positions back to source file/line with proposed fixes; and flags a failed or non-fresh build whose older PDF is still visible. Never compiles, reads files or edits anything.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["rootFile", "files"],
      properties: {
        rootFile: { type: "string", minLength: 1 },
        bibliographyEngine: { type: "string", enum: ["bibtex", "biber"] },
        compilerLog: { type: "string" },
        files: {
          type: "array", minItems: 1, maxItems: 2000,
          items: {
            type: "object", additionalProperties: false, required: ["path"],
            properties: { path: { type: "string", minLength: 1 }, kind: { type: "string", enum: ["tex", "bib", "figure", "other"] }, text: { type: "string" }, generated: { type: "boolean" } },
          },
        },
        build: {
          type: "object", additionalProperties: false, required: ["status"],
          properties: {
            status: { type: "string", enum: ["succeeded", "failed"] },
            pdf: {
              type: "object", additionalProperties: false, required: ["path"],
              properties: {
                path: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 }, digest: { type: "string", minLength: 1 },
                producedByThisBuild: { type: "boolean" }, previousRevision: { type: "string", minLength: 1 }, previousDigest: { type: "string", minLength: 1 },
              },
            },
          },
        },
        syncTex: {
          type: "array", maxItems: 10000,
          items: {
            type: "object", additionalProperties: false, required: ["page", "x", "y", "file", "line"],
            properties: { page: { type: "integer", minimum: 1 }, x: { type: "number" }, y: { type: "number" }, file: { type: "string", minLength: 1 }, line: { type: "integer", minimum: 1 }, column: { type: "integer", minimum: 1 } },
          },
        },
      },
    },
    invoke: async (args) => evaluateManuscriptDiagnostics(args as unknown as ManuscriptDiagnosticsOptions),
  };
}
