import { describe, expect, it } from "vitest";
import {
  metaServerPortOf, runCopyMetaServerConfig, runEnsureMetaServerToken, runRegenerateMetaServerToken, runSetMetaServerEnabled,
  type CopyMetaServerConfigDeps, type EnsureMetaTokenDeps, type RegenerateMetaTokenDeps, type SetMetaServerEnabledDeps,
} from "../app/main/services/metaServerControl";

describe("metaServerPortOf", () => {
  it("accepts in-range integers, defaults everything else", () => {
    expect(metaServerPortOf(7391, 7391)).toBe(7391);
    expect(metaServerPortOf("8080", 7391)).toBe(8080);
    expect(metaServerPortOf(undefined, 7391)).toBe(7391);
    expect(metaServerPortOf(0, 7391)).toBe(7391);
    expect(metaServerPortOf(-1, 7391)).toBe(7391);
    expect(metaServerPortOf(65536, 7391)).toBe(7391);
    expect(metaServerPortOf(3.5, 7391)).toBe(7391);
    expect(metaServerPortOf("nope", 7391)).toBe(7391);
  });
});

describe("runEnsureMetaServerToken", () => {
  it("returns the stored token without minting; mints and stores on first use", async () => {
    const events: string[] = [];
    const stored = fakeTokenDeps({ storedToken: () => "tok-1" });
    expect(await runEnsureMetaServerToken(stored.deps)).toBe("tok-1");
    expect(stored.events).toEqual([]);

    const fresh = fakeTokenDeps({ storedToken: () => undefined });
    expect(await runEnsureMetaServerToken(fresh.deps)).toBe("tok-new");
    expect(fresh.events).toEqual(["store:tok-new"]);
  });

  function fakeTokenDeps(over: Partial<EnsureMetaTokenDeps> = {}) {
    const events: string[] = [];
    const deps: EnsureMetaTokenDeps = {
      storedToken: () => undefined,
      mintToken: () => "tok-new",
      storeToken: async (t) => { events.push(`store:${t}`); },
      ...over,
    };
    return { deps, events };
  }
});

describe("runSetMetaServerEnabled", () => {
  function fakeEnabledDeps(over: Partial<SetMetaServerEnabledDeps> = {}) {
    const events: string[] = [];
    const deps: SetMetaServerEnabledDeps = {
      hasServer: () => true,
      managedEnabled: () => undefined,
      persistEnabled: async (v) => { events.push(`persist:${v}`); },
      disable: async () => { events.push("disable"); },
      ensureToken: async () => { events.push("token"); return "tok"; },
      enable: async () => { events.push("enable"); },
      addressText: () => "http://127.0.0.1:7391/mcp",
      toastListening: (a) => { events.push(`listening:${a}`); },
      toastStartFailed: (m) => { events.push(`failed:${m}`); },
      ...over,
    };
    return { deps, events };
  }

  it("enable: persist → token → listen → toast; disable: persist → stop", async () => {
    const on = fakeEnabledDeps();
    await runSetMetaServerEnabled(on.deps, true);
    expect(on.events).toEqual(["persist:true", "token", "enable", "listening:http://127.0.0.1:7391/mcp"]);

    const off = fakeEnabledDeps();
    await runSetMetaServerEnabled(off.deps, false);
    expect(off.events).toEqual(["persist:false", "disable"]);
  });

  it("managed value overrides the caller's choice entirely", async () => {
    const managed = fakeEnabledDeps({ managedEnabled: () => false });
    await runSetMetaServerEnabled(managed.deps, true);
    expect(managed.events).toEqual(["persist:false", "disable"]);
  });

  it("bind failure rolls the opt-in back and reports the listener error", async () => {
    const { deps, events } = fakeEnabledDeps({
      enable: async () => { throw new Error("EADDRINUSE"); },
    });
    await runSetMetaServerEnabled(deps, true);
    expect(events).toEqual(["persist:true", "token", "persist:false", "failed:EADDRINUSE"]);
  });

  it("no server: nothing persists", async () => {
    const { deps, events } = fakeEnabledDeps({ hasServer: () => false });
    await runSetMetaServerEnabled(deps, true);
    expect(events).toEqual([]);
  });
});

describe("runCopyMetaServerConfig", () => {
  it("copies URL + bearer header for the live listener or the configured port", async () => {
    const events: string[] = [];
    const deps: CopyMetaServerConfigDeps = {
      ensureToken: async () => "tok",
      serverAddress: () => "http://127.0.0.1:9999/mcp",
      port: () => 7391,
      writeClipboard: (t) => { events.push(`clip:${t}`); },
      showCopied: async (url, token) => { events.push(`shown:${url}:${token}`); },
    };
    await runCopyMetaServerConfig(deps);
    expect(events).toEqual([
      "clip:http://127.0.0.1:9999/mcp\nAuthorization: Bearer tok",
      "shown:http://127.0.0.1:9999/mcp:tok",
    ]);

    const stopped: string[] = [];
    await runCopyMetaServerConfig({
      ...deps,
      serverAddress: () => undefined,
      writeClipboard: (t) => { stopped.push(t); },
      showCopied: async () => {},
    });
    expect(stopped).toEqual(["http://127.0.0.1:7391/mcp\nAuthorization: Bearer tok"]);
  });
});

describe("runRegenerateMetaServerToken", () => {
  function fakeRegenDeps(over: Partial<RegenerateMetaTokenDeps> = {}) {
    const events: string[] = [];
    const deps: RegenerateMetaTokenDeps = {
      tokenIsManaged: () => false,
      rotateToken: async () => { events.push("rotate"); },
      serverRunning: () => false,
      disable: async () => { events.push("disable"); },
      enable: async () => { events.push("enable"); },
      toastRegenerated: () => { events.push("toast"); },
      ...over,
    };
    return { deps, events };
  }

  it("managed token: never rotated locally", async () => {
    const { deps, events } = fakeRegenDeps({ tokenIsManaged: () => true });
    await runRegenerateMetaServerToken(deps);
    expect(events).toEqual([]);
  });

  it("rotates, restarts a running listener, toasts; stopped server just rotates", async () => {
    const running = fakeRegenDeps({ serverRunning: () => true });
    await runRegenerateMetaServerToken(running.deps);
    expect(running.events).toEqual(["rotate", "disable", "enable", "toast"]);

    const stopped = fakeRegenDeps();
    await runRegenerateMetaServerToken(stopped.deps);
    expect(stopped.events).toEqual(["rotate", "toast"]);
  });
});
