/**
 * Deterministic subsequence fuzzy scorer for the command palette (roadmap
 * item *App-wide command palette*). Pure and dependency-free so the main
 * process and the picker renderer share one ranking. Returns null when the
 * query is not a subsequence of the candidate; higher is better. Empty query
 * matches everything at score 0 (callers keep their input order then).
 */
const BOUNDARY = new Set([" ", "-", "_", "·", "›", "/", "(", ":"]);

export function fuzzyScore(query: string, candidate: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const c = candidate.toLowerCase();
  let score = 0;
  let ci = 0;
  let prevMatched = -2;
  for (let qi = 0; qi < q.length; qi++) {
    const ch = q[qi];
    let found = -1;
    for (let i = ci; i < c.length; i++) {
      if (c[i] === ch) { found = i; break; }
    }
    if (found < 0) return null;
    score += 1;
    if (found === 0) score += 5;
    else if (BOUNDARY.has(candidate[found - 1])) score += 4;
    else if (candidate[found] !== candidate[found].toLowerCase() && candidate[found - 1] !== candidate[found - 1].toUpperCase()) score += 3; // camelCase hump
    if (found === prevMatched + 1) score += 3;
    if (qi > 0) score -= Math.min(3, found - prevMatched - 1) * 0.25;
    prevMatched = found;
    ci = found + 1;
  }
  // Shorter candidates that matched everything win ties.
  return score - candidate.length * 0.01;
}

/** Ranked subsequence filter: best score first, stable for ties. */
export function fuzzyFilter<T>(items: readonly T[], query: string, text: (item: T) => string): T[] {
  if (!query.trim()) return [...items];
  const scored: { item: T; score: number; order: number }[] = [];
  items.forEach((item, order) => {
    const s = fuzzyScore(query, text(item));
    if (s !== null) scored.push({ item, score: s, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.map((s) => s.item);
}
