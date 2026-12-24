/**
 * Take back what one assistant turn changed on disk.
 *
 * Before each write tool runs, the files its arguments name (and their
 * sidecars) are kept in memory. Undo puts them back, only while every one of
 * them still holds what the turn left there. A folder an argument names is kept
 * file by file, so files the turn adds to it go too. A tool whose writes cannot be
 * named beforehand is reported as not covered, never guessed. Runs the turn put
 * in the queue are removed through the project itself, with any study made for
 * them; that cannot be redone.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { CAD_SIDECAR_SUFFIXES, MESH_MONITORS_SIDECAR, MESH_RULES_SIDECAR, MESH_VIEW_SIDECAR } from "../sidecarSuffixes";
import type { AppTool } from "./appTools";
import { scopedCallPaths } from "./toolPaths";

const FILE_LIMIT = 20 * 1024 * 1024;
const TOTAL_LIMIT = 100 * 1024 * 1024;
const FOLDER_LIMIT = 500;
/** App tools whose only write is the project's study file. */
const PROJECT_TOOLS = /^app__study_(?!turned_copy|template|snapshot|journal|open|select)/;

type Content = Buffer | null;
interface Kept { before: Content; after: Content }

export interface SavedTurn { state: "undo" | "redo"; missed: string[]; folders: [string, boolean][]; files: [string, string | null, string | null][]; runs?: string[]; studies?: string[] }

export interface TurnChanges { state: "undo" | "redo"; files: string[]; notCovered: string[]; runs?: number }

/** The project's runs and studies, and how to take some of them out again. */
export interface ProjectRuns {
  snapshot(): Promise<{ runs: string[]; studies: string[] }>;
  /** Removes all of them or nothing, throwing when a run is busy, changed or in use. */
  remove(runs: string[], studies: string[]): Promise<void>;
}

const QUEUE_TOOLS = /^app__queue_(enqueue|resume|resume_row|pause|cancel|reorder|adaptive_preview)$/;

export class TurnUndo {
  private readonly files = new Map<string, Kept>();
  private readonly missed = new Set<string>();
  /** Folders named by an argument, and whether each existed before the turn. */
  private readonly folders = new Map<string, boolean>();
  private size = 0;
  private state: "open" | "undo" | "redo" = "open";
  private start?: { runs: string[]; studies: string[] };
  private readonly queueTools = new Set<string>();
  private readonly studyTools = new Set<string>();
  private runs: string[] = [];
  private studies: string[] = [];
  /** Runs were removed: there is nothing to redo, so the history drops this turn. */
  consumed = false;

  constructor(private readonly project?: ProjectRuns) {}

  /** For keeping the turn across a restart. */
  toJSON(): SavedTurn {
    const text = (c: Content) => c && c.toString("base64");
    return { ...(this.runs.length ? { runs: this.runs, studies: this.studies } : {}), state: this.state === "redo" ? "redo" : "undo", missed: [...this.missed], folders: [...this.folders], files: [...this.files].map(([f, k]) => [f, text(k.before), text(k.after)]) };
  }

  static fromJSON(saved: SavedTurn, project?: ProjectRuns): TurnUndo {
    const turn = new TurnUndo(project), bytes = (c: string | null) => c === null ? null : Buffer.from(c, "base64");
    turn.state = saved.state === "redo" ? "redo" : "undo";
    turn.runs = (saved.runs ?? []).map(String);
    turn.studies = (saved.studies ?? []).map(String);
    for (const name of saved.missed) turn.missed.add(String(name));
    for (const [folder, existed] of saved.folders) turn.folders.set(folder, existed === true);
    for (const [file, before, after] of saved.files) {
      if (!path.isAbsolute(file)) throw new Error("not a saved turn");
      turn.files.set(file, { before: bytes(before), after: bytes(after) });
    }
    return turn;
  }

