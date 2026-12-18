/** Pure engineering analysis tools over explicit histories and curves. */
import type { AppTool } from "../chat/appTools";
import { fatigueTool } from "./fatigue";
import { wakeStatisticsTool } from "./wakeStatistics";

export function analysisTools(): AppTool[] {
  return [fatigueTool(), wakeStatisticsTool()];
}
