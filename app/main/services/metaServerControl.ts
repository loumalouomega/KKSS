/**
 * Meta-server control decisions (roadmap item 36 seam from index.ts): port
 * validation, mint-once bearer token, enable/disable with managed-key
 * override and bind-failure rollback, clipboard config copy, and token
 * rotation. Pure orchestration with every effect injected; index.ts wires
 * the store, secrets, listener and dialogs.
 */

/**
 * The configured meta-server port: an integer in 1..65535 wins, anything
 * else (unset, NaN, out of range) falls back to the default.
 */
export function metaServerPortOf(value: unknown, defaultPort: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : defaultPort;
}

/** Effects of minting/reading the bearer token, injected. */
export interface EnsureMetaTokenDeps {
  storedToken: () => string | undefined;
  mintToken: () => string;
  storeToken: (token: string) => Promise<void>;
}

/** The stored bearer token, generating and persisting one on first use. */
export async function runEnsureMetaServerToken(deps: EnsureMetaTokenDeps): Promise<string> {
  let token = deps.storedToken();
  if (!token) {
    token = deps.mintToken();
    await deps.storeToken(token);
  }
  return token;
}

/** Effects of enabling/disabling the meta server, injected. */
export interface SetMetaServerEnabledDeps {
  hasServer: () => boolean;
  /** The managed-config value when the enabled key is managed, else undefined (the caller's value stands). */
  managedEnabled: () => boolean | undefined;
  persistEnabled: (enabled: boolean) => Promise<void>;
  disable: () => Promise<void>;
  ensureToken: () => Promise<string>;
  enable: () => Promise<void>;
  addressText: () => string | null;
  toastListening: (address: string | null) => void;
  toastStartFailed: (message: string) => void;
}

/**
 * Persist the opt-in and start/stop the listener (extracted from
 * index.ts): a managed enabled key overrides the caller's value entirely;
 * a bind failure rolls the persisted opt-in back to false and reports the
 * listener's own error.
 */
export async function runSetMetaServerEnabled(
  deps: SetMetaServerEnabledDeps,
  requested: boolean,
): Promise<void> {
  if (!deps.hasServer()) return;
  const managed = deps.managedEnabled();
  const enabled = managed !== undefined ? managed : requested;
  await deps.persistEnabled(enabled);
  if (!enabled) {
    await deps.disable();
    return;
  }
  await deps.ensureToken();
  try {
    await deps.enable();
    deps.toastListening(deps.addressText());
  } catch (error) {
    await deps.persistEnabled(false);
    deps.toastStartFailed(error instanceof Error ? error.message : String(error));
  }
}

/** Effects of copying the meta-server endpoint config, injected. */
export interface CopyMetaServerConfigDeps {
  ensureToken: () => Promise<string>;
  serverAddress: () => string | null | undefined;
  port: () => number;
  writeClipboard: (text: string) => void;
  showCopied: (url: string, token: string) => Promise<void>;
}

/**
 * Copy endpoint URL + bearer token for pasting into an external MCP
 * client (extracted from index.ts): the live listener's address when
 * running, else the configured port's loopback URL.
 */
export async function runCopyMetaServerConfig(deps: CopyMetaServerConfigDeps): Promise<void> {
  const token = await deps.ensureToken();
  const url = deps.serverAddress() ?? `http://127.0.0.1:${deps.port()}/mcp`;
  deps.writeClipboard(`${url}\nAuthorization: Bearer ${token}`);
  await deps.showCopied(url, token);
}

/** Effects of rotating the bearer token, injected. */
export interface RegenerateMetaTokenDeps {
  tokenIsManaged: () => boolean;
  rotateToken: () => Promise<void>;
  serverRunning: () => boolean;
  disable: () => Promise<void>;
  enable: () => Promise<void>;
  toastRegenerated: () => void;
}

/**
 * Rotate the bearer token (extracted from index.ts): a managed token is
 * never rotated locally; a running listener restarts onto the new token.
 */
export async function runRegenerateMetaServerToken(deps: RegenerateMetaTokenDeps): Promise<void> {
  if (deps.tokenIsManaged()) return;
  await deps.rotateToken();
  if (deps.serverRunning()) {
    await deps.disable();
    await deps.enable();
  }
  deps.toastRegenerated();
}
