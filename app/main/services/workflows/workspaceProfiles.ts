/**
 * Portable multi-root workspace-profile audit over explicit profile and
 * reopened-machine records (pure, Electron-free; no filesystem access).
 *
 * Exports a sanitized portable profile (roots with ${HOME} placeholders, build
 * presets, launch targets, applications and path aliases), keeps trust grants,
 * credentials, private vault locations and machine paths local and excluded,
 * reopens the profile under a different home directory, applies reviewed root
 * and application remappings, verifies relative references stay inside their
 * intended checkout, verifies root markers/applications against the supplied
 * reopened files, and suggests review-required mappings for unresolved roles or
 * applications. Nothing is written or launched.
 */
import type { AppTool } from "../chat/appTools";

export interface WorkspaceRootInput { role: string; label?: string; path: string; marker?: string; required?: boolean; }
export interface BuildPresetInput { name: string; rootRole: string; buildDirectory: string; generator?: string; }
export interface WorkspaceApplicationInput { name: string; rootRole: string; relativePath: string; }
export interface LaunchTargetInput {
  name: string;
  application?: string;
  program?: string;
  rootRole?: string;
  workingDirectory?: string;
  arguments?: string[];
}
export interface PathAliasInput { name: string; rootRole: string; paths: string[]; }
interface ParsedLaunchTarget {
  name: string; application?: string; program?: string; rootRole?: string; workingDirectory?: string; arguments?: string[];
}
export interface WorkspaceProfileInput {
  name: string;
  schemaVersion?: number;
  roots: WorkspaceRootInput[];
  buildPresets?: BuildPresetInput[];
  applications?: WorkspaceApplicationInput[];
  launchTargets?: LaunchTargetInput[];
  pathAliases?: PathAliasInput[];
}
export interface WorkspaceLocalStateInput {
  trustGrants?: Array<{ rootRole?: string; path?: string; scope?: string }>;
  credentials?: Array<{ service: string; reference?: string }>;
  privateVaultLocations?: Array<{ path: string; label?: string }>;
  machinePaths?: string[];
}
export interface WorkspaceProfileOptions {
  profile: WorkspaceProfileInput;
  localState?: WorkspaceLocalStateInput;
  reopen: {
    homeDirectory: string;
    roots?: Record<string, string>;
    applicationMappings?: Record<string, string>;
    files: string[];
  };
}

export interface MappingSuggestion {
  kind: "root" | "application";
  target: string;
  suggestedPath: string;
  requiresReview: true;
  reason: string;
}
export interface ResolvedRootRow {
  role: string;
  label: string | null;
  required: boolean;
  template: string;
  resolvedPath: string;
  mapped: boolean;
  marker: string | null;
  markerVerified: boolean | null;
  exists: boolean;
  unresolvedReason: string | null;
  suggestions: MappingSuggestion[];
}
export interface ResolvedApplicationRow {
  name: string;
  rootRole: string;
  relativePath: string;
  resolvedPath: string;
  mapped: boolean;
  source: "relative" | "remapped";
  exists: boolean;
  unresolvedReason: string | null;
  suggestions: MappingSuggestion[];
}
export interface ResolvedReferenceRow {
  kind: "buildPreset" | "launchTarget" | "pathAlias";
  name: string;
  rootRole: string;
  template: string;
  resolvedPath: string;
  relative: boolean;
  insideDeclaredRoot: boolean;
  rootUnresolved: boolean;
  exists: boolean;
  unresolvedReason: string | null;
  generator?: string | null;
  application?: string | null;
  workingDirectory?: string | null;
  arguments?: string[];
}
export interface WorkspaceProfileReport {
  version: 1;
  profileName: string;
  portable: {
    portable: boolean;
    warnings: string[];
    profile: {
      name: string;
      schemaVersion: 1;
      roots: Array<{ role: string; label?: string; path: string; marker?: string; required: boolean }>;
      buildPresets: Array<{ name: string; rootRole: string; buildDirectory: string; generator?: string }>;
      applications: Array<{ name: string; rootRole: string; relativePath: string }>;
      launchTargets: Array<{ name: string; application?: string; program?: string; rootRole?: string; workingDirectory?: string; arguments?: string[] }>;
      pathAliases: Array<{ name: string; rootRole: string; paths: string[] }>;
    };
    placeholders: { usesHomePlaceholder: boolean; rootPlaceholderRoles: string[] };
  };
  localOnly: {
    keptLocal: true;
    excludedKeys: string[];
    trustGrantsCount: number;
    credentialsCount: number;
    privateVaultLocationsCount: number;
    machinePathsCount: number;
    note: string;
  };
  reopen: {
    homeDirectory: string;
    roots: Array<{ role: string; path: string }>;
    applicationMappings: Array<{ name: string; path: string }>;
    filesCount: number;
  };
  roots: ResolvedRootRow[];
  applications: ResolvedApplicationRow[];
  references: {
    buildPresets: ResolvedReferenceRow[];
    launchTargets: ResolvedReferenceRow[];
    pathAliases: ResolvedReferenceRow[];
  };
  unresolvedRoles: string[];
  unresolvedApplications: string[];
  mappingSuggestions: MappingSuggestion[];
  unresolvedReferences: Array<{ kind: string; name: string; reason: string }>;
  ready: boolean;
  requiresReview: boolean;
  blockingReasons: string[];
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolOrDefault = (value: unknown, path: string, fallback: boolean): boolean => {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const integer = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);

function normalizePosix(input: string): string {
  const raw = input.replace(/\\/g, "/");
  const absolute = raw.startsWith("/");
  const stack: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") stack.pop();
      else if (!absolute) stack.push("..");
    } else {
      stack.push(part);
    }
  }
  const joined = stack.join("/");
  if (absolute) return joined ? `/${joined}` : "/";
  return joined || ".";
}
function joinPosix(base: string, relative: string): string {
  const rel = relative.replace(/\\/g, "/");
  if (rel.startsWith("/")) return normalizePosix(rel);
  const b = normalizePosix(base);
  return normalizePosix(b === "/" ? `/${rel}` : `${b}/${rel}`);
}
function dirnamePosix(path: string): string {
  const normalized = normalizePosix(path);
  const index = normalized.lastIndexOf("/");
  if (index < 0) return ".";
  if (index === 0) return "/";
  return normalized.slice(0, index);
}
function basenamePosix(path: string): string {
  const normalized = normalizePosix(path);
  const index = normalized.lastIndexOf("/");
  return index < 0 ? normalized : normalized.slice(index + 1);
}
function isInsidePosix(base: string, candidate: string): boolean {
  const b = normalizePosix(base);
  const c = normalizePosix(candidate);
  if (c === b) return true;
  return c.startsWith(b === "/" ? "/" : `${b}/`);
}

