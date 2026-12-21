#!/usr/bin/env node
// Reconstructs CAD geometry (.brep + edits sidecar + .stp) for the planar and
// beam cases imported into doc/public/examples/kratos-upstream/ by reading each
// MDPA's element boundary, simplifying collinear runs and building the faces
// through the real CAD MCP server. No solver runs.
//
//   node tools/tutorials/upstreamGeometry.mjs [caseId ...]
// Needs a built app (out/) and a python3 (KKSS_TUTORIAL_PYTHON) for the stdio bridge.
//
// The 3D cases (press_fit/3D, self_contact) have no planar outline and are
// left mesh-only.
import fs from 'node:fs/promises';
import path from 'node:path';
import { root, servers } from './mcp.mjs';

const BASE = path.join(root, 'doc/public/examples/kratos-upstream');
const BLANK = path.join(root, 'cad/examples/BREP/blank.brep');

/** [caseId, mdpa path relative to the case, label for the geometry file]. */
const TARGETS = [
  ['beam_eigenvalue_analysis', 'source/Beam_Eigenfrequencies.mdpa', 'beam'],
  ['beam_nonlinear_cantilever', 'source/Beam_nonlinear_cantilever.mdpa', 'beam'],
  ['beam_roll_up', 'source/beam_roll_up.mdpa', 'beam'],
  ['press_fit', 'source/2D/press_fit.mdpa', 'press-fit-2d'],
  ['body_fitted_cylinder_100Re', 'source/test_cylinder_100Re.mdpa', 'channel-cylinder'],
  ['low_mach_thermally_driven_cavity', 'source/low_mach_cavity.mdpa', 'cavity'],
  ['naca0012_potential_incompressible_flow', 'source/naca0012.mdpa', 'naca0012-domain'],
  ['naca0012_transonic_scheme', 'source/naca0012.mdpa', 'naca0012-domain'],
  ['consolidation_2D', 'source/consolidation_2D.mdpa', 'soil-block'],
  ['undrained_soil_column_2D', 'source/undrained_soil_column_2D.mdpa', 'soil-column'],
  ['solitary_wave', 'source/solitary_wave.mdpa', 'wave-channel'],
];

const section = (text, re) => [...text.matchAll(re)];

function parse(text) {
  const nodes = new Map();
  const n = /Begin Nodes\n([\s\S]*?)End Nodes/.exec(text);
  for (const line of n[1].trim().split('\n')) {
    const [id, x, y, z] = line.trim().split(/\s+/);
    nodes.set(Number(id), [Number(x), Number(y), Number(z)]);
  }
  const bodies = [];
  for (const m of section(text, /Begin Elements (\S+)[^\n]*\n([\s\S]*?)End Elements/g)) {
    const elems = m[2].trim().split('\n').filter(Boolean).map((l) => l.trim().split(/\s+/).slice(2).map(Number));
    bodies.push({ type: m[1], elems });
  }
  return { nodes, bodies };
}

/** Corner-node boundary edges of one body (an edge used by exactly one element). */
function boundaryLoops(body, nodes) {
  const corners = (e) => (/2D3N|3N/.test(body.type) ? e.slice(0, 3) : e.slice(0, 4));
  const count = new Map();
  for (const e of body.elems) {
    const c = corners(e);
    for (let i = 0; i < c.length; i++) {
      const a = c[i], b = c[(i + 1) % c.length];
      const k = a < b ? `${a}-${b}` : `${b}-${a}`;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  }
  const adj = new Map();
  for (const [k, c] of count) {
    if (c !== 1) continue;
    const [a, b] = k.split('-').map(Number);
    (adj.get(a) ?? adj.set(a, []).get(a)).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)).push(a);
  }
  const seen = new Set();
  const loops = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop = [start];
    seen.add(start);
    let prev = -1, cur = start;
    for (;;) {
      const next = adj.get(cur).find((v) => v !== prev && !(v === start && loop.length < 3) && (!seen.has(v) || v === start));
      if (next === undefined || next === start) break;
      loop.push(next);
      seen.add(next);
      prev = cur;
      cur = next;
    }
    loops.push(loop.map((id) => nodes.get(id)));
  }
  return loops;
}

const area = (pts) => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + (p[0] * q[1] - q[0] * p[1]); }, 0) / 2;

function simplify(pts) {
  let out = pts.slice();
  for (let changed = true; changed;) {
    changed = false;
    const next = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], b = out[i], c = out[(i + 1) % out.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const scale = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
      if (Math.abs(cross) / scale < 1e-9 && out.length > 3) changed = true;
      else next.push(b);
    }
    out = next;
  }
  return out;
}

const mcp = await servers();
const selected = process.argv.slice(2);
let failed = false;
try {
  for (const [id, mdpaRel, label] of TARGETS) {
    if (selected.length && !selected.includes(id)) continue;
    const dir = path.join(BASE, id);
    const { nodes, bodies } = parse((await fs.readFile(path.join(dir, mdpaRel), 'utf8')).replace(/\r\n?/g, '\n'));
    const isBeam = bodies.every((b) => /Beam/.test(b.type));
    const geometry = path.join(dir, 'geometry', `${label}.brep`);
    await fs.mkdir(path.dirname(geometry), { recursive: true });
    await fs.copyFile(BLANK, geometry);
    for (const f of [`${geometry}.edits.json`]) await fs.rm(f, { force: true });
    try {
      let ops = [];
      const faceLoops = []; // per body: edge-id range for addSurfaceFromLines
      let edgeCursor = 0;
      if (isBeam) {
        const pts = [...nodes.values()];
        const xs = pts.map((p) => p[0]);
        ops.push({ op: 'addPolyline', points: [[Math.min(...xs), 0, 0], [Math.max(...xs), 0, 0]], closed: false });
      } else {
        for (const body of bodies) {
          const loops = boundaryLoops(body, nodes).map(simplify).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
          const ids = [];
          for (const loop of loops) {
            ops.push({ op: 'addPolyline', points: loop.map(([x, y, z]) => [x, y, z]), closed: true });
            for (let i = 0; i < loop.length; i++) ids.push(`edge-${edgeCursor + i}`);
            edgeCursor += loop.length;
          }
          faceLoops.push(ids);
        }
      }
      const added = await mcp.call('cad__apply_edit_ops', { path: geometry, ops });
      if (!added.report?.every((row) => row.accepted && row.applied !== false)) throw new Error('polyline ops were not applied');
      if (!isBeam) {
        const faces = await mcp.call('cad__apply_edit_ops', { path: geometry, ops: faceLoops.map((edges) => ({ op: 'addSurfaceFromLines', edges })) });
        if (!faces.report?.every((row) => row.accepted && row.applied !== false)) throw new Error('CAD did not build the face(s): ' + JSON.stringify(faces.report));
      }
      const info = await mcp.call('cad__load_model', { path: geometry });
      const faceCount = (info.solids ?? []).reduce((n, solid) => n + (solid.faceIds ?? []).length, 0);
      if (!isBeam && faceCount !== bodies.length) throw new Error(`expected ${bodies.length} face(s), CAD built ${faceCount}`);
      await mcp.call('cad__export_brep', { path: geometry, targetFormat: 'step', outputPath: geometry.replace(/\.brep$/, '.stp'), deterministic: true });
      console.log(`${id}: ${label} ok (${ops.length} polylines, ${faceCount} faces, bbox ${JSON.stringify(info.bbox.max)})`);
    } catch (error) {
      failed = true;
      console.error(`${id}: FAILED ${error.message}`);
    }
  }
} finally {
  await mcp.close();
}
if (failed) process.exit(1);
