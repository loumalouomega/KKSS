/** Preload for the text-editor renderer. */
import { contextBridge, ipcRenderer } from "electron";
import "./appearance";
import { installFinder } from "./commandFinder";

contextBridge.exposeInMainWorld("editorApi", {
  studio: () => ipcRenderer.send("studio:open"),
  post: (message: unknown) => ipcRenderer.send("editor:toHost", message),
  onMessage: (handler: (message: unknown) => void) => {
    ipcRenderer.on("editor:toWebview", (_event, message) => handler(message));
  },
});

installFinder("KKSS");
