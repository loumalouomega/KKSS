import { describe, expect, it } from "vitest";
import {
  planSelectiveTransfer,
  selectiveTransferTool,
  type SelectiveTransferOptions,
  type TransferArtifactInput,
} from "../app/main/services/workflows/selectiveTransfer";

function artifacts(): TransferArtifactInput[] {
  return [
    {
      id: "model", kind: "model", path: "case/model.stl", sizeBytes: 1000, digest: "d-model",
      chunks: [{ index: 0, sizeBytes: 400, digest: "m0" }, { index: 1, sizeBytes: 600, digest: "m1" }],
    },
    {
      id: "scalar", kind: "scalarHistory", path: "results/history.json", sizeBytes: 500, digest: "d-scalar",
      chunks: [{ index: 0, sizeBytes: 200, digest: "s0" }, { index: 1, sizeBytes: 300, digest: "s1" }],
    },
    {
      id: "step-05", kind: "timeStep", path: "results/step_0.5.vtu", sizeBytes: 1000, digest: "d-step05", timeStep: 0.5,
      chunks: [{ index: 0, sizeBytes: 1000, digest: "p0" }],
    },
    {
      id: "step-10", kind: "timeStep", path: "results/step_1.0.vtu", sizeBytes: 2000, digest: "d-step10", timeStep: 1.0,
      available: false, unavailableReason: "step 1.0 was not written",
      chunks: [{ index: 0, sizeBytes: 1000, digest: "q0" }, { index: 1, sizeBytes: 1000, digest: "q1" }],
    },
    { id: "full", kind: "fullField", path: "results/full.vtu", sizeBytes: 50000, digest: "d-full" },
  ];
}

