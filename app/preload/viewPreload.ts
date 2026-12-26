/**
 * Preload for the two webview pages (cad / mesh). Exposes the tiny bridge the
 * acquireVsCodeApi shim (app/renderer/view/shim.ts) builds on:
 *   __kkss.post(msg)      → ipc `${mode}:toHost`   (webview → host)
 *   __kkss.initialState   → sync snapshot { mode, theme }
 * and forwards ipc `${mode}:toWebview` → window.postMessage, which delivers
 * the standard "message" event both extension bundles already listen for.
 */
import { contextBridge, ipcRenderer } from "electron";
import "./appearance";
import { ribbonTargets } from "./ribbonFinder";
import { installFinder } from "./commandFinder";
import "./fileDrop";
import { parseSpaceMouseReport, ZERO_TRIPLETS, type SpaceMouseTriplets } from "../../cad/src/spaceMouseReports";

const arg = process.argv.find((a) => a.startsWith("--kkss-channel="));
const mode = arg ? arg.split("=")[1] : "cad";

const initialState = ipcRenderer.sendSync(`${mode}:initialState`);

contextBridge.exposeInMainWorld("__kkss", {
  post: (message: unknown) => ipcRenderer.send(`${mode}:toHost`, message),
  initialState,
});

ipcRenderer.on(`${mode}:toWebview`, (_event, message: unknown) => {
  window.postMessage(message, "*");
});

// WebGL context-loss probe for the mesh viewer (roadmap item 34): the mesh
// bundle has no contextLost report upstream (cad's viewer posts its own,
// handled in cadHost), so the preload watches for the event itself and
// reports it on the mode channel; MeshHost turns it into the same
// Restore-view offer the CAD path uses. Capture phase: the event targets
// the canvas and bubbles, but catching it at the window is robust to which
// canvas/context the viewer created.
if (mode === "mesh") {
  window.addEventListener("webglcontextlost", () => {
    ipcRenderer.send("mesh:toHost", { type: "kkss-contextlost" });
  }, true);
}

// 3D mouse over WebHID (roadmap item 30): the preload owns the device; main
// asks per cad tab and forwards parsed motion to that tab's host, which posts
// cad's own `spacemouse` message to the viewer. Report parsing is cad's pure
// spaceMouseReports module — signs/magnitudes stay exactly as upstream
// defines them, verified there against hardware and here not at all.
if (mode === "cad") {
  interface HidDevice {
    productName?: string;
    open(): Promise<void>;
    close(): Promise<void>;
    addEventListener(type: "inputreport", listener: (e: { data: DataView }) => void): void;
    removeEventListener(type: "inputreport", listener: (e: { data: DataView }) => void): void;
  }
  const hid = (): { requestDevice(opts: { filters: { vendorId: number }[] }): Promise<HidDevice[]> } =>
    (navigator as unknown as { hid: { requestDevice(opts: { filters: { vendorId: number }[] }): Promise<HidDevice[]> } }).hid;
  let device: HidDevice | undefined;
  let triplets: SpaceMouseTriplets = { t: [...ZERO_TRIPLETS.t] as [number, number, number], r: [...ZERO_TRIPLETS.r] as [number, number, number] };
  const onReport = (e: { data: DataView }): void => {
    const parsed = parseSpaceMouseReport(new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength), triplets);
    triplets = parsed;
    ipcRenderer.send("cad:spacemouseMotion", {
      motion: { tx: parsed.t[0], ty: parsed.t[1], tz: parsed.t[2], rx: parsed.r[0], ry: parsed.r[1], rz: parsed.r[2] },
      ...(parsed.buttons !== undefined ? { buttons: parsed.buttons } : {}),
    });
  };
  ipcRenderer.on("cad:spacemouseConnect", async () => {
    try {
      const devices = await hid().requestDevice({ filters: [{ vendorId: 0x256f }] });
      const dev = devices[0];
      if (!dev) throw new Error("No 3D mouse was selected.");
      await dev.open();
      device = dev;
      dev.addEventListener("inputreport", onReport);
      ipcRenderer.send("cad:spacemouseState", { connected: true, name: dev.productName ?? "" });
    } catch (err) {
      ipcRenderer.send("cad:spacemouseState", { connected: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
  ipcRenderer.on("cad:spacemouseDisconnect", () => {
    const dev = device;
    device = undefined;
    if (dev) {
      dev.removeEventListener("inputreport", onReport);
      void dev.close().catch(() => undefined);
    }
    ipcRenderer.send("cad:spacemouseState", { connected: false });
  });
}

installFinder(mode.toUpperCase(), () => ribbonTargets(mode));
