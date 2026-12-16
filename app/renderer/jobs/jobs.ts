import "../localization";
import { t, translate } from "../../shared/i18n";
import type { JobsSnapshot, JobsToHost, KratosJob } from "../../main/ipc";
import { kratosStatusView } from "../chat/serverStatus";
import { glyph } from "../glyphs";
declare global {
  interface Window { jobsApi: { post(message: JobsToHost): void; onMessage(handler: (message: JobsSnapshot) => void): void } }
}
const api = window.jobsApi;
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const active = (j: KratosJob) => j.state === "queued" || j.state === "running";
let snapshot: JobsSnapshot;
let recovery: "installKratosRuntime" | "retryKratos" = "retryKratos";
el("refresh").onclick = () => api.post({ type: "refresh" });
el("hide").onclick = () => api.post({ type: "hide" });
el("recovery").onclick = () => api.post({ type: recovery });
el("cancel").onclick = () => { if (snapshot.selected) api.post({ type: "cancel", jobId: snapshot.selected }); };
document.addEventListener("keydown", (e) => { if (e.key === "Escape") api.post({ type: "hide" }); });
// The header's glyphs (buttons ship empty in index.html).
el("jobs-icon").innerHTML = glyph("listChecks");
el("refresh").innerHTML = glyph("refresh");
el("hide").innerHTML = glyph("x");
const rows = new Map<string, HTMLButtonElement>();
const runRows = new Map<string, HTMLDivElement>();
function renderRuns(state: JobsSnapshot): void {
  const section = el("runs-section");
  const runs = state.runs ?? [];
  section.hidden = runs.length === 0;
  const list = el("runs");
  const ids = new Set(runs.map((r) => `${r.source}:${r.id}`));
  for (const [key, row] of runRows) if (!ids.has(key)) { row.remove(); runRows.delete(key); }
  runs.forEach((run, index) => {
    const key = `${run.source}:${run.id}`;
    let row = runRows.get(key);
    if (!row) {
      row = document.createElement("div");
      row.className = "run-row";
      const label = document.createElement("span");
      label.className = "run-label";
      const meta = document.createElement("span");
      meta.className = "run-meta";
      const actions = document.createElement("span");
      actions.className = "run-actions";
      row.append(label, meta, actions);
      runRows.set(key, row);
    }
    const labelEl = row.children[0] as HTMLElement;
    const metaEl = row.children[1] as HTMLElement;
    const actionsEl = row.children[2] as HTMLElement;
    labelEl.textContent = run.label;
    metaEl.textContent = `${run.source === "queue" ? t("Queue") : t("Mesh")} · ${translate(run.state)}${run.detail ? ` · ${run.detail}` : ""}`;
    metaEl.className = `run-meta${run.active ? " active" : ""}`;
    const wanted = run.actions.map((a) => `${run.source}:${a}`);
    const have = [...actionsEl.children].map((b) => (b as HTMLElement).dataset.action ?? "");
    if (have.join("|") !== wanted.join("|")) {
      actionsEl.replaceChildren();
      for (const action of run.actions) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-secondary btn-sm";
        b.dataset.action = `${run.source}:${action}`;
        b.textContent = action === "cancel" ? t("Cancel") : action === "stop" ? t("Stop") : t("Review");
        b.addEventListener("click", () => api.post({
          type: "runAction", source: run.source, action,
          studyId: run.studyId, runId: run.runId, taskId: run.taskId, meshRunId: run.meshRunId,
        }));
        actionsEl.appendChild(b);
      }
    }
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
  });
}

function render(state: JobsSnapshot) {
  snapshot = state;
  const setup = kratosStatusView(state.servers);
  const count = state.jobs.filter(active).length + (state.runs ?? []).filter((r) => r.active).length;
  const notice = state.error || setup?.text || (state.loading && state.jobs.length === 0 ? t("Loading jobs…") : t("{0} active simulations", {0: count}));
  const status = state.stale ? t("Status unavailable — showing last known state. {0}", {0: notice}) : notice;
  if (el("status").textContent !== status) el("status").textContent = status;
  el<HTMLButtonElement>("refresh").disabled = state.loading || !!setup;
  el("recovery").hidden = !setup?.action;
  if (setup?.action) {
    recovery = setup.action;
    el("recovery").textContent = recovery === "installKratosRuntime" ? t("Install uv for KKSS") : t("Retry");
  }
  el("empty").hidden = state.jobs.length > 0 || state.loading || !!setup || !!state.error;
  const list = el("jobs");
  const ids = new Set(state.jobs.map((j) => j.job_id));
  for (const [id, row] of rows) if (!ids.has(id)) { row.remove(); rows.delete(id); }
  for (const [index, job] of state.jobs.entries()) {
    let row = rows.get(job.job_id);
    if (!row) {
      row = document.createElement("button"); row.className = "job";
      row.onclick = () => api.post({ type: "select", jobId: job.job_id });
      for (let i = 0; i < 4; i++) row.appendChild(document.createElement("span"));
      rows.set(job.job_id, row);
    }
    row.setAttribute("aria-pressed", String(state.selected === job.job_id));
    row.children[0].textContent = job.case_dir;
    row.children[1].textContent = job.job_id;
    const elapsed = job.elapsed_seconds ?? (job.started_at ? Math.max(0, (job.finished_at ?? Date.now() / 1000) - job.started_at) : undefined);
    row.children[2].textContent = `${translate(job.state)}${elapsed === undefined ? "" : ` · ${Math.round(elapsed)}s`}`;
    row.children[2].className = `state${active(job) ? " active" : ""}`;
    const progress = [];
    if (job.progress?.current_step !== undefined) progress.push(t("Step {0}", {0: job.progress.current_step}));
    if (job.progress?.current_time !== undefined) progress.push(t("Time {0}", {0: job.progress.current_time}));
    row.children[3].textContent = (progress.join(" · ") || (active(job) ? t("Waiting for progress…") : job.parameters_file))
      + (job.convergenceRecord === false ? ` · ${t("No convergence record")}` : "");
    // Preserve the focused button across polls instead of rebuilding the list.
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
  }
  const selected = state.jobs.find((j) => j.job_id === state.selected);
  renderRuns(state);
  el("details").hidden = !selected;
  el("selected-id").textContent = selected?.job_id ?? "";
  const noRecord = !!selected && selected.convergenceRecord === false;
  el("convergence-note").hidden = !noRecord;
  if (noRecord) {
    el("convergence-note").textContent = t("No convergence record: this run was driven by the Kratos server, whose analysis stage does not write the kkss-convergence monitor output — so there is no convergence evidence for it. A run started from the case's own MainKratos script (guided queue) does write one.");
  }
  el("log").textContent = state.log ?? t("Loading log…");
  el("log-error").textContent = state.logError ?? "";
  el("cancel-error").textContent = selected ? state.cancelErrors[selected.job_id] ?? "" : "";
  const cancelling = !!selected && state.cancelling.includes(selected.job_id);
  el<HTMLButtonElement>("cancel").disabled = !selected || !active(selected) || cancelling || state.stale || !!setup;
  el("cancel").textContent = cancelling ? t("Cancelling…") : t("Cancel simulation");
}
api.onMessage(render);
api.post({ type: "jobsReady" });
