/** Preload for the Keyboard Shortcuts window. */
import { contextBridge, ipcRenderer } from "electron";
import "./appearance";

contextBridge.exposeInMainWorld("shortcutsApi", {
  post: (message: unknown) => ipcRenderer.send("shortcuts:toHost", message),
  onInit: (handler: (init: unknown) => void) => {
    ipcRenderer.on("shortcuts:init", (_event, init) => handler(init));
  },
});
