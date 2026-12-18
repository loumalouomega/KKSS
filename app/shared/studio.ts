export type Root = { path: string; uri: string; vault: boolean };
export type Profile = {
  name: string;
  build: string;
  install: string;
  config: string;
  generator: string;
  compiler: string;
  python: string;
  applications: string;
  options: string;
  jobs: number;
  program: string;
  args: string;
  preset: string;
  env: string;
};
export const defaults: Profile = {
  name: "Release",
  build: "build/Release",
  install: "bin/Release",
  config: "Release",
  generator: "",
  compiler: "",
  python: "",
  applications: "",
  options: "[]",
  jobs: 2,
  program: "",
  args: "[]",
  preset: "",
  env: "{}",
};
export const tasks = [
  "Configure",
  "Build",
  "Install",
  "Verify",
  "Use build",
  "Build and run",
  "Run Python",
  "List tests",
  "Test",
  "Retry failed",
  "LaTeX",
  "PDF",
  "DOCX",
  "HTML",
  "TeX",
  "Check tools",
] as const;
export type Task = (typeof tasks)[number];
export type StudioRequest = {
  action:
    | "session"
    | "add"
    | "vault"
    | "remove"
    | "list"
    | "read"
    | "write"
    | "create"
    | "folder"
    | "move"
    | "trash"
    | "search"
    | "notes"
    | "checkpoint"
    | "remember"
    | "profile"
    | "task"
    | "stop"
    | "debug"
    | "dap"
    | "lsp"
    | "send"
    | "git"
    | "experiment"
    | "context"
    | "exportNote"
    | "allow"
    | "doi"
    | "queries"
    | "saveQuery"
    | "deleteQuery";
  driverRoot?: string;
  root?: string;
  file?: string;
  value?: string;
  hash?: string;
  profile?: Profile;
  task?: Task;
  tabs?: string[];
  name?: string;
  query?: string;
};
export type StudioEvent = { channel: string; data: string };
export type Hit = { file: string; line: number; text: string };
export type VaultPropertyValue = string | number | boolean | string[];
export type VaultAttachmentRef = { target: string; kind: "embed" | "link"; resolved?: string; exists?: boolean };
export type SavedVaultQuery = { name: string; query: string };
export type Note = {
  file: string;
  links: string[];
  tags: string[];
  keys: string[];
  /** Metadata from the incremental vault index; older/scan notes may omit these. */
  title?: string;
  aliases?: string[];
  properties?: Record<string, VaultPropertyValue>;
  headings?: string[];
  attachments?: VaultAttachmentRef[];
  unread?: boolean;
  backlinks?: string[];
};
export function links(text: string) {
  return [...text.matchAll(/\[\[([^\]|#\n]+)(?:[^\]\n]*)\]\]/g)].map((m) => m[1].trim());
}
export function lookup(files: string[], name: string) {
  const target = name.toLowerCase();
  const matches = files.filter((f) =>
    [target, target + ".md"].some((key) => f.toLowerCase() === key || f.toLowerCase().endsWith("/" + key)),
  );
  return (
    matches.find((f) => f.toLowerCase() === target || f.toLowerCase() === target + ".md") ??
    (matches.length === 1 ? matches[0] : undefined)
  );
}

/** Change only unambiguous wiki targets. Preserve embeds, fragments and labels. */
export function retarget(text: string, files: string[], old: string, next: string) {
  return text.replace(/\[\[([^\]|#\n]+)([^\]\n]*)\]\]/g, (full, key: string, rest: string) =>
    lookup(files, key.trim()) === old
      ? "[[" + (key.endsWith(".md") ? next : next.replace(/\.md$/i, "")) + rest + "]]"
      : full,
  );
}
