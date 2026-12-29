/**
 * Pure helpers for live queued-solve output: bounded stdout tailing, latest
 * versioned convergence record parsing, solver process-tree resource sampling
 * (verified against PID start time), and queue-to-ProgressRegistry syncing.
 *
 * Electron-free and side-effect-free. Stdout is display-only and is NEVER
 * parsed for a convergence or completion verdict.
 */
import { CONVERGENCE_ADAPTERS } from '../../../../mesh-host/src/problemtype/mainKratosTemplate';
import type { EntryLevel, ProgressRegistry } from '../outputCore';

/** Same 100 kB cap that `WorkflowService.runDiagnostics` applies to solver logs. */
import { parseLiveMonitorJsonl } from '../../../../mesh-host/src/problemtype/liveMonitors';

export const MAX_RUN_OUTPUT_BYTES = 100_000;

/** Default tolerance when matching a PID's start time against its receipt. */
export const PID_START_TOLERANCE_MS = 15_000;

/** POSIX `ps` command portable across Linux (procps) and macOS/BSD. */
export const PS_TREE_COMMAND = 'LC_ALL=C ps -eo pid=,ppid=,rss=,etime=,time=';

export interface LiveConvergenceSummary {
  step: number;
  time: number;
  residual?: number;
  converged: boolean | null;
  adapter: string;
  /** Display label: "step N, residual R" when residual is published, else "step N". */
  label: string;
}

export interface LiveSample { iteration: number; time: number; residual?: number; converged: boolean | null }

export interface LiveMonitorSeries { id: string; component: number; values: (number | null)[] }

/** The solver's saved monitor points, one series per monitor component; long runs keep every nth and the last. */
export function monitorSeries(text: string, most = 400): LiveMonitorSeries[] {
  const rows = new Map<string, ((number | null)[] | null)[]>();
  for (const row of parseLiveMonitorJsonl(text).rows) {
    const list = rows.get(row.monitor);
    if (list) list.push(row.values); else rows.set(row.monitor, [row.values]);
  }
  return [...rows].slice(0, 8).flatMap(([id, all]) => {
    const step = Math.max(1, Math.ceil(all.length / most));
    const kept = all.filter((_, i) => i % step === 0 || i === all.length - 1);
    const width = Math.min(3, Math.max(0, ...kept.map(v => v?.length ?? 0)));
    return Array.from({ length: width }, (_, component) => ({ id, component, values: kept.map(v => v?.[component] ?? null) }));
  });
}

export const liveSamples = (history: readonly LiveConvergenceSummary[]): LiveSample[] =>
  history.map(h => ({ iteration: h.step, time: h.time, converged: h.converged, ...(h.residual !== undefined ? { residual: h.residual } : {}) }));

export interface LiveProcessResources {
  pid: number;
  processCount: number;
  cpuSeconds: number;
  rssBytes: number;
}

export interface TaskRunOutput {
  taskId: string;
  studyId: string;
  runId: string;
  state: string;
  /** Bounded display-only tail of stdout.log (never parsed for a verdict). */
  stdout: string;
  /** End byte offset of the read, used for incremental remote polling. */
  offset: number;
  /** Total file size in bytes when known. */
  totalBytes: number;
  /** True when the log exceeded MAX_RUN_OUTPUT_BYTES and earlier bytes were omitted. */
  truncated: boolean;
  /** Steps from the convergence monitor, for the live chart. */
  history?: LiveSample[];
  /** Saved monitor points written by the solver, for the live chart (local solves only). */
  monitors?: LiveMonitorSeries[];
  /** True when the log was read over the remote ssh channel. */
  remote: boolean;
  /** Latest convergence step record from the versioned monitor, if published. */
  convergence?: LiveConvergenceSummary;
  /** Solver process-tree CPU time and resident memory, when PID + start time match. */
  resources?: LiveProcessResources;
  /** Optional note when output is not yet available or the task is not a solve. */
  note?: string;
}

const KNOWN_ADAPTERS = new Set<string>([
  'kkss.structural-convergence',
  ...Object.values(CONVERGENCE_ADAPTERS),
]);

