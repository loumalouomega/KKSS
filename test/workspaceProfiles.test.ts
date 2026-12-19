import { describe, expect, it } from "vitest";
import {
  evaluateWorkspaceProfile,
  workspaceProfileTool,
  type WorkspaceProfileOptions,
} from "../app/main/services/workflows/workspaceProfiles";

function baseOptions(): WorkspaceProfileOptions {
  return {
    profile: {
      name: "cantilever-checkout", schemaVersion: 1,
      roots: [
        { role: "project", label: "Project checkout", path: "${HOME}/work/kkss", marker: "project.yaml", required: true },
        { role: "vault", label: "Private vault", path: "${HOME}/vault", marker: "vault.json", required: false },
      ],
      buildPresets: [
        { name: "release", rootRole: "project", buildDirectory: "build/release", generator: "Ninja" },
        { name: "cmake-out", rootRole: "project", buildDirectory: "${ROOT:project}/build/cmake" },
      ],
      applications: [
        { name: "kcustom", rootRole: "project", relativePath: "build/release/kcustom" },
      ],
      launchTargets: [
        { name: "run-case", application: "kcustom", workingDirectory: "run", arguments: ["--threads", "2"] },
        { name: "helper", program: "bin/helper", rootRole: "project", workingDirectory: "build/release" },
      ],
      pathAliases: [
        { name: "headers", rootRole: "project", paths: ["src", "${HOME}/include/kkss"] },
      ],
    },
    localState: {
      trustGrants: [{ rootRole: "project", scope: "read" }],
      credentials: [{ service: "git", reference: "cred:git" }],
      privateVaultLocations: [{ path: "/old/home/vault", label: "Vault" }],
      machinePaths: ["/old/home/work/kkss"],
    },
    reopen: {
      homeDirectory: "/mnt/homes/alice",
      roots: { project: "/mnt/data/checkout/kkss" },
      applicationMappings: { kcustom: "/mnt/data/checkout/kkss/install/bin/kcustom" },
      files: [
        "/mnt/data/checkout/kkss/project.yaml",
        "/mnt/data/checkout/kkss/install/bin/kcustom",
        "/mnt/data/checkout/kkss/bin/helper",
        "/mnt/data/checkout/kkss/build/release/cache.txt",
        "/mnt/data/checkout/kkss/build/cmake/CMakeCache.txt",
        "/mnt/data/checkout/kkss/src/main.cpp",
        "/mnt/homes/alice/vault/vault.json",
        "/mnt/homes/alice/include/kkss/kkss.hpp",
      ],
    },
  };
}

