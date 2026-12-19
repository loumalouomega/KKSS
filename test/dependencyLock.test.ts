import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import {
  evaluateDependencyLock,
  dependencyLockTool,
  type DependencyInput,
  type DependencyLockOptions,
} from "../app/main/services/workflows/dependencyLock";

const active = generateKeyPairSync("ed25519");
const retired = generateKeyPairSync("ed25519");
const publicPem = (key: KeyObject): string => key.export({ type: "spki", format: "pem" }).toString();

function signedDep(
  base: Omit<DependencyInput, "publisher" | "keyId" | "signature" | "signedAt">,
  publisher: string,
  keyId: string,
  privateKey: KeyObject,
): DependencyInput {
  const payload = `${base.id}\n${base.path}\n${base.digest}`;
  return {
    ...base,
    publisher,
    keyId,
    signature: sign(null, Buffer.from(payload), privateKey).toString("base64"),
    signedAt: "2026-12-19T00:00:00Z",
  };
}

function baseOptions(): DependencyLockOptions {
  const driver = signedDep({ id: "driver", role: "driver", path: "MainKratos.py", digest: "dig-driver", sizeBytes: 1000, cached: true }, "lab", "k2", active.privateKey);
  const json = signedDep({ id: "json", role: "json", path: "case.json", digest: "dig-json", sizeBytes: 400, cached: true }, "lab", "k1", retired.privateKey);
  return {
    project: "cantilever",
    lockId: "cantilever-lock",
    dependencies: [
      driver,
      json,
      { id: "material", role: "material", path: "material.json", digest: "dig-material", sizeBytes: 200, cached: false },
      { id: "dynamic", role: "dynamic", path: "material-table.json", digest: "dig-dynamic", sizeBytes: 300, cached: true, cacheDigest: "dig-dynamic-corrupt" },
      { id: "mesh", role: "mesh", path: "mesh.mdpa", digest: "dig-mesh", sizeBytes: 5000, cached: true },
      { id: "sidecar", role: "sidecar", path: "mesh.mdpa.parts.json", digest: "dig-sidecar", sizeBytes: 500, cached: true },
      { id: "solver", role: "solver", path: "KratosMultiphysics", digest: "dig-solver", sizeBytes: 9000, cached: true },
    ],
    discovered: [
      { from: "driver", to: "json", kind: "includedJson", path: "case.json" },
      { from: "json", to: "material", kind: "materialTable", path: "material.json" },
      { from: "driver", to: "dynamic", kind: "dynamic", path: "material-table.json" },
      { from: "driver", to: "mesh", kind: "mesh", path: "mesh.mdpa" },
      { from: "mesh", to: "sidecar", kind: "sidecar", path: "mesh.mdpa.parts.json" },
      { from: "driver", to: "solver", kind: "solverBuild", path: "KratosMultiphysics" },
    ],
    dynamicFiles: [{ path: "material-table.json", declaredBy: "driver", reason: "runtime table selection" }],
    trustedKeys: [
      { publisher: "lab", keyId: "k2", publicKey: publicPem(active.publicKey), status: "active" },
      { publisher: "lab", keyId: "k1", publicKey: publicPem(retired.publicKey), status: "retired" },
    ],
  };
}

