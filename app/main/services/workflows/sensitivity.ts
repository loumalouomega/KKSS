/**
 * Main-effect sensitivity analysis over a finished sweep's ParameterTable.
 *
 * Pure. Rows with a missing (`null`) quantity or parameter value are excluded
 * and counted; fewer than `parameters + 2` valued rows yields an explicit
 * "not enough runs" result, never a fabricated number.
 */
import type { QuantityComparison } from './comparison';
import type { ParameterTable } from './parameterTable';

export interface SensitivityEffect {
  parameter: string;
  /** Main effect: slope of the least-squares linear fit in normalized [0, 1] parameter units. */
  effect: number;
  absEffect: number;
  /** Share of total |effect| sum (0..1), or 0 when all effects are zero. */
  share: number;
  min: number;
  max: number;
}

export interface SensitivityResult {
  available: boolean;
  reason?: string;
  quantity: QuantityComparison['definition'];
  unit?: string;
  rSquared: number | null;
  intercept: number | null;
  validRows: number;
  omittedRows: number;
  effects: SensitivityEffect[];
  findings: string[];
}

const esc = (value: unknown): string => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const tick = (value: number): string => Number.isInteger(value) ? String(value) : Number(value.toPrecision(4)).toString();

/**
 * Solves `A * x = b` via Gaussian elimination with partial pivoting.
 * Returns `null` when `A` is singular or ill-conditioned.
 */
export function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  if (n === 0 || b.length !== n) return null;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotMax = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > pivotMax) { pivotMax = val; pivotRow = r; }
    }
    if (pivotMax < 1e-12 || !Number.isFinite(pivotMax)) return null;
    if (pivotRow !== col) [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    const diag = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / diag;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) sum -= M[i][j] * x[j];
    x[i] = sum / M[i][i];
    if (!Number.isFinite(x[i])) return null;
  }
  return x;
}

export function varyingNumericParameters(table: ParameterTable): string[] {
  return table.parameters.filter(param => {
    const present = table.rows
      .map(row => row.parameters[param])
      .filter((v): v is number => v !== null && typeof v === 'number' && Number.isFinite(v));
    const hasNonNumeric = table.rows.some(row => row.parameters[param] !== null && (typeof row.parameters[param] !== 'number' || !Number.isFinite(row.parameters[param] as number)));
    if (hasNonNumeric || present.length < 2) return false;
    return Math.max(...present) > Math.min(...present);
  });
}

export function computeSensitivity(table: ParameterTable): SensitivityResult {
  const numericParams = varyingNumericParameters(table);
  const valuedRows = table.rows.filter(row =>
    row.value !== null && Number.isFinite(row.value)
    && numericParams.every(p => typeof row.parameters[p] === 'number' && Number.isFinite(row.parameters[p] as number))
  );
  const omittedRows = table.rows.length - valuedRows.length;
  const findings: string[] = [];
  if (omittedRows > 0) findings.push(`${omittedRows} row${omittedRows === 1 ? '' : 's'} excluded (missing quantity or parameter value).`);

  const unavailable = (reason: string): SensitivityResult => ({
    available: false,
    reason,
    quantity: table.quantity,
    ...(table.unit ? { unit: table.unit } : {}),
    rSquared: null,
    intercept: null,
    validRows: valuedRows.length,
    omittedRows,
    effects: [],
    findings: [...findings, reason],
  });

  if (numericParams.length === 0) return unavailable('No varying numeric parameters are available for sensitivity analysis.');
  const required = numericParams.length + 2;
  if (valuedRows.length < required) {
    return unavailable(`Not enough runs: need at least ${required} valued rows for ${numericParams.length} parameter${numericParams.length === 1 ? '' : 's'}, have ${valuedRows.length}.`);
  }

  const bounds = numericParams.map(param => {
    const vals = valuedRows.map(row => row.parameters[param] as number);
    return { param, min: Math.min(...vals), max: Math.max(...vals) };
  });
  if (bounds.some(b => b.max <= b.min)) {
    return unavailable('One or more parameters have zero range across the valued rows.');
  }

  const p = numericParams.length;
  const dim = p + 1;
  const X = valuedRows.map(row => [
    1,
    ...bounds.map(b => ((row.parameters[b.param] as number) - b.min) / (b.max - b.min)),
  ]);
  const y = valuedRows.map(row => row.value as number);

  const XtX = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  const Xty = new Array<number>(dim).fill(0);
  for (let i = 0; i < valuedRows.length; i++) {
    for (let j = 0; j < dim; j++) {
      Xty[j] += X[i][j] * y[i];
      for (let k = 0; k < dim; k++) XtX[j][k] += X[i][j] * X[i][k];
    }
  }
  const beta = solveLinearSystem(XtX, Xty);
  if (!beta) return unavailable('Design matrix is singular (collinear parameters).');

  const yMean = y.reduce((a, b) => a + b, 0) / y.length;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < valuedRows.length; i++) {
    let pred = 0;
    for (let j = 0; j < dim; j++) pred += X[i][j] * beta[j];
    ssRes += (y[i] - pred) ** 2;
    ssTot += (y[i] - yMean) ** 2;
  }
  const rSquared = ssTot === 0 ? (ssRes < 1e-12 ? 1 : 0) : Math.max(0, Math.min(1, 1 - ssRes / ssTot));

  const absSum = beta.slice(1).reduce((sum, v) => sum + Math.abs(v), 0);
  const effects: SensitivityEffect[] = bounds.map((b, idx) => {
    const effect = beta[idx + 1];
    const absEffect = Math.abs(effect);
    return {
      parameter: b.param,
      effect,
      absEffect,
      share: absSum > 0 ? absEffect / absSum : 0,
      min: b.min,
      max: b.max,
    };
  }).sort((a, b) => b.absEffect - a.absEffect);

  return {
    available: true,
    quantity: table.quantity,
    ...(table.unit ? { unit: table.unit } : {}),
    rSquared,
    intercept: beta[0],
    validRows: valuedRows.length,
    omittedRows,
    effects,
    findings,
  };
}