describe("portable multi-root workspace profiles", () => {
  it("exports a sanitized portable profile, keeps local state out, reopens under a new home, remaps roots/applications and verifies references", () => {
    const report = evaluateWorkspaceProfile(baseOptions());
    expect(report.version).toBe(1);
    expect(report.profileName).toBe("cantilever-checkout");
    expect(report.portable).toMatchObject({
      portable: true, warnings: [],
      placeholders: { usesHomePlaceholder: true, rootPlaceholderRoles: ["project"] },
    });
    expect(report.portable.profile).toEqual({
      name: "cantilever-checkout", schemaVersion: 1,
      roots: [
        { role: "project", label: "Project checkout", path: "${HOME}/work/kkss", marker: "project.yaml", required: true },
        { role: "vault", label: "Private vault", path: "${HOME}/vault", marker: "vault.json", required: false },
      ],
      buildPresets: [
        { name: "release", rootRole: "project", buildDirectory: "build/release", generator: "Ninja" },
        { name: "cmake-out", rootRole: "project", buildDirectory: "${ROOT:project}/build/cmake" },
      ],
      applications: [{ name: "kcustom", rootRole: "project", relativePath: "build/release/kcustom" }],
      launchTargets: [
        { name: "run-case", application: "kcustom", workingDirectory: "run", arguments: ["--threads", "2"] },
        { name: "helper", program: "bin/helper", rootRole: "project", workingDirectory: "build/release" },
      ],
      pathAliases: [{ name: "headers", rootRole: "project", paths: ["src", "${HOME}/include/kkss"] }],
    });
    expect(JSON.stringify(report.portable.profile)).not.toContain("cred:git");
    expect(JSON.stringify(report.portable.profile)).not.toContain("/old/home");
    expect(report.localOnly).toEqual({
      keptLocal: true,
      excludedKeys: ["trustGrants", "credentials", "privateVaultLocations", "machinePaths"],
      trustGrantsCount: 1, credentialsCount: 1, privateVaultLocationsCount: 1, machinePathsCount: 1,
      note: "Trust grants, credentials, private vault locations and machine paths stay local and are excluded from the portable profile.",
    });
    expect(report.reopen).toEqual({
      homeDirectory: "/mnt/homes/alice",
      roots: [{ role: "project", path: "/mnt/data/checkout/kkss" }],
      applicationMappings: [{ name: "kcustom", path: "/mnt/data/checkout/kkss/install/bin/kcustom" }],
      filesCount: 8,
    });
    expect(report.roots).toEqual([
      {
        role: "project", label: "Project checkout", required: true, template: "${HOME}/work/kkss",
        resolvedPath: "/mnt/data/checkout/kkss", mapped: true, marker: "project.yaml", markerVerified: true,
        exists: true, unresolvedReason: null, suggestions: [],
      },
      {
        role: "vault", label: "Private vault", required: false, template: "${HOME}/vault",
        resolvedPath: "/mnt/homes/alice/vault", mapped: false, marker: "vault.json", markerVerified: true,
        exists: true, unresolvedReason: null, suggestions: [],
      },
    ]);
    expect(report.applications).toEqual([{
      name: "kcustom", rootRole: "project", relativePath: "build/release/kcustom",
      resolvedPath: "/mnt/data/checkout/kkss/install/bin/kcustom", mapped: true, source: "remapped",
      exists: true, unresolvedReason: null, suggestions: [],
    }]);
    expect(report.references.buildPresets).toEqual([
      {
        kind: "buildPreset", name: "release", rootRole: "project", template: "build/release",
        resolvedPath: "/mnt/data/checkout/kkss/build/release", relative: true, insideDeclaredRoot: true,
        rootUnresolved: false, exists: true, unresolvedReason: null, generator: "Ninja",
      },
      {
        kind: "buildPreset", name: "cmake-out", rootRole: "project", template: "${ROOT:project}/build/cmake",
        resolvedPath: "/mnt/data/checkout/kkss/build/cmake", relative: false, insideDeclaredRoot: true,
        rootUnresolved: false, exists: true, unresolvedReason: null, generator: null,
      },
    ]);
    expect(report.references.launchTargets).toEqual([
      {
        kind: "launchTarget", name: "run-case", rootRole: "project", template: "${ROOT:project}/build/release/kcustom",
        resolvedPath: "/mnt/data/checkout/kkss/install/bin/kcustom", relative: false, insideDeclaredRoot: true,
        rootUnresolved: false, exists: true, unresolvedReason: null, application: "kcustom",
        workingDirectory: "/mnt/data/checkout/kkss/run", arguments: ["--threads", "2"],
      },
      {
        kind: "launchTarget", name: "helper", rootRole: "project", template: "bin/helper",
        resolvedPath: "/mnt/data/checkout/kkss/bin/helper", relative: true, insideDeclaredRoot: true,
        rootUnresolved: false, exists: true, unresolvedReason: null, application: null,
        workingDirectory: "/mnt/data/checkout/kkss/build/release", arguments: undefined,
        // arguments is omitted when absent; adjusted below if object spread excludes the key.
      } as never,
    ]);
    // The second launch target omits arguments rather than emitting undefined.
    expect("arguments" in report.references.launchTargets[1]).toBe(false);
    expect(report.references.pathAliases).toEqual([
      {
        kind: "pathAlias", name: "headers[0]", rootRole: "project", template: "src",
        resolvedPath: "/mnt/data/checkout/kkss/src", relative: true, insideDeclaredRoot: true,
        rootUnresolved: false, exists: true, unresolvedReason: null,
      },
      {
        kind: "pathAlias", name: "headers[1]", rootRole: "project", template: "${HOME}/include/kkss",
        resolvedPath: "/mnt/homes/alice/include/kkss", relative: false, insideDeclaredRoot: false,
        rootUnresolved: false, exists: true, unresolvedReason: null,
      },
    ]);
    expect(report.unresolvedRoles).toEqual([]);
    expect(report.unresolvedApplications).toEqual([]);
    expect(report.mappingSuggestions).toEqual([]);
    expect(report.unresolvedReferences).toEqual([]);
    expect(report.ready).toBe(true);
    expect(report.requiresReview).toBe(false);
    expect(report.blockingReasons).toEqual([]);
    expect(report.findings).toContain('Workspace profile "cantilever-checkout": 2 root(s), 2 build preset(s), 1 application(s), 2 launch target(s), 1 path alias(es); reopened under home /mnt/homes/alice with 8 file entry(ies).');
    expect(report.findings).toContain("Local-only state kept out of the portable profile: trustGrants, credentials, privateVaultLocations, machinePaths (trust grants 1, credentials 1, private vault locations 1, machine paths 1).");
    expect(report.findings).toContain("Root role \"project\" remapped to /mnt/data/checkout/kkss (marker project.yaml verified).");
    expect(report.findings).toContain("Application \"kcustom\" remapped to /mnt/data/checkout/kkss/install/bin/kcustom and verified.");
    expect(report.findings).toContain("Workspace profile reopened with every required root, application and launch/reference path verified; all remappings require review before use.");
    expect(report.formula).toMatch(/Portable profile paths are expanded with \$\{HOME\}/);
    expect(report.assumptions.join(" ")).toMatch(/Trust grants, credentials, private vault locations and machine paths under localState/);
    expect(report.exclusions.join(" ")).toMatch(/No filesystem scan/);
  });

  it("suggests review-required mappings for unresolved applications and root markers, and remaps a missing application to a verified path", () => {
    const options: WorkspaceProfileOptions = {
      profile: {
        name: "remap-app",
        roots: [{ role: "project", path: "${HOME}/work/kkss", marker: "project.yaml", required: true }],
        applications: [{ name: "myApp", rootRole: "project", relativePath: "build/myApp" }],
        launchTargets: [{ name: "run", application: "myApp", workingDirectory: "run" }],
      },
      reopen: {
        homeDirectory: "/home/alice2",
        files: [
          "/home/alice2/work/kkss/project.yaml",
          "/home/alice2/work/kkss/out/myApp",
        ],
      },
    };
    const unresolved = evaluateWorkspaceProfile(options);
    expect(unresolved.roots[0]).toMatchObject({ resolvedPath: "/home/alice2/work/kkss", markerVerified: true, unresolvedReason: null });
    expect(unresolved.applications[0]).toMatchObject({
      name: "myApp", resolvedPath: "/home/alice2/work/kkss/build/myApp", mapped: false, source: "relative",
      exists: false, unresolvedReason: 'Application "myApp" was not found at /home/alice2/work/kkss/build/myApp.',
    });
    expect(unresolved.applications[0].suggestions).toEqual([{
      kind: "application", target: "myApp", suggestedPath: "/home/alice2/work/kkss/out/myApp", requiresReview: true,
      reason: 'Candidate executable for application "myApp"; review before remapping.',
    }]);
    expect(unresolved.references.launchTargets[0]).toMatchObject({
      name: "run", application: "myApp", resolvedPath: "/home/alice2/work/kkss/build/myApp", exists: false,
      unresolvedReason: 'Application "myApp" is unresolved: Application "myApp" was not found at /home/alice2/work/kkss/build/myApp.',
    });
    expect(unresolved.unresolvedApplications).toEqual(["myApp"]);
    expect(unresolved.unresolvedReferences).toEqual([{ kind: "launchTarget", name: "run", reason: 'Application "myApp" is unresolved: Application "myApp" was not found at /home/alice2/work/kkss/build/myApp.' }]);
    expect(unresolved.mappingSuggestions).toHaveLength(1);
    expect(unresolved.ready).toBe(false);
    expect(unresolved.requiresReview).toBe(true);
    expect(unresolved.findings).toContain('Unresolved application "myApp": Application "myApp" was not found at /home/alice2/work/kkss/build/myApp. Suggested mapping(s): /home/alice2/work/kkss/out/myApp (review required).');

    const remapped = evaluateWorkspaceProfile({
      ...options,
      reopen: { ...options.reopen, applicationMappings: { myApp: "/home/alice2/work/kkss/out/myApp" } },
    });
    expect(remapped.applications[0]).toEqual({
      name: "myApp", rootRole: "project", relativePath: "build/myApp",
      resolvedPath: "/home/alice2/work/kkss/out/myApp", mapped: true, source: "remapped",
      exists: true, unresolvedReason: null, suggestions: [],
    });
    expect(remapped.references.launchTargets[0]).toMatchObject({
      name: "run", template: "${ROOT:project}/build/myApp", resolvedPath: "/home/alice2/work/kkss/out/myApp",
      insideDeclaredRoot: true, exists: true, unresolvedReason: null,
      workingDirectory: "/home/alice2/work/kkss/run",
    });
    expect(remapped.ready).toBe(true);
    expect(remapped.requiresReview).toBe(false);
    expect(remapped.findings).toContain('Application "myApp" remapped to /home/alice2/work/kkss/out/myApp and verified.');

    // Root marker suggestions when the reopened home contains a checkout elsewhere.
    const movedRoot = evaluateWorkspaceProfile({
      profile: {
        name: "moved-root",
        roots: [
          { role: "project", path: "${HOME}/work/kkss", marker: "project.yaml", required: true },
          { role: "scratch", path: "${HOME}/scratch", marker: "scratch.marker", required: false },
        ],
      },
      reopen: { homeDirectory: "/home/node2", files: ["/srv/checkouts/kkss/project.yaml", "/srv/checkouts/kkss/README.md"] },
    });
    expect(movedRoot.roots[0]).toMatchObject({
      resolvedPath: "/home/node2/work/kkss", mapped: false, markerVerified: false, exists: false, required: true,
      unresolvedReason: 'Root "project" marker "project.yaml" was not found under /home/node2/work/kkss.',
    });
    expect(movedRoot.roots[0].suggestions).toEqual([{
      kind: "root", target: "project", suggestedPath: "/srv/checkouts/kkss", requiresReview: true,
      reason: 'Candidate root for role "project" containing marker "project.yaml"; review before mapping.',
    }]);
    expect(movedRoot.roots[1]).toMatchObject({ role: "scratch", required: false, unresolvedReason: 'Root "scratch" marker "scratch.marker" was not found under /home/node2/scratch.', suggestions: [] });
    expect(movedRoot.unresolvedRoles).toEqual(["project", "scratch"]);
    expect(movedRoot.unresolvedApplications).toEqual([]);
    expect(movedRoot.ready).toBe(false);
    expect(movedRoot.blockingReasons).toEqual(['Root "project" marker "project.yaml" was not found under /home/node2/work/kkss.']);
    expect(movedRoot.requiresReview).toBe(true);
    expect(movedRoot.findings).toContain('Unresolved root role "project": Root "project" marker "project.yaml" was not found under /home/node2/work/kkss. Suggested mapping(s): /srv/checkouts/kkss (review required).');
    expect(movedRoot.findings).toContain('Unresolved root role "scratch": Root "scratch" marker "scratch.marker" was not found under /home/node2/scratch. No mapping suggestion found.');
  });

  it("reports relative-reference escapes, missing launch programs and literal absolute-path portability warnings", () => {
    const report = evaluateWorkspaceProfile({
      profile: {
        name: "escapes",
        roots: [{ role: "project", path: "${HOME}/work/kkss", marker: "project.yaml", required: true }],
        buildPresets: [
          { name: "bad-build", rootRole: "project", buildDirectory: "../outside/build" },
          { name: "good-build", rootRole: "project", buildDirectory: "build" },
        ],
        launchTargets: [
          { name: "bad-launch", program: "../outside/tool", rootRole: "project" },
          { name: "missing-helper", program: "bin/missing", rootRole: "project" },
          { name: "good-launch", program: "bin/helper", rootRole: "project" },
        ],
        pathAliases: [
          { name: "bad-alias", rootRole: "project", paths: ["../outside/alias"] },
          { name: "good-alias", rootRole: "project", paths: ["src"] },
        ],
      },
      reopen: {
        homeDirectory: "/home/alice2",
        files: ["/home/alice2/work/kkss/project.yaml", "/home/alice2/work/kkss/bin/helper", "/home/alice2/work/kkss/src/file.cpp"],
      },
    });
    const builds = Object.fromEntries(report.references.buildPresets.map(row => [row.name, row]));
    expect(builds["bad-build"]).toMatchObject({
      resolvedPath: "/home/alice2/work/outside/build", relative: true, insideDeclaredRoot: false,
      unresolvedReason: 'Relative build directory "../outside/build" escapes root "project".',
    });
    expect(builds["good-build"]).toMatchObject({ resolvedPath: "/home/alice2/work/kkss/build", relative: true, insideDeclaredRoot: true, unresolvedReason: null, exists: false });
    const launches = Object.fromEntries(report.references.launchTargets.map(row => [row.name, row]));
    expect(launches["bad-launch"]).toMatchObject({ resolvedPath: "/home/alice2/work/outside/tool", insideDeclaredRoot: false, unresolvedReason: 'Relative launch program "../outside/tool" escapes root "project".' });
    expect(launches["missing-helper"]).toMatchObject({ resolvedPath: "/home/alice2/work/kkss/bin/missing", exists: false, unresolvedReason: "Launch program /home/alice2/work/kkss/bin/missing was not found in the reopened files list." });
    expect(launches["good-launch"]).toMatchObject({ resolvedPath: "/home/alice2/work/kkss/bin/helper", exists: true, unresolvedReason: null });
    const aliases = Object.fromEntries(report.references.pathAliases.map(row => [row.name, row]));
    expect(aliases["bad-alias"]).toMatchObject({ resolvedPath: "/home/alice2/work/outside/alias", insideDeclaredRoot: false, unresolvedReason: 'Relative alias path "../outside/alias" escapes root "project".' });
    expect(aliases["good-alias"]).toMatchObject({ resolvedPath: "/home/alice2/work/kkss/src", exists: true, unresolvedReason: null });
    expect(report.unresolvedReferences).toEqual([
      { kind: "buildPreset", name: "bad-build", reason: 'Relative build directory "../outside/build" escapes root "project".' },
      { kind: "launchTarget", name: "bad-launch", reason: 'Relative launch program "../outside/tool" escapes root "project".' },
      { kind: "launchTarget", name: "missing-helper", reason: "Launch program /home/alice2/work/kkss/bin/missing was not found in the reopened files list." },
      { kind: "pathAlias", name: "bad-alias", reason: 'Relative alias path "../outside/alias" escapes root "project".' },
    ]);
    expect(report.ready).toBe(false);
    expect(report.requiresReview).toBe(false);
    expect(report.portable.portable).toBe(true);

    const literal = evaluateWorkspaceProfile({
      profile: { name: "literal", roots: [{ role: "project", path: "/opt/kkss", required: true }] },
      reopen: { homeDirectory: "/home/alice2", files: ["/opt/kkss/README.md"] },
    });
    expect(literal.portable.portable).toBe(false);
    expect(literal.portable.warnings).toEqual(['roots.project.path is a literal absolute machine path ("/opt/kkss"); remapping may be needed on another machine.']);
    expect(literal.findings).toContain('Portability warning: roots.project.path is a literal absolute machine path ("/opt/kkss"); remapping may be needed on another machine.');
    expect(literal.roots[0]).toMatchObject({ resolvedPath: "/opt/kkss", exists: true, unresolvedReason: null });
  });

  it("validates inputs, local-only state, mapping keys and template placeholders and exposes the read-class tool", async () => {
    const profile = baseOptions().profile;
    const reopen = baseOptions().reopen;
    expect(() => evaluateWorkspaceProfile(null as never)).toThrow(/must be an object/);
    expect(() => evaluateWorkspaceProfile({ profile: null as never, reopen })).toThrow(/profile must be an object/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, name: "" }, reopen })).toThrow(/profile\.name/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, schemaVersion: 2 as never }, reopen })).toThrow(/schemaVersion must be 1/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, roots: [] }, reopen })).toThrow(/roots needs at least one/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, roots: [profile.roots[0], profile.roots[0]] }, reopen })).toThrow(/Duplicate root role/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, roots: [{ role: "a", path: "${FOO}/x" }] }, reopen })).toThrow(/unsupported template placeholder/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, roots: [{ role: "a", path: "${ROOT:a}/x" }] }, reopen })).toThrow(/unsupported template placeholder/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, roots: [{ role: "a", path: "${HOME/x" }] }, reopen })).toThrow(/malformed template placeholder/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, roots: [{ role: "a", path: "x", required: "yes" as never }] }, reopen })).toThrow(/required must be a boolean/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, buildPresets: {} as never }, reopen })).toThrow(/buildPresets must be an array/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, buildPresets: [{ name: "a", rootRole: "project", buildDirectory: "b" }, { name: "a", rootRole: "project", buildDirectory: "c" }] }, reopen })).toThrow(/Duplicate build preset name/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, buildPresets: [{ name: "a", rootRole: "ghost", buildDirectory: "b" }] }, reopen })).toThrow(/unknown root role/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, buildPresets: [{ name: "a", rootRole: "project", buildDirectory: "${FOO}" }] }, reopen })).toThrow(/unsupported template placeholder/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, applications: {} as never }, reopen })).toThrow(/applications must be an array/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, applications: [{ name: "a", rootRole: "project", relativePath: "x" }, { name: "a", rootRole: "project", relativePath: "y" }] }, reopen })).toThrow(/Duplicate application name/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, applications: [{ name: "a", rootRole: "ghost", relativePath: "x" }] }, reopen })).toThrow(/unknown root role/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, applications: [{ name: "a", rootRole: "project", relativePath: "/abs" }] }, reopen })).toThrow(/must be a relative path/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, applications: [{ name: "a", rootRole: "project", relativePath: "../x" }] }, reopen })).toThrow(/must be a relative path/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: {} as never }, reopen })).toThrow(/launchTargets must be an array/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a", program: "x", rootRole: "project" }, { name: "a", program: "y", rootRole: "project" }] }, reopen })).toThrow(/Duplicate launch target name/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a" }] }, reopen })).toThrow(/exactly one of application or program/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a", application: "kcustom", program: "bin/x" }] }, reopen })).toThrow(/exactly one of application or program/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a", application: "ghost" }] }, reopen })).toThrow(/unknown application/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a", application: "kcustom", rootRole: "vault" }] }, reopen })).toThrow(/does not match application rootRole/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a", program: "x" }] }, reopen })).toThrow(/rootRole/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a", program: "x", rootRole: "ghost" }] }, reopen })).toThrow(/unknown root role/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a", program: "x", rootRole: "project", workingDirectory: "${FOO}" }] }, reopen })).toThrow(/unsupported template placeholder/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a", program: "x", rootRole: "project", arguments: "x" as never }] }, reopen })).toThrow(/arguments must be an array/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, launchTargets: [{ name: "a", program: "x", rootRole: "project", arguments: [""] }] }, reopen })).toThrow(/arguments\[0\]/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, pathAliases: {} as never }, reopen })).toThrow(/pathAliases must be an array/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, pathAliases: [{ name: "a", rootRole: "project", paths: ["x"] }, { name: "a", rootRole: "project", paths: ["y"] }] }, reopen })).toThrow(/Duplicate path alias name/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, pathAliases: [{ name: "a", rootRole: "ghost", paths: ["x"] }] }, reopen })).toThrow(/unknown root role/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, pathAliases: [{ name: "a", rootRole: "project", paths: [] }] }, reopen })).toThrow(/must list 1-100 paths/);
    expect(() => evaluateWorkspaceProfile({ profile: { ...profile, pathAliases: [{ name: "a", rootRole: "project", paths: ["${FOO}"] }] }, reopen })).toThrow(/unsupported template placeholder/);
    expect(() => evaluateWorkspaceProfile({ profile, localState: null as never, reopen })).toThrow(/localState must be an object/);
    expect(() => evaluateWorkspaceProfile({ profile, localState: { trustGrants: {} as never }, reopen })).toThrow(/trustGrants must be an array/);
    expect(() => evaluateWorkspaceProfile({ profile, localState: { trustGrants: [null as never] }, reopen })).toThrow(/must be an object/);
    expect(() => evaluateWorkspaceProfile({ profile, localState: { credentials: [{ service: "" }] }, reopen })).toThrow(/service/);
    expect(() => evaluateWorkspaceProfile({ profile, localState: { privateVaultLocations: [{} as never] }, reopen })).toThrow(/path/);
    expect(() => evaluateWorkspaceProfile({ profile, localState: { machinePaths: [""] }, reopen })).toThrow(/machinePaths\[0\]/);
    expect(() => evaluateWorkspaceProfile({ profile, reopen: null as never })).toThrow(/reopen must be an object/);
    expect(() => evaluateWorkspaceProfile({ profile, reopen: { ...reopen, homeDirectory: "relative/home" } })).toThrow(/absolute POSIX path/);
    expect(() => evaluateWorkspaceProfile({ profile, reopen: { ...reopen, files: "x" as never } })).toThrow(/files must be an array/);
    expect(() => evaluateWorkspaceProfile({ profile, reopen: { ...reopen, files: ["relative/file"] } })).toThrow(/must be an absolute POSIX path/);
    expect(() => evaluateWorkspaceProfile({ profile, reopen: { ...reopen, roots: [] as never, files: [] } })).toThrow(/must be an object/);
    expect(() => evaluateWorkspaceProfile({ profile, reopen: { ...reopen, roots: { ghost: "/x" } } })).toThrow(/unknown root role/);
    expect(() => evaluateWorkspaceProfile({ profile, reopen: { ...reopen, roots: { project: "" } } })).toThrow(/roots\.project/);
    expect(() => evaluateWorkspaceProfile({ profile, reopen: { ...reopen, applicationMappings: { ghost: "/x" } } })).toThrow(/unknown application/);
    expect(() => evaluateWorkspaceProfile({ profile, reopen: { ...reopen, applicationMappings: { kcustom: "" } } })).toThrow(/applicationMappings\.kcustom/);

    const tool = workspaceProfileTool();
    expect(tool.name).toBe("app__run_workspace_profile_check");
    const output = await tool.invoke(baseOptions() as unknown as Record<string, unknown>) as { ready: boolean; portable: { portable: boolean } };
    expect(output.ready).toBe(true);
    expect(output.portable.portable).toBe(true);
  });
});
