/**
 * Settings ▸ Kratos → the environment delta for the assistant's Kratos MCP
 * server. Reuses mesh's own vscode-free resolver and env builder
 * (mesh-host/src/problemtype/kratosEnv.ts), so a Kratos install configured once
 * reaches both the problemtype Run button (via the shim's getConfiguration)
 * and the chat's Kratos tools the same way.
 *
 * `kratos.pythonPath` is deliberately NOT applied here: the MCP server runs in
 * uvx's own isolated environment, and pointing it at another interpreter would
 * change what `kratos-mcp-server@<pinned>` resolves against.
 */
import * as fs from "node:fs";
import { computeKratosEnv, resolveKratosInstall } from "../../../../mesh-host/src/problemtype/kratosEnv";
import { stateStore } from "../stateStore";
import { isValidHost } from "../cloud/providerCore/sshCore";
import { effective, entryById } from "./registry";
import { externalProcessEnv } from "../childEnv";

function read<T>(id: string): T {
  const entry = entryById(id)!;
  return effective(entry, stateStore.get(entry.storeKey!)) as T;
}

/** The delta to spread over `process.env` (never a full environment). */
export function kratosEnvDelta(): Record<string, string> {
  let installPath = read<string>("kratos.installPath");
  if (installPath) {
    // Same resolution the Run button does: a source checkout's bin/<config>.
    const resolution = resolveKratosInstall(installPath, fs.existsSync, process.platform);
    if (resolution.root) installPath = resolution.root;
  }
  return computeKratosEnv({
    platform: process.platform,
    installPath,
    extraEnv: read<Record<string, string>>("kratos.extraEnv"),
    base: externalProcessEnv(process.env),
  });
}

/** Why the configured install does not look like Kratos, for the Settings row. */
export function kratosInstallProblem(): string | undefined {
  const installPath = read<string>("kratos.installPath");
  if (!installPath) return undefined;
  return resolveKratosInstall(installPath, fs.existsSync, process.platform).problem;
}

/**
 * Settings ▸ Remote ▸ Run Kratos tools on: the ssh host that runs the Kratos MCP
 * server, or undefined to run it here. An invalid value is ignored rather than
 * passed to ssh, where a leading `-` would be read as an option.
 */
export function schedulerConfig(): import("../workflows/schedulerRunner").SchedulerConfig | undefined {
  const kind = read<string>("remote.scheduler");
  if (kind !== "slurm" && kind !== "pbs") return undefined;
  const clean = (v: string): string | undefined => { const t = v.trim(); return t || undefined; };
  return {
    kind,
    partition: clean(read<string>("remote.schedulerPartition")),
    account: clean(read<string>("remote.schedulerAccount")),
    walltime: clean(read<string>("remote.schedulerWalltime")),
    extraDirectives: clean(read<string>("remote.schedulerDirectives")),
  };
}

export function kratosRemoteHost(): string | undefined {
  const host = read<string>("remote.kratosHost").trim();
  return host && isValidHost(host) ? host : undefined;
}
