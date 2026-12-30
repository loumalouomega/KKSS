"""Pressure-driven startup of a circular pipe using the KKSS fluid tutorial solver."""

import argparse
import json
import math
import tempfile
from importlib.metadata import version
from pathlib import Path

CASE = Path(__file__).resolve().parents[2] / 'doc/public/examples/tutorials/fluid'
RADIUS = 0.03
LENGTH = 0.06
DROP = 1.0
DENSITY = 1000.0
VISCOSITY = 0.6
DIFFUSION_TIME = RADIUS**2 * DENSITY / VISCOSITY


def exact_flow(t):
    if t < 0.1 * DIFFUSION_TIME:
        raise ValueError('The truncated series is only for t >= 0.1 diffusion times')
    # Positive zeros of J0. At t >= 0.1 diffusion times the fifth term is below 2e-13.
    roots = (2.404825557696, 5.520078110286, 8.653727912911, 11.791534439014, 14.930917708488)
    fraction = 1 - 32 * sum(math.exp(-z * z * t / DIFFUSION_TIME) / z**4 for z in roots)
    return math.pi * RADIUS**4 * DROP / (8 * VISCOSITY * LENGTH) * fraction


def disk(x, y):
    """Concentric square rings map onto circles with equally spaced perimeter nodes."""
    if x == y == 0:
        return 0.0, 0.0
    if abs(x) > abs(y):
        r, angle = x, math.pi / 4 * y / x
    else:
        r, angle = y, math.pi / 2 - math.pi / 4 * x / y
    return RADIUS * r * math.cos(angle), RADIUS * r * math.sin(angle)


def mesh(n, layers):
    width = 2 * n + 1
    stride = width**2
    points = [disk(i / n, j / n) for j in range(-n, n + 1) for i in range(-n, n + 1)]
    nodes = [(x, y, LENGTH * k / layers) for k in range(layers + 1) for x, y in points]
    tets = []
    for k in range(layers):
        for j in range(width - 1):
            for i in range(width - 1):
                a = k * stride + j * width + i + 1
                c = a + width + 1
                # Split each triangular prism along the lower-ID to higher-ID diagonals.
                for b in (a + 1, a + width):
                    for tet in [
                        (a, b, c, c + stride),
                        (a, b, c + stride, b + stride),
                        (a, a + stride, b + stride, c + stride),
                    ]:
                        u, v, w, z = tet
                        tets.append(tet if b == a + 1 else (v, u, w, z))
    boundary = {}
    for a, b, c, d in tets:
        for face in [(a, c, b), (a, b, d), (a, d, c), (b, c, d)]:
            key = tuple(sorted(face))
            if key in boundary:
                del boundary[key]
            else:
                boundary[key] = face
    groups = {'Inlet': [], 'Outlet': [], 'Walls': []}
    faces = list(boundary.values())
    for i, face in enumerate(faces, 1):
        name = 'Inlet' if max(face) <= stride else 'Outlet' if min(face) > layers * stride else 'Walls'
        groups[name].append(i)
    lines = ['Begin Properties 0', 'End Properties', 'Begin Nodes']
    lines.extend(f'{i} {x} {y} {z}' for i, (x, y, z) in enumerate(nodes, 1))
    lines += ['End Nodes', 'Begin Elements Element3D4N']
    lines.extend(f'{i} 0 {a} {b} {c} {d}' for i, (a, b, c, d) in enumerate(tets, 1))
    lines += ['End Elements', 'Begin Conditions WallCondition3D3N']
    lines.extend(f'{i} 0 {a} {b} {c}' for i, (a, b, c) in enumerate(faces, 1))
    lines += ['End Conditions']
    for name in ['Domain', *groups]:
        kind = 'Elements' if name == 'Domain' else 'Conditions'
        ids = range(1, len(tets) + 1) if name == 'Domain' else groups[name]
        vertices = range(1, len(nodes) + 1) if name == 'Domain' else sorted({v for i in ids for v in faces[i - 1]})
        lines += [
            f'Begin SubModelPart {name}',
            'Begin SubModelPartNodes',
            *map(str, vertices),
            'End SubModelPartNodes',
            f'Begin SubModelPart{kind}',
            *map(str, ids),
            f'End SubModelPart{kind}',
            'End SubModelPart',
        ]
    Path('mesh_case.mdpa').write_text('\n'.join(lines) + '\n')