/** Slice the last `maxBytes` bytes of a UTF-8 buffer without splitting a multi-byte sequence. */
export function capUtf8Tail(bytes: Uint8Array, maxBytes = MAX_RUN_OUTPUT_BYTES): { text: string; truncated: boolean } {
  const limit = Math.max(1, Math.floor(maxBytes));
  if (bytes.byteLength <= limit) {
    return { text: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8'), truncated: false };
  }
  let start = bytes.byteLength - limit;
  // Skip UTF-8 continuation bytes (10xxxxxx) at the cut boundary so decoding stays clean.
  while (start < bytes.byteLength && (bytes[start] & 0xc0) === 0x80) start++;
  return {
    text: Buffer.from(bytes.buffer, bytes.byteOffset + start, bytes.byteLength - start).toString('utf8'),
    truncated: true,
  };
}

/** Merge an incremental chunk onto an existing stdout buffer, respecting `maxBytes`. */
export function appendBoundedTail(
  existing: string,
  chunk: string,
  maxBytes = MAX_RUN_OUTPUT_BYTES,
): { text: string; truncated: boolean } {
  const combined = Buffer.from(existing + chunk, 'utf8');
  return capUtf8Tail(combined, maxBytes);
}

/** Compact formatting for published residual norms. */
export function formatResidual(value: number): string {
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs < 1e-3 || abs >= 1e4) return value.toExponential(2);
  return Number(value.toPrecision(4)).toString();
}

/**
 * Parse the latest valid step record from a versioned convergence JSONL file
 * (`kkss-convergence-v2.jsonl` or `v1.jsonl`). Tolerates an incomplete trailing
 * line while the solver is mid-write. Returns undefined if no valid step exists.
 */
export function parseLatestConvergence(text: string): LiveConvergenceSummary | undefined {
  return parseConvergenceHistory(text).at(-1);
}

/** Most steps kept for the live chart. */
export const MAX_LIVE_SAMPLES = 1000;

/** The valid step records of a monitor file, newest last, bounded. */
export function parseConvergenceHistory(text: string): LiveConvergenceSummary[] {
  const history: LiveConvergenceSummary[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { continue; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    const value = parsed as Record<string, unknown>;
    if (typeof value.adapter !== 'string' || !KNOWN_ADAPTERS.has(value.adapter)) continue;
    if (value.version !== 1 && value.version !== 2) continue;
    if (value.version === 2 && value.event !== 'step') continue;
    if (typeof value.iteration !== 'number' || !Number.isSafeInteger(value.iteration)) continue;
    if (typeof value.time !== 'number' || !Number.isFinite(value.time)) continue;
    if (!(typeof value.converged === 'boolean' || (value.version === 2 && value.converged === null))) continue;

    let residual: number | undefined;
    if (typeof value.residual === 'number' && Number.isFinite(value.residual) && value.residual >= 0) {
      residual = value.residual;
    }
    const label = residual !== undefined
      ? `step ${value.iteration}, residual ${formatResidual(residual)}`
      : `step ${value.iteration}`;
    history.push({
      step: value.iteration,
      time: value.time,
      ...(residual !== undefined ? { residual } : {}),
      converged: value.converged as boolean | null,
      adapter: value.adapter,
      label,
    });
    if (history.length > MAX_LIVE_SAMPLES) history.shift();
  }
  return history;
}

/**
 * Parse POSIX `ps` `etime`/`time` durations: `[[dd-]hh:]mm:ss[.ff]` or plain seconds.
 * Returns undefined for malformed input.
 */
export function parsePsDuration(raw: string): number | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  }
  const daySplit = /^(?:(\d+)-)?(.+)$/.exec(s);
  if (!daySplit) return undefined;
  const days = daySplit[1] ? Number(daySplit[1]) : 0;
  const parts = daySplit[2].split(':');
  if (parts.length < 2 || parts.length > 3) return undefined;
  const nums = parts.map(Number);
  if (nums.some(n => !Number.isFinite(n) || n < 0)) return undefined;
  if (parts.length === 2) return days * 86400 + nums[0] * 60 + nums[1];
  return days * 86400 + nums[0] * 3600 + nums[1] * 60 + nums[2];
}

interface PsRow {
  pid: number;
  ppid: number;
  rssKiB: number;
  elapsedSeconds: number;
  cpuSeconds: number;
}

/**
 * Sample CPU time and RSS across a solver process tree from `PS_TREE_COMMAND` output.
 *
 * Security / PID-reuse invariant: `expectedStartMs` is REQUIRED; if it is missing
 * or does not match the root PID's observed start time (`nowMs - elapsed * 1000`)
 * within `toleranceMs`, the PID is NOT trusted and `undefined` is returned.
 */
