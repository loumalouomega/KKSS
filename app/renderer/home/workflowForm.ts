import { t } from "../../shared/i18n";

export interface WorkflowField {
  name: string;
  label: string;
  value?: string;
  optional?: boolean;
  choices?: readonly string[];
  multiline?: boolean;
  /** A tick box, on unless `value` is empty; reads back "1" or "". */
  checkbox?: boolean;
  /** A name/values table; reads back as JSON [{name, values}]. */
  table?: { rows: { name: string; values: string }[]; suggestions: readonly string[] };
  /** Text kept up to date below the field while the form is edited. */
  preview?: (values: Record<string, string>) => string;
}

/** Rows of name and values, with suggestions for the name; ten at most. */
function tableField(field: WorkflowField, caption: HTMLElement): HTMLElement {
  const box = document.createElement("div");
  box.className = "workflow-form-field workflow-form-wide";
  box.dataset.table = field.name;
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", field.label);
  const list = document.createElement("datalist");
  list.id = `workflow-names-${field.name}`;
  list.append(...field.table!.suggestions.map(name => new Option(name, name)));
  const rows = document.createElement("div");
  let made = 0;
  const add = (row = { name: "", values: "" }) => {
    const n = made++;
    const line = document.createElement("div");
    line.className = "sweep-row";
    const input = (part: "name" | "values", label: string) => {
      const el = document.createElement("input");
      el.className = "field"; el.value = row[part]; el.id = `workflow-input-${field.name}-${part}-${n}`;
      el.setAttribute("aria-label", `${label} ${n + 1}`); el.placeholder = label;
      return el;
    };
    const name = input("name", t("Name"));
    name.setAttribute("list", list.id);
    const remove = document.createElement("button");
    remove.type = "button"; remove.className = "btn-link"; remove.textContent = t("Remove");
    remove.addEventListener("click", () => { if (rows.children.length > 1) line.remove(); });
    line.append(name, input("values", t("Values: 1, 2, 3")), remove);
    rows.append(line);
  };
  for (const row of field.table!.rows) add(row);
  const more = document.createElement("button");
  more.type = "button"; more.className = "btn-link"; more.textContent = t("Add parameter");
  more.addEventListener("click", () => { if (rows.children.length < 10) add(); });
  box.append(caption, list, rows, more);
  return box;
}

