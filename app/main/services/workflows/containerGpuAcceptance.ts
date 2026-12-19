/**
 * Container and GPU acceptance audit over explicit runner records (pure,
 * Electron-free; no Docker, container, GPU device, EGL, TigerVNC, Xvfb,
 * SwiftShader, Kratos, MCP, Go, YAML or docs command is run).
 *
 * Audits a native live Docker runner's boot/login/stop/reconnect cycle,
 * offline Kratos import and MCP simulation; an Intel/AMD native live hardware
 * runner's `/dev/dri` availability, eglinfo and supported driver
 * (iris/radeonsi/crocus), hardware-rendered CAD/mesh and TigerVNC resize; the
 * tested Xvfb + SwiftShader default; clear failure wording when the device is
 * absent; and local type/unit/Go/YAML/docs checks. Nothing is executed.
 */
import type { AppTool } from "../chat/appTools";

export type RunnerKind = "native" | "stand-in" | "mocked";
export type GpuVendor = "intel" | "amd";
export type DefaultBackend = "xvfb" | "tigervnc" | "x11vnc";
export type DefaultRenderer = "swiftshader" | "hardware";

const RUNNER_KINDS: RunnerKind[] = ["native", "stand-in", "mocked"];
const GPU_VENDORS: GpuVendor[] = ["intel", "amd"];
const DEFAULT_BACKENDS: DefaultBackend[] = ["xvfb", "tigervnc", "x11vnc"];
const DEFAULT_RENDERERS: DefaultRenderer[] = ["swiftshader", "hardware"];
const SUPPORTED_DRIVER = /(?:^|[^a-z])(iris|radeonsi|crocus)(?:[^a-z]|$)/i;

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function parseRunner(value: unknown, path: string): { kind: RunnerKind; live: boolean; host: string | null } {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  if (!RUNNER_KINDS.includes(value.kind as RunnerKind)) throw new Error(`${path}.kind must be native, stand-in or mocked.`);
  return {
    kind: value.kind as RunnerKind,
    live: boolean(value.live, `${path}.live`),
    host: optionalString(value.host, `${path}.host`, 300),
  };
}

export interface ContainerGpuAcceptanceOptions {
  docker: {
    runner: { kind: RunnerKind; live: boolean; host?: string | null };
    boot: boolean;
    login: boolean;
    stop: boolean;
    reconnect: boolean;
    offlineKratosImport: boolean;
    mcpSimulation: boolean;
  };
  gpu: {
    runner: { kind: RunnerKind; live: boolean; host?: string | null };
    vendor: GpuVendor;
    devicePresent: boolean;
    failureMessage?: string | null;
    eglinfoPassed: boolean;
    driver: string | null;
    hardwareRenderingPassed: boolean;
    cadRenderingPassed: boolean;
    meshRenderingPassed: boolean;
    tigervncResizePassed: boolean;
  };
  defaults: {
    backend: DefaultBackend;
    renderer: DefaultRenderer;
    verified: boolean;
  };
  localChecks: {
    typecheck: boolean;
    unit: boolean;
    go: boolean;
    yaml: boolean;
    docs: boolean;
  };
}

