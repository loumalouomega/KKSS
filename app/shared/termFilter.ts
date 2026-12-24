/**
 * "transient, shell, pressure load": every comma-separated term must appear.
 * Says which term removed the last match, so an empty list explains itself.
 * Pure and dependency-free (main process and picker renderer).
 */
export interface TermResult<T> {
  items: T[];
  /** The first term after which nothing was left. */
  emptiedBy?: string;
}

export function filterByTerms<T>(items: readonly T[], query: string, text: (item: T) => string): TermResult<T> {
  let remaining = [...items];
  for (const term of query.split(",").map((t) => t.trim()).filter(Boolean)) {
    const needle = term.toLowerCase();
    remaining = remaining.filter((item) => text(item).toLowerCase().includes(needle));
    if (!remaining.length) return { items: [], emptiedBy: term };
  }
  return { items: remaining };
}
