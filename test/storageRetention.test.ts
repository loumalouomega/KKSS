import { describe, expect, it } from "vitest";
import {
  evaluateStorageRetention,
  storageRetentionTool,
  type StorageArtifactInput,
  type StorageRetentionOptions,
} from "../app/main/services/workflows/storageRetention";

function artifacts(): StorageArtifactInput[] {
  return [
    {
      id: "cp1", kind: "checkpoint", path: "runs/r1/cp-10.bin", sizeBytes: 1000, digest: "d-cp1", runId: "r1",
      references: [{ kind: "runningJob", id: "job-2", detail: "live continuation" }],
    },
    { id: "raw1", kind: "rawField", path: "runs/r1/fields.vtu", sizeBytes: 5000, digest: "d-raw1", runId: "r1", references: [{ kind: "review", id: "rev-7" }] },
    { id: "table1", kind: "derivedTable", path: "runs/r1/table.csv", sizeBytes: 200, digest: "d-table1", runId: "r1", references: [{ kind: "manuscript", id: "paper-1", detail: "figure 2" }] },
    { id: "candidate1", kind: "checkpoint", path: "runs/r0/cp-1.bin", sizeBytes: 800, digest: "d-cand1", runId: "r0" },
    { id: "candidate2", kind: "rawField", path: "runs/r0/fields.vtu", sizeBytes: 1200, digest: "d-cand2", runId: "r0" },
    { id: "pinned1", kind: "derivedTable", path: "runs/r0/reference.csv", sizeBytes: 300, digest: "d-pinned", pinned: true, pinnedReason: "published baseline" },
  ];
}

