import type { FieldDifferencesReport } from "./fieldDifferences";
import { escape, jsonTwin, table } from "./reportHtml";

export function fieldDifferencesHtml(report: FieldDifferencesReport): string {
  const { fieldDifference: delta, interpolationError, overlap, settings, sources } = report;
  const peak = delta.maxDifferenceAt;
  const sides = ["A", "B"] as const;
  const directions = [delta.byDirection.aToB, delta.byDirection.bToA];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>KKSS field comparison</title>
<style>
body{max-width:72rem;margin:auto;padding:2rem;font:1rem/1.5 system-ui;color:#172e42}
h2{font-size:1.2rem;margin-top:2rem}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:.45rem;border-bottom:1px solid #abc}th{background:#edf5fa}
td,p,pre,h1{overflow-wrap:anywhere}pre{white-space:pre-wrap}details{margin-top:2rem}
@media print{body{font-size:9pt;padding:0}table{break-inside:avoid}details{display:none}}
</style></head><body>
<h1>KKSS field comparison · ${escape(report.field.name)}</h1>
${table("Mapped samples", ["Count", "RMS difference", "Mean absolute", "Max absolute", "Interpolation RMS", "Interpolation max"],
    [[delta.mappedSamples, delta.rmsDifference, delta.meanAbsoluteDifference, delta.maxAbsoluteDifference,
      interpolationError.estimateRms, interpolationError.estimateMax]])}
<p>${escape(delta.reason ?? "The gradient-jump P1 estimate measures interpolation uncertainty separately from the field difference.")}</p>
${table("Input fields", ["Side", "Run", "Revision", "Time", "Unit", "Coordinates"], sides.map(side => {
    const source = sources[side];
    return [side, source.runId, source.modelRevision, source.time, source.unit, source.coordinateSource];
  }))}
<p>Requested frame ${escape(settings.frame)} · Time tolerance ${escape(settings.timeTolerance)} · Excluded regions ${escape(settings.excludeRegions)}</p>
${table("Geometric coverage", ["Side", "Masked elements", "Masked area", "Remaining area", "Covered fraction", "Uncovered area"],
    sides.map(side => [side, overlap[`maskedElements${side}`], overlap[`maskedArea${side}`], overlap[`area${side}`],
      overlap[`coveredFraction${side}`], overlap[`uncoveredArea${side}`]]))}
${table("Contributions by sampling direction", ["Direction", "Mapped", "Unmapped", "Σ w", "Σ w d²", "Σ w |d|", "Σ w e²"],
    directions.map(({ direction, mappedSamples, unmappedSamples, sums }) => [direction, mappedSamples, unmappedSamples,
      sums.weight, sums.weightedSquaredDifference, sums.weightedAbsoluteDifference, sums.weightedSquaredInterpolationEstimate]))}
<p>Geometric overlap is ${escape(overlap.overlapArea)}. Each mapped point contributes one third of its source triangle’s area.
Sum each column across both directions before dividing by total weight. Take the square root for RMS values.
Here d is A − B and e is the interpolation estimate.</p>
${peak ? `<h2>Largest absolute difference</h2>
<p>${escape(peak.direction)} at ${escape(peak.point)} · A − B = ${escape(peak.valueA)} − (${escape(peak.valueB)}) = ${escape(peak.difference)}</p>
${table("Original triangles (zero-based)", ["Side", "Element", "Region", "Nodes", "Nodal values", "P1 weights"],
    sides.map(side => {
      const source = peak.sources[side];
      return [side, source?.elementIndex, source?.region, source?.nodeIndices, source?.nodalValues, source?.weights];
    }))}` : ""}
${jsonTwin(report)}
</body></html>`;
}
