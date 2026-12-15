import { t } from "../../shared/i18n";
/** Channel-aware, explicitly requested updates; each check owns its updater. */
import { app, net, shell } from "electron";
import { AppImageUpdater, MacUpdater, NsisUpdater, type AppUpdater } from "electron-updater";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { AboutToWebview } from "../ipc";
import { RELEASES_URL } from "../urls";
import { stateStore } from "./stateStore";
import { evaluateReleaseTag, selectRelease, type Release, type UpdateChannel } from "./updateCheck";
import { linuxPackageKind, parseLinuxUpdateYml, selectPackageAsset, type LinuxPackageKind, type ReleaseAssetLike } from "./updatePackage";

/** electron-builder.yml's productName — the prefix its artifactName template
 *  publishes package assets with (`KKSS-<version>-linux-<arch>.<ext>`). */
const PRODUCT_NAME = "KKSS";

type StatusSink = (status: AboutToWebview) => void;
let sink: StatusSink | null = null;
let generation = 0;
let active: { updater: AppUpdater; version: string; generation: number; downloading: boolean; downloaded: boolean; cancel: () => void } | undefined;
/** The deb/rpm package offered when electron-updater cannot install
 *  (roadmap item 53a): set by a check that found a matching release asset. */
let offeredPackage: { asset: ReleaseAssetLike; version: string; tag: string; kind: LinuxPackageKind } | undefined;
let packageDownloading = false;
export function attachUpdateSink(s: StatusSink | null): void { sink = s; }

let updateReadyHandler: ((version: string) => void) | undefined;
/** Fired once an update has downloaded and is ready to install. */
export function attachUpdateReadyHandler(fn: ((version: string) => void) | undefined): void {
  updateReadyHandler = fn;
}
export function updateChannel(): UpdateChannel {
  return stateStore.get("updateChannel") === "prerelease" ? "prerelease" : "stable";
}
function invalidate(): number {
  generation++;
  offeredPackage = undefined;
  if (active) {
    active.cancel();
    active.updater.autoInstallOnAppQuit = false;
    active.updater.removeAllListeners();
    active = undefined;
  }
  return generation;
}
export async function setUpdateChannel(channel: UpdateChannel): Promise<void> {
  invalidate();
  sink?.({ type: "status", state: "checking" });
  await stateStore.update("updateChannel", channel);
  await checkForUpdate();
}
export function canAutoUpdate(): boolean {
  if (!app.isPackaged) return false;
  if (process.platform === "win32") return true;
  if (process.platform === "linux") return Boolean(process.env.APPIMAGE);
  if (process.platform === "darwin") {
    try {
      const marker = JSON.parse(readFileSync(path.join(app.getAppPath(), "package.json"), "utf8")).kkssSignedRelease;
      return marker === true || marker === "1" || marker === "true";
    } catch { return false; }
  }
  return false;
}

export async function checkForUpdate(): Promise<void> {
  if (active?.downloading || active?.downloaded) return;
  const epoch = invalidate();
  const channel = updateChannel();
  sink?.({ type: "status", state: "checking" });
  let offered: string | undefined;
  try {
    const releases: Release[] = [];
    // Follow pagination so prerelease-heavy histories do not hide stable releases.
    for (let page = 1; ; page++) {
      const res = await net.fetch(`https://api.github.com/repos/loumalouomega/KKSS/releases?per_page=100&page=${page}`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "KKSS" },
        signal: AbortSignal.timeout(10_000),
      });
      if (epoch !== generation) return;
      if (!res.ok) throw new Error(`GitHub API responded ${res.status}`);
      const rows = await res.json() as Release[];
      if (!Array.isArray(rows)) throw new Error("Invalid release response");
      releases.push(...rows);
      if (!res.headers.get("link")?.includes('rel="next"')) break;
    }
    const release = selectRelease(releases, app.getVersion(), channel);
    if (epoch !== generation) return;
    if (!release) { sink?.({ type: "status", state: "upToDate" }); return; }
    const result = evaluateReleaseTag(release.tag_name, app.getVersion());
    if (result.state !== "available") return;
    offered = result.latestVersion;
    if (!canAutoUpdate()) {
      // deb/rpm installs cannot be installed by electron-updater, but the
      // release's package for this distribution can be downloaded from About
      // and verified against latest-linux.yml (roadmap item 53a).
      const kind = process.platform === "linux"
        ? linuxPackageKind(existsSync("/usr/bin/dpkg"), existsSync("/usr/bin/rpm"))
        : undefined;
      const asset = kind ? selectPackageAsset(release.assets, PRODUCT_NAME, offered, process.arch, kind) : undefined;
      if (kind && asset) offeredPackage = { asset, version: offered, tag: release.tag_name, kind };
      sink?.({ type: "status", state: "available", latestVersion: offered, canAutoUpdate: false, ...(asset ? { canDownloadPackage: true } : {}) });
      return;
    }
    const updater = process.platform === "win32" ? new NsisUpdater() :
      process.platform === "darwin" ? new MacUpdater() : new AppImageUpdater();
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowPrerelease = channel === "prerelease";
    updater.allowDowngrade = false;
    // Pin the feed to the selected immutable release, including its channel.
    updater.setFeedURL({ provider: "generic", url: `${RELEASES_URL}/download/${encodeURIComponent(release.tag_name)}/` });
    updater.on("error", () => {}); // async calls below own user-facing errors
    const selected = await updater.checkForUpdates();
    if (epoch !== generation) return;
    if (!selected || selected.updateInfo.version !== offered) throw new Error("Release metadata does not match the offered version");
    active = { updater, version: offered, generation: epoch, downloading: false, downloaded: false, cancel: () => {} };
    updater.on("download-progress", progress => {
      if (epoch === generation) sink?.({ type: "status", state: "downloading", latestVersion: offered, percent: Math.round(progress.percent) });
    });
    sink?.({ type: "status", state: "available", latestVersion: selected.updateInfo.version, canAutoUpdate: true });
  } catch (error) {
    if (epoch !== generation) return;
    sink?.(offered ? { type: "status", state: "available", latestVersion: offered, canAutoUpdate: false, message: t("Automatic update unavailable ({0})", {0: String(error)}) }
      : { type: "status", state: "error", message: t("Couldn't check for updates — are you offline?") });
  }
}

