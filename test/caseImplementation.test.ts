import { describe, expect, it } from "vitest";
import {
  evaluateCaseImplementation,
  caseImplementationTool,
  type CaseImplementationOptions,
} from "../app/main/services/workflows/caseImplementation";

const className = "KratosMultiphysics.StructuralMechanicsApplication.assign_vector_variable_process.AssignVectorVariableProcess";

function baseOptions(): CaseImplementationOptions {
  return {
    target: { className: "AssignVectorVariableProcess", path: "processes.0.parameters.assigned_force" },
    projectParameters: {
      processes: [{ parameters: { python_module: "assign_vector_variable_process", assigned_force: [0, 0, -1000] } }],
    },
    classRegistry: [{
      className, shortName: "AssignVectorVariableProcess", application: "StructuralMechanicsApplication",
      factoryLocation: { file: "applications/StructuralMechanicsApplication/python_scripts/structural_mechanics_solver.py", line: 42, column: 5, symbol: "factory" },
      bindingLocation: { file: "applications/StructuralMechanicsApplication/custom_python/add_custom_processes_to_python.cpp", line: 118, symbol: "AddCustomProcessesToPython" },
      cppLocation: { file: "applications/StructuralMechanicsApplication/custom_processes/assign_vector_variable_process.cpp", line: 35, symbol: "AssignVectorVariableProcess" },
      schema: [
        { name: "python_module", type: "string", required: true, enum: ["assign_vector_variable_process"] },
        { name: "assigned_force", type: "array", required: true, description: "Force vector" },
        { name: "old_flag", type: "boolean", defaultValue: false },
      ],
    }],
    build: {
      buildId: "build-2026-12", revision: "rev-kratos-1", enabledApplications: ["StructuralMechanicsApplication"],
      schemaByClass: {
        [className]: [
          { name: "python_module", type: "string", required: true, enum: ["assign_vector_variable_process", "assign_scalar_variable_process"] },
          { name: "assigned_force", type: "array", required: true, description: "Force vector" },
          { name: "interval", type: "number", defaultValue: 0.0 },
        ],
      },
      defaultsByClass: { [className]: { interval: 0.05 } },
    },
  };
}

