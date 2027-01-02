/** Sequential acceptance runner: no retries, no services beyond local fixtures. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { root } from './e2eShared.mjs';
let failed = false;
for (const file of ['smoke.e2e.mjs', 'e2e/web-guard.mjs', 'e2e/wasm-fault.mjs', 'e2e/workspace.mjs', 'e2e/output-panel.mjs', 'e2e/home-workflows.mjs', 'e2e/solver-diagnosis.mjs', 'e2e/study-panel.mjs', 'e2e/headless-study.mjs', 'e2e/mesh-replacement.mjs', 'e2e/recovery.mjs', 'e2e/viewers.mjs', 'e2e/panel-navigation.mjs', 'e2e/cad-save.mjs', 'e2e/cad-edit-menu.mjs', 'e2e/cad-submodule-features.mjs', 'e2e/cad-design-check.mjs', 'e2e/cad-live-sketch.mjs', 'e2e/cad-pipe-network.mjs', 'e2e/project-materials.mjs', 'e2e/cad-surface-repair.mjs', 'e2e/cad-brep-health.mjs', 'e2e/mesh-submodule-features.mjs', 'e2e/mesh-423.mjs', 'e2e/chat-mcp.mjs', 'e2e/view-field.mjs', 'e2e/chat-mcp-manager.mjs', 'e2e/chat-defs.mjs', 'e2e/chat-hooks.mjs', 'e2e/lifecycle.mjs', 'e2e/cloud.mjs', 'e2e/remote-env.mjs', 'e2e/accessibility.mjs', 'e2e/scaling.mjs', 'e2e/shell-layout.mjs', 'e2e/narrow-toolbar.mjs', 'e2e/taskStates.mjs', 'e2e/keyboard-path.mjs', 'e2e/project-panel.mjs', 'e2e/project-hub.mjs', 'e2e/studio.mjs', 'e2e/splitters.mjs', 'e2e/stacked-panels.mjs', 'e2e/palette.mjs']) {
  const child = spawn(process.execPath, [path.join(root, 'tools', file)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  let log = ''; let timedOut = false;
  for (const stream of [child.stdout, child.stderr]) stream.on('data', b => { log += b; process.stdout.write(b); });
  const timer = setTimeout(() => {
    timedOut = true;
    if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL');
  }, 600_000);
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); }); clearTimeout(timer);
  if (code !== 0 || timedOut) {
    failed = true; fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
    fs.writeFileSync(path.join(root, 'test-results', file.replaceAll('/', '-') + '.log'), log + (timedOut ? '\nScenario exceeded 10-minute deadline' : ''));
  }
}
process.exitCode = failed ? 1 : 0;