interface TemplateContext { homeDirectory: string; roots: Record<string, string>; }
function validateTemplate(template: string, path: string, rootRoles: Set<string>, allowRootTokens: boolean): string[] {
  const tokenRoles: string[] = [];
  const tokenRegex = /\$\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(template)) !== null) {
    const token = match[1];
    if (token === "HOME") continue;
    if (allowRootTokens && token.startsWith("ROOT:")) {
      const role = token.slice(5);
      if (!role || !rootRoles.has(role)) throw new Error(`${path} references unknown root role "${role}".`);
      tokenRoles.push(role);
      continue;
    }
    throw new Error(`${path} uses unsupported template placeholder "${token}".`);
  }
  const remainder = template.replace(tokenRegex, "");
  if (remainder.includes("${") || remainder.includes("}")) throw new Error(`${path} contains a malformed template placeholder.`);
  return tokenRoles;
}
function expandTemplate(template: string, context: TemplateContext, path: string): string {
  return template.replace(/\$\{([^}]*)\}/g, (_full, token: string) => {
    if (token === "HOME") return context.homeDirectory;
    if (token.startsWith("ROOT:")) {
      const role = token.slice(5);
      const value = context.roots[role];
      if (value === undefined) throw new Error(`${path} references unresolved root role "${role}".`);
      return value;
    }
    throw new Error(`${path} uses unsupported template placeholder "${token}".`);
  });
}
function expandToPath(template: string, context: TemplateContext, baseRootPath: string, path: string): string {
  const expanded = expandTemplate(template, context, path);
  if (expanded.startsWith("/")) return normalizePosix(expanded);
  return joinPosix(baseRootPath, expanded);
}
function existsInFiles(files: Set<string>, path: string, directory: boolean): boolean {
  const target = normalizePosix(path);
  if (files.has(target)) return true;
  if (directory) {
    for (const file of files) if (file.startsWith(target === "/" ? "/" : `${target}/`)) return true;
  }
  // A launch target may be a directory entry or an executable file; also allow descendants for directory checks only.
  return false;
}