describe("case setting to implementation trace", () => {
  it("resolves a boundary-condition setting through factory, binding and C++, compares build schema and derives completion/defaults", () => {
    const report = evaluateCaseImplementation(baseOptions());
    expect(report.version).toBe(1);
    expect(report.target).toEqual({
      className: "AssignVectorVariableProcess", path: "processes.0.parameters.assigned_force", parameterName: "assigned_force",
      currentPresent: true, currentValue: [0, 0, -1000], valueType: "array", lookupReason: null,
    });
    expect(report.build).toEqual({ buildId: "build-2026-12", revision: "rev-kratos-1", enabledApplications: ["StructuralMechanicsApplication"] });
    expect(report.classResolution).toEqual({
      requestedClassName: "AssignVectorVariableProcess", status: "resolved",
      resolvedClassName: className, resolvedShortName: "AssignVectorVariableProcess",
      application: "StructuralMechanicsApplication", availableApplication: true,
      candidates: [{
        className, shortName: "AssignVectorVariableProcess", application: "StructuralMechanicsApplication", availableApplication: true,
        factoryLocation: { file: "applications/StructuralMechanicsApplication/python_scripts/structural_mechanics_solver.py", line: 42, column: 5, symbol: "factory" },
        bindingLocation: { file: "applications/StructuralMechanicsApplication/custom_python/add_custom_processes_to_python.cpp", line: 118, column: null, symbol: "AddCustomProcessesToPython" },
        cppLocation: { file: "applications/StructuralMechanicsApplication/custom_processes/assign_vector_variable_process.cpp", line: 35, column: null, symbol: "AssignVectorVariableProcess" },
      }],
      locations: {
        factory: { file: "applications/StructuralMechanicsApplication/python_scripts/structural_mechanics_solver.py", line: 42, column: 5, symbol: "factory" },
        binding: { file: "applications/StructuralMechanicsApplication/custom_python/add_custom_processes_to_python.cpp", line: 118, column: null, symbol: "AddCustomProcessesToPython" },
        cpp: { file: "applications/StructuralMechanicsApplication/custom_processes/assign_vector_variable_process.cpp", line: 35, column: null, symbol: "AssignVectorVariableProcess" },
      },
      reasons: [],
    });
    expect(report.parameterResolution).toEqual({
      available: true, parameterName: "assigned_force", schemaSource: "build",
      schemaEntry: {
        name: "assigned_force", type: "array", required: true, hasDefault: false, defaultValue: null,
        description: "Force vector", enum: null,
      },
      currentPresent: true, currentValue: [0, 0, -1000], effectiveValue: [0, 0, -1000], source: "case-settings",
      defaultSource: null, required: true, typeValid: true, enumValid: null, issues: [],
    });
    expect(report.schemaDiff).toEqual({
      compared: true, buildSchemaChanged: true, added: ["interval"], removed: ["old_flag"],
      changed: [{
        name: "python_module", fields: ["enum"],
        registry: { type: "string", required: true, defaultValue: null, enum: ["assign_vector_variable_process"], description: null },
        build: { type: "string", required: true, defaultValue: null, enum: ["assign_vector_variable_process", "assign_scalar_variable_process"], description: null },
      }],
    });
    expect(report.completion).toMatchObject({
      available: true, className, schemaSource: "build",
      parameterNames: ["python_module", "assigned_force", "interval"],
      defaults: { interval: 0.05 },
      missingRequired: ["python_module", "assigned_force"],
      reason: null,
    });
    expect(report.completion.entries.map(entry => entry.name)).toEqual(["python_module", "assigned_force", "interval"]);
    expect(report.status).toBe("resolved");
    expect(report.executionAllowed).toBe(false);
    expect(report.findings).toContain(`Case-setting trace for "AssignVectorVariableProcess" parameter "assigned_force" at path "processes.0.parameters.assigned_force" against build "build-2026-12" (revision rev-kratos-1): class resolution resolved.`);
    expect(report.findings).toContain('Implementation chain: factory applications/StructuralMechanicsApplication/python_scripts/structural_mechanics_solver.py:42 (factory) -> Python binding applications/StructuralMechanicsApplication/custom_python/add_custom_processes_to_python.cpp:118 (AddCustomProcessesToPython) -> C++ applications/StructuralMechanicsApplication/custom_processes/assign_vector_variable_process.cpp:35 (AssignVectorVariableProcess).');
    expect(report.findings).toContain('Setting "processes.0.parameters.assigned_force" is present with type array and value [0,0,-1000].');
    expect(report.findings).toContain('Parameter resolution: schemaSource=build, source=case-settings, effective [0,0,-1000], required=true.');
    expect(report.findings).toContain('Selected build schema changed: added [interval], removed [old_flag], changed [python_module:enum].');
    expect(report.findings).toContain('Completion from build schema: parameters [python_module, assigned_force, interval], defaults {"interval":0.05}, required without defaults [python_module, assigned_force].');
    expect(report.formula).toMatch(/Target class matching first filters registry entries/);
    expect(report.assumptions.join(" ")).toMatch(/ProjectParameters\.json contents, class registry entries/);
    expect(report.exclusions.join(" ")).toMatch(/No actual Python factory resolution/);
  });

  it("derives missing-parameter defaults from the selected build, flags required/type/enum/undeclared issues, and labels ambiguous/unavailable/missing classes", () => {
    const defaulted = baseOptions();
    defaulted.projectParameters = { processes: [{ parameters: { python_module: "assign_vector_variable_process" } }] };
    defaulted.target = { className: "AssignVectorVariableProcess", path: "processes.0.parameters.interval" };
    const report = evaluateCaseImplementation(defaulted);
    expect(report.parameterResolution).toMatchObject({
      parameterName: "interval", schemaSource: "build", source: "default", defaultSource: "build",
      effectiveValue: 0.05, currentPresent: false, currentValue: null, required: false, typeValid: true, issues: [],
    });
    expect(report.status).toBe("resolved");
    expect(report.findings).toContain('Setting "processes.0.parameters.interval" is not present: Segment "interval" is missing from projectParameters path "processes.0.parameters.interval".');
    expect(report.findings).toContain("Parameter resolution: schemaSource=build, source=default (build default), effective 0.05, required=false.");

    const requiredMissing = baseOptions();
    requiredMissing.projectParameters = { processes: [{ parameters: { python_module: "assign_vector_variable_process" } }] };
    const missingReport = evaluateCaseImplementation(requiredMissing);
    expect(missingReport.parameterResolution).toMatchObject({
      parameterName: "assigned_force", source: "missing", effectiveValue: null,
      issues: ['Required parameter "assigned_force" is missing at "processes.0.parameters.assigned_force" and has no default in the selected build.'],
    });
    expect(missingReport.status).toBe("parameter-issue");
    expect(missingReport.findings).toContain('Parameter issue: Required parameter "assigned_force" is missing at "processes.0.parameters.assigned_force" and has no default in the selected build.');

    const invalid = baseOptions();
    invalid.projectParameters = { processes: [{ parameters: { python_module: "bad_module", assigned_force: "not-an-array" } }] };
    const invalidReport = evaluateCaseImplementation(invalid);
    expect(invalidReport.parameterResolution).toMatchObject({
      typeValid: false, enumValid: null,
      issues: [
        'Expected type array for parameter "assigned_force" but found string.',
      ],
    });
    invalid.target = { className: "AssignVectorVariableProcess", path: "processes.0.parameters.python_module" };
    const enumReport = evaluateCaseImplementation(invalid);
    expect(enumReport.parameterResolution).toMatchObject({
      typeValid: true, enumValid: false,
      issues: ['Value for parameter "python_module" is not one of the allowed enum values ("assign_vector_variable_process", "assign_scalar_variable_process").'],
    });

    const undeclared = baseOptions();
    undeclared.projectParameters = { processes: [{ parameters: { old_flag: true } }] };
    undeclared.target = { className: "AssignVectorVariableProcess", path: "processes.0.parameters.old_flag" };
    const undeclaredReport = evaluateCaseImplementation(undeclared);
    expect(undeclaredReport.parameterResolution).toMatchObject({
      schemaEntry: null, currentPresent: true, source: "case-settings", effectiveValue: true,
      issues: ['Parameter "old_flag" at path "processes.0.parameters.old_flag" is not declared in the build schema for class "' + className + '".'],
    });
    expect(undeclaredReport.status).toBe("parameter-issue");

    // Ambiguous duplicate class across two applications.
    const ambiguous = baseOptions();
    ambiguous.classRegistry.push({ ...baseOptions().classRegistry[0], application: "FluidApplication" });
    ambiguous.build.enabledApplications = ["StructuralMechanicsApplication", "FluidApplication"];
    ambiguous.target.className = "AssignVectorVariableProcess";
    const ambiguousReport = evaluateCaseImplementation(ambiguous);
    expect(ambiguousReport.classResolution).toMatchObject({
      status: "ambiguous-class", resolvedClassName: null, resolvedShortName: null, application: null,
      availableApplication: null, locations: null,
    });
    expect(ambiguousReport.classResolution.candidates.map(candidate => [candidate.application, candidate.availableApplication])).toEqual([
      ["StructuralMechanicsApplication", true], ["FluidApplication", true],
    ]);
    expect(ambiguousReport.classResolution.reasons[0]).toContain('Class name "AssignVectorVariableProcess" is ambiguous across 2 candidates');
    expect(ambiguousReport.parameterResolution).toBeNull();
    expect(ambiguousReport.completion).toMatchObject({ available: false, className: null, reason: "Class resolution is ambiguous-class; completion is unavailable." });
    expect(ambiguousReport.status).toBe("ambiguous-class");
    expect(ambiguousReport.findings.some(finding => finding.startsWith('Ambiguous candidate "KratosMultiphysics.StructuralMechanicsApplication'))).toBe(true);

    // Unavailable plugin when the class's application is not in build.enabledApplications.
    const unavailable = baseOptions();
    unavailable.build.enabledApplications = ["KratosCore"];
    const unavailableReport = evaluateCaseImplementation(unavailable);
    expect(unavailableReport.classResolution).toMatchObject({
      status: "unavailable-plugin", resolvedClassName: className, application: "StructuralMechanicsApplication",
      availableApplication: false, locations: { factory: expect.any(Object), binding: expect.any(Object), cpp: expect.any(Object) },
    });
    expect(unavailableReport.classResolution.reasons[0]).toContain('Application "StructuralMechanicsApplication" is not enabled in selected build "build-2026-12"');
    expect(unavailableReport.parameterResolution).toBeNull();
    expect(unavailableReport.status).toBe("unavailable-plugin");

    const missingClass = baseOptions();
    missingClass.target.className = "DoesNotExist";
    const missingClassReport = evaluateCaseImplementation(missingClass);
    expect(missingClassReport.classResolution).toMatchObject({ status: "class-not-found", resolvedClassName: null, candidates: [], locations: null });
    expect(missingClassReport.parameterResolution).toBeNull();
    expect(missingClassReport.completion).toMatchObject({ available: false, reason: "Class resolution is class-not-found; completion is unavailable." });
    expect(missingClassReport.status).toBe("class-not-found");

    // Registry schema fallback when no build override exists, and no-schema class.
    const registryOnly = baseOptions();
    registryOnly.build.schemaByClass = undefined;
    registryOnly.build.defaultsByClass = undefined;
    const registryReport = evaluateCaseImplementation(registryOnly);
    expect(registryReport.parameterResolution).toMatchObject({ schemaSource: "registry", schemaEntry: { name: "assigned_force", type: "array" } });
    expect(registryReport.schemaDiff).toEqual({ compared: false, buildSchemaChanged: false, added: [], removed: [], changed: [] });
    expect(registryReport.completion).toMatchObject({ available: true, schemaSource: "registry", defaults: { old_flag: false } });
    const noSchema = baseOptions();
    noSchema.classRegistry[0].schema = [];
    noSchema.build.schemaByClass = undefined;
    noSchema.build.defaultsByClass = undefined;
    const noSchemaReport = evaluateCaseImplementation(noSchema);
    expect(noSchemaReport.parameterResolution).toMatchObject({ schemaSource: "none", schemaEntry: null, source: "case-settings", issues: [] });
    expect(noSchemaReport.completion).toMatchObject({ available: false, schemaSource: "none", reason: 'No parameter schema is declared for class "' + className + '" in the registry or selected build.' });
    expect(noSchemaReport.status).toBe("resolved");
  });

  it("validates arguments, registry locations/schema, build overrides and exposes the read-class tool", async () => {
    const valid = (): CaseImplementationOptions => ({
      target: { className: "MyClass", path: "settings.value" },
      projectParameters: { settings: { value: 3 } },
      classRegistry: [{
        className: "MyApp.MyClass", application: "MyApp",
        factoryLocation: { file: "factory.py" }, bindingLocation: { file: "binding.cpp" }, cppLocation: { file: "class.cpp" },
      }],
      build: { buildId: "b1", enabledApplications: ["MyApp"] },
    });
    const entry = baseOptions().classRegistry[0];
    expect(() => evaluateCaseImplementation(null as never)).toThrow(/must be an object/);
    expect(() => evaluateCaseImplementation({ ...valid(), target: null as never })).toThrow(/target must be an object/);
    expect(() => evaluateCaseImplementation({ ...valid(), target: { className: "", path: "x" } })).toThrow(/target\.className/);
    expect(() => evaluateCaseImplementation({ ...valid(), target: { className: "x", path: "" } })).toThrow(/target\.path/);
    expect(() => evaluateCaseImplementation({ ...valid(), target: { className: "x", path: "x", parameterName: "" } })).toThrow(/parameterName/);
    expect(() => evaluateCaseImplementation({ ...valid(), projectParameters: null as never })).toThrow(/projectParameters must be a JSON object/);
    expect(() => evaluateCaseImplementation({ ...valid(), projectParameters: [] as never })).toThrow(/projectParameters must be a JSON object/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [] })).toThrow(/at least one entry/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [null as never] })).toThrow(/must be an object/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, className: "" }] })).toThrow(/className/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, application: "" }] })).toThrow(/application/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, shortName: "" }] })).toThrow(/shortName/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, factoryLocation: null as never }] })).toThrow(/factoryLocation must be an object/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, factoryLocation: { file: "" } }] })).toThrow(/factoryLocation\.file/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, bindingLocation: { file: "x", line: 0 } }] })).toThrow(/line must be a positive integer/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, bindingLocation: { file: "x", column: 1.5 } }] })).toThrow(/column must be a positive integer/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, cppLocation: { file: "x", symbol: "" } }] })).toThrow(/symbol/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: {} as never }] })).toThrow(/must be an array of parameter schema entries/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [null as never] }] })).toThrow(/must be an object/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [{ name: "" }] }] })).toThrow(/name/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [{ name: "x" }, { name: "x" }] }] })).toThrow(/Duplicate schema parameter name/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [{ name: "x", type: "date" as never }] }] })).toThrow(/type must be one of/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [{ name: "x", required: "yes" as never }] }] })).toThrow(/required must be a boolean/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [{ name: "x", enum: [] as never }] }] })).toThrow(/enum must list/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [{ name: "x", enum: [{} as never] }] }] })).toThrow(/enum\[0\]/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [{ name: "x", enum: [""] }] }] })).toThrow(/enum\[0\] must be non-empty/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [{ name: "x", defaultValue: Number.NaN }] }] })).toThrow(/finite numbers/);
    expect(() => evaluateCaseImplementation({ ...valid(), classRegistry: [{ ...entry, schema: [{ name: "x", description: "" }] }] })).toThrow(/description/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: null as never })).toThrow(/build must be an object/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: { buildId: "" } })).toThrow(/buildId/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: { buildId: "b", revision: "" } })).toThrow(/revision/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: { buildId: "b", enabledApplications: "MyApp" as never } })).toThrow(/enabledApplications must be an array/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: { buildId: "b", enabledApplications: [""] } })).toThrow(/enabledApplications\[0\]/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: { buildId: "b", schemaByClass: [] as never } })).toThrow(/schemaByClass must be an object/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: { buildId: "b", schemaByClass: { x: "bad" as never } } })).toThrow(/must be an array of parameter schema entries/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: { buildId: "b", defaultsByClass: [] as never } })).toThrow(/defaultsByClass must be an object/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: { buildId: "b", defaultsByClass: { x: [] as never } } })).toThrow(/must be an object/);
    expect(() => evaluateCaseImplementation({ ...valid(), build: { buildId: "b", defaultsByClass: { x: { "": 1 } } } })).toThrow(/empty parameter name/);

    const tool = caseImplementationTool();
    expect(tool.name).toBe("app__run_case_implementation_trace");
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; parameterResolution: { source: string }; completion: { available: boolean } };
    expect(output.status).toBe("resolved");
    expect(output.parameterResolution.source).toBe("case-settings");
    expect(output.completion.available).toBe(false);
  });
});
