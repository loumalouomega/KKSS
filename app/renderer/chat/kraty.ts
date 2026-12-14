/**
 * Kraty's DOM half: draws the face once, then only flips data-attributes that
 * chat.css keys on (the page's CSP allows no `style=`). Presentation only —
 * see kratyCore.ts. Off unless Settings ▸ LLM Assistant ▸ Kraty is on.
 */
import { t } from "../../shared/i18n";
import { BUBBLE_KEYS, EXPRESSIONS, INITIAL_SIGNALS, reduceSignals, stateOf } from "./kratyCore";
import type { KratyEvent, KratySignals, KratyState } from "./kratyCore";

const SVG = `
<svg viewBox="0 0 64 64" width="46" height="46" aria-hidden="true" focusable="false">
  <g transform="rotate(5 30 32)"><g class="k-body">
    <g class="k-block">
      <polygon class="k-face k-side" points="10,8 10,30 4,35 4,13" />
      <polygon class="k-face k-side" points="10,30 32,30 26,35 4,35" />
      <polygon class="k-face k-side" points="32,30 32,52 26,57 26,35" />
      <polygon class="k-face k-side" points="32,52 54,52 48,57 26,57" />
      <polygon class="k-face" points="10,8 32,8 32,30 10,30" />
      <polygon class="k-face" points="32,8 54,8 54,30 32,30" />
      <polygon class="k-face" points="32,30 54,30 54,52 32,52" />
      <line class="k-fan" x1="32" y1="30" x2="54" y2="52" /><line class="k-fan" x1="32" y1="30" x2="43" y2="52" />
    </g>
    <g class="k-brows k-stroke">
      <g class="k-brow-flat"><path d="M17 13Q21 11 25 12 M39 12Q43 11 47 13" /></g>
      <g class="k-brow-raised"><path d="M17 13Q20 10 25 11 M39 11Q44 10 47 13" /></g>
      <g class="k-brow-furrowed"><path d="M16 11Q21 11 26 14 M38 14Q43 11 48 11" /></g>
      <g class="k-brow-worried"><path d="M16 14Q22 14 25 10.5 M39 10.5Q42 14 48 14" /></g>
    </g>
    <g class="k-eyes">
      <g class="k-eye-open k-eye-wide k-eye-worried k-blink">
        <rect x="16" y="15" width="10" height="12" rx="5" />
        <rect x="38" y="15" width="10" height="12" rx="5" />
        <g class="k-pupils">
          <ellipse cx="21" cy="21" rx="3.1" ry="4" />
          <ellipse cx="43" cy="21" rx="3.1" ry="4" />
          <circle cx="20" cy="19.5" r="1.15" />
          <circle cx="42" cy="19.5" r="1.15" />
        </g>
      </g>
      <g class="k-eye-closed k-stroke"><path d="M16 21Q21 24 26 21 M38 21Q43 24 48 21" /></g>
      <g class="k-eye-happy k-stroke"><path d="M16 23C18 17 24 17 26 23 M38 23C40 17 46 17 48 23" /></g>
    </g>
    <g class="k-mouth">
      <path class="k-mouth-smile" d="M36 38Q43 43 50 37C49 45 38 46 36 38Z" />
      <rect class="k-mouth-flat" x="38" y="40" width="10" height="2.6" rx="1.3" />
      <ellipse class="k-mouth-small" cx="43" cy="41" rx="2.4" ry="2.8" />
      <path class="k-mouth-open" fill-rule="evenodd" d="M43 36a4 5 0 1 0 0 10a4 5 0 1 0 0-10 M43 38.5a1.7 2.5 0 1 0 0 5a1.7 2.5 0 1 0 0-5" />
      <path class="k-mouth-talk" d="M37 39C37 37 49 37 49 39C48 46 38 46 37 39Z" />
      <path class="k-mouth-frown" d="M37 45C37 37 49 37 49 45Q43 40 37 45Z" />
    </g>
  </g></g>
  <!-- Pixel gestures occupy the missing fourth cell of the mark. -->
  <g class="k-cues">
    <g class="k-thought"><rect x="3" y="46" width="4" height="4" /><rect x="10" y="46" width="4" height="4" /><rect x="17" y="46" width="4" height="4" /></g>
    <path class="k-pencil" d="M4 55v-5l11-11 5 5-11 11z M12 42l5 5 M4 50l5 5" />
    <path class="k-gear" fill-rule="evenodd" d="M10 38h5v3l3 2 3-1 2 4-3 2v3l2 2-3 3-3-2-2 1v3H9v-3l-2-2-3 1-2-4 3-2v-3l-2-2 3-3 3 2 1-1z M9 45v6h6v-6z" />
    <path class="k-alert" d="M10 38h6v11h-6z M10 52h6v5h-6z" />
    <path class="k-stars" d="M10 38h4v5h5v4h-5v5h-4v-5H5v-4h5z M3 52h4v4H3z M18 36h3v3h-3z" />
    <path class="k-cross" d="M5 43l3-3 5 5 5-5 3 3-5 5 5 5-3 3-5-5-5 5-3-3 5-5z" />
  </g>
</svg>`;

/** How long "Done" lingers before Kraty settles back to idle. */
const FINISHED_MS = 4000;
const LOOK_MIN_MS = 4000;
const LOOK_SPAN_MS = 6000;

export class Kraty {
  private signals: KratySignals = INITIAL_SIGNALS;
  private enabled = false;
  private shown: KratyState | null = null;
  private finishedTimer: number | undefined;
  private lookTimer: number | undefined;
  private readonly face: HTMLElement;
  private readonly bubble: HTMLElement;

  constructor(private readonly root: HTMLElement) {
    this.root.setAttribute("aria-hidden", "true");
    this.face = document.createElement("div");
    this.face.className = "kraty-face";
    this.face.innerHTML = SVG;
    this.bubble = document.createElement("div");
    this.bubble.className = "kraty-bubble";
    this.root.append(this.face, this.bubble);
    // The loop stops while the sidebar is hidden.
    document.addEventListener("visibilitychange", () => this.schedule());
    this.apply();
  }

  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    this.root.hidden = !on;
    this.shown = null;
    this.apply();
  }

  feed(event: KratyEvent): void {
    this.signals = reduceSignals(this.signals, event);
    this.apply();
  }

  private apply(): void {
    const state = stateOf(this.signals);
    if (state !== "finished") window.clearTimeout(this.finishedTimer);
    if (this.enabled && state !== this.shown) {
      this.shown = state;
      const x = EXPRESSIONS[state];
      const d = this.root.dataset;
      d.state = state;
      d.eyes = x.eyes;
      d.brows = x.brows;
      d.mouth = x.mouth;
      const key = BUBBLE_KEYS[state];
      this.bubble.textContent = key ? t(key) : "";
      this.bubble.hidden = !key;
      if (state === "finished") {
        this.finishedTimer = window.setTimeout(() => {
          this.signals = { ...this.signals, finished: false };
          this.apply();
        }, FINISHED_MS);
      }
    }
    this.schedule();
  }

  /** Occasional look-around; paused when disabled or the page is hidden. */
  private schedule(): void {
    window.clearTimeout(this.lookTimer);
    const live = this.enabled && !document.hidden;
    this.root.classList.toggle("paused", !live);
    if (!live || this.shown !== "idle" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      delete this.root.dataset.look;
      return;
    }
    this.lookTimer = window.setTimeout(() => {
      const dir = ["left", "right", "center"][Math.floor(Math.random() * 3)];
      this.root.dataset.look = dir;
      this.schedule();
    }, LOOK_MIN_MS + Math.random() * LOOK_SPAN_MS);
  }
}
