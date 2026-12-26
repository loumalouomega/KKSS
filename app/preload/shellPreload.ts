/** Preload for the shell toolbar renderer. */
import { contextBridge, ipcRenderer } from "electron";
import "./appearance";
import { installFinder } from "./commandFinder";
import "./fileDrop";

contextBridge.exposeInMainWorld("shellApi", {
  post: (message: unknown) => ipcRenderer.send("shell:toHost", message),
  onMessage: (handler: (message: unknown) => void) => {
    ipcRenderer.on("shell:toWebview", (_event, message) => handler(message));
  },
});

installFinder("KKSS");
window.addEventListener("DOMContentLoaded", () => {
  document.getElementById("find-command")?.addEventListener("click", () => ipcRenderer.send("finder:open"));
});
