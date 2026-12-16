/**
 * Shared ssh connections (roadmap item 28): the glue the pure
 * providerCore/sshCore.ts arithmetic needs — the Settings row, a
 * per-user control directory under the temp folder, and closing the masters
 * on quit.
 *
 * The user authenticates once in an interactive remote shell (the embedded
 * terminal's `ssh -tt`, which ssh itself prompts on); every batch call then
 * names the same ControlPath and rides that master, so a host needing a
 * password or passphrase works while KKSS still never sees a credential.
 * Windows OpenSSH has no connection sharing (`ControlMaster` is unsupported),
 * so sharing silently resolves to no control path there.
 *
 * The control-socket directory lives in the OS temp folder, not userData:
 * unix socket paths have a ~108-byte limit that a deep profile path can
 * exceed. It is created mode 0700 and holds only sockets (named by host).
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { stateStore } from "./stateStore";
import { effective, entryById } from "./settings/registry";
import { controlPathFor, isValidHost } from "./cloud/providerCore/sshCore";
import { externalProcessEnv } from "./childEnv";

function shareEnabled(): boolean {
  const entry = entryById("remote.sshShareAuth")!;
  return effective(entry, stateStore.get(entry.storeKey!)) === true;
}

const known = new Map<string, string>();
let dirReady = false;

function controlDir(): string | undefined {
  if (dirReady) return path.join(os.tmpdir(), "kkss-ssh");
  try {
    const dir = path.join(os.tmpdir(), "kkss-ssh");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    dirReady = true;
    return dir;
  } catch {
    return undefined;
  }
}

/**
 * The ControlPath for `host`, or undefined when sharing is off, unsupported
 * (Windows), the host is invalid, or the control directory cannot be made.
 * Every caller treats undefined as "batch ssh exactly as before".
 */
export function sshControlPath(host: string): string | undefined {
  try {
    if (process.platform === "win32" || !shareEnabled() || !isValidHost(host)) return undefined;
    const dir = controlDir();
    if (!dir) return undefined;
    const socket = controlPathFor(dir, host);
    known.set(host, socket);
    return socket;
  } catch {
    return undefined; // no store yet (tests, early startup): batch as before
  }
}

/** Hosts a master was started for this session, with socket presence — what
 *  the Settings status action reports. Presence is approximate (a stale
 *  socket file can outlive its master); the expiry itself is ssh's. */
export function sshControlStatus(): Array<{ host: string; socket: string; present: boolean }> {
  return [...known.entries()].map(([host, socket]) => ({ host, socket, present: fs.existsSync(socket) }));
}

/** Ask every master we started to exit now (quit path; fire-and-forget —
 *  ControlPersist would also expire them within the hour on its own). */
export function closeSshControlPaths(): void {
  for (const [host, socket] of known) {
    try {
      const child = spawn("ssh", ["-O", "exit", "-S", socket, host], {
        stdio: "ignore",
        env: externalProcessEnv(process.env) as Record<string, string>,
      });
      child.unref();
    } catch {
      /* the master expires on its own */
    }
  }
  known.clear();
}
