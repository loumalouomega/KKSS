import "../localization";
import { t, currentLocale } from "../../shared/i18n";
/**
 * Chat sidebar renderer: message list with streaming assistant text,
 * expandable tool-call chips, MCP server status dots, and the composer.
 * Model output is rendered with a tiny markdown-lite formatter built purely
 * from createElement/textContent — no innerHTML of untrusted text, so the
 * page keeps the strict CSP.
 */
import type {
  ChatAttachmentInput,
  ChatAttachmentKind,
  ChatAttachmentRefusal,
  ChatAttachmentRef,
  ChatComposerState,
  ChatConversationInfo,
  ChatThinking,
  ChatUsage,
  ChatImage,
  ChatPendingApproval,
  ChatServerStatus,
  ChatToHost,
  ChatToolHook,
  ChatToWebview,
  ChatWireEntry,
} from "../../main/ipc";

import { kratosStatusView } from "./serverStatus";
import { McpManager } from "./mcpManager";
import { Kraty } from "./kraty";
import { glyph } from "../glyphs";
import { MAX_IMAGE_B64, MAX_IMAGES_PER_MESSAGE, MAX_PDF_B64, MAX_PDFS_PER_MESSAGE, kindOfMime } from "../../main/services/chat/chatAttachments";

declare global {
  interface Window {
    chatApi: {
      post(message: unknown): void;
      onMessage(handler: (message: unknown) => void): void;
    };
  }
}

const api = window.chatApi;
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const messages = byId<HTMLDivElement>("messages");
const srAnnouncer = byId<HTMLDivElement>("sr-announcer");
/** Announce an approval state change to assistive tech (the prompt row's own
 *  role="status" covers the question; the decision needs the same courtesy). */
function announce(text: string): void {
  srAnnouncer.textContent = "";
  requestAnimationFrame(() => { srAnnouncer.textContent = text; });
}
const serversEl = byId<HTMLSpanElement>("servers");
const titleEl = byId<HTMLSpanElement>("chat-title");
const input = byId<HTMLTextAreaElement>("input");
const sendBtn = byId<HTMLButtonElement>("send-btn");
const historyEl = byId<HTMLDivElement>("history");
const historyBtn = byId<HTMLButtonElement>("history-btn");
const newBtn = byId<HTMLButtonElement>("new-btn");
const hideBtn = byId<HTMLButtonElement>("hide-btn");
const usageEl = byId<HTMLSpanElement>("usage");
const compactionEl = byId<HTMLDivElement>("compaction");
const composerOptions = byId<HTMLDivElement>("composer-options");
const modelSelect = byId<HTMLSelectElement>("model-select");
const modelInput = byId<HTMLInputElement>("model-input");
const thinkSelect = byId<HTMLSelectElement>("think-select");
const attachBtn = byId<HTMLButtonElement>("attach-btn");
const fileInput = byId<HTMLInputElement>("file-input");
const attachmentsEl = byId<HTMLDivElement>("attachments");
const attachList = byId<HTMLDivElement>("attach-list");
const attachNotice = byId<HTMLDivElement>("attach-notice");

// Static header glyphs (the buttons ship empty in index.html so the markup
// stays free of SVG).
byId<HTMLElement>("chat-icon").innerHTML = glyph("messageSquare");
historyBtn.innerHTML = glyph("history");
const mcpBtn = byId<HTMLButtonElement>("mcp-btn");
mcpBtn.innerHTML = glyph("server");
const mcpClose = byId<HTMLButtonElement>("mcp-close");
mcpClose.innerHTML = glyph("x");
const hintsEl = byId<HTMLDivElement>("template-hints");
const kraty = new Kraty(byId<HTMLElement>("kraty"));
/** ~tokens the standing instructions and skill catalog add to every request. */
let standingTokens = 0;
const mcpManager = new McpManager(
  { panel: byId<HTMLElement>("mcp-panel"), body: byId<HTMLElement>("mcp-body"), openBtn: mcpBtn, closeBtn: mcpClose },
  (message) => api.post(message)
);
newBtn.innerHTML = glyph("plus");
hideBtn.innerHTML = glyph("x");
byId<HTMLElement>("think-icon").innerHTML = glyph("thinkBrain");
attachBtn.innerHTML = glyph("paperclip");

/** One own-drawn mark per provider (never a vendor's trademarked logo). */
const PROVIDER_GLYPH = {
  anthropic: "providerAnthropic",
  openai: "providerOpenai",
  "opencode-zen": "providerOpencode",
  "opencode-go": "providerOpencode",
  codex: "providerCodex",
  "claude-code": "providerClaudeCode",
} as const;

const OTHER = "\u0000other"; // can't collide with a typed model id

/**
 * The composer strip: model picker + thinking level. Rebuilt from main's
 * `composer` message (sent after `state` and on every `llm*` setting change),
 * so it can never show a stale choice. Options are built with createElement —
 * a model id is user text and must not reach innerHTML.
 */
function renderComposer(c: ChatComposerState): void {
  composerOptions.hidden = false;
  byId<HTMLElement>("model-icon").innerHTML = glyph(PROVIDER_GLYPH[c.provider]);

  modelSelect.textContent = "";
  const add = (value: string, label: string): void => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    modelSelect.append(option);
  };
  // "" = clear the stored value, i.e. the provider default (which the runtime
  // providers resolve themselves, so they have no name to show).
  add("", c.defaultModel ? t("Default ({0})", { 0: c.defaultModel }) : t("Runtime default"));
  const ids = c.choices.filter((id) => id !== c.defaultModel);
  ids.forEach((id) => add(id, id));
  const custom = c.model && c.model !== c.defaultModel && !c.choices.includes(c.model);
  if (custom) add(c.model, c.model);
  add(OTHER, t("Other…"));
  modelSelect.value = !c.model || c.model === c.defaultModel ? "" : c.model;
  modelSelect.disabled = c.modelManaged;
  if (c.modelManaged) modelSelect.title = `${t("Model for the next message")}${t(" (set by the environment)")}`;
  else modelSelect.title = t("Model for the next message");
  modelInput.hidden = true;

  thinkSelect.textContent = "";
  (["auto", "off", "low", "high"] as const).forEach((level) => {
    const option = document.createElement("option");
    option.value = level;
    option.textContent = { auto: t("Auto"), off: t("Off"), low: t("Low effort"), high: t("High effort") }[level];
    thinkSelect.append(option);
  });
  thinkSelect.value = c.thinking;
  thinkSelect.disabled = !c.thinkingSupported;
  thinkSelect.title = c.thinkingSupported ? t("Thinking effort for the next message") : t("Not available for the Codex and Claude Code subscription providers.");

  attach = c.attach;
  // Disabled only when nothing at all can be attached; a kind that is refused
  // alone (a PDF on a gateway) is explained at the moment it is dropped.
  const none = !!c.attach.image && !!c.attach.pdf;
  attachBtn.disabled = none;
  attachBtn.title = none ? refusalText(c.attach.image!) : t("Attach images or PDFs");
}

