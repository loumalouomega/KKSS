/**
 * Quadratic response-surface interpolation over 1 or 2 numeric parameters.
 *
 * Pure. Always labelled as an interpolation of solved runs, never a predicted
 * answer. Missing values are excluded and counted.
 */
import type { QuantityComparison } from './comparison';
import type { ParameterTable } from './parameterTable';
import { solveLinearSystem, varyingNumericParameters } from './sensitivity';

export interface ResponseSurfaceAxis {
  parameter: string;
  min: number;
  max: number;
}

export interface ResponseSurfaceResidual {
  studyId: string;
  name: string;
  point: number[];
  actual: number;
  fitted: number;
  residual: number;
}

export interface ResponseSurfaceResult {
  available: boolean;
  reason?: string;
  note: string;
  quantity: QuantityComparison['definition'];
  unit?: string;
  axes: ResponseSurfaceAxis[];
  terms: string[];
  coefficients: number[];
  rSquared: number | null;
  rmse: number | null;
  maxAbsResidual: number | null;
  residuals: ResponseSurfaceResidual[];
  validRows: number;
  omittedRows: number;
  findings: string[];
}

const INTERPOLATION_NOTE = 'Interpolation of solved runs only; not a predicted answer.';
const esc = (value: unknown): string => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const tick = (value: number): string => Number.isInteger(value) ? String(value) : Number(value.toPrecision(4)).toString();

function normalize(x: number, min: number, max: number): number {
  return (2 * (x - min)) / (max - min) - 1;
}

function basis1d(u1: number): number[] {
  return [1, u1, u1 * u1];
}

function basis2d(u1: number, u2: number): number[] {
  return [1, u1, u2, u1 * u1, u1 * u2, u2 * u2];
}

export function evaluateResponseSurface(surface: ResponseSurfaceResult, point: number[]): number | null {
  if (!surface.available || point.length !== surface.axes.length) return null;
  const u = surface.axes.map((axis, i) => normalize(point[i], axis.min, axis.max));
  const phi = u.length === 1 ? basis1d(u[0]) : basis2d(u[0], u[1]);
  let sum = 0;
  for (let i = 0; i < phi.length; i++) sum += phi[i] * surface.coefficients[i];
  return Number.isFinite(sum) ? sum : null;
}

export function computeResponseSurface(table: ParameterTable, requestedAxes?: string[]): ResponseSurfaceResult {
  const availableParams = varyingNumericParameters(table);
  const chosenNames = requestedAxes && requestedAxes.length > 0 ? requestedAxes : availableParams.slice(0, 2);

  const unavailable = (reason: string, validRows = 0, omittedRows = table.rows.length, findings: string[] = []): ResponseSurfaceResult => ({
    available: false,
    reason,
    note: INTERPOLATION_NOTE,
    quantity: table.quantity,
    ...(table.unit ? { unit: table.unit } : {}),
    axes: [],
    terms: [],
    coefficients: [],
    rSquared: null,
    rmse: null,
    maxAbsResidual: null,
    residuals: [],
    validRows,
    omittedRows,
    findings: [...findings, reason],
  });

  if (chosenNames.length === 0) return unavailable('No varying numeric parameters are available for a response surface.');
  if (chosenNames.length > 2) return unavailable('Response surface supports at most 2 parameters.');
  if (new Set(chosenNames).size !== chosenNames.length) return unavailable('Response surface axes must be distinct.');
  for (const name of chosenNames) {
    if (!availableParams.includes(name)) return unavailable(`Parameter "${name}" is not a varying numeric parameter.`);
  }

  const valuedRows = table.rows.filter(row =>
    row.value !== null && Number.isFinite(row.value)
    && chosenNames.every(p => typeof row.parameters[p] === 'number' && Number.isFinite(row.parameters[p] as number))
  );
  const omittedRows = table.rows.length - valuedRows.length;
  const findings: string[] = [];
  if (omittedRows > 0) findings.push(`${omittedRows} row${omittedRows === 1 ? '' : 's'} excluded (missing quantity or parameter value).`);

  const required = chosenNames.length === 1 ? 4 : 7;
  if (valuedRows.length < required) {
    return unavailable(
      `Not enough runs: need at least ${required} valued rows for a ${chosenNames.length}D quadratic response surface, have ${valuedRows.length}.`,
      valuedRows.length,
      omittedRows,
      findings,
    );
  }

  const axes: ResponseSurfaceAxis[] = chosenNames.map(parameter => {
    const vals = valuedRows.map(row => row.parameters[parameter] as number);
    return { parameter, min: Math.min(...vals), max: Math.max(...vals) };
  });
  if (axes.some(a => a.max <= a.min)) {
    return unavailable('One or more chosen axes have zero range across the valued rows.', valuedRows.length, omittedRows, findings);
  }

  const terms = axes.length === 1 ? ['1', 'u1', 'u1^2'] : ['1', 'u1', 'u2', 'u1^2', 'u1*u2', 'u2^2'];
  const X = valuedRows.map(row => {
    const u = axes.map(a => normalize(row.parameters[a.parameter] as number, a.min, a.max));
    return axes.length === 1 ? basis1d(u[0]) : basis2d(u[0], u[1]);
  });
  const y = valuedRows.map(row => row.value as number);
  const dim = terms.length;

  const XtX = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  const Xty = new Array<number>(dim).fill(0);
  for (let i = 0; i < valuedRows.length; i++) {
    for (let j = 0; j < dim; j++) {
      Xty[j] += X[i][j] * y[i];
      for (let k = 0; k < dim; k++) XtX[j][k] += X[i][j] * X[i][k];
    }
  }

  const coefficients = solveLinearSystem(XtX, Xty);
  if (!coefficients) {
    return unavailable('Design matrix is singular (insufficient distinct points for quadratic fit).', valuedRows.length, omittedRows, findings);
  }

  const yMean = y.reduce((a, b) => a + b, 0) / y.length;
  let ssTot = 0;
  let ssRes = 0;
  let maxAbsResidual = 0;
  const residuals: ResponseSurfaceResidual[] = valuedRows.map((row, i) => {
    let fitted = 0;
    for (let j = 0; j < dim; j++) fitted += X[i][j] * coefficients[j];
    const actual = y[i];
    const residual = actual - fitted;
    ssRes += residual * residual;
    ssTot += (actual - yMean) ** 2;
    if (Math.abs(residual) > maxAbsResidual) maxAbsResidual = Math.abs(residual);
    return {
      studyId: row.studyId,
      name: row.name,
      point: axes.map(a => row.parameters[a.parameter] as number),
      actual,
      fitted,
      residual,
    };
  });

  const rmse = Math.sqrt(ssRes / valuedRows.length);
  const rSquared = ssTot === 0 ? (ssRes < 1e-12 ? 1 : 0) : Math.max(0, Math.min(1, 1 - ssRes / ssTot));

  return {
    available: true,
    note: INTERPOLATION_NOTE,
    quantity: table.quantity,
    ...(table.unit ? { unit: table.unit } : {}),
    axes,
    terms,
    coefficients,
    rSquared,
    rmse,
    maxAbsResidual,
    residuals,
    validRows: valuedRows.length,
    omittedRows,
    findings,
  };
}

