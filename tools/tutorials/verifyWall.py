"""Transient convection benchmark derived from the KKSS thermal-convective case."""
import argparse
import json
import math
import tempfile
from importlib.metadata import version
from pathlib import Path

CASE = Path(__file__).resolve().parents[2] / 'doc/public/examples/tutorials/thermal-convective'
LENGTH = 0.02  # m, insulated plane to convective surface
END = 200  # s
INITIAL = 400.0  # K
AMBIENT = 300.0
H = 50.0  # W/(m² K)
CAPACITY = 1e6  # J/(m³ K)
CONDUCTIVITY = 1.0  # W/(m K)


def analytical():
    """Plane wall series, eigenvalues satisfy mu tan(mu) = Bi."""
    bi = H * LENGTH / CONDUCTIVITY
    fo = CONDUCTIVITY * END / (CAPACITY * LENGTH**2)
    surface = mean = 0.0
    for mode in range(8):
        lo, hi = mode * math.pi, (mode + 0.5) * math.pi
        for _ in range(60):
            mu = (lo + hi) / 2
            if mu * math.tan(mu) < bi:
                lo = mu
            else:
                hi = mu
        amplitude = 4 * math.sin(mu) / (2 * mu + math.sin(2 * mu)) * math.exp(-fo * mu**2)
        surface += amplitude * math.cos(mu)
        mean += amplitude * math.sin(mu) / mu
    return (H * (INITIAL - AMBIENT) * surface,
            CAPACITY * LENGTH * (INITIAL - AMBIENT) * (1 - mean))


def mesh(n):
    """Square strip with an insulated left side and outward-facing right edges."""
    nodes = [(LENGTH * i / n, LENGTH * j / n) for j in range(n + 1) for i in range(n + 1)]
    triangles = []
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i + 1
            b = a + n + 1
            triangles.extend([(a, a + 1, b + 1), (a, b + 1, b)])
    right = [(j + 1) * (n + 1) for j in range(n + 1)]
    lines = ['Begin Properties 0', 'End Properties', 'Begin Nodes']
    lines.extend(f'{i} {x} {y} 0' for i, (x, y) in enumerate(nodes, 1))
    lines.extend(['End Nodes', 'Begin Elements Element2D3N'])
    lines.extend(f'{i} 0 {a} {b} {c}' for i, (a, b, c) in enumerate(triangles, 1))
    lines.extend(['End Elements', 'Begin Conditions LineCondition2D2N'])
    lines.extend(f'{i} 0 {a} {b}' for i, (a, b) in enumerate(zip(right, right[1:]), 1))
    lines.append('End Conditions')
    for part, ids, kind, count in [('Domain', range(1, len(nodes) + 1), 'Elements', len(triangles)),
                                   ('ConvectiveEnd', right, 'Conditions', n)]:
        lines.extend([f'Begin SubModelPart {part}', 'Begin SubModelPartNodes', *map(str, ids),
                      'End SubModelPartNodes', f'Begin SubModelPart{kind}', *map(str, range(1, count + 1)),
                      f'End SubModelPart{kind}', 'End SubModelPart'])
    Path('mesh.mdpa').write_text('\n'.join(lines) + '\n')
    return triangles, right