/**
 * Self-contained inline SVG ranked bar chart of main effects.
 * Returns empty string when sensitivity is unavailable.
 */
export function sensitivityBarSvg(result: SensitivityResult): string {
  if (!result.available || result.effects.length === 0) return '';
  const rowH = 28;
  const top = 24;
  const bottom = 30;
  const left = 180;
  const right = 84;
  const w = 560;
  const h = top + bottom + result.effects.length * rowH;
  const plotW = w - left - right;
  const maxAbs = Math.max(...result.effects.map(e => e.absEffect), 1e-12);
  const zeroX = left + plotW / 2;
  const scale = (plotW / 2) / maxAbs;

  const bars = result.effects.map((e, i) => {
    const y = top + i * rowH + 4;
    const barH = rowH - 8;
    const barW = Math.max(1, e.absEffect * scale);
    const barX = e.effect >= 0 ? zeroX : zeroX - barW;
    const fill = e.effect >= 0 ? '#1f6feb' : '#cf222e';
    const label = e.parameter.length > 24 ? `…${e.parameter.slice(-23)}` : e.parameter;
    return `<text x="${left - 8}" y="${y + barH - 4}" text-anchor="end" font-size="12"><title>${esc(e.parameter)}</title>${esc(label)}</text>`
      + `<rect x="${barX.toFixed(1)}" y="${y}" width="${barW.toFixed(1)}" height="${barH}" fill="${fill}" rx="2"><title>${esc(`${e.parameter}: ${tick(e.effect)} (share ${(e.share * 100).toFixed(1)}%)`)}</title></rect>`
      + `<text x="${w - right + 8}" y="${y + barH - 4}" font-size="11">${esc(`${e.effect >= 0 ? '+' : ''}${tick(e.effect)}`)}</text>`;
  }).join('');

  const caption = `Main-effect sensitivity for ${result.quantity.kind} ${result.quantity.field}/${result.quantity.component}${result.unit ? ` (${result.unit})` : ''} — R²=${result.rSquared !== null ? result.rSquared.toFixed(3) : 'n/a'}, ${result.validRows} rows${result.omittedRows ? ` (${result.omittedRows} omitted)` : ''}`;
  return `<figure><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(caption)}">`
    + `<rect width="${w}" height="${h}" fill="#fff" stroke="#ccc"/>`
    + `<line x1="${zeroX.toFixed(1)}" y1="${top}" x2="${zeroX.toFixed(1)}" y2="${h - bottom}" stroke="#888" stroke-dasharray="3,3"/>`
    + bars
    + `<text x="${left}" y="${h - 8}" font-size="11" fill="#555">Normalized linear main effects (0..1 per parameter)</text>`
    + `</svg><figcaption>${esc(caption)}</figcaption></figure>`;
}