modelSelect.addEventListener("change", () => {
  if (modelSelect.value === OTHER) {
    modelInput.hidden = false;
    modelInput.value = "";
    modelInput.focus();
    return;
  }
  post({ type: "setModel", model: modelSelect.value });
});
modelInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    const value = modelInput.value.trim();
    if (value) post({ type: "setModel", model: value });
  } else if (event.key === "Escape") {
    // Back to the real choice; main's next `composer` message would do the same.
    modelInput.hidden = true;
    modelSelect.focus();
  }
});
thinkSelect.addEventListener("change", () => post({ type: "setThinking", level: thinkSelect.value as ChatThinking }));

/** Markup for the composer's one button: Send or Stop. */
function sendLabel(stop: boolean): string {
  return stop ? `${glyph("square", "sm")}<span>${t("Stop")}</span>` : `${glyph("send", "sm")}<span>${t("Send")}</span>`;
}

let busy = false;
/** The assistant bubble currently receiving stream deltas. */
let streaming: { el: HTMLDivElement; text: string } | null = null;
/** callId of the approval prompt currently awaiting a click, if any. */
let armedApproval: string | null = null;
/** Last history list received, so the popover can repaint without a round trip. */
let conversations: ChatConversationInfo[] = [];
let activeId = "";

function post(message: ChatToHost): void {
  api.post(message);
}

function scrolledToBottom(): boolean {
  return messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40;
}

function scrollDown(force = false): void {
  if (force || scrolledToBottom()) messages.scrollTop = messages.scrollHeight;
}

// ---- markdown-lite (paragraphs, fenced code, `code`, **bold**) -------------

function renderInline(target: HTMLElement, text: string): void {
  // Split on `code` spans and **bold** runs; everything else is plain text.
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index! > last) target.appendChild(document.createTextNode(text.slice(last, match.index)));
    const token = match[0];
    if (token.startsWith("`")) {
      const code = document.createElement("code");
      code.textContent = token.slice(1, -1);
      target.appendChild(code);
    } else {
      const bold = document.createElement("strong");
      bold.textContent = token.slice(2, -2);
      target.appendChild(bold);
    }
    last = match.index! + token.length;
  }
  if (last < text.length) target.appendChild(document.createTextNode(text.slice(last)));
}

/** Splits fenced code blocks first, then formats the plain parts. */
function renderRich(target: HTMLElement, text: string): void {
  target.textContent = "";
  const parts = text.split("```");
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) {
      // plain text segment
      for (const paragraph of parts[i].split(/\n{2,}/)) {
        if (!paragraph.trim()) continue;
        const p = document.createElement("p");
        const lines = paragraph.split("\n");
        lines.forEach((line, index) => {
          renderInline(p, line);
          if (index < lines.length - 1) p.appendChild(document.createElement("br"));
        });
        target.appendChild(p);
      }
    } else {
      // fenced code segment; first line may be the language tag
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = parts[i].replace(/^[^\n]*\n/, "").replace(/\n$/, "");
      pre.appendChild(code);
      target.appendChild(pre);
    }
  }
}

// ---- element builders ------------------------------------------------------

function addUser(entry: Extract<ChatWireEntry, { kind: "user" }>): void {
  const el = document.createElement("div");
  el.className = "msg user";
  if (entry.attachments?.length) {
    const files = document.createElement("div");
    files.className = "msg-files";
    for (const file of entry.attachments) files.appendChild(sentFile(file, entry.attachments));
    el.appendChild(files);
  }
  if (entry.text) {
    const body = document.createElement("div");
    body.textContent = entry.text;
    el.appendChild(body);
  }
  if (entry.attachmentsEvicted) {
    const note = document.createElement("div");
    note.className = "attach-evicted";
    note.textContent =
      entry.attachmentsEvicted === 1
        ? t("1 attached file is no longer kept in this conversation.")
        : t("{0} attached files are no longer kept in this conversation.", { 0: entry.attachmentsEvicted });
    el.appendChild(note);
  }
  messages.appendChild(el);
  scrollDown(true);
}

/** A file in a sent bubble. Images are placeholders until main's `userImages`
 *  message supplies the bytes (they never ride the wire entry); a PDF is only a name. */
function sentFile(file: ChatAttachmentRef, all: ChatAttachmentRef[]): HTMLElement {
  if (file.kind === "pdf") {
    const chip = document.createElement("span");
    chip.className = "file-chip";
    chip.innerHTML = glyph("filePage", "sm");
    const label = document.createElement("span");
    label.textContent = file.name ?? "PDF";
    chip.appendChild(label);
    return chip;
  }
  const img = document.createElement("img");
  img.className = "sent-image";
  img.dataset.attId = file.id;
  img.alt = t("Attached image {0} of {1}", { 0: all.filter((a) => a.kind === "image").findIndex((a) => a.id === file.id) + 1, 1: all.filter((a) => a.kind === "image").length });
  img.decoding = "async";
  return img;
}

function paintUserImages(images: Array<{ id: string; mimeType: string; dataBase64: string }>): void {
  for (const image of images) {
    // Assigned on a created element, never interpolated into markup: the page has
    // no 'unsafe-inline', and the bytes were validated as base64 in main.
    for (const img of messages.querySelectorAll<HTMLImageElement>(`img[data-att-id="${CSS.escape(image.id)}"]`)) {
      img.src = `data:${image.mimeType};base64,${image.dataBase64}`;
    }
  }
  scrollDown();
}

function addAssistant(text: string, stopped?: boolean, disclosure?: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "msg assistant";
  renderRich(el, text);
  if (stopped) {
    const note = document.createElement("div");
    note.className = "stopped";
    note.textContent = t("(stopped)");
    el.appendChild(note);
  }
  if (disclosure) {
    const line = document.createElement("div");
    line.className = "chat-disclosure";
    line.textContent = disclosure;
    el.appendChild(line);
  }
  messages.appendChild(el);
  scrollDown();
  return el;
}

