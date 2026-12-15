/**
 * The deb/rpm update path for installs electron-updater cannot install
 * (roadmap item 53a, pure).
 *
 * In-app updates install on Windows (NSIS) and AppImage only; a deb or rpm
 * install fell back to opening the releases page and hunting for the right
 * package by hand. The package for the running distribution is instead
 * picked from the release's own assets by the artifact name electron-builder
 * publishes (`${productName}-${version}-${os}-${arch}.${ext}`), downloaded,
 * and verified against the sha512 electron-builder recorded for that file
 * in `latest-linux.yml` — the same metadata the AppImage updater consumes —
 * before the system installer is handed it. Nothing is installed silently:
 * the downloaded package is opened for the user to confirm.
 */
import { createHash } from "node:crypto";

export type LinuxPackageKind = "deb" | "rpm";

export interface ReleaseAssetLike {
  name: string;
  browser_download_url: string;
  size?: number;
}

/** The asset name electron-builder publishes for a Linux package target. */
export function packageAssetName(productName: string, version: string, arch: string, kind: LinuxPackageKind): string {
  return `${productName}-${version}-linux-${arch}.${kind}`;
}

/** The release asset for this platform/arch/kind, or undefined when the
 *  release carries none (an older release, or a partial upload). */
export function selectPackageAsset(
  assets: readonly ReleaseAssetLike[] | undefined,
  productName: string,
  version: string,
  arch: string,
  kind: LinuxPackageKind,
): ReleaseAssetLike | undefined {
  const wanted = packageAssetName(productName, version, arch, kind);
  return assets?.find(a => a.name === wanted);
}

/** Which package kind this distribution takes, from the package managers it
 *  actually has (dpkg on Debian/Ubuntu, rpm on Fedora/RHEL). Debian family
 *  wins when both exist (a `rpm` beside dpkg is usually a stray binary). */
export function linuxPackageKind(hasDpkg: boolean, hasRpm: boolean): LinuxPackageKind | undefined {
  if (hasDpkg) return "deb";
  if (hasRpm) return "rpm";
  return undefined;
}

export interface LinuxUpdateFile { sha512: string; size?: number }

/** Parse the `files:` list of `latest-linux.yml` enough to verify a package:
 *  each `- url:` item's sha512 (base64) and size. Tolerant of ordering and
 *  of the scalar header fields around the list; unknown lines are skipped. */
export function parseLinuxUpdateYml(text: string): Map<string, LinuxUpdateFile> {
  const out = new Map<string, LinuxUpdateFile>();
  let current: string | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const item = /^\s*-\s*url:\s*"?([^"\s]+)"?\s*$/.exec(raw);
    if (item) {
      current = item[1];
      if (!out.has(current)) out.set(current, { sha512: "" });
      continue;
    }
    if (!current) continue;
    // Item fields are indented under their `- url:` line; the file-level
    // `sha512:`/`path:` scalars after the list sit at column 0 and must not
    // overwrite the last item's checksum.
    if (!/^\s+\S/.test(raw)) { current = undefined; continue; }
    const sha = /^\s*sha512:\s*"?([^"\s]+)"?\s*$/.exec(raw);
    if (sha) { out.get(current)!.sha512 = sha[1]; continue; }
    const size = /^\s*size:\s*(\d+)\s*$/.exec(raw);
    if (size) out.get(current)!.size = Number(size[1]);
  }
  for (const [name, file] of out) if (!file.sha512) out.delete(name);
  return out;
}

/** Base64 SHA-512 of `bytes`, the form `latest-linux.yml` records. */
export function sha512Base64(bytes: Uint8Array): string {
  return createHash("sha512").update(bytes).digest("base64");
}
