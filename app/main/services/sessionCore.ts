/**
 * The pure half of session restore: what "where I left off" is, how it is
 * serialized, and how it degrades when the world moved on underneath it.
 *
 * No `electron`, so the decisions that matter — what gets dropped at capture,
 * what a damaged or stale stored value does, and how a restore copes with files
 * that vanished — are vitest-testable. `session.ts` is the stateStore glue.
 */
import type { Mode, Screen } from "../ipc";
import { STAGED_PROVIDER_IDS } from "./cloud/cloudCore";

export const SESSION_KEY = "session";

/** Bumped when the stored shape changes; an older/newer value is ignored
 *  wholesale rather than migrated, since losing a session is cheap. */
export const SESSION_VERSION = 1;

/** Never reopen an unbounded number of documents at launch. */
export const SESSION_TAB_CAP = 8;

/**
 * What a later launch needs to re-fetch a cloud document the staging cache has
 * since evicted. It lives **in the session** because nothing else can supply
 * it: eviction deletes the manifest entry together with the file, the staging
 * path is a one-way hash of account + item (`cachePathCore.opaqueId`), and
 * recents is capped and loses a ref whenever a path is re-recorded without one.
 */
export interface SessionCloudRef {
  provider: string;
  accountId: string;
  itemId: string;
  name: string;
  parentId?: string;
}

/** One mode's open documents, in tab order. */
export interface ModeSession {
  files: string[];
  /** Which one was focused. A *path*, not an index: an index silently shifts
   *  when pruning drops an earlier file. */
  activeFile: string | null;
  /** Cloud-backed files among `files`, by path. Optional (and absent when there
   *  are none) so an older stored session still parses and `SESSION_VERSION`
   *  stays 1. */
  cloud?: Record<string, SessionCloudRef>;
  /** The side-by-side pair as document paths `[left, right]`. */
  split?: [string, string];
}

/** The screens worth restoring. "editor" is deliberately not among them. */
export type SessionScreen = "home" | Mode;

/** One normal (unmaximised) window rect plus the maximised flag. */
export interface SessionWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized?: boolean;
}

/** Dragged panel sizes (CSS px at zoom 1), persisted by the splitters. */
export interface SessionPanelSizes {
  terminalHeight?: number;
  sidebarWidth?: number;
}

const panelSize = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : undefined;

/** Panels as stored, or undefined when neither size is usable. Ranges are the
 *  splitters' own (layoutMetrics clamps again against the live window). */
export function parsePanelSizes(raw: unknown): SessionPanelSizes | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const terminalHeight = panelSize(r.terminalHeight, 80, 2000);
  const sidebarWidth = panelSize(r.sidebarWidth, 180, 1200);
  return terminalHeight === undefined && sidebarWidth === undefined
    ? undefined
    : { ...(terminalHeight !== undefined ? { terminalHeight } : {}), ...(sidebarWidth !== undefined ? { sidebarWidth } : {}) };
}

export interface SessionState {
  version: number;
  cad: ModeSession;
  mesh: ModeSession;
  screen: SessionScreen;
  terminal: boolean;
  chat: boolean;
  /** Jobs/Study/Project panel visibility (roadmap items 13, 21). Absent on older stores. */
  jobs?: boolean;
  study?: boolean;
  project?: boolean;
  /** Window bounds at last save (roadmap item 13). Absent on older stores. */
  window?: SessionWindowBounds;
  /** Dragged panel sizes in CSS px at zoom 1 (roadmap item 13 splitters).
   *  Absent on older stores; clamped against the current window on restore. */
  panels?: SessionPanelSizes;
}

export interface ModeSnapshot {
  /** Each open tab's document, in tab order; `undefined` for a blank tab. */
  files: (string | undefined)[];
  activeFile: string | undefined;
  /** The cloud origin of any open document that is a staged copy, by path. */
  cloud?: Record<string, SessionCloudRef>;
  /** The split pair's documents (left, right), when split. */
  splitFiles?: readonly [string | undefined, string | undefined];
}