export function evaluateContainerGpuAcceptance(options: ContainerGpuAcceptanceOptions): Record<string, unknown> {
  if (!isObject(options)) throw new Error("Container/GPU acceptance arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  const blockers: string[] = [];

  if (!isObject(opts.docker)) throw new Error("docker must be an object.");
  const dockerRaw = opts.docker;
  const dockerRunner = parseRunner(dockerRaw.runner, "docker.runner");
  const dockerChecks = {
    boot: boolean(dockerRaw.boot, "docker.boot"),
    login: boolean(dockerRaw.login, "docker.login"),
    stop: boolean(dockerRaw.stop, "docker.stop"),
    reconnect: boolean(dockerRaw.reconnect, "docker.reconnect"),
    offlineKratosImport: boolean(dockerRaw.offlineKratosImport, "docker.offlineKratosImport"),
    mcpSimulation: boolean(dockerRaw.mcpSimulation, "docker.mcpSimulation"),
  };
  const dockerIssues: string[] = [];
  if (dockerRunner.kind !== "native") dockerIssues.push(`Docker runner kind is "${dockerRunner.kind}", not native.`);
  if (!dockerRunner.live) dockerIssues.push("Docker runner is not marked live.");
  const dockerCheckLabels: Array<[keyof typeof dockerChecks, string]> = [
    ["boot", "container boot"],
    ["login", "gateway login"],
    ["stop", "container stop"],
    ["reconnect", "session reconnect"],
    ["offlineKratosImport", "offline Kratos import"],
    ["mcpSimulation", "MCP simulation"],
  ];
  for (const [key, label] of dockerCheckLabels) {
    if (!dockerChecks[key]) dockerIssues.push(`Docker ${label} check did not pass.`);
  }
  const docker = {
    runner: dockerRunner, checks: dockerChecks,
    passed: dockerIssues.length === 0, issues: dockerIssues,
  };
  for (const issue of dockerIssues) blockers.push(`Docker: ${issue}`);

  if (!isObject(opts.gpu)) throw new Error("gpu must be an object.");
  const gpuRaw = opts.gpu;
  const gpuRunner = parseRunner(gpuRaw.runner, "gpu.runner");
  if (!GPU_VENDORS.includes(gpuRaw.vendor as GpuVendor)) throw new Error("gpu.vendor must be intel or amd.");
  const vendor = gpuRaw.vendor as GpuVendor;
  const devicePresent = boolean(gpuRaw.devicePresent, "gpu.devicePresent");
  const failureMessage = optionalString(gpuRaw.failureMessage, "gpu.failureMessage", 1000);
  const eglinfoPassed = boolean(gpuRaw.eglinfoPassed, "gpu.eglinfoPassed");
  const driver = optionalString(gpuRaw.driver, "gpu.driver", 200);
  const gpuCheckInput = {
    hardwareRenderingPassed: boolean(gpuRaw.hardwareRenderingPassed, "gpu.hardwareRenderingPassed"),
    cadRenderingPassed: boolean(gpuRaw.cadRenderingPassed, "gpu.cadRenderingPassed"),
    meshRenderingPassed: boolean(gpuRaw.meshRenderingPassed, "gpu.meshRenderingPassed"),
    tigervncResizePassed: boolean(gpuRaw.tigervncResizePassed, "gpu.tigervncResizePassed"),
  };
  const gpuIssues: string[] = [];
  if (gpuRunner.kind !== "native") gpuIssues.push(`GPU runner kind is "${gpuRunner.kind}", not native.`);
  if (!gpuRunner.live) gpuIssues.push("GPU runner is not marked live.");
  if (!devicePresent) {
    gpuIssues.push("Hardware GPU runner cannot be accepted: /dev/dri is absent, so EGL and hardware graphics initialization are unavailable.");
    if (failureMessage === null) {
      gpuIssues.push("Device-absent run must record a clear failure message naming /dev/dri, EGL or graphics initialization.");
    } else if (!(/\/dev\/dri/i.test(failureMessage) || /egl/i.test(failureMessage) || /graphics/i.test(failureMessage))) {
      gpuIssues.push("Device-absent failure message does not clearly name /dev/dri, EGL or graphics.");
    }
  }
  if (devicePresent) {
    if (!eglinfoPassed) gpuIssues.push("eglinfo check did not pass on the hardware runner.");
    if (driver === null) gpuIssues.push("Hardware runner did not report a graphics driver.");
    else if (!SUPPORTED_DRIVER.test(driver)) gpuIssues.push(`Graphics driver "${driver}" is not one of the supported Intel/AMD drivers (iris, radeonsi, crocus).`);
    if (!gpuCheckInput.hardwareRenderingPassed) gpuIssues.push("Hardware rendering check did not pass.");
    if (!gpuCheckInput.cadRenderingPassed) gpuIssues.push("CAD rendering check did not pass on the hardware runner.");
    if (!gpuCheckInput.meshRenderingPassed) gpuIssues.push("Mesh rendering check did not pass on the hardware runner.");
    if (!gpuCheckInput.tigervncResizePassed) gpuIssues.push("TigerVNC resize check did not pass on the hardware runner.");
  }
  const driverSupported = driver === null ? null : SUPPORTED_DRIVER.test(driver);
  const deviceAbsentMessageClear = devicePresent ? null : failureMessage !== null && (/\/dev\/dri/i.test(failureMessage) || /egl/i.test(failureMessage) || /graphics/i.test(failureMessage));
  const gpu = {
    runner: gpuRunner, vendor, devicePresent, failureMessage,
    eglinfoPassed, driver, driverSupported, supportedDriverPattern: /iris|radeonsi|crocus/,
    checks: gpuCheckInput, deviceAbsentMessageClear,
    passed: gpuIssues.length === 0, issues: gpuIssues,
  };
  for (const issue of gpuIssues) blockers.push(`GPU: ${issue}`);

  if (!isObject(opts.defaults)) throw new Error("defaults must be an object.");
  const defaultsRaw = opts.defaults;
  if (!DEFAULT_BACKENDS.includes(defaultsRaw.backend as DefaultBackend)) throw new Error("defaults.backend must be xvfb, tigervnc or x11vnc.");
  if (!DEFAULT_RENDERERS.includes(defaultsRaw.renderer as DefaultRenderer)) throw new Error("defaults.renderer must be swiftshader or hardware.");
  const backend = defaultsRaw.backend as DefaultBackend;
  const renderer = defaultsRaw.renderer as DefaultRenderer;
  const verified = boolean(defaultsRaw.verified, "defaults.verified");
  const defaultIssues: string[] = [];
  if (backend !== "xvfb") defaultIssues.push(`Default display backend is "${backend}", not Xvfb.`);
  if (renderer !== "swiftshader") defaultIssues.push(`Default renderer is "${renderer}", not SwiftShader.`);
  if (!verified) defaultIssues.push("Tested default Xvfb + SwiftShader configuration is not marked verified.");
  const defaults = { backend, renderer, verified, passed: defaultIssues.length === 0, issues: defaultIssues };
  for (const issue of defaultIssues) blockers.push(`Defaults: ${issue}`);

  if (!isObject(opts.localChecks)) throw new Error("localChecks must be an object.");
  const localRaw = opts.localChecks;
  const localChecks = {
    typecheck: boolean(localRaw.typecheck, "localChecks.typecheck"),
    unit: boolean(localRaw.unit, "localChecks.unit"),
    go: boolean(localRaw.go, "localChecks.go"),
    yaml: boolean(localRaw.yaml, "localChecks.yaml"),
    docs: boolean(localRaw.docs, "localChecks.docs"),
  };
  const localIssues: string[] = [];
  const localLabels: Array<[keyof typeof localChecks, string]> = [
    ["typecheck", "typecheck"], ["unit", "unit tests"], ["go", "Go checks"], ["yaml", "YAML checks"], ["docs", "documentation checks"],
  ];
  for (const [key, label] of localLabels) {
    if (!localChecks[key]) localIssues.push(`Local ${label} did not pass.`);
  }
  const local = { checks: localChecks, passed: localIssues.length === 0, issues: localIssues };
  for (const issue of localIssues) blockers.push(`Local checks: ${issue}`);

  const summary = {
    dockerPassed: docker.passed, gpuPassed: gpu.passed, gpuDevicePresent: devicePresent,
    defaultsPassed: defaults.passed, localChecksPassed: local.passed, blockersCount: blockers.length,
  };
  const status = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Container/GPU acceptance audit: Docker runner ${dockerRunner.kind} live=${dockerRunner.live} (boot=${dockerChecks.boot}, login=${dockerChecks.login}, stop=${dockerChecks.stop}, reconnect=${dockerChecks.reconnect}, offlineKratosImport=${dockerChecks.offlineKratosImport}, mcpSimulation=${dockerChecks.mcpSimulation}) passed=${docker.passed}; GPU runner ${gpuRunner.kind} live=${gpuRunner.live} vendor=${vendor} devicePresent=${devicePresent} eglinfo=${eglinfoPassed} driver=${driver ?? "missing"} driverSupported=${driverSupported ?? "n/a"} hardware=${gpuCheckInput.hardwareRenderingPassed} cad=${gpuCheckInput.cadRenderingPassed} mesh=${gpuCheckInput.meshRenderingPassed} tigervncResize=${gpuCheckInput.tigervncResizePassed} passed=${gpu.passed}; defaults ${backend}+${renderer} verified=${verified} passed=${defaults.passed}; local checks passed=${local.passed}; blockers ${blockers.length}, status ${status}.`);
  if (!devicePresent) findings.push(`GPU device absent: /dev/dri unavailable, EGL/hardware graphics cannot initialize; failure message ${failureMessage ? `"${failureMessage}"` : "missing"} (clear=${deviceAbsentMessageClear}).`);
  findings.push(`Local checks: typecheck=${localChecks.typecheck}, unit=${localChecks.unit}, go=${localChecks.go}, yaml=${localChecks.yaml}, docs=${localChecks.docs}.`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no Docker daemon/container, GPU device, /dev/dri, eglinfo, EGL, Xvfb, SwiftShader, TigerVNC, Kratos import, MCP simulation, Go, YAML or documentation command was started, probed or installed; all runner flags, check results, driver/device facts and failure messages are supplied records (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, docker, gpu, defaults, localChecks: local, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `docker.runner {kind native|stand-in|mocked, live boolean, optional host}; docker checks {boot, login, stop, reconnect, offlineKratosImport, mcpSimulation} must all be true and the runner native+live otherwise Docker issues are blockers. gpu.runner {kind native|stand-in|mocked, live boolean, optional host} must be native and live; gpu.vendor must be intel or amd. When gpu.devicePresent is false, /dev/dri absence is a blocker and gpu.failureMessage is required to contain /dev/dri, EGL or graphics (case-insensitive), otherwise the failure wording is itself an issue; no GPU rendering checks are accepted while absent. When devicePresent is true, gpu.eglinfoPassed must be true, gpu.driver must be non-empty and contain iris, radeonsi or crocus (whole token case-insensitive), and hardwareRenderingPassed, cadRenderingPassed, meshRenderingPassed and tigervncResizePassed must all be true. defaults {backend xvfb|tigervnc|x11vnc, renderer swiftshader|hardware, verified boolean} requires backend xvfb, renderer swiftshader and verified true. localChecks {typecheck, unit, go, yaml, docs} must all be true. Every docker/gpu/defaults/local issue becomes a blocker with prefix Docker/GPU/Defaults/Local checks; status verified only when blockers is empty else gaps. Nothing is executed.`,
    assumptions: [
      "Docker runner kind/live/host, boot/login/stop/reconnect/offline Kratos import/MCP simulation booleans, GPU runner kind/live/host/vendor, device-present flag, failure message, eglinfo/driver/rendering/CAD/mesh/TigerVNC resize booleans, defaults backend/renderer/verified flags and local check booleans are explicit caller-supplied records; the tool starts no Docker daemon/container, daemon login, gateway, Kratos import, MCP server, GPU probe, EGL, display server or test command and writes no files.",
      "A native live Docker runner with all six checks is the acceptance condition for the compose/gateway/file-browser/broker/Kratos image stack; stand-in or mocked runners are reported as gaps, matching the existing stand-in tests that are not live-container evidence. No image digest, compose file, port mapping, authentication detail or real container lifecycle is inspected beyond the declared booleans.",
      "GPU acceptance requires a native live Intel/AMD runner with devicePresent true; when /dev/dri is absent the audit records the device/EGL/graphics unavailability as a gap and requires a clear failure message naming /dev/dri, EGL or graphics, so an operator sees why hardware rendering was not exercised. It does not probe /dev/dri, enumerate DRM devices, query eglinfo, inspect Mesa/EGL logs or verify vendor hardware.",
      "Supported hardware drivers are checked by token pattern iris, radeonsi or crocus (case-insensitive) against the supplied driver string; no actual Mesa driver load, GPU rendering, CAD/mesh frame capture, webview GPU context, TigerVNC resize event or pixel comparison is performed. The record's booleans are trusted for the individual render/resize flows.",
      "The tested default stays Xvfb with SwiftShader; the record's backend/renderer/verified flags are checked for exact values, but no Xvfb server, SwiftShader binary, Electron launch or GPU fallback behavior is run or inspected.",
      "Local type/unit/Go/YAML/documentation checks are recorded booleans only; no TypeScript compiler, Vitest suite, Go toolchain, YAML linter or VitePress/docs build is invoked, and local check results do not substitute for the live Docker/GPU runs.",
    ],
    exclusions: [
      "No Docker daemon/container boot, gateway login, stop, reconnect, offline Kratos import, MCP simulation, Go test/check, YAML validation, documentation build, rootless/non-root user verification or network request runs; all records are supplied.",
      "No /dev/dri/DRM probing, eglinfo invocation, EGL/Mesa initialization, GPU vendor/driver load, hardware rendering, CAD/mesh webview capture, TigerVNC resize event or Xvfb/SwiftShader Electron launch occurs; device-present and failure-message facts are declarations only.",
      "No compose/YAML parsing, gateway security audit, file-browser session test, broker provisioning, Kratos image variant build, offline dependency hash verification or MCP server process is started or inspected.",
      "No Xvfb/SwiftShader defaults are changed or tested in the app; the record only reports declared backend/renderer/verified flags, and hardware-renderer results are isolated from the tested default.",
      "No local repository commands (typecheck, unit tests, Go checks, YAML checks, docs build) are run, timed or repaired, and no failure logs are captured.",
    ],
  };
}

export function containerGpuAcceptanceTool(): AppTool {
  return {
    name: "app__run_container_gpu_acceptance",
    description:
      "Read-only container and GPU acceptance audit over explicit records. Checks a native live Docker runner (boot/login/stop/reconnect, offline Kratos import, MCP simulation), an Intel/AMD native live hardware GPU runner (/dev/dri present, eglinfo, iris/radeonsi/crocus driver, hardware rendering, CAD/mesh, TigerVNC resize, clear /dev/dri/EGL/graphics failure message when absent), tested Xvfb+SwiftShader defaults and local type/unit/Go/YAML/docs checks. Never starts Docker, GPU, EGL, VNC, Electron or test commands.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["docker", "gpu", "defaults", "localChecks"],
      properties: {
        docker: {
          type: "object", additionalProperties: false, required: ["runner", "boot", "login", "stop", "reconnect", "offlineKratosImport", "mcpSimulation"],
          properties: {
            runner: runnerSchema(),
            boot: { type: "boolean" }, login: { type: "boolean" }, stop: { type: "boolean" }, reconnect: { type: "boolean" },
            offlineKratosImport: { type: "boolean" }, mcpSimulation: { type: "boolean" },
          },
        },
        gpu: {
          type: "object", additionalProperties: false, required: ["runner", "vendor", "devicePresent", "eglinfoPassed", "driver", "hardwareRenderingPassed", "cadRenderingPassed", "meshRenderingPassed", "tigervncResizePassed"],
          properties: {
            runner: runnerSchema(), vendor: { type: "string", enum: ["intel", "amd"] }, devicePresent: { type: "boolean" },
            failureMessage: { type: ["string", "null"], minLength: 1 },
            eglinfoPassed: { type: "boolean" }, driver: { type: ["string", "null"], minLength: 1 },
            hardwareRenderingPassed: { type: "boolean" }, cadRenderingPassed: { type: "boolean" },
            meshRenderingPassed: { type: "boolean" }, tigervncResizePassed: { type: "boolean" },
          },
        },
        defaults: {
          type: "object", additionalProperties: false, required: ["backend", "renderer", "verified"],
          properties: {
            backend: { type: "string", enum: ["xvfb", "tigervnc", "x11vnc"] },
            renderer: { type: "string", enum: ["swiftshader", "hardware"] }, verified: { type: "boolean" },
          },
        },
        localChecks: {
          type: "object", additionalProperties: false, required: ["typecheck", "unit", "go", "yaml", "docs"],
          properties: { typecheck: { type: "boolean" }, unit: { type: "boolean" }, go: { type: "boolean" }, yaml: { type: "boolean" }, docs: { type: "boolean" } },
        },
      },
    },
    invoke: async (args) => evaluateContainerGpuAcceptance(args as unknown as ContainerGpuAcceptanceOptions),
  };
}

function runnerSchema(): Record<string, unknown> {
  return {
    type: "object", additionalProperties: false, required: ["kind", "live"],
    properties: {
      kind: { type: "string", enum: ["native", "stand-in", "mocked"] }, live: { type: "boolean" },
      host: { type: ["string", "null"], minLength: 1 },
    },
  };
}