function addToolChip(entry: Extract<ChatWireEntry, { kind: "toolCall" }>): void {
  const details = document.createElement("details");
  details.className = "tool";
  details.dataset.callId = entry.callId;

  const summary = document.createElement("summary");
  const status = document.createElement("span");
  status.className = "tool-status running";
  status.textContent = "◌";
  const name = document.createElement("span");
  name.className = "tool-name";
  name.textContent = `${entry.server}__${entry.tool}`;
  summary.appendChild(status);
  summary.appendChild(name);
  details.appendChild(summary);

  const argsPre = document.createElement("pre");
  argsPre.textContent = prettyJson(entry.argsJson);
  details.appendChild(argsPre);

  // Replay of a call that was already decided: one dim line, no buttons. A
  // denied call must read as denied rather than as a tool that failed, or the
  // transcript looks like the app broke.
  if (entry.hook) paintHook(details, entry.hook);
  if (entry.approval) {
    if (entry.approval === "denied") setToolStatus(details, "denied", "⊘");
    details.appendChild(decidedRow(entry.approval === "denied" ? t("Denied by you.") : t("Approved by you.")));
  }

  messages.appendChild(details);
  scrollDown();
}

/** A lifecycle hook refused the call or made it ask: one dim line on the chip,
 *  and a refused call reads as denied rather than as a tool that failed. */
function paintHook(chip: HTMLDetailsElement, hook: ChatToolHook): void {
  if (hook.decision === "denied") setToolStatus(chip, "denied", "⊘");
  const text = hook.decision === "denied"
    ? (hook.reason ? t("Blocked by your hook “{0}”: {1}", { 0: hook.name, 1: hook.reason }) : t("Blocked by your hook “{0}”.", { 0: hook.name }))
    : (hook.reason ? t("Your hook “{0}” asked for confirmation: {1}", { 0: hook.name, 1: hook.reason }) : t("Your hook “{0}” asked for confirmation.", { 0: hook.name }));
  chip.appendChild(decidedRow(text));
}

function setToolStatus(chip: HTMLDetailsElement, cls: string, glyph: string): void {
  const status = chip.querySelector<HTMLSpanElement>(".tool-status");
  if (!status) return;
  status.classList.remove("running", "ask");
  status.classList.add(cls);
  status.textContent = glyph;
}

function decidedRow(text: string): HTMLDivElement {
  const row = document.createElement("div");
  row.className = "tool-approval decided";
  row.textContent = text;
  return row;
}

function chipFor(callId: string): HTMLDetailsElement | undefined {
  // Last match: a callId can repeat across a state replay.
  const chips = messages.querySelectorAll<HTMLDetailsElement>(`details.tool[data-call-id="${CSS.escape(callId)}"]`);
  return chips[chips.length - 1];
}

/**
 * Images from a tool result, attached to its chip.
 *
 * The <img> elements are created only when the chip is actually open. A byte
 * cap bounds the transfer, not the decoded bitmap, so decoding eight snapshots
 * for every chip in a replayed transcript is exactly what must not happen —
 * `open` is forced for a live result the user should see, never on replay.
 */
function attachImages(callId: string, images: ChatImage[], live: boolean): void {
  const chip = chipFor(callId);
  if (!chip || !images.length) return;
  const paint = () => {
    if (chip.dataset.imagesPainted) return;
    chip.dataset.imagesPainted = "1";
    images.forEach((image, index) => {
      const img = document.createElement("img");
      img.loading = "lazy";
      img.decoding = "async";
      // Assigned on a created element, never interpolated into markup: the data
      // comes from an MCP server and the page has no 'unsafe-inline'.
      img.src = `data:${image.mimeType};base64,${image.dataBase64}`;
      // cad labels its views in the result's JSON text, not in the image block,
      // so the index is all that can honestly be claimed here.
      img.alt = t("Tool result image {0} of {1}", {0: index + 1, 1: images.length});
      img.title = `${image.mimeType} (${index + 1}/${images.length})`;
      chip.appendChild(img);
    });
    scrollDown();
  };
  if (live) chip.open = true;
  if (chip.open) paint();
  else chip.addEventListener("toggle", () => chip.open && paint());
}

/**
 * The approve/deny prompt, appended into the tool chip it belongs to.
 *
 * Built the same way as the error banner's Open Settings button —
 * createElement + addEventListener — because this page keeps a strict CSP with
 * no 'unsafe-inline'.
 */
function showApproval(pending: ChatPendingApproval): void {
  const chip = chipFor(pending.callId);
  if (!chip) return;
  // The one moment the arguments must actually be read: approving something
  // you cannot see is not approval.
  chip.open = true;
  setToolStatus(chip, "ask", "?");

  const row = document.createElement("div");
  row.className = "tool-approval";
  row.setAttribute("role", "alertdialog");

  const msg = document.createElement("div");
  msg.className = "approval-msg";
  msg.textContent =
    pending.access === "write"
      ? t("This tool can create, overwrite or delete files. Run it?")
      : pending.access === "hook"
        ? t("One of your hooks asked for confirmation before this call. Run it?")
        : t("KKSS has no policy for this tool, so it is treated as unsafe. Run it?");
  row.appendChild(msg);
  row.setAttribute("aria-label", msg.textContent);
  announce(msg.textContent);

  // Not a fourth decision: it re-runs the call in validate-only mode and leaves
  // the prompt armed, so the user answers it with the report in front of them.
  if (pending.dryRunnable) {
    const dry = document.createElement("button");
    dry.className = "dryrun btn btn-secondary btn-sm";
    dry.textContent = t("Validate (dry run)");
    dry.addEventListener("click", () => {
      dry.disabled = true;
      dry.textContent = t("Validating…");
      post({ type: "dryRunTool", callId: pending.callId });
    });
    row.appendChild(dry);
  }

  const choices: Array<[string, "allow" | "allowAlways" | "allowScoped" | "deny", string]> = [
    [t("Allow"), "allow", "allow"],
  ];
  // A hook that asks asks again next time, so a standing grant would only promise
  // something it cannot deliver.
  if (!pending.hook) choices.push([t("Always allow in this chat"), "allowAlways", "always"]);
  // Offered only when main says this call's paths are inside the explicit
  // project folder; main re-checks every later call against the same folder.
  if (pending.scopable && !pending.hook) choices.push([t("Always allow in project folder"), "allowScoped", "scoped"]);
  choices.push([t("Deny"), "deny", "deny"]);
  for (const [label, decision, cls] of choices) {
    const button = document.createElement("button");
    if (decision === "allowScoped" && pending.scopeRoot) button.title = t("Applies to writes inside {0}", { 0: pending.scopeRoot });
    button.className = `${cls} btn btn-sm ${decision === "allow" ? "btn-primary" : "btn-secondary"}`;
    button.textContent = label;
    button.addEventListener("click", () => {
      post({ type: "approveTool", callId: pending.callId, decision });
      // Optimistic: the click is what caused it. `approvalResolved` and
      // `busy:false` both re-sync if a message is ever lost.
      settleApproval(
        pending.callId,
        decision === "deny" ? t("Denied.") : t("Allowed — running…")
      );
    });
    row.appendChild(button);
  }

  msg.setAttribute("role", "status");
  chip.appendChild(row);
  // A validation already run for this call, replayed with the prompt: a
  // renderer reload must not silently discard the answer it is looking at.
  if (pending.dryRunPreview) showDryRunResult(pending.callId, pending.dryRunPreview);
  armedApproval = pending.callId;
  scrollDown(true);
}

