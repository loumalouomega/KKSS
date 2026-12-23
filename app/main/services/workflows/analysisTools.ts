/** Pure read-only engineering and research analysis tools over explicit histories, records and curves. */
import type { AppTool } from "../chat/appTools";
import { pooled } from "./analysisPool";
import { fatigueTool } from "./fatigue";
import { wakeStatisticsTool } from "./wakeStatistics";
import { experimentalAlignmentTool } from "./experimentalAlignment";
import { scalingReportTool } from "./scalingReport";
import { dimensionalAuditTool } from "./dimensionalAudit";
import { flowBudgetTool } from "./flowBudget";
import { thermalBudgetTool } from "./thermalBudget";
import { refinementStudyTool } from "./refinementStudy";
import { changeReviewTool } from "./changeReview";
import { loadResultantsTool } from "./loadResultants";
import { solverComparisonTool } from "./solverComparison";
import { scalarTransportTool } from "./scalarTransport";
import { restraintAuditTool } from "./restraintAudit";
import { errorBudgetTool } from "./errorBudget";
import { nearWallAuditTool } from "./nearWallAudit";
import { adjointGradientTool } from "./adjointGradient";
import { stressRecoveryTool } from "./stressRecovery";
import { materialPointBenchTool } from "./materialPointBench";
import { nonlinearIterationTool } from "./nonlinearIteration";
import { timeStepPolicyTool } from "./timeStepPolicy";
import { modeTrackingTool } from "./modeTracking";
import { designLimitsTool } from "./designLimits";
import { sectionCutsTool } from "./sectionCuts";
import { loadCombinationsTool } from "./loadCombinations";
import { manufacturedSolutionTool } from "./manufacturedSolution";
import { bucklingPathTool } from "./bucklingPath";
import { nonmatchingInterfaceTool } from "./nonmatchingInterface";
import { partitionedCouplingTool } from "./partitionedCoupling";
import { fieldDifferencesTool } from "./fieldDifferences";
import { stagedLoadingTool } from "./stagedLoading";
import { fractureBenchmarkTool } from "./fractureBenchmark";
import { freeSurfaceBenchmarkTool } from "./freeSurfaceBenchmark";
import { particleValidationTool } from "./particleValidation";
import { romValidityTool } from "./romValidity";
import { uncertaintySensitivityTool } from "./uncertaintySensitivity";
import { calibrationValidationTool } from "./calibrationValidation";
import { experimentSelectionTool } from "./experimentSelection";
import { quantityInterestTool } from "./quantityInterest";
import { benchmarkCardTool } from "./benchmarkCard";
import { manuscriptStalenessTool } from "./manuscriptStaleness";
import { manifestSearchTool } from "./manifestSearch";
import { claimEvidenceTool } from "./claimEvidence";
import { dependencyLockTool } from "./dependencyLock";
import { selectiveTransferTool } from "./selectiveTransfer";
import { buildIdentityTool } from "./buildIdentity";
import { workspaceProfileTool } from "./workspaceProfiles";
import { regressionBisectionTool } from "./regressionBisection";
import { storageRetentionTool } from "./storageRetention";
import { literatureReviewTool } from "./literatureReview";
import { manuscriptDiagnosticsTool } from "./manuscriptDiagnostics";
import { reviewerResponseTool } from "./reviewerResponse";
import { archivalPackageTool } from "./archivalPackage";
import { caseImplementationTool } from "./caseImplementation";
import { componentRegistrationTool } from "./componentRegistration";
import { multiFileRefactorTool } from "./multiFileRefactor";
import { linkRepairTool } from "./linkRepair";
import { paperLibraryTool } from "./paperLibrary";
import { pdfEvidenceTool } from "./pdfEvidence";
import { labNotebookTool } from "./labNotebook";
import { clusterArraysTool } from "./clusterArrays";
import { patchReviewTool } from "./patchReview";
import { agentExperimentsTool } from "./agentExperiments";
import { runtimeInstallerTool } from "./runtimeInstaller";
import { releaseSelfTestTool } from "./releaseSelfTest";
import { childEnvAuditTool } from "./childEnvAudit";
import { debugSessionTool } from "./debugSession";
import { sshDevRootsTool } from "./sshDevRoots";
import { gitWorktreesTool } from "./gitWorktrees";
import { teamSessionsTool } from "./teamSessions";
import { remoteCompanionTool } from "./remoteCompanion";
import { figureRecipesTool } from "./figureRecipes";
import { contactVerificationTool } from "./contactVerification";
import { mpiVerificationTool } from "./mpiVerification";
import { schedulerVerificationTool } from "./schedulerVerification";
import { accessibilityAuditTool } from "./accessibilityAudit";
import { displayScalingAcceptanceTool } from "./displayScalingAcceptance";
import { remoteClientVerificationTool } from "./remoteClientVerification";
import { macosSigningTool } from "./macosSigning";
import { streamedDesktopAcceptanceTool } from "./streamedDesktopAcceptance";
import { updateChannelsTool } from "./updateChannels";
import { containerGpuAcceptanceTool } from "./containerGpuAcceptance";
import { tauriProbeTool } from "./tauriProbe";
import { shaftCheckTool } from "./shaftCheck";
import { unitConversionTool } from "./unitConversion";

