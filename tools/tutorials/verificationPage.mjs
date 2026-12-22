// One table of every tutorial's recorded verification. Pure:
// reads the published verification.json records, never runs a solver.
import { benchmarkChecks, completeLevels, passedChecks } from './verificationInputs.mjs';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { checkRows } from './docIslands.mjs';

const BEGIN = '<!-- verification:table:begin -->';
const END = '<!-- verification:table:end -->';
const cell = (t) => String(t).replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function loadReports(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'verification.json')))
    .map((e) => JSON.parse(fs.readFileSync(path.join(dir, e.name, 'verification.json'), 'utf8')))
    .sort((a, b) => String(a.case).localeCompare(String(b.case)));
}

export function renderTable(reports) {
  const lines = ['| Case | Check | Status | Measured | Limit | Reason | Kratos | Mesh |', '|---|---|---|---|---|---|---|---|'];
  for (const r of reports) {
    const mesh = `${r.nodes ?? '?'} nodes${r.elements ? ` / ${r.elements} cells` : ''}`;
    const rows = checkRows(r.checks).filter((row) => row.limit);
    if (!rows.length) lines.push(`| ${cell(r.case)} | — (no asserted limit recorded) | — | | | | ${cell(r.kratos)} | ${cell(mesh)} |`);
    for (const row of rows) lines.push(`| ${cell(r.case)} | \`${cell(row.name)}\` | ${cell(row.status)} | ${cell(row.measured)} | ${cell(row.limit)} | ${cell(row.reason)} | ${cell(r.kratos)} | ${cell(mesh)} |`);
  }
  return lines.join('\n');
}

const CONV_BEGIN = '<!-- verification:convergence:begin -->';
const CONV_END = '<!-- verification:convergence:end -->';

/**
 * Richardson extrapolation for three levels with unequal refinement ratios.
 * Mirrors `richardson` in app/main/services/workflows/refinement.ts (same
 * bisection on the unequal-ratio order equation; safety factor 1.25 in the
 * 125 multiplier) — keep the two in sync by hand. Expects h ascending
 * (finest first) with matching values; returns undefined when the levels do
 * not converge monotonically enough to define an order.
 */
function richardson(h, f) {
  const [h1, h2, h3] = h, [f1, f2, f3] = f;
  if (![...h, ...f].every(Number.isFinite) || !(h1 > 0 && h2 > h1 && h3 > h2)) return undefined;
  const d21 = f2 - f1, d32 = f3 - f2;
  const floor = Number.EPSILON * Math.max(...f.map(Math.abs), Number.MIN_VALUE) * 32;
  if (Math.abs(d21) <= floor || Math.abs(d32) <= floor || Math.sign(d21) !== Math.sign(d32)) return undefined;
  const r21 = h2 / h1, r32 = h3 / h2;
  if (r21 <= 1.000001 || r32 <= 1.000001) return undefined;
  const target = Math.log(Math.abs(d32 / d21));
  const predicted = (p) => p * Math.log(r21) + Math.log(Math.expm1(p * Math.log(r32))) - Math.log(Math.expm1(p * Math.log(r21)));
  let lo = 1e-6, hi = 100;
  if (target <= predicted(lo) || target >= predicted(hi)) return undefined;
  for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; if (predicted(mid) < target) lo = mid; else hi = mid; }
  const observedOrder = (lo + hi) / 2;
  const correction = d21 / Math.expm1(observedOrder * Math.log(r21));
  const extrapolatedValue = f1 - correction;
  const gciPercent = f1 === 0 ? null : 125 * Math.abs(correction / f1);
  if (![observedOrder, extrapolatedValue, ...(gciPercent === null ? [] : [gciPercent])].every(Number.isFinite)) return undefined;
  return { ratios: [r21, r32], observedOrder, extrapolatedValue, gciPercent };
}

const EIGEN_LEVELS = ['eigen-coarse', 'eigen', 'eigen-fine'];
const EIGEN_MODES = [
  { label: 'first lateral (mode 1)', value: 'first_lateral_frequency_Hz', ref: 'first_lateral_timoshenko_reference_Hz' },
  { label: 'second vertical (mode 2)', value: 'second_vertical_frequency_Hz', ref: 'second_vertical_timoshenko_reference_Hz' },
];
const num = (x, d = 4) => Number(x.toFixed(d));