  private async read(file: string): Promise<Content> {
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > FILE_LIMIT) throw new Error("not kept");
      return await fs.readFile(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  private async keep(file: string): Promise<void> {
    if (this.files.has(file)) return;
    try {
      const before = await this.read(file);
      if (this.size + (before?.length ?? 0) > TOTAL_LIMIT) throw new Error("not kept");
      this.size += before?.length ?? 0;
      this.files.set(file, { before, after: null });
    } catch { this.missed.add(path.basename(file)); }
  }

  /** Every file and folder under a folder, deepest folders last. Links are not followed. */
  private async walk(folder: string): Promise<{ files: string[]; folders: string[] }> {
    const files: string[] = [], folders = [folder];
    for (let i = 0; i < folders.length; i++) {
      for (const entry of await fs.readdir(folders[i]!, { withFileTypes: true })) {
        const full = path.join(folders[i]!, entry.name);
        if (entry.isDirectory()) folders.push(full);
        else if (entry.isFile()) files.push(full);
        if (files.length + folders.length > FOLDER_LIMIT) throw new Error("not kept");
      }
    }
    return { files, folders };
  }

  private isFolder = (target: string): Promise<boolean> => fs.stat(target).then(s => s.isDirectory(), () => false);

  /** Call before a write tool runs. */
  async before(name: string, argsJson: string, projectRoot: string | undefined): Promise<void> {
    this.start ??= await this.project?.snapshot().catch(() => undefined);
    if (this.project && QUEUE_TOOLS.test(name)) { this.queueTools.add(name); return; }
    if (name.startsWith("app__study_")) this.studyTools.add(name);
    let targets = scopedCallPaths(name, argsJson);
    if (!targets && projectRoot && PROJECT_TOOLS.test(name)) targets = [path.join(projectRoot, ".kkss", "project.json")];
    if (!targets) { this.missed.add(name); return; }
    for (const target of targets) {
      if (await this.isFolder(target)) {
        if (this.folders.has(target)) continue;
        try {
          for (const file of (await this.walk(target)).files) await this.keep(file);
          this.folders.set(target, true);
        } catch { this.missed.add(path.basename(target)); }
        continue;
      }
      const stem = target.slice(0, target.length - path.extname(target).length);
      const related = [target, ...CAD_SIDECAR_SUFFIXES.map(s => target + s), ...[MESH_VIEW_SIDECAR, MESH_MONITORS_SIDECAR, MESH_RULES_SIDECAR].map(s => stem + s)];
      for (const file of related) await this.keep(file);
    }
  }

  /** Call once the turn is over. Returns what changed, or null when nothing did. */
  async finish(): Promise<TurnChanges | null> {
    const now = this.start && await this.project!.snapshot().catch(() => undefined);
    if (now) this.runs = now.runs.filter(id => !this.start!.runs.includes(id));
    if (this.runs.length) {
      this.studies = now!.studies.filter(id => !this.start!.studies.includes(id));
      // The queue keeps writing the project file, so it is edited, not put back.
      for (const file of this.files.keys()) if (path.basename(file) === "project.json" && path.basename(path.dirname(file)) === ".kkss") {
        this.files.delete(file);
        for (const tool of this.studyTools) if (tool !== "app__study_create") this.missed.add(tool);
      }
    } else for (const tool of this.queueTools) this.missed.add(tool);
    // A folder the turn made: the path was not there before and holds files now.
    for (const [file, kept] of this.files) {
      if (kept.before === null && await this.isFolder(file)) { this.files.delete(file); this.folders.set(file, false); }
    }
    for (const folder of this.folders.keys()) {
      try {
        for (const file of (await this.walk(folder)).files) if (!this.files.has(file)) this.files.set(file, { before: null, after: null });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.missed.add(path.basename(folder));
      }
    }
    for (const [file, kept] of this.files) {
      try { kept.after = await this.read(file); }
      catch { this.files.delete(file); this.missed.add(path.basename(file)); continue; }
      if (same(kept.before, kept.after)) this.files.delete(file);
    }
    this.state = "undo";
    return this.changes();
  }

  changes(): TurnChanges | null {
    if (this.state === "open" || this.consumed || (!this.files.size && !this.missed.size && !this.runs.length)) return null;
    return { state: this.state, files: [...this.files.keys()], notCovered: [...this.missed], ...(this.runs.length ? { runs: this.runs.length } : {}) };
  }

  /** Undo, or redo after an undo. Refused as a whole if any file changed since. */
  async swap(): Promise<TurnChanges> {
    if (this.state === "open" || this.consumed || (!this.files.size && !this.runs.length)) throw new Error("There is nothing to take back.");
    const undoing = this.state === "undo";
    for (const [file, kept] of this.files) {
      if (!same(await this.read(file), undoing ? kept.after : kept.before)) throw new Error(`${path.basename(file)} has changed since, so nothing was touched.`);
    }
    if (this.runs.length) {
      if (!this.project) throw new Error("The project these runs belong to is not open.");
      await this.project.remove(this.runs, this.studies);
    }
    for (const [file, kept] of this.files) {
      const content = undoing ? kept.before : kept.after;
      if (content === null) await fs.rm(file, { force: true });
      // A plain write on purpose: open tabs then see an outside change and offer to reload.
      else { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, content); }
    }
    // Folders the turn made go once they are empty.
    if (undoing) for (const [folder, existed] of this.folders) {
      if (existed) continue;
      for (const sub of (await this.walk(folder).catch(() => ({ folders: [] as string[] }))).folders.reverse()) await fs.rmdir(sub).catch(() => undefined);
    }
    this.state = undoing ? "redo" : "undo";
    if (!this.runs.length) return this.changes()!;
    const taken = this.changes()!;
    this.consumed = true;
    return taken;
  }
}

const same = (a: Content, b: Content): boolean => a === null || b === null ? a === b : a.equals(b);

export function turnChangesTool(get: () => TurnChanges | null): AppTool {
  return {
    name: "app__turn_changes",
    description: "Read-only: the files the last assistant turn changed, and tools whose writes are not covered. Only the user can undo them, with Undo this turn in the sidebar.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
    invoke: async () => get() ?? { files: [], notCovered: [] },
  };
}