describe("storage retention by scientific value", () => {
  it("classifies protected and cleanup-candidate artifacts, totals space and exposes a preview digest without deleting anything", () => {
    const report = evaluateStorageRetention({ artifacts: artifacts() });
    expect(report.version).toBe(1);
    expect(report.summary).toEqual({
      artifactCount: 6, totalBytes: 8500, protectedCount: 4, protectedBytes: 6500,
      referencedCount: 3, pinnedCount: 1, candidateCount: 2, reclaimableBytes: 2000,
    });
    expect(report.preview).toMatchObject({
      candidateIds: ["candidate1", "candidate2"],
      protectedIds: ["cp1", "raw1", "table1", "pinned1"],
      totalBytes: 8500, reclaimableBytes: 2000,
      note: "Preview only: unreferenced, unpinned artifacts are cleanup candidates; deletion is a local user action.",
    });
    expect(report.preview.previewDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(report.artifacts.find(item => item.id === "cp1")).toEqual({
      id: "cp1", kind: "checkpoint", path: "runs/r1/cp-10.bin", sizeBytes: 1000, digest: "d-cp1", runId: "r1",
      pinned: false, pinnedReason: null,
      references: [{ kind: "runningJob", id: "job-2", detail: "live continuation" }],
      referenceCount: 1, referenced: true, protected: true,
      protectionReasons: ['Referenced by runningJob "job-2" (live continuation).'],
      state: "protected", reclaimableBytes: 0,
    });
    expect(report.artifacts.find(item => item.id === "pinned1")).toMatchObject({
      referenced: false, pinned: true, protected: true, state: "protected", reclaimableBytes: 0,
      protectionReasons: ["Pinned evidence: published baseline"],
    });
    expect(report.artifacts.find(item => item.id === "candidate1")).toMatchObject({
      referenced: false, pinned: false, protected: false, referenceCount: 0,
      protectionReasons: [], state: "cleanup-candidate", reclaimableBytes: 800,
    });
    expect(report.cleanup).toEqual({
      requested: false, selectedIds: [], status: "not-requested", eligibleIds: [], blockedSelections: [],
      selectedReclaimableBytes: 0, changesSincePreview: [], previousPreviewSupplied: false,
      canProceed: false, requiresLocalUserAction: true, deletionPerformed: false,
      reason: "No cleanup intent supplied; preview lists protected artifacts and cleanup candidates only.",
    });
    expect(report.restore).toBeNull();
    expect(report.executionAllowed).toBe(false);
    expect(report.findings).toContain("Storage retention audit: 6 artifact(s), 8500 bytes total; 4 protected (6500 bytes: 3 referenced, 1 pinned), 2 cleanup candidate(s) reclaiming 2000 bytes.");
    expect(report.findings).toContain('Protected artifact "cp1" (checkpoint, runs/r1/cp-10.bin): Referenced by runningJob "job-2" (live continuation).');
    expect(report.findings).toContain('Cleanup candidate "candidate1" (checkpoint, runs/r0/cp-1.bin): 800 bytes, no review/manuscript/running-job references and not pinned.');
    expect(report.findings).toContain(`Cleanup preview digest ${report.preview.previewDigest.slice(0, 12)}…; deletion is a local user action and nothing is deleted by this tool.`);
    expect(report.formula).toMatch(/previewDigest = SHA-256 of canonical JSON/);
    expect(report.assumptions.join(" ")).toMatch(/Scientific value\/protection is represented only by the declared/);
    expect(report.exclusions.join(" ")).toMatch(/No checkpoint\/raw-field\/derived-table contents/);
  });

  it("requires a matching prior preview, detects stale preview state and blocks protected selections while keeping deletion local", () => {
    const base = (): StorageRetentionOptions => ({ artifacts: artifacts() });
    const preview = [
      { artifactId: "candidate1", sizeBytes: 800, digest: "d-cand1", referenced: false, pinned: false },
      { artifactId: "candidate2", sizeBytes: 1200, digest: "d-cand2", referenced: false, pinned: false },
    ];
    const ready = evaluateStorageRetention({ ...base(), cleanup: { selectedIds: ["candidate1", "candidate2"], previousPreview: preview } });
    expect(ready.cleanup).toMatchObject({
      requested: true, selectedIds: ["candidate1", "candidate2"], status: "ready-for-local-deletion",
      eligibleIds: ["candidate1", "candidate2"], blockedSelections: [], selectedReclaimableBytes: 2000,
      changesSincePreview: [], previousPreviewSupplied: true, canProceed: true,
      requiresLocalUserAction: true, deletionPerformed: false,
      reason: "Selected artifacts (candidate1, candidate2) are unreferenced, unpinned, unchanged since the prior preview and digest-consistent; deletion may proceed only by a local user action.",
    });
    expect(ready.findings).toContain("Cleanup readiness: selected artifact(s) candidate1, candidate2 may be deleted locally (2000 bytes reclaimable); preview matches current state.");
    expect(ready.executionAllowed).toBe(false);

    const empty = evaluateStorageRetention({ ...base(), cleanup: { selectedIds: [] } });
    expect(empty.cleanup).toMatchObject({
      status: "preview-only", canProceed: false, deletionPerformed: false,
      reason: "No artifacts are selected for cleanup; the cleanup preview remains advisory.",
    });

    const previewRequired = evaluateStorageRetention({ ...base(), cleanup: { selectedIds: ["candidate1"] } });
    expect(previewRequired.cleanup).toMatchObject({
      status: "preview-required", eligibleIds: [], selectedReclaimableBytes: 0,
      blockedSelections: [{ artifactId: "candidate1", reasons: ["A prior cleanup preview is required before deletion confirmation."] }],
      changesSincePreview: [], previousPreviewSupplied: false, canProceed: false,
      reason: "A prior cleanup preview is required before confirming deletion; refresh the preview first.",
    });
    expect(previewRequired.findings.some(finding => finding.startsWith('Cleanup intent: preview-required — A prior cleanup preview is required'))).toBe(true);

    const stale = evaluateStorageRetention({
      ...base(),
      cleanup: {
        selectedIds: ["candidate1"],
        previousPreview: [{ artifactId: "candidate1", sizeBytes: 799, digest: "d-old", referenced: true, pinned: true }],
      },
    });
    expect(stale.cleanup).toMatchObject({
      status: "stale-preview", eligibleIds: [], selectedReclaimableBytes: 0, canProceed: false,
      blockedSelections: [{
        artifactId: "candidate1",
        reasons: [
          "State changed since preview: Size changed from 799 to 800 bytes.",
          "State changed since preview: Digest changed from d-old to d-cand1.",
          "State changed since preview: Reference status changed from referenced to unreferenced.",
          "State changed since preview: Pinned status changed from pinned to unpinned.",
        ],
      }],
      changesSincePreview: [{
        artifactId: "candidate1",
        changes: [
          "Size changed from 799 to 800 bytes.",
          "Digest changed from d-old to d-cand1.",
          "Reference status changed from referenced to unreferenced.",
          "Pinned status changed from pinned to unpinned.",
        ],
      }],
    });
    expect(stale.cleanup.reason).toContain("Cleanup preview is stale for selected artifacts:");

    const missingFromPreview = evaluateStorageRetention({ ...base(), cleanup: { selectedIds: ["candidate1"], previousPreview: [preview[1]] } });
    expect(missingFromPreview.cleanup).toMatchObject({
      status: "stale-preview",
      blockedSelections: [{ artifactId: "candidate1", reasons: ["State changed since preview: Artifact was not present in the previous cleanup preview."] }],
    });

    const blocked = evaluateStorageRetention({
      ...base(),
      cleanup: {
        selectedIds: ["candidate1", "cp1"],
        previousPreview: [...preview, { artifactId: "cp1", sizeBytes: 1000, digest: "d-cp1", referenced: false, pinned: false }],
      },
    });
    expect(blocked.cleanup).toMatchObject({
      status: "blocked", eligibleIds: ["candidate1"], selectedReclaimableBytes: 800, canProceed: false, deletionPerformed: false,
      blockedSelections: [{
        artifactId: "cp1",
        reasons: [
          'Referenced by runningJob "job-2" (live continuation).',
          "State changed since preview: Reference status changed from unreferenced to referenced.",
        ],
      }],
    });
    expect(blocked.cleanup.changesSincePreview).toEqual([{
      artifactId: "cp1", changes: ["Reference status changed from unreferenced to referenced."],
    }]);
    expect(blocked.cleanup.reason).toContain("Cleanup blocked by protected/selected artifacts:");
    expect(blocked.findings.some(finding => finding.startsWith('Cleanup blocked for "cp1":'))).toBe(true);
  });

  it("verifies an archived run restored on a second machine by digest and size, reporting missing, mismatch, unverified and unmatched records", () => {
    const verified = evaluateStorageRetention({
      artifacts: artifacts(),
      restore: {
        runId: "r1", secondMachine: "lab-node-2",
        manifest: [
          { artifactId: "cp1", path: "runs/r1/cp-10.bin", digest: "d-cp1", sizeBytes: 1000 },
          { artifactId: "table1", path: "runs/r1/table.csv", digest: "d-table1", sizeBytes: 200 },
        ],
        target: [
          { artifactId: "cp1", path: "restored/r1/cp-10.bin", digest: "d-cp1", sizeBytes: 1000 },
          { path: "runs/r1/table.csv", digest: "d-table1", sizeBytes: 200 },
        ],
      },
    });
    expect(verified.restore).toEqual({
      runId: "r1", secondMachine: "lab-node-2", manifestCount: 2,
      rows: [
        {
          artifactId: "cp1", path: "runs/r1/cp-10.bin", expectedDigest: "d-cp1", expectedSizeBytes: 1000,
          present: true, targetPath: "restored/r1/cp-10.bin", targetDigest: "d-cp1", digestMatches: true,
          sizeMatches: true, verified: true, reasons: [],
        },
        {
          artifactId: "table1", path: "runs/r1/table.csv", expectedDigest: "d-table1", expectedSizeBytes: 200,
          present: true, targetPath: "runs/r1/table.csv", targetDigest: "d-table1", digestMatches: true,
          sizeMatches: true, verified: true, reasons: [],
        },
      ],
      unmatchedTargets: [],
      summary: { manifestCount: 2, verifiedCount: 2, missingCount: 0, digestMismatchCount: 0, sizeMismatchCount: 0, unverifiedCount: 0, verified: true, status: "verified" },
      restoredByTool: false,
    });
    expect(verified.findings).toContain("Restore verification for run \"r1\" on lab-node-2: status verified, 2/2 verified, 0 missing, 0 digest mismatch(es), 0 unverified, 0 size mismatch(es).");
    expect(verified.findings).toContain('Restore verified on lab-node-2: all 2 artifact digests match the archived run "r1".');

    const mismatch = evaluateStorageRetention({
      artifacts: artifacts(),
      restore: {
        runId: "r1", secondMachine: "lab-node-2",
        manifest: [
          { artifactId: "cp1", path: "runs/r1/cp-10.bin", digest: "d-cp1", sizeBytes: 1000 },
          { artifactId: "table1", path: "runs/r1/table.csv", digest: "d-table1", sizeBytes: 200 },
          { artifactId: "candidate1", path: "runs/r0/cp-1.bin", digest: "d-cand1", sizeBytes: 800 },
          { artifactId: "candidate2", path: "runs/r0/fields.vtu", digest: "d-cand2", sizeBytes: 1200 },
        ],
        target: [
          { artifactId: "cp1", path: "restored/cp-10.bin", digest: "d-wrong", sizeBytes: 1000 },
          { artifactId: "table1", present: false },
          { artifactId: "candidate1", digest: "d-cand1", sizeBytes: 799 },
          { artifactId: "candidate2", path: "restored/fields.vtu" },
          { artifactId: "ghost", path: "restored/extra.bin", digest: "x" },
        ],
      },
    });
    const rows = Object.fromEntries(mismatch.restore!.rows.map(row => [row.artifactId, row]));
    expect(rows.cp1).toMatchObject({
      present: true, digestMatches: false, sizeMatches: true, verified: false,
      reasons: ["Target digest d-wrong does not match expected digest d-cp1."],
    });
    expect(rows.table1).toMatchObject({
      present: false, targetPath: null, targetDigest: null, digestMatches: false, sizeMatches: null, verified: false,
      reasons: ["Target file is marked not present on lab-node-2."],
    });
    expect(rows.candidate1).toMatchObject({
      present: true, digestMatches: true, sizeMatches: false, verified: false,
      reasons: ["Target size 799 bytes does not match expected 800 bytes."],
    });
    expect(rows.candidate2).toMatchObject({
      present: true, targetPath: "restored/fields.vtu", targetDigest: null, digestMatches: false, sizeMatches: null, verified: false,
      reasons: ["Target file has no digest to verify."],
    });
    expect(mismatch.restore!.unmatchedTargets).toEqual([{
      artifactId: "ghost", path: "restored/extra.bin",
      reason: "Target record matches no manifest artifact (artifactId ghost) (path restored/extra.bin).",
    }]);
    expect(mismatch.restore!.summary).toEqual({
      manifestCount: 4, verifiedCount: 0, missingCount: 1, digestMismatchCount: 1,
      sizeMismatchCount: 1, unverifiedCount: 1, verified: false, status: "mismatch",
    });
    expect(mismatch.findings).toContain('Restore issue for artifact "cp1" (runs/r1/cp-10.bin): Target digest d-wrong does not match expected digest d-cp1.');
    expect(mismatch.findings).toContain("Restore target unmatched: Target record matches no manifest artifact (artifactId ghost) (path restored/extra.bin).");

    const incomplete = evaluateStorageRetention({
      artifacts: artifacts(),
      restore: {
        runId: "r1", secondMachine: "lab-node-2",
        manifest: [{ artifactId: "cp1", path: "runs/r1/cp-10.bin", digest: "d-cp1", sizeBytes: 1000 }],
        target: [],
      },
    });
    expect(incomplete.restore!.summary).toMatchObject({ verified: false, status: "incomplete", missingCount: 1, verifiedCount: 0 });
    expect(incomplete.restore!.rows[0].reasons).toEqual(['No restored target file record matches artifact "cp1" (runs/r1/cp-10.bin).']);
  });

  it("validates inputs, cleanup previews, restore manifests and exposes the read-class tool", async () => {
    const valid = (): StorageRetentionOptions => ({ artifacts: [{ id: "a", kind: "other", path: "a.bin", sizeBytes: 1 }] });
    const artifact = artifacts()[0];
    expect(() => evaluateStorageRetention(null as never)).toThrow(/must be an object/);
    expect(() => evaluateStorageRetention({ artifacts: [] })).toThrow(/at least one entry/);
    expect(() => evaluateStorageRetention({ artifacts: [null as never] })).toThrow(/must be an object/);
    expect(() => evaluateStorageRetention({ artifacts: [artifact, artifact] })).toThrow(/Duplicate artifact id/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, kind: "bogus" as never }] })).toThrow(/kind must be one of/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, path: "" }] })).toThrow(/path must be/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, sizeBytes: -1 }] })).toThrow(/sizeBytes/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, digest: "" }] })).toThrow(/digest/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, runId: "" }] })).toThrow(/runId/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, references: {} as never }] })).toThrow(/references must be an array/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, references: [null as never] }] })).toThrow(/must be an object/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, references: [{ kind: "bogus" as never, id: "x" }] }] })).toThrow(/kind must be one of/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, references: [{ kind: "review", id: "" }] }] })).toThrow(/id must be/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, references: [{ kind: "review", id: "r", detail: "" }] }] })).toThrow(/detail/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, pinned: "yes" as never }] })).toThrow(/pinned must be a boolean/);
    expect(() => evaluateStorageRetention({ artifacts: [{ ...artifact, pinnedReason: "keep" }] })).toThrow(/pinnedReason requires pinned/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: null as never })).toThrow(/cleanup must be an object/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: { selectedIds: "a" as never } })).toThrow(/selectedIds must be an array/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: { selectedIds: ["ghost"] } })).toThrow(/unknown artifact/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: { selectedIds: ["a", "a"] } })).toThrow(/Duplicate cleanup selected artifact/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: { selectedIds: [], previousPreview: {} as never } })).toThrow(/previousPreview must be an array/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: { selectedIds: [], previousPreview: [null as never] } })).toThrow(/must be an object/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: { selectedIds: [], previousPreview: [{ artifactId: "a", sizeBytes: 1, referenced: false, pinned: false }, { artifactId: "a", sizeBytes: 1, referenced: false, pinned: false }] } })).toThrow(/Duplicate previousPreview/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: { selectedIds: [], previousPreview: [{ artifactId: "a", sizeBytes: -1, referenced: false, pinned: false }] } })).toThrow(/sizeBytes/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: { selectedIds: [], previousPreview: [{ artifactId: "a", sizeBytes: 1, referenced: "no" as never, pinned: false }] } })).toThrow(/referenced must be a boolean/);
    expect(() => evaluateStorageRetention({ ...valid(), cleanup: { selectedIds: [], previousPreview: [{ artifactId: "a", sizeBytes: 1, referenced: false, pinned: "no" as never }] } })).toThrow(/pinned must be a boolean/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: null as never })).toThrow(/restore must be an object/);
    const restoreBase = (): NonNullable<StorageRetentionOptions["restore"]> => ({
      runId: "r1", secondMachine: "m2",
      manifest: [{ artifactId: "a", path: "a.bin", digest: "d", sizeBytes: 1 }], target: [],
    });
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), runId: "" } })).toThrow(/runId/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), secondMachine: "" } })).toThrow(/secondMachine/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), manifest: [] } })).toThrow(/manifest needs at least one/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), manifest: [null as never] } })).toThrow(/must be an object/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), manifest: [restoreBase().manifest[0], restoreBase().manifest[0]] } })).toThrow(/Duplicate restore manifest artifact/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), manifest: [restoreBase().manifest[0], { ...restoreBase().manifest[0], artifactId: "b" }] } })).toThrow(/Duplicate restore manifest path/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), manifest: [{ ...restoreBase().manifest[0], sizeBytes: -1 }] } })).toThrow(/sizeBytes/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), manifest: [{ ...restoreBase().manifest[0], digest: "" }] } })).toThrow(/digest/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), target: "x" as never } })).toThrow(/target must be an array/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), target: [null as never] } })).toThrow(/must be an object/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), target: [{}] } })).toThrow(/artifactId and\/or path/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), target: [{ artifactId: "a" }, { artifactId: "a" }] } })).toThrow(/Duplicate restore target artifact/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), target: [{ path: "x" }, { path: "x" }] } })).toThrow(/Duplicate restore target path/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), target: [{ artifactId: "a", digest: "" }] } })).toThrow(/digest/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), target: [{ artifactId: "a", sizeBytes: -1 }] } })).toThrow(/sizeBytes/);
    expect(() => evaluateStorageRetention({ ...valid(), restore: { ...restoreBase(), target: [{ artifactId: "a", present: "yes" as never }] } })).toThrow(/present must be a boolean/);

    const tool = storageRetentionTool();
    expect(tool.name).toBe("app__run_storage_retention_audit");
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { summary: { artifactCount: number }; cleanup: { status: string }; executionAllowed: boolean };
    expect(output.summary.artifactCount).toBe(1);
    expect(output.cleanup.status).toBe("not-requested");
    expect(output.executionAllowed).toBe(false);
  });
});
