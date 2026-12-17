import { spawn, type ChildProcess } from "node:child_process";
import { externalProcessEnv } from "../childEnv";

export function terminate(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode) return;
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true });
  else {
    const pid = child.pid;
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      child.kill();
    }
    setTimeout(() => {
      if (child.exitCode === null && !child.signalCode)
        try {
          process.kill(-pid, "SIGKILL");
        } catch {}
    }, 1500).unref();
  }
}
// LSP and DAP both frame UTF-8 JSON with a byte count, not a string length.
export class Frames {
  private pending: Buffer = Buffer.alloc(0);
  push(chunk: Buffer, accept: (json: string) => void) {
    this.pending = Buffer.concat([this.pending, chunk]);
    while (this.pending.length) {
      const end = this.pending.indexOf("\r\n\r\n");
      if (end < 0 && this.pending.length < 8192) return;
      const length = Number(/content-length:\s*(\d+)/i.exec(this.pending.toString("ascii", 0, end))?.[1]);
      if (end < 0 || !Number.isSafeInteger(length) || length > 32 * 1024 * 1024) throw Error("Invalid protocol frame");
      if (this.pending.length < end + 4 + length) return;
      const json = this.pending.toString("utf8", end + 4, end + 4 + length);
      this.pending = this.pending.subarray(end + 4 + length);
      JSON.parse(json);
      accept(json);
    }
  }
}
export function transport(
  command: string,
  args: string[],
  cwd: string,
  emit: (s: string) => void,
  log: (s: string) => void,
  closed: () => void,
  env = externalProcessEnv(process.env),
) {
  const child = spawn(command, args, { cwd, env, windowsHide: true, detached: process.platform !== "win32" });
  const frames = new Frames();
  child.stdout.on("data", (chunk) => {
    try {
      frames.push(chunk, emit);
    } catch (err) {
      log(String(err));
      terminate(child);
    }
  });
  child.stderr.on("data", (chunk) => log(chunk.toString()));
  child.stdin.on("error", (err) => log(err.message));
  child.on("error", (err) => log(err.message));
  child.on("close", closed);
  return {
    stop: () => terminate(child),
    send(json: string) {
      child.stdin.write("Content-Length: " + Buffer.byteLength(json) + "\r\n\r\n" + json);
    },
  };
}
