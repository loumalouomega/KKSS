/**
 * Take back what one assistant turn changed on disk.
 *
 * Before each write tool runs, the files its arguments name (and their
 * sidecars) are kept in memory. Undo puts them back, only while every one of
 * them still holds what the turn left there. A tool whose writes cannot be
 * named beforehand is reported as not covered, never guessed.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { CAD_SIDECAR_SUFFIXES, MESH_MONITORS_SIDECAR, MESH_RULES_SIDECAR, MESH_VIEW_SIDECAR } from "../sidecarSuffixes";
import type { AppTool } from "./appTools";
import { scopedCallPaths } from "./toolPaths";

const FILE_LIMIT = 20 * 1024 * 1024;
const TOTAL_LIMIT = 100 * 1024 * 1024;
/** App tools whose only write is the project's study file. */
const PROJECT_TOOLS = /^app__study_(?!turned_copy|template|snapshot|journal|open|select)/;

type Content = Buffer | null;
interface Kept { before: Content; after: Content }

export interface TurnChanges { state: "undo" | "redo"; files: string[]; notCovered: string[] }

export class TurnUndo {
  private readonly files = new Map<string, Kept>();
  private readonly missed = new Set<string>();
  private size = 0;
  private state: "open" | "undo" | "redo" = "open";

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

  /** Call before a write tool runs. */
  async before(name: string, argsJson: string, projectRoot: string | undefined): Promise<void> {
    let targets = scopedCallPaths(name, argsJson);
    if (!targets && projectRoot && PROJECT_TOOLS.test(name)) targets = [path.join(projectRoot, ".kkss", "project.json")];
    if (!targets) { this.missed.add(name); return; }
    for (const target of targets) {
      const stem = target.slice(0, target.length - path.extname(target).length);
      const related = [target, ...CAD_SIDECAR_SUFFIXES.map(s => target + s), ...[MESH_VIEW_SIDECAR, MESH_MONITORS_SIDECAR, MESH_RULES_SIDECAR].map(s => stem + s)];
      for (const file of related) {
        if (this.files.has(file)) continue;
        try {
          const before = await this.read(file);
          if (this.size + (before?.length ?? 0) > TOTAL_LIMIT) throw new Error("not kept");
          this.size += before?.length ?? 0;
          this.files.set(file, { before, after: null });
        } catch { this.missed.add(path.basename(file)); }
      }
    }
  }

  /** Call once the turn is over. Returns what changed, or null when nothing did. */
  async finish(): Promise<TurnChanges | null> {
    for (const [file, kept] of this.files) {
      try { kept.after = await this.read(file); }
      catch { this.files.delete(file); this.missed.add(path.basename(file)); continue; }
      if (same(kept.before, kept.after)) this.files.delete(file);
    }
    this.state = "undo";
    return this.changes();
  }

  changes(): TurnChanges | null {
    if (this.state === "open" || (!this.files.size && !this.missed.size)) return null;
    return { state: this.state, files: [...this.files.keys()], notCovered: [...this.missed] };
  }

  /** Undo, or redo after an undo. Refused as a whole if any file changed since. */
  async swap(): Promise<TurnChanges> {
    if (this.state === "open" || !this.files.size) throw new Error("There is nothing to take back.");
    const undoing = this.state === "undo";
    for (const [file, kept] of this.files) {
      if (!same(await this.read(file), undoing ? kept.after : kept.before)) throw new Error(`${path.basename(file)} has changed since, so nothing was touched.`);
    }
    for (const [file, kept] of this.files) {
      const content = undoing ? kept.before : kept.after;
      if (content === null) await fs.rm(file, { force: true });
      // A plain write on purpose: open tabs then see an outside change and offer to reload.
      else { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, content); }
    }
    this.state = undoing ? "redo" : "undo";
    return this.changes()!;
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