export function analysisTools(): AppTool[] {
  return [
    pooled(fatigueTool()), pooled(wakeStatisticsTool()), pooled(experimentalAlignmentTool()), scalingReportTool(),
    dimensionalAuditTool(), flowBudgetTool(), thermalBudgetTool(),
    refinementStudyTool(), changeReviewTool(), pooled(loadResultantsTool()), solverComparisonTool(), pooled(scalarTransportTool()),
    pooled(restraintAuditTool()), errorBudgetTool(), nearWallAuditTool(), adjointGradientTool(), stressRecoveryTool(),
    materialPointBenchTool(), nonlinearIterationTool(), timeStepPolicyTool(), pooled(modeTrackingTool()), designLimitsTool(), sectionCutsTool(),
    loadCombinationsTool(), pooled(manufacturedSolutionTool(), "always"), bucklingPathTool(), pooled(nonmatchingInterfaceTool()), partitionedCouplingTool(), pooled(fieldDifferencesTool()),
    stagedLoadingTool(), fractureBenchmarkTool(), freeSurfaceBenchmarkTool(), particleValidationTool(), romValidityTool(),
    pooled(uncertaintySensitivityTool(), "always"), calibrationValidationTool(), experimentSelectionTool(), quantityInterestTool(),
    benchmarkCardTool(), manuscriptStalenessTool(), manifestSearchTool(), claimEvidenceTool(),
    dependencyLockTool(), selectiveTransferTool(), buildIdentityTool(), workspaceProfileTool(),
    regressionBisectionTool(), storageRetentionTool(), literatureReviewTool(), manuscriptDiagnosticsTool(),
    reviewerResponseTool(), archivalPackageTool(),
    caseImplementationTool(), componentRegistrationTool(), multiFileRefactorTool(), linkRepairTool(), paperLibraryTool(),
    pdfEvidenceTool(), labNotebookTool(), clusterArraysTool(), patchReviewTool(), agentExperimentsTool(),
    runtimeInstallerTool(), releaseSelfTestTool(), childEnvAuditTool(), debugSessionTool(), sshDevRootsTool(),
    gitWorktreesTool(), teamSessionsTool(), remoteCompanionTool(), figureRecipesTool(), contactVerificationTool(),
    mpiVerificationTool(), schedulerVerificationTool(), accessibilityAuditTool(), displayScalingAcceptanceTool(),
    remoteClientVerificationTool(), macosSigningTool(), streamedDesktopAcceptanceTool(), updateChannelsTool(),
    containerGpuAcceptanceTool(), tauriProbeTool(),
    unitConversionTool(), shaftCheckTool(),
  ];
}