/**
 * The validation report, painted into the still-open prompt.
 *
 * Worded narrowly on purpose: cad gates its OCCT replay on the same flag it
 * gates its writes on, so this says which operations parse and are legal — not
 * what the geometry would become.
 */
function showDryRunResult(callId: string, result: { ok: boolean; text: string }): void {
  const chip = chipFor(callId);
  const row = chip?.querySelector<HTMLDivElement>(".tool-approval:not(.decided)");
  if (!chip || !row) return;
  row.querySelector<HTMLButtonElement>("button.dryrun")?.remove();
  chip.querySelector(".dry-run-report")?.remove();

  const block = document.createElement("div");
  block.className = "dry-run-report";
  const heading = document.createElement("div");
  heading.className = "dry-run-heading";
  heading.textContent = result.ok
    ? t("Validated without running — nothing was executed or written.")
    : t("Validation failed — nothing was executed or written.");
  const body = document.createElement("pre");
  body.textContent = result.text;
  block.appendChild(heading);
  block.appendChild(body);
  row.insertAdjacentElement("beforebegin", block);
  scrollDown(true);
}

/** Replaces a still-armed prompt with a dim one-liner. */
function settleApproval(callId: string, label: string): void {
  const chip = chipFor(callId);
  const row = chip?.querySelector<HTMLDivElement>(".tool-approval:not(.decided)");
  if (row) row.replaceWith(decidedRow(label));
  announce(label);
  if (armedApproval === callId) armedApproval = null;
}

function resolveToolChip(entry: Extract<ChatWireEntry, { kind: "toolResult" }>): void {
  const chips = messages.querySelectorAll<HTMLDetailsElement>(`details.tool[data-call-id="${CSS.escape(entry.callId)}"]`);
  const chip = chips[chips.length - 1];
  if (!chip) return;
  // A result means the decision is behind us; a row left armed here would be
  // clickable with nothing listening.
  chip.querySelector(".tool-approval:not(.decided)")?.remove();
  const status = chip.querySelector<HTMLSpanElement>(".tool-status");
  if (status) {
    status.classList.remove("running", "ask");
    status.classList.add(entry.ok ? "ok" : "err");
    status.textContent = entry.ok ? "✓" : "✗";
  }
  const resultPre = document.createElement("pre");
  resultPre.textContent = entry.preview;
  chip.appendChild(resultPre);
  scrollDown();
}

function addError(entry: Extract<ChatWireEntry, { kind: "error" }>): void {
  const el = document.createElement("div");
  el.className = "error-banner";
  el.textContent = entry.message;
  // These two used to arrive as "other" and render as a bare wall of provider
  // text. Both have an action the user can actually take right now.
  const advice =
    entry.errorKind === "context"
      ? "Start a new conversation (the + button) to continue — this one is too long to send."
      : entry.errorKind === "rateLimit"
        ? "The provider is throttling requests. Wait a moment and send again."
        : "";
  if (advice) {
    const line = document.createElement("div");
    line.className = "error-advice";
    line.textContent = advice;
    el.appendChild(line);
  }
  if (entry.errorKind === "repeat") {
    const button = document.createElement("button");
    button.className = "btn btn-secondary btn-sm repeat-continue";
    button.textContent = t("Continue anyway");
    button.addEventListener("click", () => { button.disabled = true; post({ type: "continueRepeat" }); });
    messages.querySelectorAll(".repeat-continue").forEach((old) => old.remove());
    el.appendChild(button);
  }
  if (entry.errorKind === "auth" || entry.errorKind === "noKey") {
    const button = document.createElement("button");
    button.className = "btn btn-primary btn-sm";
    button.textContent = t("Open Settings…");
    button.addEventListener("click", () => post({ type: "openSettings" }));
    el.appendChild(button);
  }
  messages.appendChild(el);
  scrollDown(true);
}

function prettyJson(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

function addEntry(entry: ChatWireEntry): void {
  switch (entry.kind) {
    case "user":
      addUser(entry);
      break;
    case "assistant":
      addAssistant(entry.text, entry.stopped, entry.disclosure);
      break;
    case "toolCall":
      addToolChip(entry);
      break;
    case "toolResult":
      resolveToolChip(entry);
      break;
    case "error":
      addError(entry);
      break;
  }
}

// ---- history popover ---------------------------------------------------------

const relative = new Intl.RelativeTimeFormat(currentLocale(), { numeric: "auto" });
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 3600e3],
  ["month", 30 * 24 * 3600e3],
  ["day", 24 * 3600e3],
  ["hour", 3600e3],
  ["minute", 60e3],
];

/** Timestamps arrive as epoch ms and are formatted here, so a popover left
 *  open does not slowly become a lie. */
function relativeTime(updatedAt: number): string {
  const delta = updatedAt - Date.now();
  for (const [unit, ms] of UNITS) {
    if (Math.abs(delta) >= ms) return relative.format(Math.round(delta / ms), unit);
  }
  return t("just now");
}

