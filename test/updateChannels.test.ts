import { describe, expect, it } from "vitest";
import { evaluateUpdateChannels, updateChannelsTool, type UpdateChannelsOptions } from "../app/main/services/workflows/updateChannels";

const S256 = "a".repeat(64);
const S512 = "b".repeat(128);
const SHA_DEB = "c".repeat(128);
const SHA_RPM = "d".repeat(128);

function baseOptions(): UpdateChannelsOptions {
  return {
    release: {
      version: "3.14.0", tag: "v3.14.0",
      artifacts: [
        { id: "mac-dmg", platform: "macos", arch: "arm64", filename: "KKSS-3.14.0-arm64.dmg", url: "https://example.test/KKSS-3.14.0-arm64.dmg", sha256: S256, sha512: S512 },
        { id: "win-exe", platform: "windows", arch: "x64", filename: "KKSS-Setup-3.14.0.exe", url: "https://example.test/KKSS-Setup-3.14.0.exe", sha256: S256, sha512: S512 },
        { id: "linux-deb", platform: "linux", arch: "x64", filename: "kkss_3.14.0_amd64.deb", url: "https://example.test/kkss_3.14.0_amd64.deb", sha256: S256, sha512: SHA_DEB },
        { id: "linux-rpm", platform: "linux", arch: "x64", filename: "kkss-3.14.0.x86_64.rpm", url: "https://example.test/kkss-3.14.0.x86_64.rpm", sha256: S256, sha512: SHA_RPM },
        { id: "linux-appimage", platform: "linux", arch: "x64", filename: "KKSS-3.14.0.AppImage", url: "https://example.test/KKSS-3.14.0.AppImage", sha256: S256, sha512: S512 },
      ],
    },
    latestLinuxYml: {
      version: "3.14.0",
      files: [
        { filename: "kkss_3.14.0_amd64.deb", sha512: SHA_DEB },
        { filename: "kkss-3.14.0.x86_64.rpm", sha512: SHA_RPM },
        { filename: "KKSS-3.14.0.AppImage", sha512: S512 },
      ],
    },
    desktopInstaller: { verifiesLatestLinuxYml: true, deletesUnverified: true, neverOpensUnverified: true },
    repository: {
      decision: "signed-published", signingKeyId: "apt-key-2026",
      apt: { signed: true, published: true, verified: true },
      dnf: { signed: true, published: true, verified: true },
    },
    flatpak: { mode: "probe-only", sandboxContractWritten: false },
  };
}

