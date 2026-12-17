import "./appearance";
import { contextBridge, ipcRenderer } from "electron";
import type { StudioRequest, StudioEvent } from "../shared/studio";
contextBridge.exposeInMainWorld("studio", {
  request: (q: StudioRequest) => ipcRenderer.invoke("studio:request", q),
  listen: (handler: (e: StudioEvent) => void) => ipcRenderer.on("studio:event", (_, e) => handler(e)),
});
