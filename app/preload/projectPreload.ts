import { contextBridge, ipcRenderer } from "electron";
import "./appearance";
import type { ProjectPanelState, ProjectToHost } from "../main/ipc";
contextBridge.exposeInMainWorld("projectApi", {
  post: (message: ProjectToHost) => ipcRenderer.send("project:toHost", message),
  onMessage: (handler: (message: ProjectPanelState) => void) => {
    ipcRenderer.on("project:toWebview", (_event, message) => handler(message));
  },
});
