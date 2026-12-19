/** Pure engineering analysis tools over explicit histories and curves. */
import type { AppTool } from "../chat/appTools";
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

export function analysisTools(): AppTool[] {
  return [
    fatigueTool(), wakeStatisticsTool(), experimentalAlignmentTool(), scalingReportTool(),
    dimensionalAuditTool(), flowBudgetTool(), thermalBudgetTool(),
    refinementStudyTool(), changeReviewTool(), loadResultantsTool(), solverComparisonTool(), scalarTransportTool(),
    restraintAuditTool(), errorBudgetTool(), nearWallAuditTool(), adjointGradientTool(), stressRecoveryTool(),
    materialPointBenchTool(), nonlinearIterationTool(), timeStepPolicyTool(), modeTrackingTool(), designLimitsTool(), sectionCutsTool(),
    loadCombinationsTool(), manufacturedSolutionTool(), bucklingPathTool(), nonmatchingInterfaceTool(), partitionedCouplingTool(), fieldDifferencesTool(),
    stagedLoadingTool(), fractureBenchmarkTool(), freeSurfaceBenchmarkTool(), particleValidationTool(), romValidityTool(),
  ];
}
