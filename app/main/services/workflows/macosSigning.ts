/**
 * macOS signing, notarization and hardened-runtime audit over explicit release
 * records (pure, Electron-free; no code signing, notarization, stapling,
 * codesign/Gatekeeper verification, uploads, Apple contact or network access).
 *
 * Audits explicit release-workflow, artifact (dmg and zip) and updater records
 * for macOS distribution readiness: credential gate, optional signing inputs,
 * notarization credentials, hardened runtime and explicit unsigned fallback;
 * Developer ID Application identity, hardened runtime, notarization, stapling,
 * codesign verification and Gatekeeper assessment per artifact; and the signed
 * updater build path with the releases-page unsigned fallback. Nothing is
 * signed, notarized, stapled, verified, uploaded or published.
 */
import type { AppTool } from "../chat/appTools";

export type MacosArtifactKind = "dmg" | "zip";
const ARTIFACT_KINDS: MacosArtifactKind[] = ["dmg", "zip"];
const UNSIGNED_FALLBACK = "releases-page";
const DEVELOPER_ID_PREFIX = "Developer ID Application:";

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
function isDeveloperIdApplication(identity: string): boolean {
  return identity.startsWith(DEVELOPER_ID_PREFIX) && identity.slice(DEVELOPER_ID_PREFIX.length).trim().length > 0;
}

export interface MacosSigningOptions {
  workflow: {
    credentialGate: boolean;
    optionalSigningInputs: boolean;
    notarizationCredentials: boolean;
    hardenedRuntime: boolean;
    unsignedFallbackExplicit: boolean;
  };
  artifacts: Array<{
    kind: MacosArtifactKind;
    arch?: string;
    signingIdentity: string;
    hardenedRuntime: boolean;
    notarized: boolean;
    stapled: boolean;
    codesignVerify: boolean;
    gatekeeperAssess: boolean;
  }>;
  updater: {
    signedBuildPathEnabled: boolean;
    signedBuildPathVerified: boolean;
    unsignedFallback: string;
  };
}

