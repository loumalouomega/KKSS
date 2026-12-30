"""Check step 50 of a KKSS vectorized cavity project against the Kratos reference."""
import argparse
import hashlib
import json
import math
from pathlib import Path

from verify import vtk


# Kratos 684b53ad, vectorized_fluid_dynamics_analysis_test, float32.
REFERENCES = {
    'gpu': 'b79c30547eff641f7fad361d37112fb339ae53e9bc19854c6c5579d9caafe639',
    'OpenMP': 'e48e1341331abf30eeaba306b69ac10cb6fffca6606fcbd04a7d38e8c6b0c871',
}
MESH = 'a3472088b73cb5696face4f90b4fa5ea84b237fd80336b666ced6262fe2cb659'


def checked_text(path, digest):
    text = path.read_text(encoding='utf-8')
    if hashlib.sha256(text.encode()).hexdigest() != digest:
        raise ValueError(f'{path} does not match the pinned cavity benchmark')
    return text


def compare(frame, coordinates, reference):
    """Match by position because VTK point order need not follow MDPA node IDs."""
    points, _, fields = vtk(frame)
    if not coordinates or len(points) != len(coordinates):
        raise ValueError('Unexpected point count')
    index, = [i for i, t in enumerate(reference['TIME']) if math.isclose(t, 5.0)]
    remaining = coordinates.copy()
    errors = {}
    failures = []
    for point, velocity, pressure in zip(points, fields['VELOCITY'], fields['PRESSURE'], strict=True):
        node = remaining.pop(tuple(round(x, 6) for x in point), None)
        if node is None:
            raise ValueError(f'Unexpected or repeated point {point}')
        vx, vy, vz = velocity
        p, = pressure
        if vz != 0:
            raise ValueError(f'Out-of-plane velocity at node {node}')
        for name, value in [('VELOCITY_X', vx), ('VELOCITY_Y', vy), ('PRESSURE', p)]:
            target = reference[f'NODE_{node}'][name][index]
            errors[name] = max(errors.get(name, 0), abs(value - target))
            if not math.isclose(value, target, abs_tol=1e-4, rel_tol=1e-6):
                failures.append(f'{name} at node {node} was {value}, expected {target}')
    if failures:
        raise ValueError(f'{len(failures)} mismatches. First mismatch in {failures[0]}')
    return errors


def verify_project(project, reference_file):
    settings = json.loads((project / 'ProjectParameters.json').read_text())
    problem = settings['problem_data']
    backend = problem['parallel_type']
    if (backend not in REFERENCES or problem['precision'] != 'float32' or problem['start_time'] != 0
            or settings['solver_settings']['time_stepping']['time_step'] != 0.1):
        raise ValueError('Expected the float32 cavity with 0.1 s outer steps from time zero')
    reference = json.loads(checked_text(reference_file, REFERENCES[backend]))
    mesh = checked_text(project / 'mesh.mdpa', MESH)
    nodes = mesh.split('Begin Nodes')[1].split('End Nodes')[0].strip().splitlines()
    coordinates = {}
    for line in nodes:
        node, *xyz = line.split()
        coordinates[tuple(map(float, xyz))] = int(node)
    frames = list((project / 'vtk_output').glob('FluidModelPart_*_50.vtk'))
    if len(frames) != 1:
        raise ValueError('Expected one FluidModelPart VTK frame for step 50 in vtk_output')
    return compare(frames[0], coordinates, reference)


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run without -O so the VTK reader checks are enabled')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('project', type=Path)
    parser.add_argument('reference', type=Path)
    args = parser.parse_args()
    try:
        errors = verify_project(args.project, args.reference)
    except (AssertionError, KeyError, ValueError, IndexError, OSError) as exc:
        parser.error(str(exc) or 'Invalid ASCII VTK data or non-finite result')
    print(json.dumps({'time_s': 5, 'maximum_absolute_error': errors}, indent=2))
