/**
 * Case-setting to implementation trace over explicit class-registry/build
 * records (pure, Electron-free; no file reads, builds or solver execution).
 *
 * Resolves a ProjectParameters.json setting path to a factory -> Python
 * binding -> C++ implementation chain, labels ambiguous duplicate class names
 * and unavailable application plugins, derives parameter completions/defaults
 * and schema changes from the selected build, validates the current value
 * against the selected schema (type/required/enum), and reports source
 * locations with proposed issues. Nothing is built or modified.
 */
import type { AppTool } from "../chat/appTools";

export type SchemaValueType = "string" | "number" | "integer" | "boolean" | "array" | "object" | "any";
export type CaseImplementationStatus = "resolved" | "ambiguous-class" | "unavailable-plugin" | "class-not-found" | "parameter-issue";
export interface SourceLocationInput { file: string; line?: number; column?: number; symbol?: string; }
export interface ParameterSchemaEntryInput {
  name: string;
  type?: SchemaValueType;
  required?: boolean;
  defaultValue?: unknown;
  description?: string;
  enum?: Array<string | number | boolean>;
}
export interface CaseClassInput {
  className: string;
  shortName?: string;
  application: string;
  factoryLocation: SourceLocationInput;
  bindingLocation: SourceLocationInput;
  cppLocation: SourceLocationInput;
  schema?: ParameterSchemaEntryInput[];
}
export interface BuildSchemaInput {
  buildId: string;
  revision?: string;
  enabledApplications?: string[];
  schemaByClass?: Record<string, ParameterSchemaEntryInput[]>;
  defaultsByClass?: Record<string, Record<string, unknown>>;
}
export interface CaseImplementationOptions {
  target: { className: string; path: string; parameterName?: string };
  projectParameters: Record<string, unknown>;
  classRegistry: CaseClassInput[];
  build: BuildSchemaInput;
}

