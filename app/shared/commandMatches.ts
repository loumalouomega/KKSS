/** Prefer exact control names over related actions and matches in their paths.
 * Keep visual order within each rank. Return original indices for the picker. */
export function commandMatches(rows: readonly { label: string; description?: string }[], query: string): number[] {
  const needle = query.trim().toLowerCase();
  const terms = needle.split(/[,\s]+/).filter(Boolean);
  const ranks: number[][] = [[], [], [], []];
  rows.forEach(({ label, description }, index) => {
    const name = label.toLowerCase();
    const text = name + " " + (description ?? "").toLowerCase();
    if (!terms.every(term => text.includes(term))) return;
    const rank = name === needle ? 0 : name.startsWith(needle) ? 1 : terms.every(term => name.includes(term)) ? 2 : 3;
    ranks[rank].push(index);
  });
  return ranks.flat();
}
