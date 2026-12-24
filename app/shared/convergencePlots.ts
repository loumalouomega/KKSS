/** Browser-safe plots used by Home and the self-contained review export. */
interface Sample { iteration: number; time?: number; converged: boolean | null; residual?: number; criterion?: string }
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
type Envelope = (values: Float64Array, width: number) => Float64Array | undefined;

// Home has no Wasm permission. Match the export kernel without changing its CSP.
// Each bucket retains both endpoints and extrema. Negative entries encode
// -(index + 1) to break the polyline where missing values were skipped.
export function selectEnvelope(values: Float64Array, width: number): Float64Array {
  const selected: number[] = [];
  let previous = -1;
  for (let start = 0; start < values.length; start += width) {
    let first = -1, low = -1, high = -1, last = -1;
    const end = Math.min(start + width, values.length);
    for (let i = start; i < end; i++) {
      if (!Number.isFinite(values[i])) continue;
      if (first < 0) first = i;
      if (low < 0 || values[i] < values[low]) low = i;
      if (high < 0 || values[i] > values[high]) high = i;
      last = i;
    }
    for (const i of [first, Math.min(low, high), Math.max(low, high), last]) {
      if (i <= previous) continue;
      let gap = false;
      for (let j = previous + 1; j < i; j++) {
        if (!Number.isFinite(values[j])) { gap = true; break; }
      }
      selected.push(gap ? -i - 1 : i);
      previous = i;
    }
  }
  return Float64Array.from(selected);
}

function plot(samples: Sample[], values: Float64Array, label: string, accelerate?: Envelope): string {
  const width = values.length <= 3360 ? 1 : Math.ceil(values.length / 840);
  const points = (width > 1 ? accelerate?.(values, width) : undefined) ?? selectEnvelope(values, width);
  if (!points.length) return `<p>${escape(label)}: unavailable.</p>`;
  let min = Infinity, max = -Infinity;
  for (const point of points) {
    const value = values[point < 0 ? -point - 1 : point];
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const x = (i: number) => values.length === 1 ? 480 : 60 + 840 * i / (values.length - 1);
  // Solver round-off must not be stretched to look like a change.
  const flat = max - min <= 1e-9 * Math.max(Math.abs(max), Math.abs(min));
  const y = (v: number) => flat ? 80 : 125 - 90 * (v - min) / (max - min);
  let previous = -1;
  const marks = Array.from(points, point => {
    const i = point < 0 ? -point - 1 : point;
    const v = values[i];
    const line = point >= 0 && previous >= 0 ? `<line x1="${x(previous)}" y1="${y(values[previous])}" x2="${x(i)}" y2="${y(v)}" stroke="currentColor"/>` : '';
    previous = i;
    return `${line}<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="currentColor"><title>${escape(`Step ${samples[i].iteration}, time ${samples[i].time ?? 'unavailable'}: ${v}`)}</title></circle>`;
  }).join('');
  return `<figure><figcaption>${escape(label)}</figcaption><svg role="img" aria-label="${escape(label)}" viewBox="0 0 960 160" style="width:100%;max-width:960px"><text x="5" y="20" fill="currentColor">${min.toExponential(3)} – ${max.toExponential(3)}</text>${marks}<text x="60" y="155" fill="currentColor">${width > 1 ? 'Sampled steps with extrema' : 'Recorded solution steps'}. Missing values leave gaps</text></svg></figure>`;
}

/** Monitor points against the sample they were saved at; the ids are the user's own monitor ids. */
export function monitorPlots(series: { id: string; component: number; values: (number | null)[] }[]): string {
  const several = new Set(series.filter(s => s.component > 0).map(s => s.id));
  return series.map(s => plot(s.values.map((_, i) => ({ iteration: i + 1, converged: null })),
    Float64Array.from(s.values, v => v ?? NaN), `Monitor ${s.id}${several.has(s.id) ? ` [${'XYZ'[s.component]}]` : ''}`)).join('');
}

export function convergencePlots(samples: Sample[], accelerate?: Envelope): string {
  if (!samples.length) return '<p>Convergence history is unavailable.</p>';
  const chart = (values: Float64Array, label: string): string => plot(samples, values, label, accelerate);
  const criteria = new Set<string>();
  for (const s of samples) {
    if (s.residual !== undefined) criteria.add(s.criterion ?? 'undeclared');
    if (criteria.size > 1) break;
  }
  return chart(Float64Array.from(samples, s => s.converged === null ? NaN : Number(s.converged)), 'Solve-step outcomes (1 = converged, 0 = not converged)') +
    (criteria.size > 1 ? '<p>Residual plot unavailable: recorded criteria differ.</p>' :
      chart(Float64Array.from(samples, s => typeof s.residual === 'number' ? s.residual : NaN), `Solver-reported residual norm (${[...criteria][0] ?? 'criterion unavailable'}; units undeclared)`));
}
