import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../crates/kkss-core/', import.meta.url));
const target = 'wasm32-unknown-unknown';
// Keep machine-specific paths out of panic strings in the checked-in binary.
const cargoHome = resolve(process.env.CARGO_HOME || join(homedir(), '.cargo'));
const env = { ...process.env, CARGO_ENCODED_RUSTFLAGS: `--remap-path-prefix=${cargoHome}=cargo` };
execFileSync('cargo', ['build', '--locked', '--release', '--target', target, '--target-dir', 'target'], { cwd, env, stdio: 'inherit' });
copyFileSync(cwd + 'target/' + target + '/release/kkss_core.wasm', 'app/main/services/workflows/kkss_core.wasm');
chmodSync('app/main/services/workflows/kkss_core.wasm', 0o644);
