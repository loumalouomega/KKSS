/**
 * Update-channel planning over explicit release metadata (pure, Electron-free;
 * no download, installation, signing, package-manager command, repository
 * publication or network request is performed).
 *
 * Validates the About dialog's deb/rpm verification path against
 * latest-linux.yml sha512 entries, previews user-level package manager
 * manifests (Homebrew cask for the macOS DMG, winget manifest for the Windows
 * NSIS installer and AUR recipe for the Linux AppImage) from release metadata
 * and checksums, records the signed apt+dnf repository decision (deferring it
 * is an explicit blocker until a signing key exists) and keeps Flatpak as a
 * probe until its sandbox contract is written. Nothing is generated on disk.
 */
import type { AppTool } from "../chat/appTools";

export type UpdatePlatform = "macos" | "windows" | "linux";
export type UpdateArch = "x64" | "arm64";
export type RepositoryDecision = "signed-published" | "deferred-needs-signing-key";
export type FlatpakMode = "probe-only" | "published";

const PLATFORMS: UpdatePlatform[] = ["macos", "windows", "linux"];
const ARCHES: UpdateArch[] = ["x64", "arm64"];
const REPOSITORY_DECISIONS: RepositoryDecision[] = ["signed-published", "deferred-needs-signing-key"];
const FLATPAK_MODES: FlatpakMode[] = ["probe-only", "published"];
const SHA256 = /^[0-9a-f]{64}$/i;
const SHA512 = /^[0-9a-f]{128}$/i;

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function parseSha256(value: unknown, path: string): string {
  const text = nonEmpty(value, path, 128).toLowerCase();
  if (!SHA256.test(text)) throw new Error(`${path} must be a 64-character hexadecimal SHA-256 digest.`);
  return text;
}
function parseSha512(value: unknown, path: string): string {
  const text = nonEmpty(value, path, 256).toLowerCase();
  if (!SHA512.test(text)) throw new Error(`${path} must be a 128-character hexadecimal SHA-512 digest.`);
  return text;
}

interface ParsedArtifact {
  id: string;
  platform: UpdatePlatform;
  arch: UpdateArch;
  filename: string;
  url: string;
  sha256: string;
  sha512: string;
}
interface YamlFile { filename: string; sha512: string; }
interface RepositoryStatus { signed: boolean; published: boolean; verified: boolean; }

export interface UpdateChannelsOptions {
  release: {
    version: string;
    tag: string;
    artifacts: Array<{
      id: string;
      platform: UpdatePlatform;
      arch: UpdateArch;
      filename: string;
      url: string;
      sha256: string;
      sha512: string;
    }>;
  };
  latestLinuxYml: {
    version: string;
    files: Array<{ filename: string; sha512: string }>;
  };
  desktopInstaller: {
    verifiesLatestLinuxYml: boolean;
    deletesUnverified: boolean;
    neverOpensUnverified: boolean;
  };
  repository: {
    decision: RepositoryDecision;
    signingKeyId: string | null;
    apt: { signed: boolean; published: boolean; verified: boolean };
    dnf: { signed: boolean; published: boolean; verified: boolean };
  };
  flatpak: {
    mode: FlatpakMode;
    sandboxContractWritten: boolean;
  };
}

function parseRepository(value: unknown, path: string): RepositoryStatus {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  return {
    signed: boolean(value.signed, `${path}.signed`),
    published: boolean(value.published, `${path}.published`),
    verified: boolean(value.verified, `${path}.verified`),
  };
}

