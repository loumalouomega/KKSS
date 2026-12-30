"""Compare horizontal motion at point A for two Mok wall meshes over 25 seconds."""
import argparse
import json
import math
import shutil
import tempfile
from contextlib import chdir
from importlib.metadata import version
from pathlib import Path

from verifyInterface import CASE, solve, wall


def response(matching):
    history = []

    def observe(time, model, K):
        solid = model['Structure.Interface']
        if not history:
            counts = model['FluidModelPart.Interface'].NumberOfNodes(), solid.NumberOfNodes()
            if counts != (254, 254 if matching else 104):
                raise ValueError(f'Unexpected fluid and wall interface sizes: {counts}')
        tip, = [n for n in solid.Nodes if math.isclose(n.X0, .5) and math.isclose(n.Y0, .25)]
        history.append((time, tip.GetSolutionStepValue(K.DISPLACEMENT_X)))

    with tempfile.TemporaryDirectory() as folder, chdir(folder):
        for name in ('mesh_Fluid.mdpa', 'FluidMaterials.json', 'StructuralMaterials.json'):
            shutil.copyfile(CASE / name, name)
        if matching:
            shutil.copyfile(CASE / 'mesh_Structural.mdpa', 'mesh_Structural.mdpa')
        else:
            wall()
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


def compare(matching, unequal):
    baseline, variant = summarize(matching), summarize(unequal)
    differences = [(t, abs(a - b)) for (t, a), (_, b) in zip(matching, unequal)]
    time, maximum = max(differences, key=lambda row: row[1])
    return {
        'matching': baseline, 'unequal': variant,
        'max_difference_m': maximum, 'max_difference_s': time,
        'rms_difference_m': math.sqrt(math.fsum(d * d for _, d in differences) / len(differences)),
        'checks': {
            'matching_reference': baseline['within_published_limits'],
            # The coarser wall misses the published displacement limits. Track
            # this mesh's response separately from agreement with the benchmark.
            'unequal_peak': math.isclose(variant['peak_m'], .04570, rel_tol=.03),
            'unequal_final': math.isclose(variant['final_m'], .03412, rel_tol=.03),
            'matching_peak_time': abs(baseline['peak_s'] - 9.0) <= .11,
            'unequal_peak_time': abs(variant['peak_s'] - 9.7) <= .11,
            'history_difference': math.isclose(maximum, .03315, rel_tol=.03),
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    matching = response(True)
    unequal = response(False)
    summary = compare(matching, unequal)
    print(json.dumps(summary, indent=2, allow_nan=False))
    if args.report:
        report = dict(kratos=version('KratosMultiphysics'), **summary,
                      history_s_m=dict(matching=matching, unequal=unequal))
        args.report.write_text(json.dumps(report, indent=2, allow_nan=False) + '\n')
    failures = [key for key, passed in summary['checks'].items() if not passed]
    if failures:
        raise SystemExit('Mok response failed: ' + ', '.join(failures))


if __name__ == '__main__':
    main()
