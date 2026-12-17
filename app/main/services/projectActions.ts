import type { ChatService } from "./chat/chatService";
import { listAssets, installAsset, publishAsset } from "./sharedAssets";
import { projectGit, type GitAction } from "./projectGit";
import { packages, installMesh } from "./projectHub";
import { readRoom, sendMessage, type TeamMessage } from "./teamRoom";
import { realpath } from "node:fs/promises";
import { relative, isAbsolute, sep } from "node:path";

export type ProjectAction =
  | { kind: "session" | "chat" | "terminal" }
  | { kind: "hub" }
  | { kind: "publish"; version: string }
  | { kind: "download"; file: string }
  | { kind: "install"; id: string; divisions: number }
  | { kind: "git"; action: GitAction; value?: string }
  | { kind: "join" | "leave" | "read" }
  | { kind: "send"; author: string; body: string };

export interface ProjectResult {
  memory?: import("./outputCore").MemorySample;
  cpu?: number;
  session?: ReturnType<ChatService["sessionSummary"]>;
  assets?: Awaited<ReturnType<typeof listAssets>>;
  packages?: typeof packages;
  installed?: string;
  git?: Awaited<ReturnType<typeof projectGit>>;
  room?: string;
  messages?: TeamMessage[];
}

export class ProjectActions {
  private folder?: string;
  private active?: string;
  constructor(private root: () => string | undefined, private pick: () => Promise<string | undefined>,
    private chooseAsset?: (folder: string) => Promise<string | undefined>,
    private shell?: (kind: "session" | "chat" | "terminal") => ProjectResult) {}

  reset() { this.folder = this.active = undefined; }

  async run(root: string, request: ProjectAction): Promise<ProjectResult> {
    if (!root || root !== this.root()) throw new Error("Project changed. Refresh first.");
    if (this.active !== root) { this.reset(); this.active = root; }
    switch (request.kind) {
      case "session": case "chat": case "terminal": return this.shell?.(request.kind) ?? {};
      case "hub": return { packages, room: this.folder, assets: this.folder ? await listAssets(this.folder) : [] };
      case "publish": {
        const room = this.folder;
        if (!room || !this.chooseAsset || typeof request.version !== "string") throw new Error("Join a team room first.");
        const picked = await this.chooseAsset(room);
        if (!picked) return {};
        if (root !== this.root() || room !== this.folder) throw new Error("Project or room changed.");
        await publishAsset(room, picked, request.version);
        return { assets: await listAssets(room), room };
      }
      case "download":
        if (!this.folder) throw new Error("Join a team room first.");
        return { installed: await installAsset(root, this.folder, request.file) };
      case "install": return { installed: (await installMesh(root, request.id, request.divisions)).file };
      case "git":
        if (!["status", "init", "stage", "unstage", "commit", "branch", "diff"].includes(request.action) ||
          (request.value !== undefined && typeof request.value !== "string")) throw new Error("Invalid Git request.");
        return { git: await projectGit(root, request.action, request.value) };
      case "join": {
        const picked = await this.pick();
        if (picked) {
          const folder = await realpath(picked);
          const rel = relative(await realpath(root), folder);
          if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep))
            throw new Error("Choose a shared chat folder outside the project.");
          if (root !== this.root() || root !== this.active) throw new Error("Project changed.");
          this.folder = folder;
        }
        break;
      }
      case "leave": this.folder = undefined; return {};
      case "send":
        if (!this.folder) throw new Error("Choose a shared chat folder first.");
        await sendMessage(this.folder, request.author, request.body);
        return {};
      case "read": break;
      default: throw new Error("Unknown project action.");
    }
    const room = this.folder;
    return room ? { room, messages: await readRoom(room) } : {};
  }
}