function colorRamp(t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  // Cool blue (#2b5c8f) -> light (#eef4f8) -> warm amber (#d95f02)
  let r: number, g: number, b: number;
  if (clamped < 0.5) {
    const s = clamped * 2;
    r = Math.round(43 + s * (238 - 43));
    g = Math.round(92 + s * (244 - 92));
    b = Math.round(143 + s * (248 - 143));
  } else {
    const s = (clamped - 0.5) * 2;
    r = Math.round(238 + s * (217 - 238));
    g = Math.round(244 + s * (95 - 244));
    b = Math.round(248 + s * (2 - 248));
  }
  return `rgb(${r},${g},${b})`;
}

/**
 * Self-contained inline SVG of the quadratic response surface with sample points.
 * Returns empty string when unavailable.
 */
export function responseSurfaceSvg(surface: ResponseSurfaceResult): string {
  if (!surface.available || surface.axes.length === 0) return '';
  const w = 520, h = 300, left = 68, right = 90, top = 20, bottom = 48;
  const plotW = w - left - right;
  const plotH = h - top - bottom;
  const qLabel = `${surface.quantity.kind} ${surface.quantity.field}/${surface.quantity.component}${surface.unit ? ` (${surface.unit})` : ''}`;

  if (surface.axes.length === 1) {
    const ax = surface.axes[0];
    const samples = 40;
    const curvePts: { x: number; y: number }[] = [];
    for (let i = 0; i <= samples; i++) {
      const x = ax.min + (i / samples) * (ax.max - ax.min);
      const y = evaluateResponseSurface(surface, [x]);
      if (y !== null) curvePts.push({ x, y });
    }
    const allY = [...curvePts.map(p => p.y), ...surface.residuals.map(r => r.actual)];
    const y0 = Math.min(...allY), y1 = Math.max(...allY);
    const sx = (x: number) => left + ((x - ax.min) / (ax.max - ax.min)) * plotW;
    const sy = (y: number) => top + plotH - (y1 === y0 ? plotH / 2 : ((y - y0) / (y1 - y0)) * plotH);
    const path = curvePts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
    const dots = surface.residuals.map(r =>
      `<circle cx="${sx(r.point[0]).toFixed(1)}" cy="${sy(r.actual).toFixed(1)}" r="4" fill="#1f6feb" stroke="#fff" stroke-width="1"><title>${esc(`${r.name}: ${ax.parameter}=${tick(r.point[0])}, actual=${tick(r.actual)}, fit=${tick(r.fitted)}`)}</title></circle>`
    ).join('');
    const caption = `${qLabel} vs ${ax.parameter} (quadratic fit, R²=${surface.rSquared?.toFixed(3) ?? 'n/a'}) — ${surface.note}`;
    return `<figure><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(caption)}">`
      + `<rect width="${w}" height="${h}" fill="#fff" stroke="#ccc"/>`
      + `<rect x="${left}" y="${top}" width="${plotW}" height="${plotH}" fill="none" stroke="#ddd"/>`
      + `<path d="${path}" fill="none" stroke="#d95f02" stroke-width="2"/>`
      + dots
      + `<text x="${left}" y="${h - 10}" font-size="11">${esc(`${ax.parameter}: ${tick(ax.min)} … ${tick(ax.max)}`)}</text>`
      + `<text x="6" y="${top + 10}" font-size="11">${esc(tick(y1))}</text>`
      + `<text x="6" y="${top + plotH}" font-size="11">${esc(tick(y0))}</text>`
      + `</svg><figcaption>${esc(caption)}</figcaption></figure>`;
  }

  const [ax1, ax2] = surface.axes;
  const gridN = 20;
  const cells: { i: number; j: number; val: number }[] = [];
  for (let j = 0; j < gridN; j++) {
    const x2 = ax2.min + ((j + 0.5) / gridN) * (ax2.max - ax2.min);
    for (let i = 0; i < gridN; i++) {
      const x1 = ax1.min + ((i + 0.5) / gridN) * (ax1.max - ax1.min);
      const val = evaluateResponseSurface(surface, [x1, x2]) ?? 0;
      cells.push({ i, j, val });
    }
  }
  const allVals = [...cells.map(c => c.val), ...surface.residuals.map(r => r.actual)];
  const zMin = Math.min(...allVals), zMax = Math.max(...allVals);
  const cellW = plotW / gridN, cellH = plotH / gridN;
  const rects = cells.map(c => {
    const t = zMax === zMin ? 0.5 : (c.val - zMin) / (zMax - zMin);
    const x = left + c.i * cellW;
    const y = top + plotH - (c.j + 1) * cellH;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(cellW + 0.5).toFixed(1)}" height="${(cellH + 0.5).toFixed(1)}" fill="${colorRamp(t)}"/>`;
  }).join('');

  const sx = (x1: number) => left + ((x1 - ax1.min) / (ax1.max - ax1.min)) * plotW;
  const sy = (x2: number) => top + plotH - ((x2 - ax2.min) / (ax2.max - ax2.min)) * plotH;
  const dots = surface.residuals.map(r =>
    `<circle cx="${sx(r.point[0]).toFixed(1)}" cy="${sy(r.point[1]).toFixed(1)}" r="4" fill="#111" stroke="#fff" stroke-width="1.2"><title>${esc(`${r.name}: (${tick(r.point[0])}, ${tick(r.point[1])}) actual=${tick(r.actual)}, fit=${tick(r.fitted)}`)}</title></circle>`
  ).join('');

  const barX = w - right + 16;
  const barW = 14;
  const legendSteps = 12;
  const legend = Array.from({ length: legendSteps }, (_, k) => {
    const t = k / (legendSteps - 1);
    const ly = top + plotH - ((k + 1) / legendSteps) * plotH;
    return `<rect x="${barX}" y="${ly.toFixed(1)}" width="${barW}" height="${(plotH / legendSteps + 0.5).toFixed(1)}" fill="${colorRamp(t)}"/>`;
  }).join('');

  const caption = `${qLabel} response surface over ${ax1.parameter} and ${ax2.parameter} (R²=${surface.rSquared?.toFixed(3) ?? 'n/a'}, RMSE=${surface.rmse !== null ? tick(surface.rmse) : 'n/a'}) — ${surface.note}`;
  return `<figure><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(caption)}">`
    + `<rect width="${w}" height="${h}" fill="#fff" stroke="#ccc"/>`
    + rects
    + `<rect x="${left}" y="${top}" width="${plotW}" height="${plotH}" fill="none" stroke="#666"/>`
    + dots
    + legend
    + `<text x="${barX + barW + 4}" y="${top + 10}" font-size="10">${esc(tick(zMax))}</text>`
    + `<text x="${barX + barW + 4}" y="${top + plotH}" font-size="10">${esc(tick(zMin))}</text>`
    + `<text x="${left}" y="${h - 10}" font-size="11">${esc(`${ax1.parameter}: ${tick(ax1.min)} … ${tick(ax1.max)}`)}</text>`
    + `<text x="6" y="${top + 10}" font-size="11">${esc(tick(ax2.max))}</text>`
    + `<text x="6" y="${top + plotH}" font-size="11">${esc(tick(ax2.min))}</text>`
    + `<text x="6" y="${top + plotH / 2}" font-size="10" fill="#444">${esc(ax2.parameter.length > 9 ? `…${ax2.parameter.slice(-8)}` : ax2.parameter)}</text>`
    + `</svg><figcaption>${esc(caption)}</figcaption></figure>`;
}