def run(n, dt, *, halve_film=False):
    import KratosMultiphysics as K
    from KratosMultiphysics.ConvectionDiffusionApplication.convection_diffusion_analysis import ConvectionDiffusionAnalysis

    triangles, right = mesh(n)
    params = json.loads((CASE / 'ProjectParameters.json').read_text())
    params['problem_data'].update(end_time=END, echo_level=0)
    solver = params['solver_settings']
    solver.pop('element_replace_settings')
    solver.update(solver_type='transient', time_integration_method='implicit', domain_size=2, echo_level=0,
                  processes_sub_model_part_list=['ThermalModelPart.ConvectiveEnd'],
                  time_stepping={'time_step': dt},
                  transient_parameters={'theta': 1.0, 'dynamic_tau': 1.0, 'cross_wind_stabilization_factor': 0.0})
    constraints = params['processes']['constraints_process_list']
    constraints[:] = [p for p in constraints if p['python_module'] == 'apply_thermal_face_process']
    film, = constraints
    if halve_film:
        film['Parameters']['convection_coefficient'] /= 2
    coefficient = film['Parameters']['convection_coefficient']
    ambient = film['Parameters']['ambient_temperature']
    params['output_processes'] = {}
    filename = solver['material_import_settings']['materials_filename']
    material = (CASE / filename).read_bytes()
    Path(filename).write_bytes(material)
    variables = json.loads(material)['properties'][0]['Material']['Variables']
    capacity = variables['DENSITY'] * variables['SPECIFIC_HEAT']

    class Cooling(ConvectionDiffusionAnalysis):
        heat = 0.0
        steps = 0

        def Initialize(self):
            super().Initialize()
            self.wall = self.model['ThermalModelPart']
            for node in self.wall.Nodes:
                for step in range(self.wall.GetBufferSize()):
                    node.SetSolutionStepValue(K.TEMPERATURE, step, INITIAL)

        def FinalizeSolutionStep(self):
            super().FinalizeSolutionStep()
            # Integrate linear boundary edges at the end of each backward Euler step.
            temperatures = [self.wall.Nodes[i].GetSolutionStepValue(K.TEMPERATURE) for i in right]
            surface = sum(a + b for a, b in zip(temperatures, temperatures[1:])) / (2 * n)
            self.flux = coefficient * (surface - ambient)
            self.heat += self.flux * self.wall.ProcessInfo[K.DELTA_TIME]
            self.steps += 1

    stage = Cooling(K.Model(), K.Parameters(json.dumps(params)))
    stage.Run()
    if stage.steps * dt != END or stage.wall.ProcessInfo[K.TIME] != END:
        raise ValueError('Run did not reach the requested time')
    values = {node.Id: node.GetSolutionStepValue(K.TEMPERATURE) for node in stage.wall.Nodes}
    mean = sum(values[i] for triangle in triangles for i in triangle) / (3 * len(triangles))
    loss = capacity * LENGTH * (INITIAL - mean)
    flux, heat = analytical()
    return dict(divisions=n, dt_s=dt, steps=stage.steps, h_W_m2K=coefficient,
                flux_W_m2=stage.flux, heat_J_m2=stage.heat,
                loss_J_m2=loss, flux_error=abs(stage.flux / flux - 1), heat_error=abs(stage.heat / heat - 1),
                imbalance=abs(stage.heat - loss) / heat)


def checks(series, control):
    """Report each failure independently, including loss of discrete conservation."""
    result = {}
    for axis in ('space', 'time'):
        rows = series[axis]
        for key in ('flux_error', 'heat_error'):
            errors = [row[key] for row in rows]
            result[f'{axis}_{key}'] = (
                len(errors) == 3 and all(math.isfinite(x) for x in errors)
                and errors[0] > errors[1] > errors[2] >= 0 and errors[2] <= 0.0025
            )
        result[f'{axis}_balance'] = all(0 <= row['imbalance'] <= 1e-6 for row in rows)
    # A wrong film can conserve energy while predicting the wrong cooling rate.
    result['half_film_conserves_energy'] = 0 <= control['imbalance'] <= 1e-6
    result['half_film_detected'] = all(math.isfinite(control[key]) and control[key] > 0.0025
                                       for key in ('flux_error', 'heat_error'))
    return result


def solve(n, dt, **options):
    from contextlib import chdir
    with tempfile.TemporaryDirectory() as folder, chdir(folder):
        return run(n, dt, **options)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path, help='Save the numerical results and check outcomes as JSON')
    args = parser.parse_args()
    import KratosMultiphysics as K
    K.Logger.GetDefaultOutput().SetSeverity(K.Logger.Severity.WARNING)
    flux, heat = analytical()
    series = {
        'space': [solve(n, 0.5) for n in (2, 4, 8)],
        'time': [solve(16, dt) for dt in (10, 5, 2.5)],
    }
    control = solve(8, 0.5, halve_film=True)
    results = checks(series, control)
    report = dict(kratos=version("KratosMultiphysics"), end_s=END, reference_flux_W_m2=flux,
                  reference_heat_J_m2=heat, series=series, half_film=control, checks=results)
    text = json.dumps(report, indent=2, allow_nan=False)
    print(text)
    if args.report:
        args.report.write_text(text + '\n', encoding='utf-8')
    if not all(results.values()):
        raise SystemExit('Wall verification failed: ' + ', '.join(k for k, ok in results.items() if not ok))


if __name__ == '__main__':
    main()