/** Everything modeSnapshotOf needs from the live window, injected. */
export interface ModeSnapshotSources {
  tabIds: readonly string[];
  activeTabId: string | undefined;
  currentFileOf: (tabId: string) => string | undefined;
  /** A restored cloud tab still downloading: its placeholder path/ref, only
   *  while the tab is still blank (the caller stops offering it once the
   *  user puts another document into the tab). */
  pendingOf: (tabId: string) => { path: string; ref: SessionCloudRef } | undefined;
  cloudRefFor: (file: string) => SessionCloudRef | undefined;
  /** The live split pair's tab ids, when split. */
  splitTabIds?: readonly [string, string] | undefined;
}

/**
 * One mode's live snapshot (extracted from index.ts's currentSession): each
 * tab's document in tab order (a pending cloud placeholder keeps its saved
 * path so quitting mid-download does not lose it), the focused tab's file,
 * and the cloud origin of every open staged copy — which must ride the
 * session because eviction deletes the manifest entry with the file.
 */
export function modeSnapshotOf(sources: ModeSnapshotSources): ModeSnapshot {
  const { tabIds, activeTabId, currentFileOf, pendingOf, cloudRefFor } = sources;
  const fileOf = (tabId: string) => currentFileOf(tabId) ?? pendingOf(tabId)?.path;
  const files = tabIds.map(fileOf);
  const refs: Record<string, SessionCloudRef> = {};
  tabIds.forEach((tabId, k) => {
    const file = files[k];
    const ref = file ? (pendingOf(tabId)?.ref ?? cloudRefFor(file)) : undefined;
    if (file && ref) refs[file] = { provider: ref.provider, accountId: ref.accountId, itemId: ref.itemId, name: ref.name, ...(ref.parentId ? { parentId: ref.parentId } : {}) };
  });
  const splitFiles = sources.splitTabIds
    ? [fileOf(sources.splitTabIds[0]), fileOf(sources.splitTabIds[1])] as const
    : undefined;
  return { files, activeFile: activeTabId ? fileOf(activeTabId) : undefined, cloud: refs, ...(splitFiles ? { splitFiles } : {}) };
}

function captureMode({ files, activeFile, cloud, splitFiles }: ModeSnapshot): ModeSession {
  // Blank tabs carry no state worth restoring, and reopening them would just
  // accumulate empty tabs across launches.
  const open = files.filter((f): f is string => !!f).slice(0, SESSION_TAB_CAP);
  const mode: ModeSession = { files: open, activeFile: activeFile && open.includes(activeFile) ? activeFile : null };
  if (splitFiles?.[0] && splitFiles?.[1] && splitFiles[0] !== splitFiles[1]
    && open.includes(splitFiles[0]) && open.includes(splitFiles[1])) mode.split = [splitFiles[0], splitFiles[1]];
  // Only refs for documents that are actually kept, and only when there are any.
  const refs = Object.fromEntries(open.flatMap((f) => (cloud?.[f] ? [[f, cloud[f]] as const] : [])));
  if (Object.keys(refs).length) mode.cloud = refs;
  return mode;
}

/** A stored cloud ref, or undefined when any required part is missing or the
 *  provider is not one we know — a hand-edited state.json must not become a
 *  request to an arbitrary provider. */
function parseCloudRef(raw: unknown): SessionCloudRef | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const v = raw as Record<string, unknown>;
  const text = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  if (!text(v.provider) || !(STAGED_PROVIDER_IDS as readonly string[]).includes(v.provider)) return undefined;
  if (!text(v.accountId) || !text(v.itemId) || !text(v.name)) return undefined;
  return { provider: v.provider, accountId: v.accountId, itemId: v.itemId, name: v.name, ...(text(v.parentId) ? { parentId: v.parentId } : {}) };
}

export function captureSession(input: {
  cad: ModeSnapshot;
  mesh: ModeSnapshot;
  screen: Screen;
  terminal: boolean;
  chat: boolean;
  jobs?: boolean;
  study?: boolean;
  project?: boolean;
  window?: SessionWindowBounds;
  panels?: SessionPanelSizes;
}): SessionState {
  const window = parseWindowBounds(input.window);
  return {
    version: SESSION_VERSION,
    cad: captureMode(input.cad),
    mesh: captureMode(input.mesh),
    // The text editor's document lives in EditorService and is not persisted,
    // so restoring that screen would land on an empty editor — worse than the
    // home screen. Degrade at capture time so the stored state is never
    // self-contradictory.
    screen: input.screen === "cad" || input.screen === "mesh" ? input.screen : "home",
    terminal: input.terminal,
    chat: input.chat,
    ...(input.jobs !== undefined ? { jobs: input.jobs } : {}),
    ...(input.study !== undefined ? { study: input.study } : {}),
    ...(input.project !== undefined ? { project: input.project } : {}),
    ...(window ? { window } : {}),
    ...(parsePanelSizes(input.panels) ? { panels: parsePanelSizes(input.panels) } : {}),
  };
}