export function parsePsTree(
  psOutput: string,
  rootPid: number,
  expectedStartMs: number | undefined,
  nowMs = Date.now(),
  toleranceMs = PID_START_TOLERANCE_MS,
): LiveProcessResources | undefined {
  if (!Number.isSafeInteger(rootPid) || rootPid <= 1) return undefined;
  if (typeof expectedStartMs !== 'number' || !Number.isFinite(expectedStartMs) || expectedStartMs <= 0) {
    return undefined;
  }
  const byPid = new Map<number, PsRow>();
  const children = new Map<number, number[]>();
  for (const rawLine of psOutput.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 5) continue;
    const pid = Number(cols[0]);
    const ppid = Number(cols[1]);
    const rssKiB = Number(cols[2]);
    const elapsedSeconds = parsePsDuration(cols[3]);
    const cpuSeconds = parsePsDuration(cols[4]);
    if (
      !Number.isSafeInteger(pid) || pid <= 0 ||
      !Number.isSafeInteger(ppid) || ppid < 0 ||
      !Number.isFinite(rssKiB) || rssKiB < 0 ||
      elapsedSeconds === undefined || cpuSeconds === undefined
    ) continue;
    byPid.set(pid, { pid, ppid, rssKiB, elapsedSeconds, cpuSeconds });
    let kids = children.get(ppid);
    if (!kids) { kids = []; children.set(ppid, kids); }
    kids.push(pid);
  }
  const root = byPid.get(rootPid);
  if (!root) return undefined;
  const observedStartMs = nowMs - root.elapsedSeconds * 1000;
  if (Math.abs(observedStartMs - expectedStartMs) > toleranceMs) return undefined;

  let cpuSeconds = 0;
  let rssKiB = 0;
  let processCount = 0;
  const visited = new Set<number>();
  const queue = [rootPid];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const row = byPid.get(current);
    if (!row) continue;
    processCount++;
    cpuSeconds += row.cpuSeconds;
    rssKiB += row.rssKiB;
    for (const childPid of children.get(current) ?? []) {
      if (!visited.has(childPid)) queue.push(childPid);
    }
  }
  return {
    pid: rootPid,
    processCount,
    cpuSeconds: Math.round(cpuSeconds * 10) / 10,
    rssBytes: Math.round(rssKiB * 1024),
  };
}

/** Human-readable CPU time for UI readouts (e.g. "12.4 s", "3m 14s"). */
export function formatCpuSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0 s';
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
}

/** Human-readable RSS size for UI readouts (e.g. "148 MB", "1.42 GB"). */
export function formatRssBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/**
 * The PowerShell query the Windows sampler runs: children of the solver PID to
 * a bounded depth, carrying working set, CPU time and creation time. The pure
 * parser below owns the PID-reuse check against `CreationDate`.
 */
export const WIN_TREE_SCRIPT = [
  '$out = New-Object System.Collections.Generic.List[object]',
  'function Tree([int]$id, [int]$depth) {',
  '  if ($depth -gt 8) { return }',
  '  Get-CimInstance Win32_Process -Filter ("ParentProcessId=" + $id) -ErrorAction SilentlyContinue | ForEach-Object { $out.Add($_); Tree([int]$_.ProcessId, $depth + 1) }',
  '}',
  'Tree(%PID%, 0)',
  '$out | Select-Object ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime,CreationDate | ConvertTo-Json -Compress',
].join('\n');

interface WinRow { pid: number; ppid: number; wsBytes: number; cpuSeconds: number; creationMs: number | undefined }

