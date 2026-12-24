import { createHash } from "node:crypto";
import * as os from "node:os";

let cached: string | undefined;

/** An opaque key for this computer: runs solved elsewhere never feed its time estimate. */
export function machineKey(): string {
  cached ??= createHash("sha256").update(`${os.hostname()}|${os.cpus()[0]?.model ?? ""}|${os.cpus().length}|${os.totalmem()}`).digest("hex").slice(0, 16);
  return cached;
}