interface ParsedLocation { file: string; line: number | null; column: number | null; symbol: string | null; }
interface ParsedSchemaEntry {
  name: string; type: SchemaValueType; required: boolean; hasDefault: boolean; defaultValue: unknown | null;
  description: string | null; enum: Array<string | number | boolean> | null;
}
interface ParsedClassEntry {
  className: string; shortName: string; application: string;
  factoryLocation: ParsedLocation; bindingLocation: ParsedLocation; cppLocation: ParsedLocation;
  schema: ParsedSchemaEntry[];
}
export interface CaseSchemaChange {
  name: string;
  fields: string[];
  registry: { type: SchemaValueType; required: boolean; defaultValue: unknown | null; enum: Array<string | number | boolean> | null; description: string | null };
  build: { type: SchemaValueType; required: boolean; defaultValue: unknown | null; enum: Array<string | number | boolean> | null; description: string | null };
}
export interface CaseImplementationReport {
  version: 1;
  target: {
    className: string; path: string; parameterName: string;
    currentPresent: boolean; currentValue: unknown; valueType: string | null; lookupReason: string | null;
  };
  build: { buildId: string; revision: string | null; enabledApplications: string[] };
  classResolution: {
    requestedClassName: string;
    status: "resolved" | "ambiguous-class" | "unavailable-plugin" | "class-not-found";
    resolvedClassName: string | null;
    resolvedShortName: string | null;
    application: string | null;
    availableApplication: boolean | null;
    candidates: Array<{
      className: string; shortName: string; application: string; availableApplication: boolean;
      factoryLocation: ParsedLocation; bindingLocation: ParsedLocation; cppLocation: ParsedLocation;
    }>;
    locations: { factory: ParsedLocation; binding: ParsedLocation; cpp: ParsedLocation } | null;
    reasons: string[];
  };
  parameterResolution: {
    available: true;
    parameterName: string;
    schemaSource: "build" | "registry" | "none";
    schemaEntry: ParsedSchemaEntry | null;
    currentPresent: boolean;
    currentValue: unknown;
    effectiveValue: unknown;
    source: "case-settings" | "default" | "missing";
    defaultSource: "build" | "schema" | null;
    required: boolean | null;
    typeValid: boolean | null;
    enumValid: boolean | null;
    issues: string[];
  } | null;
  schemaDiff: {
    compared: boolean;
    buildSchemaChanged: boolean;
    added: string[];
    removed: string[];
    changed: CaseSchemaChange[];
  };
  completion: {
    available: boolean;
    className: string | null;
    schemaSource: "build" | "registry" | "none" | null;
    parameterNames: string[];
    entries: ParsedSchemaEntry[];
    defaults: Record<string, unknown>;
    missingRequired: string[];
    reason: string | null;
  };
  status: CaseImplementationStatus;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const SCHEMA_TYPES: SchemaValueType[] = ["string", "number", "integer", "boolean", "array", "object", "any"];
const SCHEMA_TYPE_SET = new Set(SCHEMA_TYPES);

function nonEmpty(value: unknown, path: string, maxLength = 1000): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
}
function optionalString(value: unknown, path: string, maxLength = 1000): string | null {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
}
function assertJsonSafe(value: unknown, path: string, depth = 0): void {
  if (depth > 50) throw new Error(`${path} is nested too deeply.`);
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${path} must contain only finite numbers.`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertJsonSafe(item, `${path}[${index}]`, depth + 1));
    return;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) assertJsonSafe(record[key], `${path}.${key}`, depth + 1);
    return;
  }
  throw new Error(`${path} must contain only JSON-compatible values.`);
}
function parseLocation(raw: unknown, path: string): ParsedLocation {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
  const record = raw as unknown as Record<string, unknown>;
  const file = nonEmpty(record.file, `${path}.file`, 1000);
  let line: number | null = null;
  if (record.line !== undefined) {
    if (typeof record.line !== "number" || !Number.isFinite(record.line) || !Number.isInteger(record.line) || record.line < 1) throw new Error(`${path}.line must be a positive integer when given.`);
    line = record.line as number;
  }
  let column: number | null = null;
  if (record.column !== undefined) {
    if (typeof record.column !== "number" || !Number.isFinite(record.column) || !Number.isInteger(record.column) || record.column < 1) throw new Error(`${path}.column must be a positive integer when given.`);
    column = record.column as number;
  }
  return { file, line, column, symbol: optionalString(record.symbol, `${path}.symbol`, 300) };
}
function parseSchema(raw: unknown, path: string): ParsedSchemaEntry[] {
  if (!Array.isArray(raw)) throw new Error(`${path} must be an array of parameter schema entries.`);
  if (raw.length > 500) throw new Error(`${path} is limited to 500 entries.`);
  const names = new Set<string>();
  return raw.map((item, index) => {
    const ip = `${path}[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${ip} must be an object.`);
    const record = item as unknown as Record<string, unknown>;
    const name = nonEmpty(record.name, `${ip}.name`, 200);
    if (names.has(name)) throw new Error(`Duplicate schema parameter name "${name}" in ${path}.`);
    names.add(name);
    const type = record.type === undefined ? "any" : record.type;
    if (!SCHEMA_TYPE_SET.has(type as SchemaValueType)) throw new Error(`${ip}.type must be one of ${SCHEMA_TYPES.join(", ")}.`);
    let required = false;
    if (record.required !== undefined) {
      if (typeof record.required !== "boolean") throw new Error(`${ip}.required must be a boolean when given.`);
      required = record.required as boolean;
    }
    let hasDefault = false;
    let defaultValue: unknown = null;
    if (record.defaultValue !== undefined) {
      assertJsonSafe(record.defaultValue, `${ip}.defaultValue`);
      hasDefault = true;
      defaultValue = record.defaultValue;
    }
    let enumValues: Array<string | number | boolean> | null = null;
    if (record.enum !== undefined) {
      if (!Array.isArray(record.enum) || record.enum.length < 1 || record.enum.length > 100) throw new Error(`${ip}.enum must list 1-100 primitive values.`);
      enumValues = record.enum.map((value, valueIndex) => {
        if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") throw new Error(`${ip}.enum[${valueIndex}] must be a string, number or boolean.`);
        if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`${ip}.enum[${valueIndex}] must be finite.`);
        if (typeof value === "string" && !value.trim()) throw new Error(`${ip}.enum[${valueIndex}] must be non-empty.`);
        return value as string | number | boolean;
      });
    }
    return {
      name, type: type as SchemaValueType, required, hasDefault, defaultValue,
      description: optionalString(record.description, `${ip}.description`, 1000), enum: enumValues,
    };
  });
}
function lastSegment(value: string): string {
  const parts = value.split(".");
  return parts[parts.length - 1];
}
function jsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
function matchesType(value: unknown, type: SchemaValueType): boolean {
  if (type === "any") return true;
  if (type === "array") return Array.isArray(value);
  if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  if (type === "integer") return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === type;
}
function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
}
function lookupPath(root: Record<string, unknown>, path: string): { present: boolean; value: unknown; reason: string | null } {
  const parts = path.split(".");
  let current: unknown = root;
  for (let index = 0; index < parts.length; index++) {
    const segment = parts[index];
    if (segment === "") return { present: false, value: null, reason: `Path "${path}" contains an empty segment.` };
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) return { present: false, value: null, reason: `Segment "${segment}" is not an array index for path "${path}".` };
      const arrayIndex = Number.parseInt(segment, 10);
      if (arrayIndex >= current.length) return { present: false, value: null, reason: `Array index ${arrayIndex} is out of range for path "${path}".` };
      current = current[arrayIndex];
    } else if (current !== null && typeof current === "object") {
      const record = current as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(record, segment)) return { present: false, value: null, reason: `Segment "${segment}" is missing from projectParameters path "${path}".` };
      current = record[segment];
    } else {
      return { present: false, value: null, reason: `Cannot descend through ${jsonType(current)} at segment "${segment}" for path "${path}".` };
    }
  }
  return { present: true, value: current, reason: null };
}
function schemaSignature(entry: ParsedSchemaEntry): string {
  return stableJson({ type: entry.type, required: entry.required, defaultValue: entry.hasDefault ? entry.defaultValue : null, enum: entry.enum, description: entry.description });
}
function schemaShape(entry: ParsedSchemaEntry): CaseSchemaChange["registry"] {
  return {
    type: entry.type, required: entry.required, defaultValue: entry.hasDefault ? entry.defaultValue : null,
    enum: entry.enum, description: entry.description,
  };
}

export function evaluateCaseImplementation(options: CaseImplementationOptions): CaseImplementationReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Case-implementation arguments must be an object.");
  if (!options.target || typeof options.target !== "object" || Array.isArray(options.target)) throw new Error("target must be an object.");
  const tr = options.target as unknown as Record<string, unknown>;
  const targetClassName = nonEmpty(tr.className, "target.className", 300);
  const targetPath = nonEmpty(tr.path, "target.path", 1000);
  const explicitParameterName = optionalString(tr.parameterName, "target.parameterName", 200);
  if (!options.projectParameters || typeof options.projectParameters !== "object" || Array.isArray(options.projectParameters)) throw new Error("projectParameters must be a JSON object.");
  assertJsonSafe(options.projectParameters, "projectParameters");
  if (!Array.isArray(options.classRegistry) || options.classRegistry.length < 1) throw new Error("classRegistry needs at least one entry.");
  if (options.classRegistry.length > 500) throw new Error("classRegistry is limited to 500 entries.");
  const registry: ParsedClassEntry[] = options.classRegistry.map((raw, index) => {
    const path = `classRegistry[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const record = raw as unknown as Record<string, unknown>;
    const className = nonEmpty(record.className, `${path}.className`, 500);
    const shortName = optionalString(record.shortName, `${path}.shortName`, 300) ?? lastSegment(className);
    const application = nonEmpty(record.application, `${path}.application`, 300);
    const factoryLocation = parseLocation(record.factoryLocation, `${path}.factoryLocation`);
    const bindingLocation = parseLocation(record.bindingLocation, `${path}.bindingLocation`);
    const cppLocation = parseLocation(record.cppLocation, `${path}.cppLocation`);
    const schema = record.schema === undefined ? [] : parseSchema(record.schema, `${path}.schema`);
    return { className, shortName, application, factoryLocation, bindingLocation, cppLocation, schema };
  });
  if (!options.build || typeof options.build !== "object" || Array.isArray(options.build)) throw new Error("build must be an object.");
  const br = options.build as unknown as Record<string, unknown>;
  const buildId = nonEmpty(br.buildId, "build.buildId", 200);
  const buildRevision = optionalString(br.revision, "build.revision", 300);
  let enabledApplications: string[] = [];
  if (br.enabledApplications !== undefined) {
    if (!Array.isArray(br.enabledApplications) || br.enabledApplications.length > 500) throw new Error("build.enabledApplications must be an array of up to 500 application names.");
    enabledApplications = br.enabledApplications.map((item, index) => nonEmpty(item, `build.enabledApplications[${index}]`, 300));
  }
  const enabledSet = new Set(enabledApplications);
  const schemaByClass = new Map<string, ParsedSchemaEntry[]>();
  if (br.schemaByClass !== undefined) {
    if (!br.schemaByClass || typeof br.schemaByClass !== "object" || Array.isArray(br.schemaByClass)) throw new Error("build.schemaByClass must be an object when given.");
    for (const [key, value] of Object.entries(br.schemaByClass as Record<string, unknown>)) {
      if (!key.trim()) throw new Error("build.schemaByClass contains an empty class key.");
      schemaByClass.set(key, parseSchema(value, `build.schemaByClass.${key}`));
    }
  }
  const defaultsByClass = new Map<string, Record<string, unknown>>();
  if (br.defaultsByClass !== undefined) {
    if (!br.defaultsByClass || typeof br.defaultsByClass !== "object" || Array.isArray(br.defaultsByClass)) throw new Error("build.defaultsByClass must be an object when given.");
    for (const [key, value] of Object.entries(br.defaultsByClass as Record<string, unknown>)) {
      if (!key.trim()) throw new Error("build.defaultsByClass contains an empty class key.");
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`build.defaultsByClass.${key} must be an object.`);
      const record = value as Record<string, unknown>;
      const defaults: Record<string, unknown> = {};
      for (const [name, defaultValue] of Object.entries(record)) {
        if (!name.trim()) throw new Error(`build.defaultsByClass.${key} contains an empty parameter name.`);
        assertJsonSafe(defaultValue, `build.defaultsByClass.${key}.${name}`);
        defaults[name] = defaultValue;
      }
      defaultsByClass.set(key, defaults);
    }
  }

  // Resolve class through exact qualified name first, then short name.
  let candidates = registry.filter(entry => entry.className === targetClassName);
  if (candidates.length === 0) candidates = registry.filter(entry => entry.shortName === targetClassName);
  const candidateRows = candidates.map(entry => ({
    className: entry.className, shortName: entry.shortName, application: entry.application,
    availableApplication: enabledSet.has(entry.application),
    factoryLocation: entry.factoryLocation, bindingLocation: entry.bindingLocation, cppLocation: entry.cppLocation,
  }));
  let classStatus: CaseImplementationReport["classResolution"]["status"];
  let selectedEntry: ParsedClassEntry | null = null;
  const classReasons: string[] = [];
  if (candidates.length === 0) {
    classStatus = "class-not-found";
    classReasons.push(`No class registry entry matches "${targetClassName}" (tried exact qualified name and short name).`);
  } else if (candidates.length > 1) {
    classStatus = "ambiguous-class";
    classReasons.push(`Class name "${targetClassName}" is ambiguous across ${candidates.length} candidates: ${candidates.map(entry => `${entry.className} [${entry.application}]`).join("; ")}; label the application-specific candidate before resolving.`);
  } else {
    selectedEntry = candidates[0];
    if (!enabledSet.has(selectedEntry.application)) {
      classStatus = "unavailable-plugin";
      classReasons.push(`Application "${selectedEntry.application}" is not enabled in selected build "${buildId}" (enabled: ${enabledApplications.length > 0 ? enabledApplications.join(", ") : "none"}); the class plugin is unavailable.`);
    } else {
      classStatus = "resolved";
    }
  }
  const locations = selectedEntry === null ? null : {
    factory: selectedEntry.factoryLocation, binding: selectedEntry.bindingLocation, cpp: selectedEntry.cppLocation,
  };
  const parameterName = explicitParameterName ?? lastSegment(targetPath);
  const lookup = lookupPath(options.projectParameters, targetPath);
  const currentValueType = lookup.present ? jsonType(lookup.value) : null;

  let parameterResolution: CaseImplementationReport["parameterResolution"] = null;
  let schemaDiff: CaseImplementationReport["schemaDiff"] = { compared: false, buildSchemaChanged: false, added: [], removed: [], changed: [] };
  let completion: CaseImplementationReport["completion"] = {
    available: false, className: null, schemaSource: null, parameterNames: [], entries: [], defaults: {}, missingRequired: [], reason: null,
  };
  const parameterIssues: string[] = [];
  let status: CaseImplementationStatus = classStatus;

  if (classStatus === "resolved" && selectedEntry !== null) {
    const buildSchemaKey = schemaByClass.has(selectedEntry.className)
      ? selectedEntry.className
      : schemaByClass.has(selectedEntry.shortName) ? selectedEntry.shortName : null;
    const buildSchema = buildSchemaKey !== null ? schemaByClass.get(buildSchemaKey) ?? null : null;
    const buildDefaults = defaultsByClass.get(selectedEntry.className) ?? defaultsByClass.get(selectedEntry.shortName) ?? {};
    const effectiveSchema = buildSchema ?? selectedEntry.schema;
    const schemaSource: "build" | "registry" | "none" = buildSchema !== null ? "build" : selectedEntry.schema.length > 0 ? "registry" : "none";
    if (buildSchema !== null) {
      const registryMap = new Map(selectedEntry.schema.map(entry => [entry.name, entry]));
      const buildMap = new Map(buildSchema.map(entry => [entry.name, entry]));
      const added = buildSchema.filter(entry => !registryMap.has(entry.name)).map(entry => entry.name);
      const removed = selectedEntry.schema.filter(entry => !buildMap.has(entry.name)).map(entry => entry.name);
      const changed: CaseSchemaChange[] = [];
      for (const [name, buildEntry] of buildMap) {
        const registryEntry = registryMap.get(name);
        if (!registryEntry || schemaSignature(registryEntry) === schemaSignature(buildEntry)) continue;
        const fields: string[] = [];
        if (registryEntry.type !== buildEntry.type) fields.push("type");
        if (registryEntry.required !== buildEntry.required) fields.push("required");
        if (stableJson(registryEntry.hasDefault ? registryEntry.defaultValue : null) !== stableJson(buildEntry.hasDefault ? buildEntry.defaultValue : null)) fields.push("defaultValue");
        if (stableJson(registryEntry.enum) !== stableJson(buildEntry.enum)) fields.push("enum");
        if (registryEntry.description !== buildEntry.description) fields.push("description");
        changed.push({ name, fields, registry: schemaShape(registryEntry), build: schemaShape(buildEntry) });
      }
      schemaDiff = {
        compared: true,
        buildSchemaChanged: added.length > 0 || removed.length > 0 || changed.length > 0,
        added: added.sort(), removed: removed.sort(), changed: changed.sort((a, b) => a.name.localeCompare(b.name)),
      };
    }
    const schemaEntry = effectiveSchema.find(entry => entry.name === parameterName) ?? null;
    const buildDefaultPresent = Object.prototype.hasOwnProperty.call(buildDefaults, parameterName);
    const defaultSource: "build" | "schema" | null = buildDefaultPresent ? "build" : schemaEntry?.hasDefault ? "schema" : null;
    const effectiveDefault = buildDefaultPresent ? buildDefaults[parameterName] : schemaEntry?.hasDefault ? schemaEntry.defaultValue : null;
    const typeValid = schemaEntry === null ? null : lookup.present ? matchesType(lookup.value, schemaEntry.type) : effectiveDefault !== null ? matchesType(effectiveDefault, schemaEntry.type) : null;
    const enumValid = schemaEntry === null || schemaEntry.enum === null ? null : lookup.present
      ? schemaEntry.enum.some(value => value === lookup.value)
      : effectiveDefault !== null ? schemaEntry.enum.some(value => value === effectiveDefault) : null;
    let source: "case-settings" | "default" | "missing";
    let effectiveValue: unknown;
    if (lookup.present) {
      source = "case-settings";
      effectiveValue = lookup.value;
      if (schemaEntry === null && schemaSource !== "none") parameterIssues.push(`Parameter "${parameterName}" at path "${targetPath}" is not declared in the ${schemaSource} schema for class "${selectedEntry.className}".`);
      if (schemaEntry !== null && typeValid === false) parameterIssues.push(`Expected type ${schemaEntry.type} for parameter "${parameterName}" but found ${currentValueType}.`);
      if (schemaEntry !== null && enumValid === false) parameterIssues.push(`Value for parameter "${parameterName}" is not one of the allowed enum values (${(schemaEntry.enum ?? []).map(value => JSON.stringify(value)).join(", ")}).`);
    } else if (schemaEntry !== null) {
      if (defaultSource === null && schemaEntry.required) {
        source = "missing";
        effectiveValue = null;
        parameterIssues.push(`Required parameter "${parameterName}" is missing at "${targetPath}" and has no default in the selected build.`);
      } else if (defaultSource !== null) {
        source = "default";
        effectiveValue = effectiveDefault;
        if (typeValid === false) parameterIssues.push(`Default value for parameter "${parameterName}" does not match type ${schemaEntry.type}.`);
        if (enumValid === false) parameterIssues.push(`Default value for parameter "${parameterName}" is not one of the allowed enum values.`);
      } else {
        source = "missing";
        effectiveValue = null;
      }
    } else {
      source = "missing";
      effectiveValue = null;
      if (schemaSource !== "none") parameterIssues.push(`Parameter "${parameterName}" at path "${targetPath}" is not declared in the ${schemaSource} schema for class "${selectedEntry.className}".`);
    }
    parameterResolution = {
      available: true, parameterName, schemaSource, schemaEntry, currentPresent: lookup.present, currentValue: lookup.present ? lookup.value : null,
      effectiveValue, source, defaultSource, required: schemaEntry?.required ?? null, typeValid, enumValid, issues: parameterIssues,
    };
    const defaults: Record<string, unknown> = {};
    for (const entry of effectiveSchema) {
      if (Object.prototype.hasOwnProperty.call(buildDefaults, entry.name)) defaults[entry.name] = buildDefaults[entry.name];
      else if (entry.hasDefault) defaults[entry.name] = entry.defaultValue;
    }
    const missingRequired = effectiveSchema
      .filter(entry => entry.required && !entry.hasDefault && !Object.prototype.hasOwnProperty.call(buildDefaults, entry.name))
      .map(entry => entry.name);
    completion = {
      available: schemaSource !== "none", className: selectedEntry.className, schemaSource,
      parameterNames: effectiveSchema.map(entry => entry.name), entries: effectiveSchema, defaults, missingRequired,
      reason: schemaSource === "none" ? `No parameter schema is declared for class "${selectedEntry.className}" in the registry or selected build.` : null,
    };
    status = parameterIssues.length > 0 ? "parameter-issue" : "resolved";
  } else {
    completion = {
      available: false, className: null, schemaSource: null, parameterNames: [], entries: [], defaults: {}, missingRequired: [],
      reason: `Class resolution is ${classStatus}; completion is unavailable.`,
    };
  }

  const findings: string[] = [];
  findings.push(`Case-setting trace for "${targetClassName}" parameter "${parameterName}" at path "${targetPath}" against build "${buildId}"${buildRevision ? ` (revision ${buildRevision})` : ""}: class resolution ${classStatus}.`);
  for (const reason of classReasons) findings.push(reason);
  if (locations !== null) findings.push(`Implementation chain: factory ${locations.factory.file}${locations.factory.line !== null ? `:${locations.factory.line}` : ""}${locations.factory.symbol ? ` (${locations.factory.symbol})` : ""} -> Python binding ${locations.binding.file}${locations.binding.line !== null ? `:${locations.binding.line}` : ""}${locations.binding.symbol ? ` (${locations.binding.symbol})` : ""} -> C++ ${locations.cpp.file}${locations.cpp.line !== null ? `:${locations.cpp.line}` : ""}${locations.cpp.symbol ? ` (${locations.cpp.symbol})` : ""}.`);
  if (classStatus === "ambiguous-class") {
    for (const candidate of candidateRows) findings.push(`Ambiguous candidate "${candidate.className}" [${candidate.shortName}] from application "${candidate.application}"${candidate.availableApplication ? "" : " (application not enabled)"}: factory ${candidate.factoryLocation.file}${candidate.factoryLocation.line !== null ? `:${candidate.factoryLocation.line}` : ""}, binding ${candidate.bindingLocation.file}, C++ ${candidate.cppLocation.file}.`);
  }
  if (classStatus === "unavailable-plugin" && selectedEntry !== null) {
    findings.push(`Unavailable plugin: application "${selectedEntry.application}" is not in build.enabledApplications (${enabledApplications.length > 0 ? enabledApplications.join(", ") : "none"}).`);
  }
  if (lookup.present) findings.push(`Setting "${targetPath}" is present with type ${currentValueType} and value ${stableJson(lookup.value)}.`);
  else findings.push(`Setting "${targetPath}" is not present: ${lookup.reason}`);
  if (parameterResolution !== null) {
    findings.push(`Parameter resolution: schemaSource=${parameterResolution.schemaSource}, source=${parameterResolution.source}${parameterResolution.defaultSource ? ` (${parameterResolution.defaultSource} default)` : ""}, effective ${parameterResolution.effectiveValue === null ? "null" : stableJson(parameterResolution.effectiveValue)}, required=${parameterResolution.required === null ? "unknown" : String(parameterResolution.required)}.`);
    for (const issue of parameterIssues) findings.push(`Parameter issue: ${issue}`);
    if (schemaDiff.compared) findings.push(`Selected build schema ${schemaDiff.buildSchemaChanged ? "changed" : "matches registry"}: added [${schemaDiff.added.join(", ")}], removed [${schemaDiff.removed.join(", ")}], changed [${schemaDiff.changed.map(change => `${change.name}:${change.fields.join("+")}`).join(", ")}].`);
    else findings.push(`No build schema override was supplied; using ${parameterResolution.schemaSource} schema.`);
  }
  if (completion.available) findings.push(`Completion from ${completion.schemaSource} schema: parameters [${completion.parameterNames.join(", ")}], defaults ${stableJson(completion.defaults)}, required without defaults [${completion.missingRequired.join(", ")}].`);
  else findings.push(`Completion unavailable: ${completion.reason}`);

  return {
    version: 1,
    target: {
      className: targetClassName, path: targetPath, parameterName,
      currentPresent: lookup.present, currentValue: lookup.present ? lookup.value : null,
      valueType: currentValueType, lookupReason: lookup.reason,
    },
    build: { buildId, revision: buildRevision, enabledApplications },
    classResolution: {
      requestedClassName: targetClassName, status: classStatus,
      resolvedClassName: selectedEntry?.className ?? null, resolvedShortName: selectedEntry?.shortName ?? null,
      application: selectedEntry?.application ?? null,
      availableApplication: selectedEntry === null ? null : enabledSet.has(selectedEntry.application),
      candidates: candidateRows, locations, reasons: classReasons,
    },
    parameterResolution,
    schemaDiff,
    completion,
    status,
    executionAllowed: false,
    findings,
    formula: `Target class matching first filters registry entries by exact className === target.className; if none match, it filters by exact shortName (entry.shortName or the last dot-separated className segment). Zero matches is class-not-found; more than one is ambiguous-class with candidate locations; one match whose application is not in build.enabledApplications is unavailable-plugin; otherwise resolved. The setting path is split on dots and traversed through plain objects/arrays (numeric segments index arrays) starting at projectParameters; missing traversal yields present=false with a lookup reason. Schema source is the selected build's schemaByClass override (keyed by resolved className else shortName) when present, else the registry schema, else none; schemaDiff compares build entries with registry entries by name and reports added/removed names and changed entries over type/required/defaultValue/enum/description. Parameter name is target.parameterName or the last path segment; effective default is build.defaultsByClass[name] (build) else schema.defaultValue (schema). If the current value is present, source=case-settings and effectiveValue=current value; else a default gives source=default and effectiveValue=default; else required without default yields source=missing, effectiveValue=null and an issue; otherwise missing/null. Type validation uses JSON type matching (integer requires Number.isInteger, any accepts all), enum validation requires strict primitive membership, and an undeclared parameter under a non-none schema is an issue; any issue makes status parameter-issue. Completion lists selected-schema parameter names, defaults map, and required entries lacking defaults, or is unavailable when the class is unresolved/schema none.`,
    assumptions: [
      "ProjectParameters.json contents, class registry entries, schema entries, build identity/enabled applications, schema overrides and default overrides are explicit caller-supplied records; the tool reads no Python/C++/JSON files, imports no Python module, builds no Kratos application and runs no solver.",
      "The class is selected by the explicit target.className/registry match; the tool does not parse ProjectParameters.json's python_module/solver_type factory invocation or infer which class a setting belongs to. Source locations are declared labels and are not verified against files.",
      "A class is available only when its declared application appears in build.enabledApplications; an empty/omitted list makes all applications unavailable. Build schema overrides replace (not merge with) the registry schema for that class, and build default overrides take precedence over schema defaults.",
      "Schema type checks cover JSON-level string/number/integer/boolean/array/object/any types; enum membership is exact primitive equality; unknown schema fields or descriptions are metadata only. Parameter resolution accepts a missing optional parameter with no default as source=missing and effectiveValue=null without an issue.",
      "Ambiguous classes are labelled with every candidate's application, availability and factory/binding/C++ locations rather than guessing; when class resolution is not resolved, parameter/completion resolution is withheld and diagnostic status mirrors the class problem.",
    ],
    exclusions: [
      "No actual Python factory resolution, pybind11 binding inspection, C++ header/source parsing, dynamic-library loading, compiler/build probing or Kratos execution occurs; a resolved trace proves only the consistency of declared registry/schema/build records.",
      "Schema changes are detected only by explicit build.schemaByClass overrides compared to the registry schema; implicit package migrations, generated parameter code, runtime validators, aliases, nested sub-schema constraints, units or semantic default behaviour beyond JSON values are not verified.",
      "Ambiguous duplicate classes are never disambiguated by namespace heuristics beyond exact qualified-name and short-name matching; unavailable-plugin classification depends solely on enabledApplications (no plugin path/ABI/version check), and parameter path lookup supports simple dotted identifiers/numeric array indices only.",
      "The trace does not modify ProjectParameters.json, create component registrations or execute builds/solvers; completion/default metadata is advisory and does not guarantee that a generated case validates or runs in the selected Kratos build.",
    ],
  };
}

