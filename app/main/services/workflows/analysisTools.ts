/** Pure engineering analysis tools over explicit histories and curves. */
import type { AppTool } from "../chat/appTools";
import { fatigueTool } from "./fatigue";
import { wakeStatisticsTool } from "./wakeStatistics";
import { experimentalAlignmentTool } from "./experimentalAlignment";
import { scalingReportTool } from "./scalingReport";
import { dimensionalAuditTool } from "./dimensionalAudit";
import { flowBudgetTool } from "./flowBudget";
import { thermalBudgetTool } from "./thermalBudget";

export function analysisTools(): AppTool[] {
  return [fatigueTool(), wakeStatisticsTool(), experimentalAlignmentTool(), scalingReportTool(), dimensionalAuditTool(), flowBudgetTool(), thermalBudgetTool()];
}
