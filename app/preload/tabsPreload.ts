/** Preload for the tab-strip overlay renderer. */
import { contextBridge, ipcRenderer } from "electron";
import "./appearance";

contextBridge.exposeInMainWorld("tabsApi", {
  post: (message: unknown) => ipcRenderer.send("tabs:toHost", message),
  onMessage: (handler: (message: unknown) => void) => {
    ipcRenderer.on("tabs:toWebview", (_event, message) => handler(message));
  },
});