export function caseImplementationTool(): AppTool {
  return {
    name: "app__run_case_implementation_trace",
    description:
      "Read-only trace of a ProjectParameters.json setting path through explicit Python factory, binding and C++ locations. Resolves a class from a registry using the selected build's enabled applications, labels ambiguous duplicate class names with candidates and marks unavailable plugins; derives build-selected parameter schema/diff, completion names and defaults; validates current/default parameter presence, type, required, enum and undeclared-schema issues; and returns source locations and a proposed issue trace. Never reads files, builds, loads plugins or runs Kratos.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["target", "projectParameters", "classRegistry", "build"],
      properties: {
        target: {
          type: "object", additionalProperties: false, required: ["className", "path"],
          properties: { className: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 }, parameterName: { type: "string", minLength: 1 } },
        },
        projectParameters: { type: "object", additionalProperties: true },
        classRegistry: {
          type: "array", minItems: 1, maxItems: 500,
          items: {
            type: "object", additionalProperties: false, required: ["className", "application", "factoryLocation", "bindingLocation", "cppLocation"],
            properties: {
              className: { type: "string", minLength: 1 }, shortName: { type: "string", minLength: 1 }, application: { type: "string", minLength: 1 },
              factoryLocation: { type: "object", additionalProperties: true }, bindingLocation: { type: "object", additionalProperties: true }, cppLocation: { type: "object", additionalProperties: true },
              schema: { type: "array", maxItems: 500, items: { type: "object", additionalProperties: true } },
            },
          },
        },
        build: {
          type: "object", additionalProperties: false, required: ["buildId"],
          properties: {
            buildId: { type: "string", minLength: 1 }, revision: { type: "string", minLength: 1 },
            enabledApplications: { type: "array", maxItems: 500, items: { type: "string", minLength: 1 } },
            schemaByClass: { type: "object", additionalProperties: true }, defaultsByClass: { type: "object", additionalProperties: true },
          },
        },
      },
    },
    invoke: async (args) => evaluateCaseImplementation(args as unknown as CaseImplementationOptions),
  };
}