export interface MacosSigningReport {
  version: 1;
  workflow: {
    credentialGate: boolean;
    optionalSigningInputs: boolean;
    notarizationCredentials: boolean;
    hardenedRuntime: boolean;
    unsignedFallbackExplicit: boolean;
    unsignedFallbackNote: string;
    issues: string[];
    passed: boolean;
  };
  artifacts: Array<{
    kind: MacosArtifactKind;
    arch: string | null;
    signingIdentity: string;
    developerIdApplication: boolean;
    hardenedRuntime: boolean;
    notarized: boolean;
    stapled: boolean;
    codesignVerify: boolean;
    gatekeeperAssess: boolean;
    duplicateKind: boolean;
    issues: string[];
    passed: boolean;
  }>;
  updater: {
    signedBuildPathEnabled: boolean;
    signedBuildPathVerified: boolean;
    unsignedFallback: string;
    unsignedFallbackMatches: boolean;
    issues: string[];
    passed: boolean;
  };
  summary: {
    workflowPassed: boolean;
    artifacts: number;
    artifactsPassed: number;
    artifactsFailed: number;
    dmgPresent: boolean;
    zipPresent: boolean;
    missingKinds: MacosArtifactKind[];
    duplicateKinds: MacosArtifactKind[];
    updaterPassed: boolean;
    blockerCount: number;
  };
  status: "verified" | "gaps";
  blockers: string[];
  requiresReview: true;
  applied: false;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateMacosSigning(options: MacosSigningOptions): MacosSigningReport {
  if (!isObject(options)) throw new Error("macOS signing arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (!isObject(opts.workflow)) throw new Error("workflow must be an object.");
  const rawWorkflow = opts.workflow;
  const workflow = {
    credentialGate: boolean(rawWorkflow.credentialGate, "workflow.credentialGate"),
    optionalSigningInputs: boolean(rawWorkflow.optionalSigningInputs, "workflow.optionalSigningInputs"),
    notarizationCredentials: boolean(rawWorkflow.notarizationCredentials, "workflow.notarizationCredentials"),
    hardenedRuntime: boolean(rawWorkflow.hardenedRuntime, "workflow.hardenedRuntime"),
    unsignedFallbackExplicit: boolean(rawWorkflow.unsignedFallbackExplicit, "workflow.unsignedFallbackExplicit"),
  };

  if (!Array.isArray(opts.artifacts) || opts.artifacts.length > 10) throw new Error("artifacts must be an array of up to 10 entries.");
  const parsedArtifacts: Array<{
    kind: MacosArtifactKind;
    arch: string | null;
    signingIdentity: string;
    hardenedRuntime: boolean;
    notarized: boolean;
    stapled: boolean;
    codesignVerify: boolean;
    gatekeeperAssess: boolean;
  }> = [];
  for (let index = 0; index < opts.artifacts.length; index++) {
    const path = `artifacts[${index}]`;
    const raw = opts.artifacts[index];
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (raw.kind !== "dmg" && raw.kind !== "zip") throw new Error(`${path}.kind must be dmg or zip.`);
    parsedArtifacts.push({
      kind: raw.kind,
      arch: optionalString(raw.arch, `${path}.arch`, 50),
      signingIdentity: nonEmpty(raw.signingIdentity, `${path}.signingIdentity`, 300),
      hardenedRuntime: boolean(raw.hardenedRuntime, `${path}.hardenedRuntime`),
      notarized: boolean(raw.notarized, `${path}.notarized`),
      stapled: boolean(raw.stapled, `${path}.stapled`),
      codesignVerify: boolean(raw.codesignVerify, `${path}.codesignVerify`),
      gatekeeperAssess: boolean(raw.gatekeeperAssess, `${path}.gatekeeperAssess`),
    });
  }

  if (!isObject(opts.updater)) throw new Error("updater must be an object.");
  const rawUpdater = opts.updater;
  const updater = {
    signedBuildPathEnabled: boolean(rawUpdater.signedBuildPathEnabled, "updater.signedBuildPathEnabled"),
    signedBuildPathVerified: boolean(rawUpdater.signedBuildPathVerified, "updater.signedBuildPathVerified"),
    unsignedFallback: nonEmpty(rawUpdater.unsignedFallback, "updater.unsignedFallback", 200),
  };

  const workflowIssues: string[] = [];
  if (!workflow.credentialGate) workflowIssues.push("Release workflow does not record a credential gate for signing/notarization secrets.");
  if (!workflow.optionalSigningInputs) workflowIssues.push("Release workflow does not record signing inputs as optional.");
  if (!workflow.notarizationCredentials) workflowIssues.push("Notarization credentials configuration is not recorded.");
  if (!workflow.hardenedRuntime) workflowIssues.push("Hardened runtime is not recorded as enabled in the release workflow.");
  if (!workflow.unsignedFallbackExplicit) workflowIssues.push("Unsigned fallback is not explicit; it must remain explicit until credentials are configured.");
  const unsignedFallbackNote = workflow.unsignedFallbackExplicit
    ? "Unsigned fallback remains explicit until signing and notarization credentials are configured."
    : "Unsigned fallback is not explicit; unsigned builds must remain an explicit fallback until signing and notarization credentials are configured.";
  const workflowAudit: MacosSigningReport["workflow"] = {
    ...workflow,
    unsignedFallbackNote,
    issues: workflowIssues,
    passed: workflowIssues.length === 0,
  };

  const kindCounts = new Map<MacosArtifactKind, number>();
  for (const artifact of parsedArtifacts) kindCounts.set(artifact.kind, (kindCounts.get(artifact.kind) ?? 0) + 1);
  const missingKinds = ARTIFACT_KINDS.filter(kind => (kindCounts.get(kind) ?? 0) === 0);
  const duplicateKinds = ARTIFACT_KINDS.filter(kind => (kindCounts.get(kind) ?? 0) > 1);
  const artifacts: MacosSigningReport["artifacts"] = parsedArtifacts.map(artifact => {
    const issues: string[] = [];
    const developerIdApplication = isDeveloperIdApplication(artifact.signingIdentity);
    if (!developerIdApplication) issues.push(`Signing identity "${artifact.signingIdentity}" is not a "${DEVELOPER_ID_PREFIX}" identity.`);
    if (!artifact.hardenedRuntime) issues.push("Hardened runtime is not enabled.");
    if (!artifact.notarized) issues.push("Notarization is not recorded as completed.");
    if (!artifact.stapled) issues.push("Notarization ticket is not recorded as stapled.");
    if (!artifact.codesignVerify) issues.push("codesign verification did not pass.");
    if (!artifact.gatekeeperAssess) issues.push("Gatekeeper assessment did not pass.");
    const count = kindCounts.get(artifact.kind) ?? 0;
    const duplicateKind = count > 1;
    if (duplicateKind) issues.push(`Artifact kind "${artifact.kind}" is duplicated (${count} records); exactly one unique ${artifact.kind} is required.`);
    return {
      kind: artifact.kind,
      arch: artifact.arch,
      signingIdentity: artifact.signingIdentity,
      developerIdApplication,
      hardenedRuntime: artifact.hardenedRuntime,
      notarized: artifact.notarized,
      stapled: artifact.stapled,
      codesignVerify: artifact.codesignVerify,
      gatekeeperAssess: artifact.gatekeeperAssess,
      duplicateKind,
      issues,
      passed: issues.length === 0,
    };
  });

  const updaterIssues: string[] = [];
  if (!updater.signedBuildPathEnabled) updaterIssues.push("Updater signed build path is not enabled.");
  if (!updater.signedBuildPathVerified) updaterIssues.push("Updater signed build path was not verified.");
  const unsignedFallbackMatches = updater.unsignedFallback === UNSIGNED_FALLBACK;
  if (!unsignedFallbackMatches) updaterIssues.push(`Updater unsigned fallback is "${updater.unsignedFallback}" not "${UNSIGNED_FALLBACK}".`);
  const updaterAudit: MacosSigningReport["updater"] = {
    ...updater,
    unsignedFallbackMatches,
    issues: updaterIssues,
    passed: updaterIssues.length === 0,
  };

  const blockers: string[] = [];
  for (const issue of workflowAudit.issues) blockers.push(`Workflow: ${issue}`);
  for (const kind of missingKinds) blockers.push(`Required macOS artifact kind "${kind}" is missing; both dmg and zip are required.`);
  artifacts.forEach((artifact, index) => {
    for (const issue of artifact.issues) blockers.push(`Artifact ${index + 1} (${artifact.kind}): ${issue}`);
  });
  for (const issue of updaterAudit.issues) blockers.push(`Updater: ${issue}`);

  const artifactsPassed = artifacts.filter(artifact => artifact.passed).length;
  const summary: MacosSigningReport["summary"] = {
    workflowPassed: workflowAudit.passed,
    artifacts: artifacts.length,
    artifactsPassed,
    artifactsFailed: artifacts.length - artifactsPassed,
    dmgPresent: (kindCounts.get("dmg") ?? 0) > 0,
    zipPresent: (kindCounts.get("zip") ?? 0) > 0,
    missingKinds,
    duplicateKinds,
    updaterPassed: updaterAudit.passed,
    blockerCount: blockers.length,
  };
  const status: MacosSigningReport["status"] = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`macOS signing audit: workflow ${workflowAudit.passed ? "passed" : "failed"}, ${artifactsPassed} of ${artifacts.length} artifact record(s) passed, updater ${updaterAudit.passed ? "passed" : "failed"}; status ${status} (${blockers.length} blocker(s)).`);
  findings.push(unsignedFallbackNote);
  if (workflowAudit.issues.length === 0) {
    findings.push("Release workflow records credential gate, optional signing inputs, notarization credentials, hardened runtime and explicit unsigned fallback.");
  } else {
    for (const issue of workflowAudit.issues) findings.push(`Workflow issue: ${issue}`);
  }
  for (const kind of missingKinds) findings.push(`Required artifact kind "${kind}" is missing.`);
  artifacts.forEach((artifact, index) => {
    findings.push(`Artifact ${index + 1} (${artifact.kind}${artifact.arch ? `, ${artifact.arch}` : ""}): ${artifact.passed ? "passed" : "failed"} signingIdentity="${artifact.signingIdentity}" developerIdApplication=${artifact.developerIdApplication} hardenedRuntime=${artifact.hardenedRuntime} notarized=${artifact.notarized} stapled=${artifact.stapled} codesignVerify=${artifact.codesignVerify} gatekeeperAssess=${artifact.gatekeeperAssess}${artifact.duplicateKind ? " duplicateKind=true" : ""}.`);
    for (const issue of artifact.issues) findings.push(`Issue for artifact ${index + 1} (${artifact.kind}): ${issue}`);
  });
  findings.push(`Updater: ${updaterAudit.passed ? "passed" : "failed"} signedBuildPathEnabled=${updaterAudit.signedBuildPathEnabled} signedBuildPathVerified=${updaterAudit.signedBuildPathVerified} unsignedFallback="${updaterAudit.unsignedFallback}" unsignedFallbackMatches=${updaterAudit.unsignedFallbackMatches}.`);
  for (const issue of updaterAudit.issues) findings.push(`Updater issue: ${issue}`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no code signing, notarization, stapling, codesign verification, Gatekeeper assessment, upload or Apple/network contact was performed; nothing was signed, notarized, stapled, verified or published (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1,
    workflow: workflowAudit,
    artifacts,
    updater: updaterAudit,
    summary,
    status,
    blockers,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Workflow passes only when credentialGate=true (release workflow gates signing/notarization secrets), optionalSigningInputs=true (signing inputs optional so unsigned builds remain explicit until credentials are configured), notarizationCredentials=true, hardenedRuntime=true and unsignedFallbackExplicit=true. Artifacts must record exactly one unique "dmg" and one unique "zip"; missing or duplicate kinds are blockers. Each artifact passes only when signingIdentity is a non-empty "Developer ID Application: <name>" identity (prefix plus non-empty remainder), hardenedRuntime=true, notarized=true, stapled=true, codesignVerify=true and gatekeeperAssess=true, and its kind is unique. The updater passes only when signedBuildPathEnabled=true, signedBuildPathVerified=true and unsignedFallback exactly equals "${UNSIGNED_FALLBACK}". Any workflow, artifact, missing/duplicate-kind or updater failure becomes a blocker; status is verified only when blockers is empty, else gaps. Nothing is signed, notarized, stapled, verified, uploaded or published.`,
    assumptions: [
      "Release workflow flags, artifact records (kind, optional arch, signing identity, hardened runtime, notarization, stapling, codesign verification and Gatekeeper assessment declarations) and updater fields are explicit caller-supplied records; the tool invokes no codesign, notarytool, stapler, spctl or Gatekeeper, reads no keychain or certificate, uploads nothing and contacts no Apple service.",
      "Developer ID Application identity validity is checked syntactically as the \"Developer ID Application:\" prefix followed by a non-empty name; certificate trust, team-ID ownership, keychain availability and Apple-issued identity status are not verified.",
      "The unsigned fallback is expected to stay explicit until signing/notarization credentials are configured; unsignedFallbackExplicit=true is required, and the updater's unsignedFallback must be exactly \"releases-page\".",
      "Both distribution artifacts must be recorded as kind \"dmg\" and kind \"zip\" with unique kinds; optional arch values are reported for context only and do not select or satisfy required kinds.",
      "All booleans are accepted as declared evidence; a true flag is a recorded claim, not independent cryptographic verification of a signature, notarization ticket or Gatekeeper assessment.",
    ],
    exclusions: [
      "No code signing, notarization submission, notarytool credential validation, stapling, ticket inspection, codesign verification, Gatekeeper assessment, DMG/ZIP inspection, upload, release publishing or Apple/network contact occurs.",
      "No keychain, certificate, provisioning profile, entitlements plist, Team ID, notarization log or release-workflow YAML is parsed or validated; callers must supply truthful records.",
      "No artifact hashing, architecture/universal-binary checks, zip/dmg structure inspection or update metadata verification is performed beyond the declared fields.",
      "The audit does not inspect CI workflows, GitHub secrets, Apple credentials or live release state, and never signs, notarizes, staples, verifies, uploads or publishes anything.",
    ],
  };
}

export function macosSigningTool(): AppTool {
  return {
    name: "app__run_macos_signing_audit",
    description:
      "Read-only audit of explicit macOS signing, notarization and hardened-runtime release records. Checks release-workflow credential gate, optional signing inputs, notarization credentials, hardened runtime and explicit unsigned fallback; required dmg and zip artifacts for Developer ID Application signing identity, hardened runtime, notarization, stapling, codesign verification and Gatekeeper assessment; and the verified signed updater build path with the releases-page unsigned fallback. Reports gaps, blockers, summary and findings. Never signs, notarizes, staples, verifies signatures, runs codesign/notarytool/Gatekeeper or contacts Apple.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["workflow", "artifacts", "updater"],
      properties: {
        workflow: {
          type: "object", additionalProperties: false,
          required: ["credentialGate", "optionalSigningInputs", "notarizationCredentials", "hardenedRuntime", "unsignedFallbackExplicit"],
          properties: {
            credentialGate: { type: "boolean" },
            optionalSigningInputs: { type: "boolean" },
            notarizationCredentials: { type: "boolean" },
            hardenedRuntime: { type: "boolean" },
            unsignedFallbackExplicit: { type: "boolean" },
          },
        },
        artifacts: {
          type: "array", maxItems: 10,
          items: {
            type: "object", additionalProperties: false,
            required: ["kind", "signingIdentity", "hardenedRuntime", "notarized", "stapled", "codesignVerify", "gatekeeperAssess"],
            properties: {
              kind: { type: "string", enum: ["dmg", "zip"] },
              arch: { type: "string", minLength: 1 },
              signingIdentity: { type: "string", minLength: 1 },
              hardenedRuntime: { type: "boolean" },
              notarized: { type: "boolean" },
              stapled: { type: "boolean" },
              codesignVerify: { type: "boolean" },
              gatekeeperAssess: { type: "boolean" },
            },
          },
        },
        updater: {
          type: "object", additionalProperties: false,
          required: ["signedBuildPathEnabled", "signedBuildPathVerified", "unsignedFallback"],
          properties: {
            signedBuildPathEnabled: { type: "boolean" },
            signedBuildPathVerified: { type: "boolean" },
            unsignedFallback: { type: "string", minLength: 1 },
          },
        },
      },
    },
    invoke: async (args) => evaluateMacosSigning(args as unknown as MacosSigningOptions),
  };
}