/**
 * Mesh-convergence evidence from the eigen coarse/base/fine trio: same
 * cantilever geometry and solver settings family at three resolutions, so
 * h ∝ elements^(−1/3) (uniform refinement of the same domain) and errors are
 * taken against the Timoshenko first-order shear reference each record
 * carries. Three levels cannot prove an asymptotic range — the section says
 * so; the observed order and fine-level GCI (Fs = 1.25) are the same
 * quantities the app's study refinement reports.
 */
export function renderConvergence(reports) {
  // All three levels record case 'eigen' (verify_eigen does not distinguish
  // them), so the levels are picked by element count: fewest = coarse,
  // most = fine, the remaining middle record = base.
  const candidates = reports.filter((r) => r.case === 'eigen' && Number.isFinite(r.elements)).sort((a, b) => a.elements - b.elements);
  const levels = candidates.length >= 3 ? [candidates[0], candidates[Math.floor(candidates.length / 2)], candidates[candidates.length - 1]] : [];
  if (levels.length < 3) {
    return [
      'Mesh-convergence evidence is unavailable: the eigen coarse/base/fine records are not all published.',
      renderAnalyticalConvergence(reports),
    ].join('\n\n');
  }
  const intro = 'The cantilever eigenfrequency cases (`eigen-coarse`, `eigen`, `eigen-fine`) solve the same geometry with the same solver settings family at three resolutions, so their characteristic size scales as elements^(−1/3). Errors below are measured against each record\u2019s Timoshenko (first-order shear) reference — convergence toward that theory, not toward an exact solution — and with only three levels the asymptotic range is an assumption, stated rather than proven. Observed order and the fine-level grid-convergence index use the same unequal-ratio Richardson extrapolation as study refinement in run review (safety factor 1.25).';
  const blocks = [intro];
  for (const mode of EIGEN_MODES) {
    const rows = levels.map((r, i) => ({
      id: EIGEN_LEVELS[i], elements: r.elements,
      h: Math.pow(r.elements, -1 / 3),
      f: r.checks?.[mode.value], ref: r.checks?.[mode.ref],
    }));
    if (rows.some((row) => !Number.isFinite(row.f) || !Number.isFinite(row.ref))) continue;
    // richardson() wants ascending h (finest first) with matching values.
    const asc = [...rows].reverse();
    const fit = richardson(asc.map((row) => row.h), asc.map((row) => row.f));
    const lines = [`### Cantilever ${mode.label}`, '', '| Level | Elements | Frequency (Hz) | Error vs Timoshenko |', '|---|---|---|---|'];
    for (const row of rows) lines.push(`| ${cell(row.id)} | ${row.elements} | ${num(row.f, 3)} | ${num(Math.abs(row.f - row.ref) / row.ref * 100, 2)} % |`);
    if (fit) {
      lines.push('', `Observed order **${num(fit.observedOrder, 2)}**, extrapolated frequency **${num(fit.extrapolatedValue, 3)} Hz**, fine-level GCI **${fit.gciPercent === null ? 'n/a' : `${num(fit.gciPercent, 2)} %`}** (refinement ratios ${num(fit.ratios[1], 2)} coarse-to-base and ${num(fit.ratios[0], 2)} base-to-fine).`);
    } else {
      lines.push('', 'No observed order: the three levels do not converge monotonically enough for a Richardson fit.');
    }
    blocks.push(lines.join('\n'));
  }
  blocks.push(renderAnalyticalConvergence(reports));
  return blocks.join('\n\n');
}