export function evaluateWorkspaceProfile(options: WorkspaceProfileOptions): WorkspaceProfileReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Workspace-profile arguments must be an object.");
  const rawProfile = options.profile;
  if (!rawProfile || typeof rawProfile !== "object" || Array.isArray(rawProfile)) throw new Error("profile must be an object.");
  const pr = rawProfile as unknown as Record<string, unknown>;
  const profileName = nonEmpty(pr.name, "profile.name", 200);
  if (pr.schemaVersion !== undefined && pr.schemaVersion !== 1) throw new Error("profile.schemaVersion must be 1 when given.");
  if (!Array.isArray(pr.roots) || pr.roots.length < 1) throw new Error("profile.roots needs at least one root.");
  if (pr.roots.length > 50) throw new Error("profile.roots is limited to 50 entries.");
  const rootRoles = new Set<string>();
  const roots: Array<{ role: string; label: string | null; path: string; marker: string | null; required: boolean }> = pr.roots.map((raw, index) => {
    const path = `profile.roots[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const rr = raw as unknown as Record<string, unknown>;
    const role = nonEmpty(rr.role, `${path}.role`, 100);
    if (rootRoles.has(role)) throw new Error(`Duplicate root role "${role}".`);
    rootRoles.add(role);
    const rootPath = nonEmpty(rr.path, `${path}.path`, 1000);
    validateTemplate(rootPath, `${path}.path`, rootRoles, false);
    const label = optionalString(rr.label, `${path}.label`, 200);
    const marker = optionalString(rr.marker, `${path}.marker`, 300);
    const required = boolOrDefault(rr.required, `${path}.required`, true);
    return { role, label, path: rootPath, marker, required };
  });

  const rawBuildPresets = pr.buildPresets ?? [];
  if (!Array.isArray(rawBuildPresets)) throw new Error("profile.buildPresets must be an array when given.");
  if (rawBuildPresets.length > 100) throw new Error("profile.buildPresets is limited to 100 entries.");
  const buildNames = new Set<string>();
  const buildPresets = rawBuildPresets.map((raw, index) => {
    const path = `profile.buildPresets[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const br = raw as unknown as Record<string, unknown>;
    const name = nonEmpty(br.name, `${path}.name`, 200);
    if (buildNames.has(name)) throw new Error(`Duplicate build preset name "${name}".`);
    buildNames.add(name);
    const rootRole = nonEmpty(br.rootRole, `${path}.rootRole`, 100);
    if (!rootRoles.has(rootRole)) throw new Error(`${path}.rootRole references unknown root role "${rootRole}".`);
    const buildDirectory = nonEmpty(br.buildDirectory, `${path}.buildDirectory`, 1000);
    validateTemplate(buildDirectory, `${path}.buildDirectory`, rootRoles, true);
    const generator = optionalString(br.generator, `${path}.generator`, 200);
    return { name, rootRole, buildDirectory, ...(generator !== null ? { generator } : {}) };
  });

  const rawApplications = pr.applications ?? [];
  if (!Array.isArray(rawApplications)) throw new Error("profile.applications must be an array when given.");
  if (rawApplications.length > 100) throw new Error("profile.applications is limited to 100 entries.");
  const appNames = new Set<string>();
  const applications = rawApplications.map((raw, index) => {
    const path = `profile.applications[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const ar = raw as unknown as Record<string, unknown>;
    const name = nonEmpty(ar.name, `${path}.name`, 200);
    if (appNames.has(name)) throw new Error(`Duplicate application name "${name}".`);
    appNames.add(name);
    const rootRole = nonEmpty(ar.rootRole, `${path}.rootRole`, 100);
    if (!rootRoles.has(rootRole)) throw new Error(`${path}.rootRole references unknown root role "${rootRole}".`);
    const relativePath = nonEmpty(ar.relativePath, `${path}.relativePath`, 1000);
    const normalizedRel = normalizePosix(relativePath);
    if (normalizedRel.startsWith("/") || normalizedRel === ".." || normalizedRel.startsWith("../")) throw new Error(`${path}.relativePath must be a relative path inside its root.`);
    return { name, rootRole, relativePath: normalizedRel };
  });
  const appByRole = new Map(applications.map(app => [app.name, app]));

  const rawLaunchTargets = pr.launchTargets ?? [];
  if (!Array.isArray(rawLaunchTargets)) throw new Error("profile.launchTargets must be an array when given.");
  if (rawLaunchTargets.length > 100) throw new Error("profile.launchTargets is limited to 100 entries.");
  const launchNames = new Set<string>();
  const launchTargets: ParsedLaunchTarget[] = rawLaunchTargets.map((raw, index): ParsedLaunchTarget => {
    const path = `profile.launchTargets[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const lr = raw as unknown as Record<string, unknown>;
    const name = nonEmpty(lr.name, `${path}.name`, 200);
    if (launchNames.has(name)) throw new Error(`Duplicate launch target name "${name}".`);
    launchNames.add(name);
    const application = optionalString(lr.application, `${path}.application`, 200);
    const program = optionalString(lr.program, `${path}.program`, 1000);
    if ((application === null) === (program === null)) throw new Error(`${path} must provide exactly one of application or program.`);
    if (application !== null) {
      const app = appByRole.get(application);
      if (!app) throw new Error(`${path}.application references unknown application "${application}".`);
      if (lr.rootRole !== undefined) {
        const rootRole = nonEmpty(lr.rootRole, `${path}.rootRole`, 100);
        if (rootRole !== app.rootRole) throw new Error(`${path}.rootRole does not match application rootRole "${app.rootRole}".`);
      }
    } else {
      const rootRole = nonEmpty(lr.rootRole, `${path}.rootRole`, 100);
      if (!rootRoles.has(rootRole)) throw new Error(`${path}.rootRole references unknown root role "${rootRole}".`);
      validateTemplate(program as string, `${path}.program`, rootRoles, true);
    }
    const workingDirectory = optionalString(lr.workingDirectory, `${path}.workingDirectory`, 1000);
    if (workingDirectory !== null) validateTemplate(workingDirectory, `${path}.workingDirectory`, rootRoles, true);
    let args: string[] | undefined;
    if (lr.arguments !== undefined) {
      if (!Array.isArray(lr.arguments) || lr.arguments.length > 200) throw new Error(`${path}.arguments must be an array of up to 200 strings.`);
      args = lr.arguments.map((arg, argIndex) => nonEmpty(arg, `${path}.arguments[${argIndex}]`, 500));
    }
    return {
      name,
      ...(application !== null ? { application } : { program: program as string, rootRole: nonEmpty(lr.rootRole, `${path}.rootRole`, 100) }),
      ...(workingDirectory !== null ? { workingDirectory } : {}),
      ...(args !== undefined ? { arguments: args } : {}),
    };
  });

  const rawAliases = pr.pathAliases ?? [];
  if (!Array.isArray(rawAliases)) throw new Error("profile.pathAliases must be an array when given.");
  if (rawAliases.length > 100) throw new Error("profile.pathAliases is limited to 100 entries.");
  const aliasNames = new Set<string>();
  const pathAliases = rawAliases.map((raw, index) => {
    const path = `profile.pathAliases[${index}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
    const ar = raw as unknown as Record<string, unknown>;
    const name = nonEmpty(ar.name, `${path}.name`, 200);
    if (aliasNames.has(name)) throw new Error(`Duplicate path alias name "${name}".`);
    aliasNames.add(name);
    const rootRole = nonEmpty(ar.rootRole, `${path}.rootRole`, 100);
    if (!rootRoles.has(rootRole)) throw new Error(`${path}.rootRole references unknown root role "${rootRole}".`);
    if (!Array.isArray(ar.paths) || ar.paths.length < 1 || ar.paths.length > 100) throw new Error(`${path}.paths must list 1-100 paths.`);
    const paths = ar.paths.map((item, pathIndex) => {
      const template = nonEmpty(item, `${path}.paths[${pathIndex}]`, 1000);
      validateTemplate(template, `${path}.paths[${pathIndex}]`, rootRoles, true);
      return template;
    });
    return { name, rootRole, paths };
  });

  // Local-only state: validated and excluded from the portable profile.
  const localStateRaw = options.localState;
  let localState: WorkspaceLocalStateInput = {};
  if (localStateRaw !== undefined) {
    if (!localStateRaw || typeof localStateRaw !== "object" || Array.isArray(localStateRaw)) throw new Error("localState must be an object when given.");
    const lr = localStateRaw as unknown as Record<string, unknown>;
    if (lr.trustGrants !== undefined) {
      if (!Array.isArray(lr.trustGrants) || lr.trustGrants.length > 500) throw new Error("localState.trustGrants must be an array of up to 500 entries.");
      lr.trustGrants.forEach((raw, index) => {
        const path = `localState.trustGrants[${index}]`;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
        const gr = raw as unknown as Record<string, unknown>;
        optionalString(gr.rootRole, `${path}.rootRole`, 100);
        optionalString(gr.path, `${path}.path`, 1000);
        optionalString(gr.scope, `${path}.scope`, 200);
      });
    }
    if (lr.credentials !== undefined) {
      if (!Array.isArray(lr.credentials) || lr.credentials.length > 500) throw new Error("localState.credentials must be an array of up to 500 entries.");
      lr.credentials.forEach((raw, index) => {
        const path = `localState.credentials[${index}]`;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
        const cr = raw as unknown as Record<string, unknown>;
        nonEmpty(cr.service, `${path}.service`, 200);
        optionalString(cr.reference, `${path}.reference`, 200);
      });
    }
    if (lr.privateVaultLocations !== undefined) {
      if (!Array.isArray(lr.privateVaultLocations) || lr.privateVaultLocations.length > 500) throw new Error("localState.privateVaultLocations must be an array of up to 500 entries.");
      lr.privateVaultLocations.forEach((raw, index) => {
        const path = `localState.privateVaultLocations[${index}]`;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object.`);
        const vr = raw as unknown as Record<string, unknown>;
        nonEmpty(vr.path, `${path}.path`, 1000);
        optionalString(vr.label, `${path}.label`, 200);
      });
    }
    if (lr.machinePaths !== undefined) {
      if (!Array.isArray(lr.machinePaths) || lr.machinePaths.length > 500) throw new Error("localState.machinePaths must be an array of up to 500 strings.");
      lr.machinePaths.forEach((item, index) => nonEmpty(item, `localState.machinePaths[${index}]`, 1000));
    }
    localState = {
      ...(lr.trustGrants !== undefined ? { trustGrants: lr.trustGrants as WorkspaceLocalStateInput["trustGrants"] } : {}),
      ...(lr.credentials !== undefined ? { credentials: lr.credentials as WorkspaceLocalStateInput["credentials"] } : {}),
      ...(lr.privateVaultLocations !== undefined ? { privateVaultLocations: lr.privateVaultLocations as WorkspaceLocalStateInput["privateVaultLocations"] } : {}),
      ...(lr.machinePaths !== undefined ? { machinePaths: lr.machinePaths as string[] } : {}),
    };
  }
  const excludedKeys = ["trustGrants", "credentials", "privateVaultLocations", "machinePaths"].filter(key => (localState as Record<string, unknown>)[key] !== undefined);
  const localOnly = {
    keptLocal: true as const,
    excludedKeys,
    trustGrantsCount: localState.trustGrants?.length ?? 0,
    credentialsCount: localState.credentials?.length ?? 0,
    privateVaultLocationsCount: localState.privateVaultLocations?.length ?? 0,
    machinePathsCount: localState.machinePaths?.length ?? 0,
    note: "Trust grants, credentials, private vault locations and machine paths stay local and are excluded from the portable profile.",
  };

  // Reopen validation.
  const reopenRaw = options.reopen;
  if (!reopenRaw || typeof reopenRaw !== "object" || Array.isArray(reopenRaw)) throw new Error("reopen must be an object.");
  const rr = reopenRaw as unknown as Record<string, unknown>;
  const homeDirectory = nonEmpty(rr.homeDirectory, "reopen.homeDirectory", 1000);
  if (!homeDirectory.startsWith("/")) throw new Error("reopen.homeDirectory must be an absolute POSIX path.");
  const normalizedHome = normalizePosix(homeDirectory);
  if (!Array.isArray(rr.files)) throw new Error("reopen.files must be an array of absolute paths.");
  if (rr.files.length > 10000) throw new Error("reopen.files is limited to 10000 entries.");
  const files = new Set<string>(rr.files.map((file, index) => {
    const value = nonEmpty(file, `reopen.files[${index}]`, 1000);
    if (!value.startsWith("/")) throw new Error(`reopen.files[${index}] must be an absolute POSIX path.`);
    return normalizePosix(value);
  }));
  const rootMappingsRaw = rr.roots ?? {};
  if (!rootMappingsRaw || typeof rootMappingsRaw !== "object" || Array.isArray(rootMappingsRaw)) throw new Error("reopen.roots must be an object mapping roles to paths.");
  const rootMappings = new Map<string, string>();
  for (const [role, value] of Object.entries(rootMappingsRaw as Record<string, unknown>)) {
    if (!rootRoles.has(role)) throw new Error(`reopen.roots references unknown root role "${role}".`);
    rootMappings.set(role, normalizePosix(nonEmpty(value, `reopen.roots.${role}`, 1000)));
  }
  const appMappingsRaw = rr.applicationMappings ?? {};
  if (!appMappingsRaw || typeof appMappingsRaw !== "object" || Array.isArray(appMappingsRaw)) throw new Error("reopen.applicationMappings must be an object mapping names to paths.");
  const appMappings = new Map<string, string>();
  for (const [name, value] of Object.entries(appMappingsRaw as Record<string, unknown>)) {
    if (!appNames.has(name)) throw new Error(`reopen.applicationMappings references unknown application "${name}".`);
    appMappings.set(name, normalizePosix(nonEmpty(value, `reopen.applicationMappings.${name}`, 1000)));
  }

  // Resolve roots under the new home.
  const rootContextMap: Record<string, string> = {};
  const resolvedRootsBase = roots.map(root => {
    const defaultPath = expandToPath(root.path, { homeDirectory: normalizedHome, roots: {} }, normalizedHome, `profile.roots.${root.role}.path`);
    const mapped = rootMappings.has(root.role);
    const resolvedPath = mapped ? rootMappings.get(root.role) as string : defaultPath;
    rootContextMap[root.role] = resolvedPath;
    return { root, resolvedPath, defaultPath, mapped };
  });
  const buildRootRows = (): ResolvedRootRow[] => resolvedRootsBase.map(({ root, resolvedPath, mapped }) => {
    const exists = files.size > 0 && existsInFiles(files, resolvedPath, true);
    let markerVerified: boolean | null = null;
    let unresolvedReason: string | null = null;
    if (root.marker !== null) {
      markerVerified = files.has(joinPosix(resolvedPath, root.marker));
      if (!markerVerified) unresolvedReason = `Root "${root.role}" marker "${root.marker}" was not found under ${resolvedPath}${mapped ? " (mapped path)" : ""}.`;
    } else if (files.size > 0 && !exists) {
      unresolvedReason = `Root "${root.role}" path ${resolvedPath} does not exist in the reopened files list.`;
    }
    const suggestions: MappingSuggestion[] = [];
    if (unresolvedReason !== null) {
      const marker = root.marker;
      if (marker) {
        const seen = new Set<string>();
        for (const file of files) {
          if (basenamePosix(file) !== marker) continue;
          const candidate = dirnamePosix(file);
          if (seen.has(candidate) || candidate === resolvedPath) continue;
          seen.add(candidate);
          suggestions.push({
            kind: "root", target: root.role, suggestedPath: candidate, requiresReview: true,
            reason: `Candidate root for role "${root.role}" containing marker "${marker}"; review before mapping.`,
          });
          if (suggestions.length >= 100) break;
        }
      }
    }
    return {
      role: root.role, label: root.label, required: root.required, template: root.path, resolvedPath, mapped,
      marker: root.marker, markerVerified, exists, unresolvedReason, suggestions,
    };
  });
  const rootRows = buildRootRows();
  const rootRowByRole = new Map(rootRows.map(row => [row.role, row]));
  const templateContext: TemplateContext = { homeDirectory: normalizedHome, roots: rootContextMap };

  // Resolve applications and remappings.
  const applicationRows: ResolvedApplicationRow[] = applications.map(app => {
    const rootRow = rootRowByRole.get(app.rootRole) as ResolvedRootRow;
    const defaultPath = joinPosix(rootRow.resolvedPath, app.relativePath);
    const mapped = appMappings.has(app.name);
    const resolvedPath = mapped ? appMappings.get(app.name) as string : defaultPath;
    const exists = existsInFiles(files, resolvedPath, true);
    let unresolvedReason: string | null = null;
    if (!exists) unresolvedReason = mapped
      ? `Mapped application "${app.name}" path ${resolvedPath} does not exist in the reopened files list.`
      : `Application "${app.name}" was not found at ${resolvedPath}.`;
    const suggestions: MappingSuggestion[] = [];
    if (!exists) {
      const candidates = [...files].filter(file => basenamePosix(file) === app.name || file.endsWith(`/${app.relativePath}`));
      const unique = [...new Set(candidates)].slice(0, 100);
      for (const candidate of unique) {
        if (candidate === resolvedPath) continue;
        suggestions.push({
          kind: "application", target: app.name, suggestedPath: candidate, requiresReview: true,
          reason: `Candidate executable for application "${app.name}"; review before remapping.`,
        });
      }
    }
    return {
      name: app.name, rootRole: app.rootRole, relativePath: app.relativePath, resolvedPath,
      mapped, source: mapped ? "remapped" : "relative", exists, unresolvedReason, suggestions,
    };
  });
  const appRowByName = new Map(applicationRows.map(row => [row.name, row]));

  // Resolve references.
  const buildRows: ResolvedReferenceRow[] = buildPresets.map(preset => {
    const rootRow = rootRowByRole.get(preset.rootRole) as ResolvedRootRow;
    const template = preset.buildDirectory;
    const relative = !template.startsWith("/") && !template.startsWith("${");
    const resolvedPath = expandToPath(template, templateContext, rootRow.resolvedPath, `profile.buildPresets.${preset.name}.buildDirectory`);
    const insideDeclaredRoot = isInsidePosix(rootRow.resolvedPath, resolvedPath);
    const rootUnresolved = rootRow.unresolvedReason !== null;
    let unresolvedReason: string | null = null;
    if (rootUnresolved) unresolvedReason = `Root role "${preset.rootRole}" is unresolved: ${rootRow.unresolvedReason}`;
    else if (relative && !insideDeclaredRoot) unresolvedReason = `Relative build directory "${template}" escapes root "${preset.rootRole}".`;
    const exists = existsInFiles(files, resolvedPath, true);
    return {
      kind: "buildPreset", name: preset.name, rootRole: preset.rootRole, template, resolvedPath, relative,
      insideDeclaredRoot, rootUnresolved, exists, unresolvedReason,
      generator: preset.generator ?? null,
    };
  });
  const launchRows: ResolvedReferenceRow[] = launchTargets.map(target => {
    if (target.application) {
      const appRow = appRowByName.get(target.application) as ResolvedApplicationRow;
      const rootRole = appRow.rootRole;
      const rootRow = rootRowByRole.get(rootRole) as ResolvedRootRow;
      const template = `\${ROOT:${rootRole}}/${appRow.relativePath}`;
      const resolvedPath = appRow.resolvedPath;
      const insideDeclaredRoot = isInsidePosix(rootRow.resolvedPath, resolvedPath) || appRow.mapped;
      const rootUnresolved = rootRow.unresolvedReason !== null;
      let unresolvedReason: string | null = null;
      if (appRow.unresolvedReason !== null) unresolvedReason = `Application "${target.application}" is unresolved: ${appRow.unresolvedReason}`;
      else if (rootUnresolved) unresolvedReason = `Root role "${rootRole}" is unresolved: ${rootRow.unresolvedReason}`;
      let workingDirectory: string | null = null;
      if (target.workingDirectory !== undefined) {
        workingDirectory = expandToPath(target.workingDirectory, templateContext, rootRow.resolvedPath, `profile.launchTargets.${target.name}.workingDirectory`);
        if (unresolvedReason === null && rootUnresolved) unresolvedReason = `Root role "${rootRole}" is unresolved: ${rootRow.unresolvedReason}`;
      }
      return {
        kind: "launchTarget" as const, name: target.name, rootRole, template, resolvedPath, relative: false,
        insideDeclaredRoot, rootUnresolved, exists: appRow.exists, unresolvedReason,
        application: target.application, workingDirectory, ...(target.arguments !== undefined ? { arguments: target.arguments } : {}),
      };
    }
    const rootRole = target.rootRole as string;
    const rootRow = rootRowByRole.get(rootRole) as ResolvedRootRow;
    const template = target.program as string;
    const relative = !template.startsWith("/") && !template.startsWith("${");
    const resolvedPath = expandToPath(template, templateContext, rootRow.resolvedPath, `profile.launchTargets.${target.name}.program`);
    const insideDeclaredRoot = isInsidePosix(rootRow.resolvedPath, resolvedPath);
    const rootUnresolved = rootRow.unresolvedReason !== null;
    const exists = existsInFiles(files, resolvedPath, false);
    let unresolvedReason: string | null = null;
    if (rootUnresolved) unresolvedReason = `Root role "${rootRole}" is unresolved: ${rootRow.unresolvedReason}`;
    else if (relative && !insideDeclaredRoot) unresolvedReason = `Relative launch program "${template}" escapes root "${rootRole}".`;
    else if (!exists) unresolvedReason = `Launch program ${resolvedPath} was not found in the reopened files list.`;
    let workingDirectory: string | null = null;
    if (target.workingDirectory !== undefined) {
      if (templateContext && target.workingDirectory !== undefined) {
        workingDirectory = expandToPath(target.workingDirectory, templateContext, rootRow.resolvedPath, `profile.launchTargets.${target.name}.workingDirectory`);
        if (unresolvedReason === null && rootUnresolved) unresolvedReason = `Root role "${rootRole}" is unresolved: ${rootRow.unresolvedReason}`;
      }
    }
    return {
      kind: "launchTarget" as const, name: target.name, rootRole, template, resolvedPath, relative,
      insideDeclaredRoot, rootUnresolved, exists, unresolvedReason, application: null, workingDirectory,
      ...(target.arguments !== undefined ? { arguments: target.arguments } : {}),
    };
  });
  const aliasRows: ResolvedReferenceRow[] = [];
  for (const alias of pathAliases) {
    const rootRow = rootRowByRole.get(alias.rootRole) as ResolvedRootRow;
    for (let pathIndex = 0; pathIndex < alias.paths.length; pathIndex++) {
      const template = alias.paths[pathIndex];
      const relative = !template.startsWith("/") && !template.startsWith("${");
      const resolvedPath = expandToPath(template, templateContext, rootRow.resolvedPath, `profile.pathAliases.${alias.name}.paths[${pathIndex}]`);
      const insideDeclaredRoot = isInsidePosix(rootRow.resolvedPath, resolvedPath);
      const rootUnresolved = rootRow.unresolvedReason !== null;
      let unresolvedReason: string | null = null;
      if (rootUnresolved) unresolvedReason = `Root role "${alias.rootRole}" is unresolved: ${rootRow.unresolvedReason}`;
      else if (relative && !insideDeclaredRoot) unresolvedReason = `Relative alias path "${template}" escapes root "${alias.rootRole}".`;
      aliasRows.push({
        kind: "pathAlias", name: alias.paths.length > 1 ? `${alias.name}[${pathIndex}]` : alias.name, rootRole: alias.rootRole,
        template, resolvedPath, relative, insideDeclaredRoot, rootUnresolved, exists: existsInFiles(files, resolvedPath, true),
        unresolvedReason,
      });
    }
  }
  const allReferences = [...buildRows, ...launchRows, ...aliasRows];
  return buildReport();

  function buildReport(): WorkspaceProfileReport {
    const unresolvedReferencesOut: Array<{ kind: string; name: string; reason: string }> = allReferences
      .filter(row => row.unresolvedReason !== null)
      .map(row => ({ kind: row.kind, name: row.name, reason: row.unresolvedReason as string }));
    const unresolvedRoles = rootRows.filter(row => row.unresolvedReason !== null).map(row => row.role);
    const unresolvedApplicationsOut = applicationRows.filter(row => row.unresolvedReason !== null).map(row => row.name);
    const mappingSuggestions: MappingSuggestion[] = [
      ...rootRows.flatMap(row => row.suggestions),
      ...applicationRows.flatMap(row => row.suggestions),
    ];
    const blockingReasons: string[] = [];
    for (const row of rootRows) if (row.required && row.unresolvedReason !== null) blockingReasons.push(row.unresolvedReason);
    for (const row of applicationRows) if (row.unresolvedReason !== null) blockingReasons.push(row.unresolvedReason);
    for (const reference of unresolvedReferencesOut) blockingReasons.push(`${reference.kind} "${reference.name}": ${reference.reason}`);
    const ready = blockingReasons.length === 0;
    const requiresReview = mappingSuggestions.length > 0;
    const warnings: string[] = [];
    const allTemplates: Array<{ path: string; template: string }> = [
      ...roots.map(root => ({ path: `roots.${root.role}.path`, template: root.path })),
      ...buildPresets.map(preset => ({ path: `buildPresets.${preset.name}.buildDirectory`, template: preset.buildDirectory })),
      ...launchTargets.flatMap(target => [
        ...(target.program ? [{ path: `launchTargets.${target.name}.program`, template: target.program }] : []),
        ...(target.workingDirectory ? [{ path: `launchTargets.${target.name}.workingDirectory`, template: target.workingDirectory }] : []),
      ]),
      ...pathAliases.flatMap(alias => alias.paths.map((template, index) => ({ path: `pathAliases.${alias.name}.paths[${index}]`, template }))),
    ];
    for (const item of allTemplates) {
      if (item.template.startsWith("/") && !item.template.includes("${HOME}")) warnings.push(`${item.path} is a literal absolute machine path ("${item.template}"); remapping may be needed on another machine.`);
    }
    const usesHomePlaceholder = allTemplates.some(item => item.template.includes("${HOME}"));
    const rootPlaceholderRoles = [...new Set(allTemplates.flatMap(item => [...item.template.matchAll(/\$\{ROOT:([^}]+)\}/g)].map(match => match[1])))].sort();
    const portableProfile = {
      name: profileName, schemaVersion: 1 as const,
      roots: roots.map(root => ({ role: root.role, ...(root.label !== null ? { label: root.label } : {}), path: root.path, ...(root.marker !== null ? { marker: root.marker } : {}), required: root.required })),
      buildPresets: buildPresets.map(preset => ({ name: preset.name, rootRole: preset.rootRole, buildDirectory: preset.buildDirectory, ...(preset.generator !== undefined ? { generator: preset.generator } : {}) })),
      applications: applications.map(app => ({ name: app.name, rootRole: app.rootRole, relativePath: app.relativePath })),
      launchTargets: launchTargets.map(target => ({
        name: target.name,
        ...(target.application !== undefined ? { application: target.application } : {}),
        ...(target.program !== undefined ? { program: target.program, rootRole: target.rootRole } : {}),
        ...(target.workingDirectory !== undefined ? { workingDirectory: target.workingDirectory } : {}),
        ...(target.arguments !== undefined ? { arguments: target.arguments } : {}),
      })),
      pathAliases: pathAliases.map(alias => ({ name: alias.name, rootRole: alias.rootRole, paths: alias.paths })),
    };
    const findings: string[] = [];
    findings.push(`Workspace profile "${profileName}": ${roots.length} root(s), ${buildPresets.length} build preset(s), ${applications.length} application(s), ${launchTargets.length} launch target(s), ${pathAliases.length} path alias(es); reopened under home ${normalizedHome} with ${files.size} file entry(ies).`);
    if (excludedKeys.length > 0) findings.push(`Local-only state kept out of the portable profile: ${excludedKeys.join(", ")} (trust grants ${localOnly.trustGrantsCount}, credentials ${localOnly.credentialsCount}, private vault locations ${localOnly.privateVaultLocationsCount}, machine paths ${localOnly.machinePathsCount}).`);
    for (const row of rootRows) {
      if (row.mapped) findings.push(`Root role "${row.role}" remapped to ${row.resolvedPath}${row.markerVerified === true ? ` (marker ${row.marker} verified)` : ""}.`);
      if (row.unresolvedReason !== null) findings.push(`Unresolved root role "${row.role}": ${row.unresolvedReason}${row.suggestions.length > 0 ? ` Suggested mapping(s): ${row.suggestions.map(item => item.suggestedPath).join(", ")} (review required).` : " No mapping suggestion found."}`);
    }
    for (const row of applicationRows) {
      if (row.mapped && row.unresolvedReason === null) findings.push(`Application "${row.name}" remapped to ${row.resolvedPath} and verified.`);
      if (row.unresolvedReason !== null) findings.push(`Unresolved application "${row.name}": ${row.unresolvedReason}${row.suggestions.length > 0 ? ` Suggested mapping(s): ${row.suggestions.map(item => item.suggestedPath).join(", ")} (review required).` : " No mapping suggestion found."}`);
    }
    for (const reference of unresolvedReferencesOut) findings.push(`Unresolved reference ${reference.kind} "${reference.name}": ${reference.reason}`);
    if (warnings.length > 0) for (const warning of warnings) findings.push(`Portability warning: ${warning}`);
    if (ready) findings.push("Workspace profile reopened with every required root, application and launch/reference path verified; all remappings require review before use.");
    else findings.push(`Workspace profile is not ready after reopen: ${blockingReasons.join(" ")}`);
    return {
      version: 1, profileName,
      portable: { portable: warnings.length === 0, warnings, profile: portableProfile, placeholders: { usesHomePlaceholder, rootPlaceholderRoles } },
      localOnly,
      reopen: {
        homeDirectory: normalizedHome,
        roots: [...rootMappings.entries()].map(([role, path]) => ({ role, path })),
        applicationMappings: [...appMappings.entries()].map(([name, path]) => ({ name, path })),
        filesCount: files.size,
      },
      roots: rootRows,
      applications: applicationRows,
      references: { buildPresets: buildRows, launchTargets: launchRows, pathAliases: aliasRows },
      unresolvedRoles, unresolvedApplications: unresolvedApplicationsOut, mappingSuggestions,
      unresolvedReferences: unresolvedReferencesOut,
      ready, requiresReview, blockingReasons,
      findings,
      formula: `Portable profile paths are expanded with ${"${HOME}"} (reopen.homeDirectory) and ${"${ROOT:<role>}"} (resolved root path), normalized as POSIX paths; a relative root path resolves against reopen.homeDirectory, a relative buildDirectory/program/alias path resolves against its declared root path, and ${"${HOME}"}/${"${ROOT:...}"} paths remain absolute templates. Root resolvedPath = reopen.roots[role] when mapped, otherwise expanded root.path; markerVerified = exists(root/resolvedPath + \"/\" + marker) in the reopened files set, otherwise exists = any file equals resolvedPath or is beneath it. Application resolvedPath = reopen.applicationMappings[name] when mapped, otherwise root/resolvedPath + \"/\" + relativePath; exists checks the same files set, and an absent application/list or launch program yields review-required mapping suggestions from files with matching basename/relative-path suffix. Each relative reference's insideDeclaredRoot = resolvedPath === root or starts with root + \"/\"; relative references escaping the root are unresolved, unresolved roots propagate to references/applications, and launch programs must exist in the files list. Portable paths flag literal absolute paths without ${"${HOME}"} as warnings (portable = warnings empty); localState keys are excluded from the printed portable profile. Ready = no unresolved required root, no unresolved application and no unresolved reference; suggestions set requiresReview.`,
      assumptions: [
        "Profile entries, local-only state and reopened-machine files are explicit caller-supplied records; the tool reads no workspace files, expands no environment variables, checks no executable bits and launches nothing. Paths use POSIX '/' semantics and ${HOME}/${ROOT:role} placeholders.",
        "Trust grants, credentials, private vault locations and machine paths under localState are validated only at a structural level and are never copied into the portable profile output; the tool reports counts and excluded keys rather than values. Portable warnings identify literal absolute paths that lack ${HOME} placeholders.",
        "Root and application remappings supplied in reopen.roots/reopen.applicationMappings are applied as declared but remain reviewable (requiresReview when suggestions exist); marker verification checks exact file membership of root/marker in reopen.files, and directory/exists checks accept a listed path or any listed descendant.",
        "Relative build directories, aliases and launch programs are checked lexically against the declared root (no '..' escape above root); absolute or ${HOME}/${ROOT:role} templates may intentionally point elsewhere. Application existence and launch-program existence are file-membership checks only, not permission/architecture/version validation.",
        "Mapping suggestions are candidate paths extracted from reopened files (marker basename for roots, application basename or relative-path suffix for applications) capped at 100 and require explicit review; the tool never applies a suggested mapping automatically.",
      ],
      exclusions: [
        "No filesystem scan, environment expansion, symlink/canonical-path resolution, case-insensitive Windows drive handling, UNC path normalization or executable/ABI check occurs; the reopened file list is trusted as complete, so missing entries produce unresolved/suggestion output rather than rescuing the mapping.",
        "Portability is not encryption or secret scanning: localState values are omitted structurally by key, and arbitrary secrets or machine paths embedded in labels, arguments, alias strings or provided profile names are not automatically detected/redacted beyond the literal-absolute-path warning.",
        "Build presets, launch targets and path aliases are not executed, opened, compiled or launched; no trust grants, credentials or private vault locations are written, exported, deleted or migrated, and review-required mapping suggestions do not modify any stored profile.",
        "The profile schema is a lightweight audit structure, not a general VS Code workspace/.code-workspace compiler or complete cross-platform path-mapping engine; glob patterns, environment variable substitution other than HOME, multi-root prefix collisions and non-POSIX path semantics are outside scope.",
      ],
    };
  }
}

