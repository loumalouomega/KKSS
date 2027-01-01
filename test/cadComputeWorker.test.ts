/** The worker finds kernel functions by name: a clash or a missing name only shows when the app runs. */
import * as fs from "node:fs";
import { expect, it, vi } from "vitest";

vi.mock("node:worker_threads", async (real) => ({ ...(await real<typeof import("node:worker_threads")>()), parentPort: { on: () => undefined, postMessage: () => undefined } }));

it("loads without two modules sharing a name, and answers every call the client makes", async () => {
  const { api } = await import("../app/main/cadCompute.worker");
  const asked = [...fs.readFileSync("app/main/cadComputeClient.ts", "utf8").matchAll(/rpc<[^(]*>\("(\w+)"\)/g)].map((m) => m[1]);
  expect(asked.length).toBeGreaterThan(50);
  expect(asked.filter((name) => !api[name])).toEqual([]);
});
