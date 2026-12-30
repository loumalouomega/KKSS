"""Compare horizontal motion at point A for three Mok wall meshes over 25 seconds."""
import argparse
import json
import math
import shutil
import tempfile
from contextlib import chdir
from importlib.metadata import version
from pathlib import Path

from verifyInterface import CASE, solve, wall
from verifyWallStiffness import GRIDS


def response(grid=None):
    history = []

    def observe(time, model, K):
        solid = model['Structure.Interface']
        if not history:
            counts = model['FluidModelPart.Interface'].NumberOfNodes(), solid.NumberOfNodes()
            expected = 254 if grid is None else 2 * grid[1] + grid[0] + 1
            if counts != (254, expected):
                raise ValueError(f'Unexpected fluid and wall interface sizes: {counts}')
        tip, = [n for n in solid.Nodes if math.isclose(n.X0, .5) and math.isclose(n.Y0, .25)]
        history.append((time, tip.GetSolutionStepValue(K.DISPLACEMENT_X)))

    with tempfile.TemporaryDirectory() as folder, chdir(folder):
        for name in ('mesh_Fluid.mdpa', 'FluidMaterials.json', 'StructuralMaterials.json'):
            shutil.copyfile(CASE / name, name)
        if grid is None:
            shutil.copyfile(CASE / 'mesh_Structural.mdpa', 'mesh_Structural.mdpa')
        else:
            wall(*grid)
        params = json.loads((CASE / 'ProjectParameters.json').read_text())
        params['output_processes'] = {}
        solve(params, transpose=True, observe=observe)
    return history


def summarize(history):
    if len(history) != 500 or any(
        not math.isclose(t, i * .05) or not math.isfinite(x)
        for i, (t, x) in enumerate(history, 1)
    ):
        raise ValueError('Expected 500 finite point A samples from 0.05 to 25 seconds')
    peak_time, peak = max(history, key=lambda row: row[1])
    final = history[-1][1]
    return {
        'within_published_limits': abs(peak - .083) <= .020 and abs(final - .062) <= .015,
        'peak_m': peak, 'peak_s': peak_time, 'final_m': final,
        'peak_error_m': abs(peak - .083), 'final_error_m': abs(final - .062),
    }


def difference(matching, other):
    differences = [(t, abs(a - b)) for (t, a), (_, b) in zip(matching, other)]
    time, maximum = max(differences, key=lambda row: row[1])
    return {
        'max_difference_m': maximum, 'max_difference_s': time,
        'rms_difference_m': math.sqrt(math.fsum(d * d for _, d in differences) / len(differences)),
    }


def compare(matching, unequal, refined):
    baseline, variant, finer = map(summarize, (matching, unequal, refined))
    coarse_gap = difference(matching, unequal)
    refined_gap = difference(matching, refined)
    return {
        'matching': baseline, 'unequal': variant, 'refined': finer,
        **coarse_gap,  # Retain the original report keys for the 3 x 50 wall.
        'refined_difference': refined_gap,
        'checks': {
            'refined_reference': finer['within_published_limits'],
            'refined_peak': math.isclose(finer['peak_m'], .07246, rel_tol=.03),
            'refined_final': math.isclose(finer['final_m'], .05399, rel_tol=.03),
            'refined_peak_time': abs(finer['peak_s'] - 9.0) <= .11,
            'rms_reduced': refined_gap['rms_difference_m'] < coarse_gap['rms_difference_m'],
            'max_reduced': refined_gap['max_difference_m'] < coarse_gap['max_difference_m'],
            'matching_reference': baseline['within_published_limits'],
            # The coarser wall misses the published displacement limits. Track
            # this mesh's response separately from agreement with the benchmark.
            'unequal_peak': math.isclose(variant['peak_m'], .04570, rel_tol=.03),
            'unequal_final': math.isclose(variant['final_m'], .03412, rel_tol=.03),
            'matching_peak_time': abs(baseline['peak_s'] - 9.0) <= .11,
            'unequal_peak_time': abs(variant['peak_s'] - 9.7) <= .11,
            'history_difference': math.isclose(coarse_gap['max_difference_m'], .03315, rel_tol=.03),
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    matching = response()
    unequal = response(GRIDS[0])
    refined = response(GRIDS[1])
    summary = compare(matching, unequal, refined)
    print(json.dumps(summary, indent=2, allow_nan=False))
    if args.report:
        report = dict(kratos=version('KratosMultiphysics'), **summary,
                      history_s_m=dict(matching=matching, unequal=unequal, refined=refined))
        args.report.write_text(json.dumps(report, indent=2, allow_nan=False) + '\n')
    failures = [key for key, passed in summary['checks'].items() if not passed]
    if failures:
        raise SystemExit('Mok response failed: ' + ', '.join(failures))


if __name__ == '__main__':
    main()
