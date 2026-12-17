/**
 * The Project panel's main-process half is a lazy
 * right-hand view over the explicit project folder, showing the same
 * filtered tree `app__project_tree` returns. ProjectActions handles the
 * separate Hub, Git and Team requests. Open goes through the app's normal open path (so
 * mode routing, the dirty-tab guard and recents all apply as for any open);
 * reveal goes to the file manager. The tree is rebuilt on demand (panel
 * ready, Refresh, project-folder change) rather than on every workflow
 * push: a directory walk per queue tick would be waste for a list that
 * changes when the user adds files, not when a solve does.
 */
import { ipcMain, type WebContents, type IpcMainEvent } from "electron";
import type { ProjectPanelState } from "../ipc";
import { parseProjectMessage } from "./projectPanelCore";
import type { ProjectActions } from "./projectActions";

export interface ProjectPanelDeps {
  actions: ProjectActions;
  /** Hides the panel (its Close button / Esc). */
  hide: () => void;
  /** Loads the current tree state (the workflow service's project walk). */
  load: () => Promise<ProjectPanelState>;
  /** Opens one project-relative document through the normal open path. */
  open: (path: string) => Promise<void>;
  /** Reveals one project-relative path in the file manager. */
  reveal: (path: string) => void;
  /** Attaches one project-relative document to the active study (mesh via
   *  `app__study_attach_mesh`, geometry via `app__study_relink_source`). */
  attach: (path: string) => Promise<void>;
  /** Renames a document and its sidecars (the pure plan in projectPanelCore
   *  decides the set; study references are repointed to the new path). */
  rename: (path: string, name: string) => Promise<void>;
  /** Sends a document and its sidecars to the trash (recoverable). */
  trash: (path: string) => Promise<void>;
  /** Imports an external material preset file into the project library. */
  importMaterial?: () => Promise<void>;
  /** Exports one project-library preset file to a chosen destination. */
  exportMaterial?: (path: string) => Promise<void>;
  /** Reports a failed action to the user. */
  fail: (message: string) => void;
}

export class ProjectPanelService {
  private target?: WebContents;
  private state: ProjectPanelState = { type: "state", hasProject: false, entries: [] };
  private disposed = false;
  private refreshing: Promise<void> | undefined;
  private refreshAgain = false;
  private onIpc = (event: IpcMainEvent, raw: unknown): void => {
    if (this.disposed || !this.target || event.sender !== this.target) return;
    const msg = parseProjectMessage(raw);
    if (!msg) return;
    if (msg.type === "projectReady" || msg.type === "refresh") void this.refresh();
    else if (msg.type === "hide") this.deps.hide();
    else if (msg.type === "open") void this.run(() => this.deps.open(msg.path));
    else if (msg.type === "reveal") this.deps.reveal(msg.path);
    else if (msg.type === "attach") void this.run(() => this.deps.attach(msg.path));
    else if (msg.type === "rename") void this.run(() => this.deps.rename(msg.path, msg.name));
    else if (msg.type === "delete") void this.run(() => this.deps.trash(msg.path));
    else if (msg.type === "materialImport") void this.run(async () => { if (this.deps.importMaterial) await this.deps.importMaterial(); });
    else if (msg.type === "materialExport") void this.run(async () => { if (this.deps.exportMaterial) await this.deps.exportMaterial(msg.path); });
  };
  constructor(private readonly deps: ProjectPanelDeps) {
    ipcMain.on("project:toHost", this.onIpc);
    ipcMain.handle("project:action", async (event, root, request) => {
      if (this.disposed || !this.target || event.sender !== this.target || event.senderFrame !== this.target.mainFrame)
        throw new Error("Invalid Project sender.");
      const result = await deps.actions.run(root, request);
      if (result.installed) void this.refresh();
      return result;
    });
  }
  attach(target: WebContents): void { this.target = target; }
  /** Rebuild and publish the tree; concurrent calls coalesce to one walk
   *  plus at most one follow-up. */
  refresh(): Promise<void> {
    if (this.refreshing) { this.refreshAgain = true; return this.refreshing; }
    this.refreshing = (async () => {
      try {
        this.state = await this.deps.load();
      } catch (error) {
        this.state = { type: "state", hasProject: false, entries: [] };
        this.deps.fail(error instanceof Error ? error.message : String(error));
      }
      this.publish();
      this.refreshing = undefined;
      if (this.refreshAgain) { this.refreshAgain = false; return this.refresh(); }
    })();
    return this.refreshing;
  }
  publish(): void {
    if (this.disposed || !this.target || this.target.isDestroyed()) return;
    this.target.send("project:toWebview", this.state);
  }
  private async run(action: () => Promise<void>): Promise<void> {
    try { await action(); } catch (error) { this.deps.fail(error instanceof Error ? error.message : String(error)); }
  }
  dispose(): void { this.disposed = true; ipcMain.removeHandler("project:action"); ipcMain.removeListener("project:toHost", this.onIpc); }
}