describe("update-channel planner", () => {
  it("validates release metadata and latest-linux.yml sha512, previews cask/winget/AUR manifests, checks desktop installer flags, signed apt+dnf repository and Flatpak probe consistency", () => {
    const report = evaluateUpdateChannels(baseOptions()) as any;
    expect(report.version).toBe(1);
    expect(report.release).toMatchObject({
      version: "3.14.0", tag: "v3.14.0", expectedTag: "v3.14.0", tagMatches: true,
      artifactsCount: 5, artifactKinds: { dmg: 1, nsisExe: 1, deb: 1, rpm: 1, appImage: 1 },
      passed: true, issues: [],
    });
    expect(report.latestLinuxYml).toMatchObject({
      version: "3.14.0", expectedVersion: "3.14.0", versionMatches: true, debCount: 1, rpmCount: 1, passed: true,
    });
    expect(report.latestLinuxYml.checks).toHaveLength(2);
    expect(report.latestLinuxYml.checks[0]).toMatchObject({
      kind: "deb", artifactId: "linux-deb", filename: "kkss_3.14.0_amd64.deb", arch: "x64", url: "https://example.test/kkss_3.14.0_amd64.deb",
      artifactSha512: SHA_DEB, ymlSha512: SHA_DEB, sha512Matches: true, passed: true, issues: [],
    });
    expect(report.desktopInstaller).toEqual({
      verifiesLatestLinuxYml: true, deletesUnverified: true, neverOpensUnverified: true, passed: true, issues: [],
    });
    expect(report.previews.passed).toBe(true);
    expect(report.previews.requiresReview).toBe(true);
    expect(report.previews.applied).toBe(false);
    expect(report.previews.executionAllowed).toBe(false);
    expect(report.previews.homebrewCask).toMatchObject({
      artifactId: "mac-dmg", filename: "KKSS-3.14.0-arm64.dmg", arch: "arm64", version: "3.14.0", sha256: S256,
      url: "https://example.test/KKSS-3.14.0-arm64.dmg", requiresReview: true, applied: false, executionAllowed: false,
    });
    expect(report.previews.homebrewCask.content).toContain('cask "kkss" do\n  version "3.14.0"\n  sha256 "' + S256 + '"');
    expect(report.previews.winget).toMatchObject({ artifactId: "win-exe", filename: "KKSS-Setup-3.14.0.exe", arch: "x64" });
    expect(report.previews.winget.content).toContain("PackageIdentifier: Loumalouomega.KKSS\nPackageVersion: 3.14.0\nInstallerType: nsis");
    expect(report.previews.aur).toMatchObject({ artifactId: "linux-appimage", filename: "KKSS-3.14.0.AppImage", arch: "x64" });
    expect(report.previews.aur.content).toContain("pkgname=kkss\npkgver=3.14.0\npkgrel=1");
    expect(report.repository).toEqual({
      decision: "signed-published", signingKeyId: "apt-key-2026",
      apt: { signed: true, published: true, verified: true },
      dnf: { signed: true, published: true, verified: true },
      passed: true, issues: [],
    });
    expect(report.flatpak).toEqual({ mode: "probe-only", sandboxContractWritten: false, probeOnly: true, passed: true, issues: [] });
    expect(report.summary).toEqual({
      version: "3.14.0", artifacts: 5, linuxChecks: 2, linuxChecksPassed: 2, desktopInstallerPassed: true,
      previewsGenerated: 3, repositoryDecision: "signed-published", repositoryPassed: true,
      flatpakMode: "probe-only", flatpakPassed: true, blockersCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe("Update-channel plan for 3.14.0 (tag v3.14.0): 5 artifact(s), deb/rpm latest-linux.yml checks 2/2, desktop installer verification passed=true, manager previews generated 3/3, repository decision signed-published (passed=true), Flatpak probe-only (sandboxContractWritten=false, passed=true), blockers 0, status verified.");
    expect(report.findings).toContain('Linux deb artifact "kkss_3.14.0_amd64.deb" (x64): latest-linux.yml entry ' + SHA_DEB + ', sha512 match=true, passed=true.');
    expect(report.findings).toContain("Homebrew cask (macOS DMG): preview for artifact \"KKSS-3.14.0-arm64.dmg\" (arm64), sha256 " + S256 + ", url https://example.test/KKSS-3.14.0-arm64.dmg, requiresReview=true, applied=false, executionAllowed=false; content has 9 line(s).");
    expect(report.findings).toContain("Read-only plan: no release download, package manager (Homebrew/winget/AUR/apt/dnf/flatpak), signing tool, repository publication, installer launch or network request ran; all metadata, checksums, installer flags, repository decision and Flatpak status are supplied records and generated manifests are review previews only (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/release \{version non-empty/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied records/);
    expect(report.exclusions.join(" ")).toMatch(/No release download/);
  });

  it("flags tag/version mismatches, missing/mismatched deb/rpm entries, installer flags, missing preview artifacts, deferred signing key/inconsistent repository flags and Flatpak inconsistencies", () => {
    const options: UpdateChannelsOptions = {
      release: {
        version: "3.14.0", tag: "v3.13.0",
        artifacts: [
          { id: "mac-dmg", platform: "macos", arch: "arm64", filename: "notes.txt", url: "https://example.test/notes.txt", sha256: S256, sha512: S512 },
          { id: "linux-deb", platform: "linux", arch: "arm64", filename: "kkss_3.14.0_arm64.deb", url: "https://example.test/kkss_3.14.0_arm64.deb", sha256: S256, sha512: "e".repeat(128) },
        ],
      },
      latestLinuxYml: {
        version: "3.13.0",
        files: [{ filename: "kkss_3.14.0_arm64.deb", sha512: SHA_DEB }],
      },
      desktopInstaller: { verifiesLatestLinuxYml: false, deletesUnverified: false, neverOpensUnverified: false },
      repository: {
        decision: "deferred-needs-signing-key", signingKeyId: "should-not-exist",
        apt: { signed: true, published: false, verified: false },
        dnf: { signed: false, published: true, verified: false },
      },
      flatpak: { mode: "published", sandboxContractWritten: false },
    };
    const report = evaluateUpdateChannels(options) as any;
    expect(report.status).toBe("gaps");
    expect(report.release.issues).toEqual(expect.arrayContaining([
      'Release tag "v3.13.0" does not match version "3.14.0" (expected "v3.14.0").',
      "latest-linux.yml version \"3.13.0\" does not match release version \"3.14.0\".",
      "Release metadata has no rpm artifact for the Linux desktop installer.",
      "latest-linux.yml sha512 for \"kkss_3.14.0_arm64.deb\" does not match the release artifact.",
    ]));
    expect(report.latestLinuxYml).toMatchObject({ versionMatches: false, debCount: 1, rpmCount: 0, passed: false });
    expect(report.latestLinuxYml.checks[0]).toMatchObject({ sha512Matches: false, passed: false });
    expect(report.latestLinuxYml.checks[0].issues).toEqual(["latest-linux.yml sha512 for \"kkss_3.14.0_arm64.deb\" does not match the release artifact."]);
    expect(report.desktopInstaller.issues).toEqual([
      "About does not record verifying the deb/rpm download against latest-linux.yml sha512.",
      "About does not record deleting unverified deb/rpm downloads.",
      "About does not record refusing to open unverified deb/rpm downloads.",
    ]);
    expect(report.previews.issues).toEqual([
      "Release metadata has no macOS .dmg artifact for the Homebrew cask preview.",
      "Release metadata has no Windows .exe (NSIS) artifact for the winget manifest preview.",
      "Release metadata has no Linux .AppImage artifact for the AUR recipe preview.",
    ]);
    expect(report.previews.homebrewCask).toBeNull();
    expect(report.previews.winget).toBeNull();
    expect(report.previews.aur).toBeNull();
    expect(report.repository.issues).toEqual([
      "deferred-needs-signing-key decision must not claim a signing key id.",
      "Signed apt and dnf repository publication is deferred pending the signing-key decision; record the decision and key before enabling repository updates.",
      "deferred-needs-signing-key decision is inconsistent with repository flags claiming signed/published/verified status.",
    ]);
    expect(report.flatpak.issues).toEqual(["Flatpak cannot be marked published before its sandbox contract for node-pty and solver execution is written."]);
    expect(report.blockers).toContain('Release metadata: Release tag "v3.13.0" does not match version "3.14.0" (expected "v3.14.0").');
    expect(report.blockers).toContain("Desktop installer: About does not record deleting unverified deb/rpm downloads.");
    expect(report.blockers).toContain("Package previews: Release metadata has no Windows .exe (NSIS) artifact for the winget manifest preview.");
    expect(report.blockers).toContain("Repository: Signed apt and dnf repository publication is deferred pending the signing-key decision; record the decision and key before enabling repository updates.");
    expect(report.blockers).toContain("Flatpak: Flatpak cannot be marked published before its sandbox contract for node-pty and solver execution is written.");
    expect(report.summary).toMatchObject({ linuxChecks: 1, linuxChecksPassed: 0, desktopInstallerPassed: false, previewsGenerated: 0, repositoryPassed: false, flatpakPassed: false });
    expect(report.summary.blockersCount).toBe(report.blockers.length);
  });

  it("checks signed-published repository requirements and probe-only with written contract", () => {
    const signed = baseOptions();
    signed.repository.signingKeyId = null;
    signed.repository.apt = { signed: false, published: true, verified: false };
    signed.repository.dnf = { signed: true, published: false, verified: false };
    const signedReport = evaluateUpdateChannels(signed) as any;
    expect(signedReport.repository.issues).toEqual([
      "signed-published repository decision requires a non-empty signingKeyId.",
      "apt repository must be signed.",
      "apt repository publication must be verified.",
      "dnf repository must be published.",
      "dnf repository publication must be verified.",
    ]);

    const deferred = baseOptions();
    deferred.repository = {
      decision: "deferred-needs-signing-key", signingKeyId: null,
      apt: { signed: false, published: false, verified: false },
      dnf: { signed: false, published: false, verified: false },
    };
    const deferredReport = evaluateUpdateChannels(deferred) as any;
    expect(deferredReport.repository.issues).toEqual([
      "Signed apt and dnf repository publication is deferred pending the signing-key decision; record the decision and key before enabling repository updates.",
    ]);
    expect(deferredReport.status).toBe("gaps");

    const writtenProbe = baseOptions();
    writtenProbe.flatpak = { mode: "probe-only", sandboxContractWritten: true };
    const writtenReport = evaluateUpdateChannels(writtenProbe) as any;
    expect(writtenReport.flatpak.issues).toEqual(["Flatpak is still marked probe-only even though its sandbox contract is recorded as written."]);

    const published = baseOptions();
    published.flatpak = { mode: "published", sandboxContractWritten: true };
    expect((evaluateUpdateChannels(published) as any).flatpak).toEqual({ mode: "published", sandboxContractWritten: true, probeOnly: false, passed: true, issues: [] });
  });

  it("validates arguments and exposes the read-class tool", async () => {
    const valid = (): UpdateChannelsOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateUpdateChannels({ ...valid(), ...patch } as never);
    const baseRelease = valid().release;
    const baseArtifact = baseRelease.artifacts[0];
    const baseYml = valid().latestLinuxYml;
    const baseRepo = valid().repository;
    const baseInstaller = valid().desktopInstaller;
    const withRelease = (patch: Record<string, unknown>): (() => unknown) => () => evaluateUpdateChannels({ ...valid(), release: { ...baseRelease, ...patch } } as never);
    const withArtifact = (patch: Record<string, unknown>): (() => unknown) => () => evaluateUpdateChannels({ ...valid(), release: { ...baseRelease, artifacts: [{ ...baseArtifact, ...patch }] } } as never);
    const withYml = (patch: Record<string, unknown>): (() => unknown) => () => evaluateUpdateChannels({ ...valid(), latestLinuxYml: { ...baseYml, ...patch } } as never);
    const withInstaller = (patch: Record<string, unknown>): (() => unknown) => () => evaluateUpdateChannels({ ...valid(), desktopInstaller: { ...baseInstaller, ...patch } } as never);
    const withRepo = (patch: Record<string, unknown>): (() => unknown) => () => evaluateUpdateChannels({ ...valid(), repository: { ...baseRepo, ...patch } } as never);
    const withFlatpak = (patch: Record<string, unknown>): (() => unknown) => () => evaluateUpdateChannels({ ...valid(), flatpak: { ...valid().flatpak, ...patch } } as never);

    expect(() => evaluateUpdateChannels(null as never)).toThrow(/must be an object/);
    expect(withOpt({ release: null })).toThrow(/release must be an object/);
    expect(withRelease({ version: "" })).toThrow(/release\.version/);
    expect(withRelease({ tag: "" })).toThrow(/release\.tag/);
    expect(withRelease({ artifacts: "x" })).toThrow(/release\.artifacts must be an array of 1 to 100/);
    expect(withRelease({ artifacts: [null] })).toThrow(/release\.artifacts\[0\] must be an object/);
    expect(() => evaluateUpdateChannels({ ...valid(), release: { ...baseRelease, artifacts: [baseArtifact, baseArtifact] } } as never)).toThrow(/Duplicate artifact id/);
    expect(withArtifact({ id: "" })).toThrow(/artifacts\[0\]\.id/);
    expect(withArtifact({ platform: "beos" })).toThrow(/platform must be macos, windows or linux/);
    expect(withArtifact({ arch: "ia32" })).toThrow(/arch must be x64 or arm64/);
    expect(withArtifact({ filename: "" })).toThrow(/filename/);
    expect(withArtifact({ url: "" })).toThrow(/url/);
    expect(withArtifact({ sha256: "abc" })).toThrow(/sha256 must be a 64-character hexadecimal SHA-256 digest/);
    expect(withArtifact({ sha512: "abc" })).toThrow(/sha512 must be a 128-character hexadecimal SHA-512 digest/);
    expect(() => evaluateUpdateChannels({ ...valid(), release: { ...baseRelease, artifacts: [baseArtifact, { ...baseArtifact, id: "dup" }] } } as never)).toThrow(/Duplicate artifact filename/);
    expect(withOpt({ latestLinuxYml: null })).toThrow(/latestLinuxYml must be an object/);
    expect(withYml({ version: "" })).toThrow(/latestLinuxYml\.version/);
    expect(withYml({ files: "x" })).toThrow(/latestLinuxYml\.files must be an array of up to 200/);
    expect(withYml({ files: [null] })).toThrow(/latestLinuxYml\.files\[0\] must be an object/);
    expect(withYml({ files: [{ filename: "", sha512: S512 }] })).toThrow(/files\[0\]\.filename/);
    expect(withYml({ files: [{ filename: "a.deb", sha512: "x" }] })).toThrow(/sha512 must be a 128-character hexadecimal SHA-512 digest/);
    expect(() => evaluateUpdateChannels({ ...valid(), latestLinuxYml: { ...baseYml, files: [{ filename: "dup", sha512: S512 }, { filename: "dup", sha512: S512 }] } } as never)).toThrow(/Duplicate latestLinuxYml filename/);
    expect(withOpt({ desktopInstaller: null })).toThrow(/desktopInstaller must be an object/);
    expect(withInstaller({ verifiesLatestLinuxYml: "yes" })).toThrow(/verifiesLatestLinuxYml must be a boolean/);
    expect(withInstaller({ deletesUnverified: "yes" })).toThrow(/deletesUnverified must be a boolean/);
    expect(withInstaller({ neverOpensUnverified: "yes" })).toThrow(/neverOpensUnverified must be a boolean/);
    expect(withOpt({ repository: null })).toThrow(/repository must be an object/);
    expect(withRepo({ decision: "unsure" })).toThrow(/decision must be signed-published or deferred-needs-signing-key/);
    expect(withRepo({ signingKeyId: "" })).toThrow(/signingKeyId/);
    expect(withRepo({ apt: null })).toThrow(/repository\.apt must be an object/);
    expect(withRepo({ apt: { signed: "yes", published: true, verified: true } })).toThrow(/apt\.signed must be a boolean/);
    expect(withRepo({ dnf: { signed: true, published: "yes", verified: true } })).toThrow(/dnf\.published must be a boolean/);
    expect(withOpt({ flatpak: null })).toThrow(/flatpak must be an object/);
    expect(withFlatpak({ mode: "snap" })).toThrow(/flatpak\.mode must be probe-only or published/);
    expect(withFlatpak({ sandboxContractWritten: "no" })).toThrow(/sandboxContractWritten must be a boolean/);

    const tool = updateChannelsTool();
    expect(tool.name).toBe("app__plan_update_channels");
    expect(tool.description).toMatch(/Never downloads, signs, publishes, generates files on disk or runs package managers\/installers/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { previewsGenerated: number } };
    expect(output.status).toBe("verified");
    expect(output.summary.previewsGenerated).toBe(3);
  });
});
