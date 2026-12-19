/**
 * Python/native debug session planner over explicit debugpy/LLDB records
 * (pure, Electron-free; no processes attached, no debuggers launched, no
 * breakpoints set, no expressions evaluated, no processes detached or killed).
 *
 * Plans local attach with explicit user approval, symbol build/module/digest
 * identity checks, debugpy line breakpoints and LLDB line/function/pending-
 * library breakpoints, remaps line breakpoints across source edits while
 * preserving moved/deleted conflicts, verifies driver-first stop ordering and
 * explicitly shared native stack frames, gates expression evaluation under
 * user control and plans detach without killing user-owned processes.
 * Nothing is attached, evaluated, detached or executed.
 */
import type { AppTool } from "../chat/appTools";

export type DebugBreakpointAdapter = "debugpy" | "lldb";
export type DebugBreakpointKind = "line" | "function" | "pending-library";
export type DebugStopProcess = "python-driver" | "native-extension";
export type DebugFrameLanguage = "python" | "cpp";
const ADAPTERS: DebugBreakpointAdapter[] = ["debugpy", "lldb"];
const KINDS: DebugBreakpointKind[] = ["line", "function", "pending-library"];
const PROCESSES: DebugStopProcess[] = ["python-driver", "native-extension"];
const LANGUAGES: DebugFrameLanguage[] = ["python", "cpp"];

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const positiveInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) throw new Error(`${path} must be a positive integer.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/\/+/g, "/");
}
function baseName(value: string): string {
  const normalized = normalizePath(value);
  const index = normalized.lastIndexOf("/");
  return index < 0 ? normalized : normalized.slice(index + 1);
}
function libraryMatches(library: string, modulePath: string): boolean {
  const lib = normalizePath(library.trim());
  const mod = normalizePath(modulePath.trim());
  return mod === lib || baseName(mod) === lib || mod.endsWith("/" + lib) || lib.endsWith("/" + baseName(mod));
}

interface DiffOp { type: "equal" | "delete" | "insert"; text: string; oldLine: number; newLine: number; }
function mapLineThroughChange(beforeText: string, afterText: string, oldLine: number): {
  newLine: number; oldText: string; newText: string; changed: boolean; deleted: boolean;
} | null {
  const before = beforeText.split("\n");
  const after = afterText.split("\n");
  if (oldLine < 1 || oldLine > before.length) return null;
  const ops: DiffOp[] = [];
  if (beforeText === afterText) {
    for (let i = 0; i < before.length; i++) ops.push({ type: "equal", text: before[i], oldLine: i + 1, newLine: i + 1 });
  } else {
    let prefix = 0;
    while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
    let suffix = 0;
    while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
    const beforeMid = before.slice(prefix, before.length - suffix);
    const afterMid = after.slice(prefix, after.length - suffix);
    for (let i = 0; i < prefix; i++) ops.push({ type: "equal", text: before[i], oldLine: i + 1, newLine: i + 1 });
    let oldPos = prefix;
    let newPos = prefix;
    if (beforeMid.length * afterMid.length > 1_000_000) {
      for (const line of beforeMid) { ops.push({ type: "delete", text: line, oldLine: oldPos + 1, newLine: newPos + 1 }); oldPos++; }
      for (const line of afterMid) { ops.push({ type: "insert", text: line, oldLine: oldPos + 1, newLine: newPos + 1 }); newPos++; }
    } else if (beforeMid.length > 0 || afterMid.length > 0) {
      const n = beforeMid.length;
      const m = afterMid.length;
      const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) dp[i][j] = beforeMid[i] === afterMid[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (beforeMid[i] === afterMid[j]) {
          ops.push({ type: "equal", text: beforeMid[i], oldLine: oldPos + 1, newLine: newPos + 1 });
          i++; j++; oldPos++; newPos++;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
          ops.push({ type: "delete", text: beforeMid[i], oldLine: oldPos + 1, newLine: newPos + 1 });
          i++; oldPos++;
        } else {
          ops.push({ type: "insert", text: afterMid[j], oldLine: oldPos + 1, newLine: newPos + 1 });
          j++; newPos++;
        }
      }
      while (i < n) { ops.push({ type: "delete", text: beforeMid[i], oldLine: oldPos + 1, newLine: newPos + 1 }); i++; oldPos++; }
      while (j < m) { ops.push({ type: "insert", text: afterMid[j], oldLine: oldPos + 1, newLine: newPos + 1 }); j++; newPos++; }
    }
    for (let k = 0; k < suffix; k++) {
      ops.push({ type: "equal", text: before[before.length - suffix + k], oldLine: before.length - suffix + k + 1, newLine: after.length - suffix + k + 1 });
    }
  }
  // Determine mapping for oldLine, including replacement pairing in non-equal runs.
  let index = 0;
  let lastEqualNewLine = 1;
  while (index < ops.length) {
    const op = ops[index];
    if (op.type === "equal") {
      if (op.oldLine === oldLine) return { newLine: op.newLine, oldText: op.text, newText: op.text, changed: false, deleted: false };
      lastEqualNewLine = op.newLine;
      index++;
      continue;
    }
    const deletes: DiffOp[] = [];
    const inserts: DiffOp[] = [];
    while (index < ops.length && ops[index].type !== "equal") {
      if (ops[index].type === "delete") deletes.push(ops[index]);
      else inserts.push(ops[index]);
      index++;
    }
    const target = deletes.find(item => item.oldLine === oldLine);
    if (target !== undefined) {
      const deleteIndex = deletes.indexOf(target);
      const paired = inserts[deleteIndex] ?? inserts[inserts.length - 1] ?? null;
      const nextEqual = index < ops.length && ops[index].type === "equal" ? ops[index] : null;
      const newLine = paired !== null ? paired.newLine : (nextEqual !== null ? nextEqual.newLine : lastEqualNewLine + 1);
      return {
        newLine,
        oldText: target.text,
        newText: paired ? paired.text : "",
        changed: paired !== null && paired.text !== target.text,
        deleted: paired === null,
      };
    }
  }
  return null;
}

export interface DebugSourceMapping {
  available: boolean;
  file: string | null;
  beforeRevision: string | null;
  afterRevision: string | null;
  oldLine: number | null;
  newLine: number | null;
  moved: boolean | null;
  changed: boolean | null;
  deleted: boolean | null;
  oldText: string | null;
  newText: string | null;
  sourceRevisionMatchesBefore: boolean | null;
  reason: string | null;
}
export interface DebugBreakpointReport {
  id: string;
  adapter: DebugBreakpointAdapter;
  kind: DebugBreakpointKind;
  file: string | null;
  originalLine: number | null;
  newLine: number | null;
  function: string | null;
  library: string | null;
  symbol: string | null;
  sourceMapping: DebugSourceMapping | null;
  moved: boolean;
  pendingLibrary: boolean;
  pendingReason: string | null;
  readyToSet: boolean;
  resolved: false;
  status: "ready" | "moved" | "pending-library" | "conflict";
  issues: string[];
}
export interface DebugSharedFrame {
  key: string;
  function: string;
  module: string | null;
  buildId: string | null;
  address: string | null;
  nativeFrameId: string | null;
  driverStopSequence: number;
  nativeStopSequence: number;
  explanation: string;
}

export interface DebugSessionOptions {
  sessionId: string;
  attach: { method: "local-attach"; userApproved: boolean; host: string; port?: number };
  process: {
    owner: "user-owned" | "kkss-launched";
    driverPid: number;
    python: string;
    script: string;
    nativePid: number;
    nativeLoaded: boolean;
    nativeModulePath: string;
    nativeBuildId: string;
    symbolsPath?: string;
    symbolsDigest?: string;
  };
  expected: { modulePath: string; buildId: string; symbolsDigest?: string };
  breakpoints: Array<{
    id: string; adapter: DebugBreakpointAdapter; kind?: DebugBreakpointKind;
    file?: string; line?: number; function?: string; library?: string; sourceRevision?: string;
  }>;
  sources?: Array<{ file: string; beforeRevision: string; afterRevision: string; beforeText: string; afterText: string }>;
  stops?: Array<{
    sequence: number; process: DebugStopProcess; pid: number; thread?: string;
    frames: Array<{
      function: string; file?: string; line?: number; language: DebugFrameLanguage;
      module?: string; buildId?: string; address?: string; nativeFrameId?: string;
    }>;
  }>;
  expressions?: Array<{ expression: string; language: DebugFrameLanguage; userApproved: boolean }>;
  detach?: { requested: boolean; userApproved: boolean; killOnDetach?: boolean };
}

export interface DebugSessionReport {
  version: 1;
  sessionId: string;
  attachPlan: {
    method: "local-attach"; host: string; port: number | null; targetOwner: "user-owned" | "kkss-launched";
    driverPid: number; nativePid: number; python: string; script: string;
    requiresUserApproval: true; userApproved: boolean; readyForUserApproval: boolean;
    attached: false; executed: false; note: string;
  };
  symbolCheck: {
    expected: { modulePath: string; buildId: string; symbolsDigest: string | null };
    observed: {
      nativeLoaded: boolean; modulePath: string; buildId: string;
      symbolsPath: string | null; symbolsDigest: string | null;
    };
    state: "verified" | "mismatch" | "pending-load";
    matched: boolean;
    modulePathMatches: boolean | null;
    buildIdMatches: boolean | null;
    symbolsDigestMatches: boolean | null;
    issues: string[];
  };
  breakpoints: DebugBreakpointReport[];
  stops: {
    ordered: Array<{ sequence: number; process: DebugStopProcess; pid: number; thread: string | null; frameCount: number }>;
    firstProcess: DebugStopProcess | null;
    driverFirst: boolean;
    driverStopSequences: number[];
    nativeStopSequences: number[];
    nativeStoppedAfterDriver: boolean;
    sharedFrames: DebugSharedFrame[];
    issues: string[];
  } | null;
  expressions: Array<{
    expression: string; language: DebugFrameLanguage; requiresUserApproval: true; userApproved: boolean;
    allowed: boolean; evaluated: false; state: "awaiting-user-approval" | "awaiting-user-execution"; reason: string;
  }>;
  detachPlan: {
    requested: boolean; userApproved: boolean; requiresUserApproval: true; readyToDetach: boolean;
    processOwner: "user-owned" | "kkss-launched"; target: { driverPid: number; nativePid: number };
    killOnDetachRequested: boolean; wouldKillUserOwnedProcess: false; killProcess: false;
    executed: false; note: string; issues: string[];
  } | null;
  summary: {
    breakpoints: number; readyBreakpoints: number; movedBreakpoints: number; pendingLibraryBreakpoints: number;
    deletedBreakpoints: number; expressions: number; approvedExpressions: number;
    sharedFrameCount: number; stopCount: number; blockerCount: number;
  };
  status: "ready" | "awaiting-library-load" | "awaiting-user-control" | "conflicts";
  blockers: string[];
  requiresReview: true; applied: false; executed: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateDebugSession(options: DebugSessionOptions): DebugSessionReport {
  if (!isObject(options)) throw new Error("Debug-session arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  const sessionId = nonEmpty(opts.sessionId, "sessionId", 200);
  if (!isObject(opts.attach)) throw new Error("attach must be an object.");
  if (opts.attach.method !== "local-attach") throw new Error('attach.method must be "local-attach".');
  const attachInput = {
    method: "local-attach" as const,
    userApproved: boolean(opts.attach.userApproved, "attach.userApproved"),
    host: nonEmpty(opts.attach.host, "attach.host", 300),
    port: opts.attach.port === undefined ? null : positiveInteger(opts.attach.port, "attach.port"),
  };
  if (!isObject(opts.process)) throw new Error("process must be an object.");
  const pr = opts.process;
  if (pr.owner !== "user-owned" && pr.owner !== "kkss-launched") throw new Error("process.owner must be user-owned or kkss-launched.");
  const process = {
    owner: pr.owner as "user-owned" | "kkss-launched",
    driverPid: positiveInteger(pr.driverPid, "process.driverPid"),
    python: nonEmpty(pr.python, "process.python", 1000),
    script: nonEmpty(pr.script, "process.script", 1000),
    nativePid: positiveInteger(pr.nativePid, "process.nativePid"),
    nativeLoaded: boolean(pr.nativeLoaded, "process.nativeLoaded"),
    nativeModulePath: nonEmpty(pr.nativeModulePath, "process.nativeModulePath", 1000),
    nativeBuildId: nonEmpty(pr.nativeBuildId, "process.nativeBuildId", 300),
    symbolsPath: optionalString(pr.symbolsPath, "process.symbolsPath", 1000),
    symbolsDigest: optionalString(pr.symbolsDigest, "process.symbolsDigest", 300),
  };
  if (!isObject(opts.expected)) throw new Error("expected must be an object.");
  const expected = {
    modulePath: nonEmpty(opts.expected.modulePath, "expected.modulePath", 1000),
    buildId: nonEmpty(opts.expected.buildId, "expected.buildId", 300),
    symbolsDigest: optionalString(opts.expected.symbolsDigest, "expected.symbolsDigest", 300),
  };

  if (!Array.isArray(opts.breakpoints) || opts.breakpoints.length > 200) throw new Error("breakpoints must be an array of up to 200 entries.");
  const breakpointsInput: Array<{
    id: string; adapter: DebugBreakpointAdapter; kind: DebugBreakpointKind;
    file: string | null; line: number | null; function: string | null; library: string | null; sourceRevision: string | null;
  }> = [];
  const breakpointIds = new Set<string>();
  for (let index = 0; index < opts.breakpoints.length; index++) {
    const raw = opts.breakpoints[index];
    const path = `breakpoints[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (breakpointIds.has(id)) throw new Error(`Duplicate breakpoint id "${id}".`);
    breakpointIds.add(id);
    if (!ADAPTERS.includes(raw.adapter as DebugBreakpointAdapter)) throw new Error(`${path}.adapter must be debugpy or lldb.`);
    const adapter = raw.adapter as DebugBreakpointAdapter;
    const file = optionalString(raw.file, `${path}.file`, 1000);
    const line = raw.line === undefined || raw.line === null ? null : positiveInteger(raw.line, `${path}.line`);
    const fn = optionalString(raw.function, `${path}.function`, 500);
    const library = optionalString(raw.library, `${path}.library`, 500);
    let kind: DebugBreakpointKind;
    if (raw.kind === undefined) {
      if (adapter === "debugpy") kind = "line";
      else if (file !== null && line !== null) kind = "line";
      else if (fn !== null) kind = "function";
      else if (library !== null) kind = "pending-library";
      else throw new Error(`${path} lldb breakpoint requires line/file, function or pending-library details.`);
    } else {
      if (!KINDS.includes(raw.kind as DebugBreakpointKind)) throw new Error(`${path}.kind must be line, function or pending-library.`);
      kind = raw.kind as DebugBreakpointKind;
    }
    if (adapter === "debugpy") {
      if (kind !== "line") throw new Error(`${path}: debugpy breakpoint kind must be line.`);
      if (file === null || line === null) throw new Error(`${path}: debugpy line breakpoint requires file and line.`);
      if (fn !== null || library !== null) throw new Error(`${path}: debugpy breakpoint must not declare function or library.`);
    } else if (kind === "line") {
      if (file === null || line === null) throw new Error(`${path}: lldb line breakpoint requires file and line.`);
    } else if (kind === "function") {
      if (fn === null) throw new Error(`${path}: lldb function breakpoint requires function.`);
    } else if (fn === null || library === null) {
      throw new Error(`${path}: lldb pending-library breakpoint requires function and library.`);
    }
    breakpointsInput.push({
      id, adapter, kind, file, line, function: fn, library, sourceRevision: optionalString(raw.sourceRevision, `${path}.sourceRevision`, 300),
    });
  }

  const sources = new Map<string, { file: string; beforeRevision: string; afterRevision: string; beforeText: string; afterText: string }>();
  if (opts.sources !== undefined) {
    if (!Array.isArray(opts.sources) || opts.sources.length > 200) throw new Error("sources must be an array of up to 200 entries.");
    for (let index = 0; index < opts.sources.length; index++) {
      const raw = opts.sources[index];
      const path = `sources[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const file = nonEmpty(raw.file, `${path}.file`, 1000);
      if (sources.has(file)) throw new Error(`Duplicate source snapshot file "${file}".`);
      const beforeRevision = nonEmpty(raw.beforeRevision, `${path}.beforeRevision`, 300);
      const afterRevision = nonEmpty(raw.afterRevision, `${path}.afterRevision`, 300);
      if (typeof raw.beforeText !== "string") throw new Error(`${path}.beforeText must be a string.`);
      if (raw.beforeText.length > 2_000_000) throw new Error(`${path}.beforeText is limited to 2000000 characters.`);
      if (typeof raw.afterText !== "string") throw new Error(`${path}.afterText must be a string.`);
      if (raw.afterText.length > 2_000_000) throw new Error(`${path}.afterText is limited to 2000000 characters.`);
      sources.set(file, { file, beforeRevision, afterRevision, beforeText: raw.beforeText, afterText: raw.afterText });
    }
  }

  type ParsedFrame = {
    function: string; file: string | null; line: number | null; language: DebugFrameLanguage;
    module: string | null; buildId: string | null; address: string | null; nativeFrameId: string | null;
  };
  type ParsedStop = { sequence: number; process: DebugStopProcess; pid: number; thread: string | null; frames: ParsedFrame[] };
  let stopsInput: ParsedStop[] | null = null;
  if (opts.stops !== undefined) {
    if (!Array.isArray(opts.stops) || opts.stops.length < 1 || opts.stops.length > 100) throw new Error("stops must be an array of 1 to 100 entries.");
    const seqs = new Set<number>();
    stopsInput = [];
    for (let index = 0; index < opts.stops.length; index++) {
      const raw = opts.stops[index];
      const path = `stops[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      const sequence = positiveInteger(raw.sequence, `${path}.sequence`);
      if (seqs.has(sequence)) throw new Error(`Duplicate stop sequence ${sequence}.`);
      seqs.add(sequence);
      if (!PROCESSES.includes(raw.process as DebugStopProcess)) throw new Error(`${path}.process must be python-driver or native-extension.`);
      const pid = positiveInteger(raw.pid, `${path}.pid`);
      const thread = optionalString(raw.thread, `${path}.thread`, 200);
      if (!Array.isArray(raw.frames) || raw.frames.length < 1 || raw.frames.length > 2000) throw new Error(`${path}.frames must be an array of 1 to 2000 entries.`);
      const frames: ParsedFrame[] = raw.frames.map((rawFrame, frameIndex): ParsedFrame => {
        const framePath = `${path}.frames[${frameIndex}]`;
        if (!isObject(rawFrame)) throw new Error(`${framePath} must be an object.`);
        if (!LANGUAGES.includes(rawFrame.language as DebugFrameLanguage)) throw new Error(`${framePath}.language must be python or cpp.`);
        const lineValue = rawFrame.line === undefined || rawFrame.line === null ? null : positiveInteger(rawFrame.line, `${framePath}.line`);
        return {
          function: nonEmpty(rawFrame.function, `${framePath}.function`, 500),
          file: optionalString(rawFrame.file, `${framePath}.file`, 1000),
          line: lineValue,
          language: rawFrame.language as DebugFrameLanguage,
          module: optionalString(rawFrame.module, `${framePath}.module`, 1000),
          buildId: optionalString(rawFrame.buildId, `${framePath}.buildId`, 300),
          address: optionalString(rawFrame.address, `${framePath}.address`, 100),
          nativeFrameId: optionalString(rawFrame.nativeFrameId, `${framePath}.nativeFrameId`, 300),
        };
      });
      stopsInput.push({ sequence, process: raw.process as DebugStopProcess, pid, thread, frames });
    }
  }

  let expressionsInput: Array<{ expression: string; language: DebugFrameLanguage; userApproved: boolean }> = [];
  if (opts.expressions !== undefined) {
    if (!Array.isArray(opts.expressions) || opts.expressions.length > 200) throw new Error("expressions must be an array of up to 200 entries.");
    expressionsInput = opts.expressions.map((raw, index) => {
      const path = `expressions[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      if (!LANGUAGES.includes(raw.language as DebugFrameLanguage)) throw new Error(`${path}.language must be python or cpp.`);
      return {
        expression: nonEmpty(raw.expression, `${path}.expression`, 2000),
        language: raw.language as DebugFrameLanguage,
        userApproved: boolean(raw.userApproved, `${path}.userApproved`),
      };
    });
  }

  let detachInput: { requested: boolean; userApproved: boolean; killOnDetach: boolean } | null = null;
  if (opts.detach !== undefined) {
    if (!isObject(opts.detach)) throw new Error("detach must be an object.");
    detachInput = {
      requested: boolean(opts.detach.requested, "detach.requested"),
      userApproved: boolean(opts.detach.userApproved, "detach.userApproved"),
      killOnDetach: opts.detach.killOnDetach === undefined ? false : boolean(opts.detach.killOnDetach, "detach.killOnDetach"),
    };
  }

  // Symbol identity.
  const symbolIssues: string[] = [];
  const modulePathMatches = process.nativeLoaded ? normalizePath(process.nativeModulePath) === normalizePath(expected.modulePath) : null;
  const buildIdMatches = process.nativeLoaded ? process.nativeBuildId === expected.buildId : null;
  let symbolsDigestMatches: boolean | null = null;
  if (expected.symbolsDigest !== null) {
    if (process.symbolsDigest === null) {
      symbolsDigestMatches = false;
      if (process.nativeLoaded) symbolIssues.push(`Native symbols digest was not reported (expected "${expected.symbolsDigest}").`);
      else symbolIssues.push(`Native symbols digest "${expected.symbolsDigest}" cannot be checked until the extension loads.`);
    } else {
      symbolsDigestMatches = process.symbolsDigest === expected.symbolsDigest;
      if (!symbolsDigestMatches && process.nativeLoaded) symbolIssues.push(`Native symbols digest "${process.symbolsDigest}" does not match expected "${expected.symbolsDigest}".`);
    }
  }
  if (!process.nativeLoaded) {
    symbolIssues.push(`Native extension library is not loaded yet; symbol identity verification for "${expected.modulePath}" is pending.`);
  } else {
    if (modulePathMatches === false) symbolIssues.push(`Loaded module path "${process.nativeModulePath}" does not match expected "${expected.modulePath}".`);
    if (buildIdMatches === false) symbolIssues.push(`Loaded module buildId "${process.nativeBuildId}" does not match expected "${expected.buildId}".`);
  }
  const symbolState: "verified" | "mismatch" | "pending-load" = !process.nativeLoaded
    ? "pending-load"
    : modulePathMatches === true && buildIdMatches === true && symbolsDigestMatches !== false ? "verified" : "mismatch";
  const symbolMatched = symbolState === "verified";

  // Breakpoints.
  const blockers: string[] = [];
  const breakpoints: DebugBreakpointReport[] = [];
  for (const bp of breakpointsInput) {
    const issues: string[] = [];
    let sourceMapping: DebugSourceMapping | null = null;
    let newLine = bp.line;
    let moved = false;
    let deleted = false;
    if (bp.file !== null && bp.line !== null) {
      const snapshot = sources.get(bp.file) ?? null;
      if (snapshot === null) {
        sourceMapping = {
          available: false, file: bp.file, beforeRevision: null, afterRevision: null, oldLine: bp.line, newLine: bp.line,
          moved: false, changed: null, deleted: null, oldText: null, newText: null,
          sourceRevisionMatchesBefore: bp.sourceRevision === null ? null : false, reason: `No before/after source snapshot supplied for "${bp.file}"; line mapping not performed.`,
        };
      } else {
        const mapped = mapLineThroughChange(snapshot.beforeText, snapshot.afterText, bp.line);
        if (mapped === null) {
          newLine = null;
          issues.push(`Breakpoint line ${bp.line} is outside the source snapshot "${bp.file}" (${snapshot.beforeText.split("\n").length} line(s)).`);
          sourceMapping = {
            available: false, file: bp.file, beforeRevision: snapshot.beforeRevision, afterRevision: snapshot.afterRevision,
            oldLine: bp.line, newLine: null, moved: false, changed: null, deleted: null, oldText: null, newText: null,
            sourceRevisionMatchesBefore: bp.sourceRevision === null ? null : bp.sourceRevision === snapshot.beforeRevision,
            reason: `Line ${bp.line} is outside source snapshot "${bp.file}".`,
          };
        } else {
          newLine = mapped.newLine;
          moved = mapped.newLine !== bp.line || mapped.deleted;
          deleted = mapped.deleted;
          if (deleted) issues.push(`Breakpoint line ${bp.line} was deleted in the source edit; re-anchor the breakpoint.`);
          sourceMapping = {
            available: true, file: bp.file, beforeRevision: snapshot.beforeRevision, afterRevision: snapshot.afterRevision,
            oldLine: bp.line, newLine: mapped.newLine, moved, changed: mapped.changed, deleted: mapped.deleted,
            oldText: mapped.oldText, newText: mapped.newText,
            sourceRevisionMatchesBefore: bp.sourceRevision === null ? null : bp.sourceRevision === snapshot.beforeRevision,
            reason: mapped.deleted ? "Line was deleted in the after source snapshot." : null,
          };
        }
      }
    }
    let pendingLibrary = false;
    let pendingReason: string | null = null;
    let readyToSet = issues.length === 0;
    if (bp.adapter === "lldb") {
      if (bp.kind === "pending-library") {
        const loadedMatches = process.nativeLoaded && bp.library !== null && libraryMatches(bp.library, process.nativeModulePath);
        if (!process.nativeLoaded) {
          pendingLibrary = true;
          pendingReason = `Native extension is not loaded yet; LLDB pending library breakpoint for "${bp.library}" awaits load.`;
        } else if (!loadedMatches) {
          pendingLibrary = true;
          pendingReason = `Loaded module "${baseName(process.nativeModulePath)}" does not match requested library "${bp.library}"; pending library breakpoint awaits that library.`;
        }
        if (loadedMatches && symbolState === "mismatch") {
          issues.push(`Symbol identity mismatch for native breakpoint "${bp.id}": ${symbolIssues.filter(issue => !issue.includes("pending")).join(" ")}`.trim());
          readyToSet = false;
        }
      } else {
        if (symbolState === "pending-load") issues.push(`Native module is not loaded yet; native breakpoint "${bp.id}" cannot be resolved.`);
        if (symbolState === "mismatch") issues.push(`Symbol identity mismatch for native breakpoint "${bp.id}": ${symbolIssues.join(" ")}`);
        if (issues.length > 0) readyToSet = false;
      }
    }
    let status: DebugBreakpointReport["status"];
    if (issues.length > 0) status = "conflict";
    else if (pendingLibrary) status = "pending-library";
    else if (moved) status = "moved";
    else status = "ready";
    if (status === "conflict") readyToSet = false;
    const report: DebugBreakpointReport = {
      id: bp.id, adapter: bp.adapter, kind: bp.kind, file: bp.file, originalLine: bp.line, newLine,
      function: bp.function, library: bp.library, symbol: bp.function ?? null,
      sourceMapping, moved, pendingLibrary, pendingReason, readyToSet, resolved: false, status, issues,
    };
    breakpoints.push(report);
    for (const issue of issues) blockers.push(`Breakpoint "${bp.id}": ${issue}`);
  }

  // Stops / shared frames.
  let stopsReport: DebugSessionReport["stops"] = null;
  if (stopsInput !== null) {
    const ordered = [...stopsInput].sort((a, b) => a.sequence - b.sequence);
    const issues: string[] = [];
    const driverStops = ordered.filter(stop => stop.process === "python-driver");
    const nativeStops = ordered.filter(stop => stop.process === "native-extension");
    const firstProcess = ordered[0]?.process ?? null;
    const driverFirst = firstProcess === "python-driver";
    if (!driverFirst) issues.push(`First stop is in ${firstProcess ?? "none"}; stop first in the Python driver before the bound native process.`);
    const firstDriverSequence = driverStops.length > 0 ? driverStops[0].sequence : null;
    const nativeStoppedAfterDriver = firstDriverSequence !== null && nativeStops.some(stop => stop.sequence > firstDriverSequence);
    if (driverStops.length === 0) issues.push("No stop recorded in the Python driver (debugpy).");
    if (nativeStops.length === 0) issues.push("No stop recorded in the bound native process (LLDB).");
    else if (firstDriverSequence !== null && !nativeStoppedAfterDriver) issues.push("Bound native process stop was not recorded after the Python driver stop.");
    for (const stop of ordered) {
      const expectedPid = stop.process === "python-driver" ? process.driverPid : process.nativePid;
      if (stop.pid !== expectedPid) issues.push(`Stop sequence ${stop.sequence} reports pid ${stop.pid} for ${stop.process}, expected ${expectedPid}.`);
    }
    const driverNativeFrames = new Map<string, { sequence: number; frame: ParsedFrame }>();
    const frameKey = (frame: { function: string; language: DebugFrameLanguage; module?: string | null; buildId?: string | null; address?: string | null; nativeFrameId?: string | null }): string | null => {
      if (frame.language !== "cpp") return null;
      if (frame.nativeFrameId) return `id:${frame.nativeFrameId}`;
      if (frame.module && frame.buildId) return `frame:${frame.module}\u0000${frame.buildId}\u0000${frame.function}\u0000${frame.address ?? ""}`;
      return null;
    };
    for (const stop of ordered) {
      if (stop.process !== "python-driver") continue;
      for (const frame of stop.frames) {
        const key = frameKey(frame);
        if (key !== null && !driverNativeFrames.has(key)) driverNativeFrames.set(key, { sequence: stop.sequence, frame });
      }
    }
    const sharedByKey = new Map<string, DebugSharedFrame>();
    for (const stop of ordered) {
      if (stop.process !== "native-extension") continue;
      for (const frame of stop.frames) {
        const key = frameKey(frame);
        if (key === null || sharedByKey.has(key)) continue;
        const driver = driverNativeFrames.get(key);
        if (!driver) continue;
        const module = frame.module ?? driver.frame.module ?? null;
        const buildId = frame.buildId ?? driver.frame.buildId ?? null;
        const address = frame.address ?? driver.frame.address ?? null;
        const nativeFrameId = frame.nativeFrameId ?? driver.frame.nativeFrameId ?? null;
        sharedByKey.set(key, {
          key, function: frame.function, module, buildId, address, nativeFrameId,
          driverStopSequence: driver.sequence, nativeStopSequence: stop.sequence,
          explanation: `Explicit shared native stack frame "${frame.function}"${module ? ` in module "${module}"` : ""}${buildId ? ` (buildId "${buildId}")` : ""}${address ? ` at address ${address}` : ""}${nativeFrameId ? ` [frame ${nativeFrameId}]` : ""}: debugpy reports it at Python-driver stop #${driver.sequence} and LLDB reports the same loaded frame at bound-process stop #${stop.sequence}; both debuggers observe one loaded library frame, not duplicate copies.`,
        });
      }
    }
    const sharedFrames = Array.from(sharedByKey.values()).sort((a, b) => a.key.localeCompare(b.key));
    stopsReport = {
      ordered: ordered.map(stop => ({ sequence: stop.sequence, process: stop.process, pid: stop.pid, thread: stop.thread, frameCount: stop.frames.length })),
      firstProcess, driverFirst, driverStopSequences: driverStops.map(stop => stop.sequence),
      nativeStopSequences: nativeStops.map(stop => stop.sequence), nativeStoppedAfterDriver, sharedFrames, issues,
    };
    for (const issue of issues) blockers.push(`Stops: ${issue}`);
  }

  // Expressions.
  const expressions: DebugSessionReport["expressions"] = expressionsInput.map(item => ({
    expression: item.expression, language: item.language, requiresUserApproval: true, userApproved: item.userApproved,
    allowed: item.userApproved, evaluated: false,
    state: item.userApproved ? "awaiting-user-execution" : "awaiting-user-approval",
    reason: item.userApproved
      ? "Expression evaluation is under user control and was not executed by this planner."
      : "Expression evaluation awaits explicit user approval before any debugger evaluates it.",
  }));

  // Detach.
  const detachIssues: string[] = [];
  let detachPlan: DebugSessionReport["detachPlan"] = null;
  if (detachInput !== null) {
    if (detachInput.killOnDetach && process.owner === "user-owned") {
      detachIssues.push("Detach must not kill a user-owned process; killOnDetach is refused for owner user-owned.");
    }
    const readyToDetach = detachInput.requested && detachInput.userApproved && detachIssues.length === 0;
    detachPlan = {
      requested: detachInput.requested, userApproved: detachInput.userApproved, requiresUserApproval: true, readyToDetach,
      processOwner: process.owner, target: { driverPid: process.driverPid, nativePid: process.nativePid },
      killOnDetachRequested: detachInput.killOnDetach, wouldKillUserOwnedProcess: false, killProcess: false,
      executed: false, issues: detachIssues,
      note: process.owner === "user-owned"
        ? "Detach leaves the user-owned process running; the planner never kills or attaches to processes."
        : "Detach leaves the bound process state to its owner; the planner never detaches, kills or attaches to processes.",
    };
    for (const issue of detachIssues) blockers.push(`Detach: ${issue}`);
  }

  const attachIssues: string[] = [];
  if (!attachInput.userApproved) attachIssues.push("Local attach awaits explicit user approval.");
  const attachPlan: DebugSessionReport["attachPlan"] = {
    method: "local-attach", host: attachInput.host, port: attachInput.port, targetOwner: process.owner,
    driverPid: process.driverPid, nativePid: process.nativePid, python: process.python, script: process.script,
    requiresUserApproval: true, userApproved: attachInput.userApproved, readyForUserApproval: attachInput.userApproved,
    attached: false, executed: false,
    note: attachInput.userApproved
      ? "User approved local attach; attach remains a user-controlled action and was not executed by this planner."
      : "Local attach requires explicit user approval before debugpy/LLDB attach; nothing was attached.",
  };

  const symbolCheck = {
    expected, observed: {
      nativeLoaded: process.nativeLoaded, modulePath: process.nativeModulePath, buildId: process.nativeBuildId,
      symbolsPath: process.symbolsPath, symbolsDigest: process.symbolsDigest,
    },
    state: symbolState, matched: symbolMatched, modulePathMatches, buildIdMatches, symbolsDigestMatches, issues: symbolIssues,
  };

  const summary = {
    breakpoints: breakpoints.length,
    readyBreakpoints: breakpoints.filter(bp => bp.readyToSet).length,
    movedBreakpoints: breakpoints.filter(bp => bp.moved).length,
    pendingLibraryBreakpoints: breakpoints.filter(bp => bp.pendingLibrary).length,
    deletedBreakpoints: breakpoints.filter(bp => bp.sourceMapping?.deleted === true).length,
    expressions: expressions.length,
    approvedExpressions: expressions.filter(item => item.userApproved).length,
    sharedFrameCount: stopsReport?.sharedFrames.length ?? 0,
    stopCount: stopsReport?.ordered.length ?? 0,
    blockerCount: blockers.length,
  };
  const hasPendingLibrary = breakpoints.some(bp => bp.pendingLibrary) || symbolState === "pending-load";
  const needsUserControl = !attachInput.userApproved || expressions.some(item => !item.userApproved) || (detachInput !== null && detachInput.requested && !detachInput.userApproved);
  const status: DebugSessionReport["status"] = blockers.length > 0
    ? "conflicts"
    : hasPendingLibrary ? "awaiting-library-load"
      : needsUserControl ? "awaiting-user-control"
        : "ready";

  const findings: string[] = [];
  findings.push(`Debug session "${sessionId}" (${process.owner}, python driver pid ${process.driverPid}, native pid ${process.nativePid}): attach ${attachInput.method} to ${attachInput.host}${attachInput.port ? `:${attachInput.port}` : ""} userApproved=${attachInput.userApproved}; symbol identity ${symbolState} (module path ${modulePathMatches ?? "n/a"}, buildId ${buildIdMatches ?? "n/a"}, symbols digest ${symbolsDigestMatches ?? "n/a"}); ${breakpoints.length} breakpoint(s) (${summary.readyBreakpoints} ready, ${summary.movedBreakpoints} moved, ${summary.pendingLibraryBreakpoints} pending-library, ${summary.deletedBreakpoints} deleted); ${summary.sharedFrameCount} shared frame(s); status ${status}.`);
  findings.push(`Attach plan: target owner ${process.owner}, driver pid ${process.driverPid}, native pid ${process.nativePid}, python "${process.python}", script "${process.script}", host "${attachInput.host}"${attachInput.port ? `, port ${attachInput.port}` : ""}; requiresUserApproval=true, userApproved=${attachInput.userApproved}, attached=false, executed=false. ${attachPlan.note}`);
  for (const issue of attachIssues) findings.push(`Attach note: ${issue}`);
  for (const issue of symbolIssues) findings.push(`Symbol check: ${issue}`);
  for (const bp of breakpoints) {
    const mapping = bp.sourceMapping;
    findings.push(`Breakpoint "${bp.id}" (${bp.adapter}/${bp.kind}): status ${bp.status}, file ${bp.file ?? "none"}, original line ${bp.originalLine ?? "none"} -> new line ${bp.newLine ?? "none"}, moved=${bp.moved}, pendingLibrary=${bp.pendingLibrary}, readyToSet=${bp.readyToSet}, resolved=false${mapping?.available ? `, source ${mapping.beforeRevision}->${mapping.afterRevision} changed=${mapping.changed} deleted=${mapping.deleted}` : mapping ? `, source mapping unavailable: ${mapping.reason}` : ""}.`);
    if (mapping?.deleted) findings.push(`Source edit removed breakpoint "${bp.id}" line ${mapping.oldLine} ("${mapping.oldText}") in "${mapping.file}"; re-anchor required.`);
    if (mapping?.available && mapping.moved && !mapping.deleted) findings.push(`Source edit moved breakpoint "${bp.id}" in "${mapping.file}" from line ${mapping.oldLine} to line ${mapping.newLine} (before "${mapping.beforeRevision}" -> after "${mapping.afterRevision}").`);
    if (bp.pendingReason) findings.push(`Pending library breakpoint "${bp.id}": ${bp.pendingReason}`);
    for (const issue of bp.issues) findings.push(`Breakpoint issue "${bp.id}": ${issue}`);
  }
  if (stopsReport !== null) {
    findings.push(`Stops: ${stopsReport.ordered.map(stop => `#${stop.sequence}:${stop.process}@pid${stop.pid}`).join(", ")}; driverFirst=${stopsReport.driverFirst}, nativeStoppedAfterDriver=${stopsReport.nativeStoppedAfterDriver}, sharedFrames=${stopsReport.sharedFrames.length}.`);
    for (const shared of stopsReport.sharedFrames) findings.push(`Shared frame: ${shared.explanation}`);
    for (const issue of stopsReport.issues) findings.push(`Stop issue: ${issue}`);
  }
  for (const expression of expressions) {
    findings.push(`Expression (${expression.language}) "${expression.expression}": userApproved=${expression.userApproved}, allowed=${expression.allowed}, evaluated=false, state ${expression.state}. ${expression.reason}`);
  }
  if (detachPlan !== null) {
    findings.push(`Detach plan: requested=${detachPlan.requested}, userApproved=${detachPlan.userApproved}, readyToDetach=${detachPlan.readyToDetach}, processOwner=${detachPlan.processOwner}, target driver pid ${detachPlan.target.driverPid} / native pid ${detachPlan.target.nativePid}, killOnDetachRequested=${detachPlan.killOnDetachRequested}, wouldKillUserOwnedProcess=false, killProcess=false, executed=false. ${detachPlan.note}`);
    for (const issue of detachPlan.issues) findings.push(`Detach issue: ${issue}`);
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only plan: attach, breakpoint setting, expression evaluation, detach and process control remain user actions; nothing was attached, resolved, evaluated, detached or killed (requiresReview=true, applied=false, executed=false, executionAllowed=false).");

  return {
    version: 1, sessionId, attachPlan, symbolCheck, breakpoints, stops: stopsReport, expressions, detachPlan, summary, status, blockers,
    requiresReview: true, applied: false, executed: false, executionAllowed: false,
    findings,
    formula: `Local attach requires method "local-attach" and userApproved for user control; attachPlan is never executed. Symbol identity compares process.nativeModulePath and expected.modulePath after slash normalization, process.nativeBuildId and expected.buildId, and optional expected.symbolsDigest against process.symbolsDigest; when nativeLoaded=false state is pending-load (issues note pending verification), otherwise state is verified only when both path/buildId match and symbolsDigestMatches !== false (missing observed digest with expected digest is false plus issue), else mismatch. Breakpoints: debugpy supports line kind requiring file+positive line (no function/library); lldb supports line (file+line), function (function), pending-library (function+library). For any line breakpoint with a matching sources file, lines are mapped through beforeText->afterText via LCS equal/delete/insert operations (middle product >1,000,000 collapses to delete-all+insert-all): non-equal runs pair deletes and inserts in order, mapping each delete to its paired insert's newLine or the next equal newLine/last newLine+1 with deleted=true when unpaired; moved = newLine != oldLine or deleted; changed = paired text differs; deleted and out-of-range lines add breakpoint issues (blockers) and readyToSet=false. Source mapping reports before/after revisions and sourceRevisionMatchesBefore (null when sourceRevision omitted, false if no snapshot). lldb pending-library breakpoints are pendingLibrary=true when nativeLoaded=false or loaded module does not match library (exact normalized path, basename, path suffix); when the requested library matches the loaded module and symbol state is mismatch an issue is added; non-pending lldb breakpoints add issues for pending-load or mismatch. Breakpoint status priority conflict (issues or not ready/deleted) > pending-library > moved > ready; conflict breakpoints add blockers. Stops sort by sequence; first stop must be python-driver, at least one native-extension stop must occur after the first driver stop, and each stop pid must equal driverPid for python-driver or nativePid for native-extension; shared frames match cpp frames between python-driver and native-extension stops by nativeFrameId or (module, buildId, function, address), explaining both debuggers observe one loaded frame. Expressions require userApproved; allowed=userApproved, evaluated=false, state awaiting-user-approval or awaiting-user-execution. Detach killOnDetach=true on owner user-owned is a blocker issue; readyToDetach = requested && userApproved && no issue; killProcess and wouldKillUserOwnedProcess are always false. Top status priority: conflicts (any blocker) > awaiting-library-load (pendingLibrary breakpoint or symbol pending-load) > awaiting-user-control (attach unapproved, any expression unapproved, or requested detach unapproved) > ready. Nothing is attached, set, evaluated, detached or killed.`,
    assumptions: [
      "Session id, attach host/port/userApproved/method, process ownership/pids/python/script/loaded-module/build/symbols/symbolsPath/symbolsDigest, expected module path/buildId/symbols digest, breakpoint definitions, source before/after snapshots, stop records/frames, expressions and detach request are explicit caller-supplied values; the tool starts no process, launches no debugpy/LLDB, attaches no adapter, sets no breakpoint, evaluates no expression, detaches from nothing and kills nothing.",
      "Local attach is user-controlled: userApproved is a declaration; attachPlan reports readyForUserApproval and always attached=false/executed=false. Expression evaluation similarly requires explicit per-expression userApproved and always evaluated=false.",
      "Symbol identity uses exact normalized slash path and buildId equality plus optional SHA-like digest equality; nativeLoaded=false is pending-load rather than mismatch and pending-library breakpoints can be planned before load. No ELF/Mach-O/PDB/DWARF/symbol-table parsing or actual debugger query occurs.",
      "Line mapping uses LCS line diffs over supplied snapshot texts with common prefix/suffix trimming and a 1,000,000 middle-product guard; line numbers are 1-based and text split on \\n. A deleted line maps to the nearest following insertion/equal position and is marked deleted with an issue; changed lines are paired by order within a replacement run. Revision equality flags sourceRevisionMatchesBefore only as declaration evidence.",
      "Stops/frames and shared-frame matching are declared snapshots: shared native frames require cpp language plus either matching nativeFrameId or exact module+buildId+function+address; debugpy/LLDB may report different frame sets so unmatched frames are simply not shared. Stop pid and sequence checks rely on supplied pids matching driverPid/nativePid and sequence ordering.",
      "Pending-library library matching uses normalized path/basename/suffix comparisons; when the loaded module does not match the library the breakpoint remains pending with that reason rather than being refused, and once it matches symbol identity mismatch is a conflict. Breakpoint setting itself is never executed.",
      "Detach never kills a process: killOnDetach=true for user-owned is refused as a blocker, and killProcess/wouldKillUserOwnedProcess stay false for every owner. Detach readiness requires requested && userApproved && no issue; user-owned processes remain running.",
    ],
    exclusions: [
      "No debugpy/LLDB adapter handshake, local attach, process enumeration, library-load event interception, symbol-server/DWARF lookup, expression evaluation, memory read, breakpoint insertion/removal or detach/kill occurs; all evidence is supplied records.",
      "No Python/C++ source parsing beyond line-based snapshot diffing, no AST/source-map/generated-code mapping, no dependency on compiler debug info, and no support for column breakpoints, conditional breakpoints, watchpoints or exception breakpoints beyond the modeled line/function/pending-library kinds.",
      "No real debugger specific session sharing, OS process ownership validation, permission check, ptrace policy or crash handling is performed; process.owner/pids and user approvals are trusted declarations.",
      "No automatic re-anchoring/apply of moved breakpoints or source edits, no auto-approval of attach/expressions/detach, and no persistence of debug sessions; moved breakpoints merely report the new line for review.",
      "Shared-frame explanation is identity-based over supplied cpp frames only; optimization/inlining, tail calls, missing debug info, dynamic library unload/reload or thread-specific stack differences are not inferred.",
    ],
  };
}

export function debugSessionTool(): AppTool {
  return {
    name: "app__plan_debug_session",
    description:
      "Read-only Python/native debug session planner over explicit debugpy/LLDB records. Plans user-approved local attach, checks native extension module/buildId/symbols-digest identity, maps debugpy line and LLDB line/function/pending-library breakpoints across source edits with moved/deleted reports, verifies driver-first stop ordering and explains explicitly shared native stack frames, gates expression evaluation under user control and plans detach without killing user-owned processes. Never attaches, launches debuggers, sets breakpoints, evaluates expressions, detaches or kills processes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["sessionId", "attach", "process", "expected", "breakpoints"],
      properties: {
        sessionId: { type: "string", minLength: 1 },
        attach: {
          type: "object", additionalProperties: false, required: ["method", "userApproved", "host"],
          properties: {
            method: { type: "string", enum: ["local-attach"] }, userApproved: { type: "boolean" },
            host: { type: "string", minLength: 1 }, port: { type: "integer", minimum: 1 },
          },
        },
        process: {
          type: "object", additionalProperties: false, required: ["owner", "driverPid", "python", "script", "nativePid", "nativeLoaded", "nativeModulePath", "nativeBuildId"],
          properties: {
            owner: { type: "string", enum: ["user-owned", "kkss-launched"] }, driverPid: { type: "integer", minimum: 1 },
            python: { type: "string", minLength: 1 }, script: { type: "string", minLength: 1 },
            nativePid: { type: "integer", minimum: 1 }, nativeLoaded: { type: "boolean" },
            nativeModulePath: { type: "string", minLength: 1 }, nativeBuildId: { type: "string", minLength: 1 },
            symbolsPath: { type: "string", minLength: 1 }, symbolsDigest: { type: "string", minLength: 1 },
          },
        },
        expected: {
          type: "object", additionalProperties: false, required: ["modulePath", "buildId"],
          properties: {
            modulePath: { type: "string", minLength: 1 }, buildId: { type: "string", minLength: 1 },
            symbolsDigest: { type: "string", minLength: 1 },
          },
        },
        breakpoints: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["id", "adapter"],
            properties: {
              id: { type: "string", minLength: 1 }, adapter: { type: "string", enum: ["debugpy", "lldb"] },
              kind: { type: "string", enum: ["line", "function", "pending-library"] },
              file: { type: "string", minLength: 1 }, line: { type: "integer", minimum: 1 },
              function: { type: "string", minLength: 1 }, library: { type: "string", minLength: 1 }, sourceRevision: { type: "string", minLength: 1 },
            },
          },
        },
        sources: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["file", "beforeRevision", "afterRevision", "beforeText", "afterText"],
            properties: {
              file: { type: "string", minLength: 1 }, beforeRevision: { type: "string", minLength: 1 },
              afterRevision: { type: "string", minLength: 1 }, beforeText: { type: "string" }, afterText: { type: "string" },
            },
          },
        },
        stops: {
          type: "array", minItems: 1, maxItems: 100,
          items: {
            type: "object", additionalProperties: false, required: ["sequence", "process", "pid", "frames"],
            properties: {
              sequence: { type: "integer", minimum: 1 }, process: { type: "string", enum: ["python-driver", "native-extension"] },
              pid: { type: "integer", minimum: 1 }, thread: { type: "string", minLength: 1 },
              frames: {
                type: "array", minItems: 1, maxItems: 2000,
                items: {
                  type: "object", additionalProperties: false, required: ["function", "language"],
                  properties: {
                    function: { type: "string", minLength: 1 }, file: { type: "string", minLength: 1 },
                    line: { type: "integer", minimum: 1 }, language: { type: "string", enum: ["python", "cpp"] },
                    module: { type: "string", minLength: 1 }, buildId: { type: "string", minLength: 1 },
                    address: { type: "string", minLength: 1 }, nativeFrameId: { type: "string", minLength: 1 },
                  },
                },
              },
            },
          },
        },
        expressions: {
          type: "array", maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["expression", "language", "userApproved"],
            properties: {
              expression: { type: "string", minLength: 1 }, language: { type: "string", enum: ["python", "cpp"] },
              userApproved: { type: "boolean" },
            },
          },
        },
        detach: {
          type: "object", additionalProperties: false, required: ["requested", "userApproved"],
          properties: { requested: { type: "boolean" }, userApproved: { type: "boolean" }, killOnDetach: { type: "boolean" } },
        },
      },
    },
    invoke: async (args) => evaluateDebugSession(args as unknown as DebugSessionOptions),
  };
}
