/** The last few turns that changed files, undone newest first and redone in order. */
import type { TurnChanges, TurnUndo } from "./turnUndo";

export const KEPT_TURNS = 5;

export class TurnHistory {
  private turns: TurnUndo[] = [];
  /** Turns before this index are applied; the rest are undone. */
  private applied = 0;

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
    const turn = this.turns[redo ? this.applied : this.applied - 1];
    if (!turn) throw new Error("There is nothing to take back.");
    const changes = await turn.swap();
    this.applied += redo ? 1 : -1;
    return changes;
  }
}