/** One inline interaction at a time. Values remain mounted after a failed call. */
export class WorkflowForm {
  private panel = document.createElement("form");
  private fields = document.createElement("fieldset");
  private error = document.createElement("div");
  private submit = document.createElement("button");
  private cancel = document.createElement("button");
  private origin?: HTMLElement;
  private pending = false;
  private locked: HTMLElement[] = [];
  constructor(private container: HTMLElement, private context: () => string = () => "") {
    this.panel.id = "workflow-form";
    this.panel.className = "card workflow-form";
    this.panel.setAttribute("role", "dialog");
    this.panel.setAttribute("aria-modal", "true");
    this.panel.hidden = true;
    this.panel.noValidate = true;
    this.error.id = "workflow-form-error";
    this.error.setAttribute("role", "alert");
    this.submit.type = "submit"; this.submit.className = "btn btn-primary";
    this.cancel.type = "button"; this.cancel.className = "btn btn-secondary";
    this.cancel.textContent = t("Cancel");
    this.cancel.addEventListener("click", () => this.close());
    this.panel.addEventListener("keydown", event => {
      if (event.key === "Escape" && !this.pending) { event.preventDefault(); this.close(); }
    });
    this.container.append(this.panel);
  }
  open(title: string, fields: WorkflowField[], accept: (values: Record<string, string>) => void, detail = ""): void {
    if (this.pending || !this.panel.hidden) return;
    const context = this.context();
    this.origin = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.locked = [...this.container.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el !== this.panel && !el.inert);
    for (const el of this.locked) el.inert = true;
    const heading = document.createElement("h3"); heading.id = "workflow-form-title"; heading.textContent = title;
    this.panel.setAttribute("aria-labelledby", heading.id);
    const summary = document.createElement("p"); summary.className = "workflow-form-summary"; summary.textContent = detail; summary.hidden = !detail;
    this.container.classList.add("workflow-editing");
    this.fields.className = fields.length >= 6 ? "workflow-form-grid" : "";
    this.fields.replaceChildren();
    for (const field of fields) {
      const label = document.createElement("label"); label.className = "workflow-form-field";
      if (field.multiline || field.name === "resultPath" || field.name === "region") label.classList.add("workflow-form-wide");
      const caption = document.createElement("span"); caption.textContent = field.label;
      if (field.table) { this.fields.append(tableField(field, caption)); continue; }
      const input = document.createElement(field.choices ? "select" : field.multiline ? "textarea" : "input");
      input.className = "field";
      input.name = field.name; input.id = `workflow-input-${field.name}`;
      if (field.checkbox && input instanceof HTMLInputElement) {
        input.type = "checkbox"; input.className = ""; input.checked = field.value !== "";
        label.classList.add("workflow-form-check");
        label.append(input, caption); this.fields.append(label);
        continue;
      }
      input.required = !field.optional;
      if (input instanceof HTMLSelectElement) for (const value of field.choices!) {
        const option = document.createElement("option"); option.value = value; option.textContent = value; input.append(option);
      }
      input.value = field.value ?? "";
      label.append(caption, input); this.fields.append(label);
    }
    const previews = fields.filter(field => field.preview).map(field => {
      const output = document.createElement("output");
      output.className = "workflow-form-preview workflow-form-wide";
      output.id = `workflow-preview-${field.name}`;
      const after = field.table ? this.fields.querySelector(`[data-table="${field.name}"]`)! : this.fields.querySelector(`[name="${field.name}"]`)!.parentElement!;
      after.after(output);
      return () => { output.textContent = field.preview!(this.read(fields)); };
    });
    const refresh = () => { for (const update of previews) update(); };
    this.fields.oninput = this.fields.onchange = refresh;
    this.fields.onclick = event => { if ((event.target as HTMLElement).tagName === "BUTTON") refresh(); };
    refresh();
    this.submit.textContent = title;
    const actions = document.createElement("div"); actions.className = "workflow-actions"; actions.append(this.submit, this.cancel);
    this.panel.replaceChildren(heading, summary, this.fields, this.error, actions);
    this.error.textContent = ""; this.setBusy(false); this.panel.hidden = false;
    this.panel.onsubmit = event => {
      event.preventDefault(); if (this.pending) return;
      this.error.textContent = "";
      if (context !== this.context()) { this.fail(t("The project changed. Cancel and reopen this form.")); return; }
      const values = this.read(fields);
      for (const field of fields) {
        if (field.optional || field.checkbox || field.table || values[field.name]) continue;
        this.fail(t("Enter a value for {0}.", {0: field.label}));
        this.fields.querySelector<HTMLElement>(`[name="${field.name}"]`)!.focus();
        return;
      }
      try { accept(values); } catch (error) { this.fail(error instanceof Error ? error.message : String(error)); }
    };
    (this.fields.querySelector<HTMLElement>("input, select, textarea") ?? this.submit).focus();
    this.panel.scrollIntoView({ block: "nearest" });
  }
  private read(fields: WorkflowField[]): Record<string, string> {
    return Object.fromEntries(fields.map(field => {
      if (field.table) return [field.name, JSON.stringify([...this.fields.querySelectorAll(`[data-table="${field.name}"] .sweep-row`)].map(row => {
        const [name, list] = row.querySelectorAll("input");
        return { name: name!.value, values: list!.value };
      }))];
      const input = this.fields.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${field.name}"]`)!;
      return [field.name, field.checkbox ? ((input as HTMLInputElement).checked ? "1" : "") : input.value.trim()];
    }));
  }
  setBusy(value: boolean): void {
    this.pending = value; this.fields.disabled = value; this.submit.disabled = value; this.cancel.disabled = value;
    this.panel.setAttribute("aria-busy", String(value));
  }
  fail(message: string): void { this.setBusy(false); this.error.textContent = message; }
  close(): void {
    if (this.pending || this.panel.hidden) return;
    this.panel.hidden = true;
    this.container.classList.remove("workflow-editing");
    for (const el of this.locked) el.inert = false;
    this.locked = [];
    this.origin?.focus();
  }
  complete(): void { this.setBusy(false); this.close(); }
}
