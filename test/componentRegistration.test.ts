import { describe, expect, it } from "vitest";
import {
  evaluateComponentRegistration,
  componentRegistrationTool,
  type ComponentRegistrationOptions,
} from "../app/main/services/workflows/componentRegistration";

const paths = {
  cmake: "apps/Foo/CMakeLists.txt",
  registry: "apps/Foo/foo_application.cpp",
  binding: "apps/Foo/custom_python/add_processes.cpp",
  test: "apps/Foo/tests/test_foo.cpp",
};

function baseOptions(): ComponentRegistrationOptions {
  return {
    component: {
      className: "Foo",
      application: "FooApplication",
    },
    targets: {
      cmake: { path: paths.cmake },
      registry: { path: paths.registry },
      binding: { path: paths.binding },
      test: { path: paths.test },
    },
    files: [
      { path: paths.cmake, revision: "c1", text: "set(SOURCES\n# kkss:component-sources\n)" },
      { path: paths.registry, revision: "r1", text: "// registry\n// kkss:component-registry" },
      { path: paths.binding, revision: "b1", text: "// binding\n// kkss:component-binding" },
      { path: paths.test, revision: "t1", text: "// tests\n// kkss:component-tests" },
    ],
  };
}

describe("complete component registration planner", () => {
  it("proposes canonical CMake, registry, binding and test insert-after-marker edits with previews and rollback base revisions", () => {
    const report = evaluateComponentRegistration(baseOptions());
    expect(report.version).toBe(1);
    expect(report.component).toEqual({
      className: "Foo", qualifiedName: "Foo", application: "FooApplication", kind: "process",
      sourcePath: "Foo.cpp", testSuiteName: "FooApplicationFastSuite",
    });
    expect(report.status).toBe("ready");
    expect(report.readyToApply).toBe(true);
    expect(report.idempotentNoop).toBe(false);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.requiresReview).toBe(true);
    expect(report.targets.map(target => target.role)).toEqual(["cmake", "registry", "binding", "test"]);
    expect(report.edits).toHaveLength(4);
    expect(report.markerIssues).toEqual([]);
    expect(report.duplicateRegistrations).toEqual([]);
    expect(report.blockers).toEqual([]);
    expect(report.staleCheck).toEqual({ checked: false, ok: null, expectedRevisions: [], stalePaths: [] });
    expect(report.validation).toEqual({
      available: false, verified: false, buildStatus: null, buildId: null, loadStatus: null,
      loadedComponents: [], minimalCase: null, checks: [],
      issues: ["No build/load validation evidence supplied."],
    });
    expect(report.targets[0]).toMatchObject({
      role: "cmake", path: paths.cmake, marker: "# kkss:component-sources",
      markerFound: true, markerLine: 2, registrationFound: false, existingCount: 0, existingLineNumbers: [],
      duplicateCount: 0, reason: null,
      edit: {
        role: "cmake", path: paths.cmake, marker: "# kkss:component-sources",
        markerLine: 2, insertAfterLine: 2, insertedLines: ["    Foo.cpp"],
        insertedText: "    Foo.cpp",
        preview: "@@ apps/Foo/CMakeLists.txt:2 @@\n set(SOURCES\n # kkss:component-sources\n+    Foo.cpp\n )",
      },
    });
    expect(report.targets[0].edit?.preview).toBe("@@ apps/Foo/CMakeLists.txt:2 @@\n set(SOURCES\n # kkss:component-sources\n+    Foo.cpp\n )");
    expect(report.edits[1].insertedLines).toEqual(["    KRATOS_REGISTER_PROCESS(Foo);"]);
    expect(report.edits[2].insertedLines).toEqual(['    py::class_<Foo>(m, "Foo");']);
    expect(report.edits[3].insertedLines).toEqual([
      "    KRATOS_TEST_CASE_IN_SUITE(FooTest, FooApplicationFastSuite)",
      "    {",
      "        KRATOS_EXPECT_TRUE(true);",
      "    }",
    ]);
    expect(report.edits[3].preview).toBe(
      "@@ apps/Foo/tests/test_foo.cpp:2 @@\n // tests\n // kkss:component-tests\n" +
      "+    KRATOS_TEST_CASE_IN_SUITE(FooTest, FooApplicationFastSuite)\n" +
      "+    {\n+        KRATOS_EXPECT_TRUE(true);\n+    }",
    );
    expect(report.rollbackPlan).toEqual({
      baseRevisions: [
        { path: paths.cmake, revision: "c1" },
        { path: paths.registry, revision: "r1" },
        { path: paths.binding, revision: "b1" },
        { path: paths.test, revision: "t1" },
      ],
      steps: [
        'Restore "apps/Foo/CMakeLists.txt" from recorded base revision "c1" if the registration set must be undone.',
        'Restore "apps/Foo/foo_application.cpp" from recorded base revision "r1" if the registration set must be undone.',
        'Restore "apps/Foo/custom_python/add_processes.cpp" from recorded base revision "b1" if the registration set must be undone.',
        'Restore "apps/Foo/tests/test_foo.cpp" from recorded base revision "t1" if the registration set must be undone.',
        "Remove the inserted component registration lines after restoring; re-run this planner to confirm count 0 in every target.",
      ],
    });
    expect(report.findings).toContain(
      'Component registration for process "Foo" (Foo) in application "FooApplication" / suite "FooApplicationFastSuite": status ready; 0/4 registrations already present; 4 edit(s) proposed; stale=0, marker issues=0, duplicate registrations=0, validation=not supplied.',
    );
    expect(report.findings.some(finding =>
      finding.startsWith('Target cmake "apps/Foo/CMakeLists.txt" will insert after marker "# kkss:component-sources" at line 2:\n@@ apps/Foo/CMakeLists.txt:2 @@'),
    )).toBe(true);
    expect(report.findings).toContain("Build/load validation evidence was not supplied; the registration preview requires separate validation before applying.");
    expect(report.findings).toContain("Draft only: per-file edits are previews for review; nothing was edited, built or loaded (applied=false, requiresReview=true, executionAllowed=false).");
    expect(report.formula).toMatch(/Each target role \(cmake, registry, binding, test\) locates exactly one marker line/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied values/);
    expect(report.exclusions.join(" ")).toMatch(/No source language parsing\/compilation is performed/);
  });

  it("supports custom markers, namespace/condition scaffolding and idempotent already-registered planning", () => {
    const options = baseOptions();
    options.component.namespace = "Kratos";
    options.component.kind = "condition";
    options.component.sourcePath = "custom/foo_condition.cpp";
    options.component.testSuiteName = "FooSuite";
    options.targets.cmake.marker = "## SOURCES";
    options.files[0] = { path: paths.cmake, revision: "c1", text: "## SOURCES\n" };
    const report = evaluateComponentRegistration(options);
    expect(report.component.qualifiedName).toBe("Kratos::Foo");
    expect(report.status).toBe("ready");
    expect(report.edits[0].insertedLines).toEqual(["    custom/foo_condition.cpp"]);
    expect(report.edits[0].preview).toBe("@@ apps/Foo/CMakeLists.txt:1 @@\n ## SOURCES\n+    custom/foo_condition.cpp\n ");
    expect(report.edits[1].insertedLines).toEqual(["    KRATOS_REGISTER_CONDITION(Kratos::Foo);"]);
    expect(report.edits[2].insertedLines).toEqual(['    py::class_<Kratos::Foo>(m, "Foo");']);
    expect(report.edits[3].insertedLines[0]).toBe("    KRATOS_TEST_CASE_IN_SUITE(FooTest, FooSuite)");

    // Already registered (one canonical occurrence each) => idempotent, no edits, even if markers are missing.
    const registered = baseOptions();
    registered.targets = {
      cmake: { path: paths.cmake }, registry: { path: paths.registry }, binding: { path: paths.binding }, test: { path: paths.test },
    };
    registered.files = [
      { path: paths.cmake, revision: "c2", text: "    Foo.cpp\n" },
      { path: paths.registry, revision: "r2", text: "    KRATOS_REGISTER_PROCESS(Foo);\n" },
      { path: paths.binding, revision: "b2", text: '    py::class_<Foo>(m, "Foo");\n' },
      { path: paths.test, revision: "t2", text: "    KRATOS_TEST_CASE_IN_SUITE(FooTest, FooApplicationFastSuite)\n" },
    ];
    const already = evaluateComponentRegistration(registered);
    expect(already.status).toBe("already-registered");
    expect(already.readyToApply).toBe(false);
    expect(already.idempotentNoop).toBe(true);
    expect(already.edits).toEqual([]);
    expect(already.targets.every(target => target.registrationFound && target.existingCount === 1 && target.edit === null)).toBe(true);
    expect(already.findings).toContain(
      "Repeated registration planning is idempotent: every canonical registration is already present and no duplicate insertion is proposed.",
    );
    expect(already.findings.some(finding => finding.includes("no edit proposed"))).toBe(true);
  });

  it("blocks missing or ambiguous markers and duplicate registrations, retaining unblocked target previews", () => {
    const missing = baseOptions();
    missing.targets.cmake.marker = "# absent-marker";
    const missingReport = evaluateComponentRegistration(missing);
    expect(missingReport.status).toBe("blocked");
    expect(missingReport.edits).toEqual([]);
    expect(missingReport.markerIssues).toEqual([{
      role: "cmake", path: paths.cmake, marker: "# absent-marker", foundCount: 0,
      reason: 'Marker "# absent-marker" was not found in "apps/Foo/CMakeLists.txt".',
    }]);
    expect(missingReport.blockers).toEqual(['Marker "# absent-marker" was not found in "apps/Foo/CMakeLists.txt".']);
    expect(missingReport.targets[0]).toMatchObject({ markerFound: false, markerLine: null, edit: null, registrationFound: false });
    expect(missingReport.findings).toContain('Target cmake "apps/Foo/CMakeLists.txt" cannot be edited: Marker "# absent-marker" was not found in "apps/Foo/CMakeLists.txt".');
    expect(missingReport.findings).toContain("Registration set blocked: fix marker/duplicate issues before any edit can be applied.");

    const ambiguous = baseOptions();
    ambiguous.files[2] = { path: paths.binding, revision: "b1", text: "// kkss:component-binding\n// kkss:component-binding\n" };
    const ambiguousReport = evaluateComponentRegistration(ambiguous);
    expect(ambiguousReport.status).toBe("blocked");
    expect(ambiguousReport.markerIssues).toEqual([{
      role: "binding", path: paths.binding, marker: "// kkss:component-binding", foundCount: 2,
      reason: 'Marker "// kkss:component-binding" appears 2 times in "apps/Foo/custom_python/add_processes.cpp" (lines 1, 2); exactly one insertion point is required.',
    }]);
    expect(ambiguousReport.targets[1].edit).not.toBeNull();
    expect(ambiguousReport.edits).toEqual([]);

    const duplicate = baseOptions();
    duplicate.files[1] = {
      path: paths.registry, revision: "r1",
      text: "    KRATOS_REGISTER_PROCESS(Foo);\n    KRATOS_REGISTER_PROCESS(Foo);\n// kkss:component-registry\n",
    };
    const duplicateReport = evaluateComponentRegistration(duplicate);
    expect(duplicateReport.status).toBe("blocked");
    expect(duplicateReport.duplicateRegistrations).toEqual([{
      role: "registry", path: paths.registry, count: 2, lineNumbers: [1, 2],
    }]);
    expect(duplicateReport.blockers).toEqual([
      'Duplicate registry registration in "apps/Foo/foo_application.cpp" appears 2 times (lines 1, 2).',
    ]);
    expect(duplicateReport.targets[1]).toMatchObject({ registrationFound: true, existingCount: 2, existingLineNumbers: [1, 2], duplicateCount: 1, edit: null });
    expect(duplicateReport.findings).toContain(
      "Duplicate registration blocker for registry \"apps/Foo/foo_application.cpp\": canonical line occurs 2 times at lines 1, 2.",
    );

    // Mixed: some registered, one unregistered with marker, no blockers => ready, one edit, existingRoleCount 3.
    const partial = baseOptions();
    partial.files[0] = { path: paths.cmake, revision: "c1", text: "    Foo.cpp\n# kkss:component-sources\n" };
    partial.files[1] = { path: paths.registry, revision: "r1", text: "    KRATOS_REGISTER_PROCESS(Foo);\n// kkss:component-registry\n" };
    partial.files[2] = { path: paths.binding, revision: "b1", text: '    py::class_<Foo>(m, "Foo");\n// kkss:component-binding\n' };
    const partialReport = evaluateComponentRegistration(partial);
    expect(partialReport.status).toBe("ready");
    expect(partialReport.edits).toHaveLength(1);
    expect(partialReport.edits[0].role).toBe("test");
    expect(partialReport.findings[0]).toContain("3/4 registrations already present; 1 edit(s) proposed");
  });

  it("rejects stale expected revisions wholesale and evaluates build/load validation evidence", () => {
    const stale = baseOptions();
    stale.expectedRevisions = {
      [paths.cmake]: "c1", [paths.registry]: "r1", [paths.binding]: "b1", [paths.test]: "old-t",
    };
    const staleReport = evaluateComponentRegistration(stale);
    expect(staleReport.status).toBe("stale");
    expect(staleReport.readyToApply).toBe(false);
    expect(staleReport.edits).toEqual([]);
    expect(staleReport.staleCheck).toEqual({
      checked: true, ok: false, stalePaths: [paths.test],
      expectedRevisions: [
        { path: paths.cmake, expectedRevision: "c1", actualRevision: "c1", matches: true },
        { path: paths.registry, expectedRevision: "r1", actualRevision: "r1", matches: true },
        { path: paths.binding, expectedRevision: "b1", actualRevision: "b1", matches: true },
        { path: paths.test, expectedRevision: "old-t", actualRevision: "t1", matches: false },
      ],
    });
    expect(staleReport.blockers).toEqual([
      'Stale edit rejected: "apps/Foo/tests/test_foo.cpp" expected revision "old-t" but current is "t1".',
    ]);
    expect(staleReport.findings).toContain("Stale registration set rejected before applying: one or more target file revisions no longer match the reviewed expected revisions.");

    const passed = baseOptions();
    passed.expectedRevisions = { [paths.cmake]: "c1", [paths.registry]: "r1", [paths.binding]: "b1", [paths.test]: "t1" };
    passed.validation = {
      build: { status: "succeeded", buildId: "build-7" },
      load: { status: "loaded", loadedComponents: ["Foo"], minimalCase: "cases/minimal.json" },
    };
    const passedReport = evaluateComponentRegistration(passed);
    expect(passedReport.staleCheck).toMatchObject({ checked: true, ok: true, stalePaths: [] });
    expect(passedReport.status).toBe("ready");
    expect(passedReport.validation).toEqual({
      available: true, verified: true, buildStatus: "succeeded", buildId: "build-7", loadStatus: "loaded",
      loadedComponents: ["Foo"], minimalCase: "cases/minimal.json",
      checks: [
        { name: "build-succeeded", passed: true, reason: null },
        { name: "minimal-case-declared", passed: true, reason: null },
        { name: "component-loaded", passed: true, reason: null },
      ],
      issues: [],
    });
    expect(passedReport.findings).toContain(
      "Build/load validation (build build-7): build succeeded, load loaded, minimal case cases/minimal.json; component loaded=true; verified=true.",
    );

    // Qualified name acceptance.
    const qualified = baseOptions();
    qualified.component.namespace = "Kratos";
    qualified.validation = {
      build: { status: "succeeded" },
      load: { status: "loaded", loadedComponents: ["Kratos::Foo"], minimalCase: "cases/minimal.json" },
    };
    const qualifiedReport = evaluateComponentRegistration(qualified);
    expect(qualifiedReport.validation.verified).toBe(true);
    expect(qualifiedReport.validation.buildId).toBeNull();

    // Failed build blocks apply (validation-failed) with preview edits retained.
    const failedBuild = baseOptions();
    failedBuild.validation = {
      build: { status: "failed", error: "compiler exploded" },
      load: { status: "loaded", loadedComponents: ["Foo"], minimalCase: "cases/minimal.json" },
    };
    const failedBuildReport = evaluateComponentRegistration(failedBuild);
    expect(failedBuildReport.status).toBe("validation-failed");
    expect(failedBuildReport.readyToApply).toBe(false);
    expect(failedBuildReport.edits).toHaveLength(4);
    expect(failedBuildReport.validation.verified).toBe(false);
    expect(failedBuildReport.validation.issues).toEqual(["compiler exploded"]);
    expect(failedBuildReport.blockers).toEqual(["compiler exploded"]);
    expect(failedBuildReport.findings).toContain("Registration preview is withheld from apply until build and minimal-case load validation succeed.");

    // Component not in loadedComponents.
    const notLoaded = baseOptions();
    notLoaded.validation = {
      build: { status: "succeeded" },
      load: { status: "loaded", loadedComponents: ["Bar", "Baz"], minimalCase: "cases/minimal.json" },
    };
    const notLoadedReport = evaluateComponentRegistration(notLoaded);
    expect(notLoadedReport.validation.verified).toBe(false);
    expect(notLoadedReport.validation.checks[2]).toEqual({
      name: "component-loaded", passed: false,
      reason: 'Component "Foo" was not listed in loadedComponents (Bar, Baz).',
    });
    expect(notLoadedReport.status).toBe("validation-failed");

    // Failed load.
    const failedLoad = baseOptions();
    failedLoad.validation = {
      build: { status: "succeeded" },
      load: { status: "failed", loadedComponents: ["Foo"], minimalCase: "cases/minimal.json", error: "import error" },
    };
    const failedLoadReport = evaluateComponentRegistration(failedLoad);
    expect(failedLoadReport.validation.checks[2]).toEqual({ name: "component-loaded", passed: false, reason: "import error" });
    expect(failedLoadReport.status).toBe("validation-failed");
  });

  it("validates arguments, files, expected revisions, validation shapes and exposes the read-class tool", async () => {
    const valid = (): ComponentRegistrationOptions => baseOptions();
    expect(() => evaluateComponentRegistration(null as never)).toThrow(/must be an object/);
    expect(() => evaluateComponentRegistration({ ...valid(), component: null as never })).toThrow(/component must be an object/);
    expect(() => evaluateComponentRegistration({ ...valid(), component: { className: "", application: "A" } })).toThrow(/component\.className/);
    expect(() => evaluateComponentRegistration({ ...valid(), component: { className: "1Bad", application: "A" } })).toThrow(/valid identifier/);
    expect(() => evaluateComponentRegistration({ ...valid(), component: { className: "Foo", application: "A-B" } })).toThrow(/component\.application must be a valid identifier/);
    expect(() => evaluateComponentRegistration({ ...valid(), component: { className: "Foo", application: "A", kind: "bad" as never } })).toThrow(/component\.kind must be process/);
    expect(() => evaluateComponentRegistration({ ...valid(), component: { className: "Foo", application: "A", namespace: "A::" } })).toThrow(/namespace must be an identifier/);
    expect(() => evaluateComponentRegistration({ ...valid(), component: { className: "Foo", application: "A", sourcePath: "" } })).toThrow(/component\.sourcePath/);
    expect(() => evaluateComponentRegistration({ ...valid(), component: { className: "Foo", application: "A", testSuiteName: "bad suite" } })).toThrow(/testSuiteName must be a valid identifier/);
    expect(() => evaluateComponentRegistration({ ...valid(), targets: null as never })).toThrow(/targets must be an object/);
    expect(() => evaluateComponentRegistration({ ...valid(), targets: { ...valid().targets, cmake: null as never } })).toThrow(/targets\.cmake must be an object/);
    expect(() => evaluateComponentRegistration({ ...valid(), targets: { ...valid().targets, cmake: { path: "" } } })).toThrow(/targets\.cmake\.path/);
    expect(() => evaluateComponentRegistration({ ...valid(), targets: { ...valid().targets, cmake: { path: paths.test } } })).toThrow(/Duplicate target file path/);
    expect(() => evaluateComponentRegistration({ ...valid(), targets: { ...valid().targets, cmake: { path: paths.cmake, marker: "" } } })).toThrow(/targets\.cmake\.marker/);
    expect(() => evaluateComponentRegistration({ ...valid(), files: [] })).toThrow(/files needs at least/);
    expect(() => evaluateComponentRegistration({ ...valid(), files: Array(501).fill({}) as never })).toThrow(/files is limited to 500/);
    expect(() => evaluateComponentRegistration({ ...valid(), files: [null as never] })).toThrow(/files\[0\] must be an object/);
    expect(() => evaluateComponentRegistration({ ...valid(), files: [{ path: paths.cmake, revision: "c1", text: "x" }, { path: paths.cmake, revision: "c2", text: "x" }] })).toThrow(/Duplicate file snapshot path/);
    expect(() => evaluateComponentRegistration({ ...valid(), files: [{ path: paths.cmake, revision: "c1", text: "x" }, { path: paths.registry, revision: "r1", text: "x" }, { path: paths.binding, revision: "b1", text: "x" }, { path: paths.test, revision: "", text: "x" }] })).toThrow(/files\[3\]\.revision/);
    expect(() => evaluateComponentRegistration({ ...valid(), files: [{ path: paths.cmake, revision: "c1", text: 5 as never }, ...valid().files.slice(1)] })).toThrow(/files\[0\]\.text must be a string/);
    expect(() => evaluateComponentRegistration({ ...valid(), files: [{ path: paths.cmake, revision: "c1", text: "x".repeat(2_000_001) }, ...valid().files.slice(1)] })).toThrow(/limited to 2000000/);
    expect(() => evaluateComponentRegistration({ ...valid(), files: valid().files.slice(0, 3) })).toThrow(/not present in files/);
    expect(() => evaluateComponentRegistration({ ...valid(), expectedRevisions: [] as never })).toThrow(/expectedRevisions must be an object/);
    expect(() => evaluateComponentRegistration({ ...valid(), expectedRevisions: { "nope.cpp": "x" } })).toThrow(/unknown file/);
    expect(() => evaluateComponentRegistration({ ...valid(), expectedRevisions: { [paths.cmake]: "c1" } })).toThrow(/missing target file/);
    expect(() => evaluateComponentRegistration({ ...valid(), expectedRevisions: { [paths.cmake]: "c1", [paths.registry]: "r1", [paths.binding]: "b1", [paths.test]: "" } })).toThrow(/expectedRevisions\.apps/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: null as never })).toThrow(/validation must be an object/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: null as never, load: {} as never } })).toThrow(/validation\.build must be an object/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: { status: "ok" as never }, load: {} as never } })).toThrow(/validation\.build\.status must be succeeded or failed/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: { status: "succeeded", buildId: "" }, load: {} as never } })).toThrow(/validation\.build\.buildId/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: { status: "succeeded", error: "" }, load: {} as never } })).toThrow(/validation\.build\.error/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: { status: "succeeded" }, load: null as never } })).toThrow(/validation\.load must be an object/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: { status: "succeeded" }, load: { status: "ok" as never, loadedComponents: [], minimalCase: "m" } } })).toThrow(/validation\.load\.status must be loaded or failed/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: { status: "succeeded" }, load: { status: "loaded", loadedComponents: "Foo" as never, minimalCase: "m" } } })).toThrow(/loadedComponents must be an array/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: { status: "succeeded" }, load: { status: "loaded", loadedComponents: [1 as never], minimalCase: "m" } } })).toThrow(/loadedComponents\[0\]/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: { status: "succeeded" }, load: { status: "loaded", loadedComponents: [], minimalCase: "" } } })).toThrow(/validation\.load\.minimalCase/);
    expect(() => evaluateComponentRegistration({ ...valid(), validation: { build: { status: "succeeded" }, load: { status: "loaded", loadedComponents: [], minimalCase: "m", error: "" } } })).toThrow(/validation\.load\.error/);

    const tool = componentRegistrationTool();
    expect(tool.name).toBe("app__plan_component_registration");
    expect(tool.description).toMatch(/Never writes files, builds, loads plugins or tests/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; edits: unknown[] };
    expect(output.status).toBe("ready");
    expect(output.edits).toHaveLength(4);
  });
});
