"""Separate structural refinement and load transfer in the gallery flexible wall."""
import argparse
import json
import math
import shutil
import tempfile
from contextlib import chdir
from dataclasses import dataclass
from importlib.metadata import version
from pathlib import Path

from verifyInterface import solve, wall


@dataclass(frozen=True)
class WallCase:
    grid_factor: int
    interior_levels: int
    peak_s: float
    peak_mm: float
    final_mm: float


# Preserve the original report keys for the uniform refinements.
CASES = {
    '1': WallCase(1, 0, .65, 1.693, .345),
    '2': WallCase(2, 0, .85, 3.638, 2.927),
    '4': WallCase(4, 0, .90, 4.914, 4.659),
    'fixed_2': WallCase(1, 1, .80, 3.288, 2.399),
    'fixed_4': WallCase(1, 2, .85, 3.951, 3.352),
}


def response(case, mesh, transpose):
    factor = mesh.grid_factor
    history = []

    def observe(time, model, K):
        interface = model['Structure.Interface']
        fluid = model['FluidModelPart.Interface']
        if fluid.NumberOfNodes() != 23 or interface.NumberOfNodes() != 22 * factor + 1:
            raise ValueError('Unexpected wet boundary')
        if factor == 1 and not history:
            def positions(part):
                return {(round(n.X0, 10), round(n.Y0, 10)) for n in part.Nodes}

            if positions(interface) != positions(fluid):
                raise ValueError('Interface coordinates changed')
        tip, = [node for node in interface.Nodes
                if math.isclose(node.X0, .5) and math.isclose(node.Y0, .25)]
        history.append([time, 1000 * tip.GetSolutionStepValue(K.DISPLACEMENT_X)])

    with tempfile.TemporaryDirectory() as folder, chdir(folder):
        for name in ['mesh_Fluid.mdpa', 'FluidMaterials.json', 'StructuralMaterials.json']:
            shutil.copyfile(case / name, name)
        if factor == 1 and not mesh.interior_levels:
            shutil.copyfile(case / 'mesh_Structural.mdpa', 'mesh_Structural.mdpa')
        else:
            wall(2 * factor, 10 * factor, .49, .02, interior_levels=mesh.interior_levels)
        params = json.loads((case / 'ProjectParameters.json').read_text())
        params['output_processes'] = {}
        solve(params, transpose, observe)
    return history


def compare(runs):
    # Regression windows for the pinned case, not a mesh convergence criterion.
    checks, results = {}, {}
    for name, mesh in CASES.items():
        for method in ('native', 'transpose'):
            key = f'{method}_{name}'
            history = runs[key]
            if len(history) != 20 or any(
                not math.isclose(t, i * .05) or not math.isfinite(x)
                for i, (t, x) in enumerate(history, 1)
            ):
                raise ValueError(f'{key}: expected 20 finite tip samples at 0.05 s intervals')
            time, value = max(history, key=lambda pair: abs(pair[1]))
            final = history[-1][1]
            results[key] = dict(peak_mm=value, peak_s=time, final_mm=final)
            checks[key] = (abs(time - mesh.peak_s) < .051 and math.isclose(value, mesh.peak_mm, rel_tol=.03)
                           and math.isclose(final, mesh.final_mm, rel_tol=.03))
        delta = max(abs(a - b) for (_, a), (_, b) in zip(runs[f'native_{name}'], runs[f'transpose_{name}']))
        results[f'max_transfer_difference_mm_{name}'] = delta
        # Identical results on every unequal mesh could mean both runs used the same solver.
        checks[f'transfer_{name}'] = delta < .001 if mesh.grid_factor == 1 else .001 < delta < .03
    return dict(checks=checks, results=results)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('case', type=Path)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    runs = {}
    for name, mesh in CASES.items():
        for method in ('native', 'transpose'):
            key = f'{method}_{name}'
            runs[key] = response(args.case.resolve(), mesh, method == 'transpose')
            print(key, len(runs[key]), 'samples', flush=True)
    report = dict(kratos=version('KratosMultiphysics'), history_s_mm=runs, **compare(runs))
    print(json.dumps(report['results'], indent=2))
    if args.report:
        args.report.write_text(json.dumps(report, indent=2, allow_nan=False) + '\n')
    failures = [key for key, passed in report['checks'].items() if not passed]
    if failures:
        raise SystemExit('Tip response failed: ' + ', '.join(failures))


if __name__ == '__main__':
    main()
