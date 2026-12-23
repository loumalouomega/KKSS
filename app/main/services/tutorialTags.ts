/** Tags generated from each tutorial's case files (tools/tutorials/tags.mjs). */
import tags from "./tutorialTags.json";

export function tutorialTags(id: string): string[] {
  return (tags as Record<string, string[]>)[id] ?? [];
}