export function evaluateUpdateChannels(options: UpdateChannelsOptions): Record<string, unknown> {
  if (!isObject(options)) throw new Error("Update-channel planning arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  const blockers: string[] = [];

  if (!isObject(opts.release)) throw new Error("release must be an object.");
  const releaseRaw = opts.release;
  const version = nonEmpty(releaseRaw.version, "release.version", 100);
  const tag = nonEmpty(releaseRaw.tag, "release.tag", 120);
  if (!Array.isArray(releaseRaw.artifacts) || releaseRaw.artifacts.length < 1 || releaseRaw.artifacts.length > 100) {
    throw new Error("release.artifacts must be an array of 1 to 100 entries.");
  }
  const artifactIds = new Set<string>();
  const filenames = new Set<string>();
  const artifacts: ParsedArtifact[] = releaseRaw.artifacts.map((raw, index) => {
    const path = `release.artifacts[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const id = nonEmpty(raw.id, `${path}.id`, 200);
    if (artifactIds.has(id)) throw new Error(`Duplicate artifact id "${id}".`);
    artifactIds.add(id);
    if (!PLATFORMS.includes(raw.platform as UpdatePlatform)) throw new Error(`${path}.platform must be macos, windows or linux.`);
    if (!ARCHES.includes(raw.arch as UpdateArch)) throw new Error(`${path}.arch must be x64 or arm64.`);
    const filename = nonEmpty(raw.filename, `${path}.filename`, 300);
    if (filenames.has(filename)) throw new Error(`Duplicate artifact filename "${filename}".`);
    filenames.add(filename);
    return {
      id, platform: raw.platform as UpdatePlatform, arch: raw.arch as UpdateArch, filename,
      url: nonEmpty(raw.url, `${path}.url`, 1000),
      sha256: parseSha256(raw.sha256, `${path}.sha256`),
      sha512: parseSha512(raw.sha512, `${path}.sha512`),
    };
  });

  const releaseIssues: string[] = [];
  const expectedTag = `v${version}`;
  if (tag !== expectedTag) releaseIssues.push(`Release tag "${tag}" does not match version "${version}" (expected "${expectedTag}").`);

  if (!isObject(opts.latestLinuxYml)) throw new Error("latestLinuxYml must be an object.");
  const ymlRaw = opts.latestLinuxYml;
  const ymlVersion = nonEmpty(ymlRaw.version, "latestLinuxYml.version", 100);
  if (!Array.isArray(ymlRaw.files) || ymlRaw.files.length > 200) throw new Error("latestLinuxYml.files must be an array of up to 200 entries.");
  const ymlFilenames = new Set<string>();
  const ymlFiles: YamlFile[] = ymlRaw.files.map((raw, index) => {
    const path = `latestLinuxYml.files[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    const filename = nonEmpty(raw.filename, `${path}.filename`, 300);
    if (ymlFilenames.has(filename)) throw new Error(`Duplicate latestLinuxYml filename "${filename}".`);
    ymlFilenames.add(filename);
    return { filename, sha512: parseSha512(raw.sha512, `${path}.sha512`) };
  });
  if (ymlVersion !== version) releaseIssues.push(`latest-linux.yml version "${ymlVersion}" does not match release version "${version}".`);

  const debArtifacts = artifacts.filter(item => item.platform === "linux" && item.filename.toLowerCase().endsWith(".deb")).sort((a, b) => a.filename.localeCompare(b.filename));
  const rpmArtifacts = artifacts.filter(item => item.platform === "linux" && item.filename.toLowerCase().endsWith(".rpm")).sort((a, b) => a.filename.localeCompare(b.filename));
  const dmgArtifacts = artifacts.filter(item => item.platform === "macos" && item.filename.toLowerCase().endsWith(".dmg")).sort((a, b) => a.filename.localeCompare(b.filename));
  const nsisArtifacts = artifacts.filter(item => item.platform === "windows" && item.filename.toLowerCase().endsWith(".exe")).sort((a, b) => a.filename.localeCompare(b.filename));
  const appImageArtifacts = artifacts.filter(item => item.platform === "linux" && item.filename.toLowerCase().endsWith(".appimage")).sort((a, b) => a.filename.localeCompare(b.filename));

  const linuxChecks: Array<Record<string, unknown>> = [];
  const addLinuxCheck = (kind: "deb" | "rpm", list: ParsedArtifact[]) => {
    const kindIssues: string[] = [];
    if (list.length === 0) kindIssues.push(`Release metadata has no ${kind} artifact for the Linux desktop installer.`);
    for (const artifact of list) {
      const ymlEntry = ymlFiles.find(file => file.filename === artifact.filename) ?? null;
      const issues: string[] = [];
      if (ymlEntry === null) issues.push(`latest-linux.yml has no entry for ${kind} artifact "${artifact.filename}".`);
      else if (ymlEntry.sha512 !== artifact.sha512) issues.push(`latest-linux.yml sha512 for "${artifact.filename}" does not match the release artifact.`);
      kindIssues.push(...issues);
      linuxChecks.push({
        kind, artifactId: artifact.id, filename: artifact.filename, arch: artifact.arch,
        url: artifact.url, artifactSha512: artifact.sha512,
        ymlEntry, ymlSha512: ymlEntry?.sha512 ?? null,
        sha512Matches: ymlEntry !== null && ymlEntry.sha512 === artifact.sha512,
        passed: issues.length === 0, issues,
      });
    }
    releaseIssues.push(...kindIssues);
  };
  addLinuxCheck("deb", debArtifacts);
  addLinuxCheck("rpm", rpmArtifacts);

  if (!isObject(opts.desktopInstaller)) throw new Error("desktopInstaller must be an object.");
  const installerRaw = opts.desktopInstaller;
  const desktopInstaller = {
    verifiesLatestLinuxYml: boolean(installerRaw.verifiesLatestLinuxYml, "desktopInstaller.verifiesLatestLinuxYml"),
    deletesUnverified: boolean(installerRaw.deletesUnverified, "desktopInstaller.deletesUnverified"),
    neverOpensUnverified: boolean(installerRaw.neverOpensUnverified, "desktopInstaller.neverOpensUnverified"),
  };
  const installerIssues: string[] = [];
  if (!desktopInstaller.verifiesLatestLinuxYml) installerIssues.push("About does not record verifying the deb/rpm download against latest-linux.yml sha512.");
  if (!desktopInstaller.deletesUnverified) installerIssues.push("About does not record deleting unverified deb/rpm downloads.");
  if (!desktopInstaller.neverOpensUnverified) installerIssues.push("About does not record refusing to open unverified deb/rpm downloads.");
  for (const issue of installerIssues) blockers.push(`Desktop installer: ${issue}`);

  // Preview manifests for user-level package managers.
  const pickPreferred = (list: ParsedArtifact[]): ParsedArtifact | null => {
    if (list.length === 0) return null;
    return list.find(item => item.arch === "x64") ?? list[0];
  };
  const caskArtifact = pickPreferred(dmgArtifacts);
  const wingetArtifact = pickPreferred(nsisArtifacts);
  const aurArtifact = pickPreferred(appImageArtifacts);
  const previewIssues: string[] = [];
  if (caskArtifact === null) previewIssues.push("Release metadata has no macOS .dmg artifact for the Homebrew cask preview.");
  if (wingetArtifact === null) previewIssues.push("Release metadata has no Windows .exe (NSIS) artifact for the winget manifest preview.");
  if (aurArtifact === null) previewIssues.push("Release metadata has no Linux .AppImage artifact for the AUR recipe preview.");

  const caskPreview = caskArtifact === null ? null : {
    artifactId: caskArtifact.id, filename: caskArtifact.filename, arch: caskArtifact.arch,
    version, sha256: caskArtifact.sha256, url: caskArtifact.url,
    content: [
      `cask "kkss" do`,
      `  version "${version}"`,
      `  sha256 "${caskArtifact.sha256}"`,
      `  url "${caskArtifact.url}"`,
      `  name "KKSS"`,
      `  desc "Kratos Multiphysics pre- and post-processor"`,
      `  homepage "https://github.com/loumalouomega/KKSS"`,
      `  app "KKSS.app"`,
      `end`,
    ].join("\n"),
    requiresReview: true, applied: false, executionAllowed: false,
  };
  const wingetPreview = wingetArtifact === null ? null : {
    artifactId: wingetArtifact.id, filename: wingetArtifact.filename, arch: wingetArtifact.arch,
    version, sha256: wingetArtifact.sha256, url: wingetArtifact.url,
    content: [
      `PackageIdentifier: Loumalouomega.KKSS`,
      `PackageVersion: ${version}`,
      `InstallerType: nsis`,
      `InstallerUrl: ${wingetArtifact.url}`,
      `InstallerSha256: ${wingetArtifact.sha256}`,
      `Architecture: ${wingetArtifact.arch === "x64" ? "x64" : "arm64"}`,
    ].join("\n"),
    requiresReview: true, applied: false, executionAllowed: false,
  };
  const aurPreview = aurArtifact === null ? null : {
    artifactId: aurArtifact.id, filename: aurArtifact.filename, arch: aurArtifact.arch,
    version, sha256: aurArtifact.sha256, url: aurArtifact.url,
    content: [
      `pkgname=kkss`,
      `pkgver=${version.replace(/[^0-9A-Za-z._+]/g, "_")}`,
      `pkgrel=1`,
      `arch=('x86_64')`,
      `source=("${aurArtifact.url}")`,
      `sha256sums=('${aurArtifact.sha256}')`,
      `package() {`,
      `  install -Dm755 "${aurArtifact.filename}" "$pkgdir/usr/bin/kkss"`,
      `}`,
    ].join("\n"),
    requiresReview: true, applied: false, executionAllowed: false,
  };
  for (const issue of previewIssues) blockers.push(`Package previews: ${issue}`);

  // Signed apt + dnf repository decision.
  if (!isObject(opts.repository)) throw new Error("repository must be an object.");
  const repoRaw = opts.repository;
  if (!REPOSITORY_DECISIONS.includes(repoRaw.decision as RepositoryDecision)) throw new Error("repository.decision must be signed-published or deferred-needs-signing-key.");
  const signingKeyId = optionalString(repoRaw.signingKeyId, "repository.signingKeyId", 300);
  const apt = parseRepository(repoRaw.apt, "repository.apt");
  const dnf = parseRepository(repoRaw.dnf, "repository.dnf");
  const repositoryIssues: string[] = [];
  const repositoryDecision = repoRaw.decision as RepositoryDecision;
  if (repositoryDecision === "signed-published") {
    if (signingKeyId === null) repositoryIssues.push("signed-published repository decision requires a non-empty signingKeyId.");
    for (const [name, status] of [["apt", apt], ["dnf", dnf]] as const) {
      if (!status.signed) repositoryIssues.push(`${name} repository must be signed.`);
      if (!status.published) repositoryIssues.push(`${name} repository must be published.`);
      if (!status.verified) repositoryIssues.push(`${name} repository publication must be verified.`);
    }
  } else {
    if (signingKeyId !== null) repositoryIssues.push("deferred-needs-signing-key decision must not claim a signing key id.");
    repositoryIssues.push("Signed apt and dnf repository publication is deferred pending the signing-key decision; record the decision and key before enabling repository updates.");
    if (apt.signed || apt.published || apt.verified || dnf.signed || dnf.published || dnf.verified) {
      repositoryIssues.push("deferred-needs-signing-key decision is inconsistent with repository flags claiming signed/published/verified status.");
    }
  }
  for (const issue of repositoryIssues) blockers.push(`Repository: ${issue}`);

  // Flatpak probe-only consistency.
  if (!isObject(opts.flatpak)) throw new Error("flatpak must be an object.");
  const flatpakRaw = opts.flatpak;
  if (!FLATPAK_MODES.includes(flatpakRaw.mode as FlatpakMode)) throw new Error("flatpak.mode must be probe-only or published.");
  const flatpakMode = flatpakRaw.mode as FlatpakMode;
  const sandboxContractWritten = boolean(flatpakRaw.sandboxContractWritten, "flatpak.sandboxContractWritten");
  const flatpakIssues: string[] = [];
  if (flatpakMode === "published" && !sandboxContractWritten) {
    flatpakIssues.push("Flatpak cannot be marked published before its sandbox contract for node-pty and solver execution is written.");
  }
  if (flatpakMode === "probe-only" && sandboxContractWritten) {
    flatpakIssues.push("Flatpak is still marked probe-only even though its sandbox contract is recorded as written.");
  }
  for (const issue of flatpakIssues) blockers.push(`Flatpak: ${issue}`);

  for (const issue of releaseIssues) blockers.push(`Release metadata: ${issue}`);

  const desktopInstallerReport = { ...desktopInstaller, passed: installerIssues.length === 0, issues: installerIssues };
  const latestLinuxReport = {
    version: ymlVersion, expectedVersion: version, versionMatches: ymlVersion === version,
    files: ymlFiles, checks: linuxChecks,
    debCount: debArtifacts.length, rpmCount: rpmArtifacts.length,
    passed: linuxChecks.length > 0 && linuxChecks.every(check => check.passed === true) && ymlVersion === version,
    issues: releaseIssues.filter(issue => issue.includes("latest-linux.yml") || issue.includes("artifact \"") || issue.includes("deb") || issue.includes("rpm")),
  };
  const repository = {
    decision: repositoryDecision, signingKeyId, apt, dnf,
    passed: repositoryIssues.length === 0, issues: repositoryIssues,
  };
  const flatpak = {
    mode: flatpakMode, sandboxContractWritten, probeOnly: flatpakMode === "probe-only",
    passed: flatpakIssues.length === 0, issues: flatpakIssues,
  };
  const previews = {
    homebrewCask: caskPreview, winget: wingetPreview, aur: aurPreview,
    passed: previewIssues.length === 0, issues: previewIssues,
    requiresReview: true, applied: false, executionAllowed: false,
  };
  const release = {
    version, tag, expectedTag, tagMatches: tag === expectedTag,
    artifactsCount: artifacts.length,
    artifactKinds: { dmg: dmgArtifacts.length, nsisExe: nsisArtifacts.length, deb: debArtifacts.length, rpm: rpmArtifacts.length, appImage: appImageArtifacts.length },
    passed: releaseIssues.length === 0, issues: releaseIssues,
  };

  const summary = {
    version, artifacts: artifacts.length, linuxChecks: linuxChecks.length,
    linuxChecksPassed: linuxChecks.filter(check => check.passed === true).length,
    desktopInstallerPassed: desktopInstallerReport.passed,
    previewsGenerated: [caskPreview, wingetPreview, aurPreview].filter(preview => preview !== null).length,
    repositoryDecision, repositoryPassed: repository.passed,
    flatpakMode, flatpakPassed: flatpak.passed, blockersCount: blockers.length,
  };
  const status = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Update-channel plan for ${version} (tag ${tag}): ${artifacts.length} artifact(s), deb/rpm latest-linux.yml checks ${summary.linuxChecksPassed}/${summary.linuxChecks}, desktop installer verification passed=${desktopInstallerReport.passed}, manager previews generated ${summary.previewsGenerated}/3, repository decision ${repositoryDecision} (passed=${repository.passed}), Flatpak ${flatpakMode} (sandboxContractWritten=${sandboxContractWritten}, passed=${flatpak.passed}), blockers ${blockers.length}, status ${status}.`);
  findings.push(`Release artifacts: dmg=${dmgArtifacts.length}, NSIS exe=${nsisArtifacts.length}, deb=${debArtifacts.length}, rpm=${rpmArtifacts.length}, AppImage=${appImageArtifacts.length}; tag ${tag} expected ${expectedTag} (${release.tagMatches ? "matches" : "mismatch"}).`);
  for (const check of linuxChecks) {
    findings.push(`Linux ${check.kind} artifact "${check.filename}" (${check.arch}): latest-linux.yml entry ${check.ymlSha512 ? check.ymlSha512 : "missing"}, sha512 match=${check.sha512Matches}, passed=${check.passed}.${(check.issues as string[]).length > 0 ? ` Issues: ${(check.issues as string[]).join(" ")}` : ""}`);
  }
  findings.push(`Desktop installer update path: verifiesLatestLinuxYml=${desktopInstaller.verifiesLatestLinuxYml}, deletesUnverified=${desktopInstaller.deletesUnverified}, neverOpensUnverified=${desktopInstaller.neverOpensUnverified}, passed=${desktopInstallerReport.passed}.${installerIssues.length > 0 ? ` Issues: ${installerIssues.join(" ")}` : ""}`);
  for (const [label, preview] of [["Homebrew cask (macOS DMG)", caskPreview], ["winget manifest (Windows NSIS)", wingetPreview], ["AUR recipe (Linux AppImage)", aurPreview]] as const) {
    if (preview === null) findings.push(`${label}: no preview generated.`);
    else findings.push(`${label}: preview for artifact "${preview.filename}" (${preview.arch}), sha256 ${preview.sha256}, url ${preview.url}, requiresReview=true, applied=false, executionAllowed=false; content has ${preview.content.split("\n").length} line(s).`);
  }
  findings.push(`Signed repository decision: ${repository.decision}, signingKeyId=${signingKeyId ?? "none"}, apt ${JSON.stringify(apt)}, dnf ${JSON.stringify(dnf)}, passed=${repository.passed}.${repositoryIssues.length > 0 ? ` Issues: ${repositoryIssues.join(" ")}` : ""}`);
  findings.push(`Flatpak: mode ${flatpak.mode}, sandboxContractWritten=${sandboxContractWritten}, probeOnly=${flatpak.probeOnly}, passed=${flatpak.passed}.${flatpakIssues.length > 0 ? ` Issues: ${flatpakIssues.join(" ")}` : ""}`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only plan: no release download, package manager (Homebrew/winget/AUR/apt/dnf/flatpak), signing tool, repository publication, installer launch or network request ran; all metadata, checksums, installer flags, repository decision and Flatpak status are supplied records and generated manifests are review previews only (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, release, latestLinuxYml: latestLinuxReport, desktopInstaller: desktopInstallerReport,
    previews, repository, flatpak, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `release {version non-empty, tag non-empty (must equal "v"+version), artifacts 1..100 unique id/filename entries {id, platform macos|windows|linux, arch x64|arm64, filename, url, sha256 64-hex, sha512 128-hex}}. latestLinuxYml {version (must equal release.version), files 0..200 unique filename entries {filename, sha512 128-hex}}. At least one Linux .deb and one Linux .rpm artifact are required; every deb/rpm artifact must have a latest-linux.yml entry with identical filename and sha512. desktopInstaller {verifiesLatestLinuxYml, deletesUnverified, neverOpensUnverified} all must be true. Previews require at least one macOS .dmg, Windows .exe (NSIS) and Linux .AppImage artifact (x64 preferred when present); generated preview content is deterministic from version/sha256/url and each preview requiresReview=true, applied=false, executionAllowed=false. repository {decision signed-published|deferred-needs-signing-key, signingKeyId string|null, apt {signed,published,verified}, dnf {signed,published,verified}}: signed-published requires non-empty signingKeyId and signed+published+verified true for both apt and dnf; deferred-needs-signing-key must have signingKeyId null, all repository flags false and always adds a blocker recording the deferred signing-key decision. flatpak {mode probe-only|published, sandboxContractWritten boolean}: published is a blocker unless sandboxContractWritten=true; probe-only with sandboxContractWritten=true is also an issue. All artifact/latest-linux/tag mismatches, installer flag failures, missing preview artifacts, repository issues and Flatpak issues become blockers; status is verified only when blockers is empty else gaps. Nothing is downloaded, installed, signed, published or written.`,
    assumptions: [
      "Release metadata (version, tag, artifact ids/platform/arch/filename/url/SHA-256/SHA-512), latest-linux.yml version/files/verbatim sha512 strings, desktop installer verification flags, repository decision/key/flags and Flatpak mode/sandbox-contract status are explicit caller-supplied records; the tool downloads no release, reads no file, runs no package manager, signs nothing, publishes no repository and makes no network request.",
      "Artifact format classification is by platform plus filename suffix only (.dmg, .exe, .deb, .rpm, .AppImage case-insensitive); metadata fields such as electron-builder artifact names are trusted as supplied, and SHA-256/SHA-512 strings are validated for hexadecimal length and compared as text without hashing bytes.",
      "latest-linux.yml is represented by explicit file records {filename, sha512} rather than parsed YAML; its version must equal the release version and every supplied deb/rpm artifact's matching entry must carry the exact same sha512. Other artifact entries are kept and not otherwise interpreted.",
      "About's deb/rpm update path is audited only through the three declared verification flags; the actual system installer, dpkg/rpm presence detection, architecture matching, deletion and open behavior are not executed or inspected.",
      "Homebrew cask, winget manifest and AUR recipe previews are deterministic text snippets derived from the selected artifact (x64 preferred deterministically among matching artifacts); no package manager, formula linter, AUR PKGBUILD validator, Homebrew tap, winget submission or repository signing/publish tool runs, and validating a real package name/homepage/checksum against upstream services is out of scope.",
      "The signed apt+dnf repository path is a decision plan: signed-published requires a key id and all signed/published/verified flags, while deferred-needs-signing-key is explicitly reported as a blocker because the signing-key decision has not been made. No key generation, signing, repository indexing, upload, publication verification or distribution identity is performed.",
      "Flatpak stays a probe until its sandbox contract for node-pty and solver execution is written; probe-only is accepted only while sandboxContractWritten is false, and published requires the contract. No Flatpak build, manifest validation, sandbox probe or installation runs.",
    ],
    exclusions: [
      "No release download, network request, file read/write, SHA computation, package-manager command (brew, winget, makepkg, apt, dnf, flatpak), code signing, notarization, repository publication or installer execution occurs; everything is a read-only plan over supplied records.",
      "No YAML parser is invoked for latest-linux.yml, no electron-builder metadata generation runs and no artifacts are uploaded or published to GitHub Releases or any other host.",
      "No signing-key decision, cryptographic repository signature, detached signature, Release key, package index or distribution identity is created or verified.",
      "No system installer invocation, unverified deletion, dpkg/rpm presence detection, architecture compatibility check or distro package manager behavior is simulated beyond the declared flags and matching entries.",
      "No Flatpak image build, sandbox enforcement, node-pty/solver execution test, Flathub manifest validation or publication check is performed; the probe status is only recorded as metadata.",
    ],
  };
}

export function updateChannelsTool(): AppTool {
  return {
    name: "app__plan_update_channels",
    description:
      "Read-only update-channel planner over explicit release metadata. Validates deb/rpm latest-linux.yml sha512 matches and About's verification/deletion/never-open flags, previews Homebrew cask (macOS DMG), winget manifest (Windows NSIS) and AUR recipe (Linux AppImage) from checksums, records the signed apt+dnf repository decision (deferred signing key is a blocker) and checks Flatpak probe-only consistency. Never downloads, signs, publishes, generates files on disk or runs package managers/installers.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["release", "latestLinuxYml", "desktopInstaller", "repository", "flatpak"],
      properties: {
        release: {
          type: "object", additionalProperties: false, required: ["version", "tag", "artifacts"],
          properties: {
            version: { type: "string", minLength: 1 }, tag: { type: "string", minLength: 1 },
            artifacts: {
              type: "array", minItems: 1, maxItems: 100,
              items: {
                type: "object", additionalProperties: false, required: ["id", "platform", "arch", "filename", "url", "sha256", "sha512"],
                properties: {
                  id: { type: "string", minLength: 1 }, platform: { type: "string", enum: ["macos", "windows", "linux"] },
                  arch: { type: "string", enum: ["x64", "arm64"] }, filename: { type: "string", minLength: 1 },
                  url: { type: "string", minLength: 1 }, sha256: { type: "string", minLength: 1 }, sha512: { type: "string", minLength: 1 },
                },
              },
            },
          },
        },
        latestLinuxYml: {
          type: "object", additionalProperties: false, required: ["version", "files"],
          properties: {
            version: { type: "string", minLength: 1 },
            files: {
              type: "array", maxItems: 200,
              items: {
                type: "object", additionalProperties: false, required: ["filename", "sha512"],
                properties: { filename: { type: "string", minLength: 1 }, sha512: { type: "string", minLength: 1 } },
              },
            },
          },
        },
        desktopInstaller: {
          type: "object", additionalProperties: false, required: ["verifiesLatestLinuxYml", "deletesUnverified", "neverOpensUnverified"],
          properties: { verifiesLatestLinuxYml: { type: "boolean" }, deletesUnverified: { type: "boolean" }, neverOpensUnverified: { type: "boolean" } },
        },
        repository: {
          type: "object", additionalProperties: false, required: ["decision", "signingKeyId", "apt", "dnf"],
          properties: {
            decision: { type: "string", enum: ["signed-published", "deferred-needs-signing-key"] },
            signingKeyId: { type: ["string", "null"], minLength: 1 },
            apt: repoStatusSchema(), dnf: repoStatusSchema(),
          },
        },
        flatpak: {
          type: "object", additionalProperties: false, required: ["mode", "sandboxContractWritten"],
          properties: { mode: { type: "string", enum: ["probe-only", "published"] }, sandboxContractWritten: { type: "boolean" } },
        },
      },
    },
    invoke: async (args) => evaluateUpdateChannels(args as unknown as UpdateChannelsOptions),
  };
}

function repoStatusSchema(): Record<string, unknown> {
  return {
    type: "object", additionalProperties: false, required: ["signed", "published", "verified"],
    properties: { signed: { type: "boolean" }, published: { type: "boolean" }, verified: { type: "boolean" } },
  };
}