describe("dependency lock and offline replay", () => {
  it("traces edges, verifies active/retired signatures, hashes the lock and previews cache repair/install plans", () => {
    const options = baseOptions();
    const report = evaluateDependencyLock(options);
    expect(report.version).toBe(1);
    expect(report.project).toBe("cantilever");
    expect(report.lockId).toBe("cantilever-lock");
    expect(report.lock.complete).toBe(true);
    expect(report.lock.lockDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(report.lock.entries.map(entry => entry.id)).toEqual(["driver", "dynamic", "json", "material", "mesh", "sidecar", "solver"]);
    expect(report.lock.entries.find(entry => entry.id === "json")?.importedBy).toEqual(["driver:includedJson"]);
    expect(report.lock.entries.find(entry => entry.id === "material")?.importedBy).toEqual(["json:materialTable"]);
    expect(report.lock.entries.find(entry => entry.id === "dynamic")).toMatchObject({ dynamic: true, declaredDynamic: true, importedBy: ["driver:dynamic"] });
    expect(report.trace.byKind.includedJson).toEqual(["driver -> json (case.json)"]);
    expect(report.trace.byKind.materialTable).toEqual(["json -> material (material.json)"]);
    expect(report.trace.byKind.dynamic).toEqual(["driver -> dynamic (material-table.json)"]);
    expect(report.trace.byKind.mesh).toEqual(["driver -> mesh (mesh.mdpa)"]);
    expect(report.trace.byKind.sidecar).toEqual(["mesh -> sidecar (mesh.mdpa.parts.json)"]);
    expect(report.trace.byKind.solverBuild).toEqual(["driver -> solver (KratosMultiphysics)"]);
    expect(report.trace.bySource.driver).toEqual(["includedJson: json", "dynamic: dynamic", "mesh: mesh", "solverBuild: solver"]);
    expect(report.trace.unreferencedDependencyIds).toEqual([]);
    expect(report.unresolvedDependencies).toEqual([]);
    expect(report.dynamicFiles).toEqual([
      { path: "material-table.json", declaredBy: "driver", reason: "runtime table selection", dependencyIds: ["dynamic"], declared: true },
    ]);

    expect(report.signatures).toMatchObject({
      requireSignatures: false,
      verified: ["driver", "json"],
      unsigned: ["material", "dynamic", "mesh", "sidecar", "solver"],
      failed: [],
      retiredAccepted: ["json"],
      anyFailed: false,
    });

    expect(report.cache.entries.map(entry => [entry.dependencyId, entry.status, entry.cacheDigest])).toEqual([
      ["driver", "intact", "dig-driver"],
      ["json", "intact", "dig-json"],
      ["material", "missing", null],
      ["dynamic", "corrupt", "dig-dynamic-corrupt"],
      ["mesh", "intact", "dig-mesh"],
      ["sidecar", "intact", "dig-sidecar"],
      ["solver", "intact", "dig-solver"],
    ]);
    expect(report.cache).toMatchObject({ intactCount: 5, corruptCount: 1, missingCount: 1 });
    expect(report.cache.repairPlan.map(entry => [entry.dependencyId, entry.action, entry.source, entry.expectedDigest, entry.requiresApproval])).toEqual([
      ["material", "fetch", "upstream", "dig-material", true],
      ["dynamic", "replace-corrupt", "upstream", "dig-dynamic", true],
    ]);
    expect(report.cache.installPlan).toMatchObject({ requiresApproval: true, approved: false, executed: false });
    expect(report.cache.installPlan.entries).toHaveLength(2);

    expect(report.replay).toMatchObject({ offline: true, pinned: true, decision: "refused", ready: false, executionAllowed: false });
    expect(report.replay.refusals).toEqual([
      'Dependency "material" cache is missing and replay is offline; no verified locked copy is available.',
      'Dependency "dynamic" cache is corrupt and replay is offline; no verified locked copy is available.',
    ]);
    expect(report.summary).toEqual({
      dependencyCount: 7, dynamicCount: 1, edgeCount: 6, unresolvedCount: 0, signatureFailureCount: 0,
      intactCacheCount: 5, corruptCacheCount: 1, missingCacheCount: 1, upstreamChangedCount: 0, installPlanCount: 2,
    });
    expect(report.findings).toContain('Dependency lock "cantilever-lock": 7 dependency(ies), 6 traced edge(s), lock digest ' + report.lock.lockDigest.slice(0, 12) + '… (complete).');
    expect(report.findings).toContain('Dynamic file declaration "material-table.json" by driver: links to dynamic (runtime table selection).');
    expect(report.findings).toContain('Dependency "json" signature verified with retired trusted key lab/k1 (rotation compatible).');
    expect(report.findings).toContain("Install/cache repair preview requests approval for 2 dependency(ies) (material:fetch, dynamic:replace-corrupt); nothing is installed or repaired.");
    expect(report.formula).toMatch(/lockDigest = sha256\(canonicalJson\(entries\)\)/);
    expect(report.assumptions.join(" ")).toMatch(/Retired keys are accepted and reported as rotation-compatible/);
    expect(report.exclusions.join(" ")).toMatch(/No source code\/import\/JSON/);
  });

  it("decides pinned/offline replay against upstream updates and refuses unpinned, uncached, unsigned-required or invalid signatures", () => {
    const driver = signedDep({ id: "driver", role: "driver", path: "MainKratos.py", digest: "dig-driver", cached: true }, "lab", "k2", active.privateKey);
    const mesh = { id: "mesh", role: "mesh", path: "mesh.mdpa", digest: "dig-mesh", cached: true } as DependencyInput;
    const base: DependencyLockOptions = {
      dependencies: [driver, mesh],
      discovered: [{ from: "driver", to: "mesh", kind: "mesh" }],
      trustedKeys: [{ publisher: "lab", keyId: "k2", publicKey: publicPem(active.publicKey) }],
      upstreamUpdates: [{ id: "mesh", digest: "dig-mesh-v2", revision: "r2" }],
      replay: { offline: true, pinned: true },
    };
    const ready = evaluateDependencyLock(base);
    expect(ready.upstream.changedIds).toEqual(["mesh"]);
    expect(ready.upstream.updates).toEqual([
      { dependencyId: "mesh", lockedDigest: "dig-mesh", upstreamDigest: "dig-mesh-v2", changed: true, revision: "r2" },
    ]);
    expect(ready.replay).toMatchObject({ decision: "ready", ready: true, usedCachedPinnedIds: ["mesh"], executionAllowed: false });
    expect(ready.replay.reason).toContain("1 changed upstream update(s) ignored via intact pinned cache copies (mesh)");
    expect(ready.findings.some(finding => finding.startsWith('Upstream update detected for dependency "mesh": locked dig-mesh, upstream dig-mesh-v2 (revision r2).'))).toBe(true);

    const unpinned = evaluateDependencyLock({ ...base, replay: { offline: true, pinned: false } });
    expect(unpinned.replay.decision).toBe("refused");
    expect(unpinned.replay.refusals[0]).toContain('Dependency "mesh" upstream changed from locked digest dig-mesh to dig-mesh-v2; an unpinned replay refuses');
    expect(unpinned.replay.reason).toContain("Replay refused before execution:");

    const uncachedChanged = evaluateDependencyLock({
      ...base,
      dependencies: [{ ...mesh, cached: false } as DependencyInput, driver],
    });
    expect(uncachedChanged.replay.decision).toBe("refused");
    expect(uncachedChanged.replay.refusals[0]).toContain('Pinned dependency "mesh" upstream changed from dig-mesh to dig-mesh-v2, and its cache is missing; replay would fetch changed bytes');
    expect(uncachedChanged.cache.repairPlan[0]).toMatchObject({ dependencyId: "mesh", source: "pinned-mirror-or-backup", upstreamChanged: true });

    const onlineUnchanged = evaluateDependencyLock({
      dependencies: [driver, { ...mesh, cached: false } as DependencyInput],
      discovered: [{ from: "driver", to: "mesh", kind: "mesh" }],
      trustedKeys: base.trustedKeys,
      replay: { offline: false, pinned: true },
    });
    expect(onlineUnchanged.replay).toMatchObject({ decision: "needs-install-approval", ready: false, installApprovalRequiredIds: ["mesh"] });
    expect(onlineUnchanged.replay.reason).toContain("install approval is required for uncached dependency digest(s) mesh");

    const requireSigned = evaluateDependencyLock({ ...base, requireSignatures: true });
    expect(requireSigned.signatures.anyFailed).toBe(true);
    expect(requireSigned.signatures.failed).toEqual([{ dependencyId: "mesh", reason: 'Dependency "mesh" has no publisher signature and requireSignatures is true.' }]);
    expect(requireSigned.replay.decision).toBe("refused");

    const revoked = evaluateDependencyLock({
      ...base,
      trustedKeys: [{ publisher: "lab", keyId: "k2", publicKey: publicPem(active.publicKey), status: "revoked" }],
    });
    expect(revoked.signatures.failed[0].reason).toContain("is revoked");
    expect(revoked.replay.decision).toBe("refused");

    const tampered = evaluateDependencyLock({
      ...base,
      dependencies: [{ ...driver, signature: "AAAA" } as DependencyInput, mesh],
    });
    expect(tampered.signatures.failed.find(item => item.dependencyId === "driver")?.reason).toContain("Signature verification failed");
    expect(tampered.replay.decision).toBe("refused");

    const unknownKey = evaluateDependencyLock({
      ...base,
      dependencies: [{ ...driver, keyId: "missing" } as DependencyInput, mesh],
    });
    expect(unknownKey.signatures.failed.find(item => item.dependencyId === "driver")?.reason).toContain("No locally trusted key");
  });

  it("reports unresolved dynamic/reference declarations and validates inputs and tool invocation", async () => {
    const report = evaluateDependencyLock({
      dependencies: [{ id: "dynamic", role: "dynamic", path: "table.json", digest: "d", cached: true }],
      discovered: [{ from: "driver", to: "ghost", kind: "includedJson" }],
      unresolved: [{ reference: "missing-config.json", kind: "includedJson", reason: "author could not locate config" }],
    });
    expect(report.lock.complete).toBe(false);
    expect(report.unresolvedDependencies).toEqual([
      { from: "driver", reference: "ghost", kind: "includedJson", reason: 'Referenced dependency "ghost" is not declared in dependencies.' },
      { from: "driver", reference: "table.json", kind: "dynamic", reason: 'Dynamic dependency "dynamic" (table.json) was not declared by the author in dynamicFiles.' },
      { from: "driver", reference: "missing-config.json", kind: "includedJson", reason: "author could not locate config" },
    ]);
    expect(report.replay.decision).toBe("refused");
    expect(report.replay.refusals[0]).toBe("Lock is incomplete: 3 unresolved dependency reference(s).");
    expect(report.trace.unreferencedDependencyIds).toEqual(["dynamic"]);

    const opts = baseOptions();
    expect(() => evaluateDependencyLock(null as never)).toThrow(/must be an object/);
    expect(() => evaluateDependencyLock({ dependencies: [] })).toThrow(/at least one entry/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0], opts.dependencies[0]] })).toThrow(/Duplicate dependency id/);
    expect(() => evaluateDependencyLock({ dependencies: [{ ...opts.dependencies[0], role: "bogus" as never }] })).toThrow(/role must be one of/);
    expect(() => evaluateDependencyLock({ dependencies: [{ ...opts.dependencies[0], path: "" }] })).toThrow(/path must be/);
    expect(() => evaluateDependencyLock({ dependencies: [{ ...opts.dependencies[0], digest: "" }] })).toThrow(/digest must be/);
    expect(() => evaluateDependencyLock({ dependencies: [{ ...opts.dependencies[0], sizeBytes: -1 }] })).toThrow(/sizeBytes/);
    expect(() => evaluateDependencyLock({ dependencies: [{ ...opts.dependencies[0], cached: false, cacheDigest: "x" }] })).toThrow(/cacheDigest requires cached/);
    expect(() => evaluateDependencyLock({ dependencies: [{ ...opts.dependencies[0], publisher: undefined }] })).toThrow(/signature fields must include publisher, keyId and signature together/);
    expect(() => evaluateDependencyLock({ dependencies: [{ id: "x", role: "other", path: "x", digest: "d", signedAt: "now" }] })).toThrow(/signedAt requires a signature/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], discovered: [{ from: "ghost", to: "x", kind: "mesh" }] })).toThrow(/unknown dependency source/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], discovered: [{ from: "driver", to: "x", kind: "bad" as never }] })).toThrow(/kind must be one of/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], dynamicFiles: [{ path: "a" }, { path: "a" }] })).toThrow(/Duplicate dynamic file path/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], dynamicFiles: [{ path: "a", declaredBy: "ghost" }] })).toThrow(/unknown dependency/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], unresolved: [{ from: "ghost", reference: "x" }] })).toThrow(/unknown dependency source/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], unresolved: [{ reference: "x", kind: "bad" as never }] })).toThrow(/kind must be one of/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], trustedKeys: [{ publisher: "p", keyId: "k", publicKey: "x" }, { publisher: "p", keyId: "k", publicKey: "y" }] })).toThrow(/Duplicate trusted key/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], trustedKeys: [{ publisher: "p", keyId: "k", publicKey: "x", status: "bad" as never }] })).toThrow(/status must be/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], upstreamUpdates: [{ id: "ghost", digest: "d" }] })).toThrow(/unknown dependency/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], upstreamUpdates: [{ id: "driver", digest: "a" }, { id: "driver", digest: "b" }] })).toThrow(/Duplicate upstream update/);
    expect(() => evaluateDependencyLock({ dependencies: [opts.dependencies[0]], replay: { offline: "yes" as never } })).toThrow(/offline must be a boolean/);

    const tool = dependencyLockTool();
    expect(tool.name).toBe("app__run_dependency_lock");
    const output = await tool.invoke({ dependencies: [{ id: "driver", role: "driver", path: "driver.py", digest: "d1", cached: true }] }) as { lock: { complete: boolean; entries: unknown[] }; replay: { decision: string } };
    expect(output.lock.complete).toBe(true);
    expect(output.lock.entries).toHaveLength(1);
    expect(output.replay.decision).toBe("ready");
  });
});
