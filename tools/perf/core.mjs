export function median(values) {
  if (!values.length || values.some(v => !Number.isFinite(v) || v <= 0)) throw new Error('Invalid timing samples');
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
}
export function regressions(current, baseline) {
  return Object.entries(current).filter(([key, ms]) => {
    if (!(baseline[key] > 0)) throw new Error(`Missing baseline: ${key}`);
    return ms > baseline[key] * 3;
  }).map(([key]) => key);
}
export function exitCodeForRegressions(flagged, strict) {
  return strict && flagged.length ? 1 : 0;
}
export function sample(events, kind, file, started, markerType = kind) {
  const matches = events.filter(e => kind === 'launch' ? e.event === 'interactive' : e.event === 'open' && e.file === file && e.type === markerType);
  if (matches.length !== 1) throw new Error(`Expected one correlated ${kind} marker, received ${matches.length}`);
  const value = kind === 'launch' ? matches[0].end - started : matches[0].ms;
  if (!Number.isFinite(value) || value <= 0) throw new Error('Invalid marker duration');
  return value;
}
/** Per-process working sets from Electron's app.getAppMetrics(), reduced to the
 *  three numbers the report tracks: main, the largest renderer (tab), and the
 *  utility/worker processes summed. KiB throughout, missing types read 0. */
export function aggregateMemory(metrics) {
  let main = 0, tab = 0, utility = 0;
  for (const m of metrics ?? []) {
    const kb = m?.memory?.workingSetSize;
    if (!Number.isFinite(kb) || kb < 0) continue;
    if (m.type === 'Browser') main = kb;
    else if (m.type === 'Tab') tab = Math.max(tab, kb);
    else if (m.type === 'Utility') utility += kb;
  }
  return { main, tab, utility };
}
