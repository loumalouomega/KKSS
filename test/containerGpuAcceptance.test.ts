import { describe, expect, it } from "vitest";
import { evaluateContainerGpuAcceptance, containerGpuAcceptanceTool, type ContainerGpuAcceptanceOptions } from "../app/main/services/workflows/containerGpuAcceptance";

function baseOptions(): ContainerGpuAcceptanceOptions {
  return {
    docker: {
      runner: { kind: "native", live: true, host: "docker-runner" },
      boot: true, login: true, stop: true, reconnect: true, offlineKratosImport: true, mcpSimulation: true,
    },
    gpu: {
      runner: { kind: "native", live: true, host: "gpu-runner" },
      vendor: "intel", devicePresent: true, failureMessage: null,
      eglinfoPassed: true, driver: "Mesa iris (0x8a56)", hardwareRenderingPassed: true,
      cadRenderingPassed: true, meshRenderingPassed: true, tigervncResizePassed: true,
    },
    defaults: { backend: "xvfb", renderer: "swiftshader", verified: true },
    localChecks: { typecheck: true, unit: true, go: true, yaml: true, docs: true },
  };
}

describe("container and GPU acceptance audit", () => {
  it("verifies the native live Docker runner, Intel/AMD hardware GPU runner, Xvfb+SwiftShader defaults and local checks", () => {
    const report = evaluateContainerGpuAcceptance(baseOptions()) as any;
    expect(report.version).toBe(1);
    expect(report.docker).toEqual({
      runner: { kind: "native", live: true, host: "docker-runner" },
      checks: { boot: true, login: true, stop: true, reconnect: true, offlineKratosImport: true, mcpSimulation: true },
      passed: true, issues: [],
    });
    expect(report.gpu).toMatchObject({
      runner: { kind: "native", live: true, host: "gpu-runner" },
      vendor: "intel", devicePresent: true, failureMessage: null, eglinfoPassed: true,
      driver: "Mesa iris (0x8a56)", driverSupported: true,
      checks: { hardwareRenderingPassed: true, cadRenderingPassed: true, meshRenderingPassed: true, tigervncResizePassed: true },
      deviceAbsentMessageClear: null, passed: true, issues: [],
    });
    expect(report.gpu.supportedDriverPattern).toEqual(/iris|radeonsi|crocus/);
    expect(report.defaults).toEqual({ backend: "xvfb", renderer: "swiftshader", verified: true, passed: true, issues: [] });
    expect(report.localChecks).toEqual({
      checks: { typecheck: true, unit: true, go: true, yaml: true, docs: true },
      passed: true, issues: [],
    });
    expect(report.summary).toEqual({
      dockerPassed: true, gpuPassed: true, gpuDevicePresent: true, defaultsPassed: true,
      localChecksPassed: true, blockersCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe("Container/GPU acceptance audit: Docker runner native live=true (boot=true, login=true, stop=true, reconnect=true, offlineKratosImport=true, mcpSimulation=true) passed=true; GPU runner native live=true vendor=intel devicePresent=true eglinfo=true driver=Mesa iris (0x8a56) driverSupported=true hardware=true cad=true mesh=true tigervncResize=true passed=true; defaults xvfb+swiftshader verified=true passed=true; local checks passed=true; blockers 0, status verified.");
    expect(report.findings[1]).toBe("Local checks: typecheck=true, unit=true, go=true, yaml=true, docs=true.");
    expect(report.findings).toContain("Read-only audit: no Docker daemon/container, GPU device, /dev/dri, eglinfo, EGL, Xvfb, SwiftShader, TigerVNC, Kratos import, MCP simulation, Go, YAML or documentation command was started, probed or installed; all runner flags, check results, driver/device facts and failure messages are supplied records (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/docker\.runner \{kind native/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied records/);
    expect(report.exclusions.join(" ")).toMatch(/No Docker daemon\/container boot/);
  });

  it("accepts AMD radeonsi/crocus drivers and reports an absent /dev/dri with clear failure wording as a gap", () => {
    const amd = baseOptions();
    amd.gpu.driver = "radeonsi";
    expect((evaluateContainerGpuAcceptance(amd) as any).status).toBe("verified");
    const crocus = baseOptions();
    crocus.gpu.vendor = "amd";
    crocus.gpu.driver = "crocus";
    expect((evaluateContainerGpuAcceptance(crocus) as any).gpu.driverSupported).toBe(true);

    const absent = baseOptions();
    absent.gpu.devicePresent = false;
    absent.gpu.failureMessage = "Hardware rendering unavailable: /dev/dri device is missing, so EGL initialization cannot proceed.";
    const report = evaluateContainerGpuAcceptance(absent) as any;
    expect(report.status).toBe("gaps");
    expect(report.gpu.deviceAbsentMessageClear).toBe(true);
    expect(report.gpu.issues).toEqual([
      "Hardware GPU runner cannot be accepted: /dev/dri is absent, so EGL and hardware graphics initialization are unavailable.",
    ]);
    expect(report.findings[1]).toContain("GPU device absent: /dev/dri unavailable, EGL/hardware graphics cannot initialize; failure message \"Hardware rendering unavailable: /dev/dri device is missing, so EGL initialization cannot proceed.\" (clear=true).");
    expect(report.blockers).toEqual(["GPU: Hardware GPU runner cannot be accepted: /dev/dri is absent, so EGL and hardware graphics initialization are unavailable."]);

    const noMessage = baseOptions();
    noMessage.gpu.devicePresent = false;
    noMessage.gpu.failureMessage = null;
    const noMessageReport = evaluateContainerGpuAcceptance(noMessage) as any;
    expect(noMessageReport.gpu.deviceAbsentMessageClear).toBe(false);
    expect(noMessageReport.gpu.issues).toEqual([
      "Hardware GPU runner cannot be accepted: /dev/dri is absent, so EGL and hardware graphics initialization are unavailable.",
      "Device-absent run must record a clear failure message naming /dev/dri, EGL or graphics initialization.",
    ]);

    const vague = baseOptions();
    vague.gpu.devicePresent = false;
    vague.gpu.failureMessage = "It did not work";
    const vagueReport = evaluateContainerGpuAcceptance(vague) as any;
    expect(vagueReport.gpu.issues).toContain("Device-absent failure message does not clearly name /dev/dri, EGL or graphics.");
  });

  it("flags mocked/non-live runners, failed Docker checks, unsupported driver/eglinfo/rendering/resize, wrong defaults and failed local checks", () => {
    const options: ContainerGpuAcceptanceOptions = {
      docker: {
        runner: { kind: "stand-in", live: false, host: null },
        boot: false, login: true, stop: false, reconnect: false, offlineKratosImport: true, mcpSimulation: false,
      },
      gpu: {
        runner: { kind: "mocked", live: false },
        vendor: "amd", devicePresent: true, failureMessage: null,
        eglinfoPassed: false, driver: "llvmpipe", hardwareRenderingPassed: false,
        cadRenderingPassed: false, meshRenderingPassed: true, tigervncResizePassed: false,
      },
      defaults: { backend: "x11vnc", renderer: "hardware", verified: false },
      localChecks: { typecheck: false, unit: true, go: false, yaml: true, docs: false },
    };
    const report = evaluateContainerGpuAcceptance(options) as any;
    expect(report.status).toBe("gaps");
    expect(report.docker.issues).toEqual([
      'Docker runner kind is "stand-in", not native.',
      "Docker runner is not marked live.",
      "Docker container boot check did not pass.",
      "Docker container stop check did not pass.",
      "Docker session reconnect check did not pass.",
      "Docker MCP simulation check did not pass.",
    ]);
    expect(report.gpu.driverSupported).toBe(false);
    expect(report.gpu.issues).toEqual([
      'GPU runner kind is "mocked", not native.',
      "GPU runner is not marked live.",
      "eglinfo check did not pass on the hardware runner.",
      'Graphics driver "llvmpipe" is not one of the supported Intel/AMD drivers (iris, radeonsi, crocus).',
      "Hardware rendering check did not pass.",
      "CAD rendering check did not pass on the hardware runner.",
      "TigerVNC resize check did not pass on the hardware runner.",
    ]);
    expect(report.defaults.issues).toEqual([
      'Default display backend is "x11vnc", not Xvfb.',
      'Default renderer is "hardware", not SwiftShader.',
      "Tested default Xvfb + SwiftShader configuration is not marked verified.",
    ]);
    expect(report.localChecks.issues).toEqual([
      "Local typecheck did not pass.",
      "Local Go checks did not pass.",
      "Local documentation checks did not pass.",
    ]);
    expect(report.blockers).toContain('Docker: Docker runner kind is "stand-in", not native.');
    expect(report.blockers).toContain('GPU: Graphics driver "llvmpipe" is not one of the supported Intel/AMD drivers (iris, radeonsi, crocus).');
    expect(report.blockers).toContain('Defaults: Default display backend is "x11vnc", not Xvfb.');
    expect(report.blockers).toContain("Local checks: Local Go checks did not pass.");
    expect(report.summary).toMatchObject({ dockerPassed: false, gpuPassed: false, defaultsPassed: false, localChecksPassed: false });
    expect(report.summary.blockersCount).toBe(report.blockers.length);
  });

  it("validates arguments and exposes the read-class tool", async () => {
    const valid = (): ContainerGpuAcceptanceOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateContainerGpuAcceptance({ ...valid(), ...patch } as never);
    const withDocker = (patch: Record<string, unknown>): (() => unknown) => () => evaluateContainerGpuAcceptance({ ...valid(), docker: { ...valid().docker, ...patch } } as never);
    const withGpu = (patch: Record<string, unknown>): (() => unknown) => () => evaluateContainerGpuAcceptance({ ...valid(), gpu: { ...valid().gpu, ...patch } } as never);
    const withDefaults = (patch: Record<string, unknown>): (() => unknown) => () => evaluateContainerGpuAcceptance({ ...valid(), defaults: { ...valid().defaults, ...patch } } as never);
    const withLocal = (patch: Record<string, unknown>): (() => unknown) => () => evaluateContainerGpuAcceptance({ ...valid(), localChecks: { ...valid().localChecks, ...patch } } as never);

    expect(() => evaluateContainerGpuAcceptance(null as never)).toThrow(/must be an object/);
    expect(withOpt({ docker: null })).toThrow(/docker must be an object/);
    expect(withDocker({ runner: null })).toThrow(/docker\.runner must be an object/);
    expect(withDocker({ runner: { kind: "bad", live: true } })).toThrow(/docker\.runner\.kind must be native, stand-in or mocked/);
    expect(withDocker({ runner: { kind: "native", live: "yes" } })).toThrow(/docker\.runner\.live must be a boolean/);
    expect(withDocker({ runner: { kind: "native", live: true, host: "" } })).toThrow(/docker\.runner\.host/);
    expect(withDocker({ boot: "yes" })).toThrow(/docker\.boot must be a boolean/);
    expect(withDocker({ login: "yes" })).toThrow(/docker\.login must be a boolean/);
    expect(withDocker({ stop: "yes" })).toThrow(/docker\.stop must be a boolean/);
    expect(withDocker({ reconnect: "yes" })).toThrow(/docker\.reconnect must be a boolean/);
    expect(withDocker({ offlineKratosImport: "yes" })).toThrow(/docker\.offlineKratosImport must be a boolean/);
    expect(withDocker({ mcpSimulation: "yes" })).toThrow(/docker\.mcpSimulation must be a boolean/);
    expect(withOpt({ gpu: null })).toThrow(/gpu must be an object/);
    expect(withGpu({ runner: null })).toThrow(/gpu\.runner must be an object/);
    expect(withGpu({ vendor: "nvidia" })).toThrow(/gpu\.vendor must be intel or amd/);
    expect(withGpu({ devicePresent: "yes" })).toThrow(/gpu\.devicePresent must be a boolean/);
    expect(withGpu({ failureMessage: "" })).toThrow(/gpu\.failureMessage/);
    expect(withGpu({ eglinfoPassed: "yes" })).toThrow(/gpu\.eglinfoPassed must be a boolean/);
    expect(withGpu({ driver: "" })).toThrow(/gpu\.driver/);
    expect(withGpu({ hardwareRenderingPassed: "yes" })).toThrow(/gpu\.hardwareRenderingPassed must be a boolean/);
    expect(withGpu({ cadRenderingPassed: "yes" })).toThrow(/gpu\.cadRenderingPassed must be a boolean/);
    expect(withGpu({ meshRenderingPassed: "yes" })).toThrow(/gpu\.meshRenderingPassed must be a boolean/);
    expect(withGpu({ tigervncResizePassed: "yes" })).toThrow(/gpu\.tigervncResizePassed must be a boolean/);
    expect(withOpt({ defaults: null })).toThrow(/defaults must be an object/);
    expect(withDefaults({ backend: "wayland" })).toThrow(/defaults\.backend must be xvfb, tigervnc or x11vnc/);
    expect(withDefaults({ renderer: "llvmpipe" })).toThrow(/defaults\.renderer must be swiftshader or hardware/);
    expect(withDefaults({ verified: "yes" })).toThrow(/defaults\.verified must be a boolean/);
    expect(withOpt({ localChecks: null })).toThrow(/localChecks must be an object/);
    expect(withLocal({ typecheck: "yes" })).toThrow(/localChecks\.typecheck must be a boolean/);
    expect(withLocal({ unit: "yes" })).toThrow(/localChecks\.unit must be a boolean/);
    expect(withLocal({ go: "yes" })).toThrow(/localChecks\.go must be a boolean/);
    expect(withLocal({ yaml: "yes" })).toThrow(/localChecks\.yaml must be a boolean/);
    expect(withLocal({ docs: "yes" })).toThrow(/localChecks\.docs must be a boolean/);

    const tool = containerGpuAcceptanceTool();
    expect(tool.name).toBe("app__run_container_gpu_acceptance");
    expect(tool.description).toMatch(/Never starts Docker, GPU, EGL, VNC, Electron or test commands/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { gpuDevicePresent: boolean } };
    expect(output.status).toBe("verified");
    expect(output.summary.gpuDevicePresent).toBe(true);
  });
});
