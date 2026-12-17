import { contextBridge, ipcRenderer } from "electron";
import "./appearance";
import type { ProjectPanelState, ProjectToHost } from "../main/ipc";
contextBridge.exposeInMainWorld("projectApi", {
  onVisible: (handler: (visible: boolean) => void) => {
    ipcRenderer.on("project:visible", (_, visible) => handler(visible));
  },
  onCollapse: (handler: () => void) => { ipcRenderer.on("project:collapse", () => handler()); },
  gallery: (expanded: boolean) => ipcRenderer.send("project:gallery", expanded),
  action: (root: string, request: unknown) => ipcRenderer.invoke("project:action", root, request),
  post: (message: ProjectToHost) => ipcRenderer.send("project:toHost", message),
  onMessage: (handler: (message: ProjectPanelState) => void) => {
    ipcRenderer.on("project:toWebview", (_event, message) => handler(message));
  },
});
