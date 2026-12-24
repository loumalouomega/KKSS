/**
 * Dotted paths into case settings. A number steps into an existing list item,
 * so loads, supports and materials can be named ("assignments.2.values.value").
 */
export const SETTING_PATH = /^[A-Za-z][A-Za-z0-9_]*(\.([A-Za-z][A-Za-z0-9_]*|\d+))*$/;

const has = (holder: unknown, key: string): holder is Record<string, unknown> =>
  !!holder && typeof holder === "object" && (!Array.isArray(holder) || /^\d+$/.test(key)) && Object.prototype.hasOwnProperty.call(holder, key);

/** Where an existing value sits, or undefined. Nothing is ever created. */
export function settingSlot(root: unknown, path: string): { holder: Record<string, unknown>; key: string } | undefined {
  const keys = path.split(".");
  let current = root;
  for (const key of keys.slice(0, -1)) {
    if (!has(current, key)) return undefined;
    current = current[key];
  }
  const key = keys[keys.length - 1]!;
  return has(current, key) ? { holder: current, key } : undefined;
}
