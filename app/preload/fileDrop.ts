/** Route OS file drops through the same main-process replacement guard as Open. */
import { ipcRenderer, webUtils } from "electron";
window.addEventListener("dragover", event => {
  if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
}, true);
window.addEventListener("drop", event => {
  const files = event.dataTransfer?.files;
  if (!files?.length) return;
  event.preventDefault(); event.stopImmediatePropagation();
  // Every dropped file, in drop order: the first replaces the focused tab
  // through the guarded open path in main, the rest open in their own new
  // tabs (roadmap item 14) — forwarding only files[0] silently lost the rest.
  const paths = [...files].map((f) => webUtils.getPathForFile(f)).filter((p) => p);
  if (paths.length) ipcRenderer.send("app:dropFile", paths);
}, true);