def run(n, layers, steps, duration, *, double_viscosity=False):
    import KratosMultiphysics as K
    from KratosMultiphysics.FluidDynamicsApplication.fluid_dynamics_analysis import (
        FluidDynamicsAnalysis,
    )

    mesh(n, layers)
    params = json.loads((CASE / 'ProjectParameters.json').read_text())
    dt = duration / steps
    params['problem_data']['end_time'] = duration
    s = params['solver_settings']
    s.update(
        domain_size=3,
        relative_pressure_tolerance=1e-7,
        relative_velocity_tolerance=1e-7,
        absolute_pressure_tolerance=1e-10,
        absolute_velocity_tolerance=1e-10,
    )
    s['skin_parts'].remove('FluidModelPart.Obstacle')
    s['time_stepping']['time_step'] = dt
    params['processes']['constraints_process_list'] = []
    params['output_processes'] = {}
    material = json.loads((CASE / 'FluidMaterials.json').read_text())
    law = material['properties'][0]['Material']
    law['constitutive_law']['name'] = 'Newtonian3DLaw'
    if law['Variables']['DENSITY'] != DENSITY:
        raise ValueError('Tutorial density differs from the prescribed pipe fluid')
    if double_viscosity:
        law['Variables']['DYNAMIC_VISCOSITY'] *= 2
    Path('FluidMaterials.json').write_text(json.dumps(material))

    class Pipe(FluidDynamicsAnalysis):
        def KeepAdvancingSolutionLoop(self):
            # Avoid an extra step when repeated additions fall just short of end_time.
            return len(self.balances) < steps

        def Initialize(self):
            super().Initialize()
            self.balances = []
            self.pipe = self.model['FluidModelPart']
            for name, pressure in [('Inlet', DROP), ('Outlet', 0.0)]:
                for node in self.pipe.GetSubModelPart(name).Nodes:
                    node.Fix(K.VELOCITY_X)
                    node.Fix(K.VELOCITY_Y)
                    node.Fix(K.PRESSURE)
                    node.SetSolutionStepValue(K.PRESSURE, pressure)
                    node.SetSolutionStepValue(K.EXTERNAL_PRESSURE, pressure)
            for node in self.pipe.GetSubModelPart('Walls').Nodes:
                for var in [K.VELOCITY_X, K.VELOCITY_Y, K.VELOCITY_Z]:
                    node.Fix(var)

        def SolveSolutionStep(self):
            if not super().SolveSolutionStep():
                raise RuntimeError(f'No convergence at {self.time}')
            return True

        def flow(self, name):
            # Both sections use positive z. Integrate the linear trace on each triangle.
            total = 0.0
            for face in self.pipe.GetSubModelPart(name).Conditions:
                g = face.GetGeometry()
                total += g.Area() * sum(node.GetSolutionStepValue(K.VELOCITY_Z) for node in g) / 3
            return total

        def FinalizeSolutionStep(self):
            super().FinalizeSolutionStep()
            self.balances.append((self.flow('Inlet'), self.flow('Outlet')))

    stage = Pipe(K.Model(), K.Parameters(json.dumps(params)))
    stage.Run()
    if not math.isclose(stage.time, duration, rel_tol=1e-12):
        raise ValueError(f'Unexpected final time {stage.time}')
    return dict(
        radial_divisions=n,
        layers=layers,
        steps=steps,
        dt_s=dt,
        time_s=duration,
        viscosity_Pa_s=law['Variables']['DYNAMIC_VISCOSITY'],
        **measure(stage.balances, duration),
    )


def measure(balances, duration):
    if not balances or not all(math.isfinite(q) and q > 0 for pair in balances for q in pair):
        raise ValueError('Expected finite forward flow on both ends at every step')
    qin, qout = balances[-1]
    q = (qin + qout) / 2
    reference = exact_flow(duration)
    result = {
        'inlet_kg_s': DENSITY * qin,
        'outlet_kg_s': DENSITY * qout,
        'reference_kg_s': DENSITY * reference,
        'flow_error': abs(q / reference - 1),
        'peak_imbalance': max(abs(a - b) / a for a, b in balances),
    }
    if duration >= 2 * DIFFUSION_TIME:
        speed = q / (math.pi * RADIUS**2)
        diameter = 2 * RADIUS
        # Always compare with the intended fluid, even in the wrong-viscosity control.
        reynolds = DENSITY * speed * diameter / VISCOSITY
        darcy = 2 * DROP * diameter / (LENGTH * DENSITY * speed**2)
        result.update(reynolds=reynolds, darcy=darcy, friction_error=abs(darcy * reynolds / 64 - 1))
    return result


def checks(space, time, control):
    def improves(rows, key):
        errors = [row[key] for row in rows]
        return (
            len(errors) == 3
            and all(math.isfinite(x) for x in errors)
            and errors[0] > errors[1] > errors[2] >= 0
            and errors[2] <= 0.02
        )

    return {
        'space_flow': improves(space, 'flow_error'),
        'space_friction': improves(space, 'friction_error'),
        'startup_flow': improves(time, 'flow_error'),
        'mass_balance': all(0 <= row['peak_imbalance'] <= 0.002 for row in [*space, *time, control]),
        'wrong_viscosity_detected': all(
            math.isfinite(control[key]) and control[key] > 0.02 for key in ('flow_error', 'friction_error')
        ),
    }


def solve(*args, **kwargs):
    from contextlib import chdir

    with tempfile.TemporaryDirectory() as folder, chdir(folder):
        return run(*args, **kwargs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path, help='Save the numerical results and check outcomes as JSON')
    args = parser.parse_args()
    import KratosMultiphysics as K

    K.Logger.GetDefaultOutput().SetSeverity(K.Logger.Severity.WARNING)
    space = [solve(n, n, 20, 3.0) for n in (2, 4, 8)]
    time = [solve(8, 4, steps, 0.6) for steps in (8, 16, 32)]
    control = solve(4, 4, 20, 3.0, double_viscosity=True)
    results = checks(space, time, control)
    report = {
        'kratos': version('KratosMultiphysics'),
        'space': space,
        'time': time,
        'double_viscosity': control,
        'checks': results,
    }
    text = json.dumps(report, indent=2, allow_nan=False)
    print(text)
    if args.report:
        args.report.write_text(text + '\n', encoding='utf-8')
    if not all(results.values()):
        raise SystemExit('Pipe verification failed: ' + ', '.join(k for k, ok in results.items() if not ok))


if __name__ == '__main__':
    main()
