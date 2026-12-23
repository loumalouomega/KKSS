/**
 * Compare two mesh-tracking records (pure). Counts and quality are compared on
 * any machine; timings only between records from the same machine.
 */
const COUNT_KEYS = ['nodes', 'elements'];

export function compareRecords(baseline, current) {
  const lines = [];
  const before = new Map(baseline.rows.map(r => [r.id, r]));
  for (const row of current.rows) {
    const old = before.get(row.id);
    before.delete(row.id);
    if (row.error) { lines.push(`${row.id}: FAILED to mesh: ${row.error}`); continue; }
    if (!old) { lines.push(`${row.id}: new model, no baseline`); continue; }
    if (old.error) { lines.push(`${row.id}: meshes now, failed before`); continue; }
    for (const key of COUNT_KEYS) if (old[key] !== row[key]) lines.push(`${row.id}: ${key} ${old[key]} → ${row[key]}`);
    if (Math.abs((old.minQuality ?? 0) - (row.minQuality ?? 0)) > 1e-3) lines.push(`${row.id}: worst quality ${old.minQuality} → ${row.minQuality}`);
    if (baseline.machine === current.machine && old.ms > 500 && row.ms > old.ms * 1.5) lines.push(`${row.id}: meshing time ${old.ms} ms → ${row.ms} ms`);
  }
  for (const id of before.keys()) lines.push(`${id}: missing from this run`);
  if (lines.length && JSON.stringify(baseline.engines) !== JSON.stringify(current.engines)) {
    lines.unshift(`Engines: ${JSON.stringify(baseline.engines)} → ${JSON.stringify(current.engines)}`);
  }
  return lines;
}
