import { describe, expect, it } from "vitest";
import {
  runCaptureFocusedView, runFocusedViewCatalogue, runInvokeFocusedViewCommand,
  type CapturableContents, type CapturableImage, type FocusedCadHost, type FocusedMeshHost,
} from "../app/main/services/focusedView";

function image(width: number): CapturableImage {
  return {
    getSize: () => ({ width }),
    resize: (size) => image(size.width),
    toPNG: () => Buffer.from(`PNG@${width}`),
  };
}

function contents(width: number): CapturableContents {
  return { isDestroyed: () => false, capturePage: async () => image(width) };
}

describe("runCaptureFocusedView", () => {
  const base = {
    snapshotEnabled: () => true,
    focusedMode: () => "cad" as const,
    hostContents: () => contents(800),
    hostFile: () => "/m/a.stp",
  };

  it("small views pass through unresized; wide views downscale to 1024", async () => {
    const small = await runCaptureFocusedView(base);
    expect(small).toEqual({ data: Buffer.from("PNG@800").toString("base64"), mimeType: "image/png", mode: "cad", file: "/m/a.stp" });

    const wide = await runCaptureFocusedView({ ...base, hostContents: () => contents(2000) });
    expect(wide.data).toBe(Buffer.from("PNG@1024").toString("base64"));
  });

  it("disabled setting and missing/destroyed views refuse by name", async () => {
    await expect(runCaptureFocusedView({ ...base, snapshotEnabled: () => false })).rejects.toThrow("turned off");
    await expect(runCaptureFocusedView({ ...base, focusedMode: () => undefined })).rejects.toThrow("No focused CAD or mesh view");
    await expect(runCaptureFocusedView({ ...base, hostContents: () => undefined })).rejects.toThrow("No focused CAD or mesh view");
    await expect(runCaptureFocusedView({
      ...base,
      hostContents: () => ({ isDestroyed: () => true, capturePage: async () => image(1) }),
    })).rejects.toThrow("No focused CAD or mesh view");
  });
});

function cadHost(over: Partial<FocusedCadHost> = {}): FocusedCadHost {
  return {
    requestCommandCatalogue: async () => [{ id: "zoom-fit", title: "Zoom fit", category: "View", available: true }],
    selectionSummary: () => undefined,
    zoomToSelection: () => {},
    runViewCommand: async (id) => ({ ok: true, reason: id }),
    ...over,
  };
}
function meshHost(over: Partial<FocusedMeshHost> = {}): FocusedMeshHost {
  return {
    viewCommandCatalogue: () => [{ id: "reset-view", title: "Reset", category: "View", available: true }],
    invokeViewCommand: async (id, args) => ({ sent: true, reason: `${id}:${JSON.stringify(args ?? null)}` }),
    ...over,
  };
}

describe("runFocusedViewCatalogue", () => {
  it("cad round-trip gains zoomToSelection only with a selection", async () => {
    const noSel = await runFocusedViewCatalogue({
      focusedMode: () => "cad", cadHost: () => cadHost(), meshHost: () => undefined,
    });
    expect(noSel.entries.map((e) => e.id)).toEqual(["zoom-fit"]);

    const withSel = await runFocusedViewCatalogue({
      focusedMode: () => "cad",
      cadHost: () => cadHost({ selectionSummary: () => ({ counts: { face: 2 } }) }),
      meshHost: () => undefined,
    });
    expect(withSel.entries.map((e) => e.id)).toEqual(["zoom-fit", "zoomToSelection"]);
  });

  it("mesh returns its catalogue; missing hosts and modes refuse by name", async () => {
    const mesh = await runFocusedViewCatalogue({
      focusedMode: () => "mesh", cadHost: () => undefined, meshHost: () => meshHost(),
    });
    expect(mesh).toEqual({ mode: "mesh", entries: [{ id: "reset-view", title: "Reset", category: "View", available: true }] });

    await expect(runFocusedViewCatalogue({
      focusedMode: () => "cad", cadHost: () => undefined, meshHost: () => meshHost(),
    })).rejects.toThrow("No CAD document is open");
    await expect(runFocusedViewCatalogue({
      focusedMode: () => "mesh", cadHost: () => cadHost(), meshHost: () => undefined,
    })).rejects.toThrow("No mesh document is open");
    await expect(runFocusedViewCatalogue({
      focusedMode: () => undefined, cadHost: () => cadHost(), meshHost: () => meshHost(),
    })).rejects.toThrow("No focused CAD or mesh view is available.");
  });
});

describe("runInvokeFocusedViewCommand", () => {
  it("cad zoomToSelection is host-direct; other ids round-trip", async () => {
    let zoomed = 0;
    const host = cadHost({ zoomToSelection: () => { zoomed++; } });
    const deps = { focusedMode: () => "cad" as const, cadHost: () => host, meshHost: () => undefined };
    expect(await runInvokeFocusedViewCommand(deps, "zoomToSelection")).toEqual({ sent: true });
    expect(zoomed).toBe(1);
    expect(await runInvokeFocusedViewCommand(deps, "zoom-fit")).toEqual({ ok: true, reason: "zoom-fit" });
  });

  it("mesh delegates with args; missing mode/host refuse", async () => {
    const deps = { focusedMode: () => "mesh" as const, cadHost: () => undefined, meshHost: () => meshHost() };
    expect(await runInvokeFocusedViewCommand(deps, "reset-view", { hard: true }))
      .toEqual({ sent: true, reason: 'reset-view:{"hard":true}' });
    await expect(runInvokeFocusedViewCommand(
      { focusedMode: () => undefined, cadHost: () => cadHost(), meshHost: () => meshHost() }, "x",
    )).rejects.toThrow("No focused CAD or mesh view is available.");
  });
});
