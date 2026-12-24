import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { preflightRows } from "../app/main/services/workflows/planAdvice";
import { fileRevision, reference } from "../app/main/services/workflows/project";
import type { Study } from "../app/main/services/workflows/contracts";

describe("pre-solve check over sweep rows", () => {
  it("names the row that breaks the case, and keeps an unrun check incomplete", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "rows-")), file = path.join(root, "m.mdpa");
    await fs.writeFile(file, "Begin Nodes\n1 0 0 0\nEnd Nodes\nBegin SubModelPart fixed\nBegin SubModelPartNodes\n1\nEnd SubModelPartNodes\nEnd SubModelPart\n");
    const mesh = reference(root, file, await fileRevision(file));
    const row = (name: string, smpPath: string) => ({ id: name, name, mesh, caseSettings: { problemtypeId: "fluid", values: {}, assignments: [{ conditionId: "noslip", smpPath }] } }) as unknown as Study;
    const result = await preflightRows(root, [row("one", "fixed"), row("two", "fixed"), row("three", "gone")]);
    expect(result?.status).toBe("blocked");
    expect(result?.blocking).toEqual([expect.stringMatching(/^three: Region "gone"/)]);
    const none = await preflightRows(root, [{ ...row("one", "fixed"), mesh: null } as unknown as Study]);
    expect(none?.status).toBe("incomplete");
  });
});
