import { join } from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { guardPairs } from './kkssCore';
import { parseStructuralConvergence } from './review';
import { divergenceFired, type GuardSample } from './runGuards';

interface Cursor {
  text: string;
  adapter: string;
  width: number;
  last?: number;
  window: GuardSample[];
}

/** Only reuse a window after verifying the entire previous prefix. A solver
 * may restart, truncate or replace a monitor without changing its path. */
export class DivergenceMonitor {
  private readonly cache = new Map<string, Cursor>();

  private lastRead?: { key: string; text: string };

  /** Only live guards cache snapshots. A hold always rereads the final file. */
  async readLocal(file: string, live = true): Promise<string | undefined> {
    const info = await stat(file, { bigint: true });
    if (info.size > 4_000_000n) return undefined;
    const key = [file, info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
    if (live && this.lastRead?.key === key) return this.lastRead.text;
    const text = await readFile(file, 'utf8');
    if (Buffer.byteLength(text) > 4_000_000) return undefined;
    if (live) this.lastRead = { key, text };
    return text;
  }

  async localMonitorText(dirs: string[], names: string[], live: boolean): Promise<string | undefined> {
    for (const dir of dirs) {
      for (const name of names) {
        try {
          const text = await this.readLocal(join(dir, name), live);
          if (text?.trim()) return text;
        } catch { /* Missing monitor means unavailable evidence. */ }
      }
    }
    return undefined;
  }

  check(id: string, text: string, adapter: string, spec: { factor: number; windowSteps: number }) {
    const old = this.cache.get(id);
    const width = spec.windowSteps;
    const same = old && old.adapter === adapter && old.width === width;
    if (same && old.text === text) return divergenceFired(old.window, spec);
    const append = same && old.text.endsWith('\n') && text.startsWith(old.text);
    const delta = append ? text.slice(old.text.length) : text;
    const pairs = guardPairs(delta, adapter);
    if (!pairs) {
      // Version changes, end records and malformed lines need full parser state.
      this.cache.delete(id);
      return divergenceFired(parseStructuralConvergence(text, adapter).samples, spec);
    }
    const cursor: Cursor = append ? old : { text, adapter, width, window: [] };
    cursor.text = text;
    for (let i = 0; i < pairs.length; i += 2) {
      const iteration = pairs[i], residual = pairs[i + 1];
      if (cursor.last !== undefined && iteration < cursor.last) cursor.window.length = 0;
      cursor.last = iteration;
      if (Number.isFinite(residual)) cursor.window.push({ iteration, residual });
    }
    cursor.window = cursor.window.slice(-width);
    // Bound retained monitor snapshots even when tasks leave the queue.
    this.cache.delete(id);
    this.cache.set(id, cursor);
    if (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value!);
    return divergenceFired(cursor.window, spec);
  }
}