/** Download the offered deb/rpm package, verify its sha512 against the
 *  release's `latest-linux.yml`, and open it with the system installer for
 *  the user to confirm (roadmap item 53a). An unverified or mismatched
 *  package is deleted, never handed over. */
async function downloadPackage(): Promise<void> {
  const offer = offeredPackage!;
  const epoch = generation;
  packageDownloading = true;
  const dest = path.join(app.getPath("downloads"), offer.asset.name);
  const tmp = `${dest}.download`;
  sink?.({ type: "status", state: "downloading", latestVersion: offer.version, percent: 0 });
  try {
    const res = await net.fetch(offer.asset.browser_download_url, { headers: { "User-Agent": "KKSS" } });
    if (epoch !== generation) return;
    if (!res.ok || !res.body) throw new Error(`GitHub responded ${res.status}`);
    const total = Number(res.headers.get("content-length") ?? offer.asset.size ?? 0);
    const hash = createHash("sha512");
    let received = 0;
    const out = createWriteStream(tmp);
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (epoch !== generation) { out.destroy(); return; }
        hash.update(value);
        received += value.byteLength;
        out.write(value);
        if (total > 0 && epoch === generation) {
          sink?.({ type: "status", state: "downloading", latestVersion: offer.version, percent: Math.min(99, Math.round((received / total) * 100)) });
        }
      }
      await new Promise<void>((resolve, reject) => { out.once("error", reject); out.end(() => resolve()); });
    } catch (error) {
      out.destroy();
      throw error;
    }
    if (epoch !== generation) return;
    const yml = await net.fetch(`${RELEASES_URL}/download/${encodeURIComponent(offer.tag)}/latest-linux.yml`, {
      headers: { "User-Agent": "KKSS" }, signal: AbortSignal.timeout(15000),
    });
    if (epoch !== generation) return;
    if (!yml.ok) throw new Error(`Release metadata responded ${yml.status}`);
    const expected = parseLinuxUpdateYml(await yml.text()).get(offer.asset.name);
    if (!expected) throw new Error("the release metadata carries no checksum for this package; refusing an unverified download");
    if (hash.digest("base64") !== expected.sha512) throw new Error("checksum mismatch — the downloaded package was deleted");
    await fs.rename(tmp, dest);
    if (epoch !== generation) return;
    sink?.({ type: "status", state: "downloaded", latestVersion: offer.version, packageFile: dest });
    void shell.openPath(dest).catch(() => undefined);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    if (epoch === generation) {
      sink?.({ type: "status", state: "available", latestVersion: offer.version, canAutoUpdate: false, canDownloadPackage: true, message: t("Package download failed ({0})", { 0: String(error) }) });
    }
  } finally {
    packageDownloading = false;
  }
}

export async function downloadUpdate(): Promise<void> {
  if (!active && offeredPackage && !packageDownloading) { await downloadPackage(); return; }
  const request = active;
  if (!request || request.downloading || request.downloaded) return;
  request.downloading = true;
  sink?.({ type: "status", state: "downloading", latestVersion: request.version, percent: 0 });
  try {
    await request.updater.downloadUpdate();
    if (request.generation !== generation) return;
    request.downloaded = true;
    sink?.({ type: "status", state: "downloaded", latestVersion: request.version });
    try { updateReadyHandler?.(request.version); } catch { /* a notice must never fail the download path */ }
  } catch (error) {
    if (request.generation !== generation) return;
    active = undefined;
    sink?.({ type: "status", state: "available", latestVersion: request.version, canAutoUpdate: false, message: t("Automatic update failed ({0})", {0: String(error)}) });
  } finally { request.downloading = false; }
}
export function installUpdate(): void {
  if (active?.downloaded && active.generation === generation) active.updater.quitAndInstall();
}