/** Swaps the title for an input in place; Enter commits, Escape/blur cancels. */
function startRename(convo: ChatConversationInfo, titleSpan: HTMLSpanElement): void {
  const field = document.createElement("input");
  field.className = "convo-rename field";
  field.setAttribute("aria-label", t("Rename"));
  field.value = convo.title;
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    field.replaceWith(titleSpan);
    const next = field.value.trim();
    if (commit && next && next !== convo.title) post({ type: "renameConversation", id: convo.id, title: next });
  };
  field.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      // Otherwise the document-level handler would also close the popover.
      event.stopPropagation();
      finish(false);
    }
  });
  field.addEventListener("blur", () => finish(false));
  titleSpan.replaceWith(field);
  field.focus();
  field.select();
}

function conversationRow(convo: ChatConversationInfo): HTMLDivElement {
  const row = document.createElement("div");
  row.className = convo.id === activeId ? "convo-row active" : "convo-row";

  const open = document.createElement("button");
  open.className = "convo-open";
  open.title = convo.title;
  const title = document.createElement("span");
  title.className = "convo-title";
  title.textContent = convo.title;
  const when = document.createElement("span");
  when.className = "convo-time";
  when.textContent = relativeTime(convo.updatedAt);
  open.appendChild(title);
  open.appendChild(when);
  open.addEventListener("click", () => {
    historyEl.hidden = true;
    historyBtn.setAttribute("aria-expanded", "false");
    input.focus();
    if (convo.id !== activeId) post({ type: "selectConversation", id: convo.id });
  });

  const rename = document.createElement("button");
  rename.className = "convo-act icon-btn";
  rename.innerHTML = glyph("pencil", "sm");
  rename.setAttribute("aria-label", t("Rename"));
  rename.title = t("Rename");
  rename.addEventListener("click", () => startRename(convo, title));

  // Two-click armed rather than a modal: this renderer has no dialog, and
  // deleting a conversation is the only irreversible thing in the sidebar.
  const del = document.createElement("button");
  del.className = "convo-act icon-btn";
  del.innerHTML = glyph("trash", "sm");
  del.title = t("Delete");
  del.setAttribute("aria-label", t("Delete"));
  del.addEventListener("click", () => {
    if (del.classList.contains("armed")) {
      post({ type: "deleteConversation", id: convo.id });
      return;
    }
    disarmAll();
    del.classList.add("armed");
    del.textContent = t("Delete?");
  });

  row.appendChild(open);
  row.appendChild(rename);
  row.appendChild(del);
  return row;
}

function disarmAll(): void {
  for (const armed of historyEl.querySelectorAll<HTMLButtonElement>("button.convo-act.armed")) {
    armed.classList.remove("armed");
    armed.innerHTML = glyph("trash", "sm");
  }
}

function renderConversations(list: ChatConversationInfo[], active: string): void {
  conversations = list;
  activeId = active;
  historyEl.textContent = "";
  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "convo-empty";
    empty.textContent = t("No saved conversations yet.");
    historyEl.appendChild(empty);
    return;
  }
  for (const convo of list) historyEl.appendChild(conversationRow(convo));
}

// ---- server dots -----------------------------------------------------------

function renderServers(servers: ChatServerStatus[]): void {
  const panel = byId<HTMLElement>("kratos-status");
  const view = kratosStatusView(servers);
  panel.replaceChildren();
  panel.hidden = !view;
  if (view) {
    const text = document.createElement("p");
    text.textContent = view.text;
    panel.appendChild(text);
    if (view.action) {
      const button = document.createElement("button");
      button.className = "btn btn-primary btn-sm";
      const action = view.action;
      button.textContent = action === "installKratosRuntime" ? t("Install uv for KKSS") : t("Retry");
      button.addEventListener("click", () => {
        button.disabled = true;
        api.post({ type: action });
      });
      panel.appendChild(button);
      if (action === "installKratosRuntime") {
        const hint = document.createElement("p");
        hint.textContent = t("Downloads uv from Astral into KKSS’s data directory. Your system installation and PATH stay unchanged.");
        panel.appendChild(hint);
      }
    }
  }

  serversEl.textContent = "";
  for (const server of servers) {
    const dot = document.createElement("span");
    dot.className = `server-dot ${server.state}`;
    const detail =
      server.state === "ready"
        ? t("{0} tools", {0: server.toolCount ?? 0})
        : server.state === "starting"
          ? t("starting…")
          : server.state === "disabled"
            ? t("disabled")
            : server.state === "untrusted"
              ? t("waiting for you to trust the project folder")
              : t("unavailable — {0}", {0: server.error ?? t("unknown error")});
    dot.title = `${server.name}: ${detail}`;
    serversEl.appendChild(dot);
  }
}

/** 12400 -> "12.4k", 900000 -> "900k", 1000000 -> "1M". Compact enough for the
 *  header strip, keeping a decimal only where it still carries information. */
function compactTokens(value: number): string {
  const trim = (text: string) => text.replace(/\.0$/, "");
  if (value < 1000) return String(value);
  if (value < 1_000_000) return `${trim((value / 1000).toFixed(value < 100_000 ? 1 : 0))}k`;
  return `${trim((value / 1_000_000).toFixed(1))}M`;
}

/**
 * Tokens, context fullness and cost, next to the server dots.
 *
 * Everything past the token count is conditional on the main process having
 * recognised the model: an unknown one (any Ollama/OpenRouter id) shows counts
 * alone rather than a fabricated price or percentage.
 */
