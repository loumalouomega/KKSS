import "../localization";
import { t } from "../../shared/i18n";
/** License dialog renderer — one init message (version + license text). */
import type { LicenseInit } from "../../main/ipc";

declare global {
  interface Window {
    licenseApi: {
      post(message: unknown): void;
      onInit(handler: (init: unknown) => void): void;
    };
  }
}

const api = window.licenseApi;
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const subtitle = byId<HTMLElement>("subtitle");
const textEl = byId<HTMLElement>("license-text");
const noticesEl = byId<HTMLElement>("notices-panel");
const tabOwn = byId<HTMLButtonElement>("tab-own");
const tabNotices = byId<HTMLButtonElement>("tab-notices");

function showTab(which: "own" | "notices"): void {
  const own = which === "own";
  tabOwn.classList.toggle("active", own);
  tabOwn.setAttribute("aria-selected", String(own));
  tabNotices.classList.toggle("active", !own);
  tabNotices.setAttribute("aria-selected", String(!own));
  textEl.hidden = !own;
  noticesEl.hidden = own;
}

tabOwn.addEventListener("click", () => showTab("own"));
tabNotices.addEventListener("click", () => showTab("notices"));

subtitle.textContent = t("Full license text, as shipped with this build (version {0}).", {
  0: "…",
});
api.onInit((raw) => {
  const init = raw as LicenseInit;
  subtitle.textContent = t(
    "Full license text, as shipped with this build (version {0}).",
    { 0: init.version },
  );
  textEl.textContent = init.text;
  const notices = init.notices ?? [];
  tabNotices.textContent = `${t("Third-party notices")} (${notices.length})`;
  noticesEl.replaceChildren();
  if (!notices.length) {
    const empty = document.createElement("p");
    empty.className = "notice-empty";
    empty.textContent = t("No third-party notice files found in this build.");
    noticesEl.append(empty);
  } else {
    for (const n of notices) {
      const details = document.createElement("details");
      details.className = "notice-item";
      const summary = document.createElement("summary");
      summary.textContent = `${n.component} (${n.version}) — ${n.path}`;
      const pre = document.createElement("pre");
      pre.className = "notice-body";
      pre.textContent = n.text;
      details.append(summary, pre);
      noticesEl.append(details);
    }
  }
});

byId("close-btn").addEventListener("click", () => api.post({ type: "close" }));