function renderAnalyticalConvergence(reports) {
  const families = [
    {
      id: 'cantilever-three-mesh',
      title: 'Three-mesh structural cantilever',
      quantity: 'max_abs_z_displacement_mm',
      reference: 'beam_reference_mm',
      unit: 'mm',
      extra: ['support_force_balance_relative', 'support_moment_balance_relative'],
    },
    {
      id: 'end-loaded-three-mesh',
      title: 'Three-mesh end-loaded cantilever',
      quantity: 'tip_down_mm', label: 'downward tip displacement',
      reference: 'beam_reference_mm',
      unit: 'mm',
      extra: ['support_force_balance_relative', 'support_moment_balance_relative'],
    },
    {
      id: 'heated-slab-three-mesh',
      title: 'Three-mesh insulated heated slab',
      quantity: 'peak_rise_K', label: 'peak temperature rise',
      reference: 'peak_rise_expected_K',
      unit: 'K',
      extra: ['insulated_face_flux_relative', 'fixed_face_heat_balance_relative'],
    },
  ];
  return families.map((family) => {
    const levels = reports
      .filter((report) => report.verificationFamily === family.id)
      .sort((a, b) => ['coarse', 'base', 'fine'].indexOf(a.verificationLevel) -
        ['coarse', 'base', 'fine'].indexOf(b.verificationLevel));
    const lines = [`### ${family.title}`, '', 'Checks use the declared analytical reference and signed equilibrium/boundary evidence; solver histories remain in each run’s `verification.json`.'];
    if (!completeLevels(levels) || levels.some((row) => !Number.isFinite(row.checks?.[family.quantity]) ||
        !Number.isFinite(row.checks?.[family.reference]) || row.checks[family.reference] !== levels[0].checks[family.reference])) {
      lines.push('', '**Not assessed:** all three solver-verified coarse/base/fine records are required. No result or convergence order is inferred from incomplete evidence.');
      return lines.join('\n');
    }
    lines.push('', `| Level | Nodes / cells | ${family.label ?? family.quantity.replaceAll('_', ' ')} (${family.unit}) | Analytical error | Balance checks |`,
      '|---|---:|---:|---:|---|');
    const rows = levels.map((report) => {
      const observed = report.checks[family.quantity];
      const reference = report.checks[family.reference];
      const errors = family.extra.map((key) => {
        const check = report.checks[key];
        return check?.status ? `${key}: ${check.status}` : `${key}: indeterminate`;
      });
      return {
        id: report.verificationLevel,
        elements: report.elements,
        nodes: report.nodes,
        h: Math.pow(report.elements, -1 / 3),
        value: observed,
        error: Math.abs(observed - reference) / Math.max(Math.abs(reference), 1e-12),
        balances: errors.join('; '),
      };
    });
    for (const row of rows) {
      lines.push(`| ${row.id} | ${row.nodes} / ${row.elements} | ${num(row.value, 6)} | ${num(row.error * 100, 2)} % | ${cell(row.balances)} |`);
    }
    if (levels.some(row => !passedChecks(row, benchmarkChecks[family.id] ?? family.extra))) {
      lines.push('', 'Observed order and GCI are **unavailable** because required checks failed or are indeterminate.');
      return lines.join('\n');
    }
    const fit = richardson([...rows].reverse().map((row) => row.h), [...rows].reverse().map((row) => row.value));
    lines.push('', fit
      ? `Observed order **${num(fit.observedOrder, 2)}**, extrapolated ${family.label ?? family.quantity.replaceAll('_', ' ')} **${num(fit.extrapolatedValue, 6)} ${family.unit}**, fine-level GCI **${fit.gciPercent == null ? 'unavailable (zero finest value)' : `${num(fit.gciPercent, 2)} %`}**. Three levels do not prove an asymptotic range.`
      : 'Observed order and GCI are **unavailable**: the values are not monotone enough for a Richardson fit.');
    return lines.join('\n');
  }).join('\n\n');
}

function fillIsland(markdown, begin, end, body) {
  const a = markdown.indexOf(begin), b = markdown.indexOf(end);
  if (a < 0 || b < a || b < a + begin.length) throw new Error(`verification page markers missing: ${begin}`);
  return `${markdown.slice(0, a + begin.length)}\n\n${body}\n\n${markdown.slice(b)}`;
}

export function renderPage(markdown, reports) {
  return fillIsland(fillIsland(markdown, BEGIN, END, renderTable(reports)), CONV_BEGIN, CONV_END, renderConvergence(reports));
}