export function workspaceProfileTool(): AppTool {
  return {
    name: "app__run_workspace_profile_check",
    description:
      "Read-only portable multi-root workspace-profile audit over explicit profile and reopened-machine records. Builds a sanitized portable profile with roots/build presets/applications/launch targets/path aliases while keeping trust grants, credentials, private vault locations and machine paths local; reopens under a new home directory, applies root/application remappings, verifies root markers/applications/programs against supplied files, flags relative references that escape roots, and lists review-required mapping suggestions for unresolved roles/applications. Never reads files, applies mappings or launches anything.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["profile", "reopen"],
      properties: {
        profile: {
          type: "object", additionalProperties: false, required: ["name", "roots"],
          properties: {
            name: { type: "string", minLength: 1 }, schemaVersion: { type: "integer", enum: [1] },
            roots: {
              type: "array", minItems: 1, maxItems: 50,
              items: {
                type: "object", additionalProperties: false, required: ["role", "path"],
                properties: { role: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 }, path: { type: "string", minLength: 1 }, marker: { type: "string", minLength: 1 }, required: { type: "boolean" } },
              },
            },
            buildPresets: {
              type: "array", maxItems: 100,
              items: { type: "object", additionalProperties: false, required: ["name", "rootRole", "buildDirectory"], properties: { name: { type: "string", minLength: 1 }, rootRole: { type: "string", minLength: 1 }, buildDirectory: { type: "string", minLength: 1 }, generator: { type: "string", minLength: 1 } } },
            },
            applications: {
              type: "array", maxItems: 100,
              items: { type: "object", additionalProperties: false, required: ["name", "rootRole", "relativePath"], properties: { name: { type: "string", minLength: 1 }, rootRole: { type: "string", minLength: 1 }, relativePath: { type: "string", minLength: 1 } } },
            },
            launchTargets: {
              type: "array", maxItems: 100,
              items: {
                type: "object", additionalProperties: false, required: ["name"],
                properties: {
                  name: { type: "string", minLength: 1 }, application: { type: "string", minLength: 1 }, program: { type: "string", minLength: 1 },
                  rootRole: { type: "string", minLength: 1 }, workingDirectory: { type: "string", minLength: 1 },
                  arguments: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
                },
              },
            },
            pathAliases: {
              type: "array", maxItems: 100,
              items: { type: "object", additionalProperties: false, required: ["name", "rootRole", "paths"], properties: { name: { type: "string", minLength: 1 }, rootRole: { type: "string", minLength: 1 }, paths: { type: "array", minItems: 1, maxItems: 100, items: { type: "string", minLength: 1 } } } },
            },
          },
        },
        localState: { type: "object", additionalProperties: true },
        reopen: {
          type: "object", additionalProperties: false, required: ["homeDirectory", "files"],
          properties: {
            homeDirectory: { type: "string", minLength: 1 },
            roots: { type: "object", additionalProperties: { type: "string", minLength: 1 } },
            applicationMappings: { type: "object", additionalProperties: { type: "string", minLength: 1 } },
            files: { type: "array", maxItems: 10000, items: { type: "string", minLength: 1 } },
          },
        },
      },
    },
    invoke: async (args) => evaluateWorkspaceProfile(args as unknown as WorkspaceProfileOptions),
  };
}