/** A stored window rect, or undefined when any field is missing/non-finite or
 *  the size is below the window's own minimums (720×480, windows.ts). */
export function parseWindowBounds(raw: unknown): SessionWindowBounds | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  const num = (x: unknown): number | undefined => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  const x = num(v.x), y = num(v.y), width = num(v.width), height = num(v.height);
  if (x === undefined || y === undefined || width === undefined || height === undefined) return undefined;
  if (width < 720 || height < 480 || width > 10000 || height > 10000) return undefined;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height), ...(v.maximized === true ? { maximized: true } : {}) };
}

export interface WorkArea { x: number; y: number; width: number; height: number }

/**
 * Where a stored window may reopen: as saved when its centre lands inside a
 * display's work area (size clamped to that area), otherwise fitted into the
 * primary work area — a window is never restored off-screen (roadmap item 13).
 */
export function resolveWindowBounds(
  stored: SessionWindowBounds,
  workAreas: readonly WorkArea[]
): SessionWindowBounds {
  const primary = workAreas[0];
  if (!primary) return stored;
  const fit = (wa: WorkArea): SessionWindowBounds => {
    const width = Math.min(stored.width, wa.width);
    const height = Math.min(stored.height, wa.height);
    return {
      ...stored,
      width,
      height,
      x: Math.min(Math.max(stored.x, wa.x), wa.x + wa.width - width),
      y: Math.min(Math.max(stored.y, wa.y), wa.y + wa.height - height),
    };
  };
  const cx = stored.x + stored.width / 2;
  const cy = stored.y + stored.height / 2;
  const host = workAreas.find((wa) => cx >= wa.x && cx < wa.x + wa.width && cy >= wa.y && cy < wa.y + wa.height);
  return fit(host ?? primary);
}

const parseMode = (raw: unknown): ModeSession => {
  const value = (raw ?? {}) as Record<string, unknown>;
  const files = Array.isArray(value.files)
    ? value.files.filter((f): f is string => typeof f === "string" && f.length > 0).slice(0, SESSION_TAB_CAP)
    : [];
  const active = value.activeFile;
  const mode: ModeSession = { files, activeFile: typeof active === "string" && files.includes(active) ? active : null };
  const split = value.split;
  if (Array.isArray(split) && split.length === 2 && split.every((f): f is string => typeof f === "string" && files.includes(f)) && split[0] !== split[1]) {
    mode.split = [split[0], split[1]];
  }
  const rawRefs = value.cloud && typeof value.cloud === "object" && !Array.isArray(value.cloud) ? (value.cloud as Record<string, unknown>) : {};
  const refs = Object.fromEntries(files.flatMap((f) => { const ref = parseCloudRef(rawRefs[f]); return ref ? [[f, ref] as const] : []; }));
  if (Object.keys(refs).length) mode.cloud = refs;
  return mode;
};

/** Reads a stored session, or `undefined` if it is missing, damaged, or from a
 *  different version. */
export function parseSession(raw: unknown): SessionState | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const value = raw as Record<string, unknown>;
  if (value.version !== SESSION_VERSION) return undefined;
  const screen = value.screen;
  const window = parseWindowBounds(value.window);
  const panels = parsePanelSizes(value.panels);
  return {
    version: SESSION_VERSION,
    cad: parseMode(value.cad),
    mesh: parseMode(value.mesh),
    screen: screen === "cad" || screen === "mesh" ? screen : "home",
    terminal: value.terminal === true,
    chat: value.chat === true,
    ...(value.jobs === true ? { jobs: true } : value.jobs === false ? { jobs: false } : {}),
    ...(value.study === true ? { study: true } : value.study === false ? { study: false } : {}),
    ...(value.project === true ? { project: true } : value.project === false ? { project: false } : {}),
    ...(window ? { window } : {}),
    ...(panels ? { panels } : {}),
  };
}

