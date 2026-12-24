/** The last few turns that changed files, undone newest first and redone in order. */
import * as fs from "node:fs";
import * as path from "node:path";
import { writeFileAtomic } from "../atomicWrite";
import { TurnUndo, type ProjectRuns, type SavedTurn, type TurnChanges } from "./turnUndo";

export const KEPT_TURNS = 5;

/** Largest saved history of one conversation. */
const SAVED_LIMIT = 50 * 1024 * 1024;

export class TurnHistory {
  private turns: TurnUndo[] = [];
  /** Turns before this index are applied; the rest are undone. */
  private applied = 0;

  /** The saved form, newest turns first kept while they fit in `limit` characters. */
  serialize(limit = SAVED_LIMIT): string {
    let from = 0, text: string;
    do text = JSON.stringify({ version: 1, applied: Math.max(0, this.applied - from), turns: this.turns.slice(from) });
    while (text.length > limit && from++ < this.turns.length);
    return text;
  }

  /** An unreadable or altered file gives an empty history. */
  static parse(text: string, project?: ProjectRuns): TurnHistory {
    const history = new TurnHistory();
    try {
      const saved = JSON.parse(text) as { version: number; applied: number; turns: SavedTurn[] };
      if (saved.version !== 1) return history;
      history.turns = saved.turns.slice(-KEPT_TURNS).map(t => TurnUndo.fromJSON(t, project));
      history.applied = Math.min(Math.max(0, Math.trunc(saved.applied) || 0), history.turns.length);
    } catch { return new TurnHistory(); }
    return history;
  }

  add(turn: TurnUndo): void {
    // A new change drops what was undone: it can no longer be redone on top.
    this.turns = [...this.turns.slice(0, this.applied), turn].slice(-KEPT_TURNS);
    this.applied = this.turns.length;
  }

  /** What the sidebar offers: redo of the last undone turn, else undo of the newest. */
  changes(): (TurnChanges & { earlier?: boolean }) | null {
    const undone = this.turns[this.applied];
    if (!undone) return this.turns[this.applied - 1]?.changes() ?? null;
    const changes = undone.changes();
    return changes && { ...changes, ...(this.applied > 0 ? { earlier: true } : {}) };
  }

  /** `earlier` goes one turn further back while a redo is on offer. */
  async swap(earlier = false): Promise<TurnChanges> {
    const redo = !earlier && this.applied < this.turns.length;
    const at = redo ? this.applied : this.applied - 1;
    const turn = this.turns[at];
    if (!turn) throw new Error("There is nothing to take back.");
    const changes = await turn.swap();
    this.applied += redo ? 1 : -1;
    // Removed runs cannot come back, so nothing is offered to redo for them.
    if (turn.consumed) this.turns.splice(at, 1);
    return changes;
  }
}

/** The turn history of each conversation, kept beside the conversations so it survives a restart. */
export class TurnStore {
  private loaded: { id: string; history: TurnHistory } | null = null;

  constructor(private readonly folder: string, private readonly project?: ProjectRuns) {}

  private file(id: string): string {
    return path.join(this.folder, `${id}.json`);
  }

  of(id: string): TurnHistory {
    if (this.loaded?.id !== id) {
      let saved = "";
      try { saved = fs.readFileSync(this.file(id), "utf8"); } catch { /* nothing kept */ }
      this.loaded = { id, history: TurnHistory.parse(saved, this.project) };
    }
    return this.loaded.history;
  }

  /** Writes the history last read by `of`. A failure only means it is not kept. */
  async save(): Promise<void> {
    if (!this.loaded) return;
    const { id, history } = this.loaded;
    // An emptied history must replace the old file, or removed runs would be offered again.
    if (!history.changes()) return void await fs.promises.rm(this.file(id), { force: true }).catch(() => undefined);
    try {
      await fs.promises.mkdir(this.folder, { recursive: true });
      await writeFileAtomic(this.file(id), history.serialize());
    } catch (error) { console.warn("[chat] could not keep the undo history", error); }
  }

  async remove(id: string): Promise<void> {
    if (this.loaded?.id === id) this.loaded = null;
    await fs.promises.rm(this.file(id), { force: true });
  }
}