function renderUsage(usage: ChatUsage | undefined): void {
  if (!usage) {
    usageEl.hidden = true;
    return;
  }
  usageEl.hidden = false;
  const parts = [
    usage.contextWindow ? `${compactTokens(usage.lastInput)}/${compactTokens(usage.contextWindow)}` : compactTokens(usage.lastInput),
  ];
  if (usage.costUsd !== undefined) parts.push(usage.costUsd < 0.01 ? "<$0.01" : `$${usage.costUsd.toFixed(2)}`);
  if (usage.billingMode === "subscription") parts.push(t("Subscription"));
  if (usage.billingMode === "mixed") parts.push(t("Mixed providers"));
  usageEl.textContent = parts.join(" · ");

  const share = usage.contextWindow ? usage.lastInput / usage.contextWindow : 0;
  usageEl.classList.toggle("near-limit", share >= 0.8);

  const detail = [
    t("Model: {0}", {0: usage.model}),
    t("Last request: {0} input tokens{1}", {0: usage.lastInput.toLocaleString(), 1: usage.contextWindow ? t(" of {0}", {0: usage.contextWindow.toLocaleString()}) : ""}),
    t("This conversation: {0} in, {1} out", {0: usage.input.toLocaleString(), 1: usage.output.toLocaleString()}),
    t("Cache: {0} read, {1} written", {0: usage.cacheRead.toLocaleString(), 1: usage.cacheWrite.toLocaleString()}),
  ];
  if (usage.metrics && usage.metrics.turns > 0) {
    detail.push(t("Turns: {0} (median {1} ms, tool time {2} ms)", {
      0: usage.metrics.turns.toLocaleString(),
      1: usage.metrics.medianLatencyMs === null ? t("unavailable") : Math.round(usage.metrics.medianLatencyMs).toLocaleString(),
      2: Math.round(usage.metrics.totalToolMs).toLocaleString(),
    }));
  }
  const quota = usage.quota;
  detail.push(t("Quota: {0}", {
    0: quota?.available
      ? quota.windows.map(window => `${window.name} ${[
        window.remaining !== undefined ? (window.limit !== undefined ? `${window.remaining}/${window.limit}` : `${window.remaining}`) : "",
        window.resetAt !== undefined ? new Date(window.resetAt).toLocaleTimeString() : "",
      ].filter(Boolean).join(" ")}`).join("; ")
      : t("unavailable (provider did not report)"),
  }));
  if (usage.costUsd === undefined) detail.push(usage.billingMode === "subscription" ? t("Subscription usage; provider limits apply. API prices do not represent your bill.") : usage.billingMode === "mixed" ? t("Mixed providers or billing modes — token counts only.") : t("No pricing on record for this model — token counts only."));
  if (usage.userSupplied) detail.push(t("Price and context window supplied by you (Settings ▸ LLM Assistant)."));
  if (standingTokens > 0) detail.push(t("Standing instructions and skills add about {0} tokens to each request (not cached).", { 0: standingTokens }));
  usageEl.title = detail.join("\n");
}

/**
 * Says that older tool results are no longer being sent to the model.
 *
 * Worth stating plainly because the transcript above is *not* compacted — every
 * result is still shown here in full. Without this line the model would simply
 * appear to have forgotten things the user can still see.
 */
function renderCompaction(count: number | undefined): void {
  if (!count) {
    compactionEl.hidden = true;
    return;
  }
  compactionEl.hidden = false;
  compactionEl.textContent =
    count === 1
      ? t("1 older tool result is no longer sent to the model, to fit the context window.")
      : t("{0} older tool results are no longer sent to the model, to fit the context window.", {0: count});
  compactionEl.title = t("The transcript still shows them in full. The assistant can re-run a tool if it needs the result again.");
}

// ---- busy / composer state ---------------------------------------------------

function setBusy(value: boolean): void {
  busy = value;
  sendBtn.innerHTML = sendLabel(busy);
  sendBtn.setAttribute("aria-label", busy ? t("Stop") : t("Send message"));
  sendBtn.classList.toggle("stop", busy);
  // The turn ended with a prompt still open — Stop, a conversation switch, a
  // delete or a quit. One line here covers every one of them without the
  // renderer needing to know which happened.
  if (!busy && armedApproval) settleApproval(armedApproval, t("Cancelled."));
}

// ---- attachments -------------------------------------------------------------

interface Staged extends ChatAttachmentInput {
  kind: ChatAttachmentKind;
}
/** Files chosen for the next message. */
let staged: Staged[] = [];
/** What the last submit sent, so a refusal can put it back. */
let lastSent: { text: string; files: Staged[] } | null = null;
let attach: ChatComposerState["attach"] = { image: null, pdf: null };
/** Longest edge of an attached image. Past this the model downsizes it anyway,
 *  so the extra bytes only cost transfer, storage and tokens. */
const MAX_EDGE = 1568;
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

function refusalText(reason: ChatAttachmentRefusal | "invalid" | "hook", detail?: string): string {
  switch (reason) {
    case "hook":
      return t("The message was not sent: {0}", { 0: detail ?? "" });
    case "subscription":
      return t("Files can't be attached with the Codex and Claude Code subscription providers.");
    case "gatewayOptIn":
      return t("Image attachments are off for this provider. Turn on “Allow Image Attachments” in Settings if your model reads images.");
    case "pdfNeedsMcp":
      return t("This provider can't take PDFs directly. Give the assistant the file's path instead — it can read PDFs with the PDF tools.");
    case "invalid":
      return t("That attachment was rejected: {0}", { 0: detail ?? "" });
  }
}

function showNotice(text: string): void {
  attachNotice.hidden = !text;
  attachNotice.textContent = text;
  renderStaged();
}

function renderStaged(): void {
  attachList.textContent = "";
  staged.forEach((file, index) => {
    const chip = document.createElement("div");
    chip.className = "attach-chip";
    if (file.kind === "image") {
      const img = document.createElement("img");
      img.src = `data:${file.mimeType};base64,${file.dataBase64}`;
      img.alt = file.name ?? t("Pasted image");
      chip.appendChild(img);
    } else {
      const icon = document.createElement("span");
      icon.innerHTML = glyph("filePage");
      const label = document.createElement("span");
      label.className = "attach-name";
      label.textContent = file.name ?? "PDF";
      chip.append(icon, label);
    }
    const remove = document.createElement("button");
    remove.className = "icon-btn attach-remove";
    remove.innerHTML = glyph("x", "sm");
    remove.title = t("Remove attachment");
    remove.setAttribute("aria-label", t("Remove attachment"));
    remove.addEventListener("click", () => {
      staged.splice(index, 1);
      showNotice("");
      input.focus();
    });
    chip.appendChild(remove);
    attachList.appendChild(chip);
  });
  attachmentsEl.hidden = staged.length === 0 && attachNotice.hidden;
}

function readBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.readAsDataURL(blob);
  });
}

/**
 * Re-encodes an image to fit the stored/sent limits. Small PNG/JPEG/WebP that
 * already fit are kept byte-for-byte; everything else (a large screenshot, a
 * GIF — which becomes its first frame) is drawn to a canvas, capped at
 * MAX_EDGE, and written as WebP. Returns null if it cannot be made to fit.
 */