/**
 * Drops files that are no longer on disk, **before** anything is opened. This
 * has to happen up front: both hosts' `openPath()` is synchronous and never
 * touches the filesystem — it titles the tab and reloads the view — so a
 * missing file surfaces much later as an in-pane error banner, leaving a window
 * full of ghost tabs. `exists` is injected to keep this testable.
 */
export function pruneSession(
  state: SessionState,
  exists: (fsPath: string) => boolean
): SessionState {
  const prune = (mode: ModeSession): ModeSession => {
    const files = mode.files.filter(exists);
    return { files, activeFile: mode.activeFile && files.includes(mode.activeFile) ? mode.activeFile : null };
  };
  const cad = prune(state.cad);
  const mesh = prune(state.mesh);
  // A mode screen whose documents all vanished would restore to a blank viewer;
  // the home screen is the honest landing place.
  const screen =
    (state.screen === "cad" && cad.files.length === 0) || (state.screen === "mesh" && mesh.files.length === 0)
      ? "home"
      : state.screen;
  return { ...state, cad, mesh, screen };
}

/** One tab to recreate. A slot with a `ref` is a cloud document that is no longer
 *  on disk: restore makes its tab immediately (so order and focus are right) and
 *  fills it from the cloud in the background. */
export interface RestoreSlot {
  path: string;
  ref?: SessionCloudRef;
}

export interface ModePlan {
  slots: RestoreSlot[];
  activeFile: string | null;
  /** The saved side-by-side pair, kept only when both documents restored. */
  split?: [string, string];
}

export interface RestorePlan {
  cad: ModePlan;
  mesh: ModePlan;
  screen: SessionScreen;
  terminal: boolean;
  chat: boolean;
  jobs?: boolean;
  study?: boolean;
  project?: boolean;
  window?: SessionWindowBounds;
  panels?: SessionPanelSizes;
  /** Documents dropped for good: gone from disk and not re-fetchable. A pending
   *  cloud slot is *not* counted — it is expected to come back. */
  missing: number;
}

/**
 * `pruneSession`, extended for evicted cloud documents: a file that has vanished
 * is dropped **unless** the session knows where it came from, in which case it
 * stays in its saved slot as a pending download. Still synchronous and still
 * decided before anything opens — the download itself happens afterwards.
 */
export function planRestore(state: SessionState, exists: (fsPath: string) => boolean): RestorePlan {
  let missing = 0;
  const plan = (mode: ModeSession): ModePlan => {
    const slots: RestoreSlot[] = [];
    for (const path of mode.files) {
      if (exists(path)) slots.push({ path });
      else if (mode.cloud?.[path]) slots.push({ path, ref: mode.cloud[path] });
      else missing += 1;
    }
    const active = mode.activeFile;
    const restored = new Set(slots.map((s) => s.path));
    return { slots, activeFile: active && restored.has(active) ? active : null,
      ...(mode.split && restored.has(mode.split[0]) && restored.has(mode.split[1]) ? { split: mode.split } : {}) };
  };
  const cad = plan(state.cad);
  const mesh = plan(state.mesh);
  const screen =
    (state.screen === "cad" && cad.slots.length === 0) || (state.screen === "mesh" && mesh.slots.length === 0)
      ? "home"
      : state.screen;
  return { cad, mesh, screen, terminal: state.terminal, chat: state.chat, jobs: state.jobs, study: state.study, project: state.project, window: state.window, panels: state.panels, missing };
}

/** Nothing worth restoring — no documents in either mode. */
export function isEmptySession(state: SessionState): boolean {
  return state.cad.files.length === 0 && state.mesh.files.length === 0;
}

/** True when a plan has no tab to recreate in either mode. */
export function isEmptyPlan(plan: RestorePlan): boolean {
  return plan.cad.slots.length === 0 && plan.mesh.slots.length === 0;
}

/** How many documents a state would reopen. */
export function sessionFileCount(state: SessionState): number {
  return state.cad.files.length + state.mesh.files.length;
}