describe("selective result transfer planning", () => {
  it("selects model/scalar/chosen time steps, reports partial availability and budgets, and previews disk/cleanup without executing", () => {
    const base: SelectiveTransferOptions = {
      transferId: "tx-1",
      revision: "rev-1",
      artifacts: artifacts(),
      request: {
        includeModel: true, includeScalarHistory: true, timeSteps: [0.5, 1.0],
        maxBytes: 10000, quotaBytes: 5000, destinationFreeBytes: 6000,
      },
    };
    const blocked = planSelectiveTransfer({ ...base, request: { ...base.request, allowPartial: false } });
    expect(blocked.version).toBe(1);
    expect(blocked.transferId).toBe("tx-1");
    expect(blocked.selection.selectedIds).toEqual(["model", "scalar", "step-05", "step-10"]);
    expect(blocked.selection.unselectedIds).toEqual(["full"]);
    expect(blocked.selection.selectedArtifacts.map(item => [item.id, item.chunkCount, item.timeStep])).toEqual([
      ["model", 2, null], ["scalar", 2, null], ["step-05", 1, 0.5],
    ]);
    expect(blocked.selection.missingRequested).toEqual({ model: false, scalarHistory: false, fullFields: false, timeSteps: [] });
    expect(blocked.availability).toEqual({
      allowPartial: false,
      hasUnavailable: true,
      unavailableArtifacts: [{ id: "step-10", kind: "timeStep", path: "results/step_1.0.vtu", reason: "step 1.0 was not written" }],
      proceedsWithAvailable: false,
      excludedUnavailableIds: ["step-10"],
    });
    expect(blocked.resume).toMatchObject({
      attempted: false, transferId: null, resumeSourceRevision: null, sourceReplaced: false, canResume: false,
      restartRequired: false, receivedCount: 0, verifiedCount: 0, corruptCount: 0, staleCount: 0, unrelatedCount: 0,
      verifiedBytes: 0, verifiedChunks: [], corruptChunks: [], staleChunks: [], missingChunks: expect.any(Array), unrelatedChunks: [],
    });
    expect(blocked.resume.missingChunks).toHaveLength(5);
    expect(blocked.resume.chunkStatus.every(chunk => chunk.status === "missing")).toBe(true);
    expect(blocked.totals).toEqual({
      selectedCount: 3, totalBytes: 2500, verifiedBytes: 0, remainingTransferBytes: 2500,
      percentVerified: null, cleanupBytes: 0, diskEstimate: { stagingBytes: 2500, finalBytes: 2500, peakBytes: 2500 },
    });
    expect(blocked.budget).toEqual({
      selectedBytes: 2500, remainingTransferBytes: 2500, maxBytes: 10000, quotaBytes: 5000, destinationFreeBytes: 6000,
      withinMaxBytes: true, withinQuota: true, withinFreeSpace: true, freeAfterBytes: 3500, peakDiskBytes: 2500,
    });
    expect(blocked.destination.stagingPath).toBe(".kkss/transfer-staging");
    expect(blocked.destination.existingFileChecks.map(check => [check.path, check.status])).toEqual([
      ["case/model.stl", "absent"], ["results/history.json", "absent"], ["results/step_0.5.vtu", "absent"],
    ]);
    expect(blocked.destination.conflicts).toEqual([]);
    expect(blocked.finalization).toMatchObject({
      atomic: true, ready: false, mixedRevisionBlocked: false, incompleteChunkCount: 5,
    });
    expect(blocked.finalization.blockedReasons).toEqual([
      'Selected artifact(s) are unavailable and request.allowPartial is false: step-10 (step 1.0 was not written).',
      "Transfer has not started; finalization is available only after every chunk is verified and the source revision matches.",
      "5 chunk(s) are missing or unverified (0 corrupt, 0 stale).",
    ]);
    expect(blocked.status).toBe("blocked");
    expect(blocked).toMatchObject({ executionAllowed: false, finalized: false, openedAsComplete: false });
    expect(blocked.findings).toContain('1 selected artifact(s) are unavailable: step-10 (step 1.0 was not written); request.allowPartial is false, so the transfer is blocked.');
    expect(blocked.findings).toContain('Selective transfer "tx-1" for source revision "rev-1": selected 3 available artifact(s), 2500 bytes; fresh plan, no transfer progress supplied.');

    const allowed = planSelectiveTransfer({ ...base, request: { ...base.request, allowPartial: true } });
    expect(allowed.availability).toMatchObject({ allowPartial: true, proceedsWithAvailable: true, excludedUnavailableIds: ["step-10"] });
    expect(allowed.totals.selectedCount).toBe(3);
    expect(allowed.status).toBe("planned");
    expect(allowed.finalization.reason).toBe("Finalization is not ready: no transfer progress has been supplied yet.");
    expect(allowed.findings.some(finding => finding.includes("request.allowPartial permits proceeding with the available subset"))).toBe(true);
    expect(allowed.formula).toMatch(/percentVerified = verifiedBytes\/totalBytes × 100/);
    expect(allowed.assumptions.join(" ")).toMatch(/Budget checks compare total selected bytes/);
    expect(allowed.exclusions.join(" ")).toMatch(/No network protocol, chunk hashing/);
  });

  it("resumes verified chunks, rejects corrupt/unrelated chunks, and only finalizes atomically after every chunk verifies", () => {
    const base: SelectiveTransferOptions = {
      transferId: "tx-resume",
      revision: "rev-1",
      artifacts: artifacts(),
      request: { includeModel: true, includeScalarHistory: false, timeSteps: [0.5] },
    };
    const inProgress = planSelectiveTransfer({
      ...base,
      resumeFrom: {
        transferId: "tx-resume", sourceRevision: "rev-1",
        receivedChunks: [
          { artifactId: "model", index: 0, digest: "m0", actualDigest: "m0", sizeBytes: 400 },
          { artifactId: "model", index: 1, digest: "wrong", verified: true },
          { artifactId: "step-05", index: 0, digest: "p0", actualDigest: "p0", sizeBytes: 1000 },
          { artifactId: "model", index: 5, digest: "m5" },
        ],
      },
    });
    expect(inProgress.resume).toMatchObject({
      attempted: true, transferId: "tx-resume", resumeSourceRevision: "rev-1", sourceReplaced: false, canResume: true,
      restartRequired: false, receivedCount: 4, verifiedCount: 2, corruptCount: 1, staleCount: 0, unrelatedCount: 1,
      verifiedBytes: 1400,
    });
    expect(inProgress.resume.corruptChunks).toEqual([{
      artifactId: "model", index: 1, sizeBytes: 600, expectedDigest: "m1", receivedDigest: "wrong", status: "corrupt",
      reason: "Received digest wrong does not match expected chunk digest m1.",
    }]);
    expect(inProgress.resume.missingChunks.map(chunk => `${chunk.artifactId}:${chunk.index}:${chunk.status}`)).toEqual(["model:1:corrupt"]);
    expect(inProgress.resume.unrelatedChunks).toEqual([{
      artifactId: "model", index: 5, digest: "m5",
      reason: "Chunk index does not exist in the current artifact chunk manifest.",
    }]);
    expect(inProgress.totals).toEqual({
      selectedCount: 2, totalBytes: 2000, verifiedBytes: 1400, remainingTransferBytes: 600,
      percentVerified: 70, cleanupBytes: 600, diskEstimate: { stagingBytes: 2000, finalBytes: 2000, peakBytes: 2000 },
    });
    expect(inProgress.finalization.ready).toBe(false);
    expect(inProgress.finalization.incompleteChunkCount).toBe(1);
    expect(inProgress.finalization.reason).toBe("Finalization is not ready: 1 chunk(s) still need verified transfer.");
    expect(inProgress.finalization.cleanup).toEqual([
      {
        path: ".kkss/transfer-staging/model/chunk-1.part", artifactId: "model", index: 1, bytes: 600,
        reason: "Received digest wrong does not match expected chunk digest m1.",
      },
      {
        path: ".kkss/transfer-staging/model/chunk-5.part", artifactId: "model", index: 5, bytes: 0,
        reason: "Chunk index does not exist in the current artifact chunk manifest.",
      },
    ]);
    expect(inProgress.cleanupPlan).toMatchObject({ stagingPath: ".kkss/transfer-staging", bytes: 600 });
    expect(inProgress.status).toBe("in-progress");
    expect(inProgress.findings.some(finding => finding.includes("1 received chunk(s) failed verification and are not counted as progress"))).toBe(true);
    expect(inProgress.findings.some(finding => finding.includes("Cleanup preview lists 2 temporary/partial chunk file(s) (600 bytes)"))).toBe(true);

    const ready = planSelectiveTransfer({
      ...base,
      destination: {
        stagingPath: "staging/tx-resume",
        existingFiles: [{ path: "results/step_0.5.vtu", revision: "rev-1", digest: "d-step05", complete: true }],
      },
      resumeFrom: {
        transferId: "tx-resume", sourceRevision: "rev-1",
        receivedChunks: [
          { artifactId: "model", index: 0, digest: "m0" },
          { artifactId: "model", index: 1, digest: "m1" },
          { artifactId: "step-05", index: 0, digest: "p0" },
        ],
      },
    });
    expect(ready.resume).toMatchObject({ canResume: true, verifiedCount: 3, corruptCount: 0, missingChunks: [] });
    expect(ready.totals).toMatchObject({ totalBytes: 2000, verifiedBytes: 2000, remainingTransferBytes: 0, percentVerified: 100, cleanupBytes: 0 });
    expect(ready.destination.existingFileChecks).toEqual([
      { path: "results/step_0.5.vtu", status: "already-complete", reasons: [] },
      { path: "case/model.stl", status: "absent", reasons: [] },
    ]);
    expect(ready.finalization).toMatchObject({
      ready: true, mixedRevisionBlocked: false, incompleteChunkCount: 0, blockedReasons: [],
      reason: 'All 2 artifact(s) and every chunk match source revision "rev-1"; the staging directory can be atomically finalized.',
    });
    expect(ready.finalization.steps).toHaveLength(5);
    expect(ready.finalization.cleanup).toEqual([]);
    expect(ready.status).toBe("ready-to-finalize");
    expect(ready.executionAllowed).toBe(false);
    expect(ready.finalized).toBe(false);
    expect(ready.openedAsComplete).toBe(false);
  });

  it("refuses mixed revisions after source replacement and lists stale chunks for cleanup", () => {
    const report = planSelectiveTransfer({
      transferId: "tx-mixed",
      revision: "rev-2",
      artifacts: artifacts(),
      request: { includeModel: true, timeSteps: [0.5] },
      resumeFrom: {
        transferId: "tx-mixed", sourceRevision: "rev-1",
        receivedChunks: [
          { artifactId: "model", index: 0, digest: "m0" },
          { artifactId: "model", index: 1, digest: "m1" },
          { artifactId: "step-05", index: 0, digest: "p0" },
        ],
      },
    });
    expect(report.resume).toMatchObject({
      attempted: true, sourceReplaced: true, canResume: false, restartRequired: true,
      verifiedCount: 0, corruptCount: 0, staleCount: 3, verifiedBytes: 0,
    });
    expect(report.resume.staleChunks).toHaveLength(3);
    expect(report.resume.missingChunks).toEqual([]);
    expect(report.totals).toMatchObject({ totalBytes: 2000, verifiedBytes: 0, remainingTransferBytes: 2000, percentVerified: null, cleanupBytes: 2000 });
    expect(report.finalization).toMatchObject({
      ready: false, mixedRevisionBlocked: true, incompleteChunkCount: 3,
    });
    expect(report.finalization.blockedReasons).toContain('Source revision changed from "rev-1" to "rev-2" during an interrupted transfer; mixed revisions cannot open as complete and the transfer must restart from a clean staging directory.');
    expect(report.finalization.blockedReasons).toContain("Mixed revisions cannot open as complete: stale chunks from the replaced source are excluded and a clean restart is required.");
    expect(report.finalization.reason).toContain("mixed revisions cannot open as complete");
    expect(report.cleanupPlan.entries).toHaveLength(3);
    expect(report.status).toBe("blocked");
    expect(report.openedAsComplete).toBe(false);
    expect(report.findings.some(finding => finding.includes('Source revision was replaced during the interrupted transfer ("rev-1" -> "rev-2"): 3 stale chunk(s) excluded'))).toBe(true);
  });

  it("validates inputs, flags missing selections/conflicts/budgets, and exposes the read-class tool", async () => {
    const valid = (): SelectiveTransferOptions => ({
      revision: "rev-1",
      artifacts: [{ id: "model", kind: "model", path: "model.stl", sizeBytes: 100, digest: "d", chunks: [{ index: 0, sizeBytes: 100, digest: "c0" }] }],
      request: { includeModel: true },
    });
    expect(() => planSelectiveTransfer(null as never)).toThrow(/must be an object/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [] })).toThrow(/at least one entry/);
    const model = valid().artifacts[0];
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [model, model] })).toThrow(/Duplicate artifact id/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [model, { ...model, id: "m2", chunks: undefined }] })).toThrow(/Duplicate artifact path/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [{ ...model, kind: "bogus" as never }] })).toThrow(/kind must be one of/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [{ ...model, sizeBytes: -1 }] })).toThrow(/sizeBytes/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [{ ...model, chunks: [] }] })).toThrow(/chunks must be a non-empty array/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [{ ...model, chunks: [{ index: 0, sizeBytes: 50, digest: "c0" }, { index: 0, sizeBytes: 50, digest: "c1" }] }] })).toThrow(/duplicates chunk index/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [{ ...model, chunks: [{ index: 1, sizeBytes: 100, digest: "c0" }] }] })).toThrow(/consecutive starting at 0/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [{ ...model, chunks: [{ index: 0, sizeBytes: 50, digest: "c0" }] }] })).toThrow(/does not match artifact sizeBytes/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [{ id: "t", kind: "timeStep", path: "t.vtu", sizeBytes: 1, digest: "d" }] })).toThrow(/timeStep is required/);
    expect(() => planSelectiveTransfer({ ...valid(), artifacts: [
      { id: "t1", kind: "timeStep", path: "t1.vtu", sizeBytes: 1, digest: "d1", timeStep: 1 },
      { id: "t2", kind: "timeStep", path: "t2.vtu", sizeBytes: 1, digest: "d2", timeStep: 1 },
    ] })).toThrow(/Duplicate timeStep value/);
    expect(() => planSelectiveTransfer({ ...valid(), request: null as never })).toThrow(/request must be an object/);
    expect(() => planSelectiveTransfer({ ...valid(), request: {} })).toThrow(/selects no artifacts/);
    expect(() => planSelectiveTransfer({ ...valid(), request: { includeModel: "yes" as never } })).toThrow(/includeModel must be a boolean/);
    expect(() => planSelectiveTransfer({ ...valid(), request: { timeSteps: "1" as never } })).toThrow(/timeSteps must be an array/);
    expect(() => planSelectiveTransfer({ ...valid(), request: { includeModel: true, timeSteps: [Number.NaN] } })).toThrow(/timeSteps\[0\]/);
    expect(() => planSelectiveTransfer({ ...valid(), request: { includeModel: true, timeSteps: [1, 1] } })).toThrow(/Duplicate requested timeStep/);
    expect(() => planSelectiveTransfer({ ...valid(), request: { includeModel: true, maxBytes: -1 } })).toThrow(/maxBytes/);
    expect(() => planSelectiveTransfer({ ...valid(), request: { includeModel: true, quotaBytes: -1 } })).toThrow(/quotaBytes/);
    expect(() => planSelectiveTransfer({ ...valid(), request: { includeModel: true, destinationFreeBytes: -1 } })).toThrow(/destinationFreeBytes/);
    expect(() => planSelectiveTransfer({ ...valid(), request: { timeSteps: [9] } })).not.toThrow();
    expect(planSelectiveTransfer({ ...valid(), request: { timeSteps: [9] } }).selection.missingRequested.timeSteps).toEqual([9]);
    expect(() => planSelectiveTransfer({ ...valid(), resumeFrom: null as never })).toThrow(/resumeFrom must be an object/);
    expect(() => planSelectiveTransfer({ ...valid(), resumeFrom: { sourceRevision: "r" } })).not.toThrow();
    expect(() => planSelectiveTransfer({ ...valid(), resumeFrom: { sourceRevision: "r", receivedChunks: "no" as never } })).toThrow(/receivedChunks must be an array/);
    expect(() => planSelectiveTransfer({ ...valid(), resumeFrom: { sourceRevision: "r", receivedChunks: [{ artifactId: "ghost", index: 0, digest: "x" }] } })).toThrow(/unknown artifact/);
    expect(() => planSelectiveTransfer({ ...valid(), resumeFrom: { sourceRevision: "r", receivedChunks: [{ artifactId: "model", index: 0, digest: "x" }, { artifactId: "model", index: 0, digest: "y" }] } })).toThrow(/Duplicate received chunk/);
    expect(() => planSelectiveTransfer({ ...valid(), resumeFrom: { sourceRevision: "r", receivedChunks: [{ artifactId: "model", index: -1, digest: "x" }] } })).toThrow(/index must be a non-negative integer/);
    expect(() => planSelectiveTransfer({ ...valid(), resumeFrom: { sourceRevision: "r", receivedChunks: [{ artifactId: "model", index: 0, digest: "x", verified: "yes" as never }] } })).toThrow(/verified must be a boolean/);
    expect(() => planSelectiveTransfer({ ...valid(), resumeFrom: { sourceRevision: "r", receivedChunks: [{ artifactId: "model", index: 0, digest: "x", sizeBytes: -1 }] } })).toThrow(/sizeBytes/);
    expect(() => planSelectiveTransfer({ ...valid(), destination: null as never })).toThrow(/destination must be an object/);
    expect(() => planSelectiveTransfer({ ...valid(), destination: { stagingPath: "" } })).toThrow(/stagingPath/);
    expect(() => planSelectiveTransfer({ ...valid(), destination: { existingFiles: [null as never] } })).toThrow(/must be an object/);
    expect(() => planSelectiveTransfer({ ...valid(), destination: { existingFiles: [{ path: "x", complete: "yes" as never }] } })).toThrow(/complete must be a boolean/);

    const conflict = planSelectiveTransfer({
      ...valid(),
      request: { includeModel: true, maxBytes: 50 },
      destination: { existingFiles: [{ path: "model.stl", complete: true, digest: "old", revision: "rev-0" }] },
    });
    expect(conflict.status).toBe("blocked");
    expect(conflict.budget.withinMaxBytes).toBe(false);
    expect(conflict.destination.existingFileChecks).toEqual([{ path: "model.stl", status: "conflict", reasons: ["Existing destination digest old differs from expected d.", 'Existing destination revision "rev-0" differs from source revision "rev-1".'] }]);
    expect(conflict.finalization.blockedReasons.some(reason => reason.includes("exceed request.maxBytes"))).toBe(true);

    const tool = selectiveTransferTool();
    expect(tool.name).toBe("app__plan_selective_transfer");
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; totals: { totalBytes: number } };
    expect(output.status).toBe("planned");
    expect(output.totals.totalBytes).toBe(100);
  });
});
