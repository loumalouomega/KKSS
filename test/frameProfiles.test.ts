import { expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { sendFrameProfilesTo } from "../app/main/services/cadLoaders";
import { TOOL_ACCESS } from "../app/main/services/chat/toolPolicy";

it("loads model-relative FreeCAD profiles and surfaces skipped rows in the Frame form", async () => {
  const dir = await mkdtemp(join(tmpdir(), "kkss-frame-"));
  try {
    await writeFile(join(dir, "profiles.csv"), "IPE,local,H,55,100,4.1,5.7\nOther,slot,TSLOT,20,20");
    const posts: unknown[] = [];
    await sendFrameProfilesTo(["profiles.csv"], join(dir, "model.step"), msg => posts.push(msg));
    expect(posts[0]).toMatchObject({
      type: "frameProfiles",
      profiles: expect.arrayContaining([expect.objectContaining({ name: "local", section: "i", flangeMm: 5.7 })]),
      warnings: [expect.stringContaining("unsupported class TSLOT")],
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("classifies join reviews as read-only", () => {
  expect(TOOL_ACCESS.cad__frame_join_review).toBe("read");
});