async function prepareImage(file: File): Promise<{ mimeType: string; dataBase64: string } | null> {
  if (file.size > MAX_SOURCE_BYTES) return null;
  const keepable = file.type !== "image/gif" && file.size * (4 / 3) <= MAX_IMAGE_B64 / 2;
  const bitmap = await createImageBitmap(file);
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    if (keepable && longest <= MAX_EDGE) return { mimeType: file.type, dataBase64: await readBase64(file) };
    for (const [edge, quality] of [[MAX_EDGE, 0.85], [MAX_EDGE, 0.6], [1024, 0.6]] as const) {
      const scale = Math.min(1, edge / longest);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (!blob) continue;
      const dataBase64 = await readBase64(blob);
      if (dataBase64.length <= MAX_IMAGE_B64) return { mimeType: blob.type || "image/webp", dataBase64 };
    }
    return null;
  } finally {
    bitmap.close();
  }
}

async function addFiles(files: File[]): Promise<void> {
  let problem = "";
  for (const file of files) {
    const mime = file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : "");
    const kind = kindOfMime(mime);
    if (!kind) {
      problem = t("Unsupported file type: {0}", { 0: file.name || mime || "?" });
      continue;
    }
    const refusal = attach[kind];
    if (refusal) {
      problem = refusalText(refusal);
      continue;
    }
    if (staged.filter((f) => f.kind === "image").length >= MAX_IMAGES_PER_MESSAGE && kind === "image" ||
        staged.filter((f) => f.kind === "pdf").length >= MAX_PDFS_PER_MESSAGE && kind === "pdf") {
      problem = t("At most {0} images and {1} PDFs per message.", { 0: MAX_IMAGES_PER_MESSAGE, 1: MAX_PDFS_PER_MESSAGE });
      continue;
    }
    try {
      if (kind === "pdf") {
        const dataBase64 = await readBase64(file);
        if (dataBase64.length > MAX_PDF_B64) {
          problem = t("{0} is larger than 5 MB.", { 0: file.name || "PDF" });
          continue;
        }
        staged.push({ kind, mimeType: mime, name: file.name || undefined, dataBase64 });
      } else {
        const prepared = await prepareImage(file);
        if (!prepared) {
          problem = t("{0} is too large, even after resizing.", { 0: file.name || t("Pasted image") });
          continue;
        }
        staged.push({ kind, ...prepared, name: file.name || undefined });
      }
    } catch {
      problem = t("Couldn't read {0}.", { 0: file.name || t("Pasted image") });
    }
  }
  showNotice(problem);
}

attachBtn.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const files = Array.from(fileInput.files ?? []);
  fileInput.value = "";
  void addFiles(files);
});
/** The strip under the message box while it holds `/` and a template name's start. */
function showTemplateHints(typed: string, names: string[]): void {
  // A late answer for text the user has since changed must not paint.
  if (typed !== input.value.trim() && typed !== input.value) { return; }
  hintsEl.replaceChildren();
  hintsEl.hidden = names.length === 0;
  for (const name of names) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "btn btn-sm btn-secondary";
    option.setAttribute("role", "option");
    option.textContent = `/${name}`;
    option.addEventListener("click", () => {
      input.value = `/${name} `;
      hintsEl.hidden = true;
      input.focus();
    });
    hintsEl.appendChild(option);
  }
}
input.addEventListener("input", () => {
  if (/^\/[a-z0-9-]*$/.test(input.value)) post({ type: "templateHints", typed: input.value });
  else hintsEl.hidden = true;
});
input.addEventListener("paste", (event) => {
  const files = Array.from(event.clipboardData?.files ?? []);
  if (!files.length) return; // plain text paste stays native
  event.preventDefault();
  void addFiles(files);
});
// Always cancelled: an unhandled file drop makes the browser navigate the view
// to the file, which would replace the whole sidebar.
document.addEventListener("dragover", (event) => event.preventDefault());
document.addEventListener("drop", (event) => {
  event.preventDefault();
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (files.length) void addFiles(files);
});

function submit(): void {
  if (busy) {
    post({ type: "stop" });
    return;
  }
  const text = input.value.trim();
  if (!text && !staged.length) return;
  const files = staged;
  lastSent = { text, files };
  input.value = "";
  staged = [];
  showNotice("");
  post({ type: "send", text, ...(files.length ? { attachments: files.map(({ mimeType, name, dataBase64 }) => ({ mimeType, dataBase64, ...(name ? { name } : {}) })) } : {}) });
}

/** Main refused the send before appending anything: put the draft back. */
function restoreDraft(text: string, reason: ChatAttachmentRefusal | "invalid" | "hook", detail?: string): void {
  if (!input.value) input.value = text;
  if (lastSent) staged = lastSent.files;
  lastSent = null;
  showNotice(refusalText(reason, detail));
  input.focus();
}

sendBtn.innerHTML = sendLabel(false);
sendBtn.addEventListener("click", submit);
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    submit();
  }
});
historyBtn.addEventListener("click", () => {
  historyEl.hidden = !historyEl.hidden;
  historyBtn.setAttribute("aria-expanded", String(!historyEl.hidden));
  // Re-list on open so the relative times (and any eviction) are current.
  if (!historyEl.hidden) post({ type: "listConversations" });
});
newBtn.addEventListener("click", () => {
  historyEl.hidden = true;
  post({ type: "newChat" });
});
hideBtn.addEventListener("click", () => post({ type: "hide" }));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !historyEl.hidden) { historyEl.hidden = true; historyBtn.setAttribute("aria-expanded", "false"); historyBtn.focus(); }
});

// ---- host messages -----------------------------------------------------------

const turnUndo = document.getElementById("turn-undo") as HTMLButtonElement;
turnUndo.addEventListener("click", () => { turnUndo.disabled = true; post({ type: "undoTurn" }); });
const turnUndoEarlier = document.getElementById("turn-undo-earlier") as HTMLButtonElement;
turnUndoEarlier.addEventListener("click", () => { turnUndoEarlier.disabled = true; post({ type: "undoTurn", earlier: true }); });

