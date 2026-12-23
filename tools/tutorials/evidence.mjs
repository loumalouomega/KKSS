// What has been checked against a known answer, per simulation type. Each claim
// cites the tutorial records that carry it: the documentation build fails when
// a cited record or check is missing or did not pass. A case that only ran to
// the end is not evidence and is not listed here.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { checkRows } from './docIslands.mjs';

/** `verified`: compared with an analytical or published answer. `partial`: only
 *  bounds, conservation or a trivial state were checked. */
export const CLAIMS = [
  { problemtype: 'structural', status: 'verified', covers: 'Linear static, 3D solids: deflection and stress concentration, against beam and Kirsch-type formulas', evidence: { 'end-loaded': ['end_deflection_relative_error', 'support_force_balance_relative'], 'plate-hole': ['peak_von_mises_relative_error'] } },
  { problemtype: 'structural', status: 'verified', covers: 'Linear eigenvalue analysis, 3D solids: bending and axial frequencies', evidence: { 'eigen-fine': ['first_lateral_frequency_relative_error', 'second_vertical_frequency_relative_error'], 'eigen-free-free': ['freefree_axial_relative_error'] } },
  { problemtype: 'structural', status: 'verified', covers: 'Linear thermal stress and bimetal bending, 3D solids', evidence: { 'thermal-stress-free': ['free_bar_expansion_relative_error'], 'thermal-stress-clamped': ['clamped_bar_stress_relative_error'], 'thermal-stress-bimetal': ['bimetal_tip_deflection_relative_error'] } },
  { problemtype: 'structural', status: 'partial', covers: 'Harmonic response: resonance frequency and amplitude, checked to about a third', evidence: { 'shake-table': ['peak_frequency_relative_error', 'amplification_ratio_error'] } },
  { problemtype: 'convectionDiffusion', status: 'verified', covers: 'Stationary linear conduction, convection and volume generation, 3D', evidence: { thermal: ['linear_temperature_error_K'], 'thermal-convective': ['convective_profile_error_K'], 'thermal-generation': ['generation_profile_error_K'], 'heated-slab': ['heated_slab_profile_error_K'] } },
  { problemtype: 'fsi', status: 'verified', covers: '2D partitioned fluid-structure benchmark (Mok): tip deflection against published values', evidence: { fsi: ['tip_ux_peak_vs_published_error_m', 'tip_ux_final_vs_published_error_m'] } },
  { problemtype: 'potentialFlow', status: 'partial', covers: 'A uniform stream only', evidence: { 'potential-flow': ['potential_gradient_error_m_per_s'] } },
  { problemtype: 'shallowWater', status: 'partial', covers: 'A still basin only', evidence: { 'shallow-water': ['depth_error_m', 'water_volume_error_m3'] } },
  { problemtype: 'fluid', status: 'partial', covers: 'Laminar 2D flow: boundary values and volume conservation, no published flow solution', evidence: { fluid: ['flux_imbalance_m2_per_s', 'inlet_velocity_error_m_per_s'] } },
  { problemtype: 'rans', status: 'partial', covers: '2D obstacle channel and tunnel: conservation and drag consistency, no measured benchmark', evidence: { rans: ['flux_imbalance_m2_per_s', 'drag_vs_momentum_relative_error'], 'wind-tunnel': ['flux_imbalance_relative'] } },
  { problemtype: 'buoyancy', status: 'partial', covers: 'Square cavity heat transfer within 25% of a benchmark', evidence: { 'buoyancy-cavity': ['nusselt_relative_error'] } },
  { problemtype: 'conjugateHeatTransfer', status: 'partial', covers: 'Coupling convergence and mass conservation only', evidence: { 'conjugate-channel': ['mass_flux_imbalance_relative'] } },
  { problemtype: 'cosim', status: 'partial', covers: 'Coupled channel: boundary values and mass balance only', evidence: { cosim: ['ale_mass_balance_error'] } },
  { problemtype: 'twoFluids', status: 'partial', covers: 'Dam break: area conservation and front advance only', evidence: { 'two-fluids': ['water_area_drift'] } },
];

/** Problems with the claims: a missing record, or a cited check that is absent or did not pass. */
export function brokenClaims(dir, claims = CLAIMS) {
  const problems = [];
  for (const claim of claims) {
    for (const [tutorial, checks] of Object.entries(claim.evidence)) {
      const file = path.join(dir, tutorial, 'verification.json');
      const lost = `claim "${claim.problemtype}: ${claim.covers}" lost its evidence`;
      if (!fs.existsSync(file)) { problems.push(`${lost}: ${tutorial}/verification.json is missing`); continue; }
      const rows = checkRows(JSON.parse(fs.readFileSync(file, 'utf8')).checks);
      for (const name of checks) {
        const row = rows.find(r => r.name === name);
        if (!row || !row.limit) problems.push(`${lost}: ${tutorial} no longer bounds ${name}`);
        else if (row.status !== 'passed') problems.push(`${lost}: ${tutorial} ${name} is ${row.status}`);
      }
    }
  }
  return problems;
}

const BEGIN = '<!-- verification:status:begin -->';
const END = '<!-- verification:status:end -->';

export function renderStatusPage(text) {
  const rows = CLAIMS.map(c => `| ${c.problemtype} | ${c.status === 'verified' ? 'Verified' : 'Checked in part'} | ${c.covers} | ${Object.keys(c.evidence).join(', ')} |`);
  const table = ['| Simulation type | Status | Range covered | Records |', '|---|---|---|---|', ...rows, '', 'A type or range that is not listed is **not checked**.'].join('\n');
  const a = text.indexOf(BEGIN), b = text.indexOf(END);
  if (a < 0 || b < 0) throw new Error('status markers are missing');
  return `${text.slice(0, a + BEGIN.length)}\n${table}\n${text.slice(b)}`;
}
