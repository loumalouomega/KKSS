import { contextBridge, ipcRenderer } from "electron";
import "./appearance";

export type SplitterWhich = "terminal" | "sidebar";
export type SplitterMessage =
  | { which: SplitterWhich; kind: "drag"; dx: number; dy: number }
  | { which: SplitterWhich; kind: "step"; delta: number }
  | { which: SplitterWhich; kind: "end" };

const arg = process.argv.find((a) => a.startsWith("--kkss-splitter="));
const which: SplitterWhich = arg?.endsWith("sidebar") ? "sidebar" : "terminal";

contextBridge.exposeInMainWorld("splitterApi", {
  which,
  post: (message: SplitterMessage) => ipcRenderer.send("splitter:toHost", message),
});