function renderTurnChanges(changes: Extract<ChatToWebview, { type: "turnChanges" }>["changes"], error?: string): void {
  const bar = document.getElementById("turn-changes")!;
  bar.hidden = !changes;
  if (!changes) return;
  const names = changes.files.map(f => f.split(/[\\/]/).pop()).join(", ");
  const lines = [];
  if (names) lines.push(changes.state === "undo" ? t("The last reply changed: {0}", { 0: names }) : t("Undone: {0}", { 0: names }));
  if (changes.runs && changes.state === "undo") lines.push(t("Undo also removes {0} queued run(s), moving their files to the trash. That cannot be redone.", { 0: changes.runs }));
  if (changes.notCovered.length) lines.push(t("Not covered by undo: {0}", { 0: changes.notCovered.join(", ") }));
  if (error) lines.push(error);
  document.getElementById("turn-changes-text")!.textContent = lines.join("\n");
  turnUndo.hidden = !changes.files.length && !changes.runs;
  turnUndo.disabled = false;
  turnUndoEarlier.hidden = !changes.earlier;
  turnUndoEarlier.disabled = false;
  turnUndo.textContent = changes.state === "undo" ? t("Undo this turn") : t("Redo");
}

api.onMessage((raw) => {
  const msg = raw as ChatToWebview;
  switch (msg.type) {
    case "state": {
      const answered = new Set(msg.entries.flatMap((e) => (e.kind === "toolResult" ? [e.callId] : [])));
      kraty.feed({
        type: "replay",
        busy: msg.busy,
        openCalls: msg.entries.flatMap((e) => (e.kind === "toolCall" && !answered.has(e.callId) ? [e.callId] : [])),
        approval: !!msg.pendingApproval,
        lastIsError: msg.entries[msg.entries.length - 1]?.kind === "error",
      });
      messages.textContent = "";
      streaming = null;
      armedApproval = null;
      // The tooltip stays the provider label; the visible name is the
      // conversation, which is what tells two of them apart.
      titleEl.title = msg.providerLabel;
      titleEl.textContent = msg.conversationTitle || t("AI Chat");
      renderConversations(msg.conversations, msg.conversationId);
      msg.entries.forEach(addEntry);
      // After the entries, so the chip it attaches to exists. This is what
      // makes a renderer reload resume a blocked turn instead of stranding it.
      if (msg.pendingApproval) showApproval(msg.pendingApproval);
      renderUsage(msg.usage);
      renderCompaction(msg.compactedResults);
      renderServers(msg.servers);
      setBusy(msg.busy);
      scrollDown(true);
      break;
    }
    case "turnChanges":
      renderTurnChanges(msg.changes, msg.error);
      break;
    case "composer":
      renderComposer(msg.composer);
      kraty.setEnabled(msg.composer.kraty);
      break;
    case "approvalRequest":
      kraty.feed({ type: "approvalRequest" });
      showApproval(msg.pending);
      break;
    case "toolImages":
      attachImages(msg.callId, msg.images, msg.live);
      break;
    case "userImages":
      paintUserImages(msg.images);
      break;
    case "sendRefused":
      restoreDraft(msg.text, msg.reason, msg.detail);
      break;
    case "usage":
      renderUsage(msg.usage);
      break;
    case "compaction":
      renderCompaction(msg.count);
      break;
    case "dryRunResult":
      showDryRunResult(msg.callId, { ok: msg.ok, text: msg.text });
      break;
    case "hookNote": {
      const chip = chipFor(msg.callId);
      if (chip) {
        paintHook(chip, msg.hook);
        // Live only (a replay of history stays collapsed): the user should see
        // why the call they were just watching did not run.
        if (msg.hook.decision === "denied") chip.open = true;
      }
      break;
    }
    case "approvalResolved":
      kraty.feed({ type: "approvalResolved" });
      // Normally the click already settled the row; this covers a decision
      // made elsewhere, and marks a denied call as denied rather than failed.
      if (msg.approval === "denied") {
        const chip = chipFor(msg.callId);
        if (chip) setToolStatus(chip, "denied", "⊘");
      }
      settleApproval(msg.callId, msg.approval === "denied" ? t("Denied.") : t("Allowed — running…"));
      break;
    case "conversations": {
      renderConversations(msg.conversations, msg.activeId);
      const active = conversations.find((c) => c.id === activeId);
      if (active) titleEl.textContent = active.title;
      break;
    }
    case "entry":
      // Assistant entries are finalized by assistantDone, which replaces the
      // streaming bubble. Rendering both messages duplicates every reply.
      if (msg.entry.kind !== "assistant") addEntry(msg.entry);
      if (msg.entry.kind === "toolCall") kraty.feed({ type: "toolCall", callId: msg.entry.callId });
      else if (msg.entry.kind === "toolResult") kraty.feed({ type: "toolResult", callId: msg.entry.callId });
      else if (msg.entry.kind === "error") kraty.feed({ type: "error" });
      break;
    case "assistantStart":
      kraty.feed({ type: "assistantStart" });
      streaming = { el: addAssistant(""), text: "" };
      break;
    case "assistantDelta":
      kraty.feed({ type: "assistantDelta" });
      if (!streaming) streaming = { el: addAssistant(""), text: "" };
      streaming.text += msg.text;
      renderRich(streaming.el, streaming.text);
      scrollDown();
      break;
    case "assistantDone":
      kraty.feed({ type: "assistantDone" });
      document.getElementById("announcement")!.textContent = t("Assistant response ready");
      if (streaming && msg.entry.kind === "assistant") {
        renderRich(streaming.el, msg.entry.text);
        if (msg.entry.stopped) {
          const note = document.createElement("div");
          note.className = "stopped";
          note.textContent = t("(stopped)");
          streaming.el.appendChild(note);
        }
        if (msg.entry.disclosure) {
          const line = document.createElement("div");
          line.className = "chat-disclosure";
          line.textContent = msg.entry.disclosure;
          streaming.el.appendChild(line);
        }
        if (!msg.entry.text.trim() && !msg.entry.stopped) streaming.el.remove();
      } else if (msg.entry.kind === "assistant") {
        addAssistant(msg.entry.text, msg.entry.stopped, msg.entry.disclosure);
      }
      streaming = null;
      scrollDown();
      break;
    case "busy":
      kraty.feed({ type: "busy", busy: msg.busy });
      setBusy(msg.busy);
      break;
    case "servers":
      renderServers(msg.servers);
      break;
    case "assistantDefs":
      standingTokens = msg.defs.estimatedTokens;
      mcpManager.handle(msg);
      break;
    case "templateHints":
      showTemplateHints(msg.typed, msg.names);
      break;
    case "mcpManager":
    case "mcpTools":
    case "mcpError":
    case "mcpOpen":
    case "mcpSaved":
      mcpManager.handle(msg);
      break;
  }
});

post({ type: "chatReady" });
input.focus();
