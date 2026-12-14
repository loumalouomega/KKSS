import { t } from "../../shared/i18n";
import { logMessage, progress } from "./outputBus";
/**
 * Toast + cancellable-progress notifications, rendered by the shell toolbar
 * renderer. Replaces vscode.window.show*Message (non-blocking form) and
 * withProgress. Blocking message boxes (with buttons) use Electron's native
 * dialog instead — see vscodeShim.ts.
 */
let sendShell: (message: unknown) => void = () => {};
let nextId = 1;
/** Toast id → callback fired when its button is clicked in the shell. */
const buttonWaiters = new Map<number, (button: string | undefined) => void>();

export function configureNotifications(sender: (message: unknown) => void): void {
  sendShell = sender;
}

/** Wire-up for the shell's `toastButton` message (index.ts). */
export function handleToastButton(id: number, button: string): void {
  const waiter = buttonWaiters.get(id);
  if (waiter) {
    buttonWaiters.delete(id);
    waiter(button);
  }
}

const ACTION_TOAST_MS = 15_000;

/** A single button on a toast. Such a toast stays until dismissed or clicked. */
export interface ToastAction {
  label: string;
  run: () => void;
}

export function toast(kind: "info" | "warning" | "error", text: string, action?: ToastAction): void {
  // Every toast also lands in the Output panel's Messages tab, so what flashed
  // past in the corner can be read back.
  logMessage(kind === "warning" ? "warn" : kind, "app", text);
  const id = nextId++;
  if (!action) {
    sendShell({ type: "toast", id, kind, text });
    return;
  }
  // The shell never auto-removes a toast that has buttons and removes nothing
  // on click, so main retires it — on click, or after ACTION_TOAST_MS.
  const retire = () => {
    clearTimeout(timer);
    buttonWaiters.delete(id);
    sendShell({ type: "toastUpdate", id, done: true });
  };
  const timer = setTimeout(retire, ACTION_TOAST_MS);
  timer.unref?.();
  buttonWaiters.set(id, () => {
    action.run();
    retire();
  });
  sendShell({ type: "toast", id, kind, text, buttons: [action.label] });
}

/**
 * Persistent multi-button notification (stays until one of its buttons is
 * clicked). Used for dirty-document external change prompts.
 */
export function persistentToast(
  kind: "info" | "warning" | "error",
  text: string,
  actions: ToastAction[]
): () => void {
  logMessage(kind === "warning" ? "warn" : kind, "app", text);
  const id = nextId++;
  const retire = () => {
    buttonWaiters.delete(id);
    sendShell({ type: "toastUpdate", id, done: true });
  };
  buttonWaiters.set(id, (clicked) => {
    const match = actions.find((a) => a.label === clicked);
    match?.run();
    retire();
  });
  sendShell({ type: "toast", id, kind, text, buttons: actions.map((a) => a.label) });
  return retire;
}

export interface ProgressToast {
  report(text: string): void;
  done(): void;
  onCancel(cb: () => void): void;
}

export function progressToast(text: string, cancellable: boolean): ProgressToast {
  const id = nextId++;
  sendShell({ type: "toast", id, kind: "progress", text, buttons: cancellable ? [t("Cancel")] : [] });
  let cancelCb: (() => void) | undefined;
  if (cancellable) {
    buttonWaiters.set(id, () => cancelCb?.());
  }
  // The Progress tab mirrors every progress toast (installs, downloads,
  // withProgress from the viewers) and can cancel the cancellable ones too.
  let cancelled = false;
  const tracked = progress.begin({
    source: "app",
    label: text,
    cancel: cancellable ? () => { cancelled = true; cancelCb?.(); } : undefined,
  });
  return {
    report: (t: string) => {
      if (t) progress.update(tracked, { label: t });
      sendShell({ type: "toastUpdate", id, text: t });
    },
    done: () => {
      buttonWaiters.delete(id);
      progress.finish(tracked, cancelled ? "cancelled" : "done");
      sendShell({ type: "toastUpdate", id, done: true });
    },
    onCancel: (cb: () => void) => {
      cancelCb = cb;
    },
  };
}
