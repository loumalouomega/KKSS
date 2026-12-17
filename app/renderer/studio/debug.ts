import type { Profile } from "../../shared/studio";
import { btn, call, el, log, report, status } from "./ui";

// DAP launch is two-phase. Both debugpy and lldb-dap can defer the
// launch response until the client has sent configurationDone.
type Frame = { id: number; name: string; source?: { path?: string }; line: number };
type Variable = { name: string; value: string; variablesReference: number };
type Body = {
  stackFrames?: Frame[];
  scopes?: Variable[];
  variables?: Variable[];
  output?: string;
  threadId?: number;
  reason?: string;
  breakpoints?: { verified: boolean; line: number }[];
};
type Message = { type: string; event?: string; body?: Body; request_seq: number; success: boolean; message?: string };
export class DebugSession {
  private seq = 0;
  private thread = 1;
  private pending = new Map<number, (body: Body) => void>();
  private variables = el("div");
  private stack = el("div");
  private root = "";
  private active = false;
  private breaks = new Map<string, Set<number>>();
  constructor(private navigate: (path: string, line: number) => Promise<void>) {}
  toggle(path: string, line: number) {
    const lines = this.breaks.get(path) ?? new Set();
    if (lines.has(line)) lines.delete(line);
    else lines.add(line);
    this.breaks.set(path, lines);
    if (this.active) this.sync(path);
    return lines.has(line);
  }
  private send(command: string, args: unknown = {}, then?: (body: Body) => void) {
    const seq = ++this.seq;
    if (then) this.pending.set(seq, then);
    void call("dap", this.root, "", JSON.stringify({ seq, type: "request", command, arguments: args })).catch(report);
  }
  private sync(path: string) {
    const lines = [...this.breaks.get(path)!];
    this.send("setBreakpoints", { source: { path }, breakpoints: lines.map((line) => ({ line })) }, (body) => {
      for (const b of body.breakpoints ?? []) if (!b.verified) log("Pending breakpoint " + path + ":" + b.line + "\n");
    });
  }
  async start(root: string, file: string, python: boolean, profile: Profile) {
    if (this.active) throw Error("Stop the current debug session first");
    const args = await call<object>("debug", root, file, python ? "python" : "cpp", { profile });
    this.root = root;
    this.active = true;
    this.stack.replaceChildren();
    this.variables.replaceChildren();
    this.send(
      "initialize",
      {
        clientID: "kkss",
        adapterID: python ? "debugpy" : "lldb",
        linesStartAt1: true,
        columnsStartAt1: true,
        pathFormat: "path",
        supportsRunInTerminalRequest: false,
      },
      () => this.send("launch", { name: "KKSS", type: python ? "debugpy" : "lldb", request: "launch", ...args }),
    );
  }
  private expand(parent: HTMLElement, ref: number) {
    this.send("variables", { variablesReference: ref, start: 0, count: 200 }, (body) => {
      parent.replaceChildren();
      for (const v of (body.variables ?? []).slice(0, 200)) {
        const nested = el("div");
        parent.append(
          btn(
            v.name + " = " + v.value,
            () => {
              if (v.variablesReference) this.expand(nested, v.variablesReference);
            },
            "",
            true,
          ),
          nested,
        );
      }
    });
  }
  private showFrame(frame: Frame) {
    if (frame.source?.path) void this.navigate(frame.source.path, frame.line).catch(report);
    this.send("scopes", { frameId: frame.id }, (body) => {
      this.variables.replaceChildren();
      for (const [i, s] of (body.scopes ?? []).entries()) {
        const group = el("details"),
          content = el("div");
        group.append(el("summary", s.name), content);
        group.ontoggle = () => {
          if (group.open) this.expand(content, s.variablesReference);
        };
        this.variables.append(group);
        group.open = i === 0;
      }
    });
  }
  receive(raw: string) {
    if (raw === "closed") {
      this.stack.replaceChildren();
      this.variables.replaceChildren();
      this.active = false;
      this.pending.clear();
      status("Debugger stopped");
      return;
    }
    const m = JSON.parse(raw) as Message;
    const body = m.body ?? {};
    if (m.type === "response") {
      const cb = this.pending.get(m.request_seq);
      this.pending.delete(m.request_seq);
      if (!m.success) {
        log((m.message ?? "Debug request failed") + "\n");
        if ((m as { command?: string }).command === "launch") this.stop();
      } else cb?.(body);
    } else if (m.event === "initialized") {
      for (const path of this.breaks.keys())
        if (path.startsWith(this.root + "/") || path.startsWith(this.root + "\\")) this.sync(path);
      this.send("configurationDone");
    } else if (m.event === "output" && (body as { category?: string }).category !== "telemetry") log(body.output ?? "");
    else if (m.event === "stopped") {
      this.thread = body.threadId ?? this.thread;
      this.send("stackTrace", { threadId: this.thread, levels: 50 }, (b) => {
        this.stack.replaceChildren();
        for (const f of b.stackFrames ?? [])
          this.stack.append(btn(f.name + " · " + f.line, () => this.showFrame(f), "", true));
        if (b.stackFrames?.length) this.showFrame(b.stackFrames[0]);
      });
    } else if (m.event === "terminated") this.stop();
  }
  stop() {
    if (!this.active) return;
    this.send("disconnect", { terminateDebuggee: true }, () => void call("dap", this.root, "", "stop").catch(() => {}));
  }
  panel(parent: HTMLElement) {
    const commands = {
      Continue: "continue",
      Pause: "pause",
      "Step over": "next",
      "Step into": "stepIn",
      "Step out": "stepOut",
    };
    for (const [name, command] of Object.entries(commands))
      parent.append(btn(name, () => this.send(command, { threadId: this.thread })));
    parent.append(
      btn("Stop debugging", () => this.stop()),
      this.stack,
      this.variables,
    );
  }
}