/** `\/Date(1700000000000)\/` (Windows PowerShell 5) or an ISO timestamp (PowerShell 7). */
function parseWinCreation(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string' || !raw) return undefined;
  const dotNet = /\/Date\((\d+)(?:[+-]\d{4})?\)\//.exec(raw);
  if (dotNet) return Number(dotNet[1]);
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Sample CPU time and resident set across a solver process tree from
 * `WIN_TREE_SCRIPT` output (`ConvertTo-Json` of Win32_Process rows).
 *
 * Same PID-reuse invariant as `parsePsTree`: the root's `CreationDate` must
 * match `expectedStartMs` within `toleranceMs`, else the PID is not trusted
 * and the result is `undefined`. A missing creation date on the ROOT is a
 * refusal, never a pass.
 */
export function parseWindowsProcessTree(
  jsonText: string,
  rootPid: number,
  expectedStartMs: number | undefined,
  nowMs = Date.now(),
  toleranceMs = PID_START_TOLERANCE_MS,
): LiveProcessResources | undefined {
  if (!Number.isSafeInteger(rootPid) || rootPid <= 1) return undefined;
  if (typeof expectedStartMs !== 'number' || !Number.isFinite(expectedStartMs) || expectedStartMs <= 0) return undefined;
  let parsed: unknown;
  try { parsed = JSON.parse(jsonText); } catch { return undefined; }
  const rowsRaw: unknown[] = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];
  const byPid = new Map<number, WinRow>();
  const children = new Map<number, number[]>();
  for (const raw of rowsRaw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    const pid = Number(row.ProcessId), ppid = Number(row.ParentProcessId), ws = row.WorkingSetSize;
    if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(ppid) || ppid < 0) continue;
    if (!Number.isFinite(ws) || (ws as number) < 0) continue;
    const kernel = Number(row.KernelModeTime), user = Number(row.UserModeTime);
    const cpuSeconds = (Number.isFinite(kernel) ? kernel : 0) + (Number.isFinite(user) ? user : 0);
    const creationMs = parseWinCreation(row.CreationDate);
    byPid.set(pid, { pid, ppid, wsBytes: ws as number, cpuSeconds: cpuSeconds / 1e7, creationMs });
    let kids = children.get(ppid);
    if (!kids) { kids = []; children.set(ppid, kids); }
    kids.push(pid);
  }
  const root = byPid.get(rootPid);
  if (!root) return undefined;
  if (root.creationMs === undefined || Math.abs(root.creationMs - expectedStartMs) > toleranceMs) return undefined;
  let cpuSeconds = 0;
  let wsBytes = 0;
  let processCount = 0;
  const visited = new Set<number>();
  const queue = [rootPid];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const row = byPid.get(current);
    if (!row) continue;
    processCount++;
    cpuSeconds += row.cpuSeconds;
    wsBytes += row.wsBytes;
    for (const childPid of children.get(current) ?? []) {
      if (!visited.has(childPid)) queue.push(childPid);
    }
  }
  return {
    pid: rootPid,
    processCount,
    cpuSeconds: Math.round(cpuSeconds * 10) / 10,
    rssBytes: Math.round(wsBytes),
  };
}

export interface QueueSnapshotLike {
  project?: {
    studies?: Array<{ id: string; name: string }>;
    queue?: {
      tasks?: Array<{ id: string; studyId: string; kind: string; state: string; error?: string }>;
    };
  } | null;
}

/**
 * Mirror active queued tasks into `outputBus.progress` with a cancel handler,
 * guaranteeing `finishKey` runs on every terminal, uncertain, or disappeared path.
 */
export function syncQueueProgress(
  registry: ProgressRegistry,
  trackedKeys: Set<string>,
  snapshot: unknown,
  onCancel: (taskId: string) => void,
  onMessage?: (level: EntryLevel, source: string, text: string) => void,
): void {
  const project = (snapshot as QueueSnapshotLike | undefined)?.project;
  const tasks = project?.queue?.tasks ?? [];
  const seenActive = new Set<string>();

  for (const task of tasks) {
    const key = `queue:${task.id}`;
    const study = project?.studies?.find(s => s.id === task.studyId)?.name ?? task.studyId;
    const label = `${task.kind} · ${study}`;
    if (task.state === 'dispatching' || task.state === 'running') {
      registry.begin({
        source: 'queue',
        key,
        label,
        cancel: () => onCancel(task.id),
      });
      trackedKeys.add(key);
      seenActive.add(key);
    } else if (trackedKeys.delete(key)) {
      const state = task.state === 'succeeded' ? 'done' : task.state === 'cancelled' ? 'cancelled' : 'failed';
      registry.finishKey(key, state, task.error);
      onMessage?.(state === 'failed' ? 'error' : 'info', 'queue', `${label}: ${task.state}${task.error ? ` — ${task.error}` : ''}`);
    }
  }

  // Ensure any previously tracked task that disappeared (e.g. project switched/cleared)
  // reaches `finish` so Progress never leaks stale running rows.
  for (const key of [...trackedKeys]) {
    if (!seenActive.has(key)) {
      trackedKeys.delete(key);
      registry.finishKey(key, 'cancelled', 'Task is no longer in the active project queue.');
    }
  }
}
