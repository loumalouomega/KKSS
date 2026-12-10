import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { electronPath, root } from '../e2eShared.mjs';

// Roadmap, headless plan creation: `kkss --headless study plan` prints the same preview Home
// shows (and writes nothing), `study enqueue --plan` persists exactly that
// plan (paused, nothing started), and `study run` resumes it. Plan/enqueue
// need no MCP servers and no solver; only the final run drives the real
// service, queue and MCP start-up, and fails in dispatch on the dummy
// geometry below.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kkss-headless-'));
const profile = path.join(dir, 'profile');
const project = path.join(dir, 'project');
fs.mkdirSync(path.join(project, '.kkss'), { recursive: true });
const ref = (p) => ({ kind: 'project', path: p, revision: 'r0' });
const task = { id: 't1', studyId: 's1', runId: 'r1', kind: 'solve', state: 'waiting', dependencies: [], args: { mesh: 'gone/mesh.mdpa', runDirectory: '.kkss/runs/r1', runtimeRevision: 'x' }, inputRevision: 'x', requiredArtifacts: [] };
const write = (tasks) => fs.writeFileSync(path.join(project, '.kkss/project.json'), JSON.stringify({
  version: 1, id: 'p1', revision: 1, activeStudyId: 's1',
  studies: [{ id: 's1', name: 'Gone', source: ref('missing.stp'), meshing: {}, caseSettings: null, runs: [{ id: 'r1', studyId: 's1', sourceRevision: 'r0', meshRevision: 'r0', settings: {}, directory: '.kkss/runs/r1', state: 'waiting', artifacts: [] }] }],
  queue: { paused: true, tasks },
}));
const run = (args, extra = {}) => {
  const r = spawnSync(electronPath, [path.join(root, 'out/main.js'), '--no-sandbox', '--enable-unsafe-swiftshader', `--user-data-dir=${profile}`, '--headless', ...args], {
    cwd: root, encoding: 'utf8', timeout: 180_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, ...extra },
  });
  let report; try { report = JSON.parse(r.stdout); } catch { /* usage errors print text to stderr */ }
  return { code: r.status, report, stderr: r.stderr, stdout: r.stdout };
};
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
try {
  // Not a KKSS project.
  let r = run(['study', 'run', dir]);
  assert.equal(r.code, 3, r.stderr);
  assert.equal(r.report.outcome, 'error');
  // Bad usage prints the reason and exits 3.
  r = run(['study', 'run', project, '--timeout', '0']);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /--timeout must be a positive number/);
  // No persisted plan: nothing is created.
  write([]);
  r = run(['study', 'run', project]);
  assert.equal(r.code, 4);
  assert.equal(r.report.outcome, 'refused');
  assert.equal(r.report.started, false);
  // A plan revision that is not the persisted one starts nothing.
  write([task]);
  r = run(['study', 'run', project, '--plan', 'not-the-revision']);
  assert.equal(r.code, 4);
  assert.match(r.report.message, /not the persisted|nothing was started/i);
  assert.equal(JSON.parse(fs.readFileSync(path.join(project, '.kkss/project.json'), 'utf8')).queue.tasks[0].state, 'waiting');
  // The persisted plan resumes; the queue refuses the missing geometry, so the run fails (exit 1) with the reason.
  r = run(['study', 'run', project, '--no-review', '--timeout', '120', '--output', path.join(dir, 'report.json')]);
  assert.equal(r.code, 1, `${r.stderr}\n${JSON.stringify(r.report)}`);
  assert.equal(r.report.outcome, 'failed');
  assert.equal(r.report.started, true);
  assert.equal(r.report.tasks.length, 1);
  assert.notEqual(r.report.tasks[0].state, 'succeeded');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8')), r.report);

  // A second project with a real (dummy) source file: plan prints a document and writes nothing.
  const planProject = path.join(dir, 'plan-project');
  fs.mkdirSync(path.join(planProject, '.kkss'), { recursive: true });
  fs.writeFileSync(path.join(planProject, 'model.step'), 'dummy geometry');
  const revision = sha256(path.join(planProject, 'model.step'));
  fs.writeFileSync(path.join(planProject, '.kkss/project.json'), JSON.stringify({
    version: 1, id: 'p2', revision: 1, activeStudyId: 's1',
    studies: [{ id: 's1', name: 'Beam', source: { kind: 'project', path: 'model.step', revision }, meshing: {}, caseSettings: null, runs: [] }],
    queue: { paused: true, tasks: [] },
  }));
  const before = fs.readFileSync(path.join(planProject, '.kkss/project.json'), 'utf8');
  r = run(['study', 'plan', planProject, '--study', 's1', '--fresh-mesh', '--output', path.join(dir, 'plan.json')]);
  assert.equal(r.code, 0, `${r.stderr}\n${r.stdout}`);
  assert.equal(r.report.kind, 'queue-plan');
  assert.deepEqual(r.report.tasks.map((t) => t.kind), ['mesh', 'generate', 'solve']);
  assert.match(r.report.planRevision, /^[0-9a-f]{64}$/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')), r.report);
  assert.equal(fs.readFileSync(path.join(planProject, '.kkss/project.json'), 'utf8'), before, 'study plan writes nothing');
  // --stale-only on a study with no runs plans a rebuild with its readiness.
  r = run(['study', 'plan', planProject, '--study', 's1', '--stale-only']);
  assert.equal(r.code, 0, `${r.stderr}\n${r.stdout}`);
  assert.ok(r.report.readiness);
  assert.equal(typeof r.report.rebuilds, 'string');
  // A sweep file expands without persisting anything.
  fs.writeFileSync(path.join(dir, 'sweep.json'), JSON.stringify({ kind: 'geometry', variable: 't', values: ['1', '2'] }));
  r = run(['study', 'plan', planProject, '--study', 's1', '--sweep', path.join(dir, 'sweep.json')]);
  assert.equal(r.code, 0, `${r.stderr}\n${r.stdout}`);
  assert.equal(r.report.runCount, 2);
  assert.equal(r.report.tasks.length, 8);
  // A bad sweep file is refused, and a plan needs its study.
  fs.writeFileSync(path.join(dir, 'bad-sweep.json'), JSON.stringify({ kind: 'parameters' }));
  r = run(['study', 'plan', planProject, '--study', 's1', '--sweep', path.join(dir, 'bad-sweep.json')]);
  assert.equal(r.code, 4);
  r = run(['study', 'plan', planProject]);
  assert.equal(r.code, 3);
  // --on-not-converged hold freezes the policy into the solve task; a bad value is usage.
  r = run(['study', 'plan', planProject, '--study', 's1', '--fresh-mesh', '--on-not-converged', 'hold']);
  assert.equal(r.code, 0, `${r.stderr}\n${r.stdout}`);
  assert.equal(r.report.tasks.find((t) => t.kind === 'solve').args.onNotConverged, 'hold');
  assert.match(r.report.summary.join('\n'), /hold dependents when not converged/);
  r = run(['study', 'plan', planProject, '--study', 's1', '--on-not-converged', 'sometimes']);
  assert.equal(r.code, 3);
  // --guards freezes the stop policy into the solve task and names what it cannot evaluate.
  r = run(['study', 'plan', planProject, '--study', 's1', '--fresh-mesh', '--guards', JSON.stringify({ wallClockSeconds: 3600, divergence: { factor: 5, windowSteps: 5 } })]);
  assert.equal(r.code, 0, `${r.stderr}\n${r.stdout}`);
  assert.deepEqual(r.report.tasks.find((t) => t.kind === 'solve').args.guards, { wallClockSeconds: 3600, divergence: { factor: 5, windowSteps: 5 } });
  assert.match(r.report.summary.join('\n'), /guards \(wall clock 3600s, divergence ×5\/5 steps\)/);
  r = run(['study', 'plan', planProject, '--study', 's1', '--guards', '{"wallClockSeconds":0}']);
  assert.equal(r.code, 3);

  // Enqueue persists exactly the printed plan: paused, nothing started.
  const planDoc = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  r = run(['study', 'enqueue', planProject, path.join(dir, 'plan.json'), '--plan', planDoc.planRevision]);
  assert.equal(r.code, 0, `${r.stderr}\n${r.stdout}`);
  assert.equal(r.report.outcome, 'enqueued');
  assert.equal(r.report.tasks, 3);
  const queuePlanRevision = r.report.queuePlanRevision;
  assert.match(queuePlanRevision, /^[0-9a-f]{64}$/);
  const queued = JSON.parse(fs.readFileSync(path.join(planProject, '.kkss/project.json'), 'utf8'));
  assert.equal(queued.queue.tasks.length, 3);
  assert.equal(queued.queue.paused, true);
  assert.ok(queued.queue.tasks.every((t) => t.state === 'waiting'));
  // A wrong fingerprint or an edited document persists nothing further.
  r = run(['study', 'enqueue', planProject, path.join(dir, 'plan.json'), '--plan', 'not-the-fingerprint']);
  assert.equal(r.code, 4);
  assert.match(r.report.message, /not-the-fingerprint|nothing was persisted/);
  const edited = { ...planDoc, tasks: [] };
  fs.writeFileSync(path.join(dir, 'edited.json'), JSON.stringify(edited));
  r = run(['study', 'enqueue', planProject, path.join(dir, 'edited.json'), '--plan', planDoc.planRevision]);
  assert.equal(r.code, 4);
  assert.equal(JSON.parse(fs.readFileSync(path.join(planProject, '.kkss/project.json'), 'utf8')).queue.tasks.length, 3);
  // The enqueued plan runs with its exact revision: dispatch fails on the dummy geometry (exit 1), started.
  r = run(['study', 'run', planProject, '--plan', queuePlanRevision, '--no-review', '--timeout', '120']);
  assert.equal(r.code, 1, `${r.stderr}\n${JSON.stringify(r.report)}`);
  assert.equal(r.report.started, true);
  assert.equal(r.report.tasks.length, 3);
  assert.equal(r.report.planRevision, queuePlanRevision);

  // It never touched the profile of a GUI session: no settings were written there.
  assert.equal(fs.existsSync(path.join(profile, 'state.json')), false, 'headless runs write no state.json');
  console.log('PASS headless-study');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
